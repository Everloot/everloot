"""Run with: python addon/tests/shopping_contract.py (needs lupa)

Shopping lists (modules/shopping.lua): named lists of items with a wanted count and an optional max price per unit,
saved in this install's file only and capped (10 lists of 50 items, names of 24 characters), and trimmed to those caps
when a hand-edited file holds more. The Professions tab's what-to-buy list adds a recipe's reagents for the chosen
count. At the auction house the Everloot panel shows the active list with each item's market value and its age from
the price file's block for this character's auction house (an older realm-only file is refused, said as the price
command says it), and a Search button that sends at most one browse query per press, only when the house is open, no
price scan or earlier search is waiting and the client's throttle is ready. No other auction house call is made:
nothing is posted, bid on or bought, and nothing is stored as a record or uploaded.
"""
import re
import zlib
from pathlib import Path
from lupa.lua51 import LuaRuntime
from window_world import fresh as window_fresh

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert toc.index("modules\\prices.lua") < toc.index("modules\\shopping.lua") < toc.index("modules\\auctiontab.lua"), \
    "the shopping lists load after the prices they show and before the auction house tab that shows them"

# The only auction house calls the lists make are the ones the price scan's fallback already makes.
ALLOWED = {"SendBrowseQuery", "GetBrowseResults", "IsThrottledMessageSystemReady", "HasFullBrowseResults", "RequestMoreBrowseResults"}
for name in ["modules/shopping.lua", "modules/auctiontab.lua", "modules/view_professions.lua"]:
    source = (root / name).read_text(encoding="utf-8")
    code = "\n".join(line.split("--")[0] for line in source.splitlines())
    used = set(re.findall(r"C_AuctionHouse\.(\w+)", code))
    assert used <= ALLOWED, f"{name} calls auction house functions beyond the search: {used - ALLOWED}"
    for word in ["E:Store", "EverlootDB.records", "PostItem", "PostCommodity", "PlaceBid", "StartCommoditiesPurchase",
                 "ConfirmCommoditiesPurchase", "CancelAuction", "SendAddonMessage"]:
        assert word not in code, f"{name}: {word} found; shopping lists only read the house and save locally"

WORLD = """
now = 1000000
time = function() return now end
today = '2026-10-20'
date = function() return today .. 'T10:00:00Z' end
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
SlashCmdList = {}
hooks = {}
hooksecurefunc = function(name, f) hooks[name] = f end
ChatEdit_InsertLink = function() end
SECRET = {}
issecretvalue = function(v) return v ~= nil and SECRET[v] == true end

local Frame = {}
Frame.__index = function(self, key)
  local own = rawget(Frame, key)
  if own then return own end
  return function() end
end
function Frame.SetScript(self, script, f) self.scripts[script] = f; if script == 'OnEvent' then self.onEvent = f end end
function Frame.HookScript(self, script, f) self.hooks[#self.hooks + 1] = f; self.hooked[script] = f end
function Frame.SetText(self, t) self.text = t end
function Frame.GetText(self) return self.text end
function Frame.Show(self) self.shown = true end
function Frame.Hide(self) self.shown = false end
function Frame.SetShown(self, shown) self.shown = not not shown end
function Frame.IsShown(self) return self.shown end
function Frame.HasFocus(self) return self.focus end
function Frame.SetPoint(self, point, ...) self.points = rawget(self, 'points') or {}; self.points[point] = { ... } end
function Frame.SetWidth(self, w) self.width = w end
function Frame.SetSize(self, w, h) self.width, self.height = w, h end
function Frame.GetWidth(self) return rawget(self, 'width') or 0 end
function Frame.GetHeight(self) return rawget(self, 'height') or 0 end
function Frame.GetStringHeight(self) return 12 end
function Frame.GetStringWidth(self) return 6 * #tostring(rawget(self, 'text') or '') end
function Frame.SetTextColor(self, r, g, b, a) self.color = { r, g, b, a } end
function Frame.SetJustifyH(self, j) self.justifyH = j end
function Frame.GetVerticalScroll(self) return 0 end
function Frame.RegisterEvent(self, e) self.events[e] = true end
local function region() return setmetatable({ scripts = {}, hooks = {}, hooked = {}, events = {} }, Frame) end
function Frame.CreateFontString(self) return region() end
function Frame.CreateTexture(self) return region() end
CreateFrame = function(kind, name, parent, template)
  return setmetatable({ kind = kind, name = name, parent = parent, template = template, scripts = {}, hooks = {}, hooked = {}, events = {}, shown = true }, Frame)
end
timers = {}
C_Timer = { After = function(seconds, f) table.insert(timers, f) end }
function drain() while #timers > 0 do table.remove(timers, 1)() end end
function fire(event, arg1) for _, hook in ipairs(Everloot.frame.hooks) do hook(nil, event, arg1) end end
-- The shopping module listens on its own frame.
function shopEvent(event, arg1) Everloot.Shopping.frame.onEvent(Everloot.Shopping.frame, event, arg1) end

GetRealmName = function() return 'Forever' end
UnitFactionGroup = function() return 'Horde', 'Horde' end
-- The tooltip a result row's hover writes to.
GameTooltip = { lines = {} }
function GameTooltip:SetOwner(owner) self.owner, self.lines = owner, {} end
function GameTooltip:IsOwned(owner) return self.owner == owner end
function GameTooltip:SetText(text) table.insert(self.lines, text) end
function GameTooltip:AddLine(text) table.insert(self.lines, text) end
function GameTooltip:AddDoubleLine(a, b) table.insert(self.lines, tostring(a) .. ' ' .. tostring(b)) end
function GameTooltip:Show() self.shown = true end
function GameTooltip:Hide() self.shown = false; self.owner = nil end
function hover(row)
  row.scripts.OnEnter(row)
  local said = table.concat(GameTooltip.lines, '\\n')
  row.scripts.OnLeave(row)
  return said
end
UnitExists = function() return false end
LINEN = '|cffffffff|Hitem:2589::|h[Linen Cloth]|h|r'
NAMES = { [2589] = 'Linen Cloth', [765] = 'Silverleaf', [2770] = 'Copper Ore' }
GetItemInfo = function(item)
  if item == 'Linen Cloth' then item = 2589 end
  local name = NAMES[item]
  if name then return name, '|cffffffff|Hitem:' .. item .. '::|h[' .. name .. ']|h|r' end
end
TooltipDataProcessor = { AddTooltipPostCall = function() end }
Enum = { TooltipDataType = { Item = 0 } }

-- The auction house as the search sees it: every field read is noted, so a test can say no other call was made.
touched, queries = {}, {}
ready = true
browse = {}
full = true
local house = {
  SendBrowseQuery = function(q) queries[#queries + 1] = q end,
  GetBrowseResults = function() return browse end,
  IsThrottledMessageSystemReady = function() return ready end,
  HasFullBrowseResults = function() return full end,
  ReplicateItems = function() end,
  GetNumReplicateItems = function() return 0 end,
}
C_AuctionHouse = setmetatable({}, { __index = function(_, k) touched[#touched + 1] = k; return house[k] end })
function touchedOnly(allowed)
  for _, k in ipairs(touched) do assert(allowed[k], 'an auction house call beyond the search: ' .. k) end
end
ALLOWED = { SendBrowseQuery = true, GetBrowseResults = true, IsThrottledMessageSystemReady = true, HasFullBrowseResults = true,
  RequestMoreBrowseResults = true }

function openHouse()
  Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
  AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
  AuctionHouseFrame.Tabs = { CreateFrame('Button', 'Buy') }
  fire('AUCTION_HOUSE_SHOW')
  local T = Everloot.AuctionTab
  T.panel.width = 784
  T.tab.scripts.OnClick()
end
function click(b) assert(b.scripts.OnClick, 'a button') b.scripts.OnClick(b) end
"""

FILES = ["core.lua", "modules/auctions.lua", "modules/prices.lua", "modules/shopping.lua", "modules/auctiontab.lua"]
STYLED = FILES + ["modules/window.lua"]


