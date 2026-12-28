-- Suggested farms, the list in the farm helper window (farm.lua): what ore and herbs sell for on the player's own
-- auction house, and the zones where they are found. Prices are the ones the addon already has: the player's own scan
-- or search, else the Everloot price file, read through prices.lua. Zones are the player's own spots first, then
-- gather_zones.lua, where three or more installs agree. What is not known is said, never filled in.
-- A price is what one item sells for. It is not gold per hour, and nothing here says it is.
-- Reads only: nothing is saved, recorded or sent, and it moves, targets, buys and gathers nothing.
-- farm_suggest_contract.py lists every game call this file may make.

local E = Everloot
local S = {}
E.FarmSuggest = S

local KIND_WORD = { ore = "ore", herb = "herbs" }
local FEED = { ore = "ores", herb = "herbs" }

local function whole(n) return type(n) == "number" and n > 0 and n == math.floor(n) end

local function days(n) return n == 1 and "1 day old" or n .. " days old" end

-- Why a price is not ranked: thin or old, as the rest of the addon marks them. Nil when it can be ranked.
local function weakness(age, listed)
  if not age or age < 0 then return "its date is not known" end
  if age > E.STALE_DAYS then return days(math.floor(age)) end
  if type(listed) ~= "number" or listed <= E.THIN_UNITS then return "only " .. (listed or 0) .. " listed" end
end

-- The player's own row for an item: { id, auctions, quantity, min, value, seenAt }. A search made at this house since the
-- full scan takes the place of the scan's row; `seenAt` is only there on a search.
local function ownPrice(id, from)
  local scan, search = from.scan, from.seen and from.seen[id]
  -- Only this house's own prices: a scan whose house was not recorded could be another one's.
  if scan and scan.house ~= from.house then scan = nil end
  local row = scan and scan.items and scan.items[id]
  if search and not (scan and (scan.scanAt or scan.at) >= search[6]) then row = search end
  if not row then return nil end
  local value, partial = whole(row[5]) and row[5], scan and scan.partial and not row[6]
  local unit = value or whole(row[4]) and row[4]
  if not unit then return nil end
  local at = row[6] or scan.scanAt or scan.at
  local why = partial and "part of the market" or not value and "only its lowest price is known"
    or weakness(at and (from.now - at) / 86400, row[3])
  return { unit = unit, source = row[6] and "search" or "scan", at = at, listed = row[3], why = why or nil,
    market = value and true or nil, dated = at and math.floor(at / 86400) }
end

-- The price file's row for an item: { market, min, quantity, day }. The file and the item's newest day are both dated.
local function filePrice(id, from)
  local row = from.file and from.file(id)
  if not row then return nil end
  local unit = whole(row.market) and row.market or whole(row.min) and row.min
  if not unit then return nil end
  local newest, written = E.DayNumber(row.day), E.DayNumber(from.asOf)
  local age = newest and written and from.today - math.min(newest, written)
  local why = not whole(row.market) and "only its lowest price is known" or weakness(age, row.quantity)
  return { unit = unit, source = "file", day = row.day, listed = row.quantity, why = why or nil,
    market = whole(row.market) or nil, dated = newest }
end

--- One item's price on the player's own house, or nil when there is none: { net, source, at or day, listed, why }.
--- `net` is one unit after the house cut; `why` says why it is not ranked. The newer of the own scan and the price file
--- answers, as in the rest of the addon: the file is dated to the day, so an own price counts from that day on, and an
--- older own price never takes the place of a newer one that is thin or old. A lowest price only answers when neither
--- has more. None at all while the file is still being checked, as nothing says yet which of the two is newer.
--- `from` is { house, cut, now, today, scan, seen, file, asOf, checking }.
function S.Price(id, from)
  if not from.house or from.checking then return nil end
  local own, public = ownPrice(id, from), filePrice(id, from)
  local price = own or public
  if own and public then
    if own.market ~= public.market then
      price = own.market and own or public
    elseif public.dated and (not own.dated or own.dated < public.dated) then
      price = public
    end
  end
  if price then price.net = math.floor(price.unit * (1 - from.cut)) end
  return price
