"""Run with: python addon/tests/shopping_buy_contract.py (needs lupa)

Buying from the Shopping page (modules/shopping_buy.lua, issue #2142) against a stand-in auction house: a material is
priced, shown and then confirmed; a piece of gear is bought one listing per press. Every purchase call must come from
the player's own click, begun on the button with the mouse button held down, with the most-to-pay check the last thing done before it. With
E.SHOPPING_BUY off (as on main) the page, the saved data and the house calls are the ones the addon has without the file.
"""
import re
from pathlib import Path
from lupa.lua51 import LuaRuntime
from window_world import WORLD

root = Path(__file__).parents[1]
MODULE = "modules/shopping_buy.lua"
PURCHASES = ["StartCommoditiesPurchase", "ConfirmCommoditiesPurchase", "PlaceBid"]
FILES = ["core.lua", "modules/auctions.lua", "modules/gold.lua", "modules/roster.lua", "modules/ledger.lua",
         "modules/prices.lua", "modules/shopping.lua", MODULE, "modules/auctiontab.lua"]


def code(path):
    return "\n".join(line.split("--")[0] for line in (root / path).read_text(encoding="utf-8").splitlines())


# The switch is off in the source, and the file does nothing before it reads the switch.
core = (root / "core.lua").read_text(encoding="utf-8")
assert re.findall(r"^E\.SHOPPING_BUY = (\w+)$", core, re.M) in (["false"], ["true"]), "one plain switch in core.lua"
source = code(MODULE)
assert re.match(r"\s*local E = Everloot\s*if not E\.SHOPPING_BUY then return end", source), "the switch comes first"
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert toc.index("modules\\shopping.lua") < toc.index("modules\\shopping_buy.lua") < toc.index("modules\\auctiontab.lua")

# One call of each, through pcall, and nothing that could stand in for a click: no timer, slash command, key binding or
# named button. gold_contract.py and market_contract.py keep every other file to none.
for call in PURCHASES:
    assert len(re.findall(rf"pcall\(C_AuctionHouse\.{call}, ", source)) == 1, f"one {call} call"
    uses = len(re.findall(rf"\b{call}\b", source))
    assert uses == (1 if call == "PlaceBid" else 2), f"{call} is named elsewhere"  # the hooks that watch the other two
assert len(re.findall(r"pcall\(C_AuctionHouse\.CancelCommoditiesPurchase\)", source)) == 1
# Every call the file may make to the house: the four above, and questions that buy nothing.
assert set(re.findall(r"C_AuctionHouse\.(\w+)", source)) == {
    *PURCHASES, "CancelCommoditiesPurchase", "GetQuoteDurationRemaining", "IsThrottledMessageSystemReady", "MakeItemKey",
    "GetItemKeyInfo", "GetBrowseResults", "SendSearchQuery", "RequestMoreCommoditySearchResults",
    "GetNumItemSearchResults", "GetItemSearchResultInfo", "GetNumCommoditySearchResults",
    "GetCommoditySearchResultInfo", "HasFullCommoditySearchResults"}
for word in ["C_Timer", "SlashCmdList", "SLASH_", "SetBinding", "OnKeyDown", "SecureAction", "SetAttribute", ":Click(",
             "PostItem", "PostCommodity", "CancelAuction", "PlaceAuctionBid", "E:Store", "loadstring"]:
    assert word not in source, f"{MODULE} uses {word}"
for name in re.findall(r"CreateFrame\(\"\w+\"(?:, (\w+|\"[^\"]*\"))?", source):
    assert name in ("", "nil"), f"a frame with a global name can be pressed by a macro: {name}"

