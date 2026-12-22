-- Everloot window, Professions, the Craft queue page: this character's saved recipe plans and what they still need.
--   Queue: each plan in the player's own order with its crafts, its material cost and its estimated profit. The player
--     changes the count, moves a plan or removes it.
--   Gather: one row per material over every plan: needed, in this character's bags, missing, the price each and the
--     cost of what is missing.
-- The plans, their limits and the buy-or-make rules are crafting_plan.lua's, the same ones the Shopping page uses; this
-- file keeps no list of its own. Display only: no events, no records, nothing uploaded, and nothing here crafts, buys,
-- moves or posts. A price or a bag count that cannot be read stays blank, never zero.

local E = Everloot
if not (E.Window and E.Window.Views and E.CraftingPlan) then return end
local U, CP = E.Window, E.CraftingPlan
local V = {}
E.CraftQueueView = V

local COLORS, text, surface = U.COLORS, U.Text, U.Surface
local W, H = 604, 366            -- the view frame above the Professions footer
local QUEUE_ROWS, GATHER_ROWS, ROW_H = 11, 13, 20
local MAX_CRAFTS = 9999          -- what crafting_plan.lua allows
local SURE = 5                   -- seconds Remove waits for its second click
local SLOW = 30                  -- seconds between redraws when nothing visible changed (a price can still age)
local STOCK = "Stock counted: This character's bags"
local EMPTY = "No recipe plans for this character yet. Open a recipe in your profession window and choose Add to shopping list."

local function thousands(n)
  local s, k = tostring(math.floor(n)), 1
  while k > 0 do s, k = s:gsub("^(%d+)(%d%d%d)", "%1,%2") end
  return s
end

local function plural(n, word) return thousands(n) .. " " .. word .. (n == 1 and "" or "s") end
local function plain(s) return (tostring(s):gsub("|", "||")) end
local function coins(copper) return copper and U.MoneyShort(copper) or "" end

local function recipeName(known, context, e)
  local r = known[e.recipeId]
  local name = r and r.name or (e.itemId and context:Name(e.itemId))
  return plain(name or ("Recipe " .. e.recipeId))
end

