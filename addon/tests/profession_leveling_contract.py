"""Verify the same profession plans as the TypeScript planner under Lua 5.1."""
from json import loads
from pathlib import Path

from lupa.lua51 import LuaRuntime
from window_world import fresh

addon = Path(__file__).resolve().parents[1]
lua = LuaRuntime()
lua.execute("Everloot = {}")
lua.execute((addon / "modules/profession_leveling_data.lua").read_text(encoding="utf-8"))
lua.execute((addon / "modules/profession_leveling.lua").read_text(encoding="utf-8"))
planner = lua.globals().Everloot.ProfessionLeveling.Plan


def lua_value(value):
    if isinstance(value, list):
        return lua.table_from([lua_value(entry) for entry in value])
    if isinstance(value, dict):
        return lua.table_from({
            int(key) if key.isdigit() else key: lua_value(entry)
            for key, entry in value.items()
        })
    return value


def check(actual, expected, path):
    if isinstance(expected, list):
        assert actual is not None and len(actual) == len(expected), path
        for index, value in enumerate(expected, 1):
            check(actual[index], value, f"{path}[{index}]")
    elif isinstance(expected, dict):
        for key, value in expected.items():
            check(actual[key], value, f"{path}.{key}")
    elif isinstance(expected, (float, int)) and not isinstance(expected, bool):
        assert actual is not None and abs(actual - expected) <= 1e-8, (path, actual, expected)
    else:
        assert actual == expected, (path, actual, expected)


fixtures = loads((addon / "tests/fixtures/profession-leveling-parity.json").read_text(encoding="utf-8"))
for case in fixtures:
    check(planner(lua_value(case["input"])), case["expected"], case["name"])

lua.execute("""
local E = Everloot
local function checkRankRoute(id, target, expectedRankSpells, knownPattern)
  local catalog
  for _, profession in ipairs(E.ProfessionLevelingData.professions) do if profession.id == id then catalog = profession end end
  local learned = {}
  for _, recipe in ipairs(catalog.recipes) do if recipe.source.kind == "starter" then learned[recipe.id] = true end end
  if knownPattern then learned[knownPattern] = true end
  local plan = E.ProfessionLeveling.Plan({ fromSkill = 1, trainedCap = 75, targetSkill = target, characterLevel = 60,
    prices = {}, bags = {}, learned = learned, recipes = catalog.recipes, rankStops = catalog.rankStops, allowModeled = true })
  assert(plan.reachableSkill == target and plan.status == "complete", catalog.slug .. " stops at " .. plan.reachableSkill)
  local ranks = {}
  for _, step in ipairs(plan.steps) do if step.kind == "trainRank" then ranks[#ranks + 1] = step.id end end
  assert(table.concat(ranks, ",") == expectedRankSpells, "real catalog rank spell order")
end
checkRankRoute(171, 125, "3101")
checkRankRoute(171, 250, "3101,3464,11611")
checkRankRoute(202, 300, "4037,4038,12656", 19815)
""")

lua.execute((addon / "modules/view_profession_leveling.lua").read_text(encoding="utf-8"))
lua.execute("""
local E = Everloot
local skill, cap, bag, owner, house = 73, 75, 0, "first", "Horde"
E.Readable = function(...) return ... end
E.CharacterKey = function() return owner end
E.CurrentRealm = function() return "Forever" end
E.MarketHouse = function() return house end
E.Inventory = { CurrentBags = function() return { [1] = bag } end }
E.CraftingPlan = { Known = function() return {} end }
E.ProfessionLevelingData = { build = "1.60.1.71139", professions = { {
  id = 171, slug = "alchemy", maxSkill = 300, vendorBuyCopper = { [1] = 20 }, recipes = { {
    id = 10, source = { kind = "trainer", npcIds = { 50 } }, acquisitionSkill = 1, trainingCopper = 0,
    windows = { { fromSkill = 1, toSkill = 150, chance = 1, points = 1, evidence = "verified" } },
    reagents = { { itemId = 1, count = 1 } },
  } }, rankStops = { { cap = 75, nextCap = 150, nextSpellId = 51, source = { kind = "trainer", npcIds = { 50 } } } },
} } }
function GetProfessions() return 1 end
function GetProfessionInfo() return "Alchemy", 0, skill, cap, 0, 0, 171 end
local V = E.ProfessionLevelingView
local p = assert(V.Plan(171, 77, true))
assert(p.reachableSkill == 77 and p.purchaseCopper == 80 and p.steps[3].kind == "trainRank")
skill, cap, bag = 75, 150, 1
p = assert(V.Plan(171, 77, true))
assert(p.reachableSkill == 77 and p.purchaseCopper == 20 and #p.steps == 2)
local active = assert(V.Active)
assert(active.owner == "first" and active.plan == p)
E.Shopping = { ItemName = function() return "Test reagent" end }
assert(#V.ShopPlan().rows == 0, "vendor-only items do not enter Auction House shopping")
house = "Neutral"
assert(not V.Current(), "old-house plan is inaccessible")
assert(V.ShopPlan(true) and V.Current().house == "Neutral", "leveling replans for the new house")
owner = "second"
assert(not V.Current(), "a previous character's plan cannot be used by Shopping")

local rep, favor = 5, 90
E.Completion = { Standings = function() return { [2587] = { reaction = rep } } end }
C_CurrencyInfo = { GetCurrencyInfo = function(id) assert(id == 3402); return { quantity = favor } end }
local rows = E.ProfessionLevelingData.professions[1].recipes
rows[2] = { id = 11, acquisitionSkill = 75, reagents = {},
  source = { kind = "teaching-item", teachingItemIds = { 252861 }, offers = {
    { npcId = 248201, reputation = { factionId = 2587, standing = 6 }, currencies = { { currencyId = 3402, count = 90 } } },
  } }, windows = { { fromSkill = 75, toSkill = 150, points = 1, chance = 1, evidence = "verified" } } }
bag = 0
assert(V.Plan(171, 76, true).steps[1].id == 10, "a currency balance cannot bypass low standing")
rep, favor = 6, 89
assert(V.Plan(171, 76, true).steps[1].id == 10, "standing cannot bypass a short currency balance")
favor = 90
local offer = V.Plan(171, 76, true).steps[1]
assert(offer.id == 11 and offer.source.usedOffer.npcId == 248201, "the live planner uses the verified vendor once both conditions hold")
""")

window = fresh("{ installId = 'abcd-1234', toggles = {} }", """
UnitGUID = function() return "Player-1-0001" end
GetProfessions = function() return 1 end
GetProfessionInfo = function() return "Alchemy", 0, 124, 150, 0, 0, 171 end
""", extra=("modules/profession_leveling_data.lua", "modules/profession_leveling.lua", "modules/view_profession_leveling.lua"))
window.execute("""
local E = Everloot
E.OpenProfessionLeveling(171)
local p = E.Window.frame.professions
assert(p.mode == "leveling" and p.leveling.page:IsShown(), "the Professions page opens its Leveling screen")
assert(p.leveling.title:GetText():find("124 / 150", 1, true), "the screen shows live skill and cap")
p.leveling.target:SetText("250")
p.leveling.target.scripts.OnEnterPressed(p.leveling.target)
assert(E.ProfessionLevelingView.Current().target == 250, "target edits reach the planner")
""")

print(f"Profession leveling parity: {len(fixtures)} fixtures PASS")
