"""Run with: uv run --with lupa --with jsonschema python addon/tests/farm_contract.py

The farm helper (farm.lua): the window shows the gold per hour session that /everloot gph shows and starts or stops
it with one button; ore and herb spots come only from the player's own gathering, are grouped by distance, keep a
time since the last visit across a reload, and can be switched off by group. It works from its own saved table, not
the records: the recorded rows are the same with the helper on, off or failing. It makes no game call that is not
on the list below.
"""
import re

from protocol_schema import check_all
from window_world import fresh, root

# --- Every game call farm.lua may make. It shows things: a new name here needs a reason, and nothing that moves,
# targets, casts, uses, gathers, sends or shares belongs on it.
GAME_NAMES = {
    "C_Map.GetBestMapForUnit", "C_Map.GetPlayerMapPosition", "C_Map.GetWorldPosFromMapPos", "C_Map.GetMapInfo", "C_Map",
    "CreateFrame", "UIParent", "UISpecialFrames", "EverlootDB", "EverlootDB.farm", "EverlootDB.gph", "EverlootDB.gph.sessions", "Everloot",
}
LUA_NAMES = {"print", "type", "pcall", "ipairs", "pairs", "tostring", "time", "math", "string", "table"}
ADDON_NAMES = {
    "E.Farm", "E.Gph", "E.Window", "E.Readable", "E.RealmIdentity", "E.CharacterKey", "E.Coins", "E.gphHooked", "E.Gph.Current", "E.Gph.Start", "E.Gph.Stop",
    "E.FarmSuggest", "E.AfterPriceCheck", "E.FarmArrow",
}
ADDON_METHODS = {"E:IsEnabled", "E:SetNote", "E:RegisterModule"}
WIDGET_METHODS = {
    "Hide", "Show", "IsShown", "SetShown", "SetText", "SetSize", "SetPoint", "SetWidth", "SetHeight", "SetJustifyH", "SetJustifyV",
    "SetWordWrap", "SetScript", "CreateFontString", "SetMovable", "EnableMouse", "EnableMouseWheel", "SetClampedToScreen",
    "RegisterForDrag", "StartMoving", "StopMovingOrSizing", "SetBackdrop", "SetBackdropColor",
    # The window lies on the Everloot window's layer and comes up above it when its button opens it.
    "SetFrameStrata", "Raise",
}
# What may be indexed with brackets: the file's own tables. A game table never is, since the name would be hidden.
INDEXED = {
    "db.spots", "db.groups", "KIND_NAME", "KIND_WORK", "close", "byId", "list", "group.spots", "notes", "lines", "sessions", "rows", "f.rows",
    "U.COLORS", "UISpecialFrames", "spot.items", "out", "maps", "zones", "here", "made", "inside", "spots",
    # The settings of the marks (farm_marks.lua): the lists a value may come from, and the saved ones.
    "F.MARK_SETTINGS", "choices", "marks", "db.marks",
    # The farm each character picked, by its key.
    "picks", "db.picks",
}
CONSTANTS = {"KIND_NAME", "KIND_WORK", "WIDTH", "HEIGHT", "ROW_HEIGHT", "E", "F", "G", "S", "U", "A"}
# Widget methods an older client may lack: named without a call only to test that they are there.
TESTED = {"f.SetBackdrop", "f.EnableMouseWheel", "row.label.SetWordWrap"}
# Tables whose members the lists above name. Alone they may only be tested, so no other name can stand for one.
TABLES = {
    "C_Map": r" and C_Map\.| and read\(C_Map\.", "G": r" or not E\.gphHooked", "U": r" and U\.",
    "E.Gph": r"\n", "E.Window": r"\n", "E.FarmSuggest": r"\n", "E.FarmArrow": r"\n", "A": r" and A\.| then A\.| ~= nil", "S": r" and type\(items\)| then return \{", "E": r":", "Everloot": r"\n",
}


def scan(source: str) -> None:
    """Fails on a call or read of the game in `source` that is not on the lists above, also when it is only named.

    It reads text, so it catches a slip in a later change, not code written to hide from it."""
    code = re.sub(r'"(?:\\.|[^"\\\n])*"', '""', source)
    code = re.sub(r"--[^\n]*", "", code)
    assert "'" not in code and "[[" not in code and "[=" not in code, "the scan reads double-quoted strings only"
    for escape in ["_G", "getfenv", "setfenv", "loadstring", "RunScript", "getglobal", "Secure", "hooksecurefunc", "rawget", "getmetatable"]:
        assert escape not in source, f"farm.lua uses {escape}, which the scan cannot follow"
    # Members are read as "table.member", with no space and not off a bracket (the saved groups and spots aside).
    joined = re.sub(r"\s*\.{2,3}\s*", ",", code)
    spaced = re.search(r"[\w)\]]\s+[.:]\s*\w|[\w)\]][.:]\s+\w|[)\]]\.(?!last\b|off\b)\w", joined)
    assert not spaced, f"farm.lua reads a member in a way the scan cannot follow: {spaced and spaced.group()!r}"
    indexed = set(re.findall(r"([\w.]+|[)\]\"])\s*\[", code))
    assert indexed <= INDEXED, f"farm.lua indexes {indexed - INDEXED}"
    assert not re.search(r'\[\s*"', code), "farm.lua names a member in brackets"
    for table, after in TABLES.items():
        for use in re.finditer(rf"(?<![\w.]){re.escape(table)}(?![\w.])", code):
            defines = re.search(r"local $", code[:use.start()]) and code[use.end():].startswith(" = ")
            assert defines or re.match(after, code[use.end():]), f"farm.lua uses {table} itself: {code[use.start() - 30:use.end() + 30]!r}"
    chains = set(re.findall(r"(?<![\w.:])([A-Z]\w*(?:\.\w+)*)", code))
    used = {c for c in chains if c not in CONSTANTS and c.split(".")[0] not in ("F", "G", "S", "U", "A")}
    assert used - GAME_NAMES - ADDON_NAMES == set(), used - GAME_NAMES - ADDON_NAMES
    assert {c for c in chains if c.startswith("G.")} <= {"G.OtherOwner", "G.Current", "G.Summary", "G.AtItemLimit", "G.SavedAs", "G.CheckingText", "G.StateText", "G.ZoneRates"}
    # The arrow (farm_arrow.lua): its line for the window, and a word when the helper's own Arrow button is pressed.
    assert {c for c in chains if c.startswith("A.")} <= {"A.Line", "A.Check"}
    assert {c for c in chains if c.startswith("S.")} <= {"S.Lists", "S.View", "S.Rows", "S.Notes"}
    assert {c for c in chains if c.startswith("U.")} <= {"U.Text", "U.COLORS", "U.Backdrop"}
    for owner, method in re.findall(r"([\w.]*|[)\]]):(\w+)", code):
        allowed = f"{owner}:{method}" in ADDON_METHODS if owner == "E" else method in WIDGET_METHODS | {"sub", "gsub"}
        assert allowed, f"farm.lua calls {owner}:{method}, which is not on its list"
    # A widget method can also be handed on without a call, as in read(f.GetAlpha, f). The game's names start with a
    # capital and the file's own fields do not, so a capital after a dot is allowed only as a listed test.
    for use in re.finditer(r"(?<![\w.:])[a-z]\w*(?:\.\w+)+", code):
        if re.search(r"\.[^a-z]", use.group()):
            tested = use.group() in TESTED and code[use.end():].startswith(" then")
            assert tested, f"farm.lua names {use.group()} other than to test for it"
    # The file's own table holds what the file defines on it, and nothing is reached through those.
    defined = set(re.findall(r"(?m)^(?:function )?(F\.\w+)(?=\(| = )", code))
    assert {c for c in chains if c.startswith("F.")} <= defined, {c for c in chains if c.startswith("F.")} - defined
    # A call through a lower-case table is Lua's own library.
    dotted = set(re.findall(r"(?<![\w.:])([a-z]\w*)(?:\.\w+)+\s*[({\"]", code))
    assert dotted <= {"math", "string", "table"}, dotted
    # A bare lower-case call is Lua's own or one of the file's own functions.
    own = set(re.findall(r"local function (\w+)", code)) | {"fn", "function"}
    keywords = {"if", "and", "or", "not", "return", "while", "until", "elseif", "in"}
    bare = set(re.findall(r"(?<![\w.:])([a-z]\w*)\s*\(", code)) - own - keywords
    assert bare <= LUA_NAMES, bare - LUA_NAMES


