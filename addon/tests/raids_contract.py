"""Collection's raids: the released three, own kills on the right raid, and every other raid behind the spoiler choice.

The released list is addon/data/released-raids.json, kept by hand. The expected raids are written out here on purpose:
releasing another one means changing this test too.
"""
import json
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
RELEASED = [("Onyxia's Lair", 40, 1), ("The Barrow Deeps", 10, 8), ("Hyjal Summit", 20, 13)]
listed = json.loads((root / "data" / "released-raids.json").read_text(encoding="utf-8"))["raids"]
assert [(r["name"], r["players"], r["bosses"]) for r in listed] == RELEASED, listed

API = """
date = os.date
UnitGUID = function() return 'Player-1-0001' end
GetInstanceInfo = function() return 'Raid', 'raid', 1, nil, nil, nil, nil, 249 end
IsInInstance = function() return true, 'raid' end
GameTooltip = { lines = {} }
function GameTooltip:SetOwner() self.lines = {} end
function GameTooltip:AddLine(t) self.lines[#self.lines + 1] = t end
function GameTooltip:Show() end
function GameTooltip:Hide() end
"""
HELPERS = r"""
E, U = Everloot, Everloot.Window
function click(b) b.scripts.OnClick(b) end
function open(scope)
  assert(U.Open('collection'), U.failed)
  c = EverlootWindow.collection
  click(c.sections.raids)
  click(c.scopes[scope or 'character'])
end
-- Every row of the list, read by scrolling it, with its hover text.
function list()
  local wheel, all, byName, last = c.rows[1].parent.scripts.OnMouseWheel, {}, {}, nil
  wheel(nil, 1000)
  repeat
    last = c.rows.offset
    for i, row in ipairs(c.rows) do
      if row.shown and not all[last + i] then
        row.scripts.OnEnter(row)
        all[last + i] = { name = row.name.text, detail = row.detail.text or '', depth = row.item.depth or 0,
          hover = table.concat(GameTooltip.lines, ' | '), done = row.done.shown and not row.done.path:find('NotReady', 1, true) }
        byName[row.name.text] = all[last + i]
      end
    end
    wheel(nil, -1)
  until c.rows.offset == last
  return all, byName
end
-- The rows under one heading, as "name = detail".
function under(all, heading)
  local out, depth = {}, nil
  for _, row in ipairs(all) do
    if depth and row.depth <= depth then break end
    if depth then out[#out + 1] = row.name .. ' = ' .. row.detail end
    if row.name == heading then depth = row.depth end
  end
  return table.concat(out, '\n')
end
function press(text)
  c.rows[1].parent.scripts.OnMouseWheel(nil, 1000)
  for _ = 1, 400 do
    for _, row in ipairs(c.rows) do
      if row.shown and row.name.text == text then click(row); return end
    end
    c.rows[1].parent.scripts.OnMouseWheel(nil, -1)
  end
  error('not on the list: ' .. text)
end
function everything(all)
  local t = {}
  for _, row in ipairs(all) do t[#t + 1] = row.name .. ' ' .. row.detail .. ' ' .. row.hover end
  return table.concat(t, '\n') .. '\n' .. c.summary.text
end
function has(text, part) return text:find(part, 1, true) ~= nil end
HIDDEN = 'Raids that are not out yet are hidden.'
SHOWN = 'Raids that are not out yet are shown.'
"""


def world(saved="{ installId = 'abcd-1234', toggles = { completion = true }, records = {} }"):
    lua = fresh(saved, API, extra=("modules/instance_data.lua", "modules/completion.lua", "modules/boss_kills.lua"))
    lua.execute(HELPERS)
    return lua


