"""Collection's Raids list, on the shipped table: the three released raids and nothing about any other raid.

The player's own recorded kills show on the right raid, or with what the game reported when no list names the boss.
Raids that are not released stay behind Show unreleased raids, off by default. Raids count toward no total. Without
kill tracking the page says so. Tested in Lua only, not in the game.
"""
import re
from pathlib import Path
from dungeon_rows_helpers import world

root = Path(__file__).parents[1]
lua_source = (root / "modules" / "instance_data.lua").read_text(encoding="utf-8")
hidden = re.findall(r'name = "([^"]+)"', lua_source.split("\n  spoilerRaids = {\n")[1])
assert len(hidden) > 60 and "Molten Core" in hidden and "Ragnaros" in hidden, "the hidden names are read from the shipped table"

SETUP = r"""
me = E.CharacterKey()
E.Roster.Rows = function() return { { key = me, name = 'Mira' }, { key = 'alt', name = 'Velda' } } end
function kill(key, map, boss, day)
  return { characterKey = key, instanceMapId = map, encounterId = boss, lastKillAt = (day or '2026-12-12') .. 'T00:00:00Z' }
end
function put(kind, rows) EverlootDB.records[kind] = rows end
-- The rows from the Raids heading to the World bosses heading.
function raidList(scope)
  open(scope)
  local all, rows = list()
  local out, on = {}, false
  for _, row in ipairs(all) do
    if row.name == 'World bosses' then break end
    if row.name == 'Raids' then on = true end
    if on then out[#out + 1] = row end
  end
  return out, rows, all
end
function text(rows)
  local t = {}
  for _, r in ipairs(rows) do t[#t + 1] = r.name .. ' = ' .. r.detail .. (r.item.tip and (' (' .. r.item.tip .. ')') or '') end
  return table.concat(t, '\n')
end
function openRow(name)
  local wheel = c.rows[1].parent.scripts.OnMouseWheel
  wheel(nil, 1000)
  for _ = 1, 100 do
    for _, r in ipairs(c.rows) do if r.shown and r.name.text == name then r.scripts.OnClick(r); return end end
    wheel(nil, -1)
  end
  error('not in the list: ' .. name)
end
function areaDetail()
  click(c.sections.overview)
  for _, row in ipairs(c.rows) do if row.shown and row.name.text == 'Dungeons & raids' then return row.detail.text end end
end
"""

# --- Spoilers off, the default: exactly the three released raids, and no other raid's name, boss or number ---
lua = world()
lua.execute(SETUP)
lua.execute(r"""
assert(EverlootDB.showUnreleasedRaids == nil, 'nothing is stored until the player chooses')
raids, rows, all = raidList()
local want = { "Raids = Released raids, unconfirmed", "Onyxia's Lair = 40 players · 1 boss", "Found in game files, unconfirmed = ",
  "Onyxia = No kill recorded", "The Barrow Deeps = 10 players · 8 bosses", "Boss names come from players' kills = No kill recorded",
  "Hyjal Summit = 20 players · 13 bosses", "Boss names come from players' kills = No kill recorded",
  "Other raids are hidden (spoilers) = Turn on in Settings, General" }
assert(#raids == #want, text(raids))
for i, line in ipairs(want) do assert(raids[i].name .. ' = ' .. raids[i].detail == line, raids[i].name .. ' = ' .. raids[i].detail) end
assert(not text({ raids[#raids] }):find('%d'), 'the hidden line gives no number')
assert(raids[4].marked and not raids[4].done and not raids[6].marked and not raids[8].marked)
page = text(all)
local mine = text(raids)
assert(not mine:find('0 killed', 1, true) and not mine:find('0 of', 1, true) and not mine:find('0 / ', 1, true), mine)
""")
# Anywhere in the Raids list, hovers included. Elsewhere no row goes by the name, unless a listed dungeon has a boss of
# that name too (Balnazzar is in Stratholme).
listed = set(re.findall(r'name = "([^"]+)"', lua_source.split("\n  raids = {\n")[0]))
assert "Balnazzar" in listed and "Molten Core" not in listed and "Ragnaros" not in listed
raids_text, names = lua.eval("text(raids)"), set(lua.eval("page").splitlines())
for name in hidden:
    assert name not in raids_text, f"a raid that is not released shows with spoilers off: {name}"
    assert name in listed or not any(line.startswith(name + " = ") for line in names), f"a row is named after a raid that is not released: {name}"

