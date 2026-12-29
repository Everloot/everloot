"""Run with: uv run --with lupa python addon/tests/guild_members_contract.py

The member list on the Guilds page: the guild of the character being played, read from the game while the list is
open. It shows name, rank, level, class and last online, sorts by each both ways, never shows a note, writes nothing
to the saved file and leaves the guild snapshot's limit alone. guild_members.lua reads, view_guilds.lua draws. Every member here is made up.
The player's own row is marked, and last online is in whole days.
"""
import time

from window_world import fresh

API = """
inGuild = true
IsInGuild = function() return inGuild end
GetGuildInfo = function() if inGuild then return 'Mining Club', 'Officer' end end
asked, reads, lastReads = 0, 0, 0
C_GuildInfo = { GuildRoster = function() asked = asked + 1 end }
showOffline = true
GetGuildRosterShowOffline = function() return showOffline end
SortGuildRoster = function() error('the list must not change the order the game keeps') end
SetGuildRosterShowOffline = function() error('the list must not change the setting') end
-- name, rank, rankIndex, level, class, online, class token, last online { years, months, days, hours }
local members = {
  { 'Alphatest-Forever', 'Guild Master', 0, 60, 'Mage', true, 'MAGE' },
  { 'bravotest-Forever', 'Member', 3, 9, 'Warrior', false, 'WARRIOR', { 0, 0, 3, 4 } },
  { 'Charlietest-Nightfall', 'Officer', 1, 24, 'Shaman', false, 'SHAMAN', { 0, 2, 0, 0 } },
  { 'Deltatest-Forever', 'Member', 3, 41, 'Druid', false, 'DRUID' },
  { 'Echotest-Forever', 'Initiate', 4, 10, 'Rogue', false, 'ROGUE', { 0, 0, 0, 0 } },
}
roster = members
GetNumGuildMembers = function() return #roster, 1 end
GetGuildRosterInfo = function(i)
  reads = reads + 1
  local r = roster[i]
  if r then return r[1], r[2], r[3], r[4], r[5], 'SECRETZONE', 'PUBLICNOTE', 'OFFICERNOTE', r[6], 0, r[7] end
end
GetGuildRosterLastOnline = function(i)
  lastReads = lastReads + 1
  local at = roster[i][8]
  if at then return at[1], at[2], at[3], at[4] end
end
tip = {}
GameTooltip = { SetOwner = function() tip = {} end, AddLine = function(_, line) tip[#tip + 1] = line end,
  Show = function() end, Hide = function() tip = {} end }
"""

HELPERS = """
U, G = Everloot.Window, Everloot.GuildMembers
function dump(value, seen)
  if type(value) ~= 'table' then return type(value) .. ':' .. tostring(value) end
  local parts = {}
  for k, v in pairs(value) do parts[#parts + 1] = tostring(k) .. '=' .. dump(v) end
  table.sort(parts)
  return '{' .. table.concat(parts, ',') .. '}'
end
function tick(seconds) now = now + seconds; U.frame.views.guilds.scripts.OnUpdate(nil, seconds) end
function click(button) button.scripts.OnClick(button) end
function page() return U.frame.guilds.members end
function openList()
  assert(U.Open('guilds'), U.failed)
  local v = U.frame.guilds
  if v.mode ~= 'members' then click(v.mine); click(v.detail.memberList) end
  assert(not U.failed, U.failed)
  return page()
end
function leave() U.frame.views.guilds.scripts.OnHide() end
function column(key)
  local out = {}
  for _, row in ipairs(page().lines) do if row.shown then out[#out + 1] = row[key].text end end
  return table.concat(out, '|')
end
function same(got, want, why) assert(got == want, (why or '') .. ' got: ' .. tostring(got) .. ' want: ' .. tostring(want)) end
"""


def world(api: str = "", extra: tuple = ()):
    lua = fresh("nil", API + api, extra=extra)
    lua.execute(HELPERS)
    return lua


