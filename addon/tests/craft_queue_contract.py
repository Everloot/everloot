"""Run with: uv run --with lupa --with jsonschema python addon/tests/craft_queue_contract.py

The Craft queue page (modules/view_craft_queue.lua) over the saved recipe plans of modules/crafting_plan.lua: its
order, its counts and removal, and one combined list of materials checked against this character's bags.
"""
import re

from window_world import fresh, root

toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert toc.index("view_craft_queue.lua") < toc.index("view_professions.lua"), "the Professions view builds the page"
source = (root / "modules" / "view_craft_queue.lua").read_text(encoding="utf-8")
for call in ("CraftRecipe", "PlaceBid", "ConfirmCommoditiesPurchase", "StartCommoditiesPurchase", "PostItem",
             "PickupContainerItem", "UseContainerItem", "BuyMerchantItem", "CancelAuction", "EverlootDB", "E:Store"):
    assert call not in source, f"the page only reads and plans: {call}"

EXTRA = ("modules/inventory.lua", "modules/crafting_plan.lua", "modules/crafting_history.lua", "modules/shopping.lua")
API = """
clock = 0
GetTime = function() return clock end
GetBuildInfo = function() return '1.60.1', '71139' end
guid = 'Player-1-0000000A'
UnitGUID = function(unit) if unit == 'player' then return guid end end
IsShiftKeyDown = function() return shift end
C_Item = { GetItemNameByID = function(id) return names[id] end, RequestLoadItemDataByID = function() end }
names = { [10] = 'Linen', [11] = 'Thread', [12] = 'Bolt', [13] = 'Shirt', [14] = 'Robe', [15] = 'Dye', [16] = 'Mooncloth' }
bag = {}
bagFails = false
C_Container = {
  GetContainerNumSlots = function(i) if bagFails then error('not now') end return i == 0 and 16 or 0 end,
  GetContainerItemInfo = function(b, s) if b == 0 and bag[s] then return { itemID = bag[s][1], stackCount = bag[s][2] } end end,
  GetContainerItemID = function(b, s) if b == 0 and bag[s] then return bag[s][1] end end,
}
tip = {}
GameTooltip = { SetOwner = function() tip = {} end, AddLine = function(_, s) tip[#tip + 1] = s end, Show = function() end,
  Hide = function() end, IsOwned = function() return false end }
"""

# The whole test world: Lua helpers shared by every case. Prices are this install's own scan of the open market.
SETUP = """
E = Everloot
U, CP, V = E.Window, E.CraftingPlan, E.CraftQueueView
function near(a, b, m) assert(a == b, (m or '') .. ': got ' .. tostring(a) .. ', want ' .. tostring(b)) end
function learn(key, extra)
  local r = {
    [100] = { recipeId = 100, learned = true, name = 'Bolt', itemId = 12, minimum = 1, maximum = 1, reagents = { { itemId = 10, count = 2 } } },
    [101] = { recipeId = 101, learned = true, name = 'Shirt', itemId = 13, minimum = 1, maximum = 1,
      reagents = { { itemId = 12, count = 2 }, { itemId = 11, count = 1 } } },
    [102] = { recipeId = 102, learned = true, name = 'Robe', itemId = 14, minimum = 1, maximum = 1,
      reagents = { { itemId = 12, count = 3 }, { itemId = 11, count = 2 }, { itemId = 15, count = 1 } } },
    [103] = { recipeId = 103, learned = true, name = 'Weave', itemId = 16, minimum = 1, maximum = 1, reagents = { { itemId = 10, count = 4 } } },
  }
  for id, one in pairs(extra or {}) do r[id] = one end
  assert(CP.ReplaceKnown(key, 197, r, true))
end
prices = { [10] = 5, [11] = 7, [12] = 30, [13] = 200, [14] = 100 }
E.CraftingSources.Choice = function() return 'everloot', false end
E.CommunityPrice = function(_, _, id) return prices[id] and { market = prices[id], day = '2026-10-30' } or nil end
E.RECIPE_COOLDOWNS = { build = '1.60.1.71139', covered = { 100, 101, 102 }, limited = { [103] = { ms = 345600000, category = 1 } }, encrypted = {} }
KEY = E.CharacterKey()
learn(KEY)
function open()
  U.Open('professions')
  p = EverlootWindow.professions
  if p.mode ~= 'queue' then
    if p.mode ~= 'list' then p.nav.scripts.OnClick() end
    near(p.nav.text, 'Craft queue'); p.nav.scripts.OnClick()
  end
  near(p.mode, 'queue')
  q = p.queue
end
function click(b) b.scripts.OnClick(b) end
function order() local out = {}; for _, e in ipairs(CP.Queue(E.CharacterKey()).entries) do out[#out + 1] = e.recipeId end return table.concat(out, ',') end
function shown() local out = {}; for _, r in ipairs(q.queueRows) do if r.shown then out[#out + 1] = r.name.text .. '=' .. r.count.text end end return table.concat(out, ',') end
function gather(name) for _, r in ipairs(q.gatherRows) do if r.shown and r.name.text == name then return r end end end
function cells(name) local r = assert(gather(name), 'no row for ' .. name)
  return table.concat({ r.needed.text, r.have.text, r.missing.text, r.unit.text, r.cost.text }, '|') end
function c(n) return U.MoneyShort(n) end
function plan(id, n) local r = CP.Put(E.CharacterKey(), nil, id, n); assert(r.ok, r.said) end
"""


