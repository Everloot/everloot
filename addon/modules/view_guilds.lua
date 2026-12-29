local E = Everloot
local U = E.Window
if not U then return end

local COLOR, DASH = U.COLORS, "—"
local LIST_SIZE, PROGRESS_SIZE = 9, 8
-- The game's own small arrows, inline after the name of the sorted column.
local ARROW_UP, ARROW_DOWN = " |TInterface\\Buttons\\Arrow-Up-Up:10:10:0:-2|t", " |TInterface\\Buttons\\Arrow-Down-Up:10:10:0:-2|t"

local function plain(value)
  return type(value) == "string" and (value:gsub("|", "||")) or ""
end

local function realmKey(value)
  return (value:lower():gsub("’", "'"):gsub("[%s%-]+", " "):match("^%s*(.-)%s*$"))
end

local DAY = 86400
local MISSING = "Run the Everloot Desktop App, then /reload"
-- Blizzard's terms (docs/DATA_POLICY.md, Armory): armory figures are labelled and credited wherever they show, and a
-- copy kept offline is shown for at most a day after the Desktop App fetched it.
local LABEL = "From Blizzard's API"
local CREDIT = "Data from Blizzard Entertainment"
local ARMORY_OLD = "Armory figures are a day old"

-- The game reads the Desktop App's file only at login or /reload, so a list is shown at any age with how old it is.
-- Files from Desktop 0.1.25 and older carry no generatedAt; their expiresAt was 30 minutes after it.
local function directory(realm)
  local data = EverlootGuildDirectoryDB
  if type(realm) ~= "string" or realm == "" then return nil, "Realm unavailable" end
  if type(data) ~= "table" or data.schema ~= 1 or type(data.realms) ~= "table" then
    return nil, "No guild directory", MISSING
  end
  local snapshot = data.realms[realmKey(realm)]
  if type(snapshot) ~= "table" or type(snapshot.guilds) ~= "table" then return nil, "No directory for this realm", MISSING end
  return snapshot
end

local function generatedAt(snapshot)
  if type(snapshot.generatedAt) == "number" then return snapshot.generatedAt end
  if type(snapshot.expiresAt) == "number" then return snapshot.expiresAt - 1800 end
end

local function freshness(snapshot)
  local at = generatedAt(snapshot)
  if not at then return nil end
  local age = math.max(0, time() - at)
  if age >= DAY then return "Directory is a day old: /reload after the Desktop App refreshes", true end
  if age < 3600 then return "Updated " .. math.floor(age / 60) .. " min ago" end
  return "Updated " .. math.floor(age / 3600) .. " h ago"
end

local function myCharacter(key)
  local current = E.Roster.Current()
  local active
  for _, row in ipairs(E.Roster.Rows()) do
    if key and row.key == key then return row end
    if row.key == current then active = row end
  end
  return active
end

local function caption(parent, words, x, y, width, size, tint)
  local label = U.Text(parent, size, nil, tint or COLOR.text)
  label:SetPoint("TOPLEFT", x, y)
  label:SetWidth(width)
  label:SetWordWrap(false)
  label:SetText(words)
  return label
end

local function panel(parent, x, y, width, height)
  local frame = CreateFrame("Frame", nil, parent)
  frame:SetPoint("TOPLEFT", x, y)
  frame:SetSize(width, height)
  return U.Surface(frame)
end

local function button(parent, words, x, y, width, action)
  local control = U.Control(parent, words, width, 23, 11)
  control:SetPoint("TOPLEFT", x, y)
  control:SetScript("OnClick", action)
  return control
end

local function metric(parent, x, title)
  local frame = panel(parent, x, -55, 121, 58)
  caption(frame, title, 7, -5, 109, 10, COLOR.muted)
  frame.value = caption(frame, "", 7, -18, 109, 16, COLOR.gold)
  frame.basis = caption(frame, "", 7, -39, 109, 9, COLOR.muted)
  return frame
end

