"""Run with: uv run --with lupa --with jsonschema python addon/tests/farm_flow_contract.py

The farm helper from its button to Stop, as a player goes through it, once for ore and once for herbs (#2300 AC-26):
1. the Farm helper button on the Gold tab opens the helper; 2. Mining or Herbs; 3. Pick beside a zone; 4. Start;
5. the arrow points to the next spot and the spots are marked on the world map and the minimap; 6. the total and the
gold per hour stand in the window; 7. Stop. Every file of the helper is loaded, and each step is checked in this order.
The parts have tests of their own: farm_suggest_contract.py, farm_arrow_contract.py, farm_marks_contract.py.
"""
from window_world import MAP_WORLD, fresh

# A world with zone maps of 1000 yards on each side, as the game lays them out: on the map x runs east and y south,
# in the world x runs north and y west. The world map and the minimap are MAP_WORLD's.
API = MAP_WORLD + r"""
date = function(format, at) return os.date(format, at or now) end
GetTime = function() return now end
mapId, px, py = 1413, 0.5, 0.5
MAPS = { [1411] = 'Durotar', [1413] = 'The Barrens', [1424] = 'Hillsbrad Foothills' }
C_Map = {
  GetBestMapForUnit = function() return mapId end,
  GetPlayerMapPosition = function() return { x = px, y = py } end,
  GetWorldPosFromMapPos = function(_, pos) return 0, { x = 5000 - pos.y * 1000, y = 3000 - pos.x * 1000 } end,
  GetMapInfo = function(id) return MAPS[id] and { name = MAPS[id] } end,
}
NAMES = { [2770] = 'Copper Ore', [765] = 'Silverleaf' }
C_Item = C_Item or {}
C_Item.GetItemNameByID = function(id) return NAMES[id] end
C_Item.GetItemIconByID = function(id) return 1000 + id end
C_Item.RequestLoadItemDataByID = function() end
UnitGUID = function(unit) if unit == 'player' then return 'Player-4242-0000000A' end end
GetPlayerFacing = function() return 0 end  -- the player faces north
IsInInstance = function() return false, 'none' end
GOLD_AMOUNT = '%d Gold'; SILVER_AMOUNT = '%d Silver'; COPPER_AMOUNT = '%d Copper'
slots, nodes = {}, 0
GetNumLootItems = function() return #slots end
GetLootSlotLink = function(i) return slots[i].link end
GetLootSlotInfo = function() return 'icon', 'x', 1 end
GetLootSlotType = function() return 1 end
GetLootSourceInfo = function(i) return slots[i].guid, 1 end
-- A stub texture keeps what it is turned by.
getmetatable(CreateFrame('Frame')).SetRotation = function(self, turn) self.rotation = turn end
-- One node gathered where the player stands, as the game tells it: the cast, then the loot window.
function gather(spell, name, object, item)
  nodes = nodes + 1
  fire('UNIT_SPELLCAST_SENT', 'player', name, 'Cast-' .. nodes, spell)
  slots = { { link = 'item:' .. item, guid = 'GameObject-0-1-2-3-' .. object .. '-' .. string.format('%010d', nodes) } }
  fire('LOOT_OPENED'); fire('LOOT_CLOSED')
end
function at(x, y) px, py = x / 1000, y / 1000 end
function press(b) assert(b:IsShown(), 'the button is not there'); b.scripts.OnClick(b) end
function win() return EverlootFarmFrame end
function shown() return EverlootFarmFrame ~= nil and win():IsShown() end
function arrow() return EverlootFarmArrowFrame end
function arrowShown() return arrow() ~= nil and arrow():IsShown() end
function none() return #mapMarks() == 0 and #miniMarks() == 0 end
function has(text) assert(win().farm.text:find(text, 1, true) or win().session.text:find(text, 1, true), text .. '\n--- not in\n' .. win().farm.text .. '\n' .. win().session.text) end
-- Presses Pick beside the first zone row that names `zone`, over all pages of the list.
function pick(zone)
  while win().up:IsShown() do press(win().up) end
  while true do
    for _, row in ipairs(win().rows) do
      if row:IsShown() and row.label.text:find(zone, 1, true) and row.pick:IsShown() then return press(row.pick) end
    end
    assert(win().down:IsShown(), zone .. ' cannot be picked'); press(win().down)
  end
end
-- The seven steps, each named once and in order.
done = {}
function step(n, what) assert(#done == n - 1, 'step ' .. n .. ' out of order'); done[n] = what end
"""
EXTRA = ("modules/auction_seen.lua", "modules/gather_zones.lua", "modules/farm_suggest.lua", "modules/farm.lua", "modules/farm_arrow.lua",
         "modules/farm_marks.lua", "modules/openworld.lua")