source = (root / "modules" / "farm.lua").read_text(encoding="utf-8")
scan(source)
# The scan itself: the same file with one read or call that is not on the lists, however it is written, fails.
READ = 'read(C_Map.GetBestMapForUnit, "player")\n  if type(mapId)'
assert source.count(READ) == 1
for bad in [
    'read(C_Map["GetMapChildren"], "player")', "read(C_Map[name], 1)", "read(C_Map.GetMapChildren, 1)", "read(C_Map . GetMapChildren, 1)",
    "read(C_Map .GetMapChildren, 1)", "read((C_Map).GetMapChildren, 1)", "C_Map\n  mapId = mapId.GetMapChildren(1)",
    "C_Map and C_Map\n  mapId = read(mapId.GetMapChildren, 1)", 'E["Store"](E, "loot", {})', 'E:Store("loot", {})', 'E\n  mapId:Store("loot", {})',
    'E.Gph["Reset"]()', "E.Gph.Reset()", 'CastSpellByName("Mining")', 'panel:Click()', 'panel.Click(panel)', 'panel["Click"](panel)',
    'UIParent["GetParent"](UIParent)', 'EverlootDB["records"]', "EverlootDB.records", '_G["C_Map"]',
    "read(panel.GetAlpha, panel)", "read(panel.main.GetAlpha, panel.main)", "read(panel.SetBackdrop, panel)", "panel.GetAlpha\n  mapId = read(mapId, panel)",
    "read(panel\n.GetAlpha, panel)", "{ panel.GetAlpha }", "read(F.Frame.GetAlpha, F.Frame)", "read(F.GetAlpha, panel)",
    'notes\n  local list = panel\n  mapId = read(list["GetAlpha"], panel)',
]:
    try:
        scan(source.replace(READ, bad + "\n  if type(mapId)"))
    except AssertionError:
        continue
    raise SystemExit(f"the call scan accepts: {bad}")
# The same in the code that builds the frame, where the listed tests stand.
BUILD = "  f:Hide()\n  f:SetSize(WIDTH, HEIGHT)"
assert source.count(BUILD) == 1
for bad in ["local alpha = read(f.GetAlpha, f)", "local alpha = f.GetAlpha(f)", "local alpha = f.GetAlpha", "read(f.SetBackdrop, f)", "if f.GetAlpha then f:Hide() end"]:
    try:
        scan(source.replace(BUILD, f"{BUILD}\n  {bad}"))
    except AssertionError:
        continue
    raise SystemExit(f"the call scan accepts: {bad}")
# No file that uploads or shares reads the saved spots.
for file in (root / "modules").glob("*.lua"):
    if file.name != "farm.lua":
        assert not re.search(r"EverlootDB\.farm|EverlootDB\[.farm.\]", file.read_text(encoding="utf-8")), file.name

# --- A world with a map, a clock and loot windows. One zone map is 1000 yards on each side.
API = r"""
date = function(format, at) return os.date(format, at or now) end
GetTime = function() return now end
mapId, px, py, worldPos = 1429, 0.5, 0.5, true
C_Map = {
  GetBestMapForUnit = function() return mapId end,
  GetPlayerMapPosition = function() if px then return { x = px, y = py } end end,
  GetWorldPosFromMapPos = function(_, pos) if worldPos then return 0, { x = pos.x * 1000, y = pos.y * 1000 } end end,
  GetMapInfo = function(id) return { name = id == 1429 and 'Elwynn Forest' or 'Westfall' } end,
}
guid = 'Player-4242-0000000A'
UnitGUID = function(unit) if unit == 'player' then return guid end end
LOOT_ITEM_SELF = 'You receive loot: %s.'
LOOT_ITEM_SELF_MULTIPLE = 'You receive loot: %sx%d.'
GOLD_AMOUNT = '%d Gold'; SILVER_AMOUNT = '%d Silver'; COPPER_AMOUNT = '%d Copper'
slots = {}
GetNumLootItems = function() return #slots end
GetLootSlotLink = function(i) return slots[i].link end
GetLootSlotInfo = function(i) return 'icon', 'x', 1 end
GetLootSlotType = function() return 1 end
GetLootSourceInfo = function(i) return slots[i].guid, 1 end
nodes = 0
-- One node: the cast, then its loot window. ORE and HERB are the Classic spells.
ORE, HERB = 2575, 2366
OBJECT = { ['Tin Vein'] = 1732, ['Iron Deposit'] = 1735, Peacebloom = 1618, Silverleaf = 1617 }
function gather(spell, name, node)
  nodes = nodes + 1
  fire('UNIT_SPELLCAST_SENT', 'player', name, 'Cast-' .. nodes, spell)
  slots = { { link = 'item:2770', guid = 'GameObject-0-1-2-3-' .. (OBJECT[name] or 1731) .. '-' .. string.format('%010d', node or nodes) } }
  fire('LOOT_OPENED'); fire('LOOT_CLOSED')
end
function at(x, y) px, py = x / 1000, y / 1000 end
function spots() return EverlootDB.farm and EverlootDB.farm.spots or {} end
function loot(id) fire('CHAT_MSG_LOOT', 'You receive loot: |cffffffff|Hitem:' .. id .. '::::::::60:::::|h[X]|h|r.') end
function gph(word) SlashCmdList.EVERLOOT('gph ' .. word) end
function press(b) assert(b:IsShown(), 'the button is not there'); b.scripts.OnClick(b) end
function win() return EverlootFarmFrame end
-- Opens or closes the helper on the player's own spots, the list this file is about; farm_suggest_contract.py has the
-- other one.
function farm()
  gph('farm')
  if win() and win():IsShown() and win().heading.text == 'Suggested farms' then press(win().mode) end
end
function rowsText()
  local out = {}
  for _, row in ipairs(win().rows) do
    if row:IsShown() then out[#out + 1] = row.label.text .. ' ' .. (row.age.text or '') end
  end
  return table.concat(out, '\n')
end
function dump(v)
  if type(v) == 'string' then return string.format('%q', v) end
  if type(v) ~= 'table' then return tostring(v) end
  local out = {}
  for k, x in pairs(v) do out[#out + 1] = '[' .. dump(k) .. ']=' .. dump(x) end
  return '{' .. table.concat(out, ',') .. '}'
end
"""
EXTRA = ("modules/gather_zones.lua", "modules/farm_suggest.lua", "modules/farm.lua", "modules/openworld.lua")


def world(saved: str = "nil", api: str = ""):
    return fresh(saved, API + api, extra=EXTRA)


def again(lua, away: int, api: str = "", logout: bool = True):
    """Leaves the game and comes back `away` seconds later with the saved file, in a new Lua world."""
    if logout:
        lua.execute("fire('PLAYER_LOGOUT')")
    now = lua.eval("now") + away
    return world(lua.eval("dump(EverlootDB)"), f"now = {now}\n" + api)


# --- The empty window: it says there is nothing yet and what to do; nothing is saved for it.
lua = world()
lua.execute(r"""
assert(Everloot:IsEnabled('farm') and EverlootFarmFrame == nil and EverlootDB.farm == nil)
farm()
assert(win():IsShown() and win().note.text:find('No spots yet') and win().note.text:find('Mine ore or pick herbs'))
assert(rowsText() == '' and EverlootDB.farm == nil, 'no ready-made spots')
assert(win().session.text:find('No session running') and win().main.text == 'Start' and not win().second:IsShown())
farm()
assert(not win():IsShown(), 'the same command closes it')
farm()

-- One button starts, stops; the older window stays closed. The numbers are those of /everloot gph.
press(win().main)
local s = EverlootDB.gph.current
assert(s and s.runningSince and win().main.text == 'Stop' and EverlootGphFrame == nil)
loot(2589); fire('CHAT_MSG_MONEY', 'You loot 1 Gold, 7 Silver, 3 Copper')
now = now + 1800
Everloot.Farm.Refresh()
local sum = Everloot.Gph.Summary(s)
assert(sum.total == 10703)
for _, part in ipairs({ Everloot.Coins(sum.total), Everloot.Coins(sum.perHour), '0:30:00', 'Running' }) do
  assert(win().session.text:find(part, 1, true), win().session.text)
  assert(table.concat(Everloot.Gph.Lines(), '\n'):find(part, 1, true), 'the same in the gph window: ' .. part)
end
gph('pause'); now = now + 500; Everloot.Farm.Refresh()
assert(win().session.text:find('Paused  0:30:00') and win().main.text == 'Start')
press(win().main)
assert(EverlootDB.gph.current == s and s.runningSince == now, 'Start resumes a paused session')
press(win().main)
assert(EverlootDB.gph.current == nil and #EverlootDB.gph.sessions == 1 and EverlootDB.gph.sessions[1].total == 10703)
assert(win().session.text:find('Last: ' .. Everloot.Coins(10703), 1, true) and EverlootGphFrame == nil)
""")

