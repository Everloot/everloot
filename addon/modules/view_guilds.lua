local E = Everloot
local U = E.Window
if not U then return end

local COLOR, DASH = U.COLORS, "—"
local LIST_SIZE, PROGRESS_SIZE = 9, 8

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

local function refresh(frame)
  local v = frame.guilds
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
  d.context = caption(d, "", 9, -34, 370, 11, COLOR.muted)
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
end

U.Views.guilds = { build = build, refresh = refresh }

function U.OpenGuilds(characterKey)
  if not U.Open("guilds") then return end
  local v = U.frame.guilds
  v.characterKey, v.mode, v.section, v.progressOffset = characterKey, "mine", "local", 0
  refresh(U.frame)
end
