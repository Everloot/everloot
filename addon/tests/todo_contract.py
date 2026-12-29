"""Run with: uv run --with lupa python addon/tests/todo_contract.py

The to-do list's saved part (modules/todo.lua): kept per character, ticked by a kill or quest that came after, never
ticked again by the one the player unticked, bounded, safe with a damaged file, and outside everything an upload
reads. The real boss_kills.lua records the kills here. Names and ids are made up.
"""
import re

from window_world import fresh, root

API = """
guid, questIds = 'Player-1-0000AAAA', {}
UnitGUID = function() return guid end
clock = 1000000
time = function() return clock end
date = function(format, at)
  at = at or clock
  return string.format('2026-10-30T%02d:%02d:%02dZ', math.floor(at / 3600) % 24, math.floor(at / 60) % 60, at % 60)
end
C_QuestLog = { GetAllCompletedQuestIDs = function() return questIds end }
IsInInstance = function() return true, 'party' end
mapId = 36
GetInstanceInfo = function() return 'Test Hall', 'party', 1, 'Normal', 5, 0, false, mapId end
"""

HELPERS = """
T = Everloot.Todo
function kill(id, after, map) clock = clock + (after or 60); mapId = map or 36; fire('ENCOUNTER_END', id, 'Boss', 1, 5, 1) end
function row(id, key) for _, e in ipairs(T.List(key)) do if e.id == id then return e end end end
function dump(value)
  if type(value) ~= 'table' then return type(value) .. ':' .. tostring(value) end
  local parts = {}
  for k, v in pairs(value) do parts[#parts + 1] = tostring(k) .. '=' .. dump(v) end
  table.sort(parts)
  return '{' .. table.concat(parts, ',') .. '}'
end
function others()
  local copy = {}
  for k, v in pairs(EverlootDB) do if k ~= 'todo' then copy[k] = v end end
  return dump(copy)
end
-- The saved file as the game writes it: every key in brackets, strings quoted.
function saved(value)
  if type(value) == 'string' then return (string.format('%q', value):gsub('\\\\\\n', '\\\\n')) end
  if type(value) ~= 'table' then return tostring(value) end
  local parts = {}
  for k, v in pairs(value) do
    parts[#parts + 1] = '[' .. (type(k) == 'string' and string.format('%q', k) or tostring(k)) .. '] = ' .. saved(v) .. ',\\n'
  end
  return '{\\n' .. table.concat(parts) .. '}'
end
"""
FILES = ("modules/completion.lua", "modules/instance_data.lua", "modules/boss_kills.lua", "modules/todo.lua")


def world(saved="nil", api=""):
    lua = fresh(saved, API + api, window=False, extra=FILES)
    lua.execute(HELPERS)
    return lua


def reload(lua, api=""):
    """The same saved file, written and read back as the game does at /reload."""
    return world(lua.eval("saved(EverlootDB)"), api)


# The window's files need the window; this contract loads the list without it.
import window_world  # noqa: E402

window_world.AFTER = []

# --- Entries: three kinds, a steady order, by-hand ticks, removal, and copies rather than the saved rows.
lua = world()
lua.execute("""
assert(#T.List() == 0 and EverlootDB.todo == nil, 'looking at an empty list saves nothing')
a = assert(T.Add({ kind = 'text', text = '  Buy arrows\\n' }))
b = assert(T.Add({ kind = 'boss', encounterId = 901, instanceMapId = 36, name = 'Test Boss' }))
c = assert(T.Add({ kind = 'quest', questId = 77, name = 'Test Quest' }))
local list = T.List()
assert(#list == 3 and list[1].id == a and list[2].id == b and list[3].id == c)
assert(list[1].text == 'Buy arrows' and list[2].name == 'Test Boss' and list[2].encounterId == 901 and list[3].questId == 77)
assert(not list[1].done and not list[2].done and not list[3].done)
list[1].text, list[1].done = 'changed', true
assert(row(a).text == 'Buy arrows' and not row(a).done, 'a row is a copy')
assert(T.Tick(a) and row(a).done and not row(a).auto and not T.Tick(a))
assert(T.Untick(a) and not row(a).done and not T.Untick(a))
assert(T.Remove(c) and not T.Remove(c) and #T.List() == 2)
local d = T.Add({ kind = 'text', text = 'Next' })
assert(d > c, 'an id is never used again')
assert(not T.Tick(999) and not T.Untick(999) and not T.Remove(999) and not T.Remove(nil))
for _, bad in ipairs({ {}, { kind = 'raid' }, { kind = 'text' }, { kind = 'text', text = ' \\t ' }, { kind = 'boss' },
  { kind = 'boss', encounterId = 1.5 }, { kind = 'boss', encounterId = 5, instanceMapId = 'x' }, { kind = 'quest', questId = -1 },
  { kind = 'quest', questId = 1 / 0 } }) do
  local id, why = T.Add(bad)
  assert(id == nil and why == 'invalid')
end
assert(select(2, T.Add(nil)) == 'invalid' and #T.List() == 3)
""")

