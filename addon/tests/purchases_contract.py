"""Run with: uv run --with lupa python addon/tests/purchases_contract.py

The Gold page's Purchases tab (modules/purchases.lua, L.Purchases in ledger.lua, view_gold.lua): this character's
confirmed auction purchases with the price paid each, and this house's current market value beside them. A figure
that is not known stays blank. The page changes no saved row, uploads nothing and never says what became of a unit.
"""
import calendar
import re
import time
import zlib
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert toc.index("modules\\sellcheck.lua") < toc.index("modules\\purchases.lua") < toc.index("modules\\view_gold.lua")

DAY = 86400
NOW = 1794052800  # 2026-11-07 12:00 UTC
ME = "%08x" % zlib.adler32(b"abcd-1234:Player-1-0001")
API = f"""now = {NOW}
date = function(format, at) return os.date(format, at or now) end
faction = 'Alliance'
UnitGUID = function() return 'Player-1-0001' end
UnitFactionGroup = function() return faction end
GetRealmName = function() return 'Forever' end
GameTooltip = {{ lines = {{}} }}
function GameTooltip:SetOwner() self.lines = {{}} end
function GameTooltip:AddLine(t) self.lines[#self.lines + 1] = t end
function GameTooltip:AddDoubleLine(l, r) self.lines[#self.lines + 1] = l .. ' = ' .. r end
function GameTooltip:Show() end
function GameTooltip:Hide() end
"""
EXTRA = ("modules/disenchant_data.lua", "modules/disenchant.lua", "modules/sellcheck.lua")


def event(ago, copper, name=None, count=None, item=None, key=ME, more=""):
    fields = [f"at = {NOW - ago}", f"key = '{key}'", "category = 'auction_spend'", f"copper = {copper}"]
    if name: fields.append(f"itemName = '{name}'")
    if count: fields.append(f"count = {count}")
    if item: fields.append(f"itemId = {item}")
    return "{ " + ", ".join(fields) + more + " }"


def saved(events, scan_at="2026-11-07T09:00:00Z", house="Alliance"):
    at = calendar.timegm(time.strptime(scan_at, "%Y-%m-%dT%H:%M:%SZ"))
    return f"""{{ installId = 'abcd-1234', toggles = {{}},
  records = {{ auction_snapshot = {{ {{ scanId = 'a', part = 1, parts = 1, realm = 'Forever', house = '{house}', capturedAt = '{scan_at}',
    items = {{ {{ 2589, 3, 50, 150, 160 }}, {{ 7000, 1, 1, 90000, 100000 }}, {{ 7100, 9, 9, 50000, 60000 }}, {{ 7200, 9, 9, 100, 100 }}, {{ 7201, 9, 9, 200, 200 }} }} }} }} }},
  houseScans = {{ Forever = {{ {house} = {{ scanId = 'a', at = {at} }} }} }},
  scanNames = {{ Forever = {{ [2589] = 'Linen Cloth', [7000] = 'Rare Ring', [7100] = 'Iron Sword', [7200] = 'Twin Charm', [7201] = 'Twin Charm' }} }},
  roster = {{ ['{ME}'] = {{ name = 'Samplechar', realm = 'Forever', class = 'SHAMAN', level = 24, copper = 1 }},
    aaaa0002 = {{ name = 'Otherchar', realm = 'Forever', class = 'MAGE', level = 30, copper = 1 }} }},
  ledger = {{ events = {{ {", ".join(events)} }}, sales = {{}}, daily = {{}} }} }}"""


HELP = """
U = Everloot.Window
assert(U.Open('gold') == true)
g = EverlootWindow.gold
function click(b) b.scripts.OnClick(b) end
function find(name) for _, r in ipairs(g.purchases) do if r.shown and r.item.text == name then return r end end end
function shown() local n = 0; for _, r in ipairs(g.purchases) do if r.shown then n = n + 1 end end; return n end
function copy(t) if type(t) ~= 'table' then return tostring(t) end
  local keys = {}; for k in pairs(t) do keys[#keys + 1] = tostring(k) end; table.sort(keys)
  local out = {}; for _, k in ipairs(keys) do out[#out + 1] = k .. '=' .. copy(t[k] == nil and t[tonumber(k)] or t[k]) end
  return '{' .. table.concat(out, ',') .. '}' end
function short(c) return U.MoneyShort(c) end
function read(from) return Everloot.Purchases.Read(Everloot.Roster.Current(), from) end
before = copy(EverlootDB.ledger)
click(g.tabs.purchases)
"""