# --- Raids count toward no total: not the dungeon progress, not the headings, not the overview ---
lua.execute(r"""
local progress, area = rows['Dungeon progress'].detail, areaDetail()
assert(progress == 'No boss history recorded', progress)
for _, i in ipairs(E.InstanceData.instances) do assert(i.group ~= 'Raids'); end
put('boss_kill_owned', { kill(me, 249, 1084) })
raids, rows = raidList()
assert(rows['Onyxia'].done and rows['Onyxia'].detail == 'Last killed 2026-12-12', rows['Onyxia'].detail)
assert(rows['Raids'].detail == 'Released raids, unconfirmed' and rows["Onyxia's Lair"].detail == '40 players · 1 boss')
assert(rows['Dungeon progress'].detail:find('^0 of %d+ cleared'), rows['Dungeon progress'].detail)
assert(areaDetail() == area, 'a raid kill moves no count: ' .. areaDetail())
-- Missing only leaves out the finished raid and keeps the two whose bosses are not named yet.
click(c.sections.raids); click(c.missingOnly)
_, rows = list()
assert(not rows["Onyxia's Lair"] and not rows['Onyxia'] and rows['The Barrow Deeps'] and rows['Hyjal Summit'])
click(c.missingOnly)
""")

# --- Kills on a map no list knows: on the raid the game named in English, with the boss name it reported or its number ---
lua = world()
lua.execute(SETUP)
lua.execute(r"""
put('instance_entrance', { { instanceMapId = 9001, name = 'The Barrow Deeps', instanceType = 'raid' } })
put('encounter', { { encounterId = 71, name = 'Reported Boss', instanceMapId = 9001, success = 1 } })
put('lockout_owned', {
  { characterKey = me, instance = 'Hyjal Summit', instanceId = 9002, resetAt = '2030-01-01T09:00:00Z', bossesKilledCount = 2, bossesTotal = 13 },
  { characterKey = me, instance = 'Unlisted Place', instanceId = 9003, resetAt = '2030-01-01T09:00:00Z', bossesKilledCount = 1, bossesTotal = 3 },
  { characterKey = me, instance = "Onyxia's Lair", instanceId = 249, resetAt = '1970-01-01T09:00:00Z', bossesKilledCount = 1, bossesTotal = 1 } })
put('boss_kill_owned', { kill(me, 9001, 71), kill(me, 9001, 72), kill(me, 9002, 81), kill('alt', 9001, 73), kill('stranger', 9001, 74),
  kill(me, 9004, 91), kill(me, 409, 663) })
raids, rows, all = raidList()
local got = {}
for i, r in ipairs(raids) do got[i] = r.name end
got = table.concat(got, ' | ')
assert(got == "Raids | This week's lockout: Hyjal Summit | Onyxia's Lair | Found in game files, unconfirmed | Onyxia | The Barrow Deeps"
  .. " | Boss names come from players' kills | Boss (encounter 72) | Reported Boss | Hyjal Summit | Boss names come from players' kills"
  .. " | Boss (encounter 81) | Other raids are hidden (spoilers)", got)
assert(raids[2].detail == '2 of 13 / resets 2030-01-01 09:00 UTC', raids[2].detail)
assert(rows['Reported Boss'].detail == 'Last killed 2026-12-12' and not rows['Reported Boss'].marked, 'reported, not confirmed: no mark')
assert(rows['Reported Boss'].item.tip == 'Named as the game reported it. Encounter 71, The Barrow Deeps, map 9001.', rows['Reported Boss'].item.tip)
-- A place in no list keeps its lockout and its kills; the hidden raid's own name is not used for the kill.
assert(rows['Unlisted Place'].detail:find('1 of 3', 1, true) and rows['Other lockouts this week'])
assert(not rows["This week's lockout: Onyxia's Lair"], 'an expired lockout is gone')
assert(rows['Other recorded kills'] and rows['Map 9004: Boss (encounter 91)'] and rows['Map 409: Boss (encounter 663)'], text(all))
assert(not text(all):find('Molten Core', 1, true) and not text(all):find('Lucifron', 1, true))

-- The account scope adds the other character's kill, named, and never a stranger's; several lockouts stay one line.
EverlootDB.records.lockout_owned[4] = { characterKey = 'alt', instance = "Onyxia's Lair", instanceId = 249,
  resetAt = '2030-01-02T09:00:00Z', bossesKilledCount = 1, bossesTotal = 1 }
raids, rows, all = raidList('account')
assert(rows['Boss (encounter 73)'].detail:find('Velda', 1, true) and not rows['Boss (encounter 74)'])
assert(raids[2].name == "This week's lockouts" and raids[2].detail == '2 saved, hover to see each', raids[2].detail)
assert(raids[2].item.tip:find('Hyjal Summit: 2 of 13', 1, true) and raids[2].item.tip:find("Onyxia's Lair: 1 of 1", 1, true)
  and raids[2].item.tip:find('Velda', 1, true), raids[2].item.tip)
assert(raids[3].name == "Onyxia's Lair", 'one lockout line')
""")

