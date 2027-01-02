-- Prices from the searches you make. Each complete search result the auction house shows (the Buy tab's item or
-- commodity listings, the same events the depth book reads) is folded into this house's local price store as "seen"
-- rows: the same summary a full scan keeps for an item (listings, units, lowest ask, value) plus when it was seen.
-- The Everloot tab's own one-item searches (shopping.lua: a shopping list searched whole, a recipe's reagents) answer
-- as browse pages, which the Buy tab's events never carry; their replies are folded through S.FoldBrowse, under the
-- same guards, so the profession window's cost and profit move as a list search answers.
-- E:OwnScan overlays them on the latest full scan, item by item, newest wins, so the profession window's tags and cost
-- summary, the Crafting costs page, the Sell-tab check, Deals and the tooltips move as you search instead of waiting
-- for the next Scan prices. Own listings are skipped and sellers are never read. Nothing here is a record: seen rows
-- live in EverlootDB.seenAuctions, outside EverlootDB.records, and the Desktop App and the upload page send records
-- only. Rides the Auction scans switch; off with it.
local E = Everloot
local S = {}
E.AuctionSeen = S

S.CAP = 2000  -- seen items kept per house; the oldest leave first
S.revision = 0

local function readable(value)
  if issecretvalue and issecretvalue(value) then return nil end
  return value
end

local function number(value)
  value = readable(value)
  if type(value) == "number" and value == value and value >= 0 and value < math.huge then return value end
end

local function variant(key)
  key = readable(key)
  if type(key) ~= "table" then return end
  local id, level, species = number(key.itemID), number(key.itemLevel), number(key.battlePetSpeciesID)
  local suffix = readable(key.itemSuffix)
  if id and id > 0 and level and species and type(suffix) == "number" and math.abs(suffix) <= 2147483647
      and suffix == math.floor(suffix) then
    return string.format("%d:%d:%d:%d", id, level, suffix, species), id
  end
end

--- This house's seen rows on this realm: { [itemId] = { id, auctions, quantity, min, value, seenAt, by } }, or nil.
function S.Store(realm, house, create)
  local db = EverlootDB
  if type(db) ~= "table" or type(realm) ~= "string" or type(house) ~= "string" then return nil end
  local realms = db.seenAuctions
  if not realms then
    if not create then return nil end
    realms = {}; db.seenAuctions = realms
  end
  local houses = realms[realm]
  if not houses then
    if not create then return nil end
    houses = {}; realms[realm] = houses
  end
  local items = houses[house]
  if not items then
    if not create then return nil end
    items = {}; houses[house] = items
  end
  return items
end

local function evict(items)
  local count, oldest, oldestId = 0, math.huge, nil
  for id, row in pairs(items) do
    count = count + 1
    if row[6] < oldest then oldest, oldestId = row[6], id end
  end
  while count > S.CAP and oldestId do
    items[oldestId] = nil
    count = count - 1
    oldest, oldestId = math.huge, nil
    for id, row in pairs(items) do if row[6] < oldest then oldest, oldestId = row[6], id end end
  end
end

