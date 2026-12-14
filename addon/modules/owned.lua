-- Everloot own-character state for WoW: Forever: this week's raid lockouts of this character.
-- Runs with the completion tracker (/everloot completion on|off) and under its key.
--
--   lockout_owned     one row per saved instance this character is saved to: instance, difficulty, bosses killed of total,
--                     when the lockout resets, and a complete list of encounters when available.
--   lockout_snapshot_owned confirms which rows form a complete response, including when the server reports zero.
-- Rows carry the completion module's opaque characterKey (completion.lua, C.Identity), never a name, and hold the
-- latest state only: each authoritative read replaces this character's group, and readers skip passed resets.
--
-- Professions and the active talent build (profession_owned, talent_owned) are no longer recorded: Blizzard's character
-- API supplies them (docs/design/specs/2026-11-17-blizzard-api-first.md). core.lua deletes old rows of both.
--
-- lockout_owned is never in an upload: no uploader sends it (web/src/lib/upload-batches.ts LOCAL_ONLY_KINDS) and the
-- site's intake does not know the kind. The window's Collection and Home read it, and the Everloot Desktop App sends a
-- linked character's rows through private sync, where everloot.app keeps them only if the player switched raids on.
--
-- Calls (mainline API; Forever loads the mainline UI). Not yet checked in game:
--   GetNumSavedInstances, GetSavedInstanceInfo             lockouts, read on UPDATE_INSTANCE_INFO
--   RequestRaidInfo                                        optional: asks the server for UPDATE_INSTANCE_INFO at login
-- A missing call records nothing, never zeros, and /everloot status says which one.

local E = Everloot
local O = {}
E.Owned = O

local LOCKOUT_KIND, SNAPSHOT_KIND = "lockout_owned", "lockout_snapshot_owned"
O.KINDS = { LOCKOUT_KIND, SNAPSHOT_KIND }

local API = {
  lockouts = { "GetNumSavedInstances", "GetSavedInstanceInfo" },
}
O.API = API

local MAX_SAVED = 100
local MAX_BOSSES = 40
local MAX_ID = 2000000000

local ready = { lockouts = false }
local missing = { lockouts = {} }
local liveLockouts
O.lockoutRevision = 0

