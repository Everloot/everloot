"""The Deals page's Disenchant and Vendor lists (deallists.lua): the real file over the real price, yield and scan
readers. Exact gains on both sides of each limit, both cuts, material prices that are missing, old or thin, items the
client has not loaded, scans that are partial or have no house, the order and the row limit, and the pace of the work:
a few items per frame, only while the page is asking, with a limit on the item details asked for.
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
function prices(rows, yields)
  EverlootPricesDB = { realms = { ['forever|alliance'] = file(rows), ['forever|neutral'] = file(rows) },
    disenchant = yields and file(yields) or nil }
  E:ResetPrices()
end
function ids(rows) local out = {}; for i, row in ipairs(rows) do out[i] = row.id end return table.concat(out, ',') end
bought = nil
act = { action = function(label, f) return { text = label, action = f } end, buy = function(row) bought = row.id end,
  redraw = function() end }
function words(kind)
  local page = L.Page(kind, act)
  local out = { page.item, page.guide or '' }
  for _, line in ipairs(page.lines) do out[#out + 1] = line.text end
  return table.concat(out, '\\n'), page
end
function expect(kind, wanted) local text = words(kind); assert(text:find(wanted, 1, true), 'expected "' .. wanted .. '" in:\\n' .. text) end
function refuse(kind, bad) local text = words(kind); assert(not text:find(bad, 1, true), 'unexpected "' .. bad .. '" in:\\n' .. text) end
MATS = '200,10000,9000,10000,50,2026-10-20,3;201,1000,900,1000,50,2026-10-20,3'
-- Group 4 (uncommon armor, level 5 to 15): 2 of material 200 and 1 of 201 a disenchant on average, 10 observed.
YIELDS = '4,200,10,10,2000,1,3;4,201,10,10,1000,1,1'
GEAR = { 2, 10, 0, 4 }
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
prices(MATS, YIELDS)
assert(L.State().status == 'scan')
expect('disenchant', 'Scan this auction house first'); expect('vendor', 'Scan this auction house first')
scan({ { 100, 1, 1, 100, 100 } }, false)
assert(L.State().status == 'house')
expect('vendor', 'did not record its auction house')
items[100] = GEAR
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
expect('disenchant', 'Deals is off')
EverlootDB.deals = nil
""")

case("disenchant gain on both sides of 10s, both cuts", """
-- 2 x 1g + 1 x 10s = 2g 10s = 21000; after 5% = 19950. Listed at 18950 the gain is exactly 1000.
items[100], items[101], items[102] = GEAR, GEAR, GEAR
scan({ { 100, 1, 1, 18950, 18950 }, { 101, 1, 1, 18951, 18951 }, { 102, 1, 1, 9950, 9950 } }, 'Alliance')
local state = finish()
assert(ids(state.rows.disenchant) == '102,100', 'got ' .. ids(state.rows.disenchant))
local row = state.rows.disenchant[2]
assert(row.gain == 1000 and row.value == 19950 and row.min == 18950 and row.count == 10)
expect('disenchant', 'Item 100 · 1g 89s 50c each · materials average 1g 99s 50c after the cut · average gain 10s 0c · 10 observed disenchants')
expect('disenchant', 'after the 5% cut')
expect('disenchant', 'one disenchant can give less'); expect('disenchant', 'does not check your enchanting skill')
expect('disenchant', 'your scan, Oct 20, ')
local _, page = words('disenchant')
local buys = 0
for _, line in ipairs(page.lines) do if line.action then buys = buys + 1; assert(line.text:find('in Buy$'), line.text) end end
assert(buys == 2, 'Open in Buy is the only action, once per row')
for _, line in ipairs(page.lines) do if line.action then line.action(); break end end
assert(bought == 102)
-- The neutral house takes 15%: 21000 * 0.85 = 17850.
E.auctionHouseKind = 'Neutral'
assert(E:MarketHouse() == 'Neutral', tostring(E:MarketHouse()))
scan({ { 100, 1, 1, 16850, 16850 }, { 101, 1, 1, 16851, 16851 } }, 'Neutral')
state = finish()
assert(ids(state.rows.disenchant) == '100' and state.rows.disenchant[1].gain == 1000, ids(state.rows.disenchant))
expect('disenchant', 'after the 15% cut')
E.auctionHouseKind = nil
""")

