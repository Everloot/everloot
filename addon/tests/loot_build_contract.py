"""Run with: uv run --with lupa --with jsonschema python addon/tests/loot_build_contract.py

Every loot row carries the game build it was seen on (`clientBuild`, from GetBuildInfo when the row is stamped) and the region
(`region`, from GetCurrentRegion: 1 is US, 3 is EU). Any other region, a value that is not a whole number, an error
or a missing API leaves the field out. Every loot path is stamped (kill, empty kill, gathering, fishing, item containers); no other kind is, and
nothing else (realm, ruleset) is added. The region ids are from Blizzard's documentation and were not checked on
the Forever client.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime
from protocol_schema import check_all

STUBS = """
date = function() return '2026-12-16T00:00:00Z' end
time = function() return 123456 end
print = function() end
SlashCmdList = {}
frames = {}
CreateFrame = function() local f = {
 RegisterEvent=function(self, name) self.events=self.events or {}; self.events[name]=true end,
 SetScript=function(self, _, f) self.onEvent=f end,
 HookScript=function(self, _, f) self.hooks=self.hooks or {}; table.insert(self.hooks,f) end
}; frames[#frames + 1] = f; return f end
UnitGUID = function() end
GetTime = function() return 100 end
slots = {}
GetNumLootItems = function() return #slots end
GetLootSlotLink = function(i) return slots[i].link end
GetLootSlotInfo = function(i) return 'icon', 'x', slots[i].count or 1 end
GetLootSlotType = function() return 1 end
GetLootSourceInfo = function(i) return unpack(slots[i].sources) end
GetCurrentRegion = function() return 1 end
"""

HELPERS = """
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
function event(name, ...)
  for _, hook in ipairs(Everloot.frame.hooks) do hook(nil, name, ...) end
  for _, f in ipairs(frames) do
    if f ~= Everloot.frame and f.events and f.events[name] and f.onEvent then f.onEvent(f, name, ...) end
  end
end
function rows() return EverlootDB.records.loot or {} end
function last() local r = rows(); return r[#r] end
function window(guid, itemId)
  slots = { { link = 'item:' .. itemId, count = 1, sources = { guid, 1 } } }
  event('LOOT_OPENED')
  event('LOOT_CLOSED')
end
"""

root = Path(__file__).parents[1]


def runtime(build_info):
    lua = LuaRuntime()
    lua.execute(STUBS)
    if build_info:
        lua.execute("GetBuildInfo = function() return '1.60.1', '70450' end")
    for file in ["core.lua", "modules/disenchant_data.lua", "modules/disenchant.lua", "modules/openworld.lua"]:
        lua.execute((root / file).read_text(encoding="utf-8"))
    lua.execute(HELPERS)
    return lua


lua = runtime(True)
lua.execute("""
-- A kill window in the US, then one in the EU: both stamped, the build on each.
window('Creature-0-1-2-3-299-0000000001', 2589)
assert(last().sourceNpcId == 299 and last().clientBuild == '1.60.1.70450' and last().region == 'US')
GetCurrentRegion = function() return 3 end
window('Creature-0-1-2-3-299-0000000002', 2589)
assert(last().clientBuild == '1.60.1.70450' and last().region == 'EU')

-- Gathering and fishing on objects.
event('UNIT_SPELLCAST_SENT', 'player', 'Peacebloom', 'Cast-1', 2366)
window('GameObject-0-1-2-3-1618-0000000001', 2447)
assert(last().lootType == 'gather' and last().clientBuild == '1.60.1.70450' and last().region == 'EU')
event('UNIT_SPELLCAST_SENT', 'player', '', 'Cast-2', 7620)
window('GameObject-0-1-2-3-35591-0000000001', 6358)
assert(last().lootType == 'fishing' and last().clientBuild == '1.60.1.70450' and last().region == 'EU')

-- An opened item container.
C_Item = { GetItemIDByGUID = function() return 5523 end }
window('Item-4372-0-4000000000000003', 5498)
assert(last().lootType == 'container' and last().sourceItemId == 5523 and last().region == 'EU')
assert(last().clientBuild == '1.60.1.70450')
C_Item = nil

-- An empty kill window (the corpse is the one dead, lootable target).
UnitGUID = function(unit) if unit == 'target' then return 'Creature-0-1-2-3-800-0000000001' end end
UnitIsDead = function(unit) return unit == 'target' end
UnitIsTapDenied = function() return false end
slots = {}
event('LOOT_OPENED', false, false); event('LOOT_CLOSED')
assert(last().sourceEvidence == 'empty-window' and last().sourceNpcId == 800)
assert(last().clientBuild == '1.60.1.70450' and last().region == 'EU')
UnitGUID, UnitIsDead, UnitIsTapDenied = function() end, nil, nil

-- Any other region, an error or no region API: the region is left out, the build stays.
GetCurrentRegion = function() return 2 end
window('Creature-0-1-2-3-301-0000000001', 2589)
assert(last().sourceNpcId == 301 and last().region == nil and last().clientBuild == '1.60.1.70450', 'region 2')
GetCurrentRegion = function() return 4 end
window('Creature-0-1-2-3-302-0000000001', 2589)
assert(last().sourceNpcId == 302 and last().region == nil, 'region 4')
GetCurrentRegion = function() error('unavailable') end
window('Creature-0-1-2-3-303-0000000001', 2589)
assert(last().sourceNpcId == 303 and last().region == nil, 'an error')
GetCurrentRegion = nil
window('Creature-0-1-2-3-304-0000000001', 2589)
assert(last().sourceNpcId == 304 and last().region == nil, 'no region API')
GetCurrentRegion = function() return '3' end
window('Creature-0-1-2-3-305-0000000001', 2589)
assert(last().sourceNpcId == 305 and last().region == nil, 'a region that is not a number')
GetCurrentRegion = function() return 1.5 end
window('Creature-0-1-2-3-306-0000000001', 2589)
assert(last().sourceNpcId == 306 and last().region == nil, 'a region that is not a whole number')
GetCurrentRegion = function() return 1 end

-- The build is read when the row is stamped: a client update after load stamps the new build.
GetBuildInfo = function() return '1.60.1', '71542' end
window('Creature-0-1-2-3-307-0000000001', 2589)
assert(last().sourceNpcId == 307 and last().clientBuild == '1.60.1.71542' and last().region == 'US', 'build after update')
GetBuildInfo = function() return '1.60.1', '70450' end

-- Nothing else is added to a loot row, and no other kind is stamped.
for _, row in ipairs(rows()) do assert(row.realm == nil and row.ruleset == nil) end
assert(Everloot:Store('quest', { questId = 1, action = 'accept' }))
local quest = EverlootDB.records.quest[1]
assert(quest.clientBuild == nil and quest.region == nil, 'a quest row is not stamped')
EverlootDB.records.quest = nil
assert(#rows() == 13, #rows())
""")
assert check_all(lua) == {"loot": 13}, check_all(lua)

# A client with no GetBuildInfo: the build is left out, the region is still stamped.
lua = runtime(False)
lua.execute("""
assert(EverlootDB.clientBuild == nil)
window('Creature-0-1-2-3-299-0000000001', 2589)
assert(last().sourceNpcId == 299 and last().clientBuild == nil and last().region == 'US')
""")
assert check_all(lua) == {"loot": 1}, check_all(lua)
print("loot_build_contract: PASS")
