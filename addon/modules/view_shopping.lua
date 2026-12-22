-- The Everloot window's Shopping tab: the shopping alerts, readable away from the auction house. Each row is an item
-- the player's own full scan of the last hour saw at or under a shopping list's max price (S.Alerts in shopping.lua).
-- Display only: it reads what the scan kept, and never searches, bids, buys or records anything.

local E = Everloot
local U = E.Window
if not U then return end

local COLOR = U.COLORS
local PAGE, ROW_H = 6, 48

local function caption(parent, x, y, width, size, tint)
  local label = U.Text(parent, size, nil, tint or COLOR.text)
  label:SetPoint("TOPLEFT", x, y)
  label:SetWidth(width)
  label:SetWordWrap(false)
  return label
end

local function shown(value) return E.Shopping.Shown(value) end

local function seen(at)
  local minutes = math.floor(math.max(0, time() - at) / 60)
  return (minutes < 1 and "less than a minute ago" or minutes .. " min ago") .. " (" .. date("!%H:%M", at) .. " UTC)"
end

local function listText(list)
  return shown(list.name) .. ": max " .. E.Coins(list.max) .. (list.met and "" or " (not met)")
end

-- The row under the pointer, while its details are ours to redraw.
local hovered

local function details(row)
  hovered = row
  local alert = row.alert
  if not alert or type(GameTooltip) ~= "table" then return end
  GameTooltip:SetOwner(row, "ANCHOR_RIGHT")
  GameTooltip:AddLine(shown(alert.name))
  GameTooltip:AddLine("Lowest price seen: " .. E.Coins(alert.price) .. " each", 1, 1, 1)
  for _, list in ipairs(alert.lists) do GameTooltip:AddLine(listText(list), 1, 1, 1) end
  GameTooltip:AddLine(shown(alert.realm) .. " · " .. shown(alert.house) .. " auction house", 0.79, 0.77, 0.69)
  GameTooltip:AddLine("Scan started " .. seen(alert.at) .. ". It may be gone now.", 0.79, 0.77, 0.69)
  GameTooltip:Show()
end

local function hide(row)
  if hovered == row then hovered = nil end
  if type(GameTooltip) == "table" and GameTooltip:IsOwned(row) then GameTooltip:Hide() end
end

-- The open details follow their row: redrawn with what it shows now, closed when it shows nothing. A tooltip that
-- something else has taken since is left alone.
local function follow()
  if not hovered or type(GameTooltip) ~= "table" or not GameTooltip:IsOwned(hovered) then return end
  if hovered.alert then details(hovered) else GameTooltip:Hide() end
end

local function empty(house)
  if not E.Shopping.AlertsOn() then return "Shopping alerts are off. Turn them on in Settings, Shopping alerts." end
  for _, list in ipairs(E.Shopping.DB().lists) do
    for _, item in ipairs(list.items) do
      if item.max then
        return "No alerts. " .. (house and "" or "Your auction house could not be read. ")
          .. "After your next full scan, targets at or under your maximum show here for an hour."
      end
    end
  end
  return "No shopping target has a maximum price yet. Set one on the Shopping list page at the auction house."
end

local function refresh(frame)
  local v = frame.shopping
  local alerts, house = E.Shopping.Alerts()
  local pages = math.max(1, math.ceil(#alerts / PAGE))
  v.page = math.max(1, math.min(v.page, pages))
  v.title:SetText(#alerts == 0 and "Shopping alerts" or "Shopping alerts · " .. #alerts)
  v.empty:SetText(#alerts == 0 and empty(house) or "")
  v.note:SetText("What your own scan saw. A listing may be gone by now. Each alert goes away an hour after its scan.")
  for i, row in ipairs(v.rows) do
    local alert = alerts[(v.page - 1) * PAGE + i]
    row.alert = alert or false
    if alert then
      local lists = {}
      for _, list in ipairs(alert.lists) do lists[#lists + 1] = listText(list) end
      row.name:SetText(shown(alert.name))
      row.price:SetText(E.Coins(alert.price) .. " each")
      row.lists:SetText(table.concat(lists, " · "))
      row.scan:SetText(shown(alert.house) .. " auction house · seen " .. seen(alert.at)
        .. (alert.current and "" or " · not your current auction house"))
      local tint = alert.current and COLOR.text or COLOR.muted
      row.name:SetTextColor(tint[1], tint[2], tint[3], 1)
      row:Show()
    else
      row:Hide()
    end
  end
  v.pageText:SetText(pages > 1 and ("Page " .. v.page .. " of " .. pages) or "")
  if pages > 1 then v.prev:Show(); v.next:Show() else v.prev:Hide(); v.next:Hide() end
  follow()
end

local function build(frame, parent)
  local v = { page = 1, rows = {} }
  frame.shopping = v
  -- Once a second while the tab is open, so an alert leaves the page when its hour is over.
  local elapsed = 0
  parent:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + (dt or 0)
    if elapsed < 1 then return end
    elapsed = 0
    local ok, err = pcall(refresh, frame)
    if not ok then U.Fail(err) end
  end)
  v.title = caption(parent, 8, -6, 580, 16, COLOR.gold)
  v.note = caption(parent, 8, -28, 588, 11, COLOR.muted)
  v.empty = caption(parent, 8, -58, 580, 12, COLOR.text)
  v.empty:SetWordWrap(true)
  for i = 1, PAGE do
    local row = CreateFrame("Frame", nil, parent)
    row:SetPoint("TOPLEFT", 8, -50 - (i - 1) * (ROW_H + 3))
    row:SetSize(588, ROW_H)
    U.Surface(row)
    row.name = caption(row, 8, -5, 390, 13)
    row.price = caption(row, 404, -5, 176, 13, COLOR.gold)
    row.price:SetJustifyH("RIGHT")
    row.lists = caption(row, 8, -20, 572, 11)
    row.scan = caption(row, 8, -34, 572, 10, COLOR.muted)
    row:EnableMouse(true)
    row:SetScript("OnEnter", details)
    row:SetScript("OnLeave", hide)
    v.rows[i] = row
  end
  v.pageText = caption(parent, 8, -364, 200, 11, COLOR.muted)
  local function turn(words, x, step)
    local control = U.Control(parent, words, 80, 22, 11)
    control:SetPoint("TOPLEFT", x, -360)
    control:SetScript("OnClick", function() v.page = v.page + step; refresh(frame) end)
    return control
  end
  v.prev, v.next = turn("Previous", 428, -1), turn("Next", 516, 1)
end

U.Views.shopping = { build = build, refresh = refresh }
