-- Shopping lists: named lists of items the player wants to buy, each with a wanted count and an optional most they
-- will pay per unit. Saved in this install's file only (EverlootDB.shopping), never uploaded, and capped so the file
-- stays small. The Everloot tab at the auction house (modules/auctiontab.lua) shows the active list and searches one
-- item per press; the Professions tab's what-to-buy list adds a recipe's reagents. Wanted counts are the player's own
-- numbers. Recipe plans are a separate source and read current bags ephemerally; banks are not counted.
--
-- A search is one browse query, the call the price scan's fallback already makes (C_AuctionHouse.SendBrowseQuery),
-- sent only from the player's press, only when the client says its throttled message system is ready, and never while
-- a price scan or an earlier search is waiting. Its first page of results gives the lowest buyout and how many are
-- listed. Nothing here posts, bids or buys.
--
-- A second search source, chosen by the player and never merged with the lists: the character recipe plans
-- (crafting_plan.lua). S.PlanView() works the plan out now, with the owner's own bags counted once for this character
-- only; Search needed searches the next needed item through the same one-item search. Each search remembers the
-- context it was sent in (character, realm, house, source and, for plans, the owner and plan revision): a reply that
-- arrives after any of them changed is ignored, and the query it answers still blocks the next one until that reply,
-- a failure or the timeout. Reopening the house does not release an unanswered query early.
--
-- A whole list at once: S.SearchList queues every item of a list through the same one-item search, one query at a
-- time (the page's Search list). The profession window's recipe panel (native_crafting.lua) uses it too: S.SearchRecipe
-- makes or replaces a list named after the recipe, with its reagents for the count and the crafted item, and searches
-- it; S.Recipe then gives the page the materials, the sale and the profit after the house's cut from this session's
-- finds.

local E = Everloot
local S = {}
E.Shopping = S

S.MAX_LISTS = 10        -- lists per install
S.MAX_ITEMS = 50        -- items per list
S.MAX_NAME = 24         -- characters in a list's name
S.MAX_WANT = 9999       -- the largest wanted count
S.MAX_COPPER = 99999999999 -- 9,999,999g 99s 99c: the largest max price
S.WAIT = 10             -- seconds a search waits for its results before the player may press again
S.MORE_PAGES = 3        -- the most further pages a search asks the house for when its first page is not complete
S.DEFAULT_NAME = "Shopping"
S.CAPS = "Up to 10 lists of 50 items each, kept in this install's saved file only."
S.WATCH_AGE = 3600

local found = {}   -- [itemId] = { min, quantity, at, realm, house } or { none = true, ... }: this session's, never saved
local pending      -- { itemId, name, at, token, pages, more?, stale?, closed? } while a search waits for its results
local lastReply    -- { name, rows, full, at }: the last reply a search read, for /everloot status
local sequence     -- { token, done = { [itemId] = true } }: the items Search needed already searched
local viewCache    -- { key, at, plan }: the last plan view, worked out again when anything it depends on changes
S.message = nil    -- what the last search said, for the panel
S.source = "manual" -- what the shopping page shows and searches: 'manual' (the lists) or 'plan' (recipe plans)
S.planOwner = nil  -- whose recipe plans the page shows; this character unless the player picked another
S.VIEW_SECONDS = 30 -- the longest a plan view is reused while nothing it depends on changes (prices can)

local function readable(v)
  if E.Readable then return E.Readable(v) end
  return v
end

local function clamp(n, lo, hi) return math.max(lo, math.min(hi, n)) end

--- A name as text on screen: its pipes doubled, so a name never starts a colour or texture escape. Searches and item
--- lookups keep the name as it is.
function S.Shown(text) return (tostring(text):gsub("|", "||")) end

local function cleanName(name)
  if type(name) ~= "string" then return nil end
  name = name:gsub("|", ""):gsub("^%s+", ""):gsub("%s+$", "")
  name = name:sub(1, S.MAX_NAME):gsub("%s+$", "")
  return name ~= "" and name or nil
end

-- One saved item, or nil when it cannot be one.
local function cleanItem(it)
  if type(it) ~= "table" or type(it.itemId) ~= "number" or it.itemId < 1 or it.itemId ~= math.floor(it.itemId) then return nil end
  local want = type(it.want) == "number" and clamp(math.floor(it.want), 1, S.MAX_WANT) or 1
  local max = type(it.max) == "number" and it.max >= 1 and math.min(math.floor(it.max), S.MAX_COPPER) or nil
  local name = type(it.name) == "string" and it.name ~= "" and it.name:sub(1, 64) or nil
  return { itemId = it.itemId, want = want, max = max, name = name }
end

-- The recipe a list was made for (S.PutRecipeList), or nil when it cannot be one: the crafted item, the craft count
-- and what one craft makes, so the page can say what the list's items cost against what the craft sells for.
local function cleanRecipe(r)
  if type(r) ~= "table" or type(r.crafts) ~= "number" then return nil end
  local out = { crafts = clamp(math.floor(r.crafts), 1, S.MAX_WANT) }
  if type(r.product) == "number" and r.product >= 1 then out.product = math.floor(r.product) end
  if type(r.id) == "number" then out.id = r.id end
  if type(r.name) == "string" and r.name ~= "" then out.name = r.name:sub(1, 64) end
  if type(r.minimum) == "number" and type(r.maximum) == "number" and r.minimum >= 1 and r.maximum >= r.minimum then
    out.minimum, out.maximum = math.floor(r.minimum), math.floor(r.maximum)
  end
  return out
end

--- The saved lists, checked against the caps when the saved file loads and whenever it is replaced (a hand-edited
--- file is trimmed, never trusted): { lists = { { name, items = { { itemId, want, max, name } }, recipe? } }, active }.
function S.DB()
  if type(EverlootDB) ~= "table" then return { lists = {}, active = 0 } end
  local db = EverlootDB.shopping
  if S.checked == db and type(db) == "table" then return db end
  db = type(db) == "table" and db or {}
  local lists = {}
  for _, l in ipairs(type(db.lists) == "table" and db.lists or {}) do
    local name = type(l) == "table" and cleanName(l.name)
    if name and #lists < S.MAX_LISTS then
      local items, seen = {}, {}
      for _, it in ipairs(type(l.items) == "table" and l.items or {}) do
        local item = cleanItem(it)
        if item and not seen[item.itemId] and #items < S.MAX_ITEMS then seen[item.itemId] = true; items[#items + 1] = item end
      end
      lists[#lists + 1] = { name = name, items = items, recipe = cleanRecipe(l.recipe) }
    end
  end
  local active = type(db.active) == "number" and math.floor(db.active) or 1
  db = { lists = lists, active = #lists == 0 and 0 or clamp(active, 1, #lists) }
  EverlootDB.shopping = db
  S.checked = db
  return db
end

--- The active list, or nil when there is none.
function S.Active()
  local db = S.DB()
  return db.lists[db.active], db.active
end

--- Makes the list at `index` active (wrapping past either end).
function S.Select(index)
  local db = S.DB()
  if #db.lists == 0 then return false end
  db.active = (math.floor(index) - 1) % #db.lists + 1
  return true
end

--- A new list, made active. Returns the list, or nil and why not.
function S.Create(name)
  local db = S.DB()
  name = cleanName(name)
  if not name then return nil, "Type a name for the list." end
  if #db.lists >= S.MAX_LISTS then return nil, "You have " .. S.MAX_LISTS .. " lists, the most Everloot keeps: delete one first." end
  for _, l in ipairs(db.lists) do
    if l.name:lower() == name:lower() then return nil, "A list is already called " .. l.name .. "." end
  end
  db.lists[#db.lists + 1] = { name = name, items = {} }
  db.active = #db.lists
  return db.lists[#db.lists]
end

function S.Rename(name)
  local list = S.Active()
  name = cleanName(name)
  if not list then return false, "No list to rename." end
  if not name then return false, "Type the new name." end
  for _, l in ipairs(S.DB().lists) do
    if l ~= list and l.name:lower() == name:lower() then return false, "A list is already called " .. l.name .. "." end
  end
  list.name = name
  return true
end

--- Deletes the active list; the one before it becomes active.
function S.Delete()
  local db = S.DB()
  local list, index = S.Active()
  if not list then return false, "No list to delete." end
  table.remove(db.lists, index)
  db.active = #db.lists == 0 and 0 or clamp(index - 1, 1, #db.lists)
  return true, "Deleted " .. list.name .. "."
end

local function find(list, itemId)
  for i, it in ipairs(list.items) do if it.itemId == itemId then return it, i end end
end

-- Shopping alerts: what the player's own completed scan saw at or under a list's max price. The scan keeps each
-- list item's lowest price for that house, for an hour (EverlootDB.shoppingWatches, never uploaded); whether that is a
-- match is worked out from the lists as they are now, so an edited or removed target changes its alert at once.

--- Whether shopping alerts are on (the switch Shopping alerts; on until the player turns it off).
function S.AlertsOn() return type(EverlootDB) == "table" and EverlootDB.shoppingAlerts ~= false end

--- Forgets every kept scan price, and with them every alert.
function S.ClearAlerts()
  if type(EverlootDB) == "table" then EverlootDB.shoppingWatches = nil end
  S.heldAlert = nil
  S.watchRevision = (S.watchRevision or 0) + 1
end

-- The kept prices of one house while they are under an hour old, or nil.
local function watchScan(key)
  local saved = type(EverlootDB) == "table" and EverlootDB.shoppingWatches
  local kept = type(saved) == "table" and saved[key]
  if type(kept) ~= "table" or type(kept.at) ~= "number" or type(kept.matches) ~= "table" then return nil end
  local age = time() - kept.at
  if not (age >= 0 and age <= S.WATCH_AGE) then return nil end
  return kept
end

-- A kept price is whole copper above zero. Anything else is a damaged file and reads as no price.
local function watchPrice(kept, itemId)
  local match = kept.matches[itemId]
  local price = type(match) == "table" and match.price
  if type(price) == "number" and price > 0 and price % 1 == 0 then return price end
end

-- One entry per item whose kept price meets at least one list's max, in list order, with every list that has a max.
local function matched(kept)
  local rows, byItem = {}, {}
  for _, list in ipairs(S.DB().lists) do
    for _, item in ipairs(list.items) do
      local price = item.max and watchPrice(kept, item.itemId)
      if price then
        local row = byItem[item.itemId]
        if not row then
          row = { itemId = item.itemId, saved = item.name, price = price, at = kept.at, met = 0, lists = {} }
          byItem[item.itemId] = row
          rows[#rows + 1] = row
        end
        row.saved = row.saved or item.name
        local met = price <= item.max
        if met then row.met = row.met + 1 end
        row.lists[#row.lists + 1] = { name = list.name, max = item.max, met = met }
      end
    end
  end
  local out = {}
  for _, row in ipairs(rows) do if row.met > 0 then out[#out + 1] = row end end
  return out
end

--- Keeps a completed scan's lowest price per unit for every item on any list. Returns how many matches it found that
--- were not already showing, and how many there are in all; nil when the scan is not kept.
function S.RecordWatchScan(realm, house, at, listings)
  if not S.AlertsOn() or not realm or not house or time() - at > S.WATCH_AGE or time() < at then return end
  local key = realm .. "|" .. house
  local previous = watchScan(key)
  if previous and at <= previous.at then return end
  local matches, any = {}, false
  for _, list in ipairs(S.DB().lists) do
    for _, item in ipairs(list.items) do
      any = true
      if not matches[item.itemId] then
        local price
        for _, listing in ipairs(listings[item.itemId] or {}) do
          local unit = math.ceil(listing[3] / listing[2])
          price = math.min(price or unit, unit)
        end
        if price then matches[item.itemId] = { price = price, at = at } end
      end
    end
  end
  if not any and not previous then return end
  local showing = {}
  for _, row in ipairs(previous and matched(previous) or {}) do showing[row.itemId] = true end
  local saved = {}
  for other in pairs(type(EverlootDB.shoppingWatches) == "table" and EverlootDB.shoppingWatches or {}) do
    saved[other] = watchScan(other)
  end
  saved[key] = { at = at, matches = matches }
  EverlootDB.shoppingWatches = saved
  S.watchRevision = (S.watchRevision or 0) + 1
  local rows, added = matched(saved[key]), 0
  for _, row in ipairs(rows) do if not showing[row.itemId] then added = added + 1 end end
  return added, #rows
end

--- The one chat line about a scan's matches. In combat it waits for the fight to end, and is dropped when nothing
--- matches any more by then.
function S.AnnounceAlerts(realm, house)
  S.heldAlert = nil
  if type(InCombatLockdown) == "function" then
    local ok, fighting = pcall(InCombatLockdown)
    if ok and readable(fighting) then S.heldAlert = { realm = realm, house = house }; return end
  end
  local kept = S.AlertsOn() and watchScan(realm .. "|" .. house)
  local count = kept and #matched(kept) or 0
  if count == 0 then return end
  print(string.format("Everloot: Shopping alerts: your %s scan saw %d shopping %s at or under your maximum. %s", house, count,
    count == 1 and "target" or "targets", E:IsEnabled("window") and "Open the Everloot window, Shopping, to read more."
      or "The Shopping page that lists them needs the Everloot window, which is off in /everloot options."))
end

--- What the player's scans of the last hour saw at or under a list's max, one row per item and house:
--- { itemId, name, price, at, realm, house, current, lists = { { name, max, met } } }. `current` is only for the house
--- whose prices this character sees now; another house on this realm comes after it, and another realm never. The
--- second value is the current house, nil when it cannot be read.
function S.Alerts()
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  if not S.AlertsOn() then return {}, house end
  local realms = {}
  if realm then realms[realm] = true end
  -- Away from the auctioneer a scan of a regional market can be of a house that is not this character's own.
  if not E.LiveRealm() then
    local market = E.ForeverAuctionMarket()
    if market then realms[market] = true end
  end
  local scans = {}
  for key in pairs(type(EverlootDB.shoppingWatches) == "table" and EverlootDB.shoppingWatches or {}) do
    local keptRealm, keptHouse = tostring(key):match("^(.*)|([^|]+)$")
    local kept = keptRealm and realms[keptRealm] and watchScan(key)
    if kept then
      scans[#scans + 1] = { realm = keptRealm, house = keptHouse, kept = kept,
        current = keptRealm == realm and keptHouse == house }
    end
  end
  table.sort(scans, function(a, b)
    if a.current ~= b.current then return a.current end
    if a.house ~= b.house then return a.house < b.house end
    return a.realm < b.realm
  end)
  local out = {}
  for _, scan in ipairs(scans) do
    for _, row in ipairs(matched(scan.kept)) do
      row.realm, row.house, row.current = scan.realm, scan.house, scan.current
      row.name = S.ItemName(row.itemId, row.saved) or ("Item " .. row.itemId)
      out[#out + 1] = row
    end
  end
  return out, house
end

--- The current house's kept price for one shopping target when it is at or under that target's max: { price, at }.
function S.ScanAlert(item)
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local kept = S.AlertsOn() and realm and house and watchScan(realm .. "|" .. house)
  local price = kept and item.max and watchPrice(kept, item.itemId)
  if price and price <= item.max then return { price = price, at = kept.at } end
end

-- The active list, made when there is none, so the first item added always has somewhere to go.
local function activeOrNew()
  local list = S.Active()
  if list then return list end
  return S.Create(S.DEFAULT_NAME)
end

--- Adds an item to the active list, or sets its wanted count and max price when it is already there. `max` is copper
--- per unit or nil for no limit. Returns the item, or nil and why not.
function S.Set(itemId, want, max, name)
  local list, why = activeOrNew()
  if not list then return nil, why end
  local item = cleanItem({ itemId = itemId, want = want, max = max, name = name })
  if not item then return nil, "Type an item's name or id, or shift-click an item." end
  local have = find(list, item.itemId)
  if have then
    have.want, have.max, have.name = item.want, item.max, item.name or have.name
    return have
  end
  if #list.items >= S.MAX_ITEMS then return nil, list.name .. " holds " .. S.MAX_ITEMS .. " items, the most a list keeps." end
  list.items[#list.items + 1] = item
  return item
end

function S.Remove(itemId)
  local list = S.Active()
  if not list then return false end
  local _, index = find(list, itemId)
  if not index then return false end
  table.remove(list.items, index)
  return true
end

--- Adds a recipe's reagents for `crafts` crafts to the active list (made when there is none): each part is
--- { id, item, count }, as the Professions tab's what-to-buy list has them. An item already on the list wants more;
--- its max price stays. A reagent without a known item id is skipped and counted. Returns added, skipped, full and the
--- sentence to show.
function S.AddReagents(parts, crafts)
  local list, why = activeOrNew()
  if not list then return 0, 0, false, why end
  crafts = math.max(1, math.floor(tonumber(crafts) or 1))
  local added, skipped, full = 0, 0, false
  for _, part in ipairs(type(parts) == "table" and parts or {}) do
    local count = type(part.count) == "number" and part.count * crafts or 0
    if type(part.id) ~= "number" or count < 1 then
      skipped = skipped + 1
    else
      local have = find(list, part.id)
      if have then
        have.want = math.min(S.MAX_WANT, have.want + count)
        added = added + 1
      elseif #list.items < S.MAX_ITEMS then
        list.items[#list.items + 1] = cleanItem({ itemId = part.id, want = count, name = part.item })
        added = added + 1
      else
        full = true
        skipped = skipped + 1
      end
    end
  end
  local said = "Added " .. added .. (added == 1 and " reagent" or " reagents") .. " to " .. list.name .. "."
  if full then said = said .. " The list is full (" .. S.MAX_ITEMS .. " items): some were not added." end
  if skipped > 0 and not full then
    said = said .. " " .. skipped .. " without a known item id " .. (skipped == 1 and "was" or "were") .. " not added."
  end
  return added, skipped, full, said
end

--- Copper from what the player typed: "1g 50s 3c", any of the three, or a plain number of gold ("2", "1.5").
--- Blank is no max (nil, true); anything else unreadable is nil, false.
function S.ParseMoney(text)
  if type(text) ~= "string" then return nil, true end
  text = text:lower():gsub("^%s+", ""):gsub("%s+$", "")
  if text == "" then return nil, true end
  local plain = tonumber(text)
  if plain then
    if plain < 0.00005 then return nil, false end
    return math.min(math.floor(plain * 10000 + 0.5), S.MAX_COPPER)
  end
  local total, rest = 0, text
  for amount, unit in text:gmatch("(%d+)%s*([gsc])") do
    total = total + tonumber(amount) * (unit == "g" and 10000 or unit == "s" and 100 or 1)
  end
  rest = rest:gsub("%d+%s*[gsc]", ""):gsub("[%s,]", "")
  if rest ~= "" or total < 1 then return nil, false end
  return math.min(total, S.MAX_COPPER)
end

--- An amount as the window writes a list cell (with coin icons), or as the site writes it without the window file.
function S.Money(copper)
  local W = E.Window
  if W and W.MoneyShort then return W.MoneyShort(copper) end
  return E.Coins(math.floor(copper))
end

--- The price file's market value for one item ({ market, day }), or nil: no file, still being checked, failed, or no
--- market value recorded for the item.
function S.Market(itemId)
  local realm = E.CurrentAuctionMarket()
  local row = realm and E.CommunityPrice and E:CommunityPrice(realm, itemId)
  if row and row.market then return { market = row.market, day = row.day } end
end

local function plural(n, word) return n .. " " .. word .. (n == 1 and "" or "s") end

--- How old an item's market value is, from its newest public day: "today", "3 d". Older than E.STALE_DAYS is stale.
function S.Age(day)
  local today, then_ = E.DayNumber and E.DayNumber(date("!%Y-%m-%d")), E.DayNumber and E.DayNumber(day or "")
  if not today or not then_ then return "age unknown", true end
  local days = math.max(0, today - then_)
  return days == 0 and "today" or (days .. " d"), days > (E.STALE_DAYS or 2)
end

--- One line on where the market values come from and how old the file is, and whether to warn.
function S.FileLine()
  local realm = E.CurrentAuctionMarket()
  if type(EverlootPricesDB) ~= "table" or not realm or not E.PriceFile then
    return "Market: no price file in the game yet. The Everloot Desktop App writes it, then /reload.", false
  end
  local file = E:PriceFile(realm)
  if file.status == "verifying" then return "Market: checking the price file...", false end
  if file.status == "bad" then
    -- No block for this house, an older realm-only file, or a character whose house is unknown: said as the price
    -- command says it (prices.lua). An older file needs the player to refresh it, so it warns.
    if file.silent then return "Market: " .. E.PriceMissingNote(realm, file), file.legacy == true end
    return "Market: the price file failed its checksum and is not used.", true
  end
  local where = (type(file.house) == "string" and file.house or "this") .. " auction house"
  local today, built = E.DayNumber(date("!%Y-%m-%d")), E.DayNumber(file.asOf or "")
  if not today or not built then return "Market: from the price file, " .. where .. "; when it was built is unknown.", true end
  local days = math.max(0, today - built)
  local age = days == 0 and "today" or (plural(days, "day") .. " ago")
  local stale = days > (E.STALE_DAYS or 2)
  return "Market: price file built " .. file.asOf:sub(1, 10) .. " (" .. age .. "), " .. where
    .. (stale and ". OLD FILE: the Everloot Desktop App refreshes it." or "; each value's age beside it."), stale
end

-- Searching ------------------------------------------------------------------------------------------------------

--- The item's name as the client has it, else the name the list saved, else nil.
function S.ItemName(itemId, saved)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) == "function" then
    local ok, name = pcall(info, itemId)
    name = ok and readable(name)
    if type(name) == "string" and name ~= "" then return name end
  end
  return type(saved) == "string" and saved ~= "" and saved or nil
end

-- The three calls a search needs, named one by one (gold_contract.py forbids indexing the namespace by a name).
local function canSearch()
  return type(C_AuctionHouse) == "table" and type(C_AuctionHouse.SendBrowseQuery) == "function"
    and type(C_AuctionHouse.GetBrowseResults) == "function" and type(C_AuctionHouse.IsThrottledMessageSystemReady) == "function"
end

--- True when this client has the calls a search needs.
function S.CanSearch() return canSearch() end

local function say(text)
  S.message = text
  return text
end

--- This session's search result for one item in this house: { min, quantity, at } or { none = true, at }, or nil.
function S.Found(itemId)
  local f = found[itemId]
  if f and f.realm == E.CurrentAuctionMarket() and f.house == (E.MarketHouse and E:MarketHouse() or nil) then return f end
end

--- True while a search for the current context waits for its results.
function S.Pending() return pending ~= nil and not pending.stale end

--- An unanswered query still occupies the browse channel after its screen closes or its context changes.
function S.Waiting() return pending ~= nil and time() - pending.at < S.WAIT end

--- What a search's reply must still match to be shown: character, realm, house, source and, for recipe plans, whose
--- plan and its revision.
function S.Token()
  local CP = E.CraftingPlan
  local parts = { tostring(E.CharacterKey and E.CharacterKey() or nil), tostring(E.CurrentAuctionMarket()),
    tostring(E.MarketHouse and E:MarketHouse() or nil), S.source, tostring(S.contextRevision or 0) }
  if S.source == "plan" then
    parts[#parts + 1] = tostring(S.planOwner)
    parts[#parts + 1] = tostring(CP and CP.revision)
  end
  return table.concat(parts, "|")
end

--- A plan or source change: queued plan searches start over and a plan's Buy context is cleared. An outstanding query
--- is not released: its reply is ignored when it comes (S.Token no longer matches).
function S.Invalidate(why)
  S.contextRevision = (S.contextRevision or 0) + 1
  sequence, viewCache = nil, nil
  if S.OnInvalidate then pcall(S.OnInvalidate, why) end
end

--- Shows and searches the manual lists ('manual') or the recipe plans ('plan').
function S.SetSource(source)
  if source ~= "plan" and not (source == "leveling" and E.ProfessionLevelingView) then source = "manual" end
  if source == S.source then return end
  S.source = source
  S.Invalidate("source")
end

--- Searches the auction house for one item, from the player's press: at most one browse query, sent only when the
--- house is open, no price scan or earlier search is waiting and the client's throttle is ready. Returns true when it
--- sent the query, else false; S.message says which. `match` is the function whose value the reply must still equal
--- to be shown: S.Token for the lists and plans, the recipe search's own for its queue.
function S.Search(itemId, saved, match)
  if pending and time() - pending.at < S.WAIT then return false, say("Still waiting for the last search.") end
  pending = nil
  if not E.auctionHouseOpen then return false, say("Open the auction house first.") end
  if E.Scanning and E:Scanning() then return false, say("A price scan is running: search when it reports.") end
  if not canSearch() then
    return false, say("This client has no auction house search.")
  end
  local ok, ready = pcall(C_AuctionHouse.IsThrottledMessageSystemReady)
  if not ok or readable(ready) ~= true then
    return false, say("The auction house is still answering an earlier search: press Search again in a moment.")
  end
  local name = S.ItemName(itemId, saved)
  if not name then return false, say("The client has not loaded that item yet: press Search again in a moment.") end
  match = match or S.Token
  pending = { itemId = itemId, name = name, at = time(), token = match(), match = match, pages = 0 }
  if not pcall(C_AuctionHouse.SendBrowseQuery, { searchString = name, sorts = {} }) then
    pending = nil
    return false, say("The search could not be sent. Try again.")
  end
  return true, say("Searching for " .. S.Shown(name) .. "...")
end

-- Searching a list ---------------------------------------------------------------------------------------------
-- The page's Search list, and the profession window's Search auction house: every item of a list, each through the
-- one-item search above, one query at a time. The next item goes out once the house has answered, refused or never
-- answered the last one, and only when the client's throttle is ready; otherwise the panel's once-a-second S.Tick
-- sends it. The queue goes when the house closes or another list is searched. The profession window's own events
-- (S.Invalidate from TRADE_SKILL_CLOSE and the like) leave it alone: the player may close that window while the
-- search runs, and the finds stay for the session.

local listSearch  -- { name, rows = { { itemId, name, count, status, found } }, token } while a list's search is kept

-- What a list reply must still match: the character, realm and house. The page's own context (its view, its plan
-- and whose plan) has no bearing on a list search.
local function listToken()
  return table.concat({ tostring(E.CharacterKey and E.CharacterKey() or nil), tostring(E.CurrentAuctionMarket()),
    tostring(E.MarketHouse and E:MarketHouse() or nil) }, "|")
end

-- The row the house answered, refused or never answered: this session's find for it, or that it was not searched.
local function listOutcome(itemId, failed)
  local r = listSearch
  if not r then return end
  for _, row in ipairs(r.rows) do
    if row.status == "searching" and row.itemId == itemId then
      local f = not failed and S.Found(itemId) or nil
      row.found = f
      row.status = (f and f.min and "done") or (f and "none") or "failed"
      return
    end
  end
end

-- Sends the next item still waiting, one per call: never while a search waits, a scan runs or the throttle is not
-- ready. An item the search refuses (one the client has not loaded) is marked, and the next goes on the next call.
local function advanceList()
  local r = listSearch
  if not r then return end
  if not E.auctionHouseOpen or r.token ~= listToken() then listSearch = nil; return end
  if S.Waiting() or (E.Scanning and E:Scanning()) or not canSearch() then return end
  local ok, ready = pcall(C_AuctionHouse.IsThrottledMessageSystemReady)
  if not ok or readable(ready) ~= true then return end
  for _, row in ipairs(r.rows) do
    if row.status == "searching" then return end
    if row.status == "waiting" then
      row.status = S.Search(row.itemId, nil, listToken) and "searching" or "failed"
      return
    end
  end
end

--- Searches the house for every row, in order, one query at a time: `rows` = { { itemId, name, count } }, an item
--- listed twice searched once; `name` is the list the rows came from, so the page can tell whose finds these are.
--- Returns true once the search is queued (the first query goes out now when the house allows, else from S.Tick),
--- replacing the last list's queue; else false and why not.
function S.SearchList(rows, name)
  if not E.auctionHouseOpen then return false, "Open the auction house first." end
  if E.Scanning and E:Scanning() then return false, "A price scan is running: search when it reports." end
  if not canSearch() then return false, "This client has no auction house search." end
  local queue, byId = {}, {}
  for _, row in ipairs(type(rows) == "table" and rows or {}) do
    if type(row.itemId) == "number" and not byId[row.itemId] then
      local q = { itemId = row.itemId, name = row.name or S.ItemName(row.itemId) or ("Item " .. row.itemId),
        count = row.count, status = "waiting" }
      byId[row.itemId] = q
      queue[#queue + 1] = q
    end
  end
  if #queue == 0 then return false, "This list has no items to search." end
  listSearch = { name = name, rows = queue, token = listToken() }
  advanceList()
  return true
end

--- Searches every item of the active list, from the page's Search list. Returns as S.SearchList does.
function S.SearchActiveList()
  local list = S.Active()
  if not list then return false, "No list to search: add an item first." end
  local rows = {}
  for _, it in ipairs(list.items) do
    rows[#rows + 1] = { itemId = it.itemId, name = S.ItemName(it.itemId, it.name), count = it.want }
  end
  return S.SearchList(rows, list.name)
end

--- The kept list search as the page follows it, or nil when there is none: { name, rows = { { itemId, name, count,
--- status, found } }, answered, total, done, anyFound, notListed, notSearched }. A row's status is "waiting",
--- "searching", "done" (found.min and found.quantity), "none" (nothing listed with a buyout) or "failed" (refused,
--- never answered or not loaded).
function S.ListResults()
  local r = listSearch
  if not r then return nil end
  local out = { name = r.name, rows = r.rows, total = #r.rows, answered = 0, anyFound = false, notListed = 0, notSearched = 0 }
  for _, row in ipairs(r.rows) do
    if row.status ~= "waiting" and row.status ~= "searching" then out.answered = out.answered + 1 end
    if row.status == "done" then out.anyFound = true
    elseif row.status == "none" then out.notListed = out.notListed + 1
    elseif row.status == "failed" then out.notSearched = out.notSearched + 1 end
  end
  out.done = out.answered == out.total
  return out
end

--- One item's standing in this house: its status as S.ListResults gives it, or nil when nothing searched it this
--- session, and this session's find. A queue still waiting on the item, or refused it, speaks first; otherwise the
--- newest find does, since a single search after the queue may have priced the item again.
function S.ItemStatus(itemId)
  local r = listSearch
  local queued
  for _, row in ipairs(r and r.rows or {}) do
    if row.itemId == itemId then
      if row.status == "waiting" or row.status == "searching" or row.status == "failed" then return row.status, row.found end
      queued = row
    end
  end
  local f = S.Found(itemId)
  if f and f.min then return "done", f end
  if f then return "none", f end
  if queued then return queued.status, queued.found end
  return nil
end

--- The list a recipe's search fills: named after the recipe, its reagents for `crafts` crafts (a reagent in two
--- slots counted once) and the crafted item last, replacing the items of a list of that name or made new within
--- the caps. An item's max price stays when it was on the list before. It becomes the active list. Returns the list,
--- or nil and why not. `recipe` is the schematic as E.NativeRecipe reads it.
function S.PutRecipeList(recipe, crafts)
  local db = S.DB()
  local name = cleanName(recipe.name) or "Recipe"
  local list
  for i, l in ipairs(db.lists) do
    if l.name:lower() == name:lower() then list, db.active = l, i end
  end
  if not list then
    local why
    list, why = S.Create(name)
    if not list then return nil, why end
  end
  local before = {}
  for _, it in ipairs(list.items) do before[it.itemId] = it.max end
  -- The crafted item first, so its own price heads the results, then the reagents in the recipe's order.
  local items, byId = {}, {}
  if type(recipe.product) == "number" then
    local made = cleanItem({ itemId = recipe.product, want = crafts, max = before[recipe.product], name = S.ItemName(recipe.product) })
    byId[recipe.product] = made
    items[1] = made
  end
  for _, part in ipairs(type(recipe.reagents) == "table" and recipe.reagents or {}) do
    local have = byId[part.id]
    if have and have ~= items[1] then
      have.want = math.min(S.MAX_WANT, have.want + part.count * crafts)
    elseif not have and #items < S.MAX_ITEMS then
      have = cleanItem({ itemId = part.id, want = part.count * crafts, max = before[part.id], name = S.ItemName(part.id) })
      byId[part.id] = have
      items[#items + 1] = have
    end
  end
  list.items = items
  local output = type(recipe.output) == "table" and recipe.output or nil
  list.recipe = cleanRecipe({ id = recipe.id, name = recipe.name, product = recipe.product, crafts = crafts,
    minimum = output and output.minimum or nil, maximum = output and output.maximum or nil })
  return list
end

--- Searches the house for a recipe's reagents and crafted item for `crafts` crafts, from the profession window's
--- button: the recipe's list is made or replaced (S.PutRecipeList), made active and searched whole. Returns true
--- once the search is queued; else false and why not.
function S.SearchRecipe(recipe, crafts)
  if type(recipe) ~= "table" then return false, "No recipe is selected." end
  if not E.auctionHouseOpen then return false, "Open the auction house first." end
  if E.Scanning and E:Scanning() then return false, "A price scan is running: search when it reports." end
  if not canSearch() then return false, "This client has no auction house search." end
  crafts = math.max(1, math.floor(tonumber(crafts) or 1))
  local reagents = type(recipe.reagents) == "table" and recipe.reagents or {}
  for _, part in ipairs(reagents) do
    if type(part.id) ~= "number" or type(part.count) ~= "number" then
      return false, "Some reagents are not known: the search needs every reagent's item."
    end
  end
  if #reagents == 0 and type(recipe.product) ~= "number" then return false, "This recipe has nothing to search for." end
  local list, why = S.PutRecipeList(recipe, crafts)
  if not list then return false, why end
  return S.SearchActiveList()
end

--- The active list's recipe against this session's finds, or nil when the active list was not made for a recipe:
--- { recipe = { id, name, product, crafts, minimum, maximum, yield }, rows = { { itemId, name, count, product,
--- status, found } }, answered, total, done, anyFound, cut, cost, costComplete, notListed, notSearched,
--- productStatus, revenue, profit }. An item never searched counts as not searched. cost sums the reagents found;
--- profit needs every reagent and the crafted item found, and is the sale for the crafts less the house's cut, as
--- the recipe calculator takes it (crafting.lua C.Sale), less the cost.
function S.Recipe()
  local list = S.Active()
  if not (list and list.recipe) then return nil end
  local recipe = {}
  for k, v in pairs(list.recipe) do recipe[k] = v end
  recipe.yield = recipe.minimum and (recipe.minimum + recipe.maximum) / 2 or nil
  local house = E.MarketHouse and E:MarketHouse() or nil
  -- The house's cut as the recipe calculator applies it (crafting.lua C.Context).
  local cut = E.SellCheck and E.SellCheck.Cut and math.floor(E.SellCheck.Cut(house) * 100 + 0.5) or 5
  local out = { recipe = recipe, rows = {}, cut = cut, total = #list.items, answered = 0, anyFound = false,
    cost = 0, costComplete = true, notListed = 0, notSearched = 0 }
  local product
  for _, it in ipairs(list.items) do
    local status, f = S.ItemStatus(it.itemId)
    local row = { itemId = it.itemId, name = S.ItemName(it.itemId, it.name) or ("Item " .. it.itemId), count = it.want,
      product = it.itemId == recipe.product or nil, status = status or "failed", found = f }
    out.rows[#out.rows + 1] = row
    if row.status ~= "waiting" and row.status ~= "searching" then out.answered = out.answered + 1 end
    if row.status == "done" then out.anyFound = true end
    if row.product then
      product = row
    elseif row.status == "done" then
      out.cost = out.cost + f.min * row.count
    else
      out.costComplete = false
      if row.status == "none" then out.notListed = out.notListed + 1
      elseif row.status == "failed" then out.notSearched = out.notSearched + 1 end
    end
  end
  out.done = out.answered == out.total
  out.productStatus = product and product.status or nil
  if product and product.status == "done" and recipe.yield and E.Crafting and E.Crafting.Sale then
    local sale, _, net = E.Crafting.Sale({ value = product.found.min, yield = recipe.yield, cut = cut, cost = 0,
      destination = "ah" }, recipe.crafts)
    out.revenue = sale
    if out.costComplete then out.profit = net - out.cost end
  end
  return out
end

local function number(v)
  v = readable(v)
  if type(v) == "number" and v == v and v >= 0 and v < math.huge then return v end
end

-- Asks the house for the next page of the waiting search's results, as Blizzard's own Buy list does when it is
-- scrolled near its end (C_AuctionHouse.RequestMoreBrowseResults): only when the page read was not complete, the
-- throttle is ready and at most S.MORE_PAGES times a search. The rows come on AUCTION_HOUSE_BROWSE_RESULTS_ADDED.
local function requestMore(s)
  if not s.more or s.pages >= S.MORE_PAGES or type(C_AuctionHouse.RequestMoreBrowseResults) ~= "function" then return end
  local ok, ready = pcall(C_AuctionHouse.IsThrottledMessageSystemReady)
  if not ok or readable(ready) ~= true then return end
  s.more, s.pages = nil, s.pages + 1
  pcall(C_AuctionHouse.RequestMoreBrowseResults)
end

--- The last reply a search read, for /everloot status: the item, how many rows the page held and whether the house
--- said the page was complete, so a "none" in a report can be read against what the house sent. Nil before a reply.
function S.LastReply()
  local r = lastReply
  if not r then return nil end
  return string.format("last search reply: %s, %d %s, %s, %d s ago", S.Shown(r.name), r.rows, r.rows == 1 and "row" or "rows",
    r.full == true and "complete" or r.full == false and "more to come" or "completeness unknown", time() - r.at)
end

-- The browse results so far, for the item the search was for: its lowest buyout across every variant of the item
-- and how many are listed. Rows for other items that matched the name are ignored. The house can send the reply in
-- pages (Blizzard_AuctionHouseBrowseResultsFrame: the UPDATED event's page replaces the list and each ADDED event's
-- page is appended, while C_AuctionHouse.HasFullBrowseResults is false), so a page without the item is not the whole
-- answer until the house says the results are complete.
local function readResults()
  local s = pending
  pending = nil
  -- A reply for a search sent in another context (an edited plan, another source, character or house) is not shown.
  if s.stale or s.token ~= s.match() then
    say("Ignored a late reply for " .. S.Shown(s.name) .. ": the list, character or house changed since that search.")
    return
  end
  local where = { realm = E.CurrentAuctionMarket(), house = E.MarketHouse and E:MarketHouse() or nil }
  local ok, results = pcall(C_AuctionHouse.GetBrowseResults)
  results = ok and readable(results)
  local full
  if type(C_AuctionHouse.HasFullBrowseResults) == "function" then
    local okFull, value = pcall(C_AuctionHouse.HasFullBrowseResults)
    value = okFull and readable(value)
    if type(value) == "boolean" then full = value end
  end
  lastReply = { name = s.name, rows = type(results) == "table" and #results or 0, full = full, at = time() }
  local min, quantity, matched = nil, 0, false
  -- Each variant's lowest buyout and units, less the player's own listings, for the seen rows (auction_seen.lua).
  local variants = {}
  for _, r in ipairs(type(results) == "table" and results or {}) do
    local key = type(readable(r)) == "table" and readable(r.itemKey)
    if type(key) == "table" and number(key.itemID) == s.itemId then
      matched = true
      local price, count = number(r.minPrice), number(r.totalQuantity)
      if price and price >= 1 and (not min or price < min) then min = price end
      if count then quantity = quantity + count end
      if price and price >= 1 and count and count >= 1 and readable(r.containsOwnerItem) ~= true then
        variants[#variants + 1] = { price, count }
      end
    end
  end
  -- An incomplete page without a buyout can still be followed by a priced match. Ask for the rest when the
  -- throttle allows, within the existing page and time limits.
  if type(results) == "table" and not min and full == false then
    pending = s
    s.more = true
    requestMore(s)
    say("Waiting for the rest of the results for " .. S.Shown(s.name) .. "...")
    return
  end
  if type(results) ~= "table" or (#results > 0 and not matched) then
    pending = s
    say("The reply contains different items or could not be read: still waiting for " .. S.Shown(s.name) .. ".")
    return
  end
  local seen = E.AuctionSeen
  if min then
    found[s.itemId] = { min = min, quantity = quantity, at = time(), realm = where.realm, house = where.house }
    say(S.Shown(s.name) .. ": lowest " .. E.Coins(min) .. " each, " .. quantity .. " listed.")
    if seen and seen.FoldBrowse then pcall(seen.FoldBrowse, s.itemId, variants) end
  else
    found[s.itemId] = { none = true, at = time(), realm = where.realm, house = where.house }
    say(S.Shown(s.name) .. ": none listed with a buyout.")
    -- A complete page with none of the item is a fact worth keeping, as the Buy tab's own empty result is.
    if seen and seen.FoldBrowse and full ~= false then pcall(seen.FoldBrowse, s.itemId, {}) end
  end
  listOutcome(s.itemId)
end

--- Clears a search the house never answered, so the next press can send another, asks for the next page of a reply
--- still waiting for one, and sends a list search's next item when the house allows. The panel calls it every second.
--- Returns true when it let a search go.
function S.Tick()
  local released
  if pending and time() - pending.at >= S.WAIT then
    if not pending.stale then
      say("No answer from the auction house for " .. S.Shown(pending.name) .. ": press Search again.")
      listOutcome(pending.itemId, true)
    end
    pending = nil
    released = true
  end
  if pending and not pending.stale then requestMore(pending) end
  advanceList()
  if released then return true end
end

-- Recipe plans -------------------------------------------------------------------------------------------------

local function planContext()
  local realm, house = E.CurrentAuctionMarket(), E.MarketHouse and E:MarketHouse() or nil
  local U = E.Window
  if U and U.CraftContext then return (U.CraftContext(realm, house)) end
  if E.Crafting and E.Crafting.Context then return E.Crafting.Context(realm, house, { scan = true }) end
end

local function bagSignature(bags)
  if not bags.counts then return "none:" .. tostring(bags.reason) end
  local ids = {}
  for id, n in pairs(bags.counts) do ids[#ids + 1] = id .. ":" .. n end
  table.sort(ids)
  return table.concat(ids, ",")
end

--- The characters whose plans the page can show, this character first (CraftingPlan.Owners).
function S.PlanOwners()
  local CP = E.CraftingPlan
  return CP and CP.Owners and CP.Owners() or {}
end

--- Shows the next (step 1) or previous (step -1) character's plans.
function S.CycleOwner(step)
  local owners = S.PlanOwners()
  if #owners == 0 then return end
  local at = 1
  for i, key in ipairs(owners) do if key == S.planOwner then at = i end end
  S.planOwner = owners[(at - 1 + step) % #owners + 1]
  S.Invalidate("owner")
end

--- The shown character's recipe plans worked out now (CraftingPlan.Preview), or nil without the planner. This
--- character's bags are read each time and never saved; another character's plan is its full requirement.
function S.PlanView(fresh)
  if S.source == "leveling" then
    local view = E.ProfessionLevelingView
    return view and view.ShopPlan(fresh)
  end
  local CP = E.CraftingPlan
  if not (CP and CP.Preview) then return nil end
  local current = E.CharacterKey and E.CharacterKey() or nil
  local listed = false
  for _, key in ipairs(S.PlanOwners()) do if key == S.planOwner then listed = true end end
  if not listed then S.planOwner = current end
  local owner = S.planOwner
  local bags = {}
  if owner ~= nil and owner == current then
    local inventory = E.Inventory
    if inventory and inventory.CurrentBags then bags.counts, bags.reason = inventory.CurrentBags()
    else bags.reason = "no inventory module" end
  end
  -- The price source choice is part of the key: choosing another source never shows a route priced by the last one.
  local CS = E.CraftingSources
  local sourceName, sourceFallback = "everloot", false
  if CS then sourceName, sourceFallback = CS.Choice() end
  local key = table.concat({ tostring(owner), tostring(current), tostring(CP.revision), tostring(E.CurrentAuctionMarket()),
    tostring(E.MarketHouse and E:MarketHouse() or nil), bagSignature(bags), sourceName, tostring(sourceFallback) }, "|")
  if not fresh and viewCache and viewCache.key == key and time() - viewCache.at < S.VIEW_SECONDS then return viewCache.plan end
  local context = planContext()
  local plan = CP.Preview(owner, context, { bags = bags })
  if type(plan) == "table" and context then plan.priceSource = context.priceSource end
  viewCache = { key = key, at = time(), plan = plan }
  return plan
end

--- The next item Search needed should search for in a plan view: a row still needed, not over the 50-item limit and
--- not searched yet since the plan, source, character or house last changed. nil and why when there is none.
function S.NextNeeded(plan)
  if not plan then return nil, "Recipe reagents are not available in this load." end
  if not plan.searchable then return nil, plan.searchWhy end
  local token = S.Token()
  if not sequence or sequence.token ~= token then sequence = { token = token, done = {} } end
  local needed = 0
  for _, r in ipairs(plan.rows) do
    if r.need > 0 and not r.omitted then
      needed = needed + 1
      if not sequence.done[r.id] then return r end
    end
  end
  sequence = nil
  if needed == 0 then return nil, "Nothing to search: the counted bags cover every listed item." end
  return nil, "Every needed item has been searched. Press Search next needed again to start over."
end

--- Marks an item as searched in the current Search needed sequence.
function S.Searched(itemId)
  if sequence and sequence.token == S.Token() then sequence.done[itemId] = true end
end

local function onEvent(_, event, arg1)
  -- The saved file is read once it loads, so a hand-edited one is held to the caps before anything else sees it. A
  -- new install has no lists and nothing is written for it.
  if event == "ADDON_LOADED" then
    if arg1 == "Everloot" and type(EverlootDB) == "table" and EverlootDB.shopping ~= nil then S.DB() end
    return
  end
  if event == "PLAYER_REGEN_ENABLED" then
    local held = S.heldAlert
    if held then S.AnnounceAlerts(held.realm, held.house) end
    return
  end
  if event == "TRADE_SKILL_SHOW" or event == "TRADE_SKILL_CLOSE" or event == "TRADE_SKILL_DATA_SOURCE_CHANGED"
    or event == "TRADE_SKILL_LIST_UPDATE" or event == "NEW_RECIPE_LEARNED" then
    S.Invalidate("profession")
    if S.OnChange then pcall(S.OnChange) end
    return
  end
  -- A closed house cancels the search for the player, but its query still blocks until answered or timed out.
  if event == "AUCTION_HOUSE_CLOSED" then
    if pending then pending.stale, pending.closed = true, true end
    sequence, listSearch = nil, nil
    return
  end
  if not pending then return end
  if event == "AUCTION_HOUSE_BROWSE_FAILURE" then
    if not pending.stale then
      say("The auction house refused the search for " .. S.Shown(pending.name) .. ": try again in a moment.")
      listOutcome(pending.itemId, true)
    end
    pending = nil
  elseif event == "AUCTION_HOUSE_BROWSE_RESULTS_UPDATED" or event == "AUCTION_HOUSE_BROWSE_RESULTS_ADDED" then
    if not pcall(readResults) then pending = nil; say("The search results could not be read.") end
  else
    return
  end
  advanceList()
  if S.OnChange then pcall(S.OnChange) end
end

S.frame = CreateFrame("Frame")
for _, event in ipairs({ "ADDON_LOADED", "AUCTION_HOUSE_BROWSE_RESULTS_UPDATED", "AUCTION_HOUSE_BROWSE_RESULTS_ADDED",
  "AUCTION_HOUSE_BROWSE_FAILURE", "AUCTION_HOUSE_CLOSED", "PLAYER_REGEN_ENABLED",
  "TRADE_SKILL_SHOW", "TRADE_SKILL_CLOSE", "TRADE_SKILL_DATA_SOURCE_CHANGED", "TRADE_SKILL_LIST_UPDATE", "NEW_RECIPE_LEARNED" }) do
  pcall(S.frame.RegisterEvent, S.frame, event)
end
S.frame:SetScript("OnEvent", onEvent)
