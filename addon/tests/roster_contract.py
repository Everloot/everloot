"""Run with: uv run --with lupa --with jsonschema python addon/tests/roster_contract.py"""
import re
from pathlib import Path
from lupa.lua51 import LuaRuntime
from window_world import fresh

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\roster.lua" in toc and toc.index("modules\\roster.lua") > toc.index("modules\\gold.lua"), "roster loads after gold"
source = (root / "modules/roster.lua").read_text(encoding="utf-8")
assert "E:Store(" not in source, "the roster is not a record"
assert not re.search(r"records\s*[\[\.]", source), "the roster never touches EverlootDB.records"

lua = LuaRuntime()
lua.execute("""
date = function() return '2026-11-07T00:00:00Z' end
local clock = 5000
time = function() clock = clock + 1; return clock end
print = function() end
SlashCmdList = {}
CreateFrame = function() return {
 RegisterEvent=function() end,
 SetScript=function(self, _, f) self.onEvent=f end,
 HookScript=function(self, _, f) self.hooks=self.hooks or {}; table.insert(self.hooks,f) end
} end
UnitName = function() return 'Thrall' end
GetRealmName = function() return 'Test Realm' end
UnitGUID = function(unit) assert(unit == 'player'); return 'Player-4242-0ABCDEF1' end
UnitClass = function() return 'Shaman', 'SHAMAN', 7 end
level = 42
UnitLevel = function() return level end
UnitRace = function() return 'Orc' end
UnitXP = function() return 300 end
UnitXPMax = function() return 1000 end
GetXPExhaustion = function() return 200 end
GetRealZoneText = function() return 'Durotar' end
GetBindLocation = function() return 'Razor Hill' end
UnitResistance = function(unit, school) assert(unit == 'player' and school == 2); return 14, 0, 0, 0 end
UnitFactionGroup = function() return 'Horde', 'Horde' end
money = 1234567
GetMoney = function() return money end
GetProfessions = function() return 3, nil, 5, nil, nil end
GetProfessionInfo = function(i)
 if i == 3 then return 'Mining', 136248, 75, 150, 0, 0, 186, 0, 0, 0, 'Mining' end
 if i == 5 then return 'Cooking', 133971, 30, 75, 0, 0, 185, 0, 0, 0, 'Cooking' end
end
""")
for file in ["core.lua", "modules/gold.lua", "modules/roster.lua", "modules/completion.lua", "modules/options.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))
lua.execute("""
function boot(toggles)
 EverlootDB = toggles and { toggles = toggles } or nil
 Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
end
function event(name, ...)
 for _, hook in ipairs(Everloot.frame.hooks) do hook(nil, name, ...) end
end
boot()
local E, R = Everloot, Everloot.Roster
assert(R and E.CharacterKey, 'the roster and the shared key exist')
assert(EverlootDB.toggles.roster == true, 'on by default')

-- The key is the completion module's key: one formula.
local key, class, lvl = E.CharacterKey()
assert(key and #key == 8 and key:find('^%x+$') and class == 'SHAMAN' and lvl == 42, 'key, class token, level')
local ckey, cclass, clvl = E.Completion.Identity()
assert(ckey == key and cclass == class and clvl == lvl, 'C.Identity returns what E.CharacterKey does')
assert(E.CharacterKey() ~= nil and not key:find('Thrall'), 'opaque')

-- Login: one row, the player's own facts.
event('PLAYER_ENTERING_WORLD')
assert(R.Current() == key, 'Current is this character')
local rows = R.Rows()
assert(#rows == 1, 'one row')
local r = rows[1]
assert(r.key == key and r.name == 'Thrall' and r.realm == 'Test Realm' and r.class == 'SHAMAN' and r.level == 42 and r.faction == 'Horde', 'identity fields')
assert(r.xp == 300 and r.xpMax == 1000 and r.rested == 200, 'XP progress and rested snapshot')
assert(r.race == 'Orc' and r.zone == 'Durotar' and r.bind == 'Razor Hill', 'character details')
assert(r.fireResistance.value == 0 and r.fireResistance.observedAt > 0, 'records the native effective fire value, including zero')
GetXPExhaustion = function() return nil end
event('UPDATE_EXHAUSTION')
assert(R.Rows()[1].rested == 0, 'rested clears when consumed')
assert(r.copper == 1234567 and r.peakCopper == 1234567, 'gold read at login')
assert(#r.professions == 2 and r.professions[1].name == 'Mining' and r.professions[1].icon == 136248
  and r.professions[1].rank == 75 and r.professions[1].maxRank == 150 and r.professions[2].name == 'Cooking', 'professions')
assert(type(r.lastSeen) == 'number', 'lastSeen is time()')
assert(EverlootDB.roster[key].key == nil and EverlootDB.roster[key].name == 'Thrall', 'stored without the key field')
assert(EverlootDB.records.roster == nil, 'no roster record kind')

-- Durability samples use the native events, include every base slot, and keep zero distinct from unknown.
local conditionReads, combat, secret = 0, false, false
GetAverageItemLevel = function() return 20, 20 end
GetInventoryItemID = function(unit, slot)
 assert(unit == 'player')
 conditionReads = conditionReads + 1
 if slot == 1 then return 300 end
 if slot == 2 and secret then return 'restricted' end
 if slot == 17 then return 400 end
end
GetInventoryItemDurability = function(slot) if slot == 1 then return 0, 40 end end
GetInventoryItemLink = function() error('equipment capture does not read links') end
InCombatLockdown = function() return combat end
issecretvalue = function(v) return v == 'restricted' end
R.Update()
assert(conditionReads == 0 and not EverlootDB.roster[key].equipmentCondition, 'normal roster refresh does not scan slots')
event('UPDATE_INVENTORY_DURABILITY')
local sample = EverlootDB.roster[key].equipmentCondition
assert(sample.observedAt >= r.lastSeen and #sample.slots == 20 and conditionReads == 20)
for index, entry in ipairs(sample.slots) do assert(entry.slot == index - 1) end
assert(sample.slots[1].slot == 0 and not sample.slots[1].itemId and not sample.slots[1].current)
assert(sample.slots[2].itemId == 300 and sample.slots[2].current == 0 and sample.slots[2].maximum == 40)
assert(sample.slots[18].itemId == 400 and not sample.slots[18].current and not sample.slots[18].maximum)
secret = true; event('PLAYER_EQUIPMENT_CHANGED')
assert(EverlootDB.roster[key].equipmentCondition == sample, 'restricted identity never becomes an empty slot')
secret, combat = false, true
event('UPDATE_INVENTORY_DURABILITY')
assert(EverlootDB.roster[key].equipmentCondition == sample)
GetInventoryItemDurability = function(slot) if slot == 1 then return 23, 40 end end
combat = false; event('PLAYER_REGEN_ENABLED')
local repaired = EverlootDB.roster[key].equipmentCondition
assert(repaired.observedAt > sample.observedAt and repaired.slots[2].current == 23 and repaired.slots[2].maximum == 40)
event('PLAYER_REGEN_ENABLED')
assert(EverlootDB.roster[key].equipmentCondition == repaired, 'combat exit only rereads a deferred event')
GetServerTime = function() return repaired.observedAt - 60 end
event('UPDATE_INVENTORY_DURABILITY')
local serverSample = EverlootDB.roster[key].equipmentCondition
assert(serverSample.serverClock and serverSample.observedAt == repaired.observedAt - 60, 'cloud-eligible equipment uses game server time')
GetServerTime = nil
GetAverageItemLevel, GetInventoryItemID, GetInventoryItemDurability, GetInventoryItemLink, InCombatLockdown, issecretvalue = nil, nil, nil, nil, nil, nil

-- Level and money follow their events; the peak never drops.
level = 43; event('PLAYER_LEVEL_UP')
assert(R.Rows()[1].level == 43, 'level up')
money = 500; event('PLAYER_MONEY')
r = R.Rows()[1]
assert(r.copper == 500 and r.peakCopper == 1234567, 'copper follows, peak holds')
money = 2000000; event('PLAYER_MONEY')
assert(R.Rows()[1].peakCopper == 2000000, 'peak rises')

-- A skill change re-reads professions.
GetProfessionInfo = function(i)
 if i == 3 then return 'Mining', 136248, 100, 150 end
 if i == 5 then return 'Cooking', 133971, 30, 75 end
end
event('SKILL_LINES_CHANGED')
assert(R.Rows()[1].professions[1].rank == 100, 'profession rank updated')

-- Logout writes the rest of the row but keeps the profession list: the profession book reads empty while the
-- game tears the character down, and that read would replace the list the character really has.
level = 44
local readsAtLogout = GetProfessions
GetProfessions = function() return nil, nil, nil, nil, nil end
event('PLAYER_LOGOUT')
r = R.Rows()[1]
assert(r.level == 44, 'logout still writes the row')
assert(#r.professions == 2 and r.professions[1].rank == 100, 'an empty book at logout keeps the stored professions')
GetProfessions = readsAtLogout
-- The purse reads 0 at logout and in the first moments after login, as the profession book reads empty: a zero
-- that is not a money event keeps the stored balance, so the Home page and the Gold page keep every character's gold.
local kept = r.copper
assert(kept > 0, 'the row holds a balance before the logout read')
money = 0
event('PLAYER_LOGOUT'); r = R.Rows()[1]
assert(r.copper == kept, 'a zero purse at logout keeps the stored gold: ' .. tostring(r.copper))
event('PLAYER_ENTERING_WORLD'); r = R.Rows()[1]
assert(r.copper == kept, 'a zero purse right after login keeps the stored gold: ' .. tostring(r.copper))
event('PLAYER_MONEY'); r = R.Rows()[1]
assert(r.copper == 0, 'a money event to zero is the truth: ' .. tostring(r.copper))
money = kept
event('PLAYER_MONEY'); r = R.Rows()[1]
assert(r.copper == kept)

-- Rows sort by realm, then name; Forget removes one.
EverlootDB.roster['aaaaaaaa'] = { name = 'Zed', realm = 'Alpha', class = 'MAGE', level = 10 }
EverlootDB.roster['bbbbbbbb'] = { name = 'Amy', realm = 'Test Realm', class = 'MAGE', level = 10 }
rows = R.Rows()
assert(#rows == 3 and rows[1].name == 'Zed' and rows[2].name == 'Amy' and rows[3].name == 'Thrall', 'realm then name')
assert(rows[1].key == 'aaaaaaaa', 'key comes back on the row')
R.Forget('aaaaaaaa')
assert(#R.Rows() == 2 and EverlootDB.roster['aaaaaaaa'] == nil, 'Forget removes the row')
assert(E:Status():find('roster: ready', 1, true), 'Status has a roster line: ' .. E:Status())

-- No profession API: an empty list and a note, never an error.
boot()
GetProfessions = nil
event('PLAYER_ENTERING_WORLD')
r = Everloot.Roster.Rows()[1]
assert(#r.professions == 0, 'no API, no professions')
assert(Everloot:Status():find('professions: no API', 1, true), 'status says so: ' .. Everloot:Status())
GetProfessions = function() return 3, nil, 5, nil, nil end

-- Gold off: no copper is written.
boot({ gold = false })
event('PLAYER_ENTERING_WORLD'); event('PLAYER_MONEY')
r = Everloot.Roster.Rows()[1]
assert(r and r.copper == nil and r.peakCopper == nil, 'no gold fields when the gold module is off')

-- A missing value records nothing for that field, never a wrong one.
boot()
UnitFactionGroup = function() return nil end
event('PLAYER_ENTERING_WORLD')
r = Everloot.Roster.Rows()[1]
assert(r.faction == nil and r.name == 'Thrall', 'missing faction left out')
UnitFactionGroup = function() return 'Horde', 'Horde' end

-- A secret GUID: no key, no row.
boot()
issecretvalue = function(v) return v == 'Player-4242-0ABCDEF1' end
event('PLAYER_ENTERING_WORLD')
assert(Everloot.Roster.Current() == nil and #Everloot.Roster.Rows() == 0, 'no row without a readable key')
issecretvalue = nil

-- Roster off: nothing is written.
boot({ roster = false })
event('PLAYER_ENTERING_WORLD'); event('PLAYER_MONEY')
assert(EverlootDB.roster == nil, 'no roster table when off')

-- The options page lists it after Your gold.
local rowsByKey, order = {}, {}
for i, row in ipairs(Everloot.Options.ROWS) do rowsByKey[row.key] = row; order[row.key] = i end
assert(rowsByKey.roster and rowsByKey.roster.label == 'Your characters' and order.roster == order.gold + 1, 'options row after Your gold')
assert(rowsByKey.roster.text:find("Reload or log out to save quest progress and Onyxia entry", 1, true), 'local history is disclosed in the options')
""")
print("roster contract: PASS")

details = fresh("""{
  inventoryCapture = true,
  roster = { ['bbbbbbbb'] = { name = 'Other character', level = 35, professions = {} } },
  inventory = { ['bbbbbbbb'] = { bags = { complete = true, observedAt = 1000, items = {} } } },
}""", r"""
UnitGUID = function() return 'Player-1-00001234' end
questReads = 0
historyReads = 0
fighting = false
spellReads, actionReads, macroReads, currencyReads = 0, 0, 0, 0
Enum = { SpellBookSpellBank = { Player = 0 }, SpellBookItemType = { Spell = 1, FutureSpell = 2 } }
C_SpellBook = {
  GetNumSpellBookSkillLines = function() spellReads = spellReads + 1; return 2 end,
  GetSpellBookSkillLineInfo = function(line)
    if line == 1 then return { name = 'Shaman', itemIndexOffset = 0, numSpellBookItems = 3, offSpecID = 0 } end
    return { name = 'Off spec', itemIndexOffset = 3, numSpellBookItems = 1, offSpecID = 71 }
  end,
  GetSpellBookItemInfo = function(slot, bank)
    assert(bank == 0)
    if slot == 1 or slot == 2 then return { name = 'Sample Bolt', itemType = 1, spellID = 101, subName = 'Rank 2', isPassive = true } end
    if slot == 3 then return { name = 'Future Spell', itemType = 2, spellID = 102 } end
    error('off spec slot should not be read')
  end,
}
C_Spell = { GetSpellName = function(id) if id == 101 then return 'Sample Bolt' end end }
GetActionInfo = function(slot)
  actionReads = actionReads + 1
  if slot == 1 then return 'spell', 101 end
  if slot == 7 then return 'macro', 121 end
end
C_ActionBar = { GetActionText = function(slot) if slot == 7 then return 'Local macro' end end }
localTime = 100
GetTime = function() return localTime end
playedRequests, positionReads, auraReads = 0, 0, 0
RequestTimePlayed = function() playedRequests = playedRequests + 1 end
C_Map = {
  GetBestMapForUnit = function(unit) assert(unit == 'player'); return 777 end,
  GetPlayerMapPosition = function(id, unit)
    assert(id == 777 and unit == 'player'); positionReads = positionReads + 1
    return { GetXY = function() return 0, 0.5 end }
  end,
}
C_UnitAuras = { GetAuraDataByIndex = function(unit, index, filter)
  assert(unit == 'player')
  auraReads = auraReads + 1
  if filter == 'HELPFUL' and index == 1 then return { name = 'Test buff', applications = 2, expirationTime = 112, spellId = 120 } end
end }
C_MajorFactions = { GetMajorFactionProgressionInfo = function(id)
  assert(id == 2800)
  return { renownLevel = 5, renownReputationEarned = 0, renownLevelThreshold = 800, maxLevel = 14 }
end }
GetCurrentArenaSeason = function() return 2 end
GetStatistic = function(id) if id == 588 then return '1,200' end end
GetPersonalRatedInfo = function(bracket) if bracket == 1 then return 1601, 1680, 0 end return 0, 0, 0 end
MAX_ACCOUNT_MACROS = 120
GetNumMacros = function() return 0, 1 end
GetMacroInfo = function(index)
  assert(index == 121)
  macroReads = macroReads + 1
  return 'Test macro', 1, 'Private body\n|Hplain-text-marker|h'
end
C_CurrencyInfo = {
  GetCurrencyListSize = function() currencyReads = currencyReads + 1; return 2 end,
  GetCurrencyListInfo = function(index)
    if index == 1 then return { name = 'Ignore header', isHeader = true } end
    return { name = 'Valor sample', quantity = 0, maxQuantity = 100 }
  end,
}
UnitExists = function(unit) return unit == 'pet' end
UnitCreatureFamily = function() return 'Wolf' end
UnitHealth = function() return 20 end
UnitHealthMax = function() return 50 end
InCombatLockdown = function() return fighting end
C_QuestLog = {
  GetNumQuestLogEntries = function() questReads = questReads + 1; return 3 end,
  GetInfo = function(i)
    if i == 1 then return { isHeader = true, title = 'Zone' } end
    if i == 2 then return { title = 'The active quest', questID = 34, isComplete = true } end
    return { title = 'The other quest', questID = 35 }
  end,
  GetAllCompletedQuestIDs = function() historyReads = historyReads + 1; return { 140 } end,
  ReadyForTurnIn = function(id) return id == 34 end,
  GetQuestObjectives = function(id)
    if id == 34 then return {} end
    return {{text = 'Recover field notes', numFulfilled = 2, numRequired = 5, finished = false}}
  end,
}
SECRET.hiddenGear = true
GetInventoryItemID = function(unit, slot)
  if slot == 1 then return 123 elseif slot == 3 then return 'hiddenGear' elseif slot == 0 then return 456 elseif slot == 19 then return 789 end
end
GetInventoryItemLink = function(unit, slot)
  if slot == 1 then return '|Hitem:123|h[Sample Helm]|h'
  elseif slot == 0 then return '|Hitem:456|h[Sample Arrows]|h'
  elseif slot == 19 then return '|Hitem:789|h[Sample Tabard]|h' end
end
GetInventoryItemDurability = function(slot) if slot == 1 then return 0, 40 end end
CanMerchantRepair = function() return true end
GetRepairAllCost = function() return 0, true end
RepairAllItems = function() error('character details must never repair') end
GetDetailedItemLevelInfo = function() return 53 end
""", extra=("modules/attunements.lua",))
details.execute("""
local E, U = Everloot, Everloot.Window
local current = E.CharacterKey()
EverlootDB.inventory[current] = { bags = { complete = true, observedAt = 1000, items = { [123] = 7, [456] = 3 } } }
EverlootDB.records.title_owned = {
  { characterKey = current, titleIds = { 7, 7, 9 } },
  { characterKey = 'bbbbbbbb', titleIds = { 19 } },
}
EverlootDB.records.lockout_owned = {
  { characterKey = current, instance = 'Current raid', bossesKilledCount = 2, bossesTotal = 4, resetAt = '2026-11-10T00:00:00Z' },
  { characterKey = 'bbbbbbbb', instance = 'Other raid', bossesKilledCount = 1, bossesTotal = 4, resetAt = '2026-11-10T00:00:00Z' },
  { characterKey = current, instance = 'Expired raid', resetAt = '2026-10-20T00:00:00Z' },
}
E.AttunementData = {
  { name = 'One attunement', routes = { { faction = 'Alliance', steps = { { id = 140 } } } } },
  { name = 'Another attunement', routes = { { faction = 'Alliance', steps = { { id = 141 } } } } },
}
local quests, questLogComplete = E.Roster.QuestLog(true)
assert(questLogComplete and #quests == 2 and quests[1].ready == true and quests[2].ready == false)
assert(quests[2].objectives[1].have == 2 and quests[2].objectives[1].need == 5)
E.Roster.Update(true, true)
local savedQuestLog = EverlootDB.roster[current].questLog
assert(savedQuestLog.complete and savedQuestLog.observedAt == EverlootDB.roster[current].lastSeen)
assert(savedQuestLog.quests[2].objectives[1].have == 2 and EverlootDB.records.questLog == nil)
questReads = 0
assert(U.Open('characters'), U.failed)
local view = U.frame.characters
local function pair(sheet, label, value)
  for _, row in ipairs(sheet.rows) do
    if row.label.shown and row.label.text == label and (row.value.text or ''):find(value, 1, true) then return true end
  end
  return false
end
local function visible(text)
  for n, key in pairs({ [5] = 'details', [6] = 'progression' }) do
    if view.detail.pages[n].shown then
      for _, row in ipairs(view.detail[key].rows) do
        for _, cell in ipairs({ row.label, row.value }) do
          if cell.shown and (cell.text or ''):find(text, 1, true) then return true end
        end
      end
    end
  end
  return false
end
assert(questReads == 0, 'opening the roster does not scan quests')
local function tab(name)
  for _, button in ipairs(view.detail.tabs) do
    if button.text == name then
      button.scripts.OnClick()
      return
    end
  end
  error('Missing character tab: ' .. name)
end
tab('Details')
assert(visible('2 distinct'), 'quantity summary uses the selected character bags')
assert(visible('Never observed'), 'an unopened bank is not labeled empty')
assert(pair(view.detail.details, 'Sample Helm', '0 / 40'), 'zero durability is a measured broken item')
assert(pair(view.detail.details, 'Neck', 'Empty'), 'nil slot ID from a successful call is observed empty')
view.detail.details.next.scripts.OnClick()
assert(pair(view.detail.details, 'Shoulders', 'Slot unavailable'), 'a restricted item is not observed empty')
view.detail.details.next.scripts.OnClick()
view.detail.details.next.scripts.OnClick()
assert(pair(view.detail.details, 'Sample Tabard', 'No durability shown'), 'gear with nil durability is distinct from broken')
assert(pair(view.detail.details, 'Sample Arrows', 'Ammo'), 'slot zero ammo is part of the slot read')
assert(pair(view.detail.details, 'Equipped repair', '1 damaged · 1 broken · partial reading'))
assert(pair(view.detail.details, 'Merchant repair quote', '0c'), 'measured zero-cost repair quote is shown without spending money')
assert(spellReads == 0 and macroReads == 0 and actionReads == 0 and currencyReads == 0, 'opening Details does not read the setup')
local sheet = view.detail.details
local function setupButton(name)
  for _, button in ipairs(sheet.links) do
    if button.shown and button.text == name then button.scripts.OnClick(); return end
  end
  for _, button in ipairs(sheet.setup) do
    if button.shown and button.text == name then button.scripts.OnClick(); return end
  end
  error('Missing setup button: ' .. name)
end
local captureAttempts = 0
Everloot.SimulationProfile = { Export = function() captureAttempts = captureAttempts + 1; return '{"fixture":"local-simulation"}' end }
U.Views.characters.refresh(U.frame)
assert(captureAttempts == 0, 'the simulation profile is read only on request')
setupButton('Sim profile')
assert(sheet.mode == 'sim' and sheet.simBox.shown and sheet.simBox.text:find('local-simulation', 1, true) and captureAttempts == 1)
U.Views.characters.refresh(U.frame)
assert(captureAttempts == 1, 'a refresh tick does not reread gear or talents')
setupButton('Back')
assert(not sheet.simBox.shown and sheet.simBox.text == '', 'leaving the profile clears the working copy')
setupButton('Live setup')
assert(pair(sheet, 'Sample Bolt', 'Shaman · Rank 2 · Passive') and visible('1 learned entry') and not visible('Future Spell'),
  'known spell IDs deduplicate, with rank and passivity preserved and future entries excluded')
local activeBook = C_SpellBook
C_SpellBook = nil
GetNumSpellTabs = function() return 1 end
GetSpellTabInfo = function() return 'Legacy class', nil, 0, 2 end
GetSpellBookItemInfo = function(slot, bank)
  assert(bank == 'spell')
  if slot == 1 then return 'SPELL', 501 end
  return 'FUTURESPELL', 502
end
GetSpellBookItemName = function(slot) if slot == 1 then return 'Legacy spell', 'Rank 1' end end
IsPassiveSpell = function(slot) return slot == 1 end
sheet.refresh.scripts.OnClick()
assert(pair(sheet, 'Legacy spell', 'Legacy class · Rank 1 · Passive') and visible('1 learned entry')
  and not visible('Sample Bolt'), 'a client exposing the older spellbook still has a guarded local view')
C_SpellBook = activeBook
setupButton('Bars')
assert(visible('Slot 1') and visible('Sample Bolt') and visible('Local macro') and macroReads == 0,
  'action info identifies macros without touching their bodies')
local actions = actionReads
U.Views.characters.refresh(U.frame)
assert(actionReads == actions and macroReads == 0, 'timer cannot revisit the action or macro API')
setupButton('Reveal macros')
assert(visible('Private body') and visible('||Hplain-text-marker||h') and macroReads == 1, 'explicit reveal is literal')
assert(EverlootDB.macros == nil and EverlootDB.records.macros == nil, 'no persistent macro schema')
view.share.scripts.OnClick()
assert(view.shareCard.shareText and not view.shareCard.shareText:find('Private body', 1, true), 'share card excludes revealed macro text')
assert(not visible('Private body') and macroReads == 1, 'opening the share card clears the local reveal')
U.OpenCharacter(current)
tab('Details')
setupButton('Live setup')
setupButton('Wallet + pet')
assert(not visible('Private body') and visible('Valor sample') and visible('0 / 100') and visible('Wolf') and visible('20 / 50'))
assert(not visible('Ignore header'), 'only currency entries, with zero preserved')
setupButton('PvP')
assert(pair(sheet, 'PvP rank', '5 / 14') and pair(sheet, 'Points at this rank', '0 / 800')
  and pair(sheet, 'Lifetime honorable kills', '1200') and pair(sheet, '2v2', '1601 rating')
  and not visible('3v3'), 'native progression and valid zero; no fabricated unsupported scores')
local recentKills = { { opponent = 'Fixture Rival', capturedAt = 1796695200 } }
Everloot.WorldPvP = { Rows = function() return recentKills end }
local function hasPvPEntry(label)
  for index, entry in ipairs(sheet.entries) do if entry[1] == label then return index end end
  return false
end
EverlootDB.toggles.worldpvp = true
U.Views.characters.refresh(U.frame)
assert(hasPvPEntry('Fixture Rival'), 'live PvP shows the current characters local history')
for i = 2, 10 do recentKills[i] = { opponent = 'Rival ' .. i, capturedAt = 1796695200 + 6 * i } end
U.Views.characters.refresh(U.frame)
assert(hasPvPEntry('Rival 10') and hasPvPEntry('Fixture Rival') and hasPvPEntry('Rival 10') < hasPvPEntry('Fixture Rival'),
  'the PvP sheet refreshes and paginates the full history, newest first')
EverlootDB.toggles.worldpvp = false
U.Views.characters.refresh(U.frame)
assert(not hasPvPEntry('Fixture Rival') and not hasPvPEntry('Rival 10'), 'turning capture off clears the displayed history')
setupButton('Status')
assert(pair(sheet, 'Map position · local', '0.00, 50.00 · map 777') and pair(sheet, 'Test buff', '2 stacks · 12s left · #120'))
assert(playedRequests == 0, 'the status view performs no automatic playtime requests')
sheet.refresh.scripts.OnClick()
assert(playedRequests == 1 and pair(sheet, 'Playtime', 'Waiting for game reply'))
sheet.refresh.scripts.OnClick()
assert(playedRequests == 1, 'button retries are coalesced')
fire('TIME_PLAYED_MSG', 7200, 120)
U.Views.characters.refresh(U.frame)
assert(pair(sheet, 'Playtime', '2h 0m total · 0h 2m this level'), 'asynchronous total and level time')
local pos, aura = positionReads, auraReads
U.Views.characters.refresh(U.frame)
assert(positionReads == pos and auraReads == aura, 'ordinary ticks never requery coordinates or auras')
assert(EverlootDB.roster[current].playtime == nil and EverlootDB.roster[current].position == nil and EverlootDB.roster[current].auras == nil)
tab('Progression')
assert(visible('2 recorded') and visible('Current raid'), 'deduplicates titles and shows this character lockouts')
assert(not visible('Expired raid') and not visible('Other raid'), 'expiry and character scope apply')
assert(visible('The active quest'), 'shows the character’s active quest')
assert(visible('1 / 1 attunement steps') and historyReads == 1, 'shares the completed quest read across attunements')
local reads = questReads
U.Views.characters.refresh(U.frame)
U.Views.characters.refresh(U.frame)
assert(reads > 0 and questReads == reads, 'periodic refresh does not scan live quests')
fighting = true
U.Views.characters.refresh(U.frame)
assert(visible('Live progression resumes after combat') and not visible('The active quest') and questReads == reads)
fighting = false
U.Views.characters.refresh(U.frame)
assert(visible('The active quest') and questReads == reads + 1, 'leaving combat resumes a single read')
reads = questReads
local prog = view.detail.progression
local liveReadCount = 0
E.Owned = {
  lockoutRevision = 1,
  LockoutDetails = function(key)
    assert(key == current)
    liveReadCount = liveReadCount + 1
    return { { name = 'Current raid', count = 2, killed = 1, resetTime = now + 60,
      bosses = { { name = 'First boss', killed = true }, { name = 'Second boss', killed = false } } } }, true, now
  end,
}
prog.links[3].scripts.OnClick()
assert(pair(prog, 'First boss', 'Defeated') and pair(prog, 'Second boss', 'Available'))
U.Views.characters.refresh(U.frame)
assert(liveReadCount == 1, 'window ticks do not requery or walk lockouts')
E.Owned.lockoutRevision = 2
U.Views.characters.refresh(U.frame)
assert(liveReadCount == 2, 'a new server reply refreshes the selected lockout sheet')
prog.links[3].scripts.OnClick()
reads = questReads
for _, button in ipairs(view.rows) do
  if button.key == 'bbbbbbbb' then button.scripts.OnClick(button); break end
end
assert(visible('Other raid') and not visible('Current raid'), 'alt has its own lockouts')
assert(not visible('The active quest') and questReads == reads, 'active character quests never appear for the alt')
local oldAltLock, savedAt = EverlootDB.records.lockout_owned[2], '2026-11-08T12:00:00Z'
oldAltLock.capturedAt, oldAltLock.installId = '2026-11-07T12:00:00Z', EverlootDB.installId
EverlootDB.records.lockout_snapshot_owned = {
  { characterKey = 'bbbbbbbb', capturedAt = savedAt, installId = EverlootDB.installId, lockoutCount = 0 },
}
prog.refresh.scripts.OnClick()
assert(pair(prog, 'Saved lockouts', 'No active lockouts') and visible('2026-11-08 12:00 UTC') and not visible('Other raid'),
  'a confirmed empty alt capture is dated and replaces an older record')
EverlootDB.records.lockout_snapshot_owned[1].lockoutCount = 2
oldAltLock.capturedAt = savedAt
prog.refresh.scripts.OnClick()
assert(pair(prog, 'Saved lockouts', 'Unavailable') and not visible('Other raid'), 'a partial alt capture claims neither a complete group nor zero')
EverlootDB.records.lockout_snapshot_owned = nil
prog.refresh.scripts.OnClick()
assert(visible('Other raid'), 'legacy active rows without a complete capture marker are still shown')
tab('Details')
assert(visible('0 distinct') and not visible('Sample Helm'), 'observed empty alt bags and no active character equipment')
local spellsBeforeAlt = spellReads
setupButton('Live setup')
assert(spellReads == spellsBeforeAlt and macroReads == 1 and not visible('Sample Bolt'), 'live setup stays scoped to the logged-in character')
EverlootDB.inventoryCapture = false
view.detail.details.refresh.scripts.OnClick()
assert(not visible('0 distinct'), 'withdrawn capture hides even a stale in-memory stock table')
""")
print("Character Details and Progression contract: PASS")

lua.execute("""
boot()
-- Identical display names do not merge roster identities: the key includes the GUID and install.
UnitName = function() return 'Thrall' end
GetRealmName = function() return 'CAMWOW US1 Realm 4 PVP' end
UnitGUID = function() return 'Player-4242-0ABCDEF1' end
Everloot.Roster.Update()
local first = Everloot.CharacterKey()
UnitGUID = function() return 'Player-4242-0ABCDEF2' end
Everloot.Roster.Update()
local second = Everloot.CharacterKey()
assert(first ~= second and #Everloot.Roster.Rows() == 2, 'same name, different GUIDs stay separate')
EverlootDB.installId = 'another-install'
local third = Everloot.CharacterKey()
assert(third ~= first and third ~= second, 'install namespaces the opaque key')
""")


window = fresh("""{
  roster = {
    old = { name = 'Old alt', level = 19, xp = 400, xpMax = 1000, rested = 98, zone = 'Durotar', professions = {} }
  }, toggles = { roster = true, players = true, guild = true },
  records = {
    guild_kill = {
      { guildName = 'Mining Club', realm = 'Forever', faction = 'alliance', encounterId = 17, instanceMapId = 20,
        name = 'Older version', capturedAt = '2026-10-29T10:00:00Z' },
      { guildName = 'Mining Club', realm = 'Forever', faction = 'alliance', encounterId = 17, instanceMapId = 20,
        name = 'Latest kill', capturedAt = '2026-10-30T10:00:00Z' },
      { guildName = 'Mining Club', realm = 'Forever', faction = 'alliance', encounterId = 18, instanceMapId = 20,
        name = 'Other boss', capturedAt = '2026-10-30T09:00:00Z' },
      { guildName = 'Mining Club', realm = 'Forever', faction = 'horde', encounterId = 19 },
      { guildName = 'Mining Club', realm = 'Nightfall', faction = 'alliance', encounterId = 20 },
      { guildName = 'Different Guild', realm = 'Forever', faction = 'alliance', encounterId = 21, name = 'Unrelated' },
    },
    raid_lockout = {
      { guildName = 'Mining Club', realm = 'Forever', instance = 'Molten Core', difficulty = '9',
        capturedAt = '2026-10-30T10:00:00Z', resetAt = '2026-11-03T00:00:00Z' },
      { guildName = 'Mining Club', realm = 'Forever', instance = 'Molten Core', difficulty = '9',
        capturedAt = '2026-10-30T09:00:00Z', resetAt = '2026-11-02T00:00:00Z' },
      { guildName = 'Mining Club', realm = 'Forever', instance = 'Expired', resetAt = '2026-10-29T00:00:00Z' },
      { guildName = 'Other Guild', realm = 'Forever', instance = 'Unrelated', resetAt = '2026-11-02T00:00:00Z' },
    }
  }
}""", """
UnitGUID = function() return 'Player-1-00001001' end
UnitName = function() return 'Samplechar', 'Ironhand' end
UnitXP = function() return 1 end
UnitXPMax = function() return 4 end
GetXPExhaustion = function() return 20 end
GetRealZoneText = function() return 'Orgrimmar' end
GetBindLocation = function() return 'The Drag' end
GetAverageItemLevel = function() return 85.2, 62.3 end
inGuild = true
IsInGuild = function() return inGuild end
GetGuildInfo = function(unit) assert(unit == 'player'); return 'Mining Club', 'Officer', 2 end
GetNumGuildMembers = function() return 86, 0 end
GetGuildLevel = function() return 12 end
statCalls = 0
UnitStat = function(unit, id) assert(unit == 'player'); statCalls = statCalls + 1; return 10, id * 20 end
UnitArmor = function(unit) assert(unit == 'player'); return 50, 335 end
UnitAttackPower = function(unit) assert(unit == 'player'); return 60, 15, -5 end
UnitHealthMax = function(unit) assert(unit == 'player'); return 400 end
UnitPowerMax = function(unit) assert(unit == 'player'); return 220 end
UnitPowerType = function(unit) assert(unit == 'player'); return 0, 'MANA' end
GetCritChance = function() return 7.25 end
GetSpellBonusDamage = function(school) return school * 10 end
GetDodgeChance = function() return 0 end
""", extra=("modules/instance_data.lua", "modules/player_progress.lua"))
window.execute("""
local E, U = Everloot, Everloot.Window
EverlootProgressDB = {
  forever = { catalog = E.InstanceData.progressCatalog, expiresAt = now + 60,
    total = 21, players = { ['Samplechar Ironhand'] = 0 } }
}
assert(U.Open('characters'), U.failed)
local v, d = U.frame.characters, U.frame.characters.detail
assert(d.name.text == 'Samplechar Ironhand' and d.xpLabel.text:find('25%% to next level'))
assert(d.overview.zone.text == 'Orgrimmar' and d.overview.gear.value.text == '62.3')
local tile = d.overview.dungeons
local function hover()
  local lines, before = {}, GameTooltip
  GameTooltip = { SetOwner = function() end, Show = function() end, Hide = function() end,
    AddLine = function(_, text) lines[#lines + 1] = text end }
  tile.scripts.OnEnter(tile)
  GameTooltip = before
  return table.concat(lines, ' | ')
end
local function website(count, total) -- what the player tooltip shows for this character
  local done, all = E.PlayerProgress.Dungeons(E.CurrentRealm(), 'Samplechar', 'Ironhand')
  assert(done == count and all == total, 'the website number is still read: ' .. tostring(done) .. '/' .. tostring(all))
end
-- The website has a number and nothing is recorded here: the page says so, and shows neither that number nor a 0.
website(0, 21)
assert(tile.value.text == '—' and tile.source.text == 'Nothing recorded', tile.value.text .. ' ' .. tile.source.text)
assert(hover():find('Nothing is recorded for this character yet', 1, true) and hover():find('Completion tracker', 1, true), hover())
EverlootProgressDB.forever.players['Samplechar Ironhand'] = 9
d.tabs[1].scripts.OnClick()
website(9, 21)
assert(tile.value.text == '—' and tile.source.text == 'Nothing recorded', 'a clear only the website knows is not counted')

-- What Collection says for the character being played.
local function collection()
  EverlootDB.toggles.completion = true
  assert(U.Open('collection'), U.failed)
  local c = EverlootWindow.collection
  c.sections.raids.scripts.OnClick(c.sections.raids)
  c.scopes.character.scripts.OnClick(c.scopes.character)
  c.rows[1].parent.scripts.OnMouseWheel(nil, 1000)
  local found
  for _, row in ipairs(c.rows) do
    if row.shown and row.name.text == 'Dungeon progress' then found = row.detail.text end
  end
  assert(found, 'Collection has its dungeon total')
  assert(U.Open('characters'), U.failed)
  d.tabs[1].scripts.OnClick()
  return found
end
-- The same count on the character's Progression page.
local function progression()
  d.tabs[6].scripts.OnClick()
  local found
  for _, row in ipairs(d.progression.rows) do
    if row.label.shown and row.label.text == 'Dungeons' then found = row.value.text end
  end
  d.tabs[1].scripts.OnClick()
  return found
end
local function kill(instance, boss)
  return { characterKey = E.CharacterKey(), instanceMapId = instance.id, encounterId = boss.id, lastKillAt = '2026-10-30T09:00:00Z' }
end
assert(collection() == 'No boss history recorded' and progression() == 'Nothing recorded')

-- With kills recorded, both pages show the same cleared number and total, whatever the website says.
local complete, open = {}, nil
for _, instance in ipairs(E.InstanceData.instances) do
  if instance.tracked then complete[#complete + 1] = instance
  elseif instance.group == 'Dungeons' and #instance.bosses > 0 then open = open or instance end
end
assert(#complete > 1 and open)
local kills = {}
local function same(cleared, why)
  EverlootDB.records.boss_kill_owned = kills
  local there = collection()
  assert(there == cleared .. ' of ' .. #complete .. ' cleared', why .. ': Collection ' .. there)
  assert(tile.value.text == cleared .. ' / ' .. #complete, why .. ': Characters ' .. tile.value.text)
  assert(tile.source.text == 'In-game history')
  assert(progression() == cleared .. ' / ' .. #complete .. ' · In-game history', why .. ': Progression ' .. progression())
end
kills[1] = kill(complete[2], complete[2].bosses[1])
if #complete[2].bosses > 1 then same(0, 'one boss of several') end
for _, boss in ipairs(open.bosses) do kills[#kills + 1] = kill(open, boss) end
same(#complete[2].bosses > 1 and 0 or 1, 'a dungeon with an incomplete boss list never counts')
kills = {}
for _, boss in ipairs(complete[1].bosses) do kills[#kills + 1] = kill(complete[1], boss) end
same(1, 'one dungeon')
website(9, 21)
assert(hover():find('same dungeon list as Collection', 1, true) and hover():find('website keeps its own count', 1, true), hover())
assert(not hover():find('Nothing is recorded', 1, true))
EverlootProgressDB.forever.players = {}
same(1, 'the website has no record')
EverlootProgressDB.forever.expiresAt = now - 1
same(1, 'the website file has expired')
EverlootProgressDB = nil
same(1, 'no website file')
assert(d.overview.guild.text == 'Mining Club')
assert(d.pages[1].shown and not d.pages[2].shown)
local reads = statCalls
fire('PLAYER_MONEY')
assert(statCalls == reads, 'ordinary money updates do not rescan combat stats or gear')

d.tabs[2].scripts.OnClick()
assert(d.pages[2].shown and not d.pages[1].shown)
local stats = d.statistics
local values = {}
for _, stat in ipairs(stats.fields) do values[stat.key] = stat.value.text end
assert(stats.health.value.text == '400' and stats.resource.value.text == '220' and stats.resource.caption.text == 'Mana')
assert(values.strength == '20' and values.intellect == '80' and values.armor == '335')
assert(values.attackPower == '70' and values.spellPower == '70' and values.crit == '7.2%' and values.dodge == '0.0%')
assert(-stats.note.point[3] + 10 <= d.pages[2].height and -d.pages[2].point[3] + d.pages[2].height <= d.height)
d.tabs[3].scripts.OnClick()
local guild = d.guild
assert(d.pages[3].shown and guild.name.text == 'Mining Club' and guild.rank.text == 'Rank  Officer   ·   Guild level 12')
assert(guild.online.value.text == '0' and guild.members.value.text == '86')
assert(guild.bosses.value.text == '2', 'unique boss observations scoped to the guild, realm and faction')
assert(guild.recent[1].name.text == 'Latest kill' and guild.recent[1].when.text == '10-30')
assert(guild.recent[2].name.text == 'Other boss' and guild.recent[3].name.text == '')
assert(guild.lockouts[1].name.text == 'Molten Core' and guild.lockouts[1].when.text == '11-03')
assert(guild.lockouts[2].name.text == '', 'only the latest current lockout for this guild and difficulty')

-- Lifetime wealth uses the selected character's own snapshot. Account totals state their coverage.
EverlootDB.records.wealth_owned = {
  { characterKey = E.CharacterKey(), capturedAt = '2026-11-29T00:00:00Z',
    stats = { ['328'] = 100000, ['334'] = 60000, ['919'] = 0 } },
  { characterKey = 'old', capturedAt = '2026-11-28T00:00:00Z',
    stats = { ['328'] = 40000, ['334'] = 25000, ['921'] = 2000 } },
  { characterKey = E.CharacterKey(), capturedAt = '2026-11-27T00:00:00Z', stats = { ['328'] = 5 } },
  { characterKey = 'untracked', capturedAt = '2026-11-30T00:00:00Z', stats = { ['328'] = 900000 } },
}
d.tabs[4].scripts.OnClick()
local wealth = d.wealth
assert(d.pages[4].shown and wealth.values['328'].text == U.Money(100000))
assert(wealth.values['919'].text == U.Money(0), 'a recorded zero stays visible')
assert(wealth.values['921'].text == '—', 'missing is unknown')
assert(wealth.note.text:find('2026-11-29', 1, true))
wealth.account.scripts.OnClick()
assert(wealth.values['328'].text == U.Money(140000) .. '  (2/2)')
assert(wealth.note.text:find('2 of 2 characters recorded', 1, true) and wealth.note.text:find('each total covers', 1, true),
  'the account view explains the coverage count: ' .. tostring(wealth.note.text))
assert(wealth.values['921'].text == U.Money(2000) .. '  (1/2)', 'partial coverage remains visible')
assert(wealth.values['334'].text == '—', 'account peak is not the sum of character peaks')
wealth.character.scripts.OnClick()

-- A private card previews one selected roster character and exports only the visible fields.
EverlootDB.roster[E.CharacterKey()].professions = { { name = 'Alchemy', rank = 112, maxRank = 225, primary = true } }
local function click(control) control.scripts.OnClick(control) end
click(v.share)
local card = v.shareCard
assert(card.panel.shown and not v.body.shown and card.name.text == 'Samplechar Ironhand', 'the preview hides the roster behind one character card')
assert(card.purpose.text:find('to copy and share', 1, true) and card.purpose.text:find('Pick what it includes', 1, true), 'the card says what it is for')
assert(card.options.gold.text == 'Include gold: off' and card.options.professions.text == 'Professions: on', 'the gold opt-in is named plainly and starts off')
assert(card.copy.text == 'Select text to copy', 'the copy button says what it does')
click(card.copy)
local share = card.copyBox.text
assert(share:find('Alchemy', 1, true), 'visible skills can be copied')
assert(share:find('Dungeons cleared — ' .. d.overview.dungeons.value.text .. ' · In-game history', 1, true), 'the card has the count the page shows')
assert(not share:find('Old alt', 1, true) and not share:find('Gold', 1, true) and not share:find('Orgrimmar', 1, true),
  'private gold, alts and location are omitted from the default copy')
click(card.options.professions)
assert(not card.copyBox.text:find('Alchemy', 1, true), 'hiding professions immediately removes them from the selectable export')
click(card.options.progress)
assert(not card.copyBox.text:find('Dungeons cleared', 1, true), 'hiding progress removes it from the export')
click(card.options.gold)
assert(card.copyBox.text:find('Gold on character', 1, true), 'gold appears only after an explicit opt-in')
click(card.back)
assert(not card.panel.shown and v.body.shown and card.copyBox.text == '', 'closing clears the copy field')

v.sorts[2].scripts.OnClick()
assert(v.rows[1].name.text == 'Old alt')
v.rows[1].scripts.OnClick(v.rows[1])
click(v.share)
click(card.copy)
assert(card.copyBox.text:find('Old alt', 1, true) and not card.copyBox.text:find('Samplechar', 1, true)
  and not card.copyBox.text:find('Gold on character', 1, true), 'another character starts from private defaults')
assert(not card.copyBox.text:find('Alchemy', 1, true) and not card.copyBox.text:find('Dungeons cleared', 1, true),
  'an alt with missing snapshots does not inherit progress or professions')
card.panel.scripts.OnHide()
assert(not card.panel.shown and v.body.shown and card.copyBox.text == '', 'leaving the character view clears the export')
d.tabs[4].scripts.OnClick()
assert(wealth.values['328'].text == U.Money(40000) and wealth.values['919'].text == '—', 'switching to an alt switches all values')
d.tabs[3].scripts.OnClick()
assert(d.name.text == 'Old alt' and d.guild.name.text == 'Guild not recorded' and not d.guild.details.shown)
d.tabs[2].scripts.OnClick()
assert(d.statistics.health.value.text == '—', 'old alts never inherit the active character stats')
assert(d.statistics.note.text == 'Log in on this character to record its stats.')
d.tabs[1].scripts.OnClick()
assert(d.overview.zone.text == 'Durotar' and d.xpLabel.text:find('40%% to next level'))
assert(d.overview.dungeons.value.text == '—' and d.overview.gear.value.text == '—')
v.rows[2].scripts.OnClick(v.rows[2])

-- Fallback excludes shirt and tabard and only estimates when every occupied gear slot has an actual item level.
GetAverageItemLevel = nil
GetInventoryItemID = function(unit, slot) assert(unit == 'player'); if slot == 1 or slot == 4 or slot == 18 then return slot end end
GetInventoryItemLink = function(unit, slot) assert(unit == 'player'); if GetInventoryItemID(unit, slot) then return 'item:' .. slot end end
C_Item = { GetDetailedItemLevelInfo = function(link) return ({ ['item:1'] = 40, ['item:4'] = 1, ['item:18'] = 50 })[link] end }
assert(U.Open('characters'), U.failed)
assert(d.overview.gear.value.text == '45.0' and d.overview.gear.caption.text == 'Avg. worn gear iLvl')
C_Item.GetDetailedItemLevelInfo = function(link) if link == 'item:1' then return 40 end end
assert(U.Open('characters'), U.failed)
assert(d.overview.gear.value.text == '—', 'one uncached equipped item cannot distort the average')

-- A guild departure clears the previous guild. An unavailable guild level is hidden for a new guild.
inGuild = false
fire('PLAYER_GUILD_UPDATE', 'player')
d.tabs[3].scripts.OnClick()
assert(guild.name.text == 'No guild' and not guild.details.shown)
inGuild = true
GetGuildInfo = function() return 'New Guild', 'Member' end
GetGuildLevel = nil
fire('GUILD_ROSTER_UPDATE')
d.tabs[3].scripts.OnClick()
assert(guild.name.text == 'New Guild' and guild.rank.text == 'Rank  Member' and guild.bosses.value.text == '—')
assert(not U.failed, U.failed)
""")
print("Character detail contract: PASS")
window.execute("""
local E, U = Everloot, Everloot.Window
GetGuildInfo = function() return 'Mining Club', 'Officer' end
GetNumGuildMembers = function() return 86, 6 end
EverlootGuildDirectoryDB = { schema = 1, realms = {
  forever = { expiresAt = now + 100, asOf = '2026-10-30T10:00:00Z', guilds = {
    { name = 'Mining Club', gear = { average = 42.6, measured = 3, roster = 14 },
      armory = { read = 30, level60 = 2, itemLevel = 50.5, readAt = '2026-11-29' },
      dungeons = { cleared = 0, total = 5 }, roster = { { label = 'Warlock', count = 3 } }, instances = {
        { name = 'Shadowfang Keep', kind = 'dungeon', killed = 4, total = 8 },
      } },
    { name = 'Fishing Club', faction = 'horde', membersSeen = 22, instances = {
      { name = 'Molten Core', kind = 'raid', killed = 1, total = 10 },
    }, armory = { read = 18, level60 = 7, itemLevel = 52.4, readAt = '2026-11-30', rosterReadAt = '2026-11-29' } },
    { name = 'Quiet Club', membersSeen = 5, instances = {} },
    { name = 'Officer Club', membersPublished = 40, membersSeen = 12, instances = {},
      armory = { read = 18, level60 = 7, itemLevel = 52.4, readAt = '2026-11-30' } },
  } },
  nightfall = { expiresAt = now + 100, guilds = { { name = 'Other realm', instances = {} } } },
} }
assert(U.Open('characters'), U.failed)
local c = U.frame.characters
c.detail.tabs[3].scripts.OnClick()
c.detail.guild.directory.scripts.OnClick()
local v = U.frame.guilds
assert(U.view == 'guilds' and v.detail.name.text == 'Mining Club' and v.detail.context.text == 'Officer', tostring(U.view) .. ' ' .. tostring(v.detail.name.text) .. ' ' .. tostring(v.detail.context.text) .. ' ' .. tostring(U.failed))
assert(v.detail.members.value.text == '86' and v.detail.members.basis.text == '6 online when read', tostring(v.detail.members.value.text) .. ' ' .. tostring(v.detail.members.basis.text))
assert(v.detail.gear.value.text == '42.6' and v.detail.gear.basis.text == '3/14 measured', 'officer figures stay ahead of the armory')
assert(v.detail.dungeons.value.text == '0 / 5')
-- A file from Desktop 0.1.25 has no generatedAt: its expiresAt was 30 minutes after it.
assert(v.realm.text:find('Updated 28 min ago', 1, true), tostring(v.realm.text))
assert(v.detail.rows[1].name.text == 'Molten Core' and v.detail.rows[1].value.text == 'Resets 11-03', tostring(v.detail.rows[1].name.text) .. ' ' .. tostring(v.detail.rows[1].value.text))
v.detail.sections.dungeon.scripts.OnClick()
assert(v.detail.rows[1].name.text == 'Shadowfang Keep' and v.detail.rows[1].value.text == '4 / 8')
v.detail.sections.roster.scripts.OnClick()
assert(v.detail.rows[1].name.text == 'Warlock' and v.detail.rows[1].value.text == '3')
v.search:SetText('fishing')
v.search.scripts.OnTextChanged(v.search, true)
assert(v.rows[1].text == 'Fishing Club' and not v.rows[2].shown)
-- With no officer figures, the armory's members read and item level show with their source.
assert(v.detail.name.text == 'Fishing Club' and v.detail.members.value.text == '18', tostring(v.detail.members.value.text))
assert(v.detail.members.basis.text == 'Blizzard API · 7 at 60', tostring(v.detail.members.basis.text))
assert(v.detail.gear.value.text == '52.4' and v.detail.gear.basis.text == 'Blizzard API', tostring(v.detail.gear.basis.text))
-- Armory figures carry Blizzard's label with the day its guild roster was read (not a newer member read), and its credit.
assert(v.detail.asOf.text == "From Blizzard's API, 11-29\\nData from Blizzard Entertainment", tostring(v.detail.asOf.text))
v.detail.sections.raid.scripts.OnClick()
assert(v.detail.rows[1].name.text == 'Molten Core' and v.detail.rows[1].value.text == '1 / 10')
assert(v.detail.asOf.text == "From Blizzard's API, 11-29\\nData from Blizzard Entertainment")
-- An officer-published member count wins over the armory's; the armory item level still fills the empty gear box.
v.search:SetText('officer')
v.search.scripts.OnTextChanged(v.search, true)
assert(v.detail.members.value.text == '40' and v.detail.members.basis.text == 'Officer roster', tostring(v.detail.members.value.text))
assert(v.detail.gear.value.text == '52.4' and v.detail.gear.basis.text == 'Blizzard API')
-- A file from a Desktop App that predates the roster date shows the label and credit with no date.
assert(v.detail.asOf.text == "From Blizzard's API\\nData from Blizzard Entertainment", tostring(v.detail.asOf.text))
v.search:SetText('quiet')
v.search.scripts.OnTextChanged(v.search, true)
assert(v.detail.members.value.text == '5' and v.detail.members.basis.text == 'Members seen' and v.detail.gear.value.text == '—')
assert(v.detail.asOf.text == 'Everloot website · 2026-10-30', tostring(v.detail.asOf.text))
assert(v.hint.text == '', tostring(v.hint.text))
-- A list is never hidden for its age; the age is redrawn while the tab is open.
EverlootGuildDirectoryDB.realms.forever.generatedAt = now - 300
U.frame.views.guilds.scripts.OnUpdate(nil, 60)
assert(v.realm.text:find('Updated 5 min ago', 1, true), tostring(v.realm.text))
now = now + 7200
U.frame.views.guilds.scripts.OnUpdate(nil, 60)
assert(v.realm.text:find('Updated 2 h ago', 1, true), tostring(v.realm.text))
now = now + 86400
U.frame.views.guilds.scripts.OnUpdate(nil, 60)
assert(v.realm.text == 'Directory is a day old: /reload after the Desktop App refreshes', tostring(v.realm.text))
assert(v.rows[1].shown and v.detail.name.text == 'Quiet Club')
-- Past a day the armory figures in the file are not shown: dashes, and the line below says why.
assert(v.hint.text == 'Armory figures are a day old', tostring(v.hint.text))
v.search:SetText('fishing')
v.search.scripts.OnTextChanged(v.search, true)
assert(v.detail.members.value.text == '—' and v.detail.members.basis.text == 'Over a day old', tostring(v.detail.members.value.text))
assert(v.detail.gear.value.text == '—' and v.detail.gear.basis.text == 'Over a day old', tostring(v.detail.gear.value.text))
assert(not v.detail.asOf.text:find('Blizzard', 1, true), tostring(v.detail.asOf.text))
-- The file has no block for this realm: the realm line says so and the Desktop hint has its own line.
EverlootGuildDirectoryDB.realms.forever = nil
v.search:SetText('')
v.search.scripts.OnTextChanged(v.search, true)
assert(v.status.text == 'No directory for this realm' and not v.rows[1].shown, tostring(v.status.text))
assert(v.hint.text == 'Run the Everloot Desktop App, then /reload', tostring(v.hint.text))
assert(not v.realm.text:find('/reload', 1, true), tostring(v.realm.text))
-- No file at all: one line on what to do.
EverlootGuildDirectoryDB = nil
v.search:SetText('')
v.search.scripts.OnTextChanged(v.search, true)
assert(v.status.text == 'No guild directory' and not v.rows[1].shown)
assert(v.hint.text == 'Run the Everloot Desktop App, then /reload', tostring(v.hint.text))
v.mine.scripts.OnClick()
assert(v.detail.name.text == 'Mining Club' and v.detail.members.value.text == '86')
assert(v.detail.gear.value.text == '—' and not U.failed)
""")
print("Guild directory contract: PASS")
