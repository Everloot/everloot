-- A local journal of the logged-in character's direct killing blows on other players.
-- PARTY_KILL supplies attacker and victim GUIDs, with no event ID. Keep recent pairs in memory for
-- duplicate suppression. Persist the displayed opponent name and time under the exact own GUID.
local E = Everloot
local P = {}
E.WorldPvP = P

local MAX_KILLS = 200
local DUPLICATE_SECONDS = 5
local MAX_RECENT = 64
local MAX_ID = 9007199254740991
local recent = {}
local frame

-- The client can report world context on these battleground and arena maps. Instance IDs are used
-- only for this admission check and never saved. See Grudgekeeper v1.16.0, Core/Core.lua.
local PVP_INSTANCE_IDS = {
  [30] = true, [37] = true, [449] = true, [450] = true, [489] = true, [529] = true,
  [2777] = true, [2995] = true, [2996] = true, [2997] = true, [3005] = true,
}

local function playerGuid(value)
  value = E.Readable(value)
  if type(value) == "string" and #value <= 64 and value:match("^Player%-%d+%-%x+$") then return value end
end

local function currentGuid()
  local ok, guid = pcall(UnitGUID, "player")
  if ok then return playerGuid(guid) end
end

function P.Rows()
  local guid = E:IsEnabled("worldpvp") and currentGuid()
  return (guid and EverlootDB.worldPvP and EverlootDB.worldPvP[guid]) or {}
end

function P.Withdraw()
  if EverlootDB then EverlootDB.worldPvP = nil end
  recent = {}
  if frame then
    frame:UnregisterEvent("PARTY_KILL")
    frame = nil
  end
end

local function openWorld()
  local ok, inside, kind = pcall(IsInInstance)
  if not ok or (issecretvalue and issecretvalue(inside)) then return false end
  -- Clients may return nil for the first value when the explicit instance type is 'none'.
  if (inside ~= nil and inside ~= false) or E.Readable(kind) ~= "none" then return false end
  local okInfo, _, instanceType, _, _, _, _, _, instanceId = pcall(GetInstanceInfo)
  if not okInfo or E.Readable(instanceType) ~= "none" then return false end
  instanceId = E.Readable(instanceId)
  return type(instanceId) == "number" and instanceId >= 0 and instanceId < math.huge
    and instanceId == math.floor(instanceId) and not PVP_INSTANCE_IDS[instanceId]
end

local function opponentName(guid)
  local ok, _, _, _, _, _, name = pcall(GetPlayerInfoByGUID, guid)
  if not ok then return nil end
  name = E.Readable(name)
  if type(name) == "string" and #name <= 64 and name:find("%S") and not name:find("[%c|]")
    and name ~= E.Readable(UNKNOWNOBJECT) and name ~= E.Readable(UNKNOWN) then return name end
end

local function readClock(clock)
  local ok, value = pcall(clock)
  if not ok then return nil end
  value = E.Readable(value)
  if type(value) == "number" and value >= 0 and value < math.huge then return value end
end

local function canRecord(key, uptime)
  local count = 0
  for pair, seenAt in pairs(recent) do
    if uptime - seenAt >= DUPLICATE_SECONDS then recent[pair] = nil
    else count = count + 1 end
  end
  return recent[key] == nil and count < MAX_RECENT
end

local function validId(value)
  return type(value) == "number" and value >= 1 and value <= MAX_ID and value == math.floor(value)
end

local function nextId()
  local n = EverlootDB.worldPvPNext or 0
  if n >= MAX_ID then return nil end
  EverlootDB.worldPvPNext = n + 1
  return n + 1
end

local function keepEventIds()
  local journal = EverlootDB.worldPvP
  local latest = validId(EverlootDB.worldPvPNext) and EverlootDB.worldPvPNext or 0
  for _, rows in pairs(journal or {}) do
    for _, row in ipairs(rows) do if validId(row.id) then latest = math.max(latest, row.id) end end
  end
  EverlootDB.worldPvPNext = latest
  for _, rows in pairs(journal or {}) do
    for _, row in ipairs(rows) do if not validId(row.id) then row.id = nextId() end end
  end
end

local function capture(attacker, victim)
  if not E:IsEnabled("worldpvp") then return end
  attacker, victim = playerGuid(attacker), playerGuid(victim)
  if not attacker or not victim or attacker == victim then return end
  if currentGuid() ~= attacker or not openWorld() then return end
  local uptime = readClock(GetTime)
  local key = attacker .. ":" .. victim
  if not uptime or not canRecord(key, uptime) then return end
  local opponent = opponentName(victim)
  local capturedAt = readClock(GetServerTime)
  if not opponent or not capturedAt or capturedAt < 1 or capturedAt ~= math.floor(capturedAt) then return end
  local id = nextId()
  if not id then return end

  -- Keep this out of EverlootDB.records, which upload tools read.
  EverlootDB.worldPvP = EverlootDB.worldPvP or {}
  local rows = EverlootDB.worldPvP[attacker] or {}
  while #rows >= MAX_KILLS do table.remove(rows, 1) end
  rows[#rows + 1] = { id = id, opponent = opponent, capturedAt = capturedAt }
  EverlootDB.worldPvP[attacker] = rows
  recent[key] = uptime
end

E:RegisterModule("worldpvp", function()
  for _, api in ipairs({ "UnitGUID", "IsInInstance", "GetInstanceInfo", "GetPlayerInfoByGUID", "GetTime", "GetServerTime" }) do
    if type(_G[api]) ~= "function" then error(api .. " unavailable", 0) end
  end
  local listener = CreateFrame("Frame")
  listener:RegisterEvent("PARTY_KILL")
  listener:SetScript("OnEvent", function(_, event, attacker, victim)
    if event == "PARTY_KILL" then capture(attacker, victim) end
  end)
  frame = listener
  keepEventIds()
  if not EverlootDB.worldPvPNotice then
    print("Everloot: World PvP history is on. Opponent names stay on this computer. Desktop can sync your linked character's killing blows to private website history. You can stop local recording in Everloot Settings or pause website history on your character page.")
    EverlootDB.worldPvPNotice = true
  end
  return "ready (local open-world killing blows)"
end)
