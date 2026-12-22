"""The Everloot window's Market page (view_market.lua): the shared prices, item search, item page and Deals away from
an auctioneer. The real files run in the stub world with the auction house closed, open and closed again. Every page
names its realm and house; another realm's or house's prices never show; a missing price stays in words; Buy controls
exist only at an open house; and nothing here calls the auction house, sends or saves.
"""
import calendar
import window_world
from window_world import fresh

NOW = calendar.timegm((2026, 10, 20, 12, 0, 0))
# Text widths, focus and enabled states, which the Everloot tab's own drawing reads.
window_world.WORLD += """
function Frame.GetStringWidth(self) return 6 * #(rawget(self, 'text') or '') end
function Frame.GetUnboundedStringWidth(self) return 6 * #(rawget(self, 'text') or '') end
function Frame.HasFocus(self) return rawget(self, 'focus') == true end
function Frame.SetHeight(self, h) self.height = h end
function Frame.IsVisible(self) return self.shown == true end
"""
EXTRA = ("modules/shopping.lua", "modules/sellcheck.lua", "modules/auctionmarket.lua", "modules/auction_seen.lua",
         "modules/auctiontab.lua")
VIEW = "modules/view_market.lua"
if VIEW not in window_world.AFTER:
    window_world.AFTER.insert(window_world.AFTER.index("modules/view_gold.lua") + 1, VIEW)

API = """
now = %d
date = function(format, at) return os.date(format, at or now) end
UnitName = function(unit) if unit == 'npc' then return 'Auctioneer' end return 'Samplechar' end
UnitExists = function(unit) return unit == 'player' or (unit == 'npc' and npc ~= nil) end
UnitFactionGroup = function(unit)
  if unit == 'npc' then return npc, npc end
  return faction, faction
end
faction = 'Alliance'
hooks = {}
hooksecurefunc = function(name, f) hooks[name] = f end
ChatEdit_InsertLink = function() end
names = { [3001] = 'Test Arrow', [4001] = 'Test Herb', [4002] = 'Test Weed' }
C_Item = {
  GetItemInfo = function(id) return names[tonumber(id)] end,
  GetItemInfoInstant = function(id) return id, 'Trade Goods', id < 4000 and 'Ammo' or 'Herbs' end,
}
GetItemInfo = C_Item.GetItemInfo
-- Any auction house call the page made would be counted here. Reads made while the house opens are not the page's.
calls = {}
C_AuctionHouse = setmetatable({}, { __index = function(_, key)
  return function() calls[#calls + 1] = key end
end })
C_ChatInfo = { SendAddonMessage = function() calls[#calls + 1] = 'SendAddonMessage' end }

function checksum(s)
  local a, b = 1, 0
  for i = 1, #s do a = (a + s:byte(i)) %% 65521; b = (b + a) %% 65521 end
  return b * 65536 + a
end
function prices(key, rows, asOf)
  EverlootPricesDB = EverlootPricesDB or { realms = {} }
  local data = table.concat(rows, ';')
  EverlootPricesDB.realms[key] = { data = data, sum = checksum(data), dataAsOf = asOf }
end
function snapshot(id, house, at, items)
  table.insert(EverlootDB.records.auction_snapshot, { scanId = id, part = 1, parts = 1, realm = 'Forever', house = house,
    capturedAt = date('!%%Y-%%m-%%dT%%H:%%M:%%SZ', at), items = items })
  EverlootDB.houseScans = EverlootDB.houseScans or {}
  EverlootDB.houseScans.Forever = EverlootDB.houseScans.Forever or {}
  EverlootDB.houseScans.Forever[house or 'Alliance'] = { scanId = id, at = at }
  Everloot.ownScanCache = nil
end
""" % NOW

