"""The Deals page's Vendor list (deallists.lua): the real file over the real scan readers. Exact gains on both sides of the
limit, weapons and armor kept out, items the client has not loaded or not classed, scans that are partial or have no
house, the order and the row limit, and the pace of the work: a few items per frame, only while the page is asking, with
a limit on the item details asked for. The page has no Disenchant list, and nothing is worked out for one.
"""
import calendar
import re
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
NOW = calendar.timegm((2026, 10, 20, 12, 0, 0))

API = """
now = %d
date = function(format, at) return os.date(format, at or now) end
UnitName = function() return 'Samplechar' end
UnitFactionGroup = function() return 'Alliance', 'Alliance' end
-- items[id] = { quality, level, sell, class }; an item listed in `cold` is not loaded until the client is asked.
items, cold, asked, reads = {}, {}, {}, 0
C_Item = {
  GetItemInfo = function(id)
    reads = reads + 1
    local item = items[id]
    if not item or cold[id] then return nil end
    return 'Item ' .. id, 'item:' .. id, item[1], item[2], 1, '', '', 1, '', 1, item[3], item[4]
  end,
  GetItemInfoInstant = function(id) local item = items[id]; return id, '', '', '', 1, item and item[4] end,
  RequestLoadItemDataByID = function(id) asked[#asked + 1] = id; if cold[id] == 'loads' then cold[id] = nil end end,
}
GetItemInfo = C_Item.GetItemInfo
timers = {}
C_Timer = { After = function(delay, f) timers[#timers + 1] = { delay = delay, run = f } end }
""" % NOW

HELPERS = """
E, L = Everloot, Everloot.DealLists
EverlootDB.records = EverlootDB.records or {}
ADLER = E.Adler32
function file(text) return { data = text, sum = ADLER(text), dataAsOf = '2026-10-20T10:00:00Z' } end
-- One frame: the timers waiting now, once each.
function frame() local due = timers; timers = {}; for _, t in ipairs(due) do t.run() end return #due end
function finish()
  for _ = 1, 400 do
    local state = L.State()
    if state.status == 'ready' or (state.status ~= 'reading' and state.status ~= 'loading') then return state end
    frame()
  end
  error('the lists never finished')
end
scans = 0
function scan(rows, house, at)
  scans = scans + 1
  local id = 'scan' .. scans
  EverlootDB.records.auction_snapshot = { { scanId = id, part = 1, parts = 1, realm = 'Forever', house = house or nil,
    capturedAt = '2026-10-20T10:00:00Z', items = rows } }
  EverlootDB.houseScans = { Forever = { [house or 'Alliance'] = { scanId = id, at = at or now - 60 } } }
  E.ownScanCache = nil
end
function ids(rows) local out = {}; for i, row in ipairs(rows) do out[i] = row.id end return table.concat(out, ',') end
bought = nil
act = { action = function(label, f) return { text = label, action = f } end, buy = function(row) bought = row.id end,
  redraw = function() end }
function words()
  local page = L.Page(act)
  local out = { page.item, page.guide or '' }
  for _, line in ipairs(page.lines) do out[#out + 1] = line.text end
  return table.concat(out, '\\n'), page
end
function expect(wanted) local text = words(); assert(text:find(wanted, 1, true), 'expected "' .. wanted .. '" in:\\n' .. text) end
function refuse(bad) local text = words(); assert(not text:find(bad, 1, true), 'unexpected "' .. bad .. '" in:\\n' .. text) end
"""

world = fresh(api=API, extra=("modules/disenchant_data.lua", "modules/disenchant.lua", "modules/shopping.lua",
                              "modules/sellcheck.lua", "modules/auctionmarket.lua", "modules/auction_seen.lua",
                              "modules/deallists.lua"))
world.execute(HELPERS)


def case(name, lua):
    try:
        world.execute(lua)
    except Exception as error:
        raise AssertionError(f"{name}: {error}") from error


