"""While the shared price file is still being checked (prices.lua, one slice of the checksum a frame), no page gives an
estimate or a recommendation that rests on a price, says that it is checking, and draws again by itself when that ends:
passed, failed, or with no file at all. Every item, recipe, crate and price here is invented for the test, and the real
price rule (D.Price) answers, not a stand-in.
"""
from window_world import fresh, root

MODULES = ("modules/auction_seen.lua", "modules/crafting_plan.lua", "modules/inventory.lua", "modules/disenchant_data.lua",
           "modules/disenchant.lua", "modules/sellcheck.lua", "modules/disenchant_review.lua")

API = r"""
now = 1794873600 + 3600   -- 2026-11-17, one hour into the day
date = function(format, t) return os.date(format, t or now) end
GetLocale = function() return 'enUS' end
UnitGUID = function() return 'Player-1-0000EV1D' end
bags = {}      -- { id, count, bound }
C_Container = {
  GetContainerNumSlots = function(id) return id == 0 and 30 or 0 end,
  GetContainerItemInfo = function(id, slot)
    local b = bags[slot]
    return b and { itemID = b[1], stackCount = b[2], isBound = b[3] or false, quality = 2 } or nil
  end,
  UseContainerItem = function() error('nothing here sells by itself') end,
}
names, spells, texts, vendor, gear = {}, {}, {}, {}, {}
local function info(key)
  local id = type(key) == 'number' and key
  if not id then for i, name in pairs(names) do if name == key then id = i end end end
  if not id then return nil end
  return names[id] or ('Item ' .. id), 'item:' .. id, 2, 10, 1, '', '', 20, '', 1, vendor[id] or 0, gear[id] and 4 or 7
end
GetItemInfo = info
C_Item = {
  GetItemInfo = info, GetItemNameByID = function(id) return names[id] end,
  GetItemInfoInstant = function(id) return id, '', '', '', 1, gear[id] and 4 or 7 end,
  GetItemSpell = function(id) if spells[id] then return 'Stock Crate', spells[id] end end,
  IsItemDataCachedByID = function() return true end, RequestLoadItemDataByID = function() end,
  GetItemID = function(location) return location.id end,
}
C_Spell = { GetSpellDescription = function(id) return texts[id] end, RequestLoadSpellData = function() end }
hooksecurefunc = function(target, method, f)
  local original = target[method]
  target[method] = function(...) local r = original(...); f(...); return r end
end
"""

WORLD = r"""
E, D, S, K = Everloot, Everloot.Disenchant, Everloot.Shuffles, Everloot.Crates
KEY = E.CharacterKey()
E.MarketHouse = function() return 'Alliance' end
E.CurrentAuctionMarket = function() return 'Forever' end
E.SellCheck.Cut = function() return .05 end
function eq(a, b, what) if a ~= b then error((what or '') .. ': expected ' .. tostring(b) .. ', got ' .. tostring(a), 2) end end
function has(text, part) if not tostring(text):find(part, 1, true) then error('expected "' .. part .. '" in: ' .. tostring(text), 2) end end
function lacks(text, part) if tostring(text):find(part, 1, true) then error('did not expect "' .. part .. '" in: ' .. tostring(text), 2) end end

-- The player's own scan of the Alliance house, 25 hours old: from the day before the shared prices.
function scan(prices, hours)
  local items = {}
  for id, price in pairs(prices) do items[#items + 1] = { id, 5, 100, price, price } end
  EverlootDB.records = EverlootDB.records or {}
  EverlootDB.records.auction_snapshot = { { scanId = 's1', house = 'Alliance', items = items } }
  EverlootDB.houseScans = { Forever = { Alliance = { scanId = 's1', at = now - (hours or 25) * 3600 } } }
  E.ownScanCache = nil
end
-- The shared file: rows for the test, then enough other items for more than two slices of the check.
function shared(prices, damaged, day)
  local rows = {}
  for id, price in pairs(prices) do rows[#rows + 1] = string.format('%d,%d,%d,%d,100,%s,4', id, price, price, price, day or '2026-11-17') end
  for id = 500000, 501500 do rows[#rows + 1] = id .. ',7,7,7,100,2026-11-17,4' end
  local data = table.concat(rows, ';')
  assert(#data > 40000, 'more than two slices')
  EverlootPricesDB = { realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data) + (damaged and 1 or 0), dataAsOf = '2026-11-17' } } }
  timers = {}
  E:ResetPrices()
end
function checking() return E:PriceFile('Forever', 'Alliance').status == 'verifying' end
function tick(frame) frame.scripts.OnUpdate(frame, 1.1) end
function recipe(id, reagents, item, count)
  local list = {}
  for i = 1, #reagents, 2 do list[#list + 1] = { itemId = reagents[i], count = reagents[i + 1] } end
  EverlootDB.craftingKnown = EverlootDB.craftingKnown or {}
  EverlootDB.craftingKnown[KEY] = EverlootDB.craftingKnown[KEY] or { [197] = { updatedAt = 1, recipes = {} } }
  EverlootDB.craftingKnown[KEY][197].recipes[id] = { recipeId = id, learned = true, name = 'Recipe ' .. id, itemId = item,
    minimum = count or 1, maximum = count or 1, reagents = list }
end
E.Crafting.PlanOptions = function()
  local open = {}
  for id in pairs(EverlootDB.craftingKnown[KEY][197].recipes) do open[id] = true end
  return { noCooldown = open, limited = {}, capacityDetail = '', readCooldown = function() return nil, 'no current read' end }
end
function crate(id, text)
  names[id], spells[id], texts[id * 10] = 'Waylaid Crate: Test', id * 10, 'Fill the crate with any bundle from the following list:|cnIQ1:\r\n' .. text
  bags[#bags + 1] = { id, 1 }
end
-- One disenchant material from a made-up yield row.
function yields()
  D.Yields = function() return { { id = 200, hit = 10, n = 10, mean = 2, min = 1, max = 3 } }, { status = 'ready' } end
end
"""

