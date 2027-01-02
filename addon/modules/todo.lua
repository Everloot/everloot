-- To-do list, one per character: kill a boss, finish a quest, or a line of the player's own. This is the saved part;
-- nothing draws it yet.
--
-- It lives in EverlootDB.todo, under the character's own key (core.lua: two characters with one name on different realms
-- have different keys), outside EverlootDB.records, so no upload reads it. It records nothing new about the game: a boss
-- entry is compared with the kills boss_kills.lua already keeps, and a quest entry with the game's own completed list,
-- which is read and never saved.
local E = Everloot
local T = {}
E.Todo = T

T.MAX_ENTRIES = 100 -- per character
T.MAX_TEXT = 200    -- letters, not bytes
local MAX_ID = 2147483647
local QUEST_DELAY = 2 -- seconds; the completed list can still lack a quest at the moment it is turned in

local trackedAtLoad = false

local function stamp(value) return type(value) == "string" and value:find("^%d%d%d%d%-%d%d%-%d%dT%d%d:%d%d:%d%dZ$") ~= nil end
local function whole(n) return type(n) == "number" and n >= 1 and n <= MAX_ID and n == math.floor(n) end

--- One line of text, cut between letters rather than inside one; nil when nothing is left.
local function clean(value)
  value = E.Readable(value)
  if type(value) ~= "string" then return nil end
  local letters = {}
  value = value:sub(1, T.MAX_TEXT * 8):gsub("%c+", " "):gsub("^%s+", "")
  for letter in value:gmatch("[%z\1-\127\194-\244][\128-\191]*") do
    if #letters == T.MAX_TEXT then break end
    if #letter <= 4 then letters[#letters + 1] = letter end
  end
  local out = table.concat(letters):gsub("%s+$", "")
  return out ~= "" and out or nil
end

--- A sound copy of a saved or new entry, or nil. Only the fields named here are ever saved.
local function entryFrom(raw)
  if type(raw) ~= "table" then return nil end
  local entry = { kind = raw.kind }
  if raw.kind == "boss" then
    entry.encounterId, entry.instanceMapId = E.Readable(raw.encounterId), E.Readable(raw.instanceMapId)
    if not whole(entry.encounterId) or (entry.instanceMapId ~= nil and not whole(entry.instanceMapId)) then return nil end
    entry.name = clean(raw.name)
    entry.kills = (raw.kills == 0 or whole(raw.kills)) and raw.kills or nil
    entry.after = stamp(raw.after) and raw.after or nil
  elseif raw.kind == "quest" then
    entry.questId = E.Readable(raw.questId)
    if not whole(entry.questId) then return nil end
    entry.name = clean(raw.name)
    entry.held = raw.held == true or nil
    entry.unsure = raw.unsure == true and not entry.held or nil
  elseif raw.kind == "text" then
    entry.text = clean(raw.text)
    if not entry.text then return nil end
  else
    return nil
  end
  if raw.done == true then
    entry.done = true
    entry.auto = raw.auto == true or nil
  end
  return entry
end

--- A character's saved list as sound copies: { next = the next id, entries = { [id] = entry } }. Damaged parts are left out.
local function readList(key)
  local list = { next = 1, entries = {} }
  local all = type(EverlootDB) == "table" and EverlootDB.todo
  local saved = type(all) == "table" and all[key]
  if type(saved) ~= "table" then return list end
  if type(saved.entries) == "table" then
    for id, raw in pairs(saved.entries) do
      local entry = whole(id) and id < MAX_ID and entryFrom(raw)
      if entry then
        list.entries[id] = entry
        if id >= list.next then list.next = id + 1 end
      end
    end
  end
  if whole(saved.next) and saved.next > list.next then list.next = saved.next end
  return list
end

local function save(key, list)
  if type(EverlootDB.todo) ~= "table" then EverlootDB.todo = {} end
  EverlootDB.todo[key] = list
end

--- The character's kills of a boss entry's boss: how many, and when the newest was. An entry without a map counts the boss anywhere.
local function killsOf(key, entry)
  local records = EverlootDB.records
  local rows = type(records) == "table" and records.boss_kill_owned
  local count, newest = 0, ""
  if type(rows) ~= "table" then return count, newest end
  for _, row in ipairs(rows) do
    if type(row) == "table" and row.characterKey == key and row.encounterId == entry.encounterId
      and (not entry.instanceMapId or row.instanceMapId == entry.instanceMapId) then
      if whole(row.killCount) then count = count + row.killCount end
      if stamp(row.lastKillAt) and row.lastKillAt > newest then newest = row.lastKillAt end
    end
  end
  return count, newest
end

--- From now on only a later kill ticks this entry. Both marks are needed: the count tells two kills in one second apart, and
--- the time still works after the kill rows were deleted and the count began again.
local function markKills(key, entry)
  local count, newest = killsOf(key, entry)
  local now = date("!%Y-%m-%dT%H:%M:%SZ", time())
  entry.kills, entry.after = count, newest > now and newest or now
end

--- The quests the game says this character has completed, or nil when it does not say.
local function completedQuests()
  local read = type(C_QuestLog) == "table" and C_QuestLog.GetAllCompletedQuestIDs
  if type(read) ~= "function" then return nil end
  local ok, ids = pcall(read)
  ids = ok and E.Readable(ids)
  if type(ids) ~= "table" then return nil end
  local completed = {}
  for _, id in ipairs(ids) do
    id = E.Readable(id)
    if type(id) == "number" then completed[id] = true end
  end
  return completed