EVENTS = [
    event(40 * DAY, 3000, "Iron Sword", 1, 7100),
    event(5 * DAY, 2000, "Linen Cloth", 20),            # an old row, found by its one name
    event(3 * DAY, 700, "Never Scanned", 1),            # an old row no scan names
    event(3 * DAY - 60, 700, "Twin Charm", 1),          # an old row two items share
    event(3 * DAY - 120, 500, "linen", 1),              # part of a name is not the name
    event(2 * DAY, 80000, "Rare Ring", 1, 7000),        # thin: one listed
    event(7200, 40000, "Iron Sword", 1, 7100),          # one piece of gear
    event(3600, 3001, "Linen Cloth", 20, 2589),         # a stack of a material
    event(1800, 900, "Wool Cloth", None, 2589),         # no quantity
    event(1700, 1111, "Linen Cloth", 1, 2589, key="aaaa0002"),
    event(1600, 2222, "Linen Cloth", 1, 2589, more=", ownAlt = true"),
    f"{{ at = {NOW - 1500}, key = '{ME}', category = 'vendor_spend', copper = 333, itemName = 'Linen Cloth', count = 1 }}",
]
lua = fresh(saved(EVENTS), API, extra=EXTRA)
lua.execute(HELP + """
assert(g.tab == 'purchases' and g.pages.purchases.shown and not g.pages.sales.shown)
assert(not g.scopes.account.shown and g.periods.today.shown, 'one character only, with the period buttons')
assert(shown() == 8, 'this character, thirty days, purchases only: ' .. shown())
local first, second, third = g.purchases[1], g.purchases[2], g.purchases[3]
assert(first.item.text == 'Wool Cloth' and second.item.text == 'Linen Cloth' and third.item.text == 'Iron Sword', 'newest first')
-- No quantity: the total only.
assert(first.count.text == '' and first.each.text == '' and first.total.text == short(900) and first.change.text == '')
-- A stack: 3001 for 20 is 150 each; worth 160, 152 after the 5% cut, so 2 more each.
assert(second.count.text == '× 20' and second.each.text == short(150) and second.total.text == short(3001), second.each.text)
assert(second.worth.text:find(short(160), 1, true) == 1 and second.worth.text:find('Nov 7', 1, true), second.worth.text)
assert(second.change.text == short(2), second.change.text)
assert(second.when.text == '11-07 11:00')
assert(third.count.text == '× 1' and third.each.text == short(40000) and third.change.text == short(17000), 'gear: ' .. third.change.text)
-- Old rows go by the whole name of one item, and by nothing else.
local old = g.purchases[8]
assert(old.item.text == 'Linen Cloth' and old.worth.text ~= '' and old.change.text == short(52), old.change.text)
for _, name in ipairs({ 'Never Scanned', 'Twin Charm', 'linen', 'Rare Ring' }) do
  local row = find(name)
  assert(row and row.total.text ~= '' and row.each.text ~= '' and row.worth.text == '' and row.change.text == '', name .. ' has no current price')
  row.scripts.OnEnter(row)
  assert(table.concat(GameTooltip.lines, '|'):find('No current price for this item', 1, true))
end
second.scripts.OnEnter(second)
local tip = table.concat(GameTooltip.lines, '|')
assert(tip:find('Worth now each, your scan Nov 7', 1, true) and tip:find('Estimated change each, after the house cut', 1, true), tip)

-- The summary: every purchase counts in the spending, only the valued ones in what they are worth now.
assert(g.purchaseSummary.text:find('^8 purchases') and g.purchaseSummary.text:find(short(2000 + 700 + 700 + 500 + 80000 + 40000 + 3001 + 900) .. ' spent', 1, true), g.purchaseSummary.text)
assert(g.purchaseWorth.text == 'Worth now ' .. short(160 * 40 + 60000) .. ' for 3 of 8 purchases', g.purchaseWorth.text)
assert(g.purchases.captions.change.text == 'Change (est.)' and g.purchases.captions.each.text == 'Paid each')
local notes = g.purchaseNotes[1].text .. ' ' .. g.purchaseNotes[2].text
for _, words in ipairs({ '90 days', '5,000', 'estimate', 'cannot be matched to later sales' }) do assert(notes:find(words, 1, true), words) end

-- Periods.
click(g.periods.today); assert(shown() == 3, 'today: ' .. shown())
click(g.periods['7d']); assert(shown() == 8, 'seven days: ' .. shown())
click(g.periods.all); assert(shown() == 9, 'all: ' .. shown())
click(g.tabs.sales); assert(g.scopes.account.shown and not g.pages.purchases.shown)
click(g.scopes.account); click(g.tabs.purchases); assert(shown() == 9, 'the account choice adds nobody else here')

-- Reading changed nothing saved and stored no record.
assert(copy(EverlootDB.ledger) == before, 'no saved row changed')
for kind in pairs(EverlootDB.records) do assert(kind == 'auction_snapshot', 'no new record kind: ' .. kind) end

-- A new purchase redraws the open tab; its id is kept, a bad one is not.
Everloot.Ledger.Record(Everloot.Roster.Current(), 'auction_spend', 100, { itemName = 'Linen Cloth', count = 1, itemId = 2589 })
EverlootWindow.views.gold.scripts.OnUpdate(nil, 2)
assert(shown() == 10 and g.purchases[1].total.text == short(100), 'a new purchase shows at once')
local events = EverlootDB.ledger.events
assert(events[#events].itemId == 2589)
Everloot.Ledger.Record(Everloot.Roster.Current(), 'auction_spend', 100, { itemName = 'Linen Cloth', itemId = '2589' })
assert(events[#events].itemId == nil and #events[#events].itemName > 0)

-- The neutral house: its own scan is missing here, so nothing is valued with another house's price.
Everloot.auctionHouseKind = 'Neutral'
local rows, sum = read()
assert(sum.valued == 0 and sum.worth == 0)
EverlootWindow.views.gold.scripts.OnUpdate(nil, 2)
assert(g.purchaseWorth.text == '' and g.purchases[3].worth.text == '', 'another house redraws the tab')
assert(not U.failed)
""")

