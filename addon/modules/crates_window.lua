-- The Waylaid Crates window: the crates in the bags, and for one crate what each of its material bundles costs here.
-- crates.lua reads the crates, bags and prices of the moment. This only shows them.
local E = Everloot
local K = E.Crates
local V = {}
E.CratesView = V

local WIDTH, HEIGHT, PAGE, ROW = 600, 500, 6, 48
local frame, result, picked, offset
local dirty, stamp = false, nil

local STATE = {
  loading = "Loading: the game has not sent this crate's text yet.",
  failed = "The game could not load this crate's text. Press Refresh to ask again.",
  empty = "The game has no text for this crate right now.",
  none = "No material list yet. Once the game gives this crate a list, its bundles show here.",
  missing = "This client does not give a crate's text to addons.",
}

local UNNAMED = "The game could not load some items in your bags. Press Refresh to ask again."

-- Text from the game, shown as it is and never as a colour or picture code.
local function safe(text) return (tostring(text):gsub("|", "||")) end

local function current()
  for _, crate in ipairs(result and result.crates or {}) do if crate.id == picked then return crate end end
end

local function bundleName(b) return b.count and (b.count .. " " .. safe(b.name)) or "Not readable" end

local function cheapestText(crate)
  if crate.unread then return "A line could not be read, so no bundle is marked as cheapest." end
  if crate.checking then return "Cheapest bundle: unknown. Price data is still being checked." end
  if not crate.cheapest then return "No bundle has a current price." end
  return (crate.somePriced and "Cheapest of the bundles with a price: " or "Cheapest bundle: ")
    .. bundleName(crate.cheapest) .. ", " .. E.Coins(crate.cheapest.full)
end

local function finishText(crate)
  local b = crate.finish
  if not b or b == crate.cheapest then return nil end
  return (crate.someFinish and "Least to finish from your bags, of the bundles with a price: " or "Least to finish from your bags: ")
    .. bundleName(b) .. ", " .. (b.finish == 0 and "nothing missing" or (E.Coins(b.finish) .. " for the missing " .. b.missing))
end

local function bagsText(b)
  if not b.have then return "In bags: unknown" end
  return b.have .. " in bags, " .. (b.missing == 0 and "none missing" or (b.missing .. " missing"))
end

