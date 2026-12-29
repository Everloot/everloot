"""Collection's dungeon rows say "2 of 6 bosses": the kills this install recorded, matching the marks under each row.

A kill saved while its dungeon was not on the shipped list shows once the list has it. A dungeon whose boss list is not
complete says so and never counts as cleared. The website's count keeps to the website's own dungeon list.
"""
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
API = """
date = os.date
UnitGUID = function() return 'Player-1-0001' end
GetInstanceInfo = function() return 'Dungeon', 'party', 1, nil, nil, nil, nil, 90 end
IsInInstance = function() return true, 'party' end
GameTooltip = { lines = {} }
function GameTooltip:SetOwner() self.lines = {} end
function GameTooltip:AddLine(t) self.lines[#self.lines + 1] = t end
function GameTooltip:Show() end
function GameTooltip:Hide() end
"""
HELPERS = r"""
E, U = Everloot, Everloot.Window
NOT_READY = 'Interface\\RaidFrame\\ReadyCheck-NotReady'
function click(b) b.scripts.OnClick(b) end
function open(scope)
  assert(U.Open('collection'), U.failed)
  c = EverlootWindow.collection
  click(c.sections.raids)
  click(c.scopes[scope or 'character'])
end
-- Every row of the list, read by scrolling it, and each dungeon's bosses marked done.
function list()
  local wheel, all, byName = c.rows[1].parent.scripts.OnMouseWheel, {}, {}
  wheel(nil, 1000)
  local last
  repeat
    last = c.rows.offset
    for i, row in ipairs(c.rows) do
      if row.shown and not all[last + i] then
        all[last + i] = { name = row.name.text, detail = row.detail.text, heading = row.toggle.shown,
          done = row.done.shown and row.done.path ~= NOT_READY, marked = row.done.shown, item = row.item, frame = row }
        byName[row.name.text] = all[last + i]
      end
    end
    wheel(nil, -1)
  until c.rows.offset == last
  return all, byName
end
function hover(text)
  c.rows[1].parent.scripts.OnMouseWheel(nil, 1000)
  for _, row in ipairs(c.rows) do
    if row.shown and row.name.text == text then row.scripts.OnEnter(row); return table.concat(GameTooltip.lines, ' | ') end
  end
  error('not on screen: ' .. text)
end
"""
SMALL = r"""
E.InstanceData = { asOf = '2026-12-29', instances = {
  { id = 90, name = 'Gnomeregan', group = 'Dungeons', tracked = true, bosses = { { id = 1, name = 'A' }, { id = 2, name = 'B' }, { id = 3, name = 'C' } } },
  { id = 48, name = 'Blackfathom Deeps', group = 'Dungeons', bosses = { { id = 4, name = 'D' }, { id = 5, name = 'F' } } },
} }
"""


def world():
    lua = fresh("{ installId = 'abcd-1234', toggles = { completion = true }, records = {} }", API,
                extra=("modules/instance_data.lua", "modules/completion.lua", "modules/boss_kills.lua"))
    lua.execute(HELPERS)
    return lua


# --- A kill saved before its dungeon was listed shows on its boss afterwards, without a new kill ---
lua = world()
lua.execute(r"""
E.InstanceData = { asOf = '2026-11-22', instances = {} }
for _, hook in ipairs(E.frame.hooks) do hook(nil, 'ENCOUNTER_END', 2, 'B', 1, 5, 1) end
assert(E:Count('boss_kill_owned') == 1, 'a kill in an unlisted dungeon is saved')
open()
local _, rows = list()
assert(not rows['Gnomeregan'])
""" + SMALL + r"""
click(c.sections.mounts); click(c.sections.raids)
_, rows = list()
assert(E:Count('boss_kill_owned') == 1)
assert(rows['Gnomeregan'].detail == '1 of 3 bosses', rows['Gnomeregan'].detail)
assert(rows['B'].done and rows['B'].detail:find('^Last killed') and not rows['A'].done and not rows['C'].done)
""")

