"""Run with: uv run --with lupa --with jsonschema python addon/tests/farm_suggest_contract.py

Suggested farms (farm_suggest.lua) in the farm helper window: what ore and herbs sell for on the player's own auction
house after its cut, best first, and the zones they are found in, the player's own spots told apart from the zones
other installs reported. Thin, old and partial prices are not ranked and say why; what is not known is said. It makes
no game call that is not on the list below, and it saves, records and sends nothing. The last part plays the whole
flow: the Gold tab's button, Mining or Herbs, a farm picked from the list, Start and Stop.
"""
import re
import zlib
from calendar import timegm

from window_world import fresh, root

# --- Every game call farm_suggest.lua may make: an item's name and icon, and a zone's name. A new name needs a reason,
# and nothing that moves, targets, casts, buys, sells, posts, uses or gathers belongs on it.
GAME = {"C_Item", "C_Item.GetItemNameByID", "C_Item.GetItemIconByID", "C_Item.RequestLoadItemDataByID", "C_Map", "C_Map.GetMapInfo", "Everloot"}
ADDON = {
    "E.FarmSuggest", "E.STALE_DAYS", "E.THIN_UNITS", "E.DayNumber", "E.GATHER_ZONES", "E.CurrentAuctionMarket",
    "E.AuctionSeen", "E.AuctionSeen.Store",
    "E.AuctionSeen.revision", "E.SellCheck", "E.SellCheck.Cut", "E.Readable", "E.ShortDay", "E.ListedCount", "E.Coins", "E.GatherSkill",
}
METHODS = {"E:MarketHouse", "E:OwnScan", "E:LocalAuctionScan", "E:PriceFile", "E:CommunityPrice", "name:gsub"}
LUA = {"type", "pcall", "ipairs", "pairs", "tostring", "time", "date"}


def scan(source: str) -> None:
    """Fails on a call or read of the game that is not on the lists. It reads text: it catches a slip, not a disguise."""
    code = re.sub(r"--[^\n]*", "", re.sub(r'"(?:\\.|[^"\\\n])*"', '""', source))
    assert "'" not in code and "[[" not in code and "[=" not in code and not re.search(r'\[\s*"', code)
    for escape in ["_G", "getfenv", "setfenv", "loadstring", "RunScript", "getglobal", "Secure", "hooksecurefunc", "EverlootDB", "CreateFrame"]:
        assert escape not in source, f"farm_suggest.lua uses {escape}"
    code = re.sub(r"\s*\.{2,3}\s*", ",", code)
    chains = set(re.findall(r"(?<![\w.:])([A-Z]\w*(?:\.\w+)*)", code))
    used = {c for c in chains if c.split(".")[0] != "S" and c not in {"E", "KIND_WORD", "FEED"}}
    assert used <= GAME | ADDON, used - GAME - ADDON
    methods = {f"{owner}:{name}" for owner, name in re.findall(r"([\w.]*|[)\]]):(\w+)", code)}
    assert methods <= METHODS, methods - METHODS
    own = set(re.findall(r"local function (\w+)", code)) | {"fn", "function", "spots", "if", "and", "or", "not", "return", "elseif", "in"}
    bare = set(re.findall(r"(?<![\w.:])([a-z]\w*)\s*\(", code)) - own
    assert bare <= LUA, bare - LUA


source = (root / "modules" / "farm_suggest.lua").read_text(encoding="utf-8")
scan(source)
ANCHOR = "local requested = {}\n"
assert source.count(ANCHOR) == 1
for bad in ["C_Map.OpenWorldMap(1)", 'CastSpellByName("Mining")', 'E:Store("loot", {})', "C_AuctionHouse.PlaceBid(1, 1)", "EverlootDB.x = 1", 'SendChatMessage("x")', "C_Item.UseItemByName(1)"]:
    try:
        scan(source.replace(ANCHOR, ANCHOR + bad + "\n"))
    except AssertionError:
        continue
    raise SystemExit(f"the call scan accepts: {bad}")

# --- A world with a map, item names, loot windows, an own scan and a price file.
API = r"""
now = %d
date = function(format, at) return os.date(format, at or now) end
GetTime = function() return now end
mapId, px, py = 1413, 0.5, 0.5
MAPS = { [1411] = 'Durotar', [1413] = 'The Barrens', [1424] = 'Hillsbrad Foothills', [1433] = 'Redridge Mountains',
  [1441] = 'Thousand Needles', [1443] = 'Desolace' }
mapCalls = 0
C_Map = {
  GetBestMapForUnit = function() return mapId end,
  GetPlayerMapPosition = function() return { x = px, y = py } end,
  GetWorldPosFromMapPos = function(_, pos) return 0, { x = pos.x * 1000, y = pos.y * 1000 } end,
  GetMapInfo = function(id) mapCalls = mapCalls + 1; return MAPS[id] and { name = MAPS[id] } end,
}
NAMES = { [2770] = 'Copper Ore', [2771] = 'Tin Ore', [2772] = 'Iron Ore', [3858] = 'Mithril Ore', [765] = 'Silverleaf', [2447] = 'Peacebloom', [249391] = 'Pyrite' }
asked = 0
C_Item = C_Item or {}
C_Item.GetItemNameByID = function(id) return NAMES[id] end
C_Item.GetItemIconByID = function(id) return 1000 + id end
C_Item.RequestLoadItemDataByID = function() asked = asked + 1 end
UnitGUID = function(unit) if unit == 'player' then return 'Player-4242-0000000A' end end
slots, nodes = {}, 0
GetNumLootItems = function() return #slots end
GetLootSlotLink = function(i) return slots[i].link end
GetLootSlotInfo = function() return 'icon', 'x', 1 end
GetLootSlotType = function() return 1 end
GetLootSourceInfo = function(i) return slots[i].guid, 1 end
ORE, HERB = 2575, 2366
function gather(spell, name, object, ...)
  nodes = nodes + 1
  fire('UNIT_SPELLCAST_SENT', 'player', name, 'Cast-' .. nodes, spell)
  slots = {}
  for i, id in ipairs({ ... }) do
    slots[i] = { link = 'item:' .. id, guid = 'GameObject-0-1-2-3-' .. object .. '-' .. string.format('%%010d', nodes) }
  end
  fire('LOOT_OPENED'); fire('LOOT_CLOSED')
end
function at(x, y) px, py = x / 1000, y / 1000 end
function press(b) assert(b:IsShown(), 'the button is not there'); b.scripts.OnClick(b) end
function win() return EverlootFarmFrame end
function open() SlashCmdList.EVERLOOT('gph farm') end
-- { itemId, auctions, quantity, min, value } rows of a full scan made `age` seconds ago.
scans = 0
function ownScan(house, age, items, market)
  market = market or 'Forever'
  scans = scans + 1
  EverlootDB.records.auction_snapshot = EverlootDB.records.auction_snapshot or {}
  table.insert(EverlootDB.records.auction_snapshot, { scanId = 's' .. scans, house = house, items = items })
  EverlootDB.houseScans = EverlootDB.houseScans or {}
  EverlootDB.houseScans[market] = EverlootDB.houseScans[market] or {}
  EverlootDB.houseScans[market][house] = { scanId = 's' .. scans, at = now - age }
end
function priceFile(house, day, data)
  EverlootPricesDB = { realms = { ['forever|' .. house] = { data = data, sum = Everloot.Adler32(data), dataAsOf = day } } }
  Everloot:ResetPrices()
end
-- The price file fails its checksum.
function breakFile()
  for _, file in pairs(EverlootPricesDB.realms) do file.sum = Everloot.Adler32('another file') end
  Everloot:ResetPrices()
end
-- Every row of the list, over all its pages.
function rowsText()
  while win().up:IsShown() do press(win().up) end
  local out = {}
  while true do
    for _, row in ipairs(win().rows) do
      if row:IsShown() then
        local line = row.label.text .. ' > ' .. (row.age.text or '') .. (row.switch:IsShown() and ' [' .. row.switch.text .. ']' or '')
        if out[#out] ~= line then out[#out + 1] = line end
      end
    end
    if not win().down:IsShown() then break end
    press(win().down)
  end
  return table.concat(out, '\n')
end
-- Presses the button of the first row whose text starts with `text`.
function pressRow(text)
  while win().up:IsShown() do press(win().up) end
  while true do
    for _, row in ipairs(win().rows) do
      if row:IsShown() and row.label.text:sub(1, #text) == text then return press(row.switch) end
    end
    assert(win().down:IsShown(), text .. ' is not in the list')
    press(win().down)
  end
end
function has(text) assert(rowsText():find(text, 1, true), text .. '\n--- not in\n' .. rowsText()) end
function hasNot(text) assert(not rowsText():find(text, 1, true), text .. '\n--- is in\n' .. rowsText()) end
function note(text) assert(win().note.text:find(text, 1, true), text .. '\n--- not in\n' .. win().note.text) end
function order(...)
  local text, last = rowsText(), 0
  for _, part in ipairs({ ... }) do
    local where = text:find(part, last + 1, true)
    assert(where, part .. ' is not there, or not in this order\n' .. text)
    last = where
  end
end
""" % timegm((2026, 12, 28, 10, 0, 0))
EXTRA = ("modules/auction_seen.lua", "modules/gather_zones.lua", "modules/farm_suggest.lua", "modules/farm.lua", "modules/openworld.lua")


