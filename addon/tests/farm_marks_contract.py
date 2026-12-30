"""Run with: uv run --with lupa --with jsonschema python addon/tests/farm_marks_contract.py

The farm helper's marks (farm_marks.lua): while a gold per hour session runs, the player's ore and herb spots are
marked on the world map and on the minimap. They are the spots the arrow may use: the picked farm's, or the zone the
player is in when none is picked, never a group that is switched off. The world map shows the ones on the map it
shows; the minimap the ones in its reach, following its zoom, its turning and its shape. Both hide in an instance,
without a position, while the session is paused or waits and when the helper or their own switch is off; the minimap
hides when it turns and the game gives no facing. No mark is made in combat, nothing is read while a layer is off the
screen, a failure hides the marks until a look works again and leaves the arrow alone, and what the addon records is
the same with the marks on, off, failing or missing. The file saves nothing and makes no game call that is not on the
list below.
"""
import math
import re
import struct

from window_world import MAP_WORLD, fresh, root

# --- Every game call farm_marks.lua may make. It shows things: a new name here needs a reason, and nothing that moves,
# targets, casts, uses, gathers, sends or shares belongs on it. The position is read by farm.lua, not here.
GAME_NAMES = {
    "CreateFrame", "UIParent", "Minimap", "WorldMapFrame", "WorldMapFrame.GetCanvas", "WorldMapFrame.GetMapID",
    "C_Minimap", "C_Minimap.GetViewRadius", "C_CVar", "C_CVar.GetCVarBool", "GetPlayerFacing", "GetMinimapShape",
    "IsInInstance", "InCombatLockdown", "Everloot",
}
LUA_NAMES = {"type", "pcall", "ipairs", "tostring", "tonumber", "math", "string"}
ADDON_NAMES = {"E.FarmMarks", "E.Farm", "E.Gph", "E.Readable", "E.gphHooked", "E.frame"}
ADDON_METHODS = {"E:IsEnabled", "E:SetNote", "E:RegisterModule"}
# What it reads of the farm helper and of the session. It never starts, stops or changes either, and it keeps nothing:
# F.Mark reads a setting, and only the settings page writes one.
FARM = {"F.Here", "F.Route", "F.Mark"}
GPH = {"G.Current"}
WIDGET_METHODS = {
    "Hide", "Show", "SetShown", "IsVisible", "SetSize", "SetPoint", "SetAllPoints", "SetAlpha", "SetScript", "HookScript",
    "RegisterEvent", "CreateTexture", "SetTexture", "SetVertexColor", "EnableMouse", "GetWidth", "GetHeight", "GetScale",
    # The world map's layer is lifted above the map's own picture: the level is asked of the map, and set on the layer.
    "GetPinFrameLevelsManager", "GetValidFrameLevel", "SetFrameLevel",
}
INDEXED = {"M.SIZES", "TINT", "tint", "f.marks"}
CONSTANTS = {"TINT", "SIDES", "CORNERS", "READY", "E", "M", "F", "G"}
# The game's own tables and frames. Alone they may stand only where these lines show: tested, measured, or handed to
# the one call that reads them. So no other name can stand for one, and nothing of the game's is shown, hidden or moved.
ALONE = {
    "C_Minimap": [(r"", r" and read\(C_Minimap\.")],
    "C_CVar": [(r"", r" and read\(C_CVar\.")],
    "Minimap": [(r"", r":GetWidth\(\)"), (r"type\($", r"\) == \"\" then mini = layer\("), (r"mini = layer\(\"\", $", r"\) end\n")],
    "WorldMapFrame": [(r"type\($", r"\) == \"\" and read\(WorldMapFrame\.GetCanvas, "), (r"read\(WorldMapFrame\.Get(Canvas|MapID), $", r"\)\n"),
                      (r"return $", r":GetPinFrameLevelsManager\(\):GetValidFrameLevel\(\"\"\)\n")],
}


def scan(source: str) -> None:
    """Fails on a call or read of the game in `source` that is not on the lists above, also when it is only named.

    It reads text, as farm_arrow_contract.py's scan does: it catches a slip in a later change, not code written to hide."""
    code = re.sub(r'"(?:\\.|[^"\\\n])*"', '""', source)
    code = re.sub(r"--[^\n]*", "", code)
    assert "'" not in code and "[[" not in code and "[=" not in code, "the scan reads double-quoted strings only"
    for escape in ["_G", "getfenv", "setfenv", "loadstring", "RunScript", "getglobal", "Secure", "hooksecurefunc", "rawget", "getmetatable",
                   "EverlootDB", "C_Map", "C_Timer", "AcquirePin", "AddDataProvider", "PassThrough", "Mixin"]:
        assert escape not in code, f"farm_marks.lua uses {escape}"
    joined = re.sub(r"\s*\.{2,3}\s*", ",", code)
    spaced = re.search(r"[\w)\]]\s+[.:]\s*\w|[\w)\]][.:]\s+\w|[)\]]\.\w", joined)
    assert not spaced, f"farm_marks.lua reads a member in a way the scan cannot follow: {spaced and spaced.group()!r}"
    indexed = set(re.findall(r"([\w.]+|[)\]\"])\s*\[", code))
    assert indexed <= INDEXED, f"farm_marks.lua indexes {indexed - INDEXED}"
    assert not re.search(r'\[\s*"', code), "farm_marks.lua names a member in brackets"
    # The farm helper and the session are reached only through F and G, so that the two lists above hold.
    for table, after in {"E.Farm": r"(, E\.Gph)?\n", "E.Gph": r"\n", "F": r" and G and E\.gphHooked", "G": r" and E\.gphHooked", "E": r":"}.items():
        for use in re.finditer(rf"(?<![\w.]){re.escape(table)}(?![\w])", code):
            rest = code[use.end():]
            defines = re.search(r"local (F, )?$", code[:use.start()]) and re.match(r"(, G)? = ", rest)
            member = table in ("F", "G", "E") and rest.startswith(".")
            assert defines or member or re.match(after, rest), f"farm_marks.lua uses {table} itself: {code[use.start() - 30:use.end() + 30]!r}"
    for table, places in ALONE.items():
        for use in re.finditer(rf"(?<![\w.]){re.escape(table)}(?![\w.])", code):
            fits = any(re.search(before, code[:use.start()]) and re.match(after, code[use.end():]) for before, after in places)
            assert fits, f"farm_marks.lua uses {table} itself: {code[use.start() - 30:use.end() + 30]!r}"
    chains = set(re.findall(r"(?<![\w.:])([A-Z]\w*(?:\.\w+)*)", code))
    used = {c for c in chains if c not in CONSTANTS and c.split(".")[0] not in ("M", "F", "G")}
    assert used - GAME_NAMES - ADDON_NAMES == set(), used - GAME_NAMES - ADDON_NAMES
    assert {c for c in chains if c.startswith("F.")} <= FARM, {c for c in chains if c.startswith("F.")} - FARM
    assert {c for c in chains if c.startswith("G.")} <= GPH, {c for c in chains if c.startswith("G.")} - GPH
    defined = set(re.findall(r"(?m)^(?:function )?(M\.\w+)(?=\(| = )", code))
    assert {c for c in chains if c.startswith("M.")} <= defined, {c for c in chains if c.startswith("M.")} - defined
    for owner, method in re.findall(r"([\w.]*|[)\]]):(\w+)", code):
        allowed = f"{owner}:{method}" in ADDON_METHODS if owner == "E" else method in WIDGET_METHODS
        assert allowed, f"farm_marks.lua calls {owner}:{method}, which is not on its list"
    for use in re.finditer(r"(?<![\w.:])[a-z]\w*(?:\.\w+)+", code):
        assert not re.search(r"\.[^a-z]", use.group()), f"farm_marks.lua names {use.group()}"
    dotted = set(re.findall(r"(?<![\w.:])([a-z]\w*)(?:\.\w+)+\s*[({\"]", code))
    assert dotted <= {"math", "string"}, dotted
    own = set(re.findall(r"local function (\w+)", code)) | {"fn", "function"}
    keywords = {"if", "and", "or", "not", "return", "while", "until", "elseif", "in"}
    bare = set(re.findall(r"(?<![\w.:])([a-z]\w*)\s*\(", code)) - own - keywords
    assert bare <= LUA_NAMES, bare - LUA_NAMES
    # What the strings say, which the lines above do not see. Plain frames without a template, so no pin and no secure
    # frame; neither layer ever takes the mouse; one script, one hook and one event.
    made = re.findall(r"CreateFrame\(([^()]*)\)", source)
    assert made and all(len(args.split(",")) == 3 and args.startswith('"Frame", ') for args in made), made
    assert re.findall(r"EnableMouse\(([^()]*)\)", source) == ["false"], "a layer of marks takes no mouse"
    assert set(re.findall(r'SetScript\("(\w+)"', source)) == {"OnUpdate"} and source.count("SetScript(") == 1
    assert set(re.findall(r'HookScript\("(\w+)"', source)) == {"OnEvent"} and source.count("HookScript(") == 1
    assert set(re.findall(r'RegisterEvent\("(\w+)"', source)) == {"PLAYER_ENTERING_WORLD"} and source.count("RegisterEvent(") == 1
    assert set(re.findall(r'read\(C_CVar\.GetCVarBool, ("\w+")', source)) == {'"rotateMinimap"'}, "the one setting of the game it reads"
    # One level is asked for, by its name, and only the world map's own layer is given one.
    assert re.findall(r"GetValidFrameLevel\(([^()]*)\)", source) == ['"PIN_FRAME_LEVEL_AREA_POI"'], "the one level it asks for"
    assert re.findall(r"([\w.]*):SetFrameLevel\(([^()]*)\)", source) == [("map", "level")], "only its own layer is given a level"