SETUP = r"""
local F = getmetatable(CreateFrame('Frame'))
local function inside(f, top) while f do if f == top then return true end f = rawget(f, 'parent') end return false end
function F.Hide(self)
  local was = self.shown
  self.shown = false
  if not was then return end
  for _, f in ipairs(created) do
    if (f == self or f.shown) and f.scripts.OnHide and inside(f, self) then f.scripts.OnHide(f) end
  end
end
function F.Show(self) self.shown = true end
function F.SetShown(self, on) if on then self:Show() else self:Hide() end end
function F.SetEnabled(self, on) self.enabled = not not on end
function F.Enable(self) self.enabled = true end
function F.Disable(self) self.enabled = false end
function F.SetPoint(self, point, ...) self.points = rawget(self, 'points') or {}; self.points[point] = { ... } end
function F.ClearAllPoints(self) self.points = {} end
function F.SetText(self, t)
  self.text = t
  if self.kind == 'EditBox' and self.scripts.OnTextChanged then self.scripts.OnTextChanged(self, false) end
end
function F.IsMouseOver(self) return hovered == self end
function F.HookScript(self, script, f)
  if script == 'OnEvent' then table.insert(self.hooks, f); return end
  local before = self.scripts[script]
  self.scripts[script] = before and function(...) before(...); f(...) end or f
end
heldDown = {}
IsMouseButtonDown = function(which) return heldDown[which] == true end
function F.GetStringWidth(self) return 6 * #tostring(rawget(self, 'text') or '') end
hooksecurefunc = function(a, b, c)
  local target, name, after = _G, a, b
  if type(a) == 'table' then target, name, after = a, b, c end
  local original = target[name]
  if not original then return end
  target[name] = function(...) original(...); after(...) end
end
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000000A' end end
UnitExists = function() return false end
ChatEdit_InsertLink = function() end
NAMES = { [2589] = 'Linen Cloth', [2592] = 'Wool Cloth', [100] = 'Fine Blade' }
C_Item = { GetItemNameByID = function(id) return NAMES[id] end }
GetItemInfo = function(item) return NAMES[item] end
GameTooltip = CreateFrame('GameTooltip')
Enum.AuctionHouseSortOrder = { Price = 0, Buyout = 4 }
money = 1000000

-- The house. The purchase calls keep what they were given and whether a click of the player was running.
calls, cancels, searches, clicking, blocked, refuse = {}, 0, {}, false, {}, false
ready, browse, listings, commodity, duration = true, {}, {}, { [2589] = true, [2592] = true, [100] = false }, 20
stock, full, more = {}, true, {} -- [itemID] = { { price each, quantity, of them the player's own }, ... }
local names = {}
local function purchase(name)
  return function(...)
    if refuse then error('refused') end
    calls[#calls + 1] = { name = name, ... }
    calls[#calls].last = names[#names]
    if not clicking then blocked[#blocked + 1] = name end
  end
end
function key(id, level) return { itemID = id, itemLevel = level or 0, itemSuffix = 0, battlePetSpeciesID = 0 } end
C_AuctionHouse = {
  SendBrowseQuery = function() end, GetBrowseResults = function() return browse end,
  IsThrottledMessageSystemReady = function() return ready end, HasFullBrowseResults = function() return true end,
  StartCommoditiesPurchase = purchase('Start'), ConfirmCommoditiesPurchase = purchase('Confirm'), PlaceBid = purchase('Bid'),
  CancelCommoditiesPurchase = function() cancels = cancels + 1 end,
  GetQuoteDurationRemaining = function() return duration end,
  SendSearchQuery = function(k, sorts, own) searches[#searches + 1] = { key = k, sorts = sorts, own = own } end,
  MakeItemKey = function(id) return key(id) end,
  GetItemKeyInfo = function(k) return { itemName = NAMES[k.itemID], isCommodity = commodity[k.itemID] } end,
  RequestMoreCommoditySearchResults = function(id) more[#more + 1] = id; return false end,
  HasFullCommoditySearchResults = function() return full end,
  GetNumCommoditySearchResults = function(id) return #(stock[id] or {}) end,
  GetCommoditySearchResultInfo = function(id, i)
    local l = stock[id][i]
    return { itemID = id, unitPrice = l[1], quantity = l[2], numOwnerItems = l[3] or 0, auctionID = 0 }
  end,
  GetNumItemSearchResults = function(k) return #(listings[k.itemLevel] or {}) end,
  GetItemSearchResultInfo = function(k, i) return listings[k.itemLevel][i] end,
  GetAuctionInfoByID = function(id)
    for _, all in pairs(listings) do for _, l in ipairs(all) do if l.auctionID == id then return l end end end
  end,
}
-- A click as the player makes it: the mouse on the button, the mouse button down, then up. A disabled button takes none. The addon's own functions
-- are noted as they run, so a test can say which one came last before a purchase call.
-- `anyway` is the second press of a double click, taken before the button is drawn as off.
function press(b, anyway)
  assert(b, 'a button')
  if rawget(b, 'enabled') == false and not anyway then return false end
  hovered, clicking, names = b, true, {}
  debug.sethook(function()
    local f = debug.getinfo(2, 'nS')
    if f.what == 'Lua' and f.name and f.name ~= 'time' and f.name ~= 'original' then names[#names + 1] = f.name end
  end, 'c')
  heldDown.LeftButton = true
  if b.scripts.OnMouseDown then b.scripts.OnMouseDown(b, 'LeftButton') end
  heldDown.LeftButton = nil
  b.scripts.OnClick(b, 'LeftButton')
  debug.sethook()
  hovered, clicking = nil, false
  return true
end
-- Presses that are not the player's: button:Click() with the mouse away from the button and on it, the button's own
-- scripts called from code, a press begun elsewhere, a press that left the button, and the right mouse button.
function fakes(b)
  local function down(which) if b.scripts.OnMouseDown then b.scripts.OnMouseDown(b, which or 'LeftButton') end end
  local function click() b.scripts.OnClick(b, 'LeftButton') end
  click()
  hovered = b; click()
  down(); click()
  heldDown.LeftButton = true; click()
  down(); heldDown.LeftButton = nil; hovered = nil; if b.scripts.OnLeave then b.scripts.OnLeave(b) end; hovered = b; click()
  heldDown.LeftButton = true; down(); heldDown.LeftButton = nil; hovered = nil; click(); hovered = b; click()
  heldDown.RightButton = true; down('RightButton'); click(); down(); click(); heldDown.RightButton = nil
  heldDown.LeftButton = true; down('RightButton'); heldDown.LeftButton = nil; click()
  hovered = nil; heldDown.LeftButton = true; down(); heldDown.LeftButton = nil; hovered = b; click()
  hovered = nil
end
function openPage()
  AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
  AuctionHouseFrame.Tabs = { CreateFrame('Button', 'Buy') }
  fire('AUCTION_HOUSE_SHOW')
  local T = Everloot.AuctionTab
  T.panel.width = 784
  T.tab.scripts.OnClick()
  T.SetMode('shop')
  shop = T.panel.shop
end
-- The panel's parts, found as the player finds them: by what they say. The addon hands out none of them.
function find(text, width)
  for _, f in ipairs(created) do
    if f.kind == 'Button' and rawget(f, 'text') == text and (not width or f.width == width) then return f end
  end
end
function part(name)
  local card = find('Get price').parent
  if not name then return card end
  if name == 'How many' then return card.quantity end
  for _, f in ipairs(created) do if f.kind == 'Button' and f.parent == card and rawget(f, 'text') == name then return f end end
  error('no ' .. name)
end
function on(name) return rawget(part(name), 'enabled') ~= false end
function note() return part().note.text end
function lines() return part().first.text .. '|' .. part().second.text .. '|' .. part().third.text end
function said(want) assert(note():find(want, 1, true), 'wanted "' .. want .. '", the panel says "' .. note() .. '"') end
function search(id, price, quantity, level)
  assert(Everloot.Shopping.Search(id), Everloot.Shopping.message)
  browse = price and { { itemKey = key(id, level), minPrice = price, totalQuantity = quantity or 100 } } or {}
  fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
end
function rowBuy(id)
  for _, row in ipairs(shop.results) do
    if (rawget(row, 'item') or {}).itemId == id then
      for _, f in ipairs(created) do if f.kind == 'Button' and f.parent == row and rawget(f, 'text') == 'Buy' then return f end end
    end
  end
  error('no Buy on the row of ' .. id)
end
function want(id)
  local list = Everloot.Shopping.Active()
  for _, item in ipairs(list.items) do if item.itemId == id then return item.want, item end end
end
function tick(seconds) now = now + (seconds or 0); if part().shown then part().scripts.OnUpdate(part(), 1) end end
function count(name) local n = 0; for _, c in ipairs(calls) do if c.name == name then n = n + 1 end end return n end
function spend()
  local out = {}
  for _, e in ipairs(EverlootDB.ledger and EverlootDB.ledger.events or {}) do if e.category == 'auction_spend' then out[#out + 1] = e end end
  return out
end
function pay(copper) money = money - copper; fire('PLAYER_MONEY') end
-- The house lists the item so that `quantity` of it come to `total`, and answers a search for it.
function list(id, quantity, total)
  local each = math.floor(total / quantity)
  stock[id] = { { each, quantity - total % quantity }, { each + 1, total % quantity }, { each * 3, 500 } }
end
function answer(id) fire('COMMODITY_SEARCH_RESULTS_UPDATED', id) end
-- Get price, once the rest after the last price is over.
function get() now = now + Everloot.ShoppingBuy.QUIET_SECONDS; return press(part('Get price')) end
-- A material on the panel, its price asked for and answered, and its listings searched.
function quoted(id, quantity, unit, total)
  if not part().shown or part().title.text ~= 'Buy ' .. NAMES[id] then press(rowBuy(id)) end
  part('How many'):SetText(tostring(quantity))
  assert(get(), 'Get price is off')
  list(id, quantity, total)
  fire('COMMODITY_PRICE_UPDATED', unit, total)
  answer(id)
end
"""