for kind, work, spell, name, node, item, zone_id, zone, tint in (
    ("ore", "Mining", 2575, "Copper Vein", 1731, 2770, 1411, "Durotar", (1, 0.7, 0.2)),
    ("herb", "Herbs", 2366, "Silverleaf", 1617, 765, 1424, "Hillsbrad Foothills", (0.35, 0.85, 0.4)),
):
    lua = fresh("nil", API, extra=EXTRA)
    g = lua.globals()
    g.kind, g.work, g.spell, g.name, g.node, g.item, g.zoneId, g.zone = kind, work, spell, name, node, item, zone_id, zone
    g.red, g.green, g.blue = tint
    # No herb zone is reported by three installs yet, so a herb farm is a zone the player picked herbs in before.
    if kind == "herb":
        lua.execute("mapId = zoneId; at(100, 100); gather(spell, name, node, item); mapId = 1413; now = now + 300")
    lua.execute(r"""
local G = Everloot.Gph
local earlier = kind == 'herb' and 1 or 0  -- the herb picked before the flow began

step(1, 'the Farm helper button on the Gold tab opens the helper')
assert(Everloot.Window.Open('gold') == true)
local gold = EverlootWindow.gold
press(gold.tabs.session)
assert(gold.farmButton.text == 'Farm helper' and not shown())
press(gold.farmButton)
assert(shown() and win().heading.text == 'Suggested farms' and win().main.text == 'Start')
has('No farm picked')

step(2, 'Mining or Herbs')
press(kind == 'ore' and win().ore or win().herb)
assert(win().heading.text == 'Suggested farms: ' .. work)

step(3, 'Pick beside a zone')
pick(zone)
local kept = EverlootDB.farm.picks[Everloot.CharacterKey()]
assert(kept.map == zoneId and kept.kind == kind)
has('Picked farm: |cfff0c75a' .. zone .. '|r (' .. work .. ')'); has('You are in The Barrens. Go to ' .. zone .. '.')
assert(G.Current() == nil and not arrowShown() and none(), 'a pick starts nothing')

step(4, 'Start')
press(win().main)
local session = G.Current()
assert(session and session.runningSince and win().main.text == 'Stop')
openMap(zoneId); tick(1.2)
assert(not arrowShown() and none() and marksRunning(), 'on the way to the farm: no arrow and no marks yet')

step(5, 'the arrow points to the next spot, and the spots are marked on the world map and the minimap')
-- In the farm the player gathers at two places 200 yards apart, then stands 40 yards south of the second.
mapId = zoneId
at(500, 500); gather(spell, name, node, item); now = now + 300
at(500, 300); gather(spell, name, node, item); now = now + 600
at(500, 340); tick(1.2); Everloot.Farm.Refresh()
assert(#EverlootDB.farm.spots == 2 + earlier)
assert(arrowShown() and arrow().arrow:IsShown() and arrow().name.text == name and arrow().where.text == '40 yd', arrow().name.text .. ' ' .. arrow().where.text)
assert(arrow().arrow.rotation == 0, 'the spot lies north and the player faces north')
has('Next spot: ' .. name .. ', 40 yd north')
assert(places(mapMarks()) == (earlier == 1 and '100,-60 500,-180 500,-300' or '500,-180 500,-300'), places(mapMarks()))
assert(places(miniMarks()) == '0,28', places(miniMarks()))
for _, mark in ipairs(mapMarks()) do assert(mark.tint[1] == red and mark.tint[2] == green and mark.tint[3] == blue) end
assert(miniMarks()[1].tint[1] == red)
-- At the spot, with nothing to gather there: the arrow goes on to the other one, and the minimap's mark is underfoot.
at(500, 300); tick(1.2)
assert(arrow().where.text == '200 yd' and math.abs(arrow().arrow.rotation - math.pi) < 0.0001, arrow().where.text)
assert(places(miniMarks()) == '0,0' and #mapMarks() == 2 + earlier)

step(6, 'the total and the gold per hour')
fire('CHAT_MSG_MONEY', 'You loot 1 Gold, 7 Silver, 3 Copper'); now = now + 1800
Everloot.Farm.Refresh()
local sum = G.Summary(session)
assert(sum.total >= 10703 and sum.perHour > 0)
has('Running'); has('Total ' .. Everloot.Coins(sum.total)); has(Everloot.Coins(sum.perHour) .. ' / hour')
assert(win().main.text == 'Stop' and arrowShown() and #miniMarks() == 1, 'arrow and marks stay while it runs')

step(7, 'Stop')
press(win().main)
assert(G.Current() == nil and #EverlootDB.gph.sessions == 1 and EverlootDB.gph.sessions[1].total == sum.total)
assert(win().main.text == 'Start' and not arrowShown() and none() and not marksRunning(), 'no arrow, no marks and nothing running')
has('Picked farm: |cfff0c75a' .. zone .. '|r (' .. work .. ')')
assert(#done == 7 and EverlootDB.records.farm == nil, 'nothing of it is a record')
""")

print("farm helper flow contract ok")
