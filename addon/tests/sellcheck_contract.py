"""The vendor check in the auction house's Sell tab: the verdict from plain numbers, the reading of Blizzard's sell
frames through hooksecurefunc, the switch, and that it never posts or changes what Blizzard's frame holds."""
from pathlib import Path
import zlib
import json
from window_world import fresh

root = Path(__file__).parents[1]


def check_posting_presets():
    saved = "{ installId = 'preset-contract', toggles = {}, records = {} }"
    lua = fresh(saved, api, extra=(
        "modules/auctionmarket.lua", "modules/sellcheck.lua", "modules/sell_presets.lua",
    ))
    lua.execute(r"""
local E, S, P = Everloot, Everloot.SellCheck, Everloot.SellPresets
local function click(button) button.scripts.OnClick(button) end
local function entry(panel, name, quantity, price)
  panel.name:SetText(name)
  panel.quantity:SetText(tostring(quantity))
  panel.price:SetText(tostring(price))
  click(panel.save)
end
local frame = sellFrame()
frame.max = 160
frame.duration = 2
frame.GetDuration = function(self) return self.duration end
frame.GetMaxQuantity = function(self) return self.max end
frame.QuantityInput = { SetQuantity = function(_, q) frame.quantity = q; frame:UpdatePostState() end }
frame.Duration = { SetDuration = function(_, d) frame.duration = d; frame:UpdatePostState() end }
AuctionHouseFrame = { CommoditiesSellFrame = frame }
C_AuctionHouse = {
  SupportsCopperValues = function() return false end,
  CalculateCommodityDeposit = function(id, duration, quantity) return duration * quantity * 10 end,
  GetItemKeyFromItem = function(location) return { itemID = location.id, itemLevel = 0, itemSuffix = 0, battlePetSpeciesID = 0 } end,
  GetItemKeyInfo = function(key) return { isCommodity = true } end,
}
local house = "Horde"
E.MarketHouse = function() return house end
assert(S.Attach())
setSell(frame, 2589, 2500, 20, 400)
local panel = P.panels[frame]
assert(panel.button.shown and not panel.editor.shown, "presets are available beside Sell")
-- The window says what it is for, sits beside the Sell form rather than over the fields it fills, names the button
-- by what it does, and says that posting stays the player's press.
assert(panel.purpose.text == "Save how you post this item, then fill the Sell form with one click.", "purpose line: " .. tostring(panel.purpose.text))
assert(panel.editor.point[1] == "TOPLEFT" and panel.editor.point[2] == frame and panel.editor.point[3] == "TOPRIGHT",
  "the window docks to the right of the Sell form, clear of the item slot and price fields")
assert(panel.apply.text == "Fill the Sell form", "the button says what it does: " .. tostring(panel.apply.text))
assert(panel.hint.text == "You still press Create Auction.", "and the hint says what it does not do")
click(panel.button)
assert(panel.status.text:find("No presets for", 1, true) and panel.status.text:find("then Save", 1, true),
  "an item without presets says so: " .. tostring(panel.status.text))
entry(panel, "Small stack", 20, 2500)
click(panel.new)
entry(panel, "Bulk stack", 100, 2800)
assert(panel.name:GetText() == "Bulk stack")
click(panel.previous)
assert(panel.name:GetText() == "Small stack" and panel.quantity:GetText() == "20")
assert(panel.preview.text:find(E.Coins(47500), 1, true) and panel.preview.text:find(E.Coins(400), 1, true), "faction proceeds and deposit")
click(panel.duration)
click(panel.apply)
assert(frame.quantity == 20 and frame.unit == 2500 and frame.duration == 3 and posted == 0, "apply fills the native form without posting")
assert(not panel.editor.shown, "applying gives the stock Sell form back to the player")
click(panel.button)
entry(panel, "Edited", 22, 2600)
click(panel.next)
assert(panel.name:GetText() == "Bulk stack", "editing one preset leaves the other in place")
click(panel.delete)
click(panel.delete)
assert(panel.name:GetText() == "Edited" and panel.quantity:GetText() == "22", "deleting one preset keeps the edited one")

-- A reopened Sell frame starts with the saved data. Changing the house closes an old preview.
click(panel.button); click(panel.button)
assert(panel.name:GetText() == "Edited" and panel.price:GetText() == "26s", "the price shows in coins: " .. tostring(panel.price:GetText()))
house = "Neutral"
frame:UpdatePostState()
assert(not panel.editor.shown, "the previous house's preview closes")
click(panel.button)
assert(panel.preview.text:find(E.Coins(48620), 1, true), "neutral house uses its own cut")
frame.max = 10
click(panel.apply)
assert(frame.quantity == 20 and frame.unit == 2500 and frame.duration == 3 and posted == 0, "insufficient items leave Sell fields untouched")
frame.max = 160
panel.price:SetText("2651")
click(panel.apply)
assert(frame.quantity == 20 and frame.unit == 2500, "the house cannot represent a fractional silver price")
panel.price:SetText("2600")
local setPrice = frame.PriceInput.SetAmount
frame.PriceInput.SetAmount = function(self, price)
  if price == 2600 then return setPrice(self, 2501) end
  return setPrice(self, price)
end
click(panel.apply)
assert(frame.quantity == 20 and frame.unit == 2500 and frame.duration == 3, "a rejected field restores the earlier Sell values")
assert(panel.editor.shown, "the failure stays visible")
frame.PriceInput.SetAmount = setPrice
setSell(frame, 4306, 1900, 1, 20)
assert(not panel.editor.shown)
click(panel.button)
assert(panel.name:GetText() == "", "another item has its own presets")
-- Coins typed as coins, a name made from the values when none is typed, and the arrows naming the preset.
panel.quantity:SetText("1")
panel.price:SetText("14s 65c")
click(panel.save)
assert(EverlootDB.sellPresets['4306'][1].unit == 1465, "14s 65c is 1465 copper")
assert(panel.price:GetText() == "14s 65c", "and shows back as coins: " .. tostring(panel.price:GetText()))
local expected = "1 at 14s 65c, " .. panel.duration.text:lower()
assert(panel.name:GetText() == expected, "a default name from the values: " .. tostring(panel.name:GetText()))
assert(panel.position.text == expected .. " (1 of 1)", "the arrows name the preset: " .. tostring(panel.position.text))
panel.price:SetText("1g 2s")
click(panel.save)
assert(EverlootDB.sellPresets['4306'][1].unit == 10200 and panel.price:GetText() == "1g 2s", "gold and silver parse too")
panel.price:SetText("1465c")
click(panel.save)
assert(EverlootDB.sellPresets['4306'][1].unit == 1465, "a copper suffix parses")
panel.price:SetText("1465")
click(panel.save)
assert(EverlootDB.sellPresets['4306'][1].unit == 1465, "a bare number is still copper")
click(panel.delete); click(panel.delete)

-- Blizzard's non-commodity item keys distinguish different suffixes of the same base item.
local gear = sellFrame()
AuctionHouseFrame = { ItemSellFrame = gear }
C_AuctionHouse.GetItemKeyFromItem = function(location)
  return { itemID = location.id, itemLevel = 30, itemSuffix = location.suffix, battlePetSpeciesID = 0 }
end
C_AuctionHouse.GetItemKeyInfo = function() return { isCommodity = false } end
assert(S.Attach())
gear.item, gear.unit = { id = 100, suffix = -6 }, 2500
gear:UpdatePostState()
local itemPanel = P.panels[gear]
click(itemPanel.button)
entry(itemPanel, "Of the Bear", 1, 2500)
gear.item = { id = 100, suffix = -7 }
gear:UpdatePostState()
assert(not itemPanel.editor.shown, "same base item with another suffix invalidates the editor")
click(itemPanel.button)
assert(itemPanel.name:GetText() == "", "another suffix cannot pick up the saved price")
""")
    row = lua.eval("EverlootDB.sellPresets['2589'][1]")
    saved = ("{ installId='preset-contract', toggles={}, records={}, sellPresets={['2589']={{"
             f"name={json.dumps(row['name'])},quantity={row['quantity']},unit={row['unit']},duration={row['duration']}"
             "}}} }")
    reloaded = fresh(saved, api, extra=(
        "modules/auctionmarket.lua", "modules/sellcheck.lua", "modules/sell_presets.lua",
    ))
    reloaded.execute(r"""
local frame = sellFrame()
AuctionHouseFrame = { CommoditiesSellFrame = frame }
C_AuctionHouse = {
  GetItemKeyFromItem = function(location) return { itemID = location.id } end,
  GetItemKeyInfo = function() return { isCommodity = true } end,
}
assert(Everloot.SellCheck.Attach())
setSell(frame, 2589, 100, 1, 0)
local panel = Everloot.SellPresets.panels[frame]
panel.button.scripts.OnClick()
assert(panel.name:GetText() == "Edited" and panel.price:GetText() == "26s", "saved presets survive an addon reload")
""")


