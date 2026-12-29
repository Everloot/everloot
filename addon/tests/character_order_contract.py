"""Home and Characters list characters by highest level, then most progress: the rules and their ties, missing values,
one and two realms, the played character marked and selected wherever it stands, and Roster.Rows() left as it was.
"""
from window_world import fresh

# Level 60 is the maximum. Every value a rule reads is missing on some row, and one saved name is not a name.
RULES = """{ roster = {
  a1 = { name = 'Low item level', realm = 'One', level = 60, itemLevel = 55, xp = 90, xpMax = 100 },
  a2 = { name = 'No item level', realm = 'One', level = 60, xp = 99, xpMax = 100 },
  a3 = { name = 'High item level', realm = 'One', level = 60, itemLevel = 61.5 },
  b1 = { name = 'Tie B', realm = 'One', level = 30, xp = 50, xpMax = 100 },
  b2 = { name = 'Tie A', realm = 'One', level = 30, xp = 100, xpMax = 200 },
  b3 = { name = 'Ahead', realm = 'One', level = 30, xp = 80, xpMax = 100, itemLevel = 1 },
  b4 = { name = 'More XP, smaller share', realm = 'One', level = 30, xp = 100, xpMax = 1000 },
  b5 = { name = 'No XP', realm = 'One', level = 30, itemLevel = 99 },
  b6 = { name = 'No XP needed', realm = 'One', level = 30, xp = 10, xpMax = 0 },
  b7 = { name = 'Nothing done', realm = 'One', level = 30, xp = 0, xpMax = 100 },
  c1 = { name = 'Same', realm = 'One', level = 20 },
  c2 = { name = 'Same', realm = 'One', level = 20 },
  c3 = { realm = 'One', level = 20 },
  c4 = { name = 7, realm = 'One', level = 20 },
  d1 = { name = 'No level', realm = 'One', xp = 10, xpMax = 100, itemLevel = 70 },
  d2 = { name = 'Level is text', realm = 'One', level = '60' },
} }"""

lua = fresh(RULES)
lua.execute("""
local R = Everloot.Roster
assert(Everloot.MAX_LEVEL == 60, 'one named maximum level')
local function keys(rows) local out = {}; for i, row in ipairs(rows) do out[i] = row.key end; return table.concat(out, ' ') end
local saved = {}
for _, key in ipairs({ 'a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'c1', 'c2', 'c3', 'c4', 'd1', 'd2' }) do
  local row = { key = key }
  for field, value in pairs(EverlootDB.roster[key]) do row[field] = value end
  saved[#saved + 1] = row
end
local WANT = 'a3 a1 a2 b3 b2 b1 b4 b7 b5 b6 c1 c2 c3 c4 d1 d2'
-- The same order from any starting order.
local seed = 7
for _ = 1, 200 do
  for i = #saved, 2, -1 do
    seed = (seed * 16807) % 2147483647
    local j = seed % i + 1
    saved[i], saved[j] = saved[j], saved[i]
  end
  assert(R.SortByProgress(saved) == saved, 'sorts the list it is given')
  assert(keys(saved) == WANT, keys(saved))
end
assert(#R.SortByProgress({}) == 0, 'an empty list')
""")