# --- Spoilers off, the default: the three released raids and nothing about any other ---
RAIDS_OFF = """This week's lockout = No raid lockout recorded
Onyxia's Lair = 40 players, 1 boss
Boss names = Found in game files, unconfirmed
Onyxia = No kill recorded
The Barrow Deeps = 10 players, 8 bosses
Boss names come from players' kills = 
Hyjal Summit = 20 players, 13 bosses
Boss names come from players' kills = 
Raids that are not out yet are hidden. = Show them"""
lua = world()
lua.globals().RAIDS_OFF = RAIDS_OFF
lua.execute(r"""
open()
local all, rows = list()
assert(under(all, 'Raids') == RAIDS_OFF, under(all, 'Raids'))
assert(rows['Raids'].detail == 'Unconfirmed', rows['Raids'].detail)
assert(rows['World bosses'].detail:find('^Found in game files, unconfirmed'))
assert(not rows[HIDDEN].hover:find('%d'), 'the hidden line gives no number')
-- No other raid's name or boss is anywhere on the page, on hover or in the summary.
-- Dungeon and world bosses are listed openly and one shares part of its name with a raid boss: those names go first.
local text, checked = everything(all), 0
for _, instance in ipairs(E.InstanceData.instances) do
  for _, boss in ipairs(instance.bosses) do text = text:gsub(boss.name:gsub('%p', '%%%0'), '') end
end
for _, raid in ipairs(E.InstanceData.raids) do
  if not raid.released then
    assert(not has(text, raid.name), raid.name)
    for _, boss in ipairs(raid.bosses) do assert(not has(text, boss.name), boss.name); checked = checked + 1 end
  end
end
assert(checked > 0, 'the game files hold raids to hide')
assert(EverlootDB.raidSpoilers == nil)
-- A raid with no mark on the list is hidden: only the released list shows one.
E.InstanceData.raids[#E.InstanceData.raids + 1] = { id = 9999, name = 'Unmarked Raid', bosses = { { id = 1, name = 'Unmarked Boss' } } }
open()
assert(not has(everything((list())), 'Unmarked'))
E.InstanceData.raids[#E.InstanceData.raids] = nil

-- Spoilers on: the others follow, closed, labelled; the choice is saved, and a second click takes them away.
local area = c.areas and c.areas['character:' .. E.CharacterKey()].raids[2]
press(HIDDEN)
assert(EverlootDB.raidSpoilers == true)
all, rows = list()
local others = 0
for _, raid in ipairs(E.InstanceData.raids) do
  assert(rows[raid.name], raid.name)
  if not raid.released then
    others = others + 1
    assert(rows[raid.name].detail == 'Found in game files, unconfirmed', rows[raid.name].detail)
    assert(under(all, raid.name) == '', raid.name .. ' stays closed until opened')
  end
end
assert(others > 0 and rows[SHOWN].detail == 'Hide them')
assert(c.areas['character:' .. E.CharacterKey()].raids[2] == area, 'the hidden raids change no total')
press('Molten Core')
all, rows = list()
assert(rows['Lucifron'].detail == 'No kill recorded')
press(SHOWN)
assert(EverlootDB.raidSpoilers == nil)
all = list()
assert(under(all, 'Raids') == RAIDS_OFF, under(all, 'Raids'))
""")