failures = []


def case(name: str, body: str):
    lua = fresh(api=API, extra=MODULES)
    for file in ("shuffles.lua", "shuffles_window.lua", "crates.lua", "crates_window.lua"):
        lua.execute((root / "modules" / file).read_text(encoding="utf-8"))
    lua.execute(WORLD)
    try:
        lua.execute(body)
    except Exception as error:  # every case is reported, not only the first
        failures.append(f"{name}: {str(error).splitlines()[0]}")


case("price rule", r"""
scan({ [1] = 1000 }); shared({ [1] = 100 })
eq(D.Price('Forever', 1), nil, 'an older own price is no answer while the newer one is on its way')
assert(checking() and #timers > 0, 'the check really runs over several frames')
drain()
eq(D.Price('Forever', 1), 100, 'then the newer shared price')
scan({ [1] = 1000 }, 0); eq(D.Price('Forever', 1), 1000, 'an own scan of the same day stays the answer')
shared({ [1] = 100 }); eq(D.Price('Forever', 1), nil, 'even a newer own scan waits: nothing says yet that it is newer')
drain(); eq(D.Price('Forever', 1), 1000)
shared({ [1] = 100 }, true); D.Price('Forever', 1); drain()
eq(checking(), false, 'a damaged file ends the check'); eq(D.Price('Forever', 1), 1000, 'and the own scan answers')
EverlootPricesDB = nil; E:ResetPrices()
eq(D.Price('Forever', 1), 1000, 'no file: nothing to wait for')
""")

case("waylaid crate", r"""
names[1], names[2] = 'Test Root', 'Test Leaf'
bags = { { 1, 5 } }
crate(100, '- 20 Test Root\n- 10 Test Leaf|r')
scan({ [1] = 1000, [2] = 500 }); shared({ [1] = 100, [2] = 500 })
local c = K.Read().crates[1]
local root = c.bundles[1]
eq(root.full, nil, 'no total from the older scan'); eq(root.finish, nil); eq(root.why, 'Price data is still being checked')
eq(c.cheapest, nil, 'no bundle is the cheapest yet'); eq(c.finish, nil)
E.CratesView.Open(); local f = EverlootCrates
local function shown() local t = {}; for _, r in ipairs(created) do local s = rawget(r, 'text'); if type(s) == 'string' and r.shown ~= false then t[#t + 1] = s end end; return table.concat(t, '\n') end
has(shown(), 'still being checked')
drain(); tick(f)
lacks(shown(), 'still being checked')
c = K.Read().crates[1]
eq(c.bundles[1].full, 2000); eq(c.bundles[1].finish, 1500)
eq(c.cheapest, c.bundles[1], 'the roots, not the 5,000 copper alternative'); eq(c.finish, c.bundles[1])
shared({ [1] = 100, [2] = 500 }, true)
eq(K.Read().crates[1].cheapest, nil); drain()
c = K.Read().crates[1]
eq(c.checking, nil, 'a failed check is not stuck'); eq(c.bundles[1].full, 20000); eq(c.cheapest, c.bundles[2])
""")

