-- The Shuffles window: pick a material from the bags, read what the known crafts could turn it into and where selling
-- pays most. shuffles.lua works everything out from the bags, recipes and prices of the moment. This only shows it.
local E = Everloot
local S = E.Shuffles
local V = {}
E.ShufflesView = V

local WIDTH, HEIGHT, PAGE, ROW = 600, 560, 6, 36
local frame, materials, walk, picked, selected, offset
local dirty, stamp = false, nil

local function signed(copper)
  return (copper > 0 and "+" or copper < 0 and "−" or "") .. E.Coins(math.abs(copper))
end

local function plural(n, one) return n .. " " .. one .. (n == 1 and "" or "s") end

-- Which steps lead here. Two recipes can make the same item, so the details name the recipe as well.
local function pathText(step)
  local names = {}
  for i, s in ipairs(step.path) do names[i] = s.item or s.recipe end
  return table.concat(names, " > ")
end

local function sameStep(step, key) return key ~= nil and step.key == key end

local function made(step)
  if not step.made then return "makes an unknown number" end
  return "makes " .. step.made .. (step.most > step.made and (" to " .. step.most .. ", " .. step.made .. " counted") or "")
end

local function rowText(step)
  if step.crafts < 1 then return step.why .. (step.detail and (" (" .. step.detail .. ")") or "") end
  local text = plural(step.crafts, "craft") .. ", " .. made(step)
  if step.why then return text .. ". " .. step.why end
  return text .. ". Sells for " .. E.Coins(step.sale.best) .. (step.sale.buyer == "vendor" and " to a vendor" or " after the cut")
    .. (step.extraCost > 0 and (", extra materials " .. E.Coins(step.extraCost)) or "")
end

local function saleText(sale)
  return E.Coins(sale.net) .. " after the " .. walk.cut .. "% cut (" .. sale.label .. ")"
    .. (sale.vendor and (", " .. (sale.buyer == "vendor" and "a vendor pays more: " or "a vendor pays ") .. E.Coins(sale.vendor)) or "")
end

