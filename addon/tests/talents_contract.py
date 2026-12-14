"""Run with: uv run --with lupa --with jsonschema python addon/tests/talents_contract.py"""
import json
from pathlib import Path
from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
for module in ["talents", "selftest", "plan"]:
    assert f"modules\\{module}.lua" in toc, f"{module} module must be in the TOC"
assert toc.index("modules\\talents.lua") < toc.index("modules\\selftest.lua") < toc.index("modules\\plan.lua"), "talents loads first"


def loadout(version: int, spec: int) -> str:
    """A loadout string head written the way Blizzard's file describes it: values packed
    least-significant bit first, 6 bits per character, standard base64 alphabet, no padding."""
    fields = [(8, version), (16, spec), (128, 0), (1, 1), (1, 1), (1, 0), (1, 0)]
    bits = [(value >> k) & 1 for width, value in fields for k in range(width)]
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    chars = []
    for i in range(0, len(bits), 6):
        chunk = bits[i:i + 6]
        chars.append(alphabet[sum(bit << n for n, bit in enumerate(chunk))])
    return "".join(chars)


GOOD = loadout(2, 1482)

STUBS = """
date = function() return '2026-10-17T00:00:00Z' end
time = function() return 123456 end
printed = {}
print = function(text) table.insert(printed, text) end
SlashCmdList = {}
CreateFrame = function() return {
 RegisterEvent=function(self, name) self.events=self.events or {}; self.events[name]=true end,
 SetScript=function(self, _, f) self.onEvent=f end,
 HookScript=function(self, _, f) self.hooks=self.hooks or {}; table.insert(self.hooks,f) end
} end
GetBuildInfo = function() return '1.60.1', '70450', 'Oct 1 2026', 11508 end
LEVEL = 45
CLASS = 'MAGE'
UnitClass = function(unit) assert(unit == 'player'); return 'Mage', CLASS, 8 end
UnitLevel = function(unit) assert(unit == 'player'); return LEVEL end
SPEC = 1482
PlayerUtil = { GetCurrentSpecID = function() return SPEC end }
GROUPS = 2
ACTIVE = 1
CONFIGS = { [1] = 10, [2] = 20 }
C_SpecializationInfo = {
 GetNumSpecGroups = function() return GROUPS end,
 GetActiveSpecGroup = function() return ACTIVE end,
 GetCombatConfigIDForSpecGroup = function(group) return CONFIGS[group] end,
}
calls = { import = 0, view = 0, purchase = 0 }
EXPORT = '__LOADOUT__'
VERSION = 2
-- Node data per config: ranksPurchased, maxRanks, entries.
NODES = {
 [10] = {
  [90001] = { ranksPurchased = 2, activeRank = 2, maxRanks = 3 },
  [90002] = { ranksPurchased = 1, activeRank = 1, maxRanks = 1, entryIDs = { 501, 502 }, activeEntry = { entryID = 502, rank = 1 } },
  [90003] = { ranksPurchased = 0, activeRank = 1, maxRanks = 1 },
  [90004] = { ranksPurchased = 0, activeRank = 0, maxRanks = 2 },
 },
 [20] = {
  [90001] = { ranksPurchased = 0, activeRank = 0, maxRanks = 3 },
  [90002] = { ranksPurchased = 0, activeRank = 0, maxRanks = 1, entryIDs = { 501, 502 } },
  [90003] = { ranksPurchased = 0, activeRank = 1, maxRanks = 1 },
  [90004] = { ranksPurchased = 1, activeRank = 1, maxRanks = 2 },
 },
}
TREE_NODES = { 90001, 90002, 90003, 90004 }
C_Traits = {
 GetConfigInfo = function(id) if NODES[id] then return { ID = id, treeIDs = { 786 } } end end,
 GetTreeNodes = function(tree) assert(tree == 786); return TREE_NODES end,
 GetNodeInfo = function(config, node) local n = NODES[config][node]; if n then local copy = { ID = node }; for k, v in pairs(n) do copy[k] = v end; return copy end end,
 GetEntryInfo = function() return { definitionID = 1 } end,
 GetDefinitionInfo = function() return { spellID = 1 } end,
 GenerateImportString = function(config) if type(EXPORT) == 'function' then return EXPORT(config) end return EXPORT end,
 GetLoadoutSerializationVersion = function() return VERSION end,
 GetTreeHash = function() return 'hash' end,
 PurchaseRank = function() calls.purchase = calls.purchase + 1 end,
}
C_ClassTalents = {
 GetActiveConfigID = function() return CONFIGS[ACTIVE] end,
 ImportLoadout = function() calls.import = calls.import + 1 end,
 ViewLoadout = function() calls.view = calls.view + 1 end,
}
"""