# The neutral house takes 15%.
lua = fresh(saved(EVENTS, house="Neutral"), API, extra=EXTRA)
lua.execute("Everloot.auctionHouseKind = 'Neutral'" + HELP + """
assert(g.purchases[3].item.text == 'Iron Sword' and g.purchases[3].change.text == short(11000), g.purchases[3].change.text)
-- A loss reads as one: 160 less 15% is 136, 14 below the 150 paid.
assert(g.purchases[2].change.text == short(-14), g.purchases[2].change.text)
""")

# Values three days old are not current, and neither is a scan from the future.
for at in ("2026-11-04T09:00:00Z", "2026-11-09T09:00:00Z"):
    lua = fresh(saved(EVENTS, scan_at=at), API, extra=EXTRA)
    lua.execute(HELP + """
assert(shown() == 8)
for _, row in ipairs(g.purchases) do if row.shown then assert(row.worth.text == '' and row.change.text == '' and row.total.text ~= '') end end
assert(g.purchaseWorth.text == '')
""")

# The tab left open while a price goes out of date: the scan is current for ten more minutes, in the same day.
lua = fresh(saved(EVENTS, scan_at="2026-11-05T12:10:00Z"), API, extra=EXTRA)
lua.execute(HELP + """
local tick = EverlootWindow.views.gold.scripts.OnUpdate
local row = g.purchases[2]
local reads, read = 0, Everloot.Purchases.Read
Everloot.Purchases.Read = function(...) reads = reads + 1; return read(...) end
assert(row.worth.text ~= '' and row.change.text ~= '' and g.purchaseWorth.text ~= '')
now = now + 600; tick(nil, 2)
assert(row.worth.text ~= '' and reads == 0, 'its last current second; nothing is read again')
now = now + 1; tick(nil, 2)
for _, line in ipairs(g.purchases) do if line.shown then assert(line.worth.text == '' and line.change.text == '' and line.total.text ~= '') end end
assert(shown() == 8 and g.purchaseWorth.text == '' and reads == 1, 'gone without touching the page')
tick(nil, 2); tick(nil, 2)
assert(reads == 1, 'once, not again and again')
-- A new scan while the tab is open brings the values back, and newer prices replace them.
local snapshot = EverlootDB.records.auction_snapshot
local function scan(id, value)
  snapshot[#snapshot + 1] = { scanId = id, part = 1, parts = 1, realm = 'Forever', house = 'Alliance',
    capturedAt = date('!%Y-%m-%dT%H:%M:%SZ', now), items = { { 2589, 3, 50, 150, value } } }
  EverlootDB.houseScans.Forever.Alliance = { scanId = id, at = now }
end
scan('b', 260); tick(nil, 2)
assert(row.worth.text:find(short(260), 1, true) == 1, row.worth.text)
now = now + 60; scan('c', 360); tick(nil, 2)
assert(row.worth.text:find(short(360), 1, true) == 1, row.worth.text)
assert(not U.failed)
""")

