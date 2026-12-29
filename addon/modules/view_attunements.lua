-- Everloot's Attunements tab: a chooser of the tracked chains in four groups, then one chain as a clickable graph of its steps
-- with a pane that says where the chosen step is and what to do, and a waypoint when the client allows one.
local E = Everloot
local U = E.Window
if not U then return end

local C = U.COLORS
local W = 604
-- The chooser: the groups in a row, then two cards to a row, three rows in view.
local CARD_W, CARD_H, CARD_GAP, CARD_ROWS, CARD_TOP = 296, 94, 8, 3, 58
local GROUPS = { { "class", "My class" }, { "raid", "Raids" }, { "dungeon", "Dungeons" }, { "all", "All" } }
local GROUP_W, GROUP_TOP = 110, 28
-- The chain page: the graph on the left, the step pane on the right, both under the chain's header lines.
local PANEL_TOP, PANEL_H, GRAPH_W, PANE_X, PANE_W = 100, 262, 330, 338, 266
local ROW_H, BOX_H, GRAPH_ROWS, GRAPH_PAD = 34, 24, 7, 10
local STATUS = {
  complete = { "Done", C.accent }, next = { "Next", C.gold }, active = { "In progress", C.gold },
  blocked = { "Later", C.muted }, unknown = { "Unknown", C.muted },
}
local ACTIONS = { talk = "Talk to", kill = "Kill", collect = "Collect", use = "Use", escort = "Escort", deliver = "Deliver" }
local ENTRY = { carried = "in bags", equipped = "equipped", missing = "not in bags", unknown = "bag state unavailable" }
local PURPOSE = "Pick a chain to see every step, where it is and what to do."
local PANE_EMPTY = "Click a step for where it is and what to do."
local NO_ATTUNEMENT = "No attunement needed"
local NO_ATTUNEMENT_WHY = "Blizzard names no attunement for this raid. Unconfirmed in the game."
local DONE_FILL, LIVE_FILL, LATER_FILL = { 0.24, 0.36, 0.12, 1 }, { 0.36, 0.30, 0.13, 1 }, { 0.12, 0.13, 0.14, 1 }
-- The game's own ready-check tick, inline before a done step's name.
local CHECK = "|TInterface\\RaidFrame\\ReadyCheck-Ready:12:12|t"

local function label(parent, x, y, width, size, color)
  local line = U.Text(parent, size, nil, color)
  line:SetPoint("TOPLEFT", x, y)
  line:SetWidth(width)
  line:SetWordWrap(false)
  return line
end

local function control(parent, caption, x, y, action, width)
  local button = U.Control(parent, caption, width or 72, 22, 11)
  button:SetPoint("TOPLEFT", x, y)
  button:SetScript("OnClick", action)
  return button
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

-- A waypoint needs the zone's map, the step's coordinates and a client that sets user waypoints there.
local function waypointMap(step)
  local mapId = mapIdFor(step)
  if not (mapId and type(step.coords) == "table" and type(step.coords[1]) == "number" and type(step.coords[2]) == "number") then return nil end
  if not (C_Map and type(C_Map.SetUserWaypoint) == "function" and UiMapPoint and type(UiMapPoint.CreateFromCoordinates) == "function") then return nil end
  if type(C_Map.CanSetUserWaypointOnMap) == "function" then
    local ok, can = pcall(C_Map.CanSetUserWaypointOnMap, mapId)
    if ok and can == false then return nil end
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

local function whereText(quest)
  local where = quest.location
  if type(quest.coords) == "table" and type(quest.coords[1]) == "number" and type(quest.coords[2]) == "number" then
    where = (where or "") .. string.format("  %.1f, %.1f", quest.coords[1], quest.coords[2])
  end
  if quest.npc then where = (where and (where .. "  ") or "") .. quest.npc end
  return where
end

