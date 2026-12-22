"""Run with: uv run --with lupa --with jsonschema python addon/tests/market_contract.py

The Forever auction house (C_AuctionHouse): a full scan the player starts, read in chunks, summarised
per item, stored as auction_snapshot parts; prices in tooltips from the player's own scan and from
the companion's checksummed EverlootPrices file.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime


lua = LuaRuntime()
lua.execute("""
now = 1000000
time = function() return now end
date = function() return '2026-10-20T10:00:00Z' end
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
function said(pattern) for _, p in ipairs(printed) do if string.find(p, pattern) then return true end end return false end
SlashCmdList = {}
local function newFrame(kind, name, parent)
  return {
    kind = kind, name = name, parent = parent,
    RegisterEvent = function() end,
    SetScript = function(self, script, f) self.scripts = self.scripts or {}; self.scripts[script] = f; if script == 'OnEvent' then self.onEvent = f end end,
    HookScript = function(self, _, f) self.hooks = self.hooks or {}; table.insert(self.hooks, f) end,
    SetSize = function() end, SetPoint = function() end,
    SetText = function(self, t) self.text = t end,
    SetEnabled = function(self, enabled) self.enabled = enabled end,
  }
end
CreateFrame = newFrame
function fire(event, arg1) for _, hook in ipairs(Everloot.frame.hooks or {}) do hook(nil, event, arg1) end end

-- C_Timer runs nothing by itself: the test drains it, so chunking is visible.
timers = {}
C_Timer = { After = function(seconds, f) table.insert(timers, { seconds = seconds, f = f }) end }
-- Counts the chunk and retry steps; the scan's own give-up timer (90 s) fires too but is not a step.
function drain() local n = 0; while #timers > 0 do local t = table.remove(timers, 1); if t.seconds < 10 then n = n + 1 end; t.f() end return n end
function stepsPending() local n = 0; for _, t in ipairs(timers) do if t.seconds < 10 then n = n + 1 end end return n end

