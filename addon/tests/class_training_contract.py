"""Class training (#1937): what a class trainer lists is remembered for the characters of that class, and after a
level-up, once combat ends, a window lists the remembered skills this character can now train and doesn't know.

Acceptance (issue #1937):
1. A class trainer's window stores each spell with its rank, required level, cost and the trainer last seen.
2. A profession trainer stores nothing here; a row without a spell ID is skipped, never matched by name.
3. A level-up lists exactly the unknown skills at or below the new level, with their total cost.
4. A level-up in combat waits until combat ends.
5. With nothing remembered no window opens, and /everloot training says to visit the trainer once.
6. With the Helpers option off nothing is stored and nothing opens.
Throughout: no record kind is added, and nothing trains, buys, targets, moves, casts or touches the action bars.
"""
import re

from window_world import fresh, root

API = """
forbidden = {}
local function trap(name) return function() forbidden[#forbidden + 1] = name end end
for _, name in ipairs({ 'BuyTrainerService', 'SelectTrainerService', 'CloseTrainer', 'SetTrainerServiceTypeFilter',
  'LearnSkill', 'CastSpellByName', 'CastSpellByID', 'TargetUnit', 'InteractUnit', 'MoveForwardStart', 'PickupSpell',
  'PlaceAction', 'ClearCursor', 'MoveToTrainer' }) do
  _G[name] = trap(name)
end

-- Trainer window, in the order the client's trainer window reads: name, serviceType, texture, reqLevel, subText,
-- category; then this test's own skill requirement, its rank, the cost and the spell ID behind the service link.
services = {
  {'Shaman', 'header', nil, 0, '', ''},
  {'Lightning Bolt', 'available', 'icon', 24, 'Rank 4', 'Shaman', nil, nil, 1800, 915},
  {'Healing Wave', 'available', 'icon', 22, 'Rank 4', 'Shaman', nil, nil, 1600, 913},
  {'Earth Shock', 'used', 'icon', 14, 'Rank 2', 'Shaman', nil, nil, 900, 8044},
  {'Chain Lightning', 'unavailable', 'icon', 32, 'Rank 1', 'Shaman', nil, nil, 7000, 421},
  {'Mystery Lesson', 'available', 'icon', 20, '', 'Shaman', nil, nil, 500, nil},
}
tradeskill = false
IsTradeskillTrainer = function() return tradeskill end
GetNumTrainerServices = function() return #services end
GetTrainerServiceInfo = function(i) local s = services[i]; return s[1], s[2], s[3], s[4], s[5], s[6] end
GetTrainerServiceSkillReq = function(i) local s = services[i]; if s[7] then return s[7], s[8], true end end
GetTrainerServiceCost = function(i) return services[i][9] or 0, false end
GetTrainerServiceItemLink = function(i)
  local s = services[i]
  if s and s[10] then return '|cff71d5ff|Hspell:' .. s[10] .. '|h[' .. s[1] .. ']|h|r' end
end
GetRealZoneText = function() return 'Orgrimmar' end
GetSubZoneText = function() return 'Valley of Wisdom' end
UnitGUID = function(unit)
  if unit == 'npc' then return 'Creature-0-1-1-1-3344-0000ABCDEF' end
  if unit == 'player' then return 'Player-1-0000EV1D' end
end
local name = UnitName
UnitName = function(unit) if unit == 'npc' then return 'Kardris Dreamseeker' end return name(unit) end
knownSpells = { [8044] = true }
IsPlayerSpell = function(id) return knownSpells[id] == true end
combat = false
InCombatLockdown = function() return combat end
level = 24
UnitLevel = function() return level end
"""

FILES = ("modules/crafting_plan.lua", "modules/professions.lua", "modules/class_training.lua")


def world(saved="nil"):
    lua = fresh(saved, API, window=False, extra=FILES)
    lua.execute("""
    recordsBefore = {}
    for kind in pairs(EverlootDB.records or {}) do recordsBefore[#recordsBefore + 1] = kind end
    function window() return _G.EverlootClassTraining end
    function opened() local w = window(); return w ~= nil and w:IsShown() end
    function training() SlashCmdList.EVERLOOT('training') end
    """)
    return lua


def finish(lua, professions_recorded=False):
    """`professions_recorded`: professions.lua was meant to record recipes from this trainer window itself."""
    lua.execute("""
    assert(#forbidden == 0, 'forbidden call: ' .. table.concat(forbidden, ','))
    assert(EverlootDB.records == nil or EverlootDB.records.class_training == nil, 'class training is not a record kind')
    """)
    if not professions_recorded:
        lua.execute("""
        local after = {}
        for kind in pairs(EverlootDB.records or {}) do after[#after + 1] = kind end
        assert(#after == #recordsBefore, 'class training added a record kind')
        """)


# Nothing in the module's code (comments aside) writes records, uploads or drives the character.
SOURCE = re.sub(r"--[^\n]*", "", (root / "modules" / "class_training.lua").read_text(encoding="utf-8"))
for word in ("records", "Record(", "upload", "Upload", "BuyTrainerService", "CastSpell", "TargetUnit", "PlaceAction",
             "SetTrainerServiceTypeFilter", "SecureActionButtonTemplate"):
    assert word not in SOURCE, f"class_training.lua must not use {word}"


