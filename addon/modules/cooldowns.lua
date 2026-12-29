-- Long profession cooldowns for the characters on this install. The only saved data is
-- their cooldown state and server expiry, keyed like the local roster, outside upload records.
local E = Everloot
local C = {}
E.Cooldowns = C

-- Client data supplies candidate spell IDs. Every countdown comes from a live read.
local RECIPES = E.RECIPE_COOLDOWNS.limited
local BASIC_CAMPFIRE = 818
-- The Legacy perk that raises the character's lowest tradeskill by one (an Elemental Essence once every skill is
-- at 300). The client files give it a 23-hour cooldown in the transmutes' category; it belongs to no trade skill,
-- so the recipe data never lists it. Read like any known spell: a character without the perk has no row.
local DEDICATED_STUDY = 1225469
local SALT_SHAKER = 15846
local MAX_DURATION = 14 * 24 * 60 * 60
local MAX_RECIPES, CHUNK = 1024, 40
local queued, waiting = false, true
local windowOpen, windowRequested, windowRevision = false, false, 0
-- The bank's contents are only certain while it is open: before the first visit of a session the client may not
-- know them, so a count of 0 then says nothing about a Salt Shaker kept there.
local bankOpen = false
local refreshTracker

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, a, b, c = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b), E.Readable(c) end
end

local function number(value)
  return type(value) == "number" and value == value and value >= 0 and value < math.huge
end

local function remaining(start, duration, enabled, uptime)
  if (enabled ~= true and enabled ~= 1) or not number(start) or not number(duration) then return nil end
  if start == 0 and duration == 0 then return 0 end
  -- A global recovery, a held spell or an implausible timer is an inconclusive read.
  if duration < 60 or duration > MAX_DURATION or start == 0 or start > uptime then return nil end
  return math.max(0, start + duration - uptime)
end

local function spellRemaining(id, uptime)
  local data = read(C_Spell and C_Spell.GetSpellCooldown, id)
  if type(data) ~= "table" then return nil end
  local rate = E.Readable(data.modRate)
  if rate ~= 1 then return nil end
  return remaining(E.Readable(data.startTime), E.Readable(data.duration), E.Readable(data.isEnabled), uptime)
end

local function spellKnown(id)
  local known = read(IsPlayerSpell, id)
  if type(known) == "boolean" then return known end
  return read(C_SpellBook and C_SpellBook.IsSpellKnown, id)
end

