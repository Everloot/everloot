-- Likely sales at this character's auction house, inferred from the player's own full scans. An estimate, never the
-- house's records, and it stays on this computer: nothing here is a record and nothing uploads it.
--
-- The rule. A full scan keeps one summary per item (listings, units, lowest ask, market value), never the listings
-- themselves, so sales are inferred per item between two consecutive complete scans of the same house: when the
-- units listed fell, the units that left are counted as likely sold at about the earlier scan's lowest ask, since
-- buyers take the cheapest listings first. Two scans more than 48 hours apart (the longest auction) are not compared:
-- everything between them could have expired. What the rule cannot know: a listing that expired or was cancelled
-- inside the window counts as sold, and listings posted between the scans hide sales of the same size, so the count
-- is a floor with some noise, which is why every label says "likely" and "about".
local E = Everloot
local S = {}
E.SalesHistory = S

S.PAIR_HOURS = 48       -- scans further apart than the longest auction are not compared
S.KEEP_DAYS = 30        -- likely-sale rows older than this leave the file
S.ROWS_PER_HOUSE = 6000 -- the most rows one house keeps; the oldest leave first
S.BANDS = 6             -- price bands down the heat map
S.DAYS = 7              -- days across it

local function number(value)
  value = E.Readable(value)
  if type(value) == "number" and value == value and value >= 0 and value < math.huge then return value end
end

--- Seconds since 1970 for "YYYY-MM-DDTHH:MM:SSZ", or nil.
function S.Seconds(text)
  local day = E.DayNumber(text)
  if not day then return nil end
  local h, m, s = tostring(text):match("T(%d%d):(%d%d):?(%d?%d?)")
  return day * 86400 + (tonumber(h) or 0) * 3600 + (tonumber(m) or 0) * 60 + (tonumber(s) or 0)
end

local function store(realm, house, create)
  local db = type(EverlootDB) == "table" and EverlootDB
  if not (db and realm and house) then return nil end
  if create then
    db.likelySales = db.likelySales or {}
    db.likelySales[realm] = db.likelySales[realm] or {}
    db.likelySales[realm][house] = db.likelySales[realm][house] or { pairs = {}, rows = {} }
  end
  local byRealm = db.likelySales and db.likelySales[realm]
  local s = byRealm and byRealm[house]
  if type(s) ~= "table" then return nil end
  s.pairs, s.rows = type(s.pairs) == "table" and s.pairs or {}, type(s.rows) == "table" and s.rows or {}
  return s
end