def fresh(files, saved="nil", api=""):
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(api)
    lua.execute(f"EverlootDB = {saved}")
    for file in files:
        lua.execute((root / file).read_text(encoding="utf-8"))
    return lua


# On Forever a result row opens the item's own buy page: a row the house's Buy results still hold is opened as a click
# in Blizzard's list opens it (AuctionHouseFrame:SelectBrowseResult); otherwise the exact-name Buy search is filled
# and sent, from a half-second timer when the house's throttle is not ready yet, and the row the reply brings is
# opened the same way. The player presses nothing; only after 5 s without a way in is Search left to them.
lua = fresh(FILES)
lua.execute("""
openHouse()
local T, S, house = Everloot.AuctionTab, Everloot.Shopping, AuctionHouseFrame
local buy = {}
AuctionHouseFrameDisplayMode = { Buy = buy }
Enum.AuctionHouseFilter = { ExactMatch = 5 }
local category = 4
function house:GetCategoriesList()
  return { SetSelectedCategory = function(_, value) category = value end }
end
function house:SetDisplayMode(mode) self.displayMode = mode end
function house:SetSearchText(name)
  assert(self.displayMode == buy)
  self.searchText = name
  return true
end
function house:SendBrowseQuery(name, minLevel, maxLevel, filters)
  assert(self.displayMode == buy and self.searchText == name and category == nil)
  queries[#queries + 1] = { searchString = name, filters = filters }
end
selected = {}
function house:SelectBrowseResult(row) selected[#selected + 1] = row end
local function tick() assert(#timers > 0, 'a timer waits') table.remove(timers, 1)() end
local function listing(id, price, quantity)
  return { itemKey = { itemID = id, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = price, totalQuantity = quantity }
end
S.Set(2589, 20, 250)
S.Set(765, 2)
click(T.panel.modeButton)
local shop = T.panel.shop
local row = shop.results[1]
assert(row.shown and row.name.text == 'Linen Cloth' and row.price.text == '-', 'the chosen list fills the results pane')
assert(hover(row):find('Click to open it in the house', 1, true), hover(row))
-- The throttle not ready: the search is filled and the list left at once, the query goes from the timer when the
-- house is ready, and the row the reply brings is opened.
ready = false
click(row)
assert(#queries == 0 and not T.panel.shown and house.displayMode == buy and house.searchText == 'Linen Cloth' and category == nil,
  'a busy house still fills the search and leaves the list')
assert(S.message == 'Opening Linen Cloth...', S.message)
assert(#timers == 1, 'one timer follows the click: ' .. #timers)
tick()
assert(#queries == 0 and #timers == 1, 'still not ready: no query, the timer goes on')
ready = true
tick()
assert(#queries == 1 and queries[1].searchString == 'Linen Cloth' and queries[1].filters[1] == 5, 'the query goes from the timer once the house is ready')
assert(#selected == 0 and #timers == 1, 'no reply yet')
tick()
assert(#selected == 0 and #timers == 1)
browse = { listing(2996, 1, 99), listing(2589, 240, 12) }
tick()
assert(#selected == 1 and selected[1].itemKey.itemID == 2589 and selected[1].minPrice == 240, 'the reply row is opened as a click in the Buy list opens it')
assert(#timers == 0 and S.message == 'Opening Linen Cloth...', 'the timer stops: ' .. tostring(S.message))
assert(T.buyContext.shown and T.buyContext.text:find('Linen Cloth', 1, true)
  and T.buyContext.text:find('Want 20', 1, true) and T.buyContext.text:find('2s 50c', 1, true))
T.Show()
assert(not T.buyContext.shown, 'the native context clears on return to the list')
-- A row the house still holds is opened at once, without a search; the search box names the item.
browse = { listing(765, 5, 1) }
house.searchText = nil
click(shop.results[2])
assert(#selected == 2 and selected[2].itemKey.itemID == 765 and #queries == 1 and #timers == 0 and house.searchText == 'Silverleaf',
  'a row the house holds is opened at once, the search box naming it: ' .. tostring(house.searchText))
assert(not T.panel.shown and T.buyContext.text:find('Want 2', 1, true) and T.buyContext.text:find('no price cap', 1, true))
T.Hide()
assert(not T.buyContext.shown, 'leaving the flow clears the context')
-- The house ready and no row held: the query goes at once and the reply's row is opened from the timer.
browse = {}
T.Show()
click(row)
assert(#queries == 2 and queries[2].searchString == 'Linen Cloth' and #selected == 2 and #timers == 1, 'sent at once, the row awaited')
browse = { listing(2589, 240, 12) }
tick()
assert(#selected == 3 and #timers == 0)
-- Nothing the house could open in 5 s: the sentence that leaves Search to the player, once, and the timer ends.
browse = {}
ready = false
T.Show()
click(row)
assert(#queries == 2 and S.message == 'Opening Linen Cloth...')
for i = 1, 9 do tick() end
assert(#timers == 1 and S.message == 'Opening Linen Cloth...', 'still trying at 4.5 s')
tick()
assert(#timers == 0 and S.message == 'Search filled. Press Search when the Auction House is ready.', tostring(S.message))
assert(#queries == 2 and #selected == 3)
-- A second click replaces the first follower: one timer, one query.
ready = true
T.Show()
click(row); click(shop.results[2])
assert(#queries == 4 and #timers == 2)
browse = { listing(765, 5, 1) }
tick(); tick()
assert(#selected == 4 and selected[4].itemKey.itemID == 765 and #timers == 0, 'only the last click opens its row')

-- A Leveling material fills the native search bar by ID independently of a shopping list, and follows the same way.
browse = {}
ready = false
local filled, queuedMessage = T.OpenMaterialInBuy(2589)
assert(filled and queuedMessage == 'Opening Linen Cloth...' and house.searchText == 'Linen Cloth' and #queries == 4,
  'the busy house can prefill without sending another query: ' .. tostring(queuedMessage))
ready = true
tick()
assert(#queries == 5 and queries[5].searchString == 'Linen Cloth', 'the query goes from the timer')
browse = { listing(2589, 240, 12) }
tick()
assert(#selected == 5 and #timers == 0)
browse = {}
assert(T.OpenMaterialInBuy(765))
assert(#queries == 6 and queries[6].searchString == 'Silverleaf' and queries[6].filters[1] == 5)
assert(not T.buyContext.shown, 'the item handoff adds no shopping list context')
timers = {}
Everloot.auctionHouseOpen = false
local opened, reason = T.OpenMaterialInBuy(2589)
assert(not opened and reason:find('Open the auction house', 1, true) and #queries == 6)

""")