# --- In every game language the map number puts the player's own kill, lockout and entrance on the raid ---
# Made-up boss names; the kill without a reported name keeps its number. A French name stays on the player's own page only.
FRENCH = {3052: "Les profondeurs des Saisons", 2981: "Sommet d'Hyjal"}
for raid, map_id, size, total in (("The Barrow Deeps", 3052, 10, 8), ("Hyjal Summit", 2981, 20, 13)):
    for place in (raid, FRENCH[map_id]):
        for entrance in (True, False):
            lua = world()
            lua.execute(SETUP)
            g = lua.globals()
            g.raid, g.map, g.place, g.total, g.entrance = raid, map_id, place, total, entrance
            g.header = f"{size} players · {total} bosses"
            lua.execute(r"""
if entrance then put('instance_entrance', { { instanceMapId = map, name = place, instanceType = 'raid' } }) end
put('encounter', { { encounterId = 71, name = 'Boss inventé', instanceMapId = map, success = 1 } })
put('lockout_owned', { { characterKey = me, instance = place, instanceId = map, resetAt = '2030-01-01T09:00:00Z',
  bossesKilledCount = 2, bossesTotal = total } })
put('boss_kill_owned', { kill(me, map, 71), kill(me, map, 72) })
raids, rows, all = raidList()
local where = raid .. ' as ' .. place .. '\n' .. text(all)
assert(raids[2].name == "This week's lockout: " .. raid and raids[2].detail == '2 of ' .. total .. ' / resets 2030-01-01 09:00 UTC', where)
local at
for i, r in ipairs(raids) do if r.name == raid then at = i end end
assert(at and raids[at].detail == header, where)
assert(raids[at + 1].name == "Boss names come from players' kills" and raids[at + 1].detail == '', 'No kill recorded is gone: ' .. where)
assert(raids[at + 2].name == 'Boss (encounter 72)' and raids[at + 3].name == 'Boss inventé', where)
assert(raids[at + 3].detail == 'Last killed 2026-12-12' and not raids[at + 3].marked, 'reported, not confirmed: ' .. where)
assert(raids[at + 3].item.tip == 'Named as the game reported it. Encounter 71, ' .. place .. ', map ' .. map .. '.', raids[at + 3].item.tip)
assert(not rows['Other recorded kills'] and not rows['Other lockouts this week'], where)
assert(rows['Raids'].detail == 'Released raids, unconfirmed' and rows['Other raids are hidden (spoilers)'], where)
raidsText = text(raids)
""")
            for name in hidden:
                assert name not in lua.eval("raidsText"), f"an own kill shows a raid that is not released: {name}"

# --- A lockout without a map number: on its raid when the player's own records give that place name one known map ---
# An entrance or an earlier lockout is such a record. Without one only the raid's own English name is known, and a name
# recorded for more than one map fits none: both stay in sight under Other lockouts this week.
RECORDS = {
    "none": "",
    "entrance": "put('instance_entrance', { { instanceMapId = map, name = place, instanceType = 'raid' } })",
    "renamed entrance": "put('instance_entrance', { { instanceMapId = map, name = place }, { instanceMapId = map, name = 'Nom plus récent' } })",
    "earlier lockout": "locks[2] = { characterKey = me, instance = place, instanceId = map, resetAt = '1970-01-01T09:00:00Z' }",
    "two maps": "put('instance_entrance', { { instanceMapId = map, name = place }, { instanceMapId = 9001, name = place } })",
    "two known maps": "put('instance_entrance', { { instanceMapId = 249, name = place }, { instanceMapId = map, name = place } })",
    "three records, two maps": "put('instance_entrance', { { instanceMapId = map, name = place }, { instanceMapId = 9001, name = place }, "
        "{ instanceMapId = map, name = place } })",
    "another place": "put('instance_entrance', { { instanceMapId = map, name = 'Un autre lieu' } })",
}
ONE_MAP = {"entrance", "renamed entrance", "earlier lockout"}
for raid, map_id, total in (("The Barrow Deeps", 3052, 8), ("Hyjal Summit", 2981, 13)):
    for place in (raid, FRENCH[map_id]):
        for record, rows in RECORDS.items():
            lua = world()
            lua.execute(SETUP)
            g = lua.globals()
            g.raid, g.map, g.place, g.total = raid, map_id, place, total
            g.case = f"{raid} as {place}, record: {record}"
            g.found = record in ONE_MAP or (place == raid and record in ("none", "another place"))
            lua.execute("locks = { { characterKey = me, instance = place, resetAt = '2030-01-01T09:00:00Z', bossesKilledCount = 2, bossesTotal = total } }\n"
                + rows + "\nput('lockout_owned', locks)")
            lua.execute(r"""
raids, rows, all = raidList()
local where = case .. '\n' .. text(all)
local detail = '2 of ' .. total .. ' / resets 2030-01-01 09:00 UTC'
local times = 0
for _, r in ipairs(all) do if r.detail == detail then times = times + 1 end end
assert(times == 1, 'the lockout shows exactly once: ' .. where)
if found then
  assert(raids[2].name == "This week's lockout: " .. raid and raids[2].detail == detail, where)
  assert(not rows['Other lockouts this week'], where)
else
  assert(raids[2].name == "Onyxia's Lair", 'no lockout line on the raids: ' .. where)
  assert(rows['Other lockouts this week'], where)
  local last = all[#all]
  assert(last.name == place and last.detail == detail, where)
end
assert(rows['Raids'].detail == 'Released raids, unconfirmed' and rows['Other raids are hidden (spoilers)'], where)
raidsText = text(raids)
""")
            for name in hidden:
                assert name not in lua.eval("raidsText"), f"a lockout shows a raid that is not released: {name}"