-- What the finished items could sell for, from the plan's own saved recipe: crafting.lua's estimate and rounding.
local function estimate(e, context)
  local reagents = {}
  for _, g in ipairs(e.reagents or {}) do reagents[#reagents + 1] = { id = g.itemId, count = g.count } end
  return E.Crafting.Evaluate({ id = e.recipeId, live = true, product = e.itemId, reagents = reagents,
    output = e.itemId and { itemId = e.itemId, minimum = e.minimum, maximum = e.maximum } or nil }, context, 1)
end

--- This character's plans in queue order: { strategy, total, rows = { { recipeId, name, crafts, cost?, profit?,
--- each?, entry } } }. cost is the plan's materials by the saved buy or cheapest choice, before the bags; each is one
--- craft with every reagent bought, as the profession window shows it. Only rows first to last are priced.
function V.Queue(key, context, first, last)
  local plans, known = CP.Queue(key), CP.Known(key)
  local out = { strategy = plans.strategy, total = #plans.entries, rows = {} }
  local options = E.Crafting.PlanOptions(key, plans.strategy)
  for i = first or 1, math.min(last or #plans.entries, #plans.entries) do
    local e = plans.entries[i]
    local row = { recipeId = e.recipeId, crafts = e.crafts, name = recipeName(known, context, e), entry = e, at = i }
    if e.reagents then
      local plan = CP.Resolve({ { recipeId = e.recipeId, crafts = e.crafts, recipe = { itemId = e.itemId,
        minimum = e.minimum, maximum = e.maximum, reagents = e.reagents } } }, context, known, {}, options)
      local sale = estimate(e, context)
      row.cost, row.each, row.old = plan.cost, sale.cost, sale.oldQuote
      row.profit = select(3, E.Crafting.PlanSale(sale, e.crafts, plan.cost))
    end
    out.rows[#out.rows + 1] = row
  end
  return out
end

-- Items the game's vendors sell, from the leveling data: a mark only, never a price.
local sold
local function vendorSells(id)
  if not sold then
    sold = {}
    local data = E.ProfessionLevelingData
    for _, p in ipairs(data and data.professions or {}) do
      for item in pairs(p.vendorBuyCopper or {}) do sold[item] = true end
    end
  end
  return sold[id] == true
end

--- Every material of every plan, one row per item: { counted, reason?, strategy, rejected?, total?, blank, unresolved,
--- rows = { { id, name, needed, have?, missing?, make?, unit?, cost?, vendor, vendorUnit? } } }.
--- bags is what CurrentBags returned: { counts } or { reason }. Without a count, needed is the whole requirement and
--- have, missing and cost are nil. make is how many of an item the chosen route crafts, so it has no cost of its own.
--- unit is a current price only: an old auction price is left out, though the saved route may still weigh it. total adds
--- the known costs, and is nil when none is known; blank is how many missing rows it leaves out for want of a price.
function V.Gather(key, context, bags)
  local plan = CP.Preview(key, context, { bags = bags })
  local counted = plan.coverage.counted
  local out = { counted = counted, reason = plan.coverage.reason, strategy = plan.strategy, rejected = plan.rejected,
    empty = plan.empty, unresolved = plan.unresolved, limits = plan.limits, blank = 0, rows = {} }
  local bought = {}
  for _, r in ipairs(plan.rows) do bought[r.id] = r end
  local total, priced = 0, 0
  for id, needed in pairs(plan.needed or {}) do
    if needed > 0 then
      local r = bought[id]
      local buy = r and (counted and r.need or r.full) or 0
      local quote = context:CurrentQuote(id)
      local row = { id = id, name = plain(context:Name(id) or ("Item " .. id)), needed = needed,
        unit = quote and quote.unit or nil, vendorUnit = E.Crafting.VendorBuy(id) }
      row.vendor = row.vendorUnit ~= nil or vendorSells(id)
      local make = needed - (plan.used[id] or 0) - buy
      if make > 0 then row.make = make end
      if counted then
        row.have = bags.counts[id] or 0
        row.missing = needed - (plan.used[id] or 0)
        if buy > 0 then
          if row.unit then row.cost = row.unit * buy; total, priced = total + row.cost, priced + 1
          else out.blank = out.blank + 1 end
        elseif row.missing == 0 then row.cost = 0 end
      end
      out.rows[#out.rows + 1] = row
    end
  end
  table.sort(out.rows, function(a, b)
    if a.name ~= b.name then return a.name < b.name end
    return a.id < b.id
  end)
  -- Something left out makes the sum a part of the cost, and with nothing priced there is no sum to give.
  out.partial = out.blank > 0 or #plan.unresolved > 0
  if counted and not plan.rejected and (priced > 0 or not out.partial) then out.total = total end
  return out
end

local function currentBags()
  local I = E.Inventory
  if not (I and I.CurrentBags) then return { reason = "bags unreadable" } end
  local counts, why = I.CurrentBags()
  return { counts = counts, reason = why }
end

local function context() return U.CraftContext(E.CurrentAuctionMarket(), E:MarketHouse()) end

-- What the page was drawn from, so it is drawn again only when a bag, a plan, the house or a choice changed.
local function signature(v)
  local CS, parts = E.CraftingSources, { CP.revision, tostring(E.CurrentAuctionMarket()), tostring(E:MarketHouse()),
    tostring(E.CharacterKey()) }
  if CS then parts[#parts + 1] = tostring(CS.Choice()) end
  if E.Options and E.Options.CraftDestination then parts[#parts + 1] = tostring(E.Options.CraftDestination()) end
  if v.tab == "gather" then
    local bags, ids = currentBags(), {}
    for id in pairs(bags.counts or {}) do ids[#ids + 1] = id end
    table.sort(ids)
    parts[#parts + 1] = tostring(bags.reason)
    for _, id in ipairs(ids) do parts[#parts + 1] = id .. "x" .. bags.counts[id] end
  end
  return table.concat(parts, ";")
end

local function tooltip(owner, title, lines)
  if not GameTooltip then return end
  GameTooltip:SetOwner(owner, "ANCHOR_TOPLEFT")
  GameTooltip:AddLine(title)
  for _, line in ipairs(lines) do GameTooltip:AddLine(line, 1, 1, 1, true) end
  GameTooltip:Show()
end
local function hideTooltip() if GameTooltip then GameTooltip:Hide() end end

local function cell(parent, x, width, right, color)
  local s = text(parent, 12, nil, color)
  s:SetPoint("LEFT", x, 0)
  s:SetWidth(width)
  if right then s:SetJustifyH("RIGHT") end
  if s.SetWordWrap then s:SetWordWrap(false) end
  return s
end

local function queueHover(row)
  local d = row.data
  local lines = { "Materials for " .. plural(d.crafts, "craft") .. ": " .. (d.cost and U.Money(d.cost) or "unknown") }
  lines[#lines + 1] = "One craft with every reagent bought: " .. (d.each and U.Money(d.each) or "unknown")
  lines[#lines + 1] = "Estimated profit: " .. (d.profit and U.Money(d.profit) or "unknown")
  if d.old then lines[#lines + 1] = "Some of these prices are old." end
  if d.entry.unresolved then lines[#lines + 1] = "Not every reagent of this recipe is known." end
  lines[#lines + 1] = "Before what your bags already hold."
  tooltip(row, d.name, lines)
end

local function gatherHover(row)
  local d = row.data
  local lines = {}
  if d.make then lines[#lines + 1] = "You craft " .. thousands(d.make) .. " of these; their materials have rows of their own." end
  if d.vendorUnit then lines[#lines + 1] = "Vendor price you saw: " .. U.Money(d.vendorUnit)
  elseif d.vendor then lines[#lines + 1] = "A vendor sells this. You have not seen the price lately." end
  if d.unit then lines[#lines + 1] = "Price each: " .. U.Money(d.unit) else lines[#lines + 1] = "No current price." end
  if d.cost then lines[#lines + 1] = "Cost of what is missing: " .. U.Money(d.cost) end
  tooltip(row, d.name, lines)
end

local function drawQueue(v, ctx)
  local count = #CP.Queue(E.CharacterKey()).entries
  v.offset = math.max(0, math.min(v.offset, math.floor(math.max(0, count - 1) / QUEUE_ROWS) * QUEUE_ROWS))
  local data = V.Queue(E.CharacterKey(), ctx, v.offset + 1, v.offset + QUEUE_ROWS)
  for i, row in ipairs(v.queueRows) do
    local d = data.rows[i]
    row.data = d
    row:SetShown(d ~= nil)
    if d then
      row.name:SetText(d.name)
      row.count:SetText(thousands(d.crafts))
      row.cost:SetText(coins(d.cost))
      row.profit:SetText(coins(d.profit))
      row.profit:SetTextColor(unpack(d.profit and (d.profit < 0 and { 1, 0.4, 0.4, 1 } or COLORS.accent) or COLORS.text))
      row.up:SetShown(d.at > 1)
      row.down:SetShown(d.at < data.total)
      local asked = v.sure and v.sure.recipeId == d.recipeId and GetTime() - v.sure.at < SURE
      row.remove:SetText(asked and "Sure?" or "Remove")
    end
  end
  v.shownRows, v.count, v.pageSize = #data.rows, data.total, QUEUE_ROWS
  v.message:SetText(v.said or (data.total == 0 and EMPTY)
    or "Costs are for every craft of the row, before what your bags hold. Hold Shift to change a count by 10.")
end

local function limitNote(g)
  for _, l in ipairs(g.limits or {}) do
    if l.kind == "cooldown" then return " A cooldown allows fewer crafts now than you planned." end
  end
  return ""
end

local function drawGather(v, ctx)
  local g = V.Gather(E.CharacterKey(), ctx, currentBags())
  v.offset = math.max(0, math.min(v.offset, math.floor(math.max(0, #g.rows - 1) / GATHER_ROWS) * GATHER_ROWS))
  local shown = 0
  for i, row in ipairs(v.gatherRows) do
    local d = g.rows[v.offset + i]
    row.data = d
    row:SetShown(d ~= nil)
    if d then
      shown = shown + 1
      row.name:SetText(d.name)
      row.tag:SetText(d.make and (d.missing == d.make and "you make it" or "make " .. thousands(d.make))
        or (d.vendor and "vendor" or ""))
      row.needed:SetText(thousands(d.needed))
      row.have:SetText(d.have and thousands(d.have) or "")
      row.missing:SetText(d.missing and thousands(d.missing) or "")
      row.unit:SetText(coins(d.unit))
      row.cost:SetText(coins(d.cost))
    end
  end
  v.shownRows, v.count, v.pageSize = shown, #g.rows, GATHER_ROWS
  local line
  if g.empty then line = EMPTY
  elseif g.rejected then line = "These plans cannot be worked out (" .. tostring(g.rejected) .. ")."
  elseif not g.counted then line = "Your bags cannot be read now, so what is missing and its cost are unknown."
  else
    line = (g.total and g.partial and "Cost of the priced materials only: " or "Cost of what is missing: ")
      .. (g.total and U.Money(g.total) or "unknown") .. "."
    if g.blank > 0 then
      line = line .. (g.total and " Leaves out " .. plural(g.blank, "row") .. " with no current price."
        or " No current price for " .. plural(g.blank, "row") .. ".")
    end
  end
  if #g.unresolved > 0 then
    line = line .. " " .. plural(#g.unresolved, "recipe") .. " with reagents not all known "
      .. (#g.unresolved == 1 and "is" or "are") .. " not in this list."
  end
  v.message:SetText(line .. limitNote(g))
end

function V.Refresh(v)
  local ctx, detail, checking = context()
  local queue = v.tab == "queue"
  v.queueBody:SetShown(queue)
  v.gatherBody:SetShown(not queue)
  if queue then v.queueTab:LockHighlight(); v.gatherTab:UnlockHighlight()
  else v.gatherTab:LockHighlight(); v.queueTab:UnlockHighlight() end
  if queue then drawQueue(v, ctx) else drawGather(v, ctx) end
  v.stock:SetText(queue and "" or STOCK)
  v.route:SetText(CP.Plans(E.CharacterKey()).strategy == "cheapest"
    and "Materials: cheapest of buying and making" or "Materials: buy all")
  v.prices:SetText(checking and "Checking the price file..." or detail or "")
  v.previous:SetShown(v.offset > 0)
  v.more:SetShown(v.offset + v.pageSize < v.count)
  v.drawn, v.age = signature(v), 0
end

function V.Build(parent, redraw)
  local v = { tab = "queue", offset = 0, age = 0, count = 0, pageSize = QUEUE_ROWS, queueRows = {}, gatherRows = {} }
  local page = CreateFrame("Frame", nil, parent)
  page:SetPoint("TOPLEFT", 0, 0)
  page:SetSize(W, H)
  v.page = page
  local function button(owner, caption, width, onClick)
    local b = U.Control(owner, caption, width, 18)
    b:SetScript("OnClick", function() v.said = nil; onClick(); redraw() end)
    return b
  end
  local function tab(name) return function() v.tab, v.offset, v.sure = name, 0, nil end end
  v.queueTab = button(page, "Queue", 70, tab("queue"))
  v.queueTab:SetPoint("TOPLEFT", 0, 0)
  v.gatherTab = button(page, "Gather", 70, tab("gather"))
  v.gatherTab:SetPoint("TOPLEFT", 74, 0)
  v.stock = text(page, 12, nil, COLORS.gold)
  v.stock:SetPoint("TOPLEFT", 154, -3)
  v.stock:SetWidth(222)
  v.route = text(page, 12, nil, COLORS.muted)
  v.route:SetPoint("TOPRIGHT", -4, -3)
  v.route:SetWidth(222)
  v.route:SetJustifyH("RIGHT")

  local function body(columns)
    local b = CreateFrame("Frame", nil, page)
    b:SetPoint("TOPLEFT", 0, -22)
    b:SetSize(W, 284)
    surface(b)
    for _, c in ipairs(columns) do
      local head = text(b, 11, nil, COLORS.muted)
      head:SetPoint("TOPLEFT", c[2], -4)
      head:SetWidth(c[3])
      if c[4] then head:SetJustifyH("RIGHT") end
      head:SetText(c[1])
    end
    return b
  end
  local function line(owner, i, hover)
    local row = CreateFrame("Frame", nil, owner)
    row:SetPoint("TOPLEFT", 0, -20 - (i - 1) * ROW_H)
    row:SetSize(W, ROW_H)
    row:EnableMouse(true)
    row:SetScript("OnEnter", function(self) if self.data then hover(self) end end)
    row:SetScript("OnLeave", hideTooltip)
    return row
  end

  v.queueBody = body({ { "Recipe", 8, 172 }, { "Crafts", 184, 90, true }, { "Material cost", 290, 90, true },
    { "Est. profit", 384, 84, true } })
  for i = 1, QUEUE_ROWS do
    local row = line(v.queueBody, i, queueHover)
    row.name = cell(row, 8, 172)
    local function change(direction)
      local d = row.data
      if not d then return end
      local amount = IsShiftKeyDown and IsShiftKeyDown() and 10 or 1
      local crafts = math.max(1, math.min(MAX_CRAFTS, d.crafts + direction * amount))
      if crafts == d.crafts then return end
      local receipt = CP.Put(E.CharacterKey(), nil, d.recipeId, crafts, { unresolved = d.entry.unresolved })
      if not receipt.ok then v.said = receipt.said end
    end
    local function at(b, x) b:SetPoint("LEFT", x, 0); return b end
    row.less = at(button(row, "-", 18, function() change(-1) end), 188)
    row.count = cell(row, 208, 44)
    row.count:SetJustifyH("CENTER")
    row.plus = at(button(row, "+", 18, function() change(1) end), 256)
    row.cost = cell(row, 290, 90, true)
    row.profit = cell(row, 384, 84, true)
    local function move(step)
      return function() if row.data then CP.Move(E.CharacterKey(), row.data.recipeId, step) end end
    end
    row.up = at(button(row, "Up", 26, move(-1)), 474)
    row.down = at(button(row, "Down", 40, move(1)), 502)
    row.remove = at(button(row, "Remove", 54, function()
      local d = row.data
      if not d then return end
      if v.sure and v.sure.recipeId == d.recipeId and GetTime() - v.sure.at < SURE then
        CP.Remove(E.CharacterKey(), nil, d.recipeId)
        v.sure = nil
      else v.sure = { recipeId = d.recipeId, at = GetTime() } end
    end), 546)
    v.queueRows[i] = row
  end

  v.gatherBody = body({ { "Material", 8, 176 }, { "Needed", 264, 52, true }, { "In bags", 320, 52, true },
    { "Missing", 376, 52, true }, { "Price each", 432, 80, true }, { "Cost", 516, 80, true } })
  for i = 1, GATHER_ROWS do
    local row = line(v.gatherBody, i, gatherHover)
    row.name = cell(row, 8, 176)
    row.tag = cell(row, 188, 74, nil, COLORS.gold)
    row.needed, row.have = cell(row, 264, 52, true), cell(row, 320, 52, true)
    row.missing = cell(row, 376, 52, true)
    row.unit, row.cost = cell(row, 432, 80, true), cell(row, 516, 80, true)
    v.gatherRows[i] = row
  end

  v.message = text(page, 12)
  v.message:SetPoint("TOPLEFT", 4, -310)
  v.message:SetWidth(W - 116)
  v.prices = text(page, 11, nil, COLORS.muted)
  v.prices:SetPoint("BOTTOMLEFT", 4, 0)
  v.prices:SetWidth(W - 116)
  if v.prices.SetWordWrap then v.prices:SetWordWrap(false) end
  v.previous = button(page, "Up", 48, function() v.offset = math.max(0, v.offset - v.pageSize) end)
  v.previous:SetPoint("TOPRIGHT", -52, -310)
  v.more = button(page, "Down", 48, function() v.offset = v.offset + v.pageSize end)
  v.more:SetPoint("TOPRIGHT", 0, -310)

  local wait = 0
  page:SetScript("OnUpdate", function(_, elapsed)
    wait, v.age = wait + elapsed, v.age + elapsed
    if wait < 1 then return end
    wait = 0
    local expired = v.sure and GetTime() - v.sure.at >= SURE
    if expired then v.sure = nil end
    if expired or v.age >= SLOW or signature(v) ~= v.drawn then redraw() end
  end)
  page:Hide()
  return v
end