case("a material price that is missing, old or thin leaves the item out", """
local function out(rows, why)
  prices(rows, YIELDS)
  scan({ { 100, 1, 1, 100, 100 } }, 'Alliance')
  local state = finish()
  assert(#state.rows.disenchant == 0 and state.left.price == 1, why)
  expect('disenchant', '1 item left out: a material has no price here')
end
out('200,10000,9000,10000,50,2026-10-20,3', 'one material has no price')
out('200,10000,9000,10000,50,2026-10-20,3;201,1000,900,1000,50,2026-10-10,3', 'one price is old')
out('200,10000,9000,10000,50,2026-10-20,3;201,1000,900,1000,5,2026-10-20,3', 'one price is thin')
-- The same for the player's own scan, which answers before a price of the same day: 5 listed is thin, 6 is not.
prices(MATS, YIELDS)
items[201] = { 1, 1, 0, 7 }
scan({ { 100, 1, 1, 100, 100 }, { 201, 1, 5, 900, 1000 } }, 'Alliance')
local state = finish()
assert(#state.rows.disenchant == 0 and state.left.price == 1, 'a thin own price')
scan({ { 100, 1, 1, 100, 100 }, { 201, 1, 6, 900, 1000 } }, 'Alliance')
assert(ids(finish().rows.disenchant) == '100')
scan({ { 100, 1, 1, 100, 100 }, { 201, 1, 6, 900, 9000 } }, 'Alliance', now - 3 * 86400)
state = finish()
assert(ids(state.rows.disenchant) == '100' and state.rows.disenchant[1].value == 19950, 'the newer shared price')
prices('200,10000,9000,10000,50,2026-10-20,3', YIELDS)
scan({ { 100, 1, 1, 100, 100 }, { 201, 1, 6, 900, 9000 } }, 'Alliance', now - 3 * 86400)
assert(#finish().rows.disenchant == 0, 'an own price older than two days')
-- The thin check follows the price that was used: a thin own row under a newer shared price does not count.
prices(MATS, YIELDS)
scan({ { 100, 1, 1, 100, 100 }, { 201, 1, 5, 900, 9000 } }, 'Alliance', now - 86400 - 13 * 3600)
state = finish()
assert(ids(state.rows.disenchant) == '100' and state.rows.disenchant[1].value == 19950, 'a thin own row that was not used')
""")

case("a material price that goes out of date while the page is open, in the same hour", """
prices('200,10000,9000,10000,50,2026-10-20,3', YIELDS)
local kept, noon = E.OwnScan, now
local at = noon - 2 * 86400 + 600                      -- the own price of 201 is current for ten more minutes
local own = { scanId = 'open', at = noon - 60, scanAt = noon - 60, house = 'Alliance', items = {
  [100] = { 100, 1, 1, 100, 100 }, [201] = { 201, 1, 9, 900, 1000, at } } }
E.OwnScan = function() return own end
local state = finish()
assert(ids(state.rows.disenchant) == '100')
now = noon + 600
assert(L.State().stamp == state.stamp and ids(finish().rows.disenchant) == '100', 'its last current second')
now = noon + 601
assert(math.floor(now / 3600) == math.floor(noon / 3600), 'still the same hour')
assert(L.State().stamp ~= state.stamp, 'the open page is told')
local after = finish()
assert(after.stamp ~= state.stamp and #after.rows.disenchant == 0 and after.left.price == 1, 'the row is gone')
reads = 0
assert(L.State().stamp == after.stamp and #timers == 0 and reads == 0, 'once, not again and again')
-- The scan's own time counts for a price from the scan itself.
own = { scanId = 'open2', at = now, scanAt = now - 2 * 86400 + 30, house = 'Alliance', items = {
  [100] = { 100, 1, 1, 100, 100 }, [201] = { 201, 1, 9, 900, 1000 } } }
assert(ids(finish().rows.disenchant) == '100')
now = now + 31
assert(#finish().rows.disenchant == 0)
-- A price from the file ends with the UTC day.
prices(MATS, YIELDS)
now = calendar_end
own = { scanId = 'open3', at = now, scanAt = now, house = 'Alliance', items = { [100] = { 100, 1, 1, 100, 100 } } }
assert(ids(finish().rows.disenchant) == '100', 'the last second of the second day')
now = now + 1
assert(#finish().rows.disenchant == 0)
E.OwnScan, now = kept, noon
""".replace("calendar_end", str(calendar.timegm((2026, 10, 22, 23, 59, 59)))))

