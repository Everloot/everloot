"""Run with: uv run --with lupa --with jsonschema python addon/tests/farm_arrow_contract.py

The farm helper's arrow (farm_arrow.lua): while a gold per hour session runs it points to the player's next ore or
herb spot, with the distance. The order of the spots is one function without a game call: longest waiting first,
distance counted. The arrow uses the picked farm's spots, or the zone the player is in when none is picked, never a
group that is switched off, and it goes on after a spot is mined or found empty. It hides in an instance, without a
position and outside the picked farm, says the direction in words when the game gives no facing, reads the game no
more often than its two constants say, and does nothing while no session runs. It never points to the spot the player
stands at, a failure hides it until a look works again, and the place the player drags it to is kept. It saves nothing
else, and it makes no game call that is not on the list below.
"""
import math
import re
import struct

from window_world import fresh, root

# --- Every game call farm_arrow.lua may make. It shows things: a new name here needs a reason, and nothing that moves,
# targets, casts, uses, gathers, sends or shares belongs on it. The position is read by farm.lua, not here.
GAME_NAMES = {"CreateFrame", "UIParent", "IsInInstance", "GetPlayerFacing", "Everloot"}
LUA_NAMES = {"type", "pcall", "ipairs", "tostring", "time", "math", "string", "table"}
ADDON_NAMES = {"E.FarmArrow", "E.Farm", "E.Gph", "E.Readable", "E.gphHooked", "E.frame", "E.Farm.Ago"}
ADDON_METHODS = {"E:IsEnabled", "E:SetNote", "E:RegisterModule"}
# What it reads of the farm helper and of the session. It never starts, stops or changes either; F.PlaceArrow keeps
# only the place the player dragged the arrow to.
FARM = {"F.Yards", "F.Here", "F.Route", "F.ArrowOn", "F.VISIT_SECONDS", "F.ArrowPlace", "F.PlaceArrow"}
GPH = {"G.Current"}
WIDGET_METHODS = {
    "Hide", "Show", "SetShown", "SetText", "SetSize", "SetPoint", "SetWidth", "SetScript", "HookScript", "RegisterEvent",
    "CreateFontString", "CreateTexture", "SetTexture", "SetVertexColor", "SetRotation",
    "SetMovable", "EnableMouse", "SetClampedToScreen", "RegisterForDrag", "StartMoving", "StopMovingOrSizing",
    "SetUserPlaced", "GetCenter", "GetWidth", "GetHeight", "ClearAllPoints",
}
INDEXED = {"COMPASS", "KIND_NAME", "KIND_DONE", "seen", "seenAt", "list", "order"}
CONSTANTS = {"KIND_NAME", "KIND_DONE", "COMPASS", "READY", "E", "A", "F", "G"}
# A widget method an older client may lack: named without a call only to test that it is there.
TESTED = {"frame.arrow.SetRotation"}


def scan(source: str) -> None:
    """Fails on a call or read of the game in `source` that is not on the lists above, also when it is only named.

    It reads text, as farm_contract.py's scan does: it catches a slip in a later change, not code written to hide."""
    code = re.sub(r'"(?:\\.|[^"\\\n])*"', '""', source)
    code = re.sub(r"--[^\n]*", "", code)
    assert "'" not in code and "[[" not in code and "[=" not in code, "the scan reads double-quoted strings only"
    for escape in ["_G", "getfenv", "setfenv", "loadstring", "RunScript", "getglobal", "Secure", "hooksecurefunc", "rawget", "getmetatable",
                   "EverlootDB", "C_Map", "C_Timer"]:
        assert escape not in code, f"farm_arrow.lua uses {escape}"
    joined = re.sub(r"\s*\.{2,3}\s*", ",", code)
    spaced = re.search(r"[\w)\]]\s+[.:]\s*\w|[\w)\]][.:]\s+\w|[)\]]\.\w", joined)
    assert not spaced, f"farm_arrow.lua reads a member in a way the scan cannot follow: {spaced and spaced.group()!r}"
    indexed = set(re.findall(r"([\w.]+|[)\]\"])\s*\[", code))
    assert indexed <= INDEXED, f"farm_arrow.lua indexes {indexed - INDEXED}"
    assert not re.search(r'\[\s*"', code), "farm_arrow.lua names a member in brackets"
    # The farm helper and the session are reached only through F and G, so that the two lists above hold.
    for table, after in {"E.Farm": r"(, E\.Gph)?\n|\.Ago\(", "E.Gph": r"\n", "F": r" and G and E\.gphHooked", "G": r" and E\.gphHooked", "E": r":"}.items():
        for use in re.finditer(rf"(?<![\w.]){re.escape(table)}(?![\w])", code):
            rest = code[use.end():]
            defines = re.search(r"local (F, )?$", code[:use.start()]) and re.match(r"(, G)? = ", rest)
            member = table in ("F", "G", "E") and rest.startswith(".")
            assert defines or member or re.match(after, rest), f"farm_arrow.lua uses {table} itself: {code[use.start() - 30:use.end() + 30]!r}"
    chains = set(re.findall(r"(?<![\w.:])([A-Z]\w*(?:\.\w+)*)", code))
    used = {c for c in chains if c not in CONSTANTS and c.split(".")[0] not in ("A", "F", "G")}
    assert used - GAME_NAMES - ADDON_NAMES == set(), used - GAME_NAMES - ADDON_NAMES
    assert {c for c in chains if c.startswith("F.")} <= FARM, {c for c in chains if c.startswith("F.")} - FARM
    assert {c for c in chains if c.startswith("G.")} <= GPH, {c for c in chains if c.startswith("G.")} - GPH
    defined = set(re.findall(r"(?m)^(?:function )?(A\.\w+)(?=\(| = )", code))
    assert {c for c in chains if c.startswith("A.")} <= defined, {c for c in chains if c.startswith("A.")} - defined
    for owner, method in re.findall(r"([\w.]*|[)\]]):(\w+)", code):
        allowed = f"{owner}:{method}" in ADDON_METHODS if owner == "E" else method in WIDGET_METHODS | {"gsub"}
        assert allowed, f"farm_arrow.lua calls {owner}:{method}, which is not on its list"
    for use in re.finditer(r"(?<![\w.:])[a-z]\w*(?:\.\w+)+", code):
        if re.search(r"\.[^a-z]", use.group()):
            tested = use.group() in TESTED and code[use.end():].startswith(" then")
            assert tested, f"farm_arrow.lua names {use.group()} other than to test for it"
    dotted = set(re.findall(r"(?<![\w.:])([a-z]\w*)(?:\.\w+)+\s*[({\"]", code))
    assert dotted <= {"math", "string", "table"}, dotted
    own = set(re.findall(r"local function (\w+)", code)) | {"fn", "function"}
    keywords = {"if", "and", "or", "not", "return", "while", "until", "elseif", "in"}
    bare = set(re.findall(r"(?<![\w.:])([a-z]\w*)\s*\(", code)) - own - keywords
    assert bare <= LUA_NAMES, bare - LUA_NAMES


