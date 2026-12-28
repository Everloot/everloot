"""Shuffles (shuffles.lua, shuffles_window.lua): the forward walk from a held material over made-up recipes, and the
window that shows it. Every recipe, price and item here is invented for the test.
"""
import re

from window_world import fresh, root

MODULES = ("modules/auction_seen.lua", "modules/crafting_plan.lua", "modules/inventory.lua", "modules/disenchant_data.lua",
           "modules/disenchant.lua", "modules/sellcheck.lua")

# --- What the two modules may do -------------------------------------------------------------------------------------
code = {name: "\n".join(re.sub(r"--.*", "", line) for line in (root / "modules" / name).read_text(encoding="utf-8").splitlines())
        for name in ("shuffles.lua", "shuffles_window.lua")}
toc = (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()
order = [toc.index("modules\\" + name) for name in ("crafting_plan.lua", "disenchant.lua", "crafting.lua", "shuffles.lua", "shuffles_window.lua")]
assert order == sorted(order), "the page loads after the rules it reads"
for name, source in code.items():
    assert not re.search(r"C_(AuctionHouse|TradeSkillUI|Container|Item|Mail|Spell)\b|UseContainerItem|CraftRecipe|DoTradeSkill|PostAuction|"
                         r"PlaceAuctionBid|PickupContainerItem|UseItem|CastSpell|SendMail|RunMacro|hooksecurefunc", source), \
        f"{name} makes no crafting, buying, selling, posting, moving or item-use call"
    assert "EverlootDB." not in source.replace("EverlootDB.craftingKnown", "").replace("EverlootDB.vendorUnitPrices[E.CharacterKey()]", ""), f"{name} keeps nothing in the saved file"
    assert "E:Store" not in source and "GetTime" not in source, name
assert not re.search(r"\b\d{4,}\b", code["shuffles.lua"].replace("9007199254740991", "")), "no item, recipe or conversion list in the code"

API = """
UnitGUID = function() return 'Player-1-0000EV1D' end
bags = {}      -- { id, count, bound }
bagsBroken = false
C_Container = {
  GetContainerNumSlots = function(id) if bagsBroken then error('no bags') end; return id == 0 and 30 or 0 end,
  GetContainerItemInfo = function(id, slot)
    local b = bags[slot]
    return b and { itemID = b[1], stackCount = b[2], isBound = b[3] } or nil
  end,
}
vendor, gear, unloaded, classless = {}, {}, {}, {}
names = {}
local function info(id)
  if unloaded[id] then return nil end
  local g = gear[id]
  return names[id] or ('Item ' .. id), 'item:' .. id, 2, type(g) == 'number' and g or 20, 1, '', '', 1, '', 1, vendor[id] or 0, g and (g == 'weapon' and 2 or 4) or 7
end
GetItemInfo = info
-- As in the client: the class answers without the item being loaded. classless[id] is an item it gives none for.
local function instant(id)
  if classless[id] then return nil end
  return id, '', '', '', 1, gear[id] and (gear[id] == 'weapon' and 2 or 4) or 7
end
C_Item = { GetItemInfo = info, GetItemInfoInstant = instant, GetItemNameByID = function(id) return names[id] end }
"""


def world(more: str = ""):
    lua = fresh(api=API, extra=MODULES)
    for name in ("shuffles.lua", "shuffles_window.lua"):
        lua.execute((root / "modules" / name).read_text(encoding="utf-8"))
    lua.execute(r"""
E, S = Everloot, Everloot.Shuffles
KEY = E.CharacterKey()
assert(KEY)
-- The test stands in for the price rule itself: { unit, fresh, label } for each house.
prices = { Alliance = {}, Horde = {}, neutral = {} }
house = 'Alliance'
E.MarketHouse = function() return house end
E.CurrentAuctionMarket = function() return 'Forever' end
realPrice = E.Disenchant.Price
E.Disenchant.Price = function(realm, id)
  assert(realm == 'Forever')
  local p = prices[house] and prices[house][id]
  if not p then return nil, false end
  if type(p) == 'number' then return p, true, 'your scan 2026-10-30' end
  return p[1], p[2], p[3]
end
cuts = { Alliance = .05, Horde = .05, neutral = .15 }
E.SellCheck.Cut = function(h) return cuts[h] or .05 end
known, open, limited, reads = {}, {}, {}, {}
E.Crafting.PlanOptions = function(key)
  assert(key == KEY)
  return { noCooldown = open, limited = limited, capacityDetail = 'not in client cooldown data',
    readCooldown = function(r) local read = reads[r.recipeId]; return read, not read and 'no current read' or nil end }
end
function recipe(id, reagents, item, low, high, profession)
  local list = {}
  for i = 1, #reagents, 2 do list[#list + 1] = { itemId = reagents[i], count = reagents[i + 1] } end
  local r = { recipeId = id, learned = true, name = 'Recipe ' .. id, itemId = item, minimum = low or (item and 1), maximum = high or low or (item and 1), reagents = list }
  local p = profession or 197
  EverlootDB.craftingKnown = EverlootDB.craftingKnown or {}
  local mine = EverlootDB.craftingKnown[KEY] or {}
  EverlootDB.craftingKnown[KEY] = mine
  mine[p] = mine[p] or { updatedAt = 1, recipes = {} }
  mine[p].recipes[id] = r
  open[id] = true
  return r
end
function step(w, id)
  for _, s in ipairs(w.steps) do if s.recipeId == id then return s end end
end
function eq(a, b, what) if a ~= b then error((what or '') .. ': expected ' .. tostring(b) .. ', got ' .. tostring(a), 2) end end
""")
    lua.execute(more)
    return lua


def case(more: str):
    world().execute(more)


# --- One step, left-over units, the cut, the vendor beside -----------------------------------------------------------
case(r"""
bags = { { 1, 12, false }, { 1, 9, false }, { 1, 4, true }, { 9, 5, false } }
vendor[1] = 2
prices.Alliance = { [1] = 10, [2] = 100 }
recipe(11, { 1, 5 }, 2)
local list = S.Materials()
eq(#list, 1, 'only a material a known recipe uses is offered'); eq(list[1].id, 1); eq(list[1].count, 21); eq(list[1].bound, 4)
local w = S.Walk(1)
eq(w.count, 21); eq(w.bound, 4)
eq(w.now.net, 199, '21 x 10 less 5%, rounded down once'); eq(w.now.vendor, 42); eq(w.now.best, 199); eq(w.now.buyer, 'auction')
eq(#w.steps, 1)
local s = w.steps[1]
eq(s.crafts, 4); eq(s.made, 4); eq(s.leftover, 1)
eq(s.leftoverValue, 9, 'a left-over unit counts at what it sells for now')
eq(s.sale.net, 380); eq(s.extraCost, 0); eq(s.gain, 380 + 9 - 199); eq(w.best, s)
assert(not w.incomplete and not w.stopped)
eq(EverlootDB.shuffles, nil)
""")

# --- Several steps: the best stop in the middle; then selling now is best ---------------------------------------------
case(r"""
bags = { { 1, 40, false } }
prices.Alliance = { [1] = 10, [2] = 100, [3] = 150, [4] = 150 }
recipe(11, { 1, 4 }, 2); recipe(12, { 2, 2 }, 3); recipe(13, { 3, 1 }, 4)
local w = S.Walk(1)
eq(#w.steps, 3); eq(w.best.recipeId, 11)
eq(step(w, 11).gain, 950 - 380); eq(step(w, 12).gain, 712 - 380); eq(step(w, 13).gain, 712 - 380)
eq(#step(w, 13).path, 3); eq(step(w, 13).path[1].recipeId, 11)
eq(w.steps[1].recipeId, 11, 'highest known gain first'); eq(w.steps[2].recipeId, 12, 'then the shorter path')
prices.Alliance[1] = 40
w = S.Walk(1)
eq(w.best, nil, 'nothing beats selling now'); assert(w.now and step(w, 11).gain < 0)
prices.Alliance[1] = 25
w = S.Walk(1)
eq(step(w, 11).gain, 0); eq(w.best, nil, 'an equal result does not beat selling now')
""")

# --- Left-over units and extra materials add up along a path; the highest gain may be the last step ---------------------
case(r"""
bags = { { 1, 11, false } }
prices.Alliance = { [1] = 100, [2] = 300, [3] = 2000, [7] = 10 }
recipe(11, { 1, 2, 7, 1 }, 2); recipe(12, { 2, 2, 7, 3 }, 3)
local w = S.Walk(1)
local one, two = step(w, 11), step(w, 12)
eq(one.leftover, 1); eq(one.leftoverValue, 95); eq(one.extraCost, 50); eq(one.gain, 1425 + 95 - 50 - 1045)
eq(two.crafts, 2); eq(two.leftover, 1); eq(two.leftoverValue, 95 + 285); eq(two.extraCost, 50 + 60)
eq(two.gain, 3800 + 380 - 110 - 1045); eq(w.best, two); eq(w.steps[1], two, 'the highest known gain is first')
""")

# --- A loop, the path length and the step limit -------------------------------------------------------------------
case(r"""
bags = { { 1, 64, false } }
prices.Alliance = { [1] = 10, [2] = 10, [3] = 10, [4] = 10, [5] = 10, [6] = 10 }
recipe(11, { 1, 1 }, 2); recipe(12, { 2, 1 }, 1); recipe(13, { 2, 1 }, 2)
local w = S.Walk(1)
eq(#w.steps, 1, 'a path never comes back to an item it had'); assert(not w.incomplete)
recipe(14, { 2, 1 }, 3); recipe(15, { 3, 1 }, 4); recipe(16, { 4, 1 }, 5)
w = S.Walk(1)
eq(#w.steps, 4); assert(not w.incomplete, 'four crafts in a row fit')
recipe(17, { 5, 1 }, 6)
w = S.Walk(1)
eq(#w.steps, 4); assert(w.incomplete, 'a fifth craft is cut off, and the page can say so')
local keep = S.MAX_STEPS
S.MAX_STEPS = 2
w = S.Walk(1)
eq(#w.steps, 2); assert(w.incomplete)
S.MAX_STEPS = keep
""")

# --- Extra materials: held or not, without a price, cheaper from a merchant ----------------------------------------
case(r"""
bags = { { 1, 10, false }, { 7, 3, true } }
prices.Alliance = { [1] = 10, [2] = 100, [7] = 5 }
recipe(11, { 1, 2, 7, 1, 7, 1 }, 2)
local s = S.Walk(1).steps[1]
eq(#s.extras, 1, 'two lines of one reagent are one'); eq(s.extras[1].count, 10); eq(s.extras[1].held, 3)
eq(s.extras[1].cost, 50, 'counted at its price even when held'); eq(s.gain, 475 - 50 - 95)
bags[2] = nil
local again = S.Walk(1).steps[1]
eq(again.extras[1].held, 0); eq(again.gain, s.gain, 'holding some does not change the comparison')
prices.Alliance[7] = nil
s = S.Walk(1).steps[1]
eq(s.gain, nil); assert(s.why:find('Item 7: No price at this house', 1, true), s.why); eq(s.crafts, 5, 'the counts stay')
eq(S.Walk(1).best, nil)
unitEvidence({ [7] = 3 })
s = S.Walk(1).steps[1]
eq(s.extras[1].cost, 30, 'a merchant price the character saw')
prices.Alliance[7] = 5
eq(S.Walk(1).steps[1].extras[1].cost, 30, 'cheaper than the auction house')
eq(s.extras[1].label, 'a merchant price you saw ' .. date())
prices.Alliance[7] = 2
eq(S.Walk(1).steps[1].extras[1].cost, 20, 'the lower of the two')
prices.Alliance[7] = { 1, false, 'your scan 2026-10-01' }
eq(S.Walk(1).steps[1].extras[1].cost, 30, 'an old auction price is not used, however low')
""")

# --- Old and missing prices: the step and everything after it stay blank -----------------------------------------------
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [2] = { 100, false, 'your scan 2026-10-01' }, [3] = 5000 }
recipe(11, { 1, 2 }, 2); recipe(12, { 2, 1 }, 3)
local w = S.Walk(1)
assert(step(w, 11).why:find('old or uncertain: your scan 2026-10-01', 1, true)); eq(step(w, 11).gain, nil)
eq(step(w, 12).gain, nil, 'never best after a blank step'); assert(step(w, 12).why:find('earlier craft')); eq(w.best, nil)
eq(step(w, 12).crafts, 5)
prices.Alliance[2] = 0
assert(step(S.Walk(1), 11).why:find('No price'), 'a price of zero is not a price')
prices.Alliance = { [1] = { 10, false, 'your scan 2026-10-01' }, [2] = 100 }
vendor[1] = 4
w = S.Walk(1)
eq(w.now, nil, 'no sell-now value from an old price'); eq(w.nowVendor, 40); eq(w.best, nil)
eq(step(w, 11).gain, nil); assert(step(w, 11).why:find('Selling now has no value', 1, true))
house = nil
w = S.Walk(1)
eq(w.now, nil); assert(w.nowWhy:find('not known'))
""")

# --- Variable and unknown results ----------------------------------------------------------------------------------
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [2] = 20, [3] = 90 }
recipe(11, { 1, 1 }, 2, 2, 4); recipe(12, { 2, 5 }, 3); recipe(13, { 1, 1 })
recipe(14, { 1, 20 }, 3)
local w = S.Walk(1)
eq(step(w, 11).made, 20, 'the lowest number counts'); eq(step(w, 11).most, 40); eq(step(w, 11).gain, 380 - 95)
eq(step(w, 12).crafts, 4, 'the next craft uses the lowest too')
eq(step(w, 13).gain, nil); assert(step(w, 13).why:find('result of this craft is not known')); assert(w.stopped)
eq(step(w, 14).crafts, 0); eq(step(w, 14).gain, nil); assert(step(w, 14).why:find('Needs 20 Item 1, this path has 10', 1, true))
-- A recipe whose materials were not read is counted, not guessed.
EverlootDB.craftingKnown[KEY][197].recipes[15] = { recipeId = 15, learned = true, itemId = 3, minimum = 1, maximum = 1 }
eq(S.Walk(1).unclear, 1)
-- A recipe that is not learned is never read.
EverlootDB.craftingKnown[KEY][197].recipes[11].learned = false
eq(step(S.Walk(1), 11), nil)
""")

