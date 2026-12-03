-- Everloot tab at the auction house: the scan and its cooldown, whether the last scan is in the saved
-- file yet, a Save scan button (a /reload, which writes the file so the Desktop App can send it) and a
-- price lookup, by link, id or name, with the same lines as the tooltip. The tab sits beside Blizzard's tabs
-- without joining their tab system, so their code is never changed: it shows a panel over the house, and clicking
-- any of their tabs hides it. Nothing here posts, bids or buys, and a scan starts only from the player's click.
-- The panel uses the game's fonts, gold headings and standard controls.
-- A button at its top right swaps the panel for the shopping lists (modules/shopping.lua): the active list with each
-- item's wanted count, max price and market value. Open in Buy uses Blizzard's exact-name search when supported.
-- Its Source button switches the page between the manual lists and the character recipe plans: what each plan still
-- needs after this character's bags, its full need, and Search needed, one needed item per press. Another
-- character's plan is shown in full and is never searched.

local E = Everloot
local T = {}
E.AuctionTab = T

T.SITE = "everloot.app/tools/auctions"
local TEMPLATES = { "PanelTabButtonTemplate", "CharacterFrameTabButtonTemplate", "UIPanelButtonTemplate" }
local sessionStart = time()   -- a scan before this load is already in the saved file
-- The text column until the panel has a size; once shown it spans the panel, the scroll bar at its right edge.
local COLUMN, SCROLLBAR, PAD, GAP = 686, 26, 8, 12
-- Blizzard's auction house tabs (build 70959): PanelTemplates_SetNumTabs re-anchors each one 3 to the right of the
-- one before (PanelTemplates_AnchorTabs; the -15 in their XML is replaced at load), and AuctionHouseFrameTabMixin
-- sizes them with 20 padding and a 70 minimum. The Everloot tab follows both, so it sits beside Auctions as they do.
local TAB_GAP, TAB_PADDING, TAB_MIN_WIDTH = 3, 20, 70
-- The house gives some of its own controls a level of their own, not the one under their frame (build 70959, the
-- auction house XML): the Auctions page's selected top tab 300, the Sell page's item slot, Post button and buyout
-- check box 350, the portrait 400, the title and close button 510, the buy dialog and its overlay 1000 and up. A
-- panel 20 above the house sat under the Auctions tab, which showed through it. The panel sits above every control
-- of a page and under the dialogs, which must still cover it.
local PANEL_LEVEL = 600
-- The house's portrait (PortraitFrameTemplate: 62 wide, from 5 left of the house's top left corner to 57 in and 55
-- down) hangs over the panel's top left corner. The heading starts to its right; the scan row is below it.
local TITLE_X = 52
local HINT = "Type an item's name or id, or shift-click an item here."
local MATCHES = 20  -- the most items a part of a name lists
local NONE = "No Everloot price for that item on this realm yet."
-- The shopping page: rows on screen at once, their height, and each column's left edge and width.
local SHOP_ROWS, SHOP_ROW_H = 10, 18
local SHOP_COLUMNS = { { "name", 0, 156 }, { "want", 160, 38 }, { "max", 203, 67 },
  { "market", 275, 113 }, { "found", 393, 83 }, { "decision", 481, 85 } }
local MODE_WIDTH = 94
local SHOP_HELP = "Item: a name, an id or shift-click. Want: how many. Max each: like 1g 50s, blank for no limit."
local SHOP_EMPTY = "Nothing on this list yet. Add an item above, or a recipe's reagents from the Professions tab of the Everloot window."
local PLAN_EMPTY = "No recipe plan yet. In the profession window, choose a craft count and press Add to shopping list."
local PLAN_UNKNOWN = "Nothing to list: the planned recipes' reagents are not all known."
local SOURCE_MANUAL, SOURCE_PLAN = "Source: manual list", "Source: recipe plans"
local MANUAL_HEADS = { want = "Want", max = "Max each", found = "Lowest found", decision = "Market vs cap" }
local PLAN_HEADS = { want = "Need", max = "Without bags", found = "Scan cost", decision = "In bags" }
local FALLBACK_COLORS = { text = { 1, 1, 1, 1 }, muted = { 0.788, 0.765, 0.69, 1 }, accent = { 0.612, 0.941, 0.227, 1 } }
local WARN = { 1, 0.4, 0.4, 1 }  -- the tooltip's warning red (prices.lua)

-- Scan readiness lives on the action; the toolbar shows only the last scan, the footer its saved state.
function T.StatusLines()
  local lines = {}
  local own = E:OwnScan(E.CurrentRealm(), nil, true)
  if not own then
    lines[1] = "No scan on this realm yet."
    return lines
  end
  local items = 0
  for _ in pairs(own.items) do items = items + 1 end
  local minutes = math.floor((time() - own.at) / 60)
  local label = own.partial and "Last partial sample" or (own.names and "Last local scan" or "Last scan on this realm")
  lines[1] = string.format("%s: %d items, %s.", label, items,
    minutes < 1 and "just now" or minutes < 60 and (minutes .. " min ago") or (math.floor(minutes / 60) .. " h ago"))
  lines[2] = own.at < sessionStart and (own.names and "Saved for this character." or "Saved in your file.")
    or "Not saved yet. Save scan reloads the UI."
  return lines
end

-- The item as the game links it, or its id while the client has not loaded it or will not let the addon read it.
local function itemName(id)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) == "function" then
    local ok, _, link = pcall(info, id)
    link = ok and E.Readable(link)
    if type(link) == "string" and link ~= "" then return link end
  end
  return "Item " .. id
end

