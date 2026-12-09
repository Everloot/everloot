"""Run with: python addon/tests/shopping_panes_contract.py (needs lupa)

The Shopping list page of the Everloot tab at the auction house (modules/auctiontab.lua), read cold by a player who
has never opened the manual and laid out as Auctionator's: a title and one purpose line; a search row (Search term,
Search, How many, Most to pay each, Add to list); the lists at the left, each list's name a line, the chosen one lit
with Rename and Delete and its items under it as "Item  ×8" with Remove, New list beneath; the results at the right
with three columns and nothing else in a row (Price, Name, Available), filling in one item at a time as Search list
answers, a row's click opening the item in the house's Buy search; the recipe button making a list named after the
recipe with the crafted item first; Planned reagents behind one small button; every empty state a sentence; Delete
asking for a second press; and no source, plan, cap, quote, route, revision, token or query in anything the page
says. The data and the search rules are the ones shopping_contract.py proves: the same auction house calls and one
S.Search per press.
"""
import re
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]

# The only auction house calls the page makes are the ones the price scan's fallback already makes.
ALLOWED = {"SendBrowseQuery", "GetBrowseResults", "IsThrottledMessageSystemReady", "HasFullBrowseResults", "RequestMoreBrowseResults"}
for name in ["modules/shopping.lua", "modules/auctiontab.lua"]:
    source = (root / name).read_text(encoding="utf-8")
    code = "\n".join(line.split("--")[0] for line in source.splitlines())
    used = set(re.findall(r"C_AuctionHouse\.(\w+)", code))
    assert used <= ALLOWED, f"{name} calls auction house functions beyond the search: {used - ALLOWED}"


def block(path: str, start: str, end: str) -> str:
    text = (root / path).read_text(encoding="utf-8")
    i = text.index(start)
    return text[i:text.index(end, i)]


# The player reads plain words. Every string literal of the page's words and its code is scanned; a literal without a
# space is a code key ("manual", "plan", "TOPLEFT"), not something the player reads. "Buying plan" is the one allowed
# use of plan, and "route" is allowed only as "Cheapest route" or as the leveling feature's own name in Everloot
# Professions ("Create a route in Everloot Professions first.").
PAGE = (block("modules/auctiontab.lua", "-- The shopping page: rows on screen", "-- The vendor page:")
        + block("modules/auctiontab.lua", "-- Adds what the search row says", "local function money(copper)"))
JARGON = re.compile(r"\b(sources?|manual|plans?|caps?|quotes?|routes?|revisions?|tokens?|quer(y|ies)|browse|managing|"
                    r"coverage|omitted|unresolved|unpriced|basis)\b", re.I)
for literal in re.findall(r'"((?:[^"\\]|\\.)*)"', "\n".join(line.split("--")[0] for line in PAGE.splitlines())):
    if " " not in literal:
        continue
    spoken = re.sub(r"buying plan", "", literal, flags=re.I)
    if "Cheapest route" in spoken or "Everloot Professions" in spoken:
        spoken = re.sub(r"\broute\b", "", spoken)
    assert not JARGON.search(spoken), f"jargon in a player-facing string: {literal!r}"
for sentence in ['"Shopping list"',
                 '"Items you want to buy at this house. Add one below, or send a recipe\'s reagents here from your profession window."',
                 '"Search term"', '"How many"', '"Most to pay each (optional)"', '"Search"', '"Add to list"', '"Save changes"',
                 '"Shopping lists"', '"Results"', '"Search list"', '"New list"', '"Rename"', '"Delete"', '"Confirm delete"', '"Remove"',
                 '"List name"', '"Planned reagents"', '"Back to lists"', '"Recipe reagents"', '"Leveling materials"',
                 '"Everything the recipes you planned in your profession window still need."',
                 '"Materials for the leveling route you chose in Everloot Professions."',
                 '"Buying plan: cheapest"', '"Buying plan: buy all"', '"Search next needed"', '"Previous character"', '"Next character"',
                 '"Counts what is in your bags now, not your bank or mail."', '"Only the first 50 reagents can be searched."',
                 '"No items yet. Type one above or add a recipe\'s reagents from your profession window."',
                 '"No lists yet. Add to list makes one, or type a name and press New list."',
                 '"No recipes planned. In your profession window, pick a recipe, choose a count and press Add to shopping list."',
                 '"Create a route in Everloot Professions first."', '"Press Search list to price this recipe."']:
    assert sentence in PAGE, f"missing from the Lua: {sentence}"