--- The complete full scans of one house this file still holds, oldest first: { scanId, at, seconds, items[id] =
--- { listings, units, min } }. An incomplete or inconsistent multipart scan is left out, as the market reader does.
function S.Scans(realm, house)
  if not (realm and house) then return {} end
  local groups = {}
  for _, row in ipairs(E:Rows("auction_snapshot")) do
    if type(row) == "table" and row.realm == realm and row.house == house and type(row.scanId) == "string"
        and type(row.capturedAt) == "string" and number(row.parts) and row.parts >= 1 and row.parts <= 1000
        and number(row.part) and row.part >= 1 and row.part <= row.parts and type(row.items) == "table" then
      local g = groups[row.scanId]
      if not g then
        g = { scanId = row.scanId, at = row.capturedAt, expected = row.parts, count = 0, seen = {}, items = {} }
        groups[row.scanId] = g
      end
      if g.at ~= row.capturedAt or row.parts ~= g.expected or g.seen[row.part] then g.invalid = true end
      g.count, g.seen[row.part] = g.count + 1, true
      for _, item in ipairs(row.items) do
        if type(item) == "table" and number(item[1]) and number(item[3]) and number(item[4]) and item[4] > 0 then
          g.items[item[1]] = { listings = number(item[2]) or 0, units = item[3], min = item[4] }
        end
      end
    end
  end
  local out = {}
  for _, g in pairs(groups) do
    g.seconds = S.Seconds(g.at)
    if not g.invalid and g.count == g.expected and g.seconds then out[#out + 1] = g end
  end
  table.sort(out, function(a, b) return a.seconds < b.seconds end)
  return out
end

--- Likely sales between two complete scans: { id, units, price, at, day } per item whose listed units fell, at the
--- earlier scan's lowest ask; nil when the scans are too far apart to compare.
function S.Infer(earlier, later)
  if not (earlier and later and earlier.seconds and later.seconds) then return nil end
  local gap = later.seconds - earlier.seconds
  if gap <= 0 or gap > S.PAIR_HOURS * 3600 then return nil end
  local rows = {}
  local day = E.DayNumber(later.at)
  for id, before in pairs(earlier.items) do
    local after = later.items[id]
    local left = before.units - (after and after.units or 0)
    if left > 0 then rows[#rows + 1] = { id = id, units = left, price = before.min, at = later.at, day = day } end
  end
  table.sort(rows, function(a, b) return a.id < b.id end)
  return rows
end

local function today()
  return E.DayNumber(date("!%Y-%m-%d")) or 0
end

--- Reads the retained scans of a house and adds the likely sales of every pair not folded in yet. Idempotent: each
--- pair of scans is folded once, by its two scan ids. Rows older than KEEP_DAYS leave; the oldest leave past the cap.
function S.Update(realm, house)
  local scans = S.Scans(realm, house)
  if #scans == 0 then return 0 end
  local s = store(realm, house, true)
  if not s then return 0 end
  local added = 0
  for i = 2, #scans do
    local key = scans[i - 1].scanId .. ">" .. scans[i].scanId
    if not s.pairs[key] then
      local rows = S.Infer(scans[i - 1], scans[i])
      s.pairs[key] = rows and #rows or 0
      for _, row in ipairs(rows or {}) do
        s.rows[#s.rows + 1] = { row.id, row.units, row.price, row.at, row.day }
        added = added + 1
      end
    end
  end
  local floor = today() - S.KEEP_DAYS
  local kept = {}
  for _, r in ipairs(s.rows) do
    if type(r) == "table" and number(r[5]) and r[5] >= floor then kept[#kept + 1] = r end
  end
  table.sort(kept, function(a, b) return tostring(a[4]) < tostring(b[4]) end)
  while #kept > S.ROWS_PER_HOUSE do table.remove(kept, 1) end
  s.rows = kept
  s.scans = #scans
  return added
end

--- How many complete scans of the house have ever been folded: the retained ones now, plus every pair folded before.
local function scanCount(realm, house)
  local s = store(realm, house, false)
  local pairs_ = 0
  for _ in pairs(s and s.pairs or {}) do pairs_ = pairs_ + 1 end
  local retained = #S.Scans(realm, house)
  return math.max(retained, pairs_ > 0 and pairs_ + 1 or 0)
end

--- One item's likely sales over the last `days` days, as a heat map: days across (oldest first, ending today), price
--- bands down (lowest first), `cells[d][b] = { units, scans }`; plus the last likely sale, the week's totals and the
--- unit-weighted average price. Nil with a message when there is not enough to say anything.
function S.Item(realm, house, id, days)
  days = days or S.DAYS
  S.Update(realm, house)
  if scanCount(realm, house) < 2 then
    return nil, "Scan this house twice on different days to see sales."
  end
  local s = store(realm, house, false)
  local last = today()
  local first = last - days + 1
  local rows = {}
  for _, r in ipairs(s and s.rows or {}) do
    if type(r) == "table" and r[1] == id and number(r[5]) and r[5] >= first and r[5] <= last and number(r[2]) and number(r[3]) then
      rows[#rows + 1] = r
    end
  end
  if #rows == 0 then
    return nil, "Nothing of this item likely sold in your scans of the last " .. days .. " days."
  end
  local lo, hi, units, value, scansSeen, lastRow = math.huge, 0, 0, 0, {}, nil
  for _, r in ipairs(rows) do
    lo, hi = math.min(lo, r[3]), math.max(hi, r[3])
    units, value = units + r[2], value + r[2] * r[3]
    scansSeen[r[4]] = true
    if not lastRow or tostring(r[4]) > tostring(lastRow[4]) then lastRow = r end
  end
  local bandCount = lo == hi and 1 or S.BANDS
  local width = (hi - lo) / bandCount
  local bands = {}
  for b = 1, bandCount do
    local from = math.floor(lo + (b - 1) * width)
    local to = b == bandCount and hi or math.floor(lo + b * width) - 1
    bands[b] = { from = from, to = math.max(from, to) }
  end
  local cells = {}
  for d = 1, days do
    cells[d] = {}
    for b = 1, bandCount do cells[d][b] = { units = 0, scans = {}, value = 0 } end
  end
  for _, r in ipairs(rows) do
    local d = r[5] - first + 1
    local b = width > 0 and math.min(bandCount, math.floor((r[3] - lo) / width) + 1) or 1
    local cell = cells[d][b]
    cell.units, cell.value = cell.units + r[2], cell.value + r[2] * r[3]
    cell.scans[r[4]] = true
  end
  local peak = 0
  for d = 1, days do
    for b = 1, bandCount do
      local cell = cells[d][b]
      local n = 0
      for _ in pairs(cell.scans) do n = n + 1 end
      cell.scans = n
      cell.average = cell.units > 0 and math.floor(cell.value / cell.units + 0.5) or nil
      peak = math.max(peak, cell.units)
    end
  end
  local scans = 0
  for _ in pairs(scansSeen) do scans = scans + 1 end
  return {
    id = id, days = days, firstDay = first, bands = bands, cells = cells, peak = peak,
    units = units, scans = scans, average = math.floor(value / units + 0.5),
    last = { price = lastRow[3], at = lastRow[4], units = lastRow[2] },
  }
end

local WEEKDAYS = { "Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed" } -- day 0 (1970-01-01) was a Thursday
local MONTHS = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" }

function S.Weekday(dayNumber)
  return WEEKDAYS[(dayNumber % 7) + 1]
end

local function shortDate(at)
  return E.ShortDay(at) or tostring(at):sub(1, 10)
end

local function scanTime(at)
  local h, m = tostring(at):match("T(%d%d):(%d%d)")
  return h and (h .. ":" .. m) or "?"
end

--- The heat map and its two summary lines for the item detail, as workspace lines: a heading, the purpose line, a
--- day header row, one row per price band with seven cells, then the last likely sale and the week's totals.
function S.DetailLines(realm, house, id)
  local lines = { { text = "Likely sales · last " .. S.DAYS .. " days · your scans", r = 1, g = 0.82, b = 0 } }
  lines[#lines + 1] = { text = "What likely sold at this house, from your scans. An estimate, not the house's records.", r = 0.8, g = 0.77, b = 0.69 }
  local ok, item, why = pcall(S.Item, realm, house, id, S.DAYS)
  if not ok then item, why = nil, "Likely sales could not be read." end
  if not item then
    lines[#lines + 1] = { text = why, r = 0.8, g = 0.77, b = 0.69 }
    return lines
  end
  local header = { left = "Price each", cells = {} }
  for d = 1, item.days do
    header.cells[d] = { fill = 0, caption = S.Weekday(item.firstDay + d - 1) }
  end
  lines[#lines + 1] = header
  for b = #item.bands, 1, -1 do
    local band = item.bands[b]
    local line = { left = E.Coins(band.from) .. (band.to > band.from and (" to " .. E.Coins(band.to)) or ""), cells = {} }
    for d = 1, item.days do
      local cell = item.cells[d][b]
      local dayNumber = item.firstDay + d - 1
      local tip
      if cell.units > 0 then
        tip = string.format("%s: about %d %s around %s, from %d %s", S.Weekday(dayNumber), cell.units,
          cell.units == 1 and "unit" or "units", E.Coins(cell.average), cell.scans, cell.scans == 1 and "scan" or "scans")
      else
        tip = S.Weekday(dayNumber) .. ": no likely sales in this band"
      end
      line.cells[d] = { fill = item.peak > 0 and cell.units / item.peak or 0, tip = tip }
    end
    lines[#lines + 1] = line
  end
  lines[#lines + 1] = { left = "Last likely sale",
    right = E.PriceCoinIcons(item.last.price) .. " on " .. shortDate(item.last.at) .. " (scan " .. scanTime(item.last.at) .. ")",
    text = "Last likely sale: " .. E.Coins(item.last.price) .. " on " .. shortDate(item.last.at) .. " (scan " .. scanTime(item.last.at) .. ")" }
  lines[#lines + 1] = { left = "Likely sales this week",
    right = string.format("%d units in %d %s, average %s", item.units, item.scans, item.scans == 1 and "scan" or "scans", E.PriceCoinIcons(item.average)),
    text = string.format("Likely sales this week: %d units in %d %s, average %s", item.units, item.scans, item.scans == 1 and "scan" or "scans", E.Coins(item.average)) }
  return lines
end

--- One tooltip line for the auction house with Shift held: what likely sold near the item's price this week.
function S.TooltipLine(realm, house, id)
  local ok, item = pcall(S.Item, realm, house, id, S.DAYS)
  if not ok or not item then return nil end
  local text = string.format("Likely sold about %d %s around %s this week (your scans)", item.units,
    item.units == 1 and "unit" or "units", E.Coins(item.average))
  return { text = text, left = "Likely sold this week", right = string.format("about %d around %s", item.units, E.Coins(item.average)),
    r = 0.8, g = 0.77, b = 0.69 }
end

--- The lowest ask your scans saw for an item on one day at this house, or nil: the retained scans first, then the
--- likely-sale rows (each carries the lowest ask of the scan it was inferred from).
function S.LowOnDay(realm, house, id, dayNumber)
  if not (realm and house and id and dayNumber) then return nil end
  local low
  for _, scan in ipairs(S.Scans(realm, house)) do
    local item = scan.items[id]
    if item and E.DayNumber(scan.at) == dayNumber then low = math.min(low or item.min, item.min) end
  end
  local s = store(realm, house, false)
  for _, r in ipairs(s and s.rows or {}) do
    if type(r) == "table" and r[1] == id and r[5] == dayNumber and number(r[3]) then low = math.min(low or r[3], r[3]) end
  end
  return low
end

--- The item id a scan named with this item name on this realm, or nil.
function S.ItemIdByName(realm, name)
  local names = type(EverlootDB) == "table" and EverlootDB.scanNames and EverlootDB.scanNames[realm]
  if type(names) ~= "table" or type(name) ~= "string" then return nil end
  for id, known in pairs(names) do
    if known == name and number(id) then return id end
  end
end

--- For a ledger sale (item name, time): the market low your scans saw that day, or nil.
function S.SaleComparison(realm, house, itemName, at)
  if type(at) ~= "number" then return nil end
  local id = S.ItemIdByName(realm, itemName)
  if not id then return nil end
  local dayNumber = E.DayNumber(date("!%Y-%m-%d", at))
  return S.LowOnDay(realm, house, id, dayNumber)
end