case("no scan, no recorded house, and Deals off", """
assert(L.State().status == 'scan')
expect('Scan this auction house first')
local checking = E.MarketChecking
E.MarketChecking = function() return true end
assert(L.State().status == 'checking')
expect('Prices are being checked'); refuse('Scan this auction house first')
E.MarketChecking = checking
expect('Scan this auction house first')
scan({ { 100, 1, 1, 100, 100 } }, false)
assert(L.State().status == 'house')
expect('did not record its auction house')
items[100] = { 1, 1, 5, 7 }
scan({ { 100, 1, 1, 100, 100 } }, 'Alliance')
-- A newer full scan with no recorded house does not take the place of this house's own scan.
table.insert(EverlootDB.records.auction_snapshot, { scanId = 'no-house', part = 1, parts = 1, realm = 'Forever',
  capturedAt = '2026-10-20T11:00:00Z', items = { { 100, 1, 1, 5, 5 } } })
EverlootDB.lastScans = { Forever = { scanId = 'no-house', at = now - 30 } }
local both = L.State()
assert(both.status ~= 'house' and both.scan.house == 'Alliance' and both.scan.items[100][4] == 100, both.status)
finish()
EverlootDB.lastScans = nil
scan({ { 100, 1, 1, 100, 100 } }, 'Alliance')
EverlootDB.deals = false
reads = 0
assert(L.State().status == 'off' and #timers == 0 and reads == 0, 'off: nothing is read or scheduled')
expect('Deals is off')
EverlootDB.deals = nil
""")

case("vendor price above, at, below, zero and unknown; nothing listed", """
items = { [300] = { 1, 1, 200, 7 }, [301] = { 1, 1, 200, 7 }, [302] = { 1, 1, 200, 7 }, [303] = { 1, 1, 200, 7 },
  [304] = { 1, 1, 0, 7 }, [305] = { 1, 1, nil, 7 }, [306] = { 1, 1, 900, 7 }, [307] = { 1, 1, 900, 7 } }
scan({ { 300, 1, 1, 100, 100 }, { 301, 1, 1, 101, 101 }, { 302, 1, 1, 200, 200 }, { 303, 1, 1, 300, 300 },
  { 304, 1, 1, 1, 1 }, { 305, 1, 1, 1, 1 }, { 306, 1, 1, 0, 0 }, { 307, 0, 0, 5, 5 } }, 'Alliance')
local state = finish()
assert(ids(state.rows) == '300', 'got ' .. ids(state.rows))
assert(state.rows[1].gain == 100, 'exactly 1 silver, with no cut taken')
assert(state.unchecked == 1, 'only the unreadable price is not checked; a price of nothing is')
expect('Item 300 · 1s 0c each · a vendor pays 2s 0c · gain 1s 0c')
expect('1 item not checked: the game has not loaded their details.')
expect('no auction cut')
for _, id in ipairs({ 301, 302, 303, 304, 305, 306, 307 }) do refuse('Item ' .. id) end
local _, page = words()
local buys = 0
for _, line in ipairs(page.lines) do if line.text:find('in Buy$') then buys = buys + 1; line.action() end end
assert(buys == 1 and bought == 300, 'Open in Buy once per row')
""")

case("weapons and armor stay out of Vendor: the scan does not say which version a price belongs to", """
-- Item 92000 is listed at 4,000 in a level 40 version a merchant pays 100 for, and at 6,000 in the plain one (5,000).
items = { [92000] = { 2, 10, 5000, 4 }, [92001] = { 1, 1, 5000, 2 }, [92002] = { 1, 1, 5000, 7 }, [92003] = { 1, 1, 10, 4 } }
local auctions, quantity, minimum, average = E.ScanSummary({ { 4000, 1, 4000 }, { 6000, 1, 6000 } })
scan({ { 92000, auctions, quantity, minimum, average }, { 92001, 1, 1, 100, 100 }, { 92002, 1, 1, 100, 100 },
  { 92003, 1, 1, 100, 100 } }, 'Alliance')
local state = finish()
assert(ids(state.rows) == '92002', 'got ' .. ids(state.rows))
refuse('Item 92000'); refuse('Item 92001'); refuse('Item 92003')
assert(state.gear == 3 and state.unchecked == 0)
expect('3 items left out: weapons and armor can be listed in several versions')
""")