source = (root / "modules" / "farm_arrow.lua").read_text(encoding="utf-8")
scan(source)
# The scan itself: the same file with one call or read that is not on the lists fails, however it is written.
ANCHOR = "  local spots, now = F.Route(here), time()\n"
assert source.count(ANCHOR) == 1
for bad in [
    "MoveForwardStart()", "TargetNearest()", 'CastSpellByName("Mining")', "UseAction(1)", 'InteractUnit("target")', "frame:Click()",
    'frame["Click"](frame)', "frame.Click(frame)", 'C_Map.GetBestMapForUnit("player")', "local db = EverlootDB.farm", 'E:Store("loot", {})',
    'E["Store"](E, "loot", {})', "G.Stop()", "E.Gph.Start()", "E.Gph\n  .Start()", 'F.Pick(1, "x", "ore")', "F.SetGroup(1, false)", "E.Farm.ClearPick()",
    'local g = E.Gph\n  g.Start()', '_G["TargetNearest"]()', "read(frame.GetAlpha, frame)", "local alpha = frame.GetAlpha", "read(SetView, 1)",
    "C_Timer.After(1, look)", "frame:SetAttribute(1, 2)", "A.Missing()",
]:
    try:
        scan(source.replace(ANCHOR, ANCHOR + "  " + bad + "\n"))
    except AssertionError:
        continue
    raise SystemExit(f"the call scan accepts: {bad}")

# It is loaded after the farm helper, and its test is in the list every workflow runs.
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\farm.lua\nmodules\\farm_arrow.lua\n" in toc.replace("\r\n", "\n")
assert '"farm_arrow_contract.py"' in (root / "tests" / "run_all.py").read_text(encoding="utf-8")

# The arrow's picture is the addon's own file: stored as the crest is, and all of it inside the circle that stays whole
# when a texture is turned. A white shape, which the addon tints, with a black rim, so that it reads on light ground too.
tga = (root / "media" / "arrow.tga").read_bytes()
kind, width, height, depth, flags = struct.unpack("<2xB9xHHBB", tga[:18])
assert (kind, width, height, depth, flags) == (2, 64, 64, 32, 8) and len(tga) == 18 + 64 * 64 * 4
drawn = white = black = 0
for row in range(64):
    for col in range(64):
        blue, green, red, alpha = tga[18 + (row * 64 + col) * 4:][:4]
        if alpha:
            drawn += 1
            assert math.hypot(col + 0.5 - 32, row + 0.5 - 32) <= 30, (col, row)
            assert blue == green == red, "the picture is grey only: the addon gives it its colour"
            white += alpha >= 200 and red >= 215
            black += alpha >= 200 and red <= 40
assert 600 < drawn < 2000 and white > 400 and black > 150, (drawn, white, black)
assert 'A.TEXTURE = "Interface\\\\AddOns\\\\Everloot\\\\media\\\\arrow"' in source
# The two lines use the game's outlined fonts. The test world keeps no font, so their names are checked as text.
assert 'CreateFontString(nil, "OVERLAY", "GameFontNormalOutline")' in source
assert 'CreateFontString(nil, "OVERLAY", "GameFontHighlightOutline")' in source