# --- Spots: from the player's own gathering, at once; one visit for several windows on a node; groups by distance.
lua = world()
lua.execute(r"""
farm()
local F = Everloot.Farm
assert(F.GROUP_YARDS == 60)
at(100, 100); gather(ORE, 'Copper Vein', 1)
assert(#spots() == 1 and spots()[1].kind == 'ore' and spots()[1].name == 'Copper Vein' and spots()[1].visits == 1)
assert(rowsText():find('Elwynn Forest: 1 spot') and rowsText():find('Copper Vein  10.0, 10.0') and rowsText():find('just now'), rowsText())
-- The vein again a few seconds later, from a step aside: still one visit. Later on it is a second visit.
now = now + 5; at(104, 103); gather(ORE, 'Copper Vein', 1)
now = now + 5; gather(ORE, 'Copper Vein', 1)
assert(#spots() == 1 and spots()[1].visits == 1 and spots()[1].last == now)
now = now + 600; gather(ORE, 'Copper Vein', 2)
assert(#spots() == 1 and spots()[1].visits == 2)
-- A herb on the same place is a spot of its own, in the same group.
gather(HERB, 'Peacebloom')
assert(#spots() == 2 and spots()[2].kind == 'herb' and spots()[2].group == spots()[1].group)
-- 60 yards apart is one group, more is another; a spot between two groups joins them.
at(200, 100); gather(ORE, 'Tin Vein')
assert(#F.Groups() == 2)
at(150, 100); gather(ORE, 'Tin Vein')
assert(#F.Groups() == 1 and #F.Groups()[1].spots == 4 and rowsText():find('Elwynn Forest: 4 spots'))
-- Another zone is another group; the zone the player is in comes first.
mapId = 1436; at(900, 900); gather(ORE, 'Iron Deposit')
assert(#F.Groups() == 2 and rowsText():find('^|cfff0c75aWestfall: 1 spot'))
-- Not gathering: a chest, a kill, a skinned corpse and a fish add nothing.
local before = #spots()
at(500, 500)
slots = { { link = 'item:2589', guid = 'GameObject-0-1-2-3-2843-0000000001' } }; fire('LOOT_OPENED'); fire('LOOT_CLOSED')
gather(7620, '')
gather(ORE, 'Copper Vein'); assert(#spots() == before + 1)
slots = { { link = 'item:2589', guid = 'Creature-0-1-2-3-299-0000000001' } }; fire('LOOT_OPENED'); fire('LOOT_CLOSED')
gather(8613, 'Wolf')
assert(#spots() == before + 1)
-- The age is all it says: no return time and no "ready".
now = now + 3 * 3600 + 5 * 60; F.Refresh(true)
assert(rowsText():find('3 h 5 min ago'), rowsText())
assert(F.Ago(now - 59) == 'just now' and F.Ago(now - 60) == '1 min ago' and F.Ago(now - 86400 * 2 - 3600 * 4) == '2 d 4 h ago')
local all = (rowsText() .. win().note.text .. win().session.text):lower()
for _, word in ipairs({ 'ready', 'respawn', 'returns', 'back in' }) do assert(not all:find(word), word) end
-- No position from the game: nothing is saved and the window says so.
before = #spots(); px = nil; gather(ORE, 'Copper Vein')
assert(#spots() == before and win().note.text:find('gave no position'))
at(500, 500); gather(ORE, 'Copper Vein')
assert(win().note.text == '')
-- Another realm's spots are not listed here, and not mixed with these.
guid = 'Player-5252-0000000A'
F.Refresh(true)
assert(rowsText() == '' and win().note.text:find('No spots yet'), rowsText())
before = #spots(); gather(ORE, 'Copper Vein')
assert(#spots() == before + 1 and #F.Groups() == 1 and #F.Groups()[1].spots == 1)
for i = 1, before do assert(spots()[i].group ~= spots()[#spots()].group, 'a group holds one realm') end
""")

# --- Two kinds of ore a few yards apart are two spots, each with its own time, in one group. Loot windows of one node
# still make one spot, whatever name the cast gave.
lua = world()
lua.execute(r"""
farm()
at(100, 100); gather(ORE, 'Copper Vein', 1)
local copper = now
now = now + 300; at(108, 100); gather(ORE, 'Tin Vein', 2); gather(ORE, 'Tin Vein', 2)
assert(#spots() == 2 and #Everloot.Farm.Groups() == 1)
assert(spots()[1].name == 'Copper Vein' and spots()[1].last == copper and spots()[1].visits == 1 and spots()[1].x == 10)
assert(spots()[2].name == 'Tin Vein' and spots()[2].last == now and spots()[2].visits == 1)
assert(rowsText():find('Copper Vein.*5 min ago') and rowsText():find('Tin Vein.*just now'), rowsText())
now = now + 300; at(104, 100); gather(ORE, 'Copper Vein', 3)
assert(#spots() == 2 and spots()[1].visits == 2 and spots()[1].last == now and spots()[2].last == now - 300, 'the nearer tin is not touched')
gather(ORE, '', 3)
assert(#spots() == 2 and spots()[1].name == 'Copper Vein' and spots()[1].visits == 2)
""")

# --- Realms: only the server id decides, so a blank or shared realm name neither hides a realm's spots nor mixes two.
BLANK = "GetRealmName = function() return '' end\n"
SECOND = "guid = 'Player-5252-0000000B'; UnitName = function() return 'Secondchar' end\n"
lua = world(api=BLANK)
lua.execute("at(100, 100); gather(ORE, 'Copper Vein'); assert(#spots() == 1 and spots()[1].realm == nil and spots()[1].realmId == '4242')")
lua = again(lua, 600, BLANK + SECOND)
lua.execute(r"""
farm(); assert(rowsText() == '' and win().note.text:find('No spots yet'))
at(100, 100); gather(ORE, 'Copper Vein')
assert(#spots() == 2 and spots()[1].last == now - 600 and spots()[1].group ~= spots()[2].group and #Everloot.Farm.Groups()[1].spots == 1)
""")
# The first realm again, now with a name, then blank once more: its own spot each time.
lua = again(lua, 600)
lua.execute("at(100, 100); gather(ORE, 'Copper Vein'); assert(#spots() == 2 and spots()[1].visits == 2 and spots()[1].realm == 'Forever')")
lua.execute("EverlootDB.realmNames = nil")
lua = again(lua, 600, BLANK)
lua.execute("assert(#Everloot.Farm.Groups() == 1 and Everloot.Farm.Groups()[1].spots[1] == spots()[1])")
# Two servers that give the same name are still two.
lua = again(lua, 600, SECOND)
lua.execute("assert(#Everloot.Farm.Groups() == 1 and Everloot.Farm.Groups()[1].spots[1] == spots()[2])")
# A login with that name and no id could be either one: a node between their spots joins nothing, one on a spot does
# not touch it, and a group switched off on the first server stays on on the second.
NO_ID = "guid = nil\n"
lua = world()
lua.execute("at(100, 100); gather(ORE, 'Copper Vein')")
lua = again(lua, 600, SECOND)
lua.execute("at(200, 100); gather(ORE, 'Copper Vein'); assert(#spots() == 2 and spots()[1].realm == spots()[2].realm)")
lua = again(lua, 600, NO_ID)
lua.execute(r"""
local before = dump(EverlootDB.farm)
assert(#Everloot.Farm.Groups() == 0)
at(150, 100); gather(ORE, 'Copper Vein')
at(101, 100); gather(ORE, 'Copper Vein')
assert(dump(EverlootDB.farm) == before, 'a login without a server id changed the saved spots')
""")
lua = again(lua, 600)
lua.execute("Everloot.Farm.SetGroup(spots()[1].group, false); assert(#Everloot.Farm.Groups() == 0)")
lua = again(lua, 600, SECOND)
lua.execute("assert(#Everloot.Farm.Groups() == 1 and Everloot.Farm.Groups()[1].spots[1] == spots()[2])")
# In that login the window says why, with a realm name or without. It clears when the game gives the id.
for name in ["", BLANK]:
    lua = world()
    lua.execute("at(100, 100); gather(ORE, 'Copper Vein')")
    lua = again(lua, 600, name + NO_ID)
    lua.execute(r"""
farm()
assert(rowsText() == '' and win().note.text:find('not said which realm you are on'), win().note.text)
at(300, 300); gather(ORE, 'Copper Vein')
assert(#spots() == 1 and win().note.text:find('not said which realm') and not win().note.text:find('No spots yet'))
guid = 'Player-4242-0000000A'; Everloot.Farm.Refresh(true)
assert(rowsText():find('Copper Vein') and win().note.text:find('last node was not saved'))
gather(ORE, 'Copper Vein'); assert(#spots() == 2 and win().note.text == '')
""")

# --- Without a world position the map's own percentages are used.
lua = world(api="worldPos = false\n")
lua.execute(r"""
px, py = 0.10, 0.10; gather(ORE, 'Copper Vein')
px = 0.11; gather(ORE, 'Copper Vein')
px = 0.30; gather(ORE, 'Copper Vein')
assert(#spots() == 3 and #Everloot.Farm.Groups() == 2, 'one percent is near, twenty is not')
""")

