-- Observed disenchant yields from the price file, and each character's bounded local history, which the item
-- tooltip sums for the item under the cursor.
-- History never goes through Store: only openworld's existing loot records are uploaded.
local E = Everloot
local D = {}
E.Disenchant = D
local cached
local function whole(n, min) return type(n) == "number" and n >= min and n <= 9007199254740991 and n == math.floor(n) end

function D.Reset() cached = nil end

-- Only fields supplied by Forever's GetItemInfo, with secrets read as missing. Class is return 12.
function D.Item(id)
  local info = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if type(info) ~= "function" then return nil end
  local ok, name, link, quality, level, _, _, _, _, _, icon, sell, class = pcall(info, id)
  if not ok or type(E.Readable(link)) ~= "string" then return nil end
  return { name = E.Readable(name), quality = E.Readable(quality), level = E.Readable(level),
    icon = E.Readable(icon), sell = E.Readable(sell), class = E.Readable(class) }
end

function D.Band(id, item)
  if E.NO_DISENCHANT[id] then return nil end
  item = item or D.Item(id)
  if not item or not whole(item.level, 1) then return nil end
  for _, b in ipairs(E.DISENCHANT_BANDS) do
    if item.class == b[2] and item.quality == b[3] and item.level >= b[4] and item.level <= b[5] then return b[1], item end
  end
end

function D.Yields(band)
  if not cached then
    local db = type(EverlootPricesDB) == "table" and EverlootPricesDB.disenchant
    local entry = { status = "absent", bands = {} }
    cached = entry
    if type(db) == "table" then
      entry.status = "bad"
      if type(db.data) == "string" and type(db.sum) == "number" then
        entry.status, entry.asOf = "verifying", db.dataAsOf
        E.VerifyChecksum(db.data, db.sum, function(ok)
          if cached ~= entry then return end
          entry.status = ok and "ready" or "bad"
          if not ok then return end
          for row in db.data:gmatch("[^;]+") do
            local b, id, hit, n, milli, min, max = row:match("^(%d+),(%d+),(%d+),(%d+),(%d+),(%d+),(%d+)$")
            b, id, hit, n, milli, min, max = tonumber(b), tonumber(id), tonumber(hit), tonumber(n), tonumber(milli), tonumber(min), tonumber(max)
            if whole(b, 1) and whole(id, 1) and whole(hit, 1) and whole(n, 1) and hit <= n
              and whole(milli, 0) and whole(min, 1) and whole(max, min) and milli <= max * 1000 then
              local rows = entry.bands[b] or {}
              entry.bands[b] = rows
              if not rows[id] then
                rows[id] = true
                rows[#rows + 1] = { id = id, hit = hit, n = n, mean = milli / 1000, min = min, max = max }
              end
            end
          end
        end)
      end
    end
  end
  return cached.status == "ready" and cached.bands[band] or nil, cached
end

--- Whether the current house's shared prices are still being checked. Until that ends (ready or bad, always one of the
--- two) nothing says whether the player's own scan is the newer price, so no estimate rests on either.
function D.Checking(realm)
  local house = E:MarketHouse()
  return house ~= nil and E:PriceFile(realm, house).status == "verifying"
end

--- One unit's price at the current house: price, whether it is current, its source in words, and when the player's own
--- scan gave it, that row and its time. The newer of the own scan and the shared price answers, by the same rule as
--- Context:EverlootMarket (crafting.lua): shared prices are dated to the day, so an own row counts only from that day
--- on. A newer shared price that is old or thin is returned as not current; an older own row never takes its place.
--- A scan whose house was never recorded cannot price these estimates. No price at all while the shared prices are still
--- being checked: D.Checking tells that apart from an item without a price.
function D.Price(realm, id)
  local house = E:MarketHouse()
  if not house or D.Checking(realm) then return nil, false end
  local scan = E:OwnScan(realm, house)
  local own = scan and scan.house == house and scan.items[id]
  local row = E:CommunityPrice(realm, id, house)
  if row and not whole(row.market, 0) then row = nil end
  -- A search that found none listed keeps a row with no price: it prices nothing.
  if own and whole(own[5], 1) then
    -- A row seen in a search since the scan (auction_seen.lua) is dated by its own time.
    local at = own[6] or scan.scanAt or scan.at
    local shared = row and E.DayNumber(row.day)
    if not shared or math.floor(at / 86400) >= shared then
      local age = time() - at
      return own[5], age >= 0 and age <= E.STALE_DAYS * 86400,
        (own[6] and "your search " or "your scan ") .. date("!%Y-%m-%d", at), own, at
    end
  end
  if not row then return nil, false end
  local today, seen = E.DayNumber(date("!%Y-%m-%d")), E.DayNumber(row.day)
  local file = E:PriceFile(realm, house)
  local built = E.DayNumber(file.asOf)
  return row.market, today and seen and built and today - seen >= 0 and today - seen <= E.STALE_DAYS
    and today - built >= 0 and today - built <= E.STALE_DAYS and row.quantity > E.THIN_UNITS,
    "community " .. row.day .. " (file " .. tostring(file.asOf or "unknown") .. ")"
