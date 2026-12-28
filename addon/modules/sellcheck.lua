-- Everloot's check in the auction house's Sell tab: when the price the player typed would bring in less than a
-- vendor pays, or so little more that the deposit lost on an unsold auction would cancel the gain, a line under
-- Blizzard's Post button says so. It also says when this house's market value after the cut is below the vendor price,
-- and when disenchanting looks better. It reads what the sell window already shows (item, quantity, total price,
-- deposit) after Blizzard updates it, through hooksecurefunc. Display only: it never changes a price and never posts,
-- cancels or blocks Post. Everything Everloot is unsure of (no vendor price, a stale or thin market, an incomplete
-- disenchant estimate) stays unsaid.
-- It also warns when the price is far below this house's normal price, as it is after matching one very cheap listing.
-- The normal price leaves that listing out (S.ListedNormal) or, except for weapons and armor, comes from an earlier day
-- (earlierNormal). Where the note compares with the lowest competing ask and no normal price is known, it says so
-- rather than imply the price is fine.
-- S.BagCandidates applies the same comparison to the bags, at this house's market values, for the Everloot auction
-- house tab's Vendor these page (modules/auctiontab.lua).
-- Two helpers need no setup and are on in a new install, each with its own switch:
-- * Suggested price: when the house lists none of the item, Blizzard fills the price with a multiple of the vendor price.
--   Everloot puts this house's current market value there instead, only when that beats a vendor by more than the
--   deposit. "None listed" is the house's own answer to the sell window's search, or a search the player made here in
--   the last ten minutes that found none (auction_seen.lua keeps it as a row with zero units); when the house then
--   answers with a listing, Blizzard's own match takes the box back. A matched listing and anything the player typed
--   are left alone. The player still presses Post. Should the game ever block an action and blame Everloot while such
--   a price is in the box, the fill switches itself off.
-- * At a merchant, a button under the window sells, one press at a time, up to 12 stacks a vendor pays more for than
--   this house (what the buyback tab can undo). Greys are Blizzard's own Sell All Junk button's. Items on a shopping
--   list are kept.

local E = Everloot
local S = {}
E.SellCheck = S

-- The house's cut of a sale, from the client's AuctionHouse table (docs/design/specs/2026-10-16-forever-market-design.md):
-- 5% at the faction houses, 15% at the neutral goblin ones. kb/src/disenchant.ts auctionCut uses the same numbers.
S.CUT = { Alliance = 0.05, Horde = 0.05, Neutral = 0.15 }
local DEFAULT_CUT = 0.05
-- How far below the normal price a price is before the check warns: 40% or more, the same distance the Deals page
-- calls a deal. Chosen from Everloot's own full scans; how often it shows in play is unconfirmed.
S.FAR_BELOW = 0.40
-- Listed stock sets the going price when it is more than a thin market's units and at least this share of all units
-- listed: the cheapest quarter, which also sets the market value (E.ScanSummary).
S.BULK_SHARE = 0.25
local RED, AMBER, BODY, MUTED = { 1, 0.4, 0.4 }, { 1, 0.67, 0.2 }, { 0.9, 0.9, 0.9 }, { 0.788, 0.765, 0.69 }
local SELL_FRAMES = { "ItemSellFrame", "CommoditiesSellFrame" }
-- Our note and hook state per sell frame, kept here so nothing is written into Blizzard's frames.
S.notes, S.hooked = {}, {}

local function whole(n) return type(n) == "number" and n >= 0 and n == math.floor(n) and n <= 9007199254740991 end

--- The cut for a house ("Alliance", "Horde", "Neutral"); 5% when the house is unknown.
function S.Cut(house) return S.CUT[house] or DEFAULT_CUT end

local function money(copper)
  return E.PriceCoinIcons and E.PriceCoinIcons(copper) or E.Coins(copper)
end

local function percent(cut) return string.format("%d%%", math.floor(cut * 100 + 0.5)) end

local function farBelow(unit, normal) return unit <= normal * (1 - S.FAR_BELOW) end