def world(saved: str = "nil"):
    lua = fresh(saved, API, True, EXTRA + ("modules/recipe_cooldown_data.lua",))
    # The page and the Professions view load again after the planner: the shared world's list has no page file.
    for file in ("modules/view_craft_queue.lua", "modules/view_professions.lua"):
        lua.execute((root / file).read_text(encoding="utf-8"))
    lua.execute(SETUP)
    return lua


def dump(lua) -> str:
    """The saved file as Lua source, for a reload."""
    return lua.execute("""
    local function out(v)
      if type(v) ~= 'table' then return type(v) == 'string' and string.format('%q', v) or tostring(v) end
      local parts = {}
      for k, x in pairs(v) do parts[#parts + 1] = '[' .. out(k) .. ']=' .. out(x) end
      return '{' .. table.concat(parts, ',') .. '}'
    end
    return out(EverlootDB)""")


# Empty queue; old plans without an order; the page reads them and writes nothing.
lua = world()
lua.execute("""
open()
near(shown(), ''); assert(q.message.text:find('No recipe plans', 1, true), q.message.text)
click(q.gatherTab); assert(q.message.text:find('No recipe plans', 1, true)); click(q.queueTab)
plan(102, 1); plan(100, 4); plan(101, 2)
local before = {}
for id, e in pairs(EverlootDB.craftingPlans[KEY].recipes) do before[id] = e; assert(e.order == nil) end
local revision = CP.revision
open(); click(q.gatherTab); click(q.queueTab)
near(shown(), 'Bolt=4,Shirt=2,Robe=1', 'no saved order: by recipe ID')
for id, e in pairs(EverlootDB.craftingPlans[KEY].recipes) do assert(before[id] == e and e.order == nil, 'viewing changes no plan') end
near(CP.revision, revision, 'viewing changes no plan')

-- Cost and profit. Bolt 4 crafts: 8 linen at 5. Shirt 2: 4 bolts at 30 and 2 thread at 7; it sells for 200 less 5%.
near(q.queueRows[1].cost.text, c(40)); near(q.queueRows[2].cost.text, c(134))
near(q.queueRows[2].profit.text, c(380 - 134))
near(q.queueRows[3].cost.text, '', 'dye has no price: the cost is blank'); near(q.queueRows[3].profit.text, '')
-- One craft bought whole is what the profession window's Evaluate shows.
near(q.queueRows[2].data.each, 67)
q.queueRows[2].scripts.OnEnter(q.queueRows[2])
assert(table.concat(tip, '\\n'):find('One craft with every reagent bought: ' .. U.Money(67), 1, true))
q.queueRows[3].scripts.OnEnter(q.queueRows[3]); assert(tip[2]:find('unknown', 1, true))

-- Reorder.
assert(not q.queueRows[1].up.shown and q.queueRows[1].down.shown and q.queueRows[3].up.shown and not q.queueRows[3].down.shown)
revision = CP.revision
click(q.queueRows[3].up); near(shown(), 'Bolt=4,Robe=1,Shirt=2')
click(q.queueRows[1].down); near(shown(), 'Robe=1,Bolt=4,Shirt=2')
near(CP.revision, revision, 'the order changes no need')
near(CP.Move(KEY, 102, -1), false); near(CP.Move(KEY, 101, 1), false); near(CP.Move(KEY, 999, 1), false); near(CP.Move(KEY, 102, 2), false)
near(CP.Move(nil, 102, 1), false)
near(CP.Plans(KEY).entries[1].recipeId, 100, 'every other reader keeps recipe ID order')
-- A changed count keeps its place; a new plan comes last.
click(q.queueRows[2].plus); near(shown(), 'Robe=1,Bolt=5,Shirt=2')
plan(103, 1); open(); near(shown(), 'Robe=1,Bolt=5,Shirt=2,Weave=1')
""")