def check_far_below():
    """A price far below this house's normal price (S.FAR_BELOW): what the normal price is, when nothing is said, and
    that the box and Post stay as they were."""
    lua = fresh("{ installId = 'far-below-contract', toggles = {}, records = {} }", api, extra=(
        "modules/disenchant_data.lua", "modules/disenchant.lua", "modules/auctionmarket.lua", "modules/sellcheck.lua",
    ))
    lua.execute(r"""
local E, S = Everloot, Everloot.SellCheck
assert(S.FAR_BELOW == 0.40 and S.BULK_SHARE == 0.25, 'the numbers the cases below stand on')
local WARN, NONE = "far below this house's normal price", 'No normal price to compare.'

-- The other listings alone. Rows are { unit, quantity, sellers }, in the order the house answers.
local function normal(unit, ...)
  local rows = {}
  for _, r in ipairs({ ... }) do rows[#rows + 1] = { unit = r[1], quantity = r[2], owners = r[3] } end
  return S.ListedNormal(rows, unit)
end
local function expect(name, value, going, wantValue, wantGoing)
  assert(value == wantValue and going == wantGoing, name .. ': ' .. tostring(value) .. ', ' .. tostring(going))
end
local v, g = normal(100, { 1000, 200 }, { 100, 3 }); expect('large stock, small cheap listing', v, g, 1000, false)
v, g = normal(100, { 100, 2 }, { 1000, 8 }); expect('small stock, cheap listing left out', v, g, 1000, false)
v, g = normal(95, { 100, 2 }, { 300, 3 }, { 1000, 95 }); expect('a second cheap listing is left out too', v, g, 1000, false)
v, g = normal(100, { 100, 25 }, { 1000, 75 }); expect('a quarter of the stock is the going price', v, g, nil, true)
v, g = normal(100, { 100, 24 }, { 1000, 76 }); expect('just under a quarter is not', v, g, 1000, false)
v, g = normal(100, { 100, 5 }, { 1000, 6 }); expect('five units never set the going price', v, g, 1000, false)
v, g = normal(100, { 100, 6 }, { 1000, 6 }); expect('six of twelve do', v, g, nil, true)
v, g = normal(100, { 100, 3 }, { 1000, 5 }); expect('five units left are too few', v, g, nil, false)
v, g = normal(100, { 100, 40, 1 }); expect('one seller alone shows no drop and no normal price', v, g, nil, false)
v, g = normal(100, { 100, 40, 4 }); expect('four sellers in one row are the going price', v, g, nil, true)
v, g = normal(100, { 100, 40 }); expect('one row with an unknown number of sellers is not taken for one', v, g, nil, true)
v, g = normal(600, { 1000, 100 }); expect('exactly 40% under', v, g, 1000, false)
v, g = normal(601, { 1000, 100 }, { 1001, 100 }); expect('a copper nearer', v, g, nil, true)

-- The sell windows, with a stubbed live book, shared prices and the player's own scans.
local goods, gear = sellFrame(), sellFrame()
AuctionHouseFrame = { CommoditiesSellFrame = goods, ItemSellFrame = gear }
C_AuctionHouse = {
  GetItemKeyFromItem = function(location)
    return { itemID = location.id, itemLevel = location.level or 0, itemSuffix = location.suffix or 0, battlePetSpeciesID = 0 }
  end,
  GetItemKeyInfo = function(key) return { isCommodity = key.itemID ~= 100 } end,
}
assert(S.Attach())
local house = 'Alliance'
E.MarketHouse = function() return house end
local book
local postingDepth = E.AuctionMarket.PostingDepth
E.AuctionMarket.PostingDepth = function() return book end
local function list(...)
  local rows, minimum = {}, nil
  for _, r in ipairs({ ... }) do
    rows[#rows + 1] = { unit = r[1], quantity = r[2], owners = r[3] }
    minimum = math.min(minimum or r[1], r[1])
  end
  book = { at = now, rows = rows, minimum = minimum }
end
local function shared(row, asOf)
  EverlootPricesDB = { realms = {} }
  if row then
    EverlootPricesDB.realms['forever|alliance'] = { data = row, sum = E.Adler32(row), dataAsOf = asOf or '2026-11-17' }
    EverlootPricesDB.realms['forever|neutral'] = EverlootPricesDB.realms['forever|alliance']
  end
  E:ResetPrices()
end
-- { day, quantity, min, value } of item 300 (or `id`) in one complete scan each.
local realm = E.CurrentAuctionMarket()
local function scanned(id, ...)
  local rows = {}
  for i, s in ipairs({ ... }) do
    rows[i] = { realm = realm, house = house, scanId = 'scan' .. i, capturedAt = s[1] .. 'T12:00:00Z', parts = 1, part = 1,
      items = { { id, 1, s[2], s[3], s[4] } } }
  end
  EverlootDB.records.auction_snapshot = rows
end
local function post(frame, item, unit, quantity)
  frame.item, frame.unit, frame.quantity, frame.deposit = item, unit, quantity, 0
  frame:UpdatePostState()
  assert(frame.unit == unit and frame.quantity == quantity and posted == 0, 'the box and Post are left alone')
  return S.notes[frame].shown and S.notes[frame].text or ''
end
local function has(text, part) return text:find(part, 1, true) ~= nil end
local function each(copper) return E.PriceCoinIcons(copper) .. ' each' end
local herb = { id = 500 } -- a commodity a vendor pays 5c for
shared(nil)

-- Large stock, a small cheap listing: the price, the normal price, its source and age, and the units.
list({ 100, 3 }, { 1000, 200 })
local text = post(goods, herb, 100, 20)
assert(has(text, WARN) and S.last.low, text)
assert(has(text, 'Your price is ' .. each(100) .. '. The normal price here is ' .. each(1000) .. ', from the other listings, read just now.'), text)
assert(has(text, '3 of the 203 other units listed here are priced this far below it.'), text)
assert(not has(text, NONE) and has(text, 'Your price matches the lowest competing ask'), 'the present lines stay')
assert(text:find('lowest competing ask', 1, true) < text:find(WARN, 1, true), 'and come first')
list({ 100, 1 }, { 1000, 200 })
assert(has(post(goods, herb, 100, 20), '1 of the 201 other units listed here is priced this far below it.'))
list({ 1000, 200 })
assert(has(post(goods, herb, 100, 20), 'None of the 200 other units listed here is priced this far below it.'))

-- Both sides of the cut-off, to the copper, for a stack and for one unit.
list({ 1000, 100 }, { 1001, 100 })
assert(has(post(goods, herb, 600, 20), WARN) and not has(post(goods, herb, 601, 20), WARN))
assert(has(post(goods, herb, 600, 1), WARN) and not has(post(goods, herb, 601, 1), WARN))
assert(not has(post(goods, herb, 601, 20), NONE), 'a normal price is known, so nothing more is said')

-- Small stock: the cheap listing would set the market value of a ten-unit market, and is left out of it.
list({ 100, 2 }, { 1000, 8 })
text = post(goods, herb, 100, 5)
assert(has(text, WARN) and has(text, 'normal price here is ' .. each(1000)) and has(text, '2 of the 10 other units'), text)

-- A real drop: much of the stock is near the price. Nothing is said, even with a high price from yesterday.
shared('500,1000,900,1000,200,2026-11-16,3')
list({ 100, 60 }, { 110, 40 }, { 1000, 100 })
text = post(goods, herb, 100, 20)
assert(not has(text, WARN) and not has(text, NONE), text)
-- Ordinary undercutting of a normal market.
list({ 980, 10 }, { 1000, 200 })
text = post(goods, herb, 931, 20)
assert(not has(text, WARN) and not has(text, NONE), text)

-- The cheap listing is the only one: yesterday's shared price, dated, or a plain statement that there is none.
list({ 100, 20, 1 })
text = post(goods, herb, 100, 20)
assert(has(text, WARN) and has(text, each(1000) .. ', from the shared price of Nov 16 (yesterday).'), text)
assert(has(text, '20 of the 20 other units listed here are priced this far below it.'), text)
shared(nil)
text = post(goods, herb, 100, 20)
assert(not has(text, WARN) and has(text, NONE), text)

-- With no listings known the count is left out, and without a normal price nothing is said.
book = nil
assert(post(goods, herb, 100, 20) == '')
shared('500,1000,900,1000,200,2026-11-16,3')
text = post(goods, herb, 100, 20)
assert(has(text, WARN) and not has(text, 'units listed'), text)

-- Prices that do not count: thin, stale, an old file, and today's, which can hold the cheap listing itself.
list({ 100, 3 })
for name, case in pairs({
  thin = { '500,1000,900,1000,5,2026-11-16,3' }, stale = { '500,1000,900,1000,200,2026-11-14,3' },
  file = { '500,1000,900,1000,200,2026-11-16,3', '2026-11-14' }, today = { '500,1000,900,1000,200,2026-11-17,3' },
  other = { '501,1000,900,1000,200,2026-11-16,3' },
}) do
  shared(case[1], case[2])
  text = post(goods, herb, 100, 20)
  assert(has(text, NONE) and not has(text, WARN), name .. ': ' .. text)
end
shared('500,1000,900,1000,6,2026-11-15,3')
text = post(goods, herb, 100, 20)
assert(has(text, WARN) and has(text, 'Nov 15 (2 days ago)') and not has(text, NONE), 'six units, two days old: ' .. text)

-- When both are known the lower one counts: leftovers at a dear price do not make a normal price look far below.
shared('500,1000,900,1000,200,2026-11-16,3')
list({ 900, 3 }, { 5000, 50 })
text = post(goods, herb, 900, 20)
assert(not has(text, WARN) and not has(text, NONE), text)
list({ 100, 3 }, { 800, 50 })
assert(has(post(goods, herb, 100, 20), 'normal price here is ' .. each(800) .. ', from the other listings'))

-- The player's own full scan of an earlier day: the newer source wins; today's and one a cheap ask was in do not count.
shared(nil)
list({ 100, 3 })
scanned(500, { '2026-11-15', 80, 900, 950 }, { '2026-11-16', 80, 1100, 1200 }, { '2026-11-17', 80, 90, 95 })
text = post(goods, herb, 100, 20)
assert(has(text, WARN) and has(text, each(1200) .. ', from your scan of Nov 16 (yesterday).'), text)
shared('500,1000,900,1000,200,2026-11-15,3')
assert(has(post(goods, herb, 100, 20), 'from your scan of Nov 16'))
scanned(500, { '2026-11-15', 80, 900, 950 })
shared('500,1000,900,1000,200,2026-11-16,3')
assert(has(post(goods, herb, 100, 20), 'from the shared price of Nov 16'))
shared(nil)
for name, scan in pairs({ thin = { '2026-11-16', 5, 1000, 1000 }, stale = { '2026-11-14', 80, 1000, 1000 },
  today = { '2026-11-17', 80, 1000, 1000 }, cheap = { '2026-11-16', 80, 600, 1000 } }) do
  scanned(500, scan)
  assert(has(post(goods, herb, 100, 20), NONE), 'own scan, ' .. name)
end
scanned(500, { '2026-11-16', 80, 601, 1000 })
assert(has(post(goods, herb, 100, 20), WARN), 'a scan with an ordinary low ask counts')

-- Weapons and armor: live listings are always of this version. A price kept by item id can come from another version, so
-- it is never the normal price, whichever version is posted (item 100 is level 10) and with or without live listings.
EverlootDB.records.auction_snapshot = {}
shared('100,100000,90000,100000,20,2026-11-16,3')
list({ 10000, 1 })
for name, item in pairs({ plain = { id = 100, level = 10 }, suffix = { id = 100, level = 10, suffix = -6 }, level = { id = 100, level = 13 } }) do
  text = post(gear, item, 10000, 1)
  assert(has(text, NONE) and not has(text, WARN), name .. ': ' .. text)
end
list({ 10000, 1 }, { 100000, 1 }, { 110000, 5 })
assert(has(post(gear, { id = 100, level = 10, suffix = -6 }, 10000, 1), 'from the other listings'))
-- One cheap plain listing and six dear ones of another version, saved under one item id by an earlier full scan.
shared(nil)
list({ 10000, 1 })
do
  local _, quantity, minimum, average = E.ScanSummary({ { 100000, 1, 100000 }, { 100000, 6, 600000 } })
  scanned(100, { '2026-11-16', quantity, minimum, average })
end
text = post(gear, { id = 100, level = 10 }, 10000, 1)
assert(has(text, NONE) and not has(text, WARN), text)
book = nil
assert(not has(post(gear, { id = 100, level = 10 }, 10000, 1), WARN), 'and none without live listings')
-- Something else the house lists one by one, such as a pattern, has one version: its earlier price counts.
do
  local instant = GetItemInfoInstant
  GetItemInfoInstant = function(id) return id, '', '', '', 1, id == 100 and 9 or nil end
  list({ 10000, 1 })
  assert(has(post(gear, { id = 100, level = 10 }, 10000, 1), 'from your scan of Nov 16'))
  GetItemInfoInstant = instant
end
EverlootDB.records.auction_snapshot = {}

-- The neutral house's larger cut changes the proceeds, not the comparison of prices.
house = 'Neutral'
shared(nil)
list({ 1000, 200 })
assert(has(post(goods, herb, 600, 20), WARN) and not has(post(goods, herb, 601, 20), WARN))
text = post(goods, herb, 950, 20)
assert(not has(text, WARN) and has(text, E.PriceCoinIcons(16150) .. ' after the cut if sold'), text)
house = 'Alliance'

-- A vendor pays more and the price is far below normal: the vendor warning keeps its place, its words and its level.
list({ 100, 3 }, { 1000, 200 })
text = post(goods, { id = 300 }, 100, 20)
assert(S.last.level == 'vendor' and S.last.low and S.last.lines[1].text == 'Everloot: a vendor pays more', text)
assert(has(text, WARN) and S.last.lines[1].color[2] == 0.4, text)
for _, line in ipairs(S.last.lines) do
  if has(line.text, WARN) then assert(line.color[1] == 1 and line.color[2] == 0.67, 'the new heading is amber') end
end

-- A failure in the new part never costs the player the other lines.
local listedNormal = S.ListedNormal
S.ListedNormal = function() error('broken') end
text = post(goods, { id = 300 }, 100, 20)
assert(has(text, 'a vendor pays more') and has(text, 'lowest competing ask') and not has(text, WARN))
S.ListedNormal = listedNormal

-- The same through the real live book: the game's complete commodity result, read by RecordDepth and PostingDepth.
-- One row can hold several sellers at one price.
E.AuctionMarket.PostingDepth = postingDepth
AuctionHouseFrameDisplayMode = { CommoditiesBuy = 'commodities' }
AuctionHouseFrame.GetDisplayMode = function() return 'commodities' end
AuctionHouseFrame.CommoditiesBuyFrame = { GetItemID = function() return 500 end }
E.auctionHouseOpen = true
E.Scanning = function() return false end
local result
C_AuctionHouse.HasFullCommoditySearchResults = function() return true end
C_AuctionHouse.GetNumCommoditySearchResults = function() return #result end
C_AuctionHouse.GetCommoditySearchResultInfo = function(_, i) return result[i] end
-- Rows are { unit, quantity, sellers }.
local function answered(...)
  result = {}
  for i, r in ipairs({ ... }) do
    result[i] = { itemID = 500, unitPrice = r[1], quantity = r[2], totalNumberOfOwners = r[3],
      containsAccountItem = false, containsOwnerItem = false }
  end
  E.AuctionMarket.RecordDepth(AuctionHouseFrame, true, 500)
  local live = E.AuctionMarket.PostingDepth(herb)
  assert(live and #live.rows == #result, 'the live book is read')
end
shared('500,1000,900,1000,200,2026-11-16,3')
answered({ 100, 40, 4 })
text = post(goods, herb, 100, 20)
assert(has(text, 'matches the lowest competing ask') and not has(text, WARN) and not has(text, NONE), 'four sellers: ' .. text)
answered({ 100, 40, 1 })
text = post(goods, herb, 100, 20)
assert(has(text, WARN) and has(text, 'from the shared price of Nov 16') and has(text, '40 of the 40 other units'), 'one seller: ' .. text)
answered({ 100, 40 })
assert(not has(post(goods, herb, 100, 20), WARN), 'an unknown number of sellers')
answered({ 100, 3, 2 }, { 1000, 200, 5 })
text = post(goods, herb, 100, 20)
assert(has(text, WARN) and has(text, 'from the other listings') and has(text, '3 of the 203 other units'), 'a few cheap units: ' .. text)

-- An item auction is a fixed stack with its own auction ID: one seller, also when the game gives no number.
-- Item 100 is here something with one version, such as a pattern, so its earlier shared price counts.
local instantInfo = GetItemInfoInstant
GetItemInfoInstant = function(id) return id, '', '', '', 1, id == 100 and 9 or nil end
local sword = { id = 100, level = 10 }
local key = C_AuctionHouse.GetItemKeyFromItem(sword)
AuctionHouseFrameDisplayMode.ItemBuy = 'items'
AuctionHouseFrame.GetDisplayMode = function() return 'items' end
AuctionHouseFrame.ItemBuyFrame = { itemKey = key }
C_AuctionHouse.HasFullItemSearchResults = function() return true end
C_AuctionHouse.GetNumItemSearchResults = function() return #result end
C_AuctionHouse.GetItemSearchResultInfo = function(_, i) return result[i] end
-- Rows are { unit, quantity, sellers }.
local function auctioned(...)
  result = {}
  for i, r in ipairs({ ... }) do
    result[i] = { itemKey = key, auctionID = i, buyoutAmount = r[1] * r[2], quantity = r[2], totalNumberOfOwners = r[3],
      containsAccountItem = false, containsOwnerItem = false }
  end
  E.AuctionMarket.RecordDepth(AuctionHouseFrame, false, key)
  local live = E.AuctionMarket.PostingDepth(sword)
  assert(live and #live.rows == #result, 'the live book is read')
end
shared('100,1000,900,1000,200,2026-11-16,3')
for name, sellers in pairs({ missing = false, one = 1 }) do
  auctioned({ 100, 20, sellers or nil })
  text = post(gear, sword, 100, 1)
  assert(has(text, WARN) and has(text, 'from the shared price of Nov 16') and has(text, '20 of the 20 other units'),
    'one auction, number of sellers ' .. name .. ': ' .. text)
end
auctioned({ 100, 20, 4 })
assert(not has(post(gear, sword, 100, 1), WARN), 'a number the game gives is used')
auctioned({ 100, 10 }, { 100, 10 })
text = post(gear, sword, 100, 1)
assert(not has(text, WARN) and not has(text, NONE), 'two auctions near the price are the going price: ' .. text)
GetItemInfoInstant = instantInfo

-- The Sell check's own switch covers it, and nothing is recorded.
EverlootDB.sellCheck = false
assert(post(goods, herb, 100, 20) == '')
EverlootDB.sellCheck = nil
assert(has(post(goods, herb, 100, 20), WARN) and #EverlootDB.records.auction_snapshot == 0)
""")