end

--- Whether the item can be a weapon or armor, and its class when known. Gear can be listed in several versions (item
--- level, suffix) under one item id, and scans and shared prices are kept by item id, so neither says which version a
--- price belongs to. An item whose class the client does not give counts as gear. `item` is D.Item(id) when at hand.
local gearClasses
function D.CanBeGear(id, item)
  if not gearClasses then
    gearClasses = {}
    for _, band in ipairs(E.DISENCHANT_BANDS) do gearClasses[band[2]] = true end
  end
  local class = item and item.class
  if class == nil then
    local instant = C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant
    if type(instant) == "function" then
      local ok, _, _, _, _, _, classID = pcall(instant, id)
      class = ok and E.Readable(classID) or nil
    end
  end
  return class == nil or gearClasses[class] == true, class
end

function D.Value(realm, mats)
  local value, missing, fresh = 0, false, true
  for id, units in pairs(mats) do
    local price, current = D.Price(realm, id)
    if price == nil then missing = true else value = value + price * units end
    fresh = fresh and current
  end
  return math.floor(value), missing, fresh
end

function D.Label(id)
  local item = D.Item(id)
  local icon = item and item.icon or "Interface\\Icons\\INV_Misc_QuestionMark"
  local name = item and type(item.name) == "string" and item.name or ("Item " .. id)
  return "|T" .. icon .. ":14:14:0:0|t " .. name
end

local function itemName(id)
  local item = D.Item(id)
  return item and type(item.name) == "string" and item.name or ("Item " .. id)
end

-- What every character on this install got from disenchanting this item: { count, mats = { [id] = units } }, or nil.
-- Kept per item until D.Record adds a row, so a tooltip does not reread up to 500 rows a character each time.
local gotCache = {}
local function got(id)
  local hit = gotCache[id]
  if hit ~= nil then return hit or nil end
  local logs = type(EverlootDB) == "table" and type(EverlootDB.disenchantLog) == "table" and EverlootDB.disenchantLog
  local out = { count = 0, mats = {} }
  for _, list in pairs(logs or {}) do
    for _, row in ipairs(type(list) == "table" and list or {}) do
      if type(row) == "table" and row.item == id and type(row.mats) == "table" then
        out.count = out.count + 1
        for mat, n in pairs(row.mats) do out.mats[mat] = (out.mats[mat] or 0) + n end
      end
    end
  end
  gotCache[id] = out.count > 0 and out or false
  return out.count > 0 and out or nil
end

local function afterCut(copper, cut) return copper and math.floor(copper * (1 - cut)) end

--- Per-item net estimates shared by the tooltip and the bag review. `bound` is what the caller knows of the item:
--- a bound item sells to a vendor only. An unbound item the house has no price for sells to the vendor too, so the
--- verdict is given against the vendor instead of staying silent: a file that never saw the item is no doubt about
--- what the vendor pays. A house price that is old or thin still leaves the sale uncertain. `saleSource` names
--- which of the two the sale is. While the shared prices are being checked (`checking`) an unbound item has no sale: the
--- vendor price is not the answer yet.
function D.Compare(realm, id, rows, item, bound)
  local mats = {}
  for _, r in ipairs(rows) do mats[r.id] = r.mean end
  local gross, missing, fresh = D.Value(realm, mats)
  local cut = E.SellCheck and E.SellCheck.Cut(E:MarketHouse()) or 0.05
  local auction, auctionFresh
  if not bound then auction, auctionFresh = D.Price(realm, id) end
  local checking = D.Checking(realm)
  local vendor = item and whole(item.sell, 0) and item.sell or nil
  local auctionNet = afterCut(auction, cut)
  local sale = (bound or not checking) and (auction or vendor) and math.max(auctionNet or 0, vendor or 0) or nil
  local value = afterCut(gross, cut)
  local saleCertain = sale and vendor and (bound or not auction or auctionFresh)
  local saleSource = sale and ((bound or not auction or (vendor or 0) >= auctionNet) and "vendor" or "auction") or nil
  return {
    net = not (missing and gross == 0) and value or nil,
    sale = sale, missing = missing, fresh = fresh, saleCertain = saleCertain, saleSource = saleSource,
    auction = auction, cut = cut, checking = checking,
    gain = not missing and fresh and saleCertain and (value - sale) or nil,
  }
end