source = (root / "modules" / "farm_marks.lua").read_text(encoding="utf-8")
scan(source)
# The scan itself: the same file with one call or read that is not on the lists fails, however it is written.
ANCHOR = "  local here = not inInstance() and F.Here() or nil\n"
assert source.count(ANCHOR) == 1
for bad in [
    "MoveForwardStart()", "TargetNearest()", 'CastSpellByName("Mining")', "UseAction(1)", 'InteractUnit("target")', "mini:Click()",
    'mini["Click"](mini)', "mini.Click(mini)", 'C_Map.GetBestMapForUnit("player")', "local db = EverlootDB.farm", 'E:Store("loot", {})',
    'E["Store"](E, "loot", {})', "G.Stop()", "E.Gph.Start()", "E.Gph\n  .Start()", 'F.Pick(1, "x", "ore")', "F.SetGroup(1, false)", "E.Farm.ClearPick()",
    'F.SetMark("map", false)', "F.PlaceArrow(1, 2)", 'local g = E.Gph\n  g.Start()', '_G["TargetNearest"]()', "read(mini.GetAlpha, mini)",
    "local alpha = mini.GetAlpha", "read(SetView, 1)", "C_Timer.After(1, update)", "mini:SetAttribute(1, 2)", "M.Missing()",
    # The world map and the minimap themselves: no pin, no data provider, and nothing of theirs shown, hidden, moved or set.
    'WorldMapFrame:AcquirePin("EverlootPinTemplate")', "WorldMapFrame:AddDataProvider(M)", "WorldMapFrame:SetMapID(1)", "WorldMapFrame:Show()",
    "local w = WorldMapFrame", "local w = WorldMapFrame\n  w:Show()", "map.canvas:SetScale(2)", "map.canvas:ClearAllPoints()", "Minimap:SetZoom(1)",
    "Minimap:Hide()", "local m = Minimap", "mini:SetParent(UIParent)", 'C_CVar.SetCVar("rotateMinimap", "1")', 'SetCVar("rotateMinimap", "1")',
    'read(C_CVar.GetCVarBool, "autoLootDefault")', "C_Minimap.SetTracking(1, true)", "local c = C_Minimap\n  c.SetTracking(1, true)",
    # The mouse, and frames that could act.
    "mini:EnableMouse(true)", 'mini:SetScript("OnMouseDown", update)', 'mini:RegisterEvent("PLAYER_REGEN_DISABLED")',
    'CreateFrame("Button", nil, UIParent)', 'CreateFrame("Frame", nil, UIParent, "SecureActionButtonTemplate")',
    'hooksecurefunc(WorldMapFrame, "OnMapChanged", update)', "PlaySound(1)",
    # The levels of the map: read, never changed, and no frame but the map's own layer is given one.
    "map.canvas:SetFrameLevel(1)", "WorldMapFrame:SetFrameLevel(1)", "mini:SetFrameLevel(9000)", "Minimap:SetFrameLevel(1)",
    'WorldMapFrame:GetPinFrameLevelsManager():AddFrameLevel("PIN_FRAME_LEVEL_EVERLOOT")', "local levels = WorldMapFrame:GetPinFrameLevelsManager()",
    'local top = WorldMapFrame:GetPinFrameLevelsManager():GetValidFrameLevel("PIN_FRAME_LEVEL_TOPMOST")',
]:
    try:
        scan(source.replace(ANCHOR, ANCHOR + "  " + bad + "\n"))
    except AssertionError:
        continue
    raise SystemExit(f"the call scan accepts: {bad}")

# It is loaded after the arrow, and its test is in the list every workflow runs.
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\farm.lua\nmodules\\farm_arrow.lua\nmodules\\farm_marks.lua\n" in toc.replace("\r\n", "\n")
assert '"farm_marks_contract.py"' in (root / "tests" / "run_all.py").read_text(encoding="utf-8")
# It follows the farm helper's switch, as the arrow does, and tells gph.lua and options.lua nothing else.
assert re.search(r'(?m)^end, "farm"\)$', source)
for caller in ("gph.lua", "options.lua"):
    assert "if E.FarmMarks then E.FarmMarks.Check() end" in (root / "modules" / caller).read_text(encoding="utf-8"), caller