api = """
now = 1794873600 + 3600
-- Today is the test's own day, not the machine's, so the price ages below never go stale.
date = function(format, t) return os.date(format, t or now) end
-- Item 100: uncommon armor, item level 10 (a disenchant band), sells to a vendor for 20c each.
-- Item 300: a reagent that sells to a vendor for 1s each. Item 400: no vendor price.
GetItemInfo = function(id)
  if id == 100 then return 'Item 100', 'item:100', 2, 10, 1, '', '', 1, '', 123, 20, 4 end
  if id == 300 then return 'Item 300', 'item:300', 1, 10, 1, '', '', 20, '', 123, 100, 7 end
  if id == 400 then return 'Item 400', 'item:400', 1, 10, 1, '', '', 20, '', 123, 0, 7 end
  return 'Item ' .. id, 'item:' .. id, 1, 10, 1, '', '', 1, '', 123, 5, 7
end
C_Item = { GetItemID = function(location) return location.id end }
hooks = {}
hooksecurefunc = function(target, method, f)
  local original = target[method]
  target[method] = function(...) local r = original(...); f(...); return r end
  hooks[#hooks + 1] = method
end
posted = 0
-- Blizzard's sell frame as the client builds it: the methods the check reads, and a Post that counts.
function sellFrame()
  local f = CreateFrame('Frame')
  f.PostButton = CreateFrame('Button')
  -- The stub frame answers any unknown key with a function, so its own fields are read with rawget.
  f.Deposit = { GetAmount = function() return rawget(f, 'deposit') or 0 end }
  f.GetItem = function(self) return rawget(self, 'item') end
  f.GetQuantity = function(self) return rawget(self, 'quantity') or 1 end
  f.GetTotalPrice = function(self) return (rawget(self, 'quantity') or 1) * (rawget(self, 'unit') or 0) end
  f.UpdatePostState = function(self) self.updated = (rawget(self, 'updated') or 0) + 1 end
  f.PostItem = function() posted = posted + 1 end
  -- The price box, Blizzard's default (a multiple of the vendor price) and the price of a matched listing.
  f.PriceInput = {
    GetAmount = function() return rawget(f, 'unit') or 0 end,
    SetAmount = function(_, v) f.unit = v; f:UpdatePostState() end,
  }
  f.GetDefaultPrice = function(self) return rawget(self, 'default') or 100 end
  f.GetSearchResultPrice = function(self) return rawget(self, 'searchPrice') end
  f.UpdatePriceSelection = function(self) end
  return f
end
function setSell(f, id, unit, quantity, deposit)
  f.item = id and { id = id } or nil
  f.unit, f.quantity, f.deposit = unit, quantity, deposit
  f:UpdatePostState()
end
"""
check_posting_presets()
check_far_below()
lua = fresh(api=api, extra=("modules/disenchant_data.lua", "modules/disenchant.lua", "modules/sellcheck.lua"))