def world(saved: str = "nil", api: str = ""):
    return fresh(saved, API + api, extra=EXTRA)


# --- The order is one pure function: items with a zone, then those with none known, then prices not ranked, then items
# without a price. Inside each, the highest price for one first; equal prices by item id.
lua = world()
lua.execute(r"""
local S = Everloot.FarmSuggest
local function item(id, net, why, zones) return { id = id, price = net and { net = net, why = why }, zones = zones and { {} } or {} } end
local function ids(rows) local out = {}; for i, r in ipairs(S.Order(rows)) do out[i] = r.id end; return table.concat(out, ' ') end
local rows = { item(1, nil, nil, true), item(2, 900, 'old', true), item(3, 500), item(4, 10, nil, true), item(6, 20, nil, true), item(5, 20, nil, true), item(7, 950, 'thin') }
assert(ids(rows) == '5 6 4 3 7 2 1', ids(rows))
assert(ids({ rows[7], rows[3], rows[1], rows[5], rows[2], rows[6], rows[4] }) == '5 6 4 3 7 2 1', 'the start order does not matter')

-- One item's price: after the cut, from this house only, and with the reason when it is not ranked.
local E, day = Everloot, 86400
local function price(row, scan, file, extra)
  local from = { house = 'Horde', cut = 0.05, now = now, today = E.DayNumber('2026-12-28'), asOf = '2026-12-28',
    scan = scan and { house = scan.house or 'Horde', at = scan.at or now, partial = scan.partial, items = { [1] = row } } or nil,
    file = file and function(id) return id == 1 and file or nil end }
  for k, v in pairs(extra or {}) do from[k] = v end
  return S.Price(1, from)
end
local good = { 1, 9, 40, 90, 101 }
local p = price(good, {})
assert(p.net == 95 and p.source == 'scan' and p.at == now and p.listed == 40 and p.why == nil, 'rounded down after the cut')
assert(price(good, {}, nil, { cut = 0.15 }).net == 85)
assert(price(good, { house = 'Alliance' }) == nil, 'the other house is never used')
assert(price(good, {}, nil, { house = false }) == nil)
assert(price({ 1, 9, 5, 90, 100 }, {}).why == 'only 5 listed' and price({ 1, 9, 6, 90, 100 }, {}).why == nil)
assert(price(good, { at = now - 2 * day }).why == nil and price(good, { at = now - 3 * day }).why == '3 days old')
assert(price(good, { at = now + 60 }).why == 'its date is not known')
assert(price(good, { partial = true }).why == 'part of the market')
assert(price({ 1, 9, 40, 90 }, {}).why == 'only its lowest price is known' and price({ 1, 9, 40, 90 }, {}).net == 85)
assert(price({ 1, 0, 0 }, {}) == nil, 'none listed is no price')
-- A search of this house answers when it is newer than the scan, and without a scan of this house.
local search = { seen = { [1] = { 1, 9, 40, 90, 100, now - 30 } } }
for _, scan in ipairs({ { at = now - 9 * day, partial = true }, { house = 'Alliance' }, false }) do
  p = price(good, scan, nil, search)
  assert(p.source == 'search' and p.at == now - 30 and p.why == nil)
end
assert(price(good, { at = now - 30 }, nil, search).source == 'scan', 'an older search gives way to the scan')
-- The price file: used without an own price, or when it is the newer of the two. Its own age counts, both dates.
local file = { market = 200, min = 150, quantity = 30, day = '2026-12-27' }
assert(price(nil, nil, file).net == 190 and price(nil, nil, file).source == 'file' and price(nil, nil, file).day == '2026-12-27')
assert(price(good, {}, file).source == 'scan', 'the newer own scan answers')
assert(price(good, { at = (E.DayNumber('2026-12-27')) * day }, file).source == 'scan', 'from the day of the file on')
assert(price(good, { at = (E.DayNumber('2026-12-27')) * day - 1 }, file).net == 190, 'a scan from the day before is older, also when it could be ranked')
p = price(good, { at = now - 9 * day }, { market = 200, quantity = 2, day = '2026-12-27' })
assert(p.source == 'file' and p.why == 'only 2 listed', 'an older scan never takes the place of a newer thin price')
assert(price({ 1, 9, 3, 90, 100 }, {}, file).why == 'only 3 listed', 'a newer thin scan is what the market is now')
assert(price({ 1, 9, 40, 90 }, {}, file).net == 190, 'a lowest price only does not replace a market price')
assert(price(good, { at = now - 9 * day }, { min = 150, quantity = 30, day = '2026-12-27' }).source == 'scan', 'nor the other way round')
assert(price(good, {}, nil, { checking = true }) == nil, 'no price while the file is being checked')
assert(price(nil, nil, { market = 200, quantity = 30, day = '2026-12-24' }).why == '4 days old')
assert(price(nil, nil, file, { asOf = '2026-12-20' }).why == '8 days old')
assert(price(nil, nil, { min = 150, quantity = 30, day = '2026-12-27' }).why == 'only its lowest price is known')
""")