# --- The limit: the spot not visited for the longest time makes room, and its empty group goes with it.
lua = world()
lua.execute(r"""
local F = Everloot.Farm
assert(F.MAX_SPOTS == 2000)
F.MAX_SPOTS = 3
for i = 1, 5 do now = now + 200; at(i * 100, 0); gather(ORE, 'Vein ' .. i) end
assert(#spots() == 3 and spots()[1].name == 'Vein 3')
local groups = 0; for _ in pairs(EverlootDB.farm.groups) do groups = groups + 1 end
assert(groups == 3)
-- More rows than the window holds: Next and Back.
F.MAX_SPOTS = 40
for i = 1, 20 do now = now + 200; at(i * 100, 500); gather(ORE, 'More ' .. i) end
farm()
assert(win().down:IsShown() and not win().up:IsShown())
local first = rowsText(); press(win().down)
assert(rowsText() ~= first and win().up:IsShown())
press(win().up); assert(rowsText() == first)
""")

# --- A group switched off leaves the list, stays off after a reload, and the times are right at once.
lua = world()
lua.execute(r"""
at(100, 100); gather(ORE, 'Copper Vein')
at(500, 500); gather(ORE, 'Tin Vein')
farm()
now = now + 60; at(500, 500); gather(ORE, 'Tin Vein')
assert(win().rows[1].switch.text == 'Switch off' and win().rows[2].label.text:find('Tin Vein'))
press(win().rows[1].switch)
assert(not rowsText():find('Tin Vein') and rowsText():find('Copper Vein') and win().view.text == 'Switched off (1)')
""")
lua = again(lua, 7200)
lua.execute(r"""
farm()
assert(not rowsText():find('Tin Vein') and rowsText():find('Copper Vein.* 2 h 1 min ago'), rowsText())
-- Gathering there again updates the spot and leaves the group off; a new spot beside it goes with it.
at(500, 500); gather(ORE, 'Tin Vein'); at(530, 500); gather(ORE, 'Tin Vein')
assert(#spots() == 3 and spots()[2].last == now and not rowsText():find('Tin Vein'))
-- A group that is on does not take in one that is off, even when a new spot connects them.
at(575, 500); now = now + 1; gather(HERB, 'Silverleaf'); assert(not rowsText():find('Silverleaf'))
press(win().view)
assert(win().heading.text == 'Switched-off groups' and rowsText():find('Tin Vein') and not rowsText():find('Copper Vein'))
press(win().rows[1].switch)
assert(win().note.text:find('No group is switched off'))
press(win().view)
assert(rowsText():find('Tin Vein') and rowsText():find('Copper Vein') and not win().view:IsShown())
""")
lua.execute(r"""
-- All off: the window says why the list is empty.
press(win().rows[1].switch); press(win().rows[1].switch)
assert(win().note.text:find('All your groups are switched off') and rowsText() == '')
""")
lua = world()
lua.execute(r"""
at(100, 100); gather(ORE, 'Copper Vein')
Everloot.Farm.SetGroup(spots()[1].group, false)
at(200, 100); gather(ORE, 'Tin Vein')
at(155, 100); gather(ORE, 'Iron Deposit')
assert(spots()[3].group == spots()[2].group and spots()[1].group ~= spots()[2].group, 'the nearest group takes it, no merge with one that is off')
""")

# --- The open-world module off: the window says that no new spots are saved, and none are.
lua = world()
lua.execute(r"""
at(100, 100); gather(ORE, 'Copper Vein')
farm()
EverlootDB.toggles.openworld = false
at(400, 400); gather(ORE, 'Copper Vein')
Everloot.Farm.Refresh(true)
assert(#spots() == 1 and win().note.text:find('No new spots are saved') and win().note.text:find('World'))
assert(rowsText():find('Copper Vein'), 'the saved ones stay')
""")
lua = again(lua, 10)
lua.execute(r"""
at(400, 400); gather(ORE, 'Copper Vein'); farm()
assert(#spots() == 1 and win().note.text:find('No new spots are saved'))
""")

# --- The switch: off draws nothing and saves nothing.
lua = world("{ toggles = { farm = false } }")
lua.execute(r"""
farm()
assert(EverlootFarmFrame == nil and said('the farm helper is off'))
gather(ORE, 'Copper Vein')
assert(EverlootDB.farm == nil)
""")
lua = world()
lua.execute(r"""
farm()
for _, row in ipairs(Everloot.Options.ROWS) do if row.key == 'farm' then Everloot.Options.Set(row, false) end end
assert(not win():IsShown() and not Everloot:IsEnabled('farm'), 'turning it off closes the window')
gather(ORE, 'Copper Vein'); assert(EverlootDB.farm == nil)
""")

# --- Hidden: nothing is drawn. Shown: the numbers at most once a second, the list every ten.
lua = world()
lua.execute(r"""
farm(); gph('start')
local texts, lists = 0, 0
local session, note = win().session, win().note
session.SetText = function(self, t) texts = texts + 1; self.text = t end
note.SetText = function(self, t) lists = lists + 1; self.text = t end
local tick = win().scripts.OnUpdate
for _ = 1, 300 do tick(win(), 0.1) end
assert(texts >= 25 and texts <= 30 and lists >= 2 and lists <= 3, texts .. ' ' .. lists)
farm(); texts, lists = 0, 0
gather(ORE, 'Copper Vein'); loot(2589); Everloot.Farm.Refresh(true)
for _ = 1, 300 do tick(win(), 0.1) end
assert(texts == 0 and lists == 0 and #spots() == 1, 'the spot is saved, the hidden window is not drawn')
""")

# --- A session open on another character: the window names the character and offers no button.
lua = world()
lua.execute("gph('start'); now = now + 60")
OTHER = "guid = 'Player-4242-0000000B'; UnitName = function() return 'Secondchar' end\n"
lua = again(lua, 5, OTHER)
lua.execute(r"""
farm()
assert(win().session.text:find('still open on Samplechar %(Forever%)') and win().session.text:find('stop it there'), win().session.text)
assert(not win().main:IsShown() and not win().second:IsShown())
assert(EverlootDB.gph.current.character == 'Samplechar')
""")

# --- Away: up to 30 minutes the session goes on; longer or unknown, it waits and the window asks.
for away, waits in ((1800, False), (1801, True)):
    lua = world()
    lua.execute("gph('start'); fire('CHAT_MSG_MONEY', 'You loot 5 Silver'); now = now + 600")
    left = lua.eval("now")
    lua = again(lua, away)
    lua.execute("farm()")
    assert lua.eval("EverlootDB.gph.current.waiting == true") is waits, away
    if not waits:
        assert lua.eval("EverlootDB.gph.current.runningSince == now and win().main.text == 'Stop'")
# The last world waits. It counts nothing and a second reload does not wake it or move its end.
lua.execute(r"""
assert(win().session.text:find('Waiting  0:10:00') and win().session.text:find('You were away'))
assert(win().session.text:find('as of when you left') and said('as of when you left') and not said('estimated'))
assert(win().main.text == 'Continue' and win().second.text == 'Save, start new' and win().second:IsShown())
fire('CHAT_MSG_MONEY', 'You loot 9 Gold')
assert(Everloot.Gph.Summary(EverlootDB.gph.current).total == 500)
""")
lua = again(lua, 30)
saved = lua.eval("dump(EverlootDB)")
now = lua.eval("now")
lua.execute(f"left = {left}")
lua.execute(r"""
assert(EverlootDB.gph.current.waiting and not said('you were away'), 'the chat says it once')
farm(); press(win().second)
local old, new = EverlootDB.gph.sessions[1], EverlootDB.gph.current
assert(old.endedAt == os.date('!%Y-%m-%dT%H:%M:%SZ', left), old.endedAt)
assert(old.seconds == 600 and old.total == 500 and new and new.runningSince == now and not new.waiting)
assert(win().main.text == 'Stop' and not win().second:IsShown() and EverlootGphFrame == nil)
press(win().main)
assert(EverlootDB.gph.sessions[2].endedAt == os.date('!%Y-%m-%dT%H:%M:%SZ', now), 'a normal stop ends now')
""")
lua = world(saved, f"now = {now}\n")
lua.execute(r"""
farm(); press(win().main)
local s = EverlootDB.gph.current
assert(s.runningSince == now and not s.waiting and s.leftAt == nil and #EverlootDB.gph.sessions == 0)
now = now + 60; assert(Everloot.Gph.Elapsed(s) == 660, 'Continue keeps the time and leaves the break out')
""")
# A paused session waits too after a long break, and stays paused after a short one.
for away, waits in ((60, False), (7200, True)):
    lua = world()
    lua.execute("gph('start'); now = now + 60; gph('pause'); now = now + 60")
    lua = again(lua, away)
    lua.execute("s = EverlootDB.gph.current")
    assert lua.eval("s.runningSince == nil and (s.waiting == true)") is waits