# Reload: the order is in the saved file; a damaged order is read as none.
again = world(dump(lua))
again.execute("""
near(order(), '102,100,101,103')
open(); near(shown(), 'Robe=1,Bolt=5,Shirt=2,Weave=1')
EverlootDB.craftingPlans[KEY].recipes[102].order = 'first'
EverlootDB.craftingPlans[KEY].recipes[100].order = -3
near(order(), '101,100,102,103')
""")

# Counts, their limits, and removal.
lua.execute("""
local first = q.queueRows[1]
click(first.less); near(CP.Queue(KEY).entries[1].crafts, 1, 'never below one: Remove is its own button')
assert(not q.message.text:find('Not saved', 1, true), q.message.text)
shift = true; click(first.plus); near(first.count.text, '11'); click(first.less); near(first.count.text, '1'); shift = false
plan(101, 9990); open()
near(q.queueRows[3].count.text, '9,990')
shift = true; click(q.queueRows[1].plus); shift = false
near(q.queueRows[1].count.text, '1', 'over 9,999 in all is refused'); assert(q.message.text:find('9,999 crafts', 1, true), q.message.text)
click(q.queueTab); assert(not q.message.text:find('Not saved', 1, true), 'the refusal goes with the next click')
plan(101, 2); open()
-- Remove asks once; the question lapses.
click(q.queueRows[1].remove); near(q.queueRows[1].remove.text, 'Sure?'); near(order(), '102,100,101,103')
clock = 6; q.page.scripts.OnUpdate(q.page, 1); near(q.queueRows[1].remove.text, 'Remove')
local draws, real = 0, V.Refresh; V.Refresh = function(...) draws = draws + 1; return real(...) end
q.page.scripts.OnUpdate(q.page, 1); near(draws, 0, 'a lapsed question is forgotten'); V.Refresh = real
click(q.queueRows[1].remove); near(order(), '102,100,101,103', 'a late second click only asks again')
click(q.queueRows[2].remove); near(q.queueRows[1].remove.text, 'Remove'); near(q.queueRows[2].remove.text, 'Sure?')
click(q.queueRows[1].remove); clock = 7; click(q.queueRows[1].remove)
near(order(), '100,101,103'); near(shown(), 'Bolt=5,Shirt=2,Weave=1')
""")