# Columns, sorting, blanks, hover, notes and the saved file.
lua = world()
lua.execute("""
assert(U.Open('guilds'), U.failed)
local v = U.frame.guilds
click(v.mine)
assert(v.detail.memberList.shown and v.detail.shown and not v.members.shown)
local before, named = dump(EverlootDB), v.detail.name.text
click(v.detail.memberList)
local m = page()
assert(m.shown and not v.detail.shown and not v.list.shown)
same(asked, 0, 'the list reads what the game holds and never asks for more')
same(m.title.text, 'Mining Club')
same(m.status.text, '5 members  ·  1 online')
same(m.note.text, ''); same(m.empty.text, '')
-- Online first, then the most recent; a time the game did not give is blank and last, never 0 or "today".
same(column('name'), 'Alphatest|Echotest|bravotest|Charlietest-Nightfall|Deltatest')
same(column('last'), 'Online|Under a day|3 days ago|~60 days ago|')
same(column('rank'), 'Guild Master|Initiate|Member|Officer|Member')
same(column('level'), '60|10|9|24|41')
same(column('class'), 'Mage|Rogue|Warrior|Shaman|Druid')
click(m.headers[5])
same(column('name'), 'Charlietest-Nightfall|bravotest|Echotest|Alphatest|Deltatest', 'the other way, blank still last')
click(m.headers[1])
same(column('name'), 'Alphatest|bravotest|Charlietest-Nightfall|Deltatest|Echotest')
click(m.headers[1])
same(column('name'), 'Echotest|Deltatest|Charlietest-Nightfall|bravotest|Alphatest')
-- Rank follows the guild's own order, not the alphabet.
click(m.headers[2])
same(column('rank'), 'Guild Master|Officer|Member|Member|Initiate')
click(m.headers[2])
same(column('rank'), 'Initiate|Member|Member|Officer|Guild Master')
-- Level sorts as a number, highest first.
click(m.headers[3])
same(column('level'), '60|41|24|10|9')
click(m.headers[3])
same(column('level'), '9|10|24|41|60')
click(m.headers[4])
same(column('class'), 'Druid|Mage|Rogue|Shaman|Warrior')
click(m.headers[4])
same(column('class'), 'Warrior|Shaman|Rogue|Mage|Druid')
same(reads, 5, 'sorting reads nothing from the game')
-- The player's own row is marked wherever the sort puts it, and only that one.
local function marked()
  local out = {}
  for _, row in ipairs(m.lines) do if row.shown and row.mine.shown then out[#out + 1] = row.name.text end end
  return table.concat(out, '|')
end
same(marked(), '')
UnitName = function() return 'Charlietest' end
click(m.headers[4]); click(v.mine); click(v.detail.memberList)
same(marked(), '', 'the same name on another realm is somebody else')
UnitName = function() return 'Alphatest' end
click(v.mine); click(v.detail.memberList)
same(marked(), 'Alphatest')
click(m.headers[1]); click(m.headers[1])
same(m.lines[5].name.text, 'Alphatest'); same(marked(), 'Alphatest')
m.lines[5].scripts.OnEnter(m.lines[5])
same(table.concat(tip, '|'), 'Alphatest|This is you|Rank: Guild Master|Level: 60|Class: Mage|Last online: Online')
m.lines[5].scripts.OnLeave(m.lines[5])
click(m.headers[4]); click(m.headers[4])
-- The hover gives every value in full, and leaves out what the game did not say.
m.lines[1].scripts.OnEnter(m.lines[1])
same(table.concat(tip, '|'), 'bravotest|Rank: Member|Level: 9|Class: Warrior|Last online: 3 days ago')
m.lines[1].scripts.OnLeave(m.lines[1])
same(#tip, 0)
m.lines[5].scripts.OnEnter(m.lines[5])
same(table.concat(tip, '|'), 'Deltatest|Rank: Member|Level: 41|Class: Druid')
m.lines[5].scripts.OnLeave(m.lines[5])
-- The notes and the zone come back in the same call: none is kept or drawn.
local kept = dump(G.rows)
for _, word in ipairs({ 'PUBLICNOTE', 'OFFICERNOTE', 'SECRETZONE' }) do
  assert(not kept:find(word, 1, true), word .. ' kept')
  for _, f in ipairs(created) do
    assert(not tostring(rawget(f, 'text')):find(word, 1, true), word .. ' drawn')
  end
end
-- Back to the guild, and closing the page, drop the names.
click(v.mine)
assert(v.detail.shown and v.list.shown and not m.shown and #G.rows == 0 and not G.open)
same(v.detail.name.text, named, 'the guild page as it was')
click(v.detail.memberList)
assert(#G.rows == 5)
leave()
assert(#G.rows == 0 and not G.open)
local held = reads
fire('GUILD_ROSTER_UPDATE', true); tick(5)
same(reads, held, 'a closed list reads nothing'); same(asked, 0)
openList()
same(#G.rows, 5, 'the window opens on the list again')
same(dump(EverlootDB), before, 'the saved file')
assert(not U.failed, U.failed)
""")