# 1. A class trainer's window stores spells with rank, level, cost and the trainer last seen.
lua = world()
lua.execute("""
assert(not opened(), 'nothing opens before a level-up')
fire('TRAINER_SHOW')
local data = EverlootDB.classTraining and EverlootDB.classTraining.SHAMAN
assert(data, 'stored under the class file name')
local bolt = data.spells[915]
assert(bolt and bolt.name == 'Lightning Bolt' and bolt.rank == 'Rank 4' and bolt.level == 24 and bolt.cost == 1800,
  'spell stored with rank, level and cost')
assert(bolt.status == 'available' and bolt.trainerNpcId == 3344 and bolt.at == now, 'status, trainer and time kept')
assert(data.spells[8044].status == 'used' and data.spells[421].level == 32, 'every listed spell is kept')
local count = 0
for _ in pairs(data.spells) do count = count + 1 end
-- 2. The header and the row without a spell ID are skipped: never stored by name.
assert(count == 4, 'four spells, got ' .. count)
assert(data.trainer.name == 'Kardris Dreamseeker' and data.trainer.npcId == 3344, 'trainer kept')
assert(data.trainer.zone == 'Orgrimmar' and data.trainer.subzone == 'Valley of Wisdom', 'trainer place kept')
assert(not opened(), 'visiting a trainer opens nothing')
-- A later visit updates what changed.
services[2][9] = 2000
fire('TRAINER_UPDATE')
assert(EverlootDB.classTraining.SHAMAN.spells[915].cost == 2000, 'update refreshes the cost')
""")
finish(lua)

# 2. A profession trainer and profession rows store nothing.
lua = world()
lua.execute("""
tradeskill = true
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'a profession trainer stores nothing')
tradeskill = false
for i = 2, #services do services[i][7], services[i][8] = 'Alchemy', 50 end
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'rows that need a profession are not class training')
""")
finish(lua, professions_recorded=True)

# 3. A level-up lists exactly the unknown skills at or below the new level, with their total.
lua = world()
lua.execute("""
fire('TRAINER_SHOW')
fire('PLAYER_LEVEL_UP', 24)
assert(opened(), 'the window opens after a level-up with skills due')
local w = window()
assert(w.summary.text == '2 skills, ' .. Everloot.Coins(1800 + 1600) .. ' total', 'summary: ' .. tostring(w.summary.text))
local list = w.list.text
assert(list:find('New at level 24', 1, true) and list:find('Lightning Bolt (Rank 4)', 1, true), list)
assert(list:find('Still to train', 1, true) and list:find('Healing Wave (Rank 4)', 1, true), list)
assert(not list:find('Earth Shock', 1, true), 'a known spell is not listed')
assert(not list:find('Chain Lightning', 1, true), 'a spell above this level is not listed')
assert(list:find('Lightning Bolt', 1, true) < list:find('Healing Wave', 1, true), 'new skills come first')
assert(w.hint.text == 'Last seen: Kardris Dreamseeker, Valley of Wisdom, Orgrimmar (seen by your characters)', w.hint.text)
-- Known spells drop out; a missing cost makes the total a floor.
w:Hide()
knownSpells[913] = true
EverlootDB.classTraining.SHAMAN.spells[915].cost = nil
fire('PLAYER_LEVEL_UP', 24)
assert(window().summary.text == '1 skill, at least ' .. Everloot.Coins(0) .. ' total', window().summary.text)
assert(window().list.text:find('cost unknown', 1, true), 'a missing cost says so')
-- Everything known: nothing opens on a level-up.
window():Hide()
knownSpells[915] = true
fire('PLAYER_LEVEL_UP', 24)
assert(not opened(), 'nothing due, nothing opens')
-- No spell-known call answers: the trainer's own "used" status is the evidence.
IsPlayerSpell = nil
local due = Everloot.ClassTraining.Due(24)
assert(due.count == 2, 'without a known-spell call only spells the trainer marked used count as known')
-- That "used" belongs to the character who saw it: an alt of the same class who never visited still has it due.
local guid = UnitGUID
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000A17A' end return guid(unit) end
assert(Everloot.ClassTraining.Due(24).count == 3, 'another character does not inherit a learned rank')
UnitGUID = guid
""")
finish(lua)

# 3b. Every due skill is reachable: 25 due rows, 25 listed, nothing cut to "and N more".
lua = world()
lua.execute("""
for i = 1, 23 do services[#services + 1] = {'Lesson ' .. i, 'available', 'icon', 10, 'Rank 1', 'Shaman', nil, nil, 100, 5000 + i} end
fire('TRAINER_SHOW')
fire('PLAYER_LEVEL_UP', 24)
local w = window()
assert(w.summary.text:find('^25 skills'), w.summary.text)
local list = w.list.text
local rows = 0
for line in list:gmatch('[^\\n]+') do if line:find('^  ') then rows = rows + 1 end end
assert(rows == 25, 'all 25 due skills listed, got ' .. rows)
assert(not list:find('more', 1, true), 'nothing hidden behind "more"')
assert(w.scroll and w.listChild, 'the list sits in a scroll frame')
""")
finish(lua)

