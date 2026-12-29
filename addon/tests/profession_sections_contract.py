"""The Professions page's three sections: where each screen sits, what a link opens, and the Cooldowns list."""
from window_world import fresh

API = """
UnitGUID = function() return 'Player-1-0001' end
GetServerTime = function() return now end
GetTime = function() return 500 end
tooltip = {}
GameTooltip = { SetOwner = function(self, owner) self.owner = owner; tooltip = {} end,
  AddLine = function(_, s) tooltip[#tooltip + 1] = s end, Show = function() end,
  Hide = function(self) self.owner = nil end, IsOwned = function(self, o) return self.owner == o end }
GetProfessions = function() return 1 end
GetProfessionInfo = function() return 'Tailoring', 201, 231, 300, 0, 0, 197 end
"""
FILES = ("modules/recipe_cooldown_data.lua", "modules/cooldowns.lua", "modules/profession_leveling_data.lua",
         "modules/profession_leveling.lua", "modules/view_profession_leveling.lua")
HELPERS = """
E, U = Everloot, Everloot.Window
function page()
  local p = U.frame.professions
  for _, set in ipairs({ p.sections, p.screens }) do
    for _, b in pairs(set) do
      if rawget(b, 'lit') == nil then
        b.lit = false
        b.LockHighlight = function(self) self.lit = true end
        b.UnlockHighlight = function(self) self.lit = false end
      end
    end
  end
  return p
end
function click(b) assert(b.shown, 'the button is on screen'); b.scripts.OnClick(b) end
-- Exactly one section is lit; in Level up exactly one screen is too, and elsewhere its screens are not offered.
function check(section, screen)
  local p = page()
  U.Refresh(); U.Select('professions')
  for name, b in pairs(p.sections) do assert(b.shown and b.lit == (name == section), name .. ' while ' .. section .. ' is open') end
  for name, b in pairs(p.screens) do
    assert(b.shown == (section == 'level'), name .. ' is offered in Level up only')
    if screen then assert(b.lit == (name == screen), name .. ' while ' .. screen .. ' is open') end
  end
  local on = { list = p.blocks[1].shown, leveling = p.leveling.page.shown, gather = p.gather.page.shown,
    crafting = p.craft.page.shown, cooldowns = p.cooldowns.page.shown }
  for name, shown in pairs(on) do assert((shown and true or false) == (name == p.mode), name .. ' while ' .. p.mode .. ' is open') end
end
function dump(v)
  if type(v) ~= 'table' then return tostring(v) end
  local keys, out = {}, {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for _, k in ipairs(keys) do out[#out + 1] = tostring(k) .. '=' .. dump(v[k]) end
  return '{' .. table.concat(out, ',') .. '}'
end
function shownLines()
  local out = {}
  for _, line in ipairs(U.frame.professions.cooldowns.lines) do
    if line.shown then out[#out + 1] = line.name.text .. (line.state.shown and (' = ' .. line.state.text) or '') end
  end
  return out
end
"""


def world(saved="{ installId = 'sections-test' }", api=""):
    lua = fresh(saved, API + api, extra=FILES)
    lua.execute(HELPERS)
    return lua


# Sections and screens: every screen is one or two clicks away, and the page opens where it was left.
world().execute("""
assert(U.Open('professions'))
local p = page()
local before = dump(EverlootDB.records)
check('level', 'list')
click(p.levelingButton); check('level', 'leveling')
click(p.sections.gold); check('gold')
click(p.sections.level); check('level', 'leveling')
click(p.gatherButton); check('level', 'gather')
click(p.sections.cooldowns); check('cooldowns')
click(p.sections.level); check('level', 'gather')
click(p.listButton); check('level', 'list')
-- Another page of the window, then closing and reopening it: the open section stays.
click(p.sections.cooldowns)
U.Select('home'); U.Select('professions'); check('cooldowns')
U.frame:Hide(); assert(U.Open('professions')); check('cooldowns')
-- Links land on their own screen whichever section was open last.
U.OpenCrafting(); check('gold')
E.OpenProfessionLeveling(197); check('level', 'leveling')
assert(p.leveling.id == 197, 'the linked profession is the one shown')
click(p.sections.cooldowns)
U.OpenRecipes(); check('level', 'list')
assert(dump(EverlootDB.records) == before, 'moving between sections records nothing')
""")

# Home's link opens the cards even as the first thing that builds the page.
world().execute("""
assert(U.Open('home')); U.OpenRecipes(); check('level', 'list')
""")

