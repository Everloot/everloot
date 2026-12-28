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
local rankStops = { { cap = 75, nextCap = 150 }, { cap = 225, nextCap = 300 } }
assert(E.ProfessionLeveling.NextTarget(74, 75, rankStops) == 75)
assert(E.ProfessionLeveling.NextTarget(75, 75, rankStops) == 150)
assert(E.ProfessionLeveling.NextTarget(225, 225, rankStops) == 300)
assert(E.ProfessionLeveling.NextTarget(300, 300, rankStops) == 300)
assert(E.ProfessionLeveling.NextTarget(150, 150, rankStops) == 150)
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
local input = { fromSkill = 10, targetSkill = 14, trainedCap = 75, rankStops = {}, allowModeled = true,
  learned = { [801] = true, [802] = true }, bags = {}, prices = { [1] = { vendor = 1 }, [2] = { vendor = 50 } },
  recipes = {
    { id = 801, acquisitionSkill = 1, source = { kind = "starter" }, reagents = {{ itemId = 1, count = 1 }},
      windows = {{ fromSkill = 10, toSkill = 14, chance = 1, points = 1, evidence = "verified" }} },
    { id = 802, acquisitionSkill = 1, source = { kind = "starter" }, reagents = {{ itemId = 2, count = 1 }},
      windows = {{ fromSkill = 10, toSkill = 14, chance = 1, points = 2, evidence = "verified" }} },
  } }
local byCost = E.ProfessionLeveling.Plan(input)
assert(byCost.reachableSkill == 14 and byCost.steps[1].id == 801 and byCost.steps[1].crafts == 4, "default is lowest cost")
input.goal = "fewestCrafts"
local byCrafts = E.ProfessionLeveling.Plan(input)
assert(byCrafts.reachableSkill == 14 and byCrafts.steps[1].id == 802 and byCrafts.steps[1].crafts == 2,
  "choosing fewest crafts recommends the two-point recipe")
input.goal, input.compareRoutes = "lowestCost", true
input.learned[801] = nil
input.recipes[1].source = { kind = "trainer", npcIds = { 20 } }
input.recipes[1].trainingCopper = 1
local relevant, choices = E.ProfessionLeveling.Plan(input)
assert(relevant.steps[1].kind == "learnRecipe" and relevant.steps[1].id == 801)
assert(choices[1].key == "recommended" and choices[1].plan == relevant)
assert(choices[2].key == "known" and choices[2].plan.steps[1].id == 802)
assert(choices[2].plan.purchaseCopper == 100 and choices[2].plan.reachableSkill == 14)
input.bags[2] = 2
local supplied, available = E.ProfessionLeveling.Plan(input)
assert(supplied.steps[1].id == 802 and supplied.purchaseCopper == 0 and available[1].plan == supplied)
input.bags[2], input.compareRoutes = nil, nil
input.learned[801] = true
input.goal = "netVendor"
input.recipes[2].output = { itemId = 99, minimum = 1 }
input.vendorValues = { [99] = 60 }
local byVendor = E.ProfessionLeveling.Plan(input)
assert(byVendor.steps[1].id == 802 and byVendor.vendorReturnCopper == 120 and byVendor.netVendorCopper == -20,
  "vendor return uses sale value for finished outputs")
input.targetSkill = 15
input.learned[801] = false
input.recipes[2].windows[1].toSkill = 13
input.recipes[3] = { id = 803, acquisitionSkill = 1, source = { kind = "starter" }, reagents = {{ itemId = 99, count = 1 }},
  windows = {{ fromSkill = 14, toSkill = 15, chance = 1, points = 1, evidence = "verified" }} }
input.learned[803] = true
local byLeftovers = E.ProfessionLeveling.Plan(input)
assert(byLeftovers.reachableSkill == 15 and byLeftovers.steps[1].id == 802 and byLeftovers.vendorReturnCopper == 60,
  "output consumed by later craft is excluded: " .. byLeftovers.reachableSkill .. "/" .. byLeftovers.steps[1].id .. "/" .. byLeftovers.vendorReturnCopper)