# --- AC-1: the list survives a reload; the same name on another realm (another player id) has its own.
lua.execute("T.Tick(a); before = dump(T.List())")
before = lua.eval("before")
lua = reload(lua)
assert lua.eval("dump(T.List())") == before
lua.execute("""
mine = Everloot.CharacterKey()
guid = 'Player-2-0000AAAA'
GetRealmName = function() return 'Second Realm' end
assert(UnitName('player') == 'Samplechar' and Everloot.CharacterKey() ~= mine)
assert(#T.List() == 0)
other = T.Add({ kind = 'text', text = 'Second realm only' })
assert(#T.List() == 1 and #T.List(mine) == 3)
guid = 'Player-1-0000AAAA'
assert(#T.List() == 3)
-- A character the game does not identify has no list, and says why.
guid = nil
local id, why = T.Add({ kind = 'text', text = 'x' })
assert(id == nil and why == 'no player id' and #T.List() == 0 and not T.Tick(1) and not T.Untick(1) and not T.Remove(1))
""")

# --- AC-2 and AC-3, bosses: only a matching kill after the entry was added, and never the unticked kill again.
lua = world()
lua.execute("""
kill(901); kill(901)
id = T.Add({ kind = 'boss', encounterId = 901, instanceMapId = 36 })
anywhere = T.Add({ kind = 'boss', encounterId = 901 })
assert(not row(id).done, 'kills from before do not count')
kill(902); fire('ENCOUNTER_END', 901, 'Boss', 1, 5, 0)
assert(not row(id).done, 'another boss or a wipe does not count')
kill(901, 60, 99)
assert(not row(id).done and row(anywhere).done, 'the same boss on another map is another boss, unless no map was given')
kill(901, 0)
assert(EverlootDB.todo[Everloot.CharacterKey()].entries[id].done, 'saved at the kill, before anything looks at the list')
assert(row(id).done and row(id).auto)
T.Untick(id)
assert(not row(id).done and not row(id).done, 'the same kill does not tick it again')
fire('ENCOUNTER_END', 902, 'Boss', 1, 5, 1)
assert(not row(id).done)
""")
lua = reload(lua, "clock = 1000500")
lua.execute("""
id = 1
assert(not row(id).done, 'nor after a reload')
kill(901, 0); assert(row(id).done, 'a later kill in the same second does')
-- Ticked by hand, then killed, then unticked: that kill is over too.
T.Untick(id); T.Tick(id); kill(901); T.Untick(id)
assert(not row(id).done)
-- Kill rows deleted (completion off, then on): the count starts again, and the next kill still ticks it.
SlashCmdList.EVERLOOT('completion off'); SlashCmdList.EVERLOOT('completion on')
assert(not row(id).done)
kill(901); assert(row(id).done)
-- A kill by another character is not this one's.
fresh = T.Add({ kind = 'boss', encounterId = 903 })
guid = 'Player-1-0000BBBB'; kill(903)
guid = 'Player-1-0000AAAA'; assert(not row(fresh).done)
-- A clock set back does not hide a new kill or bring back an old one.
clock = clock - 40000
late = T.Add({ kind = 'boss', encounterId = 901, instanceMapId = 36 })
assert(not row(late).done); kill(901); assert(row(late).done)
""")