case("shuffles", r"""
bags = { { 1, 10 } }
scan({ [1] = 1000, [2] = 250 }); shared({ [1] = 100, [2] = 250 })
recipe(11, { 1, 1 }, 2)
local w = S.Walk(1)
eq(w.now, nil, 'no value for selling now'); eq(w.best, nil); eq(w.unsettled, 'Price data is still being checked')
for _, step in ipairs(w.steps) do eq(step.gain, nil, 'no gain or loss either') end
E.ShufflesView.Open(); local f = EverlootShuffles
f.rows[1].scripts.OnClick(f.rows[1])
has(f.head.text, 'still being checked'); has(f.head.text, 'Sell now: unknown'); has(f.head.text, 'Best stop: unknown')
drain(); tick(f)
lacks(f.head.text, 'still being checked')
w = S.Walk(1)
eq(w.now.net, 950); eq(w.steps[1].sale.net, 2375); eq(w.steps[1].gain, 1425); eq(w.best, w.steps[1])
shared({ [1] = 100, [2] = 250 }, true); S.Walk(1); drain()
w = S.Walk(1)
eq(w.unsettled, nil, 'a failed check is not stuck'); eq(w.now.net, 9500); eq(w.steps[1].gain, 2375 - 9500); eq(w.best, nil)
EverlootPricesDB = nil; E:ResetPrices(); eq(S.Walk(1).now.net, 9500, 'no file at all')
""")

case("shuffles, only the sale of the held item is unknown", r"""
-- The product has a vendor price that needs no check, so the step alone would look settled.
bags = { { 1, 10 } }; vendor[1] = 1
scan({ [1] = 1000, [2] = 250 }); shared({ [1] = 100, [2] = 250 })
recipe(11, { 1, 1 }, 2)
local w = S.Walk(1)
eq(w.best, nil); eq(w.unsettled, 'Price data is still being checked')
""")

case("disenchant estimate and its tooltip", r"""
gear[100], vendor[100] = 4, 20
yields()
scan({ [100] = 5000, [200] = 2000 }); shared({ [100] = 100, [200] = 1000 })
local function headline() return D.Lines('Forever', 100, true, false)[1].text end
local quote = D.Compare('Forever', 100, (D.Yields()), D.Item(100), false)
eq(quote.net, nil); eq(quote.sale, nil, 'the vendor price is not the answer yet'); eq(quote.gain, nil); eq(quote.checking, true)
quote = D.Compare('Forever', 100, (D.Yields()), D.Item(100), true)
eq(quote.sale, 20, 'a bound copy can only go to the vendor'); eq(quote.gain, nil)
has(headline(), 'prices still being checked')
local drew, tip = 0, { lines = {}, shown = true, name = 'GameTooltip' }
tip.AddLine = function(self, text) self.lines[#self.lines + 1] = tostring(text) end
tip.AddDoubleLine = function(self, a, b) self.lines[#self.lines + 1] = tostring(a) .. ' ' .. tostring(b) end
tip.IsShown = function(self) return self.shown end
tip.ClearLines = function(self) self.lines = {} end
tip.Show = function() end
tip.GetOwner = function() return { GetScript = function() return function() drew = drew + 1 end end } end
for _, f in ipairs(tooltipCalls) do f(tip, { id = 100 }) end
has(table.concat(tip.lines, '\n'), 'still being checked')
drain()
eq(drew, 1, 'the open tooltip is built again once, by itself')
lacks(headline(), 'being checked')
quote = D.Compare('Forever', 100, (D.Yields()), D.Item(100), false)
eq(quote.net, 1900); eq(quote.sale, 95); eq(quote.gain, 1805)
shared({ [100] = 100, [200] = 1000 }, true); headline(); drain()
lacks(headline(), 'being checked')
eq(D.Compare('Forever', 100, (D.Yields()), D.Item(100), false).sale, 4750, 'a failed check: the own scan answers')
-- A tooltip that has closed, or shows another item by then, is left alone.
shared({ [100] = 100, [200] = 1000 })
for _, f in ipairs(tooltipCalls) do f(tip, { id = 100 }) end
tip.shown = false; drain(); eq(drew, 1)
""")