assert 'price = "Price", name = "Name", available = "Available"' in PAGE, "the results' three heads"
assert PAGE.count('{ "price", 0, 96 }, { "name", 102, 270 }, { "available", 378, 72 }') == 1, "three result columns, nothing else"
# The three places say "shopping list" and "Recipe reagents" the same way.
NATIVE = (root / "modules/native_crafting.lua").read_text(encoding="utf-8")
assert '"Add to shopping list"' in NATIVE and "Auction House > Shopping list > Planned reagents > Recipe reagents" in NATIVE
assert "Shopping List" not in NATIVE and "Recipe plans" not in NATIVE
assert '"Add reagents to shopping list"' in (root / "modules/view_professions.lua").read_text(encoding="utf-8")

API = """
function hooksecurefunc(object, key, callback)
  if type(object) ~= 'table' then return end
  local original = object[key]
  object[key] = function(self, ...) original(self, ...); callback(self, ...) end
end
function shopEvent(event, arg1) Everloot.Shopping.frame.onEvent(Everloot.Shopping.frame, event, arg1) end
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000000A' end end
NUM_BAG_SLOTS = 4
C_Container = { GetContainerNumSlots = function(b) return b == 0 and 16 or 0 end, GetContainerItemInfo = function() end }
local F = getmetatable(CreateFrame('Frame'))
F.GetStringWidth = function(self) return 6 * #tostring(rawget(self, 'text') or '') end
EverlootPricesDB = {}
NAMES = { [1] = 'Raw Brilliant Smallfish', [2] = 'Thorium Bar', [3] = 'Arcane Crystal', [4] = 'Brilliant Smallfish',
  [5] = 'Peacebloom', [6] = 'Light Leather' }
C_Item = { GetItemNameByID = function(id) return NAMES[id] end }
GetItemInfo = function(item)
  if type(item) == 'string' then
    for id, name in pairs(NAMES) do if name == item then item = id end end
  end
  local name = NAMES[item]
  if name then return name, '|cffffffff|Hitem:' .. item .. '::|h[' .. name .. ']|h|r' end
end
GameTooltip = { lines = {} }
function GameTooltip:SetOwner(owner, anchor) self.owner, self.anchor, self.lines = owner, anchor, {} end
function GameTooltip:IsOwned(owner) return self.owner == owner end
function GameTooltip:SetText(text) table.insert(self.lines, text) end
function GameTooltip:AddLine(text) table.insert(self.lines, text) end
function GameTooltip:Show() self.shown = true end
function GameTooltip:Hide() self.shown = false; self.owner = nil end
function tooltip() return table.concat(GameTooltip.lines, '\\n') end
function hover(row)
  row.scripts.OnEnter(row)
  local said = tooltip()
  row.scripts.OnLeave(row)
  return said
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
  RequestMoreBrowseResults = function() more = more + 1 end,
}
more = 0
C_AuctionHouse = setmetatable({}, { __index = function(_, k) touched[#touched + 1] = k; return house[k] end })
function touchedOnly(allowed)
  for _, k in ipairs(touched) do assert(allowed[k], 'an auction house call beyond the search: ' .. k) end
end
ALLOWED = { SendBrowseQuery = true, GetBrowseResults = true, IsThrottledMessageSystemReady = true, HasFullBrowseResults = true,
  RequestMoreBrowseResults = true }
function openHouse()
  AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
  AuctionHouseFrame.Tabs = { CreateFrame('Button', 'Buy') }
  fire('AUCTION_HOUSE_SHOW'); drain()
end
function listing(id, price, quantity)
  return { itemKey = { itemID = id, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = price, totalQuantity = quantity }
end
function reply(rows) browse = rows; shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED') end
function click(b) assert(b.scripts.OnClick, 'a button') b.scripts.OnClick(b) end
"""
# Market values: items 1, 2, 5 and 6 priced today, item 3 ten days ago (old), item 4 never.
PRICES = """
local prices = { [1] = { 200, '2026-10-30' }, [2] = { 500, '2026-10-30' }, [3] = { 700, '2026-10-20' },
  [5] = { 300, '2026-10-30' }, [6] = { 100, '2026-10-30' } }
function Everloot:CommunityPrice(realm, id)
  if prices[id] then return { market = prices[id][1], day = prices[id][2] } end
end
function Everloot:PriceFile(realm) return { status = 'ready', house = 'Alliance', asOf = '2026-10-30' } end
"""


