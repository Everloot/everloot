-- Read the current character's quest history, active quests and entry item from the client.
local E = Everloot
local A = {}
E.Attunements = A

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

function A.Read(chain)
  local state = { steps = {}, done = 0 }
  if chain.opensAt then
    local now = read(GetServerTime) or read(time)
    if type(now) == "number" then state.upcoming = now < chain.opensAt end
  end
  if chain.entryItem then state.entry = entryItem(chain.entryItem) end
  local route = factionRoute(chain.routes, read(UnitFactionGroup, "player"))
  if not route or #route.steps == 0 then return state end
  local completed = history()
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