local function headText(crate)
  if crate.state ~= "list" then return STATE[crate.state] end
  local lines = { "Any one bundle fills the crate." .. (crate.held > 1 and (" You hold " .. crate.held .. "; the figures are for one.") or "") }
  lines[#lines + 1] = cheapestText(crate)
  lines[#lines + 1] = finishText(crate)
  return table.concat(lines, "\n")
end

local function noteText(crate)
  local notes = {}
  if crate then
    if #crate.notes > 0 then notes[1] = "The crate also says: " .. safe(table.concat(crate.notes, " ")) end
    notes[#notes + 1] = "Merchant's Favor: Unknown. Coin: Unknown. The client does not report them for a crate."
  end
  notes[#notes + 1] = "Estimates: one unit's price at the " .. (result.house or "unknown") .. " house times the count. Buying many can cost more."
  notes[#notes + 1] = "Unconfirmed: materials are matched by name among the items Everloot has seen."
  if #result.crates > 1 then notes[#notes + 1] = "Every crate counts the same bags." end
  if result.waiting then notes[#notes + 1] = "Price data is still being checked." end
  if result.pending then notes[#notes + 1] = "Some items in your bags are still loading." end
  if result.unnamed then notes[#notes + 1] = UNNAMED end
  return table.concat(notes, " ")
end

local function draw(message)
  local crate = current()
  local list = crate and crate.bundles or result and result.crates or {}
  local pages = math.max(1, math.ceil(#list / PAGE))
  offset = math.max(0, math.min(offset, pages - 1))
  local first = offset * PAGE
  frame.title:SetText(crate and safe(crate.name) or "Waylaid Crates")
  if crate then frame.head:SetText(headText(crate))
  else
    frame.head:SetText(message or (#list > 0 and "Pick a crate to see what each of its material bundles costs here."
      or result.pending and "Some items in your bags are still loading. This page fills in by itself."
      or result.unnamed and UNNAMED
      or "No Waylaid Crate in this character's bags. Put one in your bags, and it shows up here."))
  end
  frame.note:SetText(result and #result.crates > 0 and noteText(crate) or "")
  for i, row in ipairs(frame.rows) do
    local entry = list[first + i]
    row.entry = entry
    row:SetShown(entry ~= nil)
    if entry and crate then
      local best = entry == crate.cheapest
      row.name:SetText(bundleName(entry) .. (best and (crate.somePriced and "  (cheapest with a price)" or "  (cheapest)") or ""))
      if best then row.name:SetTextColor(.55, .92, .62) else row.name:SetTextColor(1, 1, 1) end
      row.sub:SetText(entry.count and bagsText(entry) or ("The crate says: " .. safe(entry.text)))
      row.info:SetText(entry.unit and (E.Coins(entry.unit) .. " each, " .. entry.label) or entry.why or "")
      row.full:SetText(entry.full and E.Coins(entry.full) or "Unknown")
      row.rest:SetText(entry.finish and (entry.finish == 0 and "nothing missing" or (E.Coins(entry.finish) .. " for the missing")) or "")
    elseif entry then
      row.name:SetText(safe(entry.name) .. (entry.held > 1 and (" ×" .. entry.held) or ""))
      row.name:SetTextColor(1, 1, 1)
      row.sub:SetText(entry.state == "list" and cheapestText(entry) or STATE[entry.state])
      row.info:SetText(entry.state == "list" and finishText(entry) or "")
      row.full:SetText("")
      row.rest:SetText("")
    end
  end
  frame.page:SetText(#list > 0 and ("Page " .. (offset + 1) .. " of " .. pages) or "")
  frame.prev:SetEnabled(offset > 0)
  frame.next:SetEnabled(offset + 1 < pages)
  frame.back:SetShown(crate ~= nil)
end

local function refresh()
  if not frame or not frame:IsShown() then return end
  dirty, stamp = false, K.Stamp()
  local why
  result, why = K.Read()
  if picked and not current() then picked, offset = nil, 0 end
  draw(why)
end

local function label(parent, template, x, y, width, height)
  local font = parent:CreateFontString(nil, "OVERLAY", template)
  font:SetPoint("TOPLEFT", x, y)
  if width then
    font:SetWidth(width)
    font:SetHeight(height)
    font:SetJustifyH("LEFT")
    font:SetJustifyV("TOP")
    font:SetWordWrap(height > 14)
  end
  return font
end

local function build()
  frame = CreateFrame("Frame", "EverlootCrates", UIParent, "BasicFrameTemplateWithInset")
  frame:Hide()
  frame:SetSize(WIDTH, HEIGHT)
  frame:SetPoint("CENTER")
  frame:SetClampedToScreen(true)
  frame:SetFrameStrata("DIALOG")
  if UISpecialFrames then UISpecialFrames[#UISpecialFrames + 1] = "EverlootCrates" end

  frame.title = label(frame, "GameFontNormal", 12, -7)
  frame.head = label(frame, "GameFontHighlightSmall", 16, -32, WIDTH - 130, 54)
  frame.note = label(frame, "GameFontDisableSmall", 16, -92 - PAGE * ROW - 6, WIDTH - 32, 76)

  local function button(text, width, point, x, y, action)
    local b = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
    b:SetPoint(point, x, y)
    b:SetSize(width, 22)
    b:SetText(text)
    b:SetScript("OnClick", action)
    return b
  end
  local function turn(move) offset = offset + move; draw() end
  frame.prev = button("Previous", 75, "BOTTOMLEFT", 16, 11, function() turn(-1) end)
  frame.next = button("Next", 75, "BOTTOMLEFT", 97, 11, function() turn(1) end)
  frame.page = label(frame, "GameFontHighlightSmall", 182, -HEIGHT + 28)
  frame.back = button("All crates", 90, "BOTTOMRIGHT", -16, 11, function()
    picked, offset = nil, 0
    refresh()
  end)
  frame.refresh = button("Refresh", 80, "TOPRIGHT", -16, -32, function() K.Retry(); refresh() end)
  frame.rows = {}
  for i = 1, PAGE do
    local row = CreateFrame("Button", nil, frame)
    row:SetPoint("TOPLEFT", 13, -90 - (i - 1) * ROW)
    row:SetSize(WIDTH - 26, ROW)
    row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
    row.name = label(row, "GameFontHighlight", 4, -3, WIDTH - 190, 14)
    row.sub = label(row, "GameFontHighlightSmall", 4, -18, WIDTH - 200, 13)
    row.info = label(row, "GameFontDisableSmall", 4, -32, WIDTH - 40, 13)
    row.full = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    row.full:SetPoint("TOPRIGHT", -6, -3)
    row.rest = row:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    row.rest:SetPoint("TOPRIGHT", -6, -18)
    row:SetScript("OnClick", function(self)
      if self.entry and not current() then picked, offset = self.entry.id, 0; refresh() end
    end)
    frame.rows[i] = row
  end

  -- Events only mark the page; a burst of them costs one refresh. The stamp follows a new scan or price.
  local since, checked = 0, 0
  frame:SetScript("OnUpdate", function(_, dt)
    since, checked = since + dt, checked + dt
    if checked >= 1 then
      checked = 0
      if (result and result.waiting) or K.Stamp() ~= stamp then dirty = true end
    end
    if dirty and since >= .25 then since = 0; refresh() end
  end)
  for _, event in ipairs({ "BAG_UPDATE_DELAYED", "GET_ITEM_INFO_RECEIVED", "ITEM_DATA_LOAD_RESULT", "SPELL_TEXT_UPDATE",
    "SPELL_DATA_LOAD_RESULT", "AUCTION_HOUSE_SHOW", "AUCTION_HOUSE_CLOSED", "MERCHANT_CLOSED", "PLAYER_ENTERING_WORLD" }) do
    pcall(frame.RegisterEvent, frame, event)
  end
  local loads = { GET_ITEM_INFO_RECEIVED = "item", ITEM_DATA_LOAD_RESULT = "item", SPELL_TEXT_UPDATE = "spell", SPELL_DATA_LOAD_RESULT = "spell" }
  frame:SetScript("OnEvent", function(_, event, id, loaded)
    local kind = loads[event]
    if not kind then dirty = true; return end
    -- The client loads items and spells all the time. One that worked matters only while something here still waits; one
    -- that failed only when it was asked for here.
    local lost = K.Loaded(kind, id, loaded)
    if lost or loaded ~= false and (not result or result.open) then dirty = true end
  end)
end

function V.Open()
  if not frame then build() end
  picked, offset = nil, 0
  K.Retry()
  frame:Show()
  refresh()
end