def fresh(extra: str = "", saved: str = "nil"):
    lua = LuaRuntime()
    lua.execute(STUBS.replace("__LOADOUT__", GOOD))
    lua.execute(extra)
    for file in ["core.lua", "modules/talents.lua", "modules/selftest.lua", "modules/plan.lua"]:
        lua.execute((root / file).read_text(encoding="utf-8"))
    lua.execute(f"EverlootDB = {saved}")
    lua.execute("""
Everloot.frame.onEvent(nil,'ADDON_LOADED','Everloot')
function event(name) for _, hook in ipairs(Everloot.frame.hooks or {}) do hook(nil, name) end end
function reload() Everloot.frame.hooks = nil; Everloot.frame.onEvent(nil,'ADDON_LOADED','Everloot'); event('PLAYER_ENTERING_WORLD') end
""")
    return lua


# --- Both spec groups are read live, spent ranks only; nothing is recorded ---
# Blizzard's character API supplies talents (docs/design/specs/2026-11-17-blizzard-api-first.md): the addon reads the
# build for /everloot talents, selftest and plans, and writes no talent_snapshot row.
lua = fresh()
lua.execute("""
assert(EverlootDB.toggles.talents == nil, 'no talents switch: there is nothing to record')
event('PLAYER_ENTERING_WORLD'); event('TRAIT_CONFIG_UPDATED'); event('PLAYER_TALENT_UPDATE')
assert(Everloot:Count('talent_snapshot') == 0, 'no talent build is recorded')
assert(not string.find(Everloot:Status(), 'talents:', 1, true), 'no talents module in the status')
local T = Everloot.Talents
local groups = T.Groups()
assert(#groups == 2, 'both spec groups are read')
local a, b = T.Snapshot(groups[1]), T.Snapshot(groups[2])
assert(a.group == 1 and a.active == true and a.configId == 10 and a.treeId == 786, 'group 1: config and tree')
assert(a.class == 'MAGE' and a.level == 45 and a.clientBuild == '1.60.1.70450' and a.specId == 1482)
assert(a.points == 3 and #a.nodes == 2, 'granted and empty nodes are not spent points')
assert(a.nodes[1].nodeId == 90001 and a.nodes[1].ranks == 2 and a.nodes[1].choice == nil)
assert(a.nodes[2].nodeId == 90002 and a.nodes[2].ranks == 1 and a.nodes[2].choice == 1, 'a choice node keeps its zero-based entry')
assert(a.exportStatus == 'ok' and a.loadoutString == EXPORT and a.serializationVersion == 2, 'the game export comes with its status')
assert(b.group == 2 and b.active == false and b.configId == 20 and b.points == 1 and b.specId == nil, 'group 2')
assert(calls.import == 0 and calls.view == 0 and calls.purchase == 0, 'reading never imports, views or spends')
""")

# The simulation export is an own-character read, with a strict active trait and equipment snapshot.
profile_module = root / "modules/simulation_profile.lua"
if profile_module.exists():
    lua.execute(profile_module.read_text(encoding="utf-8"))
