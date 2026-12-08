"""Run with: python addon/tests/recipe_search_contract.py (needs lupa)

Search auction house in the profession window's recipe panel (modules/native_crafting.lua): with the auction house
open, one press searches the crafted item and then every reagent for the chosen craft count (modules/shopping.lua
S.SearchRecipe), one browse query at a time through the one-item search the shopping lists already use, the next one
sent only when the client's throttle is ready, from the panel's once-a-second S.Tick. The Everloot tab opens on a
results page (modules/auctiontab.lua) that fills in as replies arrive: each item's lowest ask, its total for the
count, how many are listed, a Buy button per row, and a footer with the materials, the sale and the profit after the
house's cut, worked out the way the recipe calculator works it out. The queue goes when the house closes or the
player searches another recipe; the profession window's own events leave it alone. No other auction house call is
made: nothing is posted, bid on or bought, and nothing is saved.
"""
import re
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]

# The only auction house calls the search makes are the ones the price scan's fallback already makes.
ALLOWED = {"SendBrowseQuery", "GetBrowseResults", "IsThrottledMessageSystemReady", "HasFullBrowseResults"}
for name in ["modules/shopping.lua", "modules/auctiontab.lua", "modules/native_crafting.lua"]:
    source = (root / name).read_text(encoding="utf-8")
    code = "\n".join(line.split("--")[0] for line in source.splitlines())
    used = set(re.findall(r"C_AuctionHouse\.(\w+)", code))
    assert used <= ALLOWED, f"{name} calls auction house functions beyond the search: {used - ALLOWED}"
    for word in ["E:Store", "EverlootDB.records", "PostItem", "PostCommodity", "PlaceBid", "StartCommoditiesPurchase",
                 "ConfirmCommoditiesPurchase", "CancelAuction", "SendAddonMessage"]:
        assert word not in code, f"{name}: {word} found; the recipe search only reads the house"


def block(path: str, start: str, end: str) -> str:
    text = (root / path).read_text(encoding="utf-8")
    i = text.index(start)
    return text[i:text.index(end, i)]


# The player reads plain words: the new code's strings name no plan, source, revision, query, browse or token.
NEW_CODE = (block("modules/shopping.lua", "-- Searching a recipe", "-- Recipe plans")
            + block("modules/auctiontab.lua", "-- The recipe search page", "--- Shows the price lookup")
            + block("modules/native_crafting.lua", "-- Search auction house", "local function drawControls"))
JARGON = re.compile(r"\b(plans?|sources?|revisions?|quer(y|ies)|browse|tokens?)\b", re.I)
for literal in re.findall(r'"((?:[^"\\]|\\.)*)"', "\n".join(line.split("--")[0] for line in NEW_CODE.splitlines())):
    assert not JARGON.search(literal), f"jargon in a player-facing string: {literal!r}"
for sentence in ['"Search auction house"', '"Open the auction house first."',
                 '"Searches this house for the crafted item and every reagent, then shows what the craft costs and pays."',
                 '"What this craft costs and sells for at this house right now."',
                 '"Nothing listed for this recipe right now."', '"Search again"', '"Buy"']:
    assert sentence in NEW_CODE, f"missing from the Lua: {sentence}"

