"""Disenchant block, eligibility, tooltip switches and local history. The window has no Disenchanting tab: the item
tooltip says what a disenchant is worth against selling, the materials, and what this install got from the item."""
from pathlib import Path
import json
import zlib
from window_world import fresh

root = Path(__file__).parents[1]
api = """
UnitGUID = function() return 'Player-1-0001' end
now = 1794873600 + 3600
-- Today is the test's own day (2026-11-17), not the machine's, so the 2026-11-17 prices below never go stale.
date = function(format, t) return os.date(format, t or now) end
GetItemInfo = function(id)
  if id == 999 then return nil end
  return 'Item ' .. id, 'item:' .. id, id == 100 and 2 or 1, 10, 1, '', '', 1, '', 123, 20, id == 100 and 4 or 7
end
"""
lua = fresh(api=api, extra=("modules/disenchant_data.lua", "modules/disenchant.lua", "modules/sellcheck.lua"))
assert not (root / "modules/view_disenchanting.lua").exists(), "the Disenchanting tab is gone"
assert "view_disenchanting" not in (root / "Everloot.toc").read_text(encoding="utf-8"), "and out of the TOC"

def block(data, checksum=None):
    checksum = zlib.adler32(data.encode()) if checksum is None else checksum
    lua.execute(f"EverlootPricesDB = {{ disenchant = {{ data = {json.dumps(data)}, sum = {checksum}, dataAsOf = '2026-11-17T00:00:00Z' }} }}; Everloot:ResetPrices()")