# Gather: shared materials, bags counted once, a missing price, a vendor item.
lua = world()
lua.execute("""
plan(101, 2); plan(102, 1); plan(100, 1)
bag = { { 12, 3 }, { 11, 50 }, { 12, 1 } }
open(); click(q.gatherTab)
near(q.stock.text, "Stock counted: This character's bags"); near(q.route.text, 'Materials: buy all')
near(cells('Bolt'), '7|4|3|' .. c(30) .. '|' .. c(90), 'one row over two plans, bags taken once')
near(cells('Thread'), '4|50|0|' .. c(7) .. '|' .. c(0))
near(cells('Linen'), '2|0|2|' .. c(5) .. '|' .. c(10), 'read bags without the item are a real zero')
near(cells('Dye'), '1|0|1||', 'no price: a blank cost')
near(q.message.text, 'Cost of the priced materials only: ' .. U.Money(100) .. '. Leaves out 1 row with no current price.')
near(gather('Dye').tag.text, '')
-- A vendor sells it, and its price is unknown until this character saw it.
E.ProfessionLevelingData = { professions = { { vendorBuyCopper = { [15] = 999 } } } }
""")
vendor = world(dump(lua))
vendor.execute("""
E.ProfessionLevelingData = { professions = { { vendorBuyCopper = { [15] = 999 } } } }
open(); click(q.gatherTab)
near(gather('Dye').tag.text, 'vendor'); near(cells('Dye'), '1|0|1||', 'the data file marks it and never prices it')
gather('Dye').scripts.OnEnter(gather('Dye')); assert(table.concat(tip, ' '):find('You have not seen the price lately', 1, true))
unitEvidence({ [15] = 50, [10] = 9 }); q.page.scripts.OnUpdate(q.page, 31)
near(cells('Dye'), '1|0|1|' .. c(50) .. '|' .. c(50))
near(gather('Linen').tag.text, 'vendor', 'seen at a vendor, though the auction house asks less')
near(gather('Linen').unit.text, c(5)); near(gather('Bolt').tag.text, '')
""")

# An old auction price is not a current one, though the price file was built today. The day is 30 October.
stale = world()
stale.execute("""
now = E.DayNumber('2026-10-30') * 86400 + 36000
local days = { [10] = '2026-10-20', [12] = '2026-10-28', [11] = '2026-10-27' }
E.CommunityPrice = function(_, _, id) return prices[id] and { market = prices[id], day = days[id] or '2026-10-30' } or nil end
plan(101, 1); plan(100, 1)
open(); q.queueRows[2].scripts.OnEnter(q.queueRows[2])
assert(table.concat(tip, ' '):find('Some of these prices are old', 1, true), 'the thread in this row is old')
click(q.gatherTab)
near(cells('Bolt'), '2|0|2|' .. c(30) .. '|' .. c(60), 'two days old still counts')
near(cells('Thread'), '1|0|1||', 'three days old does not'); near(cells('Linen'), '2|0|2||', 'nor ten')
near(q.message.text, 'Cost of the priced materials only: ' .. U.Money(60) .. '. Leaves out 2 rows with no current price.')
gather('Linen').scripts.OnEnter(gather('Linen')); assert(table.concat(tip, ' '):find('No current price', 1, true))
-- The vendor's price this character saw stands in, also when it is above the old auction price.
unitEvidence({ [10] = 9 }); open()
near(cells('Linen'), '2|0|2|' .. c(9) .. '|' .. c(18))
-- This character's own fresh scan of the same house does too; another house's does not.
local scan = { at = now - 60, scanAt = now - 60, house = E:MarketHouse(), items = { [11] = { 1, 1, 1, 1, 6 } } }
E.OwnScan = function() return scan end
open(); near(cells('Thread'), '1|0|1|' .. c(6) .. '|' .. c(6))
near(q.message.text, 'Cost of what is missing: ' .. U.Money(84) .. '.')
scan.house = 'Another'; open(); near(cells('Thread'), '1|0|1||', 'another house')
scan.house, scan.at = E:MarketHouse(), now - 90000; open(); near(cells('Thread'), '1|0|1||', 'a scan over a day old')
""")

# The total: unknown when no missing material has a price, zero only when nothing has to be bought.
bare = world()
bare.execute("""
prices = {}
plan(101, 1); open(); click(q.gatherTab)
near(cells('Bolt'), '2|0|2||')
near(q.message.text, 'Cost of what is missing: unknown. No current price for 2 rows.')
near(V.Gather(KEY, U.CraftContext(E.CurrentAuctionMarket(), E:MarketHouse()), { counts = {} }).total, nil)
bag = { { 12, 2 } }; q.page.scripts.OnUpdate(q.page, 1)
near(q.message.text, 'Cost of what is missing: unknown. No current price for 1 row.')
bag = { { 12, 2 }, { 11, 1 } }; q.page.scripts.OnUpdate(q.page, 1)
near(q.message.text, 'Cost of what is missing: ' .. U.Money(0) .. '.', 'everything is in the bags')
""")

