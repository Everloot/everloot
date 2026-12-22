-- Buying from the Shopping page (issue #2142). This is the only file of the addon that may ask the game to buy, and
-- only with these calls: C_AuctionHouse.StartCommoditiesPurchase and ConfirmCommoditiesPurchase for materials,
-- C_AuctionHouse.PlaceBid at a listing's own buyout for gear, and CancelCommoditiesPurchase to end a price that was
-- asked for. addon/tests/shopping_buy_contract.py holds it to one of each, and every other file to none.
--
-- The rules here:
--   * Each purchase call sits inside the click of one button that has no global name and only answers a press that began
--     on it with the mouse button really held down (IsMouseButtonDown). A click made in code never has that, wherever
--     the mouse is, so no slash command, macro, key binding, timer or event buys. Nothing in E.ShoppingBuy buys.
--   * An item without a most-to-pay price is never bought. The price each is checked against it right before the call.
--   * A material's price is asked for, shown and confirmed. It ends after B.QUOTE_SECONDS, when the game says so, when
--     the house closes, when the page is left, and when the item, quantity or most-to-pay price changes.
--   * The game's price answer names neither item nor quantity. So one question is open at a time, whoever asked it, a new
--     one waits until the last is answered however long that takes, and a price that does not fit the quantity is refused.
--   * One purchase at a time. A purchase counts only when the game confirms it, and only then does the list want less.
--     A material's confirmation names nothing either: the purchase stays open until its own answer, also after the house
--     closes, and when one confirmed elsewhere could be meant instead, the list is left alone.
--   * The gold ledger (gold.lua) already watches these calls, so nothing is recorded here.
--
-- Off unless E.SHOPPING_BUY is true (core.lua): the file then stops here and the Shopping page is as it was.

local E = Everloot
if not E.SHOPPING_BUY then return end
local S = E.Shopping
local B = {}
E.ShoppingBuy = B

B.QUOTE_SECONDS = 20 -- the longest a material's price can be confirmed after it is shown

local card                 -- the panel over the results
local open                 -- { itemId, name, list, commodity }: the item the panel is for
local ask                  -- { itemId, quantity, max, unit?, total?, ends? }: a material price asked for, or shown once it has a total
local owed = 0             -- prices asked for, here or elsewhere, that the game has not answered yet
local dropped              -- true while the unanswered one is ours and no longer wanted: it is cancelled once answered
local others = 0           -- material purchases confirmed elsewhere that the game has not answered yet
local buying               -- { itemId, name, list, quantity, total, at, auctionID?, why?, unsure? }: the purchase waiting for the game's word
local tried = {}           -- [auctionID] = purchase: listings bought whose word may still come
local versions = {}        -- [itemId] = { { key, min } }: the item's versions in this visit's search results
local version, listings, chosen = 1, nil, nil -- the gear version shown, its listings, and the one on the panel
local wanted               -- true from Show listings until its answer: only then may the panel pick a listing itself
local note, shown = "", {} -- the panel's sentence, and its three lines
local ours                 -- true while this file makes a call, so its own hook ignores it

local NO_MAX = "Set the most you would pay each first: click the item in your list, fill in the price and press Save changes."

-- What the game's own auction house errors mean here (Enum.AuctionHouseError).
local ERRORS = {
  [0] = "You do not have enough gold.",
  [1] = "Someone else has a higher bid on it.",
  [3] = "That is your own listing.",
  [4] = "It is no longer available.",
  [7] = "The auction house is busy. Try again in a moment.",
  [8] = "The auction house is unavailable right now.",
  [9] = "The auction house is still working on an earlier price. Try again in a moment.",
  [12] = "There are not that many listed any more.",
  [25] = "It is no longer available.",
}

-- A whole number the game lets the addon read, from `low` up, or nil.
local function whole(v, low)
  v = E.Readable(v)
  if type(v) == "number" and v == math.floor(v) and v >= (low or 0) and v < math.huge then return v end
end

local function listed(itemId)
  local list = S.Active()
  for _, item in ipairs(list and list.items or {}) do
    if item.itemId == itemId then return item, list end
  end
end

-- The item the panel is for, while the list it came from still is the chosen one and still holds it.
local function current()
  if not open then return nil end
  local item, list = listed(open.itemId)
  if item and list == open.list then return item end
end

--- Why this item may not be bought at this price each, or nil when it may.
local function overMax(item, each)
  if not item.max then return NO_MAX end
  if each > item.max then
    return S.Money(each) .. " each is over your most to pay, " .. S.Money(item.max) .. ". Nothing was bought."
  end
end

-- Why nothing can be sent to the house now, or nil.
local function closedOrBusy()
  if not E.auctionHouseOpen then return "Open the auction house first." end
  if E.Scanning and E:Scanning() then return "A price scan is running. Try again when it finishes." end
  local ok, ready = pcall(C_AuctionHouse.IsThrottledMessageSystemReady)
  if not ok or E.Readable(ready) ~= true then return "The auction house is busy. Nothing was bought. Try again in a moment." end
end

local function poor(total)
  local ok, money = pcall(GetMoney)
  money = ok and whole(money)
  if not money then return "Your gold could not be read. Nothing was bought." end
  if money < total then return "You do not have enough gold: this costs " .. S.Money(total) .. ". Nothing was bought." end
end

local function cancelPrice()
  ours = true
  pcall(C_AuctionHouse.CancelCommoditiesPurchase)
  ours = false
end

-- Ends a price that was asked for, through the game's own cancel. One without an answer yet is cancelled when that comes:
-- cancelled now, its answer might never come, and nothing could tell a late one from the next question's.
local function endPrice(why)
  if not ask then return end
  if ask.total or owed == 0 then cancelPrice() else dropped = true end
  ask = nil
  if why then note = why end
end

-- The game answered a price question. Only the last one open can be ours: none is asked over another.
local function answered()
  owed = math.max(0, owed - 1)
  if dropped then dropped = nil; cancelPrice() end
end

local function quantityTyped()
  local n = tonumber(card.quantity:GetText())
  return n and n == math.floor(n) and n >= 1 and n <= S.MAX_WANT and n or nil
end

-- Why the price asked for no longer stands, or nil while it does.
local function priceEnded()
  local item = current()
  if not E.auctionHouseOpen then return "The auction house closed. Nothing was bought." end
  if not item or item.itemId ~= ask.itemId then return "The item changed. Press Get price again." end
  if item.max ~= ask.max then return "Your most to pay changed. Press Get price again." end
  if quantityTyped() ~= ask.quantity then return "The quantity changed. Press Get price again." end
  if not ask.total then
    return time() - ask.at >= S.WAIT and "The auction house did not answer. Press Get price again." or nil
  end
  local left = type(C_AuctionHouse.GetQuoteDurationRemaining) == "function"
    and select(2, pcall(C_AuctionHouse.GetQuoteDurationRemaining)) or nil
  left = E.Readable(left)
  if time() >= ask.ends or (type(left) == "number" and left <= 0) then return "That price ran out. Press Get price again." end
end

local function sameKey(a, b)
  for _, field in ipairs({ "itemID", "itemLevel", "itemSuffix", "battlePetSpeciesID" }) do
    if (whole(a[field]) or 0) ~= (whole(b[field]) or 0) then return false end
  end
  return true
end

local function versionKey()
  local all = open and versions[open.itemId]
  return all and all[version] and all[version].key
end

-- One result of the version's search: only what the panel shows and the purchase needs.
local function readListing(key, index)
  local ok, r = pcall(C_AuctionHouse.GetItemSearchResultInfo, key, index)
  if not ok or type(r) ~= "table" or type(r.itemKey) ~= "table" then return nil end
  if whole(r.itemKey.itemID) ~= whole(key.itemID) then return nil end
  local id, quantity = whole(r.auctionID, 1), whole(r.quantity, 1)
  if not (id and quantity) then return nil end
  local link = E.Readable(r.itemLink)
  local buyout = whole(r.buyoutAmount, 1)
  return { auctionID = id, quantity = quantity, buyout = buyout, each = buyout and math.ceil(buyout / quantity),
    link = type(link) == "string" and link or nil, level = whole(r.itemKey.itemLevel, 1),
    own = E.Readable(r.containsOwnerItem) == true or E.Readable(r.containsAccountItem) == true }
end

local function readListings(key)
  local ok, n = pcall(C_AuctionHouse.GetNumItemSearchResults, key)
  local out = {}
  for i = 1, ok and whole(n) or 0 do out[#out + 1] = readListing(key, i) end
  table.sort(out, function(a, b)
    if a.each ~= b.each then return (a.each or math.huge) < (b.each or math.huge) end
    return a.auctionID < b.auctionID
  end)
  return out
end

-- The listing on the panel as the house has it now: nil once it is gone or is not what the panel shows.
local function stillListed(key)
  for _, l in ipairs(chosen and key and readListings(key) or {}) do
    if l.auctionID == chosen.auctionID then
      return l.buyout == chosen.buyout and l.quantity == chosen.quantity and l or nil
    end
  end
end

local function place()
  for i, l in ipairs(listings or {}) do if chosen and l.auctionID == chosen.auctionID then return i end end
end

local function draw()
  if not (card and open) then return end
  local item = current()
  if not item then return end
  local quoted, waiting = ask and ask.total, buying ~= nil
  card.title:SetText("Buy " .. S.Shown(open.name))
  card.most:SetText(item.max and ("Your most to pay each: " .. S.Money(item.max)) or "No most to pay set")
  for _, part in ipairs(card.material) do part:SetShown(open.commodity) end
  for _, part in ipairs(card.gear) do part:SetShown(not open.commodity) end
  local a, b, c = "", "", ""
  if open.commodity then
    a = "Quantity: " .. (shown.quantity or "-")
    b = "Price each: " .. (shown.each and S.Money(shown.each) or "-")
    c = "Total: " .. (shown.total and S.Money(shown.total) or "-")
    card.getPrice:SetEnabled(not ask and not waiting)
    card.confirm:SetEnabled(quoted ~= nil and not waiting)
    card.cancel:SetEnabled(ask ~= nil)
  else
    local at = place()
    if chosen then
      a = (chosen.link or S.Shown(open.name)) .. (chosen.quantity > 1 and (" x" .. chosen.quantity) or "")
      b = (chosen.level and ("Item level " .. chosen.level) or "Item level unknown")
        .. (at and ("  ·  listing " .. at .. " of " .. #listings) or "")
      c = chosen.buyout and ("Buyout: " .. S.Money(chosen.buyout)
        .. (chosen.quantity > 1 and ("  ·  " .. S.Money(chosen.each) .. " each") or "")) or "Bid only, no buyout"
    end
    local all = versions[open.itemId] or {}
    card.version:SetShown(#all > 1)
    card.version:SetText("Version " .. version .. " of " .. #all)
    card.show:SetEnabled(not waiting and not wanted)
    card.version:SetEnabled(not waiting)
    card.buy:SetEnabled(chosen ~= nil and at ~= nil and not waiting)
    card.previous:SetEnabled(listings ~= nil and #listings > 0 and at ~= 1)
    card.next:SetEnabled(listings ~= nil and #listings > 0 and at ~= #listings)
  end
  card.first:SetText(a)
  card.second:SetText(b)
  card.third:SetText(c)
  local said = note
  if buying then
    said = "Waiting for the auction house to confirm " .. buying.quantity .. " " .. S.Shown(buying.name) .. "."
    if buying.why then said = buying.why .. " " .. said end
    if time() - buying.at >= S.WAIT then
      said = said .. " If this does not end, check your mail, then " .. (buying.auctionID and "close and reopen the auction house"
        or "type /reload") .. " before you buy again."
    end
  end
  card.note:SetText(said)
end

local function closeCard()
  endPrice()
  open, listings, chosen, wanted, note, shown = nil, nil, nil, nil, "", {}
  if card and card:IsShown() then card:Hide() end
end

-- Closes the panel when its item left the chosen list, and ends a price that no longer stands.
local function check()
  if not open then return end
  if not current() then return closeCard() end
  local why = ask and priceEnded()
  if why then
    shown = {}
    endPrice(why)
  end
  draw()
end

-- The game confirmed a purchase: the list it was for wants that many fewer, and an item wanted no more leaves it.
local function bought(p)
  local left
  for i, item in ipairs(p.list.items) do
    if item.itemId == p.itemId then
      left = math.max(0, item.want - p.quantity)
      if left > 0 then item.want = left else table.remove(p.list.items, i) end
      break
    end
  end
  local text = "Bought " .. p.quantity .. " " .. S.Shown(p.name) .. " for " .. S.Money(p.total) .. "."
    .. (left == 0 and " You have all you wanted, so it left the list." or left and (" You want " .. left .. " more.") or "")
  note, shown, S.message = text, {}, text
  if open and open.itemId == p.itemId and left and left > 0 then card.quantity:SetText(tostring(left)) end
  if S.OnChange then S.OnChange() end
end

-- The clicks ----------------------------------------------------------------------------------------------------------

local function getPrice()
  local item = current()
  if buying or ask or not item then return end
  shown = {}
  local quantity, found = quantityTyped(), S.Found(item.itemId)
  local why = (not item.max and NO_MAX) or closedOrBusy()
    or (not quantity and ("Type how many to buy, from 1 to " .. S.MAX_WANT .. "."))
    or (owed > 0 and "The auction house is still answering the last price. Try again in a moment. If it never does, type /reload.")
    or (not found and "Search this item first, then press Get price.")
    or (not found.min and "None were listed at your last search. Nothing was bought.")
    or overMax(item, found.min)
  if why then note = why; return end
  ask = { itemId = item.itemId, quantity = quantity, max = item.max, at = time() }
  owed, note = 1, "Asking the auction house for the price..."
  ours = true
  local ok = pcall(C_AuctionHouse.StartCommoditiesPurchase, item.itemId, quantity)
  ours = false
  if not ok then owed = 0; endPrice("The game did not accept that. Nothing was bought.") end
end

local function confirm()
  if buying or not (ask and ask.total) then return end
  check()
  if not ask then return end
  local item = current()
  local why = closedOrBusy() or (others > 0 and "The auction house is still working on another purchase. Try again in a moment.")
  if why then note = why; return end
  why = poor(ask.total) or overMax(item, math.max(ask.unit, math.ceil(ask.total / ask.quantity)))
  if why then return endPrice(why) end
  buying = { itemId = item.itemId, name = open.name, list = open.list, quantity = ask.quantity, total = ask.total, at = time() }
  ask, note = nil, ""
  ours = true
  local ok = pcall(C_AuctionHouse.ConfirmCommoditiesPurchase, buying.itemId, buying.quantity)
  ours = false
  if not ok then
    buying, shown, note = nil, {}, "The game did not accept that. Nothing was bought."
    cancelPrice()
  end
end

local function buyListing()
  local item, key = current(), versionKey()
  if buying or not (item and key and chosen) then return end
  local now = stillListed(key)
  local why = (not item.max and NO_MAX) or closedOrBusy()
    or (not now and "That listing changed or is gone. Nothing was bought. Press Show listings again.")
    or (now.own and "That is your own listing. Nothing was bought.")
    or (not now.buyout and "That listing takes bids only. Nothing was bought.")
    or poor(now.buyout) or overMax(item, now.each)
  if why then
    if not now then chosen = nil end
    note = why
    return
  end
  buying = { itemId = item.itemId, name = open.name, list = open.list, quantity = now.quantity, total = now.buyout,
    at = time(), auctionID = now.auctionID }
  tried[now.auctionID], note = buying, ""
  ours = true
  local ok = pcall(C_AuctionHouse.PlaceBid, now.auctionID, now.buyout)
  ours = false
  if not ok then
    tried[now.auctionID], buying = nil, nil
    note = "The game did not accept that. Nothing was bought."
  end
end

-- A search for the version's listings: a question to the house, not a purchase.
local function showListings()
  local key = versionKey()
  if buying or wanted or not key then return end
  note = closedOrBusy() or S.Waiting() and "A search is running. Try again when it finishes." or ""
  if note ~= "" then return end
  listings, chosen, wanted, note = nil, nil, time(), "Looking for listings..."
  local order = Enum and Enum.AuctionHouseSortOrder and Enum.AuctionHouseSortOrder.Buyout
  if not pcall(C_AuctionHouse.SendSearchQuery, key, order and { { sortOrder = order, reverseSort = false } } or {}, true) then
    wanted, note = nil, "The listings could not be read. Try again in a moment."
  end
end

local function step(by)
  if buying or not listings or #listings == 0 then return end
  chosen, note = listings[math.max(1, math.min(#listings, (place() or (by > 0 and 0 or 2)) + by))], ""
end

local function nextVersion()
  local all = open and versions[open.itemId] or {}
  if buying or #all < 2 then return end
  version, listings, chosen, wanted, note = version % #all + 1, nil, nil, nil, "Press Show listings to see this version."
end

local function openCard(itemId)
  closeCard()
  local item, list = listed(itemId)
  if not item then
    S.message = "Add it to a list with the most you would pay each first, then press Buy."
    return
  end
  if not E.auctionHouseOpen then S.message = "Open the auction house first."; return end
  local all = versions[itemId]
  local okKey, key = true, all and all[1].key
  if not key then okKey, key = pcall(C_AuctionHouse.MakeItemKey, itemId) end
  local ok, info = pcall(C_AuctionHouse.GetItemKeyInfo, okKey and key or nil)
  local commodity
  if ok and type(info) == "table" then commodity = E.Readable(info.isCommodity) end
  if type(commodity) ~= "boolean" then
    S.message = "The game has not loaded that item yet. Press Buy again in a moment."
    return
  end
  if not commodity and not all then
    S.message = "Search this item first, then press Buy."
    return
  end
  open = { itemId = itemId, name = S.ItemName(itemId, item.name) or ("Item " .. itemId), list = list, commodity = commodity }
  version, S.message = 1, nil
  note = not item.max and NO_MAX or (commodity and "Get price asks the auction house. Nothing is bought until you press Confirm."
    or "Press Show listings. One press of Buy buys the one listing shown.")
  card.quantity:SetText(tostring(item.want))
  card:Show()
  draw()
end

-- The game's answers ----------------------------------------------------------------------------------------------------

local on = {}

function on.COMMODITY_PRICE_UPDATED(unit, total)
  answered()
  if not ask then return end
  unit, total = whole(unit, 1), whole(total, 1)
  if ask.total then
    if unit ~= ask.unit or total ~= ask.total then shown = {}; endPrice("The price changed. Press Get price again.") end
    return
  end
  if not (unit and total) then
    return endPrice("The price could not be read. Nothing was bought. Press Get price again.")
  end
  -- The price each is the total shared over the quantity. One that is not was given for another quantity.
  if math.abs(unit - total / ask.quantity) >= 1 then
    return endPrice("The price does not fit the quantity. Nothing was bought. Press Get price again.")
  end
  local item = current()
  -- The house's price each, or the average the total comes to when that is more.
  local each = math.max(unit, math.ceil(total / ask.quantity))
  ask.unit, ask.total, ask.ends = unit, total, time() + B.QUOTE_SECONDS
  shown = { quantity = ask.quantity, each = each, total = total }
  local why = not item and "The item changed. Press Get price again." or overMax(item, each) or poor(total)
  if why then endPrice(why) else note = "Press Confirm to buy at this price. It lasts " .. B.QUOTE_SECONDS .. " seconds." end
end

function on.COMMODITY_PRICE_UNAVAILABLE()
  answered()
  shown = ask and {} or shown
  endPrice("There are not that many listed any more. Nothing was bought.")
end

-- The material purchase the game's answer is about: nil when it was one confirmed elsewhere, or could have been.
local function answeredPurchase()
  if others > 0 then others = others - 1; return nil end
  local p = buying
  if not p or p.auctionID then return nil end
  if not p.unsure then return p end
  buying, shown = nil, {}
  note = "Another purchase was confirmed at the same time, so your list was not changed. Check your mail."
end

function on.COMMODITY_PURCHASE_SUCCEEDED()
  local p = answeredPurchase()
  if not p then return end
  buying = nil
  bought(p)
end

function on.COMMODITY_PURCHASE_FAILED()
  if answeredPurchase() then
    note, shown = (buying.why or "The auction house refused the purchase.") .. " Nothing was bought.", {}
    buying = nil
  elseif ask then
    shown = {}
    endPrice("The auction house refused that price. Nothing was bought.")
  end
end

function on.AUCTION_HOUSE_PURCHASE_COMPLETED(auctionID)
  auctionID = whole(auctionID)
  local p = auctionID and tried[auctionID]
  if not p then return end
  tried[auctionID] = nil
  if buying == p then buying = nil end
  if chosen and chosen.auctionID == auctionID then chosen = nil end
  for i, l in ipairs(listings or {}) do if l.auctionID == auctionID then table.remove(listings, i); break end end
  bought(p)
end

-- The error may name the auction it is about. Only one that names the listing being bought ends that purchase.
function on.AUCTION_HOUSE_SHOW_ERROR(code, auctionID)
  auctionID = whole(auctionID, 1)
  local why = ERRORS[whole(code) or -1] or "The auction house reported an error."
  if auctionID and not (buying and buying.auctionID == auctionID) then return end
  if auctionID then
    -- The listing stays in `tried`: should the game confirm it after all, it still counts.
    buying, note = nil, why .. " Nothing was bought."
  elseif buying then
    -- This error may be about something else: the purchase waits for its own answer.
    buying.why = why
  elseif ask then
    shown = {}
    endPrice(why .. " Nothing was bought.")
  end
end

local function listingsChanged(itemKey)
  local key = versionKey()
  if not key or open.commodity or type(itemKey) ~= "table" or not sameKey(itemKey, key) then return end
  if not wanted and not listings then return end
  local before = chosen
  listings = readListings(key)
  if wanted then
    wanted, chosen = nil, listings[1]
    note = chosen and "One press of Buy buys this listing." or "Nothing of this version is listed right now."
  elseif before and not stillListed(key) and not (buying and buying.auctionID == before.auctionID) then
    -- Never another listing in its place: the player may be about to press Buy.
    chosen, note = nil, "That listing changed or is gone. Press Next for another."
  elseif before then
    chosen = stillListed(key) or before -- the same listing, with a link the game has loaded since
  end
end
on.ITEM_SEARCH_RESULTS_UPDATED = listingsChanged
on.ITEM_SEARCH_RESULTS_ADDED = listingsChanged

-- The versions of the listed items in the search results, as the house names them: gear is searched by its version.
local function browse()
  local ok, results = pcall(C_AuctionHouse.GetBrowseResults)
  for _, r in ipairs(ok and type(results) == "table" and results or {}) do
    local key = type(r) == "table" and r.itemKey
    local id = type(key) == "table" and whole(key.itemID, 1)
    if id and listed(id) then
      local all, have = versions[id] or {}, false
      for _, v in ipairs(all) do have = have or sameKey(v.key, key) end
      if not have then all[#all + 1] = { key = key } end
      versions[id] = all
    end
  end
end
on.AUCTION_HOUSE_BROWSE_RESULTS_UPDATED = browse
on.AUCTION_HOUSE_BROWSE_RESULTS_ADDED = browse

function on.AUCTION_HOUSE_SHOW()
  -- A listing's answer names it, so it still counts from `tried` when it comes late. A material's names nothing: that
  -- purchase, and a price without an answer, stay open over visits.
  if buying and buying.auctionID then buying = nil end
end

function on.AUCTION_HOUSE_CLOSED()
  closeCard()
  versions = {}
end

B.frame = CreateFrame("Frame")
for event in pairs(on) do pcall(B.frame.RegisterEvent, B.frame, event) end
B.frame:SetScript("OnEvent", function(_, event, ...)
  if on[event] then on[event](...) end
  draw()
end)

-- Prices asked for and purchases confirmed elsewhere (Blizzard's own Buy page) get the same nameless answers. A price
-- asked for there replaces the one asked for here.
if hooksecurefunc and type(C_AuctionHouse) == "table" then
  pcall(hooksecurefunc, C_AuctionHouse, "StartCommoditiesPurchase", function()
    if ours then return end
    owed, dropped = owed + 1, nil
    if ask then ask, shown, note = nil, {}, "Another price was asked for. Press Get price again." end
    draw()
  end)
  pcall(hooksecurefunc, C_AuctionHouse, "ConfirmCommoditiesPurchase", function()
    if ours then return end
    others = others + 1
    if buying and not buying.auctionID then buying.unsure = true end
  end)
end

-- The page ----------------------------------------------------------------------------------------------------------

local function text(parent, font, x, y, width)
  local s = parent:CreateFontString(nil, "OVERLAY", font)
  s:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
  s:SetWidth(width)
  s:SetJustifyH("LEFT")
  return s
end

-- Whether the player holds the left mouse button down right now, as the game reports the mouse itself.
local mouseDown = IsMouseButtonDown
local function held()
  local ok, down = pcall(mouseDown, "LeftButton")
  return ok and E.Readable(down) == true
end

-- A button without a global name. One that asks the game for a purchase (`buys`) also ignores a press made in code
-- (button:Click() from a macro or another addon), with the mouse on it or not: the press has to begin on the button with
-- the mouse button held down, and each such press is good for one click.
local function button(parent, label, width, x, y, onClick, buys)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(width, 20)
  b:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
  b:SetText(label)
  local pressed
  if buys then
    b:HookScript("OnMouseDown", function(_, which) pressed = which == "LeftButton" and b:IsMouseOver() and held() end)
    for _, script in ipairs({ "OnLeave", "OnHide", "OnDisable" }) do b:HookScript(script, function() pressed = nil end) end
  end
  b:SetScript("OnClick", function()
    local real = pressed and b:IsMouseOver()
    pressed = nil
    if buys and not real then return end
    onClick()
    draw()
  end)
  return b
end

--- Adds a Buy button to each result row and the panel it opens. A click on the row itself keeps doing what it did.
function B.Attach(shop, page)
  card = CreateFrame("Frame", nil, page)
  card:SetPoint("TOPLEFT", page, "TOPLEFT", 302, -96)
  card:SetSize(450, 226)
  card:SetFrameLevel((page:GetFrameLevel() or 0) + 30)
  card:EnableMouse(true)
  local fill = card:CreateTexture(nil, "BACKGROUND")
  fill:SetAllPoints()
  fill:SetColorTexture(0.07, 0.06, 0.05, 1)
  card.title = text(card, "GameFontNormal", 12, -8, 350)
  card.title:SetWordWrap(false)
  card.most = text(card, "GameFontDisable", 12, -26, 420)
  card.close = button(card, "Close", 60, 380, -6, closeCard)
  card.first = text(card, "GameFontHighlight", 12, -76, 420)
  card.second = text(card, "GameFontHighlight", 12, -92, 420)
  card.third = text(card, "GameFontHighlight", 12, -108, 420)
  card.note = text(card, "GameFontHighlight", 12, -160, 426)
  -- Materials: how many, the price, then Confirm, well away from Get price so a double click cannot reach it.
  card.label = text(card, "GameFontNormalSmall", 12, -52, 60)
  card.label:SetText("How many")
  card.quantity = CreateFrame("EditBox", nil, card, "InputBoxTemplate")
  card.quantity:SetSize(50, 20)
  card.quantity:SetPoint("TOPLEFT", card, "TOPLEFT", 80, -48)
  card.quantity:SetAutoFocus(false)
  card.quantity:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  card.quantity:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
  card.quantity:SetScript("OnTextChanged", check)
  card.getPrice = button(card, "Get price", 90, 140, -48, getPrice, true)
  card.confirm = button(card, "Confirm", 110, 12, -132, confirm, true)
  card.cancel = button(card, "Cancel", 80, 130, -132, function()
    shown = {}
    endPrice("Cancelled. Nothing was bought.")
  end)
  card.material = { card.label, card.quantity, card.getPrice, card.confirm, card.cancel }
  -- Gear: one version's listings, one at a time.
  card.show = button(card, "Show listings", 110, 12, -48, showListings)
  card.version = button(card, "Version", 110, 130, -48, nextVersion)
  card.buy = button(card, "Buy", 110, 12, -132, buyListing, true)
  card.previous = button(card, "Previous", 80, 130, -132, function() step(-1) end)
  card.next = button(card, "Next", 80, 218, -132, function() step(1) end)
  card.gear = { card.show, card.version, card.buy, card.previous, card.next }
  local waited = 0
  card:SetScript("OnUpdate", function(_, dt)
    waited = waited + (dt or 0)
    if waited < 0.2 then return end
    waited = 0
    if wanted and time() - wanted >= S.WAIT then wanted, note = nil, "The auction house did not answer. Press Show listings again." end
    check()
  end)
  -- Leaving the page any way at all ends a price that was asked for.
  card:SetScript("OnHide", closeCard)
  card:Hide()

  for _, row in ipairs(shop.results) do
    row.name:SetWidth(224)
    row.available:ClearAllPoints()
    row.available:SetPoint("RIGHT", row, "RIGHT", -50, 0)
    local b = CreateFrame("Button", nil, row, "UIPanelButtonTemplate")
    b:SetSize(44, 17)
    b:SetPoint("RIGHT", row, "RIGHT", 0, 0)
    b:SetText("Buy")
    b:SetScript("OnClick", function()
      if row.item then openCard(row.item.itemId) end
      if S.OnChange then S.OnChange() end
    end)
  end
  shop.resultHead.available:ClearAllPoints()
  shop.resultHead.available:SetPoint("TOPRIGHT", page, "TOPLEFT", 302 + 400, -122)
  -- The page's promise, now that a click can buy.
  shop.caps:SetText(S.CAPS .. " Nothing is uploaded or posted. Only your own click buys.")
end
