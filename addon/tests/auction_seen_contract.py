"""Run with: uv run --with lupa python addon/tests/auction_seen_contract.py

Prices from the searches you make (modules/auction_seen.lua): a complete search result the Buy tab shows is folded
into this house's local store as a seen row; E:OwnScan lays seen rows over the full scan, newest wins per item; the
crafting context, the Buy summary, the tooltip and the scan info line read them with their own age; a newer full scan
replaces them; seen rows never enter the records the Desktop App and the upload page send.
"""
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\auction_seen.lua" in toc, "the seen-rows module is in the TOC"
assert toc.index("modules\\auctionmarket.lua") < toc.index("modules\\auction_seen.lua") < toc.index("modules\\auctiontab.lua"), \
    "it loads after the market reader and before the tab"
for name in ("uploader.ts", "prices.ts", "sync-sender.ts"):
    source = (root.parent / "companion" / "src" / name).read_text(encoding="utf-8")
    assert "seenAuctions" not in source, f"{name} never reads the seen rows"
uploader = (root.parent / "companion" / "src" / "uploader.ts").read_text(encoding="utf-8")
assert "parsed.records" in uploader, "the uploader sends parsed.records only"

RECORDS = """{
  recipe_observed = {
    { profession = 'Cooking', recipe = 'Brilliant Smallfish', recipeId = 7751, learned = true, productItemId = 4,
      reagents = { { item = 'Raw Brilliant Smallfish', count = 1 } } },
  },
  item_seen = { { itemId = 1, name = 'Raw Brilliant Smallfish' } },
}"""
lua = fresh("{ installId = 'abcd-1234', toggles = { auctions = true }, records = " + RECORDS
            + ", recipeOutput = { [7751] = { itemId = 4, minimum = 2, maximum = 2 } } }",
            "EverlootPricesDB = {}\n",
            extra=("modules/sellcheck.lua", "modules/recipe_cooldown_data.lua", "modules/crafting_plan.lua",
                   "modules/auctionmarket.lua", "modules/auction_seen.lua"))