end

--- Ticks the open entries of the character being played that the game or a recorded kill has finished.
--- Returns that character's list, or nil and why.
local function current()
  local key, why = E.CharacterKey()
  if not key then return nil, why end
  local list, changed, completed = readList(key), false, nil
  for _, entry in pairs(list.entries) do
    if not entry.done then
      local finished = false
      if entry.kind == "boss" then
        if entry.kills and entry.after then
          local count, newest = killsOf(key, entry)
          finished = count > entry.kills or newest > entry.after
        else
          -- The marks are damaged: which kills came before is unknown, so start again from now.
          markKills(key, entry)
          changed = true
        end
      elseif entry.kind == "quest" and not entry.held then
        if completed == nil then completed = completedQuests() or false end
        finished = completed and completed[entry.questId] == true
        if completed and entry.unsure then
          -- The first answer since it was unticked unasked: completed already means by hand from now on.
          entry.unsure, changed = nil, true
          if finished then entry.held, finished = true, false end
        end
      end
      if finished then entry.done, entry.auto, changed = true, true, true end
    end
  end
  if changed then save(key, list) end
  return list, key
end

--- A quest turned in now was not finished when its entry was unticked, so an unsure entry waits for the game's list.
local function turnedIn(questId)
  questId = E.Readable(questId)
  local key = E.CharacterKey()
  if not key or type(questId) ~= "number" then return end
  local list, changed = readList(key), false
  for _, entry in pairs(list.entries) do
    if entry.unsure and entry.questId == questId then entry.unsure, changed = nil, true end
  end
  if changed then save(key, list) end
end

--- Whether a boss entry can tick itself: false while kill tracking is off, and until the /reload after it is turned on.
function T.BossTicks()
  return trackedAtLoad and E:IsEnabled("completion") and true or false
end

--- Adds { kind = "boss", encounterId, instanceMapId?, name? }, { kind = "quest", questId, name? } or { kind = "text", text }
--- for the character being played. Returns the entry's id, or nil and "invalid", "full" or why the character is unknown.
function T.Add(wanted)
  local entry = entryFrom(wanted)
  if not entry then return nil, "invalid" end
  local list, key = current()
  if not list then return nil, key end
  local count = 0
  for _ in pairs(list.entries) do count = count + 1 end
  if count >= T.MAX_ENTRIES or list.next >= MAX_ID then return nil, "full" end
  entry.done, entry.auto, entry.held, entry.unsure = nil, nil, nil, nil
  if entry.kind == "boss" then markKills(key, entry) end
  local id = list.next
  list.entries[id], list.next = entry, id + 1
  save(key, list)
  return id
end

--- Removes one entry; its id is never used again. Returns whether there was one.
function T.Remove(id)
  local list, key = current()
  if not list or not list.entries[id] then return false end
  list.entries[id] = nil
  save(key, list)
  return true
end

--- Ticks an open entry by hand. Returns whether it changed.
function T.Tick(id)
  local list, key = current()
  local entry = list and list.entries[id]
  if not entry or entry.done then return false end
  entry.done = true
  save(key, list)
  return true
end

--- Unticks an entry by hand. The kill or quest that finished it does not tick it again: a boss waits for a later kill, and
--- a completed quest is ticked by hand from then on. When the game cannot be asked, its next answer decides which it is.
function T.Untick(id)
  local list, key = current()
  local entry = list and list.entries[id]
  if not entry or not entry.done then return false end
  if entry.kind == "boss" then
    markKills(key, entry)
  elseif entry.kind == "quest" then
    local completed = completedQuests()
    entry.held = entry.held or entry.auto or completed and completed[entry.questId] or nil
    entry.unsure = not completed and not entry.held or nil
  end
  entry.done, entry.auto = nil, nil
  save(key, list)
  return true
end

--- The list of the character being played, or of another of the player's characters by key, in the order added. Rows are copies:
--- { id, kind, name or text, the ids, done, auto = it ticked itself }. Another character's list is as it was last saved.
function T.List(key)
  local list
  if key == nil or key == E.CharacterKey() then list = current() else list = readList(key) end
  local out = {}
  for id, entry in pairs(list and list.entries or {}) do
    out[#out + 1] = { id = id, kind = entry.kind, name = entry.name, text = entry.text, encounterId = entry.encounterId,
      instanceMapId = entry.instanceMapId, questId = entry.questId, done = entry.done == true, auto = entry.auto == true }
  end
  table.sort(out, function(a, b) return a.id < b.id end)
  return out
end

--- Deletes one character's list (roster.lua calls it when a character is forgotten).
function T.Forget(key)
  if type(EverlootDB) == "table" and type(EverlootDB.todo) == "table" then EverlootDB.todo[key] = nil end
end

-- After boss_kills.lua in the load order, so its handler has already kept the kill when this one runs.
E:RegisterModule("todo", function()
  trackedAtLoad = E:IsEnabled("completion") and true or false
  local f = E.frame
  for _, name in ipairs({ "ENCOUNTER_END", "QUEST_TURNED_IN" }) do
    pcall(function() f:RegisterEvent(name) end)
  end
  f:HookScript("OnEvent", function(_, event, questId)
    if event == "ENCOUNTER_END" then
      current()
    elseif event == "QUEST_TURNED_IN" then
      turnedIn(questId)
      if C_Timer and C_Timer.After then C_Timer.After(QUEST_DELAY, current) end
    end
  end)
  return "ready (your to-do lists; kept in this file and never uploaded)"
end)
