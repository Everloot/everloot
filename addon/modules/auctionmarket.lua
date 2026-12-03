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

function M.Top(filter)
  local market, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local rows, status, daily = E:CommunityPriceRows(market, house)
  if not rows or status ~= "ready" then return nil, status end
  local tiles, sections = {}, {}
  local age = E.DayNumber(date("!%Y-%m-%d"))
  local itemClass = C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant
  for _, row in ipairs(rows) do
    if row.quantity > 0 then
      local category = "Other"
      if type(itemClass) == "function" then
        local ok, _, class, subclass, _, _, classID = pcall(itemClass, row.id)
        class, subclass, classID = E.Readable(class), E.Readable(subclass), E.Readable(classID)
        if ok and type(class) == "string" and class ~= "" then
          local materials = classID == 7 or class == "Trade Goods"
          category = materials and type(subclass) == "string" and subclass ~= "" and subclass or class
        end
      end
      if not filter or filter == category then
        local day = E.DayNumber(row.day)
        local change
        if row.market and age and day and age >= day and age - day <= E.STALE_DAYS and row.quantity > E.THIN_UNITS then
          if daily then change = daily[row.id]
          elseif row.historical > 0 then change = (row.market - row.historical) / row.historical * 100 end
        end
        if filter then
          tiles[#tiles + 1] = { id = row.id, category = category, quantity = row.quantity, day = row.day,
            change = change, price = row.market or row.min }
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
    if a.quantity ~= b.quantity then return a.quantity > b.quantity end
    if not filter then return a.category < b.category end
    return a.id < b.id
  end)
  if filter then
    for i = #tiles, 19, -1 do tiles[i] = nil end
    for _, tile in ipairs(tiles) do tile.name = safe(M.Name(tile.id)) end
  else
    for _, tile in ipairs(tiles) do
      if tile.comparable > 0 then tile.change = tile.movement / tile.comparable end
    end
  end
  return tiles, status, daily and "day over day" or "versus the 60-day median"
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
  elseif scanLow and scanLow > 0 and (not public or public.min == 0 or date("!%Y-%m-%d", own.at) >= public.day) then
    local minutes = math.max(0, math.floor((time() - own.at) / 60))
    lowest, label = scanLow, own.partial and "AH low (sample)" or "AH low (scan)"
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

local function depthForKey(key)
  if not C_AuctionHouse or type(key) ~= "table" then return end
  local id = number(key.itemID)
  if not id or id == 0 then return end
  local info = read(C_AuctionHouse.GetItemKeyInfo, key)
  local commodity = type(info) == "table" and E.Readable(info.isCommodity)
  local identity = commodity == true and tostring(id) or (type(info) == "table" and commodity == false and variant(key))
  if identity then return M.Depth(id, identity) end
end

function M.PostingDepth(location)
  if not C_AuctionHouse then return end
  return depthForKey(read(C_AuctionHouse.GetItemKeyFromItem, location))
end

function M.Owned()
  if not C_AuctionHouse then return end
  local rows = read(C_AuctionHouse.GetOwnedAuctions)
  if type(rows) ~= "table" then return nil end
  local auctions = {}
  for _, row in ipairs(rows) do
    row = E.Readable(row)
    local key = type(row) == "table" and E.Readable(row.itemKey)
    local id = type(key) == "table" and number(key.itemID)
    local quantity = id and number(row.quantity)
    local status = id and number(row.status)
    -- AuctionStatus.Active is zero in Forever; sold rows can still be present in the native list.
    local active = Enum and Enum.AuctionStatus and Enum.AuctionStatus.Active or 0
    if id and id > 0 and quantity and quantity > 0 and status == active then
      local price, seconds = number(row.buyoutAmount), number(row.timeLeftSeconds)
      local unit = price and price / quantity
      auctions[#auctions + 1] = { id = id, name = M.Name(id), quantity = quantity, buyout = price,
        seconds = seconds, competition = unit and unit > 0 and depthForKey(key) or nil, unit = unit }
    end
  end
  table.sort(auctions, function(a, b)
    if a.seconds ~= b.seconds then return (a.seconds or math.huge) < (b.seconds or math.huge) end
    return a.name < b.name
  end)
  return auctions, read(C_AuctionHouse.HasFullOwnedAuctionResults)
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
      if book then
        for _, row in ipairs(book.rows) do if row.unit <= target.max then under = under + row.quantity end end
      end
      rows[#rows + 1] = { target = target, found = fresh and found, match = fresh and found.min ~= nil and found.min <= target.max or false,
        book = book, under = under }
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