# The verdict alone, from plain numbers.
lua.execute(r"""
local S = Everloot.SellCheck
local function text(v) local t = {}; for _, l in ipairs(v.lines) do t[#t + 1] = l.text end; return table.concat(t, '\n') end
assert(S.Cut('Alliance') == 0.05 and S.Cut('Horde') == 0.05 and S.Cut('Neutral') == 0.15 and S.Cut(nil) == 0.05)

-- 1s posted, 5% cut: 95c in hand; a vendor pays 1s now. Red, and the deposit is named.
local v = S.Verdict({ quantity = 1, total = 100, deposit = 15, house = 'Alliance', vendorUnit = 100 })
assert(v.level == 'vendor', v.level)
assert(text(v):find('a vendor pays more') and text(v):find('95') and text(v):find('5%% cut') and text(v):find('deposit'))
assert(v.lines[1].color[1] == 1 and v.lines[1].color[2] == 0.4, 'the heading is the tooltip warning red')

-- Exactly the vendor price after the cut is still not worth posting.
v = S.Verdict({ quantity = 1, total = 106, house = 'Alliance', vendorUnit = 100 })
assert(v.level == 'vendor', 'floor(106 * 0.95) = 100')
assert(text(v):find('a vendor pays the same', 1, true), 'a tie says both payouts are equal')

-- The neutral house's 15% turns a sale that beats the vendor at a faction house into a loss.
assert(S.Verdict({ quantity = 1, total = 115, deposit = 0, house = 'Alliance', vendorUnit = 100 }).level == nil)
assert(S.Verdict({ quantity = 1, total = 115, deposit = 0, house = 'Neutral', vendorUnit = 100 }).level == 'vendor')

-- 20 for 30s: 28s 50c after the cut, 8s 50c above the 20s a vendor pays, but the deposit is 10s: amber.
v = S.Verdict({ quantity = 20, total = 3000, deposit = 1000, house = 'Horde', vendorUnit = 100 })
assert(v.level == 'thin', v.level)
assert(text(v):find('barely beats a vendor') and text(v):find('for all 20'))
-- With a deposit smaller than the gain, nothing is said.
assert(#S.Verdict({ quantity = 20, total = 3000, deposit = 500, house = 'Horde', vendorUnit = 100 }).lines == 0)
v = S.Verdict({ quantity = 20, total = 3000, deposit = 500, house = 'Horde', competitorUnit = 140 })
assert(text(v):find('above the lowest competing ask', 1, true) and text(v):find('after the cut', 1, true)
  and text(v):find('deposit if unsold', 1, true), 'a fresh variant comparison gives the player the posting economics')

-- The player's price beats the vendor, but this house's current value after the cut does not.
v = S.Verdict({ quantity = 1, total = 500, deposit = 10, house = 'Alliance', vendorUnit = 100, marketUnit = 104,
  marketSource = 'your scan 2026-11-17' })
assert(v.level == 'market' and text(v):find('your scan 2026%-11%-17') and text(v):find('may not sell'))
assert(#S.Verdict({ quantity = 1, total = 500, deposit = 10, house = 'Alliance', vendorUnit = 100, marketUnit = 300 }).lines == 0)

-- Disenchanting: said when its materials after the cut beat both the sale and the vendor.
v = S.Verdict({ quantity = 1, total = 200, deposit = 5, house = 'Alliance', vendorUnit = 20, disenchantUnit = 400 })
assert(v.level == 'disenchant' and text(v):find('disenchanting looks better') and text(v):find('needs an enchanter'))
v = S.Verdict({ quantity = 1, total = 30, deposit = 5, house = 'Alliance', vendorUnit = 100, disenchantUnit = 400 })
assert(v.level == 'vendor' and text(v):find('Disenchanted, its materials'), 'both said, the vendor first')
assert(#S.Verdict({ quantity = 1, total = 900, deposit = 5, house = 'Alliance', vendorUnit = 20, disenchantUnit = 400 }).lines == 0)

-- Nothing it cannot back: no vendor price, no price typed, no quantity, a secret or odd number.
assert(#S.Verdict({ quantity = 1, total = 50, deposit = 5, house = 'Alliance' }).lines == 0)
assert(#S.Verdict({ quantity = 1, total = 50, deposit = 5, house = 'Alliance', vendorUnit = 0 }).lines == 0)
assert(#S.Verdict({ quantity = 1, total = 0, house = 'Alliance', vendorUnit = 100 }).lines == 0)
assert(#S.Verdict({ quantity = 0, total = 50, house = 'Alliance', vendorUnit = 100 }).lines == 0)
assert(#S.Verdict({ quantity = 1, total = 50.5, house = 'Alliance', vendorUnit = 100 }).lines == 0)
""")