HELPERS = """
-- One item searched since the scan, as auction_seen.lua keeps it: { id, auctions, quantity, min, value, seenAt }.
function seen(id, at)
  EverlootDB.seenAuctions = { Forever = { Alliance = { [id] = { id, 2, 9, 5000, 5000, at } } } }
end
E, P = Everloot, Everloot.MarketPage
EverlootDB.records = EverlootDB.records or {}
EverlootDB.records.auction_snapshot = EverlootDB.records.auction_snapshot or {}
-- Every line the page shows, headline to footer, one per line.
function page()
  local out = { P.headline.text or '', P.sources.text or '' }
  local pane = P.pane
  if pane.message.shown then out[#out + 1] = pane.message.text or '' end
  if pane.item.shown then out[#out + 1] = pane.item.text or '' end
  if pane.marketGuide.shown then out[#out + 1] = pane.marketGuide.text or '' end
  for i = 1, pane.used do
    for key, part in pairs(pane.rows[i]) do
      if type(part) == 'table' and rawget(part, 'text') and rawget(part, 'shown') then out[#out + 1] = tostring(part.text) end
      if key == 'action' and part.shown and part.detail and part.detail.shown then out[#out + 1] = tostring(part.detail.text) end
    end
  end
  out[#out + 1] = P.footer.text or ''
  -- Coin icons as letters, so an amount reads "77g 0s 0c".
  return (table.concat(out, '\\n'):gsub('|T[^|]-UI%-(%a)%a+Icon[^|]*|t', string.lower))
end
function has(words) return page():find(words, 1, true) ~= nil end
function expect(words) assert(has(words), 'the page should say "' .. words .. '":\\n' .. page()) end
function refuse(words) assert(not has(words), 'the page should not say "' .. words .. '":\\n' .. page()) end
-- A missing price is never an amount of nothing: no line is "0c" or "0s 0c" alone.
function noZero()
  for line in page():gmatch('[^\\n]+') do
    assert(not line:find('^%s*[0sg ]*0c%s*$') , 'a zero price: ' .. page())
  end
end
function action(words)
  for i = 1, P.pane.used do
    local row = P.pane.rows[i]
    if row.clickable and (row.action.text or ''):find(words, 1, true) then return row.action end
  end
end
function press(words)
  local button = assert(action(words), 'no control says "' .. words .. '":\\n' .. page())
  button.scripts.OnClick(button)
end
function find(value) P.box:SetText(value); P.find.scripts.OnClick(P.find) end
function tick()
  for _, f in ipairs(created) do if f == P.pane.parent then f.scripts.OnUpdate(f, 0.6) end end
end
function where(house) expect('Forever · ' .. house .. ' Auction House') end
function openHouse(who)
  npc = who
  if not AuctionHouseFrame then CreateFrame('Frame', 'AuctionHouseFrame') end
  AuctionHouseFrame.shown = true
  fire('AUCTION_HOUSE_SHOW')
end
"""


def world(setup: str = "", faction: str = "Alliance", saved: str = "nil"):
    lua = fresh(saved, API + f"faction = {faction}" if faction == "nil" else API + f"faction = '{faction}'", extra=EXTRA)
    lua.execute(HELPERS)
    lua.execute(setup)
    lua.execute("E:ResetPrices()")
    return lua


# id, market, min, seven-day, quantity, day, reporters. The Horde file holds an item and price no Alliance page may show.
FILES = """
prices('forever|alliance', { '3001,10000,9000,10000,50,2026-10-20,3', '4001,20000,9000,20000,60,2026-10-16,3' }, '2026-10-20T11:00:00Z')
prices('forever|horde', { '3001,770000,770000,770000,70,2026-10-20,3', '4002,880000,880000,880000,90,2026-10-20,3' }, '2026-10-20T11:00:00Z')
prices('crusader strike|alliance', { '4002,990000,990000,990000,90,2026-10-20,3' }, '2026-10-20T11:00:00Z')
"""
SCANS = """
snapshot('h1', 'Horde', now - 60, { { 4002, 1, 5, 660000, 660000 } })
snapshot('a1', 'Alliance', now - 3600, { { 3001, 2, 5, 5000, 5000 }, { 4001, 1, 5, 8000, 8000 } })
"""