# --- Day one: no scan, no price file, nothing gathered. The window opens on the suggestions, says how to get a price
# and still shows the zones.
lua = world()
lua.execute(r"""
open()
assert(win().heading.text == 'Suggested farms' and win().mode.text == 'Your spots')
note('No prices yet. Click Scan prices at the auction house, or get the price file with the Everloot Desktop App.')
note('zones 3 or more installs reported by'); note('That list is still short: no herb zone yet.')
has('Copper Ore > no price yet'); has('   Durotar: reported by 5 installs >')
has('   Hillsbrad Foothills: reported by 8 installs, lowest skill seen 44 >')
has('Redridge Mountains: ore, kind not known yet >'); has('   Redridge Mountains: reported by 3 installs')
hasNot('Mithril'); hasNot('Silverleaf'); hasNot('your spot'); hasNot('[Show]')
assert(EverlootDB.farm == nil, 'looking saves nothing')
-- Herbs alone: nothing is known, and it says that.
assert(not win().both:IsShown() and not win().view:IsShown())
press(win().ore); assert(win().heading.text == 'Suggested farms: Mining'); assert(not win().note.text:find('herb zone'))
press(win().herb); assert(win().heading.text == 'Suggested farms: Herbs' and rowsText() == ''); note('no herb zone yet')
press(win().both); assert(win().heading.text == 'Suggested farms' and not win().both:IsShown())
-- Your spots is one click away, and the window remembers the list for this session.
press(win().mode); assert(win().heading.text == 'Your spots' and win().mode.text == 'Suggested farms'); note('No spots yet')
open(); open(); assert(win().heading.text == 'Your spots')
""")

# --- With an own scan: ranked after the cut, the source and age of each price, own spots and reported zones apart.
lua = world()
lua.execute(r"""
ownScan('Alliance', 7200, { { 2770, 9, 40, 90, 100 }, { 2771, 9, 1240, 390, 400 }, { 2772, 1, 3, 9000, 9000 }, { 3858, 9, 60, 2000, 2000 }, { 765, 9, 80, 50, 60 } })
ownScan('Horde', 60, { { 2447, 9, 40, 90, 99999 } })
at(100, 100); gather(HERB, 'Silverleaf', 1617, 765, 2447)
at(300, 100); gather(ORE, 'Copper Vein', 1731, 2770, 2835)
at(500, 100); gather(ORE, 'Copper Vein', 1731, 2770)
open()
local C = Everloot.Coins
note('What one sells for at the Alliance auction house after its 5% cut. This is not gold per hour.')
order('Tin Ore > sells for ' .. C(380), 'Copper Ore > sells for ' .. C(95), 'Silverleaf > sells for ' .. C(57),
  'Mithril Ore > sells for ' .. C(1900), 'No zone known yet', 'Iron Ore > sells for ' .. C(8550), 'Not ranked: only 3 listed', 'Peacebloom > no price yet')
has('   Your scan, 2 h ago, 40 listed'); has('   Your scan, 2 h ago, 1,240 listed')
-- Own spots first, then what others reported, also for the same zone.
order('Copper Ore', '   The Barrens: your 2 spots >  [Show]', '   Hillsbrad Foothills: reported by 8', '   Durotar: reported by 5', '   The Barrens: reported by 5')
has('   The Barrens: your spot >  [Show]'); hasNot(C(99999)); hasNot('2835')
-- Nothing calls a price a rate, a skill a requirement, or a zone the best.
local all = (rowsText() .. win().note.text):lower():gsub('this is not gold per hour', '')
for _, word in ipairs({ 'per hour', '/h', 'earn', 'require', 'you need', 'best' }) do assert(not all:find(word, 1, true), word) end
-- The herbs filter holds herbs only.
press(win().ore); hasNot('Silverleaf'); press(win().herb); has('Silverleaf'); hasNot('Copper Ore')
press(win().both)
-- Show opens the player's own spots in that zone, and only those; the button under it gives all of them back.
mapId = 1424; at(100, 100); gather(ORE, 'Tin Vein', 1732, 2771); mapId = 1413
Everloot.Farm.Refresh(true)
while win().up:IsShown() do press(win().up) end
local clicked
for _ = 1, 20 do
  for _, row in ipairs(win().rows) do
    if not clicked and row:IsShown() and row.label.text == '   The Barrens: your 2 spots' then clicked = true; press(row.switch); break end
  end
  if clicked or not win().down:IsShown() then break end
  press(win().down)
end
assert(clicked and win().heading.text == 'Your spots in The Barrens' and win().view.text == 'All your spots')
has('Copper Vein'); has('Silverleaf'); hasNot('Tin Vein')
press(win().view); assert(win().heading.text == 'Your spots'); has('Tin Vein')
-- A zone whose ores are not known yet has Show too, once the player has a spot there.
press(win().mode); hasNot('Redridge Mountains: reported by 3 installs|r >  [Show]'); press(win().mode)
for _, zone in ipairs(Everloot.GATHER_ZONES.zones) do if #zone.items == 0 then mapId = zone.map end end
at(800, 800); gather(ORE, 'Tin Vein', 1732, 2771); mapId = 1413
press(win().mode); has('Redridge Mountains: reported by 3 installs|r >  [Show]'); press(win().mode)
-- A group switched off leaves the suggestions too.
for _, spot in ipairs(EverlootDB.farm.spots) do Everloot.Farm.SetGroup(spot.group, false) end
press(win().mode); hasNot('your')
""")

# --- The spots remember only the ores and herbs, in the player's own file, and the recorded rows do not change.
lua.execute(r"""
local spots = EverlootDB.farm.spots
assert(spots[1].items[765] and spots[1].items[2447] and spots[2].items[2770] and not spots[2].items[2835])
for _, rows in pairs(EverlootDB.records) do for _, row in ipairs(rows) do assert(row.farm == nil and row.nodes == nil) end end
assert(EverlootDB.records.farm == nil)
""")

