"""Run with: python addon/tests/recipe_search_contract.py (needs lupa)

Search auction house in the profession window's recipe panel (modules/native_crafting.lua): with the auction house
open, one press makes (or replaces) a shopping list named after the recipe, the crafted item first and then every
reagent for the chosen craft count (modules/shopping.lua S.SearchRecipe, S.PutRecipeList), chooses it and searches it
whole through the one queue every list search uses (S.SearchList): one browse query at a time, the next sent only
when the client's throttle is ready, from the panel's once-a-second S.Tick. The Everloot tab opens on the Shopping
list page (modules/auctiontab.lua) with that list chosen; its results fill in as replies arrive, each item's lowest
buyout and how many are listed, and the footer counts the answers then says the materials, the sale and the profit
after the house's cut, worked out the way the recipe calculator works it out (S.Recipe). Each reply is folded into
this house's seen rows (modules/auction_seen.lua), so the recipe panel's cost moves with the search. The queue goes
when the house closes or another list is searched; the profession window's own events leave it alone. No other
auction house call is made: nothing is posted, bid on or bought.
"""
import re
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]

# The only auction house calls the search makes are the ones the price scan's fallback already makes.
ALLOWED = {"SendBrowseQuery", "GetBrowseResults", "IsThrottledMessageSystemReady", "HasFullBrowseResults", "RequestMoreBrowseResults"}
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


# The player reads plain words: the code's strings name no plan, source, revision, query, browse or token. A literal
# without a space is a code key ("plan", "manual"), not something the player reads; "Buying plan" is the one allowed
# use of plan (shopping_panes_contract.py scans the whole page the same way).
NEW_CODE = (block("modules/shopping.lua", "-- Searching a list", "-- Recipe plans")
            + block("modules/auctiontab.lua", "-- Adds what the search row says", "local function money(copper)")
            + block("modules/native_crafting.lua", "-- Search auction house", "local function drawControls"))
JARGON = re.compile(r"\b(plans?|sources?|revisions?|quer(y|ies)|browse|tokens?)\b", re.I)
for literal in re.findall(r'"((?:[^"\\]|\\.)*)"', "\n".join(line.split("--")[0] for line in NEW_CODE.splitlines())):
    if " " not in literal:
        continue
    assert not JARGON.search(re.sub(r"buying plan", "", literal, flags=re.I)), f"jargon in a player-facing string: {literal!r}"
for sentence in ['"Search auction house"', '"Open the auction house first."',
                 '"Searches this house for the crafted item and every reagent, then shows what the craft costs and pays."',
                 '"Nothing listed for this recipe right now."', '"Search list"', '"Press Search list to price this recipe."']:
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
ALLOWED = { SendBrowseQuery = true, GetBrowseResults = true, IsThrottledMessageSystemReady = true, HasFullBrowseResults = true,
  RequestMoreBrowseResults = true }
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
                extra=("modules/recipe_cooldown_data.lua", "modules/crafting_plan.lua", "modules/shopping.lua",
                       "modules/auction_seen.lua", "modules/auctiontab.lua"))
    lua.execute(PRICES)
    # The clock sits on the price file's day, so a row seen now outranks the community value of that day.
    lua.execute("now = Everloot.DayNumber('2026-10-30') * 86400 + 3600")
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

