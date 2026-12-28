-- Local fixed-price presets for the active item in Blizzard's Sell tab.
-- Applying uses the stock form's setters. The player reviews that form and presses its own Post button.
local E = Everloot
local P = { panels = {} }
E.SellPresets = P

local MAX_INTEGER, MAX_PER_ITEM = 9007199254740991, 20
local DURATIONS = {
  AUCTION_DURATION_ONE or "Duration 1",
  AUCTION_DURATION_TWO or "Duration 2",
  AUCTION_DURATION_THREE or "Duration 3",
}

local function positive(n)
  return type(n) == "number" and n >= 1 and n <= MAX_INTEGER and n == math.floor(n)
end

local function read(object, method, ...)
  local fn = type(object) == "table" and object[method]
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, object, ...)
  if ok then return E.Readable(value) end
end

local function current(frame)
  local listing, location = E.SellCheck.Read(frame)
  if not listing or not E.AuctionMarket then return end
  local id, key, commodity = E.AuctionMarket.PostingIdentity(location)
  if not key or id ~= listing.itemId then return end
  listing.location, listing.key, listing.commodity = location, key, commodity
  listing.house, listing.market, listing.place = E:MarketHouse(), E.CurrentAuctionMarket(), E.AuctionPlace()
  return listing
end

local function store()
  if type(EverlootDB.sellPresets) ~= "table" then EverlootDB.sellPresets = {} end
  return EverlootDB.sellPresets
end

local function valid(row)
  return type(row) == "table" and type(row.name) == "string" and #row.name > 0 and #row.name <= 40
    and positive(row.quantity) and positive(row.unit) and positive(row.quantity * row.unit) and DURATIONS[row.duration] ~= nil
end