-- Item timers whose inconclusive read keeps a time already read and still running: the Salt Shaker's multi-day
-- cooldown can read inconclusively (start after GetTime()) while its tooltip still has the time (#1932).
local KEEPS_KNOWN = { saltShaker = true }

local function saveTimer(stored, id, name, seconds, now, fromRecipe)
  local previous = stored[id]
  if seconds == nil and not previous and not name then return end
  local running = seconds == nil and KEEPS_KNOWN[id] and type(previous) == "table"
    and number(previous.readyAt) and previous.readyAt > now
  stored[id] = {
    name = name or (previous and previous.name),
    readyAt = seconds and (now + math.ceil(seconds)) or (previous and previous.readyAt),
    reportedAt = now,
    unknown = (seconds == nil and not running) or nil,
    kept = running or nil,
    fromRecipe = fromRecipe or (previous and previous.fromRecipe),
  }
end

local function spellTimer(stored, id, now, uptime)
  local previous = stored[id]
  local known = spellKnown(id)
  -- The profession window can report a cooldown that the spellbook cannot see.
  if previous and previous.fromRecipe and (known ~= true or (number(previous.readyAt) and previous.readyAt > now)) then return end
  if known == false then stored[id] = nil; return end
  if known == true then
    local name = read(C_Spell and C_Spell.GetSpellName, id)
    if type(name) == "string" and name ~= "" then
      saveTimer(stored, id, name, spellRemaining(id, uptime), now)
      return
    end
  end
  if previous then saveTimer(stored, id, nil, nil, now) end
end

local function recipeCooldown(api, id)
  local ok, seconds = pcall(api.GetRecipeCooldown, id)
  if not ok or (issecretvalue and issecretvalue(seconds)) then return nil end
  if seconds == nil then return 0 end
  if number(seconds) and seconds <= MAX_DURATION then return seconds end
end

local function scanRecipeWindow(key, stored)
  local api = C_TradeSkillUI
  if not (windowOpen and api and type(api.GetRecipeCooldown) == "function")
    or read(api.IsTradeSkillLinked) or read(api.IsTradeSkillGuild) or read(api.IsNPCCrafting)
    or read(api.IsDataSourceChanging) then return end
  local ids = read(api.GetAllRecipeIDs)
  if type(ids) ~= "table" then ids = read(api.GetFilteredRecipeIDs) end
  if type(ids) ~= "table" then return end
  local revision, last, index = windowRevision, math.min(#ids, MAX_RECIPES), 1
  local function step()
    if not windowOpen or revision ~= windowRevision or key ~= E.CharacterKey()
      or not E:IsEnabled("roster") or read(api.IsDataSourceChanging) then return end
    if read(InCombatLockdown) then windowRequested, waiting = true, true; return end
    local now = read(GetServerTime)
    if not number(now) or now == 0 then return end
    local stop = math.min(last, index + CHUNK - 1)
    for i = index, stop do
      local id = E.Readable(ids[i])
      local info = number(id) and read(api.GetRecipeInfo, id)
      if type(info) == "table" and not E.Readable(info.isDummyRecipe) then
        local learned = E.Readable(info.learned)
        if learned == false then
          stored[id] = nil
        elseif learned == true then
          local name = E.Readable(info.name)
          local seconds = recipeCooldown(api, id)
          if type(name) == "string" and name ~= "" and ((seconds and seconds > 0) or stored[id]) then
            saveTimer(stored, id, name, seconds, now, true)
            EverlootDB.professionCooldowns[key] = stored
          end
        end
      end
    end
    index = stop + 1
    if index <= last then C_Timer.After(0, step)
    elseif C.tracker then refreshTracker() end
  end
  step()
end

local function scan()
  if not E:IsEnabled("roster") then return end
  if read(InCombatLockdown) then waiting = true; return end
  waiting = false
  local key = E.CharacterKey()
  local now, uptime = read(GetServerTime), read(GetTime)
  if not key or not number(now) or now == 0 or not number(uptime) then
    waiting = true
    return
  end

  if type(EverlootDB.professionCooldowns) ~= "table" then EverlootDB.professionCooldowns = {} end
  local all = EverlootDB.professionCooldowns
  local stored = type(all[key]) == "table" and all[key] or {}
  -- A saved timer this file cannot read is dropped first, so it cannot stop the refresh of the healthy ones.
  for id, timer in pairs(stored) do
    if type(timer) ~= "table" then stored[id] = nil end
  end
  for id in pairs(RECIPES) do
    spellTimer(stored, id, now, uptime)
  end
  spellTimer(stored, BASIC_CAMPFIRE, now, uptime)
  spellTimer(stored, DEDICATED_STUDY, now, uptime)
  for id in pairs(stored) do
    if type(id) == "number" and id ~= BASIC_CAMPFIRE and id ~= DEDICATED_STUDY and not RECIPES[id] then
      spellTimer(stored, id, now, uptime)
    end
  end
  -- The Salt Shaker: read from the bags, and counted with the bank so one stored there keeps its timer. It is
  -- forgotten only while the bank is open and neither the bags nor the bank hold one.
  local count = read(C_Item and C_Item.GetItemCount, SALT_SHAKER, false)
  local withBank = read(C_Item and C_Item.GetItemCount, SALT_SHAKER, true)
  if number(count) and count > 0 then
    local start, duration, enabled = read(C_Container and C_Container.GetItemCooldown, SALT_SHAKER)
    saveTimer(stored, "saltShaker", "Salt Shaker", remaining(start, duration, enabled, uptime), now)
  elseif count == 0 then
    if bankOpen and withBank == 0 then
      stored.saltShaker = nil
    elseif number(withBank) and withBank > 0 and not stored.saltShaker then
      -- In the bank, never read in the bags yet: shown, its time unknown until it is.
      saveTimer(stored, "saltShaker", "Salt Shaker", nil, now)
    end
    -- Otherwise a saved timer stays as it was and runs out on its own.
  elseif stored.saltShaker then
    saveTimer(stored, "saltShaker", "Salt Shaker", nil, now)
  end
  all[key] = next(stored) and stored or nil
  if windowRequested then
    windowRequested = false
    scanRecipeWindow(key, stored)
  end
end

local function queue()
  if queued or not E:IsEnabled("roster") then return end
  queued = true
  C_Timer.After(0.25, function()
    queued = false
    scan()
    if C.tracker then refreshTracker() end
  end)
end

function C.Forget(key)
  if EverlootDB and type(EverlootDB.professionCooldowns) == "table" then EverlootDB.professionCooldowns[key] = nil end
end

function C.Rows()
  local rows = {}
  local all = EverlootDB and EverlootDB.professionCooldowns
  if type(all) ~= "table" or not E:IsEnabled("roster") then return rows end
  local now, current = read(GetServerTime), E.CharacterKey()
  for _, character in ipairs(E.Roster.Rows()) do
    local saved = all[character.key]
    if type(saved) == "table" and type(character.key) == "string" then
      local name = type(character.name) == "string" and character.name or "Unknown character"
      if type(character.surname) == "string" then name = name .. " " .. character.surname end
      local realm = type(character.realm) == "string" and character.realm or nil
      for id, timer in pairs(saved) do
        -- A row this file cannot read (no text for its name) is left out; the others still draw.
        local label = type(timer) == "table" and (timer.name or (id == "saltShaker" and "Salt Shaker" or nil))
        if type(label) == "string" and label ~= "" then
          local seconds
          if not timer.unknown and number(now) and now > 0 and number(timer.readyAt)
            and not (character.key == current and (queued or waiting)) then
            seconds = math.max(0, timer.readyAt - now)
            -- A time kept through an inconclusive read is no proof of Ready: once it passes, Unknown until a read (#1932).
            if seconds == 0 and timer.kept then seconds = nil end
          end
          rows[#rows + 1] = {
            id = id, key = character.key, character = name, realm = realm, class = character.class,
            current = character.key == current, name = label, remaining = seconds,
            state = seconds == 0 and "ready" or (seconds and "cooling" or "unknown"),
          }
        end
      end
    end
  end
  table.sort(rows, function(a, b)
    if a.state == "cooling" and b.state ~= "cooling" then return true end
    if b.state == "cooling" and a.state ~= "cooling" then return false end
    if a.remaining ~= b.remaining then return (a.remaining or math.huge) < (b.remaining or math.huge) end
    if a.character ~= b.character then return a.character < b.character end
    if a.name ~= b.name then return a.name < b.name end
    return a.key < b.key
  end)
  return rows
end

-- The panel: an Everloot surface with the bronze tooltip border the yard badge uses, a title row with the collapse
-- arrow (drag it to move the panel), then one group per character: the character once, with the portrait or
-- class icon, and a line per recipe under it with the recipe's own icon, its short name and its state. Collapsed,
-- one preview line: the current character's next recipe to come ready, or the first ready one.
local MIN_WIDTH, MAX_WIDTH, LINES, ROW_HEIGHT, TITLE_HEIGHT, PAGER_HEIGHT = 220, 320, 10, 21, 20, 22
local CHAR_PX = 7  -- what a letter of an 11 px name takes, for the panel's width
local DEFAULT_ICON = "Interface\\Icons\\INV_Misc_QuestionMark"
local BOOK_ICON = "Interface\\Icons\\INV_Misc_Book_09"
local CLASS_ICONS = "Interface\\Glues\\CharacterCreate\\UI-CharacterCreate-Classes"
local BORDER = "Interface\\Tooltips\\UI-Tooltip-Border"

local function status(row)
  if row.state == "ready" then return "Ready" end
  if row.state == "unknown" then return "Unknown" end
  local minutes = math.ceil(row.remaining / 60)
  if minutes < 60 then return string.format("%dm", minutes) end
  if minutes < 1440 then return string.format("%dh %02dm", math.floor(minutes / 60), minutes % 60) end
  return string.format("%dd %dh", math.floor(minutes / 1440), math.floor(minutes / 60) % 24)
end

C.Status = status  -- the same words on the window's Cooldowns page

local function shortName(row)
  return (row.name:gsub("^Transmute:%s*", ""))
end

--- The recipe's own icon: its spell texture, else what the profession window reports, else the book.
local function recipeIcon(row)
  if row.id == "saltShaker" then
    local item = read(C_Item and C_Item.GetItemIconByID, SALT_SHAKER)
    if type(item) == "number" or (type(item) == "string" and item ~= "") then return item end
    return BOOK_ICON
  end
  if type(row.id) ~= "number" then return BOOK_ICON end
  local texture = read(C_Spell and C_Spell.GetSpellTexture, row.id)
  if type(texture) == "number" or (type(texture) == "string" and texture ~= "") then return texture end
  local info = read(C_TradeSkillUI and C_TradeSkillUI.GetRecipeInfo, row.id)
  local icon = type(info) == "table" and E.Readable(info.icon)
  if type(icon) == "number" or (type(icon) == "string" and icon ~= "") then return icon end
  return BOOK_ICON
end

C.RecipeIcon = recipeIcon

local function characterIcon(line, row)
  local class = CLASS_ICON_TCOORDS and CLASS_ICON_TCOORDS[row.class]
  line.icon:SetTexCoord(0, 1, 0, 1)
  if not (row.current and SetPortraitTexture and pcall(SetPortraitTexture, line.icon, "player")) then
    line.icon:SetTexture(class and CLASS_ICONS or DEFAULT_ICON)
    if class then line.icon:SetTexCoord(unpack(class)) end
  end
end

local function paintStatus(line, row)
  local colors = E.Window.COLORS
  line.status:SetText(status(row))
  line.status:SetTextColor(unpack(row.state == "ready" and colors.accent or colors.muted))
  line.status:Show()
end

-- The preview line: the character, the recipe and its state on one line.
local function paintPreview(line, row, showRealm)
  local colors = E.Window.COLORS
  local name = row.character
  if showRealm and row.realm then name = name .. " (" .. row.realm .. ")" end
  line.kind = "preview"
  line.character:SetText(name:gsub("|", "||"))
  local color = RAID_CLASS_COLORS and RAID_CLASS_COLORS[row.class]
  if color then line.character:SetTextColor(color.r, color.g, color.b)
  else line.character:SetTextColor(unpack(colors.text)) end
  line.character:Show()
  line.name:SetText((shortName(row):gsub("|", "||")))
  line.name:SetTextColor(unpack(colors.text))
  line.name:ClearAllPoints()
  line.name:SetPoint("LEFT", line.character, "RIGHT", 6, 0)
  line.tooltip = row.name:gsub("|", "||")
  line.row = nil
  characterIcon(line, row)
  paintStatus(line, row)
end

-- A group header: the character once.
local function paintHeader(line, row, showRealm)
  local colors = E.Window.COLORS
  local name = row.character
  if showRealm and row.realm then name = name .. " (" .. row.realm .. ")" end
  line.kind = "header"
  line.character:Hide()
  line.name:SetText(name:gsub("|", "||"))
  local color = RAID_CLASS_COLORS and RAID_CLASS_COLORS[row.class]
  if color then line.name:SetTextColor(color.r, color.g, color.b)
  else line.name:SetTextColor(unpack(colors.text)) end
  line.name:ClearAllPoints()
  line.name:SetPoint("LEFT", line.icon, "RIGHT", 6, 0)
  line.tooltip = nil
  line.row = nil
  characterIcon(line, row)
  line.status:SetText("")
  line.status:Hide()
end

-- A recipe under its character: the recipe's icon, its short name and its state.
local function paintRecipe(line, row)
  local colors = E.Window.COLORS
  line.kind = "recipe"
  line.character:Hide()
  line.name:SetText((shortName(row):gsub("|", "||")))
  line.name:SetTextColor(unpack(colors.text))
  line.name:ClearAllPoints()
  line.name:SetPoint("LEFT", line.icon, "RIGHT", 6, 0)
  line.tooltip = row.name:gsub("|", "||")
  line.row = row
  line.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  line.icon:SetTexture(recipeIcon(row))
  paintStatus(line, row)
end

-- The lines to draw: one group per character, the current character first, the others by name; the rows keep
-- their order (cooling soonest first, then ready, then unknown).
local function entriesOf(rows)
  local groups, order = {}, {}
  for _, row in ipairs(rows) do
    local group = groups[row.key]
    if not group then
      group = { row = row, rows = {} }
      groups[row.key] = group
      order[#order + 1] = group
    end
    group.rows[#group.rows + 1] = row
  end
  table.sort(order, function(a, b)
    if a.row.current ~= b.row.current then return a.row.current end
    return a.row.character < b.row.character
  end)
  local entries = {}
  for _, group in ipairs(order) do
    entries[#entries + 1] = { kind = "header", row = group.row }
    for _, row in ipairs(group.rows) do entries[#entries + 1] = { kind = "recipe", row = row } end
  end
  return entries
end

local function widthFor(rows)
  local longest = 0
  for _, row in ipairs(rows) do longest = math.max(longest, #shortName(row)) end
  -- icon 16 at 8 in, 6 to the name, the name, 8, the state 56, 8 out
  return math.max(MIN_WIDTH, math.min(MAX_WIDTH, 8 + 16 + 6 + longest * CHAR_PX + 8 + 56 + 8))
end

local function setWidth(c, width)
  if c.width == width then return end
  c.width = width
  c.panel:SetWidth(width)
  c.title:SetWidth(width)
  c.summary:SetWidth(width)
  for _, line in ipairs(c.rows) do line:SetWidth(width) end
end

refreshTracker = function()
  local c = C.tracker
  local preference = EverlootDB.professionTrackerShown
  local rows = C.Rows()
  if not E:IsEnabled("roster") or preference == false or (preference == nil and #rows == 0) then
    c.panel:Hide()
    return
  end
  setWidth(c, widthFor(rows))
  local currentIndex, coolingIndex
  for i, row in ipairs(rows) do
    if row.current then
      currentIndex = currentIndex or i
      if row.state == "cooling" then coolingIndex = i; break end
    end
  end
  local preview = rows[coolingIndex or currentIndex or 1]
  local firstRealm, showRealm
  for _, row in ipairs(rows) do
    if row.realm then
      firstRealm = firstRealm or row.realm
      if row.realm ~= firstRealm then showRealm = true; break end
    end
  end
  local entries = entriesOf(rows)
  local expanded = EverlootDB.professionTrackerExpanded == true and #rows > 0
  local lastPage = math.max(0, math.ceil(#entries / LINES) - 1)
  c.offset = math.max(0, math.min(c.offset, lastPage))
  c.hasMore = #rows > 0
  c.arrow:SetText(expanded and "▾" or "▸")
  c.arrow:SetShown(c.hasMore)
  local visible = 0
  if expanded then
    c.summary:Hide()
    c.empty:Hide()
    for i, line in ipairs(c.rows) do
      local entry = entries[c.offset * LINES + i]
      if entry then
        if entry.kind == "header" then paintHeader(line, entry.row, showRealm) else paintRecipe(line, entry.row) end
        line:Show()
        visible = visible + 1
      else
        line:Hide()
      end
    end
  else
    for _, line in ipairs(c.rows) do line:Hide() end
    if preview then
      paintPreview(c.summary, preview, showRealm)
      c.summary.icon:Show(); c.summary.name:Show()
      c.empty:Hide()
    else
      c.summary.icon:Hide(); c.summary.character:Hide(); c.summary.name:Hide(); c.summary.status:Hide()
      c.summary.tooltip = nil
      c.empty:Show()
    end
    c.summary:Show()
    visible = 1
  end
  local paged = expanded and lastPage > 0
  c.prev:SetShown(paged and c.offset > 0)
  c.next:SetShown(paged and c.offset < lastPage)
  if paged then
    local first = c.offset * LINES + 1
    c.page:SetText(string.format("%d-%d of %d", first, math.min(#entries, first + LINES - 1), #entries))
    c.page:Show()
  else
    c.page:Hide()
  end
  c.panel:SetHeight(TITLE_HEIGHT + visible * ROW_HEIGHT + (paged and PAGER_HEIGHT or 0))
  c.panel:Show()
end

function C.ToggleTracker()
  if not C.tracker or not E:IsEnabled("roster") then return end
  local show = not C.tracker.panel:IsShown()
  EverlootDB.professionTrackerShown = show
  if show then
    -- Shown from the button inside the Everloot window, which shares the HIGH strata: lift the panel above the
    -- window, or it opens behind the very window the button is in and looks like nothing happened.
    local window = E.Window and E.Window.frame
    local level = window and window.GetFrameLevel and tonumber(window:GetFrameLevel())
    if level then C.tracker.panel:SetFrameLevel(level + 5) else C.tracker.panel:Raise() end
  end
  refreshTracker()
end

--- `/everloot tracker` shows or hides the cooldown tracker panel; `on` and `off` set it.
function C.Command(arg)
  if not C.tracker then print("Everloot: the cooldown tracker needs the Everloot window on."); return end
  if not E:IsEnabled("roster") then print("Everloot: the cooldown tracker needs Your characters on in /everloot options."); return end
  arg = type(arg) == "string" and arg:lower() or ""
  local shown = C.tracker.panel:IsShown()
  if arg == "on" and shown or arg == "off" and not shown then
    print("Everloot: the cooldown tracker is already " .. (shown and "shown" or "hidden") .. ".")
    return
  end
  if arg ~= "" and arg ~= "on" and arg ~= "off" then print("Everloot: /everloot tracker [on|off]"); return end
  C.ToggleTracker()
  print(C.tracker.panel:IsShown() and "Everloot: cooldown tracker shown; it sits under the minimap until you drag it."
    or "Everloot: cooldown tracker hidden; /everloot tracker shows it again.")
end

local function toggleExpanded()
  if not C.tracker.hasMore then return end
  EverlootDB.professionTrackerExpanded = not EverlootDB.professionTrackerExpanded
  refreshTracker()
end

-- A recipe line of the current character shows that recipe in the profession window, the client's documented way
-- to select one (it selects; it never crafts), when the client offers it.
local function openRecipe(line)
  local row = line.row
  if not (row and row.current and type(row.id) == "number") then return end
  if C_TradeSkillUI and type(C_TradeSkillUI.OpenRecipe) == "function" then pcall(C_TradeSkillUI.OpenRecipe, row.id) end
end

local function pagerButton(U, panel, label, side, move)
  local b = U.Control(panel, label, 24, 18, 12)
  b:SetPoint(side, side == "BOTTOMLEFT" and 8 or -8, 3)
  b:SetScript("OnClick", function()
    C.tracker.offset = C.tracker.offset + move
    refreshTracker()
  end)
  return b
end

local function addLine(U, line)
  line.icon = line:CreateTexture(nil, "ARTWORK")
  line.icon:SetSize(16, 16)
  line.icon:SetPoint("LEFT", 8, 0)
  line.character = U.Text(line, 11)
  line.character:SetPoint("LEFT", line.icon, "RIGHT", 6, 0)
  line.character:SetJustifyH("LEFT")
  if line.character.SetWordWrap then line.character:SetWordWrap(false) end
  line.name = U.Text(line, 11)
  line.name:SetPoint("LEFT", line.icon, "RIGHT", 6, 0)
  line.name:SetJustifyH("LEFT")
  if line.name.SetWordWrap then line.name:SetWordWrap(false) end
  line.status = U.Text(line, 11, U.NARROW)
  line.status:SetPoint("RIGHT", -8, 0)
  line.status:SetJustifyH("RIGHT")
  line:EnableMouse(true)
  line:SetScript("OnEnter", function(self)
    if not (self.tooltip and GameTooltip) then return end
    GameTooltip:SetOwner(self, "ANCHOR_LEFT")
    GameTooltip:SetText(self.tooltip)
    if self.row and self.row.current and type(self.row.id) == "number" then GameTooltip:AddLine("Click to open the recipe.", 0.788, 0.765, 0.69) end
    GameTooltip:Show()
  end)
  line:SetScript("OnLeave", function()
    if GameTooltip and GameTooltip:IsOwned(line) then GameTooltip:Hide() end
  end)
end

local function buildTracker(U)
  local colors = U.COLORS
  local panel = CreateFrame("Frame", nil, UIParent, "BackdropTemplate")
  panel:SetWidth(MIN_WIDTH)
  panel:SetClampedToScreen(true)
  panel:SetMovable(true)
  -- The same strata as the Everloot window, so a shown tracker can be raised above it (ToggleTracker).
  panel:SetFrameStrata("HIGH")
  if panel.SetBackdrop then
    panel:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = BORDER,
      tile = false, edgeSize = 12, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
    panel:SetBackdropColor(colors.canvas[1], colors.canvas[2], colors.canvas[3], 0.94)
    panel:SetBackdropBorderColor(unpack(colors.bronze))
  end
  local pos = EverlootDB.professionTrackerPosition
  local map = MinimapCluster or Minimap
  if type(pos) == "table" and type(pos.x) == "number" and type(pos.y) == "number" then
    panel:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", pos.x, pos.y)
  elseif map then
    panel:SetPoint("TOPRIGHT", map, "BOTTOMRIGHT", -4, -8)
  else
    panel:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", -24, -170)
  end

  -- The title row: the name, the collapse arrow, and the handle that moves the panel.
  local title = CreateFrame("Button", nil, panel)
  title:SetPoint("TOPLEFT", 0, 0)
  title:SetSize(MIN_WIDTH, TITLE_HEIGHT)
  title:EnableMouse(true)
  title:SetScript("OnClick", toggleExpanded)
  title:RegisterForDrag("LeftButton")
  title:SetScript("OnDragStart", function() panel:StartMoving() end)
  title:SetScript("OnDragStop", function()
    panel:StopMovingOrSizing()
    local right, top = panel:GetRight(), panel:GetTop()
    if not (right and top) then return end
    local x, y = right - UIParent:GetWidth(), top - UIParent:GetHeight()
    panel:ClearAllPoints()
    panel:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", x, y)
    EverlootDB.professionTrackerPosition = { x = x, y = y }
  end)
  local c = { panel = panel, title = title, rows = {}, offset = 0, width = MIN_WIDTH }
  c.titleText = U.Text(title, 13, nil, colors.gold)
  c.titleText:SetPoint("LEFT", 8, 0)
  c.titleText:SetText("Cooldowns")
  c.arrow = U.Text(title, 12, nil, colors.gold)
  c.arrow:SetPoint("RIGHT", -8, 0)
  -- The preview line, under the title while the panel is collapsed; a click expands it too.
  local summary = CreateFrame("Button", nil, panel)
  summary:SetPoint("TOPLEFT", 0, -TITLE_HEIGHT)
  summary:SetSize(MIN_WIDTH, ROW_HEIGHT)
  summary:SetScript("OnClick", toggleExpanded)
  addLine(U, summary)
  c.summary = summary
  c.empty = U.Text(summary, 11, nil, colors.muted)
  c.empty:SetPoint("LEFT", 8, 0)
  c.empty:SetText("No tracked cooldowns seen yet.")
  for i = 1, LINES do
    local line = CreateFrame("Button", nil, panel)
    line:SetPoint("TOPLEFT", 0, -TITLE_HEIGHT - (i - 1) * ROW_HEIGHT)
    line:SetSize(MIN_WIDTH, ROW_HEIGHT)
    line:SetScript("OnClick", function(self) openRecipe(self) end)
    addLine(U, line)
    line:Hide()
    c.rows[i] = line
  end
  c.prev = pagerButton(U, panel, "<", "BOTTOMLEFT", -1)
  c.next = pagerButton(U, panel, ">", "BOTTOMRIGHT", 1)
  c.page = U.Text(panel, 11, U.NARROW, colors.muted)
  c.page:SetPoint("BOTTOM", 0, 6)
  c.page:SetJustifyH("CENTER")
  local elapsed = 0
  panel:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + dt
    if elapsed >= 1 then
      elapsed = 0
      refreshTracker()
    end
  end)
  C.tracker = c
  refreshTracker()
end

local EVENTS = {
  PLAYER_ENTERING_WORLD = true, SPELLS_CHANGED = true, SPELL_UPDATE_COOLDOWN = true,
  BAG_UPDATE_DELAYED = true, BAG_UPDATE_COOLDOWN = true, PLAYERBANKSLOTS_CHANGED = true,
}
local WINDOW_EVENTS = {
  TRADE_SKILL_SHOW = true, TRADE_SKILL_LIST_UPDATE = true, TRADE_SKILL_DATA_SOURCE_CHANGED = true,
  NEW_RECIPE_LEARNED = true, UNIT_SPELLCAST_SUCCEEDED = true,
}

E:RegisterModule("cooldowns", function()
  if not (C_Timer and C_Timer.After) then return "unavailable: no timer API" end
  local savedAll = EverlootDB.professionCooldowns
  for _, saved in pairs(type(savedAll) == "table" and savedAll or {}) do
    if type(saved) ~= "table" then saved = {} end
    if type(saved.mooncloth) == "table" and not saved[18560] then
      saved.mooncloth.name = "Mooncloth"
      saved[18560] = saved.mooncloth
    end
    -- The old aggregate cannot say which recipe was cooling down.
    saved.transmute, saved.mooncloth = nil, nil
  end
  if E.Window and UIParent then buildTracker(E.Window) end
  -- Its own event frame: a module hooked into the shared frame ahead of this one that raises an error would end
  -- that frame's dispatch, and the tracker would miss every event after it.
  local f = CreateFrame("Frame")
  C.events = f
  for event in pairs(EVENTS) do pcall(f.RegisterEvent, f, event) end
  for event in pairs(WINDOW_EVENTS) do
    if event ~= "UNIT_SPELLCAST_SUCCEEDED" then pcall(f.RegisterEvent, f, event) end
  end
  pcall(f.RegisterUnitEvent, f, "UNIT_SPELLCAST_SUCCEEDED", "player")
  pcall(f.RegisterEvent, f, "TRADE_SKILL_CLOSE")
  pcall(f.RegisterEvent, f, "PLAYER_REGEN_ENABLED")
  pcall(f.RegisterEvent, f, "BANKFRAME_OPENED")
  pcall(f.RegisterEvent, f, "BANKFRAME_CLOSED")
  f:SetScript("OnEvent", function(_, event)
    if event == "BANKFRAME_OPENED" or event == "BANKFRAME_CLOSED" then
      bankOpen = event == "BANKFRAME_OPENED"
      if bankOpen then queue() end
    elseif event == "TRADE_SKILL_CLOSE" then
      windowOpen, windowRequested, windowRevision = false, false, windowRevision + 1
    elseif WINDOW_EVENTS[event] then
      if event == "TRADE_SKILL_SHOW" then windowOpen = true end
      if windowOpen then
        windowRequested, windowRevision = true, windowRevision + 1
        queue()
      end
    elseif EVENTS[event] or (event == "PLAYER_REGEN_ENABLED" and waiting) then queue() end
  end)
  return "ready (local profession cooldowns)"
end, "roster")