case("no yields, no group, and items that cannot be disenchanted", """
prices(MATS, YIELDS)
items[110] = { 2, 18, 0, 4 }  -- group 5, nothing observed
items[111] = { 1, 10, 0, 4 }  -- common: no group
items[112] = { 2, 10, 0, 7 }  -- not gear
items[4614] = GEAR            -- never disenchants
scan({ { 110, 1, 1, 1, 1 }, { 111, 1, 1, 1, 1 }, { 112, 1, 1, 1, 1 }, { 4614, 1, 1, 1, 1 } }, 'Alliance')
local state = finish()
assert(#state.rows.disenchant == 0 and state.left.yields == 1 and state.left.price == 0 and state.unchecked.disenchant == 0)
expect('disenchant', '1 item left out: no disenchants observed for that kind of item yet')
prices(MATS, nil)
finish()
expect('disenchant', 'no observed disenchants')
prices(MATS, YIELDS)
""")

case("vendor price above, at, below, zero and unknown; nothing listed", """
items = { [300] = { 1, 1, 200, 7 }, [301] = { 1, 1, 200, 7 }, [302] = { 1, 1, 200, 7 }, [303] = { 1, 1, 200, 7 },
  [304] = { 1, 1, 0, 7 }, [305] = { 1, 1, nil, 7 }, [306] = { 1, 1, 900, 7 }, [307] = { 1, 1, 900, 7 } }
scan({ { 300, 1, 1, 100, 100 }, { 301, 1, 1, 101, 101 }, { 302, 1, 1, 200, 200 }, { 303, 1, 1, 300, 300 },
  { 304, 1, 1, 1, 1 }, { 305, 1, 1, 1, 1 }, { 306, 1, 1, 0, 0 }, { 307, 0, 0, 5, 5 } }, 'Alliance')
local state = finish()
assert(ids(state.rows.vendor) == '300', 'got ' .. ids(state.rows.vendor))
assert(state.rows.vendor[1].gain == 100, 'exactly 1 silver, with no cut taken')
assert(state.unchecked.vendor == 1, 'only the unreadable price is not checked; a price of nothing is')
expect('vendor', 'Item 300 · 1s 0c each · a vendor pays 2s 0c · gain 1s 0c')
expect('vendor', '1 item not checked: the game has not loaded their details.')
expect('vendor', 'no auction cut')
for _, id in ipairs({ 301, 302, 303, 304, 305, 306, 307 }) do refuse('vendor', 'Item ' .. id) end
""")

case("weapons and armor stay out of Vendor: the scan does not say which version a price belongs to", """
-- Item 92000 is listed at 4,000 in a level 40 version a merchant pays 100 for, and at 6,000 in the plain one (5,000).
items = { [92000] = { 2, 10, 5000, 4 }, [92001] = { 1, 1, 5000, 2 }, [92002] = { 1, 1, 5000, 7 }, [92003] = { 1, 1, 10, 4 } }
local auctions, quantity, minimum, average = E.ScanSummary({ { 4000, 1, 4000 }, { 6000, 1, 6000 } })
scan({ { 92000, auctions, quantity, minimum, average }, { 92001, 1, 1, 100, 100 }, { 92002, 1, 1, 100, 100 },
  { 92003, 1, 1, 100, 100 } }, 'Alliance')
local state = finish()
assert(ids(state.rows.vendor) == '92002', 'got ' .. ids(state.rows.vendor))
refuse('vendor', 'Item 92000'); refuse('vendor', 'Item 92001')
expect('vendor', '3 items left out: weapons and armor can be listed in several versions')
""")