# The mark's picture is the addon's own file, stored as the crest and the arrow are: a white disc, which the addon
# tints, with a black rim, so that it reads on light ground too. All of it lies within 14 pixels of the middle.
tga = (root / "media" / "mark.tga").read_bytes()
kind, width, height, depth, flags = struct.unpack("<2xB9xHHBB", tga[:18])
assert (kind, width, height, depth, flags) == (2, 32, 32, 32, 8) and len(tga) == 18 + 32 * 32 * 4
for row in range(32):
    for col in range(32):
        blue, green, red, alpha = tga[18 + (row * 32 + col) * 4:][:4]
        away = math.hypot(col + 0.5 - 16, row + 0.5 - 16)
        assert blue == green == red, "the picture is grey only: the addon gives it its colour"
        assert alpha == 0 or away <= 14, (col, row)
        assert away > 9.5 or (alpha == 255 and red == 255), ("the disc is white", col, row)
        assert not 11.5 <= away <= 12.5 or (alpha == 255 and red == 0), ("the rim is black", col, row)
        # The same picture whichever way it is turned or mirrored.
        assert tga[18 + (row * 32 + col) * 4:][:4] == tga[18 + ((31 - row) * 32 + col) * 4:][:4] == tga[18 + (col * 32 + row) * 4:][:4]
assert 'M.TEXTURE = "Interface\\\\AddOns\\\\Everloot\\\\media\\\\mark"' in source

# --- A world with a zone map of 1000 yards on each side, as the game lays it out: on the map x runs east and y south,
# in the world x runs north and y west. Elwynn Forest has a cave with a map of its own; Westfall is another zone. The
# world map and the minimap are MAP_WORLD's. The settings page is the game's own, so its switches can be pressed.
API = MAP_WORLD + r"""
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
Settings = {
  RegisterCanvasLayoutCategory = function(frame, name) local c = { frame = frame, name = name, ID = 42 }; function c:GetID() return self.ID end; return c end,
  RegisterAddOnCategory = function() end,
  OpenToCategory = function() end,
}
OBJECT = { ['Copper Vein'] = 1731, ['Tin Vein'] = 1732, Peacebloom = 1618 }
-- The player stands `x` yards east and `y` yards south of the map's corner.
function at(x, y) px, py = x / 1000, y / 1000 end
-- One node gathered where the player stands, as openworld.lua tells the farm helper.
function mine(name, kind) Everloot.Farm.Gathered(kind or 'ore', name or 'Copper Vein', OBJECT[name or 'Copper Vein'], { 2770 }) end
function spots() return EverlootDB.farm and EverlootDB.farm.spots or {} end
function gph(word) SlashCmdList.EVERLOOT('gph ' .. word) end
function press(b) assert(b:IsShown(), 'the button is not there'); b.scripts.OnClick(b) end
function win() return EverlootFarmFrame end
function arrowShown() return EverlootFarmArrowFrame ~= nil and EverlootFarmArrowFrame:IsShown() end
function near(a, b) return math.abs(a - b) < 0.0001 end
function none() return #mapMarks() == 0 and #miniMarks() == 0 end
function status(pattern) printed = {}; SlashCmdList.EVERLOOT('status'); return said(pattern) end
-- A switch of the settings page: its box, and a press on it (`checked` is what a tick box shows after the press).
function box(key)
  for _, b in ipairs(Everloot.Options.Boxes()) do if b.row.key == key then return b end end
  error('no switch ' .. key)
end
function click(key, checked)
  local b = box(key)
  if checked ~= nil then b.checked = checked end
  b.scripts.OnClick(b)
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
EXTRA = ("modules/gather_zones.lua", "modules/farm_suggest.lua", "modules/farm.lua", "modules/farm_arrow.lua", "modules/farm_marks.lua",
         "modules/openworld.lua")


def world(saved: str = "nil", api: str = ""):
    return fresh(saved, API + api, extra=EXTRA)


def again(lua, away: int, api: str = ""):
    """Leaves the game and comes back `away` seconds later with the saved file, in a new Lua world."""
    lua.execute("fire('PLAYER_LOGOUT')")
    now = lua.eval("now") + away
    return world(lua.eval("dump(EverlootDB)"), f"now = {now}\n" + api)


# --- Where a mark stands on the minimap, and whether that is on it: two functions without a game call.
lua = world()
lua.execute(r"""
local M = Everloot.FarmMarks
C_Map, C_Minimap, C_CVar, Minimap, WorldMapFrame, GetPlayerFacing, IsInInstance, CreateFrame = nil, nil, nil, nil, nil, nil, nil, nil
local pi = math.pi
-- Whether a spot `north` and `west` yards from the player stands `x` right and `y` up from the minimap's middle.
local function stands(x, y, ...) local right, up = M.Offset(...); return near(right, x) and near(up, y) end
-- North is up: a spot to the north stands above the middle, one to the west left of it. 100 yards on 70 pixels.
assert(stands(0, 28, 40, 0, 100, 70) and stands(-28, 0, 0, 40, 100, 70) and stands(28, -28, -40, -40, 100, 70))
-- Zoomed out to 400 yards the same spot stands a quarter as far from the middle; on a wider minimap, farther.
assert(stands(0, 7, 40, 0, 400, 70) and stands(0, 56, 40, 0, 100, 140))
-- The minimap turns with the player: what lies ahead is up. Facing is counted counter-clockwise from north.
assert(stands(0, 28, 40, 0, 100, 70, 0), 'facing north is north up')
assert(stands(28, 0, 40, 0, 100, 70, pi / 2), 'facing west, north is to the right')
assert(stands(0, 28, 0, 40, 100, 70, pi / 2), 'and the west is ahead')
assert(stands(0, -28, 40, 0, 100, 70, pi) and stands(-28, 0, 40, 0, 100, 70, 3 * pi / 2))
assert(stands(0, 30 * math.sqrt(2) * 0.7, 30, 30, 100, 70, pi / 4), 'north-west of the player, who faces north-west')