# Bags: unreadable is blank and never zero, empty is zero, and the page follows them while open.
lua.execute("""
bagFails = true; q.page.scripts.OnUpdate(q.page, 1)
near(cells('Bolt'), '7|||' .. c(30) .. '|', 'needed stands, the rest is blank')
near(cells('Dye'), '1||||')
assert(q.message.text:find('Your bags cannot be read now', 1, true) and not q.message.text:find('Cost of', 1, true))
bagFails, bag = false, {}; q.page.scripts.OnUpdate(q.page, 1)
near(cells('Bolt'), '7|0|7|' .. c(30) .. '|' .. c(210))
bag = { { 12, 6 } }
q.page.scripts.OnUpdate(q.page, 0.4); near(gather('Bolt').have.text, '0', 'once a second')
q.page.scripts.OnUpdate(q.page, 0.7); near(cells('Bolt'), '7|6|1|' .. c(30) .. '|' .. c(30))
local draws = 0
local real = V.Refresh; V.Refresh = function(...) draws = draws + 1; return real(...) end
for _ = 1, 5 do q.page.scripts.OnUpdate(q.page, 1) end
near(draws, 0, 'nothing changed: nothing is drawn')
q.page.scripts.OnUpdate(q.page, 26); near(draws, 1, 'a price can age')
V.Refresh = real
local bags = E.Inventory; E.Inventory = nil
q.page.scripts.OnUpdate(q.page, 1); near(cells('Bolt'), '7|||' .. c(30) .. '|'); E.Inventory = bags
""")

# Materials a known recipe makes follow the saved choice, with the planner's own cooldown and unknown-recipe rules.
lua = world()
lua.execute("""
plan(101, 2)
CP.SetStrategy(KEY, 'cheapest'); bag = { { 12, 1 } }
open()
near(q.route.text, 'Materials: cheapest of buying and making')
near(q.queueRows[1].cost.text, c(54), 'four bolts from eight linen, and two thread')
near(q.queueRows[1].profit.text, c(380 - 54), 'profit uses the same material cost')
near(q.queueRows[1].data.each, 67, 'the profession window still shows the bought price')
click(q.gatherTab)
near(cells('Bolt'), '4|1|3|' .. c(30) .. '|', 'made, so it costs nothing itself'); near(gather('Bolt').tag.text, 'you make it')
near(cells('Linen'), '6|0|6|' .. c(5) .. '|' .. c(30)); near(gather('Linen').tag.text, '')
near(q.message.text, 'Cost of what is missing: ' .. U.Money(44) .. '.', 'a made row is not a missing price')
prices[12] = 9; q.page.scripts.OnUpdate(q.page, 31)
assert(gather('Linen') == nil, 'cheaper to buy: no linen'); near(cells('Bolt'), '4|1|3|' .. c(9) .. '|' .. c(27))
prices[12] = 30
-- A cooldown recipe is never assumed to be ready.
learn(KEY, { [104] = { recipeId = 104, learned = true, name = 'Cape', itemId = 17, minimum = 1, maximum = 1, reagents = { { itemId = 16, count = 1 } } } })
plan(104, 1); prices[16] = 900; open(); click(q.gatherTab)
near(cells('Mooncloth'), '1|0|1|' .. c(900) .. '|' .. c(900)); near(gather('Mooncloth').tag.text, '')
-- An unlearned recipe is no route: another character has the same plans without knowing Bolt.
-- A plan whose reagents are not all known has no cost, and the list says it leaves it out.
learn(KEY, { [105] = { recipeId = 105, learned = true, name = 'Puzzle', itemId = 18, minimum = 1, maximum = 1 } })
local r = CP.Put(KEY, nil, 105, 1); assert(r.ok and r.partial)
open(); assert(q.message.text:find('1 recipe with reagents not all known is not in this list.', 1, true), q.message.text)
click(q.queueTab); near(q.queueRows[3].name.text, 'Puzzle'); near(q.queueRows[3].cost.text, ''); near(q.queueRows[3].profit.text, '')

-- Two characters: each sees and changes its own plans.
local mine = order()
guid = 'Player-1-0000000B'
local OTHER = E.CharacterKey(); assert(OTHER ~= KEY)
q.page.scripts.OnUpdate(q.page, 1); near(shown(), '')
assert(CP.ReplaceKnown(OTHER, 197, { [101] = { recipeId = 101, learned = true, name = 'Shirt', itemId = 13, minimum = 1, maximum = 1,
  reagents = { { itemId = 12, count = 2 }, { itemId = 11, count = 1 } } } }, true))
plan(101, 1); CP.SetStrategy(OTHER, 'cheapest'); open(); near(shown(), 'Shirt=1')
click(q.gatherTab); near(cells('Bolt'), '2|1|1|' .. c(30) .. '|' .. c(30), 'this character has not learned Bolt'); click(q.queueTab)
click(q.queueRows[1].remove); click(q.queueRows[1].remove); near(shown(), '')
guid = 'Player-1-0000000A'; near(order(), mine, "the first character's plans are untouched")
""")

