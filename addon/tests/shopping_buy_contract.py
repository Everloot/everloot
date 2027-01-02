"""Run with: python addon/tests/shopping_buy_contract.py (needs lupa)

Buying gear from the Shopping page (modules/shopping_buy.lua, issue #2142) against a stand-in auction house: one listing
per press, at its buyout. Materials are not bought here. The purchase call must come from the player's own click, begun on
the button with the mouse button held down, with the most-to-pay check the last thing done before it. With
E.SHOPPING_BUY off (as on main) the page, the saved data and the house calls are the ones the addon has without the file.
"""
import re
from pathlib import Path
from lupa.lua51 import LuaRuntime
from window_world import WORLD

root = Path(__file__).parents[1]
MODULE = "modules/shopping_buy.lua"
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

# One call, through pcall, and nothing that could stand in for a click: no timer, slash command, key binding or named
# button. gold_contract.py and market_contract.py keep every other file to none.
assert len(re.findall(r"pcall\(C_AuctionHouse\.PlaceBid, ", source)) == 1 and len(re.findall(r"\bPlaceBid\b", source)) == 1
# Every call the file may make to the house: that one, and questions that buy nothing. None for materials.
assert set(re.findall(r"C_AuctionHouse\.(\w+)", source)) == {
    "PlaceBid", "IsThrottledMessageSystemReady", "MakeItemKey", "GetItemKeyInfo", "GetBrowseResults", "SendSearchQuery",
    "GetNumItemSearchResults", "GetItemSearchResultInfo"}
assert "Commodit" not in source.replace("isCommodity", "") and "COMMODITY" not in source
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
NAMES = { [2589] = 'Linen Cloth', [2592] = 'Wool Cloth', [100] = 'Fine Blade', [101] = 'Fine Shield' }
C_Item = { GetItemNameByID = function(id) return NAMES[id] end }
GetItemInfo = function(item) return NAMES[item] end
GameTooltip = CreateFrame('GameTooltip')
Enum.AuctionHouseSortOrder = { Price = 0, Buyout = 4 }
money = 1000000

