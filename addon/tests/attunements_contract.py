"""Run with: uv run --with lupa python addon/tests/attunements_contract.py."""
import re
from pathlib import Path

from window_world import API, fresh

addon = Path(__file__).parents[1]
toc = (addon / "Everloot.toc").read_text(encoding="utf-8")
assert (toc.index("modules\\attunement_data.lua") < toc.index("modules\\attunements.lua")
        < toc.index("modules\\window.lua") < toc.index("modules\\view_attunements.lua")), "the module and view load in order"

api = """
completed, active, bags, equipped, faction = { 1 }, { [2] = true }, {}, nil, 'Alliance'
level = 60
now = 100
GetServerTime = function() return now end
UnitLevel = function() return level end
UnitFactionGroup = function() return faction end
GetInventoryItemID = function(unit, slot) if unit == 'player' and slot == 2 then return equipped end end
C_QuestLog = {
  GetAllCompletedQuestIDs = function() return completed end,
  IsOnQuest = function(id) return active[id] == true end,
}
"""
lua = fresh("{ installId = 'abcd-1234', records = {} }", api, extra=("modules/attunements.lua",))
CHAINS = """
local E = Everloot
E.Inventory = { CurrentBagItems = function() return bags end }
E.AttunementData = {
  { id = 'raid', name = 'Example raid', kind = 'raid', opensAt = 200, entryItem = { id = 900, name = 'Example key' }, routes = {
    { faction = 'Alliance', finish = { 5 }, steps = {
      { id = 1, name = 'First quest', phase = 'before' },
      { id = 2, name = 'Way A', phase = 'before', allOf = { 1 }, location = 'First town', instruction = 'Talk to the mayor.', action = 'talk', coords = { 41.5, 62 }, questLevel = 52 },
      { id = 3, name = 'Way B', phase = 'before', allOf = { 1 }, minLevel = 55 },
      { id = 4, name = 'Detour', phase = 'inside', allOf = { 2, 3 } },
      { id = 5, name = 'Final quest', phase = 'after', allOf = { 1 }, anyOf = { 2, 3 }, location = 'Stormwind', coords = { 50, 50 } },
    } },
    { faction = 'Horde', steps = { { id = 6, name = 'A different quest', phase = 'inside' } } },
  } },
  { id = 'dungeon', name = 'Example dungeon', kind = 'dungeon', routes = {
    { faction = 'Both', steps = {
      { id = 7, name = 'Independent pickup', phase = 'before' },
      { id = 8, name = 'Second pickup', phase = 'before' },
      { id = 9, name = 'Unverified pickup', phase = 'before', prerequisitesUnverified = true },
    } },
  } },
  { id = 'upcoming', name = 'Upcoming raid', kind = 'raid', opensAt = 200, routes = {} },
}
"""
# More of them for the start conditions: level, class, faction and a quest that comes first.
STARTS = """
local raid = E.AttunementData[1]
raid.unlocks, raid.routes[1].start = 'Example lair', { minLevel = 50 }
E.AttunementData[2].start, E.AttunementData[2].unlocks = { class = 'WARLOCK' }, 'Example dungeon quests'
E.AttunementData[4] = { id = 'ally', name = 'Alliance only', kind = 'raid', routes = {
  { faction = 'Alliance', steps = { { id = 20, name = 'Q', phase = 'before' }, { id = 21, name = 'R', phase = 'before', allOf = { 20 } } } } } }
E.AttunementData[5] = { id = 'gated', name = 'Gated chain', kind = 'raid', start = { requires = { 21 } }, routes = {
  { faction = 'Both', steps = { { id = 22, name = 'S', phase = 'before' } } } } }
"""
lua.execute(CHAINS + """
local raid = E.AttunementData[1]
local function read() return E.Attunements.Read(raid) end
local state = read()
assert(state.upcoming == true and state.entry == 'missing' and state.complete == false)
assert(state.steps[1].status == 'complete' and state.steps[2].status == 'active')
assert(state.steps[3].status == 'next' and state.steps[4].status == 'blocked' and state.steps[5].status == 'blocked')
level = 54
assert(read().steps[3].status == 'blocked', 'a confirmed minimum level blocks the pickup')
active[3] = true
assert(read().steps[3].status == 'active', 'positive quest-log evidence wins over the minimum level')
active[3], level = nil, nil
assert(read().steps[3].status == 'unknown', 'a missing character level cannot confirm eligibility')
level = 60
completed = { 1, 3 }
assert(read().steps[5].status == 'next' and read().steps[4].status == 'blocked', 'one alternative opens only the any-of join')
completed = { 3 }
assert(read().steps[5].status == 'blocked', 'a separate all-of requirement still applies')
completed = { 1, 3, 5 }
assert(read().complete == true and read().entry == 'missing', 'a final quest proves the chain, current bag possession is separate')
completed, bags = nil, nil
state = read()
assert(state.complete == nil and state.entry == 'unknown' and state.steps[1].status == 'unknown')
assert(state.steps[2].status == 'active', 'an independently readable active quest is still known')
completed, bags, active, now = {}, { { id = 900 } }, {}, 200
state = read()
assert(state.upcoming == false and state.entry == 'carried' and state.complete == false)
assert(state.steps[1].status == 'next' and state.steps[2].status == 'blocked', 'a known empty history is distinct from missing history')
bags, equipped = {}, 900
assert(read().entry == 'equipped', 'the key can be equipped')
faction = 'Horde'
assert(#read().steps == 1 and read().steps[1].quest.name == 'A different quest')
faction = nil
assert(#read().steps == 0 and read().complete == nil, 'the other faction route stays hidden when faction is unavailable')
local dungeon = E.Attunements.Read(E.AttunementData[2])
assert(dungeon.steps[1].status == 'next' and dungeon.steps[2].status == 'next', 'two independent pickups are both available')
assert(dungeon.steps[3].status == 'unknown', 'an unverified dependency cannot make a quest next')
active = { [9] = true }
assert(E.Attunements.Read(E.AttunementData[2]).steps[3].status == 'active', 'the quest log can confirm an unverified pickup is active')

-- The graph: a step's row is the longest run of prerequisites before it, siblings share a row, edges follow the
-- prerequisites; a long row of independent steps continues below three to a row.
faction, completed = 'Alliance', { 1 }
local graph = E.Attunements.Graph(read())
assert(#graph.rows == 3 and #graph.rows[1] == 1 and #graph.rows[2] == 2 and #graph.rows[3] == 2, 'three rows: the opener, the two ways, the join and the finish')
assert(graph.rows[3][1] == 4 and graph.rows[3][2] == 5, 'the join and the finish share the last row')
assert(#graph.edges == 7, 'one edge per prerequisite: ' .. #graph.edges)
local anyEdges = 0
for _, e in ipairs(graph.edges) do if e.any then anyEdges = anyEdges + 1 end end
assert(anyEdges == 2, 'the any-of prerequisites are marked')
local wide = E.Attunements.Graph({ steps = { { quest = { id = 11 } }, { quest = { id = 12 } }, { quest = { id = 13 } }, { quest = { id = 14 } } } })
assert(#wide.rows == 2 and #wide.rows[1] == 3 and #wide.rows[2] == 1, 'four independent steps take two rows')

-- Start conditions in words: level, class, faction, a quest that comes first, progress, completion.
UnitClass = function() return 'Shaman', 'SHAMAN' end
""" + STARTS + """
local function startOf(i) local k, t = E.Attunements.StartState(E.AttunementData[i]); return k .. ': ' .. t end
assert(startOf(1) == 'progress: In progress', startOf(1))
completed = {}
assert(startOf(1) == 'ready: You can start now, from level 50', startOf(1))
level = 42
assert(startOf(1) == 'level: Starts at level 50, you are 42', startOf(1))
level = 60
assert(startOf(2) == 'class: Requires: Warlock', startOf(2))
assert(startOf(3) == 'unverified: Requirements unverified', startOf(3))
assert(startOf(5) == 'quest: Requires a quest first: R', startOf(5))
completed = { 21 }
assert(startOf(5) == 'ready: You can start now', startOf(5))
faction = 'Horde'
assert(startOf(4) == 'faction: Not for Horde', startOf(4))
faction, completed = 'Alliance', { 1, 3, 5 }
assert(startOf(1) == 'complete: Chain complete', startOf(1))
completed = { 1 }

-- The step to do now is the first one in the quest log, else the first that can be picked up; a finished chain has none.
faction, completed, active = 'Alliance', { 1 }, { [3] = true }
local item, index = E.Attunements.Current(E.Attunements.Read(raid))
assert(item.quest.id == 3 and index == 3, 'the quest log first')
active = {}
item, index = E.Attunements.Current(E.Attunements.Read(raid))
assert(item.quest.id == 2 and index == 2, 'else the first to pick up')
local function started() return E.Attunements.InProgress(E.Attunements.Read(raid)) end
assert(started(), 'one done step is a start')
completed = {}
assert(not started(), 'a chain that can start has not')
active = { [1] = true }
assert(started(), 'a quest in the log is a start')
completed, active = { 1, 3, 5 }, { [2] = true }
assert(E.Attunements.Current(E.Attunements.Read(raid)) == nil and not started(), 'a finished chain has no step to do')
completed, active = nil, {}
assert(E.Attunements.Current(E.Attunements.Read(raid)) == nil and not started(), 'an unread history gives no step')
""")

