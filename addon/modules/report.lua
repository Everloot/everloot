-- Report a problem: a small window where the player writes what happened, picks the part of Everloot it was in, and
-- presses Send with my next upload. The report waits in the saved file (EverlootDB.records.bug_report) with the block
-- the team needs to look into it (the addon version, the client build, the realm, faction, class and level, each
-- part's name and whether it is on, the open window page, and the file and line of the last errors Everloot caught)
-- until the Desktop App or the website upload page sends it, privately, to the Everloot team, who may file it as a
-- public GitHub issue (the window says so before anything is saved). The game sends nothing by itself. Players who
-- never upload keep the old way: Copy details, then paste the block at everloot.app/report. Never a character name,
-- never the install id, never /everloot status or an error's message. Writing and sending wait on E.GAME_REPORTS
-- (core.lua); off, the window is the copy-only one it was. Opened by the Report a problem buttons (Settings page,
-- Home page) and /everloot report.
local E = Everloot
local R = {}
E.Report = R

R.URL = "everloot.app/report"
R.KIND = "bug_report"
-- The same limits the site applies (packages/protocol bug_report): what happened 20 to 4000 characters, steps up to
-- 4000, the block up to 8000. At most 5 reports wait; a report older than 30 days is dropped. Uploaders cannot edit
-- the saved file, so the addon drops them itself; the report id keeps a copy sent twice from being stored twice.
R.MIN_WHAT, R.MAX_WHAT, R.MAX_STEPS, R.MAX_BLOCK = 20, 4000, 4000, 8000
R.MAX_WAITING, R.KEEP_DAYS = 5, 30
local WIDTH, HEIGHT, COPY_HEIGHT = 520, 600, 380

-- The tools the site's report form lists for the addon (web/src/data/report-tools.json, area "addon"), then
-- "Something else". report_contract.py keeps the two lists the same.
R.TOOLS = {
  { "everloot-window", "Everloot window" },
  { "minimap-button", "Minimap button" },
  { "everloot-setup", "/everloot setup" },
  { "everloot-options", "/everloot options" },
  { "report-a-problem", "Report a problem" },
  { "home", "Home" },
  { "characters", "Characters" },
  { "character-wealth", "Character Wealth" },
  { "guilds", "Guilds" },
  { "attunements", "Attunements" },
  { "gold-overview", "Gold Overview" },
  { "gold-ledger", "Gold ledger" },
  { "sales", "Sales" },
  { "gold-per-hour", "Gold per hour" },
  { "lifetime-gold-statistics", "Lifetime gold statistics" },
  { "everloot-tab", "Everloot tab" },
  { "prices-from-your-searches", "Prices from your searches" },
  { "first-visit-auction-introduction", "First-visit auction introduction" },
  { "market-treemap", "Market treemap" },
  { "market-table", "Market table" },
  { "my-auctions", "My Auctions" },
  { "deals", "Deals" },
  { "sniper", "Sniper" },
  { "lowest-buyout", "Lowest buyout" },
  { "price-lookup", "Price lookup" },
  { "shopping-lists", "Shopping lists" },
  { "vendor-check-when-you-sell", "Vendor check when you sell" },
  { "posting-presets", "Posting presets" },
  { "suggested-sell-price", "Suggested Sell price" },
  { "vendor-these", "Vendor these" },
  { "crafting-costs", "Crafting costs" },
  { "profit-in-the-profession-window", "Profit in the profession window" },
  { "material-goals", "Material goals" },
  { "scan-price-history", "Scan price history" },
  { "other-price-sources", "Other price sources" },
  { "profession-ranks-and-trainers", "Profession ranks and trainers" },
  { "leveling-route", "Leveling route" },
  { "class-training", "Class training" },
  { "gathering-spots", "Gathering spots" },
  { "cooldown-tracker", "Cooldown tracker" },
  { "item-tooltips", "Item tooltips" },
  { "disenchant-estimate", "Disenchant estimate" },
  { "everloot-where", "/everloot where" },
  { "bag-check", "Bag check" },
  { "local-inventory-snapshots", "Local inventory snapshots" },
  { "minimap-button-drawer", "Minimap button drawer" },
  { "flight-path-tracker", "Flight path tracker" },
  { "talent-and-raid-planners", "Talent and raid planners" },
  { "everloot-vendor", "/everloot vendor" },
  { "collect-all", "Collect all" },
  { "disenchant-review", "Disenchant Review" },
  { "target-range", "Target Range" },
  { "dungeon-recording", "Dungeon recording" },
  { "world-pvp-history", "World PvP history" },
  { "action-bar-cooldown-numbers", "Action bar cooldown numbers" },
  { "ask", "/ask" },
  { "collection", "Collection" },
  { "completion-tracker", "Completion tracker" },
  { "boss-kills", "Boss kills" },
  { "player-tooltips", "Player tooltips" },
  { "everloot-link", "/everloot link" },
  { "observations", "Observations" },
  { "census", "Census" },
  { "player-pages", "Player pages" },
  { "guild-data", "Guild data" },
  { "character-roster", "Character roster" },
  { "installed-addon-list", "Installed addon list" },
  { "everloot-version", "/everloot version" },
  { "something-else", "Something else" },
}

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

local function trim(text)
  if type(text) ~= "string" then return "" end
  return (text:gsub("^%s+", ""):gsub("%s+$", ""))
end

local function textOf(box)
  local text = box and box:GetText()
  return type(text) == "string" and text or ""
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
    -- Only that it failed: where is in Last errors; the message is never copied.
    if W.failed then lines[#lines + 1] = "Window closed after an error" end
  end
  -- Each module's name and state only, never /everloot status (its first line is the install id, and a module's
  -- note is free text).
  local modules = E.ModuleStates and E.ModuleStates() or {}
  if #modules > 0 then
    lines[#lines + 1] = "Modules:"
    for _, m in ipairs(modules) do lines[#lines + 1] = "  " .. m.name .. ": " .. m.state end
  end
  local errors = E.Errors and E.Errors() or {}
  if #errors > 0 then
    lines[#lines + 1] = "Last errors:"
    for _, line in ipairs(errors) do lines[#lines + 1] = "  " .. line end
  end
  local text = table.concat(lines, "\n")
  -- Scrubbed line by line as well, in case the realm or the window page ever carries a folder or the character's name.
  if E.Scrub then
    local out = {}
    for line in (text .. "\n"):gmatch("(.-)\n") do out[#out + 1] = (E.Scrub(line)) end
    text = table.concat(out, "\n")
  end
  return text
end

--- The label of a tool slug, or nil when the site does not list it for the addon.
function R.ToolLabel(slug)
  for _, tool in ipairs(R.TOOLS) do if tool[1] == slug then return tool[2] end end
end

local function store()
  EverlootDB.records = EverlootDB.records or {}
  return EverlootDB.records[R.KIND]
end

--- Drops reports older than R.KEEP_DAYS, and the oldest past `keep` (R.MAX_WAITING by default). Returns how many wait.
function R.Prune(keep)
  local rows = store()
  if type(rows) ~= "table" then return 0 end
  -- ISO times in UTC compare as text.
  local cutoff = date("!%Y-%m-%dT%H:%M:%SZ", time() - R.KEEP_DAYS * 86400)
  local kept = {}
  for _, row in ipairs(rows) do
    if type(row) == "table" and type(row.capturedAt) == "string" and row.capturedAt >= cutoff then kept[#kept + 1] = row end
  end
  keep = keep or R.MAX_WAITING
  while #kept > keep do table.remove(kept, 1) end
  for i = #rows, 1, -1 do rows[i] = nil end
  for i, row in ipairs(kept) do rows[i] = row end
  return #rows
end

--- How many reports wait for an upload.
function R.Waiting()
  return R.Prune()
end

local function newReportId()
  local parts = { string.format("%x", time()) }
  for _ = 1, 3 do parts[#parts + 1] = string.format("%04x", math.random(0, 0xffff)) end
  return table.concat(parts, "-")
end

--- Saves one report for the next upload. Returns true, or nil and what to fix, in the player's words.
function R.Queue(what, tool, steps)
  if not E.GAME_REPORTS then return nil, "This build cannot send reports yet. Copy details still works." end
  what, steps = trim(what), trim(steps)
  if #what < R.MIN_WHAT then return nil, "Say what happened in at least " .. R.MIN_WHAT .. " characters." end
  if #what > R.MAX_WHAT then return nil, "Keep what happened under " .. R.MAX_WHAT .. " characters." end
  if #steps > R.MAX_STEPS then return nil, "Keep the steps under " .. R.MAX_STEPS .. " characters." end
  if not R.ToolLabel(tool) then return nil, "Choose the part of Everloot it happened in." end
  local block = R.Block()
  if #block > R.MAX_BLOCK then block = block:sub(1, R.MAX_BLOCK - 3) .. "..." end
  local row = { capturedAt = date("!%Y-%m-%dT%H:%M:%SZ"), reportId = newReportId(), area = "addon", tool = tool,
    what = what, block = block }
  if steps ~= "" then row.steps = steps end
  -- Room for this one: the oldest waiting report goes first.
  R.Prune(R.MAX_WAITING - 1)
  if not E:Store(R.KIND, row, R.MAX_WAITING) then return nil, "The report could not be saved. Copy details still works." end
  return true
end

local function words(parent, size, color)
  local U = E.Window
  if U and U.Text then return U.Text(parent, size, nil, color and U.COLORS and U.COLORS[color] or nil) end
  local s = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  s:SetJustifyH("LEFT")
  return s
end

local function editBox(parent, multiLine, readOnly)
  local box = CreateFrame("EditBox", nil, parent)
  if multiLine then box:SetMultiLine(true) end
  box:SetAutoFocus(false)
  box:SetFontObject(multiLine and "ChatFontNormal" or "GameFontHighlight")
  box:SetTextInsets(6, 6, 4, 4)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  if readOnly then
    -- Read only: typing changes nothing; the text is put back after any edit.
    box:SetScript("OnTextChanged", function(self, byUser)
      if byUser and self.everlootText and self:GetText() ~= self.everlootText then self:SetText(self.everlootText) end
    end)
  end
  return box
end

local function fillBox(box, value)
  box.everlootText = value
  box:SetText(value)
end

-- The tool picker: the arrows step through the tools whose label holds the filter text.
local function matches(filter)
  filter = trim(filter):lower()
  local found = {}
  for _, tool in ipairs(R.TOOLS) do
    if filter == "" or tool[2]:lower():find(filter, 1, true) or tool[1]:find(filter, 1, true) then found[#found + 1] = tool end
  end
  return found
end

function R.SetTool(slug)
  if not R.frame or not R.frame.toolName or not R.ToolLabel(slug) then return false end
  R.frame.tool = slug
  R.frame.toolName:SetText("Part: " .. R.ToolLabel(slug))
  return true
end

function R.StepTool(step)
  local f = R.frame
  if not f or not f.toolName then return end
  local found = matches(textOf(f.filter))
  if #found == 0 then f.toolName:SetText("Part: no match, clear the search"); return end
  local at = 0
  for i, tool in ipairs(found) do if tool[1] == f.tool then at = i end end
  local nextAt = at == 0 and (step > 0 and 1 or #found) or ((at - 1 + step) % #found) + 1
  R.SetTool(found[nextAt][1])
end

-- The part the report most likely is about: the window when it is open or failed, else Something else.
local function likelyTool()
  local W = E.Window
  if W and (W.failed or (W.frame and W.frame.IsShown and W.frame:IsShown())) then return "everloot-window" end
  return "something-else"
end

local function sayWaiting(f, extra)
  local n = R.Waiting()
  -- Saved, not sent: the addon cannot read an upload's receipt, so it counts what the file holds.
  local text = n == 1 and "1 saved report." or (n .. " saved reports.")
  f.sent:SetText(extra and (extra .. " " .. (n > 0 and text or "")) or (n > 0 and text or ""))
end

local function build()
  local U = E.Window
  -- Builds without in-game reports (E.GAME_REPORTS off) keep the window as it was: the block, Copy details and the
  -- form address, nothing to write and nothing saved.
  local writes = E.GAME_REPORTS
  local made, f = pcall(CreateFrame, "Frame", "EverlootReportFrame", UIParent, "BackdropTemplate")
  if not made or not f then f = CreateFrame("Frame", "EverlootReportFrame", UIParent) end
  f.writes = writes
  f:SetSize(WIDTH, writes and HEIGHT or COPY_HEIGHT)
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
  if writes then
    -- Said before anything is saved: the team may make a report public.
    f.caption:SetText("No account needed. Say what happened and press Send with my next upload: it goes privately to the Everloot team with your next Desktop App or website upload. If the team files it, it becomes a public issue on Everloot's GitHub with what you wrote and the details below. Nothing is sent from the game. Or press Copy details and paste the block into the form at " .. R.URL .. ".")
  else
    f.caption:SetText("No account needed. Press Copy details, then paste the block into the form at " .. R.URL .. " and say what happened. Nothing is sent from the game.")
  end

  if writes then
  f.whatLabel = words(f, 12, "muted")
  f.whatLabel:SetPoint("TOPLEFT", f, "TOPLEFT", 14, -78)
  f.whatLabel:SetText("What happened (at least " .. R.MIN_WHAT .. " characters):")
  local whatScroll = CreateFrame("ScrollFrame", nil, f, "UIPanelScrollFrameTemplate")
  whatScroll:SetPoint("TOPLEFT", f, "TOPLEFT", 14, -96)
  whatScroll:SetPoint("BOTTOMRIGHT", f, "TOPRIGHT", -34, -186)
  if U and U.Surface then U.Surface(whatScroll) end
  f.what = editBox(whatScroll, true, false)
  f.what:SetWidth(WIDTH - 60)
  if f.what.SetMaxLetters then f.what:SetMaxLetters(R.MAX_WHAT) end
  whatScroll:SetScrollChild(f.what)

  f.stepsLabel = words(f, 12, "muted")
  f.stepsLabel:SetPoint("TOPLEFT", f, "TOPLEFT", 14, -194)
  f.stepsLabel:SetText("How to make it happen again (optional):")
  f.steps = editBox(f, false, false)
  f.steps:SetSize(WIDTH - 28, 22)
  f.steps:SetPoint("TOPLEFT", f.stepsLabel, "BOTTOMLEFT", 0, -2)
  if f.steps.SetMaxLetters then f.steps:SetMaxLetters(R.MAX_STEPS) end
  if U and U.Surface then U.Surface(f.steps) end

  f.toolName = words(f, 12)
  f.toolName:SetPoint("TOPLEFT", f, "TOPLEFT", 14, -246)
  f.prevTool = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.prevTool:SetSize(28, 22)
  f.prevTool:SetPoint("TOPRIGHT", f, "TOPRIGHT", -178, -242)
  f.prevTool:SetText("<")
  f.prevTool:SetScript("OnClick", function() R.StepTool(-1) end)
  f.nextTool = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.nextTool:SetSize(28, 22)
  f.nextTool:SetPoint("TOPRIGHT", f, "TOPRIGHT", -146, -242)
  f.nextTool:SetText(">")
  f.nextTool:SetScript("OnClick", function() R.StepTool(1) end)
  f.filter = editBox(f, false, false)
  f.filter:SetSize(128, 22)
  f.filter:SetPoint("TOPRIGHT", f, "TOPRIGHT", -14, -242)
  if U and U.Surface then U.Surface(f.filter) end
  f.filter:SetScript("OnTextChanged", function(_, byUser) if byUser then R.StepTool(1) end end)
  end

  local scroll = CreateFrame("ScrollFrame", nil, f, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", f, "TOPLEFT", 14, writes and -274 or -78)
  scroll:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -34, 120)
  if U and U.Surface then U.Surface(scroll) end
  f.block = editBox(scroll, true, true)
  f.block:SetWidth(WIDTH - 60)
  scroll:SetScrollChild(f.block)
  f.scroll = scroll

  f.urlLabel = words(f, 12, "muted")
  f.urlLabel:SetPoint("TOPLEFT", scroll, "BOTTOMLEFT", 0, -8)
  f.urlLabel:SetText("Or paste the block here, in your browser:")
  f.url = editBox(f, false, true)
  f.url:SetSize(WIDTH - 28, 22)
  f.url:SetPoint("TOPLEFT", f.urlLabel, "BOTTOMLEFT", 0, -2)
  if U and U.Surface then U.Surface(f.url) end
  fillBox(f.url, "https://" .. R.URL)

  f.sent = words(f, 12, "accent")
  f.sent:SetPoint("BOTTOMLEFT", f, "BOTTOMLEFT", 14, 42)
  f.sent:SetPoint("RIGHT", f, "RIGHT", -14, 0)
  f.sent:SetJustifyH("LEFT")

  local function button(label, width, x, onClick)
    local b = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    b:SetSize(width, 22)
    b:SetPoint("BOTTOMLEFT", f, "BOTTOMLEFT", x, 12)
    b:SetText(label)
    b:SetScript("OnClick", onClick)
    return b
  end
  if writes then f.send = button("Send with my next upload", 178, 14, function()
    local ok, why = R.Queue(textOf(f.what), f.tool, textOf(f.steps))
    if not ok then f.sent:SetText(why); return end
    f.what:SetText("")
    f.steps:SetText("")
    f.what:ClearFocus()
    sayWaiting(f, "Saved. It goes out with your next Desktop App or website upload.")
    print("Everloot: report saved. It goes privately to the Everloot team with your next Desktop App or website upload; if the team files it, it becomes a public issue on Everloot's GitHub.")
  end) end
  f.copy = button("Copy details", 104, writes and 196 or 14, function()
    f.block:SetFocus()
    f.block:HighlightText()
    print("Everloot: the details are selected; press Ctrl+C to copy them, then paste them at " .. R.URL .. ".")
  end)
  f.open = button("Open " .. R.URL, 150, writes and 304 or 122, function()
    f.url:SetFocus()
    f.url:HighlightText()
    print("Everloot: the address is selected; press Ctrl+C, paste it in your browser and fill in the form.")
  end)
  f.close = button("Close", 52, WIDTH - 66, function() f:Hide() end)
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
  if R.frame.writes then
    R.SetTool(likelyTool())
    sayWaiting(R.frame)
  end
  R.frame:Show()
  return true
end