# --- AC-2 and AC-3, quests: only the game's own completed list for the character being played.
lua = world()
lua.execute("""
id = T.Add({ kind = 'quest', questId = 77 })
questIds = { 5, 78 }; assert(not row(id).done)
questIds = { 5, 77 }
fire('QUEST_TURNED_IN', 77); drain()
assert(EverlootDB.todo[Everloot.CharacterKey()].entries[id].done and row(id).auto)
assert(T.Untick(id) and not row(id).done, 'the same quest does not tick it again')
fire('QUEST_TURNED_IN', 5); drain(); assert(not row(id).done)
assert(T.Tick(id) and T.Untick(id) and not row(id).done, 'by hand from then on')
-- Unticked while the quest was not finished: the game may still finish it.
early = T.Add({ kind = 'quest', questId = 90 })
T.Tick(early); T.Untick(early); assert(not row(early).done)
questIds = { 5, 77, 90 }; assert(row(early).done)
-- Ticked by hand after the game finished it: unticking holds as well.
hand = T.Add({ kind = 'quest', questId = 91 })
T.Tick(hand); questIds = { 5, 77, 90, 91 }; T.Untick(hand); assert(not row(hand).done)
-- The game cannot be asked: nothing ticks, nothing fails, and an untick is kept.
blind = T.Add({ kind = 'quest', questId = 92 })
for _, broken in ipairs({ function() error('no') end, function() return nil end, function() return 'x' end, false }) do
  C_QuestLog.GetAllCompletedQuestIDs = broken or nil
  assert(not row(blind).done)
end
T.Tick(blind); T.Untick(blind)
C_QuestLog = { GetAllCompletedQuestIDs = function() return { 92 } end }
assert(not row(blind).done)
-- Another character's list is shown as saved; this character's quests say nothing about it.
mine = Everloot.CharacterKey()
theirs = T.Add({ kind = 'quest', questId = 93 })
guid = 'Player-1-0000BBBB'
C_QuestLog = { GetAllCompletedQuestIDs = function() return { 93 } end }
assert(not row(theirs, mine).done)
assert(not dump(EverlootDB):find('=number:78'), 'the completed list itself is not saved')
""")
assert "completed" not in lua.eval("dump(EverlootDB.todo)")

# Unticked while the game could not be asked: its next answer settles whether the entry waits for the quest or stays by
# hand, also after a reload, and a quest turned in since then ticks it.
BLIND = "C_QuestLog = { GetAllCompletedQuestIDs = function() error('no') end }"
for again in (False, True):
    lua = world()
    lua.execute("""
wait = T.Add({ kind = 'quest', questId = 70 })
hold = T.Add({ kind = 'quest', questId = 71 })
since = T.Add({ kind = 'quest', questId = 72 })
C_QuestLog.GetAllCompletedQuestIDs = function() error('no') end
for _, id in ipairs({ wait, hold, since }) do assert(T.Tick(id) and T.Untick(id) and not row(id).done) end
""")
    if again:
        ids = lua.eval("wait .. ',' .. hold .. ',' .. since")
        lua = reload(lua, BLIND)
        lua.execute(f"wait, hold, since = {ids}")
    lua.execute("""
fire('QUEST_TURNED_IN', 72); drain()
assert(not row(since).done, 'the game still does not answer')
C_QuestLog.GetAllCompletedQuestIDs = function() return questIds end
questIds = { 5, 71, 72 }
assert(not row(wait).done and not row(hold).done)
assert(row(since).done and row(since).auto, 'turned in after the untick')
questIds = { 5, 70, 71, 72 }
fire('QUEST_TURNED_IN', 70); drain()
local saved = EverlootDB.todo[Everloot.CharacterKey()].entries
assert(saved[wait].done and saved[wait].auto, 'finished after the untick, so it ticks itself')
assert(not row(hold).done and T.Tick(hold) and T.Untick(hold) and not row(hold).done, 'completed when unticked: by hand')
-- Asked and answered: an untick of a quest that is still open waits for it, and the hold of a completed one lasts.
questIds = { 5, 71 }
assert(T.Untick(wait) and not row(wait).done and not row(hold).done)
""")
    lua = reload(lua, "questIds = { 5, 71 }")
    lua.execute("for _, e in ipairs(T.List()) do if e.questId == 71 then assert(not e.done) end end")