# What the page's tests read off the screen: only frames that are shown count.
SCREEN = """
function isOff(b) return rawget(b, 'disabled') == true end
function shownOf(pool) local list = {} for _, p in ipairs(pool.list) do if p.shown then list[#list + 1] = p end end return list end
function screen(view)
  local s = {}
  function s.rows() return shownOf(view.listParts.row) end
  function s.cards() return shownOf(view.listParts.card) end
  function s.headings() return shownOf(view.listParts.heading) end
  function s.steps() return shownOf(view.stepParts.step) end
  function s.fold() return shownOf(view.stepParts.fold)[1] end
  function s.step(id) for _, c in ipairs(s.steps()) do if c.item.quest.id == id then return c end end end
  -- The numbers and words of the steps in view, top to bottom, left to right.
  function s.read()
    local list = {}
    for _, c in ipairs(s.steps()) do list[#list + 1] = c.name.text:match('^%d+') .. ' ' .. c.state.text end
    return table.concat(list, ', ')
  end
  function s.chain(id)
    for _, pool in ipairs({ s.rows(), s.cards() }) do
      for _, p in ipairs(pool) do if p.chain.id == id then return p end end
    end
  end
  -- Every chain and heading of the list, in order, read while it scrolls from its top to its end.
  function s.all()
    local seen, chains, heads = {}, {}, {}
    for _ = 1, 100 do if view.listUp.shown and not isOff(view.listUp) then view.listUp:Click() end end
    for turn = 1, 100 do
      assert(turn < 100, 'the list never reaches its end')
      local parts = {}
      for _, pool in pairs(view.listParts) do for _, p in ipairs(shownOf(pool)) do parts[#parts + 1] = p end end
      table.sort(parts, function(a, b) return a.points.TOPLEFT[3] > b.points.TOPLEFT[3] end)
      for _, p in ipairs(parts) do
        local id = rawget(p, 'chain') and p.chain.id
        if id and not seen[id] then seen[id] = true; chains[#chains + 1] = id end
        local text = not id and p.text.text
        if text and not seen[text] then seen[text] = true; heads[#heads + 1] = text end
      end
      if not view.listDown.shown or isOff(view.listDown) then break end
      view.listDown:Click()
    end
    for _ = 1, 100 do if view.listUp.shown and not isOff(view.listUp) then view.listUp:Click() end end
    return table.concat(chains, ' '), table.concat(heads, ' / ')
  end
  function s.tab(key) view.tabs.tabs[key]:Click() end
  return s
end
-- The one shape a step's mark shows; none is a state of its own.
function markOf(m)
  local found = 'none'
  for name, shape in pairs(m.shapes) do if shape.shown then assert(found == 'none', 'one shape at a time'); found = name end end
  return found
end
function green(b) return fillOf(b) == hex(Everloot.Window.Look.COLORS.main) end
"""
view = (addon / "modules/view_attunements.lua").read_text(encoding="utf-8")
for own in (r"U\.COLORS", r"\{\s*[01]?\.\d", r"U\.Text\b", r"SetFont", r"SetBackdrop", r"SetColorTexture", r"SetVertexColor",
            r"UI-Panel", r"\|c[0-9a-fA-F]{8}", r"\.tga"):
    assert not re.search(own, view), f"the page takes its look from modules/look.lua, not from {own}"

