"""Run with: python addon/tests/price_chart_contract.py (needs lupa)

An item's price chart (modules/price_chart.lua) and the official post list it marks days from
(modules/official_posts.lua). Every calendar day has its own slot; a day without a price stays empty; public prices and
your own scans are separate points, never joined or averaged; one point or equal prices draw without a division error;
a redraw leaves nothing old behind. The page (modules/auctionmarket.lua) reads one realm and one house, and says in
words what it cannot draw. The post list holds real dates once each, on Blizzard's own site only.
"""
import datetime
import re
from pathlib import Path
from urllib.parse import urlparse

from lupa.lua51 import LuaRuntime

ROOT = Path(__file__).parents[1]
toc = (ROOT / "Everloot.toc").read_text(encoding="utf-8")
order = [toc.index("modules\\" + name) for name in ("prices.lua", "price_chart.lua", "official_posts.lua", "auctionmarket.lua", "auctiontab.lua")]
assert order == sorted(order), "the TOC loads the chart and the posts after prices and before the pages that draw them"

WORLD = """
now, today = 1000000, '2026-12-20'
time = function() return now end
date = function(f) return f == '!%Y-%m-%d' and today or today .. 'T10:00:00Z' end
print = function() end
SlashCmdList = {}
hooksecurefunc = function() end
GetRealmName = function() return 'Forever' end
faction = 'Horde'
UnitFactionGroup = function() return faction, faction end
UnitExists = function() return false end
C_Item = { GetItemInfo = function() return 'Linen Cloth' end }
timers = {}
C_Timer = { After = function(_, f) table.insert(timers, f) end }
function drain() while #timers > 0 do table.remove(timers, 1)() end end

local Frame = {}
Frame.__index = function(_, key) return rawget(Frame, key) or (key:find('^%u') and function() end or nil) end
local function region() return setmetatable({ scripts = {}, points = {}, shown = true }, Frame) end
function Frame:SetScript(name, f) self.scripts[name] = f end
function Frame:SetText(t) self.text = t end
function Frame:SetSize(w, h) self.width, self.height = w, h end
function Frame:SetWidth(w) self.width = w end
function Frame:GetUnboundedStringWidth() return 6 * #(rawget(self, 'text') or '') end
function Frame:SetPoint(point, parent, _, x, y) self.points[point] = { parent = parent, x = x, y = y } end
function Frame:Show() self.shown = true end
function Frame:Hide() local was = self.shown; self.shown = false; if was and self.scripts.OnHide then self.scripts.OnHide(self) end end
function Frame:SetShown(v) if v then self:Show() else self:Hide() end end
function Frame:CreateTexture() return region() end
function Frame:CreateFontString() return region() end
CreateFrame = function() return region() end
GameTooltip = { SetOwner = function(self, owner) self.lines = {}; self.owner = owner end,
  SetText = function(self, t) self.lines[1] = t end,
  AddLine = function(self, t) table.insert(self.lines, t) end,
  AddDoubleLine = function(self, a, b) table.insert(self.lines, a .. ' = ' .. b) end,
  Show = function(self) self.shown = true end, Hide = function(self) self.shown = false end }
function hover(slot)
  slot.scripts.OnEnter(slot)
  return table.concat(GameTooltip.lines, '\\n')
end
"""

lua = LuaRuntime()
lua.execute(WORLD)
for name in ("core.lua", "modules/auctions.lua", "modules/prices.lua", "modules/price_chart.lua", "modules/official_posts.lua",
             "modules/drops.lua", "modules/auctionmarket.lua"):
    lua.execute((ROOT / name).read_text(encoding="utf-8"))