# 2b. Pet trainers and windows the client can't classify store nothing; an unreadable profession check skips the row.
lua = world()
lua.execute("""
Enum = Enum or {}
Enum.TrainerType = { General = 0, TalentsObsolete = 1, Tradeskills = 2, Pet = 3 }
trainerType = 3
C_Trainer = { GetTrainerType = function() return trainerType end }
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'a pet trainer stores nothing')
C_Trainer.GetTrainerType = function() error('not ready') end
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'a failed trainer-type read stores nothing')
C_Trainer.GetTrainerType = function() return trainerType end
trainerType = 0
IsTradeskillTrainer = function() error('not ready') end
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'a failed profession-trainer read stores nothing')
IsTradeskillTrainer = function() return tradeskill end
local skillReq = GetTrainerServiceSkillReq
GetTrainerServiceSkillReq = function(i) if i == 2 then error('not ready') end return skillReq(i) end
fire('TRAINER_SHOW')
local spells = EverlootDB.classTraining.SHAMAN.spells
assert(spells[915] == nil and spells[913] ~= nil, 'a row whose profession check fails is skipped, the rest kept')
""")
finish(lua)

# 4. A level-up in combat waits until combat ends.
lua = world()
lua.execute("""
fire('TRAINER_SHOW')
combat = true
fire('PLAYER_LEVEL_UP', 24)
assert(not opened(), 'nothing opens in combat')
combat = false
fire('PLAYER_REGEN_ENABLED')
assert(opened(), 'the window opens once combat ends')
window():Hide()
fire('PLAYER_REGEN_ENABLED')
assert(not opened(), 'it opens once per level-up, not on every combat end')
-- Turned off while a level-up waits: the queued window is dropped, not shown on a later combat end.
combat = true
fire('PLAYER_LEVEL_UP', 24)
EverlootDB.toggles = EverlootDB.toggles or {}
EverlootDB.toggles.class_training = false
combat = false
fire('PLAYER_REGEN_ENABLED')
assert(not opened(), 'off: nothing opens')
EverlootDB.toggles.class_training = nil
fire('PLAYER_REGEN_ENABLED')
assert(not opened(), 'on again: the stale level-up does not open on an unrelated combat end')
""")
finish(lua)

# 5. With nothing remembered no window opens; the command says to visit the trainer.
lua = world()
lua.execute("""
fire('PLAYER_LEVEL_UP', 24)
assert(not opened(), 'nothing remembered, nothing opens')
training()
assert(said('Visit your class trainer once and Everloot will remember what they teach.'), 'the command explains')
assert(not opened(), 'the command opens nothing without data')
fire('TRAINER_SHOW')
printed = {}
training()
assert(opened(), '/everloot training opens the window for the current level')
-- Another class's memory is not this character's.
EverlootDB.classTraining.MAGE = EverlootDB.classTraining.SHAMAN
EverlootDB.classTraining.SHAMAN = nil
window():Hide()
training()
assert(not opened() and said('Visit your class trainer once'), 'memory is per class')
SlashCmdList.EVERLOOT('help')
assert(said('/everloot training', 1, true), 'help lists the command')
""")
finish(lua)

# 6. With the option off nothing is stored and nothing opens; turning it on works at once.
lua = world("{ toggles = { class_training = false } }")
lua.execute("""
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'off stores nothing')
EverlootDB.classTraining = { SHAMAN = { trainer = { name = 'Kardris Dreamseeker' },
  spells = { [915] = { spellId = 915, name = 'Lightning Bolt', level = 24, cost = 1800 } } } }
fire('PLAYER_LEVEL_UP', 24)
assert(not opened(), 'off opens nothing after a level-up')
training()
assert(not opened() and said('class training is off'), 'off: the command says how to turn it on')
local row
for _, r in ipairs(Everloot.Options.ROWS) do if r.key == 'class_training' then row = r end end
assert(row and row.group == 'helpers' and row.live and not row.field, 'a live Helpers switch')
EverlootDB.toggles.class_training = nil
fire('PLAYER_LEVEL_UP', 24)
assert(opened(), 'on again: applies at once')
""")
finish(lua)

# A malformed client answer never breaks the trainer window or stores junk.
lua = world()
lua.execute("""
GetTrainerServiceInfo = function() error('not ready') end
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'an erroring client stores nothing')
GetNumTrainerServices = function() return -1 end
fire('TRAINER_SHOW')
assert(EverlootDB.classTraining == nil, 'a nonsense count stores nothing')
""")
finish(lua)

print("Lua 5.1 class training: class trainer spells remembered per class with rank, level, cost and trainer; "
      "profession trainers, profession rows and rows without a spell ID skipped; a level-up lists exactly the "
      "unknown skills with their total and waits for combat to end; no data opens nothing and the command explains; "
      "off stores and opens nothing; no record kind and no trainer, cast, target, move or action bar calls")