# Many plans page; the Shopping page's own search, manual quantities and maximum prices stay as they were.
lua = world()
lua.execute("""
local many = {}
for i = 1, 30 do
  names[500 + i], names[600 + i] = 'Out |' .. i, 'In ' .. i
  many[200 + i] = { recipeId = 200 + i, learned = true, name = 'Out |' .. i, itemId = 500 + i, minimum = 1, maximum = 1, reagents = { { itemId = 600 + i, count = 1 } } }
end
learn(KEY, many)
for i = 1, 30 do plan(200 + i, 1) end
open()
near(q.queueRows[1].name.text, 'Out ||1', 'a name is never read as a colour code')
assert(not q.previous.shown and q.more.shown); click(q.more); near(q.queueRows[1].name.text, 'Out ||12')
click(q.queueRows[1].up); near(q.queueRows[1].name.text, 'Out ||11', 'a move crosses pages')
click(q.more); near(q.queueRows[1].name.text, 'Out ||23'); assert(q.previous.shown and not q.more.shown)
for i = 23, 30 do CP.Remove(KEY, nil, 200 + i) end
click(q.queueTab); near(q.offset, 0); click(q.more); near(q.queueRows[1].name.text, 'Out ||11')
click(q.gatherTab); near(q.offset, 0); assert(q.more.shown); click(q.more); click(q.previous); near(q.offset, 0)
near(p.nav.text, 'Professions'); near(p.toggle.text, 'Crafting costs')
p.toggle.scripts.OnClick(); near(p.mode, 'crafting'); assert(not q.page.shown); near(p.toggle.text, 'Craft queue')
p.toggle.scripts.OnClick(); near(p.mode, 'queue'); assert(q.page.shown and not p.craft.page.shown)
p.nav.scripts.OnClick(); near(p.mode, 'list'); assert(not q.page.shown)

local S = E.Shopping
EverlootDB.shoppingLists = nil
local was = S.PlanView and S.PlanView(true)
local next1 = was and S.NextNeeded(was)
assert(next1, 'the Shopping page has a next needed material')
local manual = {}
for k, v in pairs(EverlootDB) do if tostring(k):lower():find('shopping') then manual[k] = v end end
CP.Move(KEY, 201, 1)
local next2 = S.NextNeeded(S.PlanView(true)); near(next2.id, next1.id, 'the order does not change what is searched next')
for k, v in pairs(manual) do assert(EverlootDB[k] == v) end
for kind in pairs(EverlootDB.records or {}) do assert(not kind:lower():find('queue') and not kind:lower():find('plan'), 'nothing recorded for upload') end
""")
print("craft queue contract: ok")