-- The house. The purchase calls keep what they were given and whether a click of the player was running.
calls, searches, clicking, blocked, refuse = {}, {}, false, {}, false
ready, browse, listings, commodity = true, {}, {}, { [2589] = true, [2592] = true, [100] = false, [101] = false }
equipment = { [2589] = false, [2592] = false, [100] = true, [101] = true }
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
  SendSearchQuery = function(k, sorts, own) searches[#searches + 1] = { key = k, sorts = sorts, own = own } end,
  MakeItemKey = function(id) return key(id) end,
  GetItemKeyInfo = function(k) return { itemName = NAMES[k.itemID], isCommodity = commodity[k.itemID], isEquipment = equipment[k.itemID] } end,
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
  local card = find('Show listings').parent
  if not name then return card end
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
function spend()
  local out = {}
  for _, e in ipairs(EverlootDB.ledger and EverlootDB.ledger.events or {}) do if e.category == 'auction_spend' then out[#out + 1] = e end end
  return out
end
function pay(copper) money = money - copper; fire('PLAYER_MONEY') end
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
Everloot.Shopping.Set(101, 1, 50000)
""")
    return lua


def house():
    lua = world()
    lua.execute("""
openPage()
search(2589, 240); now = now + 20; search(2592, 100); now = now + 20; search(100, 30000, 3, 20); now = now + 20; search(101, 30000, 3, 20)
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
if find('Show listings') or Everloot.ShoppingBuy then error('the switch is off') end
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
assert(#calls == 0 and #searches == 0)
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
press(rowBuy(100))
assert(part().shown)
for _, f in ipairs(created) do if f.kind == 'Button' and f.parent == part() then fakes(f) end end
press(rowBuy(100))
for _, name in ipairs({ 'COMMODITY_PRICE_UPDATED', 'COMMODITY_PURCHASE_SUCCEEDED', 'COMMODITY_PURCHASE_FAILED', 'COMMODITY_PRICE_UNAVAILABLE',
  'AUCTION_HOUSE_PURCHASE_COMPLETED', 'AUCTION_HOUSE_SHOW_ERROR', 'AUCTION_HOUSE_BROWSE_RESULTS_UPDATED' }) do fire(name, 1, 1) end
tick(30)
assert(#calls == 0, 'nothing but a click buys')
assert(want(100) == 2 and want(2589) == 40, 'an answer nobody asked for changes nothing')
""")
# The row itself still opens the item, as before.
lua.execute("""
local row; for _, r in ipairs(shop.results) do if (rawget(r, 'item') or {}).itemId == 2589 then row = r end end
press(row)
assert(#calls == 0 and Everloot.Shopping.message == 'Searching for Linen Cloth...' and Everloot.Shopping.Waiting(), tostring(Everloot.Shopping.message))
""")
done(lua)

# Materials: no Buy on their rows, and a press that still arrives opens nothing, asks nothing and buys nothing. An item the
# game has not loaded keeps its button and says so, until the game says which it is.
lua = house()
lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
assert(not rowBuy(2589).shown and not rowBuy(2592).shown and rowBuy(100).shown and rowBuy(101).shown)
press(rowBuy(100)); press(rowBuy(2589)); assert(not part().shown and #calls == 0 and #searches == 0)
assert(S.message:find('Only gear is bought here', 1, true), S.message)
""")
done(lua)
# Rows are reused too: the button follows the item its row shows now.
lua = world()
lua.execute("""
local T, S = Everloot.AuctionTab, Everloot.Shopping
local known = equipment
equipment = {}; openPage(); search(2589, 240); now = now + 20; search(100, 30000, 3, 20); T.RefreshShop()
for _, id in ipairs({ 2589, 100 }) do
  assert(not rowBuy(id).shown); press(rowBuy(id)); assert(not part().shown and S.message:find('has not loaded that item yet', 1, true), S.message)
end
equipment = known; fire('ITEM_KEY_ITEM_INFO_RECEIVED', 100); assert(not rowBuy(2589).shown and rowBuy(100).shown)
press(rowBuy(100)); assert(part().shown); press(part('Close'))
now = now + 20; press(rowBuy(101)); assert(not part().shown and S.message:find('Search this item first', 1, true), S.message)
S.Remove(2589); T.RefreshShop(); assert(rowBuy(100).shown and not rowBuy(2592).shown and rowBuy(101).shown)
assert(#calls == 0 and #searches == 0)
""")
done(lua)

# Buy needs both answers: equipment, and not a material. An item that is neither (a recipe, a bag) is not bought here, and
# one with a missing, odd or unreadable answer waits. Pressing whatever is there never reaches a purchase.
VALUES = {"true": True, "false": False, "nil": None, "SECRET": None, "1": None}
for equipment in VALUES:
    for commodity in VALUES:
        lua = world()
        lua.execute(f"""
local readable = Everloot.Readable
SECRET = {{}}; Everloot.Readable = function(v) if v == SECRET then return nil end return readable(v) end
equipment[100], commodity[100] = {equipment}, {commodity}
openPage(); search(100, 30000, 3, 20); Everloot.AuctionTab.RefreshShop(); press(rowBuy(100))
listings[20] = {{ {{ itemKey = key(100, 20), auctionID = 7, quantity = 1, buyoutAmount = 40000 }} }}
press(part('Show listings'), true); fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 20)); press(part('Buy'), true)
""")
        both = VALUES[equipment] is not None and VALUES[commodity] is not None
        buys = equipment == "true" and commodity == "false"
        assert bool(lua.eval("rowBuy(100).shown")) == buys, (equipment, commodity)
        assert lua.eval("#calls") == (1 if buys else 0), (equipment, commodity)
        if not buys:
            want = "Only gear is bought here" if both else "has not loaded that item yet"
            assert want in lua.eval("Everloot.Shopping.message"), (equipment, commodity)
        done(lua)

# The panel is open on real gear and the game's answer changes before the click: the purchase asks again, and buys nothing
# until the answer is gear once more. The row loses its button too.
for equipment, commodity, want in (("false", "false", "Only gear"), ("true", "true", "Only gear"), ("nil", "false", "not loaded"),
                                   ("true", "nil", "not loaded"), ("1", "false", "not loaded")):
    lua = house()
    lua.execute(f"""
press(rowBuy(100)); listings[20] = {{ {{ itemKey = key(100, 20), auctionID = 7, quantity = 1, buyoutAmount = 40000 }} }}
press(part('Show listings')); fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 20)); assert(on('Buy'))
equipment[100], commodity[100] = {equipment}, {commodity}
press(part('Buy'), true); assert(#calls == 0, 'bought what is no longer gear'); said('{want}')
Everloot.AuctionTab.RefreshShop(); assert(not rowBuy(100).shown)
equipment[100], commodity[100] = true, false
press(part('Buy')); assert(#calls == 1 and calls[1][1] == 7 and calls[1].last == 'overMax')
""")
    done(lua)

# An answer the game keeps from addons still looks like true or false: it counts as no answer.
for hidden in ("true", "false"):
    lua = world()
    lua.execute(f"""
local readable = Everloot.Readable
Everloot.Readable = function(v) if v == {hidden} then return nil end return readable(v) end
openPage()
Everloot.AuctionTab.RefreshShop(); press(rowBuy(100)); assert(not rowBuy(100).shown and not part().shown and #calls == 0)
assert(Everloot.Shopping.message:find('has not loaded that item yet', 1, true), Everloot.Shopping.message)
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

# A listing on the panel can no longer be bought once the item, the version or the list changed, or the panel, the page or
# the house closed; opening the panel again starts without one.
ENDS = {
    "removed": "Everloot.Shopping.Remove(100); tick()",
    "another list": "Everloot.Shopping.Create('Other'); tick()",
    "another list, at the click": "Everloot.Shopping.Create('Other')",
    "another list that wants it too": "Everloot.Shopping.Create('Other'); Everloot.Shopping.Set(100, 1, 50000)",
    "another item": "press(rowBuy(101))",
    "another version": "browse = { { itemKey = key(100, 30), minPrice = 1, totalQuantity = 1 } }; "
                       "fire('AUCTION_HOUSE_BROWSE_RESULTS_ADDED'); press(part('Version 1 of 2'))",
    "the panel closed": "press(part('Close'))",
    "the page left": "Everloot.AuctionTab.SetMode('prices')",
    "the tab hidden": "Everloot.AuctionTab.panel:Hide()",
    "the house closed": "fire('AUCTION_HOUSE_CLOSED')",
}
for what, step in ENDS.items():
    lua = house()
    lua.execute(GEAR)
    lua.execute(f"""
show(listing(7, 40000)); assert(on('Buy')); local buy = part('Buy')
{step}
press(buy, true); assert(#calls == 0, [[{what}: bought a listing no longer shown]])
""")
    done(lua)

lua = house()
lua.execute(GEAR)
lua.execute("""
assert(not on('Buy'), 'nothing shown yet')
press(part('Show listings')); assert(#searches == 1 and searches[1].key.itemLevel == 20 and searches[1].sorts[1].sortOrder == 4 and #calls == 0)
press(part('Show listings'), true); assert(#searches == 1, 'one search at a time')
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
-- At exactly the most to pay it is bought, and an item wanted no more leaves the list and closes the panel.
show(listing(8, 50000)); press(part('Buy')); assert(#calls == 2 and calls[2][1] == 8 and calls[2][2] == 50000)
fire('AUCTION_HOUSE_PURCHASE_COMPLETED', 8); assert(want(100) == nil and not on('Buy')); tick(); assert(not part().shown)
assert(Everloot.Shopping.message:find('You have all you wanted', 1, true), Everloot.Shopping.message)
""")
done(lua)

# A new search, another version and a reopened panel each start with no listing on show.
lua = house()
lua.execute(GEAR)
lua.execute("""
show(listing(7, 40000)); press(part('Show listings')); assert(lines() == '||' and not on('Buy'), lines())
fire('ITEM_SEARCH_RESULTS_UPDATED', key(100, 20)); assert(on('Buy'))
browse = { { itemKey = key(100, 30), minPrice = 1, totalQuantity = 1 } }; fire('AUCTION_HOUSE_BROWSE_RESULTS_ADDED')
press(part('Version 1 of 2')); assert(lines() == '||' and not on('Buy'), lines()); press(part('Version 2 of 2'))
show(listing(7, 40000)); press(part('Close')); press(rowBuy(100)); assert(lines() == '||' and not on('Buy'), lines())
assert(#calls == 0)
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
now = now + 20; search(101, 30000, 3, 20); now = now + 20
show(listing(35, 40000)); press(part('Buy')); press(rowBuy(101)); assert(part().shown); assert(not on('Show listings')); said('Waiting')
fire('AUCTION_HOUSE_SHOW_ERROR', 4, 35); said('It is no longer available. Nothing was bought.'); assert(on('Show listings')); press(rowBuy(100))
show(listing(9, 40000)); refuse = true; press(part('Buy')); said('did not accept'); refuse = false
show(listing(9, 40000)); fire('AUCTION_HOUSE_CLOSED'); n = #calls; press(part('Buy')); assert(#calls == n and not part().shown)
""")
done(lua)

print("Lua 5.1 Shopping buying: off it changes nothing; on, gear only, one click per listing with the most-to-pay check last before it, "
      "plain failures, one count per confirmed purchase, one ledger row")