def world():
    lua = fresh("{ installId = 'abcd-1234', records = {} }", API,
                extra=("modules/inventory.lua", "modules/recipe_cooldown_data.lua", "modules/crafting_plan.lua",
                       "modules/shopping.lua", "modules/auction_seen.lua", "modules/auctiontab.lua"))
    lua.execute(PRICES)
    return lua


lua = world()
lua.execute("""
local E, S, T = Everloot, Everloot.Shopping, Everloot.AuctionTab
local money = S.Money
openHouse()
T.SetMode('shop')
local shop = T.panel.shop
assert(shop.page.shown, 'the page opens')

-- The title and the purpose line are always there; the search row is named in plain words.
assert(shop.title.text == 'Shopping list', tostring(shop.title.text))
assert(shop.purpose.text == "Items you want to buy at this house. Add one below, or send a recipe's reagents here from your profession window.",
  tostring(shop.purpose.text))
assert(shop.inputLabels[1].text == 'Search term' and shop.inputLabels[2].text == 'How many'
  and shop.inputLabels[3].text == 'Most to pay each (optional)', shop.inputLabels[3].text)
assert(shop.searchButton.text == 'Search' and shop.addButton.text == 'Add to list' and shop.plannedButton.text == 'Planned reagents')
assert(shop.leftHeader.text == 'Shopping lists' and shop.rightHeader.text == 'Results', shop.rightHeader.text)
-- The results have three columns and nothing else in a row.
local heads = 0
for _ in pairs(shop.resultHead) do heads = heads + 1 end
assert(heads == 3 and shop.resultHead.price.text == 'Price' and shop.resultHead.name.text == 'Name' and shop.resultHead.available.text == 'Available')
assert(rawget(shop.results[1], 'market') == nil and rawget(shop.results[1], 'want') == nil and rawget(shop.results[1], 'max') == nil,
  'no other cell in a result row')
-- Empty states, one sentence each.
assert(shop.leftEmpty.shown and shop.leftEmpty.text == 'No lists yet. Add to list makes one, or type a name and press New list.', shop.leftEmpty.text)
assert(shop.rightEmpty.shown and shop.rightEmpty.text == 'No lists yet. Add to list makes one, or type a name and press New list.')
assert(not shop.lines[1].shown and not shop.results[1].shown and not shop.searchListButton.shown and shop.footer.text == '')
assert(not shop.views[1].shown and not shop.backButton.shown and not shop.routeButton.shown, 'the planned table is behind its button')
assert(shop.plannedButton.point[4] + shop.plannedButton:GetWidth() <= 752 and shop.searchListButton.point[4] + shop.searchListButton:GetWidth() <= 752,
  'the controls fit the page')

-- Add to list: the first item makes a list; the left pane shows the list's name lit, its items under it.
shop.itemBox:SetText('1'); shop.wantBox:SetText('2'); shop.maxBox:SetText('3s')
click(shop.addButton)
assert(shop.lines[1].shown and shop.lines[1].name.text == 'Shopping' and shop.lines[1].fill.shown and shop.lines[1].rename.shown
  and shop.lines[1].delete.shown and shop.lines[1].delete.text == 'Delete' and not shop.lines[1].remove.shown, "the list's name line")
assert(shop.lines[2].shown and shop.lines[2].name.text == 'Raw Brilliant Smallfish  ×2' and shop.lines[2].remove.text == 'Remove'
  and not shop.lines[2].fill.shown and not shop.lines[2].rename.shown, tostring(shop.lines[2].name.text))
assert(shop.rightEmpty.shown == false and shop.rightHeader.text == 'Results for Shopping', shop.rightHeader.text)
assert(shop.results[1].name.text == 'Raw Brilliant Smallfish' and shop.results[1].price.text == '-' and shop.results[1].available.text == '-')
S.Set(2, 1, 500); S.Set(5, 1, 100); S.Set(3, 1, 100); S.Set(4, 1, 100); S.Set(6, 1)
T.RefreshShop()
assert(shop.lines[7].name.text == 'Light Leather  ×1' and shop.results[6].name.text == 'Light Leather')
-- The hover carries the rest: the count, the max, the market value and its verdict, in the player's words.
local tip = hover(shop.results[1])
assert(tip:find('You want 2', 1, true) and tip:find('Most to pay each: ' .. money(300), 1, true)
  and tip:find('Market price: ' .. money(200) .. ' · today', 1, true) and tip:find('Click to open it in the house', 1, true), tip)
assert(hover(shop.results[3]):find('Market price: ' .. money(300), 1, true), hover(shop.results[3]))
assert(hover(shop.results[4]):find('Old market price: ' .. money(700), 1, true), hover(shop.results[4]))
assert(hover(shop.results[5]):find('No market price', 1, true), hover(shop.results[5]))
assert(hover(shop.results[6]):find('No max set', 1, true), hover(shop.results[6]))
assert(shop.lines[1].delete.point[1] == 'RIGHT' and shop.lines[2].remove.point[1] == 'RIGHT', "the controls sit at the line's right")

-- A click on an item line fills the search row; the button says what the press does.
click(shop.lines[2])
assert(shop.itemBox.text == 'Raw Brilliant Smallfish' and shop.wantBox.text == '2' and shop.addButton.text == 'Save changes', shop.addButton.text)
shop.wantBox:SetText('4'); click(shop.addButton)
assert(shop.lines[2].name.text == 'Raw Brilliant Smallfish  ×4' and shop.addButton.text == 'Add to list', shop.addButton.text)

-- Search list fills the results one item at a time, through one S.Search per item, with the same house calls; the
-- footer counts; each reply is this house's seen row for the item.
local calls, search = 0, S.Search
S.Search = function(...) calls = calls + 1; return search(...) end
touched = {}
assert(shop.searchListButton.shown and shop.searchListButton.text == 'Search list')
click(shop.searchListButton)
assert(calls == 1 and #queries == 1 and queries[1].searchString == 'Raw Brilliant Smallfish', tostring(#queries))
assert(shop.footer.text == 'Searching 1 of 6...' and shop.results[1].price.text == 'searching...' and shop.results[2].price.text == 'waiting', shop.footer.text)
reply({ listing(1, 250, 40) })
assert(calls == 2 and #queries == 2 and queries[2].searchString == 'Thorium Bar', 'the next goes out on the reply')
assert(shop.results[1].price.text == money(250) and shop.results[1].available.text == '40' and shop.footer.text == 'Searching 2 of 6...', shop.footer.text)
assert(S.Found(1).min == 250 and E.AuctionSeen.Store('Forever', 'Alliance')[1][4] == 250, 'the reply is a seen row too')
assert(hover(shop.results[1]):find('The lowest found is under your max.', 1, true), hover(shop.results[1]))
reply({ listing(2, 600, 3) })
assert(shop.results[2].price.text == money(600) and shop.results[2].price.color[1] == 1 and shop.results[2].price.color[2] == 0.4, 'over the max is red')
assert(hover(shop.results[2]):find('The lowest found is over your max.', 1, true), hover(shop.results[2]))
reply({})
assert(shop.results[3].price.text == 'none' and shop.results[3].available.text == '-', shop.results[3].price.text)
shopEvent('AUCTION_HOUSE_BROWSE_FAILURE')
assert(shop.results[4].price.text == 'not searched', shop.results[4].price.text)
reply({ listing(4, 50, 9) }); reply({ listing(6, 10, 1) })
assert(shop.footer.text == '6 of 6 answered', shop.footer.text)
assert(calls == 6 and #queries == 6, 'one S.Search per item')
-- Search with a term searches that one item, and the results show its row alone until a list is chosen.
shop.itemBox:SetText('2'); click(shop.searchButton)
assert(calls == 7 and #queries == 7 and queries[7].searchString == 'Thorium Bar')
assert(shop.results[1].name.text == 'Thorium Bar' and not shop.results[2].shown and shop.rightHeader.text == 'Results for Thorium Bar', shop.rightHeader.text)
click(shop.searchButton)
assert(calls == 8 and #queries == 7 and S.message == 'Still waiting for the last search.', 'one search waits at a time: ' .. tostring(S.message))
reply({ listing(2, 400, 2) })
assert(shop.results[1].price.text == money(400) and shop.results[1].available.text == '2')
click(shop.lines[1])
assert(shop.results[1].name.text == 'Raw Brilliant Smallfish' and shop.results[2].price.text == money(400), "the list's rows are back, with the newer find")
S.Search = search
touchedOnly(ALLOWED)

-- New list, Rename, Delete on a second press; any other button cancels it; a click on a name chooses the list.
shop.nameBox:SetText('Alchemy'); click(shop.newButton)
assert(shop.lines[2].name.text == 'Alchemy' and shop.lines[2].rename.shown and not shop.lines[1].rename.shown and shop.rightEmpty.shown
  and shop.rightEmpty.text == "No items yet. Type one above or add a recipe's reagents from your profession window.", shop.rightEmpty.text)
shop.nameBox:SetText('Potions'); click(shop.lines[2].rename)
assert(shop.lines[2].name.text == 'Potions' and shop.message.text == 'Renamed to Potions.', shop.message.text)
click(shop.lines[2].delete)
assert(shop.lines[2].delete.text == 'Confirm delete' and #S.DB().lists == 2 and shop.message.text == 'Press Confirm delete to delete Potions and its 0 items.',
  shop.message.text)
click(shop.plannedButton); click(shop.backButton)
assert(shop.lines[2].delete.text == 'Delete' and #S.DB().lists == 2, 'another button cancels the delete')
click(shop.lines[2].delete); click(shop.lines[2].delete)
assert(#S.DB().lists == 1 and shop.lines[1].name.text == 'Shopping' and shop.lines[1].rename.shown and shop.lines[2].name.text == 'Raw Brilliant Smallfish  ×4')
click(shop.lines[2].remove)
assert(shop.lines[2].name.text == 'Thorium Bar  ×1' and shop.message.text == 'Removed Raw Brilliant Smallfish.', shop.message.text)

-- A result row opens the item in the house's own Buy pages when the house has them: the row the house's results
-- still hold (Thorium Bar, the last reply) is opened as a click in the Buy list opens it; an item the results do not
-- hold fills the exact-name search, and its reply's row is opened from the timer. Blizzard's item page asks the house
-- for the listings only as it comes into view, so a click while the house already shows an item's page asks for them
-- as the page's refresh button does; the Buy search box carries the item's name either way.
local house = AuctionHouseFrame
local buy, itemBuy, commodityBuy = {}, {}, {}
AuctionHouseFrameDisplayMode = { Buy = buy, ItemBuy = itemBuy, CommoditiesBuy = commodityBuy }
AuctionHouseSearchContext = { BuyItems = 14, BuyCommodities = 15 }
Enum.AuctionHouseFilter = { ExactMatch = 5 }
function house:GetCategoriesList() return { SetSelectedCategory = function() end } end
function house:SetDisplayMode(mode) self.displayMode = mode end
function house:SetSearchText(name) self.searchText = name; return true end
function house:SendBrowseQuery(name, minLevel, maxLevel, filters) queries[#queries + 1] = { searchString = name, filters = filters } end
local selected, refreshed = {}, {}
function house:SelectBrowseResult(row) selected[#selected + 1] = row; self.displayMode = itemBuy end
function house:RefreshSearchResults(context, key) refreshed[#refreshed + 1] = { context = context, key = key } end
house.displayMode = buy
local sent = #queries
click(shop.results[1])
assert(#selected == 1 and selected[1].itemKey.itemID == 2 and #queries == sent, "the row the house holds opens the item's own page")
assert(house.searchText == 'Thorium Bar' and #refreshed == 0, 'the search box names the item; the page coming into view asks for the listings')
assert(not T.panel.shown and #S.Active().items == 5, 'the list is unchanged')
T.Show()
click(shop.results[1])
assert(#selected == 2 and #refreshed == 1 and refreshed[1].context == 14 and refreshed[1].key.itemID == 2 and #queries == sent,
  'a click while the house already shows an item page asks for the listings as the refresh button does')
T.Show()
house.displayMode = commodityBuy
click(shop.results[1])
assert(#refreshed == 1, 'a page that changes kind asks nothing: it comes into view')
house.displayMode = commodityBuy
function house:SelectBrowseResult(row) selected[#selected + 1] = row; self.displayMode = commodityBuy end
T.Show()
click(shop.results[1])
assert(#refreshed == 2 and refreshed[2].context == 15, "a commodity page already in view asks with the commodity context")
function house:SelectBrowseResult(row) selected[#selected + 1] = row; self.displayMode = itemBuy end
T.Show()
click(shop.results[3])
assert(house.displayMode == buy and house.searchText == 'Arcane Crystal' and #queries == sent + 1 and queries[#queries].filters[1] == 5,
  'an item the house does not hold fills the house search')
assert(#selected == 4 and #timers == 1, 'the reply is awaited')
browse = { listing(3, 700, 2) }
drain()
assert(#selected == 5 and selected[5].itemKey.itemID == 3 and #timers == 0 and #refreshed == 2 and house.searchText == 'Arcane Crystal',
  "the reply's row is opened and the page coming into view asks for the listings")
T.Show()

-- The recipe button's way in: a list named after the recipe, the crafted item first and tagged, chosen and searched;
-- the footer adds the recipe's line once the search answers.
AuctionHouseFrameDisplayMode = nil
local recipe = { id = 7751, name = 'Brilliant Smallfish', product = 4, output = { minimum = 2, maximum = 2 },
  reagents = { { id = 1, count = 1 }, { id = 2, count = 2 } } }
assert(S.SearchRecipe(recipe, 2) == true)
assert(T.ShowRecipeSearch() == true and T.panel.shown and shop.page.shown)
assert(S.Active().name == 'Brilliant Smallfish' and #S.DB().lists == 2 and S.Active().recipe.crafts == 2, "the recipe's own list, chosen")
assert(shop.lines[2].name.text == 'Brilliant Smallfish' and shop.lines[2].rename.shown and shop.lines[3].name.text == 'Brilliant Smallfish  ×2'
  and shop.lines[4].name.text == 'Raw Brilliant Smallfish  ×2' and shop.lines[5].name.text == 'Thorium Bar  ×4', tostring(shop.lines[3].name.text))
assert(shop.results[1].name.text == 'Brilliant Smallfish  |cffc9c3b0(makes 4)|r' and shop.results[1].price.text == 'searching...', shop.results[1].name.text)
assert(shop.footer.text == 'Searching 1 of 3...', shop.footer.text)
reply({ listing(4, 1000, 5) }); reply({ listing(1, 200, 40) }); reply({ listing(2, 300, 9) })
assert(shop.footer.text == '3 of 3 answered\\nMaterials ' .. money(1600) .. '  ·  Sells for ' .. money(4000) .. '  ·  Profit |cff80e080+' .. money(2200) .. '|r',
  shop.footer.text)
click(shop.lines[1])
assert(shop.footer.text == '' and shop.rightHeader.text == 'Results for Shopping', 'a list made by hand has no recipe line')
assert(shop.lines[7].name.text == 'Brilliant Smallfish' and not shop.lines[7].rename.shown, 'the other list is folded under its name')
click(shop.lines[7])
assert(shop.footer.text:find('Materials ', 1, true), "the recipe's line is back with its list")

-- Planned reagents: one button to the planned table, with its two views, the chosen one lit, Leveling materials
-- hidden without the leveling view, and Back to lists.
shop.plannedButton.scripts.OnEnter(shop.plannedButton)
assert(tooltip():find('What the recipes you planned in your profession window still need, and your leveling materials.', 1, true), tooltip())
shop.plannedButton.scripts.OnLeave(shop.plannedButton)
click(shop.plannedButton)
assert(S.source == 'plan' and not shop.itemBox.shown and not shop.lines[1].shown and not shop.results[1].shown and not shop.searchListButton.shown,
  'the panes go')
assert(shop.views[1].shown and shop.views[1].text == 'Recipe reagents' and not shop.views[2].shown and shop.backButton.text == 'Back to lists')
local function lit(button) return button.caption.color[1] == 0.92 and button.caption.color[2] == 0.77 end
assert(lit(shop.views[1]), 'Recipe reagents is the chosen view')
shop.views[1].scripts.OnEnter(shop.views[1])
assert(tooltip():find('Everything the recipes you planned in your profession window still need.', 1, true), tooltip())
shop.views[1].scripts.OnLeave(shop.views[1])
assert(shop.head.name.text == 'Reagent' and shop.head.want.text == 'Still need' and shop.head.max.text == 'Full amount'
  and shop.head.market.text == 'Market' and shop.head.found.text == 'Found here' and shop.head.decision.text == 'In bags', shop.head.want.text)
assert(shop.routeButton.shown and shop.routeButton.text == 'Buying plan: buy all' and shop.needButton.text == 'Search next needed')
assert(not shop.prevOwner.shown and not shop.nextOwner.shown, 'one character: no Previous or Next character')
assert(shop.listName.text == "Samplechar's recipes" and shop.empty.shown
  and shop.empty.text == 'No recipes planned. In your profession window, pick a recipe, choose a count and press Add to shopping list.', shop.empty.text)
assert(shop.help.text == 'Counts what is in your bags now, not your bank or mail.', shop.help.text)
E.ProfessionLevelingView = { ShopPlan = function() return nil end, Current = function() return nil end }
T.RefreshShop()
assert(shop.views[2].shown and shop.views[2].text == 'Leveling materials')
click(shop.views[2])
assert(S.source == 'leveling' and lit(shop.views[2]) and not lit(shop.views[1]) and shop.listName.text == 'Leveling materials'
  and shop.empty.text == 'Create a route in Everloot Professions first.' and not shop.routeButton.shown, shop.empty.text)
E.ProfessionLevelingView = nil
click(shop.backButton)
assert(S.source == 'manual' and shop.itemBox.shown and shop.lines[1].shown and not shop.views[1].shown, 'back to the lists')
touchedOnly(ALLOWED)
""")

