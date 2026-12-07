"""Run with: uv run --with lupa python addon/tests/sales_history_contract.py

Likely sales from the player's own full scans (modules/sales_history.lua): units that left between two complete
scans of the same house within 48 hours count as likely sold at the earlier scan's lowest ask; scans further apart
compare nothing. The rows stay in the file outside the records (never uploaded), each scan pair folds once, the item
detail draws a 7-day heat map with its last sale and weekly totals, the auction house tooltip says it with Shift
held under its own switch, and a ledger sale compares with the market low your scans saw that day.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert toc.index("modules\\prices.lua") < toc.index("modules\\sales_history.lua") < toc.index("modules\\auctiontab.lua"), \
    "likely sales load after the price reader and before the tab that draws them"
for name in ("uploader.ts", "prices.ts", "sync-sender.ts"):
    source = (root.parent / "companion" / "src" / name).read_text(encoding="utf-8")
    assert "likelySales" not in source, f"{name} never reads the likely-sale rows"

lua = LuaRuntime()
lua.execute("""
now = 1000000
time = function() return now end
today = '2026-12-06'
date = function(fmt, at)
  if at then return os.date(fmt, at) end
  return today .. 'T10:00:00Z'
end
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
SlashCmdList = {}
local function newFrame(kind, name, parent)
  return {
    kind = kind, name = name, parent = parent,
    RegisterEvent = function() end,
    SetScript = function(self, script, f) self.scripts = self.scripts or {}; self.scripts[script] = f; if script == 'OnEvent' then self.onEvent = f end end,
    HookScript = function(self, _, f) self.hooks = self.hooks or {}; table.insert(self.hooks, f) end,
    SetSize = function() end, SetPoint = function() end,
    SetText = function(self, t) self.text = t end,
    SetEnabled = function(self, enabled) self.enabled = enabled end,
  }
end
CreateFrame = newFrame
timers = {}
C_Timer = { After = function(seconds, f) table.insert(timers, { seconds = seconds, f = f }) end }
GetRealmName = function() return 'Forever' end
UnitFactionGroup = function() return 'Alliance', 'Alliance' end
shift = false
IsShiftKeyDown = function() return shift end
tooltipCalls = {}
Enum = { TooltipDataType = { Item = 0 } }
TooltipDataProcessor = { AddTooltipPostCall = function(kind, f) table.insert(tooltipCalls, { kind = kind, f = f }) end }
function tooltipFor(itemId)
  local tip = { lines = {} }
  tip.AddLine = function(self, text) table.insert(self.lines, text) end
  for _, c in ipairs(tooltipCalls) do c.f(tip, { id = itemId }) end
  return table.concat(tip.lines, '\\n')