# --- A world with a zone map of 1000 yards on each side, as the game lays it out: on the map x runs east and y south,
# in the world x runs north and y west. Elwynn Forest has a cave with a map of its own; Westfall is another zone.
API = r"""
date = function(format, at) return os.date(format, at or now) end
GetTime = function() return now end
mapId, px, py, worldPos, reads = 1429, 0.5, 0.5, true, 0
NAMES = { [1429] = 'Elwynn Forest', [1436] = 'Westfall', [1500] = 'Fargodeep Mine' }
PARENT = { [1500] = 1429 }
C_Map = {
  GetBestMapForUnit = function() return mapId end,
  GetPlayerMapPosition = function() reads = reads + 1; if px then return { x = px, y = py } end end,
  GetWorldPosFromMapPos = function(_, pos) if worldPos then return 0, { x = 5000 - pos.y * 1000, y = 3000 - pos.x * 1000 } end end,
  GetMapInfo = function(id) return { name = NAMES[id] or 'Map ' .. id, parentMapID = PARENT[id] } end,
}
guid = 'Player-4242-0000000A'
UnitGUID = function(unit) if unit == 'player' then return guid end end
facing, instance = 0, false
GetPlayerFacing = function() return facing end
IsInInstance = function() return instance, instance and 'party' or 'none' end
LOOT_ITEM_SELF = 'You receive loot: %s.'
LOOT_ITEM_SELF_MULTIPLE = 'You receive loot: %sx%d.'
GOLD_AMOUNT = '%d Gold'; SILVER_AMOUNT = '%d Silver'; COPPER_AMOUNT = '%d Copper'
slots = {}
GetNumLootItems = function() return #slots end
GetLootSlotLink = function(i) return slots[i].link end
GetLootSlotInfo = function(i) return 'icon', 'x', 1 end
GetLootSlotType = function() return 1 end
GetLootSourceInfo = function(i) return slots[i].guid, 1 end
OBJECT = { ['Copper Vein'] = 1731, ['Tin Vein'] = 1732, Peacebloom = 1618 }
-- The player stands `x` yards east and `y` yards south of the map's corner.
function at(x, y) px, py = x / 1000, y / 1000 end
-- One node gathered where the player stands, as openworld.lua tells the farm helper.
function mine(name, kind) Everloot.Farm.Gathered(kind or 'ore', name or 'Copper Vein', OBJECT[name or 'Copper Vein'], { 2770 }) end
function spots() return EverlootDB.farm and EverlootDB.farm.spots or {} end
function gph(word) SlashCmdList.EVERLOOT('gph ' .. word) end
function press(b) assert(b:IsShown(), 'the button is not there'); b.scripts.OnClick(b) end
function win() return EverlootFarmFrame end
function arrow() return EverlootFarmArrowFrame end
function shown() return arrow() ~= nil and arrow():IsShown() end
function running() return arrow() ~= nil and arrow().driver:IsShown() end
-- The game's own clock: the driver's script runs only while the driver is shown.
function tick(seconds)
  for _ = 1, math.floor(seconds * 10 + 0.5) do
    if running() then arrow().driver.scripts.OnUpdate(arrow().driver, 0.1) end
  end
end
-- A stub texture keeps what it is turned by.
function turns() arrow().arrow.SetRotation = function(self, r) self.rotation = r end end
function near(a, b) return math.abs(a - b) < 0.0001 end
-- Two turns are the same when they differ by whole circles.
function sameTurn(a, b) local d = (a - b) % (2 * math.pi); return d < 0.0001 or d > 2 * math.pi - 0.0001 end
function switch(on)
  for _, row in ipairs(Everloot.Options.ROWS) do if row.key == 'farm' then return Everloot.Options.Set(row, on) end end
  error('no farm switch')
end
function dump(v)
  if type(v) == 'string' then return string.format('%q', v) end
  if type(v) ~= 'table' then return tostring(v) end
  local keys, out = {}, {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for _, k in ipairs(keys) do out[#out + 1] = '[' .. dump(k) .. ']=' .. dump(v[k]) end
  return '{' .. table.concat(out, ',') .. '}'
end
"""
EXTRA = ("modules/gather_zones.lua", "modules/farm_suggest.lua", "modules/farm.lua", "modules/farm_arrow.lua", "modules/openworld.lua")


def world(saved: str = "nil", api: str = ""):
    return fresh(saved, API + api, extra=EXTRA)


def again(lua, away: int, api: str = ""):
    """Leaves the game and comes back `away` seconds later with the saved file, in a new Lua world."""
    lua.execute("fire('PLAYER_LOGOUT')")
    now = lua.eval("now") + away
    return world(lua.eval("dump(EverlootDB)"), f"now = {now}\n" + api)