case("disenchant review", r"""
gear[100], vendor[100] = 4, 20
yields(); D.Skill = function() return 300 end
bags = { { 100, 1, false } }
scan({ [100] = 5000, [200] = 2000 }); shared({ [100] = 100, [200] = 1000 })
E.DisenchantReview.Open()
local function shown() local t = {}; for _, r in ipairs(created) do local s = rawget(r, 'text'); if type(s) == 'string' then t[#t + 1] = s end end; return table.concat(t, '\n') end
has(shown(), 'Checking prices')
drain()
for _, f in ipairs(created) do if f.scripts and f.scripts.OnUpdate and f.shown then pcall(f.scripts.OnUpdate, f, 1.1) end end
lacks(shown(), 'Checking prices')
""")

case("merchant button and vendor page", r"""
vendor[300] = 50
bags = { { 300, 4, false } }
MerchantFrame = CreateFrame('Frame', 'MerchantFrame'); MerchantFrame.shown = true
local C = E.SellCheck
fire('MERCHANT_SHOW')
local button = C.merchantButton
assert(button, 'the merchant button is there')
-- The older scan says a vendor pays more; the newer shared price says the house does.
scan({ [300] = 10 }); shared({ [300] = 1000 })
C.RefreshMerchant()
eq(button:IsShown(), false, 'nothing to sell on an older price')
local found = C.BagCandidates()
eq(#found.rows, 0); eq(found.checking, true); eq(found.unpriced, 0, 'not counted as without a price')
drain(); eq(button:IsShown(), false); eq(C.BagCandidates().checking, nil)
-- And the other way round the button comes by itself.
scan({ [300] = 1000 }); shared({ [300] = 10 })
C.RefreshMerchant(); eq(button:IsShown(), false)
drain(); eq(button:IsShown(), true, 'the button looks again when the check ends')
-- A failed check ends the wait as well.
scan({ [300] = 10 }); shared({ [300] = 1000 }, true)
C.RefreshMerchant(); eq(button:IsShown(), false); drain(); eq(button:IsShown(), true)
""")

case("sell check", r"""
local function sellFrame()
  local f = CreateFrame('Frame')
  f.PostButton = CreateFrame('Button')
  f.Deposit = { GetAmount = function() return 0 end }
  f.GetItem = function(self) return rawget(self, 'item') end
  f.GetQuantity = function() return 1 end
  f.GetTotalPrice = function(self) return rawget(self, 'unit') or 0 end
  f.UpdatePostState = function() end
  f.PostItem = function() error('it never posts') end
  f.PriceInput = { GetAmount = function() return rawget(f, 'unit') or 0 end, SetAmount = function(_, v) f.unit = v end }
  f.GetDefaultPrice = function() return 100 end
  f.GetSearchResultPrice = function() return nil end
  f.UpdatePriceSelection = function() end
  return f
end
AuctionHouseFrame = { ItemSellFrame = sellFrame(), CommoditiesSellFrame = sellFrame() }
local C, goods = E.SellCheck, AuctionHouseFrame.CommoditiesSellFrame
assert(C.Attach()); local note = C.notes[goods]
vendor[300] = 50
-- The older scan says this price will not sell; the newer shared price has no such doubt.
scan({ [300] = 40 }); shared({ [300] = 1000 })
goods.item, goods.unit = { id = 300 }, 500
goods:UpdatePostState()
assert(note:IsShown()); has(note.text, "prices are still being checked"); lacks(note.text, 'may not sell'); lacks(note.text, 'your scan')
drain()
lacks(note:IsShown() and note.text or '', 'being checked')
eq(goods.unit, 500, "the player's own price stays")
shared({ [300] = 1000 }, true)
goods:UpdatePostState(); drain()
lacks(note:IsShown() and note.text or '', 'being checked'); has(note.text, 'your scan')
""")

case("merchant estimate in the tooltip", r"""
vendor[300] = 50
MerchantFrame = CreateFrame('Frame', 'MerchantFrame'); MerchantFrame.shown = true
scan({ [300] = 4000 }); shared({ [300] = 1000 })
local function text() local t = {}; for _, l in ipairs(tooltipFor(300)) do t[#t + 1] = tostring(l.text) end; return table.concat(t, '\n') end
has(text(), 'still being checked'); lacks(text(), '38')
drain(); has(text(), '9s 50c'); lacks(text(), 'still being checked')
shared({ [300] = 1000 }, true); text(); drain(); lacks(text(), 'still being checked')
""")

assert not failures, "\n" + "\n".join(failures)
print("PASS shared prices still being checked: no estimate or recommendation, and every page catches up by itself")