# Blizzard's sell frames: hooked once, read after each of Blizzard's updates, never posted or changed.
lua.execute(r"""
local S = Everloot.SellCheck
AuctionHouseFrame = { ItemSellFrame = sellFrame(), CommoditiesSellFrame = sellFrame() }
local items, goods = AuctionHouseFrame.ItemSellFrame, AuctionHouseFrame.CommoditiesSellFrame
assert(S.Attach() and S.Attach(), 'attaching twice is harmless')
assert(#hooks == 4, 'the post state and the price selection of each sell frame, hooked once')
local note = S.notes[goods]
assert(note and not note:IsShown())
local own = {}
for key in pairs(goods) do own[key] = true end
for _, key in ipairs({ 'everlootSellNote', 'everlootSellHooked' }) do assert(not own[key], 'nothing written into Blizzard frames') end

-- 20 of the reagent at 1s each: 95c each after the cut, under the 1s a vendor pays.
setSell(goods, 300, 100, 20, 300)
assert(goods.updated == 1, "Blizzard's own update still runs")
assert(note:IsShown() and note.text:find('a vendor pays more') and S.last.level == 'vendor')
assert(goods.unit == 100 and goods.quantity == 20 and goods.deposit == 300, 'the check never changes the price, quantity or deposit')

-- Raised to 5s each: the warning goes away.
setSell(goods, 300, 500, 20, 300)
assert(not note:IsShown() and S.last == nil)

-- An item with no vendor price: nothing to compare.
setSell(goods, 400, 1, 1, 0)
assert(not note:IsShown())

-- The item taken out of the slot clears the note.
setSell(goods, 300, 50, 1, 15)
assert(note:IsShown())
setSell(goods, nil)
assert(not note:IsShown())

-- The switch: off hides it at once, back on shows it again.
setSell(goods, 300, 50, 1, 15)
EverlootDB.sellCheck = false
goods:UpdatePostState()
assert(not note:IsShown())
EverlootDB.sellCheck = nil
goods:UpdatePostState()
assert(note:IsShown())

-- A secret value reads as missing: no note, no error.
local secretTotal = {}
SECRET[secretTotal] = true
goods.GetTotalPrice = function() return secretTotal end
goods:UpdatePostState()
assert(not note:IsShown())

-- A sell frame that errors while being read leaves Blizzard's update intact.
items.GetQuantity = function() error('boom') end
setSell(items, 300, 50, 1, 15)
assert(items.updated == 1 and not S.notes[items]:IsShown())
assert(posted == 0, 'never posts')
""")

# The settings switch: in the auction group, live, on by default, off in the collect-only setup.
lua.execute(r"""
local O = Everloot.Options
local row
for _, r in ipairs(O.ROWS) do if r.key == 'sellCheck' then row = r end end
assert(row and row.group == 'auction' and row.field and row.live and not row.defaultOff)
assert(O.SETUP.everything.fields.sellCheck == true and O.SETUP.collect.fields.sellCheck == false)
""")

# House prices and the disenchant estimate come from the same file the tooltip reads, for this house only.
def block(data):
    lua.execute(f"EverlootPricesDB = {{ disenchant = {{ data = {json.dumps(data)}, sum = {zlib.adler32(data.encode())}, dataAsOf = '2026-11-17T00:00:00Z' }} }}; Everloot:ResetPrices()")

block("4,200,8,10,1600,1,3")
lua.execute(r"""
local E, S = Everloot, Everloot.SellCheck
local function prices(data)
  EverlootPricesDB.realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = '2026-11-17' } }
  E:ResetPrices()
end
local goods = AuctionHouseFrame.CommoditiesSellFrame
local note = S.notes[goods]
goods.GetTotalPrice = function(self) return (rawget(self, 'quantity') or 1) * (rawget(self, 'unit') or 0) end

-- The reagent's market value here is 1s 4c: after the cut, under the vendor's 1s. A 5s price draws the market line.
prices('300,104,100,100,100,2026-11-17,3')
setSell(goods, 300, 500, 1, 15)
assert(note:IsShown() and S.last.level == 'market' and note.text:find('community 2026%-11%-17'))
-- A thin market (5 units or fewer) says nothing.
prices('300,104,100,100,5,2026-11-17,3')
setSell(goods, 300, 500, 1, 15)
assert(not note:IsShown())
-- Another house's prices are never read.
prices('300,104,100,100,100,2026-11-17,3')
UnitFactionGroup = function() return 'Horde', 'Horde' end
setSell(goods, 300, 500, 1, 15)
assert(not note:IsShown())
UnitFactionGroup = function() return 'Alliance', 'Alliance' end

-- Item 100 disenchants into 1.6 of item 200; at 1g each that beats a 2s sale and the 20c vendor price.
prices('200,10000,100,100,100,2026-11-17,3')
setSell(goods, 100, 200, 1, 5)
assert(note:IsShown() and S.last.level == 'disenchant', S.last and S.last.level)
-- A material without a price makes the estimate incomplete: nothing said.
prices('201,10000,100,100,100,2026-11-17,3')
setSell(goods, 100, 200, 1, 5)
assert(not note:IsShown())
""")