lua.execute("""
GetServerTime = function() return 1796724000 end
InCombatLockdown = function() return false end
UnitRace = function(unit) assert(unit == 'player'); return 'Descriptive fixture text', 'Human' end
GetInventoryItemID = function(unit, slot) assert(unit == 'player'); if slot == 16 then return 12345 end end
GetInventoryItemLink = function(unit, slot) assert(unit == 'player' and slot == 16); return '|cffaabbcc|Hitem:12345:2504:0:-2|h[Fixture Sword]|h|r' end
profile, unavailable = Everloot.SimulationProfile.Export()
assert(next(EverlootDB.records) == nil and EverlootDB.simulationProfile == nil, 'export writes no saved data')
""")
profile = json.loads(lua.globals().profile)
assert profile["clientBuild"] == "1.60.1.70450" and profile["observedAt"] == 1796724000
assert profile["class"] == "MAGE" and profile["race"] == "Human" and profile["level"] == 45
assert profile["talents"]["group"] == 1 and profile["talents"]["treeId"] == 786
assert profile["talents"]["nodes"] == [{"nodeId": 90001, "ranks": 2}, {"nodeId": 90002, "ranks": 1, "choice": 1}]
assert profile["equipment"][16] == {"slot": 16, "item": "item:12345:2504:0:-2"} and len(profile["equipment"]) == 20
assert profile["equipment"][17] == {"slot": 17, "item": None}
assert "scenario" in profile["missingInputs"] and "Fixture Sword" not in lua.globals().profile
lua.execute("""
local S = Everloot.SimulationProfile
local itemLink = GetInventoryItemLink
GetInventoryItemLink = function() return '|Hitem:54321:2504|h[Stale]|h' end
assert(S.Export() == nil, 'a mismatched item link must not describe an equipped slot')
GetInventoryItemLink = itemLink
local old = NODES[10][90004]
NODES[10][90004] = nil
assert(S.Export() == nil, 'an incomplete trait tree must not describe a full loadout')
NODES[10][90004] = old
local ranks = NODES[10][90001]
NODES[10][90001] = { maxRanks = 3 }
assert(S.Export() == nil, 'an unavailable rank must not become unspent')
NODES[10][90001] = ranks
InCombatLockdown = function() return true end
assert(S.Export() == nil, 'export waits until combat ends')
InCombatLockdown = function() return false end
local config = C_ClassTalents.GetActiveConfigID
C_ClassTalents.GetActiveConfigID = function() return CONFIGS[2] end
assert(S.Export() == nil, 'the group and active configuration must agree')
C_ClassTalents.GetActiveConfigID = config
ACTIVE = 2
local switched = S.Export()
assert(switched and switched:find('"group":2', 1, true) and not switched:find('90002', 1, true))
""")

# --- Before level 40 there is one group ---
lua = fresh("GROUPS = 1; LEVEL = 30")
lua.execute("""
local groups = Everloot.Talents.Groups()
assert(#groups == 1 and Everloot.Talents.Snapshot(groups[1]).level == 30)
""")

# --- Active config only when the spec group lookup is missing ---
lua = fresh("C_SpecializationInfo = nil")
lua.execute("""
local groups = Everloot.Talents.Groups()
assert(#groups == 1 and groups[1].group == 1 and groups[1].configID == 10, 'falls back to the active config')
""")

# --- The export never breaks the read: each failure becomes a status ---
for name, stub, status in [
    ("error", "EXPORT = function() error('nope') end", "failed"),
    ("empty", "EXPORT = ''", "empty"),
    ("junk", "EXPORT = 'not base64!'", "unexpected"),
    ("missing", "C_Traits.GenerateImportString = nil", "unavailable"),
]:
    lua = fresh(stub)
    lua.execute(f"""
local row = Everloot.Talents.Snapshot(Everloot.Talents.Groups()[1])
assert(row and row.exportStatus == '{status}' and row.loadoutString == nil, '{name}: ' .. tostring(row and row.exportStatus))
assert(#row.nodes == 2, 'the node list survives a failed export')
""")

# --- Guarded: no trait API, an error inside it, a missing player ---
lua = fresh("C_Traits = nil")
lua.execute("""
local row, reason = Everloot.Talents.Snapshot({ group = 1, configID = 10, active = true })
assert(row == nil and reason == 'trait API unavailable', tostring(reason))
""")
lua = fresh("C_Traits.GetNodeInfo = function() error('boom') end")
lua.execute("assert(Everloot.Talents.Snapshot(Everloot.Talents.Groups()[1]) == nil, 'a failing call reads nothing and does not raise')")
lua = fresh("UnitClass = nil")
lua.execute("assert(Everloot.Talents.Snapshot(Everloot.Talents.Groups()[1]) == nil, 'no player yet')")