# The Cooldowns list: the tracker's rows under each character, and never "Ready" for a character without any.
CHARACTERS = """
local E = Everloot
fire('PLAYER_ENTERING_WORLD'); drain()
local me = E.CharacterKey()
EverlootDB.roster = {
  [me] = { name = 'Balbic', surname = 'Morning Star', realm = 'Forever', class = 'SHAMAN' },
  aaaa = { name = 'Alt', realm = 'Forever', class = 'MAGE' },
  bbbb = { name = 'Zed', realm = 'Forever', class = 'ROGUE' },
}
EverlootDB.professionCooldowns = {
  [me] = { [18560] = { name = 'Mooncloth', readyAt = now + 5400 }, saltShaker = { name = 'Salt Shaker', readyAt = now - 5 } },
  bbbb = { [17187] = { name = 'Transmute: Arcanite', readyAt = now + 200000 }, [17559] = { name = 'Transmute: Fire to Earth', unknown = true } },
}
assert(E.Window.Open('professions'))
"""
lua = world()
lua.execute(CHARACTERS)
lua.execute("""
local p = page()
click(p.sections.cooldowns)
local c = p.cooldowns
local none = 'No cooldowns seen yet. Log in here and open the profession window to read them.'
local want = { 'Balbic Morning Star', 'Mooncloth = 1h 30m', 'Salt Shaker = Ready', 'Zed', 'Transmute: Arcanite = 2d 7h',
  'Transmute: Fire to Earth = Unknown', 'Alt', none }
local got = shownLines()
assert(table.concat(got, '|') == table.concat(want, '|'), table.concat(got, '|'))
-- The same rows and states as the tracker, no more and no fewer.
local seen = {}
for _, line in ipairs(c.lines) do if line.shown and line.entry.row then seen[line.entry.row.key .. line.entry.row.name] = line.state.text end end
for _, row in ipairs(E.Cooldowns.Rows()) do
  assert(seen[row.key .. row.name] == E.Cooldowns.Status(row), row.name)
  seen[row.key .. row.name] = nil
end
assert(next(seen) == nil, 'nothing the tracker does not have')
for _, line in ipairs(c.lines) do
  if line.shown then assert(#line.name.text * 6 <= line.name.width, 'fits: ' .. line.name.text) end
end
assert(not c.empty.shown and not c.place.shown and not c.previous.shown and not c.more.shown)
-- The whole name on hover, with its character; pipes stay text.
c.lines[5].scripts.OnEnter(c.lines[5])
assert(tooltip[1] == 'Zed' and tooltip[2] == 'Transmute: Arcanite')
c.lines[5].scripts.OnLeave(c.lines[5])
-- The time counts down while the page is open, once a second.
now = now + 60
c.page.scripts.OnUpdate(c.page, 0.5)
assert(c.lines[2].state.text == '1h 30m')
c.page.scripts.OnUpdate(c.page, 0.6)
assert(c.lines[2].state.text == '1h 29m', c.lines[2].state.text)
-- Names carry the realm once there are two.
EverlootDB.roster.aaaa.realm = 'Nightfall'
U.Select('professions')
assert(c.lines[1].name.text == 'Balbic Morning Star · Forever' and c.lines[7].name.text == 'Alt · Nightfall')
EverlootDB.roster.aaaa.name = 'A|lt'
U.Select('professions')
assert(c.lines[7].name.text == 'A||lt · Nightfall')
""")

# More lines than fit: pages, each naming the character its lines belong to, and no name left alone at the end.
lua.execute("""
local p = page()
local c = p.cooldowns
local total = 0
for i = 1, 9 do
  local key = 'key' .. i
  EverlootDB.roster[key] = { name = 'Char' .. i, realm = 'Forever', class = 'MAGE' }
  EverlootDB.professionCooldowns[key] = {}
  for j = 1, i do EverlootDB.professionCooldowns[key][j] = { name = 'Recipe ' .. i .. '-' .. j, readyAt = now + 60 * j } end
end
U.Select('professions')
for _ in pairs(E.Cooldowns.Rows()) do total = total + 1 end
assert(not c.previous.shown and c.more.shown and c.place.shown)
local found, pages = 0, 0
while true do
  pages = pages + 1
  local last, owner
  for i, line in ipairs(c.lines) do
    if line.shown then
      if i == 1 then assert(line.entry.kind == 'header', 'a page starts with a character') end
      if line.entry.kind == 'header' then owner = line.entry end
      if line.entry.row then found = found + 1; assert(line.entry.head == owner, 'under its own character') end
      last = line.entry
    end
  end
  assert(last.kind ~= 'header', 'no name alone at the foot of a page')
  if not c.more.shown then break end
  click(c.more)
end
assert(found == total and pages > 2, found .. ' of ' .. total)
assert(c.place.text == 'Page ' .. pages .. ' of ' .. pages)
click(c.previous)
assert(c.place.text == 'Page ' .. (pages - 1) .. ' of ' .. pages)
-- A list that got shorter shows its last page, not an empty one.
for i = 1, 9 do EverlootDB.roster['key' .. i] = nil end
U.Select('professions')
assert(#shownLines() == 8 and not c.place.shown)
-- Under the buttons' row nothing overlaps: the last line ends above the page buttons.
local low = c.lines[#c.lines]
assert(-low.point[3] + low.height <= c.page.height - 8 - 20, 'the list ends above the page buttons')
""")

# An empty list says why and what fills it.
world().execute("""
assert(U.Open('professions'))
local p = page()
EverlootDB.roster, EverlootDB.professionCooldowns = {}, {}
click(p.sections.cooldowns)
assert(#shownLines() == 0 and p.cooldowns.empty.shown)
assert(p.cooldowns.empty.text:find('No characters seen yet', 1, true) and p.cooldowns.empty.text:find('Log in', 1, true))
EverlootDB.toggles.roster = false
U.Select('professions')
assert(p.cooldowns.empty.shown and p.cooldowns.empty.text:find('"Your characters" is off', 1, true)
  and p.cooldowns.empty.text:find('Settings', 1, true))
""")

print("profession sections contract passed")
