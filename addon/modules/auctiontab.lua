-- Everloot tab at the auction house: the scan action, whether the last scan is in the saved
-- file yet, a Save scan button (a /reload, which writes the file so the Desktop App can send it) and a
-- price lookup, by link, id or name, with the same lines as the tooltip. The tab fits around the visible tabs
-- without joining Blizzard's display-mode system. Clicking another tab dismisses the Everloot panel.
-- Nothing here posts, bids or buys, and a scan starts only from the player's click.
-- The panel uses the game's fonts, gold headings and standard controls.
-- A button at its top right swaps the panel for the Shopping list page (modules/shopping.lua), laid out as
-- Auctionator's: a search row (one term, or the whole list with the term empty), the lists at the left with the
-- chosen list's items under its name, and at the right the results as the searches answer, each item's lowest
-- buyout and how many are listed; a result row opens the item in the house's own Buy search when supported. The
-- profession window's Search auction house button (modules/native_crafting.lua) makes a list named after the recipe
-- (its crafted item first, then the reagents for the count), chooses it and searches it, and the footer then says
-- what the materials cost, what the craft sells for and the profit after the house's cut (S.Recipe). One small
-- button, Planned reagents, shows the character recipe plans instead (what each plan still needs after this
-- character's bags, its full need, and Search next needed, one needed item per press; another character's plan is
-- shown in full and never searched) and the leveling route's materials. The button beside the page's own shows the
-- bag items this house pays less for than a vendor (modules/sellcheck.lua S.BagCandidates); it lists them and
-- sells nothing.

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
-- The shopping page: rows on screen at once and their height. The planned view's table (recipe reagents, leveling
-- materials) spans the page; each of its columns has a left edge and a width.
local SHOP_ROWS, SHOP_ROW_H = 10, 18
local SHOP_COLUMNS = { { "name", 0, 156 }, { "want", 160, 38 }, { "max", 203, 67 },
  { "market", 275, 100 }, { "found", 380, 83 }, { "decision", 468, 112 } }
-- The two panes: the lists at the left, PANE_LEFT wide; the results at the right from PANE_X, PANE_RIGHT wide, with
-- three columns a player reads at a glance: the lowest buyout each, the item, how many are listed. Anything else
-- (how many the player wants, the most they pay, the market value) is on the row's hover or the left pane's line.
local PANE_LEFT, PANE_X, PANE_RIGHT = 290, 302, 450
local RESULT_COLUMNS = { { "price", 0, 96 }, { "name", 102, 270 }, { "available", 378, 72 } }
local ROWS_TOP = 138  -- the first row of each pane; the planned table starts lower, under its own controls
local MODE_WIDTH = 94
-- The page's words: what it is for, how to fill the search row, what an empty pane says and what a result row says
-- while it has no price. A player who has never read the manual reads these cold, so they name no source, plan,
-- cap, quote or route.
local SHOP_TITLE = "Shopping list"
local SHOP_PURPOSE = "Items you want to buy at this house. Add one below, or send a recipe's reagents here from your profession window."
local SHOP_HELP = "Shift-click an item into Search term, or type its name. Search with it empty searches the whole list."
local SHOP_EMPTY = "No items yet. Type one above or add a recipe's reagents from your profession window."
local LISTS_EMPTY = "No lists yet. Add to list makes one, or type a name and press New list."
local PLAN_EMPTY = "No recipes planned. In your profession window, pick a recipe, choose a count and press Add to shopping list."
local PLAN_UNKNOWN = "Nothing to list: the game has not named the reagents of your planned recipes yet."
local PLAN_CHECKING = "Prices are being checked. The list fills in when that is done."
local LEVELING_EMPTY = "Create a route in Everloot Professions first."
local PLANNED_HOVER = "What the recipes you planned in your profession window still need, and your leveling materials."
local RESULT_STATUS = { waiting = "waiting", searching = "searching...", none = "none", failed = "not searched" }
-- The planned view's two choices, each with the sentence its hover says; the chosen one is drawn as the lookup page
-- draws its chosen workspace button. Leveling materials shows only with the leveling view loaded.
local SHOP_VIEWS = {
  { source = "plan", label = "Recipe reagents", width = 124,
    hover = "Everything the recipes you planned in your profession window still need." },
  { source = "leveling", label = "Leveling materials", width = 136,
    hover = "Materials for the leveling route you chose in Everloot Professions." },
}
local PLAN_HEADS = { name = "Reagent", want = "Still need", max = "Full amount", market = "Market", found = "Found here",
  decision = "In bags" }
-- The vendor page: each column's left edge and width, and what it says above the rows.
local VENDOR_COLUMNS = { { "name", 0, 230 }, { "count", 236, 44 }, { "vendor", 286, 110 }, { "auction", 402, 130 }, { "why", 540, 146 } }
local VENDOR_HELP = "Bag items whose market value at this house, after its cut, is no more than a vendor pays, "
  .. "or beats it by no more than the shortest auction's deposit. Greys, soulbound items and items without a current price here are left out."
local VENDOR_EMPTY = "Nothing in your bags is worth more to a vendor than to this house, by this house's current prices."
local VENDOR_CHECKING = "This house's prices are still being checked. The list fills in when that is done."
local FALLBACK_COLORS = { text = { 1, 1, 1, 1 }, muted = { 0.788, 0.765, 0.69, 1 }, accent = { 0.612, 0.941, 0.227, 1 } }
local WARN = { 1, 0.4, 0.4, 1 }  -- the tooltip's warning red (prices.lua)
local SURFACE = { 0.15, 0.135, 0.11, 1 }
local SELECTED = { 0.23, 0.21, 0.13, 1 }
local GOLD = { 0.92, 0.77, 0.42 }