GUID = "UnitGUID = function() return 'Player-1-0001' end"
# One realm: both pages in the same order. The played character is a level 24 behind eleven others.
ONE = "{ roster = {" + ",".join(
    f"k{i:02d} = {{ name = 'Alt{i:02d}', realm = 'Forever', level = {60 - i}, lastSeen = {i} }}" for i in range(1, 12)
) + ", z = { name = 'Small', realm = 'Forever', level = 5 } }, toggles = { roster = true } }"
PAGES = """
U, C = Everloot.Window, Everloot.Window.COLORS
Everloot.Roster.Update()
assert(U.Open('home'))
f = U.frame
current = Everloot.Roster.Current()
function accent(text) return text.color[1] == C.accent[1] and text.color[2] == C.accent[2] and text.color[3] == C.accent[3] end
-- Home's lines over all its pages: names, headings in brackets, the played character with a star.
function home()
  local out, at = {}, f.roster.offset
  f.roster.offset = 0
  repeat
    U.RefreshRoster()
    local before = #out
    for _, row in ipairs(f.roster.rows) do
      if row.shown then
        local name = row.name.text
        if not rawget(row, 'characterKey') then name = '[' .. name:match('^[A-Za-z ]*[A-Za-z]') .. ']' end
        out[#out + 1] = name .. (accent(row.name) and '*' or '')
      end
    end
    local wanted = f.roster.offset + U.ROSTER_ROWS
    f.roster.offset = wanted
    U.RefreshRoster()
    if f.roster.offset < wanted then break end
  until #out == before
  f.roster.offset = at
  U.RefreshRoster()
  return table.concat(out, ' ')
end
function listed()
  local out = {}
  for _, line in ipairs(f.characters.rows) do
    if line.shown then out[#out + 1] = line.name.text .. (line.meta.text:find('Playing') and '*' or '') end
  end
  return table.concat(out, ' ')
end
"""
lua = fresh(ONE, GUID)
lua.execute(PAGES + """
local rows = Everloot.Roster.Rows()
for i = 2, #rows do assert(rows[i - 1].name < rows[i].name, 'Rows() stays by realm, then name') end
local all = 'Alt01 Alt02 Alt03 Alt04 Alt05 Alt06 Alt07 Alt08 Alt09 Alt10 Alt11 Samplechar* Small'
assert(home() == all, home())

assert(U.Open('characters'))
local v = f.characters
assert(v.sort == 3 and v.key == current and v.detail.name.text == 'Samplechar', 'opens on the played character')
assert(listed() == 'Alt03 Alt04 Alt05 Alt06 Alt07 Alt08 Alt09 Alt10 Alt11 Samplechar*', 'scrolled to it: ' .. listed())
-- The wheel still moves the list, and a refresh leaves it where the player put it.
v.offset = 0
U.Views.characters.refresh(f)
assert(v.offset == 0 and listed() == 'Alt01 Alt02 Alt03 Alt04 Alt05 Alt06 Alt07 Alt08 Alt09 Alt10', listed())
v.offset = 3
U.Views.characters.refresh(f)
assert(listed() == 'Alt04 Alt05 Alt06 Alt07 Alt08 Alt09 Alt10 Alt11 Samplechar* Small', listed())
-- A character opened from another page is brought into the list too.
U.OpenCharacter('k01')
assert(v.key == 'k01' and v.offset == 0, 'up to the first')
U.OpenCharacter('z')
assert(v.key == 'z' and v.offset == 3, 'down to the last')
-- The other two buttons sort as they say, with no special place for the played character.
Everloot.Roster.Forget('z')
EverlootDB.roster.k05.lastSeen = now + 100
v.sorts[1].scripts.OnClick()
assert(listed():find('^Alt05 Samplechar%* Alt11 Alt10'), listed())
EverlootDB.roster.k07.rested = 1e9
v.sorts[2].scripts.OnClick()
assert(listed():find('^Alt07 '), listed())
v.sorts[3].scripts.OnClick()
assert(listed():find('^Alt01 Alt02 '), listed())
""")

# Two known realms and one unrecorded: headings stay, the played realm leads although "Alpha" sorts before it.
lua = fresh("""{ roster = {
  a = { name = 'Topmost', realm = 'Alpha', level = 60 },
  b = { name = 'Second', realm = 'Alpha', level = 12 },
  c = { name = 'Elder', realm = ' Forever ', level = 40 },
  d = { name = 'Zulu', realm = 'Zeta', level = 59 },
  e = { name = 'Nowhere', level = 60 },
}, toggles = { roster = true } }""", GUID)
lua.execute(PAGES + """
assert(home() == '[Forever] Elder Samplechar* [Alpha] Topmost Second [Zeta] Zulu [Realm not recorded] Nowhere', home())
assert(U.Open('characters'))
assert(listed() == 'Nowhere Topmost Zulu Elder Samplechar* Second', listed())
assert(f.characters.key == current, 'the played character is selected')
""")
# Roster recording is off and the played character has no saved row: the realm the game names still leads, and after a
# login without a name the one remembered for this server does. With neither, the realms stay by name.
UNSAVED = """{ roster = {
  a = { name = 'Topmost', realm = 'Alpha', level = 60 },
  b = { name = 'Second', realm = 'Alpha', level = 12 },
  c = { name = 'Elder', realm = ' Forever ', level = 40 },
  d = { name = 'Zulu', realm = 'Zeta', level = 59 },
  e = { name = 'Nowhere', level = 60 },
}, %stoggles = { roster = false } }"""
NAMELESS = GUID + "; GetRealmName = function() return '' end"
FOREVER = "[Forever] Elder [Alpha] Topmost Second [Zeta] Zulu [Realm not recorded] Nowhere"
BY_NAME = "[Alpha] Topmost Second [Forever] Elder [Zeta] Zulu [Realm not recorded] Nowhere"
for saved, api, want in (
    ("", GUID, FOREVER),
    ("realmNames = { ['1'] = 'Forever' }, ", NAMELESS, FOREVER),
    ("", NAMELESS, BY_NAME),
    ("", GUID + "; GetRealmName = function() return 'Elsewhere' end", BY_NAME),
):
    lua = fresh(UNSAVED % saved, api)
    lua.execute(PAGES + f"""
assert(not EverlootDB.roster[current], 'the played character is not saved')
assert(home() == '{want}', home())
""")
print("character order contracts: PASS")