lua = fresh("{ installId = 'abcd-1234', records = {} }", api + API + SCREEN, extra=("modules/attunements.lua",))
lua.execute(view)
lua.execute(CHAINS + STARTS + """
-- The list: a row names the chain and what it opens, and says the progress and the state in words.
local U, C = E.Window, E.Window.Look.COLORS
local steps = raid.routes[1].steps
for id = 10, 18 do steps[#steps + 1] = { id = id, name = 'Follow-up ' .. id, phase = 'after', allOf = { 5 } } end
raid.kind = 'dungeon' -- a started raid has the larger card, tested below
assert(U.frame == nil and U.Open('attunements'), 'the normal sidebar opens the tab')
local f = U.frame
local tab = f.attunements
local on = screen(tab)
local function again() f.scripts.OnUpdate(f, 1) end
local function back() tab.back:Click() end
assert(f.nav.attunements.on.shown and f.subtitle.text == 'Attunements')
assert(tab.page == 'list' and tab.list.shown and not tab.chainPage.shown, 'the tab lands on the list')
is(tab.purpose.text, 'Pick a chain to see every step', 'the list says what it is for')
is(tab.shownGroup, 'all', 'a class without a chain opens on All')
local row = on.chain('raid')
is(row.name.text, 'Example raid', 'a row names the chain')
is(row.opens.text, 'Opens 2026-10-30T10:00:00Z  ·  Example lair', 'and says what it opens')
assert(row.bar.shown and row.icon.shown and not row.check.shown and not row.first.shown)
is(row.count.text, '1 of 14 steps', 'the count')
is(row.second.text, 'In progress', 'the state')
is(hex(row.bar.fill.color), hex(C.progress), 'a running bar is gold')
is(on.chain('dungeon').second.text, 'Requires: Warlock', 'a chain for another class says so')
is(on.chain('upcoming').first.text, 'Requirements unverified', 'a chain without steps has no count')
assert(not on.chain('upcoming').bar.shown and on.chain('upcoming').second.text == '', 'and no bar, and says it once')
is(on.chain('gated').second.text, 'Requires a quest first: R', 'the quest that comes first')
completed, level, active = {}, 42, {}
again()
is(on.chain('raid').second.text, 'Starts at level 50, you are 42', 'the row says when this character can start')
level, completed = 60, nil
again()
row = on.chain('raid')
assert(not row.bar.shown and row.first.text == 'Quest history unavailable', 'an unread history shows no bar')
completed, bags = { 1, 3, 5 }, { { id = 900 } }
again()
row = on.chain('raid')
assert(row.check.shown and row.second.text == 'Tracked quests complete', 'a finished chain has the check mark and the word')
is(hex(row.bar.fill.color), hex(C.done), 'and a green bar')
is(row.bar.fill.width, row.bar.width, 'a full one')
raid.kind = 'raid'
again()
is(on.chain('raid').second.text, 'Chain complete', 'a finished raid is a row again')
is(#on.cards(), 0, 'and no card')

-- A started raid has the larger card: its step, where that is and a button that opens the chain.
completed, bags = { 1 }, {}
again()
is(#on.cards(), 1, 'one raid has started')
local card = on.cards()[1]
assert(card.name.text == 'Example raid' and card.count.text == '1 of 14 steps' and card.bar.shown)
is(card.side.text, 'Alliance raid', 'faction and kind')
assert(card.step.text == 'Way A' and card.zone.text == 'First town' and card.state.text == 'Next' and markOf(card.mark) == 'ring')
is(card.see.text, 'See the steps', 'the button')
is(card.icon.path, on.chain('upcoming').icon.path, 'the raid icon, no picture')
active = { [3] = true }
again()
assert(card.step.text == 'Way B' and card.state.text == 'Now' and markOf(card.mark) == 'diamond', 'the step in the quest log comes first')
card.see:Click()
assert(tab.page == 'chain' and tab.chain == raid, 'the button opens the chain')
back()
card:Click()
assert(tab.page == 'chain' and tab.chainPage.shown and not tab.list.shown, 'so does the card')
active = { [2] = true }
again()

-- One chain: the header.
is(tab.title.text, 'Example raid', 'the name')
is(tab.summary.text, 'Alliance raid chain  ·  In progress  ·  Opens 2026-10-30T10:00:00Z', 'faction, kind and state')
assert(tab.bar.shown and tab.count.text == '1 of 14 steps' and not tab.check.shown)
is(tab.entry.text, 'Example key: not in bags', 'the entry item')

-- The five states: each has its own mark and its own word.
again()
is(on.read(), '1 Done, 2 Now, 3 Next, 4 Later, 5 Later', 'the words, by the number of the route')
local function state(id) local c = on.step(id); return markOf(c.mark) .. ' ' .. c.state.text end
is(state(1), 'check Done', 'finished')
is(state(2), 'diamond Now', 'in the quest log')
is(state(3), 'ring Next', 'can be picked up')
is(state(4), 'square Later', 'not open yet')
assert(on.step(2).current and not on.step(3).current, 'the one in the quest log has the gold frame')
completed = nil
again()
is(state(1), 'none Unknown', 'no quest history')
is(state(2), 'diamond Now', 'the quest log is still read')
completed = { 1 }
again()

-- Any-order steps side by side, the others below each other, joined by lines.
local function at(id) local c = on.step(id); return c.points.TOPLEFT[2], c.points.TOPLEFT[3], c.width, c.height end
local x1, y1, w1, h1 = at(1)
local x2, y2, w2 = at(2)
local x3, y3 = at(3)
local _, y4 = at(4)
assert(x1 == 0 and w1 == 330, 'a lone step spans its row')
assert(y2 == y3 and x2 == 0 and x3 >= x2 + w2, 'two ways sit side by side and do not touch')
assert(y2 <= y1 - h1 and y4 < y2, 'the join sits under the ways')
local function lines(colour)
  local n = 0
  for _, l in ipairs(tab.connectors.list) do
    if l.texture.shown and (not colour or hex(l.texture.color) == hex(C[colour])) then n = n + 1 end
  end
  return n
end
assert(lines() >= 7 and lines('done') >= 2 and lines('done') < lines(), 'done lines and lines to come: ' .. lines() .. ', ' .. lines('done'))

-- The panel opens on the step in the quest log, else on the first to pick up; a click shows another.
local panel = tab.panel
is(panel.name.text, 'Way A', 'the step in the quest log')
is(panel.status.text, 'Step 2 of 14  ·  Now, in your quest log', 'its number and state')
assert(markOf(panel.mark) == 'diamond' and not panel.empty.shown and on.step(2).selected and not on.step(1).selected)
is(panel.where.text, 'First town  41.5, 62.0', 'where')
assert(not panel.from.shown and not panel.labels.from.shown, 'no line for a giver the data does not name')
is(panel.level.text, 'Quest level 52', 'level')
is(panel.labels.todo.text, 'What to do  ·  Talk to', 'the action')
is(panel.todo.text, 'Talk to the mayor.', 'what to do')
is(panel.needs.text, 'After: First quest', 'what comes before')
active = { [3] = true }
again()
is(panel.name.text, 'Way B', 'the panel follows the quest log')
assert(not panel.todo.shown and not panel.labels.todo.shown and panel.where.text == 'Location not recorded')
active = {}
again()
is(panel.name.text, 'Way A', 'nothing in the quest log: the first step to pick up')
is(panel.status.text, 'Step 2 of 14  ·  Next, can be picked up', 'in words')
on.step(4):Click()
assert(tab.selected == 4 and panel.name.text == 'Detour' and on.step(4).selected and not on.step(2).selected, 'a click shows that step')
is(panel.status.text, 'Step 4 of 14  ·  Later, not open yet', 'and its state')
active = { [3] = true }
again()
is(panel.name.text, 'Detour', 'a step the player chose stays')
active = {}

-- After this: from the chain's own data, with everything that has to be done first; else no line.
assert(not panel.after.shown and not panel.labels.after.shown, 'nothing follows the detour')
on.step(1):Click()
is(panel.after.text, '2. Way A\\n3. Way B\\n5. Final quest, once First quest is done and any one of Way A or Way B is done', 'what one step leads to')
on.step(3):Click()
is(panel.after.text, '4. Detour, once Way A and Way B are done\\n5. Final quest, once First quest is done and any one of Way A or Way B is done', 'several steps first')
on.step(5):Click()
is(panel.needs.text, 'After: First quest  ·  After any of: Way A, Way B', 'what comes before the last one')

-- Show on map: the page's one green button. Off, it says why, is not green and takes no click.
local waypoint, tracked, opened
local show, note = panel.show, panel.note
local function off(why)
  assert(show.shown and isOff(show) and not green(show), 'an off button is not green')
  is(note.text, why, 'the reason')
  waypoint = nil
  show:Click()
  assert(waypoint == nil and note.text == why, 'and takes no click')
end
is(show.text, 'Show on map', 'the caption')
off('This version of the game takes no waypoints.')
assert(not panel.map.shown, 'no map API, no Open map')
local allowed = function(id) return id == 1430 end
C_Map = {
  GetMapChildrenInfo = function() return { { name = 'First town', mapID = 1430 }, { name = 'Stormwind City', mapID = 1453 } } end,
  CanSetUserWaypointOnMap = function(id) return allowed(id) end,
  SetUserWaypoint = function(point) waypoint = point end,
}
UiMapPoint = { CreateFromCoordinates = function(mapId, x, y) return { map = mapId, x = x, y = y } end }
C_SuperTrack = { SetSuperTrackedUserWaypoint = function(yes) tracked = yes end }
OpenWorldMap = function(id) opened = id end
again()
off('The game takes no waypoint on this map.')
assert(panel.map.shown and not green(panel.map), 'Open map stays, as a plain button')
on.step(2):Click()
assert(not isOff(show) and green(show) and note.text == '', 'a saved position the game accepts')
for _, b in ipairs({ tab.back, tab.up, tab.down, panel.map, panel.more, on.fold() and on.fold().toggle or tab.back }) do
  assert(not green(b), 'no other green button: ' .. tostring(b.text))
end
show:Click()
assert(waypoint.map == 1430 and waypoint.x == 0.415 and waypoint.y == 0.62 and tracked == true, 'the waypoint is set and tracked')
is(note.text, 'Waypoint set on the map.', 'and the page says so')
panel.map:Click()
is(opened, 1430, 'Open map goes to the zone')
on.step(3):Click()
off('No map position recorded yet')
assert(not panel.map.shown, 'no zone, no Open map')
on.step(5):Click()
allowed = function() return true end
again()
show:Click()
is(waypoint.map, 1453, 'Stormwind finds Stormwind City')
on.step(2):Click()
is(note.text, '', 'the last step\\'s message is gone')
C_Map.SetUserWaypoint = function() error('refused') end
show:Click()
assert(isOff(show) and not green(show), 'a client that refuses the point turns the button off')
is(note.text, 'The map would not take a waypoint.', 'and says why')
again()
assert(isOff(show), 'and it stays off for this step')
OpenWorldMap = function() error('no') end
panel.map:Click()
on.step(5):Click()
panel.map:Click()
is(note.text, 'The map could not be opened.', 'a map that does not open says so')
raid.routes[1].steps[2].location = 'Nowhere'
on.step(2):Click()
off('The game names no map for this place.')
raid.routes[1].steps[2].location = 'First town'
C_Map, UiMapPoint, C_SuperTrack, OpenWorldMap = nil, nil, nil, nil

-- Folding: two or more finished rows at the start become one, and nothing else is ever hidden. Numbers stay.
back()
assert(tab.page == 'list' and tab.list.shown and not tab.chainPage.shown and tab.selected == nil, 'Back returns to the list')
card:Click()
assert(on.fold() == nil, 'one finished row does not fold')
completed = { 1, 2 }
again()
assert(on.fold() == nil, 'nor does a row with a step still to do')
completed = { 1, 2, 3 }
again()
is(on.fold().text.text, 'Steps 1 to 3 done', 'two finished rows fold')
is(on.fold().toggle.text, 'Show them', 'with a button')
is(on.read():sub(1, 14), '4 Next, 5 Next', 'the numbers stay')
assert(not on.step(1) and lines('done') >= 1, 'the fold is joined to what follows')
on.fold().toggle:Click()
is(on.read():sub(1, 30), '1 Done, 2 Done, 3 Done, 4 Next', 'the button shows them all')
is(on.fold().toggle.text, 'Fold them', 'and folds them again')
again()
assert(on.step(1), 'a refresh keeps them open')
on.fold().toggle:Click()
assert(not on.step(1) and on.step(4))
completed = { 1, 2, 3, 5 }
again()
is(on.fold().text.text, 'Steps 1 to 3 done', 'a finished step beside or under an open one stays in view')
assert(on.step(4) and on.step(5) and state(5) == 'check Done')

-- Fourteen steps in more rows than fit: the buttons and the wheel reach all of them, and only those in view have a frame.
completed = {}
again()
tab.back:Click(); on.chain('raid'):Click()
assert(tab.up.shown and tab.down.shown and isOff(tab.up) and not isOff(tab.down), 'the steps scroll')
local seen, most = {}, 0
for turn = 1, 100 do
  assert(turn < 100, 'the steps never reach their end')
  for _, c in ipairs(on.steps()) do seen[c.item.quest.id] = true end
  most = math.max(most, #on.steps())
  for _, c in ipairs(on.steps()) do
    local _, y, _, h = at(c.item.quest.id)
    assert(y - h >= -368, 'a step reaches past the scroll buttons')
  end
  if isOff(tab.down) then break end
  tab.down:Click()
end
for _, step in ipairs(raid.routes[1].steps) do assert(seen[step.id], 'step out of reach: ' .. step.id) end
assert(not isOff(tab.up) and #tab.stepParts.step.list == most and most < 14, 'frames for the steps in view only: ' .. most)
local before = tab.stepOffset
tab.chainPage.scripts.OnMouseWheel(tab.chainPage, 1)
is(tab.stepOffset, before - 1, 'the wheel scrolls up')
tab.chainPage.scripts.OnMouseWheel(tab.chainPage, -1)
is(tab.stepOffset, before, 'and down')

-- No step to open on: the panel says so in plain words, and a click still shows a step.
local function empty(text)
  assert(panel.empty.shown and not panel.scroll.shown and not show.shown and not panel.map.shown and not panel.more.shown, 'no step, no buttons')
  assert(panel.empty.text:find(text, 1, true), panel.empty.text)
end
back()
completed, bags = { 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 16, 17, 18 }, { { id = 900 } }
again()
on.chain('raid'):Click()
empty('This chain is finished, so there is no step to do now.')
is(tab.summary.text, 'Alliance raid chain  ·  Chain complete  ·  Opens 2026-10-30T10:00:00Z', 'and so does the header')
assert(tab.check.shown and tab.count.text == '14 of 14 steps' and tab.entry.text == 'Example key: in bags')
assert(on.fold().text.text == 'Steps 1 to 14 done' and #on.steps() == 0)
on.fold().toggle:Click()
on.step(2):Click()
assert(not panel.empty.shown and panel.status.text == 'Step 2 of 14  ·  Done', panel.status.text)
back()
completed = nil
again()
on.chain('raid'):Click()
empty('has not given this character\\'s quest history')
is(on.read():sub(1, 20), '1 Unknown, 2 Unknown', 'no state is made up')
on.step(1):Click()
is(panel.status.text, 'Step 1 of 14  ·  Unknown', 'short enough to be read whole; the top of the page says why')
assert(not tab.bar.shown and tab.count.text == 'Quest history unavailable' and on.fold() == nil)
back()
completed = {}
again()
on.chain('dungeon'):Click()
empty('These quests are for another class. Requires: Warlock.')
is(on.read(), '1 Later, 2 Later, 3 Unknown', 'another class has nothing to pick up')
back()
on.chain('ally'):Click()
assert(panel.name.text == 'Q')
faction = 'Horde'
again()
empty('There are no steps for this character\\'s faction.')
assert(tab.noSteps.shown and #on.steps() == 0 and tab.count.text == 'Faction route unavailable')
faction = 'Alliance'
back()
on.chain('upcoming'):Click()
empty('Everloot has no steps for this chain yet.')
assert(tab.title.text == 'Upcoming raid' and tab.count.text == 'Requirements unverified' and not tab.bar.shown and not tab.entry.shown)
assert(tab.noSteps.shown and #on.steps() == 0 and lines() == 0, 'no steps, no lines')
back()

-- Finished steps whose numbers do not run from one get their count, not a wrong range.
E.AttunementData[6] = { id = 'mixed', name = 'Mixed', kind = 'dungeon', routes = { { faction = 'Both', steps = {
  { id = 31, name = 'A', phase = 'before' }, { id = 32, name = 'C', phase = 'before', allOf = { 34 } },
  { id = 33, name = 'B', phase = 'before', allOf = { 31 } }, { id = 34, name = 'B2', phase = 'before', allOf = { 33 } } } } } }
completed = { 31, 33 }
again()
on.tab('dungeon')
on.chain('mixed'):Click()
is(on.fold().text.text, '2 steps done', 'steps 1 and 3')
is(on.read(), '4 Next, 2 Later', 'the rest keep their numbers')
back()
E.AttunementData[6] = nil

-- Long texts: a cut one shows in full on hover, and a panel longer than its room scrolls.
on.tab('raid')
completed = { 1 }
raid.name = 'A raid with a name far too long for the width that any row of the list can give it'
raid.routes[1].steps[2].name = 'A step with a name far too long for the width of its card, on one line or on two of them'
raid.routes[1].steps[2].instruction = string.rep('Go to the mayor and wait. ', 60)
again()
local function tip(part) GameTooltip.lines = {}; run(part, 'OnEnter'); local t = table.concat(GameTooltip.lines, '|'); run(part, 'OnLeave'); return t end
assert(tip(on.cards()[1]):find(raid.name, 1, true), 'the card')
on.cards()[1]:Click()
assert(not GameTooltip.shown, 'no tooltip is left behind')
assert(tip(tab.head):find(raid.name, 1, true), 'the header')
assert(tip(on.step(2)):find(raid.routes[1].steps[2].name, 1, true) and on.step(2).name.wrap == true, 'a step side by side wraps, and hovers')
assert(on.step(1).name.wrap == false and tip(on.step(1)) == '', 'a name that fits has no hover')
assert(panel.name.text == raid.routes[1].steps[2].name and panel.name.wrap ~= false, 'the panel wraps the whole name')
assert(panel.over > 0 and panel.more.shown and panel.more.text == 'More', 'the panel scrolls')
local clicks = 0
while panel.more.text == 'More' do panel.more:Click(); clicks = clicks + 1; assert(clicks < 50) end
is(panel.scroll.offset, panel.over, 'to its end')
again()
is(panel.scroll.offset, panel.over, 'a refresh stays there')
panel.more:Click()
is(panel.scroll.offset, 0, 'and back to the top')
panel.scroll.scripts.OnMouseWheel(panel.scroll, -1)
assert(panel.scroll.offset > 0, 'the wheel too')
on.step(1):Click()
assert(panel.scroll.offset == 0 and not panel.more.shown, 'another step starts at its top')
assert(next(EverlootDB.records) == nil and EverlootDB.attunements == nil, 'the page records and saves nothing')
""")