lua.execute("""
local E, C = Everloot, Everloot.PriceChart
E.PriceCoinIcons = function(v) return v .. 'c' end

-- Days: each calendar day once, oldest first, across a month, a leap day and a year.
for _, case in ipairs({ { '2026-12-20', '2026-12-14' }, { '2027-01-03', '2026-12-28' }, { '2028-03-02', '2028-02-25' } }) do
  local m = C.Model(7, nil, nil, nil, case[1])
  assert(#m.slots == 7 and m.slots[1].day == case[2] and m.slots[7].day == case[1], m.slots[1].day)
  for i = 2, 7 do assert(E.DayNumber(m.slots[i].day) == E.DayNumber(m.slots[i - 1].day) + 1, 'no day skipped or repeated') end
  assert(m.count == 0 and m.low == nil and m.high == nil, 'no point, no scale')
end
assert(#C.Model(30, nil, nil, nil, '2026-12-20').slots == 30 and C.Model(7, nil, nil, nil, 'soon') == nil)

local public = { { day = '2026-12-13', price = 9, reporters = 4 }, { day = '2026-12-14', price = 100, reporters = 1 },
  { day = '2026-12-18', price = 300, reporters = 3 }, { day = '2026-12-19', price = 0, reporters = 3 }, { day = '2026-12-21', price = 5, reporters = 3 } }
local own = { { at = '2026-12-18T09:00:00Z', min = 200 }, { at = '2026-12-18T21:30:00Z', min = 220 } }
local posts = { { day = '2026-12-16', label = 'our words', url = 'https://worldofwarcraft.blizzard.com/x' }, { day = '2026-11-01', label = 'old', url = 'x' } }
local m = C.Model(7, public, own, posts, today)
assert(m.count == 4 and m.low == 100 and m.high == 300, 'days outside the window, future days and a zero price are no points')
assert(m.slots[5].public.price == 300 and #m.slots[5].own == 2 and m.slots[5].own[1].min == 200, 'the two sources stay apart on one day')
for _, i in ipairs({ 2, 3, 4, 6, 7 }) do assert(not m.slots[i].public and #m.slots[i].own == 0, 'a gap stays a gap: ' .. i) end

-- Drawing, at a narrow and a wide column: whole points inside the frame, sources side by side, text rows apart.
local f = C.New(CreateFrame())
local function check(model, width)
  local h = C.Draw(f, model, width)
  assert(f.width == width and f.height == h and f.shown)
  local step
  for i, s in ipairs(f.slots) do
    local info = model.slots[i]
    assert(s.shown == (info ~= nil) and s.info == info, 'only this window has slots')
    if info then
      step = step or s.width
      local x = s.points.TOPLEFT.x
      assert(s.width == step and step >= 1 and x >= 0 and x + step <= width, 'slots of one width inside the chart')
      assert(s.public.shown == (info.public ~= nil), 'a point only where a price is')
      for j, p in ipairs(s.own) do assert(p.shown == (info.own[j] ~= nil), 'a scan point only where a scan is') end
      assert(s.post.shown == (#info.posts > 0))
      for _, p in ipairs({ s.public, unpack(s.own) }) do
        if p.shown then
          local at = p.points.BOTTOMLEFT
          assert(at.y == at.y and at.x >= 0 and at.x + p.width <= step and at.y >= 0 and at.y + p.height <= s.height, 'a point stays in its day')
        end
      end
      if s.public.shown and s.own[1] and s.own[1].shown then
        assert(s.public.points.BOTTOMLEFT.x + s.public.width <= s.own[1].points.BOTTOMLEFT.x, 'the sources never cover each other')
      end
    end
  end
  assert(f.high.text == 'Highest ' .. model.high .. 'c' and f.low.text == 'Lowest ' .. model.low .. 'c', 'the scale names both ends in coins')
  assert(f.last.text == 'Today' and f.first.text == E.ShortDay(model.slots[1].day))
  local plotTop = -f.slots[1].points.TOPLEFT.y
  assert(-f.high.points.TOPLEFT.y + 14 <= plotTop and -f.low.points.TOPLEFT.y >= plotTop + f.slots[1].height, 'the scale never sits on the plot')
  assert(f.first.points.TOPLEFT.x + f.first.width <= f.last.points.TOPLEFT.x and f.last.points.TOPLEFT.x + f.last.width <= width)
  for _, pair in ipairs({ { f.publicSwatch, f.publicText }, { f.ownSwatch, f.ownText } }) do
    assert(pair[1].shown == pair[2].shown)
    if pair[2].shown then assert(pair[2].points.TOPLEFT.x + pair[2].width <= width, 'the legend fits') end
  end
  if f.publicText.shown and f.ownText.shown then
    local a, b = f.publicText.points.TOPLEFT, f.ownSwatch.points.TOPLEFT
    assert(b.y < a.y - 10 or b.x >= a.x + f.publicText.width, 'the legend entries never overlap')
  end
end
for _, width in ipairs({ 136, 320, 720 }) do
  check(m, width)
  check(C.Model(30, public, own, posts, today), width)
  check(m, width)  -- fewer days again: the 23 older slots are gone
end
assert(f.slots[5].public.points.BOTTOMLEFT.y > f.slots[5].own[2].points.BOTTOMLEFT.y
  and f.slots[5].own[2].points.BOTTOMLEFT.y > f.slots[5].own[1].points.BOTTOMLEFT.y, 'a higher price sits higher')

-- Tooltips.
local tip = hover(f.slots[1])
assert(tip:find('2026%-12%-14') and tip:find('public price = 100c') and tip:find('1 reporter$'), tip)
tip = hover(f.slots[5])
assert(tip:find('300c') and tip:find('3 reporters') and tip:find('09:00 UTC, lowest price = 200c') and tip:find('21:30 UTC, lowest price = 220c'), tip)
tip = hover(f.slots[3])
assert(tip:find('No price recorded') and tip:find('Official post: our words') and tip:find('https://worldofwarcraft.blizzard.com/x', 1, true), tip)
f.slots[3].scripts.OnLeave(f.slots[3])
assert(not GameTooltip.shown)
hover(f.slots[5]); f.slots[5]:Hide()
assert(not GameTooltip.shown, 'a page that closes under the pointer takes its tooltip along')
f.slots[5]:Show(); hover(f.slots[5]); GameTooltip.shown = true
check(C.Model(7, { { day = today, price = 50, reporters = 3 } }, nil, nil, today), 320)
assert(not GameTooltip.shown and not f.ownText.shown and f.publicText.shown, 'another item: old tooltip, points and legend gone')
check(C.Model(7, nil, { { at = today .. 'T01:00:00Z', min = 7 }, { at = today .. 'T02:00:00Z', min = 7 } }, nil, today), 320)
assert(f.ownText.shown and not f.publicText.shown and f.slots[7].own[1].points.BOTTOMLEFT.y > 20, 'equal prices sit in the middle')
C.Clear(f)
assert(not f.shown and f.slots[1].info == nil)

-- The page: this realm, this house.
E.PriceLines = function() return {}, { status = 'ready' } end
E.PriceMissingNote = function() return 'no price' end
E.DropLines = function() return {} end
E.PublicSources, E.DropSources, E.SourceLines = function() end, function() end, function() return {} end
local function checksum(s)
  local a, b = 1, 0
  for i = 1, #s do a = (a + s:byte(i)) % 65521; b = (b + a) % 65521 end
  return b * 65536 + a
end
local function block(history, sum)
  local data = '2589,40,30,20,400,2026-12-20,3'
  return { data = data, sum = checksum(data), dataAsOf = '2026-12-20T09:00:00Z', history = history, historySum = sum or checksum(history) }
end
local function scan(id, realm, house, at, min)
  return { scanId = id, part = 1, parts = 1, realm = realm, house = house, capturedAt = at, items = { { 2589, 1, 5, min, min } } }
end
EverlootDB = { records = { auction_snapshot = {} } }
local function page(days, settle)
  E:ResetPrices()
  local d = E.AuctionMarket.Details(2589, days)
  if settle ~= false then drain(); d = E.AuctionMarket.Details(2589, days) end
  local out, model = {}, nil
  for _, l in ipairs(d.lines) do out[#out + 1] = l.text or (l.left .. ' ' .. l.right); model = model or l.chart end
  return model, table.concat(out, '\\n'), d
end
EverlootPricesDB = { realms = { ['forever|horde'] = block('2589,2026-12-01,25,3;2589,2026-12-19,40,3'),
  ['forever|alliance'] = block('2589,2026-12-19,999,3'), ['nightslayer|horde'] = block('2589,2026-12-19,888,3') } }
EverlootDB.records.auction_snapshot = { scan('a', 'Forever', 'Horde', '2026-12-20T08:00:00Z', 30),
  scan('b', 'Forever', 'Alliance', '2026-12-20T08:00:00Z', 777), scan('c', 'Nightslayer', 'Horde', '2026-12-20T08:00:00Z', 666) }
local model, said, details = page(7)
assert(model.count == 2 and model.low == 30 and model.high == 40, 'another house or realm never reaches the chart')
assert(details.hasHistory and said:find('Price by day · last 7 days', 1, true), said)
assert(said:find('White marks', 1, true) and said:find(E.OfficialPosts.through, 1, true) and said:find("not a reason for a price", 1, true), said)
assert(said:find("days in Blizzard's hotfix list, checked " .. E.OfficialPosts.from, 1, true)
  and said:find("Other official posts are not checked, so a day without a mark may still have one.", 1, true), said)
assert(not said:find('reporters'), 'the daily rows are said once, in the tooltips')
assert(said:find('Lowest observed price', 1, true), 'the rows of your scans stay')
model = page(30)
assert(model.count == 3 and model.low == 25)

-- A history longer than one checksum slice is still being checked on the first look.
EverlootPricesDB.realms['forever|horde'] = block('2589,2026-12-19,40,3' .. (';765,2026-12-19,40,3'):rep(1200))
model, said = page(7, false)
assert(said:find('Checking the public price file', 1, true) and model.count == 1 and not model.hasPublic, 'while the file is checked only your scan is drawn')
drain()
model, said = page(7)
assert(model.count == 2 and not said:find('Checking', 1, true), 'and the public point joins once it passes')
EverlootPricesDB.realms['forever|horde'] = block('2589,2026-12-19,40,3', 1)
model = page(7)
assert(model.count == 1 and not model.hasPublic, 'a history that fails its check draws nothing')
EverlootDB.records.auction_snapshot = {}
model, said = page(7)
assert(model == nil and said:find('No price to show for the last 7 days', 1, true) and not said:find('White marks', 1, true), said)
EverlootPricesDB.realms['forever|horde'].sum = 1
model, said = page(7)
assert(model == nil, 'a price file that fails its check draws nothing')
""")

# The post list: real dates, once each, inside the range the page states, on Blizzard's own hosts.
listed = lua.eval("Everloot.OfficialPosts")
first, last = datetime.date.fromisoformat(listed["from"]), datetime.date.fromisoformat(listed.through)
days = []
for post in listed.posts.values():
    day = datetime.date.fromisoformat(post.day)
    assert re.fullmatch(r"\d{4}-\d\d-\d\d", post.day) and first <= day <= last, post.day
    url = urlparse(post.url)
    assert url.scheme == "https" and url.hostname in {"worldofwarcraft.blizzard.com", "news.blizzard.com", "us.forums.blizzard.com"}, post.url
    assert post.label.strip(), f"{post.day} needs a label of our own"
    days.append(day)
assert len(days) == len(set(days)), "a day is listed once"
assert not days or max(days) == last, "the page states the last date the list covers"

print("price chart contract: PASS")