-- Nothing may ever buy, bid or post: every such API is a trap that records the call.
forbidden = {}
local function trap(name) return function() forbidden[#forbidden + 1] = name end end
for _, name in ipairs({ 'PostItem', 'PostCommodity', 'PlaceBid', 'StartCommoditiesPurchase', 'ConfirmCommoditiesPurchase', 'CancelAuction', 'CancelCommoditiesPurchase', 'BuyoutItem' }) do
  _G['trapped_' .. name] = trap(name)
end
for _, name in ipairs({ 'PlaceAuctionBid', 'StartAuction', 'PostAuction', 'CancelAuction', 'ClickAuctionSellItemButton' }) do
  _G[name] = trap(name)
end

GetRealmName = function() return 'Forever' end
-- An Alliance character: community prices are read from the Alliance house of the realm. No auctioneer unit is
-- readable here (no UnitExists), so these scans record their faction but not their house.
UnitFactionGroup = function() return 'Alliance', 'Alliance' end

-- Replicate rows: name, texture, count, quality, usable, level, levelType, minBid, minIncrement,
-- buyoutPrice, bidAmount, highBidder, bidderFullName, owner, ownerFullName, saleStatus, itemID, hasAllInfo
rows = {}
function row(itemID, count, buyout, hasAllInfo) table.insert(rows, { itemID = itemID, count = count, buyout = buyout, hasAllInfo = hasAllInfo }) end
-- Linen: 20 @100, 10 @150, 30 @200, 40 @300 -> 100 units; a quarter is 25 units: 20@100 + 5@150 = 110 each.
row(2589, 20, 2000, true); row(2589, 10, 1500, true); row(2589, 30, 6000, true); row(2589, 40, 12000, true)
row(2592, 5, 0, true)        -- bid-only: no buyout
row(765, 0, 100, true)       -- bad stack size
row(777, 5, 3, true)         -- buyout below the stack size: under 1 copper a unit, not a price
row(nil, nil, nil, true)     -- no item, complete: skipped
row(nil, nil, nil, false)    -- not loaded yet: read again later
for id = 10001, 11200 do row(id, 1, 50, true) end   -- 1,200 more items: two snapshot parts
loadedLater = false
replicateCalls = 0
C_AuctionHouse = {
  PostItem = trap('C_AuctionHouse.PostItem'), PostCommodity = trap('C_AuctionHouse.PostCommodity'),
  PlaceBid = trap('C_AuctionHouse.PlaceBid'), StartCommoditiesPurchase = trap('C_AuctionHouse.StartCommoditiesPurchase'),
  ConfirmCommoditiesPurchase = trap('C_AuctionHouse.ConfirmCommoditiesPurchase'), CancelAuction = trap('C_AuctionHouse.CancelAuction'),
  ReplicateItems = function() replicateCalls = replicateCalls + 1 end,
  GetNumReplicateItems = function() return #rows end,
  GetReplicateItemInfo = function(i)
    local r = rows[i]
    if r.hasAllInfo == false and loadedLater then return 'Silk', 1, 2, 1, true, 1, 0, 0, 0, 900, 0, false, nil, nil, nil, 0, 4306, true end
    return nil, 1, r.count, 1, true, 1, 0, 0, 0, r.buyout, 0, false, nil, nil, nil, 0, r.itemID, r.hasAllInfo
  end,
}

tooltipCalls = {}
Enum = { TooltipDataType = { Item = 0 } }
TooltipDataProcessor = { AddTooltipPostCall = function(kind, f) table.insert(tooltipCalls, { kind = kind, f = f }) end }
function tooltipFor(itemId)
  local tip = { lines = {} }
  tip.AddLine = function(self, text) table.insert(self.lines, text) end
  for _, c in ipairs(tooltipCalls) do c.f(tip, { id = itemId }) end
  return table.concat(tip.lines, '\\n')
end
""")
root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\prices.lua" in toc, "prices module must be in the TOC"
assert "EverlootPrices" in toc, "the companion's prices addon must load first"
for file in ["core.lua", "modules/auctions.lua", "modules/prices.lua", "modules/drops.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))

lua.execute("""
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
EverlootDB.toggles.auctions = true
Everloot:InitModules()
Everloot:InitModules()
assert(#tooltipCalls == 1, 'tooltips are hooked once, however often modules start')

-- Nothing scans without the auction house open.
SlashCmdList.EVERLOOT('scan')
assert(replicateCalls == 0 and said('open the auction house'), 'scan needs the auction house open')

-- The button appears on the auction house frame once Blizzard's UI loads.
AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
fire('ADDON_LOADED', 'Blizzard_AuctionHouseUI')
fire('AUCTION_HOUSE_SHOW')
local button = Everloot.scanButton
assert(button and button.parent == AuctionHouseFrame and button.text == 'Scan prices' and button.enabled, 'scan button on the auction house frame')

button.scripts.OnClick()
assert(replicateCalls == 1, 'a click starts one full scan')
button.scripts.OnClick()
assert(replicateCalls == 1 and said('already running'), 'one scan at a time')

fire('REPLICATE_ITEM_LIST_UPDATE')
assert(stepsPending() == 1, 'rows are read in chunks across frames')
loadedLater = true
local steps = drain()
assert(steps == 2, 'two more steps (rows 1001-1208, then the retry of the unloaded row); got ' .. steps)

local parts = EverlootDB.records.auction_snapshot
assert(parts and #parts == 2, 'a 1,202-item scan is stored as 2 parts; got ' .. tostring(parts and #parts))
assert(parts[1].part == 1 and parts[2].part == 2 and parts[1].parts == 2 and parts[1].scanId == parts[2].scanId)
assert(parts[1].realm == 'Forever' and parts[1].capturedAt == '2026-10-20T10:00:00Z' and parts[1].eventId)
assert(#parts[1].items == 1000 and #parts[2].items == 202, 'parts hold at most 1,000 items')
local found = {}
for _, p in ipairs(parts) do for _, t in ipairs(p.items) do found[t[1]] = t end end
local linen = found[2589]
assert(linen[2] == 4 and linen[3] == 100 and linen[4] == 100 and linen[5] == 110,
  'linen: 4 auctions, 100 units, min 100, value 110; got ' .. table.concat(linen, ','))
assert(found[4306] and found[4306][4] == 450, 'the unloaded row is read on retry, per unit (900 / 2)')
assert(not found[2592] and not found[765], 'bid-only and zero-count rows are skipped')
assert(not found[777], 'a buyout below its stack size (0 copper a unit) is dropped, never stored')
assert(said('1202 items'), 'the scan reports what it stored')

-- A user can start a new scan in the same second, and its parts share a fresh scan identity.
local previousScanId = parts[1].scanId
SlashCmdList.EVERLOOT('scan')
assert(replicateCalls == 2, 'a second user click can start a fresh scan')
fire('REPLICATE_ITEM_LIST_UPDATE')
drain()
assert(#parts == 4 and parts[3].scanId ~= previousScanId and parts[3].scanId == parts[4].scanId,
  'same-second scans have distinct group ids and matching part ids')

-- Closing the house stops a scan that is in progress.
SlashCmdList.EVERLOOT('scan')
assert(replicateCalls == 3)
fire('AUCTION_HOUSE_CLOSED')
assert(said('auction house closed'))
fire('REPLICATE_ITEM_LIST_UPDATE')
assert(stepsPending() == 0, 'a stopped scan reads nothing')

-- Only the last 3 scans per realm stay in SavedVariables.
for k = 1, 3 do
  now = now + 901
  fire('AUCTION_HOUSE_SHOW')
  SlashCmdList.EVERLOOT('scan')
  fire('REPLICATE_ITEM_LIST_UPDATE')
  drain()
end
local scans = {}
for _, p in ipairs(EverlootDB.records.auction_snapshot) do scans[p.scanId] = true end
local count = 0
for _ in pairs(scans) do count = count + 1 end
assert(count == 3, 'three scans kept; got ' .. count)
assert(Everloot:Status():find('auction_snapshot'), 'status counts the snapshot rows')
""")

# The player's own latest scan shows in tooltips; community prices come from the companion's golden
# file (addon/tests/fixtures/EverlootPrices.lua, regenerated by companion/scripts/write-prices-fixture.ts)
# and show only with a valid checksum.
lua.execute("""
local own = tooltipFor(2589)
assert(own:find('Your scan: min 1s 0c') and own:find('value 1s 10c') and own:find('100 listed · under 1 h ago'), own)
assert(own:find('under 1 h ago · house not recorded'), 'a scan whose auctioneer was not read says its house is unknown: ' .. own)
assert(not own:find('Alliance house'), 'an own scan is not the community price: ' .. own)
assert(tooltipFor(424242) == '', 'no line for an item with no price')
tripped = false
os = { execute = function() tripped = true end }
""")
lua.execute((Path(__file__).parent / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("""
assert(not tripped, 'loading prices must never run code')
Everloot:ResetPrices()
local both = tooltipFor(2589)
assert(both:find('Everloot market 2s 5c') and both:find('min 2s 0c') and both:find('historical 1s 90c'), both)
assert(both:find('3 reporters'), both)
assert(both:find('Everloot market 2s 5c · per unit · Alliance house\\n  min 2s 0c\\n  historical 1s 90c\\n', 1, true),
  'the community prices say their unit and scope, with min and historical under them: ' .. both)
assert(both:find('Your scan: min 1s 0c') and not both:find('Your scan[^\\n]*Alliance house'), 'the own scan keeps its own label: ' .. both)
assert(not both:find('9s 0c'), 'the Horde house of the same realm is another market, never shown to an Alliance character: ' .. both)
local originalSources, originalDrops = Everloot.SourceLines, Everloot.DropLines
Everloot.SourceLines = function() error('compact and off must not read source details') end
Everloot.DropLines = function() error('compact and off must not read drop details') end
EverlootDB.tooltip = 'compact'
local compact = tooltipFor(2589)
assert(compact:find('AH low (scan) · house not recorded: 1s 0c', 1, true) < compact:find('Everloot market 2s 5c', 1, true),
  'compact leads with the lowest buyout, says its house is unknown and keeps the market estimate separate')
local thin = tooltipFor(765)
assert(thin:find('AH low (shared)', 1, true) and not thin:find('market unrecorded', 1, true),
  'a thin listing still has its known minimum in the compact tooltip')
assert(#compact < #both and not compact:find('historical') and not compact:find('  value'), 'compact drops extra price lines')
EverlootDB.tooltip = 'off'
assert(tooltipFor(2589) == '', 'off draws no Everloot tooltip lines')
Everloot.SourceLines, Everloot.DropLines = originalSources, originalDrops
EverlootDB.tooltip = 'full'
assert(tooltipFor(2589) == both, 'full restores the original tooltip')
local herb = tooltipFor(765)
assert(herb:find('market unrecorded'), 'a null market value is unrecorded, never zero: ' .. herb)
assert(herb:find('Alliance house'), 'a thin or unrecorded row still says its house: ' .. herb)

EverlootPricesDB.realms['forever|alliance'].sum = 1
Everloot:ResetPrices()
printed = {}
local tampered = tooltipFor(2589)
assert(not tampered:find('Everloot market') and tampered:find('Your scan'), 'a failed checksum hides community prices only')
assert(said('checksum'), 'a failed checksum is reported')
""")
# A scan whose REPLICATE_ITEM_LIST_UPDATE never fires does not stay stuck: it times out, clears, and
# gives the cooldown back.
lua.execute("""
fire('AUCTION_HOUSE_SHOW')
now = now + 901
local before = replicateCalls
local lastScanAt = EverlootDB.lastScanAt
SlashCmdList.EVERLOOT('scan')
assert(replicateCalls == before + 1)
SlashCmdList.EVERLOOT('scan')
assert(said('already running'), 'while waiting, a scan is running')
local giveUp
for _, t in ipairs(timers) do if t.seconds == Everloot.SCAN_WAIT_SECONDS then giveUp = t end end
assert(giveUp and giveUp.seconds == 90, 'a give-up timer is set when the scan starts')
printed = {}
drain()
assert(said('sent no data'), 'the timeout says what happened')
assert(EverlootDB.lastScanAt == lastScanAt, 'the cooldown is refunded')
SlashCmdList.EVERLOOT('scan')
assert(replicateCalls == before + 2, 'the player can scan again at once')
-- Data that arrives in time is not cut off by the old timer.
fire('REPLICATE_ITEM_LIST_UPDATE')
drain()
assert(EverlootDB.lastScans.Forever.at == now, 'the second scan finished and was recorded')
""")


# Community prices: a stale file is marked, thin items say so, and a large file is checked a slice per frame.
lua.execute((Path(__file__).parent / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("""
Everloot:ResetPrices()
date = function() return '2026-10-30T10:00:00Z' end
local stale = tooltipFor(2589)
assert(stale:find('STALE') and stale:find('2026%-10%-20'), 'prices ten days old are marked stale: ' .. stale)
date = function() return '2026-10-21T10:00:00Z' end
local fresh = tooltipFor(2589)
assert(not fresh:find('price file built') and not fresh:find('STALE'), 'prices from yesterday are not stale: ' .. fresh)
assert(not fresh:find('fetched'), 'the file date is when the file was built, not when it was fetched: ' .. fresh)
date = function() return '2026-10-20T10:00:00Z' end
assert(Everloot.DayNumber('1970-01-01') == 0 and Everloot.DayNumber('2000-03-01') == 11017 and Everloot.DayNumber('2026-10-20') - Everloot.DayNumber('2026-10-19') == 1)
assert(Everloot.DayNumber('nope') == nil)

-- A thin item with no market value says so.
local rowsText = {}
for id = 1, 3000 do rowsText[#rowsText + 1] = string.format('%d,%s,%d,%d,%d,2026-10-20,3', id, (id == 2 and '' or '500'), 400, 450, (id == 2 and 2 or 50)) end
local data = table.concat(rowsText, ';')
EverlootPricesDB.realms['bigrealm|alliance'] = { dataAsOf = '2026-10-20T06:30:00.000Z', data = data, sum = Everloot.Adler32(data) }
GetRealmName = function() return 'Bigrealm' end
Everloot:ResetPrices()
timers = {}
assert(#data > 40000, 'the file is large enough to need several frames: ' .. #data)
local first = tooltipFor(7)
assert(first == '', 'until the checksum has passed nothing is shown')
assert(#timers >= 1 and timers[1].seconds == 0, 'the checksum continues on the next frame')
local frames = drain()
assert(frames == math.ceil(#data / 20000) - 1, 'one slice per frame: ' .. frames)
local ready = tooltipFor(7)
assert(ready:find('Everloot market 5s 0c') and ready:find('50 listed'), ready)
local absent = tooltipFor(3001)
assert(not absent:find('Everloot market') and absent:find('Not in the local price file'), 'an id that is not in a full file is not in the file, and 7 does not match 70 or 17: ' .. absent)
assert(not absent:find('No price on'), 'a full file cannot say the item has no public price: ' .. absent)
local thin = tooltipFor(2)
assert(thin:find('unrecorded %(thin%)'), thin)

-- A tampered large file never shows, and is reported once checked.
EverlootPricesDB.realms['bigrealm|alliance'].sum = 5
Everloot:ResetPrices()
printed = {}
tooltipFor(7); drain()
local refused = tooltipFor(7)
assert(said('checksum') and not refused:find('Everloot market') and refused:find('Community prices failed their checksum'), 'a large file with a bad checksum is refused, and says so: ' .. refused)
GetRealmName = function() return 'Forever' end
Everloot:ResetPrices()
-- A file below the cap that lacks the item has no public price for it: the usual short line.
assert(tooltipFor(424242):find('No price on Forever yet'), 'a small file that lacks the item has no price for it')
""")

# The file's build time and the item's own newest day are different facts: a freshly built file can hold an
# old item, and an old file a current one. Each is judged on its own, against today's UTC date.
lua.execute("""
local function priceFile(asOf, day)
  local data = '2589,205,200,190,40,' .. day .. ',3'
  EverlootPricesDB = { realms = { ['forever|alliance'] = { dataAsOf = asOf, data = data, sum = Everloot.Adler32(data) } } }
  Everloot:ResetPrices()
  return tooltipFor(2589)
end
date = function() return '2026-10-30T10:00:00Z' end
local oldItem = priceFile('2026-10-30T09:50:00.000Z', '2026-10-20')
assert(oldItem:find('STALE') and oldItem:find('2026%-10%-20') and oldItem:find('10 days'), 'a new file does not freshen an old item: ' .. oldItem)
assert(not oldItem:find('price file built') and not oldItem:find('OLD FILE'), 'the file itself is new: ' .. oldItem)
assert(oldItem:find('Everloot market 2s 5c'), 'a stale item keeps its numbers: ' .. oldItem)
local oldFile = priceFile('2026-10-20T06:30:00.000Z', '2026-10-30')
assert(oldFile:find('OLD FILE') and oldFile:find('2026%-10%-20'), 'an old file is called old: ' .. oldFile)
assert(not oldFile:find('STALE'), 'a current item day is not stale because the file is old: ' .. oldFile)
assert(not priceFile('2026-10-30T09:50:00.000Z', '2026-10-28'):find('STALE'), 'two days is not stale')
assert(priceFile('2026-10-30T09:50:00.000Z', '2026-10-27'):find('STALE'), 'three days is stale')
assert(not priceFile('2026-10-30T09:50:00.000Z', '2026-10-31'):find('STALE'), 'a day ahead is client drift, not stale')
assert(priceFile('garbage', '2026-10-30'):find('price file age unknown'), 'an unreadable build time is unknown, not fresh')
date = function() return '2026-10-31T00:00:01Z' end
local midnight = priceFile('2026-10-30T23:50:00.000Z', '2026-10-30')
assert(not midnight:find('STALE') and not midnight:find('OLD FILE'), 'across UTC midnight yesterday is current: ' .. midnight)
date = function() return '2026-10-20T10:00:00Z' end
""")
lua.execute((Path(__file__).parent / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("""
Everloot:ResetPrices()
GetRealmName = function() return 'Forever' end
""")

# /everloot price <item>: the tooltip's lines in chat, anywhere, from the files already in the game.
lua.execute((Path(__file__).parent / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("""
Everloot:ResetPrices()
GetRealmName = function() return 'Forever' end
local LINK = '|cffffffff|Hitem:2589::::::::60:::::|h[Linen Cloth]|h|r'
GetItemInfo = function(x) if x == 2589 or x == 'Linen Cloth' then return 'Linen Cloth', LINK end end
local function ask(arg) printed = {}; SlashCmdList.EVERLOOT('price ' .. arg); drain(); return table.concat(printed, '\\n') end

local linen = ask(LINK)
assert(linen:find('Everloot price: ' .. LINK:gsub('%p', '%%%0') .. ' on Forever'), linen)
assert(linen:find('Everloot market 2s 5c') and linen:find('min 2s 0c') and linen:find('historical 1s 90c'), 'same numbers as the tooltip: ' .. linen)
local at
for i, p in ipairs(printed) do if p:find('Everloot market 2s 5c · per unit · Alliance house', 1, true) then at = i end end
assert(at and printed[at + 1]:find('  min 2s 0c', 1, true) and printed[at + 2]:find('  historical 1s 90c', 1, true),
  'the command says the community prices are per-unit and which house too, min and historical under them: ' .. linen)
assert(linen:find('Your scan: min 1s 0c'), 'the player\\'s own scan too: ' .. linen)
assert(linen:find('everloot.app/tools/auctions%?realm=Forever&item=2589'), 'the full history is on the site: ' .. linen)
assert(ask('2589'):find('Everloot market 2s 5c'), 'an item id works')
assert(ask('Linen Cloth'):find('Everloot market 2s 5c'), 'a name the client knows works, case kept')
assert(ask('765'):find('market unrecorded'), 'a null market value is unrecorded, never zero')
assert(ask(''):find('shift%-click'), 'no item says how to give one')
assert(ask('Never Seen Sword'):find('shift%-click'), 'a name the client has not loaded says how to give one')
assert(ask('424242'):find('No price for this item on this realm yet'), 'an item without a price says so')
assert(ask('424242'):find('on Forever, Alliance auction house', 1, true), 'the command names the house it read')

GetRealmName = function() return 'Nowhere' end
Everloot:ResetPrices()
local noRealm = ask('2589')
assert(noRealm:find('has no data for the Alliance auction house on Nowhere') and noRealm:find('/reload'), 'a file without this realm says so: ' .. noRealm)
assert(not noRealm:find('failed') and not noRealm:find('No price for this item'), noRealm)
local savedPrices = EverlootPricesDB
EverlootPricesDB = nil
Everloot:ResetPrices()
local noFile = ask('2589')
assert(noFile:find('No Everloot price file in the game') and noFile:find('Desktop App') and noFile:find('/reload'), 'no file says where prices come from: ' .. noFile)
EverlootPricesDB = savedPrices

-- A failed checksum is said so, and is not a missing price.
GetRealmName = function() return 'Forever' end
EverlootPricesDB.realms['forever|alliance'].sum = 1
Everloot:ResetPrices()
printed = {}
local refused = ask('2589')
assert(refused:find('failed their checksum') and refused:find('not used'), 'a command says the checksum failed: ' .. refused)
assert(not refused:find('No price for this item'), 'a failed file is not a missing price: ' .. refused)
EverlootPricesDB.realms['forever|alliance'].sum = 1634601863
Everloot:ResetPrices()

-- A large file still being checked: the answer waits for the checksum, then prints.
local big = {}
for id = 1, 3000 do big[#big + 1] = string.format('%d,500,400,450,50,2026-10-20,3', id) end
local data = table.concat(big, ';')
EverlootPricesDB.realms['bigrealm|alliance'] = { dataAsOf = '2026-10-20T06:30:00.000Z', data = data, sum = Everloot.Adler32(data) }
GetRealmName = function() return 'Bigrealm' end
Everloot:ResetPrices()
timers = {}; printed = {}
SlashCmdList.EVERLOOT('price 7')
assert(not said('Everloot price'), 'nothing is printed before the checksum has passed')
drain()
assert(said('Everloot market 5s 0c'), 'once checked, the price prints')

-- The file keeps only the 2,000 items with the most units listed: an item it lacks may still be public.
printed = {}
SlashCmdList.EVERLOOT('price 3001')
drain()
local capped = table.concat(printed, '\\n')
assert(capped:find('keeps only the 2,000 items') and capped:find('website'), 'a full file says it is capped: ' .. capped)
assert(not capped:find('no public day') and not capped:find('No price for this item'), 'a full file cannot say nothing is public: ' .. capped)
assert(capped:find('everloot.app/tools/auctions%?realm=Bigrealm&item=3001'), 'and links the page that can tell: ' .. capped)

-- The link percent-encodes the realm byte by byte: spaces, apostrophes and non-ASCII letters never break the URL.
GetRealmName = function() return "Old Blanchy's Realm" end
Everloot:ResetPrices()
assert(ask('2589'):find('realm=Old%20Blanchy%27s%20Realm&item=2589', 1, true), 'apostrophe and spaces are encoded')
GetRealmName = function() return 'Caf\\195\\169 Ru\\208\\177' end
Everloot:ResetPrices()
assert(ask('2589'):find('realm=Caf%C3%A9%20Ru%D0%B1&item=2589', 1, true), 'non-ASCII bytes are encoded upper-case')
GetRealmName = function() return 'Az-er_o.th~1' end
Everloot:ResetPrices()
assert(ask('2589'):find('realm=Az-er_o.th~1&item=2589', 1, true), 'unreserved characters stay as they are')
GetRealmName = function() return 'Forever' end
Everloot:ResetPrices()
""")

# The game's tooltip: AddDoubleLine sets each value in a right-hand column beside its label, with the game's own coin
# icons; every other line is AddLine. Chat and a tooltip without AddDoubleLine print the same rows' plain text, so the
# amounts agree, and chat never carries a texture. The vendor price is the game's own, beside an auction price only.
lua.execute("""
Everloot:ResetPrices()
GetRealmName = function() return 'Forever' end
date = function() return '2026-10-20T10:00:00Z' end
function nativeTooltipFor(itemId)
  local tip = { rows = {} }
  tip.AddLine = function(self, text, r, g, b, wrap) table.insert(self.rows, { text = text, r = r, g = g, b = b, wrap = wrap }) end
  tip.AddDoubleLine = function(self, left, right, r, g, b, rr, rg, rb)
    table.insert(self.rows, { left = left, right = right, r = r, g = g, b = b, rr = rr, rg = rg, rb = rb })
  end
  for _, c in ipairs(tooltipCalls) do c.f(tip, { id = itemId }) end
  return tip.rows
end
-- A right-hand value read back as chat prints it ("2s 5c"): every amount sits before one of the game's coin icons.
local LETTER = { Gold = 'g', Silver = 's', Copper = 'c' }
function coinsOf(right)
  local plain = right:gsub('(%d+)|TInterface\\\\MoneyFrame\\\\UI%-(%a+)Icon:0:0:2:0|t', function(n, coin) return n .. assert(LETTER[coin], coin) end)
  assert(not plain:find('|', 1, true), 'every escape in a value is a coin icon: ' .. right)
  return plain
end
-- A word in the value column, without its colour.
function wordOf(right) return (right:gsub('|c%x%x%x%x%x%x%x%x', ''):gsub('|r', '')) end
function labelled(rows, label)
  for i, row in ipairs(rows) do if row.left and row.left:gsub('^%s+', '') == label then return row, i end end
end
function lineAt(rows, text)
  for i, row in ipairs(rows) do if row.text and row.text:find(text, 1, true) then return i end end
end
function valueRows(rows)
  local out = {}
  -- Price amounts only: the header and the drop rates are rows too.
  for _, row in ipairs(rows) do if row.right and not row.left:find('crest', 1, true) and not row.left:find('^Drops from') then out[#out + 1] = row end end
  return out
end
-- Contrast with the game's default tooltip background (0.09, 0.09, 0.19), as WCAG computes it. A tooltip can sit
-- over a bright scene, so this is a floor for legibility, not proof of it.
local function luminance(r, g, b)
  local function linear(c) return c <= 0.03928 and c / 12.92 or ((c + 0.055) / 1.055) ^ 2.4 end
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
end
function contrast(r, g, b) return (luminance(r, g, b) + 0.05) / (luminance(0.09, 0.09, 0.19) + 0.05) end

local LINK = '|cffffffff|Hitem:2589::::::::60:::::|h[Linen Cloth]|h|r'
sellPrice = 13
-- name, link, quality, item level, required level, type, subtype, stack, slot, icon, sell price
GetItemInfo = function(id) if id == 2589 then return 'Linen Cloth', LINK, 1, 5, 0, 'Trade Goods', 'Cloth', 20, '', 132889, sellPrice end end
local rows = nativeTooltipFor(2589)

-- One header, first: the crest and Everloot in fel green, and the unit said once beside it for every value below.
local headers = 0
for _, row in ipairs(rows) do if (row.left or row.text):find('media\\\\crest', 1, true) then headers = headers + 1 end end
assert(headers == 1 and rows[1].left and rows[1].left:find('|t Everloot$') and rows[1].r < 0.7 and rows[1].g > 0.9, 'one fel-green header first')
assert(wordOf(rows[1].right) == 'Forever · per unit', 'the realm and the unit are said once, on the header: ' .. tostring(rows[1].right))

-- Each value on its own row: the label left, the amount right in coins, in white. A section's first row names it;
-- the rows under it are indented.
local values = valueRows(rows)
local want = {
  { 'Market value · Alliance house', '2s 5c', '' }, { 'Min buyout', '2s 0c', '  ' }, { 'Historical', '1s 90c', '  ' },
  { 'Your scan · min buyout', '1s 0c', '' }, { 'Value', '1s 10c', '  ' }, { 'Vendor', '13c', '' },
}
assert(#values == #want, 'one aligned row per value, got ' .. #values)
for i, w in ipairs(want) do
  local row = values[i]
  assert(row.left == w[3] .. w[1], 'row ' .. i .. ' label: [' .. row.left .. ']')
  assert(not row.left:find('|', 1, true) and not row.left:find('%d'), 'a label holds no amount or texture: ' .. row.left)
  assert(coinsOf(row.right) == w[2], 'row ' .. i .. ' amount: ' .. row.right)
  assert(row.rr == 1 and row.rg == 1 and row.rb == 1, 'amounts are white: ' .. row.left)
end

-- The evidence stays, on its own quieter lines under the values it qualifies: the community day, units and
-- reporters before the player's own scan, the scan's units and age after its values.
local day = lineAt(rows, '  40 listed · 3 reporters · Oct 20')
assert(not lineAt(rows, '  price file built'), 'fresh file dates stay out of the tooltip')
local scanned = lineAt(rows, '  100 listed · under 1 h ago')
assert(day and scanned, 'dates, units and reporters stay in the tooltip')
assert(select(2, labelled(rows, 'Historical')) < day and day < select(2, labelled(rows, 'Your scan · min buyout')), 'community evidence under the community values')
assert(select(2, labelled(rows, 'Value')) < scanned and scanned < select(2, labelled(rows, 'Vendor')), 'the own scan evidence under its values')
local dropRow, drop = labelled(rows, 'Drops from Defias Bandit')
assert(drop and drop > select(2, labelled(rows, 'Vendor')), 'the drop lines follow the prices, as before')
-- A drop rate and its windows share the value column.
assert(dropRow.right == '12% · 340 windows · confirmed' and dropRow.rr == 1, 'the rate in the value column: ' .. dropRow.right)
assert(not (rows[drop + 1].text or ''):find('loot windows'), 'no redundant drop detail beneath')
for _, row in ipairs(rows) do
  assert(contrast(row.r, row.g, row.b) >= 4.5, 'legible on the tooltip background: ' .. (row.left or row.text))
  if row.rr then assert(contrast(row.rr, row.rg, row.rb) >= 4.5, 'legible value: ' .. row.right) end
end

-- Chat prints the same rows as plain text, every amount the tooltip shows in the same order, and no texture.
printed = {}
SlashCmdList.EVERLOOT('price 2589'); drain()
local chat = table.concat(printed, '\\n')
assert(not chat:find('|T', 1, true), 'chat carries no texture: ' .. chat)
local plainRows = Everloot.PriceLines('Forever', 2589)
local k = 0
for _, line in ipairs(plainRows) do
  assert(type(line.text) == 'string' and not line.text:find('|', 1, true), 'a row keeps plain text: ' .. tostring(line.text))
  assert(chat:find(line.text, 1, true), 'chat prints every row: ' .. line.text)
  if line.right then
    k = k + 1
    assert(line.right == values[k].right and line.left == values[k].left, 'the tooltip shows the row as it is')
    assert((line.text .. ' '):find(' ' .. coinsOf(line.right) .. ' ', 1, true), 'the plain line says the same amount: ' .. line.text)
  end
end
assert(k == #values, 'every tooltip amount is a row chat prints')

-- A tooltip without AddDoubleLine gets every row's plain text, one AddLine each: nothing is lost and no coin icon.
local fallback = tooltipFor(2589)
for _, line in ipairs(plainRows) do assert(fallback:find(line.text, 1, true), 'the fallback shows: ' .. line.text) end
assert(not fallback:gsub('|T[^|]*crest[^|]*|t', ''):find('|T', 1, true), 'no texture in the fallback but the crest: ' .. fallback)

-- Comparing an item opens ShoppingTooltip1 and 2 (ItemRefShoppingTooltip1 and 2 from a chat link) beside the main
-- tooltip, and the post-call runs for each of them with its own item. The block belongs on the main tooltip only, so
-- a hover while comparing shows it once, not up to three times.
local function namedTooltipFor(name, itemId)
  local tip = { rows = {}, GetName = function() return name end }
  tip.AddLine = function(self, text) table.insert(self.rows, text) end
  for _, c in ipairs(tooltipCalls) do c.f(tip, { id = itemId }) end
  return tip.rows
end
for _, name in ipairs({ 'ShoppingTooltip1', 'ShoppingTooltip2', 'ItemRefShoppingTooltip1', 'ItemRefShoppingTooltip2' }) do
  assert(#namedTooltipFor(name, 2589) == 0, name .. ' carries no Everloot block; got ' .. #namedTooltipFor(name, 2589))
end
for _, name in ipairs({ 'GameTooltip', 'ItemRefTooltip', 'SomeAddonTooltip' }) do
  assert(#namedTooltipFor(name, 2589) > 0, name .. ' keeps the Everloot block')
end

-- Vendors: a loaded item vendors do not buy (sell price 0) says so in words, never as a 0c amount.
sellPrice = 0
local vendor = labelled(nativeTooltipFor(2589), 'Vendor')
assert(vendor and wordOf(vendor.right) == 'no sell price', 'unsellable: ' .. tostring(vendor and vendor.right))
printed = {}
SlashCmdList.EVERLOOT('price 2589'); drain()
assert(said('Vendor: no sell price') and not said('Vendor 0c'), table.concat(printed, '\\n'))

-- Unknown is not zero: an item the client has not loaded (no answer, or a stand-in name with no link and a 0 sell
-- price), a client without the item reader, or a reader that fails: no vendor row, and the prices still show.
for _, unknown in ipairs({
  function(id) return nil end,
  function(id) return 'Item ' .. id, nil, 0, 0, 0, '', '', 1, '', 134400, 0 end,
  false,
  function() error('item reader failed') end,
}) do
  GetItemInfo = unknown or nil
  rows = nativeTooltipFor(2589)
  assert(labelled(rows, 'Market value · Alliance house') and not labelled(rows, 'Vendor'), 'an unknown vendor price has no row')
  for _, line in ipairs(Everloot.PriceLines('Forever', 2589)) do assert(not line.text:find('Vendor', 1, true), line.text) end
end
-- The modern reader comes first where the client has it.
C_Item = { GetItemInfo = function(id) return 'Linen Cloth', LINK, 1, 5, 0, 'Trade Goods', 'Cloth', 20, '', 132889, 25 end }
GetItemInfo = function() error('the old reader is not used beside C_Item') end
assert(coinsOf(labelled(nativeTooltipFor(2589), 'Vendor').right) == '25c', 'C_Item.GetItemInfo is read')
C_Item = nil

-- A vendor price never makes a price section by itself; it stands on its own "Vendor pays" row under its own switch
-- (tooltip_stack_contract.py). With that switch off, an item with no auction price says only what is missing.
GetItemInfo = function(id) return 'Thing', '|Hitem:' .. id .. '|h[Thing]|h', 1, 5, 0, 'Misc', 'Junk', 1, '', 1, 13 end
rows = nativeTooltipFor(424242)
assert(#Everloot.PriceLines('Forever', 424242) == 0 and not labelled(rows, 'Vendor'), 'no vendor-only price section')
local pays = labelled(rows, 'Vendor pays')
assert(pays and coinsOf(pays.right) == '13c', 'the vendor price has its own row: ' .. tostring(pays and pays.right))
EverlootDB.tooltipVendor = false
rows = nativeTooltipFor(424242)
assert(#rows == 2 and rows[1].text and rows[1].text:find('|t Everloot$') and rows[2].text:find('No price on Forever yet', 1, true), 'header and the missing note only')
assert(rows[2].wrap == true, 'the long missing note wraps instead of widening the tooltip')
EverlootDB.tooltipVendor = nil

-- An unrecorded market value is a word in the value column, never an amount; a stale day is flagged right under the
-- community evidence and wraps.
GetItemInfo = function() return nil end
rows = nativeTooltipFor(765)
assert(wordOf(labelled(rows, 'Market value · Alliance house').right) == 'unrecorded', 'unrecorded, not zero')
assert(coinsOf(labelled(rows, 'Min buyout').right) == '30c' and coinsOf(labelled(rows, 'Historical').right) == '33c')
local evidence, stale = lineAt(rows, '  900 listed · 4 reporters · Oct 5'), lineAt(rows, 'STALE: newest public day 2026-10-05 is 15 days old')
assert(evidence and stale == evidence + 1 and rows[stale].wrap == true, 'the stale day sits under its evidence and wraps')

-- Thin markets (5 units or fewer on the newest day) are marked on their units, as the site marks them.
local function priceFile(data, asOf)
  EverlootPricesDB = { realms = { ['forever|alliance'] = { dataAsOf = asOf or '2026-10-20T06:30:00.000Z', data = data, sum = Everloot.Adler32(data) } } }
  Everloot:ResetPrices()
end
priceFile('2,,400,450,2,2026-10-20,3;3,500,400,450,4,2026-10-20,3;4,10005,10000,123456,50,2026-10-20,3')
rows = nativeTooltipFor(2)
assert(wordOf(labelled(rows, 'Market value · Alliance house').right) == 'unrecorded (thin)', 'a thin unrecorded market')
assert(lineAt(rows, '  2 listed (thin) · 3 reporters · Oct 20'), 'thin units are marked')
rows = nativeTooltipFor(3)
assert(coinsOf(labelled(rows, 'Market value · Alliance house').right) == '5s 0c' and lineAt(rows, '  4 listed (thin) · 3 reporters · Oct 20'),
  'a market value over a thin newest day keeps its value and marks the day thin')
-- Compact metadata uses grouped counts and singular reporters, including our own scan.
priceFile('900001,205,200,190,3749,2026-11-07,1')
rows = nativeTooltipFor(900001)
assert(lineAt(rows, '  3,749 listed · 1 reporter · Nov 7'), 'grouped units, singular reporter and short day')
local ownScan = Everloot.OwnScan
Everloot.OwnScan = function() return { at = time() - 3 * 3600, house = 'Alliance', items = { [900001] = { 0, 0, 2327, 70, 89 } } } end
rows = nativeTooltipFor(900001)
assert(lineAt(rows, '  2,327 listed · 3 h ago'), 'own scan count and age without a repeated house')
Everloot.OwnScan = ownScan
priceFile('2,,400,450,2,2026-10-20,3;3,500,400,450,4,2026-10-20,3;4,10005,10000,123456,50,2026-10-20,3')
-- Gold keeps its silver and copper, as E.Coins writes them, and the plain line says the same amount.
local gold = {}
for _, line in ipairs(Everloot.PriceLines('Forever', 4)) do
  if line.right then
    gold[#gold + 1] = coinsOf(line.right)
    assert((line.text .. ' '):find(' ' .. coinsOf(line.right) .. ' ', 1, true), line.text)
  end
end
assert(table.concat(gold, '|') == '1g 0s 5c|1g 0s 0c|12g 34s 56c', table.concat(gold, '|'))

-- An old file and a stale item: both warnings, right under the community evidence, before the player's own scan.
date = function() return '2026-10-30T10:00:00Z' end
priceFile('2589,205,200,190,40,2026-10-20,3', '2026-10-20T06:30:00.000Z')
rows = nativeTooltipFor(2589)
local listed = lineAt(rows, '  40 listed · 3 reporters · Oct 20')
local itemStale, fileOld = lineAt(rows, 'STALE: newest public day 2026-10-20 is 10 days old'), lineAt(rows, 'OLD FILE: built 2026-10-20')
assert(listed and itemStale == listed + 1 and fileOld == listed + 2 and fileOld < select(2, labelled(rows, 'Your scan · min buyout')), 'warnings beside the community values')
assert(rows[itemStale].wrap and rows[fileOld].wrap and coinsOf(labelled(rows, 'Market value · Alliance house').right) == '2s 5c', 'they wrap, and the values stay')
date = function() return '2026-10-20T10:00:00Z' end

-- The player's own scan alone: its rows and evidence, and no all-house label anywhere.
EverlootPricesDB = nil
Everloot:ResetPrices()
rows = nativeTooltipFor(2589)
assert(labelled(rows, 'Your scan · min buyout') and labelled(rows, 'Value') and lineAt(rows, '  100 listed · under 1 h ago · house not recorded'), 'the own scan alone')
for _, row in ipairs(rows) do assert(not (row.left or row.text):find('Alliance house', 1, true), 'an own scan is not a community price') end
assert(wordOf(rows[1].right) == 'Forever · per unit', 'its values are per unit too')

-- A realm named for its ruleset shows the ruleset split off in its own colour, legible on the tooltip background.
local function split(realm)
  local name, rule = Everloot.RealmRuleset(realm)
  return name .. '|' .. (rule and rule.label or '-')
end
assert(split('CAMWOW US1 Realm 4 PvP') == 'CAMWOW US1 Realm 4|PvP' and split('Some Realm PvE') == 'Some Realm|PvE')
assert(split('Some Realm Normal') == 'Some Realm|PvE' and split('Some Realm RP') == 'Some Realm|RP')
assert(split('Some Realm RP-PvP') == 'Some Realm|RP-PvP' and split('Some Realm RP PvP') == 'Some Realm|RP-PvP')
assert(split('CAMWOW US1 Realm 9 RPPVP') == 'CAMWOW US1 Realm 9|RP-PvP' and split('CAMWOW AU1 Realm 4 RPPvP') == 'CAMWOW AU1 Realm 4|RP-PvP', 'RP-PvP as one word')
assert(split('CAMWOW US1 Realm 1 PVE') == 'CAMWOW US1 Realm 1|PvE' and split('CAMWOW US1 Realm 10 RP') == 'CAMWOW US1 Realm 10|RP')
assert(split('Some Realm Hardcore') == 'Some Realm|Hardcore')
assert(split('Forever') == 'Forever|-' and split('PvP') == 'PvP|-' and split('Pvpland') == 'Pvpland|-', 'a name without a ruleset stays whole')
for _, realm in ipairs({ 'A PvP', 'A PvE', 'A RP', 'A RP-PvP', 'A Hardcore' }) do
  local _, rule = Everloot.RealmRuleset(realm)
  assert(contrast(rule.r, rule.g, rule.b) >= 4.5, 'legible ruleset colour: ' .. realm)
end
local savedRealm = GetRealmName
GetRealmName = function() return 'CAMWOW US1 Realm 4 PvP' end
-- The player's own scan, taken on that realm.
EverlootDB.lastScans['CAMWOW US1 Realm 4 PvP'] = EverlootDB.lastScans.Forever
rows = nativeTooltipFor(2589)
-- The header reads the short label: the CAMWOW and region words are not what the player calls the realm.
assert(rows[1].right:find('Realm 4|r |cffff4c4cPvP|r', 1, true) and wordOf(rows[1].right) == 'Realm 4 PvP · per unit', rows[1].right)
GetRealmName = savedRealm
EverlootDB.lastScans['CAMWOW US1 Realm 4 PvP'] = nil
""")
lua.execute("""
local E = Everloot
local previousDisenchant, previousSellCheck, previousItemAPI = E.Disenchant, E.SellCheck, C_Item
local current = true
E.Disenchant = { Price = function(_, id) if id == 2589 then return 100, current end end, Lines = function() return {} end }
E.SellCheck = { Cut = function() return 0.05 end }
C_Item = { GetItemInfo = function() return 'Linen Cloth', '', 1, 5, 0, '', '', 20, '', 132889, 13 end }
MerchantFrame = { IsShown = function() return true end }
EverlootDB.tooltip = 'compact'
local rows = nativeTooltipFor(2589)
local vendor, ah = labelled(rows, 'Vendor pays'), labelled(rows, 'AH est. after 5% cut')
assert(vendor and ah, 'compact merchant hover shows both payouts')
assert(coinsOf(vendor.right) == '13c' and coinsOf(ah.right) == '95c')
assert(not labelled(rows, 'Vendor'), 'one vendor amount on a merchant hover')
current = false
rows = nativeTooltipFor(2589)
assert(coinsOf(labelled(rows, 'Vendor pays').right) == '13c')
assert(wordOf(labelled(rows, 'AH est. after 5% cut').right) == 'no recent quote')
EverlootDB.tooltip = 'off'
assert(not labelled(nativeTooltipFor(2589), 'Vendor pays'), 'the off setting still hides the comparison')
EverlootDB.tooltip = 'full'
MerchantFrame = nil
E.Disenchant, E.SellCheck, C_Item = previousDisenchant, previousSellCheck, previousItemAPI
assert(not labelled(nativeTooltipFor(2589), 'Vendor pays'), 'ordinary hovers keep the existing display')
""")
lua.execute((Path(__file__).parent / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("Everloot:ResetPrices()")

# This install's own rows in the tooltip, after the drop lines, muted and one line each: the vendor it saw selling
# the item (named from its own NPC sighting), the known recipes the item is a basic reagent of, and the zone it met a
# drop source in. Read from the saved file, never written to it; without the rows the file's public lines show
# instead, and without either the tooltip is as it was.
lua.execute("""
GetRealmName = function() return 'Forever' end
C_Item = nil
GetItemInfo = function(id) if id == 2589 then return 'Linen Cloth', '|Hitem:2589::::::::60:::::|h[Linen Cloth]|h', 1, 5, 0, 'Trade Goods', 'Cloth', 20, '', 132889, 25 end end
C_Map = { GetMapInfo = function(id) if id == 37 then return { name = 'Elwynn Forest', mapID = 37 } elseif id == 52 then return { name = 'Westfall', mapID = 52 } end end }
Everloot.SourceName = function(_, kind, id) if kind == 'npc' and id == 66 then return 'Thurman Agamand' end end
local records = EverlootDB.records
local function row(fields) fields.installId = EverlootDB.installId; fields.capturedAt = '2026-10-20T10:00:00Z'; return fields end
records.vendor = { row({ vendorNpcId = 66, items = { { itemId = 2589, priceCopper = 50 }, { itemId = 159, priceCopper = 25 } } }) }
records.npc_sighting = {
  row({ npcId = 66, name = 'Thurman Agamand', mapId = 37, x = 1, y = 1, positionKind = 'interaction', level = 30, reaction = 'friendly' }),
  row({ npcId = 116, name = 'Defias Bandit', mapId = 52, x = 2, y = 2, positionKind = 'player', level = 10, reaction = 'hostile' }),
  row({ npcId = 94, name = 'Kobold Tunneler', mapId = 37, x = 3, y = 3, positionKind = 'player', level = 7, reaction = 'hostile' }),
}
records.recipe_observed = {
  row({ profession = 'Tailoring', rank = 10, recipeId = 2963, recipe = 'Bolt of Linen Cloth', learned = true, difficulty = 'orange', reagents = { { item = 'Linen Cloth', count = 2 } } }),
  row({ profession = 'Tailoring', rank = 30, recipeId = 2963, recipe = 'Bolt of Linen Cloth', learned = true, difficulty = 'yellow', reagents = { { item = 'Linen Cloth', count = 2 } } }),
  row({ profession = 'Tailoring', rank = 30, recipeId = 3915, recipe = 'Brown Linen Shirt', learned = true, difficulty = 'yellow', reagents = { { item = 'Bolt of Linen Cloth', count = 1 }, { item = 'Linen Cloth', count = 1 } } }),
  row({ profession = 'Tailoring', rank = 30, recipeId = 7623, recipe = 'Brown Linen Robe', learned = false, difficulty = 'orange', reagents = { { item = 'Linen Cloth', count = 3 } } }),
}
Everloot:ResetPrices()
local tip = tooltipFor(2589)
assert(tip:find('Sold by Thurman Agamand %(your sighting%)\\nReagent for 2 recipes you know\\nSeen in Westfall and 1 more zone$'), tip)
assert(not tip:find('Fixture Supplier') and not tip:find('7 recipes'), 'own rows come before the file: ' .. tip)
local drop = tip:find('Everloot drop:', 1, true)
assert(drop and drop < tip:find('Sold by', 1, true), 'the source lines follow the drop lines: ' .. tip)
rows = nativeTooltipFor(2589)
for _, line in ipairs(rows) do
  if line.text and (line.text:find('^Sold by') or line.text:find('^Reagent for') or line.text:find('^Seen in')) then
    assert(line.r < 0.8 and line.g < 0.8 and line.wrap == true, 'source lines are muted and wrap: ' .. line.text)
  end
end
-- A second vendor is counted, not listed, and a row stored after the first look is read.
records.vendor[#records.vendor + 1] = row({ vendorNpcId = 67, items = { { itemId = 2589, priceCopper = 55 } } })
assert(tooltipFor(2589):find('Sold by Thurman Agamand and 1 more %(your sighting%)'), tooltipFor(2589))
-- The command prints the same lines.
printed = {}
SlashCmdList.EVERLOOT('price 2589'); drain()
assert(said('Sold by Thurman Agamand and 1 more %(your sighting%)') and said('Reagent for 2 recipes you know') and said('Seen in Westfall and 1 more zone'), table.concat(printed, '\\n'))
-- Without own rows the file's public vendors and count show; a zone needs a sighting this install made.
records.vendor, records.recipe_observed, records.npc_sighting = {}, {}, {}
local public = tooltipFor(2589)
assert(public:find('Sold by Fixture Supplier and 1 more\\nReagent for 7 recipes$'), public)
assert(not public:find('your sighting') and not public:find('you know') and not public:find('Seen in'), public)
-- A file without the block and no own rows: the tooltip is as it was.
EverlootPricesDB.sources = nil
Everloot:ResetPrices()
local plain = tooltipFor(2589)
assert(not plain:find('Sold by') and not plain:find('Reagent') and not plain:find('Seen in'), plain)
assert(plain:find('Everloot market 2s 5c') and plain:find('Everloot drop: Defias Bandit'), plain)
records.vendor, records.recipe_observed, records.npc_sighting = nil, nil, nil
Everloot.SourceName = nil
C_Map = nil
""")
lua.execute((Path(__file__).parent / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("Everloot:ResetPrices()")

# Nothing in this addon buys, bids or posts: no trapped API was called by a scan, a timeout, a
# tooltip or any slash command above, and no source file names one.
lua.execute("""
SlashCmdList.EVERLOOT('status')
SlashCmdList.EVERLOOT('scan')
assert(#forbidden == 0, 'forbidden call: ' .. table.concat(forbidden, ','))
""")
import re
names = r"PostItem|PostCommodity|PlaceBid|PlaceAuctionBid|StartAuction|PostAuction|StartCommoditiesPurchase|ConfirmCommoditiesPurchase|BuyoutItem|CancelAuction|CancelCommoditiesPurchase|ClickAuctionSellItemButton"
for source in sorted(root.rglob("*.lua")):
    if "tests" in source.parts:
        continue
    code = "\n".join(line.split("--")[0] for line in source.read_text(encoding="utf-8").splitlines())
    # gold.lua only watches PlaceAuctionBid with hooksecurefunc to record the player's own spending;
    # what must never appear is a call, directly or through pcall.
    called = re.search(rf"\b({names})\s*\(|pcall\(\s*(?:C_AuctionHouse\.)?({names})\b", code)
    assert not called, f"{source.name} calls a buy, bid or post API: {called.group(0)}"
# Every row the addon wrote is a record the site would accept (packages/protocol/schema).
from protocol_schema import check_all  # noqa: E402
check_all(lua)
# The retry for rows whose item data had not loaded is read in chunks of the same size as the first pass, so a
# large house with slow item data does not read thousands of rows in one frame. Every chunk checks the scan
# is still the one that started it, so closing the house (or starting another scan) stops the old retry.
lua.execute("""
local savedRows = rows
local savedInfo = C_AuctionHouse.GetReplicateItemInfo
reads = 0
loadedLater = false
rows = {}
for i = 1, 2501 do
  -- Every row's item data is missing on the first read; four in five are there on the retry.
  rows[i] = { hasAllInfo = false, late = i % 5 ~= 0, count = 1, buyout = 0 }
end
C_AuctionHouse.GetReplicateItemInfo = function(i)
  reads = reads + 1
  local r = rows[i]
  if r.late and loadedLater then return 'Silk', 1, 2, 1, true, 1, 0, 0, 0, 900, 0, false, nil, nil, nil, 0, 4306, true end
  return nil, 1, r.count, 1, true, 1, 0, 0, 0, r.buyout, 0, false, nil, nil, nil, 0, nil, false
end
-- Runs the pending timers one at a time, returning the most reads any one callback made. The retry's data
-- becomes available when its timer is reached, as it does in the game.
function biggestStep()
  local biggest = 0
  while #timers > 0 do
    local t = table.remove(timers, 1)
    if t.seconds == 2 then loadedLater = true end
    local before = reads
    t.f()
    biggest = math.max(biggest, reads - before)
  end
  return biggest
end

now = now + 901
fire('AUCTION_HOUSE_SHOW')
timers = {}; printed = {}
SlashCmdList.EVERLOOT('scan')
fire('REPLICATE_ITEM_LIST_UPDATE')
assert(reads <= Everloot.SCAN_CHUNK, 'the first pass reads one chunk a frame; got ' .. reads)
local biggest = math.max(reads, biggestStep())
assert(biggest <= Everloot.SCAN_CHUNK, 'no callback, including the retry, reads more than one chunk; got ' .. biggest)
assert(reads == 2501 + 2501, 'every incomplete row is read once more on the retry; got ' .. reads)
assert(not Everloot:Scanning(), 'the scan finished')
local last = EverlootDB.records.auction_snapshot[#EverlootDB.records.auction_snapshot]
assert(#last.items == 1 and last.items[1][1] == 4306, 'the retried rows that loaded are kept')
assert(last.items[1][2] == 2001 and last.items[1][3] == 4002 and last.items[1][4] == 450, 'with their listings, quantity and per-unit price; got ' .. table.concat(last.items[1], ','))
assert(said('500 not loaded'), 'rows that still had no item data are counted, not lost')

-- Closing the house between retry chunks stops the retry: no more reads and nothing stored.
timers = {}; printed = {}; reads = 0; loadedLater = false
now = now + 901
fire('AUCTION_HOUSE_SHOW')
local storedBefore = #EverlootDB.records.auction_snapshot
SlashCmdList.EVERLOOT('scan')
fire('REPLICATE_ITEM_LIST_UPDATE')
local retryTimer
repeat
  local t = table.remove(timers, 1)
  if t.seconds == 2 then loadedLater = true; retryTimer = t end
  if not retryTimer then t.f() end
until retryTimer or #timers == 0
assert(retryTimer, 'the first pass leaves a retry')
local before = reads
retryTimer.f()
assert(reads - before == Everloot.SCAN_CHUNK and Everloot:Scanning(), 'the first retry chunk reads one chunk and the scan carries on')
assert(#timers >= 1 and timers[#timers].seconds == 0, 'the next retry chunk waits for the next frame')
fire('AUCTION_HOUSE_CLOSED')
assert(not Everloot:Scanning() and said('auction house closed'))
before = reads
while #timers > 0 do table.remove(timers, 1).f() end
assert(reads == before, 'a stopped scan reads no more retry rows; read ' .. (reads - before))
assert(#EverlootDB.records.auction_snapshot == storedBefore, 'and stores nothing')

-- A retry left behind by a closed house does not touch the next scan.
timers = {}; printed = {}; reads = 0; loadedLater = false
now = now + 901
fire('AUCTION_HOUSE_SHOW')
SlashCmdList.EVERLOOT('scan')
fire('REPLICATE_ITEM_LIST_UPDATE')
local stale
repeat
  local t = table.remove(timers, 1)
  if t.seconds == 2 then stale = t else t.f() end
until stale or #timers == 0
assert(stale, 'a retry is waiting')
fire('AUCTION_HOUSE_CLOSED')
now = now + 901
fire('AUCTION_HOUSE_SHOW')
SlashCmdList.EVERLOOT('scan')
assert(Everloot:Scanning(), 'a new scan is waiting for the house')
printed = {}
reads = 0
stale.f()
assert(reads == 0 and #timers == 1, 'the old retry reads no rows and schedules no more; read ' .. reads)
assert(Everloot:Scanning() and not said('no buyouts'), 'the old retry leaves the new scan alone')
timers = {}; fire('AUCTION_HOUSE_CLOSED')

-- A first-pass step left behind by a closed house does not touch the next scan either: it reads nothing, schedules
-- nothing, stores nothing, and the new scan keeps waiting for its own list update and then finishes normally.
timers = {}; printed = {}; reads = 0; loadedLater = false
now = now + 901
fire('AUCTION_HOUSE_SHOW')
SlashCmdList.EVERLOOT('scan')
fire('REPLICATE_ITEM_LIST_UPDATE')
local staleStep
for k, t in ipairs(timers) do if t.seconds == 0 then staleStep = table.remove(timers, k); break end end
assert(staleStep, 'the first pass leaves its next chunk for the next frame')
fire('AUCTION_HOUSE_CLOSED')
timers = {}
now = now + 901
fire('AUCTION_HOUSE_SHOW')
local storedBeforeStep = #EverlootDB.records.auction_snapshot
SlashCmdList.EVERLOOT('scan')
assert(Everloot:Scanning(), 'a new scan is waiting for the house')
local timersBefore = #timers
printed = {}
reads = 0
staleStep.f()
assert(reads == 0, 'the old first-pass step reads no rows; read ' .. reads)
assert(#timers == timersBefore, 'and schedules nothing')
assert(Everloot:Scanning() and not said('no buyouts'), 'the old step leaves the new scan waiting')
assert(#EverlootDB.records.auction_snapshot == storedBeforeStep, 'and stores nothing')
fire('REPLICATE_ITEM_LIST_UPDATE')
assert(reads <= Everloot.SCAN_CHUNK and reads > 0, 'the new scan still reads its own first chunk when the house answers; read ' .. reads)
assert(biggestStep() <= Everloot.SCAN_CHUNK, 'the new scan carries on one chunk a frame')
assert(not Everloot:Scanning(), 'and finishes')
local fresh = EverlootDB.records.auction_snapshot[#EverlootDB.records.auction_snapshot]
assert(fresh.items[1][1] == 4306 and EverlootDB.lastScans.Forever.scanId == fresh.scanId, 'with its own result stored as the latest scan')
assert(said('500 not loaded'), 'and its own counts reported')

-- Closing the house between first-pass chunks stops the pass: later steps read nothing and store nothing.
timers = {}; printed = {}; reads = 0; loadedLater = false
now = now + 901
fire('AUCTION_HOUSE_SHOW')
storedBeforeStep = #EverlootDB.records.auction_snapshot
SlashCmdList.EVERLOOT('scan')
fire('REPLICATE_ITEM_LIST_UPDATE')
fire('AUCTION_HOUSE_CLOSED')
assert(not Everloot:Scanning())
reads = 0
while #timers > 0 do table.remove(timers, 1).f() end
assert(reads == 0 and #EverlootDB.records.auction_snapshot == storedBeforeStep, 'a stopped first pass reads and stores nothing; read ' .. reads)

rows = savedRows
C_AuctionHouse.GetReplicateItemInfo = savedInfo
loadedLater = false
""")
print("Lua 5.1 market: clicked full scan, chunked reads, retry, parts, cooldown, 3 scans kept, scan timeout, tooltips with sliced checksums, stale and thin labels, /everloot price in chat, no buy or post call")

lua.execute("""
-- The scan boundary preserves the complete realm and stamps scanner faction separately from house.
rows = {}; row(2589, 10, 1000, true)
UnitExists = function(unit) return unit == 'npc' end
for _, ending in ipairs({ 'PVE', 'PVP', 'RP', 'RPPVP', 'Hardcore' }) do
  for _, faction in ipairs({ 'Alliance', 'Horde' }) do
    for _, house in ipairs({ 'Alliance', 'Horde', 'Neutral' }) do
      local realm = 'CAMWOW US1 Realm 4 ' .. ending
      GetRealmName = function() return realm end
      UnitFactionGroup = function(unit)
        if unit == 'player' then return faction end
        return house == 'Neutral' and 'Neutral' or house
      end
      timers = {}; now = now + 901
      fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW')
      SlashCmdList.EVERLOOT('scan'); fire('REPLICATE_ITEM_LIST_UPDATE'); drain()
      local scan = EverlootDB.records.auction_snapshot[#EverlootDB.records.auction_snapshot]
      assert(scan.realm == realm and scan.faction == faction and scan.house == house,
        'full realm, faction and actual house survive scan storage')
    end
  end
end

-- Community lookup must use the full name, never the display base without its ruleset. A Horde character away from
-- the auction house reads its faction's house.
fire('AUCTION_HOUSE_CLOSED')
UnitFactionGroup = function() return 'Horde', 'Horde' end
EverlootPricesDB = { realms = {} }
for i, ending in ipairs({ 'PVE', 'PVP', 'RP', 'RPPVP', 'Hardcore' }) do
  local realm = 'CAMWOW US1 Realm 4 ' .. ending
  local data = '2589,' .. (100 + i) .. ',100,100,40,2026-11-10,3'
  EverlootPricesDB.realms[realm:lower() .. '|horde'] = { data = data, sum = Everloot.Adler32(data) }
end
Everloot:ResetPrices()
for i, ending in ipairs({ 'PVE', 'PVP', 'RP', 'RPPVP', 'Hardcore' }) do
  local price = Everloot:CommunityPrice('CAMWOW US1 Realm 4 ' .. ending, 2589)
  assert(price and price.market == 100 + i, 'reader keeps ruleset prices separate')
end
assert(Everloot:CommunityPrice('CAMWOW US1 Realm 4', 2589) == nil, 'no base-name fallback')
assert(Everloot:CommunityPrice('CAMWOW EU1 Realm 4 PVP', 2589) == nil, 'no other-region fallback')
""")

# Each auction house is its own market: the reader takes the character's house (the open auctioneer's when known),
# an older realm-only file is never read as a house's price, and the player's own scans are kept per realm and house.
lua.execute("""
local realm = 'CAMWOW US1 Realm 4 PVP'
local function block(price) local data = '2589,' .. price .. ',' .. price .. ',' .. price .. ',40,2026-11-10,3'; return { dataAsOf = '2026-11-10T06:00:00.000Z', data = data, sum = Everloot.Adler32(data) } end
GetRealmName = function() return realm end
EverlootPricesDB = { realms = { [realm:lower() .. '|alliance'] = block(100), [realm:lower() .. '|horde'] = block(900), [realm:lower() .. '|neutral'] = block(500) } }
local faction = 'Alliance'
UnitFactionGroup = function(unit) if unit == 'npc' then return nil end return faction, faction end
Everloot:ResetPrices()
assert(Everloot:MarketHouse() == 'Alliance' and Everloot:CommunityPrice(realm, 2589).market == 100, 'an Alliance character reads the Alliance house')
faction = 'Horde'
assert(Everloot:MarketHouse() == 'Horde' and Everloot:CommunityPrice(realm, 2589).market == 900, 'a Horde character reads the Horde house')
-- At a goblin auctioneer the open house is the neutral one, whatever the character's faction.
Everloot.auctionHouseKind = 'Neutral'
assert(Everloot:MarketHouse() == 'Neutral' and Everloot:CommunityPrice(realm, 2589).market == 500, 'at a goblin auctioneer, the neutral house')
local tip = tooltipFor(2589)
assert(tip:find('Everloot market 5s 0c · per unit · Neutral house', 1, true), 'the tooltip names the house its price is for: ' .. tip)
Everloot.auctionHouseKind = nil
assert(Everloot:CommunityPrice(realm, 2589, 'Alliance').market == 100, 'a house can be asked for by name')
-- A character whose faction cannot be read gets no community price rather than a guess.
faction = nil
assert(Everloot:MarketHouse() == nil and Everloot:CommunityPrice(realm, 2589) == nil, 'no house, no community price')
assert(Everloot:PriceFile(realm).noHouse, 'and the file state says why')
""")

# An older price file keyed by realm alone: it still loads (the drops and sources beside it keep working), but its values
# may mix both factions, so they are never read as a house's price. Ignoring them is the safer choice: a blended price can
# sit far from what this house charges and nothing in the file says which house it came from, while a missing price is
# already shown as unrecorded, never zero. The tooltip and /everloot price say why and how to refresh.
lua.execute("""
local realm = 'CAMWOW US1 Realm 8 PVP'
GetRealmName = function() return realm end
local data = '2589,700,700,700,40,2026-11-10,3'
local drops = '2589,n,116,42,340,5'
EverlootPricesDB = { realms = { [realm:lower()] = { dataAsOf = '2026-11-10T06:00:00.000Z', data = data, sum = Everloot.Adler32(data) } },
  drops = { data = drops, sum = Everloot.Adler32(drops), dataAsOf = '2026-11-10T06:00:00.000Z' } }
UnitFactionGroup = function(unit) if unit == 'npc' then return nil end return 'Horde', 'Horde' end
Everloot:ResetPrices()
assert(Everloot:CommunityPrice(realm, 2589) == nil, 'a realm-only price is not this house\\'s')
local file = Everloot:PriceFile(realm)
assert(file.legacy and file.status == 'bad' and file.silent, 'the file says it holds an older realm-only block')
local tip = tooltipFor(2589)
assert(not tip:find('7s 0c') and tip:find('from before houses were kept apart', 1, true), 'the tooltip says why there is no price: ' .. tip)
assert(tip:find('Everloot drop: an unnamed NPC (NPC 116)', 1, true), 'the rest of an older file still reads: ' .. tip)
printed = {}
Everloot.PriceCommand('2589')
local said = table.concat(printed, '\\n')
assert(said:find('from before auction houses were kept apart', 1, true) and said:find('Desktop App') and not said:find('7s 0c'), said)
-- With an own scan of this house, the scan answers and the note about the older file still says why the community price
-- is gone: an own price never hides it.
table.insert(EverlootDB.records.auction_snapshot, { realm = realm, scanId = 'legacy-own', house = 'Horde', items = { { 2589, 1, 10, 444, 444 } } })
EverlootDB.houseScans = EverlootDB.houseScans or {}
EverlootDB.houseScans[realm] = { Horde = { scanId = 'legacy-own', at = now } }
tip = tooltipFor(2589)
assert(tip:find('Your scan: min 4s 44c', 1, true), 'the own scan answers: ' .. tip)
assert(tip:find('No community price: the price file is from before houses were kept apart', 1, true) and not tip:find('7s 0c'), 'and the tooltip still says why there is no community price: ' .. tip)
printed = {}
Everloot.PriceCommand('2589')
said = table.concat(printed, '\\n')
assert(said:find('Your scan', 1, true), 'the command shows the own scan: ' .. said)
assert(said:find('from before auction houses were kept apart', 1, true) and said:find('Desktop App') and not said:find('7s 0c'), 'and says why community prices are gone: ' .. said)
EverlootDB.houseScans[realm] = nil
table.remove(EverlootDB.records.auction_snapshot)
Everloot.ownScanCache = nil
""")

# The player's own scans are indexed by realm and house: the Horde scan answers a Horde character, the Alliance scan an
# Alliance one, and an older scan that recorded no house says so and never stands in for another house's scan.
lua.execute("""
local realm = 'CAMWOW US1 Realm 7 PVE'
GetRealmName = function() return realm end
EverlootPricesDB = nil
Everloot:ResetPrices()
UnitExists = function(unit) return unit == 'npc' end
local house = 'Horde'
UnitFactionGroup = function(unit) if unit == 'npc' then return house end return house, house end
local function scanAt(h, price)
  house = h
  rows = {}; row(2589, 10, price * 10, true)
  timers = {}; now = now + 901
  fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW')
  SlashCmdList.EVERLOOT('scan'); fire('REPLICATE_ITEM_LIST_UPDATE'); drain()
  fire('AUCTION_HOUSE_CLOSED')
end
scanAt('Horde', 900)
scanAt('Alliance', 100)
assert(EverlootDB.houseScans[realm].Horde and EverlootDB.houseScans[realm].Alliance, 'one latest scan per house')
assert(EverlootDB.houseScans[realm].Horde.scanId ~= EverlootDB.houseScans[realm].Alliance.scanId)
house = 'Horde'
local horde = Everloot:OwnScan(realm)
assert(horde and horde.house == 'Horde' and horde.items[2589][4] == 900, 'a Horde character sees its own Horde scan, not the newer Alliance one')
house = 'Alliance'
assert(Everloot:OwnScan(realm).items[2589][4] == 100, 'an Alliance character sees the Alliance scan')
assert(Everloot:OwnScan(realm, 'Neutral') == nil, 'no scan of the neutral house: none shown')
assert(tooltipFor(2589):find('listed · under 1 h ago', 1, true), 'the own scan line keeps its count and age')
-- Three more Alliance scans: the Horde scan is older than the three kept, and stays as that house's latest.
for _ = 1, 3 do scanAt('Alliance', 120) end
house = 'Horde'
assert(Everloot:OwnScan(realm).items[2589][4] == 900, 'each house keeps its latest scan through pruning')
-- An older scan with no house recorded: shown with that label, and only when it is the realm's latest scan.
local old = 'old-scan'
table.insert(EverlootDB.records.auction_snapshot, { realm = 'Old Realm', scanId = old, items = { { 2589, 1, 10, 333, 333 } } })
EverlootDB.lastScans['Old Realm'] = { scanId = old, at = now }
assert(Everloot:OwnScan('Old Realm') == nil, 'a scan without a house prices nothing for a known house')
local legacy = Everloot:OwnScan('Old Realm', nil, nil, true)
assert(legacy and legacy.house == nil and legacy.items[2589][4] == 333, 'an older scan without a house still answers a labelled reader')
GetRealmName = function() return 'Old Realm' end
assert(tooltipFor(2589):find('house not recorded', 1, true), 'and says its house was not recorded')
GetRealmName = function() return realm end
-- A realm whose latest scan read another house gives nothing for this one.
local hordeScan, allianceScan = EverlootDB.houseScans[realm].Horde, EverlootDB.lastScans[realm]
-- A scan whose auctioneer could not be read recorded no house (#1980): it answers only a
-- labelled reader, and only when it is the newer one.
table.insert(EverlootDB.records.auction_snapshot, { realm = realm, scanId = 'no-house', items = { { 2589, 1, 10, 555, 555 } } })
EverlootDB.lastScans[realm] = { scanId = 'no-house', at = hordeScan.at + 1 }
assert(Everloot:OwnScan(realm, 'Horde').items[2589][4] == 900, 'house prices keep the Horde scan')
assert(Everloot:OwnScan(realm, 'Neutral') == nil, 'and stay blank for a house with no scan of its own')
local newest = Everloot:OwnScan(realm, 'Horde', nil, true)
assert(newest.items[2589][4] == 555 and newest.house == nil, 'a labelled reader gets the newer scan with no house')
assert(Everloot:OwnScan(realm, 'Horde').items[2589][4] == 900, 'and reading it changes no house price')
assert(Everloot:OwnScan(realm, 'Alliance', nil, true).items[2589][4] == 120, 'the newer Alliance scan wins over the scan with no house')
assert(Everloot:OwnScan(realm, 'Neutral', nil, true).items[2589][4] == 555, 'a labelled reader of a house with no scan gets the scan with no house')
EverlootDB.lastScans[realm] = { scanId = 'no-house', at = hordeScan.at - 1 }
Everloot.ownScanCache = nil
assert(Everloot:OwnScan(realm, 'Horde', nil, true).items[2589][4] == 900, 'an older scan with no house does not replace the Horde scan')
EverlootDB.lastScans[realm] = { scanId = 'gone', at = now + 1 }
assert(Everloot:OwnScan(realm, 'Horde', nil, true).items[2589][4] == 900, 'a newer pointer whose rows are gone hides nothing')
table.remove(EverlootDB.records.auction_snapshot)
EverlootDB.lastScans[realm] = allianceScan
Everloot.ownScanCache = nil
assert(allianceScan.at > hordeScan.at and Everloot:OwnScan(realm, 'Horde').items[2589][4] == 900, 'a newer Alliance scan leaves the Horde scan answering')
EverlootDB.houseScans[realm].Horde = nil
assert(Everloot:OwnScan(realm) == nil, 'the Alliance scan never stands in for the Horde house')
UnitExists = nil
""")

# Whose scan and which house: a full scan keeps the scanning character's name on its scan pointers (not a record), and
# the tooltip and /everloot price name it with the house on the existing detail line. A pointer saved before names were
# kept reads exactly as before.
lua.execute("""
local realm = 'CAMWOW US1 Realm 9 PVE'
GetRealmName = function() return realm end
EverlootPricesDB = nil
Everloot:ResetPrices()
UnitExists = function(unit) return unit == 'npc' end
UnitFactionGroup = function(unit) return 'Horde', 'Horde' end
-- Forever's UnitName gives first name and surname; both are kept, the realm never is.
UnitName = function(unit) if unit == 'player' then return 'Firstscan', 'Brightwater' end end
rows = {}; row(2589, 10, 9000, true)
timers = {}; now = now + 901
fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW')
SlashCmdList.EVERLOOT('scan'); fire('REPLICATE_ITEM_LIST_UPDATE'); drain()
fire('AUCTION_HOUSE_CLOSED')
assert(EverlootDB.houseScans[realm].Horde.by == 'Firstscan Brightwater' and EverlootDB.lastScans[realm].by == 'Firstscan Brightwater',
  'both scan pointers keep who scanned, with the surname')
for _, part in ipairs(EverlootDB.records.auction_snapshot) do
  assert(part.by == nil and part.character == nil, 'the scan records carry no name')
end
local tip = tooltipFor(2589)
assert(tip:find('  10 listed · under 1 h ago · by Firstscan Brightwater · Horde house', 1, true), 'the detail line names the scanner and house: ' .. tip)
-- Another character on the same realm and house, with the same first name and another surname, sees the same scan,
-- named as the first character's.
UnitName = function(unit) if unit == 'player' then return 'Firstscan', 'Darkwood' end end
tip = tooltipFor(2589)
assert(tip:find('under 1 h ago · by Firstscan Brightwater · Horde house', 1, true) and not tip:find('Darkwood', 1, true), tip)
-- At the auction house with no key held the block is compact, and its one price line still says whose scan it is.
Everloot.auctionHouseOpen = true
local savedMarket = Everloot.AuctionMarket
Everloot.AuctionMarket = savedMarket or { SourceCounts = function() return { npc = 0, vendor = 0, object = 0 } end }
tip = tooltipFor(2589)
assert(tip:find('AH low (scan) · by Firstscan Brightwater · Horde house: ', 1, true) and not tip:find(' listed · ', 1, true),
  'the compact auction house quote keeps its source: ' .. tip)
Everloot.auctionHouseOpen, Everloot.AuctionMarket = nil, savedMarket
-- The chat command shows the same lines.
printed = {}
Everloot.PriceCommand('2589')
local said = table.concat(printed, '\\n')
assert(said:find('10 listed · under 1 h ago · by Firstscan Brightwater · Horde house', 1, true), 'the command matches the tooltip: ' .. said)
-- A pointer saved before this change: no name, so nothing is guessed and nothing is added.
EverlootDB.houseScans[realm].Horde.by = nil
EverlootDB.lastScans[realm].by = nil
Everloot.ownScanCache = nil
local detail
for line in tooltipFor(2589):gmatch('[^\\n]+') do if line:find(' listed · ', 1, true) then detail = line end end
assert(detail == '  10 listed · under 1 h ago', 'an older pointer reads as before: ' .. tostring(detail))
Everloot.auctionHouseOpen = true
Everloot.AuctionMarket = savedMarket or { SourceCounts = function() return { npc = 0, vendor = 0, object = 0 } end }
tip = tooltipFor(2589)
assert(tip:find('AH low (scan): ', 1, true), 'the compact quote of an older pointer reads as before: ' .. tip)
Everloot.auctionHouseOpen, Everloot.AuctionMarket = nil, savedMarket
-- The name rule: first name and surname, never a realm or a realm suffix.
local cases = {
  { { 'Ana', 'Brightwater' }, 'Ana Brightwater' }, { { 'Ana', 'Darkwood' }, 'Ana Darkwood' },
  { { 'Ana', 'Realm 9 PVE' }, 'Ana' }, { { 'Ana-Realm', nil }, 'Ana' }, { { 'Ana', '' }, 'Ana' }, { { nil, 'Brightwater' }, nil },
}
for _, c in ipairs(cases) do
  UnitName = function(unit) if unit == 'player' then return c[1][1], c[1][2] end end
  assert(Everloot.CharacterName() == c[2], tostring(c[1][1]) .. '/' .. tostring(c[1][2]) .. ' -> ' .. tostring(Everloot.CharacterName()))
end
UnitExists, UnitName = nil, nil
Everloot.ownScanCache = nil
""")

# The item-variant requirement stays an executable expected failure: separating suffixes needs a protocol change,
# which is the owner's call.
import unittest


class MarketIdentityGaps(unittest.TestCase):

    @unittest.expectedFailure
    def test_scan_must_keep_different_item_suffixes_separate(self):
        lua.execute("""
        rows = {}; row(2589, 10, 1000, true); row(2589, 10, 9000, true)
        C_AuctionHouse.GetReplicateItemLink = function(i)
          return 'item:2589:0:0:0:0:0:' .. (i == 1 and 123 or 456) .. ':0'
        end
        GetRealmName = function() return 'CAMWOW US1 Realm 4 PVP' end
        timers = {}; now = now + 901
        fire('AUCTION_HOUSE_CLOSED'); fire('AUCTION_HOUSE_SHOW')
        SlashCmdList.EVERLOOT('scan'); fire('REPLICATE_ITEM_LIST_UPDATE'); drain()
        """)
        self.assertEqual(lua.eval("#EverlootDB.records.auction_snapshot[#EverlootDB.records.auction_snapshot].items"), 2)


result = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(MarketIdentityGaps))
assert result.wasSuccessful(), "market identity expectations changed; review the owner-blocked tests"