# --- Cooldowns: only what the planner proves, shared across a path ----------------------------------------------------
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [2] = 500, [3] = 5000, [4] = 9000 }
recipe(11, { 1, 2 }, 2)
open[11] = nil
local s = S.Walk(1).steps[1]
eq(s.crafts, 0); eq(s.why, 'Cooldown not confirmed'); eq(s.gain, nil); assert(S.Walk(1).stopped); eq(S.Walk(1).best, nil)
limited[11] = { ms = 1000, category = 5 }
eq(S.Walk(1).steps[1].detail, 'no current read')
reads[11] = { cooldown = 3600 }
eq(S.Walk(1).steps[1].crafts, 0, 'cooling down')
reads[11] = {}
s = S.Walk(1).steps[1]
eq(s.crafts, 1, 'ready is one craft'); eq(s.leftover, 8); eq(s.limited, true); eq(s.gain, 475 + 76 - 95)
reads[11] = { charges = 3, maxCharges = 4 }
eq(S.Walk(1).steps[1].crafts, 3)
-- Two recipes in one group: the second on the path has what the first left, and one that is cooling closes both.
recipe(12, { 2, 1 }, 3); limited[12] = { ms = 1000, category = 5 }
reads[12] = { charges = 3, maxCharges = 4 }
eq(step(S.Walk(1), 11).crafts, 3); eq(step(S.Walk(1), 12).crafts, 0, 'the group is used up')
eq(step(S.Walk(1), 12).why, 'Cooldown not confirmed')
limited[12] = { ms = 1000, category = 6 }
eq(step(S.Walk(1), 12).crafts, 3, 'another group has its own')
limited[12] = { ms = 1000, category = 5 }; reads[12] = { cooldown = 60 }
eq(step(S.Walk(1), 11).crafts, 0, 'a shared cooldown that is running closes the other recipe')
reads[12] = {}; reads[11] = { cooldown = 60 }
eq(step(S.Walk(1), 11).crafts, 0); recipe(15, { 1, 5 }, 3); limited[15] = { ms = 1000, category = 5 }; reads[15] = { charges = 2, maxCharges = 2 }
eq(step(S.Walk(1), 15).crafts, 0, 'the least any current read allows counts for the group, in any order')
-- A group member without a current read cannot count itself, and says nothing about the others.
reads[11] = nil; eq(step(S.Walk(1), 11).crafts, 0); eq(step(S.Walk(1), 15).crafts, 1)
reads[11] = { charges = 3, maxCharges = 4 }; open[15] = nil; EverlootDB.craftingKnown[KEY][197].recipes[15] = nil
-- A craft without a cooldown in between does not give the group its crafts back.
limited[12] = nil; recipe(16, { 3, 1 }, 5); limited[16] = { ms = 1000, category = 5 }; reads[16] = { charges = 3, maxCharges = 4 }
eq(step(S.Walk(1), 12).crafts, 3); eq(step(S.Walk(1), 16).crafts, 0)
limited[12] = { ms = 1000, category = 5 }
-- The same group reached by two different paths is not spent twice.
reads[12] = { charges = 3, maxCharges = 4 }
recipe(13, { 1, 2 }, 4)
recipe(14, { 4, 1 }, 3); limited[14] = { ms = 1000, category = 5 }; reads[14] = { charges = 3, maxCharges = 4 }
eq(step(S.Walk(1), 14).crafts, 3)
""")

# --- A crafted weapon or armor: one item ID, several versions, so no price of that ID is its own --------------------------
# The real price rule, with a scan row and a shared price for the ID.
PRICED = r"""
now = 1792497600 -- 2026-10-20 12:00 UTC
date = function(format, at) return os.date(format, at or now) end
E.Disenchant.Price = realPrice
local function row(id, unit) return { id, 9, 99, unit, unit } end
EverlootDB.records.auction_snapshot = { { scanId = 'mine', realm = 'Forever', house = 'Alliance', part = 1, parts = 1,
  capturedAt = '2026-10-20T11:00:00Z', items = { row(1, 10), row(2, 900), row(3, 30), row(50, 100) } } }