-- Round, as the game draws it: within `reach` of the middle.
local inside = M.Inside
assert(inside(0, 0, 64) and inside(64, 0, 64) and inside(0, -64, 64) and not inside(64.1, 0, 64) and not inside(0, 64.1, 64))
assert(inside(45, 45, 64) and not inside(46, 46, 64) and not inside(-46, 46, 64) and inside(45, 45, 64, 'ROUND') and not inside(46, 46, 64, 'ROUND'))
-- A shape another addon reports: which of the four corners a mark can stand in, the others being cut round.
local corner = { TOPLEFT = { -60, 60 }, TOPRIGHT = { 60, 60 }, BOTTOMLEFT = { -60, -60 }, BOTTOMRIGHT = { 60, -60 } }
local function square(shape)
  local out = {}
  for name, place in pairs(corner) do if inside(place[1], place[2], 64, shape) then out[#out + 1] = name end end
  table.sort(out)
  return table.concat(out, ' ')
end
assert(square(nil) == '' and square('ROUND') == '' and square('SQUARE') == 'BOTTOMLEFT BOTTOMRIGHT TOPLEFT TOPRIGHT')
assert(square('CORNER-TOPLEFT') == 'BOTTOMLEFT BOTTOMRIGHT TOPRIGHT' and square('CORNER-TOPRIGHT') == 'BOTTOMLEFT BOTTOMRIGHT TOPLEFT')
assert(square('CORNER-BOTTOMLEFT') == 'BOTTOMRIGHT TOPLEFT TOPRIGHT' and square('CORNER-BOTTOMRIGHT') == 'BOTTOMLEFT TOPLEFT TOPRIGHT')
assert(square('SIDE-LEFT') == 'BOTTOMRIGHT TOPRIGHT' and square('SIDE-RIGHT') == 'BOTTOMLEFT TOPLEFT')
assert(square('SIDE-TOP') == 'BOTTOMLEFT BOTTOMRIGHT' and square('SIDE-BOTTOM') == 'TOPLEFT TOPRIGHT')
assert(square('TRICORNER-TOPLEFT') == 'BOTTOMRIGHT' and square('TRICORNER-TOPRIGHT') == 'BOTTOMLEFT')
assert(square('TRICORNER-BOTTOMLEFT') == 'TOPRIGHT' and square('TRICORNER-BOTTOMRIGHT') == 'TOPLEFT')
-- A name it does not know counts as round: a mark is left out before it is shown off the minimap.
for _, shape in ipairs({ 'HEXAGON', 'CORNER-MIDDLE', 'SIDE-TOPLEFT', 'TRICORNER-LEFT', 'square', 'CORNER-TOPLEFT-X', '' }) do
  assert(square(shape) == '', shape)
end
-- No shape reaches past the square of the minimap itself.
for _, shape in ipairs({ 'SQUARE', 'CORNER-TOPLEFT', 'SIDE-LEFT', 'TRICORNER-TOPLEFT' }) do
  assert(not inside(64.1, 10, 64, shape) and not inside(10, -64.1, 64, shape) and inside(64, 0, 64, shape) and inside(0, -64, 64, shape), shape)
end
""")

# --- The world map. Three spots, mined five minutes apart: A in the middle, B 200 yards north, C 300 east, and one in
# the cave, which has a map of its own.
SPOTS = r"""
at(500, 500); mine('Copper Vein'); now = now + 300
at(500, 300); mine('Tin Vein'); now = now + 300
at(800, 500); mine('Copper Vein'); now = now + 300
"""
CAVE = "mapId = 1500; at(100, 100); mine('Tin Vein'); now = now + 300; mapId = 1429\n"
lua = world()
lua.execute(SPOTS + CAVE)
lua.execute(r"""
local M, F, G = Everloot.FarmMarks, Everloot.Farm, Everloot.Gph
assert(M.TICK_SECONDS == 0.2 and M.LOOK_SECONDS == 1 and M.SIZES.small == 8 and M.SIZES.medium == 12 and M.SIZES.large == 16)
at(500, 540); openMap(1429); tick(2)
assert(#spots() == 4 and EverlootFarmMarksFrame == nil and EverlootFarmMapMarks == nil and EverlootFarmMinimapMarks == nil and textures == 0,
  'no session: no marks, and nothing is built')
assert(status('farmmarks: ready'))
-- Start: the spots that are on the map it shows, each at its place. The canvas is 1000 by 600, so 50%, 30% is 500, -180.
G.Start()
assert(places(mapMarks()) == '500,-180 500,-300 800,-300', places(mapMarks()))
local layer = EverlootFarmMapMarks
assert(layer.kind == 'Frame' and layer.parent == canvas and layer.over == canvas and rawget(layer, 'template') == nil, 'one plain frame over the canvas')
assert(EverlootFarmMinimapMarks.kind == 'Frame' and EverlootFarmMinimapMarks.parent == Minimap and EverlootFarmMinimapMarks.over == Minimap)
assert(EverlootFarmMarksFrame.parent == UIParent and rawget(EverlootFarmMarksFrame, 'template') == nil)
local let = 0
for _, call in ipairs(mouse) do
  if call.frame == layer or call.frame == EverlootFarmMinimapMarks then assert(call.on == false); let = let + 1 end
end
assert(let == 2, 'neither layer takes the mouse')
for _, mark in ipairs(mapMarks()) do
  assert(mark.kind == 'Texture' and mark.path == M.TEXTURE and mark.point[1] == 'CENTER' and mark.point[2] == layer and mark.point[3] == 'TOPLEFT')
  assert(mark.width == 12 and mark.height == 12 and mark.tint[1] == 1 and mark.tint[2] == 0.7 and mark.tint[3] == 0.2, 'ore, in the middle size')
end
assert(layer.alpha == 1 and textures == 4, 'three on the map and one on the minimap')
-- The game draws the map's own picture at levels far above the canvas, so the layer is lifted to where the game draws
-- its points of interest. That is asked by name, and set once; the canvas and the minimap's layer keep their level.
assert(layer.level == 2031 and levelSets == 1 and rawget(canvas, 'level') == nil and rawget(EverlootFarmMinimapMarks, 'level') == nil)
tick(1); assert(levelSets == 1 and levelReads > 3, 'looked up at every look, set only when it changed')
poiLevel = 2040; tick(0.3); assert(layer.level == 2040 and levelSets == 2, 'it follows a level that moved')
-- Without that level the layer stays where it is, and that is no failure of the marks.
poiLevel = 'high'; tick(0.3); assert(layer.level == 2040 and #mapMarks() == 3)
poiLevel = nil; tick(0.3); assert(layer.level == 2040 and #mapMarks() == 3)
poiLevel = 2050; SECRET[2050] = true; tick(0.3); assert(layer.level == 2040 and #mapMarks() == 3, 'a level that may not be read')
SECRET[2050] = nil
local manager = WorldMapFrame.GetPinFrameLevelsManager
for _, broken in ipairs({ function() error('no levels') end, function() return nil end, function() return {} end }) do
  WorldMapFrame.GetPinFrameLevelsManager = broken; tick(0.3)
  assert(layer.level == 2040 and levelSets == 2 and #mapMarks() == 3 and not status('farmmarks: error'))
end
WorldMapFrame.GetPinFrameLevelsManager = manager; poiLevel = 2031; tick(0.3); assert(layer.level == 2031 and levelSets == 3)
-- Zoomed in, the canvas is twice as large: the places are the canvas's own, and a mark is half as large on it, so it
-- keeps its size on the screen.
canvas.scale = 2; tick(0.3)
assert(places(mapMarks()) == '500,-180 500,-300 800,-300' and mapMarks()[1].width == 6 and mapMarks()[1].height == 6)
canvas.scale = 1; canvas.width, canvas.height = 2000, 1200; tick(0.3)
assert(places(mapMarks()) == '1000,-360 1000,-600 1600,-600' and mapMarks()[1].width == 12)
canvas.width, canvas.height = 1000, 600
-- Only the spots of the map it shows: the cave's on the cave's map, none on another zone's, none when the game names no map.
openMap(1500); tick(0.3); assert(places(mapMarks()) == '100,-60', places(mapMarks()))
openMap(1436); tick(0.3); assert(#mapMarks() == 0)
openMap(nil); tick(0.3); assert(#mapMarks() == 0)
openMap(1429); tick(0.3); assert(#mapMarks() == 3)
assert(textures == 4, 'the marks there are are used again')
-- A canvas without a size or a zoom: no mark, and none guessed.
for _, field in ipairs({ 'width', 'height', 'scale' }) do
  local real = canvas[field]
  canvas[field] = 0; tick(0.3); assert(#mapMarks() == 0, field)
  canvas[field] = real; tick(0.3); assert(#mapMarks() == 3, field)
end
-- The map closed: its marks are taken off, so that it does not open on another zone with the marks of this one.
closeMap(); tick(0.3)
for _, mark in ipairs(layer.marks) do assert(not mark:IsShown()) end
openMap(1436); assert(#mapMarks() == 0, 'at once, before the next look')
openMap(1429); tick(0.3); assert(#mapMarks() == 3)
-- A game call that fails is no failure of the marks: that map shows none, and the other goes on.
local id = WorldMapFrame.GetMapID
WorldMapFrame.GetMapID = function() error('no map') end; tick(0.3)
assert(#mapMarks() == 0 and #miniMarks() == 1 and not status('farmmarks: error'))
WorldMapFrame.GetMapID = id; tick(0.3); assert(#mapMarks() == 3)
-- When the player enters the world again it looks at once.
EverlootFarmMarksFrame:Hide(); fire('PLAYER_ENTERING_WORLD'); assert(marksRunning() and #mapMarks() == 3)
-- Stop: no marks and nothing runs.
G.Stop(); assert(not marksRunning() and none() and not layer:IsShown() and not EverlootFarmMinimapMarks:IsShown())
""")

# --- The minimap: 140 wide and showing 100 yards, so a yard is 0.7. It follows the zoom, the player and the turning.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local M, G = Everloot.FarmMarks, Everloot.Gph
at(500, 540); openMap(1429); G.Start()
local layer = EverlootFarmMinimapMarks
assert(places(miniMarks()) == '0,28', 'A lies 40 yards north: ' .. places(miniMarks()))
local mark = miniMarks()[1]
assert(mark.path == M.TEXTURE and mark.point[1] == 'CENTER' and mark.point[2] == layer and mark.point[3] == 'CENTER' and mark.width == 12 and layer.alpha == 1)
-- Zoomed out to 400 yards, B and C are on it too.
viewRadius = 400; tick(0.3); assert(places(miniMarks()) == '0,42 0,7 53,7', places(miniMarks()))
viewRadius = 100; tick(0.3); assert(places(miniMarks()) == '0,28')
-- The player walks 20 yards east: the mark moves left.
at(520, 540); tick(0.3); assert(places(miniMarks()) == '-14,28', places(miniMarks()))
at(500, 540)
-- The minimap turns with the player: what lies ahead is up.
rotate = true; facing = math.pi / 2; tick(0.3); assert(places(miniMarks()) == '28,0', 'facing west, north is to the right: ' .. places(miniMarks()))
facing = math.pi; tick(0.3); assert(places(miniMarks()) == '0,-28', places(miniMarks()))
facing = 0; tick(0.3); assert(places(miniMarks()) == '0,28')
-- It turns and the game gives no facing: no minimap marks, and none guessed. The world map needs no facing.
GetPlayerFacing = function() return nil end; tick(0.3)
assert(#miniMarks() == 0 and #mapMarks() == 3 and marksRunning())
GetPlayerFacing = function() return 1.25 end; SECRET[1.25] = true; tick(0.3); assert(#miniMarks() == 0, 'a facing that may not be read')
SECRET[1.25] = nil; tick(0.3); assert(#miniMarks() == 1)
GetPlayerFacing = nil; tick(0.3); assert(#miniMarks() == 0)
-- North up, the facing is not needed.
rotate = false; tick(0.3); assert(places(miniMarks()) == '0,28')
-- Whether it turns cannot be read: none, since either answer would be a guess.
rotate = nil; tick(0.3); assert(#miniMarks() == 0)
rotate = false; GetPlayerFacing = function() return facing end; tick(0.3); assert(#miniMarks() == 1)
-- How far the minimap shows, or how wide it is, cannot be read: none. None of it is an error of the marks.
for _, bad in ipairs({ 'nil', '0', '"far"' }) do
  viewRadius = loadstring('return ' .. bad)(); tick(0.3); assert(#miniMarks() == 0 and #mapMarks() == 3, bad)
end
viewRadius = 100
local radius = C_Minimap.GetViewRadius
C_Minimap.GetViewRadius = function() error('no radius') end; tick(0.3); assert(#miniMarks() == 0 and #mapMarks() == 3)
C_Minimap.GetViewRadius = radius
local minimap, cvar = C_Minimap, C_CVar
C_Minimap = nil; tick(0.3); assert(#miniMarks() == 0)
C_Minimap = minimap; C_CVar = nil; tick(0.3); assert(#miniMarks() == 0)
C_CVar = cvar; Minimap.width = 0; tick(0.3); assert(#miniMarks() == 0)
Minimap.width = 140; tick(0.3); assert(#miniMarks() == 1 and not status('farmmarks: error'))
-- Without a world position a place on the minimap would be a guess: none. The world map uses the zone map's own places.
worldPos = false; tick(0.3); assert(#miniMarks() == 0 and #mapMarks() == 3)
worldPos = true; tick(0.3); assert(#miniMarks() == 1)
-- The game counts the player on another continent than the spots: their yards are not compared.
local pos = C_Map.GetWorldPosFromMapPos
C_Map.GetWorldPosFromMapPos = function(...) local _, world = pos(...); return 1, world end
tick(0.3); assert(#miniMarks() == 0 and #mapMarks() == 3 and not status('farmmarks: error'))
C_Map.GetWorldPosFromMapPos = pos; tick(0.3); assert(#miniMarks() == 1)

-- The edge. A mark is 12 wide, so its middle may be 64 from the minimap's: 91 yards. Past that it is left out, not
-- moved onto the edge.
at(500, 590); tick(0.3); assert(places(miniMarks()) == '0,63', places(miniMarks()))
at(500, 592); tick(0.3); assert(#miniMarks() == 0, '92 yards away')
-- 70 yards north and 70 west: inside the square of the minimap, outside its circle.
at(570, 570); tick(0.3); assert(#miniMarks() == 0, 'outside the round minimap')
-- Another addon reports the shape. Square: the mark shows in the corner.
GetMinimapShape = function() return shape end
shape = 'SQUARE'; tick(0.3); assert(places(miniMarks()) == '-49,49', places(miniMarks()))
-- The top left corner cut round, by three names for it: left out. Square there, by three others: shown.
for _, name in ipairs({ 'ROUND', 'CORNER-TOPLEFT', 'SIDE-LEFT', 'SIDE-TOP', 'TRICORNER-TOPLEFT', 'TRICORNER-TOPRIGHT', 'TRICORNER-BOTTOMLEFT' }) do
  shape = name; tick(0.3); assert(#miniMarks() == 0, name)
end
for _, name in ipairs({ 'CORNER-TOPRIGHT', 'CORNER-BOTTOMLEFT', 'CORNER-BOTTOMRIGHT', 'SIDE-RIGHT', 'SIDE-BOTTOM', 'TRICORNER-BOTTOMRIGHT' }) do
  shape = name; tick(0.3); assert(places(miniMarks()) == '-49,49', name)
end
-- A shape that is no name, or a call that fails: round, as the game draws it.
shape = 5; tick(0.3); assert(#miniMarks() == 0)
GetMinimapShape = function() error('broken') end; tick(0.3); assert(#miniMarks() == 0 and not status('farmmarks: error'))
GetMinimapShape = 'SQUARE'; tick(0.3); assert(#miniMarks() == 0)
GetMinimapShape = nil
-- The larger mark reaches the edge sooner: 62 from the middle, 88 yards.
at(500, 590); tick(0.3); assert(#miniMarks() == 1)
click('farmMarkSize'); assert(#miniMarks() == 0 and Everloot.Farm.Mark('size') == 'large', '90 yards with a mark 16 wide')
at(500, 588); tick(0.3); assert(places(miniMarks()) == '0,62' and miniMarks()[1].width == 16, places(miniMarks()))
-- A hidden minimap shows none, and takes them off.
Minimap.shown = false; tick(0.3); assert(#miniMarks() == 0)
for _, m in ipairs(layer.marks) do assert(not m:IsShown()) end
Minimap.shown = true; tick(0.3); assert(#miniMarks() == 1)
""")

# --- Which spots: the picked farm's, of its kind; with none picked the zone the player is in; never a group switched
# off, and never another realm's. The same ones the arrow may use.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local F, G = Everloot.Farm, Everloot.Gph
at(200, 800); mine('Peacebloom', 'herb'); now = now + 300
mapId = 1436; at(500, 500); mine('Tin Vein'); now = now + 300
mapId = 1429; at(200, 840); openMap(1429); G.Start()
-- None picked: this zone's spots, ore and herbs alike, each kind in its colour. Westfall's are not used from here.
assert(places(mapMarks()) == '200,-480 500,-180 500,-300 800,-300', places(mapMarks()))
local ore, herb = 0, 0
for _, mark in ipairs(mapMarks()) do
  if mark.point[4] == 200 then herb = herb + 1; assert(mark.tint[1] == 0.35 and mark.tint[2] == 0.85 and mark.tint[3] == 0.4)
  else ore = ore + 1; assert(mark.tint[1] == 1 and mark.tint[2] == 0.7 and mark.tint[3] == 0.2) end
end
assert(ore == 3 and herb == 1 and places(miniMarks()) == '0,28' and miniMarks()[1].tint[2] == 0.85, 'the herb, 40 yards north')
openMap(1436); tick(0.3); assert(#mapMarks() == 0, 'the other zone is not marked from here')
openMap(1429)
-- A farm picked for herbs: only the herb spots there. For mining: only the ore.
F.Pick(1429, 'Elwynn Forest', 'herb'); tick(0.3)
assert(places(mapMarks()) == '200,-480' and places(miniMarks()) == '0,28')
F.Pick(1429, 'Elwynn Forest', 'ore'); tick(0.3)
assert(places(mapMarks()) == '500,-180 500,-300 800,-300' and #miniMarks() == 0, 'the herb beside the player is not of this farm')
-- In a cave of the picked zone the farm's spots still count.
mapId = 1500; tick(0.3); assert(#mapMarks() == 3)
mapId = 1429
-- Another zone picked: outside the farm there are no marks, as there is no arrow, on this zone's map or on that one's.
F.Pick(1436, 'Westfall', 'ore'); tick(0.3); assert(none())
openMap(1436); tick(0.3); assert(none() and marksRunning())
mapId = 1436; at(300, 500); tick(0.3)
assert(places(mapMarks()) == '500,-300' and #miniMarks() == 0, 'in Westfall: its spot on its map, 200 yards off')
openMap(1429); tick(0.3); assert(#mapMarks() == 0)
-- A picked farm without a spot of that kind: none.
F.Pick(1436, 'Westfall', 'herb'); openMap(1436); tick(0.3); assert(none())
assert(G.Current().runningSince and #EverlootDB.gph.sessions == 0, 'picking never touched the session')
F.ClearPick(); mapId = 1429; at(500, 540); openMap(1429); tick(0.3)
assert(#mapMarks() == 4 and places(miniMarks()) == '0,28')
-- A group switched off leaves the map and the minimap (AC-7).
F.SetGroup(spots()[1].group, false); tick(0.3)
assert(places(mapMarks()) == '200,-480 500,-180 800,-300' and #miniMarks() == 0, places(mapMarks()))
for _, spot in ipairs(spots()) do F.SetGroup(spot.group, false) end
tick(0.3); assert(none())
for _, spot in ipairs(spots()) do F.SetGroup(spot.group, true) end
tick(0.3); assert(#mapMarks() == 4 and #miniMarks() == 1)
-- Another realm's spots are not this one's.
guid = 'Player-5252-0000000A'; tick(0.3); assert(none() and marksRunning())
""")

# --- When they hide: in a dungeon or raid, without a position, paused, with the helper off and with their own switch
# off. Each comes back by itself. The four settings are on the Helpers page and apply at once.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local M, F, G, O = Everloot.FarmMarks, Everloot.Farm, Everloot.Gph, Everloot.Options
local function both() return #mapMarks() == 3 and #miniMarks() == 1 end
at(500, 540); openMap(1429); G.Start(); assert(both())
instance = true; tick(0.3); assert(none() and marksRunning(), 'a dungeon or raid')
instance = false; tick(0.3); assert(both())
px = nil; tick(0.3); assert(none() and marksRunning(), 'no position')
at(500, 540); tick(0.3); assert(both())
-- Paused: no marks, and nothing runs or reads. Start brings them back.
gph('pause'); assert(none() and not marksRunning())
reads, radiusReads, mapReads = 0, 0, 0; tick(5); assert(reads == 0 and radiusReads == 0 and mapReads == 0, 'a paused session reads nothing')
gph('farm'); press(win().main); assert(both() and marksRunning())
-- The helper off: none, and nothing runs. On again at once.
local farm
for _, row in ipairs(O.ROWS) do if row.key == 'farm' then farm = row end end
O.Set(farm, false); assert(none() and not marksRunning())
reads, radiusReads, mapReads = 0, 0, 0; tick(5); assert(reads == 0 and radiusReads == 0 and mapReads == 0)
O.Set(farm, true); assert(both() and marksRunning(), 'on again at once')

-- The four settings: on the Helpers page below the farm helper, the first of each list being what a new install has.
local keys = {}
for _, row in ipairs(O.ROWS) do if row.group == 'helpers' then keys[#keys + 1] = row.key end end
assert(table.concat(keys, ' '):find('farm farmMarksMap farmMarksMinimap farmMarkSize farmMarkOpacity', 1, true), table.concat(keys, ' '))
for key, name in pairs({ farmMarksMap = 'map', farmMarksMinimap = 'minimap', farmMarkSize = 'size', farmMarkOpacity = 'opacity' }) do
  local row = box(key).row
  assert(row.mark == name and row.live and not row.command and not row.field, key)
  if row.choices then assert(table.concat(row.choices, ' ') == table.concat(F.MARK_SETTINGS[name], ' '), key .. ' offers what farm.lua keeps') end
end
O.Refresh()
assert(EverlootDB.farm.marks == nil and F.Mark('map') == true and F.Mark('minimap') == true and F.Mark('size') == 'medium' and F.Mark('opacity') == '100%')
assert(box('farmMarksMap').checked and box('farmMarksMinimap').checked and box('farmMarkSize').text == 'Medium' and box('farmMarkOpacity').text == '100%')
-- Each of the two off by itself, at once; both off: nothing runs.
click('farmMarksMap', false)
assert(#mapMarks() == 0 and #miniMarks() == 1 and marksRunning() and EverlootDB.farm.marks.map == false and not box('farmMarksMap').checked)
reads, radiusReads, mapReads = 0, 0, 0; tick(5); assert(mapReads == 0 and radiusReads > 0, 'the map is not read while its marks are off')
click('farmMarksMinimap', false)
assert(none() and not marksRunning() and EverlootDB.farm.marks.minimap == false, 'both off: nothing runs')
reads, radiusReads, mapReads = 0, 0, 0; tick(5); assert(radiusReads == 0 and mapReads == 0 and reads > 0, 'only the arrow reads on')
click('farmMarksMap', true); assert(#mapMarks() == 3 and #miniMarks() == 0 and marksRunning())
reads, radiusReads, mapReads = 0, 0, 0; tick(5); assert(radiusReads == 0 and mapReads > 0, 'nor the minimap while its are')
click('farmMarksMinimap', true); assert(both() and box('farmMarksMinimap').checked)
assert(G.Current().runningSince and EverlootFarmArrowFrame:IsShown(), 'the session and the arrow were not touched')
-- One size and one opacity for both, applied at once.
local function look(size, alpha)
  for _, mark in ipairs(mapMarks()) do assert(mark.width == size and mark.height == size, 'map ' .. mark.width) end
  for _, mark in ipairs(miniMarks()) do assert(mark.width == size and mark.height == size, 'minimap ' .. mark.width) end
  assert(EverlootFarmMapMarks.alpha == alpha and EverlootFarmMinimapMarks.alpha == alpha and both(), tostring(EverlootFarmMapMarks.alpha))
end
look(12, 1)
click('farmMarkSize'); assert(box('farmMarkSize').text == 'Large' and EverlootDB.farm.marks.size == 'large'); look(16, 1)
click('farmMarkOpacity'); assert(box('farmMarkOpacity').text == '75%' and EverlootDB.farm.marks.opacity == '75%'); look(16, 0.75)
click('farmMarkOpacity'); assert(box('farmMarkOpacity').text == '50%'); look(16, 0.5)
click('farmMarkSize'); assert(box('farmMarkSize').text == 'Small'); look(8, 0.5)
assert(not O.changed, 'they apply at once, without a reload')
click('farmMarksMinimap', false)
""")
# Kept after a reload, and the session's marks are back with them.
lua = again(lua, 60)
lua.execute(r"""
local F = Everloot.Farm
assert(F.Mark('size') == 'small' and F.Mark('opacity') == '50%' and F.Mark('map') == true and F.Mark('minimap') == false)
Everloot.Options.Refresh()
assert(box('farmMarkSize').text == 'Small' and box('farmMarkOpacity').text == '50%' and box('farmMarksMap').checked and not box('farmMarksMinimap').checked)
assert(Everloot.Gph.Current().runningSince and marksRunning())
at(500, 540); openMap(1429); tick(0.3)
assert(#mapMarks() == 3 and mapMarks()[1].width == 8 and EverlootFarmMapMarks.alpha == 0.5 and EverlootFarmMinimapMarks == nil, 'no layer is made for marks that are off')
-- The lists go round: small to medium, 50% to 100%.
click('farmMarkSize'); click('farmMarkOpacity')
assert(F.Mark('size') == 'medium' and F.Mark('opacity') == '100%' and mapMarks()[1].width == 12 and EverlootFarmMapMarks.alpha == 1)
-- Only a value of its list is kept, and a saved one this version cannot read counts as the first.
local before = dump(EverlootDB.farm.marks)
F.SetMark('size', 'huge'); F.SetMark('opacity', 0.5); F.SetMark('map', 'yes'); F.SetMark('colour', 'red'); F.SetMark('minimap', nil)
assert(dump(EverlootDB.farm.marks) == before)
EverlootDB.farm.marks = { size = 'huge', opacity = 3, map = 'yes', minimap = 0 }
assert(F.Mark('size') == 'medium' and F.Mark('opacity') == '100%' and F.Mark('map') == true and F.Mark('minimap') == true)
EverlootDB.farm.marks = 'all'
assert(F.Mark('size') == 'medium' and F.Mark('map') == true)
F.SetMark('size', 'large'); assert(EverlootDB.farm.marks.size == 'large' and F.Mark('size') == 'large')
""")
# The helper switched off before the game loads: the marks' module does not start.
lua = world("{ toggles = { farm = false } }")
lua.execute(r"""
at(500, 500); openMap(1429); Everloot.Gph.Start(); fire('PLAYER_ENTERING_WORLD')
assert(EverlootFarmMarksFrame == nil and EverlootFarmMapMarks == nil and status('farmmarks: off by toggle'))
""")
# A session that waits after a long break is not running: no marks until the player continues it.
lua = world()
lua.execute(SPOTS)
lua.execute("at(500, 540); openMap(1429); Everloot.Gph.Start(); assert(#mapMarks() == 3 and #miniMarks() == 1)")
lua = again(lua, 7200)
lua.execute(r"""
at(500, 540); openMap(1429); tick(2)
assert(Everloot.Gph.Current().waiting == true and none() and not marksRunning())
gph('farm'); press(win().main); assert(#mapMarks() == 3 and #miniMarks() == 1 and marksRunning())
""")
# A session open on another character is not this one's.
lua = again(lua, 60, "guid = 'Player-4242-0000000B'; UnitName = function() return 'Secondchar' end\n")
lua.execute("at(500, 540); openMap(1429); tick(2); assert(none() and not marksRunning())")

# --- Combat. Nothing is made in it: no layer and no texture. The marks there are are used again, and the rest come at
# the next look after it. (MAP_WORLD fails the test when a mark is made in combat.)
lua = world()
lua.execute(SPOTS + CAVE)
lua.execute(r"""
at(500, 540); openMap(1429)
combat = true; Everloot.Gph.Start(); tick(2)
assert(EverlootFarmMapMarks == nil and EverlootFarmMinimapMarks == nil and textures == 0 and marksRunning(), 'no layer is made in combat')
combat = false; tick(0.3)
assert(#mapMarks() == 3 and #miniMarks() == 1 and textures == 4, 'made at the next look after it')
-- In combat again, with three marks on the map and one on the minimap. Fewer are needed: used again.
combat = true; openMap(1500); tick(0.3)
assert(places(mapMarks()) == '100,-60' and textures == 4)
-- More are needed than there are: the ones there are show, and no new one is made.
openMap(1429); viewRadius = 400; tick(0.3)
assert(#mapMarks() == 3 and #miniMarks() == 1 and textures == 4, 'three spots are on the minimap now, and one mark')
tick(3); assert(#miniMarks() == 1 and textures == 4 and not status('farmmarks: error'))
combat = false; tick(0.3)
assert(places(miniMarks()) == '0,42 0,7 53,7' and textures == 6, 'the missing ones come when combat ends')
-- Whether the player is in combat cannot be read: not in combat, as the rest of the addon takes it.
InCombatLockdown = nil; canvas.width = 1000; Everloot.Farm.Gathered('ore', 'Tin Vein', 1732, { 2770 }); tick(0.3)
assert(#mapMarks() == 4 and textures == 8)
""")

# --- How often it reads the game: five times a second while a session runs, one position for both layers. A layer
# that is off the screen, as the world map is while it is closed, reads nothing. No session: nothing at all.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local F, G = Everloot.Farm, Everloot.Gph
EverlootDB.farm.arrowOff = true  -- the arrow reads the position too; without it the counts are the marks' own
local routes, real = 0, F.Route
F.Route = function(...) routes = routes + 1; return real(...) end
local function count(seconds) reads, radiusReads, mapReads, routes, levelReads = 0, 0, 0, 0, 0; tick(seconds) end
local function five(n) return n >= 45 and n <= 55 end
at(500, 540)
count(10); assert(reads == 0 and radiusReads == 0 and mapReads == 0 and levelReads == 0 and not marksRunning(), 'no session: nothing is read')
G.Start()
count(10)
assert(five(reads) and five(radiusReads) and five(routes) and mapReads == 0 and levelReads == 0, 'the minimap, with the world map closed: ' .. reads .. ' ' .. radiusReads .. ' ' .. routes)
openMap(1429); count(10)
assert(five(reads) and five(radiusReads) and five(routes) and five(mapReads) and five(levelReads), 'both: ' .. reads .. ' ' .. radiusReads .. ' ' .. mapReads)
-- Only the world map's marks are on, and the map is closed: the driver runs and reads nothing.
closeMap(); F.SetMark('minimap', false); Everloot.FarmMarks.Check()
count(10); assert(marksRunning() and reads == 0 and radiusReads == 0 and mapReads == 0 and routes == 0 and levelReads == 0, reads .. ' ' .. radiusReads)
openMap(1429); count(10); assert(five(reads) and five(mapReads) and radiusReads == 0)
-- A hidden minimap is not read either.
closeMap(); F.SetMark('minimap', true); F.SetMark('map', false); Minimap.shown = false; Everloot.FarmMarks.Check()
count(10); assert(marksRunning() and reads == 0 and radiusReads == 0 and mapReads == 0 and routes == 0)
Minimap.shown = true; count(10); assert(five(reads) and five(radiusReads) and mapReads == 0)
-- An instance: the position is not asked for.
instance = true; count(10); assert(reads == 0 and routes == 0)
instance = false
G.Stop(); count(10); assert(reads == 0 and radiusReads == 0 and mapReads == 0 and routes == 0 and not marksRunning())
""")
# The marks save nothing: the spots are as they were, and the file has no table of theirs.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local before = dump(EverlootDB.farm)
local keys = {}
for k in pairs(EverlootDB) do keys[k] = true end
at(505, 500); openMap(1429); Everloot.Gph.Start(); tick(30); at(500, 305); viewRadius = 400; tick(30); closeMap(); tick(5)
assert(#miniMarks() == 3 and dump(EverlootDB.farm) == before, 'the marks changed the saved spots')
for k in pairs(EverlootDB) do assert(keys[k] or k == 'gph', 'the marks saved ' .. tostring(k)) end
""")

# --- A failing layer hides both, says so in /everloot status, looks again once a second, and leaves the arrow, the
# session and the recording alone. When a look works again the marks are back by themselves.
lua = world()
lua.execute(SPOTS)
lua.execute(r"""
local M, F, G = Everloot.FarmMarks, Everloot.Farm, Everloot.Gph
local function both() return #mapMarks() == 3 and #miniMarks() == 1 end
at(500, 540); openMap(1429); G.Start(); tick(1.2); assert(both() and arrowShown() and status('farmmarks: ready'))
local real, tries = M.Offset, 0
M.Offset = function() tries = tries + 1; error('broken') end
tick(0.3)
assert(none() and marksRunning() and not EverlootFarmMapMarks:IsShown() and not EverlootFarmMinimapMarks:IsShown(), 'both hide and it goes on looking')
tries = 0; tick(10); assert(tries >= 9 and tries <= 11, 'once a second, not five times: ' .. tries)
assert(status('farmmarks: error: .*broken') and not said('farmmarks: ready'))
-- The arrow goes on meanwhile.
assert(arrowShown() and EverlootFarmArrowFrame.name.text == 'Copper Vein' and EverlootFarmArrowFrame.where.text == '40 yd' and said('farmarrow: ready'))
at(500, 560); tick(1.2); assert(arrowShown() and EverlootFarmArrowFrame.where.text == '60 yd', 'it still follows the player')
M.Offset = real; tick(1.2)
assert(both() and status('farmmarks: ready') and not said('farmmarks: error'), 'back by themselves, and the status says so')
-- The world map's layer failing hides the minimap's too, and the other way round.
local route = F.Route
canvas.GetScale = function() error('broken') end; tick(0.3); assert(none() and status('farmmarks: error'))
canvas.GetScale = nil; tick(1.2); assert(both())
-- The session and the recording go on while the marks fail.
M.Offset = function() error('broken') end; tick(0.3); assert(none())
gph('farm'); assert(win():IsShown() and win().session.text:find('Running', 1, true))
fire('CHAT_MSG_MONEY', 'You loot 5 Silver'); press(win().main)
assert(EverlootDB.gph.sessions[1].total == 500, 'the session is saved as ever')
M.Offset = real; press(win().main); assert(both() and status('farmmarks: ready'), 'the next start tries again')
-- The farm helper's own list failing fails both the arrow and the marks, and both come back.
F.Route = function() error('broken') end; tick(1.2); assert(none() and not arrowShown() and marksRunning())
F.Route = route; tick(1.2); assert(both() and arrowShown())
-- Without the arrow's file the marks work the same.
Everloot.FarmArrow = nil; G.Stop(); G.Start(); assert(both())
""")
# What the addon records for upload is the same with the marks showing, switched off, failing or missing (AC-20).
PLAY = r"""
openMap(1429)
Everloot.Gph.Start()
for i = 1, 6 do
  now = now + 200; at(i * 90, 100)
  fire('UNIT_SPELLCAST_SENT', 'player', 'Copper Vein', 'Cast-' .. i, 2575)
  slots = { { link = 'item:2770', guid = 'GameObject-0-1-2-3-1731-' .. string.format('%010d', i) } }
  fire('LOOT_OPENED'); fire('LOOT_CLOSED')
  tick(2)
end
drawn = #mapMarks()
failing = status('farmmarks: error')
Everloot.Gph.Stop()
result = dump(EverlootDB.records)
"""
results = {}
for name, before in {
    "on": "",
    "marks off": "EverlootDB.farm = { marks = { map = false, minimap = false } }",
    "raises": "Everloot.FarmMarks.Offset = function() error('broken') end",
    "missing": "Everloot.FarmMarks = nil",
}.items():
    lua = world(api="math.random = function(low) return low end  -- the same install and event ids in each world\n")
    lua.execute(before)
    lua.execute(PLAY)
    results[name] = lua.eval("result")
    assert lua.eval("#EverlootDB.records.loot") == 6 and lua.eval("#spots()") == 6, name
    assert lua.eval("drawn") == (6 if name == "on" else 0), (name, lua.eval("drawn"))
    assert lua.eval("failing") is (name == "raises"), name
    assert lua.eval("EverlootFarmMarksFrame ~= nil") is (name in ("on", "raises")), name
assert len(set(results.values())) == 1, [n for n, r in results.items() if r != results["on"]]

print("farm helper marks contract ok")
