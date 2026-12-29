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
if not REAL_MARKET then
  E.MarketHouse = function() return 'Alliance' end
  E.CurrentAuctionMarket = function() return 'Forever' end
end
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
function dump(v)
  if type(v) == 'string' then return string.format('%q', v) end
  if type(v) ~= 'table' then return tostring(v) end
  local t = {}
  for k, x in pairs(v) do t[#t + 1] = '[' .. dump(k) .. ']=' .. dump(x) end
  return '{' .. table.concat(t, ',') .. '}'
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


def world(saved: str = "nil", api: str = ""):
    lua = fresh(saved, api=API + api, extra=MODULES)
    for file in ("shuffles.lua", "shuffles_window.lua", "crates.lua", "crates_window.lua", "gather_zones.lua", "farm_suggest.lua", "farm.lua"):
        lua.execute((root / "modules" / file).read_text(encoding="utf-8"))
    lua.execute(WORLD)
    return lua


def case(name: str, *bodies: str, api: str = ""):
    """Each further body runs after a logout and a new login `away` seconds later (60 unless the body before set it), in
    a new Lua world that knows only the saved file and the same shared prices. `api` is there in each of them."""
    lua = world(api=api)
    try:
        for i, body in enumerate(bodies):
            if i:
                lua.execute("Everloot.frame.onEvent(nil, 'PLAYER_LOGOUT')")
                lua = world(lua.eval("dump(EverlootDB)"), "said = {}; print = function(...) said[#said + 1] = table.concat({ ... }, ' ') end\n"
                            f"now = {lua.eval('now + (away or 60)')}; EverlootPricesDB = {lua.eval('dump(EverlootPricesDB)')}\n" + api)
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

GPH = r"""
G = E.Gph
said = {}
print = function(...) said[#said + 1] = table.concat({ ... }, ' ') end
function session(counts, money)
  G.Start()
  local s = EverlootDB.gph.current
  s.counts, s.money.loot = counts, money or 0
  now = now + 1800
  return s
end
function value(id, unit, source) local u, from = G.Value(id, false); eq(from, source, 'source of ' .. id); eq(u, unit, 'value of ' .. id) end
"""

case("gold per hour: which price counts", GPH + r"""
EverlootDB.gph = { cut = true, sessions = {} }
vendor[5], vendor[6] = 30, 4
shared({ [1] = 100, [3] = 300 }); G.Value(1); drain()
scan({ [1] = 1000, [2] = 200, [6] = 10 }, 25)
value(1, 100, 'market'); value(3, 300, 'market')
value(2, 200, 'scan'); value(5, 30, 'vendor'); value(9, 0, 'none')
scan({ [1] = 1000, [2] = 200, [6] = 10 }, 1); value(1, 1000, 'scan')
scan({ [1] = 1000, [2] = 200, [6] = 10 }, 0); value(1, 1000, 'scan')
now = now + 24 * 3600
scan({ [1] = 1000, [2] = 200, [6] = 10 }, 0); value(1, 1000, 'scan'); value(3, 300, 'market')
-- Ten of each: the count per source is of the prices really used, and only prices from the house lose the 5%.
local s = session({ [1] = 10, [2] = 10, [3] = 10, [5] = 10, [6] = 10, [9] = 10 }, 7)
local sum = G.Summary(s)
eq(sum.sources.scan, 3); eq(sum.sources.market, 1); eq(sum.sources.vendor, 1); eq(sum.sources.none, 1)
eq(sum.itemValue, 9500 + 1900 + 2850 + 300 + 90); eq(sum.total, sum.itemValue + 7)
eq(sum.perHour, sum.total * 2)
-- A saved session keeps the values it was saved with.
local saved = G.Stop()
eq(saved.total, sum.total)
scan({ [1] = 5 }, 0); eq(EverlootDB.gph.sessions[1].total, sum.total); eq(EverlootDB.gph.sessions[1].items[1].unit, saved.items[1].unit)
""")

case("gold per hour while checking", GPH + r"""
EverlootDB.gph = { cut = false, sessions = {} }
scan({ [1] = 1000 }); shared({ [1] = 100 })
local s = session({ [1] = 5 }, 7)
local sum = G.Summary(s)
eq(sum.total, nil, 'no total'); eq(sum.perHour, nil); eq(sum.itemValue, nil); eq(sum.checking, true); eq(sum.seconds, 1800)
assert(checking(), 'still running')
local text = table.concat(G.Lines(), '\n')
has(text, 'still being checked'); lacks(text, '/ hour'); lacks(text, 'your scan'); has(text, 'x5')
eq(E.Window.GphData().checking, true); eq(E.Window.GphData().perHour, nil)
drain()
eq(G.Summary(s).total, 507); lacks(table.concat(G.Lines(), '\n'), 'still being checked')
-- Money alone needs no price.
s.counts = {}; shared({ [1] = 100 }); eq(G.Summary(s).total, 7)
""")

case("gold per hour stopped while checking", GPH + r"""
EverlootDB.gph = { cut = false, sessions = {} }
scan({ [1] = 1000 }); shared({ [1] = 100 })
local s = session({ [1] = 5 })
eq(G.Stop(), nil, 'nothing is saved with half-checked values'); eq(G.Stop(), nil)
eq(#EverlootDB.gph.sessions, 0); eq(EverlootDB.gph.current, s, 'nothing is lost either'); eq(s.runningSince, nil, 'the clock stops at once')
has(table.concat(said, '\n'), 'saved by itself'); has(table.concat(G.Lines(), '\n'), 'saved by itself')
now = now + 60; drain()
eq(EverlootDB.gph.current, nil); eq(#EverlootDB.gph.sessions, 1); eq(EverlootDB.gph.sessions[1].total, 500); eq(EverlootDB.gph.sessions[1].seconds, 1800)
-- A damaged file ends the wait too; the own scan answers.
shared({ [1] = 100 }, true); session({ [1] = 5 }); G.Stop(); drain()
eq(#EverlootDB.gph.sessions, 2); eq(EverlootDB.gph.sessions[2].total, 5000); eq(EverlootDB.gph.sessions[2].items[1].source, 'scan')
-- Resumed or discarded before the check ends: nothing is saved behind the player's back.
shared({ [1] = 100 }); s = session({ [1] = 5 }); G.Stop(); G.Start(); drain()
eq(#EverlootDB.gph.sessions, 2); eq(EverlootDB.gph.current, s); assert(s.runningSince)
shared({ [1] = 100 }); G.Stop(); SlashCmdList.EVERLOOT('gph reset'); session({ [1] = 1 }); drain()
eq(#EverlootDB.gph.sessions, 2); assert(EverlootDB.gph.current.runningSince, 'the new session runs on')
-- What follows the save waits for it.
shared({ [1] = 100 }); s = EverlootDB.gph.current; G.Stop(true); eq(EverlootDB.gph.current, s); drain()
eq(#EverlootDB.gph.sessions, 3); assert(EverlootDB.gph.current ~= s and EverlootDB.gph.current.runningSince, 'a new session after the save')
""")

# The saved file, not only this login, knows that the session was stopped: nothing that rests on it is lost with a reload.
RELOADED = r"""
G = E.Gph
E:ResetPrices()
function iso(t) return date('!%Y-%m-%dT%H:%M:%SZ', t) end
"""
STOPPED = GPH + r"""
EverlootDB.gph = { cut = false, sessions = {} }
scan({ [1] = 1000 }); shared({ [1] = 100 })
s = session({ [1] = 5 }); EverlootDB.stopTest = now
"""

case("gold per hour stopped, then a reload before the check ends", STOPPED + "G.Stop(); now = now + 5", RELOADED + r"""
eq(#EverlootDB.gph.sessions, 0); eq(EverlootDB.gph.current.runningSince, nil, 'the clock stays stopped')
has(table.concat(G.Lines(), '\n'), 'Stopped'); has(table.concat(G.Lines(), '\n'), 'saved by itself'); lacks(table.concat(said, '\n'), 'you were away')
drain()
eq(EverlootDB.gph.current, nil, 'saved without another Stop'); eq(#EverlootDB.gph.sessions, 1)
local saved = EverlootDB.gph.sessions[1]
eq(saved.total, 500, 'the newer shared price'); eq(saved.seconds, 1800); eq(saved.endedAt, iso(EverlootDB.stopTest), 'it ended when it was stopped')
""")

case("gold per hour stopped, then two reloads and a long break", STOPPED + "G.Stop(); away = 5", "away = 7200", RELOADED + r"""
lacks(table.concat(said, '\n'), 'you were away'); drain()
eq(EverlootDB.gph.current, nil); eq(#EverlootDB.gph.sessions, 1); eq(EverlootDB.gph.sessions[1].seconds, 1800)
eq(EverlootDB.gph.sessions[1].endedAt, iso(EverlootDB.stopTest))
""")

case("save and start new, then a reload before the check ends", STOPPED + "G.Stop(true)", RELOADED + r"""
eq(#EverlootDB.gph.sessions, 0); drain()
eq(#EverlootDB.gph.sessions, 1); eq(EverlootDB.gph.sessions[1].total, 500); eq(EverlootDB.gph.sessions[1].endedAt, iso(EverlootDB.stopTest))
local new = EverlootDB.gph.current
assert(new and new.runningSince == now and not new.waiting and next(new.counts) == nil, 'the next session runs')
""")

case("a stopped session resumed or discarded after a reload", STOPPED + "G.Stop()", RELOADED + r"""
G.Start(); drain()
eq(#EverlootDB.gph.sessions, 0); assert(EverlootDB.gph.current.runningSince == now and not EverlootDB.gph.current.waiting)
G.Stop(); drain(); eq(#EverlootDB.gph.sessions, 1)
""")
case("a stopped session discarded after a reload", STOPPED + "G.Stop()", RELOADED + r"""
SlashCmdList.EVERLOOT('gph reset'); drain()
eq(#EverlootDB.gph.sessions, 0); eq(EverlootDB.gph.current, nil)
""")

case("a stopped session whose price file is gone after the reload", STOPPED + "G.Stop(); EverlootPricesDB = nil", RELOADED + r"""
drain(); eq(#EverlootDB.gph.sessions, 1); eq(EverlootDB.gph.sessions[1].total, 5000); eq(EverlootDB.gph.sessions[1].items[1].source, 'scan')
""")

# Right after a login the game may not have the item yet: its vendor price is asked for, not saved as "no price".
case("a stopped session with an item the game still loads", STOPPED + "s.counts = { [5] = 2 }; vendor[5] = 30; G.Stop()", RELOADED + r"""
vendor[5] = 30
local info, asked = C_Item.GetItemInfo, 0
C_Item.GetItemInfo = function(id) if asked > 0 then return info(id) end end
C_Item.RequestLoadItemDataByID = function(id) eq(id, 5); asked = asked + 1 end
drain(); eq(#EverlootDB.gph.sessions, 1); eq(EverlootDB.gph.sessions[1].total, 60); assert(asked > 0)
""")
case("a stopped session with an item the game never loads", STOPPED + "G.Stop()", RELOADED + r"""
C_Item.GetItemInfo = function() end
drain(); eq(#EverlootDB.gph.sessions, 1); eq(EverlootDB.gph.sessions[1].total, 500)
""")

case("gold per hour: the end is the moment of the stop", STOPPED + r"""
G.Stop(); now = now + 60; drain()
eq(EverlootDB.gph.sessions[1].endedAt, date('!%Y-%m-%dT%H:%M:%SZ', EverlootDB.stopTest))
-- One that waited because the player was away keeps the moment they left.
shared({ [1] = 100 }); s = session({ [1] = 5 }); s.runningSince, s.elapsed, s.waiting, s.leftAt = nil, 1800, true, now
local left = now
now = now + 7200; G.Stop(true); now = now + 60; drain()
eq(EverlootDB.gph.sessions[2].endedAt, date('!%Y-%m-%dT%H:%M:%SZ', left)); eq(EverlootDB.gph.sessions[2].seconds, 1800)
""")

# --- The client's own market and house, not a stand-in. Several price files, one per market and house.
PLACES = r"""
G = E.Gph
heard = {}
print = function(...) heard[#heard + 1] = table.concat({ ... }, ' ') end
function files(prices, damaged)
  EverlootPricesDB = { realms = {} }
  for key, price in pairs(prices) do
    local rows = { string.format('1,%d,%d,%d,100,2026-11-17,4', price, price, price) }
    for id = 500000, 501500 do rows[#rows + 1] = id .. ',7,7,7,100,2026-11-17,4' end
    local data = table.concat(rows, ';')
    EverlootPricesDB.realms[key] = { data = data, sum = E.Adler32(data) + (damaged == key and 1 or 0), dataAsOf = '2026-11-17' }
  end
  timers = {}
  E:ResetPrices()
end
function begin()
  G.Start()
  EverlootDB.gph.current.counts = { [1] = 5 }
  now = now + 1800
  EverlootDB.stopTest = now
end
function only() eq(#EverlootDB.gph.sessions, 1, 'sessions saved'); return EverlootDB.gph.sessions[1] end
function saved(total, source)
  local row = only()
  eq(row.total, total, 'total saved'); eq(row.items[1].source, source); eq(row.seconds, 1800)
  eq(row.endedAt, date('!%Y-%m-%dT%H:%M:%SZ', EverlootDB.stopTest), 'it ended when it was stopped')
  eq(row.stoppedAt, nil, 'the saved session is as before')
end
function pending() eq(#EverlootDB.gph.sessions, 0, 'nothing is saved yet'); assert(EverlootDB.gph.current.waiting); eq(EverlootDB.gph.current.runningSince, nil) end
"""
FRESH = PLACES + "EverlootDB.gph = { cut = false, sessions = {} }; "

# The realm's name is hidden: the regional file counts once it is checked, and a Stop waits for it.
HIDDEN = r"""
REAL_MARKET = true
GetRealmName = function() return '' end
WOW_PROJECT_ID, WOW_PROJECT_CAMELOT = 30, 30
GetCurrentRegion = function() return 1 end
Enum = Enum or {}
Enum.GameRule = { PvPRuleset = 10, RPRuleset = 20, HardcoreRuleset = 30 }
C_GameRules = { IsGameRuleActive = function(rule) return rule == 10 end }
vendor[1] = 5
"""
REGION = "'forever us pvp|alliance'"
STOP_HIDDEN = FRESH + f"""EverlootDB.realmNames = nil
EverlootDB.roster = {{ [KEY] = {{ realm = 'Old Realm' }} }}
eq(E.CurrentRealm(), 'Old Realm'); eq(E.ForeverAuctionMarket(), 'Forever US PvP')
files({{ [{REGION}] = 100 }}); begin()
"""
case("hidden realm: Stop waits for the regional file", STOP_HIDDEN + r"""
eq(G.Summary(EverlootDB.gph.current).checking, true); has(table.concat(G.Lines(), '\n'), 'still being checked')
eq(G.Stop(), nil); pending(); now = now + 60; drain(); saved(500, 'market'); eq(EverlootDB.gph.current, nil)
""", api=HIDDEN)
case("hidden realm: the regional file is ready", STOP_HIDDEN + "E:PriceFile('Forever US PvP', 'Alliance'); drain(); G.Stop(); saved(500, 'market')", api=HIDDEN)
case("hidden realm: the regional file fails", STOP_HIDDEN + f"files({{ [{REGION}] = 100 }}, {REGION}); G.Stop(); pending(); drain(); saved(25, 'vendor')", api=HIDDEN)
case("hidden realm: the regional file fails and the realm's own is checked next", STOP_HIDDEN + f"""
files({{ [{REGION}] = 100, ['old realm|alliance'] = 60 }}, {REGION}); G.Stop(); pending(); drain(); saved(300, 'market')
""", api=HIDDEN)
case("hidden realm: no price file", STOP_HIDDEN + "files({}); G.Stop(); saved(25, 'vendor')", api=HIDDEN)
case("hidden realm: a session with money alone waits for nothing", STOP_HIDDEN + r"""
EverlootDB.gph.current.counts = {}; EverlootDB.gph.current.money.loot = 7; G.Stop(); eq(only().total, 7)
""", api=HIDDEN)
for word, then in (("", "eq(EverlootDB.gph.current, nil)"), ("true", "assert(EverlootDB.gph.current.runningSince == now and not EverlootDB.gph.current.stoppedAt)")):
    case(f"hidden realm: repeated reloads {word}", STOP_HIDDEN + f"G.Stop({word}); away = 5", PLACES + "pending(); away = 7200", PLACES + "pending(); drain(); saved(500, 'market'); " + then,
         api=HIDDEN)
case("hidden realm: the file is gone after a logout", STOP_HIDDEN + "G.Stop(); EverlootPricesDB = nil", PLACES + "drain(); saved(25, 'vendor')", api=HIDDEN)
case("hidden realm: resumed or discarded", STOP_HIDDEN + r"""
G.Stop(); G.Start(); drain(); eq(#EverlootDB.gph.sessions, 0); eq(EverlootDB.gph.current.stoppedAt, nil); assert(EverlootDB.gph.current.runningSince)
E:ResetPrices(); G.Stop(); SlashCmdList.EVERLOOT('gph reset'); drain(); eq(#EverlootDB.gph.sessions, 0); eq(EverlootDB.gph.current, nil)
""", api=HIDDEN)

# Stopped at a neutral auctioneer: that house's prices count, wherever the player is when the check ends.
REALM = "REAL_MARKET = true; vendor[1] = 5"
AT_NEUTRAL = FRESH + r"""
files({ ['forever|neutral'] = 100, ['forever|alliance'] = 900 })
function leave() E.auctionHouseOpen, E.auctionHouseKind = nil, nil; eq(E:MarketHouse(), 'Alliance') end
E.auctionHouseOpen, E.auctionHouseKind = true, 'Neutral'
begin(); eq(E:MarketHouse(), 'Neutral')
"""
case("stopped at the neutral house, the window closed", AT_NEUTRAL + r"""
G.Stop(); pending(); leave(); has(table.concat(G.Lines(), '\n'), 'saved by itself'); eq(#EverlootDB.gph.sessions, 0)
now = now + 60; drain(); saved(500, 'market')
""", api=REALM)
case("stopped at the neutral house, whose file is ready", AT_NEUTRAL + "E:PriceFile('Forever', 'Neutral'); drain(); G.Stop(); saved(500, 'market')", api=REALM)
case("stopped at the neutral house, whose file fails", AT_NEUTRAL + r"""
files({ ['forever|neutral'] = 100, ['forever|alliance'] = 900 }, 'forever|neutral'); G.Stop(); leave(); drain(); saved(25, 'vendor')
""", api=REALM)
case("stopped at the neutral house, which has no file", AT_NEUTRAL + "files({ ['forever|alliance'] = 900 }); G.Stop(); leave(); drain(); saved(25, 'vendor')", api=REALM)
case("stopped at the neutral house with an own scan of the other", AT_NEUTRAL + r"""
scan({ [1] = 700 }, 0); G.Stop(); leave(); drain(); saved(500, 'market')
""", api=REALM)
for word, then in (("", "eq(EverlootDB.gph.current, nil)"), ("true", "assert(EverlootDB.gph.current.runningSince == now and not EverlootDB.gph.current.stoppedAt)")):
    case(f"stopped at the neutral house, repeated reloads {word}", AT_NEUTRAL + f"G.Stop({word}); away = 5", PLACES + "eq(E:MarketHouse(), 'Alliance'); pending(); away = 7200",
         PLACES + "pending(); drain(); saved(500, 'market'); " + then, api=REALM)
case("stopped at the neutral house, file gone after a logout", AT_NEUTRAL + "G.Stop(); EverlootPricesDB.realms['forever|neutral'] = nil", PLACES + "drain(); saved(25, 'vendor')", api=REALM)
case("stopped at the neutral house, then resumed", AT_NEUTRAL + r"""
G.Stop(); leave(); G.Start(); drain(); eq(#EverlootDB.gph.sessions, 0); eq(EverlootDB.gph.current.stoppedAt, nil)
E:PriceFile('Forever', 'Alliance'); drain(); G.Stop(); eq(only().total, 4500, 'a later stop is priced where it is made')
""", api=REALM)
case("stopped twice, the second time somewhere else", AT_NEUTRAL + "G.Stop(); leave(); G.Stop(true); drain(); saved(500, 'market'); assert(EverlootDB.gph.current.runningSince)", api=REALM)
# A stop that waited in a file from before the house was noted: it closes, at no house's price.
case("a waiting stop without its house", AT_NEUTRAL + "G.Stop(); EverlootDB.gph.current.stoppedAt = nil", PLACES + r"""
drain(); saved(25, 'vendor'); eq(EverlootDB.gph.current, nil); has(table.concat(said, '\n'), 'did not note the auction house')
""", api=REALM)
case("a waiting stop without its house, start new", AT_NEUTRAL + "scan({ [1] = 700 }, 0); G.Stop(true); EverlootDB.gph.current.stoppedAt = nil", PLACES + r"""
drain(); saved(25, 'vendor'); assert(EverlootDB.gph.current.runningSince)
""", api=REALM)

case("farm window while checking", GPH + r"""
EverlootDB.gph = { cut = false, sessions = {} }
scan({ [1] = 1000 }); shared({ [1] = 100 })
session({ [1] = 5 })
E.gphHooked = true
has(E.Farm.SessionView()[2], 'still being checked')
drain(); has(E.Farm.SessionView()[2], '5s 0c')
-- A stopped session is not one the player left behind: the window says it is saved by itself and offers no second save.
shared({ [1] = 100 }); G.Stop()
local lines, main, second = E.Farm.SessionView()
has(lines[1], 'Stopped'); has(lines[2], 'saved by itself'); lacks(table.concat(lines, ' '), 'away'); eq(main, 'Start'); eq(second, nil)
""")

# Crafting costs: a scan two hours old, from the day before the file. By the scan "Losing" earns 9s; by the file it loses
# 15s 75c. Nothing on the page may say so, rank by it or let it through "Profitable only" while the file is checked.
CRAFT = r"""
U = E.Window
OLD, NEW = { [1] = 2000, [2] = 1000, [3] = 1000, [4] = 800 }, { [1] = 500, [2] = 2050, [3] = 1000, [4] = 500 }
names[1], names[2], names[3], names[4] = 'Lost Cloak', 'Lost Thread', 'Steady Cloak', 'Steady Thread'
function M(copper) return U.MoneyShort(copper) end
function craft(saved)
  scan(saved or OLD, 2)
  EverlootDB.records.recipe_observed = {
    { profession = 'Mining', recipe = 'Losing', recipeId = 9001, productItemId = 1, reagents = { { item = 'Lost Thread', itemId = 2, count = 1 } } },
    { profession = 'Mining', recipe = 'Steady', recipeId = 9002, productItemId = 3, reagents = { { item = 'Steady Thread', itemId = 4, count = 1 } } } }
  EverlootDB.records.item_seen = {}
  for id = 1, 4 do EverlootDB.records.item_seen[id] = { itemId = id, name = names[id] } end
  EverlootDB.craftingKnown = { [KEY] = { [197] = { recipes = {} } } }
  EverlootDB.recipeOutput = { [9001] = { itemId = 1, minimum = 1, maximum = 1 }, [9002] = { itemId = 3, minimum = 1, maximum = 1 } }
end
function open()
  assert(U.Open('professions')); EverlootWindow.professions.toggle.scripts.OnClick()
  c = EverlootWindow.professions.craft; b = c.buy
  assert(not U.failed, tostring(U.failed))
end
-- Every word the page shows now.
function page()
  local t = { c.age.text, c.rows.empty.shown and c.rows.empty.text or '', b.title.text, b.total.text, b.math and b.math.text or '', b.alt and b.alt.text or '', b.receipt.text }
  for _, r in ipairs(c.rows) do if r.shown then t[#t + 1] = table.concat({ r.name.text, r.cost.text, r.value.text, r.profit.text }, ' / ') end end
  return table.concat(t, '\n')
end
function shownRows() local n = 0; for _, r in ipairs(c.rows) do if r.shown then n = n + 1 end end; return n end
-- What the check must keep to itself: the scan's own profits.
function quiet() lacks(page(), '+' .. M(900)); lacks(page(), '+' .. M(150)); lacks(page(), 'Profit: +') end
"""
CHECKED = r"""
eq(c.rows[1].name.text, 'Steady'); eq(c.rows[1].profit.text, '+' .. M(450)); eq(c.rows[2].profit.text, M(-1575)); quiet()
"""
case("crafting costs, a recipe that loses by the file", CRAFT + r"""
craft(); shared(NEW); open()
assert(checking()); has(c.age.text, 'Checking the price file')
eq(shownRows(), 2); eq(c.rows[1].name.text, 'Losing', 'by name: no order by profit yet')
for i = 1, 2 do eq(c.rows[i].profit.text, 'checking'); eq(c.rows[i].cost.text, 'checking') end
quiet(); has(page(), 'Total: prices are being checked'); has(page(), 'Profit: prices are being checked')
eq(c.selected, nil, 'a recipe shown first by name is not one that was chosen')
drain(); eq(checking(), false)
""" + CHECKED + "eq(b.title.text:find('Steady', 1, true) ~= nil, true, 'and the best one is shown')")
case("crafting costs, profitable only", CRAFT + r"""
craft(); shared(NEW); open()
c.profitable = true; U.Views.professions.refresh(EverlootWindow)
eq(shownRows(), 0); assert(c.rows.empty.shown); has(c.rows.empty.text, 'Prices are being checked'); quiet()
drain(); eq(shownRows(), 1); eq(c.rows[1].name.text, 'Steady'); eq(c.rows[1].profit.text, '+' .. M(450))
""")
case("crafting costs, a damaged file", CRAFT + r"""
craft(); shared(NEW, true); open(); quiet(); eq(c.rows[1].profit.text, 'checking')
drain(); eq(c.rows[1].name.text, 'Losing'); eq(c.rows[1].profit.text, '+' .. M(900), 'the own scan answers')
""")
case("crafting costs, no file", CRAFT + r"""
craft(); EverlootPricesDB = nil; E:ResetPrices(); open(); drain(); eq(c.rows[1].profit.text, '+' .. M(900))
""")
case("crafting costs, a chosen recipe stays chosen", CRAFT + r"""
craft(); shared(NEW); open(); c.rows[1].scripts.OnClick(); has(b.title.text, 'Losing')
drain(); has(b.title.text, 'Losing'); eq(c.rows[1].name.text, 'Steady'); has(page(), M(1575))
""")
case("crafting costs, cheapest route", CRAFT + r"""
craft(); shared(NEW); open(); c.rows[1].scripts.OnClick(); c.strategy = 'cheapest'; U.Views.professions.refresh(EverlootWindow)
quiet(); eq(b.plan, nil); has(page(), 'Total: prices are being checked')
local added = 0; E.Shopping = { Add = function() added = added + 1; return true end }
b.add.scripts.OnClick(); E.Shopping = nil; has(b.receipt.text, 'Not added: prices are being checked'); eq(added, 0)
drain(); assert(b.plan, 'then the route is worked out'); lacks(b.total.text, 'checked')
""")
case("crafting costs, the realm's name hidden", CRAFT + r"""
EverlootDB.realmNames = nil; EverlootDB.roster = { [KEY] = { realm = 'Old Realm' } }; craft()
EverlootDB.houseScans = { ['Old Realm'] = EverlootDB.houseScans.Forever }
shared(NEW); EverlootPricesDB.realms = { ['forever us pvp|alliance'] = EverlootPricesDB.realms['forever|alliance'] }
timers = {}; E:ResetPrices(); open(); quiet(); eq(c.rows[1].profit.text, 'checking')
drain(); """ + CHECKED, api=HIDDEN)
case("crafting estimates", CRAFT + r"""
craft(); shared(NEW); open()
local C, ctx = E.Crafting, c.context
eq(ctx:RouteChecking(), true)
eq(C.Tag({ checking = true }), 'checking')
local ranked, waiting = C.Rank({ { name = 'B', profit = 5, checking = true, key = 1 }, { name = 'A', profit = 1, key = 2 } }, { profitableOnly = true })
eq(#ranked, 0); eq(waiting, true)
ranked = C.Rank({ { name = 'Z', profit = 5, key = 1 }, { name = 'A', checking = true, key = 2 } }, {})
eq(ranked[1].name, 'A', 'one profit known early is not first place')
""")

# One market for every page (E.CurrentAuctionMarket). With the realm's name hidden the regional file comes first, so each
# page waits for that file and then takes its prices: the file's when it passes, the player's own scan under the realm the
# game last named when it fails or there is none, and the realm's own file when that one is checked next.
SCREENS = r"""
function hide(own, shares, bad)
  EverlootDB.realmNames = nil; EverlootDB.roster = { [KEY] = { realm = 'Old Realm' } }
  scan(own, 2); EverlootDB.houseScans = { ['Old Realm'] = EverlootDB.houseScans.Forever }
  local realms = {}
  for key, prices in pairs(shares) do shared(prices, bad == key); realms[key] = EverlootPricesDB.realms['forever|alliance'] end
  EverlootPricesDB = next(realms) and { realms = realms } or nil
  timers = {}; E:ResetPrices()
end
REGION, OLDREALM = 'forever us pvp|alliance', 'old realm|alliance'
SCREEN = {
  crates = { own = { [1] = 1000, [2] = 500 }, new = { [1] = 100, [2] = 500 },
    make = function() names[1], names[2] = 'Test Root', 'Test Leaf'; bags = { { 1, 5 } }; crate(100, '- 20 Test Root\n- 10 Test Leaf|r'); E.CratesView.Open() end,
    look = function(state)
      if EverlootCrates.shown then tick(EverlootCrates) end
      local c = K.Read().crates[1]
      if state == 'wait' then
        eq(c.cheapest, nil, 'no bundle is named'); eq(c.finish, nil); eq(c.bundles[1].full, nil); eq(c.checking, true)
      else eq(c.cheapest, c.bundles[state == 'new' and 1 or 2]); eq(c.bundles[1].full, state == 'new' and 2000 or 20000) end
    end },
  shuffles = { own = { [1] = 1000, [2] = 250 }, new = { [1] = 100, [2] = 250 },
    make = function() bags = { { 1, 10 } }; recipe(11, { 1, 1 }, 2) end,
    look = function(state)
      local w = S.Walk(1)
      if state == 'wait' then
        eq(w.now, nil, 'no value'); eq(w.best, nil, 'no best stop'); eq(w.unsettled, 'Price data is still being checked')
      elseif state == 'new' then eq(w.now.net, 950); eq(w.best, w.steps[1])
      else eq(w.now.net, 9500); eq(w.best, nil) end
    end },
  merchant = { own = { [300] = 10 }, new = { [300] = 1000 },
    make = function()
      vendor[300] = 50; bags = { { 300, 4, false } }
      MerchantFrame = CreateFrame('Frame', 'MerchantFrame'); MerchantFrame.shown = true; fire('MERCHANT_SHOW')
    end,
    look = function(state)
      local found = E.SellCheck.BagCandidates(); E.SellCheck.RefreshMerchant()
      eq(#found.rows, state == 'old' and 1 or 0); eq(found.checking, state == 'wait' and true or nil)
      eq(E.SellCheck.merchantButton:IsShown(), state == 'old', 'the button that sells')
    end },
  posting = { own = { [300] = 40 }, new = { [300] = 1000 },
    make = function()
      local f = CreateFrame('Frame'); f.PostButton = CreateFrame('Button'); vendor[300] = 50
      f.Deposit = { GetAmount = function() return 0 end }; f.item, f.unit = { id = 300 }, 500
      f.GetItem = function() return f.item end; f.GetQuantity = function() return 1 end
      f.GetTotalPrice = function() return f.unit end; f.GetDefaultPrice = function() return 100 end
      f.UpdatePostState = function() end; f.UpdatePriceSelection = function() end; f.GetSearchResultPrice = function() end
      f.PriceInput = { GetAmount = function() return f.unit end, SetAmount = function(_, v) f.unit = v end }
      AuctionHouseFrame = { ItemSellFrame = CreateFrame('Frame'), CommoditiesSellFrame = f }
      assert(E.SellCheck.Attach()); goods = f
    end,
    look = function(state)
      goods:UpdatePostState()
      local note = E.SellCheck.notes[goods]; local text = note:IsShown() and note.text or ''
      if state == 'wait' then has(text, 'prices are still being checked'); lacks(text, 'your scan'); lacks(text, 'may not sell')
      else lacks(text, 'being checked'); (state == 'old' and has or lacks)(text, 'your scan') end
    end },
  disenchant = { own = { [100] = 5000, [200] = 2000 }, new = { [100] = 100, [200] = 1000 },
    make = function() gear[100], vendor[100] = 4, 20; yields(); D.Skill = function() return 300 end; bags = { { 100, 1, false } } end,
    look = function(state)
      local q = D.Compare(E.CurrentAuctionMarket(), 100, (D.Yields()), D.Item(100), false)
      eq(q.gain, state == 'new' and 1805 or state == 'old' and 3800 - 4750 or nil, 'gain'); eq(q.checking or false, state == 'wait')
    end },
}
-- Suggested farms: copper ore by the older own scan and by the newer shared file.
SCREEN.farms = { own = { [2770] = 1000 }, new = { [2770] = 100 },
  make = function() end,
  look = function(state)
    local list = E.FarmSuggest.View('ore', function() return {}, {} end, 'no spots')
    local price
    for _, item in ipairs(list.items) do if item.id == 2770 then price = item.price end end
    if state == 'wait' then eq(price, nil, 'no price is named'); eq(list.priced, false); eq(list.checking, true)
    else
      eq(price and price.unit, state == 'new' and 100 or 1000, 'the price'); eq(price.source, state == 'new' and 'file' or 'scan')
      eq(list.checking, false)
    end
  end }
function begin(name) screen = SCREEN[name]; screen.make() end
"""
for screen in ("crates", "shuffles", "merchant", "posting", "disenchant", "farms"):
    start = SCREENS + f"local s = SCREEN['{screen}']; "
    for end, body in {
        "passes": "hide(s.own, { [REGION] = s.new }); begin(NAME); s.look('wait'); eq(E.MarketChecking(), true); drain(); s.look('new'); eq(E.CurrentAuctionMarket(), 'Forever US PvP')",
        "fails": "hide(s.own, { [REGION] = s.new }, REGION); begin(NAME); s.look('wait'); drain(); s.look('old'); eq(E.CurrentAuctionMarket(), 'Old Realm')",
        "is absent": "hide(s.own, {}); begin(NAME); s.look('old'); eq(#timers, 0); eq(E.MarketChecking(), false)",
        "fails and the realm's own is checked next": """hide(s.own, { [REGION] = s.new, [OLDREALM] = s.new }, REGION); begin(NAME)
local rounds, turned = 0, false
while E.MarketChecking() do
  s.look('wait'); turned = turned or E.CurrentAuctionMarket() == 'Old Realm'
  rounds = rounds + 1; assert(rounds < 200 and #timers > 0, 'the check goes on by itself'); table.remove(timers, 1)()
end
drain(); s.look('new'); eq(turned, true, 'the second file was waited for as well'); eq(E.CurrentAuctionMarket(), 'Old Realm')""",
        "does not count, the realm's name is visible": """GetRealmName = function() return 'Old Realm' end
hide(s.own, { [REGION] = s.new }); begin(NAME); s.look('old'); eq(E.CurrentAuctionMarket(), 'Old Realm'); eq(E.MarketChecking(), false)""",
        "is being checked when the realm's name appears": """hide(s.own, { [REGION] = s.new }); begin(NAME); s.look('wait')
local place = E.AuctionPlace(); GetRealmName = function() return 'Old Realm' end
s.look('old'); eq(E.AuctionPlace(), place, 'still the same auction house'); drain(); s.look('old'); eq(E.CurrentAuctionMarket(), 'Old Realm')""",
    }.items():
        case(f"hidden realm, {screen}: the regional file {end}", start + body.replace("NAME", f"'{screen}'"), api=HIDDEN)

# A search made during that check is found afterwards, whichever file the prices come from in the end, and nothing saved
# before moves. A scan of the player's own under the regional market settles it at once, so then there is one place only.
SEARCH = SCREENS + r"""
E.auctionHouseOpen, E.auctionHouseKind = true, 'Alliance'
E.IsEnabled = function() return true end; E.Scanning = function() return false end
C_AuctionHouse = {
  HasFullCommoditySearchResults = function() return true end, GetNumCommoditySearchResults = function() return 1 end,
  GetCommoditySearchResultInfo = function(id) return { itemID = id, quantity = 5, unitPrice = 333, containsAccountItem = false, containsOwnerItem = false } end,
}
EverlootDB.seenAuctions = { ['Old Realm'] = { Alliance = { [9] = { 9, 1, 1, 70, 70, now - 7200, 'Samplechar' } } }, Else = { Alliance = { [8] = { 8, 1, 1, 60, 60, 5 } } } }
before = dump(EverlootDB.seenAuctions.Else) .. dump(EverlootDB.seenAuctions['Old Realm'].Alliance[9])
function found()
  local own = E:OwnScan(E.CurrentAuctionMarket(), 'Alliance')
  eq(own and own.items[1] and own.items[1][5], 333, 'the search is found under ' .. tostring(E.CurrentAuctionMarket()))
  eq(dump(EverlootDB.seenAuctions.Else) .. dump(EverlootDB.seenAuctions['Old Realm'].Alliance[9]), before, 'what was saved stays where it was')
end
"""
for end, files, bad, market in (("passes", "[REGION] = { [1] = 100 }", "nil", "Forever US PvP"), ("fails", "[REGION] = { [1] = 100 }", "REGION", "Old Realm"),
                                ("fails and the realm's own passes", "[REGION] = { [1] = 100 }, [OLDREALM] = { [1] = 60 }", "REGION", "Old Realm"),
                                ("is absent", "", "nil", "Old Realm")):
    case(f"hidden realm, a search is found: the regional file {end}", SEARCH + f"""
hide({{ [1] = 1000 }}, {{ {files} }}, {bad})
assert(E.AuctionSeen.Fold(true, 1)); eq(E.MarketChecking(), {"false" if end == "is absent" else "true"})
drain(); E.MarketChecking(); drain(); eq(E.CurrentAuctionMarket(), '{market}'); found(); eq(D.Price('{market}', 1), 333, 'and is the newest price')
""", "drain(); " + SEARCH.split("function found()")[0].split("EverlootDB.seenAuctions =")[0]
         + f"drain(); eq(E:OwnScan('{market}', 'Alliance').items[1][5], 333, 'after a logout as well')", api=HIDDEN)
case("hidden realm, a search is found: the realm's name appears before the check ends", SEARCH + r"""
hide({ [1] = 1000 }, { [REGION] = { [1] = 100 } }); assert(E.AuctionSeen.Fold(true, 1))
GetRealmName = function() return 'Old Realm' end; found(); drain(); found()
""", api=HIDDEN)
case("hidden realm, a search is saved once when nothing is left to settle", SEARCH + r"""
hide({ [1] = 1000 }, { [REGION] = { [1] = 100 } }); EverlootDB.houseScans['Forever US PvP'] = EverlootDB.houseScans['Old Realm']
assert(E.AuctionSeen.Fold(true, 1)); eq(EverlootDB.seenAuctions['Old Realm'].Alliance[1], nil)
hide({ [1] = 1000 }, { [REGION] = { [1] = 100 } }); E.CurrentAuctionMarket(); drain(); assert(E.AuctionSeen.Fold(true, 1))
eq(EverlootDB.seenAuctions['Old Realm'].Alliance[1], nil, 'the regional file is ready'); found()
""", api=HIDDEN)
case("visible realm, a search is saved under the realm alone", SEARCH + r"""
GetRealmName = function() return 'Old Realm' end
hide({ [1] = 1000 }, { [REGION] = { [1] = 100 }, [OLDREALM] = { [1] = 60 } }); assert(E.AuctionSeen.Fold(true, 1))
eq(E.MarketChecking(), true); eq(EverlootDB.seenAuctions['Forever US PvP'], nil); drain(); found()
""", api=HIDDEN)

# A recipe list: buying every reagent names the same items whatever they cost, the cheapest plan names none until it can.
case("hidden realm, the plan of a recipe list", SCREENS + r"""
hide({ [1] = 1000, [2] = 500 }, { [REGION] = { [1] = 100, [2] = 500 } })
recipe(11, { 1, 2 }, 2); recipe(12, { 2, 1 }, 3)
local CP = E.CraftingPlan
local function plan(strategy)
  CP.SetStrategy(KEY, strategy)
  return CP.Preview(KEY, E.Window.CraftContext(E.CurrentAuctionMarket(), 'Alliance'), { with = { recipeId = 12, crafts = 1 } })
end
local p = plan('buy')
eq(p.checking, true); eq(p.cost, nil); eq(p.cashCost, nil); eq(p.buyCost, nil); assert(#p.purchases > 0, 'the items stay')
for _, r in ipairs(p.purchases) do eq(r.unit, nil, 'no price'); eq(r.vendor, nil) end
for _, r in ipairs(p.rows or {}) do eq(r.unit, nil) end
p = plan('cheapest'); eq(p.checking, true); eq(p.cost, nil); eq(#p.purchases, 0, 'what to buy or craft is a choice by price'); eq(#p.steps, 0)
has(p.searchWhy, 'Prices are being checked')
drain(); p = plan('cheapest'); eq(p.checking, nil); assert(p.cost and #p.purchases > 0); p = plan('buy'); eq(p.checking, nil); assert(p.cost)
""", api=HIDDEN)

assert not failures, "\n" + "\n".join(failures)
print("PASS shared prices still being checked: no estimate or recommendation, and every page catches up by itself")