""")

lua.execute((addon / "modules/view_profession_leveling.lua").read_text(encoding="utf-8"))
lua.execute("""
local E = Everloot
local skill, cap, bag, owner, house = 73, 75, 0, "first", "Horde"
E.Readable = function(...) return ... end
E.CharacterKey = function() return owner end
E.CurrentRealm = function() return "Forever" end
E.CurrentAuctionMarket = function() return "Forever US PvE" end
E.AuctionPlace = E.CurrentAuctionMarket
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
assert(active.owner == "first" and active.plan == p and active.realm == "Forever US PvE" and active.characterRealm == "Forever")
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
E.CraftingPlan.Known = function() return { [10] = true } end
E.ProfessionLevelingData.professions[1].vendorBuyCopper[1] = nil
assert(V.Plan(171, 76, true, "lowestCost").steps[1].id == 11,
  "recommendation uses the verified barter alternative")
assert(V.Current().choices[2].key == "known", "learned-only path is offered")
assert(#V.ShopPlan().rows == 0)
assert(V.Plan(171, 76, true, "lowestCost", "known").steps[1].id == 10,
  "the selected comparison becomes the active route")
local list = V.ShopPlan(true)
assert(list.rows[1].id == 1 and list.rows[1].need == 1 and V.Current().routeKey == "known",
  "AH Shopping follows the selected route, including on refresh")

-- While shared prices are being checked no route is named, and nothing is offered to buy; both come back by themselves.
local checking, waiting, drew = true, nil, 0
E.AfterPriceCheck = function(key, f) assert(key == "leveling"); waiting = f end
E.Crafting = {}
E.Window = { CraftContext = function(market)
  assert(market == E.CurrentAuctionMarket(), "leveling reads the shared market")
  return { Market = function() if not checking then return 7, "scan" end end, RouteChecking = function() return checking end }
end }
E.Shopping.source, E.Shopping.Invalidate, E.Shopping.OnChange = "leveling", function() end, function() drew = drew + 1 end
assert(V.Plan(171, 76, true, "lowestCost", "known") == nil, "no route from prices that may change")
assert(V.Current().checking and V.Current().plan == nil and V.Current().choices == nil)
list = V.ShopPlan(true)
assert(list.checking and #list.rows == 0 and not list.searchable and list.searchWhy:find("being checked", 1, true))
checking = false
assert(waiting, "the check's end is waited for")()
assert(not V.Current().checking and V.Current().plan.steps[1].id == 10 and V.Current().routeKey == "known" and drew == 1,
  "the route that was asked for fills in when the check ends")
list = V.ShopPlan()
assert(not list.checking and #list.rows == 1, "and so does what to buy")

""")

window = fresh("{ installId = 'abcd-1234', toggles = {} }", """
UnitGUID = function() return "Player-1-0001" end
UnitLevel = function() return 60 end
CookingSkill = 150
GetProfessions = function() return 1, 2, 3 end
GetProfessionInfo = function(index)
  if index == 2 then return "Tailoring", 201, 231, 300, 0, 0, 197 end
  if index == 3 then return "Cooking", 202, CookingSkill, 225, 0, 0, 185 end
  return "Alchemy", 200, 124, 150, 0, 0, 171
end
""", extra=("modules/profession_leveling_data.lua", "modules/profession_leveling.lua", "modules/view_profession_leveling.lua"))
window.execute("""
local E = Everloot
E.OpenProfessionLeveling(171)
local p = E.Window.frame.professions
assert(p.mode == "leveling" and p.leveling.page:IsShown(), "the Professions page opens its Leveling screen")
assert(p.leveling.title:GetText():find("124 / 150", 1, true), "the screen shows live skill and cap")
local page = p.leveling.page
local originalHide = page.Hide
function page:Hide()
  local wasShown = self:IsShown()
  originalHide(self)
  if wasShown and self.scripts.OnHide then self.scripts.OnHide(self) end
end
local picker = p.leveling.professionOptions[2].parent
p.leveling.select.scripts.OnClick()
assert(picker:IsShown(), "the click refresh keeps the profession menu open")
assert(p.leveling.professionOptions[2]:GetText() == "Tailoring")
assert(p.leveling.professionOptions[3].professionIcon.path == 202, "Cooking option displays its live profession icon")
p.leveling.professionOptions[2].scripts.OnClick()
assert(not picker:IsShown(), "choosing a profession closes its menu")
assert(p.leveling.title:GetText():find("231 / 300", 1, true), "direct profession selection")
assert(p.leveling.select.professionIcon.path == 201, "selection uses Tailoring icon")
p.leveling.select.scripts.OnClick()
p.leveling.professionOptions[3].scripts.OnClick()
assert(E.ProfessionLevelingView.Current().target == 225, "below cap, the default is the current rank milestone")
CookingSkill = 225
E.ProfessionLevelingView.Refresh(p.leveling, true)
assert(p.leveling.nextTitle:GetText() == "Skill cap reached")
assert(p.leveling.nextRank:IsShown() and p.leveling.nextRank:GetText() == "Plan to 300")
p.leveling.nextRank.scripts.OnClick()
assert(E.ProfessionLevelingView.Current().target == 300)
assert(p.leveling.nextTitle:GetText() == "Pick up Clamlette Surprise", "the next action names the unaccepted quest")
C_QuestLog = { IsOnQuest = function(id) return id == 6610 end }
E.ProfessionLevelingView.Refresh(p.leveling, true)
assert(p.leveling.nextTitle:GetText() == "Complete Clamlette Surprise", "the accepted quest is the next route step")
C_QuestLog = nil
p.leveling.select.scripts.OnClick()
p.leveling.professionOptions[1].scripts.OnClick()
p.leveling.target:SetText("250")
p.leveling.target.scripts.OnEnterPressed(p.leveling.target)
assert(E.ProfessionLevelingView.Current().target == 250, "target edits reach the planner")
local V = E.ProfessionLevelingView
local fixture = V.Current()
local bags, batch = 0, 1
C_Spell = { GetSpellName = function() return "Light Leather" end }
C_TradeSkillUI = { GetRecipeInfo = function() return { relativeDifficulty = 0 } end }
E.Shopping = { ItemName = function(id) if id == 900002 then return "Ruined Leather Scraps" end end }
local catalog = E.ProfessionLevelingData.professions
for _, profession in ipairs(catalog) do
  if profession.id == 171 then
    table.insert(profession.recipes, { id = 900001, reagents = {{ itemId = 900002, count = 3 }} })
  end
end
V.Plan = function(...)
  local p = fixture.plan
  local active = V.Current()
  active.bags = { [900002] = bags }
  p.steps = {{ kind = "craft", skill = 124, toSkill = 125, crafts = batch, id = 900001 }}
  p.cart = {{ itemId = 900002, owned = bags, produced = 0, need = 3 - bags, vendor = 0, auction = 3 - bags, unpriced = 0 }}
  p.reachableSkill = 125
  p.inventoryKnown, p.status, p.firstBlocker = true, "conditional", { skill = 125, reason = "recipe" }
  return p
end
V.Refresh(p.leveling, true)
assert(p.leveling.title:GetText():find("125 of 250", 1, true), "known coverage is visible")
assert(p.leveling.summary:GetText():find("Materials to 125", 1, true), "partial-route costs say where they end")
assert(p.leveling.nextTitle:GetText():find("Get 3 Ruined Leather Scraps", 1, true), "next step names the actual shortage")
assert(p.leveling.nextMeta:GetText():find("Orange", 1, true), "difficulty is visible in text")
p.leveling.tabs.cart.scripts.OnClick()
assert(p.leveling.rows[1].title:GetText():find("Ruined Leather Scraps", 1, true), "Materials opens directly")
assert(p.leveling.rows[1].value:GetText():find("Buy 3", 1, true), "the selected tab shows the missing quantity")
local searched
E.AuctionTab = { OpenMaterialInBuy = function(id, name)
  searched = { id, name }
  return false, "Open the auction house first."
end }
local materialRow = p.leveling.rows[1]
materialRow.scripts.OnClick(materialRow, "LeftButton")
assert(searched[1] == 900002 and searched[2] == "Ruined Leather Scraps")
assert(p.leveling.note.text == "Open the auction house first.", "the player sees why the search did not open")
searched = nil
materialRow.scripts.OnClick(materialRow, "RightButton")
assert(not searched and materialRow.detail:IsShown(), "right click keeps the source details available")
E.AuctionTab.OpenMaterialInBuy = function(id) searched = id; return true end
materialRow.scripts.OnClick(materialRow, "LeftButton")
assert(searched == 900002 and not E.Window.frame:IsShown(), "native Buy search stays visible")
E.Window.frame:Show()
bags = 3
V.Refresh(p.leveling, true)
assert(p.leveling.nextTitle:GetText():find("Craft 1 x Light Leather", 1, true), "new bag stock makes the next step actionable")
assert(p.leveling.rows[1].value:GetText():find("Buy 0", 1, true), "the current tab updates with the plan")
assert(#V.ShopPlan().rows == 0, "the same fresh inputs remove the AH shortage")
batch = 9
V.Refresh(p.leveling, true)
assert(p.leveling.nextTitle:GetText():find("Craft 1 x Light Leather", 1, true), "the suggestion is limited to what is in bags")
p.leveling.tabs.route.scripts.OnClick()
p.leveling.rows[1].scripts.OnClick(p.leveling.rows[1])
assert(p.leveling.rows[1].detail:IsShown(), "opening a route row reveals its details")

local group = V.Current().plan
local mat = V.Current()
mat.prices[900002] = { vendor = 25 }
local measured
for _, profession in ipairs(catalog) do
  if profession.id == 171 then
    measured = profession.recipes[#profession.recipes]
    measured.windows = {{fromSkill = 124, toSkill = 130, points = 1, chance = 1, chanceAtEnd = 0, evidence = "modeled"}}
  end
end
V.Plan = function()
  group.steps = {{kind = "craft", skill = 124, toSkill = 128, crafts = 6, id = 900001, probabilistic = true}}
  return group
end
V.Refresh(p.leveling, true)
local selected = p.leveling.rows[1]
assert(selected.detail.text:find("Materials if bought", 1, true))
assert(selected.chart:IsShown() and selected.chart.range.text == "Skill 124 to 127")
assert(selected.chart.dots[1].point[5] > selected.chart.dots[4].point[5], "chance drops along the modeled skill range")
local planFixture = V.Current().plan
C_Spell = { GetSpellName = function() return "Bristle Whisker Catfish" end, GetSpellTexture = function() return 999 end }
local recipeCached = false
C_Item = {
  GetItemNameByID = function(id)
    if id == 6330 and recipeCached then return "Recipe: Bristle Whisker Catfish" end
  end,
  GetItemInfoInstant = function(id) return id, nil, nil, nil, id + 1 end,
}
GameTooltip = {
  SetOwner = function(self, owner) self.owner = owner end,
  SetItemByID = function(self, id) self.item = id end,
  Show = function(self) self.shown = true end,
  Hide = function(self) self.shown = false end
}
local active = V.Current()
active.bags = {}
planFixture.steps = {{ kind = "learnRecipe", id = 7755, skill = 150, source = { kind = "teaching-item", teachingItemIds = { 6330 } } }}
V.Plan = function() return planFixture end
V.Refresh(p.leveling, true)
assert(p.leveling.nextMeta.text == "Get the recipe", "cold-cache recipe has a readable fallback")
recipeCached = true
V.Refresh(p.leveling, true)
assert(p.leveling.nextMeta.text == "Get Recipe: Bristle Whisker Catfish")
assert(p.leveling.icon.path == 6331, "learn step uses the pattern icon instead of the spell glyph")
local card = p.leveling.card
card.scripts.OnEnter(card)
assert(GameTooltip.item == 6330 and GameTooltip.shown, "next action hovers the teaching item")
card.scripts.OnLeave(card)
assert(not GameTooltip.shown)
local row = p.leveling.rows[1]
row.scripts.OnEnter(row)
assert(GameTooltip.item == 6330, "route unlock hovers the same recipe item")
active.bags = { [6330] = 1 }
V.Refresh(p.leveling, true)
assert(p.leveling.nextMeta.text == "Use Recipe: Bristle Whisker Catfish")


local alternate = { reachableSkill = 250, purchaseCopper = 100, trainingCopper = 0, steps = {
  { kind = "craft", id = 7755, skill = 150, toSkill = 250, crafts = 1, probabilistic = false }
} }
active.choices = { { key = "recommended", plan = planFixture }, { key = "known", plan = alternate } }
p.leveling.tabs.choices.scripts.OnClick()
assert(p.leveling.rows[2].title.text:find("Recipes you already know", 1, true))
local applied
V.Plan = function(_, _, _, _, routeKey) applied = routeKey; active.routeKey = routeKey; return planFixture end
local comparison = p.leveling.rows[2]
comparison.scripts.OnClick(comparison)
assert(applied == "known" and p.leveling.kind == "route", "choosing a route applies it and opens its steps")

""")

print(f"Profession leveling parity: {len(fixtures)} fixtures PASS")
