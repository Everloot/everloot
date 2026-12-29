"""Run with: uv run --with lupa python addon/tests/attunements_contract.py."""
from pathlib import Path

from window_world import fresh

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
lua.execute((addon / "modules/view_attunements.lua").read_text(encoding="utf-8"))
lua.execute("""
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
raid.unlocks, raid.routes[1].start = 'Example lair', { minLevel = 50 }
E.AttunementData[2].start, E.AttunementData[2].unlocks = { class = 'WARLOCK' }, 'Example dungeon quests'
E.AttunementData[4] = { id = 'ally', name = 'Alliance only', kind = 'raid', routes = {
  { faction = 'Alliance', steps = { { id = 20, name = 'Q', phase = 'before' }, { id = 21, name = 'R', phase = 'before', allOf = { 20 } } } } } }
E.AttunementData[5] = { id = 'gated', name = 'Gated chain', kind = 'raid', start = { requires = { 21 } }, routes = {
  { faction = 'Both', steps = { { id = 22, name = 'S', phase = 'before' } } } } }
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
local steps = raid.routes[1].steps
for id = 10, 18 do steps[#steps + 1] = { id = id, name = 'Follow-up ' .. id, phase = 'after', allOf = { 5 } } end

-- The window: the tab lands on a chooser that says what it is for; a card names the chain, what it unlocks, the
-- progress and whether this character can start it; a click opens the chain as a graph with a pane for the chosen step.
local U = E.Window
faction, completed, bags, equipped, now = 'Alliance', { 1 }, {}, nil, 100
assert(U.frame == nil and U.Open('attunements'), 'the normal sidebar opens the tab')
local f = U.frame
local tab = f.attunements
assert(f.nav.attunements.on.shown and f.subtitle.text == 'Attunements')
assert(tab.page == 'chooser' and tab.chooser.shown and not tab.chainPage.shown, 'the tab lands on the chooser')
assert(tab.purpose.text == 'Pick a chain to see every step, where it is and what to do.', 'the chooser says what it is for')
local cards = tab.cards
assert(cards[1].shown and cards[1].name.text == 'Example raid' and cards[1].unlocks.text == 'Example lair', 'a card names the chain and what it unlocks')
assert(cards[1].progress.text:find('Opens', 1, true) and cards[1].progress.text:find('1 of 14 steps', 1, true), cards[1].progress.text)
assert(cards[1].start.text == 'In progress', cards[1].start.text)
assert(cards[2].name.text == 'Example dungeon' and cards[2].start.text == 'Requires: Warlock', cards[2].start.text)
assert(cards[3].name.text == 'Upcoming raid' and cards[3].progress.text:find('Opens', 1, true) and cards[3].start.text == 'Requirements unverified', cards[3].start.text)
assert(cards[5].name.text == 'Gated chain' and cards[5].start.text == 'Requires a quest first: R', cards[5].start.text)
assert(not cards[6].shown and not tab.cardUp.shown and not tab.cardDown.shown, 'five chains fit the chooser')
assert(tab.shownGroup == 'all', 'a class without a chain opens on All')
completed, level = {}, 42
f.scripts.OnUpdate(f, 1)
assert(cards[1].start.text == 'Starts at level 50, you are 42', 'the card says when this character can start')
level, completed = 60, { 1 }
f.scripts.OnUpdate(f, 1)

cards[1].scripts.OnClick(cards[1])
assert(tab.page == 'chain' and tab.chainPage.shown and not tab.chooser.shown, 'a card opens its chain')
assert(tab.title.text == 'Example raid' and tab.summary.text:find('Opens', 1, true) and tab.summary.text:find('1 of 14 steps', 1, true), tab.summary.text)
assert(tab.entry.text == 'Example key: not in bags')
assert(tab.nextAction.text:find('Next: Way A', 1, true) and tab.nextAction.text:find('+1 more', 1, true), tab.nextAction.text)
local function boxOf(id)
  for _, b in ipairs(tab.boxes) do if b.shown and b.item and b.item.quest.id == id then return b end end
end
local shownBoxes = 0
for _, b in ipairs(tab.boxes) do if b.shown then shownBoxes = shownBoxes + 1 end end
assert(shownBoxes == 14, 'every step of the route has a box: ' .. shownBoxes)
assert(boxOf(1).item.status == 'complete' and boxOf(1).label.text:find('ReadyCheck', 1, true), 'a done step carries the tick')
assert(boxOf(2).item.status == 'next' and boxOf(4).item.status == 'blocked', 'the states follow the quest log')
assert(boxOf(1).point[4] == 14 and boxOf(1).width == 302, 'a lone step spans its row')
assert(boxOf(2).point[4] == 14 and boxOf(3).point[4] == 169 and boxOf(2).point[5] == boxOf(3).point[5], 'two ways sit side by side')
assert(boxOf(4).point[5] < boxOf(2).point[5], 'the join sits under the ways')
local shownLines = 0
for _, l in ipairs(tab.lines) do if l.shown then shownLines = shownLines + 1 end end
assert(shownLines >= 7, 'every prerequisite draws a line: ' .. shownLines)
assert(not tab.down.shown and not tab.up.shown, 'six rows fit the graph')
assert(tab.pane.empty.shown and not tab.pane.name.shown, 'the pane asks for a click first')

boxOf(2).scripts.OnClick(boxOf(2))
assert(tab.selected == 2 and boxOf(2).sel.shown and not boxOf(1).sel.shown, 'the clicked step is marked')
local pane = tab.pane
assert(pane.name.text == 'Way A' and pane.status.text == 'Next', pane.status.text)
assert(pane.where.text == 'First town  41.5, 62.0', pane.where.text)
assert(pane.level.text == 'Quest level 52', pane.level.text)
assert(pane.todoLabel.text == 'What to do  ·  Talk to' and pane.todo.text == 'Talk to the mayor.', pane.todoLabel.text)
assert(pane.needs.text == 'After: First quest', pane.needs.text)
assert(not pane.waypoint.shown and not pane.map.shown, 'no map API, no map buttons')

-- The waypoint: the step's zone is found by name under the Azeroth map, the client sets and tracks the point.
local waypoint, tracked, opened
C_Map = {
  GetMapChildrenInfo = function(id, kind, all) return { { name = 'First town', mapID = 1430 }, { name = 'Stormwind City', mapID = 1453 } } end,
  CanSetUserWaypointOnMap = function(id) return id == 1430 end,
  SetUserWaypoint = function(point) waypoint = point end,
}
UiMapPoint = { CreateFromCoordinates = function(mapId, x, y) return { map = mapId, x = x, y = y } end }
C_SuperTrack = { SetSuperTrackedUserWaypoint = function(on) tracked = on end }
OpenWorldMap = function(id) opened = id end
f.scripts.OnUpdate(f, 1)
assert(pane.waypoint.shown and pane.map.shown, 'a zone the client maps gets both buttons')
pane.waypoint.scripts.OnClick(pane.waypoint)
assert(waypoint and waypoint.map == 1430 and waypoint.x == 0.415 and waypoint.y == 0.62 and tracked == true, 'the waypoint is set and tracked')
assert(pane.note.text == 'Waypoint set on the map.', pane.note.text)
pane.map.scripts.OnClick(pane.map)
assert(opened == 1430, 'Open map goes to the zone')
boxOf(5).scripts.OnClick(boxOf(5))
assert(pane.name.text == 'Final quest' and pane.map.shown and not pane.waypoint.shown, 'Stormwind finds Stormwind City; a map that refuses waypoints keeps only Open map')
assert(pane.needs.text == 'After: First quest  ·  After any of: Way A, Way B', pane.needs.text)
C_Map.CanSetUserWaypointOnMap = function() return true end
f.scripts.OnUpdate(f, 1)
pane.waypoint.scripts.OnClick(pane.waypoint)
assert(waypoint.map == 1453, 'the waypoint lands on the zone found by its name')
C_Map, UiMapPoint, C_SuperTrack, OpenWorldMap = nil, nil, nil, nil

tab.back.scripts.OnClick(tab.back)
assert(tab.page == 'chooser' and tab.chooser.shown and not tab.chainPage.shown and tab.selected == nil, 'Back returns to the chooser')
completed, bags = { 1, 3, 5 }, { { id = 900 } }
f.scripts.OnUpdate(f, 1)
assert(cards[1].start.text == 'Chain complete' and cards[1].progress.text:find('Chain complete', 1, true), cards[1].start.text)
cards[1].scripts.OnClick(cards[1])
assert(tab.summary.text:find('Chain complete', 1, true) and tab.entry.text == 'Example key: in bags')
assert(not tab.nextAction.shown, 'finished chains have no next action')
tab.back.scripts.OnClick(tab.back)
cards[3].scripts.OnClick(cards[3])
assert(tab.title.text == 'Upcoming raid' and tab.summary.text:find('Requirements unverified', 1, true))
assert(tab.graphEmpty.shown and shownBoxes > 0, 'the announced raid shows no steps')
local anyBox = false
for _, b in ipairs(tab.boxes) do if b.shown then anyBox = true end end
assert(not anyBox, 'no step boxes without a route')
assert(next(EverlootDB.records) == nil, 'opening and refreshing the view leaves local capture untouched')
""")