# Hooked when Blizzard's auction house UI loads, through the listener's events.
lua.execute(r"""
local S = Everloot.SellCheck
S.hooked, S.notes = {}, {}
AuctionHouseFrame = { ItemSellFrame = sellFrame(), CommoditiesSellFrame = sellFrame() }
assert(S.frame.events.ADDON_LOADED and S.frame.events.AUCTION_HOUSE_SHOW)
S.frame.onEvent(S.frame, 'ADDON_LOADED', 'SomeOtherAddon')
assert(next(S.hooked) == nil)
S.frame.onEvent(S.frame, 'ADDON_LOADED', 'Blizzard_AuctionHouseUI')
assert(S.hooked[AuctionHouseFrame.ItemSellFrame] and S.hooked[AuctionHouseFrame.CommoditiesSellFrame])
""")

# The bag list: which stacks this house pays less for than a vendor, and the page that shows them.
for file in ("modules/shopping.lua", "modules/auctiontab.lua"):
    lua.execute((root / file).read_text(encoding="utf-8"))
lua.execute(r"""
local E, S, T = Everloot, Everloot.SellCheck, Everloot.AuctionTab
local function prices(data)
  EverlootPricesDB.realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = '2026-11-17' } }
  E:ResetPrices()
end
-- 300 vendor pays more (market 1s 4c, 95% of it under the 1s vendor price); 301 beats the vendor by less than the
-- deposit; 302 sells well here; 303 has no price here; 304 is soulbound; 305 is grey; 306 the house will not take;
-- 400 a vendor will not buy.
prices('300,104,100,100,100,2026-11-17,3;301,110,100,100,100,2026-11-17,3;302,300,100,100,100,2026-11-17,3;'
  .. '304,1,1,1,100,2026-11-17,3;305,1,1,1,100,2026-11-17,3;306,1,1,1,100,2026-11-17,3;400,1,1,1,100,2026-11-17,3')
GetItemInfo = function(id)
  local sell = id == 400 and 0 or 100
  return 'Item ' .. id, 'item:' .. id, 1, 10, 1, '', '', 20, '', 123, sell, 7
end
local bag = {
  { itemID = 300, stackCount = 20, quality = 1 }, { itemID = 301, stackCount = 10, quality = 1 },
  { itemID = 302, stackCount = 5, quality = 1 }, { itemID = 303, stackCount = 5, quality = 1 },
  { itemID = 304, stackCount = 1, quality = 2, isBound = true }, { itemID = 305, stackCount = 3, quality = 0 },
  { itemID = 306, stackCount = 2, quality = 1 }, { itemID = 400, stackCount = 2, quality = 1 },
  { itemID = 300, stackCount = 5, quality = 1 }, nil,
}
NUM_BAG_SLOTS = 0
C_Container = {
  GetContainerNumSlots = function(b) return b == 0 and 10 or 0 end,
  GetContainerItemInfo = function(b, slot) return bag[slot] end,
}
ItemLocation = { CreateFromBagAndSlot = function(_, b, slot) return { bag = b, slot = slot } end }
C_AuctionHouse = {
  -- 5c a unit for the shortest auction.
  CalculateItemDeposit = function(location, duration, count) assert(duration == 1); return 5 * count end,
  IsSellItemValid = function(location) return bag[location.slot].itemID ~= 306 end,
}
E.auctionHouseOpen = true

local found = S.BagCandidates()
assert(#found.rows == 2, #found.rows)
local first, second = found.rows[1], found.rows[2]
assert(first.itemId == 300 and first.count == 25 and first.vendor == 2500 and first.auction == 2470 and first.reason == 'vendor',
  'both stacks of 300 in one row, 95% of 25 x 104c against 25 x 1s')
assert(second.itemId == 301 and second.vendor == 1000 and second.auction == 1045 and second.deposit == 50 and second.reason == 'deposit',
  '45c over the vendor, 50c deposit')
assert(found.vendor == 3500 and found.auction == 3515 and found.unpriced == 1)
-- At the neutral house the 15% cut puts 301 under the vendor price too.
E.auctionHouseKind = 'Neutral'
EverlootPricesDB.realms['forever|neutral'] = EverlootPricesDB.realms['forever|alliance']
E:ResetPrices()
found = S.BagCandidates()
assert(#found.rows == 2 and found.rows[1].itemId == 300 and found.rows[2].itemId == 301 and found.rows[2].reason == 'vendor')
E.auctionHouseKind = nil
-- Without the house's deposit the "barely" case is not guessed.
C_AuctionHouse.CalculateItemDeposit = nil
found = S.BagCandidates()
assert(#found.rows == 1 and found.rows[1].itemId == 300)
C_AuctionHouse.CalculateItemDeposit = function(location, duration, count) return 5 * count end

-- The page in the Everloot auction house tab. The panel measures its title; the shared frames have no text width.
local frameApi = getmetatable(CreateFrame('Frame'))
frameApi.GetStringWidth = frameApi.GetStringWidth or function(self) return 6 * #tostring(rawget(self, 'text') or '') end
AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
AuctionHouseFrame.Tabs = { CreateFrame('Button', 'Buy') }
assert(T.Attach(AuctionHouseFrame))
T.Show()
local p = T.panel
local function click(b) b.scripts.OnClick(b) end
assert(p.vendorButton.text == 'Vendor these' and not p.vendor.page.shown and p.lookup.shown)
click(p.vendorButton)
local v = p.vendor
assert(p.mode == 'vendor' and v.page.shown and not p.lookup.shown and not p.scanButton.shown and not p.shop.page.shown)
assert(p.vendorButton.text == 'Vendor these' and p.lookupModeButton.text == 'Price lookup' and p.modeButton.text == 'Shopping list')
assert(v.rows[1].shown and v.rows[1].name.text == 'item:300' and v.rows[1].count.text == '25')
assert(v.rows[1].why.text == 'vendor pays more' and v.rows[2].why.text == 'gain under deposit' and not v.rows[3].shown)
assert(v.total.text:find('Vendoring these brings') and v.unpriced.text == '1 other item has no current price here.')
assert(not v.empty.shown and v.caps.text:find('nothing is sold or posted'))
-- Selling the stacks empties the list.
for i = 1, 9 do if bag[i] and (bag[i].itemID == 300 or bag[i].itemID == 301) then bag[i] = nil end end
T.Refresh()
assert(v.empty.shown and not v.rows[1].shown and v.total.text == '')
click(p.modeButton)
assert(p.mode == 'shop' and p.shop.page.shown and not v.page.shown and p.vendorButton.text == 'Vendor these')
click(p.vendorButton)
assert(p.mode == 'vendor' and v.page.shown and not p.shop.page.shown)
click(p.lookupModeButton)
assert(p.mode == 'lookup' and p.lookup.shown and not v.page.shown)
""")

