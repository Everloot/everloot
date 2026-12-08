"""Run with: uv run --with lupa --with jsonschema python addon/tests/quest_rewards_contract.py

The quest collector past the accept row (openworld.lua): the objectives read at accept, the item a quest was started
from, and the turn-in row with the experience, money, reputation and reward items the reward window gave. Against
Forever's client as its UI code reads it (QuestLogDocumentation.lua, QuestInfo.lua, QuestFrame.lua): QUEST_ACCEPTED
carries only the quest id, QUEST_DETAIL carries questStartItemID, QUEST_TURNED_IN carries questID, xpReward and
moneyReward, and the reward window answers GetRewardXP, GetRewardMoney, GetNumQuestRewards/Choices and
GetQuestItemInfo.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime

lua = LuaRuntime()
lua.execute("""
now = 1000
date = function() return '2026-12-08T00:00:00Z' end
time = function() return 123456 end
GetTime = function() return now end
print = function() end
SlashCmdList = {}
CreateFrame = function() return {
 RegisterEvent=function() end,
 SetScript=function(self, _, f) self.onEvent=f end,
 HookScript=function(self, _, f) self.hooks=self.hooks or {}; table.insert(self.hooks,f) end
} end
-- hooksecurefunc as the game has it: the hook runs after the original with the same arguments.
hooked = {}
hooksecurefunc = function(a, b, c)
 local owner, name, fn = a, b, c
 if type(a) == 'string' then owner, name, fn = _G, a, b end
 local original = owner[name]
 owner[name] = function(...) local r = original(...); fn(...); return r end
 hooked[name] = true
end
SECRET = {}
issecretvalue = function(v) return SECRET[v] == true end
npcGuid = 'Creature-0-1-2-3-999-0000001'
UnitGUID = function() return npcGuid end
UnitName = function() return 'Marshal McBride' end
UnitLevel = function() return 10 end
UnitIsFriend = function() return true end
UnitCanAttack = function() return false end
UnitFactionGroup = function() return 'Alliance' end
C_Map = {GetBestMapForUnit=function() return 1429 end, GetPlayerMapPosition=function() return {x=.42,y=.61} end}
Enum = {QuestTag = {Group = 1, PvP = 41, Raid = 62, Dungeon = 81}}
log = {
 {title = 'Elwynn Forest', questID = 0, level = 0, suggestedGroup = 0, isHeader = true},
 {title = 'Wolves Across the Border', questID = 180, level = 6, suggestedGroup = 0, isHeader = false},
 {title = 'A Fishy Peril', questID = 181, level = 5, suggestedGroup = 0, isHeader = false},
 {title = 'A Letter', questID = 182, level = 5, suggestedGroup = 0, isHeader = false},
 {title = 'Sealed Orders', questID = 183, level = 7, suggestedGroup = 0, isHeader = false},
 {title = 'Stale Use', questID = 184, level = 7, suggestedGroup = 0, isHeader = false},
}
objectives = {
 [180] = {
  {text = 'Timber Wolf slain: 0/10', type = 'monster', finished = false, numFulfilled = 0, numRequired = 10},
  {text = 'Wolf Pelt: 0/5', type = 'item', finished = false, numFulfilled = 0, numRequired = 5},
  {text = 'Speak with Marshal Dughan', type = 'event', finished = false, numFulfilled = 0, numRequired = 0},
  {text = '', type = 'monster', finished = false, numFulfilled = 0, numRequired = 1},
  {text = 'Secret', type = SECRET, finished = false, numFulfilled = 0, numRequired = 0},
 },
}
for i = 1, 10 do objectives[181] = objectives[181] or {}; objectives[181][i] = {text = 'Objective ' .. i .. ': 0/' .. i, type = 'object'} end
C_QuestLog = {
 GetInfo = function(i) return log[i] end,
 GetLogIndexForQuestID = function(id) for i, q in ipairs(log) do if q.questID == id and not q.isHeader then return i end end end,
 GetQuestObjectives = function(id) return objectives[id] end,
 GetQuestTagInfo = function() return nil end,
}
currentQuest = nil
GetQuestID = function() return currentQuest end
C_Container = {
 UseContainerItem = function() end,
 GetContainerItemID = function(bag, slot) return ({[1] = 5000, [2] = 5001})[slot] end,
}
C_Item = {GetItemInfoInstant = function(name) return ({['Sealed Orders'] = 6001})[name] end}
UseItemByName = function() end
-- The reward window.
rewardXP, rewardMoney = 450, 1250
GetRewardXP = function() return rewardXP end
GetRewardMoney = function() return rewardMoney end
GetNumQuestRewards = function() return 1 end
GetNumQuestChoices = function() return 2 end
GetQuestItemInfo = function(kind, i)
 if kind == 'reward' then return 'Wolf Cloak', 'icon', 1, 1, true, 2000 end
 if i == 1 then return 'Blade', 'icon', 1, 2, true, 3000 end
 return 'Mace', 'icon', 1, 2, true, nil
