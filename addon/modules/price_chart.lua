-- One item's prices by day: a slot per UTC calendar day, the public daily price and your own scans as separate points.
-- Points are never joined, averaged or carried to another day; a day nobody recorded stays an empty slot. Display only:
-- a page hands over the points it already has, and nothing here is saved, sent or asked of the game.
local E = Everloot
local C = {}
E.PriceChart = C

local PUBLIC, OWN = { 0.9, 0.8, 0.5 }, { 0.6, 0.8, 1 }  -- the tooltip's colours for the same two sources
local MUTED, LINE, POST = { 0.788, 0.765, 0.69 }, { 0.36, 0.33, 0.27 }, { 0.92, 0.92, 0.92 }
local PLOT_HEIGHT, STRIP, TEXT, POINT = 84, 10, 14, 7
local PUBLIC_NAME, OWN_NAME = "Everloot public price", "Your scans"

-- The date a day number stands for: E.DayNumber backwards, without the os library.
local function dayText(number)
  local z = number + 719468
  local era = math.floor(z / 146097)
  local doe = z - era * 146097
  local yoe = math.floor((doe - math.floor(doe / 1460) + math.floor(doe / 36524) - math.floor(doe / 146096)) / 365)
  local doy = doe - (365 * yoe + math.floor(yoe / 4) - math.floor(yoe / 100))
  local mp = math.floor((5 * doy + 2) / 153)
  local month = mp < 10 and mp + 3 or mp - 9
  return string.format("%04d-%02d-%02d", yoe + era * 400 + (month <= 2 and 1 or 0), month, doy - math.floor((153 * mp + 2) / 5) + 1)
end

local function price(value)
  return type(value) == "number" and value > 0 and value < math.huge and value or nil
end