local function levelText(quest)
  local parts = {}
  if quest.questLevel then parts[#parts + 1] = "Quest level " .. quest.questLevel end
  if quest.minLevel then parts[#parts + 1] = "from level " .. quest.minLevel end
  return table.concat(parts, "  ·  ")
end

local function needsText(quest, names)
  local parts = {}
  for _, group in ipairs({ { quest.allOf, "After" }, { quest.anyOf, "After any of" } }) do
    if group[1] and #group[1] > 0 then
      local needs = {}
      for _, id in ipairs(group[1]) do needs[#needs + 1] = names[id] or ("quest " .. id) end
      parts[#parts + 1] = group[2] .. ": " .. table.concat(needs, ", ")
    end
  end
  if quest.prerequisitesUnverified then parts[#parts + 1] = "Prerequisites unverified" end
  return table.concat(parts, "  ·  ")
end

local function actionText(state)
  if state.complete then return nil end
  local active, nextQuest, count = nil, nil, 0
  for _, item in ipairs(state.steps) do
    if item.status == "active" then
      active = active or item.quest
      count = count + 1
    elseif item.status == "next" then
      nextQuest = nextQuest or item.quest
      count = count + 1
    end
  end
  local quest = active or nextQuest
  if not quest then return nil end
  local text = (active and "In progress: " or "Next: ") .. quest.name
  if quest.location then text = text .. "  |  " .. quest.location end
  if count > 1 then text = text .. "  (+" .. (count - 1) .. " more)" end
  return text
end

-- The chooser ----------------------------------------------------------------------------------------------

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

local function cardProgress(chain, state)
  local progress, opens = progressText(chain, state), opensText(chain, state)
  if chain.noAttunement then return opens or "" end
  if #(chain.routes or {}) == 0 then return opens or progress end
  return opens and (opens .. "  ·  " .. progress) or progress
end

-- Everything a card says, in full: a line too long for the card shows whole here.
local function cardTip(card)
  local chain = card.chain
  if not (chain and type(GameTooltip) == "table") then return end
  GameTooltip:SetOwner(card, "ANCHOR_RIGHT")
  GameTooltip:AddLine(chain.name, 1, 1, 1, true)
  if chain.unlocks then GameTooltip:AddLine(chain.unlocks, 0.788, 0.765, 0.69, true) end
  local state = E.Attunements.Read(chain)
  local progress = cardProgress(chain, state)
  local _, start = E.Attunements.StartState(chain, state)
  if progress ~= "" then GameTooltip:AddLine(progress, C.gold[1], C.gold[2], C.gold[3], true) end
  if start ~= progress then GameTooltip:AddLine(start, C.accent[1], C.accent[2], C.accent[3], true) end
  if chain.noAttunement then GameTooltip:AddLine(NO_ATTUNEMENT_WHY, 0.788, 0.765, 0.69, true) end
  GameTooltip:Show()
end

local function drawCards(f)
  local view = f.attunements
  local group, catalog = groupOf(view), {}
  for _, g in ipairs(GROUPS) do
    local key, chains = g[1], E.Attunements.Group(g[1])
    local tab = view.groups[key]
    tab:SetText(g[2] .. " (" .. #chains .. ")")
    if key == group then catalog = chains; tab:LockHighlight() else tab:UnlockHighlight() end
  end
  view.shownGroup = group
  local rowsTotal = math.ceil(#catalog / 2)
  local limit = math.max(0, rowsTotal - CARD_ROWS)
  view.cardOffset = math.min(limit, math.max(0, view.cardOffset))
  view.cardUp:SetShown(view.cardOffset > 0)
  view.cardDown:SetShown(view.cardOffset < limit)
  view.empty:SetShown(#catalog == 0)
  if #catalog == 0 then view.empty:SetText(emptyText(group)) end
  for i, card in ipairs(view.cards) do
    local chain = catalog[view.cardOffset * 2 + i]
    card.chain = chain
    card:SetShown(chain ~= nil)
    if chain then
      local state = E.Attunements.Read(chain)
      local key, start = E.Attunements.StartState(chain, state)
      card.name:SetText(chain.name)
      card.unlocks:SetText(chain.unlocks or "")
      card.progress:SetText(cardProgress(chain, state))
      card.start:SetText(start)
      card.startKey = key
      local color = (key == "ready" or key == "progress" or key == "complete" or key == "open") and C.accent or C.muted
      card.start:SetTextColor(unpack(color))
    end
  end
end

-- The chain page --------------------------------------------------------------------------------------------

local function box(view, n)
  local b = view.boxes[n]
  if b then return b end
  b = CreateFrame("Button", nil, view.graph)
  b:SetSize(100, BOX_H)
  b.fill = b:CreateTexture(nil, "BACKGROUND")
  b.fill:SetAllPoints()
  b.fill:SetColorTexture(unpack(LATER_FILL))
  b.mark = b:CreateTexture(nil, "ARTWORK")
  b.mark:SetPoint("TOPLEFT", 0, 0)
  b.mark:SetPoint("BOTTOMLEFT", 0, 0)
  b.mark:SetWidth(3)
  b.sel = b:CreateTexture(nil, "OVERLAY")
  b.sel:SetAllPoints()
  b.sel:SetColorTexture(0.941, 0.78, 0.353, 0.18)
  b.sel:Hide()
  if b.SetHighlightTexture then b:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD") end
  b.label = U.Text(b, 11)
  b.label:SetPoint("LEFT", 7, 0)
  b.label:SetPoint("RIGHT", -4, 0)
  b.label:SetWordWrap(false)
  b:SetScript("OnClick", function(self)
    view.selected = self.item and self.item.quest.id or nil
    view.redraw()
  end)
  b:SetScript("OnEnter", function(self)
    if not (self.item and type(GameTooltip) == "table") then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:AddLine(self.item.quest.name, 1, 1, 1)
    local status = STATUS[self.item.status]
    GameTooltip:AddLine(status[1], unpack(status[2], 1, 3))
    if self.item.quest.location then GameTooltip:AddLine(self.item.quest.location, unpack(C.gold, 1, 3)) end
    GameTooltip:AddLine("Click for where it is and what to do.", 0.788, 0.765, 0.69)
    GameTooltip:Show()
  end)
  b:SetScript("OnLeave", hideTip)
  view.boxes[n] = b
  return b
end

local function line(view, n)
  local t = view.lines[n]
  if t then return t end
  t = view.graph:CreateTexture(nil, "ARTWORK")
  t:SetColorTexture(unpack(C.line))
  view.lines[n] = t
  return t
end

-- A step's box: its left edge, top (negative, from the graph's top) and width for its row, or nil when the row is
-- scrolled out of view.
local function place(view, graph, item)
  local r = item.row - view.rowOffset
  if r < 1 or r > GRAPH_ROWS then return nil end
  local columns = #graph.rows[item.row]
  local span = (GRAPH_W - 2 * GRAPH_PAD) / columns
  local width = span - 8
  local x = GRAPH_PAD + (item.column - 1) * span + 4
  local y = -GRAPH_PAD - (r - 1) * ROW_H
  return x, y, width
end

local function drawGraph(view, state)
  local graph = E.Attunements.Graph(state)
  if view.rowOffset == nil then
    -- A chain just opened scrolls to its first step to do, with the step before it in view.
    view.rowOffset = 0
    for _, item in ipairs(state.steps) do
      if item.status == "next" or item.status == "active" then view.rowOffset = math.max(0, item.row - 2); break end
    end
  end
  local limit = math.max(0, #graph.rows - GRAPH_ROWS)
  view.rowOffset = math.min(limit, math.max(0, view.rowOffset))
  view.up:SetShown(view.rowOffset > 0)
  view.down:SetShown(view.rowOffset < limit)
  view.graphEmpty:SetShown(#state.steps == 0)
  local used, names, selectedItem = 0, {}, nil
  for _, item in ipairs(state.steps) do names[item.quest.id] = item.quest.name end
  local placed = {}
  for i, item in ipairs(state.steps) do
    local x, y, width = place(view, graph, item)
    if x then
      used = used + 1
      local b = box(view, used)
      b.item = item
      b:ClearAllPoints()
      b:SetPoint("TOPLEFT", view.graph, "TOPLEFT", x, y)
      b:SetSize(width, BOX_H)
      local status = STATUS[item.status]
      local fill = (item.status == "complete" and DONE_FILL)
        or ((item.status == "next" or item.status == "active") and LIVE_FILL) or LATER_FILL
      b.fill:SetColorTexture(unpack(fill))
      b.mark:SetColorTexture(unpack(status[2]))
      b.label:SetText((item.status == "complete" and (CHECK .. " ") or "") .. item.quest.name)
      b.label:SetTextColor(unpack((item.status == "blocked" or item.status == "unknown") and C.muted or C.text))
      b.sel:SetShown(view.selected == item.quest.id)
      if view.selected == item.quest.id then selectedItem = item end
      b:Show()
      placed[i] = { x = x, y = y, width = width }
    end
  end
  for n = used + 1, #view.boxes do view.boxes[n]:Hide() end
  -- Edges: a line down from the prerequisite to the step; a step in another column gets a bend halfway.
  local n = 0
  local function segment(x, y, w, h)
    n = n + 1
    local t = line(view, n)
    t:ClearAllPoints()
    t:SetPoint("TOPLEFT", view.graph, "TOPLEFT", x, y)
    t:SetSize(w, h)
    t:Show()
  end
  for _, edge in ipairs(graph.edges) do
    local from, to = placed[edge.from], placed[edge.to]
    if from and to then
      local x1, x2 = from.x + from.width / 2, to.x + to.width / 2
      local top, bottom = from.y - BOX_H, to.y
      local mid = top - (top - bottom) / 2
      if math.abs(x1 - x2) < 1 then
        segment(x1 - 1, top, 2, top - bottom)
      else
        segment(x1 - 1, top, 2, top - mid)
        segment(math.min(x1, x2) - 1, mid, math.abs(x1 - x2) + 2, 2)
        segment(x2 - 1, mid, 2, mid - bottom)
      end
    end
  end
  for k = n + 1, #view.lines do view.lines[k]:Hide() end
  return selectedItem, names
end

local function drawPane(view, item, names)
  local pane = view.pane
  view.paneItem = item
  pane.empty:SetShown(item == nil)
  for _, part in ipairs({ pane.name, pane.status, pane.where, pane.level, pane.todoLabel, pane.todo, pane.needs }) do
    part:SetShown(item ~= nil)
  end
  pane.waypoint:Hide()
  pane.map:Hide()
  pane.note:SetText("")
  if not item then return end
  local quest = item.quest
  pane.name:SetText(quest.name)
  local status = STATUS[item.status]
  pane.status:SetText(status[1])
  pane.status:SetTextColor(unpack(status[2]))
  pane.where:SetText(whereText(quest) or "Location not recorded")
  pane.level:SetText(levelText(quest))
  pane.todoLabel:SetText(ACTIONS[quest.action] and ("What to do  ·  " .. ACTIONS[quest.action]) or "What to do")
  pane.todo:SetText(quest.instruction or "")
  pane.needs:SetText(needsText(quest, names))
  pane.waypoint:SetShown(waypointMap(quest) ~= nil)
  pane.map:SetShown(canOpenMap(quest))
end

local function drawChain(f)
  local view, catalog = f.attunements, E.AttunementData or {}
  local chain = view.chain
  if not chain then
    view.page = "chooser"
    return
  end
  local state = E.Attunements.Read(chain)
  view.title:SetText(chain.name)
  local lines = {}
  local opens = opensText(chain, state)
  if opens then lines[#lines + 1] = opens end
  if state.faction and state.faction ~= "Both" then lines[#lines + 1] = state.faction end
  lines[#lines + 1] = progressText(chain, state)
  local _, start = E.Attunements.StartState(chain, state)
  if state.done == 0 and not state.complete and #(chain.routes or {}) > 0 then lines[#lines + 1] = start end
  view.summary:SetText(table.concat(lines, "  |  "))
  view.entry:SetShown(chain.entryItem ~= nil)
  if chain.entryItem then view.entry:SetText(chain.entryItem.name .. ": " .. ENTRY[state.entry]) end
  view.graphEmpty:SetText(chain.noAttunement and (NO_ATTUNEMENT .. ", so there are no steps.") or "No steps published yet.")
  view.pane.empty:SetText(chain.noAttunement and NO_ATTUNEMENT_WHY or PANE_EMPTY)
  local action = actionText(state)
  view.nextAction:SetShown(action ~= nil)
  if action then view.nextAction:SetText(action) end
  local selectedItem, names = drawGraph(view, state)
  if view.selected and not selectedItem then
    -- The chosen step is scrolled away or belongs to another route: the pane keeps its words only while it shows.
    for _, item in ipairs(state.steps) do if item.quest.id == view.selected then selectedItem = item end end
  end
  drawPane(view, selectedItem, names)
end

local function refresh(f)
  local view = f.attunements
  if view.page == "chain" then
    view.chooser:Hide()
    view.chainPage:Show()
    drawChain(f)
  else
    view.chainPage:Hide()
    view.chooser:Show()
    drawCards(f)
  end
end

local function redraw(f)
  local ok, err = pcall(refresh, f)
  if not ok then U.Fail(err) end
end

local function build(f, parent)
  local view = { page = "chooser", cardOffset = 0, rowOffset = 0, groups = {}, cards = {}, boxes = {}, lines = {} }
  f.attunements = view
  view.redraw = function() redraw(f) end

  -- The chooser.
  local chooser = CreateFrame("Frame", nil, parent)
  chooser:SetAllPoints()
  view.chooser = chooser
  view.purpose = label(chooser, 4, -8, W - 8, 12, C.muted)
  view.purpose:SetText(PURPOSE)
  view.empty = label(chooser, 4, -CARD_TOP, W - 8, 12, C.muted)
  view.empty:SetWordWrap(true)
  for i, g in ipairs(GROUPS) do
    view.groups[g[1]] = control(chooser, g[2], 4 + (i - 1) * (GROUP_W + 4), -GROUP_TOP, function()
      view.group, view.cardOffset = g[1], 0
      hideTip()
      redraw(f)
    end, GROUP_W)
  end
  for i = 1, CARD_ROWS * 2 do
    local card = U.Surface(CreateFrame("Button", nil, chooser))
    local row, col = math.floor((i - 1) / 2), (i - 1) % 2
    card:SetPoint("TOPLEFT", col * (CARD_W + CARD_GAP), -CARD_TOP - row * (CARD_H + CARD_GAP))
    card:SetSize(CARD_W, CARD_H)
    if card.SetHighlightTexture then card:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD") end
    card.name = label(card, 10, -8, CARD_W - 20, 14, C.text)
    card.unlocks = label(card, 10, -28, CARD_W - 20, 11, C.muted)
    card.unlocks:SetWordWrap(true)
    card.unlocks:SetHeight(28)
    if card.unlocks.SetJustifyV then card.unlocks:SetJustifyV("TOP") end
    card.progress = label(card, 10, -60, CARD_W - 20, 11, C.gold)
    card.start = label(card, 10, -76, CARD_W - 20, 11, C.accent)
    card:SetScript("OnEnter", cardTip)
    card:SetScript("OnLeave", hideTip)
    card:SetScript("OnClick", function(self)
      if not self.chain then return end
      hideTip()
      view.chain, view.page, view.rowOffset, view.selected = self.chain, "chain", nil, nil
      redraw(f)
    end)
    view.cards[i] = card
  end
  local function scrollCards(delta)
    view.cardOffset = view.cardOffset + delta
    hideTip()
    redraw(f)
  end
  chooser:EnableMouseWheel(true)
  chooser:SetScript("OnMouseWheel", function(_, delta) scrollCards(delta > 0 and -1 or 1) end)
  view.cardUp = control(chooser, "Scroll up", W - 152, -366, function() scrollCards(-1) end)
  view.cardDown = control(chooser, "Scroll down", W - 76, -366, function() scrollCards(1) end)

  -- The chain page.
  local page = CreateFrame("Frame", nil, parent)
  page:SetAllPoints()
  page:Hide()
  view.chainPage = page
  view.back = control(page, "Back", 4, -8, function()
    view.page, view.chain, view.selected = "chooser", nil, nil
    redraw(f)
  end)
  view.title = label(page, 84, -8, W - 90, 20, C.text)
  view.summary = label(page, 4, -36, W - 8, 12, C.muted)
  view.entry = label(page, 4, -56, W - 8, 12, C.gold)
  view.nextAction = label(page, 4, -76, W - 8, 12, C.text)

  local graph = U.Surface(CreateFrame("Frame", nil, page))
  graph:SetPoint("TOPLEFT", 0, -PANEL_TOP)
  graph:SetSize(GRAPH_W, PANEL_H)
  view.graph = graph
  view.graphEmpty = label(graph, 10, -10, GRAPH_W - 20, 12, C.muted)
  view.graphEmpty:SetText("No steps published yet.")
  local function scroll(delta)
    view.rowOffset = view.rowOffset + delta
    redraw(f)
  end
  graph:EnableMouseWheel(true)
  graph:SetScript("OnMouseWheel", function(_, delta) scroll(delta > 0 and -2 or 2) end)
  view.up = control(page, "Scroll up", W - 152, -366, function() scroll(-2) end)
  view.down = control(page, "Scroll down", W - 76, -366, function() scroll(2) end)

  local pane = U.Surface(CreateFrame("Frame", nil, page))
  pane:SetPoint("TOPLEFT", PANE_X, -PANEL_TOP)
  pane:SetSize(PANE_W, PANEL_H)
  view.pane = pane
  pane.empty = label(pane, 10, -10, PANE_W - 20, 12, C.muted)
  pane.empty:SetWordWrap(true)
  pane.empty:SetText(PANE_EMPTY)
  pane.name = label(pane, 10, -10, PANE_W - 20, 13, C.text)
  pane.status = label(pane, 10, -30, PANE_W - 20, 11, C.muted)
  pane.where = label(pane, 10, -48, PANE_W - 20, 11, C.gold)
  pane.where:SetWordWrap(true)
  pane.level = label(pane, 10, -80, PANE_W - 20, 11, C.muted)
  pane.todoLabel = label(pane, 10, -100, PANE_W - 20, 11, C.muted)
  pane.todo = label(pane, 10, -116, PANE_W - 20, 11, C.text)
  pane.todo:SetWordWrap(true)
  pane.todo:SetHeight(70)
  pane.needs = label(pane, 10, -190, PANE_W - 20, 11, C.muted)
  pane.needs:SetWordWrap(true)
  pane.note = label(pane, 10, -252, PANE_W - 20, 11, C.muted)
  pane.waypoint = control(pane, "Set waypoint", 10, -228, function()
    local quest = view.paneItem and view.paneItem.quest
    if quest then pane.note:SetText(setWaypoint(quest) and "Waypoint set on the map." or "The map would not take a waypoint.") end
  end, 110)
  pane.map = control(pane, "Open map", 126, -228, function()
    local quest = view.paneItem and view.paneItem.quest
    if quest then pane.note:SetText(openMap(quest) and "" or "The map could not be opened.") end
  end, 90)
end

U.Views.attunements = { build = build, refresh = refresh }
