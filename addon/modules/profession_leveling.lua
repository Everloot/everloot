-- Pure planner. The TypeScript reference and this Lua implementation share contract fixtures.
local E = Everloot
local P = {}
E.ProfessionLeveling = P

local EPS = 2.220446049250313e-16

local function clone(rows)
  local out = {}
  for key, value in pairs(rows or {}) do out[key] = value end
  return out
end

local function keys(rows)
  local out = {}
  for key in pairs(rows) do out[#out + 1] = key end
  table.sort(out)
  return out
end

local function whole(n)
  return type(n) == "number" and n >= 0 and n < math.huge and n % 1 == 0
end

local function meetsStanding(requirement, standings)
  return not requirement or ((standings or {})[requirement.factionId] or 0) >= requirement.standing
end

local function affordableOffer(offers, standings, bags, currencies)
  for _, offer in ipairs(offers) do
    local affordable = meetsStanding(offer.reputation, standings)
    for _, row in ipairs(offer.items or {}) do
      affordable = affordable and ((bags or {})[row.itemId] or 0) >= row.count
    end
    for _, row in ipairs(offer.currencies or {}) do
      affordable = affordable and ((currencies or {})[row.currencyId] or 0) >= row.count
    end
    if affordable then return offer end
  end
end

local function ownedPattern(source, bags)
  for _, id in ipairs(source.teachingItemIds or {}) do
    if ((bags or {})[id] or 0) > 0 then return id end
  end
end

local function needsPatternConfirmation(recipe, input, bags)
  local source = recipe.source
  if source.kind ~= "teaching-item" or ownedPattern(source, bags) then return false end
  if source.offers then return not affordableOffer(source.offers, input.standings, bags, input.currencies) end
  return recipe.trainingCopper == nil and input.eligibility[recipe.id] ~= true
end

local function price(q, count)
  q = q or {}
  local left, copper, countAH = count, 0, 0
  if left == 0 then return 0, 0, 0, 0, "covered" end
  for _, level in ipairs(q.ladder or {}) do
    local unit, supply = level[1], level[2]
    if whole(q.vendor) and q.vendor <= unit then break end
    local take = math.min(supply, left)
    countAH, copper, left = countAH + take, copper + unit * take, left - take
    if left == 0 then break end
  end
  if left == 0 then return copper, 0, countAH, 0, "covered" end
  if not q.ladder and whole(q.unit) and (not whole(q.vendor) or q.unit < q.vendor) then
    return count * q.unit, 0, count, 0, "estimate"
  end
  if whole(q.vendor) then return copper + left * q.vendor, 0, countAH, left, "covered" end
  local status = q.ladder and (q.truncated and "beyond" or "shortfall") or "unknown"
  return copper, left, count, 0, status
end

local function blocker(input, source, id, skill, rank)
  local reason
  if not source or source.kind == "observed" or (rank and source.kind == "trainer" and #(source.npcIds or {}) == 0) then
    reason = "source"
  elseif (source.minimumSkill or 0) > skill then
    reason = "skill"
  elseif source.minimumLevel and (input.characterLevel or (input.assumeRequirements and math.huge or 0)) < source.minimumLevel then
    reason = "level"
  elseif not meetsStanding(source.requiredStanding, input.standings)
    or input.eligibility[id] == false or (#(source.questIds or {}) > 0
    and input.eligibility[id] ~= true and not input.assumeRequirements) then
    reason = "prerequisite"
  end
  return reason and { skill = skill, id = id, reason = reason } or nil
end

local function split(input)
  local route = {}
  local from, cap, rank = input.fromSkill, input.trainedCap
  while from < input.targetSkill do
    local to = math.min(cap, input.targetSkill)
    if to > from then route[#route + 1] = { from = from, to = to, rank = rank } end
    if to == input.targetSkill then return route end
    from, rank = to, nil
    for _, stop in ipairs(input.rankStops) do if stop.cap == cap then rank = stop; break end end
    local issue = blocker(input, rank and rank.source, rank and rank.nextSpellId or 0, from, true)
    if issue or not rank or not rank.nextCap or rank.nextCap <= from then
      return route, issue or { skill = from, id = rank and rank.nextSpellId, reason = "source" }
    end
    cap = rank.nextCap
  end
  return route
end

local function less(a, b)
  for i = 1, #a do
    if a[i] ~= b[i] then return a[i] < b[i] end
  end
  return false
end

local function route(segment, opts, excluded)
  local first, last = segment.from, segment.to
  local actions, best = {}, { [last] = { score = { 0, 0, 0, 0, 0, 0 } } }
  for skill = first, last - 1 do actions[skill] = {} end
  for _, option in ipairs(opts) do
    local recipe = option.recipe
    if recipe.id ~= excluded then
      for _, w in ipairs(recipe.windows) do
        if w.evidence ~= "modeled" or option.modeled then
          local slope = ((w.chanceAtEnd or w.chance) - w.chance) / (w.toSkill - w.fromSkill)
          for skill = math.max(first, w.fromSkill), math.min(last, w.toSkill) - 1 do
            local chance = w.chance + slope * (skill - w.fromSkill)
            if chance > 0 and chance <= 1 and (w.evidence ~= "modeled" or chance >= 0.1 - EPS) then
              local at = actions[skill]
              at[#at + 1] = { recipe = recipe, chance = chance, points = w.points, evidence = w.evidence,
                cost = option.cost, units = option.units }
            end
          end
        end
      end
    end
  end
  for skill = last - 1, first, -1 do
    local score = clone(best[skill + 1].score)
    score[1] = score[1] + 1
    best[skill] = { score = score, next = skill + 1 }
    for _, action in ipairs(actions[skill]) do
      local nextSkill = math.min(last, skill + action.points)
      local rest, attempts = best[nextSkill].score, 1 / action.chance
      local gain = nextSkill - skill
      local candidate = { rest[1], rest[2] + (action.cost == nil and gain or 0), rest[3] + attempts * (action.cost or 0),
        rest[4] + (action.evidence == "modeled" and gain or 0), rest[5] + attempts * action.units, rest[6] + attempts }
      if less(candidate, best[skill].score) then best[skill] = { score = candidate, next = nextSkill, action = action } end
    end
  end
  local steps, skill = {}, first
  while skill < last do
    local entry = best[skill]
    if entry.action then
      local action = entry.action
      local lastStep, probabilistic, attempts = steps[#steps], action.chance < 1, 1 / action.chance
      if lastStep and lastStep.toSkill == skill and lastStep.id == action.recipe.id and lastStep.evidence == action.evidence
        and lastStep.probabilistic == probabilistic then
        lastStep.toSkill, lastStep.expectedCrafts = entry.next, lastStep.expectedCrafts + attempts
      else
        steps[#steps + 1] = { kind = "craft", id = action.recipe.id, skill = skill, toSkill = entry.next,
          expectedCrafts = attempts, probabilistic = probabilistic, evidence = action.evidence }
      end
    end
    skill = entry.next
  end
  for _, step in ipairs(steps) do step.crafts = math.ceil(step.expectedCrafts - EPS * step.expectedCrafts) end
  return steps
end

local function replay(input, candidate, endIssue, byId)
  local plan = { status = "complete", reachableSkill = input.fromSkill, inventoryKnown = input.bags ~= nil,
    steps = {}, cart = {}, leftovers = {}, producedLeftovers = {}, knownPurchaseCopper = 0, knownTrainingCopper = 0, unknownTrainingCount = 0 }
  local made, cart, bags, learned, currencies = {}, {}, clone(input.bags), clone(input.learned), clone(input.currencies)
  local function take(id, need, vendor)
    local owned = math.min(bags[id] or 0, need)
    local produced = math.min(made[id] or 0, need - owned)
    bags[id], made[id] = (bags[id] or 0) - owned, (made[id] or 0) - produced
    local row = cart[id] or { itemId = id, owned = 0, produced = 0, need = 0 }
    row.owned, row.produced, row.need = row.owned + owned, row.produced + produced, row.need + need - owned - produced
    if whole(vendor) and (not whole(row.vendorQuote) or vendor < row.vendorQuote) then row.vendorQuote = vendor end
    cart[id] = row
  end
  local function unlock(kind, id, skill, source, fee, reagents)
    local book = source.itemId or (source.kind == "teaching-item" and (source.teachingItemIds or {})[1])
    if book then take(book, 1, fee) end
    if source.kind == "trainer" then
      if whole(fee) then plan.knownTrainingCopper = plan.knownTrainingCopper + fee
      else plan.unknownTrainingCount = plan.unknownTrainingCount + 1 end
    end
    for _, row in ipairs(reagents or source.requirements or {}) do take(row.itemId, row.count) end
    plan.steps[#plan.steps + 1] = { kind = kind, id = id, skill = skill, source = source }
  end
  local function craft(step)
    local recipe = byId[step.id]
    if not learned[step.id] then
      if not recipe.source.offers and needsPatternConfirmation(recipe, input, bags) then
        return { skill = step.skill, id = step.id, reason = "prerequisite" }
      end
      if recipe.source.kind == "starter" and not input.assumeRequirements then
        return { skill = step.skill, id = step.id, reason = "capture" }
      end
      local issue = blocker(input, recipe.source, step.id, step.skill)
      if issue then return issue end
      if recipe.source.kind ~= "starter" then
        local source = recipe.source
        if source.offers then
          local pattern = ownedPattern(source, bags)
          local offer = not pattern and affordableOffer(source.offers, input.standings, bags, currencies)
          source = clone(source)
          if pattern then
            take(pattern, 1)
            source.teachingItemIds, source.npcIds = { pattern }, {}
          elseif offer then
            for _, row in ipairs(offer.items or {}) do take(row.itemId, row.count) end
            for _, row in ipairs(offer.currencies or {}) do currencies[row.currencyId] = currencies[row.currencyId] - row.count end
            plan.knownTrainingCopper = plan.knownTrainingCopper + (offer.copper or 0)
            source.npcIds, source.usedOffer = { offer.npcId }, offer
          else return { skill = step.skill, id = step.id, reason = "prerequisite" } end
          plan.steps[#plan.steps + 1] = { kind = "learnRecipe", id = step.id, skill = step.skill, source = source }
        else unlock("learnRecipe", step.id, step.skill, source, recipe.trainingCopper, recipe.unlockReagents) end
      end
      learned[step.id] = true
    end
    for _, row in ipairs(recipe.reagents) do take(row.itemId, row.count * step.crafts) end
    local output = recipe.output
    if output and output.minimum then made[output.itemId] = (made[output.itemId] or 0) + output.minimum * step.crafts end
    plan.steps[#plan.steps + 1] = step
    plan.reachableSkill = step.toSkill
  end
  for _, segment in ipairs(candidate) do
    local rank = segment.rank
    if rank then unlock("trainRank", rank.nextSpellId, segment.from, rank.source, rank.trainingCopper) end
    for _, step in ipairs(segment.steps) do
      if step.skill ~= plan.reachableSkill then break end
      plan.firstBlocker = craft(step)
      if plan.firstBlocker then break end
    end
    if plan.reachableSkill < segment.to then
      plan.firstBlocker = plan.firstBlocker or { skill = plan.reachableSkill, reason = "recipe" }
      break
    end
  end
  plan.firstBlocker = plan.firstBlocker or endIssue
  if plan.firstBlocker then plan.status = plan.reachableSkill == input.fromSkill and "blocked" or "conditional" end
  local unpriced = 0
  for _, id in ipairs(keys(cart)) do
    local row = cart[id]
    local quote = input.prices[id]
    if row.vendorQuote and (not quote or not quote.vendor or row.vendorQuote < quote.vendor) then
      quote = clone(quote)
      quote.vendor = row.vendorQuote
    end
    row.vendorQuote = nil
    row.knownCopper, row.unpriced, row.auction, row.vendor, row.pricing = price(quote, row.need)
    unpriced = unpriced + row.unpriced
    plan.knownPurchaseCopper = plan.knownPurchaseCopper + row.knownCopper
    plan.cart[#plan.cart + 1] = row
  end
  if unpriced == 0 then plan.purchaseCopper = plan.knownPurchaseCopper end
  if plan.unknownTrainingCount == 0 then plan.trainingCopper = plan.knownTrainingCopper end
  for id, value in pairs(made) do bags[id] = (bags[id] or 0) + value end
  for _, id in ipairs(keys(made)) do
    if made[id] > 0 then plan.producedLeftovers[#plan.producedLeftovers + 1] = { itemId = id, count = made[id] } end
  end
  if #candidate > 0 then
    for _, id in ipairs(keys(bags)) do
      if bags[id] > 0 then plan.leftovers[#plan.leftovers + 1] = { itemId = id, count = bags[id] } end
    end
  end
  local modeled = 0
  for _, step in ipairs(plan.steps) do
    if step.kind == "craft" and step.probabilistic then modeled = modeled + step.expectedCrafts end
  end
  return plan, { -plan.reachableSkill, unpriced + plan.unknownTrainingCount,
    plan.knownPurchaseCopper + plan.knownTrainingCopper, modeled }
end

function P.Plan(provided)
  local input = clone(provided)
  input.learned, input.eligibility, input.prices = input.learned or {}, input.eligibility or {}, input.prices or {}
  local from, target, cap = input.fromSkill, input.targetSkill, input.trainedCap
  if not whole(from) or not whole(target) or not whole(cap) or from < 1 or from > cap or target < from or target > 500 then
    local plan = replay(input, {}, nil, {})
    plan.status = "invalid"
    return plan
  end
  local segments, issue = split(input)
  local byId, direct, discounted = {}, {}, {}
  for _, recipe in ipairs(input.recipes) do byId[recipe.id] = recipe end
  for _, id in ipairs(keys(byId)) do
    local recipe, learned = byId[id], input.learned[id]
    local source = recipe.source
    local impossible = source.kind == "observed" or input.eligibility[id] == false
      or not meetsStanding(source.requiredStanding, input.standings)
      or (#(source.questIds or {}) > 0 and input.eligibility[id] ~= true and not input.assumeRequirements)
      or needsPatternConfirmation(recipe, input, input.bags)
      or (source.kind == "starter" and (learned == false or input.learnedComplete) and not input.assumeRequirements)
      or (source.minimumLevel and input.characterLevel and input.characterLevel < source.minimumLevel)
    if learned or not impossible then
      local costs, unknown, units = { 0, 0 }, { 0, 0 }, 0
      for _, row in ipairs(recipe.reagents) do
        units = units + row.count
        local priceRow = input.prices[row.itemId]
        local bagQty = input.bags and input.bags[row.itemId] or 0
        local p1, u1 = price(priceRow, row.count)
        local p2, u2 = price(priceRow, math.max(0, row.count - bagQty))
        costs[1], costs[2], unknown[1], unknown[2] = costs[1] + p1, costs[2] + p2, unknown[1] + u1, unknown[2] + u2
      end
      direct[#direct + 1] = { recipe = recipe, cost = unknown[1] == 0 and costs[1] or nil, units = units, modeled = input.allowModeled }
      discounted[#discounted + 1] = { recipe = recipe, cost = unknown[2] == 0 and costs[2] or nil, units = units, modeled = input.allowModeled }
    end
  end
  local best, bestScore
  local seen, excluded, excludedSet = {}, {}, {}
  local function consider(options, without, seed)
    local candidate, signature = {}, {}
    for _, segment in ipairs(segments) do
      local row = clone(segment)
      row.steps = route(segment, options, without)
      candidate[#candidate + 1] = row
      for _, step in ipairs(row.steps) do
        signature[#signature + 1] = step.skill .. ":" .. step.id
        if seed and not excludedSet[step.id] and #excluded < 6 then
          excludedSet[step.id] = true
          excluded[#excluded + 1] = step.id
        end
      end
    end
    local key = table.concat(signature, ",")
    if seen[key] then return end
    seen[key] = true
    local plan, score = replay(input, candidate, issue, byId)
    if not bestScore or less(score, bestScore) then best, bestScore = plan, score end
  end
  consider(direct, nil, true)
  consider(discounted, nil, true)
  for _, id in ipairs(excluded) do consider(direct, id) end
  return best
end
