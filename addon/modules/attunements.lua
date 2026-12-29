-- Read the current character's quest history, active quests and entry item from the client, say whether a chain
-- can be started now, and lay a route out as a graph for the window.
local E = Everloot
local A = {}
E.Attunements = A

local CLASS_NAMES = { WARRIOR = "Warrior", PALADIN = "Paladin", HUNTER = "Hunter", ROGUE = "Rogue", PRIEST = "Priest",
  SHAMAN = "Shaman", MAGE = "Mage", WARLOCK = "Warlock", DRUID = "Druid" }
A.CLASS_NAMES = CLASS_NAMES
-- A graph row holds at most this many steps side by side; a longer row of independent steps continues below.
local COLUMNS = 3

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, ...)
  if ok then return E.Readable(value) end
end

local function factionRoute(routes, faction)
  local both
  for _, route in ipairs(routes) do
    if route.faction == faction then return route end
    if route.faction == "Both" then both = route end
  end
  return both
end

local function history()
  local ids = read(C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs)
  if type(ids) ~= "table" then return nil end
  local completed = {}
  for _, value in ipairs(ids) do
    local id = E.Readable(value)
    if type(id) ~= "number" or id < 1 or id % 1 ~= 0 then return nil end
    completed[id] = true
  end
  return completed
end

local function eligible(quest, completed)
  for _, id in ipairs(quest.allOf or {}) do
    if not completed[id] then return false end
  end
  if not quest.anyOf then return true end
  for _, id in ipairs(quest.anyOf) do
    if completed[id] then return true end
  end
  return false
end

local function entryItem(item)
  local equipped = read(GetInventoryItemID, "player", INVSLOT_NECK or 2)
  if equipped == item.id then return "equipped" end
  local bags = read(E.Inventory and E.Inventory.CurrentBagItems)
  if type(bags) ~= "table" then return "unknown" end
  for _, slot in ipairs(bags) do
    if slot.id == item.id then return "carried" end
  end
  return "missing"
end

--- The player's class token ("WARLOCK"), or nil when the client cannot say.
function A.Class()
  if type(UnitClass) ~= "function" then return nil end
  local ok, _, token = pcall(UnitClass, "player")
  token = ok and E.Readable(token) or nil
  return type(token) == "string" and CLASS_NAMES[token] and token or nil
end