# The suggested price: only after the search answered with nothing listed, only when Blizzard fills prices itself, only
# over Blizzard's own default and never with a typed bid; never below the vendor.
lua.execute(r"""
local E, S = Everloot, Everloot.SellCheck
S.hooked, S.notes, S.priced, S.kind = {}, {}, {}, {}
-- Blizzard's searches as the house answers them: per item id, full or not, and the prices listed.
SEARCH = {}
AUTOPOP = true
C_AuctionHouse.ShouldAutoPopulatePrice = function() return AUTOPOP end
C_AuctionHouse.HasFullCommoditySearchResults = function(id) return SEARCH[id] ~= nil and SEARCH[id].full end
C_AuctionHouse.GetNumCommoditySearchResults = function(id) return SEARCH[id] and #SEARCH[id] or 0 end
C_AuctionHouse.GetItemKeyFromItem = function(location) return { itemID = location.id } end
C_AuctionHouse.HasFullItemSearchResults = function(key) return SEARCH[key.itemID] ~= nil and SEARCH[key.itemID].full end
C_AuctionHouse.GetNumItemSearchResults = function(key) return SEARCH[key.itemID] and #SEARCH[key.itemID] or 0 end
C_AuctionHouse.SupportsCopperValues = function() return false end
-- Blizzard's own selection, as its sell frames run it: the default price is 0 unless it fills prices; it selects the
-- cheapest listing only when the box still holds the default and no bid was typed.
local function blizzard(f)
  f.GetDefaultPrice = function(self) return AUTOPOP and (rawget(self, 'default') or 150) or 0 end
  f.UpdatePriceSelection = function(self)
    self.searchPrice = nil
    local id = rawget(self, 'item') and self.item.id
    local found = id and SEARCH[id]
    local bid = rawget(self, 'bid') or 0
    if AUTOPOP and bid == 0 and (rawget(self, 'unit') or 0) == self:GetDefaultPrice() and found and #found > 0 then
      self.PriceInput:SetAmount(found[1])
      self.searchPrice = found[1]
    end
  end
  f.SecondaryPriceInput = {
    IsShown = function() return rawget(f, 'bidShown') == true end,
    GetAmount = function() return rawget(f, 'bid') or 0 end,
  }
  return f
end
AuctionHouseFrame = { ItemSellFrame = blizzard(sellFrame()), CommoditiesSellFrame = blizzard(sellFrame()) }
local goods, items = AuctionHouseFrame.CommoditiesSellFrame, AuctionHouseFrame.ItemSellFrame
assert(S.Attach())
assert(S.kind[goods] == 'commodity' and S.kind[items] == 'item')
local note = S.notes[goods]
-- Placing an item: Blizzard puts its default in the box and runs its selection before the search answers.
local function place(f, id, quantity, deposit)
  f.item, f.quantity, f.deposit, f.searchPrice = { id = id }, quantity, deposit, nil
  f.unit = f:GetDefaultPrice()
  -- Blizzard's SetItem updates the post state, then runs its price selection.
  f:UpdatePostState()
  f:UpdatePriceSelection()
end
local function answer(f, id, prices)
  SEARCH[id] = prices
  prices.full = true
  f:UpdatePriceSelection()
end

-- Item 302 (vendor 1s, market 3s here). Before the search answers, Everloot waits.
SEARCH = {}
place(goods, 302, 5, 25)
assert(goods.unit == 150, 'no fill before the search answers')
-- The search finds a listing at 10s: Blizzard matches it, and Everloot never replaced it first.
answer(goods, 302, { 1000 })
assert(goods.unit == 1000 and goods.searchPrice == 1000)
-- The search answers with nothing listed: Everloot puts the market value there, and the note says where it came from.
SEARCH = {}
place(goods, 302, 5, 25)
answer(goods, 302, {})
assert(goods.unit == 300, goods.unit)
assert(note:IsShown() and note.text:find('Everloot set this price from this house') and note.text:find('community 2026%-11%-17'))
-- A price the player types afterwards is theirs; the line goes, and a later selection never replaces it.
goods.PriceInput:SetAmount(275)
assert(not (note.text or ''):find('Everloot set this price'))
goods:UpdatePriceSelection()
assert(goods.unit == 275, 'a typed price is never replaced')
-- An answer still incomplete is not an empty market.
SEARCH = {}
place(goods, 302, 5, 25)
SEARCH[302] = { full = false }
goods:UpdatePriceSelection()
assert(goods.unit == 150)
-- A search the player made at this house in the last ten minutes that found none of the item (auction_seen.lua keeps
-- it as a row with zero units) stands in for the house's answer: the market value goes in as soon as the item is
-- placed, and the note names the search.
local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
EverlootDB.seenAuctions = { [realm] = { [house] = { [302] = { 302, 0, 0, 0, 0, now - 120 } } } }
SEARCH = {}
place(goods, 302, 5, 25)
assert(goods.unit == 300, 'a two-minute-old search that found none fills the price: ' .. tostring(goods.unit))
assert(note.text:find('from your search 2 min ago', 1, true), note.text)
-- The house then answers with a listing: Blizzard's own match takes the box back.
answer(goods, 302, { 1000 })
assert(goods.unit == 1000 and goods.searchPrice == 1000, 'a listing the house answers with replaces the search-based fill: ' .. tostring(goods.unit))
assert(next(S.priced) == nil, 'and Everloot no longer claims the price')
-- Too old, or a search that saw units: nothing until the house answers.
EverlootDB.seenAuctions[realm][house][302] = { 302, 0, 0, 0, 0, now - 900 }
SEARCH = {}
place(goods, 302, 5, 25)
assert(goods.unit == 150, 'a fifteen-minute-old search is not an empty market now: ' .. tostring(goods.unit))
EverlootDB.seenAuctions[realm][house][302] = { 302, 2, 7, 900, 950, now - 60 }
SEARCH = {}
place(goods, 302, 5, 25)
assert(goods.unit == 150, 'a search that saw units changes nothing: ' .. tostring(goods.unit))
answer(goods, 302, {})
assert(goods.unit == 300 and note.text:find('Nothing here is listed now', 1, true), 'the house answer still fills: ' .. tostring(note.text))
EverlootDB.seenAuctions = nil
-- Blizzard's own "fill prices" setting off: its default is 0, and Everloot fills nothing either.
AUTOPOP = false
SEARCH = {}
place(goods, 302, 5, 25)
answer(goods, 302, {})
assert(goods.unit == 0, goods.unit)
AUTOPOP = true
-- The item frame: a starting bid the player typed keeps the buyout as it is.
SEARCH = {}
items.bidShown, items.bid = true, 1400
place(items, 302, 1, 25)
answer(items, 302, {})
assert(items.unit == 150, 'a typed bid keeps the default buyout')
items.bid = 0
place(items, 302, 1, 25)
answer(items, 302, {})
assert(items.unit == 300, items.unit)
items.bidShown = false
-- Item 300's market (1s 4c) after the cut is under its 1s vendor price: Blizzard's default stays and the warning says why.
SEARCH = {}
place(goods, 300, 5, 25)
answer(goods, 300, {})
assert(goods.unit == 150 and note.text:find('vendor'))
-- Where the house takes no copper, rounded down to whole silver: item 301's 1s 10c becomes 1s, under the vendor after
-- the cut, so Blizzard's default stays.
SEARCH = {}
place(goods, 301, 5, 5)
answer(goods, 301, {})
assert(goods.unit == 150, goods.unit)
-- With copper prices allowed, the market value itself: 5 x 1s 10c after the cut is 5s 22c, 22c over the vendor, more
-- than the 5c deposit: set. With a 25c deposit it is barely worth posting: left alone.
C_AuctionHouse.SupportsCopperValues = function() return true end
SEARCH = {}
place(goods, 301, 5, 5)
answer(goods, 301, {})
assert(goods.unit == 110, goods.unit)
SEARCH = {}
place(goods, 301, 5, 25)
answer(goods, 301, {})
assert(goods.unit == 150, goods.unit)
-- Switched off: Blizzard's default stays.
EverlootDB.sellPrice = false
SEARCH = {}
place(goods, 302, 5, 25)
answer(goods, 302, {})
assert(goods.unit == 150)
EverlootDB.sellPrice = nil
-- The safety net: a block that blames Everloot while its price is in the box switches the fill off, once.
SEARCH = {}
place(goods, 302, 5, 25)
answer(goods, 302, {})
assert(goods.unit == 300 and next(S.priced))
assert(S.frame.events.ADDON_ACTION_BLOCKED and S.frame.events.ADDON_ACTION_FORBIDDEN)
S.frame.onEvent(S.frame, 'ADDON_ACTION_BLOCKED', 'SomeOtherAddon', 'CastSpellByName()')
assert(EverlootDB.sellPrice ~= false and next(S.priced), 'another addon blamed for something else: nothing changes')
S.frame.onEvent(S.frame, 'ADDON_ACTION_FORBIDDEN', 'Everloot', 'C_AuctionHouse.PostCommodity()')
assert(EverlootDB.sellPrice == false and next(S.priced) == nil and said('no longer fills in prices'))
assert(goods.unit == 300, 'the price stays for the player')
-- The game may name no addon, or another one, for the blocked Post: the fill is still the likely cause.
for _, blamed in ipairs({ { nil, 'UseAction()' }, { '', 'UseAction()' }, { 'SomeOtherAddon', 'C_AuctionHouse.PostItem()' } }) do
  EverlootDB.sellPrice = nil
  SEARCH = {}
  place(goods, 302, 5, 25)
  answer(goods, 302, {})
  assert(goods.unit == 300 and next(S.priced))
  S.frame.onEvent(S.frame, 'ADDON_ACTION_BLOCKED', blamed[1], blamed[2])
  assert(EverlootDB.sellPrice == false and next(S.priced) == nil, tostring(blamed[1]) .. ' / ' .. blamed[2])
end
SEARCH = {}
place(goods, 302, 5, 25)
answer(goods, 302, {})
assert(goods.unit == 150, 'off now')
assert(not S.Blocked('Everloot', 'x'), 'nothing of Everloot in the box: not blamed again')
EverlootDB.sellPrice = nil
assert(posted == 0, 'still never posts')
""")

