-- Live inputs and presentation for the in-game leveling route.
local E = Everloot
local V = {}
E.ProfessionLevelingView = V

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d, f, g, h = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b), E.Readable(c), E.Readable(d), E.Readable(f), E.Readable(g), E.Readable(h) end
end

local function identity()
  return E.CharacterKey(), E.CurrentRealm(), E:MarketHouse()
end

function V.Professions()
  local byId, rows = {}, {}
  for _, p in ipairs(E.ProfessionLevelingData.professions) do byId[p.id] = p end
  local indices = { read(GetProfessions) }
  for i = 1, 6 do
    if indices[i] then
      local name, _, skill, cap, _, _, id = read(GetProfessionInfo, indices[i])
      if byId[id] and type(skill) == "number" and type(cap) == "number" and skill > 0 and cap >= skill then
        rows[#rows + 1] = { id = id, name = name, skill = skill, cap = cap, catalog = byId[id] }
      end
    end
  end
  return rows
end

function V.Current()
  local owner, realm, house = identity()
  local active = V.Active
  if active and active.owner == owner and active.realm == realm and active.house == house then return active end
end

local function quotes(catalog, realm, house)
  local C, H = E.Crafting, E.CraftingHistory
  local context = C and E.Window and E.Window.CraftContext and E.Window.CraftContext(realm, house)
  local rows = {}
  local function need(id)
    if rows[id] then return end
    local unit, source, observed
    if context then unit, source, observed = context:Market(id) end
    local ladder, truncated, at
    if H and H.PriceLadder and (not source or source == "scan" or source == "community") then
      ladder, truncated, at = H.PriceLadder(realm, house, id, time())
    end
    rows[id] = { vendor = catalog.vendorBuyCopper[id], unit = unit, ladder = ladder, truncated = truncated,
      source = source, observed = observed, at = at }
  end
  for _, recipe in ipairs(catalog.recipes) do
    for _, row in ipairs(recipe.reagents) do need(row.itemId) end
    for _, row in ipairs(recipe.unlockReagents or {}) do need(row.itemId) end
    if recipe.source.kind == "teaching-item" and recipe.source.teachingItemIds[1] then need(recipe.source.teachingItemIds[1]) end
  end
  for _, rank in ipairs(catalog.rankStops) do
    local source = rank.source
    if source and source.itemId then need(source.itemId) end
    for _, row in ipairs(source and source.requirements or {}) do need(row.itemId) end
  end
  return rows
end

function V.Plan(id, target, modeled)
  local owner, realm, house = identity()
  local profession
  for _, row in ipairs(V.Professions()) do if row.id == id then profession = row; break end end
  if not (owner and profession) then V.Active = nil; return nil end
  local known = E.CraftingPlan and E.CraftingPlan.Known(owner) or {}
  local learned, eligibility = {}, {}
  for spellId in pairs(known) do learned[spellId] = true end
  local function quests(spellId, source)
    if not (source and source.questIds) then return end
    for _, questId in ipairs(source.questIds) do
      if C_QuestLog and ((source.kind == "trainer" and read(C_QuestLog.IsQuestFlaggedCompleted, questId))
        or (source.kind == "quest" and read(C_QuestLog.IsOnQuest, questId))) then
        eligibility[spellId] = true
        return
      end
    end
  end
  local catalog = profession.catalog
  for _, recipe in ipairs(catalog.recipes) do quests(recipe.id, recipe.source) end
  for _, rank in ipairs(catalog.rankStops) do quests(rank.nextSpellId, rank.source) end
  local standings, currencies = {}, {}
  for factionId, row in pairs(E.Completion and E.Completion.Standings and E.Completion.Standings() or {}) do
    standings[factionId] = row.reaction
  end
  local function readStanding(requirement)
    local id = requirement and requirement.factionId
    if not id or standings[id] ~= nil then return end
    local row = C_Reputation and read(C_Reputation.GetFactionDataByID, id)
    local reaction = type(row) == "table" and E.Readable(row.reaction)
    standings[id] = type(reaction) == "number" and reaction or 0
  end
  for _, recipe in ipairs(catalog.recipes) do
    readStanding(recipe.source.requiredStanding)
    for _, offer in ipairs(recipe.source.offers or {}) do
      readStanding(offer.reputation)
      for _, cost in ipairs(offer.currencies or {}) do
        if currencies[cost.currencyId] == nil then
          local info = C_CurrencyInfo and read(C_CurrencyInfo.GetCurrencyInfo, cost.currencyId)
          local quantity = type(info) == "table" and E.Readable(info.quantity)
          currencies[cost.currencyId] = type(quantity) == "number" and quantity or 0
        end
      end
    end
  end
  local bags = E.Inventory and E.Inventory.CurrentBags and E.Inventory.CurrentBags()
  local prices = quotes(catalog, realm, house)
  local plan = E.ProfessionLeveling.Plan({
    fromSkill = profession.skill, targetSkill = math.max(profession.skill, target), trainedCap = profession.cap, characterLevel = read(UnitLevel, "player"),
    allowModeled = modeled, bags = bags, learned = learned, eligibility = eligibility, standings = standings, currencies = currencies,
    prices = prices, recipes = catalog.recipes, rankStops = catalog.rankStops,
  })
  local shoppingKey = { owner, tostring(id), tostring(target), tostring(modeled) }
  for _, row in ipairs(plan.cart) do
    if row.auction > 0 then shoppingKey[#shoppingKey + 1] = row.itemId .. ":" .. row.auction end
  end
  shoppingKey = table.concat(shoppingKey, "|")
  local version, build = read(GetBuildInfo)
  local previous = V.Current()
  V.Active = { owner = owner, realm = realm, house = house, profession = profession, target = target, modeled = modeled,
    plan = plan, prices = prices, shoppingKey = shoppingKey, newerBuild = type(version) == "string" and build and
      (version .. "." .. build) ~= E.ProfessionLevelingData.build }
  if E.Shopping and E.Shopping.source == "leveling" and (not previous or previous.shoppingKey ~= shoppingKey) then
    E.Shopping.Invalidate("leveling")
  end
  return plan
end

function V.ShopPlan(fresh)
  local active = V.Active
  local owner, realm = identity()
  if not active or active.owner ~= owner or active.realm ~= realm then return nil end
  if not V.Current() then fresh = true end
  if not active then return nil end
  if fresh then
    V.Plan(active.profession.id, active.target, active.modeled)
    active = V.Current()
    if not active then return nil end
  end
  local plan = active.plan
  local rows, unpriced = {}, {}
  for _, row in ipairs(plan.cart) do
    if row.auction > 0 then
      local name = E.Shopping.ItemName(row.itemId) or ("Item " .. row.itemId)
      rows[#rows + 1] = { id = row.itemId, item = name, need = row.auction,
        full = row.need + row.owned + row.produced, have = row.owned }
      if row.unpriced > 0 then unpriced[#unpriced + 1] = row.itemId end
    end
  end
  return { name = active.profession.name .. " leveling", own = true, coverage = { counted = plan.inventoryKnown, reason = "unavailable" },
    rows = rows, entries = plan.steps, searchable = plan.inventoryKnown and #rows > 0,
    searchWhy = plan.inventoryKnown and "No Auction House materials currently needed." or "Open your bags to check the remaining quantities.",
    omitted = {}, unresolved = {}, limits = {}, unpriced = unpriced }
end

local REASONS = { source = "training or recipe source is unverified", recipe = "no eligible recipe in the catalog",
  capture = "open your profession window to confirm learned recipes", prerequisite = "check the quest or prerequisite",
  skill = "the source requires more profession skill", level = "the source requires a higher character level" }

local function spellName(id)
  local name = C_Spell and read(C_Spell.GetSpellName, id)
  return name or ("Recipe " .. id)
end

local function stepText(step)
  if step.kind == "craft" then
    return step.skill .. "-" .. step.toSkill .. "   Craft " .. step.crafts .. " x " .. spellName(step.id) ..
      (step.probabilistic and " (estimated)" or "")
  end
  local source = step.source
  local offer = source.usedOffer
  local detail = offer and ", vendor " .. offer.npcId
    or source.itemId and ", book " .. source.itemId
    or source.teachingItemIds and source.teachingItemIds[1] and ", item " .. source.teachingItemIds[1]
    or source.npcIds and source.npcIds[1] and ", trainer " .. table.concat(source.npcIds, "/")
    or source.questIds and source.questIds[1] and ", quest " .. table.concat(source.questIds, "/") or ""
  if offer then
    for _, row in ipairs(offer.items or {}) do
      local name = E.Shopping and E.Shopping.ItemName(row.itemId) or "item " .. row.itemId
      detail = detail .. ", " .. row.count .. " x " .. name
    end
    for _, row in ipairs(offer.currencies or {}) do
      local currency = C_CurrencyInfo and read(C_CurrencyInfo.GetCurrencyInfo, row.currencyId)
      local name = type(currency) == "table" and E.Readable(currency.name) or "currency " .. row.currencyId
      detail = detail .. ", " .. row.count .. " " .. name
    end
  end
  return step.skill .. "   " .. (step.kind == "trainRank" and "Train " or "Learn ") .. spellName(step.id) .. detail
end

local function headers(view, name)
  local label = view.page:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  label:SetJustifyH("LEFT")
  label:SetPoint("TOPLEFT", 8, name)
  label:SetPoint("TOPRIGHT", -8, name)
  return label
end

function V.Build(parent, refresh)
  local view = { page = CreateFrame("Frame", nil, parent), offset = 0, modeled = true, kind = "route" }
  view.page:SetAllPoints()
  local function button(label, x, action, width)
    local b = CreateFrame("Button", nil, view.page, "UIPanelButtonTemplate")
    b:SetPoint("TOPLEFT", x, -4)
    b:SetSize(width or 92, 22)
    b:SetText(label)
    b:SetScript("OnClick", function() action(); refresh() end)
    return b
  end
  view.select = button("Profession", 8, function()
    local rows = V.Professions()
    for i, p in ipairs(rows) do
      if p.id == view.id then view.id = rows[i % #rows + 1].id; break end
    end
    view.target:SetText(""); view.offset = 0
  end, 118)
  view.target = CreateFrame("EditBox", nil, view.page, "InputBoxTemplate")
  view.target:SetPoint("TOPLEFT", 137, -4)
  view.target:SetSize(47, 22)
  view.target:SetAutoFocus(false)
  view.target:SetNumeric(true)
  view.target:SetMaxLetters(3)
  view.target:SetScript("OnEnterPressed", function(box) box:ClearFocus(); view.offset = 0; refresh() end)
  button("Plan to target", 190, function() view.offset = 0; view.target:ClearFocus() end, 101)
  view.chance = button("Estimates on", 298, function() view.modeled = not view.modeled; view.offset = 0 end, 107)
  view.cart = button("Materials", 412, function()
    view.kind = view.kind == "route" and "cart" or view.kind == "cart" and "outputs" or "route"
    view.offset = 0
  end)
  view.shop = button("AH Shopping", 511, function()
    if E.Shopping and V.Current() then
      E.Shopping.SetSource("leveling")
      if E.AuctionTab and E.AuctionTab.OpenLevelingShopping then E.AuctionTab.OpenLevelingShopping() end
    end
  end, 90)
  view.title, view.summary, view.note = headers(view, -35), headers(view, -55), headers(view, -75)
  view.lines = {}
  for i = 1, 11 do view.lines[i] = headers(view, -98 - (i - 1) * 16) end
  local prev = button("Previous", 8, function() view.offset = math.max(0, view.offset - 11) end, 74)
  prev:ClearAllPoints(); prev:SetPoint("BOTTOMLEFT", 8, 36)
  local nextPage = button("Next", 91, function() view.offset = view.offset + 11 end, 64)
  nextPage:ClearAllPoints(); nextPage:SetPoint("BOTTOMLEFT", 87, 36)
  view.page:Hide()
  return view
end

function V.Refresh(view, fresh)
  local profession
  for _, row in ipairs(V.Professions()) do
    profession = profession or row
    if row.id == view.id then profession = row; break end
  end
  local lines = {}
  if not profession then
    view.title:SetText("No supported crafting profession found.")
    view.summary:SetText(""); view.note:SetText("")
  else
    view.id = profession.id
    view.select:SetText(profession.name)
    local target = tonumber(view.target:GetText())
    if not target then target = math.max(profession.skill, profession.cap); view.target:SetText(tostring(target)) end
    local active = V.Current()
    local same = active and active.profession.id == view.id and active.profession.skill == profession.skill
      and active.profession.cap == profession.cap and active.target == target and active.modeled == view.modeled
    local plan = not fresh and same and active.plan or V.Plan(view.id, target, view.modeled)
    view.title:SetText(profession.name .. "   Skill " .. profession.skill .. " / " .. profession.cap .. "   Target " .. target)
    view.chance:SetText(view.modeled and "Estimates on" or "Guaranteed")
    view.cart:SetText(view.kind == "route" and "Materials" or view.kind == "cart" and "Outputs" or "Route")
    local function cost(value, known)
      return value and E.Window.Money(value) or ("unknown (" .. E.Window.Money(known) .. " priced)")
    end
    view.summary:SetText(plan and ("Purchases " .. cost(plan.purchaseCopper, plan.knownPurchaseCopper) ..
      "   Training " .. cost(plan.trainingCopper, plan.knownTrainingCopper)) or "")
    local issue = plan and plan.firstBlocker
    local note = plan and (plan.inventoryKnown and "Current bags counted" or "Bags unavailable") or ""
    if V.Active and V.Active.newerBuild then note = note .. "   Catalog " .. E.ProfessionLevelingData.build end
    if plan and plan.status == "invalid" then note = "Choose a target between your current skill and 300." end
    if target <= profession.skill then note = "Target reached. " .. note end
    if issue then note = "Stops at " .. issue.skill .. " - " .. (REASONS[issue.reason] or issue.reason) .. "   " .. note end
    view.note:SetText(note)
    if plan and view.kind == "route" then
      local recipes = {}
      for _, recipe in ipairs(profession.catalog.recipes) do recipes[recipe.id] = recipe end
      for _, step in ipairs(plan.steps) do
        local recipe = step.kind == "craft" and recipes[step.id]
        local requires = recipe and (recipe.focusId or recipe.toolIds or recipe.toolCategoryIds)
        lines[#lines + 1] = stepText(step) .. (requires and " - check required tool or station" or "")
      end
    elseif plan and view.kind == "outputs" then
      local now = time()
      for _, row in ipairs(plan.producedLeftovers) do
        local name = E.Shopping.ItemName(row.itemId) or ("Item " .. row.itemId)
        local paid = E.Ledger and E.Ledger.PaidItemSummary(V.Active.realm, row.itemId, now - 7 * 86400, now)
        lines[#lines + 1] = name .. "   Surplus " .. row.count .. "   " ..
          (paid and ("Your paid units on this realm / 7d: " .. paid.units) or "Demand unknown")
      end
      if #lines == 0 then lines[1] = "No confirmed output expected to remain after the route." end
    elseif plan then
      for _, row in ipairs(plan.cart) do
        local name = E.Shopping.ItemName(row.itemId) or ("Item " .. row.itemId)
        local price = V.Active.prices[row.itemId]
        local basis = price and price.at and ("   scan " .. date("!%Y-%m-%d", price.at))
          or price and price.source and ("   " .. price.source .. (price.observed and " " .. price.observed or "")) or ""
        if row.pricing == "beyond" then basis = basis .. "   beyond recorded depth"
        elseif row.pricing == "shortfall" then basis = basis .. "   insufficient listed stock" end
        lines[#lines + 1] = name .. "   Bag " .. row.owned .. "   Made " .. row.produced .. "   Buy " .. row.need ..
          " (vendor " .. row.vendor .. ", AH " .. row.auction .. ")" ..
          (row.unpriced > 0 and ("   " .. row.unpriced .. " unpriced") or "") .. basis
      end
    end
  end
  view.offset = math.min(view.offset, math.floor(math.max(0, #lines - 1) / 11) * 11)
  for i, line in ipairs(view.lines) do line:SetText(lines[view.offset + i] or "") end
end

function V.Changed()
  local active = V.Active
  local owner, realm = identity()
  if active and (active.owner ~= owner or active.realm ~= realm) then active = nil end
  if E.Shopping and E.Shopping.source == "leveling" then E.Shopping.Invalidate("leveling") end
  local frame = E.Window and E.Window.frame
  local page = frame and frame.professions
  if page and page.mode == "leveling" and E.Window.view == "professions" and frame:IsShown() then V.Refresh(page.leveling, true)
  elseif active and E.Shopping and E.Shopping.source == "leveling" then V.Plan(active.profession.id, active.target, active.modeled) end
  if E.Shopping and E.Shopping.source == "leveling" and E.Shopping.OnChange then E.Shopping.OnChange() end
end

local pending
function V.Schedule()
  if not V.Active or pending then return end
  if not (C_Timer and C_Timer.After) then V.Changed(); return end
  pending = true
  C_Timer.After(0.2, function() pending = nil; V.Changed() end)
end