# The price file finishing its check while the tab is open fills the values in; a day later than it covers they go.
lua = fresh(saved(EVENTS, scan_at="2026-10-01T09:00:00Z"), API, extra=EXTRA)
lua.execute(HELP + """
local tick, file = EverlootWindow.views.gold.scripts.OnUpdate, { status = 'verifying' }
Everloot.OwnScan = function() end
Everloot.PriceFile = function() return file end
Everloot.CommunityPrice = function(_, _, id)
  if file.status == 'ready' and id == 2589 then return { market = 170, quantity = 6, day = '2026-11-05' } end
end
tick(nil, 2)
assert(g.purchases[2].worth.text == '')
file = { status = 'ready', asOf = '2026-11-07' }; tick(nil, 2)
assert(g.purchases[2].worth.text:find(short(170), 1, true) == 1, g.purchases[2].worth.text)
now = now + 12 * 3600; tick(nil, 2)
assert(g.purchases[2].worth.text == '' and g.purchases[2].change.text == '')
""")

# The community file: a current row with enough listed counts and says where it is from; a thin one does not.
lua = fresh(saved(EVENTS, scan_at="2026-10-01T09:00:00Z"), API, extra=EXTRA)
lua.execute(HELP + """
Everloot.OwnScan = function() end
Everloot.PriceFile = function() return { status = 'ready', asOf = '2026-11-07' } end
Everloot.CommunityPrice = function(_, _, id)
  if id == 2589 then return { market = 170, quantity = 6, day = '2026-11-06' } end
  if id == 7100 then return { market = 60000, quantity = 5, day = '2026-11-06' } end
end
local rows = read()
assert(rows[2].worth == 170 and rows[2].day == '2026-11-06' and rows[2].source == 'community prices')
assert(rows[3].worth == nil and rows[3].change == nil, 'five listed is thin')
""")

# No house, an empty ledger and a ledger holding all it keeps.
lua = fresh(saved(EVENTS), API.replace("faction = 'Alliance'", "faction = nil"), extra=EXTRA)
lua.execute(HELP + "local _, sum = read(); assert(shown() == 8 and sum.valued == 0 and not U.failed)")
lua = fresh(saved([]), API, extra=EXTRA)
lua.execute(HELP + """
assert(shown() == 0 and g.purchases.empty.shown and g.purchases.empty.text:find('No auction purchases recorded', 1, true))
assert(g.purchaseSummary.text:find('^0 purchases') and g.purchaseWorth.text == '' and not U.failed)
""")
lua = fresh(saved([event(80 * DAY - i * 60, 100, "Linen Cloth", 1) for i in range(5000)]), API, extra=EXTRA)
lua.execute(HELP + """
click(g.periods.all)
assert(g.purchaseSummary.text:find('^5000 purchases') and g.purchases.down.shown and not g.purchases.up.shown)
click(g.purchases.down); assert(g.purchases.up.shown and shown() == 11)
Everloot.Ledger.Record(Everloot.Roster.Current(), 'auction_spend', 100, { itemId = 2589 })
local _, sum = read()
assert(#EverlootDB.ledger.events == 5000 and sum.count == 5000, 'the oldest row makes room')
""")

# Nothing here writes, uploads, buys or claims to know what happened to a unit.
source = (root / "modules" / "purchases.lua").read_text(encoding="utf-8")
code = re.sub(r"--[^\n]*", "", source)
for word in ("E:Store", "RegisterEvent", "SendAddonMessage", "C_AuctionHouse", "hooksecurefunc"):
    assert word not in code, word
assert not re.search(r"EverlootDB[\w.]*\s*=[^=]", code), "purchases.lua saves nothing"
view = (root / "modules" / "view_gold.lua").read_text(encoding="utf-8")
drawn = view[view.index("local PURCHASE_CAPTIONS"):view.index("local function gphSession")]
assert not re.search(r'"[^"]*\b(sold|kept|used|profit)\b[^"]*"', drawn, re.I)
print("purchases contract: ok")