--- The listings of one complete search result, { {unit, count}, ... }, or nil when the result is not complete, not
--- readable or not the item asked for. Rows this account or character sells are left out. A row the client will not say
--- that about makes the whole result unreadable: leaving it out could turn a full result into "none listed".
local function listings(commodity, id, key)
  local full, size, result, searchKey
  if commodity then
    searchKey = id
    full, size, result = C_AuctionHouse.HasFullCommoditySearchResults, C_AuctionHouse.GetNumCommoditySearchResults,
      C_AuctionHouse.GetCommoditySearchResultInfo
  else
    searchKey = key
    full, size, result = C_AuctionHouse.HasFullItemSearchResults, C_AuctionHouse.GetNumItemSearchResults,
      C_AuctionHouse.GetItemSearchResultInfo
  end
  if type(full) ~= "function" or type(size) ~= "function" or type(result) ~= "function" then return nil end
  local okFull, isFull = pcall(full, searchKey)
  if not okFull or readable(isFull) ~= true then return nil end
  local okSize, n = pcall(size, searchKey)
  n = okSize and number(n)
  if not n or n > 1000 then return nil end
  local identity = not commodity and variant(key)
  local rows, seen = {}, {}
  for i = 1, n do
    local okRow, row = pcall(result, searchKey, i)
    row = okRow and readable(row)
    if type(row) ~= "table" then return nil end
    if commodity then
      if number(row.itemID) ~= id then return nil end
    else
      local auctionId = number(row.auctionID)
      if variant(row.itemKey) ~= identity or not auctionId or auctionId == 0 or seen[auctionId] then return nil end
      seen[auctionId] = true
    end
    local owned, owner = readable(row.containsAccountItem), readable(row.containsOwnerItem)
    if type(owned) ~= "boolean" or type(owner) ~= "boolean" then return nil end
    local quantity = number(row.quantity)
    local price = number(commodity and row.unitPrice or row.buyoutAmount)
    if quantity and quantity >= 1 and quantity == math.floor(quantity) and price and price > 0 then
      local unit = math.floor(commodity and price or price / quantity)
      if unit >= 1 and not owned and not owner then rows[#rows + 1] = { unit, quantity } end
    end
  end
  return rows
end

-- The realm and house a result may be stored under now, or nil and why not: the house must be open, no scan running,
-- the Auction scans switch on and the market known. The last value is the realm it is stored under as well while the
-- price file's check has yet to say which of the two counts (E.AuctionMarketsToSave).
local function allowed()
  if not (E.auctionHouseOpen and C_AuctionHouse) then return nil, nil, "closed" end
  if E.Scanning and E:Scanning() then return nil, nil, "scanning" end
  if not E:IsEnabled("auctions") then return nil, nil, "off" end
  local house, realm, also = E:MarketHouse(), E.AuctionMarketsToSave()
  if not realm or not house then return nil, nil, "no market" end
  return realm, house, nil, also
end

-- Keeps one item's summary of `rows` ({ {unit, count}, ... }; none listed when empty) as this house's newest fact,
-- then tells the profession window, whose cost and profit read it. The seventh slot is the searching character's name
-- for the tooltip, nil when the client gives none; rows kept before it have none.
local function store(realm, house, id, rows, also)
  local row
  if #rows == 0 then
    row = { id, 0, 0, 0, 0, time(), E.CharacterName() }
  else
    local auctions, quantity, minUnit, marketUnit = E.ScanSummary(rows)
    row = { id, auctions, quantity, minUnit, marketUnit, time(), E.CharacterName() }
  end
  for _, market in ipairs({ realm, also }) do
    local items = S.Store(market, house, true)
    items[id] = row
    evict(items)
  end
  S.revision = S.revision + 1
  S.cache = nil
  if E.RefreshNativeCrafting then pcall(E.RefreshNativeCrafting) end
  return row
end

--- Folds one complete search result into the store. `resultKey` is the event's argument: an item key for an item
--- search, the item id for a commodity search. Returns the stored row, or nil and why.
function S.Fold(commodity, resultKey)
  local realm, house, why, also = allowed()
  if not realm then return nil, why end
  local id, key
  if commodity then
    id = number(resultKey)
  else
    local identity
    identity, id = variant(resultKey)
    key = identity and readable(resultKey)
  end
  if not id or id < 1 then return nil, "no item" end
  local rows = listings(commodity, id, key)
  if not rows then return nil, "incomplete" end
  return store(realm, house, id, rows, also)
end

--- Folds the first page of a browse reply for one item (shopping.lua's one-item search) into the store, under the
--- guards S.Fold applies: `variants` is { {lowestUnit, units}, ... }, one per variant of the item the page showed
--- with the player's own listings left out, and empty when a complete page holds none of it. A browse row carries a
--- variant's lowest buyout and its units, not each listing, so the value is the unit-weighted summary of those.
--- Returns the stored row, or nil and why.
function S.FoldBrowse(itemId, variants)
  local realm, house, why, also = allowed()
  if not realm then return nil, why end
  local id = number(itemId)
  if not id or id < 1 then return nil, "no item" end
  local rows = {}
  for _, v in ipairs(type(variants) == "table" and variants or {}) do
    local unit, units = number(type(v) == "table" and v[1]), number(type(v) == "table" and v[2])
    if unit and unit >= 1 and units and units >= 1 then rows[#rows + 1] = { math.floor(unit), math.floor(units) } end
  end
  return store(realm, house, id, rows, also)
end

--- The seen rows laid over a full scan, item by item: a seen row newer than the scan replaces the scan's row for that
--- item; other items keep the scan's. Without a scan, the seen rows stand alone (`seenOnly`). The result carries
--- `seen = { count, since, newest }`: rows kept for this house, rows newer than the scan, the newest time. `own` is
--- returned untouched when nothing was seen here.
function S.Overlay(realm, house, own)
  local items = S.Store(realm, house)
  if not items or next(items) == nil then return own end
  local stamp = own and (own.scanId or own.at) or "none"
  local cacheKey = table.concat({ realm, house, tostring(stamp), tostring(own and own.partial), S.revision }, "|")
  local cached = S.cache
  if cached and cached.key == cacheKey then return cached.merged end
  local merged = {}
  if own then for k, v in pairs(own) do merged[k] = v end end
  local copy = {}
  for id, row in pairs(own and own.items or {}) do copy[id] = row end
  local count, since, newest = 0, 0, 0
  local floor = own and own.at or -math.huge
  for id, row in pairs(items) do
    count = count + 1
    if row[6] > newest then newest = row[6] end
    if row[6] > floor then copy[id] = row; since = since + 1 end
  end
  merged.items = copy
  merged.seen = { count = count, since = since, newest = newest }
  if own then
    -- `at` says how fresh the set is (readers that judge age by it); `scanAt` keeps the full scan's own time.
    merged.scanAt = own.scanAt or own.at
    merged.at = math.max(own.at, newest)
  else
    merged.at, merged.house, merged.seenOnly = newest, house, true
  end
  S.cache = { key = cacheKey, merged = merged }
  return merged
end

--- "seen just now", "seen 12 min ago", "seen 3 h ago": the age of one seen row, or nil for a scan row.
function S.Age(row, now)
  local at = type(row) == "table" and row[6]
  if type(at) ~= "number" then return nil end
  local seconds = math.max(0, (now or time()) - at)
  if seconds < 60 then return "seen just now" end
  if seconds < 3600 then return "seen " .. math.floor(seconds / 60) .. " min ago" end
  if seconds < 86400 then return "seen " .. math.floor(seconds / 3600) .. " h ago" end
  return "seen " .. math.floor(seconds / 86400) .. " days ago"
end

--- Forgets this house's seen rows on this realm (a test and reset hook; nothing calls it in play).
function S.Clear(realm, house)
  local houses = EverlootDB and EverlootDB.seenAuctions and EverlootDB.seenAuctions[realm]
  if houses then houses[house] = nil end
  S.revision = S.revision + 1
  S.cache = nil
end

local function onEvent(_, event, arg)
  if event == "ITEM_SEARCH_RESULTS_UPDATED" or event == "ITEM_SEARCH_RESULTS_ADDED" then
    pcall(S.Fold, false, arg)
  elseif event == "COMMODITY_SEARCH_RESULTS_UPDATED" or event == "COMMODITY_SEARCH_RESULTS_ADDED" then
    pcall(S.Fold, true, arg)
  end
end

-- Listens from load: the scans module registers these events when scans are on, and Fold checks the switch itself.
if E.frame then
  for _, event in ipairs({ "ITEM_SEARCH_RESULTS_UPDATED", "ITEM_SEARCH_RESULTS_ADDED",
      "COMMODITY_SEARCH_RESULTS_UPDATED", "COMMODITY_SEARCH_RESULTS_ADDED" }) do
    pcall(E.frame.RegisterEvent, E.frame, event)
  end
  if E.frame.HookScript then E.frame:HookScript("OnEvent", onEvent) end
end