# --- AC-4: kill tracking off, and turned on without a reload yet.
OFF = "{ installId = 'aaaa-bbbb-cccc-dddd', version = '0.3.47', records = {}, toggles = { completion = false } }"
lua = world(OFF)
lua.execute("""
assert(T.BossTicks() == false)
id = T.Add({ kind = 'boss', encounterId = 901 })
kill(901); assert(not row(id).done and EverlootDB.records.boss_kill_owned == nil)
assert(T.Tick(id) and row(id).done and T.Untick(id) and not row(id).done)
SlashCmdList.EVERLOOT('completion on')
assert(T.BossTicks() == false, 'kills are recorded only after the reload')
""")
lua = reload(lua)
lua.execute("""
assert(T.BossTicks() == true and not row(1).done)
kill(901); assert(row(1).done)
SlashCmdList.EVERLOOT('completion off')
assert(T.BossTicks() == false and row(1).done)
""")
# With no kill recorder, no quest list and no timer at all, the list still works by hand.
lua = fresh("nil", API + "C_QuestLog, C_Timer = nil, nil", window=False, extra=("modules/todo.lua",))
lua.execute(HELPERS)
lua.execute("""
local b, q = T.Add({ kind = 'boss', encounterId = 1 }), T.Add({ kind = 'quest', questId = 1 })
fire('ENCOUNTER_END', 1, 'Boss', 1, 5, 1); fire('QUEST_TURNED_IN', 1)
assert(not row(b).done and not row(q).done and T.Tick(b) and T.Tick(q))
""")

# --- AC-5 and AC-8: nothing but EverlootDB.todo changes, and none of it is under a name the upload reader takes.
lua = world()
lua.execute("""
kill(901)
before = others()
b = T.Add({ kind = 'boss', encounterId = 901, name = 'MARKBOSS' })
q = T.Add({ kind = 'quest', questId = 77, name = 'MARKQUEST' })
t = T.Add({ kind = 'text', text = 'MARKTEXT ["records"] = { ["loot"] = {} } EverlootDB = {' })
questIds = { 77 }; T.List(); T.Tick(t); T.Untick(t); T.Untick(q); T.Remove(b)
assert(others() == before, 'only the list changed')
assert(not others():find('MARK') and dump(EverlootDB.todo):find('MARKTEXT'))
""")
source = (root / "modules" / "todo.lua").read_text(encoding="utf-8")
for call in ("E:Store", "SendAddonMessage", "SendChatMessage", "print("):
    assert call not in source, f"todo.lua must not use {call}"
assert not re.search(r"records\b[^\n]*[^=~<>]=[^=]", re.sub(r"local records = EverlootDB\.records|local rows = [^\n]+|--[^\n]*", "", source)), "todo.lua must not write to the records"
reader = (root.parent / "web" / "src" / "lib" / "sv-parse.ts").read_text(encoding="utf-8")
body = reader[reader.index("export function parseEverlootLua"):]
taken = set(re.findall(r'\bget\("(\w+)"\)', body))
assert taken == {"version", "installId", "records", "clientBuild", "roster"}, f"the upload reader takes {taken}; check the to-do list again"

# --- AC-6: forgetting a character deletes its list and leaves the others.
lua = world()
lua.execute("""
T.Add({ kind = 'text', text = 'Mine' }); mine = Everloot.CharacterKey()
guid = 'Player-1-0000BBBB'; T.Add({ kind = 'text', text = 'Other' }); other = Everloot.CharacterKey()
Everloot.Roster.Forget(mine)
assert(EverlootDB.todo[mine] == nil and #T.List(mine) == 0 and #T.List(other) == 1)
EverlootDB.todo = 'damaged'; Everloot.Roster.Forget(other); assert(EverlootDB.todo == 'damaged')
EverlootDB.todo = nil; Everloot.Roster.Forget(other); assert(EverlootDB.todo == nil)
""")