def world(on=True, module=True):
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(SETUP)
    lua.execute("math.randomseed(1)")
    for file in FILES:
        if file == MODULE and not module:
            continue
        text = (root / file).read_text(encoding="utf-8")
        if file == "core.lua":
            text = re.sub(r"^E\.SHOPPING_BUY = \w+$", f"E.SHOPPING_BUY = {'true' if on else 'false'}", text, flags=re.M)
        lua.execute(text)
    lua.execute("""
fire('ADDON_LOADED', 'Everloot'); fire('PLAYER_ENTERING_WORLD')
Everloot.Shopping.Set(2589, 40, 250)
Everloot.Shopping.Set(2592, 5)
Everloot.Shopping.Set(100, 2, 50000)
""")
    return lua


def house(price=240):
    lua = world()
    lua.execute(f"""
openPage()
search(2589, {price}); now = now + 20; search(2592, 100); now = now + 20; search(100, 30000, 3, 20)
now = now + 20
""")
    return lua


def done(lua):
    lua.execute("assert(#blocked == 0, 'a purchase call outside a click: ' .. table.concat(blocked, ','))")


# Off, as on main: the same frames, text, places, scripts, events, saved data and house calls as without the file, and
# no Buy control. The page keeps saying that nothing is bought.
DUMP = r"""
openPage()
search(2589, 240); now = now + 20; search(100, 30000, 3, 20)
if find('Get price') or Everloot.ShoppingBuy then error('the switch is off') end
assert(shop.caps.text == Everloot.Shopping.CAPS .. ' Nothing is uploaded, bought or posted for you.', shop.caps.text)
local function dump(v, depth)
  if type(v) ~= 'table' then return type(v) == 'function' and 'function' or tostring(v) end
  if depth > 5 then return '...' end
  if rawget(v, 'scripts') and depth > 0 then return 'frame ' .. tostring(rawget(v, 'text')) end
  local keys = {}
  for k, x in pairs(v) do keys[#keys + 1] = tostring(k) .. '=' .. dump(x, depth + 1) end
  table.sort(keys)
  return '{' .. table.concat(keys, ',') .. '}'
end
local out = { dump(EverlootDB, 0) }
for _, f in ipairs(created) do out[#out + 1] = dump(f, 0) end
assert(#calls == 0 and cancels == 0 and #searches == 0)
result = table.concat(out, '\n')
"""
dumps = []
for module in (True, False):
    lua = world(on=False, module=module)
    lua.execute(DUMP)
    dumps.append(re.sub(r"table: \w+", "", lua.globals().result))  # addresses differ on every run
assert len(dumps[0]) > 5000 and dumps[0] == dumps[1], "with the switch off the file changes nothing"