# The house can answer with an empty or partial first page while it still has rows to send (HasFullBrowseResults
# false; Blizzard's own Buy list then asks for more with RequestMoreBrowseResults and takes the rest from
# AUCTION_HOUSE_BROWSE_RESULTS_ADDED). Such a page keeps the row searching and asks for the next page when the throttle
# allows; only a complete page records none. /everloot status says what the last reply held.
lua = world()
lua.execute("""
local E, S, T = Everloot, Everloot.Shopping, Everloot.AuctionTab
local money = S.Money
openHouse()
T.SetMode('shop')
local shop = T.panel.shop
S.Set(3, 1, 2000); S.Set(2, 1)
T.RefreshShop()
touched = {}
click(shop.searchListButton)
assert(#queries == 1 and queries[1].searchString == 'Arcane Crystal' and shop.results[1].price.text == 'searching...', shop.results[1].price.text)
full = false
reply({})
assert(shop.results[1].price.text == 'searching...' and shop.results[1].available.text == '-' and S.Pending(),
  'an empty page with more to come keeps the row searching: ' .. shop.results[1].price.text)
assert(#queries == 1 and more == 1, 'the next page is asked for once, no second search: ' .. more)
assert(S.message:find('Waiting for the rest of the results for Arcane Crystal', 1, true), S.message)
assert(E:Status():find('last search reply: Arcane Crystal, 0 rows, more to come', 1, true), E:Status())
-- A page of other items that is not complete waits too; the rows then arrive on ADDED and the house's list holds them all.
browse = { listing(5, 10, 1) }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_ADDED')
assert(shop.results[1].price.text == 'searching...' and S.Pending() and #queries == 1 and more == 2, shop.results[1].price.text)
assert(E:Status():find('last search reply: Arcane Crystal, 1 row, more to come', 1, true), E:Status())
browse = { listing(5, 10, 1), listing(3, 121900, 604) }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_ADDED')
assert(shop.results[1].price.text == money(121900) and shop.results[1].available.text == '604', shop.results[1].price.text)
assert(#queries == 2 and queries[2].searchString == 'Thorium Bar', 'the next item goes out on the complete reply')
-- The throttle not ready when more is wanted: the page's tick asks once it is.
ready = false
reply({})
assert(S.Pending() and more == 2, 'no request while the house is not ready')
S.Tick()
assert(more == 2)
ready = true
S.Tick()
assert(more == 3 and S.Pending(), 'the tick asks for the next page once the house is ready')
-- Only a complete empty page is none.
full = true
browse = {}
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_ADDED')
assert(shop.results[2].price.text == 'none' and shop.results[2].available.text == '-' and not S.Pending(), shop.results[2].price.text)
assert(shop.footer.text == '2 of 2 answered', shop.footer.text)
assert(E:Status():find('last search reply: Thorium Bar, 0 rows, complete', 1, true), E:Status())
-- A search never asks for more than three further pages.
full = false
click(shop.searchListButton)
local before = more
for i = 1, 6 do reply({}) end
assert(more == before + 3 and S.Pending(), 'at most three more pages a search: ' .. (more - before))
touchedOnly(ALLOWED)
""")

print("shopping panes contract PASS: title and purpose line; the search row in plain words; lists at the left with the "
      "chosen one lit, Rename, Delete on a second press, items as name and count with Remove, New list; results at the "
      "right as Price, Name, Available and nothing else, filling one item at a time with the footer counting, each reply "
      "a seen row; a row's click opens the house's Buy search; the recipe button makes the recipe's list, crafted item "
      "first and tagged, with its line in the footer; Planned reagents behind one button; no jargon; the same auction "
      "house calls and one S.Search per press")
