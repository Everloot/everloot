-- Everloot's Attunements tab: the current character's route, with each available next step.
local E = Everloot
local U = E.Window
if not U then return end

local C = U.COLORS
local W, ROWS, ROW_H = 604, 10, 25
local PHASES = { before = "Before the run", inside = "In the dungeon", after = "After the run" }
local STATUS = {
  complete = { "Complete", C.accent }, next = { "Next", C.gold }, active = { "In progress", C.text },
  blocked = { "Blocked", C.muted }, unknown = { "Unknown", C.muted },
}
local ENTRY = { carried = "in bags", equipped = "equipped", missing = "not in bags", unknown = "bag state unavailable" }

local function label(parent, x, y, width, size, color)
  local line = U.Text(parent, size, nil, color)
  line:SetPoint("TOPLEFT", x, y)
  line:SetWidth(width)
  line:SetWordWrap(false)
  return line
end

local function control(parent, caption, x, y, action)
  local button = U.Control(parent, caption, 72, 22, 11)
  button:SetPoint("TOPLEFT", x, y)
  button:SetScript("OnClick", action)
  return button
end

local function tooltip(row)
  if not row.item or not row.item.quest or type(GameTooltip) ~= "table" then return end
  local quest = row.item.quest
  GameTooltip:SetOwner(row, "ANCHOR_RIGHT")
  GameTooltip:AddLine(quest.name, 1, 1, 1)
  if quest.location then GameTooltip:AddLine(quest.location, unpack(C.gold, 1, 3)) end
  if quest.minLevel then GameTooltip:AddLine("Requires level " .. quest.minLevel, 0.788, 0.765, 0.69) end
  if row.item.status == "next" then GameTooltip:AddLine("Next in the tracked quest order", 0.788, 0.765, 0.69) end
  if quest.instruction then GameTooltip:AddLine(quest.instruction, 0.957, 0.937, 0.867, true) end
  for _, group in ipairs({ { quest.allOf, "Requires all" }, { quest.anyOf, "Requires any" } }) do
    if group[1] and #group[1] > 0 then
      local needs = {}
      for _, id in ipairs(group[1]) do needs[#needs + 1] = row.names[id] end
      GameTooltip:AddLine(group[2] .. ": " .. table.concat(needs, ", "), 0.788, 0.765, 0.69, true)
    end
  end
  if quest.prerequisitesUnverified then GameTooltip:AddLine("Prerequisites unverified", 0.788, 0.765, 0.69) end
  GameTooltip:Show()
end

local function rowsFor(state)
  local rows, names = {}, {}
  for _, phase in ipairs({ "before", "inside", "after" }) do
    local heading
    for _, item in ipairs(state.steps) do
      local quest = item.quest
      if quest.phase == phase then
        if not heading then rows[#rows + 1] = { heading = PHASES[phase] }; heading = true end
        rows[#rows + 1] = item
        names[quest.id] = quest.name
      end
    end
  end
  return rows, names
end

local function drawRows(view, rows, names)
  local limit = math.max(0, #rows - ROWS)
  view.offset = math.min(limit, math.max(0, view.offset))
  view.up:SetShown(view.offset > 0)
  view.down:SetShown(view.offset < limit)
  for i, row in ipairs(view.rows) do
    local item = rows[view.offset + i]
    row.item, row.names = item, names
    row:SetShown(item ~= nil)
    if item and item.heading then
      row.title:SetText(item.heading)
      row.title:SetTextColor(unpack(C.gold))
      row.detail:SetText("")
      row.status:SetText("")
    elseif item then
      row.title:SetText(item.quest.name)
      row.title:SetTextColor(unpack(C.text))
      row.detail:SetText(item.quest.location or "")
      local status = STATUS[item.status]
      row.status:SetText(status[1])
      row.status:SetTextColor(unpack(status[2]))
    end
  end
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

local function refresh(f)
  local view, catalog = f.attunements, E.AttunementData or {}
  local chain = catalog[view.position]
  view.previousChain:SetShown(view.position > 1)
  view.nextChain:SetShown(view.position < #catalog)
  if not chain then
    view.title:SetText("No tracked attunements")
    view.summary:SetText("")
    view.entry:Hide()
    view.nextAction:Hide()
    drawRows(view, {})
    return
  end

  local state = E.Attunements.Read(chain)
  view.title:SetText(chain.name)
  local progress
  if #chain.routes == 0 then
    progress = "Requirements unverified"
  elseif not state.faction then
    progress = "Faction route unavailable"
  elseif state.complete == nil then
    progress = "Quest history unavailable"
  elseif state.complete then
    progress = chain.kind == "raid" and "Chain complete" or "Tracked quests complete"
  else
    progress = state.done .. " / " .. #state.steps .. " tracked quests complete"
  end
  if state.faction and state.faction ~= "Both" then progress = state.faction .. "  |  " .. progress end
  if state.upcoming ~= false and chain.opensAt then
    progress = "Opens " .. date("%b %d, %H:%M", chain.opensAt) .. "  |  " .. progress
  end
  view.summary:SetText(progress)
  view.entry:SetShown(chain.entryItem ~= nil)
  if chain.entryItem then view.entry:SetText(chain.entryItem.name .. ": " .. ENTRY[state.entry]) end
  local action = actionText(state)
  view.nextAction:SetShown(action ~= nil)
  if action then view.nextAction:SetText(action) end
  drawRows(view, rowsFor(state))
end

local function redraw(f)
  local ok, err = pcall(refresh, f)
  if not ok then U.Fail(err) end
end

local function build(f, parent)
  local view = { position = 1, offset = 0, rows = {} }
  f.attunements = view
  view.title = label(parent, 4, -8, W - 165, 20, C.text)
  view.summary = label(parent, 4, -36, W - 8, 12, C.muted)
  view.entry = label(parent, 4, -56, W - 8, 12, C.gold)
  view.nextAction = label(parent, 4, -76, W - 8, 12, C.text)
  local function selectChain(delta)
    view.position = view.position + delta
    view.offset = 0
    redraw(f)
  end
  view.previousChain = control(parent, "Previous", W - 152, -8, function() selectChain(-1) end)
  view.nextChain = control(parent, "Next", W - 76, -8, function() selectChain(1) end)

  local list = U.Surface(CreateFrame("Frame", nil, parent))
  list:SetPoint("TOPLEFT", 0, -103)
  list:SetSize(W, ROWS * ROW_H + 8)
  local function scroll(delta)
    view.offset = view.offset + delta
    redraw(f)
  end
  list:EnableMouseWheel(true)
  list:SetScript("OnMouseWheel", function(_, delta) scroll(delta > 0 and -3 or 3) end)
  for i = 1, ROWS do
    local row = CreateFrame("Frame", nil, list)
    row:SetPoint("TOPLEFT", 4, -4 - (i - 1) * ROW_H)
    row:SetSize(W - 8, ROW_H)
    row:EnableMouse(true)
    row.title = label(row, 4, -6, 300, 12, C.text)
    row.detail = label(row, 310, -6, 186, 11, C.muted)
    row.status = label(row, 501, -6, 91, 11, C.muted)
    row:SetScript("OnEnter", tooltip)
    row:SetScript("OnLeave", function() if type(GameTooltip) == "table" then GameTooltip:Hide() end end)
    view.rows[i] = row
  end
  view.up = control(parent, "Scroll up", W - 152, -366, function() scroll(-3) end)
  view.down = control(parent, "Scroll down", W - 76, -366, function() scroll(3) end)
end

U.Views.attunements = { build = build, refresh = refresh }