case("gear is never priced, asked for or listed, whatever the client knows of it, and an unknown class is not checked", """
-- A weapon and an armor the client never loads: counted from the class alone, with no details asked for.
items = { [500] = { 3, 60, 90000, 2 }, [501] = { 3, 60, 90000, 4 }, [502] = { 1, 1, 90000, nil }, [503] = { 1, 1, 90000, 7 } }
cold, asked = { [500] = 'never', [501] = 'never' }, {}
scan({ { 500, 1, 1, 100, 100 }, { 501, 1, 1, 100, 100 }, { 502, 1, 1, 100, 100 }, { 503, 1, 1, 100, 100 } }, 'Alliance')
local state = finish()
assert(ids(state.rows) == '503', 'got ' .. ids(state.rows))
assert(state.gear == 2 and state.unchecked == 1, state.gear .. ' ' .. state.unchecked)
assert(table.concat(asked, ',') == '502', 'only the item with no known class is asked for: ' .. table.concat(asked, ','))
refuse('Item 502')
expect('1 item not checked: the game has not loaded their details.')
expect('2 items left out: weapons and armor')
-- The client gives the class later: a weapon still never becomes a row, any other item does.
items[502][4] = 2
L.CheckMore()
state = finish()
assert(ids(state.rows) == '503' and state.gear == 3 and state.unchecked == 0, 'the late weapon is left out')
items[502][4] = nil
scan({ { 502, 1, 1, 100, 100 } }, 'Alliance')
finish()
items[502][4] = 7
L.CheckMore()
state = finish()
assert(ids(state.rows) == '502' and state.gear == 0 and state.unchecked == 0, 'the late trade good is listed')
cold = {}
""")

case("there is no Disenchant list, and nothing is read or worked out for one", """
local D = E.Disenchant
local kept, used = {}, nil
for _, name in ipairs({ 'Yields', 'Price', 'Compare', 'Band', 'Value' }) do
  kept[name] = D[name]
  D[name] = function() used = name end
end
items = { [100] = { 2, 10, 0, 4 }, [503] = { 1, 1, 90000, 7 } }
scan({ { 100, 1, 1, 1, 1 }, { 503, 1, 1, 100, 100 } }, 'Alliance')
local state = finish()
local text = words()
for name, f in pairs(kept) do D[name] = f end
assert(used == nil, 'Disenchant.' .. tostring(used) .. ' was used')
assert(ids(state.rows) == '503' and state.rows.disenchant == nil)
assert(not text:lower():find('disenchant', 1, true) and not text:lower():find('material', 1, true), text)
""")

case("the largest gain first, then the item ID, thirty rows and the count", """
items = {}
local rows = {}
for i = 1, 35 do items[400 + i] = { 1, 1, 5000, 7 }; rows[i] = { 400 + i, 1, 1, i <= 3 and 1000 or 1000 + i, 1000 } end
scan(rows, 'Alliance')
local state = finish()
assert(ids({ state.rows[1], state.rows[2], state.rows[3], state.rows[4] }) == '401,402,403,404')
local text = words()
local _, shown = text:gsub('a vendor pays', '')
assert(shown == L.SHOWN and shown == 30)
expect('Showing the first 30 of 35 items.')
""")

case("a partial sample and searches since the scan say so", """
local kept, sample = E.OwnScan, { at = now - 60, house = 'Alliance', partial = true, items = { [401] = { 401, 1, 1, 100, 100 } } }
E.OwnScan = function() return sample end
finish()
expect('partial sample, not a full scan, Oct 20')
sample = { at = now, scanAt = now - 7200, house = 'Alliance', seen = { since = 2 }, items = sample.items }
finish()
expect('your scan, ' .. E.ShortDay(date('%Y-%m-%d', now - 7200)) .. ', ' .. date('%H:%M', now - 7200) .. ', 2 items searched since')
sample = { at = now, house = 'Alliance', seenOnly = true, items = sample.items }
finish()
expect('your searches only, not a full scan')
E.OwnScan = kept
""")