-- Scan readiness lives on the action; the toolbar shows only the last scan, the footer its saved state.
function T.StatusLines()
  local lines = {}
  local sampleFooter = E.auctionSamplePending and "Sample ready to save. Save scan reloads the UI."
  -- After a sample that followed a timeout or throttle: how many items it refreshed and that the rest kept their age.
  local refresh = E.lastAuctionScanRefresh
  local function footer(rest)
    if refresh then return rest and (refresh .. " " .. rest) or refresh end
    return rest
  end
  local own = E:OwnScan(E.CurrentAuctionMarket(), nil, true, true)
  if not own then
    lines[1] = E.lastAuctionScanIssue or (E.MarketChecking() and "Prices are being checked." or "No scan on this realm yet.")
    lines[2] = footer(sampleFooter)
    return lines
  end
  local items = 0
  for _ in pairs(own.items) do items = items + 1 end
  local minutes = math.floor((time() - (own.scanAt or own.at)) / 60)
  local label = own.seenOnly and "Your searches" or own.partial and "Last partial sample"
    or (own.names and "Last local scan" or "Last scan on this realm")
  local since = own.seen and not own.seenOnly and own.seen.since > 0
    and string.format(" %d %s seen since.", own.seen.since, own.seen.since == 1 and "item" or "items") or ""
  lines[1] = E.lastAuctionScanIssue or string.format("%s: %d items, %s.%s", label, items,
    minutes < 1 and "just now" or minutes < 60 and (minutes .. " min ago") or (math.floor(minutes / 60) .. " h ago"), since)
  lines[2] = footer(sampleFooter or own.at < sessionStart and (own.names and "Saved for this character." or "Saved in your file.")
    or "Not saved yet. Save scan reloads the UI.")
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
    if E.MarketChecking() then return { message = E.PriceMissingNote(realm, { status = "verifying" }) } end
    return { message = string.format('No item named "%s" in your scans of this realm, and the game has not loaded one by that name. Type the full name, the item\'s id, or shift-click the item here.', text) }
  end
  local own = E:OwnScan(realm, nil, true, true)
  local lines = { { text = string.format('%d items in your scans match "%s". Type one full name:', #matches, text) } }
  for k = 1, math.min(#matches, MATCHES) do
    local id, name = matches[k][1], matches[k][2]
    local item = own and own.items[id]
    local priced = item and ("  ·  min " .. E.Coins(item[4]) .. "  ·  " .. item[3] .. " listed"
      .. ((own.house or item[6]) and "" or "  ·  house not recorded")) or ""
    lines[#lines + 1] = { text = "  " .. name .. priced, itemId = id }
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
  local realm = E.CurrentAuctionMarket()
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

-- An entry of the house's Tabs array this file can read: another addon may put a plain table or a frame of its own
-- there (Waylaid Auction Helper registers its tab through PanelTabButtonTemplate's parentArray); anything without
-- the frame methods used here is skipped rather than erroring the whole attach.
local function frameLike(f)
  return type(f) == "table" and type(f.IsShown) == "function" and type(f.GetLeft) == "function"
    and type(f.GetRight) == "function" and type(f.GetBottom) == "function" and type(f.GetTop) == "function"
end

-- Where the tab sits, for /everloot status: a player can paste the line instead of describing the window.
local PLACEMENT = { row = "in the row", below = "second row below the window", above = "above the window" }
-- An error without the file and line Lua puts in front of it: what a player can read and paste.
local function reasonOf(err)
  return (tostring(err or "unknown reason"):gsub("^.-:%d+: ", ""))
end
local function note(text)
  if type(E.SetNote) == "function" then E:SetNote("auctionhouse", text) end
end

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

local function workspaceButton(parent, listRow)
  local button = CreateFrame("Button", nil, parent)
  button.fill = button:CreateTexture(nil, "BACKGROUND")
  button.fill:SetAllPoints()
  button.fill:SetColorTexture(unpack(SURFACE))
  local hover = button:CreateTexture(nil, "HIGHLIGHT")
  hover:SetAllPoints()
  hover:SetColorTexture(1, 0.83, 0.48, 0.12)
  local label = words(button, "GameFontHighlightSmall")
  label:SetPoint("LEFT", button, "LEFT", 8, 0)
  label:SetPoint("RIGHT", button, "RIGHT", -8, 0)
  label:SetJustifyH(listRow and "LEFT" or "CENTER")
  label:SetWordWrap(false)
  button:SetFontString(label)
  button.caption = label
  return button
end

--- Lays the result down the column: the item or the message, then each row below the last. A value keeps one
--- line at the column's right edge and its label wraps beside it, never into it; a long result scrolls.
-- Divide each area on its long edge. Square-root weighting keeps quiet categories selectable.
local function placeMarketTiles(tiles, first, last, total, content, x, y, width, depth)
  if first == last then
    local tile = tiles[first]
    local w, h = math.max(1, width - 3), math.max(1, depth - 3)
    tile:ClearAllPoints()
    tile:SetPoint("TOPLEFT", content, "TOPLEFT", x, -y)
    tile:SetSize(w, h)
    tile.caption:SetWidth(math.max(1, w - 12))
    tile.changeText:SetWidth(math.max(1, w - 12))
    tile.caption:SetShown(w >= 33 and h >= 22)
    tile.changeText:SetShown(w >= 42 and h >= 40)
    return
  end
  local middle, weight = first, tiles[first].weight
  while middle + 1 < last and weight + tiles[middle + 1].weight / 2 < total / 2 do
    middle = middle + 1
    weight = weight + tiles[middle].weight
  end
  if width >= depth then
    local split = width * weight / total
    placeMarketTiles(tiles, first, middle, weight, content, x, y, split, depth)
    placeMarketTiles(tiles, middle + 1, last, total - weight, content, x + split, y, width - split, depth)
  else
    local split = depth * weight / total
    placeMarketTiles(tiles, first, middle, weight, content, x, y, width, split)
    placeMarketTiles(tiles, middle + 1, last, total - weight, content, x, y + split, width, depth - split)
  end
end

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
  if panel.marketGuide and panel.marketGuide:IsShown() then
    y = y + 4
    line(panel.marketGuide)
  end
  if panel.marketBack and panel.marketBack:IsShown() then
    panel.marketBack:SetPoint("TOPRIGHT", content, "TOPRIGHT", -PAD - (panel.marketToggle:IsShown() and 94 or 0), -PAD)
  end
  if panel.marketTiles and panel.tileCount > 0 then
    local depth = math.max(180, math.min(345, panel.results:GetHeight() - y - 2 * PAD))
    local total = 0
    for i = 1, panel.tileCount do total = total + panel.marketTiles[i].weight end
    y = y + 8
    placeMarketTiles(panel.marketTiles, 1, panel.tileCount, total, content, PAD, y, inner, depth)
    y = y + depth
  end
  for i = 1, panel.used do
    local row, previous = panel.rows[i], panel.rows[i - 1]
    y = y + (i == 1 and 6 or (row.pair and not previous.pair) and 8 or 3)
    if (row.cellCount or 0) > 0 then
      -- The label takes the left third; the cells share the rest with 2 px between them.
      local labelWidth = math.floor(inner * 0.36)
      row.label:SetWidth(labelWidth)
      row.label:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
      local span = inner - labelWidth - GAP
      local cellWidth = math.max(1, math.floor((span - 2 * (row.cellCount - 1)) / row.cellCount))
      for c = 1, row.cellCount do
        local cell = row.cells[c]
        cell:ClearAllPoints()
        cell:SetPoint("TOPLEFT", content, "TOPLEFT", PAD + labelWidth + GAP + (c - 1) * (cellWidth + 2), -y)
        cell:SetSize(cellWidth, 16)
      end
      y = y + math.max(16, height(row.label))
    elseif row.clickable then
      row.action:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
      row.action:SetWidth(row.listRow and inner or math.min(inner, math.max(102, natural(row.action.caption) + 26)))
      local inset = row.action.detail:IsShown() and math.min(inner * 0.54, natural(row.action.detail) + 18) or 8
      row.action.detail:SetWidth(math.max(1, inset - 16))
      row.action.caption:SetPoint("RIGHT", row.action, "RIGHT", -inset, 0)
      y = y + (row.listRow and 26 or 22)
    elseif row.pair then pair(row.label, row.value) else line(row.note) end
    if row.bar then
      row.bar:ClearAllPoints()
      row.bar:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y - 2)
      row.bar:SetSize(math.max(1, inner * row.fraction), 4)
      if row.fraction > 0 then row.bar:Show(); y = y + 8 else row.bar:Hide() end
    end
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
  if E.AuctionMarket then
    panel.marketTiles = panel.marketTiles or {}
    panel.tileCount = #(result.tiles or {})
    if panel.marketGuide then
      panel.marketGuide:SetText(result.guide or "")
      panel.marketGuide:SetShown(result.guide ~= nil)
    end
    for _, button in ipairs(panel.workspace or {}) do
      local active = panel.workspaceView == button.view
      button.fill:SetColorTexture(unpack(active and SELECTED or SURFACE))
      button.caption:SetTextColor(unpack(active and GOLD or FALLBACK_COLORS.text))
    end
    if panel.marketBack then panel.marketBack:SetShown(result.filtered == true) end
    if panel.marketToggle then
      panel.marketToggle:SetShown(panel.workspaceView == "market")
      local label = panel.marketList and "Heatmap" or "Table"
      panel.marketToggle.caption:SetText(label)
      panel.marketToggle:SetText(label)
      local searching = panel.workspaceView == "market" and panel.marketList
      panel.lookupLabel:SetText(searching and "Find an item in this market" or "Look up a price")
    end
    for i, data in ipairs(result.tiles or {}) do
      local tile = panel.marketTiles[i]
      if not tile then
        tile = CreateFrame("Button", nil, panel.content)
        tile.fill = tile:CreateTexture(nil, "BACKGROUND")
        tile.fill:SetAllPoints()
        local hover = tile:CreateTexture(nil, "HIGHLIGHT")
        hover:SetAllPoints()
        hover:SetColorTexture(1, 1, 1, 0.14)
        tile.caption = words(tile, "GameFontHighlight")
        tile.caption:SetJustifyH("CENTER")
        tile.caption:SetPoint("CENTER", tile, "CENTER", 0, 7)
        tile.caption:SetWordWrap(false)
        tile.changeText = words(tile, "GameFontHighlightSmall")
        tile.changeText:SetJustifyH("CENTER")
        tile.changeText:SetPoint("TOP", tile.caption, "BOTTOM", 0, -4)
        tile.changeText:SetWordWrap(false)
        panel.marketTiles[i] = tile
      end
      local change = data.change
      local intensity = change and math.min(math.abs(change) / 25, 1) or 0
      if not change then tile.fill:SetColorTexture(0.18, 0.205, 0.24, 1)
      elseif change >= 0.05 then tile.fill:SetColorTexture(0.11, 0.26 + 0.18 * intensity, 0.20 + 0.07 * intensity, 1)
      elseif change <= -0.05 then tile.fill:SetColorTexture(0.30 + 0.25 * intensity, 0.16, 0.18, 1)
      else tile.fill:SetColorTexture(0.28, 0.27, 0.22, 1) end
      local delta = change and string.format("%+.1f%%", change) or "--"
      tile.weight = math.sqrt(data.quantity)
      tile.caption:SetText(data.name)
      tile.changeText:SetText(delta)
      tile:SetScript("OnClick", function()
        if data.id then T.ShowDetails(data.id)
        else T.ShowWorkspace("market", data.category) end
      end)
      tile:SetScript("OnEnter", function(self)
        if not GameTooltip then return end
        GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
        GameTooltip:SetText(data.name)
        GameTooltip:AddLine(E.ListedCount(data.quantity) .. " units listed", 1, 1, 1)
        GameTooltip:AddLine(change and ("Price change " .. delta) or "Price change unavailable", 1, 1, 1)
        if data.price then GameTooltip:AddDoubleLine("Price per unit", E.PriceCoinIcons(data.price)) end
        if data.day then GameTooltip:AddLine("Snapshot " .. data.day) end
        GameTooltip:Show()
      end)
      tile:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
      tile:Show()
    end
    for i = panel.tileCount + 1, #panel.marketTiles do panel.marketTiles[i]:Hide() end
  end
  for _, line in ipairs(result.lines or {}) do
    local pair = type(line.left) == "string" and line.left ~= "" and type(line.right) == "string" and line.right ~= ""
    local cellsLine = type(line.cells) == "table" and #line.cells > 0
    if pair or cellsLine or type(line.text) == "string" then
      used = used + 1
      local row = rows[used] or newRow(panel.content)
      rows[used], row.pair = row, pair
      row.fraction = line.bar or 0
      if line.bar and not row.bar then
        row.bar = panel.content:CreateTexture(nil, "ARTWORK")
        row.bar:SetColorTexture(0.62, 0.78, 0.36, 1)
      end
      local r, g, b = tonumber(line.r) or 1, tonumber(line.g) or 1, tonumber(line.b) or 1
      row.clickable = type(line.action) == "function"
      row.listRow = line.listRow
      if row.action then row.action:Hide() end
      for _, cell in ipairs(row.cells or {}) do cell:Hide() end
      row.cellCount = cellsLine and #line.cells or 0
      if cellsLine then
        -- A heat map row: the label, then one shaded square per day with its own tooltip (sales_history.lua).
        row.cells = row.cells or {}
        for i, data in ipairs(line.cells) do
          local cell = row.cells[i]
          if not cell then
            cell = CreateFrame("Button", nil, panel.content)
            cell.fill = cell:CreateTexture(nil, "BACKGROUND")
            cell.fill:SetAllPoints()
            cell.caption = words(cell, "GameFontHighlightSmall")
            cell.caption:SetPoint("CENTER", cell, "CENTER", 0, 0)
            cell.caption:SetJustifyH("CENTER")
            cell:SetScript("OnEnter", function(self)
              if not (GameTooltip and self.tip) then return end
              GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
              GameTooltip:SetText(self.tip, 1, 1, 1, 1, true)
              GameTooltip:Show()
            end)
            cell:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
            row.cells[i] = cell
          end
          local fill = tonumber(data.fill) or 0
          if fill <= 0 then cell.fill:SetColorTexture(0.18, 0.205, 0.24, 1)
          else cell.fill:SetColorTexture(0.11, 0.26 + 0.5 * fill, 0.20 + 0.14 * fill, 1) end
          cell.caption:SetText(data.caption or "")
          cell.tip = data.tip
          cell:Show()
        end
        row.label:SetText(line.left or ""); row.label:SetTextColor(r, g, b)
        row.label:Show(); row.value:Hide(); row.note:Hide()
      elseif row.clickable then
        if not row.action then
          row.action = workspaceButton(panel.content, true)
          row.action.detail = words(row.action, "GameFontHighlightSmall")
          row.action.detail:SetPoint("RIGHT", row.action, "RIGHT", -8, 0)
          row.action.detail:SetJustifyH("RIGHT")
          row.action.detail:SetWordWrap(false)
        end
        row.action:SetText(line.text)
        row.action.caption:SetText(line.text)
        row.action.detail:SetText(line.detail or "")
        row.action.detail:SetShown(line.detail ~= nil)
        row.action:SetHeight(row.listRow and 26 or 22)
        row.action.fill:SetColorTexture(unpack(row.listRow and SURFACE or SELECTED))
        row.action:SetScript("OnClick", line.action)
        row.label:Hide(); row.value:Hide(); row.note:Hide(); row.action:Show()
      elseif pair then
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
  for i = used + 1, #rows do
    local row = rows[i]
    row.label:Hide(); row.value:Hide(); row.note:Hide()
    if row.action then row.action:Hide() end
    if row.bar then row.bar:Hide() end
    for _, cell in ipairs(row.cells or {}) do cell:Hide() end
    row.cellCount = 0
  end
  panel.used, panel.hasItem, panel.perUnit = used, result.message == nil, amounts
  if result.message then
    panel.message:SetText(result.message)
    panel.message:Show(); panel.item:Hide(); panel.unit:Hide()
  else
    -- The realm as the player reads it ("on Realm 4 PvP"); the lookup itself ran on the full name.
    panel.item:SetText(result.item .. (result.realm and ("  |cffc9c3b0on " .. (E.RealmLabel(result.realm) or result.realm) .. "|r") or ""))
    panel.item:Show(); panel.message:Hide()
    -- Every amount is for one unit; the tooltip says so once in its header, and so does this heading.
    if amounts and not result.mixed then panel.unit:Show() else panel.unit:Hide() end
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
  local right = 16 + (panel.modeButton and (2 * MODE_WIDTH + 16) or 0) + (type(panel.vendorButton) == "table" and (MODE_WIDTH + 4) or 0)
  panel.progress:SetWidth(math.max(60, width - used - right))
  panel.shareButton:SetWidth(math.min(120, column / 2))
  panel.lookup:SetWidth(math.max(40, math.min(300, column - 90)))
  panel.results:SetWidth(column)
  if panel.workspace then
    local wrap = column < 400
    local count = wrap and 3 or #panel.workspace
    local w = math.min(115, math.floor((column - (count - 1) * 4) / count))
    for i, button in ipairs(panel.workspace) do
      button:ClearAllPoints()
      button:SetPoint("TOPLEFT", panel.lookup, "BOTTOMLEFT", -6 + ((i - 1) % count) * (w + 4), -7 - math.floor((i - 1) / count) * 24)
      button:SetWidth(w)
    end
    panel.results:SetPoint("TOPLEFT", panel.lookup, "BOTTOMLEFT", -6, -34 - (math.ceil(#panel.workspace / count) - 1) * 24)
  end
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

local function capQuoteText(item, cap)
  local coverage = cap.quantity .. " of " .. item.want .. " at or below your cap"
  if cap.under > cap.quantity then coverage = coverage .. " (" .. cap.under .. " available)" end
  if cap.quantity > 0 then coverage = coverage .. " · est. " .. E.Coins(cap.cost) end
  return coverage
end

local function refreshBuySummary(card)
  local id, commodity = E.AuctionMarket.NativeSelection(card.house)
  if not E.auctionHouseOpen or type(id) ~= "number" or id <= 0 or id ~= math.floor(id) or commodity ~= card.commodity then
    card.caption:Hide(); card.price:Hide(); card.details:Hide()
    if card.commodity then card.scanCaption:Hide(); card.scanPrice:Hide(); card.rule:Hide() end
    return
  end
  local width = tonumber(card.host:GetWidth()) or 0
  local anchorWidth = tonumber(card.anchor:GetWidth()) or 0
  if width > 0 then card:SetWidth(math.max(80, width - (commodity and 45 or anchorWidth + 35))) end
  local summary = E.AuctionMarket.BuySummary(id, card.house)
  local price = summary.lowest or summary.estimate
  local heading = summary.lowLabel or (summary.estimate and "Market estimate" or "No AH price yet")
  card.caption:SetText(heading)
  card.price:SetText(price or "")
  card.price:SetShown(not not price)
  if commodity then
    card.scanCaption:SetText(price and "Market estimate" or "Use Everloot > Scan prices")
    card.scanPrice:SetText(summary.estimate or "")
    card.scanCaption:SetShown(not price or not not (summary.lowest and summary.estimate))
    card.scanPrice:SetShown(not not (summary.lowest and summary.estimate))
    card.rule:Show()
  end
  card.caption:Show(); card.details:Show()
end

local function attachBuySummary(house, host, anchor, commodity)
  if type(host) ~= "table" or type(anchor) ~= "table" then return end
  local card = CreateFrame("Frame", nil, host)
  card.house, card.commodity, card.host, card.anchor = house, commodity, host, anchor
  card:SetWidth(commodity and 290 or 390)
  if commodity then
    card:SetPoint("TOPLEFT", anchor, "BOTTOMLEFT", -100, -16)
  else
    card:SetPoint("TOPLEFT", anchor, "TOPRIGHT", 12, 0)
  end
  card:SetHeight(commodity and 74 or 22)
  card.details = CreateFrame("Button", nil, card)
  card.details:SetSize(commodity and 108 or 62, 20)
  card.details:SetPoint(commodity and "TOPLEFT" or "TOPRIGHT", card, commodity and "TOPLEFT" or "TOPRIGHT", 0, commodity and -6 or 0)
  local label = words(card.details, "GameFontNormalSmall")
  label:SetAllPoints()
  label:SetText(commodity and "Everloot prices" or "Everloot")
  card.caption = words(card, "GameFontNormalSmall")
  card.caption:SetPoint("TOPLEFT", card, "TOPLEFT", 0, commodity and -30 or -5)
  card.price = words(card, commodity and "GameFontHighlight" or "GameFontHighlightSmall")
  card.price:SetPoint("LEFT", card.caption, "LEFT", commodity and 118 or 104, 0)
  if commodity then
    card.rule = card:CreateTexture(nil, "ARTWORK")
    card.rule:SetPoint("TOPLEFT")
    card.rule:SetPoint("TOPRIGHT")
    card.rule:SetHeight(1)
    card.rule:SetColorTexture(0.60, 0.49, 0.29, 0.55)
    card.scanCaption = words(card, "GameFontNormalSmall")
    card.scanCaption:SetPoint("TOPLEFT", card.caption, "BOTTOMLEFT", 0, -8)
    card.scanPrice = words(card, "GameFontHighlight")
    card.scanPrice:SetPoint("LEFT", card.scanCaption, "LEFT", 118, 0)
  end
  card.details:SetScript("OnEnter", function(self)
    local id, activeCommodity = E.AuctionMarket.NativeSelection(house)
    if not GameTooltip or not id or commodity ~= activeCommodity then return end
    local summary = E.AuctionMarket.BuySummary(id, house)
    local scope = summary.house and (summary.house .. " AH") or "Auction House"
    if summary.realm then scope = scope .. " · " .. (E.RealmLabel(summary.realm) or summary.realm) end
    GameTooltip:SetOwner(self, "ANCHOR_BOTTOMLEFT")
    GameTooltip:SetText("Everloot · " .. scope)
    if summary.lowest then
      local observed = summary.lowObserved and (" · " .. summary.lowObserved) or ""
      GameTooltip:AddDoubleLine(summary.lowLabel .. observed, summary.lowest)
    end
    if summary.estimate then
      GameTooltip:AddDoubleLine("Market estimate" .. (summary.day and (" · " .. summary.day) or ""), summary.estimate)
    end
    if not summary.lowest and not summary.estimate then
      GameTooltip:AddLine("Scan prices in the Everloot tab, or choose Refresh prices in Everloot Desktop and type /reload.", 1, 1, 1, true)
    end
    if summary.historical then
      GameTooltip:AddDoubleLine("Historical median per unit", summary.historical, 0.9, 0.8, 0.5, 1, 1, 1)
    end
    if commodity then
      local list = E.Shopping.Active()
      for _, item in ipairs(list and list.items or {}) do
        if item.itemId == id and item.max then
          local cap = E.AuctionMarket.CapQuote(item)
          if cap then GameTooltip:AddLine(capQuoteText(item, cap), 1, 0.82, 0.5, true) end
          break
        end
      end
    end
    local counts = E.AuctionMarket.SourceCounts(id)
    if counts.npc > 0 then GameTooltip:AddLine(counts.npc .. " mob sources", 0.65, 0.85, 0.47) end
    if counts.vendor > 0 then GameTooltip:AddLine(counts.vendor .. " vendors", 1, 0.82, 0.5) end
    if counts.object > 0 then GameTooltip:AddLine(counts.object .. " object sources", 0.56, 0.79, 1) end
    GameTooltip:Show()
  end)
  card.details:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
  local function refresh() refreshBuySummary(card) end
  card:SetScript("OnShow", refresh)
  local elapsed = 0
  card:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + dt
    if elapsed >= 1 then elapsed = 0; refresh() end
  end)
  refresh()
  return card
end

local function nativeBuy(house)
  local mode = AuctionHouseFrameDisplayMode and AuctionHouseFrameDisplayMode.Buy
  local filter = Enum and Enum.AuctionHouseFilter and Enum.AuctionHouseFilter.ExactMatch
  if house and mode and filter and type(house.SetDisplayMode) == "function" and type(house.SetSearchText) == "function"
      and type(house.SendBrowseQuery) == "function" and type(house.GetCategoriesList) == "function"
      and C_AuctionHouse and type(C_AuctionHouse.IsThrottledMessageSystemReady) == "function" then
    return mode, filter
  end
end

-- The row of the house's Buy results for an item, when they still hold one (the search for it just answered, or the
-- player's own); nil otherwise.
local function browseRow(itemId)
  if not (C_AuctionHouse and type(C_AuctionHouse.GetBrowseResults) == "function") then return nil end
  local ok, results = pcall(C_AuctionHouse.GetBrowseResults)
  results = ok and E.Readable(results)
  for _, r in ipairs(type(results) == "table" and results or {}) do
    local key = type(E.Readable(r)) == "table" and E.Readable(r.itemKey)
    if type(key) == "table" and E.Readable(key.itemID) == itemId then return r end
  end
end

-- Opens a row of the Buy results as a click in Blizzard's list does (AuctionHouseFrame:SelectBrowseResult): the
-- item's own page with its listings and Buy button. Blizzard's page asks the house for the listings only as it comes
-- into view (its list's OnShow); when the house already showed an item's page, that ask is made here, as the page's
-- own refresh button makes it (AuctionHouseFrame:RefreshSearchResults). The Buy search box gets the item's name, so
-- the box says what the page shows and Back finds the item. True when the house took the row.
local function selectRow(house, row, name)
  if type(house.SelectBrowseResult) ~= "function" then return false end
  local before = house.displayMode
  if not pcall(house.SelectBrowseResult, house, row) then return false end
  if name then pcall(house.SetSearchText, house, name) end
  local modes, contexts = AuctionHouseFrameDisplayMode, AuctionHouseSearchContext
  if house.displayMode == before and type(contexts) == "table" and type(house.RefreshSearchResults) == "function" then
    local commodity = type(modes) == "table" and house.displayMode == modes.CommoditiesBuy
    pcall(house.RefreshSearchResults, house, commodity and contexts.BuyCommodities or contexts.BuyItems, row.itemKey)
  end
  return true
end

-- True while nothing of Everloot's or the client's stops a Buy search going out now.
local function canSend()
  local S = E.Shopping
  if E:Scanning() or (S.Waiting and S.Waiting() or S.Pending()) then return false end
  local ok, ready = pcall(C_AuctionHouse.IsThrottledMessageSystemReady)
  return ok and E.Readable(ready) == true
end

-- After a click whose item the Buy results do not hold yet: the search box is filled at once; the query goes out
-- when the house allows, from a timer every half second for 5 s, and the row the reply brings is opened as a click
-- in Blizzard's list opens it. The player presses nothing. One follower at a time; a newer click replaces it.
local FOLLOW_STEP, FOLLOW_TICKS = 0.5, 10
local follow
local function followBuy(house, itemId, name, filter, sent)
  local f = { sent = sent, ticks = 0 }
  follow = f
  local function step()
    if follow ~= f or not E.auctionHouseOpen then return end
    local row = browseRow(itemId)
    if row and selectRow(house, row, name) then follow = nil; return end
    if not f.sent and canSend() then f.sent = pcall(house.SendBrowseQuery, house, name, 0, 0, { filter }) end
    f.ticks = f.ticks + 1
    if f.ticks >= FOLLOW_TICKS then
      follow = nil
      say(f.sent and (E.Shopping.Shown(name) .. ": the Buy list shows what the house found.")
        or "Search filled. Press Search when the Auction House is ready.")
      return
    end
    C_Timer.After(FOLLOW_STEP, step)
  end
  C_Timer.After(FOLLOW_STEP, step)
end

local function openInBuy(item)
  local S, house = E.Shopping, T.house
  if item.plan then
    local plan, current = S.PlanView(true), nil
    if not plan or not plan.searchable then return say(plan and plan.searchWhy or "Recipe reagents are not available.") end
    for _, row in ipairs(plan.rows) do
      if row.id == item.itemId and row.need > 0 and not row.omitted then current = row; break end
    end
    if not current then return say("That reagent is no longer needed.") end
    item = { itemId = current.id, name = current.item, want = current.need, plan = true, counted = plan.coverage.counted }
  end
  if not E.auctionHouseOpen then return say("Open the auction house first.") end
  local mode, filter = nativeBuy(house)
  if not mode then
    if item.material then return say("The native Buy search bar is unavailable.") end
    return (S.Search(item.itemId, item.name))
  end
  if E:Scanning() and not item.material then return say("The auction house is busy. Try again when it finishes.") end
  local name = S.ItemName(item.itemId, item.name)
  if not name then return say("The client has not loaded that item's name yet. Try again in a moment.") end
  local busy = not canSend()
  local message
  local ok, started = pcall(function()
    -- The item's row when the Buy results still hold one: opened as a click in Blizzard's list opens it, no search.
    local row = browseRow(item.itemId)
    if row and selectRow(house, row, name) then return true end
    house:GetCategoriesList():SetSelectedCategory(nil)
    house:SetDisplayMode(mode)
    if not house:SetSearchText(name) then return false end
    if not busy then house:SendBrowseQuery(name, 0, 0, { filter }) end
    if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
      followBuy(house, item.itemId, name, filter, not busy)
      message = "Opening " .. S.Shown(name) .. "..."
    elseif busy then
      message = "Search filled. Press Search when the Auction House is ready."
    end
    if message then say(message) end
    return true
  end)
  if not ok or not started then return say("Could not open the Buy search. Try again in a moment.") end
  T.Hide()
  if item.material then
    return true, busy and message or nil
  end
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

--- Put one material into the native Buy search without changing the active shopping list.
function T.OpenMaterialInBuy(itemId, name)
  local S = E.Shopping
  if not S then return false, "Auction House shopping is unavailable." end
  local opened, message = openInBuy({ itemId = itemId, name = name, material = true })
  if opened then return true, message end
  return false, S.message
end

-- Adds what the search row says to the active list, or updates the item when it is already there.
local function addFromBoxes(shop)
  local S = E.Shopping
  local id = E.ItemIdFrom(shop.itemBox:GetText() or "")
  if not id then return say("Type an item's name or id, or shift-click an item into Search term.") end
  local wantText = (shop.wantBox:GetText() or ""):gsub("%s", "")
  local want = wantText == "" and 1 or tonumber(wantText)
  if not want or want < 1 or want ~= math.floor(want) then return say("How many is a whole number of at least 1.") end
  local max, blank = S.ParseMoney(shop.maxBox:GetText())
  if not max then
    if shop.forSniper then return say("Enter the most you would pay per item, such as 75s.") end
    if not blank then return say("Most to pay each reads like 1g 50s, 75s or 2 (gold); leave it blank for no limit.") end
  end
  local item, why = S.Set(id, want, max, S.ItemName(id))
  if not item then return say(why) end
  shop.editing, shop.term = false, nil
  shop.itemBox:SetText(""); shop.wantBox:SetText(""); shop.maxBox:SetText("")
  say("Saved " .. S.Shown(S.ItemName(id, item.name) or ("item " .. id)) .. ": want " .. item.want
    .. (item.max and (", max " .. E.Coins(item.max) .. " each.") or ", no max."))
  if shop.forSniper then
    T.SetMode("lookup")
    T.ShowWorkspace("sniper")
  end
end

-- Search list: every item of the chosen list, one at a time, through the queue the recipe button uses.
local function searchList(shop)
  shop.term, shop.resultOffset = nil, 0
  local ok, why = E.Shopping.SearchActiveList()
  if not ok then say(why) end
end

-- Search: the one term typed, now; with nothing typed, the whole list. The results pane shows the term's row until
-- a list is chosen or searched.
local function searchTerm(shop)
  local S = E.Shopping
  local typed = tostring(shop.itemBox:GetText() or "")
  if typed:gsub("%s", "") == "" then return searchList(shop) end
  local id = E.ItemIdFrom(typed)
  if not id then return say("Type an item's name or id, or shift-click an item into Search term.") end
  local list = S.Active()
  local item = { itemId = id, name = S.ItemName(id) or ("Item " .. id), want = 1 }
  for _, it in ipairs(list and list.items or {}) do if it.itemId == id then item = it end end
  shop.term, shop.resultOffset = item, 0
  S.Search(id, item.name)
end

-- One line of the left pane: a list's name (the chosen one lit, with Rename and Delete), or one of the chosen
-- list's items with how many the player wants and Remove.
local function drawLine(line, entry, shop)
  local S = E.Shopping
  line.entry = entry
  local header = entry.item == nil
  line.fill:SetShown(header)
  if header then
    line.fill:SetColorTexture(unpack(entry.active and SELECTED or SURFACE))
    line.name:SetText(S.Shown(entry.list.name))
    line.name:SetTextColor(unpack(GOLD))
    line.name:SetWidth(entry.active and 138 or 282)
    line.rename:SetShown(entry.active)
    line.delete:SetShown(entry.active)
    line.delete:SetText(shop.confirmDelete and "Confirm delete" or "Delete")
    line.remove:Hide()
  else
    local item = entry.item
    line.name:SetText(S.Shown(S.ItemName(item.itemId, item.name) or ("Item " .. item.itemId)) .. "  ×" .. item.want)
    line.name:SetTextColor(unpack(tone("text")))
    line.name:SetWidth(218)
    line.rename:Hide(); line.delete:Hide()
    line.remove:Show()
  end
end

-- One result row: the lowest buyout each (or where the search is), the item, how many are listed. The crafted item
-- of a recipe's list says what the crafts make beside its name.
local function drawResult(line, item, shop, recipe)
  local S = E.Shopping
  line.item = item
  local status, f = S.ItemStatus(item.itemId)
  local name = S.Shown(S.ItemName(item.itemId, item.name) or ("Item " .. item.itemId))
  if recipe and item.itemId == recipe.product then
    local makes = recipe.minimum and (recipe.minimum == recipe.maximum and tostring(recipe.minimum * recipe.crafts)
      or (recipe.minimum * recipe.crafts .. "-" .. recipe.maximum * recipe.crafts))
    name = name .. "  |cffc9c3b0" .. (makes and ("(makes " .. makes .. ")") or "(crafted)") .. "|r"
  end
  line.name:SetText(name)
  if status == "done" then
    line.price:SetText(S.Money(f.min))
    line.price:SetTextColor(unpack(item.max and (f.min <= item.max and tone("accent") or WARN) or tone("text")))
    line.available:SetText(tostring(f.quantity))
    line.available:SetTextColor(unpack(tone("text")))
  else
    line.price:SetText(RESULT_STATUS[status] or "-")
    line.price:SetTextColor(unpack(tone("muted")))
    line.available:SetText("-")
    line.available:SetTextColor(unpack(tone("muted")))
  end
end

local function plural(n, word) return n .. " " .. word .. (n == 1 and "" or "s") end

-- The recipe's line under the results: the materials, the sale and the profit after the house's cut, or why there
-- is no profit to show, or what to press first.
local function recipeLine(r, searched)
  local S = E.Shopping
  if not searched then return "Press Search list to price this recipe." end
  if not r.anyFound and r.notSearched == 0 then return "Nothing listed for this recipe right now." end
  if r.profit then
    local profit = S.Money(r.profit)
    if r.profit > 0 then profit = "|cff80e080+" .. profit .. "|r" elseif r.profit < 0 then profit = "|cffff8080" .. profit .. "|r" end
    return "Materials " .. S.Money(r.cost) .. "  ·  Sells for " .. S.Money(r.revenue) .. "  ·  Profit " .. profit
  end
  local why, again = {}, r.notSearched > 0
  if r.productStatus == "none" then why[#why + 1] = "the crafted item is not listed"
  elseif r.productStatus == "failed" then why[#why + 1] = "the crafted item was not searched"; again = true
  elseif r.productStatus == "done" and not r.revenue then why[#why + 1] = "how many the craft makes is unknown"
  elseif not r.productStatus then why[#why + 1] = "the crafted item is unknown" end
  if r.notListed > 0 then why[#why + 1] = plural(r.notListed, "reagent") .. " not listed" end
  if r.notSearched > 0 then why[#why + 1] = plural(r.notSearched, "reagent") .. " not searched" end
  return "Profit unknown: " .. table.concat(why, ", ") .. "." .. (again and " Press Search list again." or "")
end

-- The results' footer: how far the chosen list's search is, then the recipe's line when the list was made for one.
local function resultsFooter(shop, list)
  local S = E.Shopping
  if shop.term or not list then return "" end
  local lines = {}
  local r = S.ListResults()
  local mine = r ~= nil and r.name == list.name
  if mine then
    lines[1] = r.done and (r.answered .. " of " .. r.total .. " answered")
      or ("Searching " .. math.min(r.total, r.answered + 1) .. " of " .. r.total .. "...")
  end
  if list.recipe and (not mine or r.done) then
    local rec = S.Recipe()
    if rec then lines[#lines + 1] = recipeLine(rec, mine or rec.anyFound or rec.notListed > 0) end
  end
  return table.concat(lines, "\n")
end

-- Every part of one face shown or hidden together: the panes with the search row, or the planned table.
local function showFace(shop, planned)
  for _, part in ipairs(shop.listsFace) do part:SetShown(not planned) end
  for _, part in ipairs(shop.plannedFace) do part:SetShown(planned) end
  shop.help:ClearAllPoints()
  shop.help:SetPoint("TOPLEFT", shop.page, "TOPLEFT", 0, planned and -110 or -70)
  shop.file:ClearAllPoints()
  shop.file:SetPoint("TOPLEFT", shop.page, "TOPLEFT", 0, planned and -124 or -84)
end

-- The lists face: the search row, the lists with the chosen one's items, and the results for the chosen list or
-- the term searched last.
local function refreshLists(shop)
  local S = E.Shopping
  showFace(shop, false)
  shop.plannedButton:SetShown(not shop.forSniper)
  shop.addButton:SetText(shop.forSniper and "Save target" or (shop.editing and "Save changes" or "Add to list"))
  shop.inputLabels[3]:SetText(shop.forSniper and "Most to pay each" or "Most to pay each (optional)")
  shop.help:SetText(shop.forSniper and "Enter the most you would pay for one item, such as 75s." or SHOP_HELP)
  local db = S.DB()
  local list, index = S.Active()
  -- The left pane: every list's name, the chosen one's items under it.
  local entries = {}
  for i, l in ipairs(db.lists) do
    entries[#entries + 1] = { list = l, index = i, active = i == index }
    if i == index then
      for _, it in ipairs(l.items) do entries[#entries + 1] = { list = l, item = it } end
    end
  end
  shop.lineOffset = math.min(shop.lineOffset, math.floor(math.max(#entries - 1, 0) / SHOP_ROWS) * SHOP_ROWS)
  for i, line in ipairs(shop.lines) do
    local entry = entries[shop.lineOffset + i]
    if entry then drawLine(line, entry, shop); line:Show() else line.entry = nil; line:Hide() end
  end
  shop.leftEmpty:SetShown(#entries == 0)
  shop.leftUp:SetShown(shop.lineOffset > 0)
  shop.leftDown:SetShown(shop.lineOffset + SHOP_ROWS < #entries)
  -- The right pane: the term's one row, else the chosen list's items in its order.
  local rows = {}
  if shop.term then rows[1] = shop.term
  else for _, it in ipairs(list and list.items or {}) do rows[#rows + 1] = it end end
  shop.resultOffset = math.min(shop.resultOffset, math.floor(math.max(#rows - 1, 0) / SHOP_ROWS) * SHOP_ROWS)
  local recipe = not shop.term and list and list.recipe or nil
  for i, line in ipairs(shop.results) do
    local item = rows[shop.resultOffset + i]
    if item then drawResult(line, item, shop, recipe); line:Show() else line.item = nil; line:Hide() end
  end
  shop.rightHeader:SetText(shop.term and ("Results for " .. S.Shown(S.ItemName(shop.term.itemId, shop.term.name) or ("Item " .. shop.term.itemId)))
    or (list and ("Results for " .. S.Shown(list.name)) or "Results"))
  shop.rightEmpty:SetText(list and SHOP_EMPTY or LISTS_EMPTY)
  shop.rightEmpty:SetShown(#rows == 0)
  shop.rightUp:SetShown(shop.resultOffset > 0)
  shop.rightDown:SetShown(shop.resultOffset + SHOP_ROWS < #rows)
  shop.searchListButton:SetShown(list ~= nil and #list.items > 0)
  shop.footer:SetText(resultsFooter(shop, list))
end

-- The planned table: what each view counts and leaves out, in short sentences under its controls, only the notes
-- that apply.
local function coverageLine(plan)
  local said
  if not plan.own then
    said = "Another character's recipes, in full amounts. Your bags are not counted and search is off."
  elseif plan.coverage.counted then
    said = "Counts what is in your bags now, not your bank or mail."
  else
    said = "Bags could not be read (" .. tostring(plan.coverage.reason) .. "): full amounts shown."
  end
  local notes = {}
  if plan.checking then notes[#notes + 1] = "Prices are being checked." end
  if #plan.omitted > 0 then notes[#notes + 1] = "Only the first 50 reagents can be searched." end
  if #plan.unresolved > 0 then
    notes[#notes + 1] = #plan.unresolved .. (#plan.unresolved == 1 and " recipe has" or " recipes have")
      .. " reagents the game has not named yet."
  end
  if #plan.unpriced > 0 then
    notes[#notes + 1] = #plan.unpriced .. (#plan.unpriced == 1 and " reagent has" or " reagents have") .. " no price yet."
  end
  for _, l in ipairs(plan.limits) do
    if l.kind == "cooldown" then
      notes[#notes + 1] = "A cooldown limits this to " .. l.capacity .. " now" .. (l.detail and (" (" .. l.detail .. ")") or "") .. "."
    end
  end
  if plan.rejected then notes[#notes + 1] = "This cannot be worked out (" .. tostring(plan.rejected) .. ")." end
  -- Prices from another addon are said once; the Market column is still Everloot's. When that addon cannot answer,
  -- the player learns whose prices they are looking at instead.
  local CS, source = E.CraftingSources, plan.priceSource
  if CS and type(source) == "table" and CS.External(source.name) then
    if source.available then
      notes[#notes + 1] = "Prices from " .. CS.Label(source.name) .. "."
    else
      notes[#notes + 1] = CS.Label(source.name) .. " prices are unavailable (" .. tostring(source.reason) .. ")"
        .. (source.fallback and ", so Everloot's are used." or ".")
    end
  end
  if #notes > 0 then said = said .. " " .. table.concat(notes, " ") end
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
  -- A row past the 50 the search can take says so where its bag count would be; the line under the controls says why.
  line.decision:SetText(row.omitted and "not searched" or (row.have and tostring(row.have) or "-"))
  line.decision:SetTextColor(unpack(row.omitted and WARN or tone("muted")))
end

-- The chosen row's last full scan: how many of the amount still needed it priced, and for how much. Without a scan
-- there is nothing to say, and the line stays hidden.
local function scanHeading(row, quote, now)
  local S = E.Shopping
  local age = math.floor((now - quote.at) / 60)
  local when = age < 1 and "just now" or age < 60 and (age .. " min ago") or math.floor(age / 60) .. " h ago"
  local _, stale = S.Age(date("!%Y-%m-%d", quote.at))
  local cost = quote.cost and (" for " .. S.Money(quote.cost)) or ""
  return "Your last full scan, " .. when .. (stale and " (old)" or "") .. ": " .. quote.bought .. " of " .. row.need
    .. " " .. S.Shown(row.item) .. cost .. "."
end

-- The name line sits after Previous character when that button shows, else at the page's left edge.
local function placeName(shop, afterButton, width)
  shop.listName:ClearAllPoints()
  shop.listName:SetPoint("TOPLEFT", shop.page, "TOPLEFT", afterButton and 130 or 0, -62)
  shop.listName:SetWidth(width)
end

-- The planned face: the recipe reagents or the leveling materials as one table, with the chosen view's button lit
-- the way the lookup page lights its chosen workspace button.
local function refreshPlan(shop, opensBuy)
  local S = E.Shopping
  local plan = S.PlanView()
  showFace(shop, true)
  for _, button in ipairs(shop.views) do
    local active = S.source == button.source
    button.fill:SetColorTexture(unpack(active and SELECTED or SURFACE))
    button.caption:SetTextColor(unpack(active and GOLD or FALLBACK_COLORS.text))
    button:SetShown(button.source ~= "leveling" or E.ProfessionLevelingView ~= nil)
  end
  for key, label in pairs(PLAN_HEADS) do shop.head[key]:SetText(label) end
  shop.scanHeading:Hide()
  local leveling = S.source == "leveling"
  -- Previous and Next character only when another character's recipes can be shown.
  local owners = not leveling and #S.PlanOwners() > 1
  shop.prevOwner:SetShown(owners)
  shop.nextOwner:SetShown(owners)
  placeName(shop, owners, owners and 330 or 460)
  if leveling then shop.routeButton:Hide() end
  if not plan then
    shop.listName:SetText(leveling and "Leveling materials" or "Recipe reagents")
    shop.help:SetText(leveling and "" or "Recipe reagents are not available in this load.")
    for _, line in ipairs(shop.rows) do line.item = nil; line:Hide() end
    shop.empty:SetText(leveling and LEVELING_EMPTY or PLAN_EMPTY); shop.empty:Show(); shop.up:Hide(); shop.down:Hide()
    return
  end
  shop.listName:SetText(leveling and plan.name or (planName(plan) .. "'s recipes"
    .. (plan.own and "" or "  |cffc9c3b0(another character, read only)|r")))
  shop.head.found:SetText(opensBuy and "Scan cost" or "Found here")
  shop.help:SetText(coverageLine(plan))
  shop.routeButton:SetText(plan.strategy == "cheapest" and "Buying plan: cheapest" or "Buying plan: buy all")
  local rows = plan.rows
  local realm, house, now = E.CurrentAuctionMarket(), E:MarketHouse(), time()
  shop.offset = math.min(shop.offset, math.floor(math.max(#rows - 1, 0) / SHOP_ROWS) * SHOP_ROWS)
  local selected
  for i, line in ipairs(shop.rows) do
    local row = rows[shop.offset + i]
    if row then
      drawPlanRow(line, row, plan, realm, house, now, opensBuy)
      if line.scanQuote and (row.id == shop.quoteItem or not selected) then
        selected = line
        shop.scanHeading:SetText(scanHeading(row, line.scanQuote, now))
        shop.scanHeading:Show()
      end
      line.search:SetText(opensBuy and "Open in Buy" or "Search")
      line.search:SetWidth(opensBuy and 88 or 60)
      if plan.searchable and not row.omitted then line.search:Show() else line.search:Hide() end
      line:Show()
    else line.item = nil; line:Hide() end
  end
  shop.empty:SetText(plan.checking and PLAN_CHECKING or leveling and "No Auction House materials needed." or (#plan.entries == 0 and PLAN_EMPTY or PLAN_UNKNOWN))
  if #rows == 0 then shop.empty:Show() else shop.empty:Hide() end
  if shop.offset > 0 then shop.up:Show() else shop.up:Hide() end
  if shop.offset + SHOP_ROWS < #rows then shop.down:Show() else shop.down:Hide() end
end

--- Draws the shopping page: the file's age, the last thing a search or a button said, then the lists face or the
--- planned face.
function T.RefreshShop()
  local shop = T.panel and T.panel.shop
  local S = E.Shopping
  if not (shop and S) then return end
  local fileLine, warn = S.FileLine()
  shop.file:SetText(fileLine)
  shop.file:SetTextColor(unpack(warn and WARN or tone("muted")))
  shop.message:SetText(S.message or "")
  if S.source ~= "manual" then return refreshPlan(shop, nativeBuy(T.house) ~= nil) end
  refreshLists(shop)
end

-- A hover on a result row: what the player wants of it, the most they pay, the market value, and that a click
-- opens it in the house's Buy search.
local function resultHover(self)
  local S, item = E.Shopping, self.item
  if not (item and GameTooltip) then return end
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:SetText(S.Shown(S.ItemName(item.itemId, item.name) or ("Item " .. item.itemId)))
  GameTooltip:AddLine("You want " .. tostring(item.want), 1, 1, 1)
  GameTooltip:AddLine(item.max and ("Most to pay each: " .. S.Money(item.max)) or "No max set", 1, 1, 1)
  local market = S.Market(item.itemId)
  if market then
    local age, stale = S.Age(market.day)
    GameTooltip:AddLine((stale and "Old market price: " or "Market price: ") .. S.Money(market.market) .. " · " .. age, 1, 1, 1)
  else
    GameTooltip:AddLine("No market price", 1, 1, 1)
  end
  local status, f = S.ItemStatus(item.itemId)
  if status == "done" and item.max then
    GameTooltip:AddLine(f.min <= item.max and "The lowest found is under your max." or "The lowest found is over your max.", 1, 1, 1)
  end
  GameTooltip:AddLine("Click to open it in the house's Buy search.", 0.788, 0.765, 0.69)
  GameTooltip:Show()
end

-- The shopping page: its title and purpose line; the search row; the lists at the left and the results at the
-- right; the planned table behind Planned reagents; then the last message and the caps above the panel's footer.
-- It covers the scan controls and the lookup while shown.
local function buildShop(panel)
  local S = E.Shopping
  local shop = { offset = 0, lineOffset = 0, resultOffset = 0, rows = {}, lines = {}, results = {}, views = {},
    listsFace = {}, plannedFace = {} }
  local page = CreateFrame("Frame", nil, panel)
  page:SetPoint("TOPLEFT", panel, "TOPLEFT", 16, -46)
  page:SetPoint("BOTTOMRIGHT", panel, "BOTTOMRIGHT", -16, 30)
  page:Hide()
  shop.page = page
  local lists, planned = shop.listsFace, shop.plannedFace

  -- What the page is for, said once at the top.
  shop.title = words(page, "GameFontNormal")
  shop.title:SetPoint("TOPLEFT", page, "TOPLEFT", 0, 0)
  shop.title:SetText(SHOP_TITLE)
  shop.purpose = words(page, "GameFontDisable")
  shop.purpose:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -16)
  shop.purpose:SetWidth(686)
  shop.purpose:SetText(SHOP_PURPOSE)

  -- The search row: the term, Search, how many and the most to pay for Add to list, and Planned reagents at the
  -- right. The term box keeps its name (itemBox) for the shift-click hook below.
  shop.itemBox = shopBox(page, 200, 6, -46)
  shop.wantBox = shopBox(page, 44, 292, -46)
  shop.maxBox = shopBox(page, 100, 348, -46)
  for _, box in ipairs({ shop.itemBox, shop.wantBox, shop.maxBox }) do
    box:SetScript("OnEnterPressed", function(self) self:ClearFocus(); addFromBoxes(shop); T.RefreshShop() end)
    lists[#lists + 1] = box
  end
  shop.inputLabels = {}
  for i, field in ipairs({ { shop.itemBox, "Search term" }, { shop.wantBox, "How many" }, { shop.maxBox, "Most to pay each (optional)" } }) do
    local label = words(page, "GameFontNormalSmall")
    label:SetPoint("BOTTOMLEFT", field[1], "TOPLEFT", -5, 4)
    label:SetText(field[2])
    shop.inputLabels[i] = label
    lists[#lists + 1] = label
  end
  shop.searchButton = shopButton(page, "Search", 64, function() searchTerm(shop) end)
  shop.searchButton:SetPoint("TOPLEFT", page, "TOPLEFT", 212, -46)
  shop.addButton = shopButton(page, "Add to list", 96, function() addFromBoxes(shop) end)
  shop.addButton:SetPoint("TOPLEFT", page, "TOPLEFT", 456, -46)
  shop.plannedButton = shopButton(page, "Planned reagents", 120, function() S.SetSource("plan"); shop.offset = 0 end)
  shop.plannedButton:SetPoint("TOPLEFT", page, "TOPLEFT", 632, -46)
  shop.plannedButton:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetText("Planned reagents")
    GameTooltip:AddLine(PLANNED_HOVER, 1, 1, 1, true)
    GameTooltip:Show()
  end)
  shop.plannedButton:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
  for _, part in ipairs({ shop.searchButton, shop.addButton, shop.plannedButton }) do lists[#lists + 1] = part end
  shop.help = words(page, "GameFontDisable")
  shop.help:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -70)
  shop.help:SetWidth(686)
  shop.help:SetWordWrap(false)
  shop.help:SetText(SHOP_HELP)
  shop.file = words(page, "GameFontDisable")
  shop.file:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -84)

  -- The pane headers, each with its paging buttons; Search list at the results' right.
  shop.leftHeader = words(page, "GameFontNormal")
  shop.leftHeader:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -102)
  shop.leftHeader:SetText("Shopping lists")
  shop.leftUp = shopButton(page, "Up", 40, function() shop.lineOffset = math.max(0, shop.lineOffset - SHOP_ROWS) end)
  shop.leftUp:SetPoint("TOPLEFT", page, "TOPLEFT", 206, -98)
  shop.leftDown = shopButton(page, "Down", 40, function() shop.lineOffset = shop.lineOffset + SHOP_ROWS end)
  shop.leftDown:SetPoint("TOPLEFT", page, "TOPLEFT", 250, -98)
  shop.rightHeader = words(page, "GameFontNormal")
  shop.rightHeader:SetPoint("TOPLEFT", page, "TOPLEFT", PANE_X, -102)
  shop.rightHeader:SetWidth(216)
  shop.rightHeader:SetWordWrap(false)
  shop.rightHeader:SetText("Results")
  shop.rightUp = shopButton(page, "Up", 40, function() shop.resultOffset = math.max(0, shop.resultOffset - SHOP_ROWS) end)
  shop.rightUp:SetPoint("TOPLEFT", page, "TOPLEFT", 524, -98)
  shop.rightDown = shopButton(page, "Down", 40, function() shop.resultOffset = shop.resultOffset + SHOP_ROWS end)
  shop.rightDown:SetPoint("TOPLEFT", page, "TOPLEFT", 568, -98)
  shop.searchListButton = shopButton(page, "Search list", 100, function() searchList(shop) end)
  shop.searchListButton:SetPoint("TOPLEFT", page, "TOPLEFT", 652, -98)
  for _, part in ipairs({ shop.leftHeader, shop.leftUp, shop.leftDown, shop.rightHeader, shop.rightUp, shop.rightDown,
      shop.searchListButton }) do lists[#lists + 1] = part end
  shop.resultHead = {}
  local resultHeads = { price = "Price", name = "Name", available = "Available" }
  for _, col in ipairs(RESULT_COLUMNS) do
    local s = words(page, "GameFontDisable")
    s:SetPoint("TOPLEFT", page, "TOPLEFT", PANE_X + col[2], -122)
    s:SetWidth(col[3])
    if col[1] == "available" then s:SetJustifyH("RIGHT") end
    s:SetText(resultHeads[col[1]])
    shop.resultHead[col[1]] = s
    lists[#lists + 1] = s
  end

  -- Deleting the chosen list takes two presses, as the Sell tab's presets do: the first asks on the button itself,
  -- the second deletes. Any other button cancels it.
  shop.deleteClick = function()
    local list = S.Active()
    if not list then return say("No list to delete.") end
    if not shop.confirmDelete then
      shop.confirmDelete = true
      return say("Press Confirm delete to delete " .. list.name .. " and its " .. #list.items .. " items.")
    end
    shop.confirmDelete, shop.lineOffset, shop.resultOffset, shop.term = false, 0, 0, nil
    local _, said = S.Delete()
    say(said)
  end
  for i = 1, SHOP_ROWS do
    -- A line of the left pane: a list's name, or an item of the chosen list. Its buttons are its children, so they
    -- hide with it.
    local line = CreateFrame("Button", nil, page)
    line:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -ROWS_TOP - (i - 1) * SHOP_ROW_H)
    line:SetSize(PANE_LEFT, SHOP_ROW_H)
    line.fill = line:CreateTexture(nil, "BACKGROUND")
    line.fill:SetAllPoints()
    local hover = line:CreateTexture(nil, "HIGHLIGHT")
    hover:SetAllPoints()
    hover:SetColorTexture(1, 0.83, 0.48, 0.12)
    line.name = words(line, "GameFontHighlight")
    line.name:SetPoint("LEFT", line, "LEFT", 4, 0)
    line.name:SetWordWrap(false)
    line.rename = shopButton(line, "Rename", 58, function()
      local ok, why = S.Rename(shop.nameBox:GetText())
      if ok then shop.nameBox:SetText(""); say("Renamed to " .. S.Active().name .. ".") else say(why) end
    end)
    line.rename:SetPoint("RIGHT", line, "RIGHT", -90, 0)
    line.delete = shopButton(line, "Delete", 86, shop.deleteClick)
    line.delete:SetPoint("RIGHT", line, "RIGHT", 0, 0)
    line.remove = shopButton(line, "Remove", 60, function()
      local entry = line.entry
      if entry and entry.item and S.Remove(entry.item.itemId) then
        say("Removed " .. S.Shown(S.ItemName(entry.item.itemId, entry.item.name) or "the item") .. ".")
      end
    end)
    line.remove:SetPoint("RIGHT", line, "RIGHT", 0, 0)
    -- A click on a list's name chooses it; a click on an item puts it in the search row to change its numbers.
    line:SetScript("OnClick", function()
      local entry = line.entry
      if not entry then return end
      shop.confirmDelete = false
      if entry.item then
        shop.itemBox:SetText(S.ItemName(entry.item.itemId, entry.item.name) or tostring(entry.item.itemId))
        shop.wantBox:SetText(tostring(entry.item.want))
        shop.maxBox:SetText(entry.item.max and E.Coins(entry.item.max) or "")
        shop.editing = true
      else
        S.Select(entry.index)
        shop.term, shop.resultOffset = nil, 0
      end
      T.RefreshShop()
    end)
    line:Hide()
    shop.lines[i] = line
    lists[#lists + 1] = line
    -- A result row: a click opens the item in the house's Buy search; the hover says the rest.
    local result = CreateFrame("Button", nil, page)
    result:SetPoint("TOPLEFT", page, "TOPLEFT", PANE_X, -ROWS_TOP - (i - 1) * SHOP_ROW_H)
    result:SetSize(PANE_RIGHT, SHOP_ROW_H)
    local lit = result:CreateTexture(nil, "HIGHLIGHT")
    lit:SetAllPoints()
    lit:SetColorTexture(1, 0.83, 0.48, 0.12)
    for _, col in ipairs(RESULT_COLUMNS) do
      local s = words(result, "GameFontHighlight")
      s:SetPoint("LEFT", result, "LEFT", col[2], 0)
      s:SetWidth(col[3])
      s:SetWordWrap(false)
      if col[1] == "available" then s:SetJustifyH("RIGHT") end
      result[col[1]] = s
    end
    result:SetScript("OnClick", function()
      if result.item then openInBuy(result.item); T.RefreshShop() end
    end)
    result:SetScript("OnEnter", resultHover)
    result:SetScript("OnLeave", function(self)
      if GameTooltip and GameTooltip:IsOwned(self) then GameTooltip:Hide() end
    end)
    result:Hide()
    shop.results[i] = result
    lists[#lists + 1] = result
  end
  shop.leftEmpty = words(page, "GameFontHighlight")
  shop.leftEmpty:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -ROWS_TOP - 2)
  shop.leftEmpty:SetWidth(280)
  shop.leftEmpty:SetText(LISTS_EMPTY)
  shop.rightEmpty = words(page, "GameFontHighlight")
  shop.rightEmpty:SetPoint("TOPLEFT", page, "TOPLEFT", PANE_X, -ROWS_TOP - 2)
  shop.rightEmpty:SetWidth(440)
  shop.rightEmpty:SetText(SHOP_EMPTY)
  -- Under the lists: a name for New list, or for Rename on the chosen list.
  shop.nameLabel = words(page, "GameFontNormalSmall")
  shop.nameLabel:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -ROWS_TOP - SHOP_ROWS * SHOP_ROW_H - 10)
  shop.nameLabel:SetText("List name")
  shop.nameBox = shopBox(page, 120, 58, -ROWS_TOP - SHOP_ROWS * SHOP_ROW_H - 6)
  if shop.nameBox.SetMaxLetters then shop.nameBox:SetMaxLetters(S.MAX_NAME) end
  shop.newButton = shopButton(page, "New list", 76, function()
    local list, why = S.Create(shop.nameBox:GetText())
    if list then shop.nameBox:SetText(""); shop.lineOffset, shop.resultOffset, shop.term = 0, 0, nil; say("Made " .. list.name .. ".")
    else say(why) end
  end)
  shop.newButton:SetPoint("TOPLEFT", page, "TOPLEFT", 184, -ROWS_TOP - SHOP_ROWS * SHOP_ROW_H - 6)
  -- Under the results: how far the list's search is, and the recipe's costs and profit for a recipe's list.
  shop.footer = words(page, "GameFontHighlight")
  shop.footer:SetPoint("TOPLEFT", page, "TOPLEFT", PANE_X, -ROWS_TOP - SHOP_ROWS * SHOP_ROW_H - 8)
  shop.footer:SetWidth(PANE_RIGHT)
  for _, part in ipairs({ shop.leftEmpty, shop.rightEmpty, shop.nameLabel, shop.nameBox, shop.newButton, shop.footer }) do
    lists[#lists + 1] = part
  end

  -- The planned face: its two views and the way back, then the name line with Previous and Next character.
  local x = 0
  for i, view in ipairs(SHOP_VIEWS) do
    local button = workspaceButton(page)
    button:SetSize(view.width, 20)
    button:SetPoint("TOPLEFT", page, "TOPLEFT", x, -32)
    x = x + view.width + 4
    button.source = view.source
    button.caption:SetText(view.label)
    button:SetText(view.label)
    button:SetScript("OnClick", function()
      S.SetSource(view.source)
      shop.offset = 0
      T.RefreshShop()
    end)
    button:SetScript("OnEnter", function(self)
      if not GameTooltip then return end
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:SetText(view.label)
      GameTooltip:AddLine(view.hover, 1, 1, 1, true)
      GameTooltip:Show()
    end)
    button:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
    shop.views[i] = button
    planned[#planned + 1] = button
  end
  shop.backButton = shopButton(page, "Back to lists", 120, function() S.SetSource("manual") end)
  shop.backButton:SetPoint("TOPLEFT", page, "TOPLEFT", 632, -32)
  shop.listName = words(page, "GameFontNormal")
  shop.listName:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -62)
  shop.listName:SetWidth(460)
  if shop.listName.SetWordWrap then shop.listName:SetWordWrap(false) end
  shop.prevOwner = shopButton(page, "Previous character", 124, function() S.CycleOwner(-1); shop.offset = 0 end)
  shop.prevOwner:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -58)
  shop.nextOwner = shopButton(page, "Next character", 110, function() S.CycleOwner(1); shop.offset = 0 end)
  shop.nextOwner:SetPoint("TOPLEFT", page, "TOPLEFT", 466, -58)
  -- Recipe reagents only: the saved buying plan for this character's recipes, and a search of the next reagent still
  -- needed, with the last full scan's line to their right.
  shop.routeButton = shopButton(page, "Buying plan: buy all", 160, function()
    local CP, plan = E.CraftingPlan, S.PlanView()
    if not (CP and plan) then return end
    if not plan.own then return say("Only " .. planName(plan) .. " can change this buying plan.") end
    CP.SetStrategy(plan.owner, plan.strategy == "cheapest" and "buy" or "cheapest")
  end)
  shop.routeButton:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -84)
  shop.needButton = shopButton(page, "Search next needed", 140, function()
    local plan = S.PlanView(true)
    local row, why = S.NextNeeded(plan)
    if not row then return say(why) end
    if openInBuy({ itemId = row.id, name = row.item, want = row.need, plan = true,
        counted = plan and plan.coverage.counted }) then
      S.Searched(row.id)
    end
  end)
  shop.needButton:SetPoint("TOPLEFT", page, "TOPLEFT", 166, -84)
  shop.scanHeading = words(page, "GameFontHighlight")
  shop.scanHeading:SetPoint("TOPLEFT", page, "TOPLEFT", 316, -88)
  shop.scanHeading:SetPoint("TOPRIGHT", page, "TOPRIGHT", -6, -88)
  shop.scanHeading:SetJustifyH("LEFT")
  shop.scanHeading:SetWordWrap(false)
  for _, part in ipairs({ shop.backButton, shop.listName, shop.prevOwner, shop.nextOwner, shop.routeButton, shop.needButton,
      shop.scanHeading }) do planned[#planned + 1] = part end
  shop.head = {}
  for _, col in ipairs(SHOP_COLUMNS) do
    local s = words(page, "GameFontDisable")
    s:SetPoint("TOPLEFT", page, "TOPLEFT", col[2], -142)
    s:SetWidth(col[3])
    if col[1] ~= "name" then s:SetJustifyH("RIGHT") end
    s:SetText(PLAN_HEADS[col[1]])
    shop.head[col[1]] = s
    planned[#planned + 1] = s
  end
  for i = 1, SHOP_ROWS do
    local line = CreateFrame("Button", nil, page)
    line:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -158 - (i - 1) * SHOP_ROW_H)
    line:SetSize(686, SHOP_ROW_H)
    for _, col in ipairs(SHOP_COLUMNS) do
      local s = words(line, "GameFontHighlight")
      s:SetPoint("LEFT", line, "LEFT", col[2], 0)
      s:SetWidth(col[3])
      if s.SetWordWrap then s:SetWordWrap(false) end
      if col[1] ~= "name" then s:SetJustifyH("RIGHT") end
      line[col[1]] = s
    end
    -- A click on a row puts its last full scan in the line above the table.
    line:SetScript("OnClick", function()
      local item = line.item
      if not item then return end
      shop.quoteItem = item.itemId
      T.RefreshShop()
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
    -- The row's button is its child, so it hides with it.
    line.search = shopButton(line, "Search", 88, function()
      local item = line.item
      if item and openInBuy(item) then S.Searched(item.itemId) end
    end)
    line.search:SetPoint("RIGHT", line, "LEFT", 672, 0)
    line:Hide()
    shop.rows[i] = line
    planned[#planned + 1] = line
  end
  shop.empty = words(page, "GameFontHighlight")
  shop.empty:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -160)
  shop.empty:SetWidth(560)
  shop.up = shopButton(page, "Up", 48, function() shop.offset = math.max(0, shop.offset - SHOP_ROWS) end)
  shop.up:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", -54, 12)
  shop.down = shopButton(page, "Down", 48, function() shop.offset = shop.offset + SHOP_ROWS end)
  shop.down:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", 0, 12)
  for _, part in ipairs({ shop.empty, shop.up, shop.down }) do planned[#planned + 1] = part end

  shop.caps = words(page, "GameFontDisable")
  shop.caps:SetPoint("BOTTOMLEFT", page, "BOTTOMLEFT", 0, 0)
  shop.caps:SetText(S.CAPS .. " Nothing is uploaded, bought or posted for you.")
  shop.message = words(page, "GameFontHighlight")
  shop.message:SetPoint("BOTTOMLEFT", page, "BOTTOMLEFT", 0, 16)
  shop.message:SetWidth(560)
  panel.shop = shop
  S.OnChange = function()
    if panel.mode == "shop" then T.RefreshShop()
    elseif panel.workspaceView == "sniper" then T.Refresh() end
  end
  -- A plan or view change clears a plan's Buy context: its need may no longer be right.
  S.OnInvalidate = function()
    if T.buyContext and T.buyContext.plan then T.buyContext.plan = nil; T.buyContext:Hide() end
    if T.panel and T.panel.mode == "shop" then T.RefreshShop() end
  end
end

--- Opens the Everloot tab on the Shopping list page with the recipe's list chosen, from the profession window's
--- button (S.SearchRecipe made the list active and started its search).
function T.ShowRecipeSearch()
  local shop = T.panel and T.panel.shop
  if not shop then return false end
  E.Shopping.SetSource("manual")
  shop.term, shop.lineOffset, shop.resultOffset = nil, 0, 0
  T.SetMode("shop")
  T.Show()
  return true
end

local function money(copper) return E.Shopping and E.Shopping.Money and E.Shopping.Money(copper) or E.Coins(copper) end

--- Draws the vendor page from the bags as they are now.
function T.RefreshVendor()
  local page = T.panel and T.panel.vendor
  local S = E.SellCheck
  if type(page) ~= "table" or not S then return end
  local found = S.BagCandidates()
  page.offset = math.min(page.offset, math.floor(math.max(#found.rows - 1, 0) / SHOP_ROWS) * SHOP_ROWS)
  for i, line in ipairs(page.rows) do
    local row = found.rows[page.offset + i]
    if row then
      line.name:SetText(itemName(row.itemId))
      line.count:SetText(tostring(row.count))
      line.vendor:SetText(money(row.vendor))
      line.auction:SetText(money(row.auction))
      line.why:SetText(row.reason == "vendor" and "vendor pays more" or "gain under deposit")
      line.why:SetTextColor(unpack(row.reason == "vendor" and WARN or tone("text")))
      line:Show()
    else
      line:Hide()
    end
  end
  page.empty:SetText(found.checking and VENDOR_CHECKING or VENDOR_EMPTY)
  if #found.rows == 0 then page.empty:Show() else page.empty:Hide() end
  if page.offset > 0 then page.up:Show() else page.up:Hide() end
  if page.offset + SHOP_ROWS < #found.rows then page.down:Show() else page.down:Hide() end
  local total = #found.rows > 0 and string.format("Vendoring these brings %s; posting them at market brings %s after the cut.",
    money(found.vendor), money(found.auction)) or ""
  local unpriced = found.unpriced > 0 and string.format("%d other item%s %s no current price here.", found.unpriced,
    found.unpriced == 1 and "" or "s", found.unpriced == 1 and "has" or "have") or ""
  page.total:SetText(total)
  page.unpriced:SetText(unpriced)
end

-- The vendor page: what it lists, the column heads, the rows, the totals, then what it never does.
local function buildVendor(panel)
  local vendor = { offset = 0, rows = {} }
  local page = CreateFrame("Frame", nil, panel)
  page:SetPoint("TOPLEFT", panel, "TOPLEFT", 16, -46)
  page:SetPoint("BOTTOMRIGHT", panel, "BOTTOMRIGHT", -16, 30)
  page:Hide()
  vendor.page = page
  vendor.help = words(page, "GameFontHighlight")
  vendor.help:SetPoint("TOPLEFT", page, "TOPLEFT", 0, 0)
  vendor.help:SetWidth(686)
  vendor.help:SetText(VENDOR_HELP)
  local heads = { name = "Item", count = "Count", vendor = "Vendor pays", auction = "Auction, after cut", why = "Why" }
  for _, col in ipairs(VENDOR_COLUMNS) do
    local s = words(page, "GameFontDisable")
    s:SetPoint("TOPLEFT", page, "TOPLEFT", col[2], -40)
    s:SetWidth(col[3])
    if col[1] ~= "name" and col[1] ~= "why" then s:SetJustifyH("RIGHT") end
    s:SetText(heads[col[1]])
  end
  for i = 1, SHOP_ROWS do
    local line = CreateFrame("Frame", nil, page)
    line:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -56 - (i - 1) * SHOP_ROW_H)
    line:SetSize(686, SHOP_ROW_H)
    for _, col in ipairs(VENDOR_COLUMNS) do
      local s = words(line, "GameFontHighlight")
      s:SetPoint("LEFT", line, "LEFT", col[2], 0)
      s:SetWidth(col[3])
      if s.SetWordWrap then s:SetWordWrap(false) end
      if col[1] ~= "name" and col[1] ~= "why" then s:SetJustifyH("RIGHT") end
      line[col[1]] = s
    end
    vendor.rows[i] = line
  end
  vendor.empty = words(page, "GameFontHighlight")
  vendor.empty:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -58)
  vendor.empty:SetWidth(560)
  vendor.empty:SetText(VENDOR_EMPTY)
  vendor.total = words(page, "GameFontHighlight")
  vendor.total:SetPoint("TOPLEFT", page, "TOPLEFT", 0, -64 - SHOP_ROWS * SHOP_ROW_H)
  vendor.total:SetWidth(600)
  vendor.unpriced = words(page, "GameFontDisable")
  vendor.unpriced:SetPoint("TOPLEFT", vendor.total, "BOTTOMLEFT", 0, -4)
  vendor.caps = words(page, "GameFontDisable")
  vendor.caps:SetPoint("BOTTOMLEFT", page, "BOTTOMLEFT", 0, 0)
  vendor.caps:SetText("A list only: nothing is sold or posted for you. Sell them at any merchant.")
  local function pageButton(label, onClick)
    local b = CreateFrame("Button", nil, page, "UIPanelButtonTemplate")
    b:SetSize(48, 20)
    b:SetText(label)
    b:SetScript("OnClick", function() onClick(); T.RefreshVendor() end)
    return b
  end
  vendor.up = pageButton("Up", function() vendor.offset = math.max(0, vendor.offset - SHOP_ROWS) end)
  vendor.up:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", -54, 12)
  vendor.down = pageButton("Down", function() vendor.offset = vendor.offset + SHOP_ROWS end)
  vendor.down:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", 0, 12)
  panel.vendor = vendor
end

--- Shows the price lookup ("lookup"), the shopping lists ("shop") or the bag items to vendor ("vendor"); each hides
--- what the others show.
function T.SetMode(mode, forSniper)
  local panel = T.panel
  if not (panel and panel.shop) then return end
  local vendor = type(panel.vendor) == "table" and panel.vendor or nil
  if mode ~= "shop" and not (mode == "vendor" and vendor) then mode = "lookup" end
  local shopping = mode == "shop"
  panel.shop.forSniper = shopping and forSniper == true
  panel.lookupModeButton:SetText(panel.shop.forSniper and "Back to Sniper" or "Price lookup")
  panel.mode = mode
  for _, part in ipairs({ panel.scanButton, panel.shareButton, panel.status, panel.footer, panel.lookupLabel, panel.lookup, panel.searchButton, panel.results }) do
    if mode == "lookup" then part:Show() else part:Hide() end
  end
  for _, button in ipairs(panel.workspace or {}) do
    if mode == "lookup" then button:Show() else button:Hide() end
  end
  if vendor then
    if mode == "vendor" then
      vendor.offset = 0
      vendor.page:Show()
      T.RefreshVendor()
    else
      vendor.page:Hide()
    end
  end
  if shopping then
    panel.shop.page:Show()
    T.RefreshShop()
  else
    panel.shop.confirmDelete = false
    panel.shop.page:Hide()
    T.Refresh()
  end
  -- The button for the page on show is the one turned off.
  if mode == "lookup" then panel.lookupModeButton:Disable() else panel.lookupModeButton:Enable() end
  if shopping then panel.modeButton:Disable() else panel.modeButton:Enable() end
  if type(panel.vendorButton) == "table" then
    if mode == "vendor" then panel.vendorButton:Disable() else panel.vendorButton:Enable() end
  end
end

local function action(label, callback, detail) return { text = label, action = callback, detail = detail, listRow = detail ~= nil } end

local function showWorkspace(result)
  result.mixed = true
  render(T.panel, result)
end

function T.ShowDetails(id, days)
  local panel, M = T.panel, E.AuctionMarket
  if not panel or not M then return end
  panel.workspaceView = "details"
  if panel.detailItem ~= id then panel.detailDays, panel.workspaceNotice = 7, false end
  panel.detailItem = id
  panel.detailDays = days or panel.detailDays or 7
  local details = M.Details(id, panel.detailDays)
  panel.detailPending = details.pending and id or false
  local name = E.Shopping.ItemName(id)
  table.insert(details.lines, 1, action("Open in Buy", function()
    local ok = openInBuy({ itemId = id, name = name, want = 1 })
    if not ok then panel.workspaceNotice = E.Shopping.message or "Buy is unavailable."; T.Refresh() end
  end))
  local sell = AuctionHouseFrameDisplayMode and AuctionHouseFrameDisplayMode.ItemSell
  if sell and type(T.house.SetDisplayMode) == "function" then
    table.insert(details.lines, 2, action("Open Blizzard Sell", function()
      if pcall(T.house.SetDisplayMode, T.house, sell) then T.Hide() end
    end))
  end
  if details.publicHistory then
    local nextDays = panel.detailDays == 7 and 30 or 7
    table.insert(details.lines, 2, action("Show " .. nextDays .. "-day public price history", function() T.ShowDetails(id, nextDays) end))
  end
  showWorkspace(details)
end

local function showMarket()
  local panel = T.panel
  local filter = panel.marketCategory
  if panel.marketList then
    local tiles, status, comparison, total = E.AuctionMarket.Top(nil, panel.marketQuery or "", panel.marketOrder)
    panel.marketVerifying = status == "verifying"
    local title = "Market table · " .. (E:MarketHouse() or "Auction House")
    if not tiles then
      return showWorkspace({ item = title, lines = { { text = status == "verifying" and "Checking the market price file…"
        or "No shared prices for this auction house. Refresh prices in Everloot Desktop, then reload." } } })
    end
    local lines = { { text = "Every item with listings recorded for this house, sorted by listed units or lowest ask. Click an item for its history." },
      action(panel.marketOrder == "ask" and "Sort by listed units" or "Sort by lowest ask", function()
        panel.marketOrder = panel.marketOrder == "ask" and "quantity" or "ask"
        showMarket()
      end) }
    if #tiles == 0 then
      local query = panel.marketQuery or ""
      lines[3] = { text = query == "" and "No listings recorded for this house yet."
        or ("No matching items for \"" .. query:gsub("|", "||") .. "\" in this house's snapshot.") }
    end
    for _, item in ipairs(tiles) do
      local ask = item.ask and E.PriceCoinIcons(item.ask) or "No ask"
      local change = item.change and string.format("%+.1f%%", item.change) or "unavailable"
      local date = (E.ShortDay(item.day) or item.day) .. (item.stale and " (old)" or "")
      local detail = table.concat({ E.ListedCount(item.quantity) .. " listed", ask, change, date }, " · ")
      lines[#lines + 1] = action(item.name, function() T.ShowDetails(item.id) end, detail)
    end
    local guide = "Units listed · Lowest ask each · Change " .. comparison .. " · Snapshot date"
    if total > #tiles then guide = guide .. " · " .. #tiles .. " of " .. total end
    return showWorkspace({ item = title, realm = E.CurrentAuctionMarket(), guide = guide, lines = lines })
  end
  local tiles, status, comparison = E.AuctionMarket.Top(filter)
  if filter and status == "ready" and #tiles == 0 then
    panel.marketCategory, filter = nil, nil
    tiles, status, comparison = E.AuctionMarket.Top()
  end
  panel.marketVerifying = status == "verifying"
  if not tiles or #tiles == 0 then
    local message = status == "verifying" and "Checking the market price file…"
      or "No shared prices for this auction house. Choose Refresh prices in Everloot Desktop, then type /reload in WoW."
    return showWorkspace({ message = message })
  end
  local title = filter and filter:gsub("|", "||") or "Market · " .. (E:MarketHouse() or "Auction House")
  showWorkspace({ item = title, realm = E.CurrentAuctionMarket(), tiles = tiles, filtered = filter ~= nil,
    guide = (filter and "Most listed items" or "Select a category") .. " · Size by listed quantity · Price change " .. comparison })
end

local function submitLookup(value)
  local panel = T.panel
  if panel and panel.workspaceView == "market" and panel.marketList then
    panel.marketQuery = value
    showMarket()
  else T.ShowResult(value) end
end

local function showOwned()
  local rows, complete = E.AuctionMarket.Owned()
  local lines = { action("Refresh listings", function() T.ShowWorkspace("owned", true) end) }
  local mode = AuctionHouseFrameDisplayMode and AuctionHouseFrameDisplayMode.Auctions
  if mode and type(T.house.SetDisplayMode) == "function" then
    lines[#lines + 1] = action("Manage in Blizzard Auctions", function()
      if pcall(T.house.SetDisplayMode, T.house, mode) then T.Hide() end
    end)
  end
  if not rows then lines[#lines + 1] = { text = "Your listings could not be read." }
  elseif complete ~= true then lines[#lines + 1] = { text = "Listings may be incomplete. Refresh to ask WoW for the current list." }
  elseif #rows == 0 then lines[#lines + 1] = { text = "This character has no active listings." } end
  local expires = math.huge
  for _, row in ipairs(rows or {}) do
    local duration = row.seconds and (row.seconds < 3600 and math.floor(row.seconds / 60) .. " min" or math.ceil(row.seconds / 3600) .. " h") or "time unknown"
    local total = row.buyout and row.buyout > 0 and E.Coins(row.buyout) or "bid only"
    local expiring = row.seconds and row.seconds < 3600 and " · expiring" or ""
    local label = E.Shopping.Shown(row.name) .. " ×" .. row.quantity
    lines[#lines + 1] = action(label, function() T.ShowDetails(row.id) end, total .. "   |cffc7b696" .. duration .. expiring .. "|r")
    if row.competition then
      expires = math.min(expires, row.competition.at + 60)
      local low = row.competition.minimum
      if low then
        local label = row.unit == low and "Matches lowest competing ask" or
          (row.unit > low and "Above lowest competing ask" or "Below lowest competing ask")
        lines[#lines + 1] = { left = label, right = E.PriceCoinIcons(math.ceil(low)) .. " each" }
      else
        lines[#lines + 1] = { text = "No competing buyouts in the selected Buy results." }
      end
    end
  end
  T.panel.ownedExpires = expires
  if T.panel.ownedNote then lines[#lines + 1] = { text = T.panel.ownedNote } end
  showWorkspace({ item = "My Auctions · this character", lines = lines })
end

local function showSniper()
  local S, M = E.Shopping, E.AuctionMarket
  local expires = math.huge
  local rows = M.Sniper()
  local lines = { action("Add a price target", function()
    local shop = T.panel.shop
    S.SetSource("manual")
    S.message = nil
    shop.itemBox:SetText(""); shop.wantBox:SetText(""); shop.maxBox:SetText("")
    shop.editing = false
    T.SetMode("shop", true)
    shop.itemBox:SetFocus()
  end) }
  if #rows == 0 then lines[#lines + 1] = { text = "No targets yet. Add an item and the most you'd pay per unit." } end
  if S.message then lines[#lines + 1] = { text = S.message } end
  for _, row in ipairs(rows) do
    local item, found = row.target, row.found
    if found then expires = math.min(expires, found.at + 60) end
    local name = S.Shown(S.ItemName(item.itemId, item.name) or M.Name(item.itemId))
    local quote = found and (found.min and (" · lowest " .. E.Coins(found.min)
      .. (row.match and " (at or under cap)" or " (over cap)")) or " · no buyout found") or " · press Check for a quote"
    lines[#lines + 1] = { text = name .. " · want " .. item.want .. " · max " .. E.Coins(item.max) .. quote }
    local watch = S.ScanAlert(item)
    if watch then
      expires = math.min(expires, watch.at + S.WATCH_AGE)
      lines[#lines + 1] = { text = "Your " .. (E:MarketHouse() and (E:MarketHouse() .. " ") or "") .. "scan at "
        .. date("!%H:%M", watch.at) .. " UTC met your cap: lowest " .. E.Coins(watch.price)
        .. " per unit. Press Check to see if it is still listed. Kept for an hour after the scan." }
    end
    if row.book then
      expires = math.min(expires, row.book.at + 60)
      lines[#lines + 1] = { text = (row.cap and capQuoteText(item, row.cap)
        or (row.under .. " units at or below your cap · selected variant")) }
    end
    lines[#lines + 1] = action("Check " .. name, function()
      S.SetSource("manual")
      S.Search(item.itemId, item.name)
      showSniper()
    end)
    if row.match then lines[#lines + 1] = action("Open " .. name .. " in Buy", function() openInBuy(item) end) end
  end
  T.panel.sniperMessage = S.message
  T.panel.sniperWatchRevision = S.watchRevision
  T.panel.sniperExpires = expires
  showWorkspace({ item = "Sniper · watched prices", lines = lines })
end

-- Deals: the scan's items well under this house's market value, the deepest discount first, with the Market
-- treemap's categories to narrow them. At most DEALS_SHOWN rows; each offers the same Buy handoff as Sniper.
local DEALS_SHOWN = 30
-- The page's two lists; Vendor is deallists.lua's.
local DEAL_LISTS = { { "market", "Under market" }, { "vendor", "Vendor" } }
local showDeals

local function dealSwitches(lines)
  local panel = T.panel
  for _, list in ipairs(DEAL_LISTS) do
    if list[1] ~= (panel.dealsList or "market") then
      lines[#lines + 1] = action("Show list: " .. list[2], function() panel.dealsList = list[1]; showDeals() end)
    end
  end
end

local function showDealList()
  local panel, S = T.panel, E.Shopping
  local page = E.DealLists.Page({
    action = action,
    buy = function(row)
      if not openInBuy({ itemId = row.id, name = E.AuctionMarket.Name(row.id), want = 1 }) then
        panel.workspaceNotice = S.message or "Buy is unavailable."
        T.Refresh()
      end
    end,
    redraw = function() showDeals() end,
  })
  panel.dealsStamp = page.stamp
  local lines = {}
  dealSwitches(lines)
  for _, line in ipairs(page.lines) do lines[#lines + 1] = line end
  page.lines = lines
  showWorkspace(page)
end

function showDeals()
  local panel, M, S = T.panel, E.AuctionMarket, E.Shopping
  if panel.dealsList == "vendor" then return showDealList() end
  local filter = panel.dealsCategory
  local rows, own, cut, categories = M.Deals(filter)
  if rows and filter and #rows == 0 then
    panel.dealsCategory, filter = nil, nil
    rows, own, cut, categories = M.Deals()
  end
  local lines = {}
  dealSwitches(lines)
  if not own then
    lines[#lines + 1] = { text = "Scan this auction house first. Deals compares the buyouts in your latest scan with Everloot's market value for this house." }
    return showWorkspace({ item = "Deals", lines = lines })
  end
  local guide = string.format("%d%% or more under market value · %s or more saved after the %d%% cut · %s %s",
    math.floor(M.DEALS_UNDER * 100 + 0.5), E.Coins(M.DEALS_FLOOR), math.floor(cut * 100 + 0.5),
    own.partial and "partial sample, not a full scan," or "your scan", date("%H:%M", own.at))
  if filter then
    lines[#lines + 1] = action("All categories", function() panel.dealsCategory = nil; showDeals() end)
  elseif #categories > 1 then
    for _, category in ipairs(categories) do
      lines[#lines + 1] = action(category.name:gsub("|", "||") .. " · " .. category.count, function()
        panel.dealsCategory = category.name
        showDeals()
      end)
    end
  end
  if #rows == 0 then
    lines[#lines + 1] = { text = "No deals in this scan. Only items with a current Everloot market value for this house are compared." }
  end
  for i = 1, math.min(#rows, DEALS_SHOWN) do
    local row = rows[i]
    local name = S.Shown(row.name)
    lines[#lines + 1] = { text = string.format("%s · %d%% under · %s each, market %s · you save %s each after the cut · %d %s, %s",
      name, math.floor(row.discount * 100), E.Coins(row.min), E.Coins(row.market), E.Coins(row.save),
      row.reporters, row.reporters == 1 and "reporter" or "reporters", E.ShortDay(row.day) or row.day) }
    lines[#lines + 1] = action("Open " .. name .. " in Buy", function()
      if not openInBuy({ itemId = row.id, name = row.name, want = 1 }) then
        panel.workspaceNotice = S.message or "Buy is unavailable."
        T.Refresh()
      end
    end)
  end
  if #rows > DEALS_SHOWN then
    lines[#lines + 1] = { text = string.format("Showing the first %d of %d deals.", DEALS_SHOWN, #rows) }
  end
  lines[#lines + 1] = { text = "Buyouts are asking prices from your scan; they may be gone. Nothing is bought for you." }
  local title = "Deals · " .. (filter and filter:gsub("|", "||") or (E:MarketHouse() or "Auction House"))
  showWorkspace({ item = title, guide = guide, lines = lines })
end

--- Opens the Deals page, for /everloot deals: only at an open auction house with the Deals switch on.
function T.OpenDeals()
  if EverlootDB.deals == false then
    return print("Everloot: Deals is off. /everloot deals on, then /reload, turns it on.")
  end
  if not (E.auctionHouseOpen and T.panel and T.panel.workspace) then
    return print("Everloot: open the auction house, then choose Deals in the Everloot tab.")
  end
  if T.panel.mode == "shop" then T.SetMode("lookup") end
  T.Show()
  T.ShowWorkspace("deals")
end

local function showLedger()
  local L, key = E.Ledger, E.CharacterKey()
  local now = time()
  local sales = L and key and L.SalesByItem({ key }, now - 86400, now) or {}
  local summary = L and key and L.Summary({ key }, now - 86400, now)
  local lines, units, count, total = {}, 0, 0, 0
  for _, sale in ipairs(sales) do
    units, count, total = units + sale.count, count + sale.sales, total + sale.total
    lines[#lines + 1] = { left = E.Shopping.Shown(sale.itemName) .. " · " .. sale.count .. (sale.count == 1 and " unit" or " units")
      .. " · " .. sale.sales .. (sale.sales == 1 and " sale" or " sales"),
      right = E.PriceCoinIcons(sale.total) }
  end
  table.insert(lines, 1, { text = count > 0 and string.format("%d units in %d confirmed sales · %s received after AH cut", units, count, E.Coins(total))
    or "No confirmed sales for this character in the last 24 hours." })
  for _, category in ipairs(summary and summary.categories or {}) do
    if category.category == "auction_spend" then
      table.insert(lines, 2, { left = "Auction purchases · " .. category.events .. " recorded", right = E.PriceCoinIcons(category.copper) })
    end
  end
  if E.Window and E.Window.Open then
    lines[#lines + 1] = action("Open Gold ledger", function() E.Window.Open("gold") end)
  end
  showWorkspace({ item = "Ledger · your last 24 hours", lines = lines })
end

function T.ShowWorkspace(view, refresh)
  local panel = T.panel
  if not (panel and panel.workspace) then return end
  panel.workspaceView = view
  panel.workspaceNotice = false
  if view == "market" then
    panel.marketCategory = refresh
    showMarket()
  elseif view == "owned" then
    if refresh then panel.ownedNote = E.AuctionMarket.RefreshOwned() end
    showOwned()
  elseif view == "sniper" then showSniper()
  elseif view == "deals" then showDeals()
  elseif view == "ledger" then showLedger() end
end

--- Looks up what the player typed and shows it in the panel.
function T.ShowResult(text)
  if not T.panel then return end
  T.panel.workspaceNotice = false
  local id = T.panel.workspace and E.ItemIdFrom(text)
  if id then return T.ShowDetails(id) end
  T.panel.workspaceView = false
  local result = T.Result(text)
  if T.panel.workspace then
    for _, line in ipairs(result.lines or {}) do
      if line.itemId then line.action = function() T.ShowDetails(line.itemId) end end
    end
  end
  render(T.panel, result)
end

function T.Refresh()
  if T.panel and T.panel.status then
    local lines = T.StatusLines()
    -- With scans off the tab still works; the line beside the Scan button says so and how to turn them on.
    T.panel.status:SetText(E:IsEnabled("auctions") and lines[1]
      or "Auction scans are off. Turn them on in Settings, Auction scans, or with /everloot auctions on.")
    T.panel.footer:SetText(lines[2] or T.panel.workspaceNotice or "Prices from scans appear in your tooltips.")
    local own = E:OwnScan(E.CurrentAuctionMarket(), nil, true, true)
    T.panel.shareButton:SetEnabled(E.auctionSamplePending == true or (own ~= nil and own.at >= sessionStart))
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
  if T.panel and T.panel.mode == "vendor" then T.RefreshVendor() end
  if T.panel and T.panel.mode == "lookup" and T.panel:IsShown() then
    local panel = T.panel
    if panel.workspaceView == "market" and panel.marketVerifying then showMarket() end
    if panel.workspaceView == "details" and panel.detailPending then T.ShowDetails(panel.detailPending) end
    -- The Vendor list is read a few items per frame while it is open, and redrawn when it changes.
    if panel.workspaceView == "deals" and panel.dealsList == "vendor"
        and E.DealLists.State().stamp ~= panel.dealsStamp then showDeals() end
    if panel.workspaceView == "owned" and time() > panel.ownedExpires then showOwned() end
    if panel.workspaceView == "sniper" and (panel.sniperMessage ~= E.Shopping.message
        or panel.sniperWatchRevision ~= E.Shopping.watchRevision or time() > panel.sniperExpires) then showSniper() end
  end
end

function T.Show()
  if not T.panel then return end
  if T.buyContext then T.buyContext:Hide() end
  -- Blizzard disables the selected tab. Let a click on it dismiss our overlay without
  -- changing its selected display mode or enabling a tab disabled for another reason.
  local tabs = T.house and T.house.Tabs
  local native = type(tabs) == "table" and tabs[T.house.selectedTab]
  if not (frameLike(native) and type(native.IsEnabled) == "function") then native = nil end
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
  if T.panel.workspaceView == "market" and T.panel.mode ~= "shop" then showMarket() end
  layout(T.panel)
  T.Refresh()
end

function T.OpenLevelingShopping()
  if not E.auctionHouseOpen or not T.panel then return end
  T.SetMode("shop")
  T.Show()
end

function T.Hide(leaveOtherTabSelected)
  local shown = T.panel and T.panel:IsShown()
  if T.panel then T.panel:Hide() end
  if T.buyContext then T.buyContext:Hide() end
  for frame, level in pairs(T.lifted or {}) do frame:SetFrameLevel(level) end
  T.lifted = nil
  if shown and PanelTemplates_DeselectTab then pcall(PanelTemplates_DeselectTab, T.tab) end
  local native = T.returnTab
  T.returnTab = nil
  if leaveOtherTabSelected then return end
  local tabs = T.house and T.house.Tabs
  local selected = type(tabs) == "table" and tabs[T.house.selectedTab]
  if not frameLike(selected) then selected = nil end
  if shown and selected and not selected.isDisabled and PanelTemplates_SelectTab then pcall(PanelTemplates_SelectTab, selected) end
  if native and selected == native and not native.isDisabled then native:Disable() end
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
    submitLookup(self:GetText())
    self:ClearFocus()
  end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  panel.lookup = box
  local search = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
  search:SetSize(80, 22)
  search:SetPoint("LEFT", box, "RIGHT", 8, 0)
  search:SetText("Search")
  search:SetScript("OnClick", function() submitLookup(box:GetText()); box:ClearFocus() end)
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
  panel.workspace, panel.workspaceView, panel.workspaceNotice, panel.marketTiles, panel.ownedNote = false, false, false, false, false
  panel.marketBack, panel.marketGuide, panel.marketToggle = false, false, false
  panel.marketList, panel.marketQuery, panel.marketOrder = false, "", "quantity"
  if E.AuctionMarket and E.Shopping then
    panel.workspace = {}
    panel.workspaceView = "market"
    panel.dealsList = "market"
    panel.marketGuide = words(content, "GameFontDisable")
    panel.marketGuide:Hide()
    panel.marketBack = workspaceButton(content)
    panel.marketBack:SetSize(112, 20)
    panel.marketBack:SetText("All categories")
    panel.marketBack.caption:SetText("All categories")
    panel.marketBack:SetScript("OnClick", function() T.ShowWorkspace("market") end)
    panel.marketBack:Hide()
    panel.marketToggle = workspaceButton(content)
    panel.marketToggle:SetSize(86, 20)
    panel.marketToggle:SetPoint("TOPRIGHT", content, "TOPRIGHT", -PAD, -PAD)
    panel.marketToggle:SetScript("OnClick", function()
      panel.marketList = not panel.marketList
      box:SetText(panel.marketList and (panel.marketQuery or "") or "")
      T.ShowWorkspace("market", panel.marketCategory)
    end)
    panel.marketToggle:Hide()
    local views = { { "market", "Market" }, { "owned", "My Auctions" }, { "sniper", "Sniper" } }
    if EverlootDB.deals ~= false then views[#views + 1] = { "deals", "Deals" } end
    views[#views + 1] = { "ledger", "Ledger" }
    for _, view in ipairs(views) do
      local button = workspaceButton(panel)
      button.view = view[1]
      button:SetSize(MODE_WIDTH, 20)
      button:SetText(view[2])
      button.caption:SetText(view[2])
      button:SetScript("OnClick", function() T.ShowWorkspace(button.view) end)
      panel.workspace[#panel.workspace + 1] = button
    end
    local events = CreateFrame("Frame", nil, panel)
    panel.workspaceEvents = events
    for _, event in ipairs({ "OWNED_AUCTIONS_UPDATED", "AUCTION_HOUSE_CLOSED", "ITEM_SEARCH_RESULTS_UPDATED",
        "ITEM_SEARCH_RESULTS_ADDED", "COMMODITY_SEARCH_RESULTS_UPDATED", "COMMODITY_SEARCH_RESULTS_ADDED" }) do
      pcall(events.RegisterEvent, events, event)
    end
    events:SetScript("OnEvent", function(_, event, key)
      if event == "AUCTION_HOUSE_CLOSED" then E.AuctionMarket.ClearDepth(); return end
      if event == "OWNED_AUCTIONS_UPDATED" then panel.ownedNote = false
      else E.AuctionMarket.RecordDepth(house, event:sub(1, 9) == "COMMODITY", key) end
      if panel:IsShown() and panel.mode ~= "shop" then
        if panel.workspaceView == "owned" then showOwned()
        elseif panel.workspaceView == "sniper" and event ~= "OWNED_AUCTIONS_UPDATED" then showSniper() end
      end
    end)
  end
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
    -- The bag items this house pays less for than a vendor, when the sell check's file is loaded.
    if E.SellCheck and E.SellCheck.BagCandidates then
      buildVendor(panel)
      panel.vendorButton = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
      panel.vendorButton:SetSize(MODE_WIDTH, 22)
      panel.vendorButton:SetPoint("RIGHT", panel.lookupModeButton, "LEFT", -4, 0)
      panel.vendorButton:SetText("Vendor these")
      panel.vendorButton:SetScript("OnClick", function() T.SetMode("vendor") end)
    end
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

local function scaleOf(frame)
  return frame and frame.GetEffectiveScale and frame:GetEffectiveScale() or 1
end

local function setupTabPlacement(house, tab)
  local watched = setmetatable({}, { __mode = "k" })
  local point, relative, x, y
  local function place(nextPoint, nextRelative, nextX, nextY)
    if point == nextPoint and relative == nextRelative and x == nextX and y == nextY then return end
    point, relative, x, y = nextPoint, nextRelative, nextX, nextY
    tab:ClearAllPoints()
    tab:SetPoint(point, house, relative, x, y)
  end
  local function watch(other, standalone)
    if watched[other] or not other.HookScript then return end
    other:HookScript("OnClick", function() T.Hide(standalone) end)
    watched[other] = true
  end
  local function refresh()
    local tabs = type(house.Tabs) == "table" and house.Tabs or {}
    local registered = {}
    local first
    for _, other in ipairs(tabs) do
      if other ~= tab and frameLike(other) then
        registered[other] = true
        watch(other, false)
        if not first and other:IsShown() and other:GetBottom() and other:GetTop() and other:GetLeft() then first = other end
      end
    end
    local houseLeft, houseRight, houseBottom = house:GetLeft(), house:GetRight(), house:GetBottom()
    if not (first and houseLeft and houseRight and houseBottom) then return end

    local houseScale = scaleOf(house)
    local firstScale = scaleOf(first) / houseScale
    local start, bottom = first:GetLeft() * firstScale, first:GetBottom() * firstScale
    local top = first:GetTop() * firstScale
    local screenScale = scaleOf(UIParent) / houseScale
    local screenRight = UIParent and UIParent:GetRight()
    -- The row may run past the house's right edge, as the tabs other addons hang there do (Waylaid Auction Helper
    -- anchors after the last registered tab with no limit): only the screen's edge ends it. A tab past the
    -- house's edge is still on screen; one on a second row under the window sits behind other addons' panels.
    local limit = screenRight and screenRight * screenScale or houseRight
    local occupied, lowest = {}, bottom
    local function placed(kind)
      if T.placement == kind then return end
      T.placement = kind
      note("ready; tab: " .. PLACEMENT[kind])
    end
    local function include(other, standalone)
      if other == tab or not frameLike(other) or not other:IsShown() then return end
      local left, right, base, ceiling = other:GetLeft(), other:GetRight(), other:GetBottom(), other:GetTop()
      if not (left and right and base and ceiling) then return end
      local ratio = scaleOf(other) / houseScale
      left, right, base = left * ratio, right * ratio, base * ratio
      if base < top - 4 and ceiling * ratio > bottom + 4 then
        occupied[#occupied + 1] = { left = left, right = right }
        if standalone then watch(other, true) end
      end
      if left < limit and right > start and base <= bottom then lowest = math.min(lowest, base) end
    end
    for _, other in ipairs(tabs) do include(other, false) end
    for _, child in ipairs({ house:GetChildren() }) do
      if child ~= tab and not registered[child] and child:GetObjectType() == "Button" and child:GetText() then
        include(child, true)
      end
    end
    table.sort(occupied, function(a, b) return a.left < b.left end)
    local nextX, width = start, tab:GetWidth()
    for _, span in ipairs(occupied) do
      if nextX + width + TAB_GAP <= span.left then break end
      if nextX < span.right + TAB_GAP then nextX = span.right + TAB_GAP end
    end
    if nextX + width <= limit then
      place("BOTTOMLEFT", "BOTTOMLEFT", nextX - houseLeft, bottom - houseBottom)
      placed("row")
    else
      local screenBottom = UIParent and UIParent:GetBottom()
      if screenBottom and lowest - TAB_GAP - tab:GetHeight() < screenBottom * screenScale then
        place("BOTTOMLEFT", "TOPLEFT", start - houseLeft, TAB_GAP)
        placed("above")
      else
        place("TOPLEFT", "BOTTOMLEFT", start - houseLeft, lowest - houseBottom - TAB_GAP)
        placed("below")
      end
    end
  end
  local elapsed = 0
  tab:SetScript("OnUpdate", function(_, dt)
    if not E.auctionHouseOpen then return end
    elapsed = elapsed + dt
    if elapsed >= 0.25 then elapsed = 0; refresh() end
  end)
  refresh()
  return refresh
end

-- A way in that does not depend on the tab row: an Everloot button beside the house's close button, one level
-- above it (Forever draws the title art at fixed high levels, so a plain child at the house's level is painted
-- under it). It toggles the page like the tab; when the page could not be built it says why instead.
local function ensureHeader(house)
  if T.header then
    if T.header.Show then T.header:Show() end
    return T.header
  end
  local ok, button = pcall(CreateFrame, "Button", "EverlootAuctionHeaderButton", house, "UIPanelButtonTemplate")
  if not ok or type(button) ~= "table" then return nil end
  button:SetSize(80, 22)
  button:SetText("Everloot")
  local close = house.CloseButton
  -- A mock or another addon's close button may answer GetFrameLevel with nothing: one value, never zero.
  local closeLevel = type(close) == "table" and type(close.GetFrameLevel) == "function" and tonumber((close:GetFrameLevel()))
  if closeLevel then
    button:SetPoint("RIGHT", close, "LEFT", -4, 0)
    button:SetFrameLevel(closeLevel + 1)
  else
    button:SetPoint("TOPRIGHT", house, "TOPRIGHT", -36, -6)
    local base = type(house.GetFrameLevel) == "function" and tonumber((house:GetFrameLevel()))
    if base then button:SetFrameLevel(base + 510) end
  end
  local notice = words(house, "GameFontHighlightSmall")
  notice:SetPoint("TOPRIGHT", button, "BOTTOMRIGHT", 0, -4)
  notice:SetWidth(420)
  notice:SetJustifyH("RIGHT")
  notice:Hide()
  button:SetScript("OnClick", function()
    if T.panel and not T.failed then
      notice:Hide()
      if T.panel:IsShown() then T.Hide() else T.Show() end
      return
    end
    notice:SetText("Everloot could not build its auction house page: " .. reasonOf(T.failureReason)
      .. ". /everloot status has the details.")
    notice:Show()
  end)
  button:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, "ANCHOR_LEFT")
    GameTooltip:AddLine("Everloot")
    GameTooltip:AddLine("Price lookup, shopping lists, Market, Deals and Vendor these, the same page the Everloot tab opens.", 1, 1, 1, true)
    GameTooltip:Show()
  end)
  button:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
  T.header, T.notice = button, notice
  return button
end

--- The house closed: the notice goes, and a failed attach gets one more try next time (a frame another addon had
--- not built yet when the house first opened is the usual cause).
function T.HouseClosed()
  if T.notice then T.notice:Hide() end
  if T.failed and not T.retried then T.failed, T.retried = nil, true end
end

--- Adds the tab and its panel to the auction house window, once. Returns false when it cannot.
function T.Attach(house)
  if not house then return false end
  ensureHeader(house)
  if T.tab then T.PlaceTab(); return true end
  if T.failed then return false end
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
    local last
    for i = #tabs, 1, -1 do
      if frameLike(tabs[i]) then last = tabs[i]; break end
    end
    if last then tab:SetPoint("BOTTOMLEFT", last, "BOTTOMRIGHT", TAB_GAP, 0)
    else tab:SetPoint("TOPLEFT", house, "BOTTOMLEFT", 20, 2) end
    local width = tab.GetWidth and tab:GetWidth()
    if type(width) ~= "number" or width < 60 then tab:SetSize(100, 24) end
    local height = last and type(last.GetHeight) == "function" and last:GetHeight()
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
    T.PlaceTab = setupTabPlacement(house, tab)
    hookLinks()
  end)
  if not built then
    tab:Hide()
    T.failed, T.failureReason = true, tostring(why)
    if T.panel then T.panel:Hide() end
    note("tab failed: " .. reasonOf(why) .. "; header button only")
    return false
  end
  T.tab, T.house = tab, house
  if not T.placement then note("ready; tab: attached") end
  if E.AuctionMarket then
    local commodity = house.CommoditiesBuyFrame
    local display = type(commodity) == "table" and commodity.BuyDisplay
    local item = house.ItemBuyFrame
    if type(display) == "table" then pcall(attachBuySummary, house, display, display.BuyButton, true) end
    if type(item) == "table" then pcall(attachBuySummary, house, item, item.BackButton, false) end
  end
  return true
end