# --- Own kills: on the right raid, by name or by what the game reported; none is counted or lost ---
lua = world()
lua.execute(r"""
local me = E.CharacterKey()
E.Roster.Rows = function() return { { key = me, name = 'Mira' }, { key = 'alt', name = 'Velda' } } end
local function kill(key, map, boss, day)
  return { characterKey = key, instanceMapId = map, encounterId = boss, difficulty = 1, killCount = 1, lastKillAt = '2026-12-' .. day .. 'T00:00:00Z' }
end
open()
local _, before = list()
local progress, total = before['Dungeon progress'].detail, c.areas['character:' .. me].raids[2]
assert(progress == 'No boss history recorded')

-- The recorder's own path: a raid kill in Onyxia's Lair.
for _, hook in ipairs(E.frame.hooks) do hook(nil, 'ENCOUNTER_END', 1084, 'Onyxia', 1, 40, 1) end
local rows = E:Rows('boss_kill_owned')
assert(#rows == 1 and rows[1].instanceMapId == 249)
local kills = { rows[1], kill(me, 3100, 5001, '11'), kill(me, 3100, 5002, '12'), kill('alt', 3200, 6001, '13'),
  kill(me, 409, 663, '14'), kill(me, 3300, 7001, '15'), kill('stranger', 3100, 5003, '16') }
EverlootDB.records.boss_kill_owned = kills
-- The game named one of the Barrow Deeps bosses; a lockout, over by now, and an entrance place the two raids.
EverlootDB.records.encounter = {
  { encounterId = 5001, instanceMapId = 3100, name = 'Reported Boss', success = true },
  { encounterId = 663, instanceMapId = 409, name = 'Lucifron', success = true },
  { encounterId = 7001, instanceMapId = 3300, name = 'Somebody Else', success = true } }
EverlootDB.records.lockout_owned = {
  { characterKey = me, instance = 'The Barrow Deeps', instanceId = 3100, resetAt = '1970-01-01T00:00:00Z', bossesKilledCount = 2, bossesTotal = 8 },
  { characterKey = me, instance = "Onyxia's Lair", instanceId = 249, resetAt = '2030-01-01T00:00:00Z', bossesKilledCount = 1, bossesTotal = 1 },
  { characterKey = me, instance = 'Testwerk', instanceId = 2720, resetAt = '2030-01-01T00:00:00Z' } }
EverlootDB.records.instance_entrance = { { instanceMapId = 3200, name = 'Hyjal Summit', instanceType = 'raid' } }
open()
local all, byName = list()
assert(byName['Onyxia'].done and byName['Onyxia'].detail:find('^Last killed %d'), byName['Onyxia'].detail)
assert(under(all, 'The Barrow Deeps') == "Boss names come from players' kills = \nBoss 5002 = Last killed 2026-12-12\nReported Boss = Last killed 2026-12-11", under(all, 'The Barrow Deeps'))
assert(has(byName['Boss 5002'].hover, 'boss number 5002') and has(byName['Reported Boss'].hover, 'as the game reported it'))
assert(byName['The Barrow Deeps'].detail == '10 players, 8 bosses', 'a kill changes no announced number')
-- One lockout line at the top of Raids, and the place that is not on the list still listed on its own.
assert(all[1] and under(all, 'Raids'):find("^This week's lockout: Onyxia's Lair = 1 of 1 / resets 2030%-01%-01 00:00 UTC\nOnyxia's Lair"), under(all, 'Raids'))
assert(under(all, 'Other lockouts this week'):find('^Testwerk = '))
-- A map nobody can place keeps what the game reported; a raid still hidden does not give its name away.
assert(under(all, 'Other boss kills') == 'Somebody Else = Last killed 2026-12-15\nBoss 663 = Last killed 2026-12-14', under(all, 'Other boss kills'))
assert(has(byName['Boss 663'].hover, 'its name is hidden') and has(byName['Somebody Else'].hover, 'Map number 3300'))
assert(not has(everything(all), 'Lucifron') and not has(everything(all), 'Molten Core') and not has(everything(all), '5003'))
-- No raid kill reaches a dungeon count or the page's total.
assert(byName['Dungeon progress'].detail:find('^0 of %d+ cleared$'), byName['Dungeon progress'].detail)
-- The one mark added is the unlisted lockout's own, which the page has always counted.
assert(c.areas['character:' .. me].raids[1] == 0 and c.areas['character:' .. me].raids[2] == total + 1, c.areas['character:' .. me].raids[2])
-- Account: the other character's kill on its raid, with its name.
open('account')
all, byName = list()
assert(under(all, 'Hyjal Summit') == "Boss names come from players' kills = \nBoss 6001 = Last killed 2026-12-13 Â· Velda", under(all, 'Hyjal Summit'))
-- Missing only hides a raid whose one boss is killed and keeps the two whose bosses nobody has named.
open()
click(c.missingOnly)
_, byName = list()
assert(not byName["Onyxia's Lair"] and byName['The Barrow Deeps'] and byName['Hyjal Summit'] and byName['Raids'])
click(c.missingOnly)
-- With spoilers on, the hidden raid's kill moves to its raid.
press(HIDDEN); press('Molten Core')
all, byName = list()
assert(byName['Lucifron'].done and not byName['Boss 663'] and has(under(all, 'Molten Core'), 'Lucifron = Last killed 2026-12-14'))
""".replace("Â·", "\u00b7"))

# --- Kill tracking off: the page says so and how to turn it on; no raid is shown as unkilled ---
lua = world("{ installId = 'abcd-1234', toggles = { completion = false }, records = {} }")
lua.execute(r"""
assert(U.Open('collection'), U.failed)
local c = EverlootWindow.collection
assert(c.offPage.shown and not c.onPage.shown)
assert(has(c.offText.text, 'Boss kills are not being recorded') and has(c.offText.text, '/everloot completion on') and c.turnOn.shown ~= false)
""")

# --- No raids in the table: the group says why it is empty ---
lua = world()
lua.execute(r"""
E.InstanceData = { asOf = '2026-12-29', instances = {} }
open()
local all = list()
assert(under(all, 'Raids') == 'No raids listed yet = A raid is added when it is released', under(all, 'Raids'))
assert(under(all, 'Dungeons') == "No agreed instances yet = Added once three players' records agree")
""")
print("Lua 5.1 raids: released three only, spoiler choice, own kills placed or reported, lockouts, no dungeon count PASS")