-- Fills the three figures and returns the armory row when one of them came from it, for the credit line.
-- `stale` is a file more than a day old: its armory figures show as dashes.
local function measures(view, row, ownGuild, stale)
  local published = row and row.membersPublished
  local seen = row and row.membersSeen
  -- What the site's armory read from Blizzard: used where the in-game count and the officers give nothing.
  local armory = row and type(row.armory) == "table" and row.armory or nil
  local read = armory and type(armory.read) == "number" and armory.read or nil
  local ownCount = ownGuild and ownGuild.count
  local armoryMembers = not ownCount and not published and read ~= nil
  local members = ownCount or published or (not stale and read) or (not armoryMembers and seen) or nil
  view.members.value:SetText(members and tostring(members) or DASH)
  view.members.basis:SetText(ownCount and
    (ownGuild.online ~= nil and (ownGuild.online .. " online when read") or "Read in game")
    or published and "Officer roster"
    or armoryMembers and (stale and "Over a day old" or
      ("Blizzard API" .. (type(armory.level60) == "number" and (" · " .. armory.level60 .. " at 60") or "")))
    or seen and "Members seen" or "")
  local gear = row and row.gear
  local armoryLevel = not gear and armory and type(armory.itemLevel) == "number" and armory.itemLevel or nil
  view.gear.value:SetText(gear and string.format("%.1f", gear.average)
    or armoryLevel and not stale and string.format("%.1f", armoryLevel) or DASH)
  view.gear.basis:SetText(gear and (gear.measured .. "/" .. gear.roster .. " measured")
    or armoryLevel and (stale and "Over a day old" or "Blizzard API") or "No published sample")
  local clears = row and row.dungeons
  view.dungeons.value:SetText(clears and (clears.cleared .. " / " .. clears.total) or DASH)
  view.dungeons.basis:SetText(clears and "Agreed boss kills" or "No public history")
  return not stale and (armoryMembers or armoryLevel) and armory or nil
end