# --- A spot saved before the items were kept: its zone has Show at once, and it joins the item on the next visit.
# Another realm's spots never do.
lua = world("{ farm = { nextGroup = 3, groups = { {}, {} }, spots = { { kind = 'ore', name = 'Copper Vein', realmId = '4242', realm = 'Forever', mapId = 1413, zone = 'The Barrens', x = 10, y = 10, wx = 100, wy = 100, instance = 0, last = 5, visits = 1, group = 1 }, { kind = 'ore', name = 'Copper Vein', realmId = '9', mapId = 1411, zone = 'Durotar', x = 10, y = 10, last = 5, visits = 1, group = 2, items = { [2770] = true } } } } }")
lua.execute(r"""
open(); hasNot('your')
has('   The Barrens: reported by 5 installs >  [Show]'); hasNot('Durotar: reported by 5 installs >  [Show]')
pressRow('   The Barrens: reported by 5 installs')
assert(win().heading.text == 'Your spots in The Barrens'); has('Copper Vein')
press(win().mode); assert(win().heading.text == 'Suggested farms')
at(100, 100); gather(ORE, 'Copper Vein', 1731, 2770)
has('   The Barrens: your spot >  [Show]'); hasNot('Durotar: your')
""")

# --- The price file: said while it is checked, then its prices with their day; thin ones and old ones wait below.
lua = world()
lua.execute(r"""
priceFile('alliance', '2026-12-28', '2770,100,90,100,40,2026-12-27,3;2771,400,390,400,4,2026-12-27,3;2772,900,900,900,50,2026-12-24,3' .. string.rep(';9,1,1,1,1,2026-12-27,3', 40000))
open()
note('Checking the price file'); has('Copper Ore > checking the price'); hasNot('no price yet')
drain(); for _ = 1, 15 do win().scripts.OnUpdate(win(), 0.1) end
order('Copper Ore > sells for', '   Price file, Dec 27, 40 listed', 'Iron Ore', 'Dec 24, 50 listed. Not ranked: 4 days old', 'Tin Ore', 'Not ranked: only 4 listed')
-- An own scan of the item takes its place at the next refresh; the file's other prices stay.
ownScan('Alliance', 60, { { 2770, 9, 40, 90, 300 } })
Everloot.Farm.Refresh(true)
has('Copper Ore > sells for ' .. Everloot.Coins(285)); has('   Your scan, 1 min ago, 40 listed'); has('Iron Ore > sells for')
""")

# --- An older own scan while the file is checked: no price and no order rests on it, as the file may hold a newer one.
# When the check passes the newer prices show by themselves; when it fails the own scan answers again.
PENDING = r"""
ownScan('Alliance', 86400 + 60, { { 2770, 9, 40, 90, 900 }, { 2771, 9, 40, 90, 100 } })
priceFile('alliance', '2026-12-28', '2770,100,90,100,40,2026-12-28,3;2771,500,390,400,40,2026-12-28,3' .. string.rep(';9,1,1,1,1,2026-12-27,3', 40000))
"""
WAITING = r"""
open()
note('Checking the price file'); has('Copper Ore > checking the price'); has('Tin Ore > checking the price')
hasNot('sells for'); hasNot('Your scan'); has('Durotar: reported')
drain(); for _ = 1, 15 do win().scripts.OnUpdate(win(), 0.1) end
hasNot('checking the price')
"""
# The open list is drawn again when the check ends, without waiting for its next look.
lua = world()
lua.execute(PENDING + "open(); has('Copper Ore > checking the price'); drain(); hasNot('checking the price'); has('Copper Ore > sells for')")
lua = world()
lua.execute(PENDING + WAITING + r"""
order('Tin Ore > sells for ' .. Everloot.Coins(475), 'Price file, Dec 28', 'Copper Ore > sells for ' .. Everloot.Coins(95), 'Price file, Dec 28')
hasNot('Your scan')
""")
lua = world()
lua.execute(PENDING + "breakFile()" + WAITING + r"""
order('Copper Ore > sells for ' .. Everloot.Coins(855), 'Your scan, 1 d ago', 'Tin Ore > sells for ' .. Everloot.Coins(95), 'Your scan, 1 d ago')
hasNot('Price file,')
""")
lua = world()
lua.execute(r"""
priceFile('horde', '2026-12-28', '2770,100,90,100,40,2026-12-27,3')
open(); drain(); Everloot.Farm.Refresh(true)
note('No prices yet'); has('Copper Ore > no price yet')
""")
lua = world(api="UnitFactionGroup = function() return nil end\n")
lua.execute("open(); note('has not said which auction house is yours'); has('Copper Ore > no price yet')")

# --- The game hides the realm name: the prices come from the regional market. While its file is checked nothing answers in
# its place: a new player is not told to get the file they have, and no own scan is shown or ranked.
HIDDEN = """
GetRealmName = function() return '' end
WOW_PROJECT_ID, WOW_PROJECT_CAMELOT = 30, 30
GetCurrentRegion = function() return 1 end
Enum = Enum or {}; Enum.GameRule = { PvPRuleset = 10, RPRuleset = 20, HardcoreRuleset = 30 }
C_GameRules = { IsGameRuleActive = function(rule) return rule == 10 end }
"""
REGIONAL = r"""
priceFile('alliance', '2026-12-28', '2770,100,90,100,40,2026-12-28,3;2771,500,390,400,40,2026-12-28,3' .. string.rep(';9,1,1,1,1,2026-12-27,3', 40000))
EverlootPricesDB.realms = { ['forever us pvp|alliance'] = EverlootPricesDB.realms['forever|alliance'] }
assert(Everloot.LiveRealm() == nil and Everloot.ForeverAuctionMarket() == 'Forever US PvP')
"""
REMEMBERED = "EverlootDB.realmNames = { ['4242'] = 'Forever' }; ownScan('Alliance', 60, { { 2770, 9, 40, 90, 900 }, { 2771, 9, 40, 90, 100 } })\n"
PASSED = r"""
order('Tin Ore > sells for ' .. Everloot.Coins(475), 'Price file, Dec 28', 'Copper Ore > sells for ' .. Everloot.Coins(95), 'Price file, Dec 28')
hasNot('Your scan')
"""
OWN = r"""
order('Copper Ore > sells for ' .. Everloot.Coins(855), 'Your scan, 1 min ago', 'Tin Ore > sells for ' .. Everloot.Coins(95), 'Your scan, 1 min ago')
hasNot('Price file,')
"""
lua = world(api=HIDDEN)
lua.execute(REGIONAL + WAITING + PASSED)
lua = world(api=HIDDEN)
lua.execute(REGIONAL + "breakFile()" + WAITING + "note('No prices yet'); has('Copper Ore > no price yet')")

# Every way the market's name can change, with the newer of the own scan and the file answering in both directions. An own
# scan is saved under the market's name, or on the character when the game did not name the market. The character's key is
# made from its GUID, which holds the server id, so that scan is always of its own market. The other house, a scan with no
# house and another character's scan never answer.
def kept(age, house="Alliance", key="Everloot.CharacterKey()", copper=900, tin=100):
    named = f"house = '{house}'," if house != "unknown" else ""
    return f"""
EverlootDB.localAuctionScans = {{ [{key}] = {{ {house} = {{ full = {{ at = now - {age}, {named}
  items = {{ [2770] = {{ 2770, 9, 40, {copper}, {copper} }}, [2771] = {{ 2771, 9, 40, {tin}, {tin} }} }} }} }} }} }}
"""


