"""Run with: uv run --with lupa --with jsonschema python addon/tests/instance_loot_contract.py

Instance context on loot windows. A window opened inside a dungeon or raid carries the instance's map id
(`instanceMapId`) and the encounter in progress, or the one killed there within the last two minutes
(`encounterId`); a window outdoors carries neither. ENCOUNTER_START reads the boss1..boss5 units' GUIDs, and their
creature ids go into that encounter's row (`npcIds`) at ENCOUNTER_END. A GUID the client keeps secret, a missing
unit, a player in a boss slot or an erroring UnitGUID read as nothing. None of this waits on E.RUN_RECORDS.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime
from protocol_schema import check_all

STUBS = """
NOW_T = 1000000
date = function() return '2026-12-04T00:00:00Z' end
time = function() return NOW_T end
GetTime = function() return NOW_T end
print = function() end
SlashCmdList = {}
CreateFrame = function() return {
 RegisterEvent=function(self, name) registered = registered or {}; registered[name] = true end,
 SetScript=function(self, _, f) self.onEvent=f end,
 HookScript=function(self, _, f) self.hooks=self.hooks or {}; table.insert(self.hooks,f) end
} end
OUTSIDE = { 'Westfall', 'none', 0, '', 0, 0, false, 0 }
DEADMINES = { 'The Deadmines', 'party', 1, 'Normal', 5, 0, false, 36 }
ONYXIA = { "Onyxia's Lair", 'raid', 9, '40 Player', 40, 0, false, 249 }
instance = OUTSIDE
GetInstanceInfo = function() return unpack(instance, 1, 10) end
bosses = {}
UnitGUID = function(unit) return bosses[unit] end
slots = {}
GetNumLootItems = function() return #slots end
GetLootSlotLink = function(i) return slots[i].link end
GetLootSlotInfo = function(i) return 'icon', 'x', slots[i].count or 1 end
GetLootSlotType = function() return 1 end
GetLootSourceInfo = function(i) return unpack(slots[i].sources) end
"""

root = Path(__file__).parents[1]
lua = LuaRuntime()
lua.execute(STUBS)
for file in ["core.lua", "modules/openworld.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))
lua.execute("""
assert(Everloot.RUN_RECORDS == false, 'the context works with pull recording off')
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
assert(registered.ENCOUNTER_START and registered.ENCOUNTER_END, 'both encounter events are read on every build')
function event(name, ...) for _, hook in ipairs(Everloot.frame.hooks) do hook(nil, name, ...) end end
function rows(kind) return EverlootDB.records[kind or 'loot'] or {} end
function last(kind) local r = rows(kind); return r[#r] end
local serial = 0
function window(npcId, itemId)
  serial = serial + 1
  local guid = 'Creature-0-1-2-3-' .. npcId .. '-' .. string.format('%010d', serial)
  slots = { { link = 'item:' .. itemId, sources = { guid, 1 } } }
  event('LOOT_OPENED')
  event('LOOT_CLOSED')
  return last()
end

-- Outdoors: neither field.
local w = window(299, 2589)
assert(w.instanceMapId == nil and w.encounterId == nil, 'an outdoor window carries no instance context')
assert(w.mapId == nil, 'the stubs give no map position')

-- Inside, before any pull: the instance's map id alone.
instance = DEADMINES
w = window(657, 2589)
assert(w.instanceMapId == 36 and w.encounterId == nil, 'trash inside: the map id, no encounter')

-- A pull: boss1 a creature, boss2 secret, boss3 a player, boss4 the same creature again, boss5 missing.
issecretvalue = function(v) return v == 'SECRET' end
bosses = { boss1 = 'Creature-0-1-2-3-644-0000000001', boss2 = 'SECRET', boss3 = 'Player-4242-00000001',
  boss4 = 'Vehicle-0-1-2-3-644-0000000002' }
event('ENCOUNTER_START', 1144, "Rhahk'zor", 1, 5)
bosses = {}
w = window(1729, 2589)
assert(w.instanceMapId == 36 and w.encounterId == 1144, 'a window during the fight carries its encounter')
NOW_T = NOW_T + 60
event('ENCOUNTER_END', 1144, "Rhahk'zor", 1, 5, 1)
local e = last('encounter')
assert(e.encounterId == 1144 and e.npcIds and #e.npcIds == 1 and e.npcIds[1] == 644, 'the boss units fill npcIds, once each')

-- The boss is looted after ENCOUNTER_END: the kill of the last two minutes.
NOW_T = NOW_T + 30
w = window(644, 5187)
assert(w.instanceMapId == 36 and w.encounterId == 1144, 'the boss corpse carries the kill')
NOW_T = NOW_T + 91
w = window(657, 2589)
assert(w.instanceMapId == 36 and w.encounterId == nil, 'two minutes after the kill: the map id alone')

-- A wipe ends the fight and is no kill.
event('ENCOUNTER_START', 1145, 'Sneed', 1, 5)
NOW_T = NOW_T + 40
event('ENCOUNTER_END', 1145, 'Sneed', 1, 5, 0)
e = last('encounter')
assert(e.encounterId == 1145 and e.npcIds == nil, 'no readable boss unit: no npcIds')
w = window(657, 2589)
assert(w.encounterId == nil, 'a wipe is not a kill')

-- Every boss GUID secret, or UnitGUID failing: the fields stay nil and nothing errors.
bosses = { boss1 = 'SECRET', boss2 = 'SECRET' }
event('ENCOUNTER_START', 1146, 'Gilnid', 1, 5)
event('ENCOUNTER_END', 1146, 'Gilnid', 1, 5, 1)
assert(last('encounter').encounterId == 1146 and last('encounter').npcIds == nil, 'secret GUIDs leave npcIds nil')
local realGuid = UnitGUID
UnitGUID = function() error('unavailable') end
event('ENCOUNTER_START', 1147, 'Mr. Smite', 1, 5)
event('ENCOUNTER_END', 1147, 'Mr. Smite', 1, 5, 1)
assert(last('encounter').encounterId == 1147 and last('encounter').npcIds == nil, 'an erroring UnitGUID leaves npcIds nil')
UnitGUID = realGuid
bosses = {}

-- A boss unit that appears only by ENCOUNTER_END still counts; the units the event names come first.
event('ENCOUNTER_START', 1148, 'Captain Greenskin', 1, 5)
bosses = { boss1 = 'Creature-0-1-2-3-647-0000000001' }
event('ENCOUNTER_END', 1148, 'Captain Greenskin', 1, 5, 1, { { creatureID = 646 } })
e = last('encounter')
assert(#e.npcIds == 2 and e.npcIds[1] == 646 and e.npcIds[2] == 647, 'event units, then the boss units')
bosses = {}

-- A fight in another instance does not leak: an END for a different encounter clears it, and a new instance has none.
event('ENCOUNTER_START', 1149, 'Edwin VanCleef', 1, 5)
instance = ONYXIA
w = window(10184, 17067)
assert(w.instanceMapId == 249 and w.encounterId == nil, 'the Deadmines fight is not this instance')
instance = OUTSIDE
w = window(299, 2589)
assert(w.instanceMapId == nil and w.encounterId == nil, 'outdoors again: neither field')

-- A secret instance map id reads as nothing.
instance = { 'X', 'raid', 9, '', 40, 0, false, 'SECRET' }
issecretvalue = function(v) return v == 'SECRET' end
w = window(10184, 17068)
assert(w.instanceMapId == nil and w.encounterId == nil, 'an unreadable instance id: neither field')
""")
counts = check_all(lua)
assert counts.get("loot") == 9 and counts.get("encounter") == 5, counts
print("Lua 5.1 instance loot: map id and encounter on windows inside, none outside; boss units fill npcIds; secret values leave fields nil PASS")
