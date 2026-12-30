-- Everloot's Attunements page, built from the shared look: the tracked chains as rows under four tabs, then one chain as
-- numbered steps joined by lines, with a panel that says where the chosen step is, what to do and what comes after.
local E = Everloot
local U = E.Window
if not U then return end
local L = U.Look
if not L then return end

local W = 604
local GROUPS = {
  { "class", "My class", 116 }, { "raid", "Raids", 92 }, { "dungeon", "Dungeons", 120 }, { "all", "All", 76 },
}
-- The list fills the page between the tabs and the last line, where the scroll buttons are.
local LIST_TOP, LIST_ROOM, FOOT = 33, 330, 368
local HEADING_H, NOTE_H, CARD_H = 26, 48, 92
-- The chain page: the steps on the left, the panel on the right, both under the chain's header.
local STEPS_TOP, STEPS_W, STEPS_ROOM, STEP_GAP = 62, 330, 300, 12
local STEP_H, SIDE_H, SIDE_GAP = 38, 80, 9
local PANEL_X, PANEL_W, PANEL_H, PAD = 342, 262, 328, 10
local BODY_W, BODY_H = PANEL_W - 2 * PAD, 248

-- Each state in one word for the step's card, and in full for the panel.
local STATUS = {
  complete = { "Done", "Done", "done" },
  active = { "Now", "Now, in your quest log", "heading" },
  next = { "Next", "Next, can be picked up", "heading" },
  blocked = { "Later", "Later, not open yet", "quiet" },
  unknown = { "Unknown", "Unknown", "quiet" },
}
local ACTIONS = { talk = "Talk to", kill = "Kill", collect = "Collect", use = "Use", escort = "Escort", deliver = "Deliver" }
local ENTRY = { carried = "in bags", equipped = "equipped", missing = "not in bags", unknown = "bag state unavailable" }
local KINDS = { raid = "raid", dungeon = "dungeon" }
local PURPOSE = "Pick a chain to see every step"
local STARTED = "Shown here because you have started it"
local NO_ATTUNEMENT = "No attunement needed"
local NO_ATTUNEMENT_WHY = "Blizzard names no attunement for this raid. Unconfirmed in the game."
-- The game's own icons; a class chain has its class's.
local ICONS = {
  raid = "Interface\\Icons\\INV_Misc_Head_Dragon_01", dungeon = "Interface\\Icons\\INV_Misc_Key_03",
  unknown = "Interface\\Icons\\INV_Misc_QuestionMark",
}

local function place(text, x, y, width)
  text:SetPoint("TOPLEFT", x, y)
  text:SetWidth(width)
  return text
end

local function label(parent, x, y, width, size, color, number)
  local s = place(L.Text(parent, size, color, number), x, y, width)
  s:SetWordWrap(false)
  return s
end

local function button(parent, caption, width, style, action)
  local b = L.Button(parent, caption, width, style)
  b:SetScript("OnClick", action)
  return b
end

local function hideTip() if type(GameTooltip) == "table" then GameTooltip:Hide() end end

-- Maps -------------------------------------------------------------------------------------------------------