# The auction house closed: every page, its place and its age.
lua = world(FILES + SCANS)
lua.execute("""
SlashCmdList.EVERLOOT('market')
tick(); drain(); tick()
where('Alliance'); expect("your faction's house; you are not at an auctioneer")
expect('Shared prices as of Oct 20'); expect('your scan, Oct 20 11:00 UTC'); refuse('(old) ·')
expect('Test Arrow'); expect('Test Herb'); refuse('Test Weed'); refuse('77g'); refuse('88g'); refuse('99g')

-- Sorts and categories.
local before = P.order
press('Sort')
assert(P.order ~= before, 'the sort control changes the order')
P.buttons.categories.scripts.OnClick()
where('Alliance'); expect('Categories · Alliance'); expect('Herbs')
press('Herbs')
assert(P.view == 'table' and P.filter == 'Herbs')
expect('Test Herb'); refuse('Test Arrow')
P.buttons.table.scripts.OnClick()
expect('Test Arrow')

-- An item by ID, link and name.
find('4001')
assert(P.view == 'item' and P.item == 4001)
where('Alliance'); expect('Test Herb'); expect('2g 0s 0c'); expect('STALE: newest public day 2026-10-16 is 4 days old')
assert(P.back.shown)
P.back.scripts.OnClick()
assert(P.view == 'table' and not P.back.shown)
find('|cffffffff|Hitem:3001::::::::1:::::|h[Test Arrow]|h|r')
assert(P.view == 'item' and P.item == 3001)
find('herb')
assert(P.view == 'table'); expect('Test Herb'); refuse('Test Arrow')
find('')
expect('Test Arrow')

-- An item with prices only at the other house: words, never that price and never zero.
find('4002')
expect('Test Weed'); where('Alliance')
refuse('88g'); refuse('66g'); refuse('99g'); noZero()

-- Deals away from the house: listed, with no Buy.
SlashCmdList.EVERLOOT('deals')
assert(P.view == 'deals', 'deals opens on this page')
where('Alliance'); expect('Deals · Alliance'); expect('Test Arrow'); expect('50% under')
for _, view in ipairs({ 'table', 'categories', 'deals' }) do
  P.buttons[view].scripts.OnClick()
  for i = 1, P.pane.used do
    local row = P.pane.rows[i]
    if row.clickable then
      local label = (row.action.text or ''):lower()
      for _, word in ipairs({ 'in buy', 'scan', 'sell', 'cancel', 'bid', 'post' }) do
        assert(not label:find(word, 1, true), 'a control away from the house: ' .. label)
      end
    end
  end
end
find('3001'); assert(not action('Open in Buy'), 'no Buy control away from the house')

-- A shift-clicked link goes into the box only while it has focus, with the auction tab not built.
P.box.text = ''
hooks.ChatEdit_InsertLink('|Hitem:3001|h[Test Arrow]|h')
assert(P.box.text == '')
P.box.focus = true
hooks.ChatEdit_InsertLink('|Hitem:3001|h[Test Arrow]|h')
assert(P.box.text:find('item:3001', 1, true), 'the link goes in the box')
P.box.focus = false
assert(#calls == 0, 'the closed house was called: ' .. table.concat(calls, ', '))
""")

# Saved data is the same after every page, search and Deals visit.
lua.execute("""
local function dump(v, seen)
  if type(v) ~= 'table' then return tostring(v) end
  local keys = {}
  for k in pairs(v) do keys[#keys + 1] = tostring(k) end
  table.sort(keys)
  local out = {}
  for _, k in ipairs(keys) do out[#out + 1] = k .. '=' .. dump(v[k] == nil and v[tonumber(k)] or v[k]) end
  return '{' .. table.concat(out, ',') .. '}'
end
local before = dump(EverlootDB)
for _, view in ipairs({ 'table', 'categories', 'deals' }) do P.buttons[view].scripts.OnClick() end
find('4001'); find('arrow'); find('')
tick()
assert(dump(EverlootDB) == before, 'the page saves nothing')
""")