# A session saved by an older version has no leaving time: unknown, so it waits; its end is the last moment known.
lua = world()
lua.execute("gph('start'); now = now + 900; fire('PLAYER_LOGOUT'); EverlootDB.gph.current.leftAt = nil; started = now - 900")
started = lua.eval("started")
lua = again(lua, 60, logout=False)
lua.execute(f"started = {started}")
lua.execute(r"""
assert(EverlootDB.gph.current.waiting and EverlootDB.farm == nil)
farm()
assert(win().session.text:find('estimated end time') and said('estimated end time') and not win().session.text:find('when you left'))
assert(table.concat(Everloot.Gph.Lines(), ' '):find('estimated end time'))
gph('stop')
assert(EverlootDB.gph.sessions[1].endedAt == os.date('!%Y-%m-%dT%H:%M:%SZ', started + 900), EverlootDB.gph.sessions[1].endedAt)
""")
# The date in the saved text is read right in leap years and around the turn of the year.
for stamp in (951782400, 1709164800, 1735689599, 1767225600, 1798761600):
    lua = world(api=f"now = {stamp}\n")
    lua.execute("gph('start'); now = now + 30; fire('PLAYER_LOGOUT'); EverlootDB.gph.current.leftAt = nil")
    lua = again(lua, 5000, logout=False)
    lua.execute(f"gph('stop'); assert(EverlootDB.gph.sessions[1].endedAt == os.date('!%Y-%m-%dT%H:%M:%SZ', {stamp + 30}))")

# --- The item limit: said once in the chat, and in the window for as long as the session is open.
lua = world()
lua.execute(r"""
farm(); gph('start')
local G = Everloot.Gph
for id = 1, G.MAX_ITEMS - 1 do loot(50000 + id) end
Everloot.Farm.Refresh()
assert(not win().session.text:find('no longer counted') and not said('no longer counted'))
for id = G.MAX_ITEMS, G.MAX_ITEMS + 20 do loot(50000 + id) end
loot(50001)
local s = EverlootDB.gph.current
assert(s.distinct == G.MAX_ITEMS and s.counts[50001] == 2 and s.counts[50000 + G.MAX_ITEMS + 1] == nil, 'known kinds go on counting')
local told = 0
for _, p in ipairs(printed) do if p:find('no longer counted') then told = told + 1 end end
Everloot.Farm.Refresh()
assert(told == 1 and win().session.text:find('no longer counted') and win().session.text:find('too low'))
""")
lua = again(lua, 60)
lua.execute(r"""
loot(60001); farm()
assert(not said('no longer counted') and win().session.text:find('no longer counted'), 'after a reload the window still says it')
""")

# --- Gold per hour per zone. A new session measures time, items and money in the zone they came from; the parts add up
# to the session's own totals, and pauses and reloads count for no zone.
ZONE = "purse = 500; GetMoney = function() return purse end; zone = zone or 'Elwynn Forest'; GetRealZoneText = function() return zone end\n" + r"""
sellPrice = { [2589] = 10, [765] = 4 }
GetItemInfo = function(id) if sellPrice[id] then return 'Item', 'item:' .. id, 1, 1, 1, 'Trade Goods', 'Cloth', 20, '', 0, sellPrice[id] end end
function travel(to) zone = to; fire('ZONE_CHANGED_NEW_AREA') end
function coins(n) fire('CHAT_MSG_MONEY', 'You loot ' .. n .. ' Copper') end
function rates()
  local out = {}
  for i, r in ipairs(Everloot.Gph.ZoneRates()) do out[i] = r.zone .. '=' .. r.perHour .. '/' .. r.seconds .. (r.ranked and '' or '?') end
  return table.concat(out, ' ')
end
-- A finished session as an older version saved it; `more` adds or replaces fields.
function old(zones, seconds, total, more)
  local s = { v = 1, zones = zones, zone = zones[1], seconds = seconds, total = total, perHour = math.floor(total * 3600 / seconds),
    items = {}, money = { loot = total, quest = 0, vendor = 0 }, itemValue = 0, realm = (Everloot.RealmIdentity()) }
  for k, v in pairs(more or {}) do s[k] = v end
  EverlootDB.gph = EverlootDB.gph or {}
  EverlootDB.gph.sessions = EverlootDB.gph.sessions or {}
  table.insert(EverlootDB.gph.sessions, s)
  return s
end
"""
lua = world(api=ZONE)
lua.execute(r"""
gph('start')
loot(2589); loot(2589); coins(100); now = now + 1200
travel('Westfall')
loot(2589); loot(765); coins(30); fire('QUEST_TURNED_IN', 1, 0, 7); now = now + 600
fire('MERCHANT_SHOW'); purse = purse + 14; fire('PLAYER_MONEY'); fire('MERCHANT_CLOSED')
SlashCmdList.EVERLOOT('status'); assert(said('gph: ready') and not said('gph: error'), 'the sale is handled without an error')
gph('pause'); loot(2589); coins(999); travel('Duskwood'); now = now + 5000; travel('Westfall'); gph('start')
now = now + 300
-- A border the game has not announced yet: the loot is already the new zone's.
zone = 'Elwynn Forest'; loot(765); now = now + 100
""")
lua = again(lua, 60, "zone = 'Elwynn Forest'\n" + ZONE)
lua.execute(r"""
now = now + 200; coins(5); gph('stop')
local s = EverlootDB.gph.sessions[1]
local a, b = s.byZone['Elwynn Forest'], s.byZone['Westfall']
assert(a.seconds == 1500 and b.seconds == 900 and s.seconds == 2400, a.seconds .. ' ' .. b.seconds .. ' ' .. s.seconds)
assert(a.loot == 105 and a.quest == 0 and b.loot == 30 and b.quest == 7)
assert(a.items[2589] == 2 and a.items[765] == 1 and b.items[2589] == 1 and b.items[765] == 1)
assert(a.total == 129 and b.total == 51 and s.total == a.total + b.total, a.total .. ' ' .. b.total .. ' ' .. s.total)
assert(s.money.vendor == 14 and b.vendor == nil, 'a vendor sale is no zone income, as in the total')
assert(s.byZone['Duskwood'] == nil, 'a zone passed while paused is not measured')
assert(rates() == 'Elwynn Forest=309/1500 Westfall=204/900', rates())
""")

# Ranking: finished sessions on this realm only. Old ones count when they name one zone, and stay as they are.
lua = world(api=ZONE)
lua.execute(r"""
old({ 'Elwynn Forest' }, 1800, 1000); old({ 'Elwynn Forest' }, 1800, 3000)
old({ 'Westfall' }, 600, 5000)
old({ 'Duskwood', 'Westfall' }, 3600, 900000)
old({ 'Redridge Mountains' }, 599, 90000)
old({}, 3600, 800000)
old({ 'Stranglethorn Vale' }, 3600, 700000, { realm = 'Another Realm' })
old({ 'Tanaris' }, 3600, 700000, { realmId = 1 })
old({ 'Tanaris' }, 3600, 700000).realm = nil
old({ 'Tanaris' }, 3600, 700000, { byZone = {} })
old({ 'Tanaris' }, 3600, 700000, { byZone = { Tanaris = 5, [3] = { seconds = 9, total = 9 }, Winterspring = { seconds = 'x' } } })
local before = dump(EverlootDB.gph)
assert(rates() == 'Westfall=30000/600 Elwynn Forest=4000/3600 Redridge Mountains=540901/599?', rates())
gph('farm')
assert(win().heading.text == 'Suggested farms' and win().zones:IsShown())
press(win().zones)
assert(win().heading.text == 'Your zones' and win().mode.text == 'Suggested farms' and not win().zones:IsShown() and not win().view:IsShown())
local text = rowsText()
local function has(part) assert(text:find(part, 1, true), part .. '\n--- not in\n' .. text) end
has('1. Westfall, over 0:10:00 ' .. Everloot.Coins(30000) .. ' / hour')
has('2. Elwynn Forest, over 1:00:00 ' .. Everloot.Coins(4000) .. ' / hour')
has('   Redridge Mountains, over 0:09:59 ' .. Everloot.Coins(540901) .. ' / hour')
assert(text:find('Elwynn Forest', 1, true) < text:find('Under 10 minutes measured, not ranked', 1, true))
assert(not text:find('Duskwood') and not text:find('Tanaris') and not text:find('Stranglethorn'), text)
assert(win().note.text:find('finished sessions on this realm') and win().note.text:find('several zones are left out'))
assert(dump(EverlootDB.gph) == before, 'the saved sessions stay as they are')
-- A running session is not in the list until it is stopped; Stop shows it at once.
press(win().main); coins(100000); now = now + 700; Everloot.Farm.Refresh(true)
assert(rowsText() == text, 'finished sessions only')
press(win().main)
assert(rowsText():find('Elwynn Forest, over 1:11:40', 1, true), rowsText())
-- A hidden window reads nothing.
local reads, real = 0, Everloot.Gph.ZoneRates
Everloot.Gph.ZoneRates = function() reads = reads + 1; return real() end
gph('farm'); Everloot.Farm.Refresh(true)
assert(reads == 0 and not win():IsShown())
gph('farm')
assert(reads > 0 and win().heading.text == 'Your zones', 'the window opens on the list it was closed on')
Everloot.Gph.ZoneRates = function() error('broken') end
Everloot.Farm.Refresh(true)
assert(win():IsShown() and win().note.text:find('No zone measured yet'))
press(win().mode)
assert(win().heading.text == 'Suggested farms')
""")