# Bursts of events are one read, and nothing is ever asked of the game.
lua = world()
lua.execute("""
local m = openList()
same(reads, 5)
for _ = 1, 50 do fire('GUILD_ROSTER_UPDATE', true) end
same(reads, 5, 'an event alone reads nothing')
tick(0.1); same(reads, 10, 'the first change shows at once')
for _ = 1, 50 do fire('GUILD_ROSTER_UPDATE', false) end
tick(0.1); same(reads, 10); tick(2); same(reads, 15)
tick(30); same(reads, 15, 'nothing new, nothing read')
fire('GUILD_ROSTER_UPDATE', true)
for _ = 1, 20 do click(U.frame.guilds.mine); click(U.frame.guilds.detail.memberList) end
tick(30); same(asked, 0, 'neither an event, an open nor the wait asks the game')
-- Leaving the guild with the list open.
inGuild = false
fire('PLAYER_GUILD_UPDATE', 'player'); tick(3)
same(#G.rows, 0); assert(m.empty.text:find('not in a guild', 1, true), m.empty.text)
assert(not U.failed, U.failed)
""")

# Every empty list says why.
lua = world("inGuild = false")
lua.execute("""
local m = openList()
same(m.empty.text, 'This character is not in a guild. Join one and its members show here.')
same(asked, 0); same(m.status.text, ''); assert(not m.headers[1].shown and not m.lines[1].shown)
""")
lua = world("full = roster; roster = {}")
lua.execute("""
local m = openList()
assert(m.empty.text:find('has not sent the member list yet', 1, true), m.empty.text)
assert(m.empty.text:find('Open your guild in the game', 1, true), m.empty.text)
tick(3); tick(60); same(asked, 0, 'waiting asks nothing')
roster = full
fire('GUILD_ROSTER_UPDATE', false); tick(3)
same(#G.rows, 5); same(m.empty.text, '')
""")
lua = world("GetGuildRosterInfo = nil")
lua.execute("""
local m = openList()
same(m.empty.text, 'This version of the game gives addons no member list.')
assert(not U.failed, U.failed)
""")
lua = world("showOffline = false; roster = { roster[1] }")
lua.execute("""
local m = openList()
assert(m.note.text:find('hiding offline members', 1, true), m.note.text)
same(#G.rows, 1)
""")
# Whole days: hours are not shown, members away the same number of days go by name, and one day is one day.
lua = world("""
roster = {
  { 'Zulutest-Forever', 'Member', 3, 9, 'Mage', false, 'MAGE', { 0, 0, 3, 1 } },
  { 'Alphatest-Forever', 'Member', 3, 9, 'Mage', false, 'MAGE', { 0, 0, 3, 20 } },
  { 'Bravotest-Forever', 'Member', 3, 9, 'Mage', false, 'MAGE', { 0, 0, 0, 23 } },
  { 'Deltatest-Forever', 'Member', 3, 9, 'Mage', false, 'MAGE', { 0, 0, 1, 0 } },
  { 'Echotest-Forever', 'Member', 3, 9, 'Mage', false, 'MAGE', { 1, 2, 5, 0 } },
}
""")
lua.execute("""
openList()
same(column('name'), 'Bravotest|Deltatest|Alphatest|Zulutest|Echotest')
same(column('last'), 'Under a day|1 day ago|3 days ago|3 days ago|~430 days ago')
""")
# A client without the setting or the times, and values an addon may not read.
lua = world("GetGuildRosterShowOffline, GetGuildRosterLastOnline, C_GuildInfo = nil, nil, nil; SECRET['Officer'] = true")
lua.execute("""
local m = openList()
same(#G.rows, 5); same(m.note.text, '')
same(column('last'), 'Online||||')
assert(not column('rank'):find('Officer', 1, true))
assert(not U.failed, U.failed)
""")

