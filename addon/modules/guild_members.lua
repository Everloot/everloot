-- Everloot guild members: the roster of the guild of the character being played, for the Guilds page's member list.
-- It reads only while that list is open and drops the names when it closes: nothing here writes to EverlootDB, and
-- nothing is uploaded or shared. The game's roster order and its "show offline" setting are never changed, because
-- the guild snapshot (guild.lua) reads the same roster. The window's pages register no events, so the listener is here.

local E = Everloot

local ASK_SECONDS = 10 -- the game answers a roster request at most about this often
local READ_SECONDS = 2 -- a burst of roster events is one read
local ANSWER_SECONDS = 60 -- how long an answer to this list's own request is waited for
local NO_GUILD = "This character is not in a guild. Join one and its members show here."
local NO_ROSTER = "This version of the game gives addons no member list."
local WAITING = "The game has not sent the member list yet. It shows here by itself once it does."

-- rows: the members read; message: why there are none; hidden: the game's own setting leaves offline members out.
local G = { rows = {}, online = 0, total = 0, hidden = false, message = false, guild = false,
  open = false, dirty = false, since = 0, askedAt = false, quietUntil = false }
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

local function request()
  local now = time()
  if G.askedAt and now - G.askedAt < ASK_SECONDS then return end
  if not (C_GuildInfo and type(C_GuildInfo.GuildRoster) == "function") then return end
  G.askedAt, G.quietUntil = now, now + ANSWER_SECONDS
  pcall(C_GuildInfo.GuildRoster)
end

--- Whether a roster update belongs to this list's own request, also when the answer comes after the list closed. The
--- recorder (guild.lua) asks once per update and stores nothing for these, so opening the list saves nothing. The first
--- update that is the answer (the game says true only for newer data it has not sent) ends the wait after its burst.
function G.Answers(again)
  local now = time()
  local left = G.quietUntil and G.quietUntil - now
  if not left or left < 0 or left > ANSWER_SECONDS then G.quietUntil = false; return false end
  if again ~= true then G.quietUntil = math.min(G.quietUntil, now + READ_SECONDS) end
  return true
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

local function onEvent(_, _, again)
  if not G.open then return end
  G.dirty = true
  -- The game says true when it has newer data to ask for (its own guild window asks again then too).
  if again == true then request() end
end

--- Reads what the game already holds and asks it for a fresh list; Tick reads the answer.
function G.Open()
  G.open = true
  if not events then
    events = CreateFrame("Frame")
    events:SetScript("OnEvent", onEvent)
  end
  pcall(events.RegisterEvent, events, "GUILD_ROSTER_UPDATE")
  pcall(events.RegisterEvent, events, "PLAYER_GUILD_UPDATE")
  read()
  if G.message ~= NO_GUILD then request() end
  G.since = READ_SECONDS -- the first answer shows at once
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
  if G.since < READ_SECONDS then return false end
  if G.dirty then read(); return true end
  if G.message == WAITING then
    G.since = 0
    request()
  end
  return false
end