local function saved(key)
  local list = store()[key]
  if type(list) ~= "table" then return {} end
  local out = {}
  for i = 1, MAX_PER_ITEM do
    local row = list[i]
    if valid(row) then out[#out + 1] = row end
  end
  return out
end

local function number(field)
  local text = field:GetText()
  if type(text) == "string" and text:match("^%s*%d+%s*$") then return tonumber(text) end
end

-- Copper from a price typed as coins: "14s 65c", "1g 2s", "1465c"; a bare number is copper, as the field once took.
local function money(field)
  local text = field:GetText()
  if type(text) ~= "string" then return nil end
  text = text:lower():gsub("^%s+", ""):gsub("%s+$", "")
  if text:match("^%d+$") then return tonumber(text) end
  local total = 0
  for amount, unit in text:gmatch("(%d+)%s*([gsc])") do
    total = total + tonumber(amount) * (unit == "g" and 10000 or unit == "s" and 100 or 1)
  end
  local rest = text:gsub("%d+%s*[gsc]", ""):gsub("[%s,]", "")
  if rest ~= "" or total < 1 then return nil end
  return total
end

-- A price as coins with no empty parts: 1465 is "14s 65c", 2600 is "26s", 10000 is "1g".
local function coins(copper)
  local gold, silver, rest = math.floor(copper / 10000), math.floor(copper % 10000 / 100), copper % 100
  local parts = {}
  if gold > 0 then parts[#parts + 1] = gold .. "g" end
  if silver > 0 then parts[#parts + 1] = silver .. "s" end
  if rest > 0 or #parts == 0 then parts[#parts + 1] = rest .. "c" end
  return table.concat(parts, " ")
end

local function values(panel)
  return { name = (panel.name:GetText() or ""):match("^%s*(.-)%s*$"),
    quantity = number(panel.quantity), unit = money(panel.price), duration = panel.durationIndex }
end

-- The name a preset gets when none is typed: "20 at 14s 65c, 12 hours".
local function defaultName(row)
  return row.quantity .. " at " .. coins(row.unit) .. ", " .. tostring(DURATIONS[row.duration]):lower()
end

local function itemName(listing)
  local name = E.AuctionMarket and E.AuctionMarket.Name and E.AuctionMarket.Name(listing.itemId)
  return type(name) == "string" and name ~= "" and name or "this item"
end

local function deposit(listing, row)
  if type(C_AuctionHouse) ~= "table" then return end
  local fn = listing.commodity and C_AuctionHouse.CalculateCommodityDeposit or nil
  if not listing.commodity then fn = C_AuctionHouse.CalculateItemDeposit end
  if type(fn) ~= "function" then return end
  local argument = listing.commodity and listing.itemId or listing.location
  local ok, amount = pcall(fn, argument, row.duration, row.quantity)
  amount = ok and E.Readable(amount)
  if amount == 0 or positive(amount) then return amount end
end

local function preview(panel, listing)
  local row = values(panel)
  local lines = { listing.house and (listing.house .. " AH") or "Auction house unknown" }
  if positive(row.quantity) and positive(row.unit) and positive(row.quantity * row.unit) then
    local gross = row.quantity * row.unit
    local cut = E.SellCheck.CUT[listing.house]
    local net = cut and E.Coins(math.floor(gross * (1 - cut))) or "unavailable"
    lines[#lines + 1] = "Gross " .. E.Coins(gross) .. " · After cut: " .. net
    local risk = deposit(listing, row)
    lines[#lines + 1] = "Deposit if unsold: " .. (risk and E.Coins(risk) or "unavailable")
  else
    lines[#lines + 1] = "Enter a quantity and a price each, like 14s 65c."
  end
  local book = E.AuctionMarket.PostingDepth(listing.location)
  if book and book.minimum and book.at then
    local age = math.max(0, time() - book.at)
    lines[#lines + 1] = "Lowest competing ask: " .. E.Coins(math.ceil(book.minimum)) .. " (live, " .. age .. "s ago)"
  elseif listing.market and listing.commodity and E.LowestNow then
    local low, source, day = E.LowestNow(listing.market, listing.itemId)
    if low and day then
      local today, observed = E.DayNumber(date("!%Y-%m-%d")), E.DayNumber(day)
      local old = today and observed and today - observed > E.STALE_DAYS
      lines[#lines + 1] = "Lowest recorded ask: " .. E.Coins(low) .. " (" .. source .. ", " .. day .. (old and ", old" or "") .. ")"
    end
  end
  if listing.commodity and E.Ledger then
    local name = E.AuctionMarket.Name(listing.itemId)
    local history = E.Ledger.ItemHistory(E.CurrentRealm(), name)
    if history and history.averagePaid then
      lines[#lines + 1] = "Historical average paid: " .. E.Coins(history.averagePaid)
    end
  end
  panel.preview:SetText(table.concat(lines, "\n"))
end

local function selectRow(panel, index, listing)
  local list = saved(listing.key)
  panel.index, panel.confirmDelete, panel.loading = index, false, true
  panel.delete:SetText("Delete")
  local row = index and list[index]
  local price = row and row.unit or read(panel.frame.PriceInput, "GetAmount")
  local quantity = row and row.quantity or listing.quantity
  local duration = row and row.duration or read(panel.frame, "GetDuration")
  panel.name:SetText(row and row.name or "")
  panel.price:SetText(positive(price) and coins(price) or "")
  panel.quantity:SetText(positive(quantity) and tostring(quantity) or "")
  panel.durationIndex = DURATIONS[duration] and duration or 1
  panel.duration:SetText(DURATIONS[panel.durationIndex])
  panel.position:SetText(index and (row.name .. " (" .. index .. " of " .. #list .. ")") or "New preset")
  panel.status:SetText(#list == 0 and ("No presets for " .. itemName(listing) .. ". Set a quantity, price and duration, then Save.") or "")
  panel.save:SetText(index and "Update" or "Save")
  panel.loading = false
  preview(panel, listing)
end

local function sameContext(a, b)
  return a and b and a.key == b.key and a.house == b.house and a.place == b.place
end

local function withListing(panel, action)
  return function()
    local listing = current(panel.frame)
    if not (panel.editor:IsShown() and sameContext(listing, panel)) then
      P.Refresh(panel.frame)
      return
    end
    action(listing)
  end
end

local function apply(panel, listing)
  local frame, row = panel.frame, values(panel)
  if not (positive(row.quantity) and positive(row.unit) and positive(row.quantity * row.unit)) then
    return "Enter a quantity and a price each, like 14s 65c."
  end
  if InCombatLockdown and InCombatLockdown() then return "Finish combat before applying a preset." end
  if not E.SellCheck.CUT[listing.house] then return "This auction house could not be identified." end
  local max = read(frame, "GetMaxQuantity")
  if not positive(max) or row.quantity > max then return "Not enough items available for this quantity." end
  local secondary = frame.SecondaryPriceInput
  if not listing.commodity and read(secondary, "IsShown") then
    local bid = read(secondary, "GetAmount")
    if bid ~= 0 then return "Clear the starting bid before applying a fixed price." end
  end
  local supports = type(C_AuctionHouse) == "table" and C_AuctionHouse.SupportsCopperValues
  local ok, copper = false, nil
  if type(supports) == "function" then ok, copper = pcall(supports) end
  if not (ok and E.Readable(copper) == true) and row.unit % 100 ~= 0 then
    return "This auction house requires whole-silver prices."
  end
  local quantity, price, duration = frame.QuantityInput, frame.PriceInput, frame.Duration
  if not (type(quantity) == "table" and type(quantity.SetQuantity) == "function"
    and type(price) == "table" and type(price.SetAmount) == "function"
    and type(duration) == "table" and type(duration.SetDuration) == "function") then
    return "This Sell form cannot be filled. Enter the preset values in the form."
  end
  local previousPrice, previousDuration = read(price, "GetAmount"), read(frame, "GetDuration")
  if not (positive(listing.quantity) and (previousPrice == 0 or positive(previousPrice)) and DURATIONS[previousDuration]) then
    return "Wait for the Sell form to finish loading."
  end
  local written = pcall(function()
    quantity:SetQuantity(row.quantity)
    duration:SetDuration(row.duration)
    price:SetAmount(row.unit)
    frame:UpdatePostState()
  end)
  local after = current(frame)
  if not written or not sameContext(after, listing) or after.quantity ~= row.quantity
    or read(price, "GetAmount") ~= row.unit or read(frame, "GetDuration") ~= row.duration then
    -- Restore only while the same listing is still on screen. The game can refuse the restore too.
    if sameContext(after, listing) then
      pcall(quantity.SetQuantity, quantity, listing.quantity)
      pcall(duration.SetDuration, duration, previousDuration)
      pcall(price.SetAmount, price, previousPrice)
      pcall(frame.UpdatePostState, frame)
    end
    return "The game could not apply all values. Check Sell before posting."
  end
  panel.editor:Hide()
end

local function button(parent, label, w, x, y, fn)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(w, 22)
  b:SetPoint("TOPLEFT", x, y)
  b:SetText(label)
  b:SetScript("OnClick", fn)
  return b
end

local function text(parent, x, y, w)
  local s = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  s:SetPoint("TOPLEFT", x, y)
  s:SetWidth(w)
  s:SetJustifyH("LEFT")
  return s
end

local function field(panel, label, x, y, w, cap)
  local editor = panel.editor
  text(editor, x, y, w):SetText(label)
  local box = CreateFrame("EditBox", nil, editor, "InputBoxTemplate")
  box:SetPoint("TOPLEFT", x + 5, y - 14)
  box:SetSize(w - 5, 22)
  box:SetAutoFocus(false)
  box:SetMaxLetters(cap)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  box:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
  box:SetScript("OnTextChanged", function()
    if not panel.loading then withListing(panel, function(listing) preview(panel, listing) end)() end
  end)
  return box
end

function P.Close(frame)
  local panel = P.panels[frame]
  if panel then panel.editor:Hide(); panel.button:Hide() end
end

function P.Refresh(frame)
  local panel = P.panels[frame]
  if not panel then return end
  local listing = current(frame)
  if not listing or not frame:IsShown() then return P.Close(frame) end
  if not sameContext(listing, panel) then panel.editor:Hide() end
  panel.key, panel.house, panel.place = listing.key, listing.house, listing.place
  panel.button:Show()
  if panel.editor:IsShown() then preview(panel, listing) end
end

function P.Attach(frame)
  if P.panels[frame] or type(frame.PostButton) ~= "table" then return end
  local panel = { frame = frame }
  panel.button = button(frame, "Presets", 68, 0, 0, function()
    local listing = current(frame)
    if panel.editor:IsShown() or not listing then return panel.editor:Hide() end
    panel.key, panel.house, panel.place = listing.key, listing.house, listing.place
    panel.editor:Show()
    selectRow(panel, #saved(listing.key) > 0 and 1 or nil, listing)
  end)
  panel.button:ClearAllPoints()
  panel.button:SetPoint("RIGHT", frame.PostButton, "LEFT", -4, 0)
  panel.button:SetFrameLevel(frame.PostButton:GetFrameLevel() + 1)
  local editor = CreateFrame("Frame", nil, frame, "BackdropTemplate")
  panel.editor = editor
  -- Beside the Sell form, never over the item slot, price and duration it fills; above the house's own page
  -- controls, which carry fixed levels of their own, and under its dialogs (1000 and up).
  editor:SetPoint("TOPLEFT", frame, "TOPRIGHT", 8, 0)
  editor:SetSize(332, 272)
  editor:SetFrameLevel(math.max(panel.button:GetFrameLevel() + 3, 600))
  editor:SetClampedToScreen(true)
  editor:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Buttons\\WHITE8X8", edgeSize = 1 })
  editor:SetBackdropColor(0.08, 0.07, 0.05, 1)
  editor:SetBackdropBorderColor(0.54, 0.44, 0.25, 1)
  editor:EnableMouse(true)
  local elapsed = 0
  editor:SetScript("OnUpdate", function(_, delta)
    elapsed = elapsed + delta
    if elapsed >= 1 then
      elapsed = 0
      P.Refresh(frame)
    end
  end)
  panel.editor:Hide()

  panel.previous = button(editor, "<", 26, 8, -7, withListing(panel, function(listing)
    local n = #saved(listing.key)
    if n > 0 then selectRow(panel, ((panel.index or 1) - 2) % n + 1, listing) end
  end))
  panel.next = button(editor, ">", 26, 36, -7, withListing(panel, function(listing)
    local n = #saved(listing.key)
    if n > 0 then selectRow(panel, (panel.index or 0) % n + 1, listing) end
  end))
  panel.position = text(editor, 70, -12, 184)
  panel.new = button(editor, "New", 60, 258, -7, withListing(panel, function(listing) selectRow(panel, nil, listing) end))
  -- What the window is for, in one line under the preset row.
  panel.purpose = text(editor, 10, -34, 310)
  panel.purpose:SetText("Save how you post this item, then fill the Sell form with one click.")
  panel.purpose:SetTextColor(0.78, 0.76, 0.69)
  panel.name = field(panel, "Preset name (blank: made from the values)", 10, -62, 310, 40)
  panel.quantity = field(panel, "Quantity", 10, -101, 76, 16)
  panel.price = field(panel, "Price each", 96, -101, 130, 24)
  panel.duration = button(editor, "", 86, 232, -115, withListing(panel, function(listing)
    panel.durationIndex = panel.durationIndex % #DURATIONS + 1
    panel.duration:SetText(DURATIONS[panel.durationIndex])
    preview(panel, listing)
  end))
  text(editor, 233, -101, 84):SetText("Duration")
  panel.preview = text(editor, 10, -142, 310)
  panel.status = text(editor, 10, -204, 310)
  panel.save = button(editor, "Save", 80, 10, -232, withListing(panel, function(listing)
    local row = values(panel)
    if row.name == "" and positive(row.quantity) and positive(row.unit) then row.name = defaultName(row) end
    if not valid(row) then return panel.status:SetText("Enter a quantity and a price each, like 14s 65c.") end
    local list = saved(listing.key)
    if not panel.index and #list >= MAX_PER_ITEM then return panel.status:SetText("This item already has 20 presets.") end
    local index = panel.index or #list + 1
    list[index] = row
    store()[listing.key] = list
    selectRow(panel, index, listing)
    panel.status:SetText("Preset saved.")
  end))
  panel.delete = button(editor, "Delete", 104, 94, -232, withListing(panel, function(listing)
    local list = saved(listing.key)
    if not (panel.index and list[panel.index]) then return end
    if not panel.confirmDelete then
      panel.confirmDelete = true
      return panel.delete:SetText("Confirm delete")
    end
    table.remove(list, panel.index)
    store()[listing.key] = #list > 0 and list or nil
    selectRow(panel, #list > 0 and math.min(panel.index, #list) or nil, listing)
    panel.status:SetText("Preset deleted.")
  end))
  panel.apply = button(editor, "Fill the Sell form", 118, 204, -232, withListing(panel, function(listing)
    local reason = apply(panel, listing)
    if reason then panel.status:SetText(reason) end
  end))
  panel.hint = text(editor, 10, -257, 310)
  panel.hint:SetText("You still press Create Auction.")
  panel.hint:SetTextColor(0.6, 0.6, 0.6)
  P.panels[frame] = panel
  frame:HookScript("OnShow", function(self) pcall(P.Refresh, self) end)
  P.Refresh(frame)
end