# The item limit ends the measuring, so no zone gets time without its items. An open session of an older version, or one
# started with the helper off, measures nothing; switching the helper off stops it, and the session's totals go on.
lua = world(api=ZONE)
lua.execute(r"""
gph('start')
for id = 1, Everloot.Gph.MAX_ITEMS do loot(50000 + id) end
now = now + 1000; loot(60001); now = now + 1000; coins(50); travel('Westfall'); now = now + 1000; gph('stop')
local s = EverlootDB.gph.sessions[1]
assert(s.seconds == 3000 and s.total == 50 and not s.byZone['Westfall'])
assert(s.byZone['Elwynn Forest'].seconds == 1000 and s.byZone['Elwynn Forest'].loot == 0)
gph('start'); EverlootDB.gph.current.byZone = nil
loot(2589); travel('Elwynn Forest'); now = now + 700; gph('stop')
s = EverlootDB.gph.sessions[2]
assert(s.byZone == nil and #s.zones == 2 and s.total == 10)
gph('start'); now = now + 700; EverlootDB.toggles.farm = false
loot(2589); now = now + 700; loot(2589); gph('stop')
s = EverlootDB.gph.sessions[3]
assert(s.byZone['Elwynn Forest'].seconds == 700 and not next(s.byZone['Elwynn Forest'].items) and s.seconds == 1400 and s.total == 20)
gph('start'); loot(2589); now = now + 700; gph('stop')
s = EverlootDB.gph.sessions[4]
assert(next(s.byZone) == nil and s.total == 10, 'helper off: nothing per zone')
EverlootDB.toggles.farm = true
gph('start')
for i = 1, Everloot.Gph.MAX_ZONES + 3 do travel('Zone ' .. i); now = now + 10 end
travel('Zone 1'); now = now + 10; gph('stop')
local count = 0
for _ in pairs(EverlootDB.gph.sessions[5].byZone) do count = count + 1 end
assert(count == Everloot.Gph.MAX_ZONES, count)
-- The game closes without a logout: the time since is no zone's.
gph('start'); now = now + 100
""")
lua = again(lua, 9000, "zone = 'Zone 1'\n" + ZONE, logout=False)
lua.execute(r"""
gph('start'); now = now + 50; gph('stop')
local s = EverlootDB.gph.sessions[6]
assert(s.byZone['Zone 1'].seconds == s.seconds and s.seconds == 50, s.byZone['Zone 1'].seconds .. ' ' .. s.seconds)
""")

# A zone the player only crossed makes room for a new one, the shortest stay first, so travel does not use up a session's
# zones. A zone something was earned in never makes room: with MAX_ZONES of those, a later zone is not measured.
lua = world(api=ZONE)
lua.execute(r"""
local MAX = Everloot.Gph.MAX_ZONES
local function zones(s)
  local count = 0
  for _ in pairs(s.byZone) do count = count + 1 end
  return count
end
gph('start')
for i = 1, MAX do travel('Road ' .. i); now = now + 10 * i end
travel('Farm'); loot(2589); now = now + 600; coins(40); gph('stop')
local s = EverlootDB.gph.sessions[1]
assert(zones(s) == MAX, zones(s))
assert(s.byZone['Farm'].seconds == 600 and s.byZone['Farm'].items[2589] == 1 and s.byZone['Farm'].loot == 40)
assert(not s.byZone['Elwynn Forest'] and not s.byZone['Road 1'], 'the two shortest stays made room')
assert(s.byZone['Road 2'].seconds == 20 and s.byZone['Road ' .. MAX].seconds == 10 * MAX)
assert(s.seconds == 10 * MAX * (MAX + 1) / 2 + 600 and s.total == 50, 'the session itself is whole')
-- Of two stays equally short, the same one makes room every time.
gph('start')
for i = 1, MAX do travel('Road ' .. i); now = now + 10 end
travel('Farm'); now = now + 10; gph('stop')
s = EverlootDB.gph.sessions[2]
assert(zones(s) == MAX and s.byZone['Farm'] and not s.byZone['Road 1'] and s.byZone['Road 10'] and s.byZone['Road 2'])
-- Something was earned in each: none makes room, and the zone that came too late is not measured.
gph('start')
for i = 1, MAX do travel('Mine ' .. i); coins(5); now = now + 10 end
travel('Late'); loot(2589); now = now + 600; gph('stop')
s = EverlootDB.gph.sessions[3]
assert(zones(s) == MAX and not s.byZone['Late'] and not s.byZone['Farm'])
for i = 1, MAX do assert(s.byZone['Mine ' .. i].loot == 5 and s.byZone['Mine ' .. i].seconds == 10, i) end
assert(s.total == 5 * MAX + 10 and s.seconds == 10 * MAX + 600)
-- An item is earning too, also one the session has no price for, and so is a quest's money: both zones stay, though
-- they were the shortest stays.
gph('start'); loot(424242); now = now + 5
travel('Quest'); fire('QUEST_TURNED_IN', 1, 0, 7); now = now + 5
for i = 1, MAX do travel('Pass ' .. i); now = now + 10 end
gph('stop')
s = EverlootDB.gph.sessions[4]
assert(zones(s) == MAX and s.byZone['Late'].items[424242] == 1 and s.byZone['Quest'].quest == 7)
assert(not s.byZone['Pass 1'] and not s.byZone['Pass 2'] and s.byZone['Pass 3'])
""")