# The guild snapshot keeps its own limit: one per guild every six hours, and only on a change.
lua = world(extra=("modules/guild.lua",))
lua.execute("""
local function snapshots() return #(EverlootDB.records.guild_snapshot or {}) end
fire('GUILD_ROSTER_UPDATE', false)
same(snapshots(), 1)
local row = dump(EverlootDB.records.guild_snapshot[1])
for i = 1, 40 do
  openList(); click(page().headers[1 + i % 5])
  roster[2][4] = 9 + i -- someone levels between opens
  fire('GUILD_ROSTER_UPDATE', true); tick(60); leave()
end
same(snapshots(), 1, 'forty opens in forty minutes')
same(dump(EverlootDB.records.guild_snapshot[1]), row)
now = now + 6 * 3600
openList()
same(snapshots(), 1, 'opening the list is not a reason to store')
fire('GUILD_ROSTER_UPDATE', false)
same(snapshots(), 2, 'a changed roster after six hours is stored as before, also with the list open')
now = now + 7 * 3600
for _ = 1, 5 do openList(); fire('GUILD_ROSTER_UPDATE', false); leave() end
same(snapshots(), 2, 'an unchanged one is not')
""")

# The real recorders beside the list: guild.lua (snapshot, raid lineup) and roster.lua (this character's guild). The game
# here answers every roster request with the event an ordinary change fires, at once or later.
RECORDERS = """
math.random = function(low) return low or 0.5 end -- the same made-up install every time, so two saved files compare
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000MADE' end end
raid = { 'Alphatest', 'Bravotest' }
IsInRaid = function() return true end
GetNumGroupMembers = function() return #raid end
GetRaidRosterInfo = function(i) return raid[i] end
GetInstanceInfo = function() return 'Made Up Hall', 'raid' end
answer, owed = 'none', false
C_GuildInfo.GuildRoster = function()
  asked = asked + 1
  if answer == 'fails' then error('made-up failure') end
  if answer == 'at once' then fire('GUILD_ROSTER_UPDATE', false) elseif answer == 'later' then owed = true end
end
function answerNow() if owed then owed = false; fire('GUILD_ROSTER_UPDATE', true); fire('GUILD_ROSTER_UPDATE', false) end end
"""
READY = """
fire('PLAYER_ENTERING_WORLD'); fire('GUILD_ROSTER_UPDATE', false)
function rows(kind) return #(EverlootDB.records[kind] or {}) end
function mine() return EverlootDB.roster[Everloot.Roster.Current()].guild end
same(rows('guild_snapshot'), 1); same(rows('attendance'), 1); same(mine().seen, now, 'the character playing has a saved row')
-- Seven hours on, everybody is due: a changed roster, a new raid lineup and a newer time on the character's guild.
now = now + 7 * 3600
roster[#roster + 1] = { 'Foxtest-Forever', 'Member', 3, 12, 'Priest', true, 'PRIEST' }
raid[#raid + 1] = 'Foxtest'
"""


def recorders(answer: str):
    lua = world(RECORDERS, extra=("modules/guild.lua",))
    lua.execute(READY)
    lua.execute(f"answer = '{answer}'")
    return lua


# Opening the list writes nothing to the saved file, whether the game would answer at once, while it is open or after.
for answer, closed in (("at once", False), ("later", False), ("later", True)):
    lua = recorders(answer)
    lua.execute(f"closed = {str(closed).lower()}")
    lua.execute("""
local before = dump(EverlootDB)
openList()
now = now + 5
if not closed then answerNow() end
tick(1); same(#G.rows, #roster)
for i = 1, 5 do click(page().headers[i]) end
leave()
now = now + 5; answerNow()
same(dump(EverlootDB), before, 'the saved file after opening the list')
""")

# An ordinary roster change is saved exactly as it is without the list: while a request would be unanswered, after one
# that fails, and after the list is closed.
CHANGE = "now = now + 10; fire('GUILD_ROSTER_UPDATE', false)"


def ordinary_change(answer: str, visit: str):
    lua = recorders(answer)
    lua.execute(visit)
    lua.execute(CHANGE)
    lua.execute("same(rows('guild_snapshot'), 2, 'snapshot'); same(rows('attendance'), 2, 'lineup')")
    lua.execute("same(mine().seen, now, 'the guild on the character')")
    return lua.eval("dump(EverlootDB)")