# --- Lists: create, rename, choose, delete; caps said in words; a hand-edited file trimmed to the caps ---
lua = fresh(FILES)
lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
local S = Everloot.Shopping
assert(EverlootDB.shopping == nil, 'nothing is written until the player uses a list')
assert(S.Active() == nil and #S.DB().lists == 0)
assert(S.CAPS:find('10 lists of 50 items', 1, true) and S.CAPS:find('saved file only', 1, true), S.CAPS)

local list, why = S.Create('  ')
assert(not list and why == 'Type a name for the list.', why)
local mats = S.Create('Leatherworking mats for the week ahead')
assert(mats.name == 'Leatherworking mats for' and #mats.name <= S.MAX_NAME, 'names are capped: ' .. mats.name)
assert(S.Active() == mats)
local list2, why2 = S.Create('leatherworking MATS FOR ')
assert(not list2 and why2:find('already called', 1, true), 'two lists never share a name: ' .. tostring(why2))
local raid = S.Create('Raid night')
assert(select(2, S.Active()) == 2, 'a new list becomes the active one')
assert(S.Rename('Raid consumables') and raid.name == 'Raid consumables')
assert(not S.Rename('Leatherworking mats for'), 'renaming onto another list is refused')
S.Select(3); assert(S.Active() == mats, 'choosing past the last list wraps to the first')
S.Select(0); assert(S.Active() == raid, 'and before the first to the last')
for i = 3, 10 do assert(S.Create('List ' .. i)) end
local eleventh, full = S.Create('One more')
assert(not eleventh and full:find('10 lists', 1, true) and #S.DB().lists == 10, tostring(full))
S.Select(2)
local ok, said = S.Delete()
assert(ok and said == 'Deleted Raid consumables.' and #S.DB().lists == 9 and S.Active() == mats, said)

-- Items: add, update in place, remove; counts and prices clamped; 50 items a list.
local item = S.Set(2589, 20, 250)
assert(item.itemId == 2589 and item.want == 20 and item.max == 250)
S.Set(2589, 5, nil)
assert(#mats.items == 1 and mats.items[1].want == 5 and mats.items[1].max == nil, 'adding an item again updates it')
assert(S.Set(765, 1e9, -3).want == S.MAX_WANT and mats.items[2].max == nil, 'a huge count is capped, a negative max is none')
assert(not S.Set('nope', 1), 'an item needs an id')
for id = 1000, 1047 do assert(S.Set(id, 1)) end
assert(#mats.items == 50)
local over, why3 = S.Set(99999, 1)
assert(not over and why3:find('50 items', 1, true) and #mats.items == 50, tostring(why3))
assert(S.Set(2589, 7).want == 7, 'an item already on a full list can still be changed')
assert(S.Remove(1000) and #mats.items == 49 and not S.Remove(1000))

-- What the boxes accept as a max price.
local cases = { ['1g 50s'] = 15000, ['75s'] = 7500, ['3c'] = 3, ['2'] = 20000, ['1.5'] = 15000, ['1g2s3c'] = 10203, ['10G 5S'] = 100500 }
for text, copper in pairs(cases) do assert(S.ParseMoney(text) == copper, text .. ' -> ' .. tostring(S.ParseMoney(text))) end
local none, blank = S.ParseMoney('   ')
assert(none == nil and blank == true, 'blank is no max')
for _, bad in ipairs({ 'cheap', '1x', '0', '-2', '5g lots' }) do
  local v, b = S.ParseMoney(bad)
  assert(v == nil and b == false, 'unreadable max refused: ' .. bad)
end
""")

HAND_EDITED = """{ installId = 'x', toggles = {}, records = {}, shopping = { active = 99, lists = (function()
  local lists = {
    { name = 'ok', items = { { itemId = 1, want = 0 }, { itemId = 1, want = 3 }, { itemId = 'bad' }, { itemId = 2, want = 2, max = 50, name = 'Two' } } },
    { name = '', items = {} }, 'junk',
    { name = 'big', items = (function() local t = {} for i = 1, 80 do t[i] = { itemId = i, want = 1 } end return t end)() },
    {},
  }
  for i = 1, 15 do lists[#lists + 1] = { name = 'extra ' .. i, items = {} } end
  return lists
end)() } }"""
lua = fresh(FILES, saved=HAND_EDITED)
lua.execute("""
-- The game hands every frame ADDON_LOADED; nothing asks for the lists before the saved file is checked.
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
shopEvent('ADDON_LOADED', 'Everloot')
local db = EverlootDB.shopping
assert(#db.lists == 10, 'a hand-edited file keeps at most 10 lists from the moment it loads: ' .. #db.lists)
assert(db.lists[1].name == 'ok' and #db.lists[1].items == 2, 'bad and repeated items are dropped')
assert(db.lists[1].items[1].want == 1 and db.lists[1].items[2].max == 50 and db.lists[1].items[2].name == 'Two')
assert(db.lists[2].name == 'big' and #db.lists[2].items == 50, 'at most 50 items a list')
assert(db.active == 10, 'an active index past the end points at the last list')
assert(Everloot.Shopping.DB() == db, 'the trimmed lists are what is saved')
""")
# Another addon loading checks nothing, and a new install gets no shopping table it never used.
lua = fresh(FILES, saved=HAND_EDITED)
lua.execute("""
shopEvent('ADDON_LOADED', 'Blizzard_AuctionHouseUI')
assert(#EverlootDB.shopping.lists == 20, 'only Everloot loading checks its file')
""")
lua = fresh(FILES)
lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
shopEvent('ADDON_LOADED', 'Everloot')
assert(EverlootDB.shopping == nil, 'a new install writes no lists on load')
""")

# --- Add from a recipe: reagents for the chosen count, merged into the active list, unknown ids skipped ---
lua = fresh(FILES)
lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
local S = Everloot.Shopping
local parts = { { item = 'Copper Ore', id = 2770, count = 2 }, { item = 'Mystery Herb', count = 1, ambiguous = true },
  { item = 'Linen Cloth', id = 2589, count = 1 } }
local added, skipped, full, said = S.AddReagents(parts, 3)
assert(added == 2 and skipped == 1 and not full, said)
assert(said == 'Added 2 reagents to Shopping. 1 without a known item id was not added.', said)
local list = S.Active()
assert(list.name == 'Shopping' and list.items[1].itemId == 2770 and list.items[1].want == 6 and list.items[1].name == 'Copper Ore')
list.items[1].max = 30
S.AddReagents(parts, 1)
assert(list.items[1].want == 8 and list.items[1].max == 30, 'an item already listed wants more and keeps its max')
for id = 3000, 3047 do S.Set(id, 1) end
assert(#list.items == 50)
local a2, s2, f2, said2 = S.AddReagents({ { item = 'New', id = 4000, count = 1 }, { item = 'Linen Cloth', id = 2589, count = 1 } }, 1)
assert(a2 == 1 and s2 == 1 and f2 and said2:find('The list is full (50 items)', 1, true), said2)
""")

# --- Search: one browse query per press, only when the house is open, ready and not busy ---
lua = fresh(FILES)
lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
local S = Everloot.Shopping
touched = {}
assert(S.Search(2589) == false and S.message == 'Open the auction house first.' and #queries == 0, S.message)
openHouse()
touched = {}
ready = false
assert(S.Search(2589) == false and #queries == 0, 'the client throttle is respected')
assert(S.message:find('still answering an earlier search', 1, true), S.message)
ready = true
assert(S.Search(2589) == true and #queries == 1, 'one press, one query')
assert(queries[1].searchString == 'Linen Cloth' and type(queries[1].sorts) == 'table', 'searched by the item name')
assert(S.Pending() and S.message == 'Searching for Linen Cloth...', S.message)
assert(S.Search(2589) == false and S.Search(765) == false and #queries == 1, 'no second query while one waits')
assert(S.message == 'Still waiting for the last search.')
-- Results: the lowest buyout across the item's variants and how many are listed; other items that matched are not it.
browse = {
  { itemKey = { itemID = 2589, itemLevel = 5, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 180, totalQuantity = 30 },
  { itemKey = { itemID = 2589, itemLevel = 5, itemSuffix = 7, battlePetSpeciesID = 0 }, minPrice = 150, totalQuantity = 4 },
  { itemKey = { itemID = 2996, itemLevel = 5, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 1, totalQuantity = 99 },
}
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
local f = S.Found(2589)
assert(f.min == 150 and f.quantity == 34 and not S.Pending(), 'lowest across variants, every unit counted')
assert(S.message == 'Linen Cloth: lowest 1s 50c each, 34 listed.', S.message)
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(#queries == 1, 'results never send another query')
-- A page without the item while the house has more to send waits for the rest; none listed on a complete page says so.
assert(S.Search(765) and #queries == 2)
full = false
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.Found(765) == nil and S.Pending(), 'unrelated rows cannot establish that this item has no listings')
assert(S.message:find('Waiting for the rest of the results for Silverleaf', 1, true), S.message)
full = true
browse = {}
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.message == 'Silverleaf: none listed with a buyout.', S.message)
assert(S.Search(765) and #queries == 3)
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
-- A refused search, an unanswered one and a closed house each free the next press; none retries by itself.
assert(S.Search(2589) and #queries == 4)
shopEvent('AUCTION_HOUSE_BROWSE_FAILURE')
assert(not S.Pending() and S.message:find('refused', 1, true) and #queries == 4)
assert(S.Search(2589) and #queries == 5)
now = now + 9; assert(not S.Tick() and S.Pending())
now = now + 1; assert(S.Tick() and not S.Pending() and S.message:find('No answer', 1, true))
drain()
assert(#queries == 5, 'a timed-out search is not sent again')
assert(S.Search(2589) and #queries == 6)
fire('AUCTION_HOUSE_CLOSED'); shopEvent('AUCTION_HOUSE_CLOSED')
assert(not S.Pending())
assert(S.Search(2589) == false and #queries == 6, 'closed again')
fire('AUCTION_HOUSE_SHOW')
assert(S.Search(765) == false and #queries == 6 and S.message == 'Still waiting for the last search.',
 'reopening cannot release an abandoned query early')
now = now + S.WAIT
assert(S.Tick())
-- An item the client has not loaded, and a price scan in progress, are said and send nothing.
assert(S.Search(55555) == false and S.message:find('not loaded', 1, true) and #queries == 6)
assert(S.Search(55555, 'Saved Name') and queries[7].searchString == 'Saved Name', 'the saved name stands in for an unloaded item')
now = now + 20; S.Tick()
local scanning = Everloot.Scanning
Everloot.Scanning = function() return true end
assert(S.Search(2589) == false and S.message:find('price scan is running', 1, true) and #queries == 7)
Everloot.Scanning = scanning
touchedOnly(ALLOWED)
""")

# A matching row without a buyout can arrive before a priced variant of the same item.
lua = fresh(FILES)
lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
openHouse()
local S = Everloot.Shopping
local moreRequests = 0
C_AuctionHouse.RequestMoreBrowseResults = function() moreRequests = moreRequests + 1 end
assert(S.Search(2589))
full = false
browse = { { itemKey = { itemID = 2589, itemSuffix = 0 }, minPrice = 0, totalQuantity = 1 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.Pending() and S.Found(2589) == nil, 'an incomplete unpriced match must not end the search')
assert(moreRequests == 1, 'the search asks for the next page')
full = true
browse[2] = { itemKey = { itemID = 2589, itemSuffix = 7 }, minPrice = 240, totalQuantity = 12 }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_ADDED')
local result = S.Found(2589)
assert(result and result.min == 240 and not S.Pending(), 'the next page supplies the buyout')
""")


# --- The panel: the list beside its prices, one search per press, no other house call ---
def panel_world(files, prices: str | None):
    lua = fresh(files)
    if prices:
        lua.execute(prices)
    lua.execute("openHouse()")
    return lua


# Each auction house is its own market: the Horde and Alliance blocks of one realm hold different values.
PRICE_ROWS = {
    "horde": "2589,205,200,190,40,2026-10-20,3;765,,30,33,900,2026-10-05,4;2770,30,25,35,80,2026-10-16,5",
    "alliance": "2589,999,950,900,12,2026-10-20,3;2770,77,70,75,40,2026-10-20,4",
}


def block(rows: str, as_of: str) -> str:
    return f"{{ data = '{rows}', sum = {zlib.adler32(rows.encode())}, dataAsOf = '{as_of}' }}"


def price_file(as_of: str, houses=("horde", "alliance")) -> str:
    blocks = ", ".join(f"['forever|{h}'] = {block(PRICE_ROWS[h], as_of)}" for h in houses)
    return f"EverlootPricesDB = {{ realms = {{ {blocks} }} }}\n"


def legacy_price_file(as_of: str) -> str:
    """A file from before auction houses were kept apart: one block for the realm alone."""
    return f"EverlootPricesDB = {{ realms = {{ forever = {block(PRICE_ROWS['horde'], as_of)} }} }}\n"


for files in (STYLED, FILES):
    lua = panel_world(files, price_file("2026-10-19T06:00:00Z"))
    lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
local p = T.panel
local shop = p.shop
assert(p.lookupModeButton.text == 'Price lookup' and p.modeButton.text == 'Shopping list' and not shop.page.shown and p.lookup.shown,
  'both destinations are visible when lookup opens')
click(p.modeButton)
assert(shop.page.shown and not p.lookup.shown and not p.results.shown and not p.scanButton.shown and not p.status.shown,
  'the shopping page covers the scan controls and the lookup')
assert(p.lookupModeButton.text == 'Price lookup' and p.modeButton.text == 'Shopping list')
assert(shop.leftEmpty.shown and shop.rightEmpty.shown and not shop.lines[1].shown and not shop.results[1].shown,
  'an empty start says how to begin')
assert(shop.caps.text:find('10 lists of 50 items', 1, true) and shop.caps.text:find('Nothing is uploaded, bought or posted', 1, true))
assert(shop.file.text == 'Market: price file built 2026-10-19 (1 day ago), Horde auction house; each value\\'s age beside it.', shop.file.text)

-- Add through the search row: an id, a count and a max price.
shop.itemBox:SetText('2589'); shop.wantBox:SetText('20'); shop.maxBox:SetText('2s 50c')
click(shop.addButton)
assert(shop.message.text == 'Saved Linen Cloth: want 20, max 2s 50c each.', shop.message.text)
assert(shop.itemBox.text == '' and shop.lines[1].shown and shop.lines[1].name.text == 'Shopping', 'the first item makes a list')
assert(shop.lines[2].shown and shop.lines[2].name.text == 'Linen Cloth  ×20', tostring(shop.lines[2].name.text))
local r = shop.results[1]
assert(r.shown and r.name.text == 'Linen Cloth' and r.price.text == '-' and r.available.text == '-', tostring(r.name.text))
-- The hover carries what the row does not: the count, the max and this house's market value, not the Alliance one.
local tip = hover(r)
assert(tip:find('You want 20', 1, true) and tip:find('Most to pay each: ' .. S.Money(250), 1, true)
  and tip:find('Market price: ' .. S.Money(205) .. ' · today', 1, true), tip)
-- A shift-clicked item goes into the Search term box while it has focus; an item without a price adds too.
shop.itemBox.focus = true
hooks.ChatEdit_InsertLink('|cffffffff|Hitem:765::|h[Silverleaf]|h|r')
shop.itemBox.focus = false
assert(shop.itemBox.text == '|cffffffff|Hitem:765::|h[Silverleaf]|h|r')
click(shop.addButton)
assert(shop.lines[3].name.text == 'Silverleaf  ×1' and shop.results[2].name.text == 'Silverleaf')
assert(hover(shop.results[2]):find('No max set', 1, true) and hover(shop.results[2]):find('No market price', 1, true), hover(shop.results[2]))
shop.itemBox:SetText('2770'); click(shop.addButton)
assert(shop.lines[4].name.text == 'Copper Ore  ×1' and shop.results[3].name.text == 'Copper Ore')
assert(hover(shop.results[3]):find('Old market price: ' .. S.Money(30) .. ' · 4 d', 1, true), 'a value older than two days says so: ' .. hover(shop.results[3]))
-- Bad input is refused in words.
shop.itemBox:SetText('2589'); shop.wantBox:SetText('lots'); click(shop.addButton)
assert(shop.message.text == 'How many is a whole number of at least 1.', shop.message.text)
shop.wantBox:SetText('3'); shop.maxBox:SetText('cheap'); click(shop.addButton)
assert(shop.message.text:find('Most to pay each reads like', 1, true), shop.message.text)
-- A click on an item line puts it in the search row to change it; the button says what the press does.
click(shop.lines[2])
assert(shop.itemBox.text == 'Linen Cloth' and shop.wantBox.text == '20' and shop.maxBox.text == '2s 50c', shop.maxBox.text)
assert(shop.addButton.text == 'Save changes', shop.addButton.text)
click(shop.addButton)
assert(shop.addButton.text == 'Add to list' and shop.itemBox.text == '' and shop.lines[2].name.text == 'Linen Cloth  ×20')

-- A result row searches its item: one query per press; the reply lands in the row, lit when it is within the max.
touched = {}
click(shop.results[1])
assert(#queries == 1 and queries[1].searchString == 'Linen Cloth' and shop.message.text == 'Searching for Linen Cloth...')
click(shop.results[1]); click(shop.results[2])
assert(#queries == 1, 'one search waits at a time')
browse = { { itemKey = { itemID = 2589, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 240, totalQuantity = 12 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(shop.results[1].price.text == S.Money(240) and shop.results[1].available.text == '12', shop.results[1].price.text)
local accent = (Everloot.Window and Everloot.Window.COLORS.accent) or { 0.612, 0.941, 0.227, 1 }
assert(shop.results[1].price.color[2] == accent[2], 'under the max is lit')
assert(hover(shop.results[1]):find('The lowest found is under your max.', 1, true), hover(shop.results[1]))
assert(shop.message.text == 'Linen Cloth: lowest 2s 40c each, 12 listed.', shop.message.text)
click(shop.results[2])
assert(#queries == 2 and queries[2].searchString == 'Silverleaf')
now = now + 10; T.Refresh()
assert(shop.message.text:find('No answer from the auction house for Silverleaf', 1, true), 'the panel lets a silent search go')
assert(shop.results[2].price.text == '-', shop.results[2].price.text)
touchedOnly(ALLOWED)

-- The search row: a term searches that one item and the results show its row alone; with nothing typed, Search
-- searches the whole list, one item at a time, and the footer counts the answers.
shop.itemBox:SetText('2770'); click(shop.searchButton)
assert(#queries == 3 and queries[3].searchString == 'Copper Ore', tostring(#queries))
assert(shop.results[1].name.text == 'Copper Ore' and not shop.results[2].shown and shop.rightHeader.text == 'Results for Copper Ore',
  tostring(shop.rightHeader.text))
browse = { { itemKey = { itemID = 2770, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 30, totalQuantity = 5 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(shop.results[1].price.text == S.Money(30) and shop.results[1].available.text == '5', shop.results[1].price.text)
assert(shop.itemBox.text == '2770', 'the term stays for another press')
shop.itemBox:SetText(''); click(shop.searchButton)
assert(#queries == 4 and queries[4].searchString == 'Linen Cloth' and shop.rightHeader.text == 'Results for Shopping',
  'an empty term searches the whole list: ' .. tostring(shop.rightHeader.text))
assert(shop.footer.text == 'Searching 1 of 3...', shop.footer.text)
assert(shop.results[1].price.text == 'searching...' and shop.results[2].price.text == 'waiting' and shop.results[3].price.text == 'waiting',
  shop.results[1].price.text)
browse = { { itemKey = { itemID = 2589, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 240, totalQuantity = 12 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(#queries == 5 and queries[5].searchString == 'Silverleaf' and shop.footer.text == 'Searching 2 of 3...', shop.footer.text)
browse = {}
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(#queries == 6 and queries[6].searchString == 'Copper Ore' and shop.results[2].price.text == 'none', shop.results[2].price.text)
browse = { { itemKey = { itemID = 2770, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 30, totalQuantity = 5 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(shop.footer.text == '3 of 3 answered' and shop.results[3].price.text == S.Money(30), shop.footer.text)
click(shop.searchListButton)
assert(#queries == 7 and queries[7].searchString == 'Linen Cloth' and shop.footer.text == 'Searching 1 of 3...', 'Search list runs it over')
touchedOnly(ALLOWED)

-- Remove, lists, two-press delete, rename, choosing a list by its name.
assert(shop.lines[4].remove.text == 'Remove', shop.lines[4].remove.text)
click(shop.lines[4].remove)
assert(shop.message.text == 'Removed Copper Ore.' and not shop.lines[4].shown)
assert(shop.lines[1].rename.shown and shop.lines[1].delete.shown and shop.lines[1].delete.text == 'Delete'
  and shop.nameLabel.text == 'List name' and shop.newButton.text == 'New list', 'the chosen list has Rename and Delete')
shop.nameBox:SetText('Alchemy'); click(shop.newButton)
assert(shop.lines[2].name.text == 'Alchemy' and shop.lines[2].rename.shown and not shop.lines[1].rename.shown and shop.rightEmpty.shown,
  'the new list is chosen and empty: ' .. tostring(shop.lines[2].name.text))
assert(not shop.lines[3].shown, 'the other list keeps its items folded away')
shop.nameBox:SetText('Potions'); click(shop.lines[2].rename)
assert(shop.lines[2].name.text == 'Potions' and shop.message.text == 'Renamed to Potions.', shop.message.text)
click(shop.lines[2].delete)
assert(shop.lines[2].delete.text == 'Confirm delete' and #S.DB().lists == 2
  and shop.message.text:find('Press Confirm delete to delete Potions', 1, true), shop.message.text)
click(shop.addButton)
assert(shop.lines[2].delete.text == 'Delete', 'any other button cancels the delete')
click(shop.lines[2].delete); click(shop.lines[2].delete)
assert(#S.DB().lists == 1 and shop.lines[1].name.text == 'Shopping' and shop.lines[2].name.text == 'Linen Cloth  ×20',
  tostring(shop.lines[2].name.text))
shop.nameBox:SetText('Alchemy'); click(shop.newButton)
assert(S.Active().name == 'Alchemy')
click(shop.lines[1])
assert(S.Active().name == 'Shopping' and shop.lines[1].rename.shown and shop.lines[2].name.text == 'Linen Cloth  ×20'
  and shop.rightHeader.text == 'Results for Shopping', 'a click on the name chooses the list')
click(p.lookupModeButton)
assert(not shop.page.shown and p.lookup.shown and p.scanButton.shown and p.modeButton.text == 'Shopping list')
""")

# Paging past ten rows in each pane, and the price file's states.
lua = panel_world(STYLED, None)
lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
local shop = T.panel.shop
for id = 1, 23 do S.Set(id, id) end
T.SetMode('shop')
assert(shop.file.text == 'Market: no price file in the game yet. The Everloot Desktop App writes it, then /reload.', shop.file.text)
assert(hover(shop.results[1]):find('No market price', 1, true))
assert(shop.lines[1].name.text == 'Shopping' and shop.lines[10].name.text == 'Item 9  ×9' and not shop.leftUp.shown and shop.leftDown.shown,
  tostring(shop.lines[10].name.text))
assert(shop.results[10].shown and shop.results[10].name.text == 'Item 10' and not shop.rightUp.shown and shop.rightDown.shown)
click(shop.rightDown); click(shop.rightDown)
assert(shop.results[1].name.text == 'Item 21' and shop.results[3].shown and not shop.results[4].shown and shop.rightUp.shown
  and not shop.rightDown.shown)
click(shop.rightUp)
assert(shop.results[1].name.text == 'Item 11')
click(shop.leftDown)
assert(shop.lines[1].name.text == 'Item 10  ×10' and shop.leftUp.shown, tostring(shop.lines[1].name.text))
""")
lua = panel_world(STYLED, price_file("2026-10-10T06:00:00Z"))
lua.execute("""
local T = Everloot.AuctionTab
T.SetMode('shop')
local file = T.panel.shop.file
assert(file.text:find('OLD FILE', 1, true) and file.text:find('10 days ago', 1, true) and file.color[2] == 0.4, file.text)
""")
# An Alliance character on the same realm reads the Alliance block, and the line names that house.
lua = panel_world(STYLED, price_file("2026-10-20T06:00:00Z") + "UnitFactionGroup = function() return 'Alliance', 'Alliance' end\n")
lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
S.Set(2589, 1); S.Set(765, 1)
T.SetMode('shop')
local shop = T.panel.shop
assert(shop.file.text:find('(today), Alliance auction house;', 1, true), shop.file.text)
assert(hover(shop.results[1]):find('Market price: ' .. S.Money(999) .. ' · today', 1, true), 'the Alliance value: ' .. hover(shop.results[1]))
assert(hover(shop.results[2]):find('No market price', 1, true), 'an item only the Horde block prices has none here')
""")
# A realm-only file from before houses were kept apart is refused, in the price command's words, and warns.
lua = panel_world(STYLED, legacy_price_file("2026-10-20T06:00:00Z"))
lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
S.Set(2589, 1)
T.SetMode('shop')
local shop = T.panel.shop
local note = Everloot.PriceMissingNote('Forever', Everloot:PriceFile('Forever'))
assert(note:find('from before auction houses were kept apart', 1, true)
  and note:find('Refresh it with the Everloot Desktop App, then /reload', 1, true), note)
assert(shop.file.text == 'Market: ' .. note, shop.file.text)
assert(shop.file.color[2] == 0.4, 'an older file asks the player to refresh it, in warning red')
assert(hover(shop.results[1]):find('No market price', 1, true), 'its values are never shown as this house: ' .. hover(shop.results[1]))
""")
# A file without this house's block, and a character whose house cannot be told, are said as the price command says.
lua = panel_world(STYLED, price_file("2026-10-20T06:00:00Z", houses=("alliance",)))
lua.execute("""
local T = Everloot.AuctionTab
T.SetMode('shop')
local file = T.panel.shop.file
assert(file.text == 'Market: The Everloot price file has no data for the Horde auction house on Forever yet: '
  .. 'scan its auction house or follow it in the Desktop App, then /reload.', file.text)
assert(file.color[2] ~= 0.4, 'no block yet is not a warning')
""")
lua = panel_world(STYLED, price_file("2026-10-20T06:00:00Z") + "UnitFactionGroup = function() return nil end\n")
lua.execute("""
local T = Everloot.AuctionTab
T.SetMode('shop')
local file = T.panel.shop.file
assert(file.text:find('cannot tell this character', 1, true), file.text)
""")

# --- Item names are shown as written: a pipe in a name never starts an escape; searches use the name as it is ---
lua = panel_world(STYLED, None)
lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
NAMES[4242] = 'Bad|cffff0000Name|r'
T.SetMode('shop')
local shop = T.panel.shop
shop.itemBox:SetText('4242'); shop.wantBox:SetText(''); shop.maxBox:SetText(''); click(shop.addButton)
assert(shop.message.text == 'Saved Bad||cffff0000Name||r: want 1, no max.', shop.message.text)
assert(shop.lines[2].name.text == 'Bad||cffff0000Name||r  ×1' and shop.results[1].name.text == 'Bad||cffff0000Name||r', shop.results[1].name.text)
assert(S.DB().lists[1].items[1].name == 'Bad|cffff0000Name|r', 'the list keeps the name as the client has it')
click(shop.lines[2])
assert(shop.itemBox.text == 'Bad|cffff0000Name|r', 'the Search term box gets the name to look up, not the shown one')
click(shop.results[1])
assert(queries[1].searchString == 'Bad|cffff0000Name|r', 'the search sends the name as it is')
assert(shop.message.text == 'Searching for Bad||cffff0000Name||r...', shop.message.text)
browse = { { itemKey = { itemID = 4242, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 240, totalQuantity = 2 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(shop.message.text:find('Bad||cffff0000Name||r: lowest', 1, true) == 1, shop.message.text)
click(shop.results[1])
shopEvent('AUCTION_HOUSE_BROWSE_FAILURE')
assert(shop.message.text:find('search for Bad||cffff0000Name||r:', 1, true), shop.message.text)
click(shop.results[1])
now = now + 10; T.Refresh()
assert(shop.message.text:find('for Bad||cffff0000Name||r: press', 1, true), shop.message.text)
shop.itemBox:SetText('4242'); click(shop.searchButton)
assert(queries[#queries].searchString == 'Bad|cffff0000Name|r' and shop.rightHeader.text == 'Results for Bad||cffff0000Name||r', shop.rightHeader.text)
click(shop.lines[2].remove)
assert(shop.message.text == 'Removed Bad||cffff0000Name||r.', shop.message.text)
""")

# --- Professions: Add to shopping list adds the chosen recipe's reagents for the chosen count ---
RECORDS = """{
  recipe_observed = {
    { profession = 'Mining', recipe = 'Smelt Copper', recipeId = 10, learned = true, productItemId = 2840,
      reagents = { { item = 'Copper Ore', count = 2 }, { item = 'Mystery Flux', count = 1 } } },
  },
  item_seen = { { itemId = 2770, name = 'Copper Ore' } },
}"""
API = "UnitGUID = function() return 'Player-1-0001' end\n"
lua = window_fresh(f"{{ installId = 'abcd-1234', toggles = {{}}, records = {RECORDS} }}", API, extra=("modules/shopping.lua",))
lua.execute("""
local U = Everloot.Window
assert(U.Open('professions') == true)
local p = EverlootWindow.professions
p.sections.gold.scripts.OnClick()
local c = p.craft
local b = c.buy
assert(b.add.shown and b.add.text == 'Add reagents to shopping list', 'the what-to-buy list has the button')
assert(#b.steps == 2 and b.count.text == '1 craft')
assert(not b.math.shown and not b.output.shown)
b.details.scripts.OnClick()
assert(b.math.shown and b.output.shown)
b.steps[2].scripts.OnClick(); b.steps[2].scripts.OnClick()
assert(c.count == 3)
b.add.scripts.OnClick()
assert(b.receipt.text == 'Added 1 reagent to Shopping. 1 without a known item id was not added.', b.receipt.text)
local list = Everloot.Shopping.Active()
assert(#list.items == 1 and list.items[1].itemId == 2770 and list.items[1].want == 6 and list.items[1].name == 'Copper Ore')
assert(not U.failed)
c.rows[1].scripts.OnClick()
assert(b.receipt.text == '', 'choosing a recipe clears the previous shopping receipt')
""")
# Without the shopping file (an older load order), the button stays hidden.
lua = window_fresh(f"{{ installId = 'abcd-1234', toggles = {{}}, records = {RECORDS} }}", API)
lua.execute("""
assert(Everloot.Window.Open('professions') == true)
local p = EverlootWindow.professions
p.sections.gold.scripts.OnClick()
assert(not p.craft.buy.add.shown and not Everloot.Window.failed)
""")

# --- Task 6: recipe plans as a second search source, beside the manual lists, never merged with them ---
PLAN_FILES = ["core.lua", "modules/auctions.lua", "modules/inventory.lua", "modules/crafting_plan.lua",
              "modules/prices.lua", "modules/shopping.lua", "modules/auctiontab.lua", "modules/crafting_sources.lua",
              "modules/crafting.lua"]
PLAN_API = """
guid = 'Player-1-0000000A'
UnitGUID = function(unit) if unit == 'player' then return guid end end
UnitClass = function() return 'Mage', 'MAGE' end
UnitLevel = function() return 30 end
UnitName = function() return guid == 'Player-1-0000000A' and 'Alpha' or 'Bravo' end
NUM_BAG_SLOTS = 4
bag = {}
C_Container = {
  GetContainerNumSlots = function(b) if b == 0 then return 16 end return 0 end,
  GetContainerItemInfo = function(b, s)
    local entry = b == 0 and bag[s]
    if entry then return { itemID = entry[1], stackCount = entry[2] } end
  end,
}
function setBags(counts)
  bag = {}
  for id, n in pairs(counts) do bag[#bag + 1] = { id, n } end
end
-- Bolt of Linen: two Linen Cloth make one bolt. Recipe 3002 needs a Silverleaf and a Copper Ore.
function learnBolt()
  local E = Everloot
  assert(E.CraftingPlan.ReplaceKnown(E.CharacterKey(), 197, {
    { recipeId = 3001, learned = true, itemId = 2996, minimum = 1, maximum = 1, reagents = { { itemId = 2589, count = 2 } } },
    { recipeId = 3002, learned = true, itemId = 2997, minimum = 1, maximum = 1,
      reagents = { { itemId = 765, count = 1 }, { itemId = 2770, count = 1 } } },
  }, false))
end
"""


def plan_world(prices: str | None = None, extra_api: str = ""):
    lua = fresh(PLAN_FILES, api=PLAN_API + extra_api)
    lua.execute(prices or price_file("2026-10-20T06:00:00Z"))
    lua.execute("openHouse()")
    return lua


# Case 10.5: manual counts stay additive and a recipe plan never changes them; each source stands alone.
lua = plan_world()
lua.execute("""
local E, S, CP, T = Everloot, Everloot.Shopping, Everloot.CraftingPlan, Everloot.AuctionTab
learnBolt()
S.Set(2589, 5)
S.AddReagents({ { id = 2589, item = 'Linen Cloth', count = 3 } }, 1)
assert(S.Active().items[1].want == 8, 'manual list: 5 + 3 = 8')
local receipt = CP.Put(E.CharacterKey(), 197, 3001, 9)
assert(receipt.ok, receipt.said)
assert(S.Active().items[1].want == 8 and #S.Active().items == 1, 'a recipe plan never changes the manual list')
T.SetMode('shop')
local shop = T.panel.shop
assert(S.source == 'manual' and shop.plannedButton.text == 'Planned reagents' and not shop.views[1].shown, tostring(shop.plannedButton.text))
assert(shop.lines[2].name.text == 'Linen Cloth  ×8', 'the manual list shows its own count')
click(shop.plannedButton)
assert(S.source == 'plan' and shop.views[1].text == 'Recipe reagents' and shop.backButton.text == 'Back to lists', tostring(S.source))
assert(not shop.itemBox.shown and not shop.addButton.shown and not shop.newButton.shown and shop.needButton.shown,
  'plan rows are edited from the profession window, not the manual boxes')
assert(shop.listName.text:find("Alpha's recipes", 1, true) and not shop.listName.text:find('read only', 1, true), shop.listName.text)
assert(shop.head.want.text == 'Still need' and shop.head.max.text == 'Full amount' and shop.head.decision.text == 'In bags')
local r = shop.rows[1]
assert(r.shown and r.name.text == 'Linen Cloth' and r.want.text == '18' and r.max.text == '18' and r.decision.text == '0',
  'the plan needs 18 cloth, never 26 or 10: ' .. tostring(r.want.text))
assert(rawget(r, 'remove') == nil and r.search.shown, 'plan rows have a search and nothing to remove')
assert(shop.help.text == 'Counts what is in your bags now, not your bank or mail.', shop.help.text)
-- A route priced by another addon says so, with its unknown age and market; a new choice is not served from the cache.
TSM_API = { IsCustomPriceValid = function() return true end,
  ToItemString = function(item) return 'i:' .. item:match('%d+') end, GetCustomPriceValue = function() return nil end }
E.CraftingSources.SetChoice('tsm', false)
T.Refresh()
assert(shop.help.text:find('Prices from TSM.', 1, true), shop.help.text)
TSM_API = nil
E.CraftingSources.SetChoice('tsm', true)
T.Refresh()
assert(shop.help.text:find("TSM prices are unavailable (not loaded), so Everloot's are used.", 1, true), shop.help.text)
E.CraftingSources.SetChoice('everloot')
T.Refresh()
assert(not shop.help.text:find('TSM', 1, true), shop.help.text)
-- Fresh bags refresh the shortfall; the saved plan keeps its full requirement.
setBags({ [2589] = 10 })
T.Refresh()
assert(r.want.text == '8' and r.max.text == '18' and r.decision.text == '10', 'bags reduce the need: ' .. r.want.text)
setBags({ [2589] = 18 })
T.Refresh()
assert(r.want.text == '0', 'covered by bags')
assert(EverlootDB.craftingPlans[E.CharacterKey()].recipes[3001].crafts == 9, 'the plan keeps its count')
assert(EverlootDB.inventory == nil, 'no bag counts saved without consent')
setBags({ [2589] = 4 })
T.Refresh()
assert(r.want.text == '14', r.want.text)
-- Missing bag APIs: full needs, with the reason.
local container = C_Container
C_Container = nil
T.Refresh()
assert(r.want.text == '18' and shop.help.text:find('Bags could not be read (no bag API)', 1, true), shop.help.text)
C_Container = container
-- The route is saved with this character's plans and changes the plan's revision, so queued searches start over.
local revision = CP.revision
assert(shop.routeButton.text == 'Buying plan: buy all')
click(shop.routeButton)
assert(EverlootDB.craftingPlans[E.CharacterKey()].strategy == 'cheapest' and shop.routeButton.text == 'Buying plan: cheapest'
  and CP.revision == revision + 1, shop.routeButton.text)
-- Back to the lists: the count is unchanged.
click(shop.backButton)
assert(S.source == 'manual' and shop.lines[2].name.text == 'Linen Cloth  ×8' and shop.itemBox.shown)
""")

# Search needed: one item per press through the existing search, with its throttle and exclusions; a late reply after
# a plan edit, a source change or a closed house never fills the new context.
lua = plan_world()
lua.execute("""
local E, S, CP, T = Everloot, Everloot.Shopping, Everloot.CraftingPlan, Everloot.AuctionTab
learnBolt()
local A = E.CharacterKey()
assert(CP.Put(A, 197, 3001, 5).ok and CP.Put(A, 197, 3002, 2).ok)
setBags({ [2589] = 4, [765] = 2 })
T.SetMode('shop')
local shop = T.panel.shop
click(shop.plannedButton)
touched = {}
-- Throttle and a running scan send nothing.
ready = false
click(shop.needButton)
assert(#queries == 0 and S.message:find('still answering an earlier search', 1, true), S.message)
ready = true
local scanning = Everloot.Scanning
Everloot.Scanning = function() return true end
click(shop.needButton)
assert(#queries == 0 and S.message:find('price scan is running', 1, true), S.message)
Everloot.Scanning = scanning
-- First press: the first item still needed (Silverleaf is covered by the bags).
click(shop.needButton)
assert(#queries == 1 and queries[1].searchString == 'Linen Cloth', 'searches the needed item: ' .. tostring(queries[1] and queries[1].searchString))
browse = { { itemKey = { itemID = 2589, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 190, totalQuantity = 40 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
local linen
for _, row in ipairs(shop.rows) do if row.shown and row.name.text == 'Linen Cloth' then linen = row end end
assert(S.Found(2589).min == 190 and linen.found.text == S.Money(190) .. ' ×40', 'the reply lands in its row')
assert(shop.rows[1].name.text == 'Silverleaf' and shop.rows[1].want.text == '0', 'bags cover the Silverleaf')
-- Second press: the next needed item; Silverleaf (covered) is skipped.
click(shop.needButton)
assert(#queries == 2 and queries[2].searchString == 'Copper Ore', tostring(queries[2] and queries[2].searchString))
-- The plan changes before the reply: the reply is ignored and the outstanding query still blocks a new one.
assert(CP.Put(A, 197, 3001, 6).ok)
click(shop.needButton)
assert(#queries == 2 and S.message == 'Still waiting for the last search.', 'a stale query is not released: ' .. S.message)
browse = { { itemKey = { itemID = 2770, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 25, totalQuantity = 5 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.Found(2770) == nil and S.message:find('Ignored a late reply for Copper Ore', 1, true), S.message)
-- The changed plan starts its sequence over: Linen Cloth again, then Copper Ore again, the same item the stale query
-- was for; only the new reply fills it.
click(shop.needButton)
assert(#queries == 3 and queries[3].searchString == 'Linen Cloth', tostring(queries[3] and queries[3].searchString))
browse = { { itemKey = { itemID = 2589, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 190, totalQuantity = 40 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
click(shop.needButton)
assert(#queries == 4 and queries[4].searchString == 'Copper Ore')
browse = { { itemKey = { itemID = 2770, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 30, totalQuantity = 7 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.Found(2770).min == 30, 'the current reply fills the row')
click(shop.needButton)
assert(#queries == 4 and S.message:find('Every needed item has been searched', 1, true), S.message)
-- Changing the view while a query waits: the late reply is ignored.
click(shop.needButton)
assert(#queries == 5)
click(shop.backButton)
browse = { { itemKey = { itemID = 2589, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 1, totalQuantity = 1 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.Found(2589).min == 190, 'a reply for another view never overwrites a result')
click(shop.plannedButton)
-- A closed house: the outstanding query stays unreleased until the house is shown again.
click(shop.needButton)
assert(#queries == 6)
fire('AUCTION_HOUSE_CLOSED'); shopEvent('AUCTION_HOUSE_CLOSED')
assert(not S.Pending(), 'nothing is shown as searching once the house closes')
browse = { { itemKey = { itemID = 2589, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, minPrice = 2, totalQuantity = 1 } }
shopEvent('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(S.Found(2589).min == 190, 'a reply after the house closed is ignored')
-- The price file's check changes which market prices come from, not which auction house was searched.
local market = E.CurrentAuctionMarket
local token = S.Token()
E.CurrentAuctionMarket = function() return 'Forever US PvE' end
assert(S.Found(2589) and S.Found(2589).min == 190 and S.Token() == token, 'a found price stays through the check')
E.CurrentAuctionMarket = market
touchedOnly(ALLOWED)
""")

# Another character's plan: the full requirement with its owner's recipes, this character's bags ignored, no search.
lua = plan_world()
lua.execute("""
local E, S, CP = Everloot, Everloot.Shopping, Everloot.CraftingPlan
learnBolt()
assert(CP.Put(E.CharacterKey(), 197, 3001, 2).ok)
S.SetSource('plan')
S.PlanView()
local preview, calls = CP.Preview, 0
CP.Preview = function(...) calls = calls + 1; return preview(...) end
local token = S.Token()
shopEvent('TRADE_SKILL_CLOSE')
S.PlanView()
assert(calls == 1 and S.Token() ~= token, 'closing the profession invalidates cached route and search context')
shopEvent('NEW_RECIPE_LEARNED', 3001)
S.PlanView()
assert(calls == 2, 'learning a recipe invalidates the route immediately')
-- A plan made while shared prices are being checked is made again when the check ends.
local file, drew, change = E.PriceFile, 0, S.OnChange
S.OnChange = function(...) drew = drew + 1; if change then return change(...) end end
E.PriceFile = function() return { status = 'verifying', house = 'Alliance' } end
E.Window = E.Window or {}
E.Window.CraftContext = function(realm, house) -- as view_professions.lua, which this world leaves out
  return E.Crafting.Context(realm, house, { scan = true, checking = E:PriceFile(realm, house).status == 'verifying' })
end
E:ResetPrices()
local plan = S.PlanView(true)
assert(plan.checking and plan.cashCost == nil, 'no cost while prices are being checked')
E.PriceFile = file
E:ResetPrices()
assert(drew >= 1, 'the list draws itself again')
assert(not S.PlanView().checking, 'and has its prices')
""")

lua = plan_world()
lua.execute("""
local E, S, CP, T = Everloot, Everloot.Shopping, Everloot.CraftingPlan, Everloot.AuctionTab
learnBolt()
local A = E.CharacterKey()
assert(CP.Put(A, 197, 3001, 9).ok)
guid = 'Player-1-0000000B'
setBags({ [2589] = 18 })
T.SetMode('shop')
local shop = T.panel.shop
click(shop.plannedButton)
assert(shop.listName.text:find("Bravo's recipes", 1, true), shop.listName.text)
assert(shop.empty.shown and shop.empty.text:find('Add to shopping list', 1, true), 'this character has no plan yet')
assert(shop.prevOwner.shown and shop.nextOwner.shown and shop.nextOwner.text == 'Next character'
  and shop.prevOwner.text == 'Previous character', 'two characters with recipes bring the character buttons')
click(shop.nextOwner)
assert(shop.listName.text:find("Alpha's recipes", 1, true) and shop.listName.text:find('another character, read only', 1, true),
  shop.listName.text)
local r = shop.rows[1]
assert(r.shown and r.want.text == '18' and r.max.text == '18', 'Alpha\\'s full need; Bravo\\'s bags never count: ' .. r.want.text)
assert(not r.search.shown, 'no search on another character\\'s plan')
assert(shop.help.text:find('Another character', 1, true), shop.help.text)
click(shop.needButton)
assert(#queries == 0 and S.message:find('another character', 1, true), S.message)
""")

# On Forever, Search needed opens Blizzard's exact Buy search for the next needed item, with the plan's need beside it;
# a plan change clears that context.
lua = plan_world()
lua.execute("""
local E, S, CP, T, house = Everloot, Everloot.Shopping, Everloot.CraftingPlan, Everloot.AuctionTab, AuctionHouseFrame
local buy = {}
AuctionHouseFrameDisplayMode = { Buy = buy }
Enum.AuctionHouseFilter = { ExactMatch = 5 }
function house:GetCategoriesList() return { SetSelectedCategory = function() end } end
function house:SetDisplayMode(mode) self.displayMode = mode end
function house:SetSearchText(name) self.searchText = name; return true end
function house:SendBrowseQuery(name, minLevel, maxLevel, filters) queries[#queries + 1] = { searchString = name, filters = filters } end
learnBolt()
assert(CP.Put(E.CharacterKey(), 197, 3001, 9).ok)
setBags({ [2589] = 10 })
T.SetMode('shop')
local shop = T.panel.shop
click(shop.plannedButton)
click(shop.needButton)
assert(#queries == 1 and queries[1].searchString == 'Linen Cloth' and queries[1].filters[1] == 5)
assert(T.buyContext.shown and T.buyContext.text:find('Need 8', 1, true) and T.buyContext.text:find('recipe plan', 1, true),
  tostring(T.buyContext.text))
assert(CP.Put(E.CharacterKey(), 197, 3001, 3).ok)
assert(not T.buyContext.shown, 'a plan change clears the plan search context')
""")

# Partial plans stay visible: item 51 and unknown reagents are named; a partial plan is never shown as complete.
lua = plan_world()
lua.execute("""
local E, S, CP, T = Everloot, Everloot.Shopping, Everloot.CraftingPlan, Everloot.AuctionTab
local many = { recipeId = 3010, learned = true, itemId = 4010, minimum = 1, maximum = 1, reagents = {} }
for id = 5001, 5051 do many.reagents[#many.reagents + 1] = { itemId = id, count = 1 } end
assert(CP.ReplaceKnown(E.CharacterKey(), 197, { many, { recipeId = 3011, learned = true, itemId = 4011, minimum = 1, maximum = 1 } }, false))
assert(CP.Put(E.CharacterKey(), 197, 3010, 1).ok)
local partial = CP.Put(E.CharacterKey(), 197, 3011, 1, { unresolved = { { item = 'Slot accepts multiple reagents', count = 1 } } })
assert(partial.ok and partial.partial)
T.SetMode('shop')
local shop = T.panel.shop
click(shop.plannedButton)
assert(shop.help.text:find('Only the first 50 reagents can be searched.', 1, true)
  and shop.help.text:find('1 recipe has reagents the game has not named yet.', 1, true), shop.help.text)
for i = 1, 5 do click(shop.down) end
local last
for _, row in ipairs(shop.rows) do if row.shown then last = row end end
assert(last.name.text == 'Item 5051' and last.decision.text == 'not searched' and not last.search.shown, tostring(last.name.text))
""")

print("Lua 5.1 shopping lists: create, rename, choose, two-press delete; caps of 10 lists, 50 items and 24-character "
      "names, said in the UI and enforced on a hand-edited file; max price parsing; reagents added from the Professions "
      "tab for the chosen count; one browse query per press, throttle, pending, timeout, failure, scan and closed house "
      "respected, no other auction house call; market value with its age from this house's block of the price file; a "
      "stale file, an older realm-only file, a missing block and an unknown house said as the price command says them; "
      "caps held from the moment the saved file loads; pipes in item names doubled on screen, kept for searches")