lua.execute("""
prices = { [1] = 200, [4] = 900 }
function Everloot:CommunityPrice(realm, id)
  if prices[id] then return { market = prices[id], day = '2026-10-30', min = prices[id], historical = prices[id], quantity = 50, reporters = 3 } end
end
function Everloot:PriceFile(realm) return { status = 'ready', house = 'Alliance', asOf = '2026-10-30' } end
local today = Everloot.DayNumber('2026-10-30') * 86400
now = today + 3600

-- The house is open on the Alliance side; the search APIs answer for one exact item key and one commodity.
Everloot.auctionHouseOpen = true
Everloot.auctionHouseKind = 'Alliance'
exact = { itemID = 4, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }
itemRows = {
  { itemKey = exact, quantity = 2, buyoutAmount = 700, auctionID = 11, containsAccountItem = false, containsOwnerItem = false },
  { itemKey = exact, quantity = 1, buyoutAmount = 500, auctionID = 12, containsAccountItem = false, containsOwnerItem = false },
  { itemKey = exact, quantity = 1, buyoutAmount = 1, auctionID = 13, containsAccountItem = true, containsOwnerItem = true, totalNumberOfOwners = 1 },
}
commodityRows = {
  { itemID = 1, quantity = 5, unitPrice = 150, containsAccountItem = false, containsOwnerItem = false },
  { itemID = 1, quantity = 20, unitPrice = 160, containsAccountItem = false, containsOwnerItem = false },
}
fullItem, fullCommodity = true, true
C_AuctionHouse = {
  HasFullItemSearchResults = function(key) return key == exact and fullItem end,
  GetNumItemSearchResults = function(key) return key == exact and #itemRows or 0 end,
  GetItemSearchResultInfo = function(key, i) return key == exact and itemRows[i] or nil end,
  HasFullCommoditySearchResults = function(id) return id == 1 and fullCommodity end,
  GetNumCommoditySearchResults = function(id) return id == 1 and #commodityRows or 0 end,
  GetCommoditySearchResultInfo = function(id, i) return id == 1 and commodityRows[i] or nil end,
  PostItem = function() error('never posts') end, PlaceBid = function() error('never bids') end,
}
local S = Everloot.AuctionSeen
assert(S and type(S.Fold) == 'function' and type(S.Overlay) == 'function', 'the module exposes Fold and Overlay')
assert(Everloot:OwnScan('Forever', 'Alliance') == nil, 'nothing seen, nothing scanned: no own prices')

-- 1. A complete item search folds into the store: 700 for two (350 a unit) and 500 for one; own listings are left out.
local row, why = S.Fold(false, exact)
assert(row, 'the fold stores the result: ' .. tostring(why))
assert(row[1] == 4 and row[2] == 2 and row[3] == 3 and row[4] == 350 and row[5] == 350 and row[6] == now,
  'id, 2 listings, 3 units, lowest 350, value 350, seen now: ' .. table.concat({ row[1], row[2], row[3], row[4], row[5], row[6] }, ','))
assert(EverlootDB.seenAuctions.Forever.Alliance[4] == row, 'kept under the realm and house')
local own = Everloot:OwnScan('Forever', 'Alliance')
assert(own and own.seenOnly and own.items[4] == row and own.seen.count == 1 and own.at == now, 'seen rows stand alone without a scan')

-- 2. The crafting context prices the product from it and says it was seen just now.
local C = Everloot.Crafting
local ctx = C.Context('Forever', 'Alliance', { scan = true })
local unit, source = ctx:Market(4)
assert(unit == row[5] and source == 'scan', 'the estimate takes the seen value: ' .. tostring(unit) .. ' ' .. tostring(source))
local quote = Everloot.CraftingSources.Quote('everloot', 4, 'Forever', 'Alliance')
assert(quote.label == 'seen just now' and quote.observed == now, 'the quote is labelled by the time it was seen: ' .. tostring(quote.label))
assert(Everloot.Window.CraftScanInfo(ctx) == 'Your Alliance searches: 1 items seen, newest just now', Everloot.Window.CraftScanInfo(ctx))
now = now + 720
assert(S.Age(row) == 'seen 12 min ago', S.Age(row))

-- 3. A commodity search folds too, and an incomplete result folds nothing.
local linen = S.Fold(true, 1)
assert(linen and linen[1] == 1 and linen[3] == 25 and linen[4] == 150, 'commodity rows summarise per unit')
fullCommodity = false
commodityRows[1].unitPrice = 10
assert(not S.Fold(true, 1) and EverlootDB.seenAuctions.Forever.Alliance[1] == linen, 'an incomplete result changes nothing')
fullCommodity = true
commodityRows[1].unitPrice = 150

-- 3b. Ownership the client does not give (#1980) makes the whole result unreadable: nothing is stored, so a full result
-- can never read as "none listed". One such row is enough, whether the field is missing or a secret value.
local function changesNothing(commodity, resultKey, id, rows, label)
  local savedItems, savedCommodities, kept, revision = itemRows, commodityRows, EverlootDB.seenAuctions.Forever.Alliance[id], S.revision
  if commodity then commodityRows = rows else itemRows = rows end
  local stored, reason = S.Fold(commodity, resultKey)
  assert(stored == nil and reason == 'incomplete', label .. ': ' .. tostring(reason))
  assert(EverlootDB.seenAuctions.Forever.Alliance[id] == kept and S.revision == revision, label .. ' leaves the kept row in place')
  itemRows, commodityRows = savedItems, savedCommodities
end
local function listing(n, account, owner, buyout)
  return { itemKey = exact, quantity = 1, buyoutAmount = buyout or 500, auctionID = n, containsAccountItem = account, containsOwnerItem = owner }
end
local function stack(account, owner)
  return { itemID = 1, quantity = 5, unitPrice = 150, containsAccountItem = account, containsOwnerItem = owner }
end
local secret = {}
local oldSecret = issecretvalue
issecretvalue = function(v) return v == secret end
changesNothing(false, exact, 4, { listing(1), listing(2) }, 'item rows without both owner fields')
changesNothing(true, 1, 1, { stack(), stack() }, 'commodity rows without both owner fields')
changesNothing(false, exact, 4, { listing(1, false, false), listing(2) }, 'one known and one unknown item row')
changesNothing(true, 1, 1, { stack(false, false), stack() }, 'one known and one unknown commodity row')
changesNothing(false, exact, 4, { listing(1, false, nil) }, 'an item row missing one owner field')
changesNothing(true, 1, 1, { stack(nil, false) }, 'a commodity row missing one owner field')
changesNothing(false, exact, 4, { listing(1, secret, false) }, 'an item row with an unreadable owner field')
changesNothing(true, 1, 1, { stack(false, secret) }, 'a commodity row with an unreadable owner field')
changesNothing(false, exact, 4, { listing(1, false, false), listing(2, nil, nil, 0) }, 'a bid-only row of unknown ownership')
issecretvalue = oldSecret

-- 4. The tooltip and the Buy summary read the seen row with its own label.
local lines = Everloot.PriceLines('Forever', 4)
local tip = {}
for _, l in ipairs(lines) do tip[#tip + 1] = tostring(l.text or l.left or '') end
tip = table.concat(tip, '\\n')
assert(tip:find('Your search, seen 12 min ago', 1, true), 'the tooltip names the search and its age: ' .. tip)
for _, l in ipairs(lines) do
  if l.buyout then assert(l.buyout.label == 'AH low (seen)', l.buyout.label) end
end
local summary = Everloot.AuctionMarket.BuySummary(4, nil)
assert(summary.lowLabel == 'AH low (seen)' and summary.lowObserved == '12m ago', tostring(summary.lowLabel) .. ' ' .. tostring(summary.lowObserved))

-- 5. A full scan later than the seen row replaces it; an item searched after that scan wins again.
EverlootDB.records.auction_snapshot = { { scanId = 's1', realm = 'Forever', house = 'Alliance', faction = 'Alliance',
  capturedAt = '2026-10-30T02:00:00Z', part = 1, parts = 1, items = { { 4, 6, 24, 380, 400 }, { 9, 1, 1, 50, 50 } } } }
EverlootDB.houseScans = { Forever = { Alliance = { scanId = 's1', at = now } } }
Everloot.ownScanCache = nil
own = Everloot:OwnScan('Forever', 'Alliance')
assert(own.items[4][5] == 400 and not own.items[4][6], 'the newer full scan replaces the seen row for the item')
-- A full scan lists every item: a seen row no newer than the scan yields to it, even for an item the scan has none of.
assert(own.items[1] == nil and own.seen.since == 0 and own.seen.count == 2 and own.scanAt == now, 'older seen rows yield to the scan')
assert(Everloot.Window.CraftScanInfo(C.Context('Forever', 'Alliance', { scan = true })) == 'Your Alliance scan: just now',
  Everloot.Window.CraftScanInfo(C.Context('Forever', 'Alliance', { scan = true })))
now = now + 60
local again = S.Fold(false, exact)
own = Everloot:OwnScan('Forever', 'Alliance')
assert(own.items[4] == again and own.items[9][4] == 50 and own.seen.since == 1, 'a search after the scan wins for its item only')
assert(Everloot.Window.CraftScanInfo(C.Context('Forever', 'Alliance', { scan = true })) == 'Your Alliance scan: 1 min ago, 1 item seen since',
  Everloot.Window.CraftScanInfo(C.Context('Forever', 'Alliance', { scan = true })))
assert(own.scanAt == now - 60 and own.at == now, 'at is the newest fact, scanAt the full scan')
assert(C.Context('Forever', 'Alliance', { scan = true }):Market(4) == again[5], 'the estimate follows the newer search')

-- 5b. Over a scan with no search since, a result of unknown ownership leaves the scan's own row answering (#1980).
do
  local seenRows, rows = EverlootDB.seenAuctions, itemRows
  EverlootDB.seenAuctions = nil
  S.revision = S.revision + 1; S.cache = nil
  itemRows = { listing(1), listing(2) }
  assert(S.Fold(false, exact) == nil and EverlootDB.seenAuctions == nil, 'nothing is stored')
  own = Everloot:OwnScan('Forever', 'Alliance')
  assert(own.items[4][5] == 400 and not own.items[4][6] and not own.seen, 'the scan row stays in place')
  EverlootDB.seenAuctions, itemRows = seenRows, rows
  S.revision = S.revision + 1; S.cache = nil
end

-- 6. A search that finds nothing listed is a fact too: the item reads as none listed, and the estimate falls back.
itemRows = {}
local empty = S.Fold(false, exact)
assert(empty and empty[3] == 0 and empty[4] == 0, 'none listed is stored as zero units')
assert(select(2, C.Context('Forever', 'Alliance', { scan = true }):Market(4)) == 'community', 'no listed value: the community price prices it')
tip = {}
for _, l in ipairs(Everloot.PriceLines('Forever', 4)) do tip[#tip + 1] = tostring(l.text or l.left or '') end
assert(table.concat(tip, '\\n'):find('none listed', 1, true), 'the tooltip says none listed')

-- 7. Nothing seen ever enters the records: the uploads read EverlootDB.records only.
assert(#EverlootDB.records.auction_snapshot == 1 and EverlootDB.records.auction_scan == nil, 'no record was written by a search')
assert(EverlootDB.records.seenAuctions == nil and EverlootDB.seenAuctions, 'seen rows live outside the records')
local records = 0
for _ in pairs(EverlootDB.records) do records = records + 1 end
assert(records == 3, 'the records hold the fixture kinds and the scan only: ' .. records)

-- 8. The store is capped: the oldest seen rows leave first.
S.CAP = 3
for id = 100, 103 do
  now = now + 1
  itemRows = { { itemKey = { itemID = id, itemLevel = 1, itemSuffix = 0, battlePetSpeciesID = 0 }, quantity = 1, buyoutAmount = 10, auctionID = id, containsAccountItem = false, containsOwnerItem = false } }
  local key = itemRows[1].itemKey
  C_AuctionHouse.HasFullItemSearchResults = function(k) return k == key end
  C_AuctionHouse.GetNumItemSearchResults = function(k) return k == key and 1 or 0 end
  C_AuctionHouse.GetItemSearchResultInfo = function(k, i) return k == key and itemRows[i] or nil end
  assert(S.Fold(false, key), 'fold ' .. id)
end
local kept = 0
for _ in pairs(EverlootDB.seenAuctions.Forever.Alliance) do kept = kept + 1 end
assert(kept == 3 and EverlootDB.seenAuctions.Forever.Alliance[103] and not EverlootDB.seenAuctions.Forever.Alliance[4], 'the cap keeps the newest three')
S.CAP = 2000

-- 9. Off with the Auction scans switch; nothing while a scan runs; nothing with the house closed.
EverlootDB.toggles.auctions = false
assert(select(2, S.Fold(false, exact)) == 'off', 'the switch gates it')
EverlootDB.toggles.auctions = true
Everloot.auctionHouseOpen = false
assert(select(2, S.Fold(false, exact)) == 'closed', 'the house must be open')
Everloot.auctionHouseOpen = true

-- 10. The events reach it through the shared frame.
local fired = false
local before = S.revision
itemRows = { { itemKey = exact, quantity = 1, buyoutAmount = 900, auctionID = 21, containsAccountItem = false, containsOwnerItem = false } }
C_AuctionHouse.HasFullItemSearchResults = function(k) return k == exact end
C_AuctionHouse.GetNumItemSearchResults = function(k) return k == exact and 1 or 0 end
C_AuctionHouse.GetItemSearchResultInfo = function(k, i) return k == exact and itemRows[i] or nil end
for _, hook in ipairs(Everloot.frame.hooks or {}) do hook(Everloot.frame, 'ITEM_SEARCH_RESULTS_UPDATED', exact) end
assert(S.revision > before and EverlootDB.seenAuctions.Forever.Alliance[4][4] == 900, 'the search event folds the result')

-- 11. Who searched (#1938): a search on one character over another's scan names the searcher for the searched item and
-- the scanner for the rest. A seen row kept before names were kept shows no name.
local function tipFor(id, realm)
  local out = {}
  for _, l in ipairs(Everloot.PriceLines(realm == nil and 'Forever' or realm or nil, id)) do out[#out + 1] = tostring(l.text or l.left or '') end
  return table.concat(out, '\\n')
end
EverlootDB.houseScans = { Forever = { Alliance = { scanId = 's1', at = now, by = 'Scanner' } } }
Everloot.ownScanCache = nil
S.cache = nil
now = now + 30
UnitName = function(unit) if unit == 'player' then return 'Searcher' end end
local searched = S.Fold(false, exact)
assert(searched and searched[7] == 'Searcher', 'the seen row keeps who searched')
assert(tipFor(4):find('Your search, seen just now · by Searcher: min', 1, true), tipFor(4))
assert(tipFor(9):find('  1 listed · under 1 h ago · by Scanner · Alliance house', 1, true), 'the scanned item names the scanner: ' .. tipFor(9))
-- The same sources through the tooltip itself: at the open auction house with no key held the block is compact, and
-- its one price line keeps whose search or scan it is.
local function hoverText(id)
  local out = {}
  for _, l in ipairs(tooltipFor(id)) do out[#out + 1] = tostring(l.text) end
  return table.concat(out, '\\n')
end
assert(hoverText(4):find('AH low (seen) · by Searcher: ', 1, true), 'the compact quote names the searcher: ' .. hoverText(4))
assert(hoverText(9):find('AH low (scan) · by Scanner · Alliance house: ', 1, true), 'the compact quote names the scanner: ' .. hoverText(9))
EverlootDB.seenAuctions.Forever.Alliance[4] = { 4, 1, 1, 900, 900, now }
S.cache = nil; S.revision = S.revision + 1
assert(tipFor(4):find('Your search, seen just now: min', 1, true), 'an older seen row shows no name: ' .. tipFor(4))
assert(hoverText(4):find('AH low (seen): ', 1, true), 'an older seen row keeps the plain compact quote: ' .. hoverText(4))
UnitName = function() return 'Samplechar' end

-- 12. A scan kept on this character only (the realm was not read, so the lines are asked for with no realm) says so.
local oldGuid = UnitGUID
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000EV1D' end end
local key = Everloot.CharacterKey()
assert(key, 'the test world gives a character key')
EverlootDB.houseScans, EverlootDB.lastScans = nil, nil
EverlootDB.seenAuctions = nil
S.cache = nil; S.revision = S.revision + 1
Everloot.ownScanCache = nil
EverlootDB.localAuctionScans = { [key] = { Alliance = { full = { at = now, house = 'Alliance', items = { [9] = { 9, 1, 2, 60, 60 } } } } } }
local localTip = tipFor(9, false)
assert(localTip:find('  2 listed · under 1 h ago · this character only', 1, true), 'a character-only scan says so: ' .. localTip)
local localBuyout
for _, l in ipairs(Everloot.PriceLines(nil, 9)) do if l.buyout then localBuyout = l.buyout end end
assert(localBuyout and localBuyout.source == 'this character only', 'the compact quote carries the character-only marker')
assert(EverlootDB.localAuctionScans[key].Alliance.full.characterOnly == nil, 'the saved scan is not changed')
UnitGUID = oldGuid
""")
print("Auction seen rows contract: PASS")