without = ordinary_change("none", "")
assert ordinary_change("none", "openList()") == without, "a change while the list waits for an answer"
assert ordinary_change("fails", "openList()") == without, "a change after a request that fails"
assert ordinary_change("none", "openList(); leave()") == without, "a change after the list is closed"

# Leaving the list, by any way out, leaves no name behind: not in a hidden label, the reader or the tooltip.
for way in ("Back", "another list", "another page", "the window closes"):
    lua = world("""
GameTooltip.lines = {}
GameTooltip.SetOwner = function(self) self.lines = {} end
GameTooltip.AddLine = function(self, line) self.lines[#self.lines + 1] = line end
GameTooltip.ClearLines = function(self) self.lines = {} end
GameTooltip.Hide = function(self) self.hidden = true end
""")
    lua.execute(f"way = '{way}'")
    lua.execute("""
local function clean(m)
  for _, key in ipairs({ 'title', 'status', 'note', 'empty', 'range' }) do
    local text = m[key].text or ''
    assert(text == '' or text == 'Guild members', key .. ': ' .. text)
  end
  for i, row in ipairs(m.lines) do
    for _, key in ipairs({ 'name', 'rank', 'level', 'class', 'last' }) do same(row[key].text, '', 'row ' .. i .. ' ' .. key) end
    assert(not row.member and not row.shown and not row.mine.shown, 'row ' .. i)
  end
  same(#G.rows, 0); same(G.guild, false); same(G.online, 0); same(G.total, 0); same(G.message, false)
  same(#GameTooltip.lines, 0, 'the tooltip'); assert(GameTooltip.hidden)
end
showOffline = false
local m = openList()
same(m.title.text, 'Mining Club'); same(m.lines[1].name.text, 'Alphatest')
m.lines[2].scripts.OnEnter(m.lines[2]); GameTooltip.hidden = false
assert(#GameTooltip.lines > 0)
local v = U.frame.guilds
if way == 'Back' then
  for _, made in ipairs(created) do if made.text == 'Back' and made.parent == m then click(made) end end
elseif way == 'another list' then click(v.find)
elseif way == 'another page' then assert(U.Open('home')); if m.open then leave() end
else leave() end
assert(not U.failed, U.failed)
clean(m)
m = openList()
same(m.title.text, 'Mining Club', 'and it opens again'); same(m.lines[1].name.text, 'Alphatest')
""")

# A thousand members: one pass over the roster, a fixed number of frames, and no game call to sort or scroll.
lua = world("""
roster = {}
for i = 1, 1000 do
  roster[i] = { 'Made' .. i .. 'up-Forever', 'Rank ' .. i % 10, i % 10, 1 + i % 60, 'Mage', i % 7 == 0, 'MAGE', { 0, 0, i % 30, i % 24 } }
end
""")
lua.execute("assert(U.Open('guilds'), U.failed); click(U.frame.guilds.mine); frames = #created")
started = time.perf_counter()
lua.execute("""
click(U.frame.guilds.detail.memberList)
local m = page()
same(#G.rows, 1000); same(reads, 1000); same(#created, frames + 1, 'opening makes the one listener')
same(m.range.text, '1 to 12 of 1000'); assert(not m.prev.shown and m.next.shown)
local calls = reads + lastReads
for i = 1, 5 do click(m.headers[i]); click(m.headers[i]) end
click(m.headers[1])
click(m.next); same(m.range.text, '13 to 24 of 1000'); assert(m.prev.shown)
m.scripts.OnMouseWheel(m, -1); same(m.range.text, '16 to 27 of 1000')
m.scripts.OnMouseWheel(m, 1); click(m.prev); same(m.range.text, '1 to 12 of 1000')
for _ = 1, 400 do m.scripts.OnMouseWheel(m, -1) end
same(m.range.text, '989 to 1000 of 1000'); assert(not m.next.shown)
same(reads + lastReads, calls)
leave(); openList(); same(#created, frames + 1, 'and only once')
assert(not U.failed, U.failed)
""")
took = time.perf_counter() - started
# A generous limit for a slow test machine; the counts above are the real check.
assert took < 5, f"opening, sorting and scrolling 1,000 members took {took:.1f} s"

print("Guild members contract: PASS")