--- The catalog's chains in one of the window's groups, in catalog order: "class" (the chains of the player's own
--- class), "raid", "dungeon" or "all". Another class's chain is in "all" only.
function A.Group(key)
  local class, list = key == "class" and A.Class() or nil, {}
  for _, chain in ipairs(E.AttunementData or {}) do
    local mine = chain.kind == "class" and class ~= nil and chain.start ~= nil and chain.start.class == class
    if key == "all" or (key == "class" and mine) or (key ~= "class" and chain.kind == key) then list[#list + 1] = chain end
  end
  return list
end

--- The route this character follows in a chain, by faction; nil when the chain has none for it.
function A.Route(chain)
  return factionRoute(chain.routes or {}, read(UnitFactionGroup, "player"))
end

--- A tracked quest's name from any chain in the catalog, or nil.
function A.QuestName(id)
  for _, chain in ipairs(E.AttunementData or {}) do
    for _, route in ipairs(chain.routes or {}) do
      for _, step in ipairs(route.steps) do
        if step.id == id then return step.name end
      end
    end
  end
end

local function readChain(chain, readHistory)
  local state = { steps = {}, done = 0 }
  if chain.opensAt then
    local now = read(GetServerTime) or read(time)
    if type(now) == "number" then state.upcoming = now < chain.opensAt end
  end
  if chain.entryItem then state.entry = entryItem(chain.entryItem) end
  local route = factionRoute(chain.routes, read(UnitFactionGroup, "player"))
  if not route or #route.steps == 0 then return state end
  local completed = readHistory()
  local level = read(UnitLevel, "player")
  local levelKnown = type(level) == "number" and level > 0
  state.faction = route.faction
  for _, quest in ipairs(route.steps) do
    local status
    if completed and completed[quest.id] then
      status = "complete"
      state.done = state.done + 1
    elseif read(C_QuestLog and C_QuestLog.IsOnQuest, quest.id) == true then
      status = "active"
    elseif quest.minLevel and levelKnown and level < quest.minLevel then
      status = "blocked"
    elseif not completed or quest.prerequisitesUnverified or (quest.minLevel and not levelKnown) then
      status = "unknown"
    else
      status = eligible(quest, completed) and "next" or "blocked"
    end
    state.steps[#state.steps + 1] = { quest = quest, status = status }
  end
  if completed then
    if route.finish then
      state.complete = #route.finish > 0
      for _, id in ipairs(route.finish) do
        if not completed[id] then state.complete = false; break end
      end
    else
      state.complete = state.done == #state.steps
    end
  end
  return state
end

function A.Read(chain)
  return readChain(chain, history)
end

--- The step to do now and its number in the route: the first one in the quest log, else the first that can be picked
--- up. Nil for a finished chain, and when no step is known to be open.
function A.Current(state)
  if state.complete then return nil end
  for _, status in ipairs({ "active", "next" }) do
    for i, item in ipairs(state.steps) do
      if item.status == status then return item, i end
    end
  end
end

--- Whether this character is on its way in a chain: a step done or in the quest log, and the chain not finished.
function A.InProgress(state)
  if state.complete then return false end
  if state.done > 0 then return true end
  for _, item in ipairs(state.steps) do
    if item.status == "active" then return true end
  end
  return false
end

function A.OnyxiaReadiness()
  for _, chain in ipairs(E.AttunementData or {}) do
    if chain.id == "onyxia" then
      local state = A.Read(chain)
      local nextStep
      if not state.complete then
        for _, step in ipairs(state.steps) do
          if step.status == "active" then
            nextStep = step
            break
          end
          if step.status == "next" and not nextStep then nextStep = step end
        end
      end
      return { entry = state.entry, faction = state.faction, complete = state.complete,
        questId = nextStep and nextStep.quest.id, active = nextStep and nextStep.status == "active" }
    end
  end
end

--- Progress summaries for routes this character can use, from one completed-quest reading.
function A.Progress()
  local class, completed = A.Class(), nil
  local read = false
  local function sharedHistory()
    if not read then completed, read = history(), true end
    return completed
  end
  local entries = {}
  for _, chain in ipairs(E.AttunementData or {}) do
    if not chain.start or not chain.start.class or chain.start.class == class then
      local state = readChain(chain, sharedHistory)
      if #state.steps > 0 then entries[#entries + 1] = { name = chain.name, state = state } end
    end
  end
  return entries
end

-- The level a route can be started at: the route's own, else the chain's, else the lowest minimum among the steps
-- nothing comes before.
local function startLevel(chain, route)
  if route.start and route.start.minLevel then return route.start.minLevel end
  if chain.start and chain.start.minLevel then return chain.start.minLevel end
  local lowest
  for _, step in ipairs(route.steps) do
    if step.minLevel and not step.allOf and not step.anyOf then
      lowest = math.min(lowest or step.minLevel, step.minLevel)
    end
  end
  return lowest
end

--- Whether this character can begin a chain now, in words, from what the client says. `state` is A.Read(chain).
--- Returns a key and the line the chooser shows: "complete", "progress" (steps done), "ready", "level" (too low),
--- "class" (another class's chain), "faction" (no route for this faction), "quest" (a quest comes first),
--- "open" (a raid with no attunement), "unverified" (nothing published) or "unknown" (the client could not say).
function A.StartState(chain, state)
  state = state or A.Read(chain)
  local start = chain.start or {}
  local classToken = A.Class()
  if start.class and classToken and start.class ~= classToken then
    return "class", "Requires: " .. (CLASS_NAMES[start.class] or start.class)
  end
  if chain.noAttunement then return "open", "No attunement needed" end
  if #(chain.routes or {}) == 0 then return "unverified", "Requirements unverified" end
  local faction = read(UnitFactionGroup, "player")
  local route = factionRoute(chain.routes, faction)
  if not route then
    return "faction", type(faction) == "string" and ("Not for " .. faction) or "Faction route unavailable"
  end
  if state.complete then return "complete", "Chain complete" end
  if state.done > 0 then return "progress", "In progress" end
  local minLevel = startLevel(chain, route)
  local level = read(UnitLevel, "player")
  if minLevel and type(level) == "number" and level > 0 and level < minLevel then
    return "level", "Starts at level " .. minLevel .. ", you are " .. level
  end
  local requires = (route.start and route.start.requires) or start.requires
  if requires and #requires > 0 then
    local completed = history()
    if not completed then return "unknown", "Quest history unavailable" end
    for _, id in ipairs(requires) do
      if not completed[id] then
        return "quest", "Requires a quest first: " .. (A.QuestName(id) or ("quest " .. id))
      end
    end
  end
  if start.class and not classToken then return "unknown", "Class unavailable" end
  return "ready", minLevel and ("You can start now, from level " .. minLevel) or "You can start now"
end

--- The route's steps as a graph for the window: each step's row is the longest run of prerequisites before it
--- among the route's own steps, steps of one depth sit side by side in route order (at most COLUMNS to a row, the
--- rest continue below), and an edge runs from each prerequisite to the step that needs it. Marks each item with
--- its row and column; returns { rows = { { stepIndex, ... }, ... }, edges = { { from = i, to = j, any = bool } } }.
function A.Graph(state)
  local steps = state.steps
  local index, depth = {}, {}
  for i, item in ipairs(steps) do index[item.quest.id] = i end
  local function depthOf(i)
    if depth[i] then return depth[i] end
    depth[i] = 0
    local quest, d = steps[i].quest, 0
    for _, list in ipairs({ quest.allOf or {}, quest.anyOf or {} }) do
      for _, id in ipairs(list) do
        local j = index[id]
        if j and j ~= i then d = math.max(d, depthOf(j) + 1) end
      end
    end
    depth[i] = d
    return d
  end
  local byDepth = {}
  for i in ipairs(steps) do
    local d = depthOf(i) + 1
    byDepth[d] = byDepth[d] or {}
    table.insert(byDepth[d], i)
  end
  local rows = {}
  for d = 1, #steps do
    local list = byDepth[d]
    if not list then break end
    for first = 1, #list, COLUMNS do
      local row = {}
      for k = first, math.min(first + COLUMNS - 1, #list) do row[#row + 1] = list[k] end
      rows[#rows + 1] = row
    end
  end
  for r, row in ipairs(rows) do
    for c, i in ipairs(row) do steps[i].row, steps[i].column = r, c end
  end
  local edges = {}
  for i, item in ipairs(steps) do
    local quest = item.quest
    for _, list in ipairs({ quest.allOf or {}, quest.anyOf or {} }) do
      for _, id in ipairs(list) do
        local j = index[id]
        if j and j ~= i then edges[#edges + 1] = { from = j, to = i, any = list == quest.anyOf } end
      end
    end
  end
  return { rows = rows, edges = edges }
end