EverlootDB.houseScans = { Forever = { Alliance = { scanId = 'mine', at = now - 3600 } } }
local shared = '1,10,10,10,50,2026-10-20,3;2,900,900,900,50,2026-10-20,3;3,30,30,30,50,2026-10-20,3;4,40,40,40,50,2026-10-20,3;5,900,900,900,50,2026-10-20,3'
EverlootPricesDB = { realms = { ['forever|alliance'] = { data = shared, sum = E.Adler32(shared), dataAsOf = '2026-10-20' } } }
E:ResetPrices()
E.Disenchant.Yields = function() return { { id = 50, hit = 10, n = 10, mean = 1.5, min = 1, max = 3 } }, { status = 'ready' } end
GetProfessions = function() return 1 end
GetProfessionInfo = function() return 'Enchanting', 'icon', 10, 75, 0, 0, 333 end
bags = { { 1, 10, false } }
recipe(11, { 1, 1 }, 2); recipe(12, { 1, 1 }, 3)
SCAN, SHARED = E.Disenchant.Price('Forever', 2), E.Disenchant.Price('Forever', 5)
eq(SCAN, 900, 'the ID has a scan price'); eq(SHARED, 900, 'and an ID without a scan row has a shared one')
NOPRICE = 'No auction price for weapons and armor'
UNSETTLED = 'A weapon or armor, or an item that may be one, has no auction price here'
"""
case(PRICED + r"""
for _, item in ipairs({ 2, 5 }) do -- a scan price and a shared one; then a shared one alone
  for _, kind in ipairs({ 20, 'weapon' }) do
    EverlootDB.craftingKnown[KEY][197].recipes[11].itemId = item
    gear = { [item] = kind }; vendor[item] = 700
    local w = S.Walk(1)
    local made, cloth = step(w, 11), step(w, 12)
    eq(made.sale, nil, 'no price of the ID is used'); eq(made.gain, nil, 'and no profit rests on it')
    eq(made.why, 'Item ' .. item .. ': ' .. NOPRICE); eq(made.gear, true); eq(made.made, 10, 'the counts stay')
    eq(cloth.gain, 285 - 95, 'a craft that is not gear keeps its price'); eq(cloth.sale.net, 285); eq(cloth.gear, nil)
    eq(w.best, nil, 'the gear could be better'); eq(w.unsettled, UNSETTLED)
    for _, label in ipairs(w.labels) do assert(label:find('2026-10-20', 1, true)) end
  end