# The actual packaged catalog and the view must agree on the core's global namespace.
lua = fresh("{ installId = 'abcd-1234' }", api, extra=("modules/attunement_data.lua", "modules/attunements.lua"))
lua.execute((addon / "modules/view_attunements.lua").read_text(encoding="utf-8"))
lua.execute("""
local E = Everloot
assert(E.Window.Open('attunements'))
local f = E.Window.frame
local tab = f.attunements
assert(tab.cards[1].name.text:find('Onyxia', 1, true) and tab.cards[1].unlocks.text:find('40-player raid', 1, true), tab.cards[1].unlocks.text)
assert(tab.cards[1].start.text == 'You can start now, from level 48', tab.cards[1].start.text)
assert(tab.cards[2].name.text == 'Wailing Caverns' and tab.cards[2].start.text == 'You can start now, from level 13', tab.cards[2].start.text)
-- A shaman has no chain, so the page opened on All. The four groups count what they show.
local want = {
  class = {}, raid = { 'onyxia', 'barrow-deeps', 'hyjal-summit' }, dungeon = { 'wailing-caverns' },
  all = { 'onyxia', 'wailing-caverns', 'barrow-deeps', 'hyjal-summit', 'warlock-felsteed', 'warlock-dreadsteed',
    'paladin-charger', 'hunter-rhokdelar', 'priest-benediction', 'mage-wand' },
}
local captions = { class = 'My class', raid = 'Raids', dungeon = 'Dungeons', all = 'All' }
-- Every chain a group shows, read off the cards while the page scrolls to its end.
local function shownChains()
  local seen, list = {}, {}
  while tab.cardUp.shown do tab.cardUp.scripts.OnClick(tab.cardUp) end
  while true do
    for _, card in ipairs(tab.cards) do
      if card.shown and not seen[card.chain.id] then seen[card.chain.id] = true; list[#list + 1] = card.chain.id end
    end
    if not tab.cardDown.shown then break end
    tab.cardDown.scripts.OnClick(tab.cardDown)
  end
  while tab.cardUp.shown do tab.cardUp.scripts.OnClick(tab.cardUp) end
  return list
end
local function group(key) tab.groups[key].scripts.OnClick(tab.groups[key]) end
local function check(expected)
  for key, ids in pairs(expected) do
    group(key)
    local list = shownChains()
    assert(tab.shownGroup == key and table.concat(list, ' ') == table.concat(ids, ' '), key .. ': ' .. table.concat(list, ' '))
    assert(tab.groups[key].text == captions[key] .. ' (' .. #list .. ')', tab.groups[key].text)
    assert(tab.empty.shown == (#list == 0), key .. ': the empty line shows only for an empty group')
  end
end
assert(tab.shownGroup == 'all', 'a class without a chain opens on All')
check(want)
group('class')
assert(tab.empty.text:find('no attunement chain for the Shaman class', 1, true) and tab.empty.text:find('addon update adds it', 1, true), tab.empty.text)
-- Each class with a chain sees its own under My class and nobody else's.
local own = { WARLOCK = { 'warlock-felsteed', 'warlock-dreadsteed' }, PALADIN = { 'paladin-charger' },
  HUNTER = { 'hunter-rhokdelar' }, PRIEST = { 'priest-benediction' }, MAGE = { 'mage-wand' } }
for token, ids in pairs(own) do
  UnitClass = function() return token, token end
  want.class = ids
  check(want)
  tab.group = nil
  f.scripts.OnUpdate(f, 1)
  assert(tab.shownGroup == 'class', token .. ' opens on My class')
end
UnitClass = function() return nil end
f.scripts.OnUpdate(f, 1)
assert(tab.shownGroup == 'all', 'an unread class opens on All')
group('class')
assert(tab.empty.shown and tab.empty.text:find('has not said which class', 1, true), tab.empty.text)

-- The two raids without an attunement say so, on the card, in its hover and on their page, and none is announced as
-- still to open: not before the clock is readable either.
GameTooltip = { lines = {}, SetOwner = function(self) self.lines = {} end, Show = function(self) self.shown = true end,
  Hide = function(self) self.shown = false end, AddLine = function(self, text) table.insert(self.lines, text) end }
UnitClass = function() return 'Shaman', 'SHAMAN' end
group('raid')
for _, clock in ipairs({ 1796857200, 1800000000, false }) do
  now = clock or nil
  time = function() return now end
  f.scripts.OnUpdate(f, 1)
  for i = 1, 3 do
    assert(not (tab.cards[i].progress.text .. tab.cards[i].unlocks.text):lower():find('open', 1, true), tab.cards[i].progress.text)
  end
  for i = 2, 3 do assert(tab.cards[i].start.text == 'No attunement needed' and tab.cards[i].progress.text == '', tab.cards[i].start.text) end
end
now = 1800000000
tab.cards[2].scripts.OnEnter(tab.cards[2])
assert(GameTooltip.shown and GameTooltip.lines[1] == 'The Barrow Deeps' and table.concat(GameTooltip.lines, '|'):find('Unconfirmed', 1, true), table.concat(GameTooltip.lines, '|'))
tab.cards[2].scripts.OnClick(tab.cards[2])
assert(not GameTooltip.shown and tab.title.text == 'The Barrow Deeps' and tab.summary.text == 'No attunement needed', tab.summary.text)
assert(tab.graphEmpty.shown and tab.graphEmpty.text == 'No attunement needed, so there are no steps.', tab.graphEmpty.text)
tab.back.scripts.OnClick(tab.back)
assert(tab.shownGroup == 'raid' and tab.cards[2].name.text == 'The Barrow Deeps', 'Back returns to the group')
tab.cards[1].scripts.OnEnter(tab.cards[1])
assert(GameTooltip.lines[2] == E.AttunementData[1].unlocks, 'the hover carries the whole line')
-- One chain, the same progress and steps from Raids and from All; done is done in both.
for _, done in ipairs({ { 4182 }, { 6502 } }) do
  completed = done
  local seen = {}
  for _, key in ipairs({ 'raid', 'all' }) do
    group(key)
    local card = tab.cards[1]
    local said = card.progress.text .. '|' .. card.start.text
    card.scripts.OnClick(card)
    seen[#seen + 1] = said .. '|' .. tab.summary.text .. '|' .. #E.Attunements.Read(tab.chain).steps
    assert(not tab.graphEmpty.shown and tab.pane.empty.text:find('Click a step', 1, true), 'the steps draw')
    tab.back.scripts.OnClick(tab.back)
  end
  assert(seen[1] == seen[2] and (done[1] ~= 6502 or seen[1]:find('Chain complete', 1, true)), seen[1] .. ' / ' .. seen[2])
end
completed, GameTooltip = { 1 }, nil
assert(E.Attunements.Group('class')[1] == nil and EverlootDB.attunements == nil, 'the groups save nothing')
group('all')
-- The class chains: a shaman sees whose they are; the chooser scrolls to reach them.
UnitClass = function() return 'Shaman', 'SHAMAN' end
assert(tab.cardDown.shown, 'ten chains scroll the chooser')
tab.cardDown.scripts.OnClick(tab.cardDown)
local felsteed
for _, card in ipairs(tab.cards) do if card.shown and card.name.text == 'Felsteed (Warlock)' then felsteed = card end end
assert(felsteed and felsteed.start.text == 'Requires: Warlock' and felsteed.unlocks.text:find('Strahad', 1, true), 'a class chain says whose it is')
UnitClass = function() return 'Warlock', 'WARLOCK' end
f.scripts.OnUpdate(f, 1)
assert(felsteed.start.text == 'You can start now, from level 40', felsteed.start.text)
felsteed.scripts.OnClick(felsteed)
local function boxOf(id)
  for _, b in ipairs(tab.boxes) do if b.shown and b.item and b.item.quest.id == id then return b end end
end
assert(boxOf(4490) and boxOf(4490).item.row == 3 and boxOf(3631).item.row == 1 and boxOf(4489).item.row == 2, 'four city givers fork into Strahad')
tab.back.scripts.OnClick(tab.back)
tab.cardUp.scripts.OnClick(tab.cardUp)
tab.cards[1].scripts.OnClick(tab.cards[1])
assert(tab.title.text:find('Onyxia', 1, true))
assert(boxOf(4182) and boxOf(4182).item.row == 1, 'the Alliance opener heads the graph')
boxOf(4182).scripts.OnClick(boxOf(4182))
assert(tab.pane.todoLabel.text == 'What to do  ·  Talk to' and tab.pane.todo.text:find('Helendis', 1, true), tab.pane.todo.text)
assert(tab.pane.where.text:find('Burning Steppes  85.8, 68.9  Helendis Riverhorn', 1, true), tab.pane.where.text)
assert(tab.pane.level.text == 'Quest level 54  ·  from level 48', tab.pane.level.text)
-- A waypoint straight from the catalog's map id, no zone lookup needed.
local waypoint
C_Map = { SetUserWaypoint = function(point) waypoint = point end, CanSetUserWaypointOnMap = function() return true end }
UiMapPoint = { CreateFromCoordinates = function(mapId, x, y) return { map = mapId, x = x, y = y } end }
f.scripts.OnUpdate(f, 1)
assert(tab.pane.waypoint.shown, 'the data gives the step a map')
tab.pane.waypoint.scripts.OnClick(tab.pane.waypoint)
local opener = E.AttunementData[1].routes[1].steps[1]
assert(waypoint and waypoint.map == opener.mapId and opener.mapId > 1400 and waypoint.x == 0.858, 'the waypoint lands on Helendis')
C_Map, UiMapPoint = nil, nil
faction = 'Horde'
f.scripts.OnUpdate(f, 1)
assert(boxOf(98325) and not boxOf(4182), 'the Horde route replaces the Alliance one')
assert(tab.down.shown and not tab.up.shown, 'fifteen Horde steps scroll')
completed = { 98325, 4903, 4941, 4974, 6566, 6567, 6568, 6569, 6570 }
active = { [6583] = true }
f.scripts.OnUpdate(f, 1)
assert(tab.nextAction.text:find('In progress: The Test of Skulls, Somnus', 1, true))
assert(tab.nextAction.text:find('+2 more', 1, true), 'parallel skull targets remain visible in the count')
assert(not boxOf(6582), 'the skulls sit below the rows in view until the page scrolls')
tab.back.scripts.OnClick(tab.back)
tab.cards[1].scripts.OnClick(tab.cards[1])
assert(boxOf(6582) and tab.up.shown and not boxOf(98325), 'a chain opens scrolled to its first step to do')
assert(boxOf(6582).item.row == boxOf(6583).item.row and boxOf(6583).item.row == boxOf(6584).item.row, 'the three skulls share a row')
assert(boxOf(6585).item.row == boxOf(6582).item.row + 1, 'Axtroz follows the three skulls')
completed = { 98325, 4903, 4941, 4974, 6566, 6567, 6568, 6569, 6570, 6582, 6583, 6584 }
active = {}
f.scripts.OnUpdate(f, 1)
assert(tab.nextAction.text:find('Next: The Test of Skulls, Axtroz', 1, true), 'Axtroz is next when all three skulls are done')
""")
print("Attunements: faction routes, prerequisites, the graph, start conditions, the chooser and the chain page passed")