# The house opens and closes with the page up: the Buy control and the headline follow, without an error.
lua.execute("""
find('3001')
assert(not action('Open in Buy'))
openHouse('Alliance'); tick()
where('Alliance'); expect('the house you are at')
assert(E.AuctionTab.house, 'the Everloot tab is attached')
assert(action('Open in Buy'), 'the open house offers Buy:\\n' .. page())
local asked
local real = E.AuctionTab.OpenInBuy
E.AuctionTab.OpenInBuy = function(want) asked = want; return true end
calls = {}
press('Open in Buy')
assert(asked.itemId == 3001 and asked.want == 1 and asked.name == 'Test Arrow')
assert(#calls == 0, 'the page itself calls nothing: ' .. table.concat(calls, ', '))
P.buttons.deals.scripts.OnClick()
assert(action('in Buy'), 'a deal offers Buy at the open house')
-- A control drawn at the house and clicked after it closed does nothing.
local stale = action('in Buy').scripts.OnClick
asked = nil
fire('AUCTION_HOUSE_CLOSED')
stale()
assert(asked == nil, 'a stale Buy control does nothing')
tick()
assert(not action('in Buy'), 'closing the house removes Buy')
expect('you are not at an auctioneer')
E.AuctionTab.OpenInBuy = real

-- An auctioneer of the other faction: that house's own prices, and no Alliance ones.
openHouse('Horde'); tick(); drain(); tick()
P.buttons.table.scripts.OnClick(); drain(); tick()
where('Horde'); expect('Test Weed'); refuse('Test Herb')
fire('AUCTION_HOUSE_CLOSED'); tick(); tick()
where('Alliance'); refuse('Test Weed')

-- The open auctioneer's faction cannot be read on a named realm: your faction's house, and the page says which it is.
openHouse(SECRET); SECRET[SECRET] = true
E.auctionHouseKind = nil; tick()
where('Alliance'); expect('could not read the one you are at'); refuse('· the house you are at')
fire('AUCTION_HOUSE_CLOSED'); tick(); where('Alliance')
""")

# Runs only while shown: the check lives on the page's own frame, which the window hides.
lua.execute("""
local seen = 0
local real = E.CurrentAuctionMarket
E.CurrentAuctionMarket = function() seen = seen + 1; return real() end
P.pane.parent.scripts.OnUpdate(P.pane.parent, 0.1)
assert(seen == 0, 'it does not look on every frame')
E.CurrentAuctionMarket = real
""")

# Deals off: the command says so as it does now, and the page has no Deals.
lua.execute("""
SlashCmdList.EVERLOOT('deals off')
printed = {}
SlashCmdList.EVERLOOT('deals')
assert(said('off'), 'deals says it is off')
tick()
assert(P.view ~= 'deals' and not P.buttons.deals.shown, 'Deals is gone from the page')
SlashCmdList.EVERLOOT('deals on'); tick()
assert(P.buttons.deals.shown)
""")

# A Horde character reads the Horde house, and an unknown faction reads none.
lua = world(FILES + SCANS, "Horde")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
where('Horde'); expect('Test Weed'); refuse('Test Herb')
""")
lua = world(FILES + SCANS, "nil")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('could not read which auction house is yours'); refuse('Test')
""")

# A client that hides the realm: an open house that cannot be read has no house and so no prices.
lua = world(FILES)
lua.execute("""
WOW_PROJECT_CAMELOT, WOW_PROJECT_ID = 20, 20
GetCurrentRegion = function() return 1 end
Enum.GameRule = { PvPRuleset = 1, RPRuleset = 2, HardcoreRuleset = 3 }
C_GameRules = { IsGameRuleActive = function(rule) return rule == 1 end }
GetRealmName = function() return nil end
prices('forever us pvp|alliance', { '3001,10000,9000,10000,50,2026-10-20,3' }, '2026-10-20T11:00:00Z')
E:ResetPrices()
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('Forever US PvP · Alliance Auction House'); expect('Test Arrow')
E.auctionHouseOpen, E.auctionHouseKind = true, nil; tick()
expect('could not read which auction house is yours'); refuse('Test Arrow'); assert(not action('in Buy'))
E.auctionHouseOpen = false; tick()
expect('Forever US PvP · Alliance Auction House')
""")

# No price file and no scan: the page explains how to get prices, on every page that lists them.
lua = world()
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
where('Alliance'); expect('Refresh prices'); expect('Scan prices'); expect('No shared prices for this house'); expect('no scan of this house')
for _, view in ipairs({ 'categories', 'deals', 'table' }) do
  P.buttons[view].scripts.OnClick(); expect('Refresh prices'); noZero()