API = """
function hooksecurefunc(object, key, callback)
  if type(object) ~= 'table' then return end
  local original = object[key]
  object[key] = function(self, ...) original(self, ...); callback(self, ...) end
end
function fireNative(event, name)
  for _, frame in ipairs(created) do
    if frame.events[event] and frame.onEvent then frame:onEvent(event, name) end
  end
end
function shopEvent(event, arg1) Everloot.Shopping.frame.onEvent(Everloot.Shopping.frame, event, arg1) end
function openProfessions()
  form = CreateFrame('Frame')
  form.GetBottom = function() return 100 end
  form.GetLeft = function() return 0 end
  form.IsVisible = function(self) return self.shown end
  form.isInspection, form.transaction = false, false
  form.Reagents = { IsShown = function() return true end, GetBottom = function() return 270 end }
  form.OptionalReagents, form.FinishingReagents, form.Concentrate, form.AllocateBestQualityCheckbox = false, false, false, false
  form.TrackRecipeCheckbox = { IsShown = function() return true end, GetLeft = function() return 222 end }
  function form:GetRecipeInfo() return self.selected end
  function form:Init(recipe, schematic) self.selected, self.recipeSchematic = recipe, schematic end
  ProfessionsFrame = { CraftingPage = { SchematicForm = form } }
end
function panel()
  local matches = {}
  for _, frame in ipairs(created) do
    if frame.kind == 'Button' and frame.parent == form then matches[#matches + 1] = frame end
  end
  assert(#matches == 1, 'one estimate inside the native form')
  return matches[1]
end
-- Buttons remember whether they are enabled, so a test can read it back.
local F = getmetatable(CreateFrame('Frame'))
F.Disable = function(self) self.enabled = false end
F.Enable = function(self) self.enabled = true end
F.IsEnabled = function(self) return rawget(self, 'enabled') ~= false end
F.GetStringWidth = function(self) return 6 * #tostring(rawget(self, 'text') or '') end
EverlootPricesDB = {}
priceStatus = 'ready'
NAMES = { [1] = 'Raw Brilliant Smallfish', [2] = 'Thorium Bar', [3] = 'Arcane Crystal', [4] = 'Brilliant Smallfish' }
C_Item = { GetItemNameByID = function(id) return NAMES[id] end }
GetItemInfo = function(item)
  local name = NAMES[item]
  if name then return name, '|cffffffff|Hitem:' .. item .. '::|h[' .. name .. ']|h|r' end
end
GameTooltip = { lines = {} }
function GameTooltip:SetOwner(owner, anchor) self.owner, self.anchor, self.lines = owner, anchor, {} end
function GameTooltip:IsOwned(owner) return self.owner == owner end
function GameTooltip:AddLine(text) table.insert(self.lines, text) end
function GameTooltip:Show() self.shown = true end
function GameTooltip:Hide() self.shown = false; self.owner = nil end
function tooltip() return table.concat(GameTooltip.lines, '\\n') end
function slot(id, count)
  return { required = true, dataSlotType = 1, reagentType = 1, quantityRequired = count, reagents = { { itemID = id } } }
end
-- The auction house as the search sees it: every field read is noted, so the test can say no other call was made.
touched, queries = {}, {}
ready = true
browse = {}
full = true
local house = {
  SendBrowseQuery = function(q) queries[#queries + 1] = q end,
  GetBrowseResults = function() return browse end,
  IsThrottledMessageSystemReady = function() return ready end,
  HasFullBrowseResults = function() return full end,
}
C_AuctionHouse = setmetatable({}, { __index = function(_, k) touched[#touched + 1] = k; return house[k] end })
function touchedOnly(allowed)
  for _, k in ipairs(touched) do assert(allowed[k], 'an auction house call beyond the search: ' .. k) end
end
ALLOWED = { SendBrowseQuery = true, GetBrowseResults = true, IsThrottledMessageSystemReady = true, HasFullBrowseResults = true }
function openHouse()
  AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
  AuctionHouseFrame.Tabs = { CreateFrame('Button', 'Buy') }
  fire('AUCTION_HOUSE_SHOW'); fireNative('AUCTION_HOUSE_SHOW'); drain()
end
function closeHouse()
  fire('AUCTION_HOUSE_CLOSED'); shopEvent('AUCTION_HOUSE_CLOSED'); fireNative('AUCTION_HOUSE_CLOSED'); drain()
end
function listing(id, price, quantity)
  return { itemKey = { itemID = id, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = price, totalQuantity = quantity }
end
function reply(rows) browse = rows; shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED') end
function click(b) assert(b.scripts.OnClick, 'a button') b.scripts.OnClick(b) end
"""
PRICES = """
local prices = { [1] = 200, [2] = 500, [3] = 700, [4] = 900 }
function Everloot:CommunityPrice(realm, id)
  if priceStatus == 'ready' and prices[id] then return { market = prices[id], day = '2026-10-30' } end
end
function Everloot:PriceFile(realm) return { status = priceStatus, house = 'Alliance', asOf = '2026-10-30' } end
"""