def saved(age, house="Alliance", market="Forever US PvP", copper=900, tin=100):
    return f"ownScan('{house}', {age}, {{ {{ 2770, 9, 40, {copper}, {copper} }}, {{ 2771, 9, 40, {tin}, {tin} }} }}, '{market}')\n"


NEW, OLD, OTHER = 60, 86400 + 60, dict(copper=7, tin=8)
LATER = REGIONAL.replace("2026-12-28", "2026-12-27")
for scans, newest in (
    (saved(NEW), True), (saved(OLD), False), (saved(NEW, "Horde"), False),
    (kept(NEW), True), (kept(OLD), False), (kept(NEW, "Horde"), False), (kept(NEW, "unknown"), False),
    (kept(NEW, key="'0badc0de'"), False),
    # Both kinds of scan: the newer one is the own scan.
    (saved(OLD, **OTHER) + kept(NEW), True), (saved(NEW) + kept(120, **OTHER), True),
):
    # The regional file becomes ready, on the scan's day and a day before it.
    lua = world(api=HIDDEN)
    lua.execute(scans + REGIONAL + WAITING + (OWN if newest else PASSED))
    if newest:
        lua = world(api=HIDDEN)
        lua.execute(scans + LATER + WAITING + OWN)
        # The file fails its check, or there is none.
        lua = world(api=HIDDEN)
        lua.execute(scans + REGIONAL + "breakFile()" + WAITING + OWN)
        lua = world(api=HIDDEN)
        lua.execute(scans + "open()" + OWN)

# The game names the realm: from the start, and between two looks at the list. The realm's own file and scans count then.
NAMED = r"""
priceFile('alliance', '2026-12-28', '2770,100,90,100,40,2026-12-28,3;2771,500,390,400,40,2026-12-28,3' .. string.rep(';9,1,1,1,1,2026-12-27,3', 40000))
"""
for scans, newest in ((kept(NEW), True), (kept(OLD), False), (kept(NEW, "Horde"), False),
                      (saved(OLD, market="Forever", **OTHER) + kept(NEW), True)):
    lua = world()
    lua.execute(scans + NAMED + WAITING + (OWN if newest else PASSED))
    lua = world(api="NAMED_REALM = GetRealmName\n" + HIDDEN)
    lua.execute(scans + REGIONAL + WAITING + (OWN if newest else PASSED) + r"""
GetRealmName = NAMED_REALM; assert(Everloot.LiveRealm() == 'Forever')
EverlootPricesDB.realms['forever|alliance'] = EverlootPricesDB.realms['forever us pvp|alliance']; Everloot:ResetPrices()
Everloot.Farm.Refresh(true)
""" + WAITING.replace("open()", "") + (OWN if newest else PASSED))

# A search made after the kept scan stays for its item; an older one gives way to the scan.
for age, copper in ((30, 285), (90, 855)):
    lua = world(api=HIDDEN)
    lua.execute(kept(NEW) + REGIONAL + f"""
EverlootDB.seenAuctions = {{ ['Forever US PvP'] = {{ Alliance = {{ [2770] = {{ 2770, 9, 40, 300, 300, now - {age} }} }} }} }}
""" + WAITING + f"has('Copper Ore > sells for ' .. Everloot.Coins({copper})); has('Tin Ore > sells for ' .. Everloot.Coins(95))")

# A newer scan that recorded no house gives no price, and hides neither this house's own full scan nor a search made there
# between the two. A search older than the full scan gives way to it, and the other house's search never answers.
def unrecorded(age, market):
    return saved(age, market=market, **OTHER) + f"""
EverlootDB.lastScans = {{ ['{market}'] = EverlootDB.houseScans['{market}'].Alliance }}; EverlootDB.houseScans = nil
for _, row in ipairs(EverlootDB.records.auction_snapshot) do row.house = nil end
"""


def searched(age, market, house="Alliance"):
    return f"EverlootDB.seenAuctions = {{ ['{market}'] = {{ {house} = {{ [2770] = {{ 2770, 9, 40, 300, 300, now - {age} }} }} }} }}\n"


TIN = "has('Tin Ore > sells for ' .. Everloot.Coins(95), 'Your scan, 1 min ago')\n"
SEARCHED = "has('Copper Ore > sells for ' .. Everloot.Coins(285)); hasNot('Price file,')\n"
# The realm's name is known, with a file that passes its check, one that fails it, and none; or hidden, with a file that passes.
for api, market, prices in (
    ("", "Forever", NAMED + WAITING), ("", "Forever", NAMED + "breakFile()" + WAITING), ("", "Forever", "open()\n"),
    (HIDDEN, "Forever US PvP", REGIONAL + WAITING),
):
    for search, result in ((searched(45, market), SEARCHED + TIN), (searched(90, market), OWN),
                           (searched(45, market, "Horde"), OWN), (searched(45, "Elsewhere"), OWN),
                           ("", OWN)):
        lua = world(api=api)
        lua.execute(kept(NEW) + search + unrecorded(30, market) + prices + result)
    # The search is this house's own also without a full scan of this house.
    lua = world(api=api)
    lua.execute(searched(45, market) + unrecorded(30, market) + prices
                + "has('Copper Ore > sells for ' .. Everloot.Coins(285))\n")

# A scan made while the list is open changes it at once.
lua = world(api=HIDDEN)
lua.execute(REGIONAL + WAITING + PASSED + kept(NEW) + "Everloot.Farm.Refresh(true)" + OWN)
# So does a search made while the list is open, with the unrecorded scan still there.
lua = world()
lua.execute(kept(NEW) + unrecorded(30, "Forever") + "open()\n" + OWN + r"""
Everloot.auctionHouseOpen, C_AuctionHouse = true, C_AuctionHouse or {}
assert(Everloot.AuctionSeen.FoldBrowse(2770, { { 300, 40 } }))
for _ = 1, 110 do win().scripts.OnUpdate(win(), 0.1) end
has('Copper Ore > sells for ' .. Everloot.Coins(285))
""" + TIN)