end
find('3001'); expect('Test Arrow'); noZero()
assert(#calls == 0)
""")

# A failed price file is said, not read.
lua = world(FILES + "EverlootPricesDB.realms['forever|alliance'].sum = 1")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('The price file failed its check'); refuse('Test Arrow')
""")

# A search after the scan never moves the scan's own time, and is named with its own; Deals reads the same way.
lua = world(FILES + SCANS)
lua.execute("""
seen(3001, now - 60)
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('your scan, Oct 20 11:00 UTC · latest search Oct 20 11:59 UTC'); refuse('your scan, Oct 20 11:59')
P.buttons.deals.scripts.OnClick()
expect('your scan ' .. date('%H:%M', now - 3600)); refuse('your scan ' .. date('%H:%M', now - 60))
""")
# The scan's age is judged by the scan, the search's by the search.
lua = world("""
prices('forever|alliance', { '3001,10000,9000,10000,50,2026-10-20,3' }, '2026-10-20T11:00:00Z')
snapshot('a1', 'Alliance', now - 5 * 86400, { { 3001, 2, 5, 5000, 5000 } })
""")
lua.execute("""
seen(3001, now - 60)
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('your scan, Oct 15 12:00 UTC (old) · latest search Oct 20 11:59 UTC'); refuse('11:59 UTC (old)')
""")

# Zero in the file or in a scan means no such price: the table and the item page both say so, from the same rows.
lua = world("""
prices('forever|alliance', { '3001,10000,0,0,50,2026-10-20,3' }, '2026-10-20T11:00:00Z')
snapshot('a1', 'Alliance', now - 3600, { { 3001, 2, 5, 0, 0 } })
""")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('Test Arrow'); expect('No ask'); noZero()
press('Test Arrow')
assert(P.view == 'item')
expect('Min buyout'); expect('no ask'); expect('Historical'); expect('unrecorded'); noZero()
for _, line in ipairs((Everloot.PriceLines('Forever', 3001))) do
  assert(not line.text:find('[^s] 0c') and line.copper ~= 0 and not (line.buyout and line.buyout.value == 0), line.text)
end
""")

# Old data is marked by the two-day rule, and a partial scan says so.
lua = world("""
prices('forever|alliance', { '3001,10000,9000,10000,50,2026-10-10,3' }, '2026-10-10T11:00:00Z')
snapshot('a1', 'Alliance', now - 5 * 86400, { { 3001, 2, 5, 5000, 5000 } })
""")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('Shared prices as of Oct 10 (old)'); expect('your scan, Oct 15 12:00 UTC (old)')
""")

# A scan that did not record its house is never shown as this house's, and Deals will not use it.
lua = world("""
snapshot('x1', nil, now - 60, { { 3001, 2, 5, 5000, 5000 } })
prices('forever|alliance', { '3001,10000,9000,10000,50,2026-10-20,3' }, '2026-10-20T11:00:00Z')
""")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('did not record its auction house')
P.buttons.deals.scripts.OnClick()
expect("Deals can't compare it"); refuse('Test Arrow')
""")

# A long price file is cut to a fixed number of rows and says so.
lua = world("""
local rows = {}
for i = 1, 400 do names[3000 + i] = 'Long ' .. i; rows[i] = (3000 + i) .. ',100,90,95,' .. i .. ',2026-10-20,3' end
prices('forever|alliance', rows, '2026-10-20T11:00:00Z')
""")
lua.execute("""
SlashCmdList.EVERLOOT('market'); drain(); tick()
expect('Long 400')
assert(P.pane.used <= 60, 'the list is limited: ' .. P.pane.used)
""")

# Bare /everloot is not this page's.
lua.execute("""
P.view = 'categories'
printed = {}
SlashCmdList.EVERLOOT('')
assert(P.view == 'categories' and #printed > 0, 'bare /everloot is unchanged')
""")
print("market page contract: pages, places, ages, other houses, no prices, Deals off, open and closed house: ok")