end

-- A price that can be ranked with a zone, one with no zone known yet, one too thin or old to rank, no price.
local function section(row)
  if not row.price then return 4 end
  if row.price.why then return 3 end
  return #row.zones > 0 and 1 or 2
end

--- Sorts the items for the list: by section, inside it the highest price for one first, then by item id.
function S.Order(rows)
  table.sort(rows, function(a, b)
    local sa, sb = section(a), section(b)
    if sa ~= sb then return sa < sb end
    local na, nb = a.price and a.price.net or 0, b.price and b.price.net or 0
    if na ~= nb then return na > nb end
    return a.id < b.id
  end)
  return rows
end

-- The zones of one item: the player's own, most spots first, then the reported ones, most installs first.
local function zonesOf(id, kind, own, reported)
  local mine, others = {}, {}
  for map, zone in pairs(own[id] or {}) do mine[#mine + 1] = { map = map, zone = zone.zone, spots = zone.count } end
  table.sort(mine, function(a, b)
    if a.spots ~= b.spots then return a.spots > b.spots end
    return a.map < b.map
  end)
  for _, zone in ipairs(reported) do
    if zone.kind == kind then
      for _, item in ipairs(zone.items) do
        if item == id then others[#others + 1] = { map = zone.map, installs = zone.installs, skill = zone.skill } end
      end
    end
  end
  table.sort(others, function(a, b)
    if a.installs ~= b.installs then return a.installs > b.installs end
    return a.map < b.map
  end)
  for _, zone in ipairs(others) do mine[#mine + 1] = zone end
  return mine
end

--- The list: ordered items { id, kind, price, zones }, the reported zones whose ores or herbs are not known yet, and
--- whether any item has a price. `kind` is "ore", "herb" or nil for both; `own` is F.ItemZones()'s table. Items with
--- neither a price nor a zone are left out.
function S.Build(kind, own, from)
  local zones = E.GATHER_ZONES
  local list = { items = {}, unnamed = {}, priced = false }
  for _, each in ipairs({ "ore", "herb" }) do
    if not kind or kind == each then
      for _, id in ipairs(zones[FEED[each]]) do
        local row = { id = id, kind = each, price = S.Price(id, from), zones = zonesOf(id, each, own, zones.zones) }
        if row.price then list.priced = true end
        if row.price or #row.zones > 0 then list.items[#list.items + 1] = row end
      end
      for _, zone in ipairs(zones.zones) do
        if zone.kind == each and #zone.items == 0 then list.unnamed[#list.unnamed + 1] = zone end
      end
    end
  end
  S.Order(list.items)
  return list
end

-- The newest full scan of this house, or nil: `scan`, saved under the market's name, or the one kept on this character. A
-- scan is kept there when the game did not name its market. Its key is made from the character's GUID, which holds the
-- server id, so it is this character's own auction house whatever name the market goes by now. A scan that recorded no
-- house, or only searches, is not a full scan of this house.
local function newestScan(house, scan)
  if scan and (scan.house ~= house or scan.seenOnly) then scan = nil end
  local mine = E:LocalAuctionScan(house)
  if mine and mine.house == house and not (scan and (scan.scanAt or scan.at) >= mine.at) then return mine end
  return scan
end

local kept, keptKey  -- the last list and what it was made from

--- The list for now, made again only when a price, the player's own spots or `kind` changed, or an hour passed.
--- `spots` gives F.ItemZones()'s table and `spotsKey` changes whenever it would.
function S.View(kind, spots, spotsKey)
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  -- With the realm name hidden, the regional market answers only once its price file has passed its check; until then
  -- CurrentAuctionMarket() gives the realm remembered from before, or none. Wait for the file instead.
  local market = house and not E.LiveRealm() and E.ForeverAuctionMarket()
  if market and E:PriceFile(market, house).status == "verifying" then realm = market end
  -- The scan saved under this market's own name. One saved under another name, such as a realm remembered from before,
  -- is never mixed in. The searches made at this house are laid over the scan that was picked, not the other way round, so
  -- a scan that does not count cannot hide them.
  local scan = house and newestScan(house, E:OwnScan(realm, house)) or nil
  local seen = house and E.AuctionSeen and E.AuctionSeen.Store(realm, house) or nil
  local file = E:PriceFile(realm, house)
  local now = time()
  local key = table.concat({ tostring(kind), tostring(spotsKey), tostring(realm), tostring(house),
    tostring(scan and scan.scanId), tostring(scan and scan.at), tostring(scan and scan.partial),
    tostring(E.AuctionSeen and E.AuctionSeen.revision), tostring(file.status), tostring(file.asOf), math.floor(now / 3600) }, "|")
  if key ~= keptKey then
    local from = {
      house = house, cut = E.SellCheck and E.SellCheck.Cut(house) or 0.05, now = now,
      today = E.DayNumber(date("!%Y-%m-%d")), scan = scan, seen = seen, asOf = file.asOf,
      checking = house and file.status == "verifying" or false,
    }
    if file.status == "ready" then from.file = function(id) return E:CommunityPrice(realm, id, house) end end
    local own, maps = spots()
    kept = S.Build(kind, own, from)
    kept.house, kept.cut, kept.checking, kept.maps = house, from.cut, from.checking, maps
    keptKey = key
  end
  return kept
end

--- Whether an item is an ore (kind "ore") or a herb (kind "herb") this list may name. Stones and gems are not.
function S.Lists(kind, itemId)
  for _, id in ipairs(FEED[kind] and E.GATHER_ZONES[FEED[kind]] or {}) do
    if id == itemId then return true end
  end
  return false
end

local function ask(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, ...)
  if ok then return E.Readable(value) end
end

local requested = {}

--- An item's icon and name from the game, and true while the game has not loaded the name yet.
function S.ItemText(id)
  local name = C_Item and ask(C_Item.GetItemNameByID, id)
  local icon = C_Item and ask(C_Item.GetItemIconByID, id)
  local named = type(name) == "string" and name ~= ""
  if not named and not requested[id] then
    requested[id] = true
    if C_Item then ask(C_Item.RequestLoadItemDataByID, id) end
  end
  local mark = (type(icon) == "number" or type(icon) == "string") and "|T" .. icon .. ":14:14:0:0|t " or ""
  return mark .. (named and name or "Item " .. id), not named
end

local function zoneName(zone)
  local info = C_Map and ask(C_Map.GetMapInfo, zone.map)
  local name = type(info) == "table" and E.Readable(info.name)
  if type(name) ~= "string" or name == "" then name = zone.zone or "Map " .. zone.map end
  return (name:gsub("|", "||"))
end

local function ago(at)
  local minutes = math.floor(math.max(0, time() - at) / 60)
  if minutes < 1 then return "just now" end
  if minutes < 60 then return minutes .. " min ago" end
  if minutes < 1440 then return math.floor(minutes / 60) .. " h ago" end
  return math.floor(minutes / 1440) .. " d ago"
end

local function priceLine(price)
  local from = "Price file, " .. (E.ShortDay(price.day) or "no date")
  if price.source ~= "file" then
    from = (price.source == "search" and "Your search" or "Your scan") .. (price.at and ", " .. ago(price.at) or "")
  end
  local listed = type(price.listed) == "number" and ", " .. E.ListedCount(price.listed) .. " listed" or ""
  return from .. listed .. (price.why and ". Not ranked: " .. price.why or "")
end

local function reportedLine(zone)
  return "reported by " .. zone.installs .. " installs" .. (zone.skill and ", lowest skill seen " .. zone.skill or "")
end

--- The rows as the window draws them: { text, right, map, zone, pick, kind, muted }. `map` is set where the player has own spots to
--- show, `pick` on the first row of each zone under an item: the map the player can pick as a farm for `kind`. `made` holds the player's own gold per hour as text, by zone name. Also returns true while a name is still loading.
function S.Rows(list, made)
  local rows, loading = {}, false
  local own = list.maps or {}
  local function add(row) rows[#rows + 1] = row end
  -- The player's own gold per hour in a zone, only where a finished session measured it: once per item, below the
  -- zone's first row. `told` holds the zones of this item that have it.
  local function ownRate(name, told)
    if not made or not made[name] or told[name] then return end
    told[name] = true
    add({ text = "      " .. name .. ": " .. made[name], muted = true })
  end
  local unpriced = list.checking and "checking the price" or "no price yet"
  for _, item in ipairs(list.items) do
    local text, pending = S.ItemText(item.id)
    loading = loading or pending
    add({ text = text, right = item.price and "sells for " .. E.Coins(item.price.net) or unpriced })
    if item.price then add({ text = "   " .. priceLine(item.price), muted = true }) end
    local mine, told = {}, {}
    for _, zone in ipairs(item.zones) do
      local name = zoneName(zone)
      if zone.spots then
        mine[zone.map] = true
        add({ text = "   " .. name .. ": your " .. (zone.spots == 1 and "spot" or zone.spots .. " spots"), map = zone.map, zone = name,
          pick = zone.map, kind = item.kind })
      else
        local show = own[zone.map] and not mine[zone.map]
        add({ text = "   " .. name .. ": " .. reportedLine(zone), map = show and zone.map or nil, zone = name,
          pick = not mine[zone.map] and zone.map or nil, kind = item.kind })
      end
      ownRate(name, told)
    end
    if #item.zones == 0 then add({ text = "   No zone known yet", muted = true }) end
  end
  for _, zone in ipairs(list.unnamed) do
    local name = zoneName(zone)
    add({ text = name .. ": " .. KIND_WORD[zone.kind] .. ", kind not known yet" })
    add({ text = "   " .. name .. ": " .. reportedLine(zone), map = own[zone.map] and zone.map or nil, zone = name,
      pick = zone.map, kind = zone.kind, muted = true })
    ownRate(name, {})
  end
  return rows, loading
end

--- What the window says above the rows.
function S.Notes(list, kind)
  local notes = {}
  local zones = E.GATHER_ZONES
  if list.priced then
    notes[1] = string.format("What one sells for at the %s auction house after its %d%% cut. This is not gold per hour.",
      list.house, math.floor(list.cut * 100 + 0.5))
  elseif not list.house then
    notes[1] = "The game has not said which auction house is yours, so no prices are shown."
  elseif list.checking then
    notes[1] = "Checking the price file. Prices show here when that is done."
  else
    notes[1] = "No prices yet. Click Scan prices at the auction house, or get the price file with the Everloot Desktop App."
  end
  local seen = {}
  for _, zone in ipairs(zones.zones) do seen[zone.kind] = true end
  local text = "Zones: your own spots, and zones " .. zones.minInstalls .. " or more installs reported by "
    .. (E.ShortDay(zones.asOf) or zones.asOf) .. ". That list is still short"
  if not seen.herb and kind ~= "ore" then text = text .. ": no herb zone yet" end
  if not seen.ore and kind ~= "herb" then text = text .. ": no ore zone yet" end
  notes[2] = text .. "."
  local skills = {}
  for _, each in ipairs({ "ore", "herb" }) do
    local skill = (not kind or kind == each) and E.GatherSkill and E.GatherSkill(each)
    if skill then skills[#skills + 1] = (each == "ore" and "Mining " or "Herbalism ") .. skill end
  end
  if #skills > 0 then notes[3] = "Your " .. table.concat(skills, ", ") .. "." end
  return notes
end