# A lockout without a map number for a raid that is not released names it nowhere but on the player's own lockout row.
lua = world()
lua.execute(SETUP)
lua.execute(r"""
put('instance_entrance', { { instanceMapId = 409, name = 'Molten Core', instanceType = 'raid' } })
put('lockout_owned', { { characterKey = me, instance = 'Molten Core', resetAt = '2030-01-01T09:00:00Z', bossesKilledCount = 1, bossesTotal = 10 } })
raids, rows, all = raidList()
assert(not text(raids):find('Molten Core', 1, true) and rows['Other lockouts this week'] and rows['Molten Core'].detail:find('1 of 10', 1, true), text(all))
""")
# No translated place name ships in the addon.
for file in (root / "modules").glob("*.lua"):
    for name in FRENCH.values():
        assert name not in file.read_text(encoding="utf-8"), f"{file.name} has a translated place name: {name}"

# --- The switch on: the other raids, not released and unconfirmed, closed; off again hides them at once ---
lua = world()
lua.execute(SETUP)
lua.execute(r"""
local row
for _, r in ipairs(E.Options.ROWS) do if r.key == 'showUnreleasedRaids' then row = r end end
assert(row and row.group == 'general' and row.defaultOff and row.live and not E.Options.IsOn(row))
put('boss_kill_owned', { kill(me, 409, 663) })
raids = raidList()
E.Options.Set(row, true)
assert(EverlootDB.showUnreleasedRaids == true)
raids, rows = raidList()
assert(rows['Molten Core'].detail == 'Not released · Found in game files, unconfirmed' and not rows['Lucifron'], 'closed until opened')
assert(not rows['Other raids are hidden (spoilers)'] and not rows['Other recorded kills'])
openRow('Molten Core')
_, rows = list()
assert(rows['Lucifron'] and rows['Lucifron'].detail == 'Last killed 2026-12-12' and not rows['Lucifron'].marked)
E.Options.Set(row, false)
raids, rows = raidList()
assert(rows['Other raids are hidden (spoilers)'] and not rows['Molten Core'] and not rows['Lucifron'])
""")

# --- Empty lists say why, on the row and on hover ---
lua = world()
lua.execute(SETUP)
lua.execute(r"""
E.InstanceData = { asOf = '2026-12-29', instances = {} }
raids, rows, all = raidList()
assert(rows['No agreed instances yet'].detail == "Listed once 3 players' installs agree")
assert(rows['No raids listed yet'].detail == 'An addon update adds each released raid')
assert(hover('No agreed instances yet'):find("Listed once 3 players' installs agree", 1, true))
""")

# --- Without kill tracking the page says kills are not being recorded and how to turn that on, and lists nothing ---
lua = world()
lua.execute(SETUP)
lua.execute(r"""
SlashCmdList.EVERLOOT('completion off')
U.Open('collection')
c = EverlootWindow.collection
assert(c.offPage.shown and not c.onPage.shown)
assert(c.offText.text:find('Boss kills are not being recorded while this is off', 1, true) and c.offText.text:find('/everloot completion on', 1, true))
assert(not c.offText.text:find('%d'), 'no count while nothing is recorded')
""")
print("Lua 5.1 raids: three released raids, own kills by the name the game reported, one lockout line, spoilers behind a switch, no totals PASS")