-- (a) Three crafts, one press: a list named after the recipe, the crafted item first and then the reagents for the
-- count, chosen and searched whole; the crafted item's search goes out first and the reagents wait.
click(p.plus); click(p.plus)
assert(p.countText.text == '3 crafts')
touched = {}
click(p.search)
assert(#queries == 1 and queries[1].searchString == 'Brilliant Smallfish', 'the crafted item is searched first: ' .. tostring(queries[1] and queries[1].searchString))
local list = S.Active()
assert(list and list.name == 'Brilliant Smallfish' and #S.DB().lists == 1, 'the recipe has its own list, chosen')
assert(list.recipe.id == 7751 and list.recipe.product == 4 and list.recipe.crafts == 3 and list.recipe.minimum == 2 and list.recipe.maximum == 2,
  'the list remembers its recipe')
assert(#list.items == 3 and list.items[1].itemId == 4 and list.items[1].want == 3, 'the crafted item first, one per craft')
assert(list.items[2].itemId == 1 and list.items[2].want == 3 and list.items[3].itemId == 2 and list.items[3].want == 6, 'the reagents for three crafts')
local q = S.ListResults()
assert(q and q.name == 'Brilliant Smallfish' and #q.rows == 3 and q.rows[1].itemId == 4 and q.rows[1].status == 'searching', 'the queue is the list\\'s')
assert(q.rows[2].status == 'waiting' and q.rows[3].status == 'waiting' and not q.done and q.total == 3 and q.answered == 0)
local r = S.Recipe()
assert(r and r.recipe.id == 7751 and r.recipe.name == 'Brilliant Smallfish' and r.recipe.product == 4 and r.recipe.crafts == 3, 'the recipe is kept')
assert(#r.rows == 3 and r.rows[1].itemId == 4 and r.rows[1].product and r.rows[1].status == 'searching')
assert(r.rows[2].itemId == 1 and r.rows[2].count == 3 and r.rows[2].status == 'waiting', 'one per craft, three crafts')
assert(r.rows[3].itemId == 2 and r.rows[3].count == 6 and r.rows[3].status == 'waiting', 'two per craft, three crafts')
assert(not r.done and r.total == 3 and r.answered == 0)
-- The Everloot tab opened on the Shopping list page with the recipe's list chosen.
assert(T.panel.shown and T.panel.mode == 'shop' and T.panel.shop.page.shown, 'the tab shows the page')
local shop = T.panel.shop
assert(shop.lines[1].name.text == 'Brilliant Smallfish' and shop.lines[1].rename.shown, 'the recipe\\'s list is chosen')
assert(shop.lines[2].name.text == 'Brilliant Smallfish  ×3' and shop.lines[3].name.text == 'Raw Brilliant Smallfish  ×3'
  and shop.lines[4].name.text == 'Thorium Bar  ×6', tostring(shop.lines[3].name.text))
assert(shop.rightHeader.text == 'Results for Brilliant Smallfish', shop.rightHeader.text)
assert(shop.resultHead.price.text == 'Price' and shop.resultHead.name.text == 'Name' and shop.resultHead.available.text == 'Available', 'plain column heads')
assert(shop.footer.text == 'Searching 1 of 3...', shop.footer.text)
-- The crafted item heads the results and says what the crafts make; each row says where it is.
assert(shop.results[1].shown and shop.results[1].name.text == 'Brilliant Smallfish  |cffc9c3b0(makes 6)|r'
  and shop.results[1].price.text == 'searching...', tostring(shop.results[1].name.text))
assert(shop.results[2].name.text == 'Raw Brilliant Smallfish' and shop.results[2].price.text == 'waiting' and shop.results[2].available.text == '-')
assert(shop.results[3].name.text == 'Thorium Bar' and shop.results[3].price.text == 'waiting')
assert(not shop.results[4].shown and not shop.rightEmpty.shown and shop.searchListButton.shown and shop.searchListButton.text == 'Search list')

-- (b) One query waits at a time; the next goes only when the throttle is ready, from S.Tick (the panel's second).
T.Refresh(); S.Tick()
assert(#queries == 1, 'nothing more while the first waits')
ready = false
reply({ listing(4, 900, 10) })
r = S.Recipe()
assert(r.rows[1].status == 'done' and r.rows[1].found.min == 900 and r.rows[1].found.quantity == 10, 'the reply fills the crafted item')
assert(#queries == 1, 'the next waits for the throttle')
T.Refresh()
assert(#queries == 1 and shop.footer.text == 'Searching 2 of 3...', shop.footer.text)
assert(shop.results[1].price.text == money(900) and shop.results[1].available.text == '10', shop.results[1].price.text)
ready = true
T.Refresh()
assert(#queries == 2 and queries[2].searchString == 'Raw Brilliant Smallfish', 'the tick sends the next once the throttle is ready')
assert(S.Recipe().rows[2].status == 'searching' and shop.results[2].price.text == 'searching...')

-- (c) A reply lands in the row with its item id; the row shows the price and how many are listed. The reply is a
-- seen row too, this house's newest fact for the item, so the recipe panel's cost reads the just-found price.
assert(p.cost.text == 'Cost per craft: ' .. money(1200), 'before the find, the community prices: ' .. p.cost.text)
reply({ listing(1, 180, 50), listing(9, 1, 1) })
drain()
r = S.Recipe()
assert(r.rows[2].status == 'done' and r.rows[2].found.min == 180 and r.rows[3].status == 'searching', 'the right row, by item id')
assert(shop.results[2].price.text == money(180) and shop.results[2].available.text == '50', shop.results[2].price.text)
assert(#queries == 3 and queries[3].searchString == 'Thorium Bar', 'a reply with the throttle ready sends the next at once')
assert(shop.footer.text == 'Searching 3 of 3...', shop.footer.text)
local seenRow = E.AuctionSeen.Store('Forever', 'Alliance')[1]
assert(seenRow and seenRow[3] == 50 and seenRow[4] == 180 and seenRow[5] == 180 and seenRow[6] == now, 'the browse reply is folded like a Buy tab result')
assert(E:OwnScan('Forever', 'Alliance').items[1] == seenRow and S.Found(1).min == 180, 'and laid over the scan')
assert(p.cost.text == 'Cost per craft: ' .. money(1180), 'the recipe panel shows the just-found price: ' .. p.cost.text)

-- (d) A reagent with nothing listed is left out of the cost and counted in the note; no profit is claimed.
full = true
reply({})
r = S.Recipe()
assert(r.done and r.rows[3].status == 'none' and r.notListed == 1 and r.cost == 540 and not r.costComplete and r.profit == nil, 'no profit without every reagent')
assert(r.revenue == 5400, 'the sale for three crafts of two: ' .. tostring(r.revenue))
assert(shop.footer.text == '3 of 3 answered\\nProfit unknown: 1 reagent not listed.', shop.footer.text)
assert(shop.results[3].price.text == 'none' and shop.results[3].available.text == '-')
assert(E.AuctionSeen.Store('Forever', 'Alliance')[2][3] == 0, 'none listed is a seen fact too')
assert(#queries == 3, 'a finished search sends nothing more')
T.Refresh(); T.Refresh()
assert(#queries == 3)

-- Search list runs the same list over; with everything listed the footer has the totals, with the house's cut.
click(shop.searchListButton)
assert(#queries == 4 and queries[4].searchString == 'Brilliant Smallfish' and S.Recipe().rows[1].status == 'searching')
assert(shop.footer.text == 'Searching 1 of 3...', shop.footer.text)
reply({ listing(4, 900, 10) })
reply({ listing(1, 200, 50) })
reply({ listing(2, 500, 8) })
r = S.Recipe()
assert(#queries == 6 and r.done and r.costComplete and r.cost == 3600, 'materials: 3 x 200 + 6 x 500')
local sale, cut, net = E.Crafting.Sale({ value = 900, yield = 2, cut = r.cut, cost = 0, destination = 'ah' }, 3)
assert(r.cut == 5 and sale == 5400 and cut == 270 and r.revenue == sale and r.profit == net - 3600 and r.profit == 1530,
  'the calculator\\'s cut: ' .. tostring(r.profit))
assert(shop.footer.text == '3 of 3 answered\\nMaterials ' .. money(3600) .. '  ·  Sells for ' .. money(5400) .. '  ·  Profit |cff80e080+' .. money(1530) .. '|r',
  shop.footer.text)
assert(shop.results[3].price.text == money(500) and shop.results[3].available.text == '8')
-- A loss is red and signed.
click(shop.searchListButton)
reply({ listing(4, 100, 10) }); reply({ listing(1, 200, 50) }); reply({ listing(2, 500, 8) })
assert(S.Recipe().profit == -3030 and shop.footer.text:find('Profit |cffff8080' .. money(-3030) .. '|r', 1, true), shop.footer.text)

-- A result row opens the item in the house's own Buy search and leaves the list alone.
local house = AuctionHouseFrame
local buy = {}
AuctionHouseFrameDisplayMode = { Buy = buy }
Enum.AuctionHouseFilter = { ExactMatch = 5 }
function house:GetCategoriesList() return { SetSelectedCategory = function() end } end
function house:SetDisplayMode(mode) self.displayMode = mode end
function house:SetSearchText(name) self.searchText = name; return true end
function house:SendBrowseQuery(name, minLevel, maxLevel, filters) queries[#queries + 1] = { searchString = name, filters = filters } end
click(shop.results[2])
assert(house.displayMode == buy and house.searchText == 'Raw Brilliant Smallfish' and queries[#queries].filters[1] == 5, 'the row fills the house search')
assert(not T.panel.shown and #S.DB().lists == 1 and #S.Active().items == 3, 'the list is unchanged')
T.Show()
assert(T.panel.mode == 'shop' and shop.page.shown, 'the results are still there on return')

-- The profession window closing (and every other shopping-page invalidation) keeps the results: the player may
-- close it to look at the house.
shopEvent('TRADE_SKILL_CLOSE'); fireNative('TRADE_SKILL_CLOSE'); drain()
S.Invalidate('plan')
assert(S.Recipe().done and S.Recipe().profit == -3030, 'results stay when the profession window closes')
-- Mid-run too: the queue goes on after the window closes.
fireNative('TRADE_SKILL_SHOW'); drain()
click(p.search)
assert(#queries == 11 and queries[11].searchString == 'Brilliant Smallfish')
shopEvent('TRADE_SKILL_CLOSE')
reply({ listing(4, 900, 10) })
assert(S.Recipe().rows[1].status == 'done' and #queries == 12, 'the reply counts and the next reagent goes out')

-- (e) The house closing clears the queue; the reply to the query still out is ignored.
closeHouse()
assert(S.ListResults() == nil, 'no queue once the house closes')
assert(not T.panel.shown)
reply({ listing(1, 1, 1) })
assert(S.Found(1) == nil or S.Found(1).min ~= 1, 'a late reply never fills anything')
assert(#queries == 12, 'and sends nothing')
now = now + S.WAIT; S.Tick()
assert(p.search.enabled == false, 'the button is disabled again')
-- Reopened: the list is still there with what this session found.
openHouse()
T.Show()
assert(shop.page.shown and shop.lines[1].name.text == 'Brilliant Smallfish' and shop.results[1].price.text == money(900)
  and shop.footer.text:find('Materials ', 1, true), tostring(shop.footer.text))
-- Searching another recipe makes its own list and chooses it; a reply to the first's query is a price, never a row
-- of the second.
click(p.search)
assert(#queries == 13 and queries[13].searchString == 'Brilliant Smallfish')
form:Init({ recipeID = 17187, name = 'Transmute: Arcanite', learned = true },
  { outputItemID = 4, quantityMin = 1, quantityMax = 1, reagentSlotSchematics = { slot(2, 1), slot(3, 1) } })
drain()
click(p.search)
r = S.Recipe()
assert(S.Active().name == 'Transmute: Arcanite' and #S.DB().lists == 2 and r.recipe.id == 17187 and r.recipe.crafts == 1, 'its own list, chosen')
assert(S.ListResults().rows[1].status == 'waiting' and #queries == 13, 'the new list waits for the query still out')
reply({ listing(4, 900, 10) })
r = S.Recipe()
assert(r.recipe.id == 17187 and r.rows[1].status == 'searching' and #queries == 14 and queries[14].searchString == 'Brilliant Smallfish',
  'the earlier reply fills no row; the new list starts with its own crafted item')
assert(shop.lines[1].name.text == 'Brilliant Smallfish' and shop.lines[2].name.text == 'Transmute: Arcanite' and shop.lines[2].rename.shown,
  'the new list is chosen under the first')
assert(shop.results[1].name.text == 'Brilliant Smallfish  |cffc9c3b0(makes 1)|r', shop.results[1].name.text)
-- Nothing listed at all is said plainly.
reply({}); reply({}); reply({})
assert(S.Recipe().done and shop.footer.text == '3 of 3 answered\\nNothing listed for this recipe right now.', shop.footer.text)
-- A refused search marks its row and the next goes out when the throttle allows; the footer asks for another press.
click(shop.searchListButton)
assert(#queries == 17)
ready = false
shopEvent('AUCTION_HOUSE_BROWSE_FAILURE')
assert(S.ListResults().rows[1].status == 'failed' and #queries == 17 and S.ListResults().rows[2].status == 'waiting')
ready = true
T.Refresh()
assert(#queries == 18 and S.ListResults().rows[2].status == 'searching')
reply({ listing(2, 500, 8) })
now = now + S.WAIT; T.Refresh()
assert(S.ListResults().rows[3].status == 'failed' and S.Recipe().done, 'a search the house never answered is let go')
assert(shop.footer.text == '3 of 3 answered\\nProfit unknown: the crafted item was not searched, 1 reagent not searched. Press Search list again.',
  shop.footer.text)
-- A recipe whose reagents are not all known cannot be searched, and says so on the button.
local alternative = slot(2, 1)
alternative.reagents[2] = { itemID = 3 }
form:Init(fish, { outputItemID = 4, quantityMin = 1, quantityMax = 1, reagentSlotSchematics = { alternative } })
drain()
assert(p.search.enabled == false)
p.search.scripts.OnEnter(p.search)
assert(tooltip():find('Some reagents are not known', 1, true), tooltip())
assert(EverlootDB.craftingPlans == nil, 'no plan was saved')
assert(#EverlootDB.shopping.lists == 2, 'the recipe lists are saved like any list')
-- Price lookup is the way off the page; the lists stay for a return.
T.SetMode('lookup')
assert(not shop.page.shown and T.panel.lookup.shown)
T.SetMode('shop')
assert(shop.page.shown and shop.lines[2].name.text == 'Transmute: Arcanite')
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

print("recipe search contract PASS: one press makes the recipe's list, crafted item first, chooses it and queues it, one "
      "query at a time, the next from the tick when the throttle is ready; replies fill rows by item id and the seen rows, "
      "and the recipe panel's cost follows; totals use the calculator's cut; unlisted reagents are counted, not priced; the "
      "house closing clears the queue and a late reply is ignored; the profession window's events leave the results alone; "
      "the panel button is disabled with its reason; plain words")