case("the largest gain first, then the item ID, thirty rows and the count", """
items = {}
local rows = {}
for i = 1, 35 do items[400 + i] = { 1, 1, 5000, 7 }; rows[i] = { 400 + i, 1, 1, i <= 3 and 1000 or 1000 + i, 1000 } end
scan(rows, 'Alliance')
local state = finish()
assert(ids({ state.rows.vendor[1], state.rows.vendor[2], state.rows.vendor[3], state.rows.vendor[4] }) == '401,402,403,404')
local text = words('vendor')
local _, shown = text:gsub('a vendor pays', '')
assert(shown == L.SHOWN and shown == 30)
expect('vendor', 'Showing the first 30 of 35 items.')
""")

case("a partial sample and searches since the scan say so", """
local kept, sample = E.OwnScan, { at = now - 60, house = 'Alliance', partial = true, items = { [401] = { 401, 1, 1, 100, 100 } } }
E.OwnScan = function() return sample end
finish()
expect('vendor', 'partial sample, not a full scan, Oct 20'); expect('disenchant', 'partial sample, not a full scan, Oct 20')
sample = { at = now, scanAt = now - 7200, house = 'Alliance', seen = { since = 2 }, items = sample.items }
finish()
expect('vendor', 'your scan, ' .. E.ShortDay(date('%Y-%m-%d', now - 7200)) .. ', ' .. date('%H:%M', now - 7200) .. ', 2 items searched since')
sample = { at = now, house = 'Alliance', seenOnly = true, items = sample.items }
finish()
expect('vendor', 'your searches only, not a full scan')
E.OwnScan = kept
""")

case("items not loaded: asked for in batches, up to the limit, and counted", """
items, cold, asked = {}, {}, {}
local rows = {}
for i = 1, 620 do
  items[1000 + i] = { 1, 1, 5000, i > 600 and 4 or 7 }
  cold[1000 + i] = (i == 600 or i == 620) and 'never' or 'loads'
  rows[i] = { 1000 + i, 1, 1, 1000, 1000 }
end
scan(rows, 'Alliance')
timers = {}
local state = L.State()
while L.State().status == 'reading' do frame() end
expect('vendor', '600 items not checked yet: the game is loading their details')
expect('disenchant', '20 items not checked yet')
assert(#L.State().rows.vendor == 0)
while #asked == 0 do frame() end
assert(#asked == L.LOAD_STEP and #asked == 50, 'one batch at a time; got ' .. #asked)
assert(asked[1] > 1600, 'possible gear is asked for first')
assert(timers[1].delay == 1, 'a second between batches')
state = finish()
assert(#asked == 500 and L.LOAD_LIMIT == 500, 'no more than the limit; got ' .. #asked)
assert(#state.rows.vendor == 480 and state.unchecked.vendor == 120 and state.left.versions == 20, #state.rows.vendor .. ' ' .. state.unchecked.vendor)
for _ = 1, 5 do L.State(); frame() end
assert(#asked == 500, 'nothing more without the button')
local _, page = words('vendor')
local more
for _, line in ipairs(page.lines) do if line.text == 'Check more items' then more = line.action end end
more()
assert(L.State().status == 'loading')
state = finish()
assert(#state.rows.vendor == 599 and state.unchecked.vendor == 1 and state.unchecked.disenchant == 1)
expect('disenchant', '1 item not checked')
expect('vendor', '1 item not checked: the game has not loaded their details.')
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
expect('vendor', 'Reading your scan')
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
for call in ("C_AuctionHouse", "SendAddonMessage", "E:Store", "RegisterEvent", "HookScript", "CreateFrame"):
    assert call not in source, f"deallists.lua must not use {call}"
assert not re.search(r"EverlootDB[.\w\[\]]*\s*=[^=]", source), "deallists.lua keeps nothing in the saved file"

print("Deal lists: disenchant and vendor gains, limits, cuts, left-out items, order, pace and load limit passed")