# The merchant button: what a vendor pays more for, minus shopping-list items, 12 stacks a press, only at a merchant.
lua.execute(r"""
local E, S = Everloot, Everloot.SellCheck
local function stacks(id, n) local t = {}; for i = 1, n do t[i] = { itemID = id, stackCount = 1, quality = 1 } end; return t end
-- 14 single stacks of 300 (vendor pays more), 2 of 301 (gain under deposit: kept), 1 of 302 (sells well here).
bag = {}
for _, part in ipairs({ stacks(300, 14), stacks(301, 2), stacks(302, 1) }) do
  for _, info in ipairs(part) do bag[#bag + 1] = info end
end
-- The earlier bag was a local of its own block; this one is read from here on.
C_Container.GetContainerNumSlots = function(b) return b == 0 and 20 or 0 end
C_Container.GetContainerItemInfo = function(b, slot) return bag[slot] end
used = {}
C_Container.UseContainerItem = function(b, slot) used[#used + 1] = slot; bag[slot] = nil end
E.auctionHouseOpen = false
GameTooltip = CreateFrame('GameTooltip', 'GameTooltip')
MerchantFrame = CreateFrame('Frame', 'MerchantFrame')
MerchantFrame.shown = false

-- Away from a merchant nothing is sold.
assert(S.SellToMerchant() == 0 and #used == 0)
MerchantFrame.shown = true
S.frame.onEvent(S.frame, 'MERCHANT_SHOW')
local button = S.merchantButton
assert(button and button.shown and button.text == 'Everloot: sell 12 low-value stacks', button and button.text)
assert(button.point[2] == MerchantFrame and button.point[3] == 'BOTTOMLEFT', 'below the merchant window')
button.scripts.OnEnter(button)
local list = S.MerchantList()
assert(#list.rows == 1 and list.rows[1].itemId == 300 and list.stacks == 14)
-- A press sells 12, the buyback tab's worth; the next sells the other 2.
button.scripts.OnClick(button)
assert(#used == 12 and said('sold 12 stacks a vendor pays more for'))
S.frame.onEvent(S.frame, 'BAG_UPDATE_DELAYED')
assert(button.shown and button.text == 'Everloot: sell 2 low-value stacks')
button.scripts.OnClick(button)
assert(#used == 14)
S.frame.onEvent(S.frame, 'BAG_UPDATE_DELAYED')
assert(not button.shown, 'nothing left to sell')

-- An item the client has not loaded: the bag link names it, and the client is asked to load it.
local realInfo, loads = C_Item.GetItemInfo, {}
C_Item.GetItemInfo = function() return nil end
C_Item.RequestLoadItemDataByID = function(id) loads[#loads + 1] = id end
assert(S.ItemLabel(300, '|cffffffff|Hitem:300::::::::|h[Linen Cloth]|h|r') == 'Linen Cloth' and loads[1] == 300)
assert(S.ItemLabel(300) == 'Item 300', 'no link either: its id')
C_Item.GetItemInfo, C_Item.RequestLoadItemDataByID = realInfo, nil

-- Items on a shopping list are kept.
bag = stacks(300, 3)
EverlootDB.shopping = nil
local list, why = E.Shopping.Create('Crafting')
assert(E.Shopping.Set(300, 10, nil, 'Item 300'))
assert(#S.MerchantList().rows == 0)
E.Shopping.Remove(300)
assert(#S.MerchantList().rows == 1)
-- A slot that changed since the list was read is not sold.
local real = C_Container.GetContainerItemInfo
local reads = 0
C_Container.GetContainerItemInfo = function(b, slot)
  reads = reads + 1
  if reads > 3 and slot == 1 then return { itemID = 999, stackCount = 1, quality = 1 } end
  return real(b, slot)
end
used = {}
S.SellToMerchant()
assert(#used == 2 and used[1] == 2, 'the changed slot was skipped')
C_Container.GetContainerItemInfo = real
-- Switched off: no button, nothing sold.
bag = stacks(300, 2)
EverlootDB.merchantSell = false
S.frame.onEvent(S.frame, 'MERCHANT_SHOW')
assert(not button.shown and S.SellToMerchant() == 0)
EverlootDB.merchantSell = nil
S.frame.onEvent(S.frame, 'MERCHANT_CLOSED')
assert(not button.shown)
""")

# The item tooltip says when a vendor pays more than this house, after its cut.
lua.execute(r"""
local E, S = Everloot, Everloot.SellCheck
E:InitModules()
-- Away from a merchant: at one, the tooltip compares the vendor and the house in rows of its own (prices.lua).
MerchantFrame.shown = false
local function hover(id)
  local tip = { lines = {} }
  tip.AddLine = function(self, t) self.lines[#self.lines + 1] = t end
  tip.AddDoubleLine = function(self, l, r) self.lines[#self.lines + 1] = l .. ': ' .. r end
  for _, f in ipairs(tooltipCalls) do f(tip, { id = id }) end
  return table.concat(tip.lines, '\n')
end
assert(S.VendorBeats('Forever', 300) and not S.VendorBeats('Forever', 302) and not S.VendorBeats('Forever', 303))
assert(hover(300):find('A vendor pays more than this house, after its cut', 1, true))
assert(not hover(302):find('A vendor pays more', 1, true), 'sells well here')
EverlootDB.tooltip = 'compact'
assert(hover(300):find('A vendor pays more', 1, true), 'compact tooltips keep it, as a warning')
EverlootDB.tooltip = 'full'
EverlootDB.sellCheck = false
assert(not hover(300):find('A vendor pays more', 1, true), 'the vendor check switch turns it off')
EverlootDB.sellCheck = nil
""")

source = (root / "modules/sellcheck.lua").read_text(encoding="utf-8")
code = "\n".join(line.split("--")[0] for line in source.splitlines())
for call in ("PostItem", "PostCommodity", "CancelAuction", "PlaceBid", "SetQuantity", "ConfirmPost", "PickupContainerItem",
             "StartCommoditiesPurchase", "ConfirmCommoditiesPurchase", "SellAllJunkItems"):
    assert call not in code, f"the check must never call {call}"
# One place sets a price (S.Suggest) and one place sells (S.SellToMerchant).
assert code.count("SetAmount") == 1 and code.count("UseContainerItem") == 1
assert "modules\\sellcheck.lua" in (root / "Everloot.toc").read_text(encoding="utf-8")
print("Sell check contract: PASS")