-- The UiMap id of a step's zone: the catalog's own, else the zone named like it under the Azeroth map, read once
-- from the client ("Stormwind" finds "Stormwind City"). Nil when neither says.
local mapIds
local function mapIdFor(step)
  if type(step.mapId) == "number" then return step.mapId end
  if type(step.location) ~= "string" then return nil end
  if not mapIds then
    -- Read once the client answers; until then, asked again next time.
    if not (C_Map and type(C_Map.GetMapChildrenInfo) == "function") then return nil end
    local ok, list = pcall(C_Map.GetMapChildrenInfo, 947, nil, true)
    if not (ok and type(list) == "table") then return nil end
    mapIds = {}
    for _, info in ipairs(list) do
      if type(info) == "table" and type(info.name) == "string" and type(info.mapID) == "number" then
        mapIds[info.name] = mapIds[info.name] or info.mapID
      end
    end
  end
  if mapIds[step.location] then return mapIds[step.location] end
  for name, id in pairs(mapIds) do
    if name:sub(1, #step.location) == step.location then return id end
  end
end

local REFUSED = "The map would not take a waypoint."

-- A waypoint needs the step's coordinates, the zone's map and a client that sets user waypoints there. Returns the
-- map, or nil and the reason the button is off.
local function waypointMap(step)
  if not (type(step.coords) == "table" and type(step.coords[1]) == "number" and type(step.coords[2]) == "number") then
    return nil, "No map position recorded yet"
  end
  if not (C_Map and type(C_Map.SetUserWaypoint) == "function" and UiMapPoint
    and type(UiMapPoint.CreateFromCoordinates) == "function") then
    return nil, "This version of the game takes no waypoints."
  end
  local mapId = mapIdFor(step)
  if not mapId then return nil, "The game names no map for this place." end
  if type(C_Map.CanSetUserWaypointOnMap) == "function" then
    local ok, can = pcall(C_Map.CanSetUserWaypointOnMap, mapId)
    if ok and can == false then return nil, "The game takes no waypoint on this map." end
  end
  return mapId
end

local function setWaypoint(step)
  local mapId = waypointMap(step)
  if not mapId then return false end
  local ok, point = pcall(UiMapPoint.CreateFromCoordinates, mapId, step.coords[1] / 100, step.coords[2] / 100)
  if not (ok and point) then return false end
  if not pcall(C_Map.SetUserWaypoint, point) then return false end
  if C_SuperTrack and type(C_SuperTrack.SetSuperTrackedUserWaypoint) == "function" then
    pcall(C_SuperTrack.SetSuperTrackedUserWaypoint, true)
  end
  return true
end

-- The game's own map opener (Blizzard_WorldMap), which shows the map at a zone; without it there is no button.
local function canOpenMap(step)
  return mapIdFor(step) ~= nil and type(OpenWorldMap) == "function"
end

local function openMap(step)
  local mapId = mapIdFor(step)
  if not (mapId and type(OpenWorldMap) == "function") then return false end
  return (pcall(OpenWorldMap, mapId))
end

-- Words --------------------------------------------------------------------------------------------------------

local function progressText(chain, state)
  if chain.noAttunement then return NO_ATTUNEMENT end
  if #(chain.routes or {}) == 0 then return "Requirements unverified" end
  if not state.faction then return "Faction route unavailable" end
  if state.complete == nil then return "Quest history unavailable" end
  if state.complete then return chain.kind == "raid" and "Chain complete" or "Tracked quests complete" end
  return state.done .. " of " .. #state.steps .. " steps"
end

-- Only while the client's clock says the raid is still closed; a clock that cannot be read announces nothing.
local function opensText(chain, state)
  if state.upcoming == true and chain.opensAt then return "Opens " .. date("%b %d, %H:%M", chain.opensAt) end
end

local function levelText(quest)
  local parts = {}
  if quest.questLevel then parts[#parts + 1] = "Quest level " .. quest.questLevel end
  if quest.minLevel then parts[#parts + 1] = "from level " .. quest.minLevel end
  return table.concat(parts, "  ·  ")
end

-- A quest by name. Steps of one chain that share a name also say from whom, or where.
local function questName(state, id)
  local own, same = nil, 0
  for _, item in ipairs(state.steps) do if item.quest.id == id then own = item.quest end end
  if not own then return E.Attunements.QuestName(id) or ("quest " .. id) end
  for _, item in ipairs(state.steps) do if item.quest.name == own.name then same = same + 1 end end
  local which = same > 1 and (own.npc or own.location)
  return which and own.name .. " (" .. which .. ")" or own.name
end

-- What has to be done before a quest, by name: all of the first list and any one of the second. When all of the
-- first already includes one of the second, the second asks nothing more and is empty.
local function needsOf(state, quest)
  local all, any, has = {}, {}, {}
  for _, id in ipairs(quest.allOf or {}) do
    all[#all + 1], has[id] = questName(state, id), true
  end
  for _, id in ipairs(quest.anyOf or {}) do
    if has[id] then return all, {} end
    any[#any + 1] = questName(state, id)
  end
  return all, any
end

local function needsText(state, quest)
  local all, any = needsOf(state, quest)
  local parts = {}
  if #all > 0 then parts[1] = "After: " .. table.concat(all, ", ") end
  if #any > 0 then parts[#parts + 1] = "After any of: " .. table.concat(any, ", ") end
  if quest.prerequisitesUnverified then parts[#parts + 1] = "Prerequisites unverified" end
  return table.concat(parts, "  ·  ")
end

-- The group in view: the one the player clicked, else My class, else All for a class without a chain.
local function groupOf(view)
  return view.group or (#E.Attunements.Group("class") > 0 and "class" or "all")
end

local function emptyText(key)
  if key == "class" then
    local class = E.Attunements.Class()
    if not class then return "The game has not said which class this character is yet. All shows every chain." end
    return "Everloot has no attunement chain for the " .. E.Attunements.CLASS_NAMES[class]
      .. " class yet. One shows here when an addon update adds it. All shows every chain."
  end
  local what = key == "raid" and "raid chains" or key == "dungeon" and "dungeon chains" or "chains"
  return "This copy of the addon has no " .. what .. ". They come with the addon's own data, so an update fills this list."
end

local function classOf(chain) return chain.kind == "class" and chain.start and chain.start.class or nil end

-- A chain as this page shows it. A quest of another class is never one to pick up, so its open steps are later ones.
local function readChain(chain)
  local state = E.Attunements.Read(chain)
  local key, start = E.Attunements.StartState(chain, state)
  if key == "class" then
    for _, item in ipairs(state.steps) do
      if item.status == "next" then item.status = "blocked" end
    end
  elseif state.complete then
    start = progressText(chain, state)
  elseif E.Attunements.InProgress(state) then
    start = "In progress"
  end
  return state, key, start
end

-- A bar only where the number of steps done is known.
local function countText(state)
  if #state.steps > 0 and state.faction and state.complete ~= nil then
    return state.done .. " of " .. #state.steps .. " steps"
  end
end

local function setBar(bar, state)
  bar:SetProgress(state.complete and 1 or state.done, state.complete and 1 or #state.steps)
end

local function kindText(chain, state)
  local side = state.faction and state.faction ~= "Both" and state.faction or nil
  local kind = KINDS[chain.kind] or E.Attunements.CLASS_NAMES[classOf(chain)] or "quest"
  local text = side and (side .. " " .. kind) or kind
  return text:sub(1, 1):upper() .. text:sub(2)
end

local function iconOf(chain)
  local class = classOf(chain)
  local name = class and E.Attunements.CLASS_NAMES[class]
  return name and ("Interface\\Icons\\ClassIcon_" .. name) or ICONS[chain.kind] or ICONS.unknown
end

-- Entries under each other ----------------------------------------------------------------------------------

-- A list is an array of entries { kind, height, ... }; only those in view take a frame. Returns the first one in view
-- (less one), the last one, and how far the list can scroll.
local function window(entries, offset, room, gap)
  local function last(from)
    local used, i = 0, from
    while entries[i + 1] and used + entries[i + 1].height <= room do
      i = i + 1
      used = used + entries[i].height + gap
    end
    return math.max(i, math.min(from + 1, #entries))
  end
  local limit = 0
  while last(limit) < #entries do limit = limit + 1 end
  offset = math.max(0, math.min(limit, offset))
  return offset, last(offset), limit
end

-- Frames by kind, made when first needed and used again.
local function newPool(make)
  local pool = { list = {}, used = 0 }
  function pool:Take()
    self.used = self.used + 1
    self.list[self.used] = self.list[self.used] or make()
    self.list[self.used]:Show()
    return self.list[self.used]
  end
  function pool:Finish()
    for i = self.used + 1, #self.list do self.list[i]:Hide() end
    self.used = 0
  end
  return pool
end

-- The list --------------------------------------------------------------------------------------------------

local function listEntries(view, group)
  local A, entries = E.Attunements, {}
  local function add(kind, height, fields)
    fields.kind, fields.height = kind, height
    entries[#entries + 1] = fields
  end
  local function heading(text, note) add("heading", HEADING_H, { text = text, note = note }) end
  local function chains(list, other)
    for _, chain in ipairs(list) do
      local state, key, start = readChain(chain)
      local card = chain.kind == "raid" and not other and A.InProgress(state)
      add(card and "card" or "row", card and CARD_H or L.SIZES.tallRow,
        { chain = chain, state = state, key = key, start = start, other = other })
    end
  end
  local own, class = A.Group("class"), A.CLASS_NAMES[A.Class() or ""]
  if group == "all" then
    local others = {}
    for _, chain in ipairs(A.Group("all")) do
      local mine = false
      for _, c in ipairs(own) do mine = mine or c == chain end
      if not mine and not KINDS[chain.kind] then others[#others + 1] = chain end
    end
    for _, part in ipairs({ { (class or "") .. ", your class", own }, { "Raids", A.Group("raid") },
      { "Dungeons", A.Group("dungeon") }, { "Other classes", others, true } }) do
      if #part[2] > 0 then heading(part[1]); chains(part[2], part[3]) end
    end
  else
    chains(A.Group(group))
  end
  if #entries == 0 then add("note", NOTE_H, { text = emptyText(group) }) end
  view.more = nil
  if group == "class" then
    local started, kinds = {}, {}
    for _, kind in ipairs({ "raid", "dungeon" }) do
      for _, chain in ipairs(A.Group(kind)) do
        if A.InProgress(A.Read(chain)) then
          started[#started + 1] = chain
          kinds[kind] = true
        end
      end
    end
    if #started > 0 then
      heading(kinds.raid and kinds.dungeon and "Raid and dungeon in progress" or kinds.raid and "Raid in progress"
        or "Dungeon in progress", STARTED)
      chains(started)
    end
    local rest = #A.Group("all") - #own - #started
    if rest > 0 then
      view.more = rest .. " more " .. (rest == 1 and "chain" or "chains") .. " under Raids, Dungeons and All."
    end
  end
  return entries
end

local function openChain(view, chain)
  hideTip()
  view.chain, view.page, view.stepOffset, view.unfolded = chain, "chain", nil, false
  view.selected, view.panelQuest, view.note, view.refused = nil, nil, nil, nil
  view.redraw()
end

local function openingText(chain, state)
  local opens = opensText(chain, state)
  return opens and (opens .. "  ·  " .. (chain.unlocks or "")) or chain.unlocks or ""
end

local function drawRow(row, entry)
  local chain, state = entry.chain, entry.state
  row.chain = chain
  row.icon:SetTexture(iconOf(chain))
  row.name:SetText(chain.name)
  row.opens:SetText(openingText(chain, state))
  local count = countText(state)
  local bar = count ~= nil and not entry.other
  row.bar:SetShown(bar)
  row.count:SetShown(bar)
  row.first:SetShown(not bar)
  row.check:SetShown(bar and state.complete == true)
  if bar then
    setBar(row.bar, state)
    row.count:SetText(count)
  end
  local second = entry.start
  row.second:SetTextColor(unpack(L.COLORS[bar and state.complete and "done" or "second"]))
  if entry.other then
    local class = classOf(chain)
    row.first:SetText(#state.steps > 0 and (#state.steps .. " steps") or progressText(chain, state))
    second = E.Attunements.CLASS_NAMES[class] or ""
    row.second:SetTextColor(U.ClassColor(class))
  elseif not bar then
    local first = progressText(chain, state)
    row.first:SetText(first)
    if chain.noAttunement then second = "Unconfirmed in the game" elseif second == first then second = "" end
  end
  row.second:SetText(second)
  row.hints = chain.noAttunement and { { NO_ATTUNEMENT_WHY, "second" } } or {}
end

local function drawCard(card, entry)
  local chain, state = entry.chain, entry.state
  card.chain = chain
  card.icon:SetTexture(iconOf(chain))
  card.name:SetText(chain.name)
  card.opens:SetText(openingText(chain, state))
  card.side:SetText(kindText(chain, state))
  local count = countText(state)
  card.bar:SetShown(count ~= nil)
  if count then setBar(card.bar, state) end
  card.count:SetText(count or progressText(chain, state))
  local item = E.Attunements.Current(state)
  card.mark:SetState(item and item.status or "unknown")
  card.state:SetText(item and STATUS[item.status][1] or "")
  card.step:SetText(item and item.quest.name or "No step can be picked up right now")
  card.zone:SetText(item and item.quest.location or "")
end

local function drawList(f)
  local view = f.attunements
  local group = groupOf(view)
  for _, g in ipairs(GROUPS) do
    view.tabs.tabs[g[1]]:SetText(g[2] .. " (" .. #E.Attunements.Group(g[1]) .. ")")
  end
  view.tabs:Select(group)
  view.shownGroup = group
  local entries = listEntries(view, group)
  local first, last, limit = window(entries, view.listOffset, LIST_ROOM, 0)
  view.listOffset = first
  view.listUp:SetShown(limit > 0)
  view.listDown:SetShown(limit > 0)
  view.listUp:SetEnabled(first > 0)
  view.listDown:SetEnabled(first < limit)
  view.footer:SetText(view.more or "")
  local y = -LIST_TOP
  for i = first + 1, last do
    local entry = entries[i]
    local part = view.listParts[entry.kind]:Take()
    part:ClearAllPoints()
    part:SetPoint("TOPLEFT", 0, y)
    if entry.kind == "row" then drawRow(part, entry)
    elseif entry.kind == "card" then drawCard(part, entry)
    else
      part.text:SetText(entry.text)
      if entry.kind == "heading" then part.note:SetText(entry.note or "") end
    end
    y = y - entry.height
  end
  for _, pool in pairs(view.listParts) do pool:Finish() end
end

-- One chain: its steps ----------------------------------------------------------------------------------------

-- The finished rows at the start, when there are two or more: how many rows, and the words for their steps. The steps
-- keep the numbers of the route, and these are not always 1 to the last one.
local function foldOf(state, rows)
  local count, steps, highest = 0, 0, 0
  for _, row in ipairs(rows) do
    for _, i in ipairs(row) do
      if state.steps[i].status ~= "complete" then row = nil; break end
    end
    if not row then break end
    count = count + 1
    for _, i in ipairs(row) do steps, highest = steps + 1, math.max(highest, i) end
  end
  if count < 2 then return 0 end
  return count, highest == steps and ("Steps 1 to " .. steps .. " done") or (steps .. " steps done")
end

local function stepEntries(view, state, graph)
  local folded, text = foldOf(state, graph.rows)
  local entries = {}
  if folded > 0 then
    entries[1] = { kind = "fold", height = STEP_H, text = text, rows = folded }
  end
  for r = (folded > 0 and not view.unfolded) and folded + 1 or 1, #graph.rows do
    local row = graph.rows[r]
    entries[#entries + 1] = { kind = "steps", height = #row > 1 and SIDE_H or STEP_H, row = row }
  end
  return entries
end

-- A step on its own has one line for its name; steps side by side have two.
local function layStep(card, columns)
  if card.columns == columns then return end
  card.columns = columns
  local alone = columns == 1
  card:SetSize((STEPS_W - (columns - 1) * SIDE_GAP) / columns, alone and STEP_H or SIDE_H)
  local width = card:GetWidth()
  for _, part in ipairs({ card.mark, card.name, card.zone, card.state }) do part:ClearAllPoints() end
  card.mark:SetPoint("TOPLEFT", 6, alone and -10 or -5)
  card.name:SetWordWrap(not alone)
  if alone then
    place(card.name, 32, -5, width - 96):SetHeight(14)
    place(card.zone, 32, -21, width - 96)
    place(card.state, width - 60, -12, 54):SetJustifyH("RIGHT")
  else
    place(card.state, 28, -8, width - 34):SetJustifyH("LEFT")
    place(card.name, 8, -27, width - 16):SetHeight(28)
    place(card.zone, 8, -60, width - 16)
  end
end

local function drawSteps(view, state, graph, shown)
  local entries = stepEntries(view, state, graph)
  if not view.stepOffset then
    -- A chain opens with the step to do in view, and the row before it.
    view.stepOffset = 0
    local current = E.Attunements.Current(state)
    local _, last = window(entries, 0, STEPS_ROOM, STEP_GAP)
    for i, entry in ipairs(entries) do
      for _, n in ipairs(entry.row or {}) do
        if state.steps[n] == current and i > last then view.stepOffset = i - 2 end
      end
    end
  end
  local first, last, limit = window(entries, view.stepOffset, STEPS_ROOM, STEP_GAP)
  view.stepOffset = first
  view.up:SetShown(limit > 0)
  view.down:SetShown(limit > 0)
  view.up:SetEnabled(first > 0)
  view.down:SetEnabled(first < limit)

  local at = {} -- by step number: the middle of its card, its top and its bottom
  local y = -STEPS_TOP
  for i = first + 1, last do
    local entry = entries[i]
    if entry.kind == "fold" then
      local fold = view.stepParts.fold:Take()
      fold:ClearAllPoints()
      fold:SetPoint("TOPLEFT", 0, y)
      fold.text:SetText(entry.text)
      fold.toggle:SetText(view.unfolded and "Fold them" or "Show them")
      if not view.unfolded then
        for r = 1, entry.rows do
          for _, n in ipairs(graph.rows[r]) do at[n] = { x = STEPS_W / 2, bottom = y - entry.height } end
        end
      end
    else
      local columns = #entry.row
      for c, n in ipairs(entry.row) do
        local item, card = state.steps[n], view.stepParts.step:Take()
        local status = STATUS[item.status]
        layStep(card, columns)
        local width = card:GetWidth()
        local x = (c - 1) * (width + SIDE_GAP)
        card:ClearAllPoints()
        card:SetPoint("TOPLEFT", x, y)
        card.item = item
        card.name:SetText(n .. ". " .. item.quest.name)
        card.zone:SetText(item.quest.location or "")
        card.state:SetText(status[1])
        card.state:SetTextColor(unpack(L.COLORS[status[3] == "quiet" and "second" or status[3]]))
        card.mark:SetState(item.status)
        card:SetCurrent(item.status == "active")
        card:SetSelected(item == shown)
        at[n] = { x = x + width / 2, top = y, bottom = y - entry.height }
      end
    end
    y = y - entry.height - STEP_GAP
  end
  for _, pool in pairs(view.stepParts) do pool:Finish() end

  -- Down from a step, across in the gap above the one that needs it, and down into that. Done ones are drawn last,
  -- so a line two steps share shows what is done.
  local lines, thick = view.connectors, L.SIZES.mark / 2
  lines:Begin()
  for _, done in ipairs({ false, true }) do
    for _, edge in ipairs(graph.edges) do
      local from, to = at[edge.from], at[edge.to]
      if from and to and to.top and (state.steps[edge.from].status == "complete") == done then
        local color, turn = done and "done" or "line", to.top + STEP_GAP / 2
        lines:Add(from.x - thick, from.bottom, from.bottom - turn, false, color)
        if from.x ~= to.x then
          lines:Add(math.min(from.x, to.x) - thick, turn, math.abs(from.x - to.x) + 2 * thick, true, color)
        end
        local open = state.steps[edge.to].status
        lines:Add(to.x - thick, turn, STEP_GAP / 2, false, done and open ~= "blocked" and open ~= "unknown" and "done" or "line")
      end
    end
  end
  lines:End()
end

-- One chain: the panel ----------------------------------------------------------------------------------------

local function inWords(names, last)
  if #names < 2 then return names[1] end
  return table.concat(names, ", ", 1, #names - 1) .. " " .. last .. " " .. names[#names]
end

-- The steps that need this one, from the chain's own data, each once with everything it needs; nil when it names none.
local function afterText(state, graph, index)
  local lines, listed = {}, {}
  for _, edge in ipairs(graph.edges) do
    if edge.from == index and not listed[edge.to] then
      listed[edge.to] = true
      local quest = state.steps[edge.to].quest
      local all, any = needsOf(state, quest)
      local text = edge.to .. ". " .. questName(state, quest.id)
      if #all + #any > 1 then
        local rule = {}
        if #all > 0 then rule[1] = inWords(all, "and") .. (#all > 1 and " are done" or " is done") end
        if #any > 0 then rule[#rule + 1] = (#any > 1 and "any one of " or "") .. inWords(any, "or") .. " is done" end
        text = text .. ", once " .. table.concat(rule, " and ")
      end
      lines[#lines + 1] = text
    end
  end
  return #lines > 0 and table.concat(lines, "\n") or nil
end

-- Why the panel has no step to open on, in plain words.
local function noStepText(chain, state, key, start)
  if chain.noAttunement then return NO_ATTUNEMENT_WHY end
  if #(chain.routes or {}) == 0 then return "Everloot has no steps for this chain yet." end
  if #state.steps == 0 then return "There are no steps for this character's faction." end
  local pick = " Click a step to read about it."
  if state.complete then return "This chain is finished, so there is no step to do now." .. pick end
  if key == "class" then return "These quests are for another class. " .. start .. "." .. pick end
  if state.complete == nil then
    return "The game has not given this character's quest history, so Everloot cannot say which step comes now." .. pick
  end
  return "No step can be picked up right now. " .. start .. "." .. pick
end

local function drawPanel(view, state, graph, item, index, words)
  local panel = view.panel
  local quest = item and item.quest
  if view.panelQuest ~= (quest and quest.id) then
    view.panelQuest, view.note, view.refused = quest and quest.id, nil, nil
    panel.scroll:SetVerticalScroll(0)
  end
  panel.item = item
  panel.empty:SetShown(quest == nil)
  panel.scroll:SetShown(quest ~= nil)
  panel.show:SetShown(quest ~= nil)
  panel.note:SetShown(quest ~= nil)
  if not quest then
    panel.empty:SetText(words)
    panel.map:Hide()
    panel.more:Hide()
    return
  end
  local status = STATUS[item.status]
  panel.mark:SetState(item.status)
  panel.status:SetText("Step " .. index .. " of " .. #state.steps .. "  ·  " .. status[2])
  local where = quest.location
  if type(quest.coords) == "table" and type(quest.coords[1]) == "number" and type(quest.coords[2]) == "number" then
    where = (where or "") .. string.format("  %.1f, %.1f", quest.coords[1], quest.coords[2])
  end
  local texts = {
    name = quest.name, level = levelText(quest), needs = needsText(state, quest),
    where = where or "Location not recorded", from = quest.npc, todo = quest.instruction,
    after = afterText(state, graph, index),
  }
  panel.labels.todo:SetText(ACTIONS[quest.action] and ("What to do  ·  " .. ACTIONS[quest.action]) or "What to do")
  local y = 24
  for _, key in ipairs({ "name", "level", "needs", "where", "from", "todo", "after" }) do
    local part, text, caption = panel[key], texts[key], panel.labels[key]
    local shown = text ~= nil and text ~= ""
    part:SetShown(shown)
    if caption then caption:SetShown(shown) end
    if shown then
      if caption then
        y = y + 5
        caption:SetPoint("TOPLEFT", 0, -y)
        y = y + 15
      end
      part:SetText(text)
      part:SetPoint("TOPLEFT", 0, -y)
      y = y + (tonumber((part:GetStringHeight())) or 14) + 3
    end
  end
  panel.body:SetHeight(y)
  panel.over = math.max(0, y - BODY_H)
  local scrolled = math.min(panel.over, panel.scroll:GetVerticalScroll() or 0)
  panel.scroll:SetVerticalScroll(scrolled)
  panel.more:SetShown(panel.over > 0)
  panel.more:SetText(scrolled < panel.over and "More" or "Top")

  local mapId, why = waypointMap(quest)
  if view.refused then why = REFUSED end
  panel.show:SetEnabled(mapId ~= nil and not view.refused)
  panel.note:SetText(why or view.note or "")
  panel.map:SetShown(canOpenMap(quest))
end

local function drawChain(f)
  local view = f.attunements
  local chain = view.chain
  local state, key, start = readChain(chain)
  local progress, count = progressText(chain, state), countText(state)
  view.title:SetText(chain.name)
  local about = { kindText(chain, state) .. " chain" }
  if count or start ~= progress then about[#about + 1] = start end
  about[#about + 1] = opensText(chain, state)
  view.summary:SetText(table.concat(about, "  ·  "))
  view.bar:SetShown(count ~= nil)
  if count then setBar(view.bar, state) end
  view.count:SetText(count or progress)
  view.check:SetShown(count ~= nil and state.complete == true)
  view.entry:SetShown(chain.entryItem ~= nil)
  if chain.entryItem then view.entry:SetText(chain.entryItem.name .. ": " .. ENTRY[state.entry]) end

  local graph = E.Attunements.Graph(state)
  local item, index
  for i, step in ipairs(state.steps) do
    if step.quest.id == view.selected then item, index = step, i end
  end
  if not item then item, index = E.Attunements.Current(state) end
  view.noSteps:SetShown(#state.steps == 0)
  view.noSteps:SetText(chain.noAttunement and (NO_ATTUNEMENT .. ", so there are no steps.") or "No steps to show.")
  drawSteps(view, state, graph, item)
  drawPanel(view, state, graph, item, index, noStepText(chain, state, key, start))
end

-- The page --------------------------------------------------------------------------------------------------

local function refresh(f)
  local view = f.attunements
  local chain = view.page == "chain"
  view.list:SetShown(not chain)
  view.chainPage:SetShown(chain)
  if chain then drawChain(f) else drawList(f) end
end

local function redraw(f)
  local ok, err = pcall(refresh, f)
  if not ok then U.Fail(err) end
end

local function newRow(view, list)
  local row = L.Row(list, W, "tall")
  row.icon = L.Icon(row, 28)
  row.icon:SetPoint("TOPLEFT", 8, -6)
  row.name = place(row:AddText("title"), 46, -4, 320)
  row.opens = place(row:AddText("label", "quiet"), 46, -23, 320)
  row.bar = L.Bar(row, 130)
  row.bar:SetPoint("TOPLEFT", 380, -9)
  row.count = place(row:AddText("label", "text", true), 518, -6, 82)
  row.first = place(row:AddText("label"), 380, -6, 220)
  row.check = L.Mark(row, "check", "done")
  row.check:SetPoint("TOPLEFT", 364, -23)
  row.second = place(row:AddText("label", "second"), 380, -23, 220)
  row:SetScript("OnClick", function(self) openChain(view, self.chain) end)
  return row
end

local function newCard(view, list)
  local card = L.CardButton(list, W, CARD_H - 4)
  card.icon = L.Icon(card, 40)
  card.icon:SetPoint("TOPLEFT", 10, -8)
  card.name = place(card:AddText("title"), 60, -8, 320)
  card.opens = place(card:AddText("label", "quiet"), 60, -28, 320)
  card.side = place(card:AddText("label", "second"), 400, -8, 194)
  card.bar = L.Bar(card, 108)
  card.bar:SetPoint("TOPLEFT", 400, -31)
  card.count = place(card:AddText("label", "text", true), 514, -28, 84)
  card.mark = L.StepMark(card)
  card.mark:SetPoint("TOPLEFT", 21, -58)
  card.state = place(card:AddText("label", "heading"), 60, -61, 36)
  card.step = place(card:AddText("body"), 98, -60, 238)
  card.zone = place(card:AddText("label", "quiet"), 342, -61, 134)
  local function open() openChain(view, card.chain) end
  card.see = button(card, "See the steps", 110, nil, open)
  card.see:SetPoint("TOPLEFT", W - 120, -54)
  card:SetScript("OnClick", open)
  return card
end

local function build(f, parent)
  local view = { page = "list", listOffset = 0, unfolded = false }
  f.attunements = view
  view.redraw = function() redraw(f) end

  local list = CreateFrame("Frame", nil, parent)
  list:SetAllPoints()
  view.list = list
  view.tabs = L.Tabs(list, W, GROUPS, function(key)
    view.group, view.listOffset = key, 0
    hideTip()
    redraw(f)
  end)
  view.tabs:SetPoint("TOPLEFT", 0, 0)
  view.purpose = label(list, 410, -7, 190, "label", "quiet")
  view.purpose:SetJustifyH("RIGHT")
  view.purpose:SetText(PURPOSE)
  view.listParts = {
    row = newPool(function() return newRow(view, list) end),
    card = newPool(function() return newCard(view, list) end),
    heading = newPool(function()
      local h = CreateFrame("Frame", nil, list)
      h:SetSize(W, HEADING_H)
      h.text = label(h, 8, -8, 270, "label", "heading")
      h.note = label(h, 290, -8, 306, "label", "quiet")
      h.note:SetJustifyH("RIGHT")
      return h
    end),
    note = newPool(function()
      local n = CreateFrame("Frame", nil, list)
      n:SetSize(W, NOTE_H)
      n.text = place(L.Text(n, "body", "second"), 8, -8, W - 16)
      return n
    end),
  }
  view.footer = label(list, 8, -FOOT - 4, W - 180, "label", "quiet")
  local function scrollList(by)
    view.listOffset = view.listOffset + by
    hideTip()
    redraw(f)
  end
  list:EnableMouseWheel(true)
  list:SetScript("OnMouseWheel", function(_, delta) scrollList(delta > 0 and -1 or 1) end)
  view.listUp = button(list, "Scroll up", 78, "quiet", function() scrollList(-1) end)
  view.listUp:SetPoint("TOPLEFT", W - 164, -FOOT)
  view.listDown = button(list, "Scroll down", 82, "quiet", function() scrollList(1) end)
  view.listDown:SetPoint("TOPLEFT", W - 82, -FOOT)

  -- The chain page.
  local page = CreateFrame("Frame", nil, parent)
  page:SetAllPoints()
  page:Hide()
  view.chainPage = page
  view.back = button(page, "Back", 60, nil, function()
    view.page, view.chain, view.selected = "list", nil, nil
    hideTip()
    redraw(f)
  end)
  view.back:SetPoint("TOPLEFT", 0, -4)
  local head = CreateFrame("Frame", nil, page)
  head:SetPoint("TOPLEFT", 72, 0)
  head:SetSize(W - 72, STEPS_TOP - 8)
  view.head = head
  view.title = label(head, 0, -2, 306, "name")
  view.summary = label(head, 0, -31, 306, "label", "quiet")
  view.bar = L.Bar(head, 120)
  view.bar:SetPoint("TOPLEFT", 318, -10)
  view.count = label(head, 318, -7, 200, "label", "text", true)
  view.count:SetJustifyH("RIGHT")
  view.check = L.Mark(head, "check", "done")
  view.check:SetPoint("TOPLEFT", 520, -8)
  view.entry = label(head, 318, -31, 214, "label", "second")
  L.ShowCut(head, { view.title, view.summary, view.count, view.entry })

  view.noSteps = place(L.Text(page, "body", "second"), 0, -STEPS_TOP, STEPS_W)
  view.connectors = L.Connectors(page)
  local function scrollSteps(by)
    view.stepOffset = (view.stepOffset or 0) + by
    hideTip()
    redraw(f)
  end
  view.stepParts = {
    step = newPool(function()
      local card = L.CardButton(page, STEPS_W, STEP_H)
      card.mark = L.StepMark(card)
      card.name = card:AddText("label", "text")
      card.zone = card:AddText("label", "quiet")
      card.state = card:AddText("label", "second")
      card:SetScript("OnClick", function(self)
        view.selected = self.item.quest.id
        redraw(f)
      end)
      return card
    end),
    fold = newPool(function()
      local fold = L.Card(page, STEPS_W, STEP_H)
      fold.check = L.Mark(fold, "check", "done")
      fold.check:SetPoint("TOPLEFT", 9, -13)
      fold.text = label(fold, 32, -12, 200, "label", "text")
      fold.toggle = button(fold, "Show them", 84, "quiet", function()
        view.unfolded, view.stepOffset = not view.unfolded, 0
        redraw(f)
      end)
      fold.toggle:SetPoint("TOPLEFT", STEPS_W - 92, -9)
      return fold
    end),
  }
  page:EnableMouseWheel(true)
  page:SetScript("OnMouseWheel", function(_, delta) scrollSteps(delta > 0 and -1 or 1) end)
  view.up = button(page, "Scroll up", 78, "quiet", function() scrollSteps(-1) end)
  view.up:SetPoint("TOPLEFT", STEPS_W - 164, -FOOT)
  view.down = button(page, "Scroll down", 82, "quiet", function() scrollSteps(1) end)
  view.down:SetPoint("TOPLEFT", STEPS_W - 82, -FOOT)

  local panel = L.Card(page, PANEL_W, PANEL_H)
  panel:SetPoint("TOPLEFT", PANEL_X, -STEPS_TOP)
  view.panel = panel
  panel.empty = place(L.Text(panel, "body", "second"), PAD, -PAD, BODY_W)
  -- Text longer than the panel scrolls: with the wheel, or with the small button.
  local scroll = CreateFrame("ScrollFrame", nil, panel)
  scroll:SetPoint("TOPLEFT", PAD, -PAD)
  scroll:SetSize(BODY_W, BODY_H)
  local body = CreateFrame("Frame", nil, scroll)
  body:SetSize(BODY_W, BODY_H)
  scroll:SetScrollChild(body)
  panel.scroll, panel.body, panel.over, panel.labels = scroll, body, 0, {}
  local function scrollPanel(to)
    scroll:SetVerticalScroll(math.max(0, math.min(panel.over, to)))
    redraw(f)
  end
  scroll:EnableMouseWheel(true)
  scroll:SetScript("OnMouseWheel", function(_, delta) scrollPanel((scroll:GetVerticalScroll() or 0) - delta * 30) end)
  panel.mark = L.StepMark(body)
  panel.mark:SetPoint("TOPLEFT", 0, 0)
  panel.status = label(body, 24, -3, BODY_W - 24, "label", "second")
  for _, part in ipairs({ { "name", "title" }, { "level", "label", "second" }, { "needs", "label", "second" },
    { "where", "body", nil, "Where" }, { "from", "body", nil, "From whom" }, { "todo", "body", nil, "What to do" },
    { "after", "body", nil, "After this" } }) do
    local s = L.Text(body, part[2], part[3])
    s:SetWidth(BODY_W)
    panel[part[1]] = s
    if part[4] then
      panel.labels[part[1]] = L.Text(body, "label", "quiet")
      panel.labels[part[1]]:SetText(part[4])
    end
  end
  panel.note = label(panel, PAD, -(PANEL_H - 56), BODY_W, "label", "second")
  panel.show = button(panel, "Show on map", 110, "main", function()
    if setWaypoint(panel.item.quest) then
      view.note = "Waypoint set on the map."
    else
      view.refused = true -- until another step is chosen
    end
    redraw(f)
  end)
  panel.show:SetPoint("TOPLEFT", PAD, -(PANEL_H - 34))
  panel.map = button(panel, "Open map", 80, nil, function()
    view.note = not openMap(panel.item.quest) and "The map could not be opened." or nil
    redraw(f)
  end)
  panel.map:SetPoint("TOPLEFT", PAD + 116, -(PANEL_H - 34))
  panel.more = button(panel, "More", 40, "quiet", function()
    local at = scroll:GetVerticalScroll() or 0
    scrollPanel(at < panel.over and at + BODY_H - 30 or 0)
  end)
  panel.more:SetPoint("TOPLEFT", PANEL_W - PAD - 40, -(PANEL_H - 32))
end

U.Views.attunements = { build = build, refresh = refresh }
