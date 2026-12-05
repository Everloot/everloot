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
      { id = 2, name = 'Way A', phase = 'before', allOf = { 1 }, location = 'First town' },
      { id = 3, name = 'Way B', phase = 'before', allOf = { 1 }, minLevel = 55 },
      { id = 4, name = 'Detour', phase = 'inside', allOf = { 2, 3 } },
      { id = 5, name = 'Final quest', phase = 'after', allOf = { 1 }, anyOf = { 2, 3 } },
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
local steps = raid.routes[1].steps
for id = 10, 18 do steps[#steps + 1] = { id = id, name = 'Follow-up ' .. id, phase = 'after', allOf = { 5 } } end

local U = E.Window
faction, completed, bags, equipped, now = 'Alliance', { 1 }, {}, nil, 100
assert(U.frame == nil and U.Open('attunements'), 'the normal sidebar opens the tab')
local f = U.frame
local tab = f.attunements
assert(f.nav.attunements.on.shown and f.subtitle.text == 'Attunements')
assert(tab.title.text == 'Example raid' and tab.summary.text:find('Opens', 1, true))
assert(tab.entry.text == 'Example key: not in bags')
assert(tab.nextAction.text:find('Next: Way A', 1, true) and tab.nextAction.text:find('+1 more', 1, true), tab.nextAction.text)
assert(tab.rows[1].title.text == 'Before the run' and tab.rows[2].status.text == 'Complete')
assert(tab.rows[3].status.text == 'Next' and tab.rows[3].detail.text == 'First town')
for _ = 1, 6 do
  if not tab.down.shown then break end
  tab.down.scripts.OnClick(tab.down)
end
assert(tab.up.shown and tab.rows[10].title.text == 'Follow-up 18', 'scrolling reaches the end of the route')
completed, bags = { 1, 3, 5 }, { { id = 900 } }
f.scripts.OnUpdate(f, 1)
assert(tab.summary.text:find('Chain complete', 1, true) and tab.entry.text == 'Example key: in bags')
assert(not tab.nextAction.shown, 'finished chains have no next action')
tab.nextChain.scripts.OnClick(tab.nextChain)
assert(tab.title.text == 'Example dungeon' and tab.rows[2].title.text == 'Independent pickup')
assert(tab.rows[2].status.text == 'Next' and tab.rows[3].status.text == 'Next')
assert(not tab.entry.shown, 'the dungeon has no entry item')
tab.nextChain.scripts.OnClick(tab.nextChain)
assert(tab.title.text == 'Upcoming raid' and tab.summary.text:find('Requirements unverified', 1, true))
assert(not tab.rows[1].shown and not tab.nextChain.shown, 'the announced raid has no implied requirements')
assert(next(EverlootDB.records) == nil, 'opening and refreshing the view leaves local capture untouched')
""")

# The actual packaged catalog and the view must agree on the core's global namespace.
lua = fresh("{ installId = 'abcd-1234' }", api, extra=("modules/attunement_data.lua", "modules/attunements.lua"))
lua.execute((addon / "modules/view_attunements.lua").read_text(encoding="utf-8"))
lua.execute("""
local E = Everloot
assert(E.Window.Open('attunements'))
assert(E.Window.frame.attunements.title.text:find('Onyxia', 1, true))
assert(E.Window.frame.attunements.rows[2].title.text == 'Dragonkin Menace')
faction = 'Horde'
E.Window.frame.scripts.OnUpdate(E.Window.frame, 1)
assert(E.Window.frame.attunements.rows[2].title.text == 'Blood and Thunder')
local f = E.Window.frame
completed = { 98325, 4903, 4941, 4974, 6566, 6567, 6568, 6569, 6570 }
active = { [6583] = true }
f.scripts.OnUpdate(f, 1)
assert(f.attunements.nextAction.text:find('In progress: The Test of Skulls, Somnus', 1, true))
assert(f.attunements.nextAction.text:find('+2 more', 1, true), 'parallel skull targets remain visible in the count')
completed = { 98325, 4903, 4941, 4974, 6566, 6567, 6568, 6569, 6570, 6582, 6583, 6584 }
active = {}
f.scripts.OnUpdate(f, 1)
assert(f.attunements.nextAction.text:find('Next: The Test of Skulls, Axtroz', 1, true), 'Axtroz appears before scrolling when all three skulls are done')
""")
print("Attunements: faction routes, prerequisites, live quest and bag states, and the normal sidebar passed")