# --- AC-7: limits on entries and text, and whole letters at the cut.
lua = world()
lua.execute("""
long = T.Add({ kind = 'text', text = string.rep('a', 5000) }); assert(#row(long).text == T.MAX_TEXT)
wide = T.Add({ kind = 'text', text = string.rep('\\195\\177', 5000) })
assert(row(wide).text == string.rep('\\195\\177', T.MAX_TEXT))
odd = T.Add({ kind = 'text', text = 'one\\ntwo\\0three' .. string.rep('\\128', 50) })
assert(row(odd).text:find('^one two'))
named = T.Add({ kind = 'boss', encounterId = 1, name = string.rep('b', 5000) }); assert(#row(named).name == T.MAX_TEXT)
for _ = 5, T.MAX_ENTRIES do assert(T.Add({ kind = 'text', text = 'x' })) end
local id, why = T.Add({ kind = 'text', text = 'x' })
assert(id == nil and why == 'full' and #T.List() == T.MAX_ENTRIES)
T.Remove(long); assert(T.Add({ kind = 'text', text = 'x' }))
-- The limit is per character.
guid = 'Player-1-0000BBBB'; assert(T.Add({ kind = 'text', text = 'x' }))
""")

# --- AC-7: a damaged table, list or entry costs only itself, and reading never rewrites the file.
for damage in ("nil", "'text'", "5", "false", "{ [key] = 7 }", "{ [key] = {} }", "{ [key] = { entries = 'x', next = -3 } }",
               "{ [key] = { entries = { 1, 'x', false, { kind = 'boss' }, { kind = {} } }, next = 0 / 0 } }"):
    lua = world()
    lua.execute(f"key = Everloot.CharacterKey(); EverlootDB.todo = {damage}; shape, rest = dump(EverlootDB.todo), others()")
    lua.execute("""
    assert(#T.List() == 0 and dump(EverlootDB.todo) == shape and others() == rest)
    fire('ENCOUNTER_END', 1, 'Boss', 1, 5, 0); fire('QUEST_TURNED_IN', 1); drain()
    assert(not T.Tick(1) and not T.Untick(1) and not T.Remove(1) and dump(EverlootDB.todo) == shape)
    rest = others() -- other modules keep their own data at those events
    local id = assert(T.Add({ kind = 'text', text = 'After' }))
    assert(#T.List() == 1 and row(id).text == 'After' and others() == rest)
    """)
lua = world()
lua.execute("""
key = Everloot.CharacterKey()
kill(901)
EverlootDB.todo = { otherkey = { next = 2, entries = { { kind = 'text', text = 'Kept' } } }, [key] = { next = 1, entries = {
  [3] = { kind = 'text', text = 'Good', junk = 1 }, [4] = { kind = 'text', text = 9 }, name = { kind = 'text', text = 'x' },
  [6] = { kind = 'boss', encounterId = 901, kills = 'x', after = '' }, [7] = { kind = 'quest', questId = 77, done = 'yes', name = {} } } } }
local list = T.List()
assert(#list == 3 and list[1].text == 'Good' and list[2].id == 6 and list[3].id == 7)
assert(not list[2].done and not list[3].done, 'lost marks never count an old kill')
kill(901); assert(row(6).done)
assert(T.Add({ kind = 'text', text = 'New' }) == 8 and T.List('otherkey')[1].text == 'Kept')
EverlootDB.records.boss_kill_owned = { 5, { characterKey = key, encounterId = 902, killCount = 'x', lastKillAt = 'zzz' } }
id = T.Add({ kind = 'boss', encounterId = 902 }); assert(not row(id).done)
EverlootDB.records.boss_kill_owned = 'x'; assert(not row(id).done)
""")

# --- The load list: after the module that records kills, and before nothing that needs it.
toc = [line.strip() for line in (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()]
assert toc.index("modules\\todo.lua") > toc.index("modules\\boss_kills.lua")

print("to-do list contract: PASS")