# --- The order: one function, without a game call. Longest waiting first, distance counted.
lua = world()
lua.execute(r"""
local A, F = Everloot.FarmArrow, Everloot.Farm
C_Map, GetPlayerFacing, IsInInstance, CreateFrame = nil, nil, nil, nil  -- it needs none of the game
now = 100000
-- A spot `north` and `west` yards from the player, last gathered `ago` seconds ago.
local function spot(name, north, west, ago, more)
  local s = { name = name, continent = 0, wx = north, wy = west, mapId = 1, x = 50, y = 50, last = now - ago, kind = 'ore' }
  for k, v in pairs(more or {}) do s[k] = v end
  return s
end
local here = { continent = 0, wx = 0, wy = 0, mapId = 1, x = 50, y = 50 }
local function order(list, seenAt)
  local out = {}
  for i, entry in ipairs(A.Order(list, here, now, seenAt)) do out[i] = entry.spot.name end
  return table.concat(out, ' ')
end
assert(order({}) == '')
-- Equally far: the one that waited longer. Equally long: the nearer one.
assert(order({ spot('short', 200, 0, 600), spot('long', 0, 200, 1200) }) == 'long short')
assert(order({ spot('far', 300, 0, 600), spot('near', 0, 100, 600) }) == 'near far')
-- Distance counted: seconds waited for each yard of the way. 600 s at 100 yards is 6; 3000 s at 1000 yards is 3.
assert(order({ spot('far', 1000, 0, 3000), spot('near', 100, 0, 600) }) == 'near far')
assert(order({ spot('far', 1000, 0, 7000), spot('near', 100, 0, 600) }) == 'far near', 'a long wait is worth a long way')
local list = A.Order({ spot('a', 300, 400, 1000) }, here, now)
assert(list[1].yards == 500 and list[1].waited == 1000 and #list == 1)
-- Nearer than NEAR_YARDS counts as that far: of two spots beside the player the longer waiting one comes first.
assert(A.NEAR_YARDS == 60)
assert(order({ spot('beside', 10, 0, 300), spot('close', 50, 0, 600) }) == 'close beside')
-- A spot the player was at within F.VISIT_SECONDS comes last, however near; alone it is still the next one.
assert(F.VISIT_SECONDS == 120)
assert(order({ spot('just mined', 20, 0, 60), spot('across the zone', 2000, 0, 130) }) == 'across the zone just mined')
assert(order({ spot('just mined', 20, 0, 119), spot('other', 20, 20, 120) }) == 'other just mined')
assert(order({ spot('just mined', 20, 0, 5) }) == 'just mined')
-- Found empty: a spot the player was at since it was mined has waited only since then.
local empty, other = spot('empty', 100, 0, 5000), spot('other', 0, 100, 900)
assert(order({ empty, other }) == 'empty other')
assert(order({ empty, other }, { [empty] = now - 30 }) == 'other empty', 'seen half a minute ago')
assert(order({ empty, other }, { [empty] = now - 600 }) == 'other empty' and A.Order({ empty }, here, now, { [empty] = now - 600 })[1].waited == 600)
assert(order({ empty, other }, { [empty] = now - 6000 }) == 'empty other', 'seen before it was last mined: the mining counts')
-- What cannot be compared is left out: another continent, or another map when there is no world position.
assert(order({ spot('island', 100, 0, 9000, { continent = 1 }), spot('here', 500, 0, 600) }) == 'here')
local flat = { name = 'by the map', mapId = 1, x = 51, y = 50, last = now - 600, kind = 'ore' }
local elsewhere = { name = 'other map', mapId = 2, x = 51, y = 50, last = now - 9000, kind = 'ore' }
assert(order({ flat, elsewhere }) == 'by the map' and A.Order({ flat }, here, now)[1].yards == F.YARDS_PER_PERCENT)
-- The same spots give the same order, whatever order they come in.
local one, two = spot('one', 100, 0, 600, { x = 10 }), spot('two', 0, 100, 600, { x = 20 })
assert(order({ one, two }) == 'one two' and order({ two, one }) == 'one two')
-- It changes nothing it is given.
local given, seenAt = { spot('b', 500, 0, 600), spot('a', 100, 0, 600) }, {}
local before = dump(given)
A.Order(given, here, now, seenAt)
assert(dump(given) == before and next(seenAt) == nil and given[1].name == 'b')

-- The direction: counter-clockwise from north, as the game counts the facing.
local pi = math.pi
local function bearing(north, west) return A.Bearing(here, spot('x', north, west, 0)) end
assert(bearing(100, 0) == 0 and near(bearing(0, 100), pi / 2) and near(bearing(-100, 0), pi) and near(bearing(0, -100), 3 * pi / 2))
assert(near(bearing(100, -100), 7 * pi / 4) and bearing(0, 0) == nil)
assert(A.Bearing(here, spot('x', 100, 0, 0, { continent = 1 })) == nil)
for name, angle in pairs({ north = 0, ['north-west'] = pi / 4, west = pi / 2, ['south-west'] = 3 * pi / 4, south = pi,
  ['south-east'] = 5 * pi / 4, east = 3 * pi / 2, ['north-east'] = 7 * pi / 4 }) do
  assert(A.Compass(angle) == name and A.Compass(angle + 0.39) == name and A.Compass((angle - 0.39) % (2 * pi)) == name, name)
end
assert(A.Compass(0.40) == 'north-west' and A.Compass(2 * pi - 0.01) == 'north')
-- Without world positions, from the zone map: x runs east, y south, and the map is half again as wide as high.
local onMap = { mapId = 1, x = 50, y = 50 }
local function mapBearing(x, y) return A.Bearing(onMap, { mapId = 1, x = x, y = y }) end
assert(mapBearing(50, 40) == 0 and near(mapBearing(60, 50), 3 * pi / 2) and near(mapBearing(50, 60), pi) and near(mapBearing(40, 50), pi / 2))
assert(A.MAP_WIDE == 1.5 and near(mapBearing(52, 47), 7 * pi / 4), 'two percent east is as far as three percent north')
assert(A.Bearing(onMap, { mapId = 2, x = 50, y = 40 }) == nil and mapBearing(50, 50) == nil)
""")

