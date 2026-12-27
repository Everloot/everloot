-- What a held material could become through this character's own recipes, and where along the way selling pays most.
-- The recipe planner (crafting_plan.lua) works down from a wanted item; this walks forward from a held one. It adds no
-- price, cooldown or conversion rule of its own:
--   recipes     CP.Known, the recipes this character has learned (never a bundled list)
--   cooldowns   CP.Capacity, CP.Group and C.PlanOptions, as the planner uses them
--   auction     Disenchant.Price: this house only, with the addon's age and thin market rule
--   merchants   Context:Quote, a unit price this character saw; Context:VendorSell, what a vendor pays
--   the cut     Context.cut, this house's
--   disenchants Disenchant.Band, Yields and Value, only as a last step and never the best stop
-- Everything is worked out when asked and nothing is saved, uploaded, crafted, bought, sold or moved.
local E = Everloot
local S = {}
E.Shuffles = S

S.MAX_CRAFTS = 4    -- the longest path, in different recipes
S.MAX_STEPS = 300   -- the most steps listed for one material; the page says when this or the path length cut it short
local ENCHANTING = 333 -- the skill line the profession book gives for Enchanting

local function whole(n) return type(n) == "number" and n >= 1 and n <= 9007199254740991 and n == math.floor(n) end

-- One look at the bags, recipes and prices. Each item is priced once.
local function look()
  local C, CP = E.Crafting, E.CraftingPlan
  local key = E.CharacterKey and E.CharacterKey() or nil
  local house = E:MarketHouse()
  local realm = E.CurrentAuctionMarket()
  local view = {
    realm = realm, house = house, known = CP.Known(key), evidence = C.PlanOptions(key),
    context = C.Context(realm, house, { source = "everloot" }),
    -- With no realm and house there is no auction price, so its quotes are the merchant prices alone.
    merchants = C.Context(nil, nil, { source = "everloot" }),
    prices = {}, labels = {}, uses = {}, unclear = 0, caps = {}, groupCap = {},
  }
  view.cut = view.context.cut
  -- The planner's reading of cooldowns: how many crafts each recipe allows now, and the least any current read allows
  -- in each group that shares a cooldown.
  local ids = {}
  for id in pairs(view.known) do ids[#ids + 1] = id end
  table.sort(ids)
  for _, id in ipairs(ids) do
    local r = view.known[id]
    if type(r.reagents) ~= "table" or #r.reagents == 0 then
      view.unclear = view.unclear + 1
    else
      local counts, order = {}, {}
      for _, g in ipairs(r.reagents) do
        if not counts[g.itemId] then order[#order + 1] = g.itemId end
        counts[g.itemId] = (counts[g.itemId] or 0) + g.count
      end
      r.counts, r.order = counts, order
      for _, itemId in ipairs(order) do
        local list = view.uses[itemId] or {}
        view.uses[itemId] = list
        list[#list + 1] = r
      end
    end
    local cap, reason, detail = CP.Capacity(r, { noCooldown = view.evidence.noCooldown, limited = view.evidence.limited,
      readCooldown = view.evidence.readCooldown, detail = view.evidence.capacityDetail })
    r.group = CP.Group(r, view.evidence.limited)
    view.caps[id] = { count = cap, detail = detail }
    if r.group and CP.CurrentRead(reason, detail) then
      view.groupCap[r.group] = math.min(view.groupCap[r.group] or math.huge, cap)
    end
  end
  return view
end

-- Reasons that go away by themselves. While one of them hides a figure, no stop is called the best.
local LOADING = "The vendor value is still loading"
local CHECKING = "Price data is still being checked"

-- The auction price of one unit here: { unit, label } or { why, label? } when it is missing or not current.
local function auction(view, id)
  local p = view.prices[id]
  if p then return p end
  p = {}
  view.prices[id] = p
  if not view.house then p.why = "This auction house is not known"; return p end
  local unit, fresh, label = E.Disenchant.Price(view.realm, id)
  p.label = label
  if not whole(unit) then p.why = E:PriceFile(view.realm, view.house).status == "verifying" and CHECKING or "No price at this house"
  elseif not fresh then p.why = "Price is old or uncertain: " .. tostring(label)
  else
    p.unit = unit
    if label then view.labels[label] = true end
  end
  return p
end

-- What `count` units bring: the higher of the auction after this house's cut and a vendor. Nil and the reason while the
-- auction price is missing or not current, even when a vendor buys the item, and while the vendor value still loads.
local function sale(view, id, count)
  local price = auction(view, id)
  local vendorUnit, pending = view.context:VendorSell(id)
  if pending then view.pending = true end
  local vendor = vendorUnit and vendorUnit * count or nil
  if not price.unit then return nil, price.why, vendor end
  if pending then return nil, LOADING end
  local net = math.floor(price.unit * count * (100 - view.cut) / 100)
  local best = vendor and vendor > net and vendor or net
  return { net = net, vendor = vendor, best = best, buyer = best == net and "auction" or "vendor", label = price.label }
end

-- Context:Quote does not say when a merchant price was seen, so the day comes from the saved entry it was read from.
local function merchantLabel(id)
  return "a merchant price you saw " .. date("!%Y-%m-%d", EverlootDB.vendorUnitPrices[E.CharacterKey()][id].at)
end

-- What one unit costs: { unit, label } or { why }.
local function cost(view, id)
  local price = auction(view, id)
  if price.why == CHECKING then return price end -- it may turn out cheaper than the merchant
  local q = view.merchants:Quote(id)
  if q and q.vendor and (not price.unit or q.unit < price.unit) then
    return { unit = q.unit, label = merchantLabel(id), vendor = true }
  end
  return price
end

function S.Name(view, id) return (view.context:Name(id) or ("Item " .. id)):gsub("|", "||") end

-- The bags: { [itemId] = { count, free, unsure } }; free leaves out bound copies, unsure is set when the client does
-- not say whether a copy is bound. Nil and the reason when they cannot be read.
local function bags()
  local entries = E.Inventory and E.Inventory.CurrentBagItems and E.Inventory.CurrentBagItems()
  if type(entries) ~= "table" then return nil, "Your bags could not be read. Try Refresh." end
  local out = {}
  for _, copy in ipairs(entries) do
    local held = out[copy.id] or { count = 0, free = 0 }
    out[copy.id] = held
    held.count = held.count + copy.count
    if copy.bound ~= true then held.free = held.free + copy.count end
    if type(copy.bound) ~= "boolean" then held.unsure = true end
  end
  return out
end

--- The materials in the bags that at least one learned recipe uses, by name: { { id, name, count, bound } }. count
--- leaves out bound copies, which no house takes. Nil and the reason when the bags cannot be read.
function S.Materials()
  local held, why = bags()
  if not held then return nil, why end
  local view = look()
  local out = {}
  for id, h in pairs(held) do
    if view.uses[id] and h.free > 0 then
      out[#out + 1] = { id = id, name = S.Name(view, id), count = h.free, bound = h.count - h.free }
    end
  end
  table.sort(out, function(a, b)
    if a.name ~= b.name then return a.name < b.name end
    return a.id < b.id
  end)
  return out, nil, view
end

-- Whether this character has Enchanting, from the profession book: true, false, or nil when it cannot be read.
local function hasEnchanting()
  if type(GetProfessions) ~= "function" or type(GetProfessionInfo) ~= "function" then return nil end
  local slots = { pcall(GetProfessions) }
  if not slots[1] then return nil end
  for i = 2, 8 do
    local index = E.Readable(slots[i])
    if index then
      local ok, _, _, _, _, _, _, line = pcall(GetProfessionInfo, index)
      if ok and E.Readable(line) == ENCHANTING then return true end
    end
  end
  return false
end

-- Disenchanting everything a step makes: { gain, value, prices } or { why }, where prices says which sources and days the
-- figure rests on. Nil when the present yields do not cover the item.
local function disenchant(view, step)
  local D = E.Disenchant
  local band = D.Band(step.itemId)
  if not band then
    if not D.Item(step.itemId) then view.pending = true end
    return nil
  end
  local rows, file = D.Yields(band)
  if file and file.status == "verifying" then view.waiting = true end
  if not rows or #rows == 0 then return nil end
  local out = { materials = rows }
  if step.why then out.why = step.why; return out end
  local units, labels, checking = {}, {}, false
  for _, r in ipairs(rows) do
    units[r.id] = r.mean * step.made
    local price = auction(view, r.id)
    local label = price.label
    checking = checking or price.why == CHECKING
    if label and not labels[label] then labels[label] = true; labels[#labels + 1] = label end
  end
  table.sort(labels)
  out.prices = table.concat(labels, ", ")
  local gross, missing, fresh = D.Value(view.realm, units)
  if checking then out.why = CHECKING
  elseif missing then out.why = "A material from it has no price at this house"
  elseif not fresh then out.why = "A material from it has an old or uncertain price: " .. out.prices
  else
    out.value = math.floor(gross * (100 - view.cut) / 100)
    out.gain = out.value + step.leftoverValue - step.extraCost - view.now.best
  end
  return out
end

--- Every craft reachable from the unbound units of one held material. Nil and the reason when nothing can be said.
---   { id, name, count, now = { net, vendor?, best, buyer, label } or nil, nowWhy, nowVendor, cut, house, labels,
---     steps, best, unsettled, incomplete, unclear, stopped, pending, waiting }
--- Each step: { path = { step, ... }, recipe, recipeId, itemId, item, crafts, made, most, used, from, leftover,
---   extras = { { id, name, count, held, unit?, cost?, label?, why? } }, extraCost, leftoverValue, sale, gain, why?,
---   disenchant? }. leftoverValue and extraCost are the whole path's. A step with `why` has no gain, nor has any step
---   after it. best is the step with the highest gain above zero; nil means selling now, when `now` is known. unsettled is
---   the reason there is no best yet: a figure that still loads could change which one it is.
function S.Walk(id)
  local held, reason = bags()
  if not held then return nil, reason end
  local view = look()
  local mine = held[id]
  if not mine or mine.free < 1 then return nil, "This material is no longer in your bags." end
  local out = { id = id, name = S.Name(view, id), count = mine.free, bound = mine.count - mine.free, cut = view.cut,
    house = view.house, unclear = view.unclear, steps = {} }
  view.now, out.nowWhy, out.nowVendor = sale(view, id, mine.free)
  if view.now and mine.unsure then
    view.now, out.nowWhy = nil, "The game does not say whether these are bound"
  end
  out.now = view.now
  local enchanting = hasEnchanting()

  -- Breadth first, so a limit drops the longest paths. A node is what a path holds: its item, units and running totals.
  local queue, head = { { itemId = id, units = mine.free, depth = 0, leftoverValue = 0, extraCost = 0, visited = { [id] = true },
    used = {}, path = {}, why = not view.now and ("Selling now has no value to compare: " .. out.nowWhy) or nil } }, 1
  while queue[head] do
    local node = queue[head]
    head = head + 1
    for _, r in ipairs(view.uses[node.itemId] or {}) do
      if not (r.itemId and node.visited[r.itemId]) then
        if node.depth >= S.MAX_CRAFTS or #out.steps >= S.MAX_STEPS then out.incomplete = true; break end
        local need = r.counts[node.itemId]
        local cap = view.caps[r.recipeId]
        local room = cap.count
        if r.group then room = math.min(room, (view.groupCap[r.group] or 0) - (node.used[r.group] or 0)) end
        local enough = math.floor(node.units / need)
        local crafts = math.min(enough, math.max(room, 0))
        local step = { recipeId = r.recipeId, recipe = (r.name or ("Recipe " .. r.recipeId)):gsub("|", "||"), itemId = r.itemId,
          item = r.itemId and S.Name(view, r.itemId) or nil, from = S.Name(view, node.itemId), need = need, crafts = crafts,
          depth = node.depth + 1, extras = {}, why = node.why and (node.depth == 0 and node.why or "An earlier craft on this path has no known result") }
        step.path = {}
        for i, s in ipairs(node.path) do step.path[i] = s end
        step.path[#step.path + 1] = step
        out.steps[#out.steps + 1] = step
        local open = false
        if enough < 1 then
          step.why = string.format("Needs %d %s, this path has %d", need, step.from, node.units)
        elseif crafts < 1 then
          step.why, step.detail = "Cooldown not confirmed", cap.detail
          out.stopped = true
        else
          step.leftover = node.units - crafts * need
          step.limited = crafts < enough or nil
          local left = step.leftover > 0 and sale(view, node.itemId, step.leftover) or nil
          step.leftoverValue = node.leftoverValue + (left and left.best or 0)
          step.extraCost = node.extraCost
          for _, itemId in ipairs(r.order) do
            if itemId ~= node.itemId then
              local price, count = cost(view, itemId), r.counts[itemId] * crafts
              local extra = { id = itemId, name = S.Name(view, itemId), count = count, unit = price.unit, label = price.label,
                why = price.why, held = held[itemId] and held[itemId].count or 0 }
              if price.unit then
                extra.cost = price.unit * count
                step.extraCost = step.extraCost + extra.cost
              else
                if not step.why and price.why == CHECKING then out.unsettled = CHECKING end
                step.why = step.why or (extra.name .. ": " .. price.why)
              end
              step.extras[#step.extras + 1] = extra
            end
          end
          if not (whole(r.itemId) and whole(r.minimum) and whole(r.maximum)) then
            step.why = "The result of this craft is not known"
            out.stopped = true
          else
            open = true
            step.made, step.most = crafts * r.minimum, crafts * r.maximum
            local sold, why = sale(view, r.itemId, step.made)
            step.sale = sold
            if not sold then
              if not step.why and (why == LOADING or why == CHECKING) then out.unsettled = why end
              step.why = step.why or (step.item .. ": " .. why)
            end
            if not step.why then step.gain = sold.best + step.leftoverValue - step.extraCost - view.now.best end
            if enchanting then step.disenchant = disenchant(view, step) end
          end
        end
        if step.gain and step.gain > 0 and (not out.best or step.gain > out.best.gain) then out.best = step end
        if open then
          local visited, used = { [r.itemId] = true }, {}
          for k in pairs(node.visited) do visited[k] = true end
          for k, n in pairs(node.used) do used[k] = n end
          if r.group then used[r.group] = (used[r.group] or 0) + crafts end
          queue[#queue + 1] = { itemId = r.itemId, units = step.made, depth = step.depth, leftoverValue = step.leftoverValue,
            extraCost = step.extraCost, visited = visited, used = used, path = step.path, why = step.why }
        end
      end
    end
  end
  if out.unsettled then out.best = nil end
  -- Known gains first, highest first; then the steps without one, shortest path first.
  for i, step in ipairs(out.steps) do step.order = i end
  table.sort(out.steps, function(a, b)
    if (a.gain ~= nil) ~= (b.gain ~= nil) then return a.gain ~= nil end
    if a.gain and a.gain ~= b.gain then return a.gain > b.gain end
    return a.order < b.order
  end)
  out.labels = {}
  for label in pairs(view.labels) do out.labels[#out.labels + 1] = label end
  table.sort(out.labels)
  out.enchanting = enchanting
  out.pending = view.pending
  out.waiting = view.waiting or (view.house and E:PriceFile(view.realm, view.house).status == "verifying") or false
  return out
end

--- Changes whenever a scan, a search result, a recipe read or the house could change the answer, and when a price gets too
--- old. The scan and the searches are checked against the age rule each time; the minute covers what else has an age, the
--- merchant prices and the public days.
function S.Stamp()
  local house, realm = E:MarketHouse(), E.CurrentAuctionMarket()
  local scan = house and E:OwnScan(realm, house) or nil
  local at, now = scan and (scan.scanAt or scan.at), time()
  local oldest, searches = now - E.STALE_DAYS * 24 * 60 * 60, 0
  for _, row in pairs(E.AuctionSeen and E.AuctionSeen.Store(realm, house) or {}) do
    if row[6] >= oldest then searches = searches + 1 end
  end
  local known = 0
  local mine = EverlootDB and EverlootDB.craftingKnown and E.CharacterKey and EverlootDB.craftingKnown[E.CharacterKey() or ""]
  for _, p in pairs(type(mine) == "table" and mine or {}) do
    if type(p) == "table" and type(p.updatedAt) == "number" then known = math.max(known, p.updatedAt) end
  end
  return table.concat({ tostring(realm), tostring(house), tostring(scan and scan.scanId), tostring(at), tostring(at and at >= oldest),
    tostring(E.AuctionSeen and E.AuctionSeen.revision), searches, known, math.floor(now / 60) }, "|")
end