--- The tooltip block for an armor or weapon in a disenchant band: one headline with what disenchanting pays against
--- what selling pays (the better of the auction estimate and the vendor price, named: "vs vendor" or "vs auction"),
--- both as the player is paid, after the house cut on anything sold at auction, and which is worth more when every
--- price is known and current; then each material with its chance, units and price; then what this install's own
--- disenchants of the item gave. Compact mode keeps the headline alone. `bound` is what the caller knows of the
--- hovered copy (a bag slot's flag); nil when the client cannot say. Nothing without a disenchant block in the file.
function D.Lines(realm, id, compact, bound)
  local band, item = D.Band(id)
  if not band then return {} end
  local out = {}
  local function add(text, left, right)
    out[#out + 1] = { text = text, left = left, right = right, r = 0.788, g = 0.765, b = 0.69, wrap = true }
  end
  local rows, file = D.Yields(band)
  -- No disenchant block in the file (no Desktop App, or an older one) or one still being checked: say nothing, so
  -- an armor or weapon tooltip is not one line longer for every player who never fetched the data.
  if file.status == "absent" or file.status == "verifying" then return out end
  if not rows or #rows == 0 then
    add(file.status == "bad" and "Disenchant: data failed its checksum" or "Disenchant: not enough data yet")
    return out
  end
  local estimate = D.Compare(realm, id, rows, item, bound)
  local gain, sell = estimate.gain, estimate.sale
  local verdict = ""
  if gain then
    verdict = gain > 0 and ": better than selling" or gain < 0 and ": selling is better" or ": same as selling"
  end
  local function amount(coins)
    if not estimate.net then return "not priced" end
    return (estimate.missing and "at least " or "") .. coins(estimate.net)
  end
  local function against(coins)
    return sell and (" vs " .. (estimate.saleSource == "vendor" and "vendor " or "auction ") .. coins(sell)) or ""
  end
  local none = estimate.checking and "price still being checked" or "no price"
  if estimate.checking then
    add("Disenchant · prices still being checked", "Disenchant", "prices still being checked")
  else
    add("Disenchant" .. verdict .. " · " .. amount(E.Coins) .. against(E.Coins), "Disenchant" .. verdict,
    amount(E.PriceCoinIcons) .. against(E.PriceCoinIcons))
  end
  if compact then return out end

  for _, r in ipairs(rows) do
    local name = itemName(r.id)
    local pct = 100 * r.hit / r.n
    local quantity = r.min == r.max and tostring(r.min) or (r.min .. "-" .. r.max)
    local chance = string.format(pct >= 10 and "%.0f%%" or "%.1f%%", pct) .. " · " .. quantity
    local price = D.Price(realm, r.id)
    add("  " .. name .. " · " .. chance .. " · " .. (price and (E.Coins(price) .. " each") or none),
      "  " .. D.Label(r.id), chance .. " · " .. (price and (E.PriceCoinIcons(price) .. " each") or none))
  end
  if estimate.net or estimate.auction then add(string.format("  Auction amounts are after the %.0f%% house cut", 100 * estimate.cut)) end
  local day = E.StaleDay(file.asOf)
  if day then add("  Disenchant data from " .. day) end
  if not estimate.fresh and not estimate.missing then add("  Prices are stale, thin or their age is unknown") end
  local mine = got(id)
  if mine then
    local ids, parts = {}, {}
    for mat in pairs(mine.mats) do ids[#ids + 1] = mat end
    table.sort(ids)
    for _, mat in ipairs(ids) do parts[#parts + 1] = itemName(mat) .. " × " .. mine.mats[mat] end
    add("  You got: " .. table.concat(parts, ", ") .. " (" .. mine.count .. (mine.count == 1 and " disenchant)" or " disenchants)"))
  end
  return out
end

local function history()
  local key = E.CharacterKey()
  if not key or type(EverlootDB) ~= "table" then return {} end
  EverlootDB.disenchantLog = EverlootDB.disenchantLog or {}
  local list = EverlootDB.disenchantLog[key] or {}
  EverlootDB.disenchantLog[key] = list
  return list
end

function D.Record(id, materials, source)
  if not whole(id, 1) then return end
  local list = history()
  -- Item GUIDs are local deduplication keys only, bounded with their entries.
  for _, row in ipairs(list) do if source and row.source == source then return end end
  local mats = {}
  for _, m in ipairs(materials) do
    if whole(m.itemId, 1) and whole(m.count, 1) then mats[m.itemId] = (mats[m.itemId] or 0) + m.count end
  end
  if not next(mats) then return end
  local row = { t = time(), item = id, mats = mats, source = source }
  local item = D.Item(id)
  local h = item and item.name and E.Ledger and E.Ledger.ItemHistory(E.CurrentRealm(), item.name)
  if h then row.cost = h.averagePaid end
  list[#list + 1] = row
  while #list > 500 do table.remove(list, 1) end
  gotCache = {}
end

function D.History() return history() end