--- The chart's days, oldest first and ending today, or nil when today is unreadable. `public` holds { day, price,
--- reporters }, `own` { at, min } and `posts` { day, label, url }; the caller has already kept them to one realm and
--- house. `count` is the number of points; `low` and `high` cover both series and are nil without a point.
function C.Model(days, public, own, posts, today)
  local last = E.DayNumber(today)
  if not last then return nil end
  local model = { days = days, slots = {}, count = 0 }
  for i = 1, days do model.slots[i] = { day = dayText(last - days + i), own = {}, posts = {} } end
  local function slot(day)
    local number = E.DayNumber(day)
    return number and model.slots[number - last + days]
  end
  local function seen(value)
    model.count = model.count + 1
    model.low = math.min(model.low or value, value)
    model.high = math.max(model.high or value, value)
  end
  for _, point in ipairs(public or {}) do
    local s = slot(point.day)
    if s and not s.public and price(point.price) then
      s.public, model.hasPublic = { price = point.price, reporters = point.reporters }, true
      seen(point.price)
    end
  end
  for _, point in ipairs(own or {}) do
    local s = slot(point.at)
    if s and price(point.min) then
      s.own[#s.own + 1], model.hasOwn = { at = point.at, min = point.min }, true
      seen(point.min)
    end
  end
  for _, post in ipairs(posts or {}) do
    local s = slot(post.day)
    if s then s.posts[#s.posts + 1], model.hasPosts = post, true end
  end
  return model
end

local function words(parent)
  local s = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  s:SetJustifyH("LEFT")
  if s.SetWordWrap then s:SetWordWrap(false) end
  s:SetTextColor(unpack(MUTED))
  return s
end

local function block(parent, color, width, height)
  local t = parent:CreateTexture(nil, "ARTWORK")
  t:SetColorTexture(color[1], color[2], color[3], 1)
  t:SetSize(width, height)
  return t
end

local function leave(slot)
  local chart = slot.chart
  if chart.hovered ~= slot then return end
  chart.hovered = nil
  if GameTooltip then GameTooltip:Hide() end
end

local function enter(slot)
  local info = slot.info
  if not (GameTooltip and info) then return end
  slot.chart.hovered = slot
  GameTooltip:SetOwner(slot, "ANCHOR_RIGHT")
  GameTooltip:SetText(info.day .. " UTC", 1, 0.82, 0)
  if info.public then
    GameTooltip:AddDoubleLine(PUBLIC_NAME, E.PriceCoinIcons(info.public.price), PUBLIC[1], PUBLIC[2], PUBLIC[3], 1, 1, 1)
    local n = info.public.reporters
    if n then GameTooltip:AddLine(n .. (n == 1 and " reporter" or " reporters"), unpack(MUTED)) end
  end
  for _, point in ipairs(info.own) do
    GameTooltip:AddDoubleLine("Your scan " .. point.at:sub(12, 16) .. " UTC, lowest price", E.PriceCoinIcons(point.min), OWN[1], OWN[2], OWN[3], 1, 1, 1)
  end
  if not info.public and #info.own == 0 then GameTooltip:AddLine("No price recorded", unpack(MUTED)) end
  for _, post in ipairs(info.posts) do
    GameTooltip:AddLine("Official post: " .. post.label, POST[1], POST[2], POST[3], true)
    GameTooltip:AddLine(post.url, MUTED[1], MUTED[2], MUTED[3], true)
  end
  GameTooltip:Show()
end

--- An empty chart frame. The page anchors it, then C.Draw fills it.
function C.New(parent)
  local f = CreateFrame("Frame", nil, parent)
  f.slots = {}
  f.publicSwatch, f.publicText = block(f, PUBLIC, POINT, POINT), words(f)
  f.ownSwatch, f.ownText = block(f, OWN, POINT, POINT), words(f)
  f.publicText:SetText(PUBLIC_NAME)
  f.ownText:SetText(OWN_NAME)
  f.high, f.low, f.first, f.last = words(f), words(f), words(f), words(f)
  f.last:SetJustifyH("RIGHT")
  f.guide, f.base = block(f, LINE, 1, 1), block(f, LINE, 1, 1)
  return f
end

local function newSlot(f)
  local s = CreateFrame("Button", nil, f)
  s.chart, s.own = f, {}
  local hover = s:CreateTexture(nil, "HIGHLIGHT")
  hover:SetAllPoints()
  hover:SetColorTexture(1, 1, 1, 0.1)
  s.public = block(s, PUBLIC, 1, 1)
  s.post = block(s, POST, 1, 1)
  s:SetScript("OnEnter", enter)
  s:SetScript("OnLeave", leave)
  s:SetScript("OnHide", leave)  -- the page changed or closed under the pointer
  return s
end

--- Empties a chart a page no longer shows, with its tooltip.
function C.Clear(f)
  for _, s in ipairs(f.slots) do
    leave(s)
    s.info = nil
    s:Hide()
  end
  f:Hide()
end

--- Draws a model with at least one point at this width and returns the height it takes.
function C.Draw(f, model, width)
  width = math.max(1, math.floor(width))
  local n = #model.slots
  local step = math.max(1, math.floor(width / n))
  local size = math.max(1, math.min(POINT, math.floor(step / 2)))
  local left = math.max(0, math.floor((width - step * n) / 2))

  -- The legend names only the series that have a point; side by side when both fit, else one under the other.
  local x, y = 0, 0
  local function legend(swatch, label, present)
    swatch:SetShown(present); label:SetShown(present)
    if not present then return end
    local natural = POINT + 4 + math.ceil(label:GetUnboundedStringWidth())
    if x > 0 and x + natural > width then x, y = 0, y + TEXT end
    swatch:SetPoint("TOPLEFT", f, "TOPLEFT", x, -y - 3)
    label:SetPoint("TOPLEFT", f, "TOPLEFT", x + POINT + 4, -y)
    label:SetWidth(math.max(1, math.min(natural, width) - POINT - 4))
    x = x + natural + 14
  end
  legend(f.publicSwatch, f.publicText, model.hasPublic == true)
  legend(f.ownSwatch, f.ownText, model.hasOwn == true)
  y = y + TEXT + 2

  local function line(label, value)
    label:SetPoint("TOPLEFT", f, "TOPLEFT", 0, -y)
    label:SetWidth(width)
    label:SetText(value)
    y = y + TEXT
  end
  line(f.high, "Highest " .. E.PriceCoinIcons(model.high))
  local top = y
  f.guide:SetPoint("TOPLEFT", f, "TOPLEFT", left, -top)
  f.guide:SetSize(step * n, 1)
  f.base:SetPoint("TOPLEFT", f, "TOPLEFT", left, -top - PLOT_HEIGHT)
  f.base:SetSize(step * n, 1)

  local range, room = model.high - model.low, PLOT_HEIGHT - size
  local middle = math.floor(step / 2)
  local function place(point, value, offset)
    local up = range > 0 and math.floor((value - model.low) / range * room + 0.5) or math.floor(room / 2)
    point:SetSize(size, size)
    point:SetPoint("BOTTOMLEFT", point.slot, "BOTTOMLEFT", offset, STRIP + up)
    point:Show()
  end
  for i = 1, math.max(n, #f.slots) do
    local s, info = f.slots[i] or newSlot(f), model.slots[i]
    f.slots[i] = s
    leave(s)
    s.info = info
    if info then
      s:SetPoint("TOPLEFT", f, "TOPLEFT", left + (i - 1) * step, -top)
      s:SetSize(step, PLOT_HEIGHT + STRIP)
      -- Public in the left half of the day, your scans in the right, so neither hides the other.
      s.public.slot = s
      if info.public then place(s.public, info.public.price, math.max(0, middle - size)) else s.public:Hide() end
      for j = 1, math.max(#info.own, #s.own) do
        local point = s.own[j] or block(s, OWN, 1, 1)
        s.own[j], point.slot = point, s
        if info.own[j] then place(point, info.own[j].min, middle) else point:Hide() end
      end
      if #info.posts > 0 then
        s.post:SetSize(math.max(1, math.min(POINT, step - 1)), 4)
        s.post:SetPoint("BOTTOMLEFT", s, "BOTTOMLEFT", math.max(0, middle - math.floor(math.min(POINT, step - 1) / 2)), 2)
        s.post:Show()
      else
        s.post:Hide()
      end
      s:Show()
    else
      s:Hide()
    end
  end
  y = top + PLOT_HEIGHT + STRIP + 2
  line(f.low, "Lowest " .. E.PriceCoinIcons(model.low))
  local half = math.floor(width / 2)
  f.first:SetPoint("TOPLEFT", f, "TOPLEFT", 0, -y)
  f.first:SetWidth(half)
  f.first:SetText(E.ShortDay(model.slots[1].day))
  f.last:SetPoint("TOPLEFT", f, "TOPLEFT", half, -y)
  f.last:SetWidth(width - half)
  f.last:SetText("Today")
  y = y + TEXT
  f:SetSize(width, y)
  f:Show()
  return y
end