# A zone that made room and is farmed later: its rate is over all the time spent there, not over the last stay only.
# The time of the stays before is kept in the open session (`madeRoom`), so it holds after a reload too.
RETURN = ZONE + r"""
function rate(name)
  for _, r in ipairs(Everloot.Gph.ZoneRates()) do if r.zone == name then return r.perHour .. '/' .. r.seconds end end
end
-- As many other zones as a session measures, each a little longer than the 600 seconds in the zone before them.
function crossAll() for i = 1, Everloot.Gph.MAX_ZONES do travel('Road ' .. i); now = now + 601 end end
"""
lua = world(api=RETURN)
lua.execute(r"""
local MAX = Everloot.Gph.MAX_ZONES
gph('start'); now = now + 600; crossAll()
assert(not EverlootDB.gph.current.byZone['Elwynn Forest'], 'the shortest stay made room')
travel('Elwynn Forest'); now = now + 600; coins(600)
local kept = EverlootDB.gph.current.madeRoom
assert(kept['Elwynn Forest'] == nil and kept['Road 1'] == 601, 'a kept time is used once, and the zone that made room now has one')
gph('stop')
local s = EverlootDB.gph.sessions[1]
assert(s.byZone['Elwynn Forest'].seconds == 1200 and s.byZone['Elwynn Forest'].loot == 600, s.byZone['Elwynn Forest'].seconds)
assert(rate('Elwynn Forest') == '1800/1200', rate('Elwynn Forest'))
assert(s.seconds == 1200 + 601 * MAX and s.total == 600, 'the session itself is whole')
assert(not s.byZone['Road 1'] and s.byZone['Road 2'].seconds == 601, 'the zone that came back took the place of the next shortest stay')
assert(s.madeRoom == nil, 'the kept times belong to the open session, not to the saved one')
-- It makes room a second time, with nothing earned in two stays, and is farmed on the third: all three count.
gph('start'); now = now + 100; crossAll()
travel('Elwynn Forest'); now = now + 100
travel('Road 1'); now = now + 601
travel('Other'); now = now + 601
assert(not EverlootDB.gph.current.byZone['Elwynn Forest'], 'it made room again')
travel('Elwynn Forest'); now = now + 400; coins(100); gph('stop')
s = EverlootDB.gph.sessions[2]
assert(s.byZone['Elwynn Forest'].seconds == 600 and s.byZone['Elwynn Forest'].loot == 100, s.byZone['Elwynn Forest'].seconds)
assert(s.byZone['Road 1'].seconds == 1202 and s.seconds == 600 + 601 * (MAX + 2))
-- No room on the way back, since something was earned in every zone: the zone is not measured, as any that comes late.
gph('start'); now = now + 600
for i = 1, MAX do travel('Mine ' .. i); now = now + 601; if i < MAX then coins(5) end end
travel('Vein'); coins(5); now = now + 601
travel('Elwynn Forest'); now = now + 600; coins(600); gph('stop')
s = EverlootDB.gph.sessions[3]
assert(not s.byZone['Elwynn Forest'] and not s.byZone['Mine ' .. MAX] and s.byZone['Vein'].loot == 5 and s.total == 5 * MAX + 600)
""")
# A reload between the two stays: the time of the first one is still there.
lua = world(api=RETURN)
lua.execute("gph('start'); now = now + 600; crossAll()")
lua = again(lua, 60, "zone = 'Road 10'\n" + RETURN)
lua.execute(r"""
assert(not EverlootDB.gph.current.byZone['Elwynn Forest'] and EverlootDB.gph.current.runningSince, 'the session runs on')
travel('Elwynn Forest'); now = now + 600; coins(600); gph('stop')
local s = EverlootDB.gph.sessions[1]
assert(s.byZone['Elwynn Forest'].seconds == 1200 and rate('Elwynn Forest') == '1800/1200', rate('Elwynn Forest'))
assert(s.seconds == 1200 + 601 * Everloot.Gph.MAX_ZONES, 'the reload counts for no zone')
""")
# A session that an earlier version left open has no kept times, and they can be damaged by hand: the session goes on
# without an error, and a time that cannot be read counts as none.
for damage in ("nil", "'broken'", "{ ['Elwynn Forest'] = 'long' }", "{ ['Elwynn Forest'] = -5 }", "{ 600 }"):
    lua = world(api=RETURN)
    lua.execute(f"""
gph('start'); now = now + 600; crossAll()
assert(EverlootDB.gph.current.madeRoom['Elwynn Forest'] == 600)
EverlootDB.gph.current.madeRoom = {damage}
""")
    lua = again(lua, 60, "zone = 'Road 10'\n" + RETURN)
    lua.execute(r"""
travel('Elwynn Forest'); now = now + 600; coins(600); gph('stop')
SlashCmdList.EVERLOOT('status'); assert(not said('gph: error'))
local s = EverlootDB.gph.sessions[1]
assert(s.byZone['Elwynn Forest'].seconds == 600 and s.byZone['Elwynn Forest'].loot == 600, s.byZone['Elwynn Forest'].seconds)
assert(s.seconds == 1200 + 601 * Everloot.Gph.MAX_ZONES and s.madeRoom == nil)
""")
# The kept times have a limit, MAX_MADE_ROOM. At the limit a zone seen for the first time pushes no zone out and is not
# measured, for the rest of the session: no kept time is dropped, and no zone gets a rate from part of its time. A zone
# whose time is kept still comes back, since it changes places with the one that makes room.
LIMIT = RETURN + r"""
function walk(from, to) for i = from, to do travel('Road ' .. i); now = now + 601 end end
function count(t) local n = 0; for _ in pairs(t) do n = n + 1 end; return n end
"""
lua = world(api=LIMIT)
lua.execute(r"""
local MAX, KEEP = Everloot.Gph.MAX_ZONES, Everloot.Gph.MAX_MADE_ROOM
assert(KEEP == 40)
gph('start'); now = now + 600; walk(1, MAX + KEEP - 1)
local s = EverlootDB.gph.current
assert(count(s.byZone) == MAX and count(s.madeRoom) == KEEP and s.madeRoom['Elwynn Forest'] == 600, count(s.madeRoom))
assert(s.byZone['Road ' .. (MAX + KEEP - 1)], 'the last zone under the limit is measured')
-- Six more zones, nothing earned: the kept times stay at the limit, and none of the six is measured or kept.
walk(MAX + KEEP, MAX + KEEP + 5)
assert(count(s.byZone) == MAX and count(s.madeRoom) == KEEP, count(s.madeRoom))
for i = MAX + KEEP, MAX + KEEP + 5 do assert(not s.byZone['Road ' .. i] and s.madeRoom['Road ' .. i] == nil, i) end
-- Earnings in a zone that is not measured go to the session's total and to no zone.
travel('Late'); coins(50); loot(2589); now = now + 700
assert(not s.byZone['Late'] and s.madeRoom['Late'] == nil and count(s.madeRoom) == KEEP)
-- A zone whose time is kept comes back at the limit, with all of its time.
travel('Elwynn Forest'); now = now + 600; coins(600)
assert(s.byZone['Elwynn Forest'] and s.madeRoom['Elwynn Forest'] == nil and count(s.madeRoom) == KEEP, count(s.madeRoom))
-- The zone that was not measured, once more, right after two zones changed places: still not measured.
travel('Late'); coins(7); now = now + 700
assert(not s.byZone['Late'] and s.madeRoom['Late'] == nil and count(s.byZone) == MAX and count(s.madeRoom) == KEEP)
gph('stop')
local saved = EverlootDB.gph.sessions[1]
assert(saved.byZone['Elwynn Forest'].seconds == 1200 and rate('Elwynn Forest') == '1800/1200', rate('Elwynn Forest'))
assert(rate('Late') == nil and rate('Road ' .. (MAX + KEEP)) == nil, 'no rate for a zone that was not measured')
assert(saved.total == 600 + 50 + 10 + 7 and saved.seconds == 1200 + 601 * (MAX + KEEP + 5) + 1400, 'the session itself is whole')
assert(count(saved.byZone) == MAX and saved.madeRoom == nil)
""")
# 21 zones with nothing earned and a reload: 10 measured and 11 kept. On to the limit and past it, a second reload, and
# more new zones: the kept times stay at the limit, and the first zone still comes back with all of its time.
lua = world(api=LIMIT)
lua.execute("gph('start'); now = now + 600; walk(1, 20)")
lua = again(lua, 60, "zone = 'Road 20'\n" + LIMIT)
lua.execute(r"""
local MAX, KEEP = Everloot.Gph.MAX_ZONES, Everloot.Gph.MAX_MADE_ROOM
local s = EverlootDB.gph.current
assert(count(s.byZone) == MAX and count(s.madeRoom) == 11, count(s.madeRoom))
walk(21, MAX + KEEP + 4)
assert(count(s.byZone) == MAX and count(s.madeRoom) == KEEP, count(s.madeRoom))
last = MAX + KEEP + 4
""")
last = int(lua.eval("last"))
lua = again(lua, 60, f"zone = 'Road {last}'\n" + LIMIT)
lua.execute(f"""
local MAX, KEEP = Everloot.Gph.MAX_ZONES, Everloot.Gph.MAX_MADE_ROOM
local s = EverlootDB.gph.current
assert(s.runningSince and count(s.byZone) == MAX and count(s.madeRoom) == KEEP, count(s.madeRoom))
walk({last} + 1, {last} + 5); coins(9)
assert(count(s.byZone) == MAX and count(s.madeRoom) == KEEP and not s.byZone['Road ' .. ({last} + 5)], count(s.madeRoom))
travel('Elwynn Forest'); now = now + 600; coins(600); gph('stop')
SlashCmdList.EVERLOOT('status'); assert(not said('gph: error'))
local saved = EverlootDB.gph.sessions[1]
assert(saved.byZone['Elwynn Forest'].seconds == 1200 and rate('Elwynn Forest') == '1800/1200', rate('Elwynn Forest'))
assert(saved.total == 609 and saved.seconds == 1200 + 601 * ({last} + 5), 'the reloads count for no zone')
""")
# Kept times that are too many, or damaged by hand, at the limit: no error, and they do not grow. A zone among them
# still comes back.
for kept in (
    "for i = 1, 59 do kept['Gone ' .. i] = i end",
    "for i = 1, Everloot.Gph.MAX_MADE_ROOM - 1 do kept[i % 2 == 0 and i or 'Gone ' .. i] = i % 3 == 0 and 'long' or true end",
):
    lua = world(api=LIMIT)
    lua.execute(f"""
gph('start'); now = now + 600; walk(1, Everloot.Gph.MAX_ZONES)
local kept = EverlootDB.gph.current.madeRoom
assert(count(kept) == 1 and kept['Elwynn Forest'] == 600)
{kept}
size = count(kept)
assert(size >= Everloot.Gph.MAX_MADE_ROOM)
""")
    size = int(lua.eval("size"))
    lua = again(lua, 60, f"zone = 'Road 10'; size = {size}\n" + LIMIT)
    lua.execute(r"""
local MAX = Everloot.Gph.MAX_ZONES
local s = EverlootDB.gph.current
assert(count(s.madeRoom) == size, count(s.madeRoom))
walk(MAX + 1, MAX + 5); coins(9)
assert(count(s.madeRoom) == size and count(s.byZone) == MAX and not s.byZone['Road ' .. (MAX + 5)], count(s.madeRoom))
travel('Elwynn Forest'); now = now + 600; coins(600)
assert(count(s.madeRoom) == size and s.madeRoom['Elwynn Forest'] == nil, count(s.madeRoom))
gph('stop')
SlashCmdList.EVERLOOT('status'); assert(not said('gph: error'))
local saved = EverlootDB.gph.sessions[1]
assert(saved.byZone['Elwynn Forest'].seconds == 1200 and saved.total == 609 and saved.seconds == 1200 + 601 * (MAX + 5))
""")

# The same damage in a session that still has room: the next zone is measured as always.
lua = world(api=RETURN)
lua.execute(r"""
gph('start'); EverlootDB.gph.current.madeRoom = 5
travel('Westfall'); now = now + 700; coins(70); gph('stop')
SlashCmdList.EVERLOOT('status'); assert(not said('gph: error'))
assert(rate('Westfall') == '360/700', rate('Westfall'))
""")

