-- Market and personal observations used by the Auction House workspace.
local E = Everloot
local M = {}
E.AuctionMarket = M

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, value = pcall(fn, ...)
  if ok then return E.Readable(value) end
end

local function number(value)
  value = E.Readable(value)
  if type(value) == "number" and value == value and value >= 0 and value < math.huge then return value end
end

function M.Name(id)
  local name = read(C_Item and C_Item.GetItemInfo or GetItemInfo, id)
  return type(name) == "string" and name ~= "" and name or "Item " .. id
end

local function safe(name) return tostring(name):gsub("|", "||") end
local function text(value) return { text = value, r = 0.8, g = 0.77, b = 0.69 } end
local function heading(value) return { text = value, r = 1, g = 0.82, b = 0 } end
local function money(value) return E.PriceCoinIcons(value) end
local function amount(label, value) return { left = label, right = value } end

-- Read the retained multipart scans for one item. An incomplete or cross-house scan cannot supply a point.
function M.History(realm, house, itemId)
  if not realm or not house then return {} end
  local scans, out = {}, {}
  for _, row in ipairs(E:Rows("auction_snapshot")) do
    if row.realm == realm and row.house == house and type(row.scanId) == "string" and type(row.capturedAt) == "string"
        and number(row.parts) and row.parts >= 1 and row.parts <= 1000 and number(row.part)
        and row.part >= 1 and row.part <= row.parts and type(row.items) == "table" then
      local group = scans[row.scanId]
      if not group then
        group = { at = row.capturedAt, expected = row.parts, count = 0, seen = {} }
        scans[row.scanId] = group
      end
      if group.at ~= row.capturedAt or row.parts ~= group.expected or group.seen[row.part] then group.invalid = true end
      group.count, group.seen[row.part] = group.count + 1, true
      for _, item in ipairs(row.items) do
        if type(item) == "table" and item[1] == itemId and number(item[4]) and item[4] > 0 then group.min = item[4] end
      end
    end
  end
  for _, group in pairs(scans) do
    if not group.invalid and group.count == group.expected and group.min then out[#out + 1] = group end
  end
  table.sort(out, function(a, b) return a.at < b.at end)
  return out
end

function M.SourceCounts(id)
  local found, dropped = E:PublicSources(id), E:DropSources(id)
  local counts = { npc = 0, object = 0, vendor = 0 }
  local seen = { npc = {}, object = {}, vendor = {} }
  for _, row in ipairs(dropped or {}) do
    if not seen[row.kind][row.id] then
      seen[row.kind][row.id], counts[row.kind] = true, counts[row.kind] + 1
    end
  end
  for _, vendor in ipairs(found and found.vendors or {}) do
    if not seen.vendor[vendor] then seen.vendor[vendor], counts.vendor = true, counts.vendor + 1 end
  end
  return counts
end

function M.Details(id, days)
  days = days == 30 and 30 or 7
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local lines = { heading((house and house .. " Auction House" or "Auction House") .. " · prices per unit") }
  local priceLines, entry = E.PriceLines(realm, id)
  for _, line in ipairs(priceLines) do lines[#lines + 1] = line end
  if #priceLines == 0 then lines[#lines + 1] = text(E.PriceMissingNote(realm, entry)) end
  local publicHistory, historyStatus = E:CommunityHistory(realm, id, house)
  if publicHistory then
    local today, top = E.DayNumber(date("!%Y-%m-%d")), 0
    local observations = {}
    for _, point in ipairs(publicHistory) do
      local day = E.DayNumber(point.day)
      if today and today >= day and today - day < days then
        observations[#observations + 1] = point
        top = math.max(top, point.price)
      end
    end
    lines[#lines + 1] = heading("Public daily price · last " .. days .. " days")
    if #observations == 0 then lines[#lines + 1] = text("No public prices in this window.") end
    for _, point in ipairs(observations) do
      local line = amount(point.day .. " · " .. point.reporters .. (point.reporters == 1 and " reporter" or " reporters"), money(point.price))
      if top > 0 then line.bar = point.price / top end
      lines[#lines + 1] = line
    end
  end
  local history = M.History(realm, house, id)
  if #history > 0 then
    lines[#lines + 1] = heading("Lowest observed price • your scans")
    local max = 0
    for _, point in ipairs(history) do max = math.max(max, point.min) end
    for _, point in ipairs(history) do
      local line = amount(point.at:sub(6, 10) .. " " .. point.at:sub(12, 16) .. " UTC", money(point.min))
      line.bar = point.min / max
      lines[#lines + 1] = line
    end
  end
  if E.SalesHistory and realm and house then
    local okSales, sales = pcall(E.SalesHistory.DetailLines, realm, house, id)
    if okSales then for _, line in ipairs(sales) do lines[#lines + 1] = line end end
  end
  local depth = E.CraftingHistory
  local clock = depth and depth.Clock()
  for _, quantity in ipairs({ 20, 100 }) do
    local quote = depth and realm and house and depth.Quote(realm, house, id, quantity, clock)
    if quote and quote.covered and quote.cost then
      lines[#lines + 1] = amount("Cost for " .. quantity .. " at your " .. date("!%b %d %H:%M", quote.at) .. " UTC scan", money(quote.cost))
    end
  end

  local counts = M.SourceCounts(id)
  lines[#lines + 1] = heading("Where to get it")
  if counts.npc + counts.object + counts.vendor > 0 then
    lines[#lines + 1] = text(string.format("%d mobs • %d vendors • %d objects reported", counts.npc, counts.vendor, counts.object))
  end
  local drops, note = E:DropLines(id, true)
  local groups, zones, unknown = {}, {}, {}
  local function source(line, kind, sourceId)
    local zone = kind and sourceId and E.SourceZone(kind, sourceId)
    if not zone then unknown[#unknown + 1] = line; return end
    if not groups[zone] then groups[zone] = {}; zones[#zones + 1] = zone end
    groups[zone][#groups[zone] + 1] = line
  end
  for _, line in ipairs(drops or {}) do source(line, line.sourceKind, line.sourceId) end
  if note then lines[#lines + 1] = text(note) end
  local public = E:PublicSources(id)
  for _, vendor in ipairs(public and public.vendors or {}) do
    local name = (E.SourceName and E:SourceName("npc", vendor)) or public.names["n" .. vendor] or ("NPC " .. vendor)
    source(text("Sold by " .. safe(name)), "npc", vendor)
  end
  table.sort(zones)
  for _, zone in ipairs(zones) do
    lines[#lines + 1] = heading(zone)
    for _, line in ipairs(groups[zone]) do lines[#lines + 1] = line end
  end
  if #unknown > 0 and #zones > 0 then lines[#lines + 1] = heading("Zone unrecorded") end
  for _, line in ipairs(unknown) do lines[#lines + 1] = line end

  local known
  for _, line in ipairs(E:SourceLines(id)) do
    if line.source == "known" then known = line
    elseif line.source ~= "zone" and (line.source ~= "vendor" or counts.vendor == 0) then lines[#lines + 1] = line end
  end

  local personal = E.Ledger and E.ItemActivityLines and E.ItemActivityLines(E.CurrentRealm(), id) or {}
  local bags = E.Inventory and E.Inventory.CurrentBags and E.Inventory.CurrentBags()
  local stock = type(bags) == "table" and number(bags[id])
  if known or #personal > 0 or stock and stock > 0 then
    lines[#lines + 1] = heading("Your characters")
    if known then lines[#lines + 1] = known end
    if stock and stock > 0 then lines[#lines + 1] = text(stock .. " in this character's bags") end
    local units, unit, sales
    if E.Ledger then units, unit, sales = E.Ledger.ItemSales24h(E.CurrentRealm(), M.Name(id)) end
    if units and units > 0 then
      lines[#lines + 1] = text(string.format("Your last 24 h of receipts · %d units in %d %s", units, sales, sales == 1 and "sale" or "sales"))
      lines[#lines + 1] = amount("Average proceeds per unit", money(unit))
    end
    for _, line in ipairs(personal) do lines[#lines + 1] = line end
  end
  return { id = id, item = safe(M.Name(id)), realm = realm, lines = lines, publicHistory = publicHistory,
    pending = historyStatus == "verifying" or entry.status == "verifying" or (drops == nil and note == nil) }
end

-- The Market treemap's category for an item: its class, or for trade goods their subclass; "Other" when unread.
local function categoryOf(id)
  local itemClass = C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant
  if type(itemClass) ~= "function" then return "Other" end
  local ok, _, class, subclass, _, _, classID = pcall(itemClass, id)
  class, subclass, classID = E.Readable(class), E.Readable(subclass), E.Readable(classID)
  if ok and type(class) == "string" and class ~= "" then
    local materials = classID == 7 or class == "Trade Goods"
    return materials and type(subclass) == "string" and subclass ~= "" and subclass or class
  end
  return "Other"
end

function M.Top(filter, query, order)
  local market, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local rows, status, daily = E:CommunityPriceRows(market, house)
  if not rows or status ~= "ready" then return nil, status end
  local tableView = query ~= nil
  local queryId = tableView and tonumber(query)
  query = tableView and query:lower():match("^%s*(.-)%s*$")
  local tiles, sections = {}, {}
  local age = E.DayNumber(date("!%Y-%m-%d"))
  for _, row in ipairs(rows) do
    if row.quantity > 0 then
      local category = (not tableView or filter) and categoryOf(row.id)
      local name = tableView and M.Name(row.id)
      local matches = not tableView or query == "" or row.id == queryId or (not queryId and name:lower():find(query, 1, true))
      if matches and (not filter or filter == category) then
        local day = E.DayNumber(row.day)
        local change
        if row.market and age and day and age >= day and age - day <= E.STALE_DAYS and row.quantity > E.THIN_UNITS then
          if daily then change = daily[row.id]
          elseif row.historical > 0 then change = (row.market - row.historical) / row.historical * 100 end
        end
        if filter or tableView then
          tiles[#tiles + 1] = { id = row.id, category = category, quantity = row.quantity, day = row.day,
            change = change, price = row.market or row.min, name = name and safe(name),
            ask = row.min > 0 and row.min or nil, stale = age and day and age - day > E.STALE_DAYS }
        else
          local section = sections[category]
          if not section then
            section = { category = category, name = safe(category), quantity = 0, comparable = 0, movement = 0 }
            sections[category] = section
            tiles[#tiles + 1] = section
          end
          section.quantity = section.quantity + row.quantity
          if change then
            section.comparable = section.comparable + row.quantity
            section.movement = section.movement + row.quantity * change
          end
        end
      end
    end
  end
  table.sort(tiles, function(a, b)
    if tableView and order == "ask" and a.ask ~= b.ask then
      return (a.ask or math.huge) < (b.ask or math.huge)
    end
    if a.quantity ~= b.quantity then return a.quantity > b.quantity end
    if not filter and not tableView then return a.category < b.category end
    return a.id < b.id
  end)
  local total = #tiles
  if tableView then
    for i = #tiles, 51, -1 do tiles[i] = nil end
  elseif filter then
    for i = #tiles, 19, -1 do tiles[i] = nil end
    for _, tile in ipairs(tiles) do tile.name = safe(M.Name(tile.id)) end
  else
    for _, tile in ipairs(tiles) do
      if tile.comparable > 0 then tile.change = tile.movement / tile.comparable end
    end
  end
  return tiles, status, daily and "day over day" or "versus the 60-day median", total
end

local depth, selected = {}, {}
local DEPTH_TTL = 60

local function variant(key)
  if type(key) ~= "table" then return end
  local id, level, species = number(key.itemID), number(key.itemLevel), number(key.battlePetSpeciesID)
  local suffix = E.Readable(key.itemSuffix)
  if id and id > 0 and level and species and type(suffix) == "number" and math.abs(suffix) <= 2147483647
      and suffix == math.floor(suffix) then
    return string.format("%d:%d:%d:%d", id, level, suffix, species)
  end
end

function M.NativeSelection(house)
  local modes = AuctionHouseFrameDisplayMode
  if not modes or not house then return end
  local mode = read(house.GetDisplayMode, house)
  if modes.ItemBuy and mode == modes.ItemBuy then
    local key = house.ItemBuyFrame and E.Readable(house.ItemBuyFrame.itemKey)
    if type(key) == "table" then return number(key.itemID), false, key end
  elseif modes.CommoditiesBuy and mode == modes.CommoditiesBuy then
    local frame = house.CommoditiesBuyFrame
    if frame then return number(read(frame.GetItemID, frame)), true end
  end
end

function M.ClearDepth()
  depth, selected = {}, {}
end

-- Observe only the complete results for the current native Buy selection. No new search is sent.
function M.RecordDepth(house, commodity, resultKey)
  if not E.auctionHouseOpen or E:Scanning() or not C_AuctionHouse then return end
  local realm, marketHouse = E.CurrentAuctionMarket(), E:MarketHouse()
  if not realm or not marketHouse then return end
  local id, currentCommodity, key = M.NativeSelection(house)
  if not id or currentCommodity ~= commodity then return end
  local identity = commodity and tostring(id) or variant(key)
  local received = commodity and tostring(number(resultKey)) or variant(E.Readable(resultKey))
  if not identity or identity ~= received then return end
  local now = time()
  for k, book in pairs(depth) do
    if book.at + DEPTH_TTL < now then
      depth[k] = nil
      if selected[book.id] == k then selected[book.id] = nil end
    end
  end
  depth[identity], selected[id] = nil, identity
  local searchKey, full, size, result
  if commodity then
    searchKey = id
    full, size, result = C_AuctionHouse.HasFullCommoditySearchResults, C_AuctionHouse.GetNumCommoditySearchResults, C_AuctionHouse.GetCommoditySearchResultInfo
  else
    searchKey = key
    full, size, result = C_AuctionHouse.HasFullItemSearchResults, C_AuctionHouse.GetNumItemSearchResults, C_AuctionHouse.GetItemSearchResultInfo
  end
  if read(full, searchKey) ~= true then return end
  local n = number(read(size, searchKey))
  if not n or n > 1000 then return end
  local rows, seen, minimum, listingMinimum = {}, {}, nil, nil
  for i = 1, n do
    local row = read(result, searchKey, i)
    if type(row) ~= "table" then return end
    if commodity then
      if number(row.itemID) ~= id then return end
    else
      local auctionId = number(row.auctionID)
      if variant(E.Readable(row.itemKey)) ~= identity or not auctionId or auctionId == 0 or seen[auctionId] then return end
      seen[auctionId] = true
    end
    local quantity = number(row.quantity)
    local amount = commodity and row.unitPrice or row.buyoutAmount
    local price = number(amount)
    if not quantity or quantity == 0 or (not price and (commodity or issecretvalue and issecretvalue(amount))) then return end
    if price and price > 0 then
      local unit = commodity and price or price / quantity
      listingMinimum = math.min(listingMinimum or unit, unit)
      local owned = E.Readable(row.containsAccountItem)
      local owner = E.Readable(row.containsOwnerItem)
      if owned == false and owner == false then
        rows[#rows + 1] = { unit = unit, quantity = quantity }
        minimum = math.min(minimum or unit, unit)
      elseif not (owned == true and number(row.totalNumberOfOwners) == 1) then
        -- The client can group a player's stock with other sellers at the same price.
        return
      end
    end
  end
  depth[identity] = { id = id, at = now, realm = realm, house = marketHouse, rows = rows, minimum = minimum,
    listingMinimum = listingMinimum, commodity = commodity }
end

function M.Depth(id, identity)
  local book = depth[identity or selected[id]]
  if book and book.id == id and E.auctionHouseOpen and book.realm == E.CurrentAuctionMarket() and book.house == E:MarketHouse()
      and time() >= book.at and time() - book.at <= DEPTH_TTL then return book end
end

-- A commodity can fill part of a price tier. Item auctions have fixed stacks and need a separate estimate.
local function capQuote(target, book)
  if not book or not book.commodity or not target.max then return end
  local eligible, under, cost = {}, 0, 0
  for _, row in ipairs(book.rows) do
    if row.unit <= target.max then
      eligible[#eligible + 1] = row
      under = under + row.quantity
    end
  end
  table.sort(eligible, function(a, b) return a.unit < b.unit end)
  local quantity = math.min(under, target.want)
  local remaining = quantity
  for _, row in ipairs(eligible) do
    local taken = math.min(remaining, row.quantity)
    cost, remaining = cost + taken * row.unit, remaining - taken
    if remaining == 0 then break end
  end
  return { under = under, quantity = quantity, cost = cost }
end

function M.CapQuote(target)
  return capQuote(target, M.Depth(target.itemId))
end

function M.BuySummary(id, frame)
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local public = E:CommunityPrice(realm, id, house)
  local own = E:OwnScan(realm, house, true)
  local item = own and own.items[id]
  local scanLow = item and number(item[4])
  local selectedId, commodity, key = M.NativeSelection(frame)
  local identity = selectedId == id and (commodity and tostring(id) or variant(key))
  local live = identity and M.Depth(id, identity)
  local lowest, label, observed
  if live and live.listingMinimum then
    lowest, label = math.ceil(live.listingMinimum), "AH low (live)"
  elseif scanLow and scanLow > 0 and (not public or public.min == 0 or date("!%Y-%m-%d", item[6] or own.scanAt or own.at) >= public.day) then
    local minutes = math.max(0, math.floor((time() - (item[6] or own.scanAt or own.at)) / 60))
    lowest, label = scanLow, item[6] and "AH low (seen)" or own.partial and "AH low (sample)" or "AH low (scan)"
    observed = minutes < 60 and minutes .. "m ago" or math.floor(minutes / 60) .. "h ago"
  elseif public and public.min > 0 then
    lowest, label, observed = public.min, "AH low (shared)", E.ShortDay(public.day) or public.day
  end
  return {
    realm = realm, house = house, estimate = public and public.market and money(public.market),
    day = public and (E.ShortDay(public.day) or public.day),
    historical = public and public.historical > 0 and money(public.historical),
    lowest = lowest and money(lowest), lowLabel = label, lowObserved = observed,
  }
end

local function identityForKey(key)
  if not C_AuctionHouse or type(key) ~= "table" then return end
  local id = number(key.itemID)
  if not id or id == 0 then return end
  local info = read(C_AuctionHouse.GetItemKeyInfo, key)
  local commodity = type(info) == "table" and E.Readable(info.isCommodity)
  if commodity == true then return id, tostring(id), true end
  if commodity == false then return id, variant(key), false end
end

local function depthForKey(key)
  local id, identity = identityForKey(key)
  if identity then return M.Depth(id, identity) end
end

function M.PostingIdentity(location)
  if not C_AuctionHouse then return end
  return identityForKey(read(C_AuctionHouse.GetItemKeyFromItem, location))
end

function M.PostingDepth(location)
  if not C_AuctionHouse then return end
  return depthForKey(read(C_AuctionHouse.GetItemKeyFromItem, location))
end

function M.Owned(captureOnly)
  if not C_AuctionHouse then return end
  local rows = read(C_AuctionHouse.GetOwnedAuctions)
  if type(rows) ~= "table" then return nil end
  local auctions, intact = {}, true
  local active = Enum and Enum.AuctionStatus and Enum.AuctionStatus.Active or 0
  if captureOnly and #rows > 500 then return nil end
  for _, row in ipairs(rows) do
    row = E.Readable(row)
    local key = type(row) == "table" and E.Readable(row.itemKey)
    local id = type(key) == "table" and number(key.itemID)
    local quantity = id and number(row.quantity)
    local status = id and number(row.status)
    -- AuctionStatus.Active is zero in Forever; sold rows can still be present in the native list.
    if type(status) ~= "number" or (status == active and
      (not id or id < 1 or id > 2000000000 or id % 1 ~= 0 or not quantity or quantity < 1 or quantity % 1 ~= 0)) then intact = false end
    if id and id > 0 and quantity and quantity > 0 and status == active then
      local price, seconds = number(row.buyoutAmount), number(row.timeLeftSeconds)
      if captureOnly then
        if price and (price < 0 or price > 9007199254740991 or price % 1 ~= 0) then price = nil end
        if seconds and (seconds < 0 or seconds > 7 * 86400 or seconds % 1 ~= 0) then seconds = nil end
      end
      local unit = price and price / quantity
      auctions[#auctions + 1] = { id = id, name = M.Name(id), quantity = quantity, buyout = price,
        seconds = seconds, competition = not captureOnly and unit and unit > 0 and depthForKey(key) or nil, unit = unit }
    end
  end
  table.sort(auctions, function(a, b)
    if a.seconds ~= b.seconds then return (a.seconds or math.huge) < (b.seconds or math.huge) end
    return a.name < b.name
  end)
  return auctions, read(C_AuctionHouse.HasFullOwnedAuctionResults), intact
end

--- Save the list WoW already delivered. The visited house describes the observation, not the origin of each lot.
function M.ObserveOwned()
  local house = E.auctionHouseKind
  if not EverlootDB or not E.auctionHouseOpen or (house ~= "Alliance" and house ~= "Horde" and house ~= "Neutral")
    or not E:IsEnabled("auctions") or not E:IsEnabled("gold") then return end
  local owner = E.CharacterKey()
  if not owner then return end
  local rows, complete, intact = M.Owned(true)
  if not rows or complete ~= true or not intact then return end
  local items = {}
  for _, row in ipairs(rows) do
    items[#items + 1] = { itemId = row.id, name = row.name, quantity = row.quantity,
      buyout = row.buyout, seconds = row.seconds }
  end
  EverlootDB.ownedListings = EverlootDB.ownedListings or {}
  EverlootDB.ownedListings[owner] = { observedAt = time(), visitedHouse = house, items = items }
end

function M.RefreshOwned()
  if not C_AuctionHouse or type(C_AuctionHouse.QueryOwnedAuctions) ~= "function" then
    return "Open Blizzard's Auctions tab to refresh your listings."
  end
  local ready = read(C_AuctionHouse.IsThrottledMessageSystemReady)
  if ready ~= true or not E.auctionHouseOpen or E:Scanning() or E.Shopping.Waiting() then
    return "The auction house is busy. Try again when it finishes."
  end
  if not pcall(C_AuctionHouse.QueryOwnedAuctions, {}) then return "WoW could not refresh your listings." end
  return "Waiting for WoW to refresh your listings."
end

function M.Sniper()
  local rows = {}
  local list = E.Shopping.Active()
  for _, target in ipairs(list and list.items or {}) do
    if target.max then
      local found = E.Shopping.Found(target.itemId)
      local fresh = found and found.at and time() - found.at >= 0 and time() - found.at <= 60
      local book, under = M.Depth(target.itemId), 0
      local cap = capQuote(target, book)
      if book and not cap then
        for _, row in ipairs(book.rows) do if row.unit <= target.max then under = under + row.quantity end end
      end
      rows[#rows + 1] = { target = target, found = fresh and found, match = fresh and found.min ~= nil and found.min <= target.max or false,
        book = book, under = under, cap = cap }
    end
  end
  table.sort(rows, function(a, b)
    if a.match ~= b.match then return a.match end
    if a.match and a.found.min / a.target.max ~= b.found.min / b.target.max then
      return a.found.min / a.target.max < b.found.min / b.target.max
    end
    return a.target.itemId < b.target.itemId
  end)
  return rows
end

-- Deals: the thresholds from the 12/03 research (#1285): at least 40% under the house's market value, and at least
-- 10s saved per unit after the house's cut.
M.DEALS_UNDER = 0.40
M.DEALS_FLOOR = 1000

--- Items in the player's latest scan of this house whose cheapest buyout sits at least 40% under the Everloot market
--- value for the same house and saves at least 10s each after the cut: { id, name, category, min, market, discount,
--- save, reporters, day }, the deepest discount first. A market value that is missing, thin (5 units or fewer) or
--- older than two days is skipped. With `filter`, one Market category. Also returns the scan (nil without one), the
--- house's cut and the categories with deals and their counts. Reads the scan and the price file only.
function M.Deals(filter)
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local own = realm and house and E:OwnScan(realm, house, true)
  if not own then return nil end
  local cut = E.SellCheck and E.SellCheck.Cut(house) or 0.05
  local today = E.DayNumber(date("!%Y-%m-%d"))
  local rows, counts = {}, {}
  for id, item in pairs(own.items) do
    local min = number(item[4])
    local price = min and min > 0 and E:CommunityPrice(realm, id, house)
    local day = price and E.DayNumber(price.day)
    if price and price.market and price.market > 0 and price.quantity > E.THIN_UNITS
        and day and today and today >= day and today - day <= E.STALE_DAYS
        and min <= price.market * (1 - M.DEALS_UNDER) then
      local save = math.floor(price.market * (1 - cut)) - min
      if save >= M.DEALS_FLOOR then
        local category = categoryOf(id)
        counts[category] = (counts[category] or 0) + 1
        if not filter or filter == category then
          rows[#rows + 1] = { id = id, category = category, min = min, market = price.market, save = save,
            discount = 1 - min / price.market, reporters = price.reporters, day = price.day }
        end
      end
    end
  end
  table.sort(rows, function(a, b)
    if a.discount ~= b.discount then return a.discount > b.discount end
    return a.id < b.id
  end)
  for _, row in ipairs(rows) do row.name = M.Name(row.id) end
  local categories = {}
  for name, count in pairs(counts) do categories[#categories + 1] = { name = name, count = count } end
  table.sort(categories, function(a, b) return a.name < b.name end)
  return rows, own, cut, categories
end

-- The Market table and Deals pages, written once for the auction tab and the Everloot window's Market page. `act`
-- holds what a click does there: sort(), open(id), category(name or nil), and buy(row) only where Buy can open.
local function entry(label, callback, detail)
  return { text = label, action = callback, detail = detail, listRow = detail ~= nil }
end

--- This house's market list as { item, realm, guide, lines }, and the price file's status. `filter` is one category.
function M.TablePage(query, order, act, filter)
  query = query or ""
  local tiles, status, comparison, total = M.Top(filter, query, order)
  local title = "Market table · " .. (filter and safe(filter) or E:MarketHouse() or "Auction House")
  if not tiles then
    return { item = title, lines = { { text = status == "verifying" and "Checking the market price file…"
      or "No shared prices for this auction house. Refresh prices in Everloot Desktop, then reload." } } }, status
  end
  local lines = { { text = "Every item with listings recorded for this house, sorted by listed units or lowest ask. Click an item for its history." },
    entry(order == "ask" and "Sort by listed units" or "Sort by lowest ask", act.sort) }
  if #tiles == 0 then
    lines[3] = { text = query == "" and "No listings recorded for this house yet."
      or ("No matching items for \"" .. query:gsub("|", "||") .. "\" in this house's snapshot.") }
  end
  for _, item in ipairs(tiles) do
    local ask = item.ask and E.PriceCoinIcons(item.ask) or "No ask"
    local change = item.change and string.format("%+.1f%%", item.change) or "unavailable"
    local date = (E.ShortDay(item.day) or item.day) .. (item.stale and " (old)" or "")
    local detail = table.concat({ E.ListedCount(item.quantity) .. " listed", ask, change, date }, " · ")
    lines[#lines + 1] = entry(item.name, function() act.open(item.id) end, detail)
  end
  local guide = "Units listed · Lowest ask each · Change " .. comparison .. " · Snapshot date"
  if total > #tiles then guide = guide .. " · " .. #tiles .. " of " .. total end
  return { item = title, realm = E.CurrentAuctionMarket(), guide = guide, lines = lines }, status
end

-- At most this many deals on the page.
local DEALS_SHOWN = 30

--- The scan's items well under this house's market value, the deepest discount first, with the Market treemap's
--- categories to narrow them, and the category used: one with no deals left falls back to all of them.
function M.DealsPage(filter, act)
  local rows, own, cut, categories = M.Deals(filter)
  if rows and filter and #rows == 0 then
    filter = nil
    rows, own, cut, categories = M.Deals()
  end
  if not own then
    return { item = "Deals", lines = { { text = "Scan this auction house first. Deals compares the buyouts in your latest scan with Everloot's market value for this house." } } }, filter
  end
  local guide = string.format("%d%% or more under market value · %s or more saved after the %d%% cut · %s %s",
    math.floor(M.DEALS_UNDER * 100 + 0.5), E.Coins(M.DEALS_FLOOR), math.floor(cut * 100 + 0.5),
    own.seenOnly and "your searches," or own.partial and "partial sample, not a full scan," or "your scan",
    date("%H:%M", own.scanAt or own.at))
  local lines = {}
  if filter then
    lines[#lines + 1] = entry("All categories", function() act.category(nil) end)
  elseif #categories > 1 then
    for _, category in ipairs(categories) do
      lines[#lines + 1] = entry(category.name:gsub("|", "||") .. " · " .. category.count, function() act.category(category.name) end)
    end
  end
  if #rows == 0 then
    lines[#lines + 1] = { text = "No deals in this scan. Only items with a current Everloot market value for this house are compared." }
  end
  for i = 1, math.min(#rows, DEALS_SHOWN) do
    local row = rows[i]
    local name = E.Shopping.Shown(row.name)
    lines[#lines + 1] = { text = string.format("%s · %d%% under · %s each, market %s · you save %s each after the cut · %d %s, %s",
      name, math.floor(row.discount * 100), E.Coins(row.min), E.Coins(row.market), E.Coins(row.save),
      row.reporters, row.reporters == 1 and "reporter" or "reporters", E.ShortDay(row.day) or row.day) }
    if act.buy then lines[#lines + 1] = entry("Open " .. name .. " in Buy", function() act.buy(row) end) end
  end
  if #rows > DEALS_SHOWN then
    lines[#lines + 1] = { text = string.format("Showing the first %d of %d deals.", DEALS_SHOWN, #rows) }
  end
  lines[#lines + 1] = { text = "Buyouts are asking prices from your scan; they may be gone. Nothing is bought for you." }
  return { item = "Deals · " .. (filter and filter:gsub("|", "||") or (E:MarketHouse() or "Auction House")), guide = guide, lines = lines }, filter
end