local function absent(paths)
  local out = {}
  for _, name in ipairs(paths) do
    if type(_G[name]) ~= "function" then out[#out + 1] = name end
  end
  return out
end

--- One guarded call; an error is a nil. Values the client will not let an addon read are nil too.
local function call(name, ...)
  local fn = _G[name]
  if type(fn) ~= "function" then return nil end
  local out = { pcall(fn, ...) }
  if not out[1] then return nil end
  for i = 2, 15 do out[i] = E.Readable(out[i]) end
  return unpack(out, 2, 15)
end

local function whole(n, min, max)
  return type(n) == "number" and n == math.floor(n) and n >= min and n <= max
end

local function text(value, limit)
  if type(value) ~= "string" then return nil end
  value = value:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("%c", " "):gsub("^%s+", ""):gsub("%s+$", "")
  if value == "" or #value > limit then return nil end
  return value
end

local function now() return date("!%Y-%m-%dT%H:%M:%SZ") end

local function setLiveLockouts(value)
  liveLockouts = value
  O.lockoutRevision = O.lockoutRevision + 1
end

--- Live, server-answered lockout evidence for the logged-in character, including partial encounter results.
function O.LockoutDetails(key)
  if not liveLockouts or liveLockouts.key ~= key or E.CharacterKey() ~= key or not E:IsEnabled("completion") then return end
  local active = {}
  local t = time()
  for _, snapshot in ipairs(liveLockouts.entries) do
    if not snapshot.resetTime or snapshot.resetTime > t then
      local entry = { name = snapshot.name, resetTime = snapshot.resetTime, count = snapshot.count, killed = snapshot.killed,
        difficulty = snapshot.difficulty, raid = snapshot.raid, extended = snapshot.extended, locked = snapshot.locked,
        maxPlayers = snapshot.maxPlayers }
      local sameName, sameID, _, sameDifficulty = call("GetSavedInstanceInfo", snapshot.index)
      if snapshot.id and sameID == snapshot.id and sameName == snapshot.rawName and sameDifficulty == snapshot.difficultyId
        and whole(snapshot.count, 1, MAX_BOSSES) and type(_G.GetSavedInstanceEncounterInfo) == "function" then
        entry.bosses = {}
        for index = 1, snapshot.count do
          local name, _, killed = call("GetSavedInstanceEncounterInfo", snapshot.index, index)
          if type(killed) ~= "boolean" then killed = nil end
          entry.bosses[index] = { name = text(name, 120) or ("Encounter " .. index), killed = killed }
        end
      end
      active[#active + 1] = entry
    end
  end
  return active, liveLockouts.complete, liveLockouts.observedAt
end

local function snapshotBosses(instance, count, progress)
  if type(_G.GetSavedInstanceEncounterInfo) ~= "function" then return nil end
  local bosses, defeated = {}, 0
  for index = 1, count do
    local name, fileDataId, killed = call("GetSavedInstanceEncounterInfo", instance, index)
    name = text(name, 80)
    if not name or type(killed) ~= "boolean" then return nil end
    if killed then defeated = defeated + 1 end
    bosses[index] = { name = name, killed = killed, fileDataId = whole(fileDataId, 1, MAX_ID) and fileDataId or nil }
  end
  return defeated == progress and bosses or nil
end

--- Record a complete family or keep the previous family. All rows share the authoritative response's capture time.
local function replaceSnapshot(key, at, rows, marker)
  local records = EverlootDB.records
  local oldLocks, oldMarkers = records[LOCKOUT_KIND], records[SNAPSHOT_KIND]
  local keptLocks, keptMarkers, covered = {}, {}, {}
  for _, row in ipairs(oldMarkers or {}) do
    if type(row) == "table" and type(row.characterKey) == "string" and type(row.capturedAt) == "string" then
      if row.characterKey == key then
        if row.capturedAt >= at then return nil end
      else
        keptMarkers[#keptMarkers + 1] = row
        covered[row.characterKey] = row.capturedAt
      end
    end
  end
  for _, row in ipairs(oldLocks or {}) do
    if type(row) == "table" and type(row.characterKey) == "string" and row.characterKey ~= key then
      local markerTime = covered[row.characterKey]
      if (markerTime and row.capturedAt == markerTime) or (not markerTime and type(row.resetAt) == "string" and row.resetAt > at) then
        keptLocks[#keptLocks + 1] = row
      end
    end
  end
  records[LOCKOUT_KIND], records[SNAPSHOT_KIND] = keptLocks, keptMarkers
  local function rollback()
    records[LOCKOUT_KIND], records[SNAPSHOT_KIND] = oldLocks, oldMarkers
  end
  for _, row in ipairs(rows) do
    if not E:Store(LOCKOUT_KIND, row) then rollback(); return nil end
  end
  if not E:Store(SNAPSHOT_KIND, marker) then rollback(); return nil end
  return #rows
end

--- This character's instance lockouts as the server last reported them, or nil when the client cannot list them.
function O.ReadLockouts()
  if not ready.lockouts then return nil end
  local key, class, level = E.Completion.Identity()
  if not key then return nil end
  local n = call("GetNumSavedInstances")
  if not whole(n, 0, MAX_SAVED) then setLiveLockouts(nil); return nil end
  local t, at = time(), now()
  local rows, entries, complete = {}, {}, true
  for i = 1, n do
    local rawName, id, reset, difficultyId, locked, extended, _, isRaid, maxPlayers, difficultyName, numEncounters, encounterProgress, _, instanceId =
      call("GetSavedInstanceInfo", i)
    local name = text(rawName, 80)
    reset = type(reset) == "number" and math.floor(reset) or nil
    local difficulty = text(difficultyName, 40) or (whole(difficultyId, 1, 1000) and tostring(difficultyId)) or nil
    local hasReset = whole(reset, 1, 31 * 24 * 3600)
    local knownTotal = whole(numEncounters, 0, MAX_BOSSES)
    local knownKilled = knownTotal and whole(encounterProgress, 0, numEncounters)
    if name and (hasReset or locked == true or extended == true) then
      entries[#entries + 1] = { index = i, id = type(id) == "number" and id or nil, name = name, rawName = rawName,
        resetTime = hasReset and t + reset or nil, count = knownTotal and numEncounters or nil, killed = knownKilled and encounterProgress or nil,
        difficulty = difficulty, difficultyId = difficultyId, raid = isRaid, extended = extended, locked = locked,
        maxPlayers = whole(maxPlayers, 1, 100) and maxPlayers or nil }
    elseif locked ~= false or (whole(reset, 1, math.huge) and not hasReset) then complete = false end
    -- An expired lockout is still listed, unlocked with no time left: it is left out.
    if name and locked == true and type(isRaid) == "boolean" and hasReset and knownKilled and numEncounters > 0 then
      rows[#rows + 1] = {
        characterKey = key, class = class, level = level, capturedAt = at, installId = EverlootDB.installId,
        instance = name, instanceId = whole(instanceId, 1, MAX_ID) and instanceId or nil,
        difficultyId = whole(difficultyId, 1, 1000) and difficultyId or nil,
        difficulty = difficulty,
        bossesKilledCount = encounterProgress, bossesTotal = numEncounters,
        resetAt = date("!%Y-%m-%dT%H:%M:%SZ", t + reset),
        bosses = snapshotBosses(i, numEncounters, encounterProgress),
      }
    elseif locked ~= false then complete = false
    end
  end
  setLiveLockouts({ key = key, entries = entries, complete = complete, observedAt = t })
  if not complete then return nil end
  return replaceSnapshot(key, at, rows, {
    characterKey = key, class = class, level = level, capturedAt = at, installId = EverlootDB.installId, lockoutCount = #rows,
  })
end

--- /everloot completion off: delete every row this module wrote.
function O.Withdraw()
  setLiveLockouts(nil)
  for _, kind in ipairs(O.KINDS) do
    EverlootDB.records[kind] = nil
    if EverlootDB.paused then EverlootDB.paused[kind] = nil end
  end
end

local function describe()
  local parts = {}
  for _, name in ipairs({ "lockouts" }) do
    if ready[name] then parts[#parts + 1] = name .. " ready"
    else parts[#parts + 1] = name .. " unavailable, missing " .. table.concat(missing[name], ", ") .. " (records nothing)" end
  end
  return table.concat(parts, "; ")
end

E:RegisterModule("owned", function()
  if not (E.Completion and E.Completion.Identity) then error("needs the completion module's character key", 0) end
  for name, paths in pairs(API) do
    missing[name] = absent(paths)
    ready[name] = #missing[name] == 0
  end
  if not ready.lockouts then error(describe(), 0) end
  local f = E.frame
  local watched = {}
  local events = { "PLAYER_ENTERING_WORLD", "UPDATE_INSTANCE_INFO" }
  for _, event in ipairs(events) do
    if pcall(function() f:RegisterEvent(event) end) then watched[event] = true end
  end
  f:HookScript("OnEvent", function(_, event)
    if not watched[event] or not E:IsEnabled("completion") then return end
    if event == "PLAYER_ENTERING_WORLD" then
      -- The lockout list is read when the server's answer arrives, not before: an empty list at login means nothing yet.
      setLiveLockouts(nil)
      call("RequestRaidInfo")
    elseif event == "UPDATE_INSTANCE_INFO" then
      pcall(O.ReadLockouts)
    end
  end)
  return "ready: " .. describe() .. "; kept on this computer; never in an upload; the Everloot Desktop App sends a linked character's rows and everloot.app keeps only the categories you switched on"
end, "completion")