case("items not loaded: asked for in batches, up to the limit, and counted", """
items, cold, asked = {}, {}, {}
local rows = {}
for i = 1, 620 do
  items[1000 + i] = { 1, 1, 5000, i > 600 and 4 or 7 }
  cold[1000 + i] = i == 600 and 'never' or 'loads'
  rows[i] = { 1000 + i, 1, 1, 1000, 1000 }
end
scan(rows, 'Alliance')
timers = {}
local state = L.State()
while L.State().status == 'reading' do frame() end
expect('600 items not checked yet: the game is loading their details')
expect('20 items left out: weapons and armor')
assert(#L.State().rows == 0)
while #asked == 0 do frame() end
assert(#asked == L.LOAD_STEP and #asked == 50, 'one batch at a time; got ' .. #asked)
assert(timers[1].delay == 1, 'a second between batches')
state = finish()
assert(#asked == 500 and L.LOAD_LIMIT == 500, 'no more than the limit; got ' .. #asked)
assert(#state.rows == 500 and state.unchecked == 100 and state.gear == 20, #state.rows .. ' ' .. state.unchecked)
for _ = 1, 5 do L.State(); frame() end
assert(#asked == 500, 'nothing more without the button')
local _, page = words()
local more
for _, line in ipairs(page.lines) do if line.text == 'Check more items' then more = line.action end end
more()
assert(L.State().status == 'loading')
state = finish()
assert(#state.rows == 599 and state.unchecked == 1 and state.gear == 20)
for _, id in ipairs(asked) do assert(id <= 1600, 'gear is never asked for: ' .. id) end
expect('1 item not checked: the game has not loaded their details.')
""")

case("a full scan is read a few items per frame, only while the page is open", """
items, cold, asked = {}, {}, {}
local rows = {}
for i = 1, 5000 do items[20000 + i] = { 1, 1, 5, 7 }; rows[i] = { 20000 + i, 1, 1, 1000, 1000 } end
scan(rows, 'Alliance')
timers = {}
L.State()
local most = 0
for _ = 1, 10 do reads = 0; L.State(); frame(); most = math.max(most, reads) end
assert(most > 0 and most <= L.STEP and L.STEP <= 100, 'read in one frame: ' .. most)
assert(L.State().status == 'reading')
expect('Reading your scan')
-- The page closed: the work stops within seconds, and goes on where it was when the page asks again.
now = now + 10
frame(); reads = 0
assert(frame() == 0 and reads == 0, 'stopped')
local state = finish()
assert(state.status == 'ready' and #timers == 0, 'finished, and nothing left running')
local stamp = state.stamp
reads = 0
assert(L.State().stamp == stamp and #timers == 0 and reads == 0, 'the same scan is not read again')
scan({ { 20001, 1, 1, 1, 1 } }, 'Alliance')
assert(L.State().stamp ~= stamp, 'a new scan starts over')
finish()
""")

# Nothing is saved, sent, bought or posted, and no event is watched.
source = re.sub(r"--[^\n]*", "", (root / "modules/deallists.lua").read_text(encoding="utf-8"))
for call in ("Yields", "Disenchant.Price", "PriceFile", "C_AuctionHouse", "SendAddonMessage", "E:Store", "RegisterEvent", "HookScript", "CreateFrame"):
    assert call not in source, f"deallists.lua must not use {call}"
assert not re.search(r"EverlootDB[.\w\[\]]*\s*=[^=]", source), "deallists.lua keeps nothing in the saved file"

print("Deal lists: vendor gains, limits, weapons and armor left out, unknown items, order, pace and load limit passed")