# --- The arrow in the world. Three spots, mined five minutes apart: A in the middle, B 200 yards north, C 300 east.
SPOTS = r"""
at(500, 500); mine('Copper Vein'); now = now + 300
at(500, 300); mine('Tin Vein'); now = now + 300
at(800, 500); mine('Copper Vein'); now = now + 300
"""
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local A, F, G = Everloot.FarmArrow, Everloot.Farm, Everloot.Gph
assert(#spots() == 3 and arrow() == nil, 'no session: no arrow, and none is built')
assert(A.TURN_SECONDS == 0.1 and A.LOOK_SECONDS == 1 and A.ARRIVE_YARDS == 15)
-- Start: the arrow points to the spot that waited longest for the way, with its name and distance.
at(500, 540); G.Start(); turns(); tick(1.2)
assert(shown() and running() and arrow().arrow:IsShown() and arrow().arrow.path == A.TEXTURE)
assert(arrow().name.text == 'Copper Vein' and arrow().where.text == '40 yd', arrow().where.text)
assert(arrow().arrow.rotation == 0, 'the spot lies north and the player faces north')
-- It turns with the player, and with the way to the spot.
facing = math.pi / 2; tick(0.2)
assert(sameTurn(arrow().arrow.rotation, -math.pi / 2), 'facing west, north is to the right')
facing = 0; at(760, 500); tick(1.2)
assert(arrow().name.text == 'Copper Vein' and arrow().where.text == '40 yd', arrow().where.text)
assert(sameTurn(arrow().arrow.rotation, -math.pi / 2), 'C, to the east: beside it now')
at(540, 500); tick(1.2)
assert(arrow().where.text == '40 yd' and sameTurn(arrow().arrow.rotation, math.pi / 2), 'A again, to the west')
-- The distance follows between two choices of the spot.
at(560, 500); tick(0.2)
assert(arrow().where.text == '60 yd', arrow().where.text)
-- From 16 yards it is still the next spot; at 14 the player is there. Nothing mined: found empty, so the arrow goes
-- on. The saved time of the spot stays.
local last = spots()[1].last
at(516, 500); tick(1.2); assert(arrow().where.text == '16 yd', arrow().where.text)
at(514, 500); tick(1.2); assert(arrow().name.text == 'Tin Vein', 'riding through it counts')
at(505, 500); tick(1.2)
assert(arrow().name.text == 'Tin Vein' and arrow().where.text == '200 yd' and spots()[1].last == last, arrow().name.text)
-- Mined: the arrow moves to the next one (AC-11), and not back to the spot just left.
at(500, 300); tick(1.2); mine('Tin Vein'); tick(1.2)
assert(arrow().name.text == 'Copper Vein' and arrow().where.text == '361 yd', arrow().where.text)
now = now + 30; tick(1.2)
assert(arrow().where.text == '361 yd', 'C, not A, which the player was at a moment ago')

-- No facing from the game: no arrow, the direction in words. The same when the value may not be read.
GetPlayerFacing = function() return nil end; tick(0.2)
assert(shown() and not arrow().arrow:IsShown() and arrow().where.text == '361 yd south-east', arrow().where.text)
GetPlayerFacing = function() return 1.25 end; SECRET[1.25] = true; tick(0.2)
assert(not arrow().arrow:IsShown() and arrow().where.text == '361 yd south-east')
SECRET[1.25] = nil; tick(0.2)
assert(arrow().arrow:IsShown() and arrow().where.text == '361 yd')
-- A client whose textures cannot turn: words too. The empty square then lets clicks through to the world.
local mouse = {}
arrow().EnableMouse = function(_, on) mouse[#mouse + 1] = on end
arrow().arrow.SetRotation = false; tick(0.2)
assert(not arrow().arrow:IsShown() and arrow().where.text == '361 yd south-east')
assert(#mouse == 1 and mouse[1] == false, 'the mouse is let go once')
tick(2); assert(#mouse == 1, 'and not asked for again every time it draws')
turns(); GetPlayerFacing = function() return facing end; tick(0.2)
assert(#mouse == 2 and mouse[2] == true and arrow().arrow:IsShown(), 'the arrow is back, and can be dragged')

-- A dungeon or raid, or no position: nothing shows, and it comes back by itself.
instance = true; A.Update(false)
assert(not shown() and running(), 'between two choices')
instance = false; A.Update(true); assert(shown())
instance = true; A.Update(true)
assert(not shown() and running() and A.Line() == nil, 'and when the spot is chosen')
tick(3); assert(not shown())
instance = false; tick(1.2); assert(shown())
px = nil; tick(0.2); assert(not shown())
at(500, 300); tick(1.2); assert(shown())
-- Without a world position the yards come from the map and say that they are rough.
worldPos = false; tick(1.2)
assert(arrow().where.text:find('^about %d+ yd$'), arrow().where.text)
worldPos = true; tick(1.2)

-- The window's own line, below the session's numbers: the same spot, in words.
gph('farm')
assert(win().session.text:find('Running', 1, true) and win().session.text:find('Next spot: Copper Vein, 361 yd south%-east, mined %d+ min ago'), win().session.text)
assert(win().main.text == 'Stop' and win().arrow.text == 'Arrow: on')

-- Paused or stopped: no arrow and nothing runs. Start brings it back.
gph('pause'); assert(not shown() and not running())
local before = reads; tick(5); assert(reads == before, 'a paused session reads nothing')
press(win().main); assert(shown() and running())
assert(arrow().where.text == '361 yd', 'a pause does not send the player back to the spot just found empty')
press(win().main); assert(not shown() and not running() and G.Current() == nil)
assert(win().session.text:find('Next spot: Copper Vein', 1, true), 'the window still names the next spot')
""")

# --- How often it reads the game. Shown: position and facing ten times a second, the choice once a second. With
# nothing to point to: once a second. No session: not at all.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local F, G = Everloot.Farm, Everloot.Gph
local routes, real = 0, F.Route
F.Route = function(...) routes = routes + 1; return real(...) end
at(500, 540)
assert(not running())
reads = 0; tick(10); assert(reads == 0 and routes == 0, 'no session: nothing is read')
G.Start()
reads, routes = 0, 0; tick(10)
assert(shown() and reads >= 95 and reads <= 105 and routes >= 9 and routes <= 11, reads .. ' ' .. routes)
mapId = 1436
tick(1.2); assert(not shown() and running(), 'no spot of yours in this zone')
reads, routes = 0, 0; tick(10)
assert(reads >= 9 and reads <= 11 and routes >= 9 and routes <= 11, reads .. ' ' .. routes)
-- The arrow saved nothing: the spots are as they were, and the file has no table of the arrow's.
G.Stop()
""")
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local before = dump(EverlootDB.farm)
local keys = {}
for k in pairs(EverlootDB) do keys[k] = true end
at(505, 500); Everloot.Gph.Start(); tick(30); at(500, 305); tick(30)
assert(shown() and dump(EverlootDB.farm) == before, 'the arrow changed the saved spots')
for k in pairs(EverlootDB) do assert(keys[k] or k == 'gph', 'the arrow saved ' .. tostring(k)) end
""")

# --- Which spots: the picked farm's, of its kind; with none picked the zone the player is in; never a group switched off.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local F, G = Everloot.Farm, Everloot.Gph
at(200, 800); mine('Peacebloom', 'herb'); now = now + 300
mapId = 1436; at(500, 500); mine('Tin Vein'); now = now + 300
mapId = 1429; at(500, 540); G.Start(); turns(); tick(1.2)
gph('farm')
-- None picked: this zone's spots, ore and herbs alike. Westfall's are not used from here.
assert(arrow().name.text == 'Copper Vein' and win().farm.text:find('No farm picked'))
at(200, 760); tick(1.2); assert(arrow().name.text == 'Peacebloom' and arrow().where.text == '40 yd')
-- A farm picked for herbs: only the herb spots there, also when an ore spot is nearer and waited longer.
F.Pick(1429, 'Elwynn Forest', 'herb')
at(500, 540); tick(1.2)
assert(arrow().name.text == 'Peacebloom' and win().session.text:find('Next spot: Peacebloom, .* picked %d+ min ago'), win().session.text)
F.Pick(1429, 'Elwynn Forest', 'ore'); tick(1.2)
assert(arrow().name.text == 'Copper Vein')
-- In a cave of the picked zone the farm's spots still count, picked or not.
mapId = 1500; tick(1.2); assert(shown() and arrow().name.text == 'Copper Vein')
F.ClearPick(); tick(1.2); assert(shown() and arrow().name.text == 'Copper Vein')
mapId = 1429
-- Another zone picked: the window names the zone to go to, and there is no arrow and no next spot (AC-24).
F.Pick(1436, 'Westfall', 'ore'); tick(1.2)
assert(not shown() and running() and win().farm.text:find('You are in Elwynn Forest. Go to Westfall.', 1, true))
assert(not win().session.text:find('Next spot') and win().session.text:find('Running', 1, true), 'the session goes on')
mapId = 1436; at(300, 500); tick(1.2)
assert(shown() and arrow().name.text == 'Tin Vein' and arrow().where.text == '200 yd')
-- A picked farm without a spot of that kind: no arrow, and the window says that spots come as the player gathers.
F.Pick(1436, 'Westfall', 'herb'); tick(1.2)
assert(not shown() and win().farm.text:find('No herb spots of yours there yet', 1, true))
-- Picking and clearing never touched the session.
assert(G.Current().runningSince and #EverlootDB.gph.sessions == 0)
F.ClearPick(); mapId = 1429; at(500, 540); tick(1.2)
-- A group switched off leaves the arrow (AC-7).
assert(arrow().name.text == 'Copper Vein' and arrow().where.text == '40 yd')
F.SetGroup(spots()[1].group, false); tick(1.2)
assert(arrow().name.text ~= 'Copper Vein' or arrow().where.text ~= '40 yd', 'the group is off')
for _, spot in ipairs(spots()) do if spot.mapId == 1429 then F.SetGroup(spot.group, false) end end
tick(1.2); assert(not shown() and not win().session.text:find('Next spot'))
-- Another realm's spots are not this one's.
for _, spot in ipairs(spots()) do F.SetGroup(spot.group, true) end
tick(1.2); assert(shown())
guid = 'Player-5252-0000000A'; tick(1.2); assert(not shown())
""")

# --- The switches. The helper off: no arrow and nothing runs. The window's Arrow button: the arrow alone, kept after a reload.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
at(500, 540); Everloot.Gph.Start(); tick(1.2); assert(shown())
switch(false); assert(not shown() and not running())
local before = reads; tick(5); assert(reads == before)
switch(true); assert(shown() and running(), 'on again at once')
gph('farm'); press(win().arrow)
assert(win().arrow.text == 'Arrow: off' and not shown() and not running() and EverlootDB.farm.arrowOff == true)
assert(win().session.text:find('Next spot: Copper Vein', 1, true), 'the window keeps its line')
assert(Everloot.Gph.Current().runningSince, 'the session goes on')
""")
lua = again(lua, 60)
lua.execute(r"""
assert(Everloot.Gph.Current().runningSince and not shown() and not running(), 'the arrow stays off after a reload')
gph('farm'); assert(win().arrow.text == 'Arrow: off')
press(win().arrow)
assert(win().arrow.text == 'Arrow: on' and shown() and running() and EverlootDB.farm.arrowOff == nil)
""")
# A reload with the arrow on: it is back when the session is, and when the player enters the world.
lua = again(lua, 60)
lua.execute(r"""
assert(Everloot.Gph.Current().runningSince and shown() and running())
arrow().driver:Hide(); arrow():Hide()
fire('PLAYER_ENTERING_WORLD'); assert(shown() and running())
""")
# The helper switched off before the game loads: the arrow's module does not start.
lua = world("{ toggles = { farm = false } }")
lua.execute(r"""
at(500, 500); Everloot.Gph.Start(); fire('PLAYER_ENTERING_WORLD')
assert(arrow() == nil)
SlashCmdList.EVERLOOT('status'); assert(said('farmarrow: off by toggle'))
""")
# A session that waits after a long break is not running: no arrow until the player continues it.
lua = world()
lua.execute(SPOTS)
lua.execute("at(500, 520); Everloot.Gph.Start(); tick(1.2); assert(shown())")
lua = again(lua, 7200)
lua.execute(r"""
assert(Everloot.Gph.Current().waiting == true and not shown() and not running())
gph('farm'); assert(not win().session.text:find('Next spot'))
press(win().main); assert(shown() and running())
""")
# A session open on another character is not this one's.
lua = again(lua, 60, "guid = 'Player-4242-0000000B'; UnitName = function() return 'Secondchar' end\n")
lua.execute("assert(not shown() and not running())")

# --- Never to the spot the player stands at. With one spot, or with every spot just visited, the arrow shows nothing
# there, and the best one that is a way off as soon as there is one.
lua = world()
lua.execute(r"""
local A, G = Everloot.FarmArrow, Everloot.Gph
at(500, 500); mine('Copper Vein'); now = now + 600
G.Start(); turns(); tick(1.2)
assert(running() and not shown() and A.Line() == nil, 'the only spot is where the player stands')
gph('farm'); assert(not win().session.text:find('Next spot'))
at(500, 515); tick(1.2); assert(not shown(), '15 yards is still at the spot')
at(500, 560); tick(1.2)
assert(shown() and arrow().name.text == 'Copper Vein' and arrow().where.text == '60 yd' and arrow().arrow.rotation == 0)
-- Two spots 20 yards apart, both just mined: neither, while the player stands between them.
at(500, 480); mine('Tin Vein'); at(500, 490); tick(1.2)
assert(#spots() == 2 and not shown() and A.Line() == nil)
-- Away from both, and both visited a moment ago: the one that waited a little longer for the way.
now = now + 60; at(500, 600); tick(1.2)
assert(shown() and arrow().name.text == 'Copper Vein' and arrow().where.text == '100 yd', arrow().name.text .. ' ' .. arrow().where.text)
""")

# --- A spot 25 yards from the one being mined is not at the player's feet: it keeps its wait and is named next.
lua = world()
lua.execute(r"""
local G = Everloot.Gph
at(500, 500); mine('Copper Vein'); now = now + 600
at(500, 475); mine('Peacebloom', 'herb'); now = now + 3600
at(500, 700); G.Start(); turns(); tick(1.2)
assert(arrow().name.text == 'Copper Vein' and arrow().where.text == '200 yd', arrow().name.text)
at(500, 500); tick(1.2)
assert(shown() and arrow().name.text == 'Peacebloom' and arrow().where.text == '25 yd', 'the herb beside the vein')
mine('Copper Vein'); tick(1.2)
assert(arrow().name.text == 'Peacebloom' and arrow().where.text == '25 yd')
""")

# --- Where it stands: above the middle of the screen, below the game's red messages. A drag moves it, the place is
# kept in the farm helper's saved table and is the same after a reload. The game is told not to keep a second copy.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local A, F = Everloot.FarmArrow, Everloot.Farm
assert(A.PLACE_X == 0 and A.PLACE_Y == 140 and F.ArrowPlace() == nil)
at(500, 540); Everloot.Gph.Start(); tick(1.2)
local f = arrow()
assert(f.point[1] == 'CENTER' and f.point[2] == UIParent and f.point[3] == 'CENTER' and f.point[4] == 0 and f.point[5] == 140)
-- The red messages are 60 high and start 122 below the top; the smallest screen is 768 high, so they end 202 above
-- the middle. The arrow's square is 64 high.
assert(A.PLACE_Y + 32 < 768 / 2 - 122 - 60)
assert(EverlootDB.farm.arrowAt == nil, 'showing it saves no place')
local calls = {}
f.StartMoving = function() calls[#calls + 1] = 'move' end
f.StopMovingOrSizing = function() calls[#calls + 1] = 'stop' end
f.SetUserPlaced = function(_, on) calls[#calls + 1] = 'placed ' .. tostring(on) end
f.ClearAllPoints = function(self) calls[#calls + 1] = 'clear'; self.point = nil end
f.GetCenter = function() return 1160, 440 end  -- the screen of the test world is 1920 by 1080
f.scripts.OnDragStop(f); assert(#calls == 0, 'no drag: nothing to end')
f.scripts.OnDragStart(f); f.scripts.OnDragStop(f)
assert(table.concat(calls, ', ') == 'move, stop, placed false, clear', table.concat(calls, ', '))
f.scripts.OnDragStop(f); f.scripts.OnHide(f); assert(#calls == 4, 'a drag ends once')
assert(f.point[1] == 'CENTER' and f.point[2] == UIParent and f.point[4] == 200 and f.point[5] == -100)
assert(EverlootDB.farm.arrowAt.x == 200 and EverlootDB.farm.arrowAt.y == -100)
local x, y = F.ArrowPlace(); assert(x == 200 and y == -100)
-- The arrow hides while it is held, as when the player rides onto the spot: the drag ends there and the place is kept.
calls = {}
f.GetCenter = function() return 660, 840 end
f.scripts.OnDragStart(f); f.scripts.OnHide(f)
assert(table.concat(calls, ', ') == 'move, stop, placed false, clear' and EverlootDB.farm.arrowAt.x == -300 and EverlootDB.farm.arrowAt.y == 300)
-- The same when the arrow gives way to words while it is held.
calls = {}
f.GetCenter = function() return 1160, 440 end
f.scripts.OnDragStart(f); GetPlayerFacing = function() return nil end; tick(0.2)
assert(calls[2] == 'stop' and EverlootDB.farm.arrowAt.x == 200 and EverlootDB.farm.arrowAt.y == -100, table.concat(calls, ', '))
GetPlayerFacing = function() return facing end; tick(0.2)
-- A place the game cannot give is not kept, and one that is no number is not taken.
f.GetCenter = function() return nil end
f.scripts.OnDragStart(f); f.scripts.OnDragStop(f); F.PlaceArrow('left', 3); F.PlaceArrow(nil, nil)
assert(EverlootDB.farm.arrowAt.x == 200 and EverlootDB.farm.arrowAt.y == -100)
""")
lua = again(lua, 60)
lua.execute(r"""
assert(shown() and arrow().point[4] == 200 and arrow().point[5] == -100, 'the same place after a reload')
EverlootDB.farm.arrowAt = { x = 'left' }
assert(Everloot.Farm.ArrowPlace() == nil, 'a saved place this version cannot read counts as none')
""")

# --- A failing arrow hides, says so in /everloot status, looks again once a second, and leaves the session and the
# recording alone. When a look works again it is back by itself.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local A, G = Everloot.FarmArrow, Everloot.Gph
at(500, 540); G.Start(); tick(1.2); assert(shown())
local real, tries = A.Order, 0
A.Order = function() tries = tries + 1; error('broken') end
tick(1.2)
assert(not shown() and running(), 'it hides and goes on looking')
tries = 0; tick(10); assert(tries >= 9 and tries <= 11, 'once a second, not ten times: ' .. tries)
SlashCmdList.EVERLOOT('status'); assert(said('farmarrow: error') and not said('farmarrow: ready'))
A.Order = real; tick(1.2)
assert(shown() and arrow().where.text == '40 yd', 'back by itself')
SlashCmdList.EVERLOOT('status'); assert(said('farmarrow: ready'), 'and the status says so')
A.Order = function() error('broken') end; tick(1.2); assert(not shown())
gph('farm'); assert(win():IsShown() and win().session.text:find('Running', 1, true) and not win().session.text:find('Next spot'))
fire('CHAT_MSG_MONEY', 'You loot 5 Silver'); press(win().main)
assert(EverlootDB.gph.sessions[1].total == 500, 'the session is saved as ever')
A.Order = real; press(win().main); assert(shown(), 'the next start tries again')
-- The position failing between two choices: hidden at once, and no more reads until the next look.
local here, fails = Everloot.Farm.Here, 0
Everloot.Farm.Here = function() fails = fails + 1; error('broken') end
tick(0.2); assert(not shown() and running() and fails >= 1, fails)
local before = fails; tick(0.5); assert(fails - before <= 1, 'it waits for the next look: ' .. fails - before)
Everloot.Farm.Here = here; tick(1.2); assert(shown())
""")
# What the addon records for upload is the same with the arrow showing, switched off or failing (AC-20).
PLAY = r"""
Everloot.Gph.Start()
for i = 1, 6 do
  now = now + 200; at(i * 90, 100)
  fire('UNIT_SPELLCAST_SENT', 'player', 'Copper Vein', 'Cast-' .. i, 2575)
  slots = { { link = 'item:2770', guid = 'GameObject-0-1-2-3-1731-' .. string.format('%010d', i) } }
  fire('LOOT_OPENED'); fire('LOOT_CLOSED')
  tick(2)
end
Everloot.Gph.Stop()
result = dump(EverlootDB.records)
"""
results = {}
for name, before in {
    "on": "",
    "arrow off": "EverlootDB.farm = { arrowOff = true }",
    "raises": "Everloot.FarmArrow.Update = function() error('broken') end",
    "missing": "Everloot.FarmArrow = nil",
}.items():
    lua = world(api="math.random = function(low) return low end  -- the same install and event ids in each world\n")
    lua.execute(before)
    lua.execute(PLAY)
    results[name] = lua.eval("result")
    assert lua.eval("#EverlootDB.records.loot") == 6 and lua.eval("#spots()") == 6, name
    assert lua.eval("EverlootFarmArrowFrame ~= nil") is (name in ("on", "raises")), name
assert len(set(results.values())) == 1, [n for n, r in results.items() if r != results["on"]]

print("farm helper arrow contract ok")