# The exception: a scan saved under a realm name remembered from before. That name is another market key, and nothing says
# the regional market is the same one, so the two are never mixed, however new the scan is. Once the file is ready it
# answers; without a usable file the remembered realm is the market again and its scan answers.
lua = world(api=HIDDEN)
lua.execute(REMEMBERED + REGIONAL + WAITING + PASSED)
lua = world(api=HIDDEN)
lua.execute(REMEMBERED + REGIONAL + "breakFile()" + WAITING + OWN)
lua = world(api=HIDDEN)
lua.execute(REMEMBERED + "open()" + OWN)
# The same the other way round: a scan saved under the regional market does not answer for a realm the game names.
lua = world()
lua.execute(saved(NEW) + NAMED + WAITING + PASSED)
# The character's own newer scan still answers beside it.
lua = world(api=HIDDEN)
lua.execute(REMEMBERED.replace("60,", "120,").replace("900", "7") + kept(NEW) + REGIONAL + WAITING + OWN)

# With no realm name and no price file, a full scan kept on the character answers when its house is known, and only then.
lua = world(api=HIDDEN)
lua.execute(kept(NEW) + "assert(Everloot.CurrentAuctionMarket() == nil); open()" + OWN)
lua = world(api=HIDDEN)
lua.execute(kept(NEW, "Horde") + "open(); note('No prices yet'); hasNot('sells for')")
lua = world(api=HIDDEN)
lua.execute(kept(NEW, "unknown") + "open(); note('No prices yet'); hasNot('sells for')")

# --- The skill: the character's own, only where the game gives it.
SKILLS = r"""
GetProfessions = function() return 1, 2 end
GetProfessionInfo = function(i) if i == 1 then return 'Mining', 1, 112, 150, 0, 0, 186, 5 end return 'Herbalism', 1, 40, 75, 0, 0, 182, 0 end
"""
lua = world(api=SKILLS)
lua.execute(r"""
open(); note('Your Mining 117, Herbalism 40.')
press(win().ore); note('Your Mining 117.')
""")
lua = world(api="GetProfessions = nil\n")
lua.execute("open(); assert(not win().note.text:find('Your Mining'))")

# --- Worked out when something changed, not every frame, and nothing while hidden. A name the game has not loaded yet is
# asked for once and shown when it is there.
lua = world(api="local tin = NAMES[2771]; NAMES[2771] = nil; function loaded() NAMES[2771] = tin end\n")
lua.execute(r"""
local S, builds = Everloot.FarmSuggest, 0
local build = S.Build
S.Build = function(...) builds = builds + 1; return build(...) end
open()
has('Item 2771 > '); assert(asked == 1, asked)
local tick = win().scripts.OnUpdate
loaded(); for _ = 1, 15 do tick(win(), 0.1) end
has('Tin Ore > ')
builds = 0
for _ = 1, 300 do tick(win(), 0.1) end
assert(builds == 0 and asked == 1, builds)
ownScan('Alliance', 60, { { 2770, 9, 40, 90, 300 } }); for _ = 1, 110 do tick(win(), 0.1) end
assert(builds == 1, builds)
at(100, 100); gather(ORE, 'Copper Vein', 1731, 2770)
assert(builds == 2, builds)
open(); mapCalls = 0
at(400, 100); gather(ORE, 'Copper Vein', 1731, 2770); local calls = mapCalls
for _ = 1, 300 do tick(win(), 0.1) end
assert(builds == 2 and mapCalls == calls, 'hidden, it does nothing')
""")
# A name that never comes is waited for a few seconds, not for ever.
lua = world(api="NAMES = {}\n")
lua.execute(r"""
open()
local draws, set = 0, win().note.SetText
win().note.SetText = function(self, t) draws = draws + 1; self.text = t end
local tick = win().scripts.OnUpdate
for _ = 1, 600 do tick(win(), 0.1) end
assert(draws <= 12, draws)
""")

# --- The player's own gold per hour stands below a zone only where a finished session measured it, with its time.
lua = world()
lua.execute(r"""
open()
hasNot('you made')
local realm = Everloot.RealmIdentity()
EverlootDB.gph = { sessions = {
  { v = 1, realm = realm, zones = { 'Durotar' }, zone = 'Durotar', seconds = 3900, total = 65000, perHour = 60000 },
  { v = 1, realm = realm, zones = { 'Hillsbrad Foothills', 'The Barrens' }, zone = 'The Barrens', seconds = 3600, total = 990000, perHour = 990000 },
} }
Everloot.Farm.Refresh(true)
order('Copper Ore', '   Durotar: reported by 5 installs >', '      Durotar: you made ' .. Everloot.Coins(60000) .. ' / hour over 1:05:00')
hasNot('Hillsbrad Foothills: you made'); hasNot('The Barrens: you made')
Everloot.Gph.ZoneRates = function() error('broken') end
Everloot.Farm.Refresh(true)
hasNot('you made'); has('   Durotar: reported by 5 installs >')
""")
# Once below the zone's first row, when the same item lists it as the player's own and as reported.
lua = world()
lua.execute(r"""
local list = { house = 'Horde', cut = 0.05, items = { { id = 2770, zones = {
  { map = 1, zone = 'A', spots = 2 }, { map = 2, zone = 'B', installs = 5 }, { map = 1, zone = 'A', installs = 3 } } } }, unnamed = {} }
local rows = Everloot.FarmSuggest.Rows(list, { A = 'you made 1' })
local out = {}
for i, row in ipairs(rows) do out[i] = row.text end
local text = table.concat(out, '\n')
local _, count = text:gsub('you made', '')
assert(count == 1 and text:find('A: your 2 spots\n      A: you made 1\n   B: reported', 1, true), text)
""")

# --- A failure stays in this list: the window says so, and the spots and the session go on.
lua = world()
lua.execute(r"""
Everloot.OwnScan = function() error('broken') end
open(); note('Suggested farms could not be read')
press(win().mode); at(100, 100); gather(ORE, 'Copper Vein', 1731, 2770); has('Copper Vein')
""")
lua = world()
lua.execute("Everloot.FarmSuggest = nil; open(); note('did not load'); at(100, 100); gather(ORE, 'Copper Vein', 1731, 2770); press(win().mode); has('Copper Vein')")

# --- The whole flow in the one window: the Gold tab's button opens it, the player chooses Mining or Herbs, picks a farm
# and presses Start, farms, and presses Stop. The pick stays over a reload and the session never depends on it.
FLOW = API + r"""
GOLD_AMOUNT = '%d Gold'; SILVER_AMOUNT = '%d Silver'; COPPER_AMOUNT = '%d Copper'
function dump(v)
  if type(v) == 'string' then return string.format('%q', v) end
  if type(v) ~= 'table' then return tostring(v) end
  local out = {}
  for k, x in pairs(v) do out[#out + 1] = '[' .. dump(k) .. ']=' .. dump(x) end
  return '{' .. table.concat(out, ',') .. '}'
end
function gold()
  assert(Everloot.Window.Open('gold') == true)
  local g = EverlootWindow.gold
  press(g.tabs.session)
  return g
end
function shown() return EverlootFarmFrame ~= nil and win():IsShown() end
function farmText(text) assert(win().farm.text:find(text, 1, true), text .. '\n--- not in\n' .. win().farm.text) end
-- Every zone row that can be picked, over all pages: its text and what the button says.
function picks()
  while win().up:IsShown() do press(win().up) end
  local out = {}
  while true do
    for _, row in ipairs(win().rows) do
      if row:IsShown() and row.pick:IsShown() then out[#out + 1] = row.label.text .. ' = ' .. row.pick.text end
    end
    if not win().down:IsShown() then return table.concat(out, '\n') end
    press(win().down)
  end
end
function pick(text)
  while win().up:IsShown() do press(win().up) end
  while true do
    for _, row in ipairs(win().rows) do
      if row:IsShown() and row.label.text:find(text, 1, true) and row.pick:IsShown() then return press(row.pick) end
    end
    assert(win().down:IsShown(), text .. ' cannot be picked'); press(win().down)
  end
end
"""