--- What the other listings ({ { unit, quantity, owners } }, the player's own left out) say about a price of `unit` each:
--- the normal price per unit, and whether the going price is already near `unit`. Listings near or below `unit` are
--- never part of the normal price, so a cheap listing cannot pull it down. When they are much of the stock the price
--- here really is that low: `going` is true and there is nothing to warn about. Lone cheap listings above them are left
--- out the same way. No normal price when too few units remain.
function S.ListedNormal(rows, unit)
  local sorted, listed = {}, 0
  for _, row in ipairs(rows) do
    sorted[#sorted + 1] = row
    listed = listed + row.quantity
  end
  table.sort(sorted, function(a, b) return a.unit < b.unit end)
  local function bulk(units) return units > E.THIN_UNITS and units >= listed * S.BULK_SHARE end
  -- The units from `first` up to the last listing that `price` is not far below, and the index after it.
  local function near(first, price)
    local units = 0
    while sorted[first] and not farBelow(price, sorted[first].unit) do
      units, first = units + sorted[first].quantity, first + 1
    end
    return units, first
  end
  local left, first = near(1, unit)
  -- One seller alone cannot show that the price fell; an earlier price can still be compared. A commodity row
  -- can group several sellers at the same price, so it counts as one only when the client says so (M.RecordDepth).
  local alone = #sorted == 1 and sorted[1].owners == 1
  if bulk(left) and not alone then return nil, true end
  while sorted[first] do
    local units, after = near(first, sorted[first].unit)
    if bulk(left + units) then break end
    left, first = left + units, after
  end
  if listed - left <= E.THIN_UNITS then return nil, false end
  local kept = {}
  for i = first, #sorted do kept[#kept + 1] = { sorted[i].unit, sorted[i].quantity } end
  local _, _, _, value = E.ScanSummary(kept)
  return value, false
end

--- What the check says about one listing, from plain numbers: { level = "vendor" | "thin" | "market" | "disenchant" | nil, lines }.
--- `c`: quantity, total (copper the buyer pays for all of them), deposit, house, vendorUnit (the game's sell price, nil
--- or 0 when a vendor will not buy it), marketUnit and marketSource (this house's value, only when current) and
--- disenchantUnit (gross material value of one disenchant, only when complete and current), competitorUnit (the lowest
--- competing ask), normalUnit and normalSource (this house's normal price and where and when it is from), rows (the other
--- listings, when known) and noNormal (true when no normal price could be worked out). Each line is { text, color }.
--- `low` is true when the price is far below the normal one. No lines means nothing worth saying.
function S.Verdict(c)
  local out = { lines = {} }
  local function say(text, color) out.lines[#out.lines + 1] = { text = text, color = color or BODY } end
  local quantity, total = c.quantity, c.total
  if not (whole(quantity) and quantity >= 1 and whole(total) and total >= 1) then return out end
  local cut = S.Cut(c.house)
  local net = math.floor(total * (1 - cut))
  local deposit = whole(c.deposit) and c.deposit or 0
  local vendor = whole(c.vendorUnit) and c.vendorUnit > 0 and c.vendorUnit * quantity or nil
  local forAll = quantity > 1 and " for all " .. quantity or ""

  if vendor and net <= vendor then
    out.level = "vendor"
    say(net == vendor and "Everloot: a vendor pays the same" or "Everloot: a vendor pays more", RED)
    say(string.format("This sale brings in %s%s after the house's %s cut. A vendor pays %s now.",
      money(net), forAll, percent(cut), money(vendor)))
    if deposit > 0 then say("If it does not sell, you also lose the " .. money(deposit) .. " deposit.") end
  elseif vendor and net - vendor <= deposit then
    out.level = "thin"
    say("Everloot: barely beats a vendor", AMBER)
    say(string.format("After the %s cut this is %s more than a vendor pays%s. If it does not sell, the %s deposit is gone.",
      percent(cut), money(net - vendor), forAll, money(deposit)))
  elseif vendor and whole(c.marketUnit) and math.floor(c.marketUnit * quantity * (1 - cut)) <= vendor then
    out.level = "market"
    say("Everloot: market proceeds do not beat a vendor", AMBER)
    say(string.format("This house's market value is %s each (%s). After the cut that is at or below the vendor's %s each, so it may not sell at your price.",
      money(c.marketUnit), c.marketSource or "market value", money(c.vendorUnit)))
  end

  if whole(c.disenchantUnit) and c.disenchantUnit > 0 then
    local materials = math.floor(c.disenchantUnit * quantity * (1 - cut))
    if materials > net and (not vendor or materials > vendor) then
      if not out.level then
        out.level = "disenchant"
        say("Everloot: disenchanting looks better", AMBER)
      end
      say("Disenchanted, its materials bring about " .. money(materials) .. " after the cut at this house's prices. "
        .. "An estimate from observed disenchants; it needs an enchanter.")
    end
  end

  local competitor = c.competitorUnit
  if type(competitor) == "number" and competitor > 0 and competitor < math.huge then
    local unit = total / quantity
    local relation = unit == competitor and "matches" or (unit > competitor and "is above" or "is below")
    say("Your price " .. relation .. " the lowest competing ask of " .. money(math.ceil(competitor)) .. " each.")
    local risk = deposit > 0 and (" · " .. money(deposit) .. " deposit if unsold") or ""
    say(money(net) .. " after the cut if sold" .. risk)
    if c.noNormal then say("No normal price to compare.", MUTED) end
  end

  local normal = c.normalUnit
  if whole(normal) and normal > 0 and farBelow(total / quantity, normal) then
    out.low = true
    say("Everloot: far below this house's normal price", AMBER)
    say(string.format("Your price is %s each. The normal price here is %s each, from %s.",
      money(math.floor(total / quantity + 0.5)), money(normal), c.normalSource or "this house's prices"))
    if c.rows then
      local low, listed = 0, 0
      for _, row in ipairs(c.rows) do
        listed = listed + row.quantity
        if farBelow(row.unit, normal) then low = low + row.quantity end
      end
      if listed > 0 then
        say(string.format("%s of the %s other units listed here %s priced this far below it.",
          low == 0 and "None" or E.ListedCount(low), E.ListedCount(listed), low <= 1 and "is" or "are"))
      end
    end
  end
  return out
end

local function vendorUnit(itemId)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) ~= "function" then return nil end
  local result = { pcall(info, itemId) }
  local sell = result[1] and E.Readable(result[12])
  return whole(sell) and sell > 0 and sell or nil
end

--- This house's current market value for one unit and where it comes from, or nil when it is stale, thin or unknown.
local function marketUnit(realm, itemId)
  local D = E.Disenchant
  if not (D and D.Price) then return nil end
  local value, current, source = D.Price(realm, itemId)
  if current and whole(value) and value > 0 then return value, source end
  return nil
end

--- Whether this house's shared prices are still being checked: no market value, and nothing that rests on one, until then.
local function checkingPrices(realm)
  local D = E.Disenchant
  return D and D.Checking and D.Checking(realm) or false
end

--- Whether prices kept per item id describe the item in the sell window. Commodities have one version. Weapons and
--- armor never count: scans and shared prices are kept by item id, so an earlier price can come from another version
--- even when the player's own copy is the plain one. Anything else counts only as the plain version at its own level.
local function oneVersion(location, itemId)
  local id, identity, commodity = E.AuctionMarket.PostingIdentity(location)
  if id ~= itemId or not identity then return false end
  if commodity then return true end
  local D = E.Disenchant
  if not (D and D.CanBeGear) or D.CanBeGear(itemId) then return false end
  local level, suffix, species = identity:match("^%d+:(%d+):(%-?%d+):(%d+)$")
  if suffix ~= "0" or species ~= "0" then return false end
  if level == "0" then return true end
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) ~= "function" then return false end
  local ok, _, _, _, base = pcall(info, itemId)
  return ok and E.Readable(base) == tonumber(level)
end

-- The last item's retained scans: Blizzard updates the sell window on every keystroke, and the scans are long.
local scans = {}
local function scanHistory(realm, house, itemId)
  local rows = E:Rows("auction_snapshot")
  if scans.realm ~= realm or scans.house ~= house or scans.itemId ~= itemId or scans.count ~= #rows
    or scans.last ~= rows[#rows] then
    scans = { realm = realm, house = house, itemId = itemId, count = #rows, last = rows[#rows],
      list = E.AuctionMarket.History(realm, house, itemId) }
  end
  return scans.list
end

--- This house's price for one unit from an earlier day, at most E.STALE_DAYS old and not thin, and its source in words:
--- the newer of the shared price and the player's own full scan. Today's prices can hold the cheap listing itself, so
--- they are not used. nil without one. While the price file is still being checked neither can be called the newer: no
--- price then, and the third value is true.
local function earlierNormal(realm, house, itemId)
  local today = E.DayNumber(date("!%Y-%m-%d"))
  if not (realm and house and today) then return nil end
  local function age(text)
    local day = E.DayNumber(text)
    return day and today - day
  end
  local value, source, days
  local function take(price, name, text)
    value, days = price, age(text)
    source = string.format("%s of %s (%s)", name, E.ShortDay(text) or text,
      days == 1 and "yesterday" or days .. " days ago")
  end
  local file = E:PriceFile(realm, house)
  if file.status == "verifying" then return nil, nil, true end
  local row = E:CommunityPrice(realm, itemId, house)
  local built = age(file.asOf)
  if row and built and built >= 0 and built <= E.STALE_DAYS and whole(row.market) and row.market > 0
    and row.quantity > E.THIN_UNITS then
    local old = age(row.day)
    if old and old >= 1 and old <= E.STALE_DAYS then take(row.market, "the shared price", row.day) end
  end
  for _, scan in ipairs(scanHistory(realm, house, itemId)) do
    local old = age(scan.at)
    -- A scan that already held an ask this far below its own value may have been pulled down by it.
    if old and old >= 1 and old <= E.STALE_DAYS and (not days or old <= days) and whole(scan.value) and scan.value > 0
      and scan.quantity and scan.quantity > E.THIN_UNITS and not farBelow(scan.min, scan.value) then
      take(scan.value, "your scan", scan.at)
    end
  end
  return value, source, false
end

--- Adds the normal price to a listing read from the sell window: the other listings now, an earlier day's price, or
--- the lower of the two when both are known, so the warning never rests on the dearer one. Nothing is added when the
--- going price is already near the player's, or while the earlier price is still being checked: it may be the lower one.
local function addNormal(listing, realm, location, book)
  if not (whole(listing.quantity) and listing.quantity >= 1 and whole(listing.total) and listing.total >= 1) then return end
  local rows = book and book.rows
  if rows and #rows == 0 then rows = nil end
  local listed, going
  if rows then listed, going = S.ListedNormal(rows, listing.total / listing.quantity) end
  if going then return end
  local earlier, source, pending
  if oneVersion(location, listing.itemId) then
    earlier, source, pending = earlierNormal(realm, listing.house, listing.itemId)
  end
  listing.rows = rows
  if pending then return end
  if listed and (not earlier or listed <= earlier) then
    listing.normalUnit, listing.normalSource = listed, "the other listings, read just now"
  elseif earlier then
    listing.normalUnit, listing.normalSource = earlier, source
  else
    listing.noNormal = true
  end
end

--- The gross material value of one disenchant, only when every material is priced and current.
local function disenchantUnit(realm, itemId)
  local D = E.Disenchant
  if not (D and D.Band and D.Yields and D.Value) then return nil end
  local band = D.Band(itemId)
  local rows = band and D.Yields(band)
  if not rows or #rows == 0 then return nil end
  local mats = {}
  for _, r in ipairs(rows) do mats[r.id] = r.mean end
  local value, missing, fresh = D.Value(realm, mats)
  if missing or not fresh then return nil end
  return value
end

local function call(frame, method)
  local fn = frame and frame[method]
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, frame)
  return ok and E.Readable(value) or nil
end

--- What one of Blizzard's sell frames holds now: { itemId, quantity, total, deposit }, or nil without an item.
function S.Read(frame)
  local location = call(frame, "GetItem")
  if type(location) ~= "table" or not (C_Item and C_Item.GetItemID) then return nil end
  local okId, itemId = pcall(C_Item.GetItemID, location)
  itemId = okId and E.Readable(itemId)
  if not whole(itemId) or itemId < 1 then return nil end
  -- The deposit as Blizzard's own Deposit line shows it (already rounded the way the house charges it).
  local deposit = frame.Deposit and call(frame.Deposit, "GetAmount")
  if not whole(deposit) then deposit = call(frame, "GetDepositAmount") end
  return { itemId = itemId, quantity = call(frame, "GetQuantity"), total = call(frame, "GetTotalPrice"), deposit = deposit }, location
end

--- The check is on unless the player turned it off (Esc > Options > AddOns > Everloot > Auction House).
function S.On()
  return not (type(EverlootDB) == "table" and EverlootDB.sellCheck == false)
end

--- For the item tooltip: true when this house's current, not-thin market value after its cut is no more than the vendor
--- price, so selling to a vendor is the better deal. Follows the vendor check's switch.
function S.VendorBeats(realm, itemId)
  if not S.On() then return false end
  local sell = vendorUnit(itemId)
  local market = sell and marketUnit(realm, itemId)
  if not market then return false end
  return math.floor(market * (1 - S.Cut(E:MarketHouse()))) <= sell
end

--- The suggested price and the merchant button: each on unless turned off.
function S.PriceOn() return not (type(EverlootDB) == "table" and EverlootDB.sellPrice == false) end
function S.MerchantOn() return not (type(EverlootDB) == "table" and EverlootDB.merchantSell == false) end

local function bagSlots(bag)
  local ok, n = pcall(C_Container.GetContainerNumSlots, bag)
  n = ok and E.Readable(n)
  return whole(n) and n or 0
end

--- One bag slot's ItemLocation, or nil on a client without the mixin.
local function slotLocation(bag, slot)
  if not (ItemLocation and ItemLocation.CreateFromBagAndSlot) then return nil end
  local ok, location = pcall(ItemLocation.CreateFromBagAndSlot, ItemLocation, bag, slot)
  return ok and location or nil
end

--- What the shortest auction of this stack would cost to post, or nil when the house cannot say.
local function stackDeposit(location, count)
  if not (location and C_AuctionHouse and C_AuctionHouse.CalculateItemDeposit) then return nil end
  local ok, deposit = pcall(C_AuctionHouse.CalculateItemDeposit, location, 1, count)
  deposit = ok and E.Readable(deposit)
  return whole(deposit) and deposit or nil
end

--- The bag items this house pays less for than a vendor: the stacks of each item whose current market value here,
--- after the cut, is at or below the vendor price ("vendor"), or beats it by no more than the deposit of its shortest
--- auction ("deposit"). Greys, items a vendor will not buy, items the house will not take (soulbound, quest) and items
--- without a current, not-thin price at this house are left out; `unpriced` counts the last. While the shared prices are
--- still being checked no item has a price yet: `checking` is true, with no rows and nothing counted as unpriced. Returns
--- { rows = { { itemId, count, vendor, auction, deposit, reason } }, vendor, auction, unpriced, checking }, the rows sorted by what
--- vendoring gains over posting, and the totals of both. Reads only; sells and posts nothing.
function S.BagCandidates()
  local out = { rows = {}, vendor = 0, auction = 0, unpriced = 0 }
  if not (C_Container and C_Container.GetContainerItemInfo and C_Container.GetContainerNumSlots) then return out end
  local realm = E.CurrentAuctionMarket()
  if checkingPrices(realm) then out.checking = true; return out end
  local cut = S.Cut(E:MarketHouse())
  local canCheck = E.auctionHouseOpen and C_AuctionHouse and C_AuctionHouse.IsSellItemValid
  local byItem, unpriced = {}, {}
  for bag = 0, type(NUM_BAG_SLOTS) == "number" and NUM_BAG_SLOTS or 4 do
    for slot = 1, bagSlots(bag) do
      local ok, info = pcall(C_Container.GetContainerItemInfo, bag, slot)
      local id = ok and type(info) == "table" and E.Readable(info.itemID)
      local count = id and E.Readable(info.stackCount)
      local quality = id and E.Readable(info.quality)
      if whole(id) and whole(count) and count >= 1 and quality ~= 0 and not E.Readable(info.hasNoValue)
        and not E.Readable(info.isBound) then
        local location = slotLocation(bag, slot)
        local postable = true
        if canCheck and location then
          local okValid, valid = pcall(C_AuctionHouse.IsSellItemValid, location, false)
          postable = not okValid or E.Readable(valid) ~= false
        end
        local sell = postable and vendorUnit(id)
        if sell then
          local market = marketUnit(realm, id)
          if market then
            local row = byItem[id] or { itemId = id, count = 0, vendor = 0, auction = 0, deposit = 0, market = market, slots = {} }
            byItem[id] = row
            row.count = row.count + count
            row.slots[#row.slots + 1] = { bag = bag, slot = slot, count = count }
            row.link = row.link or E.Readable(info.hyperlink)
            row.vendor = row.vendor + sell * count
            row.auction = row.auction + math.floor(market * count * (1 - cut))
            local deposit = stackDeposit(location, count)
            if deposit then row.deposit = row.deposit + deposit else row.depositUnknown = true end
          else
            unpriced[id] = true
          end
        end
      end
    end
  end
  for _, row in pairs(byItem) do
    if row.auction <= row.vendor then row.reason = "vendor"
    elseif not row.depositUnknown and row.auction - row.vendor <= row.deposit then row.reason = "deposit" end
    if row.reason then
      out.rows[#out.rows + 1] = row
      out.vendor, out.auction = out.vendor + row.vendor, out.auction + row.auction
    end
  end
  for _ in pairs(unpriced) do out.unpriced = out.unpriced + 1 end
  table.sort(out.rows, function(a, b)
    local ga, gb = a.vendor - a.auction, b.vendor - b.auction
    if ga ~= gb then return ga > gb end
    return a.itemId < b.itemId
  end)
  return out
end

-- One text block per sell frame, in the empty space Blizzard leaves under its Post button.
local function noteFor(frame)
  if S.notes[frame] then return S.notes[frame] end
  local note = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  note:SetJustifyH("LEFT")
  note:SetJustifyV("TOP")
  note:SetWordWrap(true)
  note:SetPoint("TOPLEFT", frame.PostButton or frame, "BOTTOMLEFT", -60, -10)
  note:SetPoint("RIGHT", frame, "RIGHT", -14, 0)
  note:Hide()
  S.notes[frame] = note
  return note
end

local function hex(color)
  return string.format("|cff%02x%02x%02x", color[1] * 255, color[2] * 255, color[3] * 255)
end

-- The price Everloot put in each sell frame: { itemId, unit, source }, until the item changes.
S.priced = {}

-- Which of Blizzard's two sell frames each one is: commodities are searched by item id, other items by item key.
S.kind = {}

local function readCall(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, ...)
  return ok and E.Readable(value) or nil
end

--- What Blizzard's search for this item has answered: "none" once it has fully answered and found nothing listed,
--- "listed" once it has fully answered with listings, nil before it answers. Blizzard also runs its price selection
--- the moment an item is placed, before the search answers: that is not an empty market.
local function searchState(frame, location, itemId)
  if type(C_AuctionHouse) ~= "table" then return nil end
  local full, count
  if S.kind[frame] == "commodity" then
    full = readCall(C_AuctionHouse.HasFullCommoditySearchResults, itemId)
    count = readCall(C_AuctionHouse.GetNumCommoditySearchResults, itemId)
  else
    local key = readCall(C_AuctionHouse.GetItemKeyFromItem, location)
    if type(key) ~= "table" then return nil end
    full = readCall(C_AuctionHouse.HasFullItemSearchResults, key)
    count = readCall(C_AuctionHouse.GetNumItemSearchResults, key)
  end
  if full ~= true or not whole(count) then return nil end
  return count == 0 and "none" or "listed"
end

-- How long a search of this house that found none of the item stands in for the house's own answer.
S.SEEN_NONE_SECONDS = 600

--- A search the player made at this house that found none of the item (auction_seen.lua keeps it as a row with zero
--- units, EverlootDB.seenAuctions[realm][house][itemId] = { id, auctions, quantity, min, value, seenAt }), seen within
--- the last ten minutes: its age in words ("just now", "2 min ago"), or nil. Read only; nothing here is a record.
local function noneSeen(itemId)
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local realms = type(EverlootDB) == "table" and EverlootDB.seenAuctions
  if type(realms) ~= "table" or type(realm) ~= "string" or type(house) ~= "string" then return nil end
  local houses = realms[realm]
  local items = type(houses) == "table" and houses[house]
  local row = type(items) == "table" and items[itemId]
  if type(row) ~= "table" or row[3] ~= 0 or type(row[6]) ~= "number" then return nil end
  local age = time() - row[6]
  if age < 0 or age > S.SEEN_NONE_SECONDS then return nil end
  if age < 60 then return "just now" end
  return math.floor(age / 60) .. " min ago"
end

-- The one write to Blizzard's price box: the suggested price, or its default when the box is handed back.
local function putPrice(frame, unit)
  return pcall(frame.PriceInput.SetAmount, frame.PriceInput, unit)
end

-- True while Everloot hands the box back to Blizzard's own selection (never from inside itself).
local reselecting = false

--- Blizzard's search has answered with listings while a price Everloot filled from the player's own search is still
--- in the box: the box goes back to Blizzard's default and its selection runs once more, so its match takes over.
local function handBack(frame, default)
  local priced = S.priced[frame]
  if not (priced and priced.seen) or reselecting then return end
  local unit = call(frame.PriceInput, "GetAmount")
  S.priced[frame] = nil
  if unit ~= priced.unit or not whole(default) then return end
  if not putPrice(frame, default) then return end
  if type(frame.UpdatePriceSelection) == "function" then
    reselecting = true
    pcall(frame.UpdatePriceSelection, frame)
    reselecting = false
  end
  if type(frame.UpdatePostState) == "function" then pcall(frame.UpdatePostState, frame) end
end

--- After Blizzard's search for the item has answered with nothing listed, and only when Blizzard fills prices itself
--- (its own setting), the price box still holds Blizzard's default and no starting bid was typed: puts this house's
--- current market value there, if posting at it beats a vendor by more than the deposit. Returns the unit price it
--- set, or nil.
function S.Suggest(frame)
  if reselecting or not (S.PriceOn() and frame and frame.PriceInput) then return nil end
  if type(C_AuctionHouse) ~= "table" or readCall(C_AuctionHouse.ShouldAutoPopulatePrice) ~= true then return nil end
  if call(frame, "GetSearchResultPrice") ~= nil then S.priced[frame] = nil; return nil end
  local price, default = call(frame.PriceInput, "GetAmount"), call(frame, "GetDefaultPrice")
  if S.priced[frame] and S.priced[frame].seen and whole(price) and price ~= default then
    local listing = S.Read(frame)
    if listing and searchState(frame, call(frame, "GetItem"), listing.itemId) == "listed" then handBack(frame, default) end
    return nil
  end
  if not (whole(price) and price >= 1 and price == default) then return nil end
  -- A starting bid the player typed belongs with the buyout they left: neither is changed.
  local bid = frame.SecondaryPriceInput
  if type(bid) == "table" and call(bid, "IsShown") == true then
    local amount = call(bid, "GetAmount")
    if not (amount == nil or amount == 0) then return nil end
  end
  local listing = S.Read(frame)
  if not listing or not whole(listing.quantity) or listing.quantity < 1 then return nil end
  local state, seen = searchState(frame, call(frame, "GetItem"), listing.itemId), nil
  if state == "listed" then return nil end
  if state ~= "none" then
    seen = noneSeen(listing.itemId)
    if not seen then return nil end
  end
  local market, source = marketUnit(E.CurrentAuctionMarket(), listing.itemId)
  if not market then return nil end
  local unit = market
  local copper = type(C_AuctionHouse) == "table" and C_AuctionHouse.SupportsCopperValues or nil
  local okCopper, supports = false, nil
  if copper then okCopper, supports = pcall(copper) end
  -- A house without copper prices takes whole silver: round down, so the suggestion is never above the market.
  if not (okCopper and supports == true) then unit = math.max(100, math.floor(unit / 100) * 100) end
  local verdict = S.Verdict({ quantity = listing.quantity, total = unit * listing.quantity, deposit = listing.deposit,
    house = E:MarketHouse(), vendorUnit = vendorUnit(listing.itemId) })
  if verdict.level == "vendor" or verdict.level == "thin" then return nil end
  if not putPrice(frame, unit) then return nil end
  S.priced[frame] = { itemId = listing.itemId, unit = unit, source = source, seen = seen,
    why = seen and ("None listed, from your search " .. seen .. ".") or "Nothing here is listed now." }
  if type(frame.UpdatePostState) == "function" then pcall(frame.UpdatePostState, frame) end
  return unit
end

--- The game names the addon it blames when it blocks a protected action, but not always the right one: taint is
--- blamed on the first addon that touched the path, and some blocks name none. While a price Everloot filled in is
--- still in a sell window, the fill is the likely cause when the game blames Everloot, blames no addon, or blocked the
--- auction Post itself (PostItem or PostCommodity), whoever it blames. Then the suggested price switches off for good
--- (the settings switch shows it off), the player is told once in chat, and the price stays in the box for them to
--- post. Another addon blamed for anything else changes nothing. Returns true when it switched the fill off.
function S.Blocked(addon, action)
  if next(S.priced) == nil then return false end
  addon, action = E.Readable(addon), E.Readable(action)
  local unnamed = type(addon) ~= "string" or addon == ""
  -- The auction Post calls by pattern, so no line of this file names a post function it never calls.
  local post = type(action) == "string" and (action:find("Post%u%l") ~= nil)
  if addon ~= "Everloot" and not unnamed and not post then return false end
  if type(EverlootDB) == "table" then EverlootDB.sellPrice = false end
  S.priced = {}
  print("Everloot: the game blocked " .. tostring(action or "an action") .. " after Everloot filled in a price, "
    .. "so Everloot no longer fills in prices (Esc > Options > AddOns > Everloot > Auction House turns it back on). "
    .. "Retype the price and press Post again.")
  return true
end

--- Reads the sell frame and shows or hides its note. Called after each of Blizzard's own updates.
function S.Update(frame)
  if E.SellPresets then pcall(E.SellPresets.Refresh, frame) end
  local note = frame and S.notes[frame]
  if not note then return end
  local verdict
  if S.On() then
    local listing, location = S.Read(frame)
    if listing then
      local realm = E.CurrentAuctionMarket()
      listing.house = E:MarketHouse()
      listing.vendorUnit = vendorUnit(listing.itemId)
      listing.marketUnit, listing.marketSource = marketUnit(realm, listing.itemId)
      listing.disenchantUnit = disenchantUnit(realm, listing.itemId)
      local book = E.AuctionMarket and E.AuctionMarket.PostingDepth(location)
      listing.competitorUnit = book and book.minimum
      if listing.competitorUnit and C_Timer and C_Timer.After and note.depthAt ~= book.at then
        note.depthAt = book.at
        C_Timer.After(math.max(1, 61 - (time() - book.at)), function()
          if note:IsShown() then S.Update(frame) end
        end)
      end
      -- On its own, so a problem with the normal price never costs the player the other lines.
      if E.AuctionMarket then pcall(addNormal, listing, realm, location, book) end
      verdict = S.Verdict(listing)
      if checkingPrices(realm) then
        verdict.lines[#verdict.lines + 1] = { text = "Everloot: this house's prices are still being checked.", color = MUTED }
        E.AfterPriceCheck(note, function() if note:IsShown() then S.Update(frame) end end)
      end
      -- Say where a price Everloot set came from, while it is still the price in the box.
      local priced = S.priced[frame]
      local unit = frame.PriceInput and call(frame.PriceInput, "GetAmount")
      if priced and priced.itemId == listing.itemId and unit == priced.unit then
        verdict.lines[#verdict.lines + 1] = { text = "Everloot set this price from this house's market value ("
          .. (priced.source or "market value") .. "). " .. (priced.why or "Nothing here is listed now."), color = MUTED }
      elseif priced and priced.itemId ~= listing.itemId then
        S.priced[frame] = nil
      end
    end
  end
  if not verdict or #verdict.lines == 0 then
    note:SetText("")
    note:Hide()
    S.last = nil
    return
  end
  local text = {}
  for _, line in ipairs(verdict.lines) do text[#text + 1] = hex(line.color) .. line.text .. "|r" end
  note:SetText(table.concat(text, "\n"))
  note:Show()
  S.last = verdict
end

--- Hooks the item and commodity sell frames once each. True when at least one is hooked.
function S.Attach()
  local house = AuctionHouseFrame
  if type(house) ~= "table" or not hooksecurefunc then return false end
  local any = false
  for _, key in ipairs(SELL_FRAMES) do
    local frame = house[key]
    if type(frame) == "table" and type(frame.UpdatePostState) == "function" then
      if not S.hooked[frame] then
        S.hooked[frame] = pcall(function()
          noteFor(frame)
          S.kind[frame] = key == "CommoditiesSellFrame" and "commodity" or "item"
          hooksecurefunc(frame, "UpdatePostState", function(self) pcall(S.Update, self) end)
          if type(frame.UpdatePriceSelection) == "function" then
            hooksecurefunc(frame, "UpdatePriceSelection", function(self) pcall(S.Suggest, self) end)
          end
          frame:HookScript("OnHide", function(self)
            if S.notes[self] then S.notes[self]:Hide() end
            if E.SellPresets then E.SellPresets.Close(self) end
          end)
        end)
      end
      if E.SellPresets and S.hooked[frame] then pcall(E.SellPresets.Attach, frame) end
      any = any or S.hooked[frame]
    end
  end
  return any
end

-- Merchant ------------------------------------------------------------------------------------------

S.SELL_PER_PRESS = 12 -- the merchant's buyback tab holds the last 12 sales

--- True when a shopping list wants the item: it is kept, whatever it sells for.
local function wanted(itemId)
  local shop = E.Shopping
  local ok, db = pcall(function() return shop and shop.DB() end)
  if not ok or type(db) ~= "table" or type(db.lists) ~= "table" then return false end
  for _, list in ipairs(db.lists) do
    for _, item in ipairs(list.items or {}) do if item.itemId == itemId then return true end end
  end
  return false
end

--- What the merchant button would sell now: the bag items a vendor pays more for than this house, after its cut,
--- minus those on a shopping list. { rows, stacks, vendor }.
function S.MerchantList()
  local found = S.BagCandidates()
  local out = { rows = {}, stacks = 0, vendor = 0, checking = found.checking }
  for _, row in ipairs(found.rows) do
    if row.reason == "vendor" and not wanted(row.itemId) then
      out.rows[#out.rows + 1] = row
      out.stacks = out.stacks + #row.slots
      out.vendor = out.vendor + row.vendor
    end
  end
  return out
end

local function merchantOpen()
  return type(MerchantFrame) == "table" and MerchantFrame.IsShown and MerchantFrame:IsShown() and true or false
end

--- Sells up to S.SELL_PER_PRESS stacks from S.MerchantList, each only if its slot still holds that item. Returns the
--- stacks sold and the copper a vendor pays for them.
function S.SellToMerchant()
  if not (S.MerchantOn() and merchantOpen()) then return 0, 0 end
  local use = C_Container and C_Container.UseContainerItem
  if not use then return 0, 0 end
  local list = S.MerchantList()
  local sold, earned = 0, 0
  for _, row in ipairs(list.rows) do
    local each = math.floor(row.vendor / row.count)
    for _, at in ipairs(row.slots) do
      if sold >= S.SELL_PER_PRESS then return sold, earned end
      local ok, info = pcall(C_Container.GetContainerItemInfo, at.bag, at.slot)
      local id = ok and type(info) == "table" and E.Readable(info.itemID)
      local count = id and E.Readable(info.stackCount)
      if id == row.itemId and whole(count) and pcall(use, at.bag, at.slot) then
        sold = sold + 1
        earned = earned + each * count
      end
    end
  end
  return sold, earned
end

local function merchantTooltip(button)
  if not GameTooltip then return end
  local list = S.MerchantList()
  GameTooltip:SetOwner(button, "ANCHOR_RIGHT")
  GameTooltip:AddLine("Everloot: a vendor pays more for these")
  for i, row in ipairs(list.rows) do
    if i > 10 then GameTooltip:AddLine(string.format("and %d more", #list.rows - 10), 0.788, 0.765, 0.69); break end
    GameTooltip:AddDoubleLine(S.ItemLabel(row.itemId, row.link) .. " x" .. row.count, E.Coins(row.vendor), 1, 1, 1, 1, 1, 1)
  end
  GameTooltip:AddLine("This house pays less after its cut. Each press sells up to 12 stacks; the buyback tab undoes them. "
    .. "Items on a shopping list are kept.", 0.788, 0.765, 0.69, true)
  GameTooltip:Show()
end

--- The item as the game names it. Forever has only C_Item.GetItemInfo, which answers for loaded items alone; until the
--- client loads one, the name comes from the bag slot's own link, and the client is asked to load it for the next
--- look. Its id only when neither says.
function S.ItemLabel(itemId, link)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) == "function" then
    local ok, name = pcall(info, itemId)
    name = ok and E.Readable(name)
    if type(name) == "string" and name ~= "" then return name end
  end
  local load = type(C_Item) == "table" and C_Item.RequestLoadItemDataByID
  if type(load) == "function" then pcall(load, itemId) end
  local fromLink = type(link) == "string" and link:match("|h%[(.-)%]|h")
  if fromLink and fromLink ~= "" then return fromLink end
  return "Item " .. itemId
end

--- Shows the button with the count and value it would sell, or hides it when there is nothing or it is off. While the
--- shared prices are still being checked there is nothing to sell yet: it looks again when that ends.
function S.RefreshMerchant()
  local button = S.merchantButton
  if not button then return end
  local list = (S.MerchantOn() and merchantOpen()) and S.MerchantList() or { stacks = 0, vendor = 0 }
  if list.checking then E.AfterPriceCheck(button, S.RefreshMerchant) end
  if list.stacks == 0 then button:Hide(); return end
  local n = math.min(list.stacks, S.SELL_PER_PRESS)
  button:SetText(string.format("Everloot: sell %d low-value stack%s", n, n == 1 and "" or "s"))
  button:Show()
end

local function merchantButton()
  if S.merchantButton then return S.merchantButton end
  if type(MerchantFrame) ~= "table" then return nil end
  local ok, button = pcall(CreateFrame, "Button", "EverlootMerchantSell", MerchantFrame, "UIPanelButtonTemplate")
  if not ok or not button then return nil end
  button:SetSize(240, 22)
  -- Below the window, away from Blizzard's own buttons, pages and buyback slot.
  button:SetPoint("TOPLEFT", MerchantFrame, "BOTTOMLEFT", 4, -2)
  button:SetScript("OnClick", function(self)
    local sold, earned = S.SellToMerchant()
    if sold > 0 then
      print(string.format("Everloot: sold %d stack%s a vendor pays more for, for %s. The buyback tab undoes them.",
        sold, sold == 1 and "" or "s", E.Coins(earned)))
    end
    if GameTooltip and GameTooltip.Hide then GameTooltip:Hide() end
  end)
  button:SetScript("OnEnter", merchantTooltip)
  button:SetScript("OnLeave", function() if GameTooltip and GameTooltip.Hide then GameTooltip:Hide() end end)
  button:Hide()
  S.merchantButton = button
  return button
end

-- Blizzard's auction house UI loads on demand: attach when it loads or when the house opens, whichever comes first.
-- The merchant button follows the merchant window and the bags while it is open.
local listener = CreateFrame("Frame")
S.frame = listener
for _, event in ipairs({ "ADDON_LOADED", "AUCTION_HOUSE_SHOW", "MERCHANT_SHOW", "MERCHANT_CLOSED", "BAG_UPDATE_DELAYED",
  "ADDON_ACTION_BLOCKED", "ADDON_ACTION_FORBIDDEN" }) do
  pcall(listener.RegisterEvent, listener, event)
end
listener:SetScript("OnEvent", function(_, event, name, action)
  if event == "ADDON_ACTION_BLOCKED" or event == "ADDON_ACTION_FORBIDDEN" then pcall(S.Blocked, name, action)
  elseif event == "AUCTION_HOUSE_SHOW" or name == "Blizzard_AuctionHouseUI" then pcall(S.Attach)
  elseif event == "MERCHANT_SHOW" then
    if S.MerchantOn() then pcall(merchantButton) end
    pcall(S.RefreshMerchant)
  elseif event == "MERCHANT_CLOSED" then
    if S.merchantButton then S.merchantButton:Hide() end
  elseif event == "BAG_UPDATE_DELAYED" and S.merchantButton and merchantOpen() then
    pcall(S.RefreshMerchant)
  end
end)