local function detailText(step)
  local lines = {}
  for i, s in ipairs(step.path) do
    local line = i .. ". " .. s.recipe .. ": "
    if s.crafts < 1 then
      line = line .. rowText(s)
    else
      line = line .. plural(s.crafts, "craft") .. (s.limited and " (the cooldown allows no more)" or "") .. ", " .. made(s)
        .. ", " .. s.leftover .. " " .. s.from .. " left over"
      for _, x in ipairs(s.extras) do
        line = line .. "; " .. x.count .. " " .. x.name .. " "
          .. (x.cost and (E.Coins(x.cost) .. " (" .. x.label .. ")") or ("no cost, " .. x.why:lower()))
          .. ", " .. x.held .. " in bags"
      end
    end
    lines[#lines + 1] = line
  end
  if step.sale then lines[#lines + 1] = "Selling " .. step.made .. " " .. step.item .. ": " .. saleText(step.sale) end
  if step.why then lines[#lines + 1] = "No gain shown: " .. step.why
  elseif step.leftoverValue > 0 then lines[#lines + 1] = "Left-over units sold now: " .. E.Coins(step.leftoverValue) end
  if step.gear then
    lines[#lines + 1] = "One weapon or armor can be listed in several versions, and a saved price does not say which one it belongs to. "
      .. "The recipe does not say which version it makes, so what a vendor pays and what it disenchants into are not shown either."
  end
  return table.concat(lines, "\n")
end

local function headText()
  local lines = {}
  local vendor = walk.now and walk.now.vendor or walk.nowVendor
  if walk.now then lines[1] = "Sell now: " .. saleText(walk.now)
  else lines[1] = "Sell now: unknown. " .. walk.nowWhy .. (vendor and (". A vendor pays " .. E.Coins(vendor)) or "") end
  if walk.best then lines[2] = "Best stop: " .. pathText(walk.best) .. ", " .. signed(walk.best.gain) .. " against selling now"
  elseif walk.unsettled then lines[2] = "Best stop: unknown. " .. walk.unsettled
  elseif walk.now then lines[2] = "Best stop: Sell now" .. (walk.known and "" or ". No craft here has a complete price")
  else lines[2] = "Best stop: unknown" end
  return table.concat(lines, "\n")
end

local function noteText()
  local notes = { "Estimates for all " .. walk.count .. " units at the " .. (walk.house or "unknown") .. " house. It may not buy or sell that many. "
    .. "Deposits are not counted. Extra materials count at their price even when you hold them." }
  if walk.bound > 0 then notes[#notes + 1] = plural(walk.bound, "bound unit") .. " left out." end
  notes[#notes + 1] = "Learned recipes only. Conversions that are not a recipe, such as small essences into a large one, are not included."
  if walk.incomplete then notes[#notes + 1] = "This list is not complete: it stops at " .. S.MAX_CRAFTS .. " crafts in a row and " .. S.MAX_STEPS .. " steps." end
  if walk.stopped then notes[#notes + 1] = "Crafts after an unconfirmed cooldown or an unknown result are not listed." end
  if walk.unclear > 0 then notes[#notes + 1] = plural(walk.unclear, "learned recipe") .. " left out: materials not read. Open the profession window." end
  if walk.waiting then notes[#notes + 1] = "Price data is still being checked." end
  if walk.pending then notes[#notes + 1] = "Some item details are still loading." end
  return table.concat(notes, " ")
end

local function draw(message)
  local list = walk and walk.steps or materials or {}
  local pages = math.max(1, math.ceil(#list / PAGE))
  offset = math.max(0, math.min(offset, pages - 1))
  local first = offset * PAGE
  local shown = walk and list[first + 1] or nil
  if walk then
    for _, step in ipairs(list) do if sameStep(step, selected) then shown = step end end
    frame.title:SetText("Shuffles: " .. walk.name .. " ×" .. walk.count)
    frame.head:SetText(headText())
    frame.note:SetText(noteText())
  else
    frame.title:SetText("Shuffles")
    frame.head:SetText(message or (#list > 0 and "Pick a material from your bags to see what your known crafts could turn it into."
      or "None of the materials in your bags is used by a recipe Everloot has read for this character. Open your profession windows once, then press Refresh."))
    frame.note:SetText(#list > 0 and "Only materials that a learned recipe uses are listed. Nothing here crafts, buys, sells or moves anything." or "")
  end
  frame.detail:SetText(shown and detailText(shown) or "")
  for i, row in ipairs(frame.rows) do
    local entry = list[first + i]
    row.entry = entry
    row:SetShown(entry ~= nil)
    if entry and walk then
      row.name:SetText(pathText(entry))
      row.sub:SetText(rowText(entry))
      row.gain:SetText(entry.gain and signed(entry.gain) or "Unknown")
      if entry.gain and entry.gain > 0 then row.gain:SetTextColor(.55, .92, .62)
      elseif entry.gain and entry.gain < 0 then row.gain:SetTextColor(1, .60, .58)
      else row.gain:SetTextColor(.79, .80, .83) end
    elseif entry then
      row.name:SetText(entry.name)
      row.sub:SetText(entry.bound > 0 and (plural(entry.bound, "bound unit") .. " left out") or "")
      row.gain:SetText("×" .. entry.count)
      row.gain:SetTextColor(.79, .80, .83)
    end
  end
  frame.page:SetText(#list > 0 and ("Page " .. (offset + 1) .. " of " .. pages) or "")
  frame.prev:SetEnabled(offset > 0)
  frame.next:SetEnabled(offset + 1 < pages)
  frame.back:SetShown(walk ~= nil)
end

local function refresh()
  if not frame or not frame:IsShown() then return end
  dirty, stamp = false, S.Stamp()
  walk, materials = nil, nil
  local why
  if picked then
    walk, why = S.Walk(picked)
    if walk then
      for _, step in ipairs(walk.steps) do
        local ids = {}
        for i, s in ipairs(step.path) do ids[i] = s.recipeId end
        step.key = table.concat(ids, ">")
        if step.gain then walk.known = true end
      end
      return draw()
    end
    picked, selected, offset = nil, nil, 0
  end
  local unread
  materials, unread = S.Materials()
  draw(unread or why)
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
  frame = CreateFrame("Frame", "EverlootShuffles", UIParent, "BasicFrameTemplateWithInset")
  frame:Hide()
  frame:SetSize(WIDTH, HEIGHT)
  frame:SetPoint("CENTER")
  frame:SetClampedToScreen(true)
  frame:SetFrameStrata("DIALOG")
  if UISpecialFrames then UISpecialFrames[#UISpecialFrames + 1] = "EverlootShuffles" end

  frame.title = label(frame, "GameFontNormal", 12, -7)
  frame.head = label(frame, "GameFontHighlightSmall", 16, -32, WIDTH - 130, 40)
  frame.detail = label(frame, "GameFontHighlightSmall", 16, -78 - PAGE * ROW - 6, WIDTH - 32, 144)
  frame.note = label(frame, "GameFontDisableSmall", 16, -78 - PAGE * ROW - 154, WIDTH - 32, 64)

  local function button(text, width, point, x, y, action)
    local b = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
    b:SetPoint(point, x, y)
    b:SetSize(width, 22)
    b:SetText(text)
    b:SetScript("OnClick", action)
    return b
  end
  local function turn(move) offset, selected = offset + move, nil; draw() end
  frame.prev = button("Previous", 75, "BOTTOMLEFT", 16, 11, function() turn(-1) end)
  frame.next = button("Next", 75, "BOTTOMLEFT", 97, 11, function() turn(1) end)
  frame.page = label(frame, "GameFontHighlightSmall", 182, -HEIGHT + 28)
  frame.back = button("All materials", 105, "BOTTOMRIGHT", -16, 11, function()
    picked, selected, offset = nil, nil, 0
    refresh()
  end)
  frame.refresh = button("Refresh", 80, "TOPRIGHT", -16, -32, refresh)
  frame.rows = {}
  for i = 1, PAGE do
    local row = CreateFrame("Button", nil, frame)
    row:SetPoint("TOPLEFT", 13, -76 - (i - 1) * ROW)
    row:SetSize(WIDTH - 26, ROW)
    row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
    row.name = label(row, "GameFontHighlight", 4, -3, WIDTH - 170, 14)
    row.sub = label(row, "GameFontDisableSmall", 4, -19, WIDTH - 40, 13)
    row.gain = row:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    row.gain:SetPoint("TOPRIGHT", -6, -4)
    row:SetScript("OnClick", function(self)
      if not self.entry then return end
      if walk then selected = self.entry.key; draw()
      else picked, selected, offset = self.entry.id, nil, 0; refresh() end
    end)
    frame.rows[i] = row
  end

  -- Events only mark the page; a burst of them costs one refresh. The stamp follows a new scan, price or recipe read
  -- and a price that gets too old.
  local since, checked = 0, 0
  frame:SetScript("OnUpdate", function(_, dt)
    since, checked = since + dt, checked + dt
    if checked >= 1 then
      checked = 0
      if (walk and walk.waiting) or S.Stamp() ~= stamp then dirty = true end
    end
    if dirty and since >= .25 then since = 0; refresh() end
  end)
  for _, event in ipairs({ "BAG_UPDATE_DELAYED", "GET_ITEM_INFO_RECEIVED", "AUCTION_HOUSE_SHOW", "AUCTION_HOUSE_CLOSED", "MERCHANT_CLOSED",
    "TRADE_SKILL_SHOW", "TRADE_SKILL_CLOSE", "TRADE_SKILL_LIST_UPDATE", "PLAYER_ENTERING_WORLD" }) do
    pcall(frame.RegisterEvent, frame, event)
  end
  frame:SetScript("OnEvent", function(_, event, _, loaded)
    if event == "GET_ITEM_INFO_RECEIVED" and loaded == false then return end -- asking again would only fail again
    if event ~= "GET_ITEM_INFO_RECEIVED" or not walk or walk.pending then dirty = true end
  end)
end

function V.Open()
  if not frame then build() end
  picked, selected, offset = nil, nil, 0
  frame:Show()
  refresh()
end