def world():
    lua = fresh("{ installId = 'abcd-1234', records = {} }", API,
                extra=("modules/recipe_cooldown_data.lua", "modules/crafting_plan.lua", "modules/shopping.lua", "modules/auctiontab.lua"))
    lua.execute(PRICES)
    lua.execute((root / "modules" / "native_crafting.lua").read_text(encoding="utf-8"))
    return lua


lua = world()
lua.execute("""
local E, S, T = Everloot, Everloot.Shopping, Everloot.AuctionTab
local money = S.Money
openProfessions()
fireNative('ADDON_LOADED', 'Blizzard_Professions')
fireNative('TRADE_SKILL_SHOW')
local fish = { recipeID = 7751, name = 'Brilliant Smallfish', learned = true }
local schematic = { outputItemID = 4, quantityMin = 2, quantityMax = 2, reagentSlotSchematics = { slot(1, 1), slot(2, 2) } }
form:Init(fish, schematic)
drain()
local p = panel()
assert(p.shown and p.hasShoppingRoom, 'the panel has its planning row')

-- (g) With the house closed the button is there, named plainly, disabled, and its hover says what to do.
assert(p.search and p.search.shown and p.search.text == 'Search auction house', tostring(p.search and p.search.text))
assert(p.search.enabled == false, 'disabled while the house is closed')
p.search.scripts.OnEnter(p.search)
assert(tooltip():find('Open the auction house first.', 1, true), tooltip())
p.search.scripts.OnLeave(p.search)
click(p.search)
assert(#queries == 0 and S.Recipe() == nil, 'a press with the house closed sends nothing')
assert(p.search.point[1] == 'BOTTOMLEFT' and p.search.point[5] == 18 and p.add.point[5] == 0, 'one row above Add to shopping list')
-- Add to shopping list says what it does before it is pressed.
p.add.scripts.OnEnter(p.add)
assert(tooltip():find('press once to preview, again to save', 1, true), tooltip())
p.add.scripts.OnLeave(p.add)

-- The house opens: the panel redraws from the auction house event and the button comes alive.
openHouse()
assert(E.auctionHouseOpen and T.panel and T.panel.recipe, 'the tab built its results page')
assert(p.search.enabled == true, 'enabled with the house open')
p.search.scripts.OnEnter(p.search)
assert(tooltip():find('Searches this house for the crafted item and every reagent, then shows what the craft costs and pays.', 1, true), tooltip())
p.search.scripts.OnLeave(p.search)
-- A running scan blocks it, in words.
local scanning = E.Scanning
E.Scanning = function() return true end
drain(); E.RefreshNativeCrafting(); drain()
assert(p.search.enabled == false)
p.search.scripts.OnEnter(p.search)
assert(tooltip():find('A price scan is running', 1, true), tooltip())
E.Scanning = scanning
E.RefreshNativeCrafting(); drain()
assert(p.search.enabled == true)

-- (a) Three crafts, one press: the crafted item goes first; the reagents wait with their counts for the count.
click(p.plus); click(p.plus)
assert(p.countText.text == '3 crafts')
touched = {}
click(p.search)
assert(#queries == 1 and queries[1].searchString == 'Brilliant Smallfish', 'the crafted item is searched first: ' .. tostring(queries[1] and queries[1].searchString))
local r = S.Recipe()
assert(r and r.recipe.id == 7751 and r.recipe.name == 'Brilliant Smallfish' and r.recipe.product == 4 and r.recipe.crafts == 3, 'the recipe is kept')
assert(#r.rows == 3 and r.rows[1].itemId == 4 and r.rows[1].product and r.rows[1].status == 'searching')
assert(r.rows[2].itemId == 1 and r.rows[2].count == 3 and r.rows[2].status == 'waiting', 'one per craft, three crafts')
assert(r.rows[3].itemId == 2 and r.rows[3].count == 6 and r.rows[3].status == 'waiting', 'two per craft, three crafts')
assert(not r.done and r.total == 3 and r.answered == 0)
-- The Everloot tab opened on the results page.
assert(T.panel.shown and T.panel.mode == 'recipe' and T.panel.recipe.page.shown and not T.panel.shop.page.shown, 'the tab shows the results page')
local page = T.panel.recipe
assert(page.title.text == 'Brilliant Smallfish × 3 crafts', page.title.text)
assert(page.purpose.text == 'What this craft costs and sells for at this house right now.', page.purpose.text)
assert(page.head.name.text == 'Item' and page.head.need.text == 'Need' and page.head.each.text == 'Each'
  and page.head.total.text == 'Total' and page.head.listed.text == 'Listed', 'plain column heads')
assert(page.footer.text == 'Searching 1 of 3...', page.footer.text)
-- Reagents first, the crafted item last; each row says where it is.
assert(page.rows[1].shown and page.rows[1].name.text == 'Raw Brilliant Smallfish' and page.rows[1].need.text == '3'
  and page.rows[1].each.text == 'waiting' and page.rows[1].buy.text == 'Buy', tostring(page.rows[1].each.text))
assert(page.rows[2].name.text == 'Thorium Bar' and page.rows[2].need.text == '6')
assert(page.rows[3].name.text == 'Brilliant Smallfish' and page.rows[3].need.text == 'makes 6' and page.rows[3].each.text == 'searching...')
assert(not page.rows[4].shown and not page.empty.shown and page.again.shown)

-- (b) One query waits at a time; the next goes only when the throttle is ready, from S.Tick (the panel's second).
T.Refresh(); S.Tick()
assert(#queries == 1, 'nothing more while the first waits')
ready = false
reply({ listing(4, 900, 10) })
r = S.Recipe()
assert(r.rows[1].status == 'done' and r.rows[1].found.min == 900 and r.rows[1].found.quantity == 10, 'the reply fills the crafted item')
assert(#queries == 1, 'the next waits for the throttle')
T.Refresh()
assert(#queries == 1 and page.footer.text == 'Searching 2 of 3...', page.footer.text)
ready = true
T.Refresh()
assert(#queries == 2 and queries[2].searchString == 'Raw Brilliant Smallfish', 'the tick sends the next once the throttle is ready')
assert(S.Recipe().rows[2].status == 'searching' and page.rows[1].each.text == 'searching...')

-- (c) A reply lands in the row with its item id; the row shows each, the total for the count and how many listed.
reply({ listing(1, 200, 50), listing(9, 1, 1) })
r = S.Recipe()
assert(r.rows[2].status == 'done' and r.rows[2].found.min == 200 and r.rows[3].status == 'searching', 'the right row, by item id')
assert(page.rows[1].each.text == money(200) and page.rows[1].total.text == money(600) and page.rows[1].listed.text == '50',
  page.rows[1].each.text .. ' / ' .. page.rows[1].total.text)
assert(#queries == 3 and queries[3].searchString == 'Thorium Bar', 'a reply with the throttle ready sends the next at once')
assert(page.footer.text == 'Searching 3 of 3...', page.footer.text)

-- (d) A reagent with nothing listed is left out of the cost and counted in the note; no profit is claimed.
full = true
reply({})
r = S.Recipe()
assert(r.done and r.rows[3].status == 'none' and r.notListed == 1 and r.cost == 600 and not r.costComplete and r.profit == nil, 'no profit without every reagent')
assert(r.revenue == 5400, 'the sale for three crafts of two: ' .. tostring(r.revenue))
assert(page.footer.text == 'Profit unknown: 1 reagent not listed.', page.footer.text)
assert(page.rows[2].each.text == 'none listed' and page.rows[2].total.text == '-')
assert(page.rows[3].each.text == money(900) and page.rows[3].total.text == money(5400) and page.rows[3].listed.text == '10')
assert(#queries == 3, 'a finished search sends nothing more')
T.Refresh(); T.Refresh()
assert(#queries == 3)

-- Search again runs the same recipe over; with everything listed the footer has the totals, with the house's cut.
click(page.again)
assert(#queries == 4 and queries[4].searchString == 'Brilliant Smallfish' and S.Recipe().rows[1].status == 'searching')
assert(page.footer.text == 'Searching 1 of 3...', page.footer.text)
reply({ listing(4, 900, 10) })
reply({ listing(1, 200, 50) })
reply({ listing(2, 500, 8) })
r = S.Recipe()
assert(#queries == 6 and r.done and r.costComplete and r.cost == 3600, 'materials: 3 x 200 + 6 x 500')
local sale, cut, net = E.Crafting.Sale({ value = 900, yield = 2, cut = r.cut, cost = 0, destination = 'ah' }, 3)
assert(r.cut == 5 and sale == 5400 and cut == 270 and r.revenue == sale and r.profit == net - 3600 and r.profit == 1530,
  'the calculator\\'s cut: ' .. tostring(r.profit))
assert(page.footer.text == 'Materials ' .. money(3600) .. '  ·  Sells for ' .. money(5400) .. '  ·  Profit |cff80e080+' .. money(1530) .. '|r',
  page.footer.text)
assert(page.rows[2].each.text == money(500) and page.rows[2].total.text == money(3000) and page.rows[2].listed.text == '8')
-- A loss is red and signed.
click(page.again)
reply({ listing(4, 100, 10) }); reply({ listing(1, 200, 50) }); reply({ listing(2, 500, 8) })
assert(S.Recipe().profit == -3030 and page.footer.text:find('Profit |cffff8080' .. money(-3030) .. '|r', 1, true), page.footer.text)

-- Buy opens the item in the house's own Buy search and leaves the shopping list alone.
local house = AuctionHouseFrame
local buy = {}
AuctionHouseFrameDisplayMode = { Buy = buy }
Enum.AuctionHouseFilter = { ExactMatch = 5 }
function house:GetCategoriesList() return { SetSelectedCategory = function() end } end
function house:SetDisplayMode(mode) self.displayMode = mode end
function house:SetSearchText(name) self.searchText = name; return true end
function house:SendBrowseQuery(name, minLevel, maxLevel, filters) queries[#queries + 1] = { searchString = name, filters = filters } end
click(page.rows[1].buy)
assert(house.displayMode == buy and house.searchText == 'Raw Brilliant Smallfish' and queries[#queries].filters[1] == 5, 'Buy fills the house search')
assert(not T.panel.shown and EverlootDB.shopping == nil and not T.buyContext.shown, 'no list is made or changed')
T.Show()
assert(T.panel.mode == 'recipe' and page.page.shown, 'the results are still there on return')

-- The profession window closing (and every other shopping-page invalidation) keeps the results: the player may
-- close it to look at the house.
local before = S.Recipe()
shopEvent('TRADE_SKILL_CLOSE'); fireNative('TRADE_SKILL_CLOSE'); drain()
S.Invalidate('plan')
assert(S.Recipe().rows == before.rows and S.Recipe().done and S.Recipe().profit == -3030, 'results stay when the profession window closes')
-- Mid-run too: the queue goes on after the window closes.
fireNative('TRADE_SKILL_SHOW'); drain()
click(p.search)
assert(#queries == 11 and queries[11].searchString == 'Brilliant Smallfish')
shopEvent('TRADE_SKILL_CLOSE')
reply({ listing(4, 900, 10) })
assert(S.Recipe().rows[1].status == 'done' and #queries == 12, 'the reply counts and the next reagent goes out')

-- (e) The house closing clears the queue; the reply to the query still out is ignored.
closeHouse()
assert(S.Recipe() == nil, 'nothing kept once the house closes')
assert(not T.panel.shown)
reply({ listing(1, 1, 1) })
assert(S.Found(1) == nil or S.Found(1).min ~= 1, 'a late reply never fills anything')
assert(#queries == 12, 'and sends nothing')
now = now + S.WAIT; S.Tick()
assert(p.search.enabled == false, 'the button is disabled again')
-- Reopened: the results page starts empty and says how to begin.
openHouse()
T.Show()
assert(page.page.shown and page.empty.shown and page.empty.text == 'Open a recipe in your profession window and press Search auction house.'
  and page.footer.text == '' and not page.again.shown and not page.rows[1].shown, tostring(page.empty.text))
-- Searching another recipe replaces the first; a reply to the first's query is a price, never a row of the second.
click(p.search)
assert(#queries == 13 and queries[13].searchString == 'Brilliant Smallfish')
form:Init({ recipeID = 17187, name = 'Transmute: Arcanite', learned = true },
  { outputItemID = 4, quantityMin = 1, quantityMax = 1, reagentSlotSchematics = { slot(2, 1), slot(3, 1) } })
drain()
click(p.search)
r = S.Recipe()
assert(r.recipe.id == 17187 and r.recipe.crafts == 1 and r.rows[1].status == 'waiting' and #queries == 13, 'the new recipe waits for the query still out')
reply({ listing(4, 900, 10) })
r = S.Recipe()
assert(r.recipe.id == 17187 and r.rows[1].status == 'searching' and #queries == 14 and queries[14].searchString == 'Brilliant Smallfish',
  'the earlier reply fills no row; the new recipe starts with its own crafted item')
assert(page.title.text == 'Transmute: Arcanite × 1 craft', page.title.text)
-- Nothing listed at all is said plainly.
reply({}); reply({}); reply({})
assert(S.Recipe().done and page.footer.text == 'Nothing listed for this recipe right now.', page.footer.text)
-- A refused search marks its row and the next goes out when the throttle allows; the footer asks for another press.
click(page.again)
assert(#queries == 17)
ready = false
shopEvent('AUCTION_HOUSE_BROWSE_FAILURE')
assert(S.Recipe().rows[1].status == 'failed' and #queries == 17 and S.Recipe().rows[2].status == 'waiting')
ready = true
T.Refresh()
assert(#queries == 18 and S.Recipe().rows[2].status == 'searching')
reply({ listing(2, 500, 8) })
now = now + S.WAIT; T.Refresh()
assert(S.Recipe().rows[3].status == 'failed' and S.Recipe().done, 'a search the house never answered is let go')
assert(page.footer.text == 'Profit unknown: the crafted item was not searched, 1 reagent not searched. Press Search again.', page.footer.text)
-- A recipe whose reagents are not all known cannot be searched, and says so on the button.
local alternative = slot(2, 1)
alternative.reagents[2] = { itemID = 3 }
form:Init(fish, { outputItemID = 4, quantityMin = 1, quantityMax = 1, reagentSlotSchematics = { alternative } })
drain()
assert(p.search.enabled == false)
p.search.scripts.OnEnter(p.search)
assert(tooltip():find('Some reagents are not known', 1, true), tooltip())
assert(EverlootDB.shopping == nil and EverlootDB.craftingPlans == nil, 'nothing saved')
-- Price lookup and Shopping list are the way off the results page; the results stay for a return.
T.SetMode('lookup')
assert(not page.page.shown and T.panel.lookup.shown)
T.SetMode('shop')
assert(T.panel.shop.page.shown and not page.page.shown)
touchedOnly(ALLOWED)
assert(not E.Window.failed)
""")

# A crowded form that has no room for the planning row has none for the search row either.
lua = world()
lua.execute("""
openProfessions()
fireNative('ADDON_LOADED', 'Blizzard_Professions')
fireNative('TRADE_SKILL_SHOW')
form.Reagents.GetBottom = function() return 155 end
form:Init({ recipeID = 7751, name = 'Brilliant Smallfish', learned = true },
  { outputItemID = 4, quantityMin = 2, quantityMax = 2, reagentSlotSchematics = { slot(1, 1) } })
drain()
local p = panel()
assert(p.shown and not p.hasShoppingRoom and not p.hasSearchRoom and not p.search.shown and not p.add.shown,
  'the footer placement keeps Blizzard controls clear')
""")

print("recipe search contract PASS: one press queues the crafted item then the reagents for the count, one query at a "
      "time, the next from the tick when the throttle is ready; replies fill rows by item id; totals use the calculator's "
      "cut; unlisted reagents are counted, not priced; the house closing clears the queue and a late reply is ignored; "
      "the profession window's events leave the results alone; the panel button is disabled with its reason; plain words")