def flow(saved: str = "nil", api: str = ""):
    return fresh(saved, FLOW + api, extra=EXTRA)


for kind, name, spell, node, item, zone_id, zone in (
    ("ore", "Mining", "ORE", 1731, 2770, 1411, "Durotar"),
    ("herb", "Herbs", "HERB", 1617, 765, 1424, "Hillsbrad Foothills"),
):
    lua = flow()
    lua.globals().kind, lua.globals().work, lua.globals().spell = kind, name, lua.eval(spell)
    lua.globals().node, lua.globals().item, lua.globals().zoneId, lua.globals().zone = node, item, zone_id, zone
    # No herb zone is reported yet, so a herb farm is one the player gathered in before.
    if kind == "herb":
        lua.execute("mapId = zoneId; at(100, 100); gather(HERB, 'Silverleaf', node, item); mapId = 1413")
    lua.execute(r"""
local before = dump(EverlootDB.farm)
local g = gold()
assert(g.farmButton.text == 'Farm helper' and g.farmNote.text == '' and not shown())
press(g.farmButton)
assert(shown() and win().strata == 'HIGH' and win().raised, 'it opens above the window its button is in')
farmText('No farm picked'); farmText('Start also works without one'); assert(not win().clear:IsShown())
press(kind == 'ore' and win().ore or win().herb)
assert(win().heading.text == 'Suggested farms: ' .. work)
assert(dump(EverlootDB.farm) == before, 'looking and choosing a kind save nothing')
assert(not picks():find('Picked', 1, true) and picks():find(zone, 1, true), picks())
pick(zone)
local kept = EverlootDB.farm.picks[Everloot.CharacterKey()]
assert(kept.map == zoneId and kept.kind == kind and kept.zone == zone)
assert(EverlootDB.farm.pick == nil, 'kept under the character, not as one pick for all')
farmText('Picked farm: |cfff0c75a' .. zone .. '|r (' .. work .. ')')
farmText('You are in The Barrens. Go to ' .. zone .. '.')
assert((win().farm.text:find('No ore spots of yours there yet. Each one is added as you gather.', 1, true) ~= nil) == (kind == 'ore'), win().farm.text)
assert(win().clear:IsShown())
-- Every row of the picked zone says so, and no other one does.
for line in picks():gmatch('[^\n]+') do assert((line:find(zone, 1, true) ~= nil) == (line:find('= Picked', 1, true) ~= nil), line) end
assert(EverlootDB.gph == nil or EverlootDB.gph.current == nil, 'a pick starts nothing')

press(win().main)
local s = EverlootDB.gph.current
assert(s and s.runningSince and win().main.text == 'Stop')
mapId = zoneId; at(500, 500); gather(spell, 'Node', node, item)
fire('CHAT_MSG_MONEY', 'You loot 1 Gold, 7 Silver, 3 Copper'); now = now + 1800
Everloot.Farm.Refresh()
assert(not win().farm.text:find('Go to') and not win().farm.text:find('No ' .. kind .. ' spots', 1, true), win().farm.text)
-- While it runs, farm, time, total, gold per hour and Stop stand together over each list, as the session has them.
local sum = Everloot.Gph.Summary(s)
assert(sum.total >= 10703)
for _, list in ipairs({ win().mode, win().zones, win().mode }) do
  press(list); farmText(zone)
  for _, part in ipairs({ 'Running  0:30:00', Everloot.Coins(sum.total), Everloot.Coins(sum.perHour) .. ' / hour' }) do
    assert(win().session.text:find(part, 1, true), part .. '\n' .. win().session.text)
  end
  assert(win().main.text == 'Stop' and win().main:IsShown())
end
-- Another farm, or none, does not stop, restart or split the session.
local session = dump(EverlootDB.gph)
Everloot.Farm.Pick(1443, 'Desolace', 'ore'); farmText('Desolace')
local me = Everloot.CharacterKey()
press(win().clear); farmText('No farm picked'); assert(EverlootDB.farm.picks[me] == nil and not picks():find('Picked', 1, true))
assert(dump(EverlootDB.gph) == session and EverlootDB.gph.current == s)
-- Each character has its own farm: another one starts with none, and its pick and its Clear leave this one's alone.
Everloot.Farm.Pick(1443, 'Desolace', 'ore')
local guid = UnitGUID
UnitGUID = function(unit) if unit == 'player' then return 'Player-4242-0000000B' end end
local other = Everloot.CharacterKey()
assert(other and other ~= me)
Everloot.Farm.Refresh(true); farmText('No farm picked'); assert(not win().clear:IsShown() and not picks():find('Picked', 1, true))
Everloot.Farm.Pick(1411, 'Durotar', 'ore'); farmText('Durotar')
assert(EverlootDB.farm.picks[me].map == 1443 and EverlootDB.farm.picks[other].map == 1411)
Everloot.Farm.ClearPick(); farmText('No farm picked')
assert(EverlootDB.farm.picks[other] == nil and EverlootDB.farm.picks[me].map == 1443, 'Clear drops this character\'s farm only')
-- The game does not say which character this is: no farm is shown, none is saved and none is dropped.
UnitGUID = function() end
assert(Everloot.CharacterKey() == nil)
Everloot.Farm.Refresh(true); farmText('No farm picked')
local saved = dump(EverlootDB.farm)
Everloot.Farm.Pick(1411, 'Durotar', 'ore'); Everloot.Farm.ClearPick()
assert(dump(EverlootDB.farm) == saved)
UnitGUID = guid
Everloot.Farm.Refresh(true); farmText('Desolace')
press(win().clear); farmText('No farm picked'); assert(EverlootDB.farm.picks[me] == nil)
assert(dump(EverlootDB.gph) == session and EverlootDB.gph.current == s)
pick(zone)
press(win().main)
assert(EverlootDB.gph.current == nil and #EverlootDB.gph.sessions == 1 and EverlootDB.gph.sessions[1].total == sum.total)
farmText(zone)
press(g.farmButton); assert(not shown(), 'the same button closes it')
assert(EverlootDB.records.farm == nil)
fire('PLAYER_LOGOUT')
""")
    # After /reload the farm is still picked, named by the game as it is called now, and still marked.
    lua = flow(lua.eval("dump(EverlootDB)"), "now = now + 60\n")
    lua.globals().zone, lua.globals().work = zone, name
    lua.execute(r"""
open(); farmText('Picked farm: |cfff0c75a' .. zone .. '|r (' .. work .. ')')
assert(picks():find('= Picked', 1, true)); press(win().clear)
""")
    lua = flow(lua.eval("dump(EverlootDB)"))
    lua.execute("open(); farmText('No farm picked'); assert(not picks():find('Picked', 1, true))")

