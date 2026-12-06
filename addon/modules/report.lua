-- Report a problem: a small window with what the team needs to look into a report (the addon version, the client
-- build, the realm, faction, class and level, which parts loaded and their notes, the open window page, the window's
-- error if it hit one) in a box to copy, and the address of the report form in a second box. The game cannot open a
-- browser or send anything by itself, so the player copies the block and pastes it at everloot.app/report. Never a
-- character name, never the install id, never a record. Opened by the Report a problem buttons (Settings page,
-- Home page) and /everloot report.
local E = Everloot
local R = {}
E.Report = R

R.URL = "everloot.app/report"
local WIDTH, HEIGHT = 480, 380

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b = pcall(fn, ...)
  if ok then return a, b end
end

local function readable(value)
  if E.Readable then return E.Readable(value) end
  return value
end

local function titleCase(token)
  return token:sub(1, 1):upper() .. token:sub(2):lower()
end

--- The block to paste: one fact per line, nothing that names the character.
function R.Block()
  local lines = { "Everloot " .. tostring(E.VERSION) }
  local version, build = read(GetBuildInfo)
  version, build = readable(version), readable(build)
  if type(version) == "string" then
    lines[#lines + 1] = "Client " .. version .. (build and (" build " .. tostring(build)) or "")
  end
  local realm = readable((read(GetRealmName)))
  if type(realm) == "string" and realm ~= "" then lines[#lines + 1] = "Realm " .. realm end
  local who = {}
  local faction = readable((read(UnitFactionGroup, "player")))
  if type(faction) == "string" and faction ~= "" then who[#who + 1] = faction end
  local _, class = read(UnitClass, "player")
  class = readable(class)
  if type(class) == "string" and class ~= "" then who[#who + 1] = titleCase(class) end
  local level = readable((read(UnitLevel, "player")))
  if type(level) == "number" then who[#who + 1] = "level " .. string.format("%d", level) end
  if #who > 0 then lines[#lines + 1] = "Character " .. table.concat(who, " ") end
  local W = E.Window
  if W then
    if W.frame and W.frame.IsShown and W.frame:IsShown() and W.view then lines[#lines + 1] = "Window open on " .. tostring(W.view) end
    if W.failed then lines[#lines + 1] = "Window error: " .. tostring(W.failed) end
  end
  local status = E.Status and E:Status()
  if type(status) == "string" then
    -- Every line but the first: the first carries the install id, which stays in the file.
    local first = true
    local modules = {}
    for line in (status .. "\n"):gmatch("(.-)\n") do
      if first then first = false elseif line ~= "" then modules[#modules + 1] = line end
    end
    if #modules > 0 then
      lines[#lines + 1] = "Modules:"
      for _, line in ipairs(modules) do lines[#lines + 1] = line end
    end
  end
  return table.concat(lines, "\n")
end

local function words(parent, size, color)
  local U = E.Window
  if U and U.Text then return U.Text(parent, size, nil, color and U.COLORS and U.COLORS[color] or nil) end
  local s = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  s:SetJustifyH("LEFT")
  return s
end

local function editBox(parent, multiLine)
  local box = CreateFrame("EditBox", nil, parent)
  if multiLine then box:SetMultiLine(true) end
  box:SetAutoFocus(false)
  box:SetFontObject(multiLine and "ChatFontNormal" or "GameFontHighlight")
  box:SetTextInsets(6, 6, 4, 4)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  -- Read only: typing changes nothing; the text is put back after any edit.
  box:SetScript("OnTextChanged", function(self, byUser)
    if byUser and self.everlootText and self:GetText() ~= self.everlootText then self:SetText(self.everlootText) end
  end)
  return box
end

local function fillBox(box, value)
  box.everlootText = value
  box:SetText(value)
end

local function build()
  local U = E.Window
  local made, f = pcall(CreateFrame, "Frame", "EverlootReportFrame", UIParent, "BackdropTemplate")
  if not made or not f then f = CreateFrame("Frame", "EverlootReportFrame", UIParent) end
  f:SetSize(WIDTH, HEIGHT)
  f:SetPoint("CENTER", UIParent, "CENTER", 0, 40)
  f:SetFrameStrata("DIALOG")
  f:SetMovable(true)
  f:EnableMouse(true)
  f:SetClampedToScreen(true)
  if f.RegisterForDrag then f:RegisterForDrag("LeftButton") end
  f:SetScript("OnDragStart", function(self) if self.StartMoving then self:StartMoving() end end)
  f:SetScript("OnDragStop", function(self) if self.StopMovingOrSizing then self:StopMovingOrSizing() end end)
  if U and U.Backdrop then U.Backdrop(f)
  elseif f.SetBackdrop then
    f:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border", tile = false, edgeSize = 14, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
    f:SetBackdropColor(0.055, 0.059, 0.051, 0.96)
  end
  f.title = words(f, 14, "accent")
  f.title:SetPoint("TOPLEFT", 14, -12)
  f.title:SetText("Report a problem")
  f.caption = words(f, 12, "muted")
  f.caption:SetPoint("TOPLEFT", f.title, "BOTTOMLEFT", 0, -4)
  f.caption:SetPoint("RIGHT", f, "RIGHT", -14, 0)
  f.caption:SetJustifyH("LEFT")
  if f.caption.SetWordWrap then f.caption:SetWordWrap(true) end
  f.caption:SetText("No account needed. Press Copy details, then paste the block into the form at " .. R.URL .. " and say what happened. Nothing is sent from the game.")

  local scroll = CreateFrame("ScrollFrame", nil, f, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", f, "TOPLEFT", 14, -64)
  scroll:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -34, 96)
  if U and U.Surface then U.Surface(scroll) end
  f.block = editBox(scroll, true)
  f.block:SetWidth(WIDTH - 60)
  scroll:SetScrollChild(f.block)
  f.scroll = scroll

  f.urlLabel = words(f, 12, "muted")
  f.urlLabel:SetPoint("TOPLEFT", scroll, "BOTTOMLEFT", 0, -10)
  f.urlLabel:SetText("Paste the block here, in your browser:")
  f.url = editBox(f, false)
  f.url:SetSize(WIDTH - 28, 22)
  f.url:SetPoint("TOPLEFT", f.urlLabel, "BOTTOMLEFT", 0, -2)
  if U and U.Surface then U.Surface(f.url) end
  fillBox(f.url, "https://" .. R.URL)

  local function button(label, width, x, onClick)
    local b = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    b:SetSize(width, 22)
    b:SetPoint("BOTTOMLEFT", f, "BOTTOMLEFT", x, 12)
    b:SetText(label)
    b:SetScript("OnClick", onClick)
    return b
  end
  f.copy = button("Copy details", 120, 14, function()
    f.block:SetFocus()
    f.block:HighlightText()
    print("Everloot: the details are selected; press Ctrl+C to copy them, then paste them at " .. R.URL .. ".")
  end)
  f.open = button("Open " .. R.URL, 190, 140, function()
    f.url:SetFocus()
    f.url:HighlightText()
    print("Everloot: the address is selected; press Ctrl+C, paste it in your browser and fill in the form.")
  end)
  f.close = button("Close", 80, WIDTH - 94, function() f:Hide() end)
  if UISpecialFrames then table.insert(UISpecialFrames, "EverlootReportFrame") end
  f:Hide()
  return f
end

--- Opens the window with a fresh block. The same from the buttons and /everloot report.
function R.Open()
  if not R.frame then
    local ok, frame = pcall(build)
    if not ok or not frame then print("Everloot: the report window could not be built; /everloot status prints the same facts."); return false end
    R.frame = frame
  end
  fillBox(R.frame.block, R.Block())
  R.frame:Show()
  return true
end