lua.execute(r"""
local D, U = Everloot.Disenchant, Everloot.Window
assert(D.Band(100) == 4 and D.Band(101) == nil and D.Band(999) == nil)
Everloot.NO_DISENCHANT[100] = true
assert(D.Band(100) == nil)
Everloot.NO_DISENCHANT[100] = nil
local info = GetItemInfo
GetItemInfo = function(id)
  if id == 100 then return 'Item 100', 'item:100', 2, 4, 1, '', '', 1, '', 123, 20, 4 end
  return info(id)
end
assert(D.Band(100) == nil, 'Forever bands start at level 5')
GetItemInfo = info
assert(#D.Lines('Forever', 100) == 0, 'no disenchant block in the file: the tooltip says nothing')
assert(U.Open())
assert(EverlootWindow.nav.disenchanting == nil and U.Views.disenchanting == nil, 'no Disenchanting tab')
assert(not U.failed)
""")
block("4,200,8,10,1600,1,3;broken;4,201,11,10,1000,1,1;4,202,2,10,200,2,1;4,203,1,10,100,1,1")
lua.execute(r"""
local E, D = Everloot, Everloot.Disenchant
local rows = D.Yields(4)
-- A band the file has no rows for (uncommon armor, item level 16 to 20): one quiet line.
local info = GetItemInfo
GetItemInfo = function(id)
  if id == 105 then return 'Item 105', 'item:105', 2, 18, 1, '', '', 1, '', 123, 20, 4 end
  return info(id)
end
assert(D.Band(105) == 5 and D.Lines('Forever', 105)[1].text == 'Disenchant: not enough data yet')
GetItemInfo = info
assert(#rows == 2 and rows[1].mean == 1.6 and rows[2].id == 203, 'bad rows ignored; zeros included in mean')
local key = E.CharacterKey()
EverlootDB.roster = { [key] = { name = 'Samplechar', realm = 'Forever' } }
local function prices(materialPrice, itemPrice)
  local data = '100,' .. itemPrice .. ',10,10,100,2026-11-17,3;200,' .. materialPrice .. ',10,10,100,2026-11-17,3;203,50,50,50,100,2026-11-17,3'
  EverlootPricesDB.realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = '2026-11-17' } }
  E:ResetPrices()
end
prices(100, 70)
assert(D.Value('Forever', { [200] = 1.6, [203] = 0.1 }) == 165)
assert(D.Value('Another realm', { [200] = 1.6 }) == 0, 'never use another realm')
local originalHouse = UnitFactionGroup
UnitFactionGroup = function() return 'Horde' end
local value, missing = D.Value('Forever', { [200] = 1.6 })
assert(value == 0 and missing, 'never use another house')
UnitFactionGroup = originalHouse
value, missing = D.Value('Forever', { [200] = 1.6, [998] = 1 })
assert(value == 160 and missing, 'an unpriced material makes the known value a floor')
local lines = D.Lines('Forever', 100)
local function joined(lines) local t = {}; for _, l in ipairs(lines) do t[#t + 1] = l.text end; return table.concat(t, '\n') end
-- One headline: what disenchanting pays against what selling pays, both as the player would be paid. The materials
-- (1.6 x 1s + 0.1 x 50c = 1s 65c) and the item at auction (70c) both lose the 5% house cut (1s 56c and 66c); the 20c
-- vendor price has no cut. Then each material with its chance, units and its own price, and a note on the cut;
-- nothing else when the data is current and this install never disenchanted the item.
assert(lines[1].text == 'Disenchant: better than selling · 1s 56c vs auction 66c', lines[1].text)
assert(lines[1].left == 'Disenchant: better than selling' and lines[1].right:find('vs auction'), 'amounts in the value column')
assert(lines[2].text:find('Item 200 · 80%% · 1%-3 · 1s 0c each$'), lines[2].text)
assert(lines[3].text:find('Item 203 · 10%% · 1 · 50c each$'), lines[3].text)
assert(lines[4].text == '  Auction amounts are after the 5% house cut', lines[4].text)
assert(#lines == 4, joined(lines))
EverlootPricesDB.realms['forever|neutral'] = EverlootPricesDB.realms['forever|alliance']
E.auctionHouseKind = 'Neutral'
lines = D.Lines('Forever', 100)
assert(lines[1].text == 'Disenchant: better than selling · 1s 40c vs auction 59c', lines[1].text)
assert(lines[4].text == '  Auction amounts are after the 15% house cut', lines[4].text)
E.auctionHouseKind = nil
now = now + 2 * 86400
assert(#D.Lines('Forever', 100) == 4, 'two days is fresh')
now = now + 86400
assert(joined(D.Lines('Forever', 100)):find('Disenchant data from Nov 17', 1, true), 'old uploads carry a short day')
now = now - 3 * 86400
prices(10, 70)
assert(D.Lines('Forever', 100)[1].text == 'Disenchant: selling is better · 19c vs auction 66c', D.Lines('Forever', 100)[1].text)
prices(1, 2)
assert(D.Lines('Forever', 100)[1].text == 'Disenchant: selling is better · 5c vs vendor 20c', 'the vendor pays more than the house: ' .. D.Lines('Forever', 100)[1].text)
-- 21c of materials beats the 20c vendor price before the cut, not after it (19c): the verdict follows what is paid.
prices(10, 2)
assert(D.Lines('Forever', 100)[1].text == 'Disenchant: selling is better · 19c vs vendor 20c', D.Lines('Forever', 100)[1].text)
EverlootPricesDB.realms = nil; E:ResetPrices()
-- No house prices: the value is a floor and nothing is compared; the vendor price is still what selling pays.
assert(D.Lines('Forever', 100)[1].text == 'Disenchant · not priced vs vendor 20c', D.Lines('Forever', 100)[1].text)
assert(joined(D.Lines('Forever', 100)):find('no price'), 'a material without a price says so')
-- Materials priced but the item itself never seen at this house (a bound-looking item in a player's report): selling
-- means the vendor, and the verdict is given against it instead of staying silent.
local function pricesNoItem(materialPrice)
  local data = '200,' .. materialPrice .. ',10,10,100,2026-11-17,3;203,50,50,50,100,2026-11-17,3'
  EverlootPricesDB.realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = '2026-11-17' } }
  E:ResetPrices()
end
pricesNoItem(100)
assert(D.Lines('Forever', 100)[1].text == 'Disenchant: better than selling · 1s 56c vs vendor 20c', 'no house price for the item: the vendor is what selling pays: ' .. D.Lines('Forever', 100)[1].text)
-- A bound item cannot be sold at the house whatever the file says about it: the vendor again.
prices(100, 70)
assert(D.Lines('Forever', 100, false, true)[1].text == 'Disenchant: better than selling · 1s 56c vs vendor 20c', 'bound: ' .. D.Lines('Forever', 100, false, true)[1].text)
assert(D.Lines('Forever', 100)[1].text == 'Disenchant: better than selling · 1s 56c vs auction 66c', 'unbound: the house')
prices(100, 70)
local data = EverlootPricesDB.realms['forever|alliance'].data
EverlootPricesDB.realms['forever|alliance'].data = data:gsub('2026%-11%-17', '2026-11-01')
EverlootPricesDB.realms['forever|alliance'].sum = E.Adler32(EverlootPricesDB.realms['forever|alliance'].data)
E:ResetPrices()
assert(D.Lines('Forever', 100)[1].text == 'Disenchant · 1s 56c vs auction 66c', 'stale prices: no verdict')
assert(joined(D.Lines('Forever', 100)):find('Prices are stale, thin or their age is unknown'))
prices(100, 70)
E:InitModules()
local function hover()
  local tip = { lines = {} }
  tip.AddLine = function(self, t) self.lines[#self.lines + 1] = t end
  tip.AddDoubleLine = function(self, l, r) self.lines[#self.lines + 1] = l .. ': ' .. r end
  for _, f in ipairs(tooltipCalls) do f(tip, { id = 100 }) end
  return table.concat(tip.lines, '\n')
end
assert(hover():find('Disenchant: better than selling', 1, true) and hover():find('Item 200'))
-- The hovered bag slot says the item is bound: the tooltip compares against the vendor, whatever the house price.
C_Container = { GetContainerItemInfo = function(bag, slot) return { stackCount = 1, isBound = bag == 0 and slot == 1 } end }
local function hoverBag(slot)
  local tip = { lines = {}, processingInfo = { getterName = 'GetBagItem', getterArgs = { 0, slot } } }
  tip.AddLine = function(self, t) self.lines[#self.lines + 1] = t end
  tip.AddDoubleLine = function(self, l, r) self.lines[#self.lines + 1] = l .. ': ' .. r end
  for _, f in ipairs(tooltipCalls) do f(tip, { id = 100 }) end
  return table.concat(tip.lines, '\n')
end
assert(hoverBag(1):find('vs vendor', 1, true), 'a bound bag item compares against the vendor: ' .. hoverBag(1))
assert(hoverBag(2):find('vs auction', 1, true), 'an unbound bag item compares against the house: ' .. hoverBag(2))
C_Container = nil
EverlootDB.tooltipDisenchant = false
assert(not hover():find('Disenchant'))
EverlootDB.tooltipDisenchant = true; EverlootDB.tooltip = 'off'
assert(hover() == '')
EverlootDB.tooltip = 'compact'
-- Compact: the headline alone.
assert(hover():find('Disenchant: better than selling', 1, true) and not hover():find('Item 200') and not hover():find('80%%'), hover())
EverlootDB.tooltip = 'full'
local function gotLine() return joined(D.Lines('Forever', 100)):match('[^\n]*You got[^\n]*') end
assert(gotLine() == nil, 'never disenchanted here: no line about it')
E.Ledger.Record(key, 'auction_spend', 60, { itemName = 'Item 100', count = 3 })
local records = #E:Rows('loot')
D.Record(100, { { itemId = 200, count = 2 }, { itemId = 200, count = 1 } }, 'source-1')
D.Record(100, { { itemId = 200, count = 3 } }, 'source-1')
assert(#D.History() == 1 and D.History()[1].mats[200] == 3 and D.History()[1].cost == 20)
assert(#E:Rows('loot') == records and EverlootDB.records.disenchantLog == nil)
E.Ledger.Record(key, 'auction_spend', 1000, { itemName = 'Item 100', count = 1 })
assert(D.History()[1].cost == 20, 'cost saved at the time, not repriced')
-- The tooltip says what this install got from the item, from the local history; last in the block, in full mode only.
-- The history (up to 500 rows a character) is read once per item, not on every tooltip; a new disenchant rereads it.
local reads, rawPairs = 0, pairs
pairs = function(t, ...) if t == EverlootDB.disenchantLog then reads = reads + 1 end return rawPairs(t, ...) end
assert(gotLine() == '  You got: Item 200 × 3 (1 disenchant)', gotLine())
assert(D.Lines('Forever', 100)[#D.Lines('Forever', 100)].text == gotLine(), 'the last line of the block')
assert(reads == 1, 'four tooltips read the history once: ' .. reads)
D.Record(100, { { itemId = 200, count = 4 } }, 'source-new')
assert(gotLine() == '  You got: Item 200 × 7 (2 disenchants)' and reads == 2, 'a new disenchant clears the cache: ' .. reads)
pairs = rawPairs
assert(#D.Lines('Forever', 100, true) == 1, 'compact keeps the headline alone')
for i = 2, 502 do D.Record(100, { { itemId = 200, count = 1 } }, 'source-' .. i) end
assert(#D.History() == 500 and D.History()[1].source == 'source-3')
local oldKey = E.CharacterKey
E.CharacterKey = function() return 'another-character' end
assert(#D.History() == 0, 'each character has its own log')
D.Record(999, { { itemId = 998, count = 1 } })
assert(D.History()[1].cost == nil)
-- Every character on this install counts toward the line; another item's disenchants do not.
D.Record(100, { { itemId = 200, count = 2 }, { itemId = 203, count = 1 } }, 'alt-1')
assert(gotLine() == '  You got: Item 200 × 502, Item 203 × 1 (501 disenchants)', gotLine())
E.CharacterKey = oldKey
assert(not Everloot.Window.failed)
""")
# One rule for every gold screen: the own scan answers from the shared price's day on, else the shared price does.
lua.execute(r"""
local E, D = Everloot, Everloot.Disenchant
local noon, kept = 1794873600 + 12 * 3600, E.OwnScan
now = noon
local own
E.OwnScan = function() return own end
local function mine(at, quantity, value) own = { scanId = 'x', at = at, scanAt = at, house = 'Alliance',
  items = { [200] = { 200, 1, quantity or 50, 700, value or 700 } } } end
local function file(day, quantity)
  local data = '200,100,90,100,' .. (quantity or 50) .. ',' .. day .. ',3'
  EverlootPricesDB.realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = '2026-11-17' } }
  E:ResetPrices()
end
local function answer(name, price, current)
  local got, fresh = D.Price('Forever', 200)
  assert(got == price and (fresh and true or false) == current, name .. ': ' .. tostring(got) .. ' ' .. tostring(fresh))
end
file('2026-11-17'); mine(noon - 11 * 3600); answer('own scan of the same day', 700, true)
mine(noon - 13 * 3600); answer('own scan of the day before', 100, true)
file('2026-11-16'); answer('own scan of the shared day', 700, true)
file('2026-11-15'); answer('own scan newer than the shared price', 700, true)
file('2026-11-17', 5); assert(select(2, D.Price('Forever', 200)) ~= true, 'a newer thin price is not current')
assert(D.Price('Forever', 200) ~= 700, 'and the older own one does not take its place')
file('2026-11-13'); mine(noon - 5 * 86400); assert(not select(2, D.Price('Forever', 200)), 'both too old')
file('2026-11-17'); mine(noon - 3600, 0, 0); answer('a search that found none', 100, true)
own = nil; answer('no own scan', 100, true)
E.OwnScan = kept; now = 1794873600 + 3600
""")
block("4,200,1,1,1000,1,1", 1)
lua.execute("assert(Everloot.Disenchant.Yields(4) == nil); assert(Everloot.Disenchant.Lines('Forever', 100)[1].text:find('checksum'))")
print("Disenchant contracts: PASS")
