-- Read the current bags only while the review is open. The review never keeps a bag snapshot or uses an item.
local E = Everloot
local D = E.Disenchant
local R = {}
E.DisenchantReview = R

local PAGE, WIDTH, HEIGHT = 8, 525, 430
local frame, offset, selected, waiting = nil, 0, nil, false
local dirty, pendingItems = false, false
local entries = {}

local function priceText(value, checking)
  return value ~= nil and E.Coins(value) or checking and "still being checked" or "Unknown"
end

local function showDetails(entry)
  if not entry then frame.detail:SetText(""); return end
  local quote = entry.quote
  local lines = { entry.name }
  if quote then
    local net = priceText(quote.net, quote.checking)
    if quote.net and quote.missing then net = "At least " .. net end
    lines[#lines + 1] = "Materials after AH cut: " .. net .. "    "
      .. (quote.saleSource == "vendor" and "Vendor" or "Best estimated sale") .. ": " .. priceText(quote.sale, quote.checking)
    local materials = {}
    for _, mat in ipairs(entry.materials) do
      local item = D.Item(mat.id)
      local name = item and item.name or ("Item " .. mat.id)
      materials[#materials + 1] = string.format("%.2g × %s", mat.mean, name:gsub("|", "||"))
    end
    lines[#lines + 1] = "Average yield: " .. table.concat(materials, ", ")
  else
    lines[#lines + 1] = entry.note
  end
  frame.detail:SetText(table.concat(lines, "\n"))
end

local function draw(message)
  offset = math.max(0, math.min(offset, math.floor(math.max(0, #entries - 1) / PAGE)))
  local first = offset * PAGE + 1
  local detail = entries[first]
  frame.status:SetText(message or (#entries > 0 and string.format("%d–%d of %d candidates", first,
    math.min(first + PAGE - 1, #entries), #entries) or "No eligible gear found in your bags."))
  for i, row in ipairs(frame.rows) do
    local entry = entries[first + i - 1]
    row.entry = entry
    if entry then
      row.name:SetText(entry.name .. (entry.count > 1 and (" ×" .. entry.count) or ""))
      local gain = entry.gain
      row.gain:SetText(gain and ((gain > 0 and "+" or gain < 0 and "−" or "") .. E.Coins(math.abs(gain))) or entry.note)
      if gain and gain > 0 then row.gain:SetTextColor(.55, .92, .62)
      elseif gain and gain < 0 then row.gain:SetTextColor(1, .60, .58)
      else row.gain:SetTextColor(.79, .80, .83) end
      if entry.key == selected then detail = entry end
      row:Show()
    else
      row:Hide()
    end
  end
  frame.prev:SetEnabled(offset > 0)
  frame.next:SetEnabled(first + PAGE <= #entries)
  showDetails(detail)
end

local function refresh()
  if not frame or not frame:IsShown() then return end
  local bags = E.Inventory and E.Inventory.CurrentBagItems()
  entries, waiting, dirty, pendingItems = {}, false, false, false
  if not bags then draw("Your bags could not be read. Try Refresh."); return end

  local grouped = {}
  local realm = E.CurrentAuctionMarket()
  for _, copy in ipairs(bags) do
    local key = tostring(copy.id) .. ":" .. tostring(copy.bound)
    local entry = grouped[key]
    if entry == nil then
      local info = D.Item(copy.id)
      local band = info and D.Band(copy.id, info)
      if band then
        local name = type(info.name) == "string" and info.name or ("Item " .. copy.id)
        entry = { key = key, name = name:gsub("|", "||")
          .. (copy.bound == true and " (bound)" or ""), count = 0, bound = copy.bound }
        local mats, file = D.Yields(band)
        if mats and #mats > 0 then
          local quote = D.Compare(realm, copy.id, mats, info, copy.bound == true)
          entry.quote, entry.materials = quote, mats
          if quote.checking then entry.note = "Checking prices"
          elseif quote.missing then entry.note = "Material price missing"
          elseif not quote.fresh then entry.note = "Material price uncertain"
          elseif type(copy.bound) ~= "boolean" then entry.note = "Binding unknown"
          elseif not quote.saleCertain then entry.note = "Sale price uncertain"
          else entry.gain = quote.gain end
        elseif file.status == "verifying" then
          waiting, entry.note = true, "Checking yield data"
        elseif file.status == "absent" then
          entry.note = "Yield data missing"
        elseif file.status == "bad" then
          entry.note = "Yield data unavailable"
        else
          entry.note = "No observed yield"
        end
        entries[#entries + 1] = entry
      else
        if not info then pendingItems = true end
        entry = false
      end
      grouped[key] = entry
    end
    if entry then entry.count = entry.count + copy.count end
  end
  table.sort(entries, function(a, b)
    if a.gain ~= b.gain then return (a.gain or -math.huge) > (b.gain or -math.huge) end
    if a.name ~= b.name then return a.name < b.name end
    return a.key < b.key
  end)
  waiting = waiting or (#entries > 0 and E:PriceFile(realm, E:MarketHouse()).status == "verifying")
  draw(pendingItems and "Some item details are still loading." or nil)
end

local function label(parent, template, point, x, y)
  local font = parent:CreateFontString(nil, "OVERLAY", template)
  font:SetPoint(point, x, y)
  return font
end

local function build()
  frame = CreateFrame("Frame", "EverlootDisenchantReview", UIParent, "BasicFrameTemplateWithInset")
  frame:Hide()
  frame:SetSize(WIDTH, HEIGHT)
  frame:SetPoint("CENTER")
  frame:SetClampedToScreen(true)
  frame:SetFrameStrata("DIALOG")
  if UISpecialFrames then UISpecialFrames[#UISpecialFrames + 1] = "EverlootDisenchantReview" end

  label(frame, "GameFontNormal", "TOPLEFT", 12, -7):SetText("Disenchant Review")
  label(frame, "GameFontNormalSmall", "TOPRIGHT", -19, -47):SetText("Estimated gain each")
  frame.status = label(frame, "GameFontHighlightSmall", "TOPLEFT", 16, -47)
  frame.detail = label(frame, "GameFontHighlightSmall", "TOPLEFT", 16, -297)
  frame.detail:SetWidth(WIDTH - 32)
  frame.detail:SetJustifyH("LEFT")
  frame.detail:SetJustifyV("TOP")
  frame.detail:SetWordWrap(true)

  local function button(text, width, x, y, action, anchor)
    local b = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
    b:SetPoint(anchor or "BOTTOMLEFT", x, y)
    b:SetSize(width, 22)
    b:SetText(text)
    b:SetScript("OnClick", action)
    return b
  end
  local function page(move) offset, selected = offset + move, nil; draw() end
  frame.prev = button("Previous", 75, 16, 13, function() page(-1) end)
  frame.next = button("Next", 75, 97, 13, function() page(1) end)
  frame.refresh = button("Refresh", 80, -32, -24, refresh, "TOPRIGHT")
  frame.rows = {}
  for i = 1, PAGE do
    local row = CreateFrame("Button", nil, frame)
    row:SetPoint("TOPLEFT", 13, -65 - (i - 1) * 27)
    row:SetSize(WIDTH - 26, 27)
    row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
    row.name = label(row, "GameFontHighlight", "LEFT", 4, 0)
    row.name:SetWidth(WIDTH - 200)
    row.name:SetJustifyH("LEFT")
    row.name:SetWordWrap(false)
    row.gain = label(row, "GameFontHighlightSmall", "RIGHT", -6, 0)
    row:SetScript("OnClick", function(self)
      if not self.entry then return end
      selected = self.entry.key
      showDetails(self.entry)
    end)
    frame.rows[i] = row
  end

  local elapsed = 0
  frame:SetScript("OnUpdate", function(_, dt)
    if not (waiting or dirty) then elapsed = 0; return end
    elapsed = elapsed + dt
    if elapsed >= .25 then elapsed = 0; refresh() end
  end)
  for _, event in ipairs({ "BAG_UPDATE_DELAYED", "GET_ITEM_INFO_RECEIVED", "AUCTION_HOUSE_SHOW", "AUCTION_HOUSE_CLOSED" }) do
    frame:RegisterEvent(event)
  end
  frame:SetScript("OnEvent", function(self, event)
    if not self:IsShown() then return end
    if event == "GET_ITEM_INFO_RECEIVED" then
      if pendingItems then dirty = true end
    else
      refresh()
    end
  end)
end

function R.Open()
  if not frame then build() end
  frame:Show()
  refresh()
end