# --- One zone can be a farm for mining and one for herbs: picking one does not mark the other.
lua = flow()
lua.execute(r"""
at(100, 100); gather(HERB, 'Silverleaf', 1617, 765)
open(); press(win().herb); pick('The Barrens')
press(win().ore); assert(picks():find('The Barrens', 1, true) and not picks():find('Picked', 1, true), picks())
farmText('(Herbs)')
-- A zone the player has spots in and others reported is one farm for one ore: one Pick, on the first row, beside Show.
at(300, 100); gather(ORE, 'Copper Vein', 1731, 2770)
local _, count = picks():gsub('The Barrens', '')
assert(count == 2 and picks():find('The Barrens: your spot = Pick', 1, true), picks())  -- Copper Ore and Pyrite
-- A picked zone whose kind of node is not known yet works the same.
pick('Redridge Mountains'); farmText('Redridge Mountains|r (Mining)')
""")

# --- Herbs gathered in a zone do not count as spots for mining there.
lua = flow()
lua.execute(r"""
mapId = 1411; at(100, 100); gather(HERB, 'Silverleaf', 1617, 765); mapId = 1413
open(); press(win().ore); pick('Durotar'); farmText('No ore spots of yours there yet')
press(win().herb); pick('Durotar'); assert(not win().farm.text:find('No herb spots', 1, true), win().farm.text)
""")

# --- Where to go: the zone's own cave counts as the zone; without a map the zone is still named; no place is guessed.
lua = flow()
lua.execute(r"""
local info = C_Map.GetMapInfo
C_Map.GetMapInfo = function(id) if id == 9001 then return { name = 'A Cave', parentMapID = 1411 } end return info(id) end
open(); pick('Durotar'); farmText('Go to Durotar')
mapId = 9001; Everloot.Farm.Refresh(); assert(not win().farm.text:find('Go to'), win().farm.text)
-- What was gathered in the cave is in the zone too: herbs not for mining, ore on this realm only.
farmText('No ore spots of yours there yet')
at(100, 100); gather(HERB, 'Silverleaf', 1617, 765); Everloot.Farm.Refresh(); farmText('No ore spots of yours there yet')
at(500, 500); gather(ORE, 'Copper Vein', 1731, 2770); Everloot.Farm.Refresh()
assert(not win().farm.text:find('No ore spots', 1, true), win().farm.text)
local spot
for _, s in ipairs(EverlootDB.farm.spots) do if s.kind == 'ore' then spot = s end end
assert(spot.mapId == 9001 and spot.realmId)
local realmId, realm = spot.realmId, spot.realm
spot.realmId, spot.realm = realmId + 1, 'Elsewhere'
Everloot.Farm.Refresh(); farmText('No ore spots of yours there yet')
spot.realmId, spot.realm = realmId, realm
mapId = nil; Everloot.Farm.Refresh(); farmText('\nGo to Durotar.'); assert(not win().farm.text:find('You are in'))
-- A map that names itself as its parent ends the search.
C_Map.GetMapInfo = function(id) return { name = 'Loop', parentMapID = id } end
mapId = 7; Everloot.Farm.Refresh(); farmText('You are in Loop')
-- The game has no name for it now: the saved one.
C_Map.GetMapInfo = function() end
Everloot.Farm.Refresh(); farmText('Picked farm: |cfff0c75aDurotar|r')
-- Nothing can be saved: it does not promise spots.
EverlootDB.toggles.openworld = false
Everloot.Farm.Refresh(); farmText('none can be saved now'); assert(not win().farm.text:find('added as you gather'))
""")

# --- A saved pick that cannot be read counts as none, and the window works on. So does the one pick for all characters
# that a test build kept, and a pick kept under another character.
ME = "%08x" % zlib.adler32(b"abcd-1234:Player-4242-0000000A")  # E.CharacterKey() of the flow's character
BAD = ["5", "'x'", "{}", "{ map = 'x', kind = 'ore' }", "{ map = 1411 }", "{ map = -5, kind = 'ore' }", "{ map = 0, kind = 'ore' }", "{ map = 1411.5, kind = 'ore' }", "{ map = 1411, kind = 'fish' }", "{ kind = 'ore' }"]
GOOD = "{ map = 1411, kind = 'ore' }"
for farm in [f"picks = {{ ['{ME}'] = {bad} }}" for bad in BAD] + ["picks = 5", f"pick = {GOOD}", f"picks = {{ ['0000beef'] = {GOOD} }}"]:
    lua = flow(f"{{ installId = 'abcd-1234', toggles = {{}}, records = {{}}, farm = {{ {farm} }} }}")
    lua.execute("open(); farmText('No farm picked'); pick('Durotar'); farmText('Durotar')")
# One without a zone name shows the game's.
lua = flow(f"{{ installId = 'abcd-1234', toggles = {{}}, records = {{}}, farm = {{ picks = {{ ['{ME}'] = {GOOD} }} }} }}")
lua.execute("assert(Everloot.CharacterKey() == '" + ME + "'); open(); farmText('Durotar'); C_Map.GetMapInfo = nil; Everloot.Farm.Refresh(); farmText('Map 1411')")

# --- Switched off, the button says so and what to do, opens nothing and saves nothing; back on, it opens.
lua = flow()
lua.execute(r"""
EverlootDB.toggles.farm = false
local g = gold()
assert(g.farmButton.text == 'Farm helper is off' and g.farmNote.text:find('/everloot options, page Helpers', 1, true))
press(g.farmButton); assert(not shown() and said('the farm helper is off') and not Everloot.Window.failed)
Everloot.Farm.Pick(1411, 'Durotar', 'ore'); assert(EverlootDB.farm == nil, 'nothing is saved while it is off')
EverlootDB.toggles.farm = true
EverlootWindow.scripts.OnUpdate = nil
press(g.tabs.session); assert(g.farmButton.text == 'Farm helper' and g.farmNote.text == '')
press(g.farmButton); assert(shown())
""")
lua = flow()
lua.execute(r"""
Everloot.Farm = nil
local g = gold()
assert(g.farmButton.text == 'Farm helper: error' and g.farmNote.text:find('did not load', 1, true))
press(g.farmButton); assert(not Everloot.Window.failed and EverlootGphFrame == nil)
""")

print("suggested farms contract ok")