# The packaged chains: the groups, their counts and the started ones, and the two raids without an attunement.
lua = fresh("{ installId = 'abcd-1234', records = {} }", api + API + SCREEN, extra=("modules/attunement_data.lua", "modules/attunements.lua"))
lua.execute(view)
lua.execute("""
local E = Everloot
local A = E.Attunements
completed, active = {}, {}
assert(E.Window.Open('attunements'))
local f = E.Window.frame
local tab = f.attunements
local on, panel = screen(tab), tab.panel
local function again() f.scripts.OnUpdate(f, 1) end
local function back() tab.back:Click() end
local C = E.Window.Look.COLORS
local onyxia = on.chain('onyxia')
assert(onyxia.opens.text:find('40-player raid', 1, true) and onyxia.second.text == 'You can start now, from level 48', onyxia.second.text)
is(on.chain('wailing-caverns').second.text, 'You can start now, from level 13', 'Wailing Caverns')
local raids, dungeons = 'onyxia barrow-deeps hyjal-summit', 'wailing-caverns'
local own = { WARLOCK = 'warlock-felsteed warlock-dreadsteed', PALADIN = 'paladin-charger',
  HUNTER = 'hunter-rhokdelar', PRIEST = 'priest-benediction', MAGE = 'mage-wand' }
local classes = { 'warlock-felsteed', 'warlock-dreadsteed', 'paladin-charger', 'hunter-rhokdelar', 'priest-benediction', 'mage-wand' }
local captions = { class = 'My class', raid = 'Raids', dungeon = 'Dungeons', all = 'All' }
local function check(key, chains, heads, count)
  on.tab(key)
  local gotChains, gotHeads = on.all()
  is(tab.shownGroup, key, 'the tab')
  is(gotChains, chains, key)
  if heads then is(gotHeads, heads, key .. ' headings') end
  is(tab.tabs.tabs[key].text, captions[key] .. ' (' .. count .. ')', 'the count')
end
is(tab.shownGroup, 'all', 'a class without a chain opens on All')
check('all', raids .. ' ' .. dungeons .. ' ' .. table.concat(classes, ' '), 'Raids / Dungeons / Other classes', 10)
check('raid', raids, '', 3)
check('dungeon', dungeons, '', 1)
on.tab('class')
local note = shownOf(tab.listParts.note)[1].text.text
assert(note:find('no attunement chain for the Shaman class', 1, true) and note:find('addon update adds it', 1, true), note)
is(tab.tabs.tabs.class.text, 'My class (0)', 'none')
is(tab.footer.text, '10 more chains under Raids, Dungeons and All.', 'where the others are')
-- Each class with a chain opens on its own, and All puts them first.
for token, ids in pairs(own) do
  UnitClass = function() return token, token end
  tab.group = nil
  again()
  is(tab.shownGroup, 'class', token .. ' opens on My class')
  local count = select(2, ids:gsub('%S+', ''))
  check('class', ids, '', count)
  local others = {}
  for _, id in ipairs(classes) do if not (' ' .. ids .. ' '):find(' ' .. id .. ' ', 1, true) then others[#others + 1] = id end end
  check('all', ids .. ' ' .. raids .. ' ' .. dungeons .. ' ' .. table.concat(others, ' '),
    A.CLASS_NAMES[token] .. ', your class / Raids / Dungeons / Other classes', 10)
end
UnitClass = function() return nil end
tab.group = nil
again()
is(tab.shownGroup, 'all', 'an unread class opens on All')
on.tab('class')
assert(shownOf(tab.listParts.note)[1].text.text:find('has not said which class', 1, true))

-- A chain of another class: its number of steps, and the class in its own colour.
RAID_CLASS_COLORS.WARLOCK = { r = 0.53, g = 0.53, b = 0.93 }
UnitClass = function() return 'Shaman', 'SHAMAN' end
on.tab('all')
assert(tab.listDown.shown and isOff(tab.listUp), 'ten chains scroll')
local frames = 0
for _, pool in pairs(tab.listParts) do frames = frames + #pool.list end
assert(frames < 14, 'frames for the rows in view only: ' .. frames)
tab.list.scripts.OnMouseWheel(tab.list, -1)
is(tab.listOffset, 1, 'the wheel scrolls the list')
for _ = 1, 100 do if on.chain('warlock-felsteed') then break end tab.listDown:Click() end
local felsteed = on.chain('warlock-felsteed')
assert(felsteed.first.text == '5 steps' and felsteed.second.text == 'Warlock' and not felsteed.bar.shown and not felsteed.count.shown)
is(hex(felsteed.second.color), '8787ed', 'the class colour')
assert(felsteed.opens.text:find('Strahad', 1, true) and felsteed.icon.path:find('ClassIcon_Warlock', 1, true))
UnitClass = function() return 'Warlock', 'WARLOCK' end
on.tab('class')
felsteed = on.chain('warlock-felsteed')
assert(felsteed.second.text == 'You can start now, from level 40' and felsteed.count.text == '0 of 5 steps')
felsteed:Click()
is(tab.summary.text, 'Warlock chain  ·  You can start now, from level 40', 'the header')
local strahad, giver, middle = on.step(4490).points.TOPLEFT[3], on.step(3631).points.TOPLEFT[3], on.step(4489).points.TOPLEFT[3]
assert(giver > middle and middle > strahad, 'four city givers fork into Strahad')

-- Its five steps share one name, and the last one needs all four before it: said once, and each told apart.
local starters = { 'Zevrost', 'Briarthorn', 'Demisette Cloyce', 'Kaal Soulreaper' }
for i, who in ipairs(starters) do starters[i] = 'Summon Felsteed (' .. who .. ')' end
local rule = '5. Summon Felsteed (Strahad Farsan), once ' .. table.concat(starters, ', ', 1, 3) .. ' and ' .. starters[4] .. ' are done'
for _, id in ipairs({ 3631, 4487, 4488, 4489 }) do
  on.step(id):Click()
  is(tab.panel.after.text, rule, 'one line for what comes after ' .. id)
end
on.step(4490):Click()
is(tab.panel.needs.text, 'After: ' .. table.concat(starters, ', '), 'the same rule on the last step')
completed = { 3631 }
again()
is(tab.panel.status.text, 'Step 5 of 5  ·  Later, not open yet', 'and one of the four does not open it')
completed = { 3631, 4487, 4488, 4489 }
again()
is(tab.panel.status.text, 'Step 5 of 5  ·  Next, can be picked up', 'all four do')
completed = {}
back()

-- A started raid or dungeon also shows under My class, under its own heading, and changes no count.
completed = { 4182 }
again()
local chains, heads = on.all()
is(chains, own.WARLOCK .. ' onyxia', 'the started raid comes after the class chains')
is(heads, 'Raid in progress', 'under its own heading')
is(on.headings()[1].note.text, 'Shown here because you have started it', 'which says why')
is(#on.cards(), 1, 'as the larger card')
is(tab.tabs.tabs.class.text, 'My class (2)', 'and My class counts two')
is(tab.footer.text, '7 more chains under Raids, Dungeons and All.', 'the footer does not count it again')
completed = {}
active = { [4182] = true }
again()
is((on.all()), own.WARLOCK .. ' onyxia', 'a first quest in the quest log is a start')
completed, active = { 6502 }, {}
again()
is((on.all()), own.WARLOCK, 'a finished raid is not in progress')
completed = { E.AttunementData[2].routes[1].steps[1].id }
again()
chains, heads = on.all()
assert(chains == own.WARLOCK .. ' wailing-caverns' and heads == 'Dungeon in progress', chains .. ' / ' .. heads)
completed[2] = 4182
again()
chains, heads = on.all()
assert(chains == own.WARLOCK .. ' onyxia wailing-caverns' and heads == 'Raid and dungeon in progress', chains .. ' / ' .. heads)
UnitClass = function() return 'Shaman', 'SHAMAN' end
again()
is(tab.tabs.tabs.class.text, 'My class (0)', 'a class without a chain still counts none')
is((on.all()), 'onyxia wailing-caverns', 'and sees what it started')
tab.group = nil
again()
is(tab.shownGroup, 'all', 'and still opens on All')
completed = nil
on.tab('class')
is((on.all()), '', 'an unread history starts nothing')
completed = {}

-- The two raids without an attunement say so everywhere, and none is announced as still to open.
on.tab('raid')
for _, clock in ipairs({ 1796857200, 1800000000, false }) do
  now = clock or nil
  time = function() return now end
  again()
  for _, id in ipairs({ 'onyxia', 'barrow-deeps', 'hyjal-summit' }) do
    local row = on.chain(id)
    assert(not (row.opens.text .. row.second.text .. (row.first.text or '')):lower():find('open', 1, true), row.opens.text)
  end
end
now = 1800000000
for _, id in ipairs({ 'barrow-deeps', 'hyjal-summit' }) do
  local row = on.chain(id)
  assert(row.first.shown and row.first.text == 'No attunement needed' and row.second.text == 'Unconfirmed in the game', row.second.text)
  assert(not row.bar.shown and not row.count.shown and not row.check.shown, 'no progress bar')
  run(row, 'OnEnter')
  assert(GameTooltip.shown and table.concat(GameTooltip.lines, '|'):find('Unconfirmed in the game', 1, true), 'and in its hover')
  row:Click()
  assert(not GameTooltip.shown and tab.count.text == 'No attunement needed' and not tab.bar.shown and not tab.check.shown, tab.count.text)
  is(tab.summary.text, 'Raid chain', 'said once')
  is(tab.noSteps.text, 'No attunement needed, so there are no steps.', 'on its page')
  assert(panel.empty.shown and panel.empty.text:find('Unconfirmed in the game', 1, true), panel.empty.text)
  back()
  assert(tab.shownGroup == 'raid' and on.chain('barrow-deeps'), 'Back returns to the tab')
end

-- One chain, the same progress and steps from Raids and from All.
for _, done in ipairs({ 4182, 6502 }) do
  completed = { done }
  again()
  local said = {}
  for _, key in ipairs({ 'raid', 'all' }) do
    on.tab(key)
    local part = on.chain('onyxia')
    local count = part.count.text
    part:Click()
    said[#said + 1] = count .. '|' .. tab.summary.text .. '|' .. tab.count.text .. '|' .. on.read()
    assert(not tab.noSteps.shown and #on.steps() > 0, 'the steps draw')
    back()
  end
  is(said[1], said[2], 'the same chain')
  assert(done ~= 6502 or said[1]:find('Chain complete', 1, true), said[1])
end

-- A step from the catalog, with a map position and without, through the game's own map ids.
completed = {}
on.tab('raid')
on.chain('onyxia'):Click()
is(on.steps()[1].item.quest.id, 4182, 'the Alliance opener heads the steps')
is(panel.where.text, 'Burning Steppes  85.8, 68.9', 'where')
is(panel.from.text, 'Helendis Riverhorn', 'from whom')
assert(panel.labels.todo.text == 'What to do  ·  Talk to' and panel.todo.text:find('Helendis', 1, true), panel.todo.text)
is(panel.level.text, 'Quest level 54  ·  from level 48', 'level')
is(panel.after.text, '2. The True Masters (Helendis Riverhorn)', 'after this, told apart from the other steps of that name')
local waypoint
C_Map = { SetUserWaypoint = function(point) waypoint = point end, CanSetUserWaypointOnMap = function() return true end }
UiMapPoint = { CreateFromCoordinates = function(mapId, x, y) return { map = mapId, x = x, y = y } end }
again()
panel.show:Click()
local opener = E.AttunementData[1].routes[1].steps[1]
assert(waypoint and waypoint.map == opener.mapId and opener.mapId > 1400 and waypoint.x == 0.858, 'the waypoint lands on Helendis')
faction = 'Horde'
again()
assert(on.step(98325) and not on.step(4182), 'the Horde route replaces the Alliance one')
assert(panel.name.text == 'Blood and Thunder' and isOff(panel.show) and panel.note.text == 'No map position recorded yet', panel.note.text)
completed = { 98325, 4903, 4941, 4974, 6566, 6567, 6568, 6569, 6570 }
active = { [6583] = true }
again()
is(on.fold().text.text, 'Steps 1 to 9 done', 'nine finished steps are one row')
is(on.read(), '10 Next, 11 Now, 12 Next, 13 Later, 14 Later, 15 Later', 'the others keep their numbers')
is(panel.status.text, 'Step 11 of 15  ·  Now, in your quest log', 'the panel is on Somnus')
is(panel.after.text, '13. The Test of Skulls, Axtroz, once The Test of Skulls, Scryer, The Test of Skulls, Somnus and '
  .. 'The Test of Skulls, Chronalis are done', 'three skulls come before Axtroz')
local y = on.step(6582).points.TOPLEFT[3]
assert(y == on.step(6583).points.TOPLEFT[3] and y == on.step(6584).points.TOPLEFT[3] and on.step(6585).points.TOPLEFT[3] < y, 'the three skulls share a row')
completed = { 98325, 4903, 4941, 4974, 6566, 6567, 6568, 6569, 6570, 6582, 6583, 6584 }
active = {}
again()
assert(on.fold().text.text == 'Steps 1 to 12 done' and panel.name.text == 'The Test of Skulls, Axtroz')
-- A long chain opens with the step to do in view.
completed = {}
active = { [6602] = true }
back()
on.chain('onyxia'):Click()
assert(on.step(6602) and not isOff(tab.up) and panel.name.text:find('Blood of the Black Dragon', 1, true), 'the last step is in view')
assert(next(EverlootDB.records) == nil and EverlootDB.attunements == nil, 'the page records and saves nothing')

-- Every chain, for both factions and every state of its steps, draws inside the page.
C_Map, UiMapPoint = nil, nil
back()
for _, side in ipairs({ 'Alliance', 'Horde' }) do
  faction = side
  for _, chain in ipairs(E.AttunementData) do
    completed, active = {}, {}
    UnitClass = function() return 'x', chain.start and chain.start.class or 'SHAMAN' end
    local steps = A.Read(chain).steps
    for n = 0, #steps do
      if n > 0 then completed[#completed + 1] = steps[n].quest.id end
      tab.group, tab.listOffset = nil, 0
      tab.page, tab.chain, tab.stepOffset, tab.selected = 'chain', chain, nil, nil
      again()
      assert(not f.note.shown, chain.id .. ' failed: ' .. tostring(f.note.text))
      for _, c in ipairs(on.steps()) do
        local p = c.points.TOPLEFT
        assert(p[2] >= 0 and p[2] + c.width <= 330.01 and p[3] - c.height >= -368, chain.id .. ' step outside its column')
      end
    end
  end
end
""")
print("Attunements: faction routes, prerequisites, the graph, start conditions, the list and the chain page passed")
