-- What this character bought at the auction house beside what the same items are worth now, for the Gold page's
-- Purchases tab. It reads the ledger's confirmed purchases (ledger.lua) and this house's market value
-- (disenchant.lua D.Price: your latest scan, else the community file). It records nothing, changes no saved row,
-- uploads nothing and never says what became of a unit: a purchase cannot be matched to a later sale.

local E = Everloot
local P = {}
E.Purchases = P

local function whole(value) return type(value) == "number" and value >= 1 and value == math.floor(value) end

--- The ids this realm's scans gave each item name: id for a name one item has, false for a name several share.
--- Purchases recorded before the ledger kept ids are looked up here, by the whole name only.
local function idsByName(realm)
  local ids = {}
  local function add(names)
    if type(names) ~= "table" then return end
    for id, name in pairs(names) do
      if type(name) == "string" then
        if ids[name] == nil then ids[name] = id elseif ids[name] ~= id then ids[name] = false end
      end
    end
  end
  local saved = type(EverlootDB) == "table" and EverlootDB.scanNames
  if type(saved) == "table" then add(saved[realm]) end
  local scan = E:OwnScan(realm, nil, true)
  add(scan and scan.names)
  return ids
end

--- This house's market value for an item, its UTC day and where it is from; nil when missing, old or thin.
function P.Worth(realm, house, id)
  if not (E.Disenchant and realm and house) then return nil end
  local value, current, source = E.Disenchant.Price(realm, id)
  if not current or not whole(value) then return nil end
  local own = E:OwnScan(realm, house)
  local listed = own and own.house == house and own.items[id]
  if listed and type(listed[5]) == "number" and not (type(listed[3]) == "number" and listed[3] > E.THIN_UNITS) then return nil end
  return value, tostring(source):match("%d%d%d%d%-%d%d%-%d%d"), tostring(source):match("^your %a+") or "community prices"
end

--- The purchases of a period with `worth`, `day`, `source` and `change` (an estimate) where they are known, and
--- { count, spent, worth, valued }: `worth` adds up only the `valued` purchases with a value and a quantity.
function P.Read(key, fromTs, toTs)
  local rows, spent = E.Ledger.Purchases({ key }, fromTs, toTs)
  local sum = { count = #rows, spent = spent, worth = 0, valued = 0 }
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local cut = E.SellCheck and E.SellCheck.Cut(house)
  local names, prices
  for _, row in ipairs(rows) do
    local id = row.itemId
    if not id and row.itemName and realm then
      names = names or idsByName(realm)
      id = names[row.itemName] or nil
    end
    if id then
      prices = prices or {}
      if not prices[id] then prices[id] = { P.Worth(realm, house, id) } end
      row.worth, row.day, row.source = unpack(prices[id], 1, 3)
    end
    if row.worth and row.count then
      sum.worth = sum.worth + row.worth * row.count
      sum.valued = sum.valued + 1
      if cut then row.change = math.floor(row.worth * (1 - cut) + 1e-6) - row.each end
    end
  end
  return rows, sum
end
