-- An explicitly requested own-character input for offline simulation. No state or upload is written.
local E = Everloot
local S = {}
E.SimulationProfile = S

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, first, second = pcall(fn, ...)
  if ok then
    if issecretvalue and (issecretvalue(first) or issecretvalue(second)) then return end
    return first, second, true
  end
end

local function whole(value, low, high)
  return type(value) == "number" and value >= low and value <= high and value == math.floor(value)
end

local function token(value, pattern, limit)
  return type(value) == "string" and #value <= limit and value:match(pattern)
end

local function equipment()
  local slots = {}
  for slot = 0, 19 do
    local id, _, available = read(GetInventoryItemID, "player", slot)
    if not available then return nil end
    local item = "null"
    if id ~= nil then
      if not whole(id, 1, 2000000000) then return nil end
      local link = read(GetInventoryItemLink, "player", slot)
      local payload = token(link, "|H(item:%d+[0-9:%-]*)|h", 1024)
      if not payload or tonumber(payload:match("^item:(%d+)")) ~= id then return nil end
      item = '"' .. payload .. '"'
    end
    slots[#slots + 1] = string.format('{"slot":%d,"item":%s}', slot, item)
  end
  return table.concat(slots, ",")
end

function S.Export()
  if read(InCombatLockdown) ~= false then return nil, "Read a simulation profile after combat." end
  local observedAt = read(GetServerTime)
  local _, race = read(UnitRace, "player")
  race = token(race, "^[A-Za-z]+$", 24)
  if not race or not whole(observedAt, 1, 4102444800) then return nil, "Character or server time unavailable." end

  local T = E.Talents
  local okGroups, groups = pcall(T.Groups)
  if not okGroups then return nil, "Active talents unavailable." end
  local active
  for _, entry in ipairs(groups) do if entry.active then active = entry end end
  local config = C_ClassTalents and read(C_ClassTalents.GetActiveConfigID)
  if not active or not whole(config, 1, 2000000000) or active.configID ~= config then
    return nil, "The active talent configuration could not be confirmed."
  end
  local ok, traits = pcall(T.Snapshot, active, true)
  if not ok or not traits then return nil, "A complete active talent snapshot is unavailable." end
  local build = token(traits.clientBuild, "^1%.60%.%d+%.%d+$", 32)
  local class = token(traits.class, "^[A-Z]+$", 24)
  if not build or not class or not whole(traits.level, 1, 100) or not whole(traits.group, 1, 2)
      or not whole(traits.treeId, 1, 2000000000) then return nil, "Forever build or character details unavailable." end

  local gear = equipment()
  if not gear then return nil, "Some equipment details are unavailable. Try again once item links have loaded." end
  -- All string fields below have been restricted to safe characters. Game link display names are omitted.
  local nodes = {}
  for _, node in ipairs(traits.nodes) do
    if not whole(node.nodeId, 1, 2000000000) or not whole(node.ranks, 1, 50)
        or (node.choice ~= nil and not whole(node.choice, 0, 99)) then return nil, "Active talent details unavailable." end
    local choice = node.choice ~= nil and (',"choice":' .. node.choice) or ""
    nodes[#nodes + 1] = string.format('{"nodeId":%d,"ranks":%d%s}', node.nodeId, node.ranks, choice)
  end
  local spec = whole(traits.specId, 1, 2000000000) and tostring(traits.specId) or "null"
  return string.format('{"schemaVersion":1,"kind":"characterSnapshot","clientBuild":"%s","observedAt":%.0f,'
    .. '"class":"%s","race":"%s","level":%d,"equipment":[%s],'
    .. '"talents":{"group":%d,"treeId":%d,"specId":%s,"nodes":[%s]},'
    .. '"missingInputs":["legacyPerks","pet","scenario","engineDataRevision"]}',
    build, observedAt, class, race, traits.level, gear, traits.group, traits.treeId, spec, table.concat(nodes, ","))
end