# On: opening, searching, slash commands, timers and every event buy nothing; neither does a press made in code.
lua = house()
lua.execute("""
assert(not part().shown, 'the panel waits for a Buy press')
assert(shop.caps.text:find('Only your own click buys.', 1, true) and not shop.caps.text:find('bought', 1, true))
for _, words in ipairs({ '', 'status', 'help', 'scan', 'buy', 'price Linen Cloth' }) do SlashCmdList.EVERLOOT(words) end
drain()
press(rowBuy(2589))
assert(part().shown and part('How many').text == '40')
for _, f in ipairs(created) do if f.kind == 'Button' and f.parent == part() then fakes(f) end end
press(rowBuy(2589))
for _, name in ipairs({ 'COMMODITY_PRICE_UPDATED', 'COMMODITY_PURCHASE_SUCCEEDED', 'COMMODITY_PURCHASE_FAILED', 'COMMODITY_PRICE_UNAVAILABLE',
  'AUCTION_HOUSE_PURCHASE_COMPLETED', 'AUCTION_HOUSE_SHOW_ERROR', 'AUCTION_HOUSE_BROWSE_RESULTS_UPDATED' }) do fire(name, 1, 1) end
tick(30); part('How many').scripts.OnEnterPressed(part('How many'))
assert(#calls == 0, 'nothing but a click buys')
assert(want(2589) == 40, 'an answer nobody asked for changes nothing')
""")
# The row itself still opens the item, as before.
lua.execute("""
local row; for _, r in ipairs(shop.results) do if (rawget(r, 'item') or {}).itemId == 2589 then row = r end end
press(row)
assert(#calls == 0 and Everloot.Shopping.message == 'Searching for Linen Cloth...' and Everloot.Shopping.Waiting(), tostring(Everloot.Shopping.message))
""")
done(lua)

# A material: the quantity, the price each and the total are shown before Confirm; the list wants less only once the
# game confirms; the ledger has the purchase once.
lua = house()
lua.execute("""
press(rowBuy(2589))
assert(lines() == 'Quantity: -|Price each: -|Total: -' and not on('Confirm') and not on('Cancel'), lines())
part('How many'):SetText('30')
get()
assert(#calls == 1 and calls[1].name == 'Start' and calls[1][1] == 2589 and calls[1][2] == 30 and calls[1].last == 'overMax', tostring(calls[1].last))
assert(not on('Confirm') and not on('Get price'), 'no price yet')
press(part('Confirm')); assert(#calls == 1)
-- The price names no item: it is held back until a search made after the question shows listings that come to as much.
list(2589, 30, 7300); fire('COMMODITY_PRICE_UPDATED', 243, 7300)
assert(not on('Confirm') and lines() == 'Quantity: -|Price each: -|Total: -'); said('Checking the price')
press(part('Confirm'), true); assert(#calls == 1)
assert(#searches == 1 and searches[1].key.itemID == 2589 and searches[1].sorts[1].sortOrder == 0)
answer(2592); assert(not on('Confirm'), 'another item says nothing'); answer(2589)
assert(lines() == 'Quantity: 30|Price each: ' .. Everloot.Shopping.Money(244) .. '|Total: ' .. Everloot.Shopping.Money(7300), lines())
said('Press Confirm'); assert(on('Confirm') and want(2589) == 40)
press(part('Confirm'))
assert(#calls == 2 and calls[2].name == 'Confirm' and calls[2][1] == 2589 and calls[2][2] == 30 and calls[2].last == 'overMax', tostring(calls[2].last))
-- Waiting: nothing more can be pressed, by a double click or later, and leaving does not claim success.
press(part('Confirm'), true); press(part('Get price'), true); press(part('Confirm')); press(part('Cancel'))
assert(#calls == 2 and cancels == 0 and want(2589) == 40)
said('Waiting for the auction house to confirm 30 Linen Cloth')
tick(11); said('check your mail, then type /reload before you buy again'); get(); assert(#calls == 2)
pay(7300)
fire('COMMODITY_PURCHASE_SUCCEEDED')
assert(want(2589) == 10, 'wants 30 less'); said('Bought 30 Linen Cloth'); said('You want 10 more')
fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(2589) == 10, 'one answer counts once')
assert(#spend() == 1 and spend()[1].copper == 7300 and spend()[1].count == 30 and spend()[1].itemName == 'Linen Cloth', #spend())
-- The last ones: the item leaves the list and the panel closes.
quoted(2589, 10, 200, 2000); press(part('Confirm')); fire('COMMODITY_PURCHASE_SUCCEEDED'); tick()
assert(want(2589) == nil and not part().shown and Everloot.Shopping.message:find('it left the list', 1, true))
""")
done(lua)

# The most to pay: none set, over at the search, at and under it, over at the price asked for, and lowered after the
# price was shown without any event.
lua = house()
lua.execute("""
press(rowBuy(2592)); said('Set the most you would pay each first'); get()
assert(#calls == 0, 'no most to pay, no purchase'); said('Set the most you would pay each first')
quoted(2589, 10, 250, 2500); assert(on('Confirm'), 'at the most to pay')
press(part('Cancel')); assert(cancels == 1 and not on('Confirm')); said('Cancelled')
quoted(2589, 10, 251, 2510); assert(not on('Confirm') and cancels == 2); said('over your most to pay')
-- The total decides when the price each is rounded down.
quoted(2589, 10, 250, 2501); assert(not on('Confirm')); said('over your most to pay')
-- A price each that is not the total shared over the quantity was given for another quantity.
quoted(2589, 10, 240, 2510); assert(not on('Confirm')); tick(10); said('does not fit the quantity')
quoted(2589, 10, 240, 240); assert(not on('Confirm')); tick(10); said('does not fit the quantity')
quoted(2589, 10, 240, 2400)
fakes(part('Confirm')); assert(count('Confirm') == 0 and on('Confirm'), 'a press made in code buys nothing')
local _, item = want(2589); item.max = 239
press(part('Confirm')); assert(count('Confirm') == 0, 'checked again at the click'); said('Your most to pay changed')
item.max = nil
get(); said('Set the most you would pay each first'); assert(count('Confirm') == 0)
""")
done(lua)
lua = house(price=251)
lua.execute("press(rowBuy(2589)); get(); assert(#calls == 0); said('over your most to pay')")