-- What the lookup shows for words no item resolved to: the hint for nothing typed; the items of this realm's scans
-- whose names hold the words, each with the scan's own price, when some do; or that none does.
local function named(realm, text)
  text = tostring(text or ""):gsub("^%s+", ""):gsub("%s+$", "")
  if text == "" then return { message = HINT } end
  local matches = {}
  if E.ScanItemsNamed then matches = select(2, E.ScanItemsNamed(realm, text)) end
  if #matches == 0 then
    return { message = string.format('No item named "%s" in your scans of this realm, and the game has not loaded one by that name. Type the full name, the item\'s id, or shift-click the item here.', text) }
  end
  local own = E:OwnScan(realm, nil, true)
  local lines = { { text = string.format('%d items in your scans match "%s". Type one full name:', #matches, text) } }
  for k = 1, math.min(#matches, MATCHES) do
    local id, name = matches[k][1], matches[k][2]
    local item = own and own.items[id]
    local priced = item and ("  ·  min " .. E.Coins(item[4]) .. "  ·  " .. item[3] .. " listed") or ""
    lines[#lines + 1] = { text = "  " .. name .. priced }
  end
  if #matches > MATCHES then
    lines[#lines + 1] = { text = string.format("  and %d more", #matches - MATCHES), r = 0.788, g = 0.765, b = 0.69 }
  end
  return { item = string.format('Items named like "%s"', text), realm = realm, lines = lines }
end

--- What the lookup shows for what the player typed (a link, an id, a loaded item's name or a name a scan gave):
--- { item, realm, lines } with the tooltip's own price lines, or { message } saying why there are none. Community
--- prices still being checked, or refused by their checksum, are said in words, beside the player's own scan when
--- there is one. Part of a name lists the scanned items it matches.
function T.Result(text)
  local id = E.ItemIdFrom(text)
  local realm = E.CurrentRealm()
  if not id then return named(realm, text) end
  local lines, entry
  if E.PriceLines then lines, entry = E.PriceLines(realm, id) end
  lines = type(lines) == "table" and lines or {}
  entry = type(entry) == "table" and entry or {}
  local note
  if entry.status == "verifying" then
    note = { text = E.PriceMissingNote(realm, entry), r = 0.788, g = 0.765, b = 0.69 }
  elseif entry.status == "bad" and not entry.silent then
    note = { text = E.PriceMissingNote(realm, entry), r = 1, g = 0.4, b = 0.4 }
  end
  if #lines == 0 then
    return { message = E.PriceMissingNote and E.PriceMissingNote(realm, entry) or NONE }
  end
  local shown = { note }
  for _, line in ipairs(lines) do shown[#shown + 1] = line end
  return { item = itemName(id), realm = realm, lines = shown }
end

--- The same lookup as plain text, a line each, as chat prints it.
function T.Lookup(text)
  local result = T.Result(text)
  if result.message then return result.message end
  local out = {}
  for _, line in ipairs(result.lines) do out[#out + 1] = line.text end
  return table.concat(out, "\n")
end

-- Native font objects preserve the client's fonts and gold/white hierarchy.
local function words(parent, template)
  local s = parent:CreateFontString(nil, "OVERLAY", template)
  s:SetJustifyH("LEFT")
  return s
end

local function height(s) return tonumber(s:GetStringHeight()) or 0 end

-- A string's width on one line, before a column wraps it.
local function natural(s)
  local w = s.GetUnboundedStringWidth and s:GetUnboundedStringWidth()
  if type(w) ~= "number" then w = s:GetStringWidth() end
  return tonumber(w) or 0
end

-- One result row: a label and its value, or one line of text.
local function newRow(content)
  local row = {
    label = words(content, "GameFontHighlight"),
    value = words(content, "GameFontHighlight"),
    note = words(content, "GameFontHighlight"),
  }
  row.value:SetJustifyH("RIGHT")
  return row
end

--- Lays the result down the column: the item or the message, then each row below the last. A value keeps one
--- line at the column's right edge and its label wraps beside it, never into it; a long result scrolls.
local function layoutResults(panel)
  local column = panel.column
  if not column then return end
  local content, inner = panel.content, math.max(1, column - 2 * PAD)
  content:SetWidth(column)
  local y = PAD
  local function line(s)
    s:SetWidth(inner)
    s:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
    y = y + height(s)
  end
  local function pair(label, value)
    local w = math.min(math.ceil(natural(value)) + 2, math.floor(inner * 0.6))
    value:SetWidth(w)
    label:SetWidth(math.max(1, inner - w - GAP))
    label:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
    value:SetPoint("TOPRIGHT", content, "TOPLEFT", PAD + inner, -y)
    y = y + math.max(height(label), height(value))
  end
  if not panel.hasItem then
    line(panel.message)
  elseif panel.perUnit then
    pair(panel.item, panel.unit)
  else
    line(panel.item)
  end
  for i = 1, panel.used do
    local row, previous = panel.rows[i], panel.rows[i - 1]
    y = y + (i == 1 and 6 or (row.pair and not previous.pair) and 8 or 3)
    if row.pair then pair(row.label, row.value) else line(row.note) end
  end
  y = y + PAD
  content:SetHeight(y)
  local scroll = panel.results
  local limit = math.max(0, y - (tonumber(scroll:GetHeight()) or 0))
  scroll:SetVerticalScroll(math.min(tonumber(scroll:GetVerticalScroll()) or 0, limit))
  -- The scroll bar only when there is something to scroll: an empty one floats in the page.
  local bar = scroll.ScrollBar
  if type(bar) == "table" and bar.SetShown then bar:SetShown(limit > 0) end
end

-- Shows one result. A line with a label and an amount is one row, the label in the line's colour and the amount
-- in white as the tooltip writes it (a word standing in for an amount brings its own colour); any other line is
-- its text. Rows an earlier, longer result used are hidden.
local function render(panel, result)
  local rows, used, amounts = panel.rows, 0, false
  for _, line in ipairs(result.lines or {}) do
    local pair = type(line.left) == "string" and line.left ~= "" and type(line.right) == "string" and line.right ~= ""
    if pair or type(line.text) == "string" then
      used = used + 1
      local row = rows[used] or newRow(panel.content)
      rows[used], row.pair = row, pair
      local r, g, b = tonumber(line.r) or 1, tonumber(line.g) or 1, tonumber(line.b) or 1
      if pair then
        amounts = true
        row.label:SetText(line.left); row.label:SetTextColor(r, g, b)
        row.value:SetText(line.right); row.value:SetTextColor(1, 1, 1)
        row.note:Hide(); row.label:Show(); row.value:Show()
      else
        row.note:SetText(line.text); row.note:SetTextColor(r, g, b)
        row.label:Hide(); row.value:Hide(); row.note:Show()
      end
    end
  end
  for i = used + 1, #rows do rows[i].label:Hide(); rows[i].value:Hide(); rows[i].note:Hide() end
  panel.used, panel.hasItem, panel.perUnit = used, result.message == nil, amounts
  if result.message then
    panel.message:SetText(result.message)
    panel.message:Show(); panel.item:Hide(); panel.unit:Hide()
  else
    panel.item:SetText(result.item .. (result.realm and ("  |cffc9c3b0on " .. result.realm .. "|r") or ""))
    panel.item:Show(); panel.message:Hide()
    -- Every amount is for one unit; the tooltip says so once in its header, and so does this heading.
    if amounts then panel.unit:Show() else panel.unit:Hide() end
  end
  panel.results:SetVerticalScroll(0)
  layoutResults(panel)
end

-- The column follows the panel's width, so a narrow panel wraps text instead of spilling past its edge.
local function layout(panel, width)
  width = tonumber(width) or tonumber(panel:GetWidth())
  if not width or width <= 0 then return end
  local column = math.floor(math.max(160, width - 32 - SCROLLBAR))
  panel.column = column
  local buttonWidth = math.min(140, math.floor((column - 12) / 2))
  panel.scanButton:SetWidth(buttonWidth)
  panel.status:ClearAllPoints()
  panel.lookupLabel:ClearAllPoints()
  if column < 400 then
    panel.status:SetPoint("TOPLEFT", panel.scanButton, "BOTTOMLEFT", 0, -8)
    panel.status:SetWidth(column)
    panel.lookupLabel:SetPoint("TOPLEFT", panel.status, "BOTTOMLEFT", 0, -16)
  else
    panel.status:SetPoint("LEFT", panel.scanButton, "RIGHT", 12, 0)
    panel.status:SetWidth(column - buttonWidth - 12)
    panel.lookupLabel:SetPoint("TOPLEFT", panel, "TOPLEFT", 16, -90)
  end
  -- The scan's bar runs from the help button to the page button, or to the panel's edge without one.
  local used = TITLE_X + (tonumber(panel.title:GetStringWidth()) or 80) + 8 + 22 + 16
  local right = 16 + (panel.modeButton and (2 * MODE_WIDTH + 16) or 0)
  panel.progress:SetWidth(math.max(60, width - used - right))
  panel.shareButton:SetWidth(math.min(120, column / 2))
  panel.lookup:SetWidth(math.max(40, math.min(300, column - 90)))
  panel.results:SetWidth(column)
  panel.footer:SetWidth(math.max(1, width - 48 - panel.shareButton:GetWidth()))
  layoutResults(panel)
end

-- Shopping lists -------------------------------------------------------------------------------------------------

local function tone(name)
  local W = E.Window
  return (W and W.COLORS and W.COLORS[name]) or FALLBACK_COLORS[name]
end

local function shopButton(parent, label, w, onClick)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(w, 20)
  b:SetText(label)
  b:SetScript("OnClick", function()
    local shop = T.panel and T.panel.shop
    if shop and onClick ~= shop.deleteClick then shop.confirmDelete = false end
    onClick()
    T.RefreshShop()
  end)
  return b
end

local function shopBox(parent, w, x, y)
  local b = CreateFrame("EditBox", nil, parent, "InputBoxTemplate")
  b:SetSize(w, 20)
  b:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
  if b.SetAutoFocus then b:SetAutoFocus(false) end
  b:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  return b
end

local function say(text) E.Shopping.message = text end

local function nativeBuy(house)
  local mode = AuctionHouseFrameDisplayMode and AuctionHouseFrameDisplayMode.Buy
  local filter = Enum and Enum.AuctionHouseFilter and Enum.AuctionHouseFilter.ExactMatch
  if house and mode and filter and type(house.SetDisplayMode) == "function" and type(house.SetSearchText) == "function"
      and type(house.SendBrowseQuery) == "function" and type(house.GetCategoriesList) == "function"
      and C_AuctionHouse and type(C_AuctionHouse.IsThrottledMessageSystemReady) == "function" then
    return mode, filter
  end
end

local function openInBuy(item)
  local S, house = E.Shopping, T.house
  if item.plan then
    local plan, current = S.PlanView(true), nil
    if not plan or not plan.searchable then return say(plan and plan.searchWhy or "Recipe plans are not available.") end
    for _, row in ipairs(plan.rows) do
      if row.id == item.itemId and row.need > 0 and not row.omitted then current = row; break end
    end
    if not current then return say("That item is no longer needed by this plan.") end
    item = { itemId = current.id, name = current.item, want = current.need, plan = true, counted = plan.coverage.counted }
  end
  local mode, filter = nativeBuy(house)
  if not mode then return (S.Search(item.itemId, item.name)) end
  if not E.auctionHouseOpen then return say("Open the auction house first.") end
  local ready, canSend = pcall(C_AuctionHouse.IsThrottledMessageSystemReady)
  if E:Scanning() or (S.Waiting and S.Waiting() or S.Pending()) or not ready or E.Readable(canSend) ~= true then
    return say("The auction house is busy. Try again when it finishes.")
  end
  local name = S.ItemName(item.itemId, item.name)
  if not name then return say("The client has not loaded that item's name yet. Try again in a moment.") end
  local ok, started = pcall(function()
    house:GetCategoriesList():SetSelectedCategory(nil)
    house:SetDisplayMode(mode)
    if not house:SetSearchText(name) then return false end
    house:SendBrowseQuery(name, 0, 0, { filter })
    return true
  end)
  if not ok or not started then return say("Could not open the Buy search. Try again in a moment.") end
  T.Hide()
  local cap = item.max and ("Max " .. S.Money(item.max) .. " each") or "no price cap"
  local market = S.Market(item.itemId)
  local estimate = market and ("  ·  Market " .. S.Money(market.market) .. " (" .. S.Age(market.day) .. ")") or ""
  local want = item.plan and ("Need " .. item.want .. "  ·  recipe plan, " .. (item.counted and "bags counted" or "bags not counted"))
    or ("Want " .. item.want)
  T.buyContext:SetText(want .. "  ·  " .. cap .. "  ·  " .. S.Shown(name) .. estimate)
  T.buyContext.plan = item.plan or nil
  T.buyContext:Show()
  return true
end

-- Adds what the three boxes say to the active list, or updates the item when it is already there.
local function addFromBoxes(shop)
  local S = E.Shopping
  local id = E.ItemIdFrom(shop.itemBox:GetText() or "")
  if not id then return say("Type an item's name or id, or shift-click an item into the Item box.") end
  local wantText = (shop.wantBox:GetText() or ""):gsub("%s", "")
  local want = wantText == "" and 1 or tonumber(wantText)
  if not want or want < 1 or want ~= math.floor(want) then return say("Want is a whole number of at least 1.") end
  local max, blank = S.ParseMoney(shop.maxBox:GetText())
  if not max and not blank then return say("Max each reads like 1g 50s, 75s or 2 (gold); leave it blank for no limit.") end
  local item, why = S.Set(id, want, max, S.ItemName(id))
  if not item then return say(why) end
  shop.itemBox:SetText(""); shop.wantBox:SetText(""); shop.maxBox:SetText("")
  say("Saved " .. S.Shown(S.ItemName(id, item.name) or ("item " .. id)) .. ": want " .. item.want
    .. (item.max and (", max " .. E.Coins(item.max) .. " each.") or ", no max."))
end

-- One list row: the item (a click puts it in the boxes to change), its numbers, Search and remove.
local function drawShopRow(line, item)
  local S = E.Shopping
  line.item = item
  line.scanQuote = false
  line.name:SetText(S.Shown(S.ItemName(item.itemId, item.name) or ("Item " .. item.itemId)))
  line.name:SetTextColor(unpack(tone("text")))
  line.want:SetText(tostring(item.want))
  line.max:SetText(item.max and S.Money(item.max) or "no limit")
  line.max:SetTextColor(unpack(tone(item.max and "text" or "muted")))
  local market = S.Market(item.itemId)
  local stale
  if market then
    local age
    age, stale = S.Age(market.day)
    line.market:SetText(S.Money(market.market) .. " · " .. age)
    line.market:SetTextColor(unpack(stale and WARN or tone("text")))
  else
    line.market:SetText("no price")
    line.market:SetTextColor(unpack(tone("muted")))
  end
  local f = S.Found(item.itemId)
  if f and f.min then
    line.found:SetText(S.Money(f.min) .. " ×" .. f.quantity)
    line.found:SetTextColor(unpack(tone((not item.max or f.min <= item.max) and "accent" or "text")))
  else
    line.found:SetText(f and "none" or "-")
    line.found:SetTextColor(unpack(tone("muted")))
  end
  -- Compare the current house's market quote. A previous browse result may have come from a different house.
  local price = not stale and market and market.market
  if not price then
    line.decision:SetText(stale and "Stale quote" or "No quote")
    line.decision:SetTextColor(unpack(stale and WARN or tone("muted")))
  elseif not item.max then
    line.decision:SetText("No cap")
    line.decision:SetTextColor(unpack(tone("muted")))
  else
    line.decision:SetText(price < item.max and "Below cap" or (price == item.max and "At cap" or "Over cap"))
    line.decision:SetTextColor(unpack(price <= item.max and tone("accent") or WARN))
  end
end

-- One recipe-plan row: what to buy now, what the plan needs without bags, the market value, what a search found and
-- how many are in this character's bags. Plan rows are changed from the profession window, so they have no remove.
local function drawPlanRow(line, row, plan, realm, house, now, opensBuy)
  local S = E.Shopping
  line.item = { itemId = row.id, name = row.item, want = row.need, plan = true, counted = plan.coverage.counted }
  line.name:SetText(S.Shown(S.ItemName(row.id, row.item) or row.item))
  line.name:SetTextColor(unpack(tone("text")))
  line.want:SetText(tostring(row.need))
  line.max:SetText(tostring(row.full))
  line.max:SetTextColor(unpack(tone("muted")))
  local market = S.Market(row.id)
  if market then
    local age, stale = S.Age(market.day)
    line.market:SetText(S.Money(market.market) .. " · " .. age)
    line.market:SetTextColor(unpack(stale and WARN or tone("text")))
  else
    line.market:SetText("no price")
    line.market:SetTextColor(unpack(tone("muted")))
  end
  local q = plan.own and plan.coverage.counted and row.need > 0 and E.CraftingHistory
    and E.CraftingHistory.Quote(realm, house, row.id, row.need, now)
  line.scanQuote = q and q.at <= now and q or false
  if line.scanQuote then
    line.found:SetText(q.bought .. "/" .. row.need .. (q.cost and (" · " .. S.Money(q.cost)) or ""))
    line.found:SetTextColor(unpack(tone(q.covered and "text" or "muted")))
  else
    local f = not opensBuy and S.Found(row.id)
    line.found:SetText(f and f.min and (S.Money(f.min) .. " ×" .. f.quantity) or (f and "none" or "-"))
    line.found:SetTextColor(unpack(tone(f and f.min and "accent" or "muted")))
  end
  line.decision:SetText(row.omitted and "not listed" or (row.have and tostring(row.have) or "-"))
  line.decision:SetTextColor(unpack(row.omitted and WARN or tone("muted")))
end

-- What the plan's needs count and leave out, in one line under the controls.
local function coverageLine(plan)
  local said
  if not plan.own then
    said = "Another character's plan: its full needs. This character's bags are not counted and search is off."
  elseif plan.coverage.counted then
    said = "Bags counted now; bank, mail and other characters are not counted."
  else
    said = "Bags could not be read (" .. tostring(plan.coverage.reason) .. "): full needs shown."
  end
  local gaps = {}
  if #plan.omitted > 0 then gaps[#gaps + 1] = #plan.omitted .. " over the 50-item limit not listed for search" end
  if #plan.unresolved > 0 then gaps[#gaps + 1] = #plan.unresolved .. " recipe(s) with reagents not all known" end
  if #plan.unpriced > 0 then gaps[#gaps + 1] = #plan.unpriced .. " unpriced" end
  for _, l in ipairs(plan.limits) do
    if l.kind == "cooldown" then
      gaps[#gaps + 1] = "a cooldown allows " .. l.capacity .. " now" .. (l.detail and (" (" .. l.detail .. ")") or "")
    end
  end
  if plan.rejected then gaps[#gaps + 1] = "cannot be worked out (" .. tostring(plan.rejected) .. ")" end
  if #gaps > 0 then said = said .. " Partial: " .. table.concat(gaps, ", ") .. "." end
  -- A make step that relies on build-scoped cooldown data says so, as on the Crafting costs page.
  if plan.basis then said = said .. " Assumes: " .. plan.basis:sub(1, 1):lower() .. plan.basis:sub(2) .. "." end
  -- A route priced by another addon says so; the Market column is still Everloot's price file.
  local CS = E.CraftingSources
  local short = CS and CS.Short(plan.priceSource)
  if short then said = said .. " Route prices: " .. short .. "; the Market column is Everloot's price file." end
  return said
end

local function planName(plan)
  if plan.name then return plan.name end
  if plan.own and UnitName then
    local ok, name = pcall(UnitName, "player")
    name = ok and E.Readable(name) or nil
    if type(name) == "string" and name ~= "" then return name end
  end
  return "Another character"
end

-- The page's controls for one source: the manual list's boxes and list buttons, or the plan's Route and Search needed.
local function showSource(shop, plan)
  for _, part in ipairs({ shop.nameBox, shop.newButton, shop.renameButton, shop.deleteButton, shop.itemBox,
    shop.wantBox, shop.maxBox, shop.addButton }) do
    if plan then part:Hide() else part:Show() end
  end
  for _, part in ipairs({ shop.routeButton, shop.needButton }) do
    if plan then part:Show() else part:Hide() end
  end
  local heads = plan and PLAN_HEADS or MANUAL_HEADS
  for key, text in pairs(heads) do shop.head[key]:SetText(text) end
  shop.sourceButton:SetText(plan and SOURCE_PLAN or SOURCE_MANUAL)
end

local function refreshPlan(shop, opensBuy)
  local S = E.Shopping
  local plan = S.PlanView()
  showSource(shop, true)
  local leveling = S.source == "leveling"
  shop.prevOwner:SetShown(not leveling)
  shop.nextOwner:SetShown(not leveling)
  if leveling then
    shop.sourceButton:SetText("Source: leveling")
    shop.routeButton:Hide()
  end
  if not plan then
    shop.listName:SetText(leveling and "Leveling materials" or "Recipe plans")
    shop.help:SetText(leveling and "Create a route in Everloot Professions." or "Recipe plans are not available in this load.")
    for _, line in ipairs(shop.rows) do line.item = nil; line:Hide() end
    shop.empty:SetText(PLAN_EMPTY); shop.empty:Show(); shop.up:Hide(); shop.down:Hide()
    return
  end
  shop.listName:SetText(planName(plan) .. "  |cffc9c3b0" .. (plan.own and "this character" or "view only") .. "|r")
  shop.head.found:SetText(opensBuy and "Scan cost" or "Scan / search")
  shop.head.found:Show()
  shop.help:SetText(coverageLine(plan))
  shop.routeButton:SetText(plan.strategy == "cheapest" and "Route: cheapest" or "Route: buy all")
  local rows = plan.rows
  local realm, house, now = E.CurrentRealm(), E:MarketHouse(), time()
  shop.offset = math.min(shop.offset, math.floor(math.max(#rows - 1, 0) / SHOP_ROWS) * SHOP_ROWS)
  for i, line in ipairs(shop.rows) do
    local row = rows[shop.offset + i]
    if row then
      drawPlanRow(line, row, plan, realm, house, now, opensBuy)
      line.found:Show()
      line.search:SetText(opensBuy and "Open in Buy" or "Search")
      line.search:SetWidth(opensBuy and 88 or 60)
      if plan.searchable and not row.omitted then line.search:Show() else line.search:Hide() end
      line.remove:Hide()
      line:Show()
    else line.item = nil; line:Hide() end
  end
  shop.empty:SetText(leveling and "No Auction House materials needed." or (#plan.entries == 0 and PLAN_EMPTY or PLAN_UNKNOWN))
  if #rows == 0 then shop.empty:Show() else shop.empty:Hide() end
  if shop.offset > 0 then shop.up:Show() else shop.up:Hide() end
  if shop.offset + SHOP_ROWS < #rows then shop.down:Show() else shop.down:Hide() end
end

--- Draws the shopping page from the saved lists: the active list's name, the file's age, a page of items, the last
--- thing a search or a button said, and the caps.
function T.RefreshShop()
  local shop = T.panel and T.panel.shop
  local S = E.Shopping
  if not (shop and S) then return end
  local db = S.DB()
  local list, index = S.Active()
  shop.listName:SetText(list and (list.name .. "  |cffc9c3b0" .. index .. " of " .. #db.lists .. "|r") or "No list yet")
  local fileLine, warn = S.FileLine()
  shop.file:SetText(fileLine)
  shop.file:SetTextColor(unpack(warn and WARN or tone("muted")))
  local opensBuy = nativeBuy(T.house) ~= nil
  shop.head.found:SetShown(not opensBuy)
  shop.message:SetText(S.message or "")
  if S.source ~= "manual" then return refreshPlan(shop, opensBuy) end
  showSource(shop, false)
  shop.prevOwner:Show(); shop.nextOwner:Show()
  shop.help:SetText(SHOP_HELP)
  shop.empty:SetText(SHOP_EMPTY)
  local items = list and list.items or {}
  shop.offset = math.min(shop.offset, math.floor(math.max(#items - 1, 0) / SHOP_ROWS) * SHOP_ROWS)
  for i, line in ipairs(shop.rows) do
    local item = items[shop.offset + i]
    if item then
      drawShopRow(line, item)
      if opensBuy then line.found:Hide() else line.found:Show() end
      line.search:SetText(opensBuy and "Open in Buy" or "Search")
      line.search:SetWidth(opensBuy and 88 or 60)
      line.search:Show(); line.remove:Show()
      line:Show()
    else line.item = nil; line:Hide() end
  end
  if #items == 0 then shop.empty:Show() else shop.empty:Hide() end
  if shop.offset > 0 then shop.up:Show() else shop.up:Hide() end
  if shop.offset + SHOP_ROWS < #items then shop.down:Show() else shop.down:Hide() end
  shop.message:SetText(S.message or "")
  shop.deleteButton:SetText(shop.confirmDelete and "Confirm" or "Delete")
end

-- The shopping page: list controls, the add boxes, a line on the price file, the column heads, the rows, then the
-- last message and the caps above the panel's footer. It covers the scan controls and the lookup while shown.
local function buildShop(panel)
  local S = E.Shopping
  local shop = { offset = 0, rows = {} }
  local page = CreateFrame("Frame", nil, panel)
  page:SetPoint("TOPLEFT", panel, "TOPLEFT", 16, -46)
  page:SetPoint("BOTTOMRIGHT", panel, "BOTTOMRIGHT", -16, 30)
  page:Hide()
  shop.page = page

  local prev = shopButton(page, "<", 24, function()
    if S.source == "plan" then S.CycleOwner(-1); shop.offset = 0 else S.Select(select(2, S.Active()) - 1) end
  end)
  prev:SetPoint("TOPLEFT", page, "TOPLEFT", 0, 0)
  shop.listName = words(page, "GameFontNormal")
  shop.listName:SetPoint("TOPLEFT", page, "TOPLEFT", 30, -4)
  shop.listName:SetWidth(176)
  if shop.listName.SetWordWrap then shop.listName:SetWordWrap(false) end
  local nextButton = shopButton(page, ">", 24, function()
    if S.source == "plan" then S.CycleOwner(1); shop.offset = 0 else S.Select(select(2, S.Active()) + 1) end
  end)
  nextButton:SetPoint("TOPLEFT", page, "TOPLEFT", 210, 0)
  shop.prevOwner, shop.nextOwner = prev, nextButton
  -- The source: the manual lists or the character recipe plans; each is searched on its own, never merged.
  shop.sourceButton = shopButton(page, SOURCE_MANUAL, 120, function()
    if S.source == "manual" then S.SetSource("plan")
    elseif S.source == "plan" and E.ProfessionLevelingView and E.ProfessionLevelingView.Current() then S.SetSource("leveling")
    else S.SetSource("manual") end
    shop.offset = 0
  end)
  shop.sourceButton:SetPoint("TOPLEFT", page, "TOPLEFT", 620, 0)
  -- Plans only: the saved route for this character's plans, and a search of the next item still needed.
  shop.routeButton = shopButton(page, "Route: buy all", 130, function()
    local CP, plan = E.CraftingPlan, S.PlanView()
    if not (CP and plan) then return end
    if not plan.own then return say("Only " .. planName(plan) .. " can change this plan's route.") end
    CP.SetStrategy(plan.owner, plan.strategy == "cheapest" and "buy" or "cheapest")
  end)
  shop.routeButton:SetPoint("TOPLEFT", page, "TOPLEFT", 252, 0)
  shop.needButton = shopButton(page, "Search needed", 120, function()
    local plan = S.PlanView(true)
    local row, why = S.NextNeeded(plan)
    if not row then return say(why) end
    if openInBuy({ itemId = row.id, name = row.item, want = row.need, plan = true,
        counted = plan and plan.coverage.counted }) then
      S.Searched(row.id)
    end
  end)
  shop.needButton:SetPoint("TOPLEFT", page, "TOPLEFT", 390, 0)
  shop.routeButton:Hide(); shop.needButton:Hide()
  shop.nameBox = shopBox(page, 130, 252, 0)
  if shop.nameBox.SetMaxLetters then shop.nameBox:SetMaxLetters(S.MAX_NAME) end
  shop.newButton = shopButton(page, "New list", 76, function()
    local list, why = S.Create(shop.nameBox:GetText())
    if list then shop.nameBox:SetText(""); shop.offset = 0; say("Made " .. list.name .. ".") else say(why) end
  end)
  shop.newButton:SetPoint("TOPLEFT", page, "TOPLEFT", 390, 0)
  shop.renameButton = shopButton(page, "Rename", 70, function()
    local ok, why = S.Rename(shop.nameBox:GetText())
    if ok then shop.nameBox:SetText(""); say("Renamed.") else say(why) end
  end)
  shop.renameButton:SetPoint("TOPLEFT", page, "TOPLEFT", 470, 0)
  -- Deleting takes two presses: the first asks, the second deletes. Any other button cancels it.
  shop.deleteClick = function()
    local list = S.Active()
    if not list then return say("No list to delete.") end
    if not shop.confirmDelete then
      shop.confirmDelete = true
      return say("Press Confirm to delete " .. list.name .. " and its " .. #list.items .. " items.")
    end
    shop.confirmDelete, shop.offset = false, 0
    local _, said = S.Delete()
    say(said)
  end
  shop.deleteButton = shopButton(page, "Delete", 70, shop.deleteClick)
  shop.deleteButton:SetPoint("TOPLEFT", page, "TOPLEFT", 544, 0)

  shop.itemBox = shopBox(page, 214, 6, -30)
  shop.itemBox:SetScript("OnEnterPressed", function(self) self:ClearFocus(); addFromBoxes(shop); T.RefreshShop() end)
  shop.wantBox = shopBox(page, 40, 230, -30)
  shop.maxBox = shopBox(page, 90, 276, -30)
  shop.addButton = shopButton(page, "Add or update", 120, function() addFromBoxes(shop) end)
  shop.addButton:SetPoint("TOPLEFT", page, "TOPLEFT", 374, -30)
  shop.help = words(page, "GameFontDisable")
  shop.help:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -56)
  shop.help:SetText(SHOP_HELP)
  shop.file = words(page, "GameFontDisable")
  shop.file:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -70)

  shop.head = {}
  local heads = { name = "Item", want = "Want", max = "Max each", market = "Market · age",
    found = "Lowest found", decision = "Market vs cap" }
  for _, col in ipairs(SHOP_COLUMNS) do
    local s = words(page, "GameFontDisable")
    s:SetPoint("TOPLEFT", page, "TOPLEFT", col[2], -90)
    s:SetWidth(col[3])
    if col[1] ~= "name" then s:SetJustifyH("RIGHT") end
    s:SetText(heads[col[1]])
    shop.head[col[1]] = s
  end
  for i = 1, SHOP_ROWS do
    local line = CreateFrame("Button", nil, page)
    line:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -106 - (i - 1) * SHOP_ROW_H)
    line:SetSize(686, SHOP_ROW_H)
    for _, col in ipairs(SHOP_COLUMNS) do
      local s = words(line, "GameFontHighlight", 12, "text", col[1] ~= "name")
      s:SetPoint("LEFT", line, "LEFT", col[2], 0)
      s:SetWidth(col[3])
      if s.SetWordWrap then s:SetWordWrap(false) end
      if col[1] ~= "name" then s:SetJustifyH("RIGHT") end
      line[col[1]] = s
    end
    -- A click on the row puts the item in the boxes, to change its numbers with Add or update.
    line:SetScript("OnClick", function()
      local item = line.item
      if not item or item.plan then return end
      shop.itemBox:SetText(S.ItemName(item.itemId, item.name) or tostring(item.itemId))
      shop.wantBox:SetText(tostring(item.want))
      shop.maxBox:SetText(item.max and E.Coins(item.max) or "")
    end)
    line:SetScript("OnEnter", function(self)
      local q, item = self.scanQuote, self.item
      if not (q and item and GameTooltip) then return end
      local minutes = math.max(0, math.floor((time() - q.at) / 60))
      local age = minutes < 1 and "just now" or minutes < 60 and (minutes .. " min ago") or (math.floor(minutes / 60) .. " h ago")
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:AddLine("Last full scan · " .. age)
      GameTooltip:AddLine(q.bought .. " of " .. item.want .. " needed priced" .. (q.cost and (" at " .. S.Money(q.cost)) or ""))
      if q.shortfall and q.shortfall > 0 then GameTooltip:AddLine(q.shortfall .. " short in this scan") end
      if q.beyond then GameTooltip:AddLine(q.beyond .. " beyond the stored price levels · quantity unknown") end
      GameTooltip:Show()
    end)
    line:SetScript("OnLeave", function(self)
      if GameTooltip and GameTooltip:IsOwned(self) then GameTooltip:Hide() end
    end)
    -- The row's buttons are its children, so they hide with it.
    line.search = shopButton(line, "Search", 88, function()
      local item = line.item
      if item and openInBuy(item) and item.plan then S.Searched(item.itemId) end
    end)
    line.search:SetPoint("RIGHT", line, "LEFT", 660, 0)
    line.remove = shopButton(line, "x", 22, function()
      if line.item and not line.item.plan and S.Remove(line.item.itemId) then say("Removed " .. S.Shown(S.ItemName(line.item.itemId, line.item.name) or "the item") .. ".") end
    end)
    line.remove:SetPoint("LEFT", line, "LEFT", 664, 0)
    shop.rows[i] = line
  end
  shop.empty = words(page, "GameFontHighlight")
  shop.empty:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -108)
  shop.empty:SetWidth(560)
  shop.caps = words(page, "GameFontDisable")
  shop.caps:SetPoint("BOTTOMLEFT", page, "BOTTOMLEFT", 0, 0)
  shop.caps:SetText(S.CAPS .. " Nothing is uploaded, bought or posted for you.")
  shop.message = words(page, "GameFontHighlight")
  shop.message:SetPoint("BOTTOMLEFT", page, "BOTTOMLEFT", 0, 16)
  shop.message:SetWidth(560)
  shop.up = shopButton(page, "Up", 48, function() shop.offset = math.max(0, shop.offset - SHOP_ROWS) end)
  shop.up:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", -54, 12)
  shop.down = shopButton(page, "Down", 48, function() shop.offset = shop.offset + SHOP_ROWS end)
  shop.down:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", 0, 12)
  shop.empty:SetText(SHOP_EMPTY)
  panel.shop = shop
  S.OnChange = T.RefreshShop
  -- A plan or source change clears a plan's Buy context: its need may no longer be right.
  S.OnInvalidate = function()
    if T.buyContext and T.buyContext.plan then T.buyContext.plan = nil; T.buyContext:Hide() end
    if T.panel and T.panel.mode == "shop" then T.RefreshShop() end
  end
end

--- Shows the price lookup ("lookup") or the shopping lists ("shop"); each hides what the other shows.
function T.SetMode(mode)
  local panel = T.panel
  if not (panel and panel.shop) then return end
  local shopping = mode == "shop"
  panel.mode = shopping and "shop" or "lookup"
  for _, part in ipairs({ panel.scanButton, panel.shareButton, panel.status, panel.footer, panel.lookupLabel, panel.lookup, panel.searchButton, panel.results }) do
    if shopping then part:Hide() else part:Show() end
  end
  if shopping then
    panel.shop.page:Show()
    T.RefreshShop()
  else
    panel.shop.confirmDelete = false
    panel.shop.page:Hide()
    T.Refresh()
  end
  if shopping then
    panel.modeButton:Disable()
    panel.lookupModeButton:Enable()
  else
    panel.lookupModeButton:Disable()
    panel.modeButton:Enable()
  end
end

--- Looks up what the player typed and shows it in the panel.
function T.ShowResult(text)
  if T.panel then render(T.panel, T.Result(text)) end
end

function T.Refresh()
  if T.panel and T.panel.status then
    local lines = T.StatusLines()
    T.panel.status:SetText(lines[1])
    T.panel.footer:SetText(lines[2] or "Prices from scans appear in your tooltips.")
    local own = E:OwnScan(E.CurrentRealm(), nil, true)
    T.panel.shareButton:SetEnabled(own ~= nil and own.at >= sessionStart)
    local label, enabled = E:ScanAction()
    T.panel.scanButton:SetText(label)
    T.panel.scanButton:SetEnabled(enabled)
    -- The bar at the top shows while a scan runs, on either page, and goes when the scan reports.
    local doing, fraction = E:ScanProgress()
    if doing then
      T.panel.progress.text:SetText(doing)
      T.panel.progress:SetValue(fraction)
      T.panel.progress:Show()
    else
      T.panel.progress:Hide()
    end
  end
  -- A search the house never answered is let go after a while; the shopping page redraws its ages and results.
  if E.Shopping then E.Shopping.Tick() end
  if T.panel and T.panel.mode == "shop" then T.RefreshShop() end
end

function T.Show()
  if not T.panel then return end
  if T.buyContext then T.buyContext:Hide() end
  -- Blizzard disables the selected tab. Let a click on it dismiss our overlay without
  -- changing its selected display mode or enabling a tab disabled for another reason.
  local tabs = T.house and T.house.Tabs
  local native = type(tabs) == "table" and tabs[T.house.selectedTab]
  if native and not native.isDisabled and native:IsEnabled() == false then
    T.returnTab = native
    native:Enable()
  end
  if native and not native.isDisabled and PanelTemplates_DeselectTab then pcall(PanelTemplates_DeselectTab, native) end
  if T.tab and PanelTemplates_SelectTab then pcall(PanelTemplates_SelectTab, T.tab); T.tab:Enable() end
  -- The house's border (NineSlice, at the house's own level) and portrait (PortraitContainer, 400) reach into the
  -- panel's top left corner: under the panel, the ring is cut flat and the portrait's lower half is gone. Both are
  -- lifted one above the panel while it shows and put back when it hides; the house's dialogs stay above all of it.
  T.lifted = T.lifted or {}
  local function lift(frame)
    if type(frame) ~= "table" or not (frame.GetFrameLevel and frame.SetFrameLevel) then return end
    if T.lifted[frame] == nil then T.lifted[frame] = tonumber(frame:GetFrameLevel()) or 0 end
    frame:SetFrameLevel((tonumber(T.panel:GetFrameLevel()) or PANEL_LEVEL) + 1)
  end
  lift(T.house and T.house.NineSlice)
  lift(T.house and T.house.PortraitContainer)
  T.panel:Show()
  layout(T.panel)
  T.Refresh()
end

function T.OpenLevelingShopping()
  if not E.auctionHouseOpen or not T.panel then return end
  T.SetMode("shop")
  T.Show()
end

function T.Hide()
  local shown = T.panel and T.panel:IsShown()
  if T.panel then T.panel:Hide() end
  if T.buyContext then T.buyContext:Hide() end
  for frame, level in pairs(T.lifted or {}) do frame:SetFrameLevel(level) end
  T.lifted = nil
  if shown and PanelTemplates_DeselectTab then pcall(PanelTemplates_DeselectTab, T.tab) end
  local tabs = T.house and T.house.Tabs
  local selected = type(tabs) == "table" and tabs[T.house.selectedTab]
  if shown and selected and not selected.isDisabled and PanelTemplates_SelectTab then pcall(PanelTemplates_SelectTab, selected) end
  local native = T.returnTab
  T.returnTab = nil
  if native and T.house.Tabs[T.house.selectedTab] == native and not native.isDisabled then native:Disable() end
end

local function buildPanel(house)
  local panel = CreateFrame("Frame", "EverlootAuctionPanel", house, "BackdropTemplate")
  -- If a later control is unavailable, a partial panel must not cover the native house.
  panel:Hide()
  panel:SetPoint("TOPLEFT", house, "TOPLEFT", 8, -32)
  panel:SetPoint("BOTTOMRIGHT", house, "BOTTOMRIGHT", -8, 28)
  local level = tonumber(house.GetFrameLevel and house:GetFrameLevel()) or 0
  panel:SetFrameLevel(math.max(level + 20, PANEL_LEVEL))
  if panel.EnableMouse then panel:EnableMouse(true) end
  if panel.SetBackdrop then
    -- The dialog texture has transparent pixels: it cannot hide Blizzard's categories,
    -- search and results underneath this page. Use a solid surface below the house title.
    panel:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true, tileSize = 16, edgeSize = 12, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
    panel:SetBackdropColor(0.08, 0.075, 0.065, 1)
  end
  panel.title = words(panel, "GameFontNormalLarge")
  panel.title:SetPoint("TOPLEFT", panel, "TOPLEFT", TITLE_X, -14)
  panel.title:SetText("Everloot")
  local help = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
  help:SetSize(22, 22)
  help:SetPoint("LEFT", panel.title, "RIGHT", 8, 0)
  help:SetText("?")
  help:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetText("Auction prices")
    GameTooltip:AddLine("Scan this house's prices and quantities, never sellers. Keep the house open until scanning finishes.", 1, 1, 1, true)
    GameTooltip:AddLine("Save scan reloads the UI to write the file. Scans with a known market can be uploaded.", 1, 1, 1, true)
    GameTooltip:AddLine("Full price history: " .. T.SITE, 1, 1, 1, true)
    GameTooltip:Show()
  end)
  help:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
  panel.helpButton = help

  local scanButton = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
  scanButton:SetSize(160, 24)
  scanButton:SetPoint("TOPLEFT", panel, "TOPLEFT", 16, -46)
  scanButton:SetText("Scan prices")
  scanButton:SetScript("OnClick", function() E:StartScan(); T.Refresh() end)
  panel.scanButton = scanButton

  local shareButton = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
  shareButton:SetSize(160, 24)
  shareButton:SetPoint("BOTTOMRIGHT", panel, "BOTTOMRIGHT", -16, 10)
  shareButton:SetText("Save scan")
  shareButton:SetScript("OnClick", function() if ReloadUI then ReloadUI() end end)
  panel.shareButton = shareButton

  local status = words(panel, "GameFontHighlight")
  status:SetPoint("LEFT", scanButton, "RIGHT", 12, 0)
  status:SetWidth(COLUMN)
  panel.status = status

  local label = words(panel, "GameFontNormal")
  label:SetPoint("TOPLEFT", panel, "TOPLEFT", 16, -90)
  label:SetText("Look up a price")
  panel.lookupLabel = label
  local box = CreateFrame("EditBox", "EverlootAuctionLookup", panel, "InputBoxTemplate")
  box:SetSize(260, 20)
  box:SetPoint("TOPLEFT", label, "BOTTOMLEFT", 6, -6)
  if box.SetAutoFocus then box:SetAutoFocus(false) end
  box:SetScript("OnEnterPressed", function(self)
    T.ShowResult(self:GetText())
    self:ClearFocus()
  end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  panel.lookup = box
  local search = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
  search:SetSize(80, 22)
  search:SetPoint("LEFT", box, "RIGHT", 8, 0)
  search:SetText("Search")
  search:SetScript("OnClick", function() T.ShowResult(box:GetText()); box:ClearFocus() end)
  panel.searchButton = search

  local footer = words(panel, "GameFontDisable")
  footer:SetPoint("BOTTOMLEFT", panel, "BOTTOMLEFT", 16, 12)
  footer:SetWidth(COLUMN)
  footer:SetText("Full history and other realms: " .. T.SITE)
  panel.footer = footer

  -- The result scrolls between the box and the footer, so a long one never runs over the footer. A client
  -- without the scroll frame template gets a plain scroll frame, still moved by the mouse wheel.
  local made, scroll = pcall(CreateFrame, "ScrollFrame", nil, panel, "UIPanelScrollFrameTemplate")
  if not made or not scroll then scroll = CreateFrame("ScrollFrame", nil, panel) end
  scroll.scrollBarHideable = true
  scroll:SetPoint("TOPLEFT", box, "BOTTOMLEFT", -6, -10)
  scroll:SetPoint("BOTTOMLEFT", footer, "TOPLEFT", 0, 8)
  scroll:SetWidth(COLUMN)
  local content = CreateFrame("Frame", nil, scroll)
  content:SetSize(COLUMN, 1)
  scroll:SetScrollChild(content)
  scroll:EnableMouseWheel(true)
  scroll:SetScript("OnMouseWheel", function(self, delta)
    local limit = math.max(0, (tonumber(content:GetHeight()) or 0) - (tonumber(self:GetHeight()) or 0))
    self:SetVerticalScroll(math.max(0, math.min(limit, (tonumber(self:GetVerticalScroll()) or 0) - delta * 30)))
  end)
  panel.results, panel.content, panel.rows, panel.used = scroll, content, {}, 0
  panel.column = false -- no width until the panel is shown or sized
  -- The item's name and the realm come from the client in its own language, so the game's font object draws them:
  -- it holds every alphabet the client shows, where a font file named here may not.
  panel.item = content:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  panel.item:SetJustifyH("LEFT")
  panel.unit = words(content, "GameFontDisable")
  panel.unit:SetJustifyH("RIGHT")
  panel.unit:SetText("per unit")
  panel.message = words(content, "GameFontHighlight")
  render(panel, { message = HINT })
  -- Both modes keep their names and positions while a scan or lookup is running.
  if E.Shopping then
    buildShop(panel)
    panel.mode = "lookup"
    panel.modeButton = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
    panel.modeButton:SetSize(MODE_WIDTH, 22)
    panel.modeButton:SetPoint("TOPRIGHT", panel, "TOPRIGHT", -16, -12)
    panel.modeButton:SetText("Shopping list")
    panel.modeButton:SetScript("OnClick", function() T.SetMode("shop") end)
    panel.lookupModeButton = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
    panel.lookupModeButton:SetSize(MODE_WIDTH, 22)
    panel.lookupModeButton:SetPoint("RIGHT", panel.modeButton, "LEFT", -4, 0)
    panel.lookupModeButton:SetText("Price lookup")
    panel.lookupModeButton:SetScript("OnClick", function() T.SetMode("lookup") end)
    panel.lookupModeButton:Disable()
  end
  -- While a scan runs, a bar across the top of the page, from the help button to the page button, says what the
  -- scan is doing and how far it is. The top is the same on both pages, so it shows on either; layout sets its width.
  local progress = CreateFrame("StatusBar", nil, panel)
  progress:SetPoint("TOPLEFT", help, "TOPRIGHT", 16, 0)
  progress:SetPoint("BOTTOMLEFT", help, "BOTTOMRIGHT", 16, 0)
  progress:SetWidth(COLUMN)
  progress:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
  progress:SetStatusBarColor(unpack(tone("accent")))
  progress:SetMinMaxValues(0, 1)
  progress:SetValue(0)
  progress.back = progress:CreateTexture(nil, "BACKGROUND")
  progress.back:SetAllPoints()
  progress.back:SetColorTexture(0, 0, 0, 0.5)
  progress.text = words(progress, "GameFontHighlightSmall")
  progress.text:SetPoint("CENTER", progress, "CENTER", 0, 0)
  progress.text:SetJustifyH("CENTER")
  progress:Hide()
  panel.progress = progress
  -- A hook, not a script: the backdrop template keeps its own size handler.
  panel:HookScript("OnSizeChanged", function(self, width) layout(self, width) end)

  -- Once a second; five times a second while a scan runs, so the bar moves with the read.
  local elapsed = 0
  panel:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + (dt or 0)
    if elapsed >= (E:Scanning() and 0.2 or 1) then elapsed = 0; T.Refresh() end
  end)
  panel:Hide()
  return panel
end

--- Shift-clicking an item while the lookup box has focus puts its link there, as in a chat box.
local function hookLinks()
  if T.linksHooked or not hooksecurefunc then return end
  local function insert(link)
    local p = T.panel
    if not p or type(link) ~= "string" then return end
    for _, box in pairs({ p.lookup, E.Shopping and p.shop and p.shop.itemBox or nil }) do
      if box.HasFocus and box:HasFocus() then box:SetText(link) end
    end
  end
  if ChatEdit_InsertLink then hooksecurefunc("ChatEdit_InsertLink", insert) end
  T.linksHooked = true
end

--- Adds the tab and its panel to the auction house window, once. Returns false when it cannot.
function T.Attach(house)
  if T.tab then return true end
  if T.failed or not house then return false end
  local tab
  for _, template in ipairs(TEMPLATES) do
    local ok, frame = pcall(CreateFrame, "Button", "EverlootAuctionTab", house, template)
    if ok and frame then tab = frame; break end
  end
  if not tab then return false end
  -- PanelTabButtonTemplate adds itself to the parent's Tabs array during CreateFrame.
  -- Keep it out of Blizzard's display-mode system, and never use it as its own anchor.
  if type(house.Tabs) == "table" then
    for i = #house.Tabs, 1, -1 do
      if house.Tabs[i] == tab then table.remove(house.Tabs, i) end
    end
  end
  local built, why = pcall(function()
    local tabs = type(house.Tabs) == "table" and house.Tabs or {}
    local last = tabs[#tabs]
    if last then tab:SetPoint("BOTTOMLEFT", last, "BOTTOMRIGHT", TAB_GAP, 0)
    else tab:SetPoint("TOPLEFT", house, "BOTTOMLEFT", 20, 2) end
    local width = tab.GetWidth and tab:GetWidth()
    if type(width) ~= "number" or width < 60 then tab:SetSize(100, 24) end
    local height = last and last:GetHeight()
    if type(height) == "number" and height > 0 then tab:SetHeight(height) end
    tab:SetText("Everloot")
    local function size()
      if PanelTemplates_TabResize then pcall(PanelTemplates_TabResize, tab, TAB_PADDING, nil, TAB_MIN_WIDTH) end
    end
    size()
    -- The template's own OnShow resizes with the house's padding, which is none; size it again after, as theirs are.
    if tab.HookScript then tab:HookScript("OnShow", size) end
    if PanelTemplates_DeselectTab then pcall(PanelTemplates_DeselectTab, tab) end
    T.panel = buildPanel(house)
    T.buyContext = words(house, "GameFontHighlightSmall")
    T.buyContext:SetPoint("TOPRIGHT", house, "TOPRIGHT", -30, -6)
    T.buyContext:SetWidth(490)
    T.buyContext:SetJustifyH("RIGHT")
    T.buyContext:SetWordWrap(false)
    T.buyContext:Hide()
    tab:SetScript("OnClick", function() if T.panel:IsShown() then T.Hide() else T.Show() end end)
    for _, blizzard in ipairs(tabs) do
      if blizzard.HookScript then blizzard:HookScript("OnClick", T.Hide) end
    end
    hookLinks()
  end)
  if not built then
    tab:Hide()
    T.failed, T.failureReason = true, tostring(why)
    if T.panel then T.panel:Hide() end
    return false
  end
  T.tab, T.house = tab, house
  return true
end