end
GetQuestItemLink = function(kind, i) if kind == 'choice' and i == 2 then return '|cffffffff|Hitem:3001::::::::6:::::|h[Mace]|h|r' end end
-- The mainline signatures take the quest id; the quest is never selected in the log for the read.
GetNumQuestLogRewardFactions = function(id) assert(id == 180, 'asked by quest id'); return 2 end
GetQuestLogRewardFactionInfo = function(i, id) assert(id == 180, 'asked by quest id'); return 72, 250 end
C_Reputation = {GetFactionDataByID = function(id) return ({[72] = {name = 'Stormwind'}})[id] end}
""")
root = Path(__file__).parents[1]
for file in ["core.lua", "modules/openworld.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))
lua.execute("""
Everloot.frame.onEvent(nil,'ADDON_LOADED','Everloot')
local function event(name, ...) for _, hook in ipairs(Everloot.frame.hooks) do hook(nil, name, ...) end end
local function quests() return EverlootDB.records.quest or {} end
assert(hooked.UseContainerItem and hooked.UseItemByName, 'item uses are hooked after the game functions')

-- Objectives at accept: the game's own lines, type and count; an empty line and a secret type are left out.
event('QUEST_ACCEPTED', 180)
local accepted = quests()[1]
assert(accepted and accepted.questId == 180 and accepted.giverNpcId == 999, 'the accept row is as before')
assert(#accepted.objectives == 4, 'four readable objectives: ' .. tostring(#accepted.objectives))
assert(accepted.objectives[1].text == 'Timber Wolf slain: 0/10' and accepted.objectives[1].type == 'monster' and accepted.objectives[1].needed == 10)
assert(accepted.objectives[2].needed == 5 and accepted.objectives[2].type == 'item')
assert(accepted.objectives[3].text == 'Speak with Marshal Dughan' and accepted.objectives[3].needed == nil, 'no count, no needed')
assert(accepted.objectives[4].text == 'Secret' and accepted.objectives[4].type == nil, 'a secret type is left out, the line stays')
-- The count comes from the line when the API gives none, and at most 8 objectives are kept.
event('QUEST_ACCEPTED', 181)
local second = quests()[2]
assert(#second.objectives == 8 and second.objectives[3].needed == 3 and second.objectives[8].type == 'object', 'capped at 8, count from x/y')

-- Started from an item. An NPC holding the window: its quest, whatever was used before.
C_Container.UseContainerItem(0, 1)
currentQuest = 182
event('QUEST_DETAIL')
event('QUEST_ACCEPTED', 182)
assert(quests()[3].giverNpcId == 999 and quests()[3].giverItemId == nil, 'an NPC window gives no item start')
EverlootDB.questSeen['182:alliance'] = nil; table.remove(quests())
-- No NPC, an item used just before: the item started it.
npcGuid = nil
C_Container.UseContainerItem(0, 1)
now = 1002
event('QUEST_DETAIL')
event('QUEST_ACCEPTED', 182)
assert(quests()[3].giverItemId == 5000 and quests()[3].giverNpcId == nil, 'the used item is the giver')
-- Forever sends the item with QUEST_DETAIL itself; nothing used, and the window may open long after.
currentQuest = 183
event('QUEST_DETAIL', 6000)
now = 1100
event('QUEST_ACCEPTED', 183)
assert(quests()[4].giverItemId == 6000, 'questStartItemID names the item')
-- A use more than 3 seconds before the window, with no item in the event: no giver at all.
UseItemByName('Sealed Orders')
now = 1104
currentQuest = 184
event('QUEST_DETAIL')
event('QUEST_ACCEPTED', 184)
assert(quests()[5].giverItemId == nil and quests()[5].giverNpcId == nil, 'a stale item use names nothing')
npcGuid = 'Creature-0-1-2-3-999-0000001'

-- Turn-in: the reward window is read at QUEST_COMPLETE, the row stored at QUEST_TURNED_IN with the event's own xp
-- and money, which win over the window's.
local before = #quests()
currentQuest = 180
event('QUEST_COMPLETE')
assert(#quests() == before, 'the window alone stores nothing')
event('QUEST_TURNED_IN', 180, 500, 1300)
local turnIn = quests()[before + 1]
assert(turnIn and turnIn.questId == 180 and turnIn.title == 'Wolves Across the Border' and turnIn.level == 6, 'the turn-in row names the quest')
assert(turnIn.turnInNpcId == 999 and turnIn.giverNpcId == nil, 'the NPC holding the window is the turn-in')
assert(turnIn.xp == 500 and turnIn.copper == 1300, 'the event values win: ' .. tostring(turnIn.xp) .. ' ' .. tostring(turnIn.copper))
assert(#turnIn.rewardItemIds == 1 and turnIn.rewardItemIds[1] == 2000, 'the reward item from GetQuestItemInfo')
assert(#turnIn.choiceItemIds == 2 and turnIn.choiceItemIds[1] == 3000 and turnIn.choiceItemIds[2] == 3001, 'choices by id, then by link')
assert(#turnIn.reputation == 1 and turnIn.reputation[1].factionId == 72 and turnIn.reputation[1].amount == 250 and turnIn.reputation[1].name == 'Stormwind', 'reputation once per faction, named')
assert(turnIn.objectives == nil, 'the turn-in row carries no objectives')
event('QUEST_TURNED_IN', 180, 500, 1300)
assert(#quests() == before + 1, 'a second turn-in of the same quest adds nothing')
-- The window's values stand in when the event gives none.
EverlootDB.questTurnedIn = {}
event('QUEST_COMPLETE')
event('QUEST_TURNED_IN', 180, SECRET, nil)
assert(quests()[before + 2].xp == 450 and quests()[before + 2].copper == 1250, 'the window values when the event gives none')
-- Every reward read unreadable: no row.
GetRewardXP, GetRewardMoney, GetNumQuestRewards, GetNumQuestChoices, GetNumQuestLogRewardFactions = nil, nil, nil, nil, nil
C_QuestOffer = nil
currentQuest = 181
event('QUEST_COMPLETE')
event('QUEST_TURNED_IN', 181, SECRET, SECRET)
assert(#quests() == before + 2, 'nothing readable, nothing stored')
-- A turn-in with no window read before it stores nothing either.
event('QUEST_TURNED_IN', 182, 100, 100)
assert(#quests() == before + 2, 'no window, no row')
""")
from protocol_schema import check_all  # noqa: E402

counts = check_all(lua)
assert counts["quest"] == 7, counts
print("Lua 5.1 quest rewards: objectives at accept, item starts (event id, recent use, NPC window, stale use), turn-in xp/money/reputation/items, unreadable reads passed")