# A shown price ends: it changed, ran out by our clock or the game's, the quantity, the item or the list changed, another
# price was asked for in Blizzard's page, the page was left, the house closed.
ENDS = {
    "price": ("fire('COMMODITY_PRICE_UPDATED', 241, 2410)", "The price changed", True),
    "the listings": ("list(2589, 10, 2410); answer(2589)", "The price changed", True),
    "too few listed": ("stock[2589] = { { 240, 9 } }; answer(2589)", "not that many listed", True),
    "a price for another quantity": ("fire('COMMODITY_PRICE_UPDATED', 240, 240)", "The price changed", True),
    "quantity in stock": ("fire('COMMODITY_PRICE_UNAVAILABLE')", "not that many listed", True),
    "our clock": ("tick(20)", "ran out", True),
    "our clock, at the click": ("now = now + 20", "ran out", True),
    "the game's clock": ("duration = 0", "ran out", True),
    "quantity": ("part('How many'):SetText('11')", "The quantity changed", True),
    "no quantity": ("part('How many'):SetText('')", "The quantity changed", True),
    "most to pay": ("Everloot.Shopping.Set(2589, 40, 300); tick()", "Your most to pay changed", True),
    "refused": ("fire('COMMODITY_PURCHASE_FAILED')", "refused", True),
    "Blizzard's page": ("clicking = true; C_AuctionHouse.StartCommoditiesPurchase(2592, 1); clicking = false", "Another price", False),
    "removed": ("Everloot.Shopping.Remove(2589); tick()", None, True),
    "another list": ("Everloot.Shopping.Create('Other'); tick()", None, True),
    "another item": ("press(rowBuy(2592))", None, True),
    "the panel closed": ("press(part('Close'))", None, True),
    "the page left": ("Everloot.AuctionTab.SetMode('prices')", None, True),
    "the tab hidden": ("Everloot.AuctionTab.panel:Hide()", None, True),
    "the house closed": ("fire('AUCTION_HOUSE_CLOSED')", None, True),
}
for what, (step, sentence, cancelled) in ENDS.items():
    lua = house()
    lua.execute(f"""
quoted(2589, 10, 240, 2400); assert(on('Confirm') and cancels == 0)
{step}
press(part('Confirm'))
assert(count('Confirm') == 0, [[{what}: bought on an ended price]])
assert(cancels == {1 if cancelled else 0}, [[{what}: the game's own cancel, ]] .. cancels)
{f"said([[{sentence}]])" if sentence else "assert(not part().shown or part().title.text ~= 'Buy Linen Cloth', 'closed')"}
assert(want(2589) == 40 or want(2589) == nil)
""")
    done(lua)

# Failed, late and missing answers; not enough gold; a busy house; a scan; a call the game does not take.
lua = house()
lua.execute("""
quoted(2589, 10, 240, 2400); press(part('Confirm'))
fire('AUCTION_HOUSE_SHOW_ERROR', 12)
said('Waiting'); fire('COMMODITY_PURCHASE_FAILED')
said('There are not that many listed any more. Nothing was bought.'); assert(want(2589) == 40 and #spend() == 0)
fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(2589) == 40, 'a word after the failure counts for nothing')
money = 2399; quoted(2589, 10, 240, 2400); said('You do not have enough gold'); assert(not on('Confirm'))
money = 2400; quoted(2589, 10, 240, 2400); money = 2399; press(part('Confirm'))
assert(count('Confirm') == 1); said('You do not have enough gold')
money = 100000
quoted(2589, 10, 240, 2400); ready = false; press(part('Confirm'))
assert(count('Confirm') == 1); said('The auction house is busy'); ready = true
press(part('Confirm')); assert(count('Confirm') == 2, 'the price still stands once the house is free')
fire('COMMODITY_PURCHASE_FAILED'); said('refused the purchase. Nothing was bought.')
ready = false; get(); said('busy'); ready = true
local before = count('Start')
for _, typed in ipairs({ '', '0', '-1', '1.5', 'x', '10000' }) do part('How many'):SetText(typed); get(); said('Type how many') end
local scanning = Everloot.Scanning
Everloot.Scanning = function() return true end
part('How many'):SetText('5'); get(); said('A price scan is running'); Everloot.Scanning = scanning
assert(count('Start') == before)
get(); get(); assert(count('Start') == before + 1, 'one question at a time')
fire('COMMODITY_PRICE_UPDATED', nil, nil); said('could not be read'); assert(not on('Confirm'))
refuse = true; get(); said('did not accept'); refuse = false
quoted(2589, 5, 240, 1200); refuse = true; local ended = cancels; press(part('Confirm')); said('did not accept'); refuse = false
assert(on('Get price') and want(2589) == 40 and cancels == ended + 1)
""")
done(lua)

# A price asked for is cancelled in the game at once, answered or not. Its answer names nothing, so while it is still to
# come no other price is asked for, whatever ended it: a late price and an old listing answer never meet a new question.
LEFT = {"timed out": "tick(10); said('did not answer'); tick(600)", "cancelled": "press(part('Cancel'))",
        "quantity": "part('How many'):SetText('11')", "an error": "fire('AUCTION_HOUSE_SHOW_ERROR', 7)",
        "closed": "press(part('Close')); press(rowBuy(2589))"}
for what, left in LEFT.items():
    for first in (1, 10):
        for late in (f"fire('COMMODITY_PRICE_UPDATED', 240, {240 * first})", "fire('COMMODITY_PRICE_UNAVAILABLE')",
                     "fire('COMMODITY_PRICE_UPDATED', nil, nil)"):
            lua = house()
            lua.execute(f"""
press(rowBuy(2589)); part('How many'):SetText('{first}'); get(); assert(#calls == 1)
{left}
assert(not on('Confirm') and cancels == 1, [[{what}: the game was not told at once]])
part('How many'):SetText('10'); get(); assert(#calls == 1, [[{what}: a second question]])
said('has not answered an earlier price yet')
list(2589, 10, 2400); answer(2589); get(); assert(#calls == 1, 'listings are not the answer')
{late}; answer(2589); said('press Get price again'); assert(not on('Confirm') and lines():find('Total: -', 1, true), [[{what}: the late price]])
press(part('Confirm'), true); assert(count('Confirm') == 0)
get(); assert(#calls == 2 and calls[2][2] == 10, [[{what}: no new price]])
answer(2589); assert(not on('Confirm'), 'an old listing answer before the price')
list(2589, 10, 2450); fire('COMMODITY_PRICE_UPDATED', 245, 2450); answer(2589); assert(on('Confirm') and cancels == 1, note())
assert(lines():find('Quantity: 10', 1, true) and lines():find('Total: ' .. Everloot.Shopping.Money(2450), 1, true), lines())
""")
            done(lua)