# --- Loadout string header: version, then spec id, least-significant bit first ---
lua = fresh()
lua.execute(f"""
local v, s = Everloot.Talents.DecodeHeader('{GOOD}')
assert(v == 2 and s == 1482, 'header decodes: ' .. tostring(v) .. ' ' .. tostring(s))
assert(Everloot.Talents.DecodeHeader('') == nil and Everloot.Talents.DecodeHeader('!!!!!!') == nil and Everloot.Talents.DecodeHeader('Co') == nil)
""")

# --- Selftest: every check passes on a healthy client and is saved ---
lua = fresh("""
PlayerSpellsFrame = { IsShown = function() return true end, TalentsFrame = { GetTalentButtonByNodeID = function() end } }
""")
lua.execute("""
SlashCmdList.EVERLOOT('selftest')
local st = EverlootDB.selftest
assert(st and st.failed == 0 and st.passed >= 20, 'healthy client: ' .. table.concat(st.results, '\\n'))
assert(st.addonVersion == Everloot.VERSION and st.clientBuild == '1.60.1.70450' and st.at)
local text = table.concat(st.results, '\\n')
for _, expected in ipairs({ 'PASS C_Traits.GenerateImportString', 'PASS C_ClassTalents.ImportLoadout exists', 'PASS group 1 (active) loadout export',
  'PASS group 2 reads', 'PASS group 1 (active) export spec id', 'PASS group 1 (active) node order', 'INFO serialization version: 2',
  'PASS TalentsFrame.GetTalentButtonByNodeID' }) do
 assert(string.find(text, expected, 1, true), 'missing line: ' .. expected .. '\\n' .. text)
end
assert(#printed > st.passed, 'the lines are printed to chat')
assert(calls.import == 0 and calls.view == 0 and calls.purchase == 0, 'selftest never imports, views or spends')
""")

# --- Selftest: what is wrong is named ---
lua = fresh("""
VERSION = 3
SPEC = 1485
TREE_NODES = { 90003, 90001, 90002, 90004 }
C_ClassTalents.ImportLoadout = nil
C_Traits.GetTreeHash = nil
""")
lua.execute("""
SlashCmdList.EVERLOOT('selftest')
local st = EverlootDB.selftest
local text = table.concat(st.results, '\\n')
for _, expected in ipairs({ 'FAIL group 1 (active) export version', 'FAIL group 1 (active) export spec id', 'FAIL group 1 (active) node order',
  'FAIL C_ClassTalents.ImportLoadout exists', 'FAIL C_Traits.GetTreeHash', 'SKIP talent window' }) do
 assert(string.find(text, expected, 1, true), 'missing line: ' .. expected .. '\\n' .. text)
end
assert(st.failed >= 5)
""")
lua = fresh("C_Traits = nil; C_ClassTalents = nil")
lua.execute("""
SlashCmdList.EVERLOOT('selftest')
local st = EverlootDB.selftest
assert(st.failed >= 1 and string.find(table.concat(st.results, '\\n'), 'FAIL C_Traits exists', 1, true), 'no C_Traits is reported, not raised')
""")
lua = fresh("C_Traits.GenerateImportString = nil")
lua.execute("""
SlashCmdList.EVERLOOT('selftest')
local text = table.concat(EverlootDB.selftest.results, '\\n')
assert(string.find(text, 'FAIL group 1 (active) loadout export: GenerateImportString: unavailable', 1, true), text)
""")

# --- /everloot talents prints the build and a share code ---
lua = fresh()
lua.execute("""
SlashCmdList.EVERLOOT('talents')
local text = table.concat(printed, '\\n')
assert(string.find(text, 'spec group 1 (active): 3 points, export ok', 1, true), text)
assert(string.find(text, 'share code: EL1-mage-1482-1.60.1.70450-', 1, true), text)
""")

print("Lua 5.1 talents: read live, nothing recorded; both spec groups, spent nodes, game export and status, guarded calls, "
      "selftest pass/fail lines")