end
-- Nor is another stop, or selling now, called the best on the page, and no value of the base item is given.
E.ShufflesView.Open()
local f = EverlootShuffles
f.rows[1].scripts.OnClick(f.rows[1])
assert(f.head.text:find('Best stop: unknown. ' .. UNSETTLED, 1, true), f.head.text)
eq(f.rows[1].gain.text, '+1s 90c'); eq(f.rows[2].gain.text, 'Unknown')
assert(f.rows[2].sub.text:find('Item 5: ' .. NOPRICE, 1, true), f.rows[2].sub.text)
assert(not f.detail.text:find('several versions', 1, true), 'said only where it applies')
f.rows[2].scripts.OnClick(f.rows[2])
assert(f.detail.text:find('No gain shown: Item 5: ' .. NOPRICE, 1, true), f.detail.text)
assert(f.detail.text:find('listed in several versions', 1, true) and f.detail.text:find('disenchants into are not shown', 1, true))
assert(not f.detail.text:find('Selling 10', 1, true) and not f.detail.text:find('70s', 1, true), f.detail.text)
-- With no other craft listed, selling now is not called the best either.
EverlootDB.craftingKnown[KEY][197].recipes[12] = nil; f.refresh.scripts.OnClick()
assert(f.head.text:find('Best stop: unknown', 1, true) and not f.head.text:find('Best stop: Sell now', 1, true), f.head.text)
""")
# An item the client gives no class for counts as gear.
case(PRICED + r"""
classless[2] = true
local w = S.Walk(1)
eq(step(w, 11).why, 'Item 2: No auction price: it may be a weapon or armor'); eq(step(w, 11).gain, nil); eq(step(w, 11).sale, nil)
eq(w.best, nil); eq(w.unsettled, UNSETTLED)
classless[2] = nil
w = S.Walk(1)
eq(w.unsettled, nil); eq(w.best.recipeId, 11, 'its class is known and it is not gear'); eq(w.best.gain, 8550 - 95)
""")
# Gear as the held material, as an extra material, and in the middle of a path.
case(PRICED + r"""
gear[2] = 20; vendor[2] = 700
bags = { { 2, 10, false } }
recipe(13, { 2, 1 }, 3)
local w = S.Walk(2)
eq(w.now, nil); eq(w.nowWhy, NOPRICE); eq(w.nowVendor, nil, 'a vendor pays by version too'); eq(w.best, nil)
eq(step(w, 13).gain, nil); assert(step(w, 13).why:find('Selling now has no value', 1, true))
-- Path: 1 > 2 (gear) > 3. Nothing after the gear has a figure, and the other way to 3 is not called the best.
bags = { { 1, 10, false } }
w = S.Walk(1)
eq(step(w, 13).gain, nil); assert(step(w, 13).why:find('earlier craft', 1, true)); eq(step(w, 12).gain, 190); eq(w.best, nil)
-- An extra material: no auction cost. A merchant price is a real cost, but the auction house could be cheaper.
EverlootDB.craftingKnown[KEY][197].recipes[11] = nil; recipe(14, { 1, 1, 2, 1 }, 4)
w = S.Walk(1)
eq(step(w, 14).extras[1].cost, nil); eq(step(w, 14).extras[1].why, NOPRICE); eq(step(w, 14).gain, nil)
eq(w.best, nil); eq(w.unsettled, UNSETTLED)
unitEvidence({ [2] = 3 })
w = S.Walk(1)
eq(step(w, 14).extras[1].cost, 30); eq(step(w, 14).gain, 380 - 30 - 95); eq(w.best, nil); eq(w.unsettled, UNSETTLED)
""")
# A gear step hides the best stop behind a step without a price as well; one that cannot be crafted now does not.
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [3] = 30, [4] = 900 }
gear[4] = 20
recipe(11, { 1, 1 }, 2); recipe(12, { 1, 1 }, 3); recipe(13, { 2, 1 }, 4)
eq(S.Walk(1).best, nil); eq(S.Walk(1).unsettled, 'A weapon or armor, or an item that may be one, has no auction price here')
open[13] = nil
eq(S.Walk(1).best.recipeId, 12); eq(S.Walk(1).unsettled, nil)
open[13] = true; EverlootDB.craftingKnown[KEY][197].recipes[13].reagents[1].count = 11
eq(S.Walk(1).best.recipeId, 12)
-- The reason that stays is the one given, not the one that goes away.
EverlootDB.craftingKnown[KEY][197].recipes[13].reagents[1].count = 1; unloaded[3] = true
eq(S.Walk(1).best, nil); assert(S.Walk(1).unsettled:find('weapon or armor', 1, true))
-- Without a house the reason is the same.
house = nil
assert(step(S.Walk(1), 13).gear)
""")