# No answer ever comes: closing the house frees the panel, without /reload, but not before the quiet time is over.
lua = house()
lua.execute("""
press(rowBuy(2589)); part('How many'):SetText('10'); get(); press(part('Cancel'))
now = now + 600; fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW'); search(2589, 240)
press(rowBuy(2589)); part('How many'):SetText('10'); press(part('Get price')); said('Wait 5 seconds')
fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589); assert(#calls == 1 and not on('Confirm'))
press(part('Get price')); said('Wait 5 seconds'); now = now + 4; press(part('Get price')); assert(#calls == 1)
now = now + 1; press(part('Get price')); assert(#calls == 2)
-- The game says an old price again: each time the rest starts over, so it does not meet the next question either.
list(2589, 10, 2400); fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589); assert(on('Confirm')); press(part('Cancel'))
press(part('Get price')); assert(#calls == 2); said('Wait 5 seconds'); now = now + 4; fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589)
now = now + 4; press(part('Get price')); assert(#calls == 2 and not on('Confirm')); now = now + 1; press(part('Get price')); assert(#calls == 3)
list(2589, 10, 2400); fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589); press(part('Confirm')); fire('COMMODITY_PURCHASE_FAILED')
press(part('Get price')); assert(count('Start') == 3, 'a purchase rests too'); get(); assert(count('Start') == 4)
-- A visit that left nothing open: only the rest.
list(2589, 10, 2450); fire('COMMODITY_PRICE_UPDATED', 245, 2450); answer(2589); assert(on('Confirm'))
fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW'); search(2589, 240); press(rowBuy(2589)); get(); assert(count('Start') == 5)
""")
done(lua)
# A price that is not what the listings come to is never confirmed, and the panel is free again.
lua = house()
lua.execute("""
press(rowBuy(2589)); part('How many'):SetText('10')
get(); list(2589, 10, 2450); fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589)
assert(not on('Confirm')); tick(10); said('does not match what is listed now'); assert(on('Get price') and cancels == 1 and count('Confirm') == 0)
-- The search's answer can be late too: with one for this item still open, the first to come may be the old one.
quoted(2589, 10, 240, 2400); press(part('Cancel'))
get(); fire('COMMODITY_PRICE_UPDATED', 240, 2400); press(part('Cancel'))
get(); fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589)
assert(not on('Confirm'), 'the listings of the search before'); list(2589, 10, 2450); answer(2589); assert(not on('Confirm'))
fire('COMMODITY_PRICE_UPDATED', 245, 2450); assert(on('Confirm')); press(part('Cancel'))
-- No answer to the search: nothing is shown. The next visit starts over.
get(); fire('COMMODITY_PRICE_UPDATED', 245, 2450); tick(10); said('The listings did not arrive')
fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW'); search(2589, 240); now = now + 20
quoted(2589, 10, 245, 2450); assert(on('Confirm')); press(part('Cancel'))
-- A busy house: the search waits for it.
local n = #searches
get(); ready = false; fire('COMMODITY_PRICE_UPDATED', 245, 2450); assert(#searches == n)
answer(2589); assert(not on('Confirm'), 'listings from before the search'); ready = true; tick(1); assert(#searches == n + 1)
tick(1); assert(#searches == n + 1, 'one search'); answer(2589); assert(on('Confirm')); press(part('Cancel'))
-- The player's own are left out, cheapest first whatever the order; more pages are asked for only when needed.
get(); stock[2589] = { { 250, 8 }, { 200, 30, 25 }, { 100, 4, 4 }, { 260, 50 } }
fire('COMMODITY_PRICE_UPDATED', 225, 2250); answer(2589); assert(on('Confirm') and #more == 0, note()); press(part('Cancel'))
get(); stock[2589] = { { 200, 5 } }; full = false; fire('COMMODITY_PRICE_UPDATED', 225, 2250); answer(2589)
assert(#more == 1 and more[1] == 2589 and not on('Confirm')); stock[2589][2] = { 250, 5 }
fire('COMMODITY_SEARCH_RESULTS_ADDED', 2589); assert(on('Confirm') and #more == 1); press(part('Cancel')); full = true
get(); stock[2589] = { { 200, 12, 5 } }; fire('COMMODITY_PRICE_UPDATED', 200, 2000); answer(2589)
assert(not on('Confirm')); said('not that many listed'); assert(on('Get price'))
-- Listings that cannot be read.
get(); stock[2589] = { { 200, 5 }, { nil, 5 } }; fire('COMMODITY_PRICE_UPDATED', 200, 2000); answer(2589)
assert(not on('Confirm')); tick(10); assert(count('Confirm') == 0 and on('Get price'))
""")
done(lua)
# A price asked for in Blizzard's page, before ours or over it: that one is never cancelled from here, nor taken for ours.
lua = house()
lua.execute("""
function theirs(name, ...) clicking = true; C_AuctionHouse[name](...); clicking = false end
theirs('StartCommoditiesPurchase', 2592, 10); press(rowBuy(2589)); part('How many'):SetText('10')
get(); assert(#calls == 1); said('has not answered an earlier price yet'); fire('COMMODITY_PRICE_UPDATED', 100, 1000)
get(); assert(#calls == 2); list(2589, 10, 2400); fire('COMMODITY_PRICE_UPDATED', 240, 2400); answer(2589)
 assert(on('Confirm') and cancels == 0)
theirs('StartCommoditiesPurchase', 2592, 10); said('Another price'); assert(not on('Confirm'))
fire('COMMODITY_PRICE_UPDATED', 100, 1000); fire('COMMODITY_PRICE_UNAVAILABLE'); assert(not on('Confirm') and cancels == 0)
get(); press(part('Cancel')); assert(cancels == 1); theirs('StartCommoditiesPurchase', 2592, 10)
fire('COMMODITY_PRICE_UPDATED', 240, 2400); local n = count('Start'); get(); assert(count('Start') == n, 'theirs is still open')
fire('COMMODITY_PRICE_UPDATED', 100, 1000); tick(30); assert(cancels == 1)
quoted(2589, 10, 240, 2400); assert(on('Confirm'))
""")
done(lua)