# --- The count matches the marks for one character and for the account; none recorded; an incomplete list ---
lua = world()
lua.execute(SMALL + r"""
open()
local _, rows = list()
assert(rows['Dungeon progress'].detail == 'No boss history recorded')
assert(rows['Gnomeregan'].detail == '0 of 3 bosses', rows['Gnomeregan'].detail)
assert(rows['Blackfathom Deeps'].detail == 'list incomplete', rows['Blackfathom Deeps'].detail)

local me = E.CharacterKey()
E.Roster.Rows = function() return { { key = me, name = 'Mira' }, { key = 'alt', name = 'Velda' } } end
local function kill(key, map, boss)
  return { characterKey = key, instanceMapId = map, encounterId = boss, lastKillAt = '2026-12-01T00:00:00Z' }
end
EverlootDB.records.boss_kill_owned = { kill(me, 90, 1), kill('alt', 90, 1), kill('alt', 90, 2), kill('alt', 90, 3),
  kill('alt', 48, 4), kill('alt', 48, 5), kill('stranger', 90, 2), kill(me, 999, 7) }
local function check(scope, gnomer, deeps, progress)
  open(scope)
  local all, rows = list()
  assert(rows['Gnomeregan'].detail == gnomer, rows['Gnomeregan'].detail)
  assert(rows['Blackfathom Deeps'].detail == deeps, rows['Blackfathom Deeps'].detail)
  assert(rows['Dungeon progress'].detail == progress, rows['Dungeon progress'].detail)
  local dungeon, counted = nil, {}
  for _, row in ipairs(all) do
    if row.name == 'Raids' then break end
    if row.detail:find('^%d+ of %d+ boss') then dungeon = row; counted[dungeon] = 0
    elseif row.detail == 'list incomplete' then dungeon = nil
    elseif dungeon and row.done then counted[dungeon] = counted[dungeon] + 1 end
  end
  for row, n in pairs(counted) do assert(row.detail:find('^' .. n .. ' of '), row.name .. ' marks ' .. n) end
  assert(not rows['Gnomeregan'].marked and not rows['Blackfathom Deeps'].marked, 'a dungeon row has no mark of its own')
  return rows
end
check('character', '1 of 3 bosses', 'list incomplete', '0 of 1 cleared')
check('account', '3 of 3 bosses', 'list incomplete', '1 of 1 cleared')
assert(hover('Blackfathom Deeps'):find('does not count as cleared', 1, true))
assert(not hover('Gnomeregan'):find('does not count', 1, true))

-- Missing only hides the cleared dungeon and keeps the one whose list is incomplete, under its group.
click(c.missingOnly)
_, rows = list()
assert(rows['Dungeons'] and rows['Blackfathom Deeps'] and not rows['Gnomeregan'], 'an incomplete list is never finished')
click(c.missingOnly)
""")

# --- The shipped list: a count only where the boss list is complete, before and after a full clear ---
lua = world()
lua.execute(r"""
local kills, dungeons, complete = {}, 0, 0
for _, instance in ipairs(E.InstanceData.instances) do
  if instance.group == 'Dungeons' then
    dungeons = dungeons + 1
    if instance.tracked then complete = complete + 1 end
    for _, boss in ipairs(instance.bosses) do
      kills[#kills + 1] = { characterKey = E.CharacterKey(), instanceMapId = instance.id, encounterId = boss.id, lastKillAt = '2026-12-01T00:00:00Z' }
    end
  end
end
local function want(instance, killed)
  local n = #instance.bosses
  return instance.tracked and (killed and n or 0) .. ' of ' .. n .. (n == 1 and ' boss' or ' bosses') or 'list incomplete'
end

-- Nothing recorded at all: the page says so.
open()
local all, rows = list()
assert(rows['Dungeon progress'].detail == 'No boss history recorded', rows['Dungeon progress'].detail)
for _, instance in ipairs(E.InstanceData.instances) do
  if instance.group == 'Dungeons' then
    assert(rows[instance.name].detail == want(instance, false), instance.name .. ': ' .. rows[instance.name].detail)
  end
end

EverlootDB.records.boss_kill_owned = kills
open()
all, rows = list()
local seen = 0
for _, instance in ipairs(E.InstanceData.instances) do
  if instance.group == 'Dungeons' then
    assert(rows[instance.name] and rows[instance.name].detail == want(instance, true), instance.name .. ': ' .. tostring(rows[instance.name] and rows[instance.name].detail))
    seen = seen + 1
  end
end
assert(seen == dungeons and complete > 0 and dungeons > complete)
assert(rows['Dungeon progress'].detail == complete .. ' of ' .. complete .. ' cleared', rows['Dungeon progress'].detail)
assert(E.InstanceData.progressCatalog:find('^' .. E.InstanceData.build:gsub('%.', '%%.') .. '/%d%d%d%d%-%d%d%-%d%dT'))
""")

# --- The words "tracked dungeon" are on no screen and not in the README ---
for path in [root / "README.md", *sorted((root / "modules").glob("*.lua"))]:
    for line in path.read_text(encoding="utf-8").splitlines():
        if path.suffix == ".lua" and line.lstrip().startswith("--"):
            continue
        assert "tracked dungeon" not in line.lower(), f"{path.name}: {line.strip()}"
print("Lua 5.1 dungeon rows: saved kills, boss counts per character and account, incomplete lists, plain words PASS")