# --- A vendor that pays more, two houses, unknown binding and unreadable bags -----------------------------------------
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [2] = 30 }
prices.neutral = { [1] = 10, [2] = 40 }
vendor[1], vendor[2] = 12, 20
recipe(11, { 1, 1 }, 2)
local w = S.Walk(1)
eq(w.now.buyer, 'vendor'); eq(w.now.best, 120); eq(w.now.net, 95)
eq(w.steps[1].sale.buyer, 'auction'); eq(w.steps[1].gain, 285 - 120)
vendor[2] = 29
eq(S.Walk(1).steps[1].sale.buyer, 'vendor', 'no cut at a vendor'); eq(S.Walk(1).steps[1].gain, 290 - 120)
house = 'neutral'
w = S.Walk(1)
eq(w.cut, 15); eq(w.now.net, 85); eq(w.steps[1].sale.net, 340); eq(w.house, 'neutral')
house = 'Horde'
eq(S.Walk(1).now, nil, 'no price of another house')
house = 'Alliance'
unloaded[1] = true
assert(S.Walk(1).pending); eq(S.Walk(1).now, nil); assert(S.Walk(1).nowWhy:find('vendor value is still loading', 1, true)); eq(S.Walk(1).best, nil)
unloaded[1] = nil
bags = { { 1, 10, nil } }
w = S.Walk(1)
eq(w.now, nil); eq(w.best, nil); assert(w.nowWhy:find('bound'))
bags = { { 1, 10, true } }
eq(#S.Materials(), 0); local none, why = S.Walk(1); eq(none, nil); assert(why:find('no longer'))
bagsBroken = true
none, why = S.Materials(); eq(none, nil); assert(why:find('could not be read'))
none, why = S.Walk(1); eq(none, nil); assert(why:find('could not be read'))
""")

# --- The window ----------------------------------------------------------------------------------------------------
case(r"""
bags = { { 1, 40, false }, { 8, 3, false } }
names = { [1] = 'Plain Cloth', [2] = 'Cloth Roll', [3] = 'Cloth Cape', [8] = 'Odd |cffff0000Thread' }
prices.Alliance = { [1] = 10, [2] = 100, [3] = 150 }
recipe(11, { 1, 4 }, 2); recipe(12, { 2, 2, 8, 1 }, 3)
SlashCmdList.EVERLOOT('shuffles')
local f = EverlootShuffles
assert(f and f.shown)
eq(f.rows[1].name.text, 'Odd ||cffff0000Thread'); eq(f.rows[2].name.text, 'Plain Cloth'); eq(f.rows[2].gain.text, '×40')
assert(not f.rows[3].shown and not f.back.shown)
f.rows[2].scripts.OnClick(f.rows[2])
assert(f.title.text:find('Plain Cloth ×40', 1, true) and f.back.shown)
assert(f.head.text:find('Sell now: 3s 80c after the 5% cut (your scan 2026-10-30)', 1, true), f.head.text)
assert(f.head.text:find('Best stop: Cloth Roll, +5s 70c', 1, true), f.head.text)
eq(f.rows[1].name.text, 'Cloth Roll'); eq(f.rows[1].gain.text, '+5s 70c')
eq(f.rows[2].name.text, 'Cloth Roll > Cloth Cape'); eq(f.rows[2].gain.text, 'Unknown')
f.rows[2].scripts.OnClick(f.rows[2])
assert(f.detail.text:find('No gain shown: Odd ||cffff0000Thread: No price at this house', 1, true), f.detail.text)
assert(f.detail.text:find('3 in bags', 1, true), f.detail.text)
for _, text in ipairs({ 'Alliance house', 'Estimates', 'may not buy or sell that many', 'Deposits are not counted', 'Learned recipes only',
  'not a recipe, such as small essences' }) do
  assert(f.note.text:find(text, 1, true), text .. ' / ' .. f.note.text)
end
assert(not f.note.text:find('not complete', 1, true))
-- Bags change: marked, then one refresh; the selection stays.
bags[1][2] = 20
f.scripts.OnEvent(f, 'BAG_UPDATE_DELAYED'); f.scripts.OnEvent(f, 'BAG_UPDATE_DELAYED')
local walked, walk = 0, S.Walk
S.Walk = function(id) walked = walked + 1; return walk(id) end
f.scripts.OnUpdate(f, .3); f.scripts.OnUpdate(f, .3)
eq(walked, 1); assert(f.title.text:find('×20', 1, true)); assert(f.detail.text:find('No gain shown', 1, true))
-- A new scan is noticed without an event, whether the character or the realm keeps it.
EverlootDB.records.auction_snapshot = {}
local function scanned(id, at)
  local rows = EverlootDB.records.auction_snapshot
  rows[#rows + 1] = { scanId = id, house = 'Alliance', items = {} }
  EverlootDB.houseScans = { Forever = { Alliance = { scanId = id, at = at } } }
  E.ownScanCache = nil
end
scanned('a', now)
prices.Alliance[8] = 1
f.scripts.OnUpdate(f, 1.1)
eq(walked, 2); f.scripts.OnUpdate(f, 1.1); eq(walked, 2, 'nothing changed, nothing read')
assert(f.rows[2].gain.text ~= 'Unknown')
scanned('b', now); f.scripts.OnUpdate(f, 1.1); eq(walked, 3, 'another scan in the same second')
EverlootDB.craftingKnown[KEY][197].updatedAt = 99; f.scripts.OnUpdate(f, 1.1); eq(walked, 4, 'a new recipe read')
-- Limits and cooldowns are said on the page.
S.MAX_CRAFTS = 1; f.refresh.scripts.OnClick()
assert(f.note.text:find('This list is not complete', 1, true))
S.MAX_CRAFTS = 4; open[12] = nil; f.refresh.scripts.OnClick()
assert(f.rows[2].sub.text:find('Cooldown not confirmed (not in client cooldown data)', 1, true), f.rows[2].sub.text)
assert(f.note.text:find('unconfirmed cooldown', 1, true))
prices.Alliance[1] = nil; vendor[1] = 1; f.refresh.scripts.OnClick()
assert(f.head.text:find('Sell now: unknown. No price at this house. A vendor pays 20c', 1, true), f.head.text)
assert(f.head.text:find('Best stop: unknown', 1, true))
prices.Alliance[1] = 1000; f.refresh.scripts.OnClick()
assert(f.head.text:find('Best stop: Sell now', 1, true))
-- The material leaves the bags: back to the list, with the reason.
bags = { { 8, 3, false } }; f.refresh.scripts.OnClick()
assert(f.head.text:find('no longer in your bags', 1, true)); eq(f.rows[1].gain.text, '×3')
bagsBroken = true; f.refresh.scripts.OnClick()
assert(f.head.text:find('could not be read', 1, true) and not f.rows[1].shown, 'unread bags are never an empty list')
bagsBroken = false; bags = {}; f.refresh.scripts.OnClick()
assert(f.head.text:find('Open your profession windows', 1, true))
""")

# --- A figure that still loads could change the best stop: none is named, and the page says why ---------------------------
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [2] = 30, [3] = 20 }
vendor[3] = 90
recipe(11, { 1, 1 }, 2); recipe(12, { 1, 1 }, 3)
unloaded[3] = true
E.ShufflesView.Open()
local f = EverlootShuffles
f.rows[1].scripts.OnClick(f.rows[1])
local w = S.Walk(1)
eq(w.best, nil); eq(step(w, 11).gain, 285 - 95, 'its own gain is known'); eq(step(w, 12).gain, nil)
eq(step(w, 12).why, 'Item 3: The vendor value is still loading')
assert(f.head.text:find('Best stop: unknown. The vendor value is still loading', 1, true), f.head.text)
-- A failed answer is not asked for again; a real one fills in.
local walked, walk = 0, S.Walk
S.Walk = function(id) walked = walked + 1; return walk(id) end
f.scripts.OnEvent(f, 'GET_ITEM_INFO_RECEIVED', 3, false); f.scripts.OnUpdate(f, .3); eq(walked, 0)
unloaded[3] = nil
f.scripts.OnEvent(f, 'GET_ITEM_INFO_RECEIVED', 3, true); f.scripts.OnUpdate(f, .3); eq(walked, 1)
assert(f.head.text:find('Best stop: Item 3, +8s 5c', 1, true), f.head.text)
f.scripts.OnEvent(f, 'GET_ITEM_INFO_RECEIVED', 3, true); f.scripts.OnUpdate(f, .3); eq(walked, 1, 'nothing waits for an item')
f.scripts.OnEvent(f, 'MERCHANT_CLOSED'); f.scripts.OnUpdate(f, .3); eq(walked, 2)
-- A vendor value that cannot change the answer does not hold it back.
unloaded[3] = true; prices.Alliance[3] = nil
w = walk(1); eq(w.best.recipeId, 11); eq(w.unsettled, nil)
prices.Alliance[3] = 20; recipe(12, { 1, 1, 7, 1 }, 3)
w = walk(1); eq(w.best.recipeId, 11); eq(w.unsettled, nil); assert(step(w, 12).why:find('Item 7'))
-- The same while the price file is being checked, for a sale and for an extra material, even with a merchant price.
unloaded[3] = nil; unitEvidence({ [7] = 3 })
eq(walk(1).best.recipeId, 12)
local file = E.PriceFile
E.PriceFile = function() return { status = 'verifying' } end
w = walk(1); eq(w.best, nil); eq(w.unsettled, 'Price data is still being checked'); eq(step(w, 12).why, 'Item 7: Price data is still being checked')
prices.Alliance[7] = 5; eq(walk(1).best.recipeId, 12, 'every price is known without the file')
prices.Alliance[3] = nil; w = walk(1); eq(w.best, nil); eq(w.unsettled, 'Price data is still being checked')
E.PriceFile = file; eq(walk(1).best.recipeId, 11)
""")

# --- The open page follows a realm scan and drops a price that gets too old, with the real price rule ----------------------
case(r"""
E.Disenchant.Price = realPrice
bags = { { 1, 10, false } }
recipe(11, { 1, 1 }, 2)
local function scanned(id, at, one, two)
  local row = { scanId = id, house = 'Alliance', items = { { 1, 9, 99, one, one }, { 2, 9, 99, two, two } } }
  EverlootDB.records.auction_snapshot = { row }
  EverlootDB.houseScans = { Forever = { Alliance = { scanId = id, at = at } } }
  E.ownScanCache = nil
end
now = 6000000
scanned('a', now, 10, 30)
E.ShufflesView.Open()
local f = EverlootShuffles
f.rows[1].scripts.OnClick(f.rows[1])
assert(f.head.text:find('Best stop: Item 2, +1s 90c', 1, true), f.head.text)
scanned('b', now, 10, 50); f.scripts.OnUpdate(f, 1.1)
assert(f.head.text:find('Best stop: Item 2, +3s 80c', 1, true), f.head.text)
local walked, walk = 0, S.Walk
S.Walk = function(id) walked = walked + 1; return walk(id) end
local LIMIT = E.STALE_DAYS * 86400
now = now + LIMIT; f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('+3s 80c', 1, true), 'still in date')
walked = 0
f.scripts.OnUpdate(f, 1.1); eq(walked, 0)
now = now + 1; f.scripts.OnUpdate(f, 1.1)
eq(walked, 1); assert(f.head.text:find('Sell now: unknown. Price is old or uncertain: your scan', 1, true), f.head.text)
assert(f.head.text:find('Best stop: unknown', 1, true))
-- A search has its own age.
now = 7200000
scanned('c', now, 10, 30)
local seen = E.AuctionSeen.Store('Forever', 'Alliance', true)
seen[1], seen[2] = { 1, 9, 99, 10, 10, now + 30 }, { 2, 9, 99, 70, 70, now + 30 }
E.AuctionSeen.revision = E.AuctionSeen.revision + 1; now = now + 30
f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('+5s 70c', 1, true), f.head.text)
now = 7200000 + 30 + LIMIT; f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('+5s 70c', 1, true), 'the scan is too old, the searches are not')
now = now + 1; f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('Sell now: unknown. Price is old or uncertain: your search', 1, true), f.head.text)
-- A newer search dates the whole set, but the other rows keep the age of the scan.
now = 8400000; scanned('d', now, 10, 30); E.AuctionSeen.Store('Forever', 'Alliance', true)[1] = nil
seen[2] = { 2, 9, 99, 30, 30, now + 30 }; E.AuctionSeen.revision = E.AuctionSeen.revision + 1
now = now + LIMIT; f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('+1s 90c', 1, true), f.head.text)
now = now + 1; f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('Sell now: unknown. Price is old or uncertain: your scan', 1, true), f.head.text)
-- Another search result for the same item, in the same minute.
now = 8400000; scanned('e', now - 60, 10, 30); seen[2] = { 2, 9, 99, 50, 50, now }; E.AuctionSeen.revision = E.AuctionSeen.revision + 1
f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('+3s 80c', 1, true), f.head.text)
seen[2] = { 2, 9, 99, 70, 70, now }; E.AuctionSeen.revision = E.AuctionSeen.revision + 1
f.scripts.OnUpdate(f, 1.1); assert(f.head.text:find('+5s 70c', 1, true), f.head.text)
assert(f.events.MERCHANT_CLOSED, 'a visit to a merchant can bring a price')
-- What else has an age is read again each minute, and not more often.
walked = 0; now = 9000000; f.scripts.OnUpdate(f, 1.1); eq(walked, 1); now = now + 59; f.scripts.OnUpdate(f, 1.1); eq(walked, 1)
now = now + 1; f.scripts.OnUpdate(f, 1.1); eq(walked, 2)
""")

# --- Pages, a result with a range, and a large recipe book -----------------------------------------------------------------
case(r"""
bags = { { 1, 1000, false } }
prices.Alliance = { [1] = 1 }
for i = 1, 500 do prices.Alliance[1000 + i] = i; recipe(2000 + i, { 1, 1 }, 1000 + i); recipe(3000 + i, { 1000 + i, 1 }, 1001 + i % 500) end
E.ShufflesView.Open()
local f = EverlootShuffles
f.rows[1].scripts.OnClick(f.rows[1])
eq(f.page.text, 'Page 1 of 50'); assert(f.note.text:find('300 steps', 1, true))
f.prev.SetEnabled = function(self, on) self.on = on end
f.next.scripts.OnClick(); eq(f.page.text, 'Page 2 of 50'); eq(f.prev.on, true)
f.back.scripts.OnClick(); assert(not f.back.shown); eq(f.prev.on, false); eq(f.page.text, 'Page 1 of 1')
""")
case(r"""
bags = { { 1, 10, false } }
prices.Alliance = { [1] = 10, [2] = 30 }
recipe(11, { 1, 1 }, 2, 1, 2)
E.ShufflesView.Open()
local f = EverlootShuffles
f.rows[1].scripts.OnClick(f.rows[1])
assert(f.rows[1].sub.text:find('makes 10 to 20, 10 counted', 1, true), f.rows[1].sub.text)
assert(f.head.text:find('Best stop: Item 2, +1s 90c', 1, true), f.head.text)
""")
# --- A newer shared price wins over an older own scan, as in crafting costs --------------------------------------------
case(r"""
now = 1792497600 -- 2026-10-20 12:00 UTC
date = function(format, at) return os.date(format, at or now) end
E.Disenchant.Price = realPrice
EverlootDB.records.auction_snapshot = { { scanId = 'old', realm = 'Forever', house = 'Alliance', part = 1, parts = 1,
  capturedAt = '2026-10-19T11:00:00Z', items = { { 1, 2, 20, 1000, 1000 } } } }
EverlootDB.houseScans = { Forever = { Alliance = { scanId = 'old', at = now - 25 * 3600 } } }
local fresh = '1,100,90,100,50,2026-10-20,3;2,250,245,250,50,2026-10-20,3'
EverlootPricesDB = { realms = { ['forever|alliance'] = { data = fresh, sum = E.Adler32(fresh), dataAsOf = '2026-10-20' } } }
E:ResetPrices()
eq(E.Crafting.Context('Forever', 'Alliance', { scan = true, source = 'everloot' }):Quote(1).unit, 100)
bags = { { 1, 10, false } }
recipe(11, { 1, 1 }, 2)
local w = S.Walk(1)
eq(w.now.net, 950); eq(step(w, 11).sale.net, 2375); eq(step(w, 11).gain, 1425)
""")
print("shuffles contract passed")