# A confirmation names nothing either. Closing and reopening the house does not end the purchase: a late word counts for
# what was bought, never for what came next.
for word, left in (("SUCCEEDED", 39), ("FAILED", 40)):
    lua = house()
    lua.execute(f"""
quoted(2589, 1, 240, 240); press(part('Confirm')); fire('AUCTION_HOUSE_CLOSED'); now = now + 600; fire('AUCTION_HOUSE_SHOW')
press(rowBuy(2589)); part('How many'):SetText('10'); assert(not on('Get price')); press(part('Get price'), true); assert(#calls == 2)
said('Waiting for the auction house to confirm 1 Linen Cloth')
fire('COMMODITY_PURCHASE_{word}'); assert(want(2589) == {left}, want(2589))
quoted(2589, 10, 240, 2400); press(part('Confirm')); fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(2589) == {left} - 10)
""")
    done(lua)
# One confirmed in Blizzard's page: before ours, its word is not ours and ours waits for it; after ours, nobody can tell
# which was meant, so the list stays as it is.
lua = house()
lua.execute("""
function theirs(name, ...) clicking = true; C_AuctionHouse[name](...); clicking = false end
theirs('ConfirmCommoditiesPurchase', 2592, 3); quoted(2589, 10, 240, 2400)
press(part('Confirm')); assert(#calls == 2, #calls); said('another purchase')
fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(2589) == 40)
press(part('Confirm')); assert(#calls == 3); theirs('ConfirmCommoditiesPurchase', 2592, 3)
fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(2589) == 40 and not on('Get price'), 'one word is still open')
fire('COMMODITY_PURCHASE_FAILED'); assert(want(2589) == 40 and on('Get price')); said('your list was not changed. Check your mail.')
quoted(2589, 10, 240, 2400); press(part('Confirm')); fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(2589) == 30)
""")
done(lua)

# Gear: the item, its version, the buyout and which listing it is are shown; one press buys that one listing.
GEAR = """
function listing(id, buyout, more)
  local l = { itemKey = key(100, 20), auctionID = id, quantity = 1, buyoutAmount = buyout, itemLink = '[Fine Blade of the Bear]' }
  for k, v in pairs(more or {}) do l[k] = v end
  return l
end
function show(...) listings[20] = { ... }; press(part('Show listings')); fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 20)) end
press(rowBuy(100)); now = now + 1
"""
lua = house()
lua.execute(GEAR)
lua.execute("""
assert(not on('Buy') and not part('Get price').shown, 'gear has no price to ask for')
press(part('Show listings')); assert(#searches == 1 and searches[1].key.itemLevel == 20 and searches[1].sorts[1].sortOrder == 4 and #calls == 0)
press(part('Show listings')); assert(#searches == 1, 'one search at a time')
listings[20] = { listing(8, 45000), listing(7, 40000), listing(9, 60000) }
fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 30)); assert(not on('Buy'), 'another version says nothing')
fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 20))
assert(lines():find('[Fine Blade of the Bear]|Item level 20', 1, true) and lines():find('listing 1 of 3', 1, true)
  and lines():find('Buyout: ' .. Everloot.Shopping.Money(40000), 1, true), lines())
press(part('Next')); assert(lines():find('Buyout: ' .. Everloot.Shopping.Money(45000), 1, true)); press(part('Previous'))
press(part('Buy'))
assert(#calls == 1 and calls[1].name == 'Bid' and calls[1][1] == 7 and calls[1][2] == 40000 and calls[1].last == 'overMax', tostring(calls[1].last))
press(part('Buy'), true); press(part('Next'), true); press(part('Show listings'), true)
assert(#calls == 1 and #searches == 1 and want(100) == 2, 'waiting')
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 8); fire('COMMODITY_PURCHASE_SUCCEEDED'); assert(want(100) == 2, 'another purchase is not ours')
pay(40000); fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 7)
assert(want(100) == 1); said('Bought 1 Fine Blade'); assert(not on('Buy'), 'the next listing needs its own choice')
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 7); assert(want(100) == 1, 'counted once')
assert(#spend() == 1 and spend()[1].copper == 40000 and spend()[1].itemName ~= nil)
""")
done(lua)