local function publicProgress(row, kind)
  local entries = {}
  if kind == "roster" then
    for _, entry in ipairs(row and row.roster or {}) do
      entries[#entries + 1] = { name = entry.label, value = tostring(entry.count) }
    end
    return entries
  end
  for _, instance in ipairs(row and row.instances or {}) do
    if instance.kind == kind then
      entries[#entries + 1] = { name = instance.name, value = instance.killed .. " / " .. instance.total,
        complete = instance.killed == instance.total }
    end
  end
  return entries
end

local function ownActivity(row)
  local bosses, locks = U.CharacterGuildActivity(row)
  local entries = {}
  for _, hold in ipairs(locks) do
    entries[#entries + 1] = { name = hold.instance, value = "Resets " .. hold.resetAt:sub(6, 10) }
  end
  for _, kill in ipairs(bosses) do
    entries[#entries + 1] = { name = kill.name, value = kill.at ~= "" and ("Killed " .. kill.at:sub(6, 10)) or "Recorded kill" }
  end
  return entries
end

local function detail(view, own, guild, snapshot, stale)
  local website = guild ~= nil
  view.detail.name:SetText(plain(own and own.name or website and guild.name or
    (view.mode == "mine" and "No guild recorded" or "Choose a guild")))
  local context = own and own.rank or website and guild.faction
  view.detail.context:SetText(context and plain(context) or "")
  local armory = measures(view.detail, guild, own, stale)
  local entries = view.section == "local" and ownActivity(view.character) or publicProgress(guild, view.section)
  view.progressOffset = math.min(view.progressOffset, math.max(0, #entries - PROGRESS_SIZE))
  for i, slot in ipairs(view.detail.rows) do
    local entry = entries[view.progressOffset + i]
    slot.name:SetText(entry and plain(entry.name) or "")
    slot.value:SetText(entry and entry.value or "")
    slot.value:SetTextColor(unpack(entry and entry.complete and COLOR.accent or COLOR.muted))
  end
  local empty = ({
    ["local"] = "No local guild activity recorded.", roster = "No officer-published roster breakdown.",
  })[view.section] or "No public progress reported for this selection."
  view.detail.empty:SetText(#entries == 0 and empty or "")
  view.detail.prev:SetShown(view.progressOffset > 0)
  view.detail.next:SetShown(view.progressOffset + PROGRESS_SIZE < #entries)
  view.detail.localTab:SetShown(own ~= nil)
  -- The guild of the character being played, whichever character's guild is open.
  view.detail.memberList:SetShown(view.mode == "mine" and E.GuildMembers ~= nil)
  for key, tab in pairs(view.detail.sections) do
    if key == view.section then tab:LockHighlight() else tab:UnlockHighlight() end
  end
  local source = view.section == "roster" and "Officer reports" or "Everloot website"
  -- The day Blizzard's guild roster was read; files from Desktop apps before it carry none, and then no date shows.
  local rosterReadAt = armory and type(armory.rosterReadAt) == "string" and armory.rosterReadAt:sub(6, 10) or nil
  -- Figures from Blizzard's API carry its label, the roster's read date and its credit, whichever section is open.
  view.detail.asOf:SetText(armory and (LABEL .. (rosterReadAt and (", " .. rosterReadAt) or "") .. "\n" .. CREDIT) or
    view.section == "local" and "Recent records on this install" or
    website and snapshot and (source .. " · " .. (snapshot.asOf and snapshot.asOf:sub(1, 10) or "Date unavailable")) or "")
end

-- Members ------------------------------------------------------------------------------------------------------
-- The list guild_members.lua reads from the game, drawn here while it is open.

local MEMBER_ROWS, MEMBER_ROW_H = 12, 19
-- key, caption, x, width, the member field it sorts by, and whether the first click sorts from the top down.
local COLUMNS = {
  { "name", "Name", 9, 190, "sortName" }, { "rank", "Rank", 203, 150, "rankIndex" },
  { "level", "Level", 357, 48, "level", true }, { "class", "Class", 409, 80, "sortClass" },
  { "last", "Last online", 493, 86, "days" },
}
local OFFLINE_HIDDEN = "The game is hiding offline members. Show them in its guild window to see everyone here."

local function memberTip(row)
  local entry = row.member
  if type(GameTooltip) ~= "table" then return end
  if not entry then GameTooltip:Hide(); return end
  GameTooltip:SetOwner(row, "ANCHOR_RIGHT")
  GameTooltip:AddLine(plain(entry.name))
  if entry.mine then GameTooltip:AddLine("This is you", unpack(COLOR.accent)) end
  if entry.rank then GameTooltip:AddLine("Rank: " .. plain(entry.rank), 1, 1, 1) end
  if entry.level then GameTooltip:AddLine("Level: " .. entry.level, 1, 1, 1) end
  if entry.class then GameTooltip:AddLine("Class: " .. plain(entry.class), 1, 1, 1) end
  if entry.last then GameTooltip:AddLine("Last online: " .. entry.last, 1, 1, 1) end
  GameTooltip:Show()
end

local function drawMembers(m)
  local G = E.GuildMembers
  local count = #G.rows
  m.offset = math.max(0, math.min(m.offset, count - MEMBER_ROWS))
  m.title:SetText(G.guild and plain(G.guild) or "Guild members")
  m.status:SetText(count == 0 and "" or
    ((G.total > count and (count .. " of " .. G.total) or count) .. (G.total == 1 and " member" or " members")
      .. "  ·  " .. G.online .. " online"))
  m.note:SetText(G.hidden and OFFLINE_HIDDEN or "")
  m.empty:SetText(G.message or "")
  for i, header in ipairs(m.headers) do
    local on = i == m.column
    header:SetText(COLUMNS[i][2] .. (on and (m.down and ARROW_DOWN or ARROW_UP) or ""))
    header:SetShown(count > 0)
    if on then header:LockHighlight() else header:UnlockHighlight() end
  end
  for i, row in ipairs(m.lines) do
    local entry = G.rows[m.offset + i]
    row.member = entry or false
    row:SetShown(entry ~= nil)
    row.mine:SetShown(entry ~= nil and entry.mine)
    for _, column in ipairs(COLUMNS) do
      local value = entry and entry[column[1]]
      row[column[1]]:SetText(value and plain(tostring(value)) or "")
    end
    local tint = entry and entry.classFile and type(RAID_CLASS_COLORS) == "table" and RAID_CLASS_COLORS[entry.classFile]
    if type(tint) == "table" and type(tint.r) == "number" then row.class:SetTextColor(tint.r, tint.g, tint.b)
    else row.class:SetTextColor(unpack(COLOR.text)) end
    row.last:SetTextColor(unpack(entry and entry.days == -1 and COLOR.accent or COLOR.muted))
    if m.hover == row then memberTip(row) end
  end
  m.range:SetText(count > MEMBER_ROWS and
    ((m.offset + 1) .. " to " .. math.min(count, m.offset + MEMBER_ROWS) .. " of " .. count) or "")
  m.prev:SetShown(m.offset > 0)
  m.next:SetShown(m.offset + MEMBER_ROWS < count)
end

local function sortMembers(m)
  E.GuildMembers.Sort(COLUMNS[m.column][5], m.down)
end

local function closeMembers(m)
  if not m.open then return end
  if m.hover and type(GameTooltip) == "table" then
    if GameTooltip.ClearLines then GameTooltip:ClearLines() end
    GameTooltip:Hide()
  end
  m.open, m.hover, m.offset = false, false, 0
  E.GuildMembers.Close()
  drawMembers(m) -- with nothing to show, so no name stays in a hidden label
end

local function buildMembers(v, parent, back)
  local m = panel(parent, 8, -40, 588, 342)
  m.headers, m.lines, m.offset, m.open, m.hover = {}, {}, 0, false, false
  -- Who is online first, as the game's own list opens.
  m.column, m.down = #COLUMNS, false
  m.title = caption(m, "", 9, -8, 470, 15, COLOR.gold)
  m.status = caption(m, "", 9, -28, 470, 10, COLOR.muted)
  m.note = caption(m, "", 9, -42, 570, 10, COLOR.gold)
  m.empty = caption(m, "", 9, -66, 570, 12, COLOR.muted)
  m.empty:SetWordWrap(true)
  local function move(by) m.offset = m.offset + by; drawMembers(m) end
  for i, column in ipairs(COLUMNS) do
    m.headers[i] = button(m, column[2], column[3], -57, column[4], function()
      if m.column == i then m.down = not m.down else m.column, m.down = i, column[6] == true end
      m.offset = 0
      sortMembers(m)
      drawMembers(m)
    end)
  end
  for i = 1, MEMBER_ROWS do
    local row = CreateFrame("Frame", nil, m)
    row:SetPoint("TOPLEFT", 0, -83 - (i - 1) * MEMBER_ROW_H)
    row:SetSize(588, MEMBER_ROW_H)
    -- The player's own row.
    row.mine = row:CreateTexture(nil, "BACKGROUND")
    row.mine:SetPoint("TOPLEFT", 4, 0)
    row.mine:SetPoint("BOTTOMRIGHT", -4, 0)
    row.mine:SetColorTexture(0.612, 0.941, 0.227, 0.12)
    row.mine:Hide()
    for _, column in ipairs(COLUMNS) do
      row[column[1]] = caption(row, "", column[3], -3, column[4], 11, COLOR.text)
    end
    row:EnableMouse(true)
    row:SetScript("OnEnter", function(self) m.hover = self; memberTip(self) end)
    row:SetScript("OnLeave", function()
      m.hover = false
      if type(GameTooltip) == "table" then GameTooltip:Hide() end
    end)
    m.lines[i] = row
  end
  button(m, "Back", 501, -8, 78, back)
  m.range = caption(m, "", 9, -319, 300, 10, COLOR.muted)
  m.prev = button(m, "Previous", 419, -313, 78, function() move(-MEMBER_ROWS) end)
  m.next = button(m, "Next", 501, -313, 78, function() move(MEMBER_ROWS) end)
  m:EnableMouseWheel(true)
  m:SetScript("OnMouseWheel", function(_, delta) move(delta > 0 and -3 or 3) end)
  m:Hide()
  v.members = m
end

local function refresh(frame)
  local v = frame.guilds
  local listed = v.mode == "members"
  v.list:SetShown(not listed)
  v.detail:SetShown(not listed)
  v.members:SetShown(listed)
  if listed then
    v.dated = false
    v.realm:SetText("")
    v.hint:SetText("")
    v.mine:LockHighlight()
    v.find:UnlockHighlight()
    if not v.members.open then
      v.members.open, v.members.offset = true, 0
      E.GuildMembers.Open()
      sortMembers(v.members)
    end
    drawMembers(v.members)
    return
  end
  closeMembers(v.members)
  v.character = myCharacter(v.characterKey)
  local realm = v.character and v.character.realm or E.CurrentRealm()
  local own = v.character and v.character.guild
  own = own and own.name and own or nil
  local snapshot, status, hint = directory(realm)
  v.dated = snapshot and generatedAt(snapshot) ~= nil
  local fresh, old = nil, false
  if snapshot then fresh, old = freshness(snapshot) end
  local results, selected, localMatch = {}, nil, nil
  local query = (v.search:GetText() or ""):lower():match("^%s*(.-)%s*$")
  for _, g in ipairs(snapshot and snapshot.guilds or {}) do
    if own and g.name:lower() == own.name:lower() then localMatch = g end
    if g.name:lower():find(query, 1, true) then
      results[#results + 1] = g
      if g.name == v.selected then selected = g end
    end
  end
  table.sort(results, function(a, b) return a.name:lower() < b.name:lower() end)
  if v.mode == "find" and not selected then selected = results[1]; v.selected = selected and selected.name end
  -- The realm line carries the list's age (a day-old warning stands alone); what to do goes on the line below, whole.
  -- The realm line does not wrap, so a long realm name is cut at its width.
  v.realm:SetText(old and fresh or (plain(realm or "") .. (fresh and ((realm and realm ~= "" and " · " or "") .. fresh) or "")))
  v.realm:SetTextColor(unpack(old and COLOR.gold or COLOR.muted))
  v.hint:SetText(hint or old and ARMORY_OLD or "")
  v.status:SetText(status or (#results .. (#results == 1 and " guild" or " guilds") .. (snapshot.capped and " · limited list" or "")))
  v.offset = math.min(v.offset, math.max(0, #results - LIST_SIZE))
  for i, control in ipairs(v.rows) do
    local result = results[v.offset + i]
    control.guildName = result and result.name
    control:SetText(result and plain(result.name) or "")
    control:SetShown(result ~= nil)
    if v.mode == "find" and selected == result then control:LockHighlight() else control:UnlockHighlight() end
  end
  v.prev:SetShown(v.offset > 0)
  v.next:SetShown(v.offset + LIST_SIZE < #results)
  if v.mode == "mine" then v.mine:LockHighlight(); v.find:UnlockHighlight()
  else v.find:LockHighlight(); v.mine:UnlockHighlight() end
  if v.mode == "mine" then detail(v, own, localMatch, snapshot, old)
  else detail(v, nil, selected, snapshot, old) end
end

local function build(frame, parent)
  local v = { rows = {}, offset = 0, progressOffset = 0, mode = "mine", section = "local" }
  frame.guilds = v
  -- While the tab is open, the list's age is redrawn once a minute.
  local elapsed = 0
  parent:SetScript("OnUpdate", function(_, dt)
    if v.members.open then
      if E.GuildMembers.Tick(dt) then sortMembers(v.members); drawMembers(v.members) end
      return
    end
    if not v.dated then return end
    elapsed = elapsed + dt
    if elapsed < 60 then return end
    elapsed = 0
    refresh(frame)
  end)
  v.mine = button(parent, "My Guild", 8, -6, 92, function()
    v.mode, v.section, v.progressOffset = "mine", "local", 0
    refresh(frame)
  end)
  v.find = button(parent, "Find Guilds", 106, -6, 92, function()
    v.mode, v.section, v.progressOffset = "find", "dungeon", 0
    refresh(frame)
  end)
  v.realm = caption(parent, "", 214, -4, 380, 11, COLOR.muted)
  v.hint = caption(parent, "", 214, -19, 380, 10, COLOR.gold)
  local list = panel(parent, 8, -40, 190, 342)
  v.list = list
  caption(list, "Search by guild name", 10, -11, 170, 11, COLOR.gold)
  v.search = CreateFrame("EditBox", nil, list, "InputBoxTemplate")
  v.search:SetPoint("TOPLEFT", 13, -29)
  v.search:SetSize(165, 22)
  v.search:SetMaxLetters(96)
  v.search:SetAutoFocus(false)
  v.search:SetText("")
  v.search:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  v.search:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
  v.search:SetScript("OnTextChanged", function(_, userInput)
    if not userInput then return end
    v.mode, v.section, v.offset, v.progressOffset = "find", "dungeon", 0, 0
    refresh(frame)
  end)
  v.status = caption(list, "", 10, -54, 172, 10, COLOR.muted)
  for i = 1, LIST_SIZE do
    local control = button(list, "", 9, -73 - (i - 1) * 25, 172, function(self)
      v.mode, v.selected, v.section, v.progressOffset = "find", self.guildName, "dungeon", 0
      refresh(frame)
    end)
    v.rows[i] = control
  end
  v.prev = button(list, "Previous", 9, -313, 78, function() v.offset = math.max(0, v.offset - LIST_SIZE); refresh(frame) end)
  v.next = button(list, "Next", 103, -313, 78, function() v.offset = v.offset + LIST_SIZE; refresh(frame) end)

  local d = panel(parent, 208, -40, 388, 342)
  v.detail = d
  d.name = caption(d, "", 9, -10, 370, 18, COLOR.gold)
  d.context = caption(d, "", 9, -34, 265, 11, COLOR.muted)
  d.memberList = button(d, "Member list", 283, -29, 96, function()
    v.mode = "members"
    refresh(frame)
  end)
  d.members, d.gear, d.dungeons = metric(d, 9, "Guild members"), metric(d, 134, "Reported avg. iLvl"), metric(d, 259, "Dungeons cleared")
  d.sections = {}
  for i, item in ipairs({ { "local", "Local activity" }, { "dungeon", "Dungeons" }, { "raid", "Raids" }, { "roster", "Roster" } }) do
    local key = item[1]
    d.sections[key] = button(d, item[2], 9 + (i - 1) * 94, -124, 90, function()
      v.section, v.progressOffset = key, 0
      refresh(frame)
    end)
  end
  d.localTab = d.sections["local"]
  d.empty = caption(d, "", 9, -159, 366, 11, COLOR.muted)
  d.rows = {}
  for i = 1, PROGRESS_SIZE do
    local y = -158 - (i - 1) * 17
    local value = caption(d, "", 280, y, 97, 10, COLOR.muted)
    value:SetJustifyH("RIGHT")
    d.rows[i] = { name = caption(d, "", 10, y, 265, 11), value = value }
  end
  -- Two lines: Blizzard's label and date over its credit. A one-line caption sits where it always did.
  d.asOf = caption(d, "", 9, -313, 215, 9, COLOR.muted)
  d.asOf:SetHeight(22)
  d.asOf:SetWordWrap(true)
  d.prev = button(d, "Previous", 229, -313, 72, function()
    v.progressOffset = math.max(0, v.progressOffset - PROGRESS_SIZE); refresh(frame)
  end)
  d.next = button(d, "Next", 307, -313, 72, function()
    v.progressOffset = v.progressOffset + PROGRESS_SIZE; refresh(frame)
  end)
  buildMembers(v, parent, function()
    v.mode = "mine"
    refresh(frame)
  end)
  -- Closing the window or leaving the page drops the names; the next time it opens it asks the game again.
  parent:SetScript("OnHide", function() closeMembers(v.members) end)
end

U.Views.guilds = { build = build, refresh = refresh }

function U.OpenGuilds(characterKey)
  if not U.Open("guilds") then return end
  local v = U.frame.guilds
  v.characterKey, v.mode, v.section, v.progressOffset = characterKey, "mine", "local", 0
  refresh(U.frame)
end