end
""")
for file in ["core.lua", "modules/auctions.lua", "modules/prices.lua", "modules/drops.lua", "modules/sales_history.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))

lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
Everloot:InitModules()
local E, S = Everloot, Everloot.SalesHistory
assert(S and E.SalesHistory == S, 'the module registers')
local function scan(id, at, house, items)
  return { scanId = id, part = 1, parts = 1, realm = 'Forever', house = house or 'Alliance', capturedAt = at, items = items }
end
-- Linen (2589) and Silk (4306). An old scan three days before the pair: too far apart, nothing compares to it.
-- Then 12 units of Linen leave between the Saturday morning and evening scans; Silk is untouched. On Sunday Linen
-- is restocked (no sale) and 6 units of Silk leave.
EverlootDB.records.auction_snapshot = {
  scan('old', '2026-12-02T10:00:00Z', nil, { { 2589, 3, 50, 1400, 1450 }, { 4306, 1, 10, 300, 300 } }),
  scan('sat-am', '2026-12-05T09:00:00Z', nil, { { 2589, 3, 50, 1465, 1500 }, { 4306, 1, 10, 300, 300 } }),
  scan('sat-pm', '2026-12-05T18:20:00Z', nil, { { 2589, 2, 38, 1465, 1500 }, { 4306, 1, 10, 300, 300 } }),
  scan('sun', '2026-12-06T10:00:00Z', nil, { { 2589, 3, 60, 1491, 1500 }, { 4306, 1, 4, 300, 300 } }),
  scan('lonely', '2026-12-06T10:00:00Z', 'Horde', { { 2589, 1, 5, 2000, 2000 } }),
}
EverlootDB.scanNames = { Forever = { [2589] = 'Linen Cloth', [4306] = 'Silk Cloth' } }

-- 1. The rule: a pair within 48 h folds the units that left at the earlier lowest ask; a wider gap folds nothing.
local scans = S.Scans('Forever', 'Alliance')
assert(#scans == 4 and scans[1].scanId == 'old' and scans[4].scanId == 'sun', 'complete scans of the house, oldest first: ' .. #scans)
assert(S.Infer(scans[1], scans[2]) == nil, 'scans more than 48 hours apart are not compared')
local rows = S.Infer(scans[2], scans[3])
assert(#rows == 1 and rows[1].id == 2589 and rows[1].units == 12 and rows[1].price == 1465 and rows[1].at == '2026-12-05T18:20:00Z',
  'twelve units of Linen likely sold at the morning lowest ask: ' .. #rows)
rows = S.Infer(scans[3], scans[4])
assert(#rows == 1 and rows[1].id == 4306 and rows[1].units == 6 and rows[1].price == 300, 'restocked Linen sells nothing; six Silk left')

-- 2. The store: outside the records, each pair folded once, rebuilding adds nothing.
assert(S.Update('Forever', 'Alliance') == 2, 'two likely-sale rows folded')
assert(EverlootDB.likelySales.Forever.Alliance and #EverlootDB.likelySales.Forever.Alliance.rows == 2, 'rows kept under the realm and house')
assert(EverlootDB.records.likelySales == nil, 'never a record: nothing uploads it')
assert(S.Update('Forever', 'Alliance') == 0, 'a second pass folds no pair twice')
assert(EverlootDB.likelySales.Forever.Alliance.pairs['old>sat-am'] == 0 and EverlootDB.likelySales.Forever.Alliance.pairs['sat-am>sat-pm'] == 1,
  'each pair is remembered, the uncomparable one as empty')

-- 3. The item: a 7-day heat map ending today, one band when every sale had one price, totals and the last sale.
local item, why = S.Item('Forever', 'Alliance', 2589, 7)
assert(item, tostring(why))
assert(item.units == 12 and item.scans == 1 and item.average == 1465 and item.last.price == 1465 and item.last.at == '2026-12-05T18:20:00Z',
  'twelve units in one scan at 14s 65c, last on Saturday evening')
assert(#item.bands == 1 and item.bands[1].from == 1465 and item.bands[1].to == 1465, 'one price, one band')
assert(item.firstDay == E.DayNumber('2026-11-30') and item.cells[6][1].units == 12 and item.cells[6][1].scans == 1 and item.cells[7][1].units == 0,
  'Saturday is the sixth of seven days ending today')
assert(S.Weekday(E.DayNumber('2026-12-06')) == 'Sun' and S.Weekday(E.DayNumber('2026-12-05')) == 'Sat', 'weekday names from the day number')

-- 4. The detail lines: heading, purpose, a day header of seven cells, one band row, then the two summary lines.
local lines = S.DetailLines('Forever', 'Alliance', 2589)
assert(lines[1].text:find('Likely sales', 1, true) and lines[2].text == "What likely sold at this house, from your scans. An estimate, not the house's records.", 'heading and purpose')
assert(lines[3].left == 'Price each' and #lines[3].cells == 7 and lines[3].cells[7].caption == 'Sun' and lines[3].cells[1].caption == 'Mon', 'the day header ends today')
assert(lines[4].left == E.Coins(1465) and #lines[4].cells == 7 and lines[4].cells[6].fill == 1 and lines[4].cells[7].fill == 0, 'one band, Saturday lit')
assert(lines[4].cells[6].tip == 'Sat: about 12 units around ' .. E.Coins(1465) .. ', from 1 scan', lines[4].cells[6].tip)
assert(lines[4].cells[7].tip == 'Sun: no likely sales in this band', lines[4].cells[7].tip)
assert(lines[5].text == 'Last likely sale: ' .. E.Coins(1465) .. ' on Dec 5 (scan 18:20)', lines[5].text)
assert(lines[6].text == 'Likely sales this week: 12 units in 1 scan, average ' .. E.Coins(1465), lines[6].text)
-- Silk spans two bands when its price moves? One price here too; but an item with none this week says so.
local none, whyNone = S.Item('Forever', 'Alliance', 999, 7)
assert(none == nil and whyNone:find('Nothing of this item likely sold', 1, true), whyNone)
-- A house with one scan only asks for a second.
local lonely, whyLonely = S.Item('Forever', 'Horde', 2589, 7)
assert(lonely == nil and whyLonely == 'Scan this house twice on different days to see sales.', tostring(whyLonely))
assert(S.DetailLines('Forever', 'Horde', 2589)[3].text == 'Scan this house twice on different days to see sales.', 'the detail says it too')

-- 5. The tooltip at the auction house with Shift held, under its switch.
EverlootDB.tooltip = 'full'
E.auctionHouseOpen = true
shift = true
local tip = tooltipFor(2589)
assert(tip:find('Likely sold about 12 units around ' .. E.Coins(1465) .. ' this week (your scans)', 1, true), 'the Shift tooltip line: ' .. tip)
shift = false
assert(not tooltipFor(2589):find('Likely sold', 1, true), 'no line without Shift')
shift = true
EverlootDB.tooltipLikelySales = false
assert(not tooltipFor(2589):find('Likely sold', 1, true), 'the switch removes the line')
EverlootDB.tooltipLikelySales = nil
E.auctionHouseOpen = false
assert(not tooltipFor(2589):find('Likely sold', 1, true), 'the line belongs to the auction house')

-- 6. A ledger sale compares with the market low your scans saw that day; a day without a scan has none.
assert(S.ItemIdByName('Forever', 'Silk Cloth') == 4306, 'names from the scans find the item')
assert(S.LowOnDay('Forever', 'Alliance', 2589, E.DayNumber('2026-12-05')) == 1465, 'the day low is the lowest ask of that day')
assert(S.SaleComparison('Forever', 'Alliance', 'Linen Cloth', S.Seconds('2026-12-05T12:00:00Z')) == 1465, 'a Saturday sale compares with Saturday')
assert(S.SaleComparison('Forever', 'Alliance', 'Linen Cloth', S.Seconds('2026-12-04T12:00:00Z')) == nil, 'no scan that day, no comparison')
assert(S.SaleComparison('Forever', 'Alliance', 'Unknown Thing', S.Seconds('2026-12-05T12:00:00Z')) == nil, 'an item no scan named has none')

-- 7. Rows older than the window leave; the cap keeps the newest.
EverlootDB.likelySales.Forever.Alliance.rows[#EverlootDB.likelySales.Forever.Alliance.rows + 1] = { 2589, 1, 1000, '2026-10-01T10:00:00Z', E.DayNumber('2026-10-01') }
S.Update('Forever', 'Alliance')
assert(#EverlootDB.likelySales.Forever.Alliance.rows == 2, 'a row older than 30 days leaves')
""")
print("sales history contract PASS: units that left between two scans within 48 h count as likely sold at the earlier lowest ask; "
      "rows stay outside the records; the heat map, the Shift tooltip line and the sale comparison read them")