# A session measured nothing with the helper off: it is not taken for an older session, and it stays in the history.
SWITCH = ZONE + r"""
function switch(on)
  for _, row in ipairs(Everloot.Options.ROWS) do if row.key == 'farm' then return Everloot.Options.Set(row, on) end end
  error('no farm switch')
end
"""
lua = world(api=SWITCH)
lua.execute(r"""
switch(false)
gph('start'); coins(100); now = now + 700; gph('stop')
local s = EverlootDB.gph.sessions[1]
assert(s.total == 100 and s.seconds == 700 and s.perHour == 514 and #s.zones == 1, 'the history keeps it whole')
switch(true)
assert(rates() == '', rates())
old({ 'Westfall' }, 3600, 1000)
assert(rates() == 'Westfall=1000/3600', 'an older session in one zone still counts')
-- The live switch ends the time in the zone, and starts it again.
EverlootDB.gph.sessions = {}
gph('start'); coins(100); now = now + 600
switch(false); now = now + 600; gph('stop')
s = EverlootDB.gph.sessions[1]
assert(rates() == 'Elwynn Forest=600/600' and s.seconds == 1200 and s.total == 100 and s.perHour == 300, rates())
EverlootDB.gph.sessions = {}; switch(true)
gph('start'); coins(100); now = now + 600
switch(false); coins(40); loot(2589); travel('Westfall'); now = now + 600
switch(true); now = now + 300; coins(20); gph('stop')
s = EverlootDB.gph.sessions[1]
assert(rates() == 'Elwynn Forest=600/600 Westfall=240/300?', rates())
assert(s.seconds == 1500 and s.total == 170, s.seconds .. ' ' .. s.total)
-- Switched while paused: no zone gets the pause, and going on measures again.
EverlootDB.gph.sessions = {}
gph('start'); coins(60); now = now + 600; gph('pause'); now = now + 50; switch(false); now = now + 50; switch(true); now = now + 50
gph('start'); now = now + 600; gph('stop')
assert(rates() == 'Westfall=180/1200', rates())
-- The first-run answer that only collects data switches the helper off too.
EverlootDB.gph.sessions = {}
gph('start'); coins(60); now = now + 600; Everloot.Options.ApplySetup('collect'); now = now + 600; gph('stop')
assert(rates() == 'Westfall=360/600', rates())
switch(true)
-- Logged out while off.
EverlootDB.gph.sessions = {}
gph('start'); coins(100); now = now + 600; switch(false); now = now + 600
""")
lua = again(lua, 60, "zone = 'Westfall'\n" + SWITCH)
lua.execute(r"""
now = now + 600; gph('stop')
assert(rates() == 'Westfall=600/600' and EverlootDB.gph.sessions[1].seconds == 1800, rates())
""")

# The realm's name is hidden and was never seen: only a session with this realm's id is known to be from here.
lua = world(api=ZONE)
lua.execute(r"""
local _, id = Everloot.RealmIdentity()
assert(id, 'the server id is known')
old({ 'Elwynn Forest' }, 3600, 1000, { realmId = id })
old({ 'Westfall' }, 3600, 900000, { realm = 'Another Realm' })
old({ 'Tanaris' }, 3600, 900000, { realmId = 1 })
old({ 'Duskwood' }, 3600, 900000).realm = nil
GetRealmName = function() return '' end; GetNormalizedRealmName = GetRealmName; EverlootDB.realmNames = nil
EverlootDB.roster = nil
assert(Everloot.RealmIdentity() == nil and Everloot.CurrentRealm() == nil, 'the name is hidden')
assert(rates() == 'Elwynn Forest=1000/3600', rates())
assert(#EverlootDB.gph.sessions == 4)
-- This character's own saved row names the realm: an older session is matched by that name, and by no other one. The
-- server id comes first where a session has it, whatever its name says.
local here = EverlootDB.gph.sessions[1].realm
EverlootDB.roster = { [Everloot.CharacterKey()] = { realm = here } }
assert(Everloot.RealmIdentity() == nil and Everloot.CurrentRealm() == here)
old({ 'Redridge Mountains' }, 1200, 2000, { realm = here })
old({ 'Badlands' }, 3600, 900000, { realm = here, realmId = '1' })
assert(rates() == 'Redridge Mountains=6000/1200 Elwynn Forest=1000/3600', rates())
-- Another character's row names nothing.
EverlootDB.roster = { other = { realm = here } }
assert(rates() == 'Elwynn Forest=1000/3600', rates())
""")

# An item over the limit ends the measuring only when it was picked up while a zone was measured.
lua = world(api=SWITCH)
lua.execute(r"""
local MAX = Everloot.Gph.MAX_ITEMS
switch(false); gph('start')
for id = 1, MAX + 1 do loot(50000 + id) end
travel('Westfall'); switch(true); coins(100); now = now + 600
local s = EverlootDB.gph.current
assert(s.distinct == MAX and s.counts[50000 + MAX + 1] == nil and not s.zonesFull)
loot(50000 + MAX + 2); coins(500); now = now + 600
switch(false); switch(true); travel('Elwynn Forest'); coins(500); now = now + 600; gph('stop')
assert(rates() == 'Westfall=600/600', rates())
s = EverlootDB.gph.sessions[1]
assert(s.total == 1100 and s.seconds == 1800, s.total .. ' ' .. s.seconds)
""")

# --- The recorded rows are the same with the helper on, off or failing, and when the store is full.
PLAY = r"""
pcall(gph, 'farm'); gph('start')
for i = 1, 6 do
  now = now + 200; at(i * 90, 100); gather(i % 2 == 0 and HERB or ORE, 'Node ' .. i)
end
slots = { { link = 'item:2589', guid = 'Creature-0-1-2-3-299-0000000001' } }; fire('LOOT_OPENED'); fire('LOOT_CLOSED')
gph('stop')
local function sorted(v)
  if type(v) ~= 'table' then return tostring(v) end
  local keys = {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  local out = {}
  for _, k in ipairs(keys) do out[#out + 1] = tostring(k) .. '=' .. sorted(v[k]) end
  return '{' .. table.concat(out, ',') .. '}'
end
result = sorted(EverlootDB.records) .. sorted(EverlootDB.paused or {})
"""
FAILING = {
    "on": "",
    "off": "EverlootDB.toggles.farm = false",
    "picked": "Everloot.Farm.Pick(1429, 'Elwynn Forest', 'ore')",
    "raises": "Everloot.Farm.Gathered = function() error('broken') end",
    "map fails": "C_Map.GetWorldPosFromMapPos = function() error('broken') end; EverlootDB.farm = { spots = { 5 } }",
    "missing": "Everloot.Farm = nil",
}
# The clock moves on a second each time the helper looks at the map or fails, as it can in the middle of a window.
SLOW = """
local map, observe = C_Map.GetWorldPosFromMapPos, Everloot.Farm and Everloot.Farm.Gathered
C_Map.GetWorldPosFromMapPos = function(...) now = now + 1; return map(...) end
"""
# Six object rows and one creature row, or at a cap of 3 each: three objects and the creature.
for cap, kept in ((None, 7), (3, 4)):
    results = {}
    for name, before in FAILING.items():
        lua = world(api="math.random = function(low) return low end  -- the same install and event ids in each world\n")
        if cap:
            lua.execute(f"Everloot.MAX_ROWS_PER_KIND = {cap}")
        lua.execute(before)
        lua.execute(PLAY)
        results[name] = lua.eval("result")
        assert not lua.eval("said('openworld hit an error')"), "a failing helper is not an error of the recording"
        assert lua.eval("#EverlootDB.records.loot") == kept, (name, cap)
        assert lua.eval("EverlootDB.records.farm == nil")
        if cap:
            assert lua.eval("next(EverlootDB.paused) ~= nil"), "the store was full"
        if name == "on":
            check_all(lua)
            assert lua.eval("#spots()") == 6, "a full store does not stop the player's own spots"
    assert len(set(results.values())) == 1, (cap, [n for n, r in results.items() if r != results["on"]])

# The same when the helper takes time: the first row's time and event id are those of the window, not of the helper.
rows = {}
for name, before in {**FAILING, "raises": "Everloot.Farm.Gathered = function(...) observe(...); error('broken') end"}.items():
    lua = world(api="math.random = function(low) return low end\n")
    lua.execute(SLOW + before)
    lua.execute("opened = now; at(100, 100); gather(ORE, 'Copper Vein', 101)")
    rows[name] = lua.eval("EverlootDB.records.loot[1].capturedAt .. ' ' .. EverlootDB.records.loot[1].eventId")
    assert lua.eval("EverlootDB.records.loot[1].capturedAt == os.date('!%Y-%m-%dT%H:%M:%SZ', opened)"), name
    assert lua.eval("now - opened") == (1 if name in ("on", "picked", "raises") else 0), "the helper did cross the second"
assert len(set(rows.values())) == 1, rows

print("farm helper contract ok")
