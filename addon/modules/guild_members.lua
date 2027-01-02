-- Everloot guild members: the roster of the guild of the character being played, for the Guilds page's member list.
-- It reads only while that list is open and drops the names when it closes: nothing here writes to EverlootDB, and
-- nothing is uploaded or shared. The game's roster order and its "show offline" setting are never changed, because
-- the guild snapshot (guild.lua) reads the same roster. The window's pages register no events, so the listener is here.
-- It never asks the game for the roster: the answer would be the same event an ordinary change fires, and guild.lua and
-- roster.lua save on that event. It shows what the game already holds, and reads again when the game says it changed.

local E = Everloot

local READ_SECONDS = 2 -- a burst of roster events is one read
local NO_GUILD = "This character is not in a guild. Join one and its members show here."
local NO_ROSTER = "This version of the game gives addons no member list."
local WAITING = "The game has not sent the member list yet. Open your guild in the game, and it shows here."

-- rows: the members read; message: why there are none; hidden: the game's own setting leaves offline members out.
local G = { rows = {}, online = 0, total = 0, hidden = false, message = false, guild = false,
  open = false, dirty = false, since = 0 }
E.GuildMembers = G
local events

local function ask(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b), E.Readable(c), E.Readable(d) end
end

local function words(value)
  value = E.Readable(value)
  return type(value) == "string" and value ~= "" and value or nil
end

local function number(value)
  value = E.Readable(value)
  return type(value) == "number" and value or nil
end

local function squash(value) return (value:gsub("[%s%-']", ""):lower()) end

-- "Name-Realm" without the realm when it is this character's own; a member from another realm keeps it.
local function memberName(full, realm)
  local name, suffix = full:match("^(.+)%-([^%-]+)$")
  return name and realm and squash(suffix) == realm and name or full
end

-- What the game says about a member who is offline, in whole days: the words, and the days the column sorts by. The
-- game counts long absences in years and months, so those days are close, not exact ("~"). Nothing when it says nothing:
-- a missing time is not "today".
local function lastOnline(index)
  local years, months, days, hours = ask(GetGuildRosterLastOnline, index)
  years, months, days, hours = number(years), number(months), number(days), number(hours)
  if not (years or months or days or hours) then return nil, nil end
  local y, m = years or 0, months or 0
  local total = y * 365 + m * 30 + (days or 0)
  if total == 0 then return "Under a day", 0 end
  return ((y > 0 or m > 0) and "~" or "") .. total .. (total == 1 and " day ago" or " days ago"), total
end

local function read()
  G.rows, G.online, G.total, G.hidden, G.message, G.guild = {}, 0, 0, false, false, false
  G.dirty, G.since = false, 0
  local guild = words((ask(GetGuildInfo, "player")))
  local member = ask(IsInGuild)
  if member == false or (member == nil and not guild) then G.message = NO_GUILD; return end
  G.guild = guild or false
  if type(GetNumGuildMembers) ~= "function" or type(GetGuildRosterInfo) ~= "function" then G.message = NO_ROSTER; return end
  G.total = number((ask(GetNumGuildMembers))) or 0
  local realm = E.LiveRealm()
  realm = realm and squash(realm)
  local me = words((ask(UnitName, "player")))
  for i = 1, G.total do
    -- The game returns the public and officer notes in the same call; they are dropped here, unread.
    local ok, name, rank, rankIndex, level, class, _, _, _, online, _, classFile = pcall(GetGuildRosterInfo, i)
    name = ok and words(name)
    if name then
      name = memberName(name, realm)
      class = words(class) or words(classFile)
      local entry = { index = i, name = name, sortName = name:lower(), rank = words(rank), rankIndex = number(rankIndex),
        level = number(level), class = class, sortClass = class and class:lower(), classFile = words(classFile),
        mine = name == me }
      if E.Readable(online) then
        entry.last, entry.days, G.online = "Online", -1, G.online + 1
      else
        entry.last, entry.days = lastOnline(i)
      end
      G.rows[#G.rows + 1] = entry
    end
  end
  if #G.rows == 0 then G.message = WAITING; return end
  -- The setting is only worth a line when it did leave the offline members out.
  G.hidden = ask(GetGuildRosterShowOffline) == false and G.online == #G.rows
end

--- Sorts by one field of a row: sortName, rankIndex, level, sortClass or days. Ties go by name.
function G.Sort(field, down)
  table.sort(G.rows, function(a, b)
    local x, y = a[field], b[field]
    if x ~= y then
      -- What the game did not say comes last in both directions.
      if x == nil or y == nil then return y == nil end
      if down then return x > y end
      return x < y
    end
    if a.sortName ~= b.sortName then return a.sortName < b.sortName end
    return a.index < b.index
  end)
end

local function onEvent()
  if G.open then G.dirty = true end
end

--- Reads what the game already holds; Tick reads again after a roster event.
function G.Open()
  G.open = true
  if not events then
    events = CreateFrame("Frame")
    events:SetScript("OnEvent", onEvent)
  end
  pcall(events.RegisterEvent, events, "GUILD_ROSTER_UPDATE")
  pcall(events.RegisterEvent, events, "PLAYER_GUILD_UPDATE")
  read()
  G.since = READ_SECONDS -- the first change shows at once
end

--- Stops listening and forgets the members and the guild.
function G.Close()
  G.open, G.dirty, G.rows, G.online, G.total = false, false, {}, 0, 0
  G.hidden, G.message, G.guild = false, false, false
  if events then events:UnregisterAllEvents() end
end

--- Called while the list shows. True when the members were read again.
function G.Tick(dt)
  G.since = G.since + (dt or 0)
  if G.since < READ_SECONDS or not G.dirty then return false end
  read()
  return true
end