lua = house()
lua.execute(GEAR)
lua.execute("""
local _, item = want(100)
show(listing(7, 50000)); item.max = 49999; press(part('Buy')); assert(#calls == 0, 'checked at the click'); said('over your most to pay')
item.max = nil; press(part('Buy')); assert(#calls == 0); said('Set the most you would pay each first')
item.max = 50000
show(listing(7, 40000, { containsOwnerItem = true })); press(part('Buy')); said('your own listing')
show(listing(7, 40000, { containsAccountItem = true })); press(part('Buy')); said('your own listing')
show({ itemKey = key(100, 20), auctionID = 7, quantity = 1, bidAmount = 100 }); assert(lines():find('Bid only', 1, true)); press(part('Buy')); said('takes bids only')
show(listing(7, 40000)); money = 39999; press(part('Buy')); said('You do not have enough gold'); money = 1000000
ready = false; press(part('Buy')); said('busy'); ready = true
-- Each, not the stack, is held to the most to pay.
show(listing(7, 100001, { quantity = 2 })); press(part('Buy')); said('over your most to pay')
-- Gone or changed behind the panel, with and without the event: never another listing in its place.
show(listing(7, 40000), listing(8, 41000)); listings[20] = { listing(8, 41000) }; press(part('Buy')); said('changed or is gone')
show(listing(7, 40000), listing(8, 41000)); listings[20][1].buyoutAmount = 39000; press(part('Buy')); said('changed or is gone')
show(listing(7, 40000), listing(8, 41000)); listings[20] = { listing(8, 41000) }; fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 20))
assert(not on('Buy')); said('changed or is gone')
show(); said('Nothing of this version is listed'); assert(not on('Buy'))
assert(#calls == 0)
fakes(part('Buy')); assert(#calls == 0)
show(listing(7, 40000)); fakes(part('Buy')); assert(#calls == 0 and on('Buy'), 'a press made in code buys nothing')
-- Someone else first: an error that names this listing ends it in plain words, nothing counted. One about another
-- listing says nothing, and one that names none is shown while the purchase waits. A word after an error counts, once.
press(part('Buy')); fire('AUCTION_HOUSE_SHOW_ERROR', 4, 8); said('Waiting'); assert(not note():find('available', 1, true))
fire('AUCTION_HOUSE_SHOW_ERROR', 4); said('It is no longer available. Waiting for the auction house'); assert(not on('Buy'))
press(part('Buy'), true); assert(#calls == 1, 'one purchase at a time')
fire('AUCTION_HOUSE_SHOW_ERROR', 4, 7); said('It is no longer available. Nothing was bought.')
assert(#calls == 1 and want(100) == 2)
for code, words in pairs({ [0] = 'enough gold', [3] = 'your own listing', [7] = 'busy', [99] = 'reported an error' }) do
  show(listing(20 + code, 40000)); press(part('Buy')); fire('AUCTION_HOUSE_SHOW_ERROR', code, 20 + code); said(words); said('Nothing was bought.')
end
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 7); assert(want(100) == 1)
-- Never answered: after a new visit another can be bought. This one cannot, whatever error comes that does not name it,
-- until the game says what became of it, and the late word still finds its own purchase, once.
function visit()
  fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW'); search(100, 30000, 3, 20); now = now + 20; press(rowBuy(100))
end
Everloot.Shopping.Set(100, 6, 50000); show(listing(30, 40000)); press(part('Buy')); tick(11); said('Close and reopen the auction house')
visit(); show(listing(30, 40000), listing(31, 41000)); local n = #calls
assert(not on('Buy')); said('You already pressed Buy on this listing'); press(part('Buy'), true); assert(#calls == n, 'bought twice')
fire('AUCTION_HOUSE_SHOW_ERROR', 4); fire('AUCTION_HOUSE_SHOW_ERROR', 4, 31); visit(); show(listing(30, 40000), listing(31, 41000))
assert(not on('Buy')); press(part('Buy'), true); assert(#calls == n, 'an error that names no listing settles nothing')
press(part('Next')); assert(on('Buy')); press(part('Buy')); assert(#calls == n + 1 and calls[#calls][1] == 31)
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 30); assert(want(100) == 5 and not on('Buy')); said('Waiting')
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 30); assert(want(100) == 5)
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 31); assert(want(100) == 4)
-- An error that names it, also after a new visit and while another is being bought, lets it be bought again.
show(listing(32, 40000)); press(part('Buy')); visit(); show(listing(32, 40000), listing(33, 41000)); press(part('Next')); press(part('Buy'))
fire('AUCTION_HOUSE_SHOW_ERROR', 7, 32); said('Waiting'); fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 33); assert(want(100) == 3)
show(listing(32, 40000)); assert(on('Buy')); n = #calls
refuse = true; press(part('Buy')); said('did not accept'); refuse = false; assert(on('Buy'))
press(part('Buy')); assert(#calls == n + 1 and calls[#calls][1] == 32)
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 32); fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 32); assert(want(100) == 2, 'counted once')
show(listing(34, 40000)); press(part('Buy')); visit(); show(listing(34, 40000)); fire('AUCTION_HOUSE_SHOW_ERROR', 4, 34)
said('It is no longer available. Nothing was bought.'); assert(on('Buy'))
refuse = true; press(part('Buy')); refuse = false; fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 34); assert(want(100) == 1)
-- The error comes while another item's panel is open: the purchase is over there too, and that item can be bought.
Everloot.Shopping.Set(100, 2, 50000)
show(listing(35, 40000)); press(part('Buy')); press(rowBuy(2589)); assert(not on('Get price')); said('Waiting')
fire('AUCTION_HOUSE_SHOW_ERROR', 4, 35); said('It is no longer available. Nothing was bought.'); assert(on('Get price')); press(rowBuy(100))
show(listing(9, 40000)); refuse = true; press(part('Buy')); said('did not accept'); refuse = false
show(listing(9, 40000)); fire('AUCTION_HOUSE_CLOSED'); n = #calls; press(part('Buy')); assert(#calls == n and not part().shown)
""")
done(lua)

print("Lua 5.1 Shopping buying: off it changes nothing; on, one click per purchase call with the most-to-pay check last before it, "
      "prices that end, plain failures, one count per confirmed purchase, one ledger row")
