-- Live inputs and presentation for the in-game leveling route.
local E = Everloot
local V = {}
E.ProfessionLevelingView = V
local UNKNOWN_ICON = "Interface\\Icons\\INV_Misc_QuestionMark"

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d, f, g, h = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b), E.Readable(c), E.Readable(d), E.Readable(f), E.Readable(g), E.Readable(h) end
end

local function identity()
  return E.CharacterKey(), E.CurrentAuctionMarket(), E:MarketHouse()
end

function V.Professions()
  local byId, rows = {}, {}
  for _, p in ipairs(E.ProfessionLevelingData.professions) do byId[p.id] = p end
  local indices = { read(GetProfessions) }
  for i = 1, 6 do
    if indices[i] then
      local name, icon, skill, cap, _, _, id = read(GetProfessionInfo, indices[i])
      if byId[id] and type(skill) == "number" and type(cap) == "number" and skill > 0 and cap >= skill then
        rows[#rows + 1] = { id = id, name = name, icon = icon, skill = skill, cap = cap, catalog = byId[id] }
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
  return rows, context and context:RouteChecking()
end

function V.Plan(id, target, modeled, goal, routeKey)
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
  local recipesReady = C_TradeSkillUI and (not C_TradeSkillUI.IsTradeSkillReady or read(C_TradeSkillUI.IsTradeSkillReady))
  for _, recipe in ipairs(catalog.recipes) do
    quests(recipe.id, recipe.source)
    if not learned[recipe.id] and recipesReady then
      local live = read(C_TradeSkillUI.GetRecipeInfo, recipe.id)
      if type(live) == "table" and E.Readable(live.learned) == true then learned[recipe.id] = true end
    end
  end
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
  local prices, checking = quotes(catalog, realm, house)
  if checking then
    -- Prices choose the route, so none is named until they are checked; what the player asked for waits with it.
    local previous = V.Current()
    V.Active = { owner = owner, realm = realm, house = house, place = E.AuctionPlace(), profession = profession, target = target,
      modeled = modeled, goal = goal, routeKey = routeKey or "recommended", bags = bags, checking = true }
    E.AfterPriceCheck("leveling", V.Schedule)
    if E.Shopping and E.Shopping.source == "leveling" and not (previous and previous.checking) then
      E.Shopping.Invalidate("leveling")
    end
    return nil
  end
  local vendorValues
  if goal == "netVendor" and E.Crafting and E.Crafting.VendorSell then
    vendorValues = {}
    for _, recipe in ipairs(catalog.recipes) do
      local output = recipe.output and recipe.output.itemId
      if output and vendorValues[output] == nil then vendorValues[output] = E.Crafting.VendorSell(output) or false end
    end
  end
  local plan, choices = E.ProfessionLeveling.Plan({
    fromSkill = profession.skill, targetSkill = math.max(profession.skill, target), trainedCap = profession.cap, characterLevel = read(UnitLevel, "player"),
    allowModeled = modeled, goal = goal, bags = bags, learned = learned, eligibility = eligibility, standings = standings, currencies = currencies,
    prices = prices, recipes = catalog.recipes, rankStops = catalog.rankStops, vendorValues = vendorValues, compareRoutes = true,
  })
  local selected = "recommended"
  for _, choice in ipairs(choices or {}) do
    if choice.key == routeKey then plan, selected = choice.plan, choice.key; break end
  end
  local shoppingKey = { owner, tostring(id), tostring(target), tostring(modeled), tostring(goal) }
  for _, row in ipairs(plan.cart) do
    if row.auction > 0 then shoppingKey[#shoppingKey + 1] = row.itemId .. ":" .. row.auction end
  end
  shoppingKey = table.concat(shoppingKey, "|")
  local version, build = read(GetBuildInfo)
  local previous = V.Current()
  V.Active = { owner = owner, realm = realm, house = house, place = E.AuctionPlace(), profession = profession, target = target,
    modeled = modeled, goal = goal, plan = plan, choices = choices, routeKey = selected, bags = bags, prices = prices, copper = read(GetMoney),
    characterRealm = E.CurrentRealm(),
    shoppingKey = shoppingKey, newerBuild = type(version) == "string" and build and
      (version .. "." .. build) ~= E.ProfessionLevelingData.build }
  if E.Shopping and E.Shopping.source == "leveling" and (not previous or previous.shoppingKey ~= shoppingKey) then
    E.Shopping.Invalidate("leveling")
  end
  return plan
end

function V.ShopPlan(fresh)
  local active = V.Active
  if not active or active.owner ~= E.CharacterKey() or active.place ~= E.AuctionPlace() then return nil end
  if active.checking or not V.Current() then fresh = true end
  if not active then return nil end
  if fresh then
    V.Plan(active.profession.id, active.target, active.modeled, active.goal, active.routeKey)
    active = V.Current()
    if not active then return nil end
  end
  local plan, rows, unpriced = active.plan, {}, {}
  if active.checking then
    return { name = active.profession.name .. " leveling", own = true, checking = true, rows = rows, entries = {},
      coverage = { counted = active.bags ~= nil, reason = "unavailable" }, searchable = false,
      searchWhy = "Prices are being checked. The list fills in when that is done.",
      omitted = {}, unresolved = {}, limits = {}, unpriced = unpriced }
  end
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

local REASONS = { source = "Training source unknown", recipe = "No usable recipe for the next point",
  capture = "Open your profession book to read learned recipes", prerequisite = "Recipe requirements not met",
  skill = "Recipe requires more profession skill", level = "Recipe requires a higher character level" }

local function spellName(id)
  local name = C_Spell and read(C_Spell.GetSpellName, id)
  return name or ("Recipe " .. id)
end

local function liveItemName(id)
  local name = C_Item and read(C_Item.GetItemNameByID, id)
  return (type(name) == "string" and name ~= "" and name) or (E.Shopping and E.Shopping.ItemName(id))
end

local function itemName(id)
  return liveItemName(id) or ("Item " .. id)
end

local function questName(id)
  local name = C_QuestLog and read(C_QuestLog.GetTitleForQuestID, id)
  if type(name) == "string" and name ~= "" then return name end
  if id == 6610 then return "Clamlette Surprise" end
  return "quest " .. id
end

local function questNames(ids)
  local names = {}
  for _, id in ipairs(ids) do names[#names + 1] = questName(id) end
  return table.concat(names, " or ")
end

local function stepText(step)
  if step.kind == "craft" then
    return step.skill .. "-" .. step.toSkill .. "   Craft " .. step.crafts .. " x " .. spellName(step.id) ..
      (step.probabilistic and " (estimated)" or "")
  end
  local source = step.source
  local offer = source.usedOffer
  local detail = offer and ", vendor " .. offer.npcId
    or source.itemId and (", " .. (liveItemName(source.itemId) or "training book"))
    or source.teachingItemIds and source.teachingItemIds[1] and (", " .. (liveItemName(source.teachingItemIds[1]) or "recipe item"))
    or source.npcIds and source.npcIds[1] and ", trainer " .. table.concat(source.npcIds, "/")
    or source.questIds and source.questIds[1] and ", " .. questNames(source.questIds) or ""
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

local function text(parent, font, x, y)
  local label = parent:CreateFontString(nil, "OVERLAY", font or "GameFontHighlightSmall")
  label:SetJustifyH("LEFT")
  label:SetPoint("TOPLEFT", x, y)
  label:SetPoint("TOPRIGHT", -8, y)
  return label
end

local function stepItem(step, recipe)
  if step.kind ~= "craft" then
    local source = step.source or {}
    return source.itemId or (source.teachingItemIds or {})[1]
  end
  return recipe and recipe.output and recipe.output.itemId
end

local function iconFor(item, spell)
  if item then
    local info = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
    return select(5, read(info, item)) or UNKNOWN_ICON
  end
  return spell and ((C_Spell and read(C_Spell.GetSpellTexture, spell)) or UNKNOWN_ICON)
end

local function tooltip(owner)
  if type(GameTooltip) ~= "table" then return end
  if owner.itemId and GameTooltip.SetItemByID then
    GameTooltip:SetOwner(owner, "ANCHOR_RIGHT")
    GameTooltip:SetItemByID(owner.itemId)
  elseif owner.spellId and GameTooltip.SetSpellByID then
    GameTooltip:SetOwner(owner, "ANCHOR_RIGHT")
    GameTooltip:SetSpellByID(owner.spellId)
  else return end
  GameTooltip:Show()
end

local function hideTooltip(owner)
  if type(GameTooltip) == "table" and (not GameTooltip.IsOwned or GameTooltip:IsOwned(owner)) then GameTooltip:Hide() end
end

local function craftTitle(step, available)
  local count = math.min(available or step.crafts, step.crafts)
  local estimated = step.probabilistic and count == step.crafts
  return "Craft " .. (estimated and "about " or "") .. count .. " x " .. spellName(step.id)
end

local DIFFICULTY = {
  [0] = { "Orange", 1, 0.57, 0.20 }, [1] = { "Yellow", 1, 0.84, 0.32 },
  [2] = { "Green", 0.57, 0.86, 0.38 }, [3] = { "Grey", 0.72, 0.73, 0.71 },
}

local function nextAction(step, active, recipes, needsQuestPickup)
  if not step then return "", "" end
  if step.kind ~= "craft" then
    local task = step.kind == "trainRank" and "Train " or "Learn "
    local source = step.source or {}
    local pattern = stepItem(step)
    if source.kind == "quest" and source.questIds and source.questIds[1] then
      local quest = (needsQuestPickup and "Pick up " or "Complete ") .. questNames(source.questIds)
      local materials = {}
      for _, row in ipairs(source.requirements or {}) do
        local need = active.bags and math.max(0, row.count - (active.bags[row.itemId] or 0)) or row.count
        if need > 0 then materials[#materials + 1] = need .. " x " .. itemName(row.itemId) end
      end
      local detail = #materials > 0 and ((active.bags and "Still need " or "Turn in ") .. table.concat(materials, ", "))
        or ("Unlocks " .. spellName(step.id))
      return quest, detail, nil, step.id
    end
    local where
    if pattern then
      local owned = active.bags and (active.bags[pattern] or 0) > 0
      local name = liveItemName(pattern) or (source.kind == "book" and "the training book" or "the recipe")
      where = (owned and "Use " or "Get ") .. name
      if source.kind == "book" then return where, "Unlocks " .. spellName(step.id), nil, step.id, pattern end
    else
      where = (source.kind == "trainer" and "Visit a profession trainer") or
        "Open the route step for requirements"
    end
    return task .. spellName(step.id), where, nil, step.id, pattern
  end
  local info = C_TradeSkillUI and read(C_TradeSkillUI.GetRecipeInfo, step.id)
  local difficulty = type(info) == "table" and DIFFICULTY[E.Readable(info.relativeDifficulty)]
  local meta = difficulty and difficulty[1] or (step.probabilistic and "Estimated skill gain" or "Next craft")
  local title, bags, missing = craftTitle(step), active.bags, {}
  if bags then
    local available = step.crafts
    for _, row in ipairs(recipes[step.id] and recipes[step.id].reagents or {}) do
      local owned = bags[row.itemId] or 0
      available = math.min(available, math.floor(owned / row.count))
      local short = row.count - owned
      if short > 0 then missing[#missing + 1] = { count = short, name = itemName(row.itemId) } end
    end
    if #missing == 1 then
      title = "Get " .. missing[1].count .. " " .. missing[1].name
    elseif #missing > 1 then
      title = "Get materials for " .. spellName(step.id)
    elseif available < step.crafts then
      title = craftTitle(step, available)
      meta = meta .. "  |  Materials for " .. available .. " now"
    end
    if #missing > 0 then
      local need = {}
      for _, reagent in ipairs(missing) do need[#need + 1] = reagent.count .. " " .. reagent.name end
      if #missing == 1 then meta = meta .. "  ·  " .. spellName(step.id)
      else meta = meta .. "  ·  " .. table.concat(need, ", ") end
    end
  else
    meta = meta .. "  |  Bag counts unavailable"
  end
  return title, meta, difficulty, step.id, stepItem(step, recipes[step.id])
end

local function stepDetail(step, recipe)
  if step.kind ~= "craft" then return stepText(step) end
  local materials = {}
  for _, row in ipairs(recipe and recipe.reagents or {}) do
    materials[#materials + 1] = row.count .. " x " .. itemName(row.itemId)
  end
  local detail = #materials > 0 and ("Per craft: " .. table.concat(materials, ", ")) or "No recorded reagents"
  if recipe and (recipe.focusId or recipe.toolIds or recipe.toolCategoryIds) then
    detail = detail .. "  |  Check tool or station"
  end
  return detail
end

local function professionControl(parent, caption, width, arrow)
  local button, label = E.Window.Control(parent, caption, width, 22, 10)
  label:ClearAllPoints()
  label:SetPoint("LEFT", 27, 0)
  label:SetPoint("RIGHT", arrow and -16 or -6, 0)
  label:SetJustifyH("LEFT")
  local mark = button:CreateTexture(nil, "ARTWORK")
  mark:SetSize(16, 16)
  mark:SetPoint("LEFT", 5, 0)
  mark:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  mark:SetTexture(UNKNOWN_ICON)
  button.professionIcon = mark
  if arrow then
    local caret = button:CreateTexture(nil, "ARTWORK")
    caret:SetTexture("Interface\\ChatFrame\\UI-ChatIcon-ScrollDown-Up")
    caret:SetSize(12, 12)
    caret:SetPoint("RIGHT", -3, 0)
  end
  return button
end

function V.Build(parent, refresh)
  local view = { page = CreateFrame("Frame", nil, parent), modeled = true, goal = "lowestCost", kind = "route",
    rows = {}, tabs = {}, goals = {} }
  view.page:SetAllPoints()
  local function button(label, x, action, width, y)
    local b = E.Window.Control(view.page, label, width or 92, 22)
    b:SetPoint("TOPLEFT", x, y or -4)
    b:SetScript("OnClick", function() action(); refresh() end)
    return b
  end
  local picker = CreateFrame("Frame", nil, view.page)
  picker:SetPoint("TOPLEFT", 8, -29)
  picker:SetSize(170, 1)
  picker:SetFrameLevel((view.page:GetFrameLevel() or 1) + 8)
  E.Window.Surface(picker)
  picker:Hide()
  view.page:SetScript("OnHide", function() picker:Hide() end)
  view.professionOptions = {}
  for i = 1, 6 do
    local choice = professionControl(picker, "", 158)
    choice:SetPoint("TOPLEFT", 6, -5 - (i - 1) * 24)
    choice:SetScript("OnClick", function()
      view.id, view.selected, view.routeKey = choice.professionId, nil, nil
      view.target:SetText("")
      view.scroll:SetVerticalScroll(0)
      picker:Hide()
      refresh()
    end)
    view.professionOptions[i] = choice
  end
  view.select = professionControl(view.page, "Profession", 126, true)
  view.select:SetPoint("TOPLEFT", 8, -4)
  view.select:SetScript("OnClick", function()
    if picker:IsShown() then picker:Hide(); return end
    local rows = V.Professions()
    if #rows == 0 then return end
    picker:SetHeight(#rows * 24 + 10)
    for i, choice in ipairs(view.professionOptions) do
      local profession = rows[i]
      if profession then
        choice.professionId = profession.id
        choice:SetText(profession.name)
        choice.professionIcon:SetTexture(profession.icon or UNKNOWN_ICON)
        if profession.id == view.id then choice:LockHighlight() else choice:UnlockHighlight() end
        choice:Show()
      else choice:Hide() end
    end
    picker:Show()
  end)
  view.target = CreateFrame("EditBox", nil, view.page, "InputBoxTemplate")
  local targetLabel = text(view.page, nil, 139, -11)
  targetLabel:SetText("Target")
  view.target:SetPoint("TOPLEFT", 180, -4)
  view.target:SetSize(47, 22)
  view.target:SetAutoFocus(false)
  view.target:SetNumeric(true)
  view.target:SetMaxLetters(3)
  view.target:SetScript("OnEnterPressed", function(box)
    box:ClearFocus()
    view.selected, view.routeKey = nil, nil
    refresh()
  end)
  local goals = { { "lowestCost", "Lowest cost" }, { "fewestCrafts", "Fewest crafts" }, { "netVendor", "After vendor sales" } }
  for i, goal in ipairs(goals) do
    local key, caption = goal[1], goal[2]
    view.goals[key] = button(caption, 241 + (i - 1) * 118, function()
      view.goal, view.selected, view.routeKey = key, nil, nil
      view.scroll:SetVerticalScroll(0)
    end, 112)
  end
  view.nextRank = button("Next rank", 420, function()
    if not view.nextTarget then return end
    view.target:SetText(tostring(view.nextTarget))
    view.selected, view.routeKey, view.kind = nil, nil, "route"
    view.scroll:SetVerticalScroll(0)
  end, 78, -167)
  view.shop = button("AH Shopping", 503, function()
    if E.Shopping and V.Current() then
      E.Shopping.SetSource("leveling")
      if E.AuctionTab and E.AuctionTab.OpenLevelingShopping then E.AuctionTab.OpenLevelingShopping() end
    end
  end, 98, -167)
  view.title = text(view.page, "GameFontNormal", 8, -36)
  local card = CreateFrame("Frame", nil, view.page)
  view.card = card
  card:EnableMouse(true)
  card:SetScript("OnEnter", tooltip)
  card:SetScript("OnLeave", hideTooltip)
  card:SetScript("OnHide", hideTooltip)
  card:SetPoint("TOPLEFT", 8, -57)
  card:SetPoint("TOPRIGHT", -8, -57)
  card:SetHeight(62)
  local background = card:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetColorTexture(unpack(E.Window.COLORS.surface))
  local accent = card:CreateTexture(nil, "ARTWORK")
  accent:SetPoint("TOPLEFT"); accent:SetPoint("BOTTOMLEFT"); accent:SetWidth(2)
  accent:SetColorTexture(0.61, 0.85, 0.25, 1)
  view.icon = card:CreateTexture(nil, "ARTWORK")
  view.icon:SetPoint("LEFT", 8, 0); view.icon:SetSize(30, 30)
  local nextLabel = text(card, "GameFontNormalSmall", 47, -6)
  nextLabel:SetText("Next step")
  view.nextTitle = text(card, "GameFontHighlight", 47, -20)
  view.nextMeta = text(card, nil, 47, -38)
  view.summary = text(view.page, nil, 8, -130)
  view.note = text(view.page, nil, 8, -148)
  local tabs = { { "route", "Route" }, { "choices", "Compare routes" }, { "cart", "Materials" }, { "outputs", "Outputs" } }
  for i, tab in ipairs(tabs) do
    local key = tab[1]
    view.tabs[key] = button(tab[2], 8 + (i - 1) * 103, function()
      view.kind, view.selected = key, nil
      view.scroll:SetVerticalScroll(0)
    end, 97, -167)
    view.tabs[key].label = tab[2]
  end
  view.scroll = CreateFrame("ScrollFrame", nil, view.page, "UIPanelScrollFrameTemplate")
  view.scroll:SetPoint("TOPLEFT", 8, -198)
  view.scroll:SetPoint("BOTTOMRIGHT", -28, 40)
  view.content = CreateFrame("Frame", nil, view.scroll)
  view.content:SetSize(1, 1)
  view.scroll:SetScrollChild(view.content)
  view.redraw = refresh
  view.page:Hide()
  return view
end

local function showChancePlot(row, plot, y)
  if not row.chart and not plot then return end
  if not row.chart then
    local chart = CreateFrame("Frame", nil, row)
    chart:SetSize(310, 70)
    local title = E.Window.Text(chart, 10, nil, E.Window.COLORS.muted)
    title:SetPoint("TOPLEFT", 0, 0)
    title:SetText("Catalog skill-up chance")
    for _, rule in ipairs({ { "100%", -17 }, { "50%", -34 }, { "0%", -51 } }) do
      local caption = E.Window.Text(chart, 9, nil, E.Window.COLORS.muted)
      caption:SetPoint("TOPLEFT", 0, rule[2] + 3)
      caption:SetText(rule[1])
      local line = chart:CreateTexture(nil, "BACKGROUND")
      line:SetPoint("TOPLEFT", 34, rule[2])
      line:SetSize(264, 1)
      line:SetColorTexture(unpack(E.Window.COLORS.line))
    end
    chart.range = E.Window.Text(chart, 9, nil, E.Window.COLORS.muted)
    chart.range:SetPoint("TOPLEFT", 34, -57)
    chart.dots = {}
    for i = 1, 24 do
      local dot = chart:CreateTexture(nil, "ARTWORK")
      dot:SetSize(4, 4)
      chart.dots[i] = dot
    end
    row.chart = chart
  end
  local chart = row.chart
  if not plot then chart:Hide(); return end
  chart:ClearAllPoints()
  chart:SetPoint("TOPLEFT", 36, -y)
  local width = math.max(1, plot.last - plot.first - 1)
  chart.range:SetText("Skill " .. plot.first .. " to " .. (plot.last - 1))
  for i, dot in ipairs(chart.dots) do
    local point = plot.points[i]
    if point then
      dot:ClearAllPoints()
      dot:SetPoint("CENTER", chart, "TOPLEFT", 34 + (point.skill - plot.first) / width * 264, -51 + point.chance * 34)
      local color = DIFFICULTY[point.chance >= 1 and 0 or (point.chance >= 0.5 and 1 or 2)]
      dot:SetColorTexture(color[2], color[3], color[4], 1)
      dot:Show()
    else dot:Hide() end
  end
  chart:Show()
end

local function routeDetails(step, recipe, active)
  local detail = stepDetail(step, recipe)
  if step.kind ~= "craft" or not recipe then return detail end
  local planner = E.ProfessionLeveling
  local each = planner.CraftMaterialsCost(recipe, 1, active.prices)
  local total = planner.CraftMaterialsCost(recipe, step.crafts, active.prices)
  if each and total then
    detail = detail .. "\nMaterials if bought   " .. E.Window.Money(each) .. " each   ·   " .. E.Window.Money(total) .. " this step"
  end
  local span = step.toSkill - step.skill
  if span < 2 then return detail end
  local points = {}
  local interval = math.max(1, math.ceil((span - 1) / 23))
  local function point(skill)
    local chance = planner.SkillUpChance(recipe, skill, active.modeled)
    if chance then points[#points + 1] = { skill = skill, chance = chance } end
  end
  for skill = step.skill, step.toSkill - 2, interval do point(skill) end
  point(step.toSkill - 1)
  if #points > 1 then return detail, { first = step.skill, last = step.toSkill, points = points } end
  return detail
end

local function renderRows(view, lines)
  local y = 0
  for i, data in ipairs(lines) do
    local row = view.rows[i]
    if not row then
      row = CreateFrame("Button", nil, view.content)
      row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
      row.chart = false
      local highlight = row:CreateTexture(nil, "HIGHLIGHT")
      highlight:SetAllPoints()
      highlight:SetColorTexture(0.7, 0.76, 0.52, 0.10)
      row.icon = row:CreateTexture(nil, "ARTWORK")
      row.icon:SetSize(24, 24)
      row.icon:SetPoint("TOPLEFT", 5, -6)
      row.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
      row.title = text(row, "GameFontHighlight", 36, -5)
      row.title:SetWordWrap(false)
      row.action = E.Window.Text(row, 10, nil, E.Window.COLORS.gold)
      row.action:SetPoint("TOPRIGHT", -8, -6)
      row.action:SetText("Search AH")
      row.value = text(row, nil, 36, -22)
      row.detail = text(row, nil, 36, -39)
      row:SetScript("OnEnter", tooltip)
      row:SetScript("OnLeave", hideTooltip)
      row:SetScript("OnHide", hideTooltip)
      row:SetScript("OnClick", function(self, button)
        if self.material and button ~= "RightButton" then
          local auctions = E.AuctionTab
          if not (auctions and auctions.OpenMaterialInBuy) then
            view.note:SetText("Auction House shopping is unavailable.")
            return
          end
          local opened, message = auctions.OpenMaterialInBuy(self.itemId, liveItemName(self.itemId))
          if opened then
            hideTooltip(self)
            local window = E.Window.frame
            if window and window:IsShown() then window:Hide() end
            if message then print("Everloot: " .. message) end
          else
            view.note:SetText(message or "Could not open the Auction House search.")
          end
          return
        end
        if self.routeKey then
          view.routeKey, view.kind, view.selected = self.routeKey, "route", nil
          view.scroll:SetVerticalScroll(0)
        else
          view.selected = view.selected ~= self.key and self.key or nil
        end
        view.redraw()
      end)
      view.rows[i] = row
    end
    row.key, row.itemId, row.spellId, row.routeKey = data.key, data.itemId, data.spellId, data.routeKey or false
    row.material = data.material == true
    row.title:SetPoint("TOPRIGHT", row.material and -80 or -8, -5)
    if row.material then row.action:Show() else row.action:Hide() end
    row:ClearAllPoints(); row:SetPoint("TOPLEFT", 0, -y); row:SetPoint("TOPRIGHT", 0, -y)
    local texture = iconFor(row.itemId, row.spellId)
    if texture then row.icon:SetTexture(texture); row.icon:Show() else row.icon:Hide() end
    row.title:SetText(data.title)
    row.value:SetText(data.value)
    row.detail:SetText(data.detail or "")
    local open = data.detail and view.selected == data.key
    if open then row.detail:Show() else row.detail:Hide() end
    local height = open and (45 + row.detail:GetStringHeight()) or 38
    local plot = open and data.plot
    showChancePlot(row, plot, height)
    row:SetHeight(height + (plot and 74 or 0))
    row:Show()
    y = y + height + (plot and 74 or 0) + 2
  end
  for i = #lines + 1, #view.rows do view.rows[i]:Hide() end
  view.content:SetWidth(math.max(1, view.scroll:GetWidth()))
  view.content:SetHeight(math.max(1, y))
end

local function compareLine(choice, active, recipes)
  local plan = choice.plan
  local first, unlocks, crafts, approximate = nil, 0, 0, false
  for _, step in ipairs(plan.steps) do
    if step.kind == "craft" then
      first = first or step
      crafts = crafts + step.crafts
      approximate = approximate or step.probabilistic
    else
      unlocks = unlocks + 1
    end
  end
  local name = first and spellName(first.id)
  local title = choice.key == "recommended" and "Recommended" or choice.key == "known" and "Recipes you already know" or "Alternative"
  if name then title = title .. "   ·   " .. name end
  local value = "To " .. plan.reachableSkill .. "   ·   " .. (approximate and "About " or "") .. crafts .. " crafts"
  if unlocks > 0 then value = value .. "   ·   " .. unlocks .. (unlocks == 1 and " unlock" or " unlocks") end
  if plan.purchaseCopper and plan.trainingCopper then
    local spend = plan.purchaseCopper + plan.trainingCopper
    value = value .. "   ·   " .. E.Window.Money(spend)
    if type(active.copper) == "number" and spend > active.copper then value = value .. "   ·   Over gold on hand" end
  else
    value = value .. "   ·   Prices incomplete"
  end
  if choice.key == active.routeKey then value = value .. "   ·   Selected" end
  return { key = choice.key, routeKey = choice.key, title = title, value = value,
    spellId = first and first.id, itemId = first and stepItem(first, recipes[first.id]) }
end

function V.Refresh(view, fresh)
  local profession
  for _, row in ipairs(V.Professions()) do
    profession = profession or row
    if row.id == view.id then profession = row; break end
  end
  local lines = {}
  for key, tab in pairs(view.tabs) do
    tab:SetText(key == view.kind and ("|cffffffff" .. tab.label .. "|r") or tab.label)
    if key == view.kind then tab:LockHighlight() else tab:UnlockHighlight() end
  end
  if not profession then
    view.card.itemId, view.card.spellId = nil, nil
    view.select:SetText("Profession")
    view.select.professionIcon:SetTexture(UNKNOWN_ICON)
    view.title:SetText("No supported crafting profession found.")
    view.nextTitle:SetText(""); view.nextMeta:SetText(""); view.icon:Hide()
    view.summary:SetText(""); view.note:SetText("")
    view.nextTarget = nil
    view.nextRank:Hide()
  else
    view.id = profession.id
    view.select:SetText(profession.name)
    view.select.professionIcon:SetTexture(profession.icon or UNKNOWN_ICON)
    local maxSkill = profession.catalog.maxSkill or 300
    local nextTarget = E.ProfessionLeveling.NextTarget(profession.skill, profession.cap, profession.catalog.rankStops, maxSkill)
    local target = tonumber(view.target:GetText()) or nextTarget
    target = math.min(maxSkill, math.max(profession.skill, target))
    if view.target:GetText() ~= tostring(target) then view.target:SetText(tostring(target)) end
    view.nextTarget = nextTarget > profession.skill and nextTarget or nil
    if view.nextTarget and target ~= view.nextTarget then
      view.nextRank:SetText("Plan to " .. view.nextTarget)
      view.nextRank:Show()
    else view.nextRank:Hide() end
    local active = V.Current()
    if active and active.target ~= target then view.routeKey = nil end
    local routeKey = view.routeKey or "recommended"
    local same = active and not active.checking and active.profession.id == view.id and active.profession.skill == profession.skill
      and active.profession.cap == profession.cap and active.target == target and active.modeled == view.modeled
      and active.goal == view.goal and active.routeKey == routeKey
    local plan = not fresh and same and active.plan or V.Plan(view.id, target, view.modeled, view.goal, routeKey)
    active = V.Current()
    if active then view.routeKey = active.routeKey end
    local recipes = {}
    for _, recipe in ipairs(profession.catalog.recipes) do recipes[recipe.id] = recipe end
    local reach = plan and plan.reachableSkill or profession.skill
    local checking = active and active.checking
    view.title:SetText("Skill " .. profession.skill .. " / " .. profession.cap .. (checking and "" or ("   ·   Route " ..
      profession.skill .. " to " .. reach .. (reach < target and (" of " .. target) or ""))))
    for key, choice in pairs(view.goals) do
      if key == view.goal then choice:LockHighlight() else choice:UnlockHighlight() end
    end
    local nextTitle, nextMeta, difficulty, spell, item
    if plan and active then nextTitle, nextMeta, difficulty, spell, item = nextAction(plan.steps[1], active, recipes) end
    local issue = plan and plan.firstBlocker
    if target <= profession.skill then
      nextTitle = profession.skill == profession.cap and view.nextTarget and "Skill cap reached" or "Target reached"
      if view.nextTarget then nextMeta = "Choose Plan to " .. view.nextTarget .. " to continue." end
    elseif checking then
      nextTitle, nextMeta = "Prices are being checked", "The route shows here when that is done."
    elseif not nextTitle or nextTitle == "" then
      nextTitle = "No route from this skill"
      nextMeta = issue and REASONS[issue.reason] or "Open your profession book to refresh recipes"
      for _, stop in ipairs(profession.catalog.rankStops) do
        local source = stop.source
        if issue and stop.nextSpellId == issue.id and source then
          if issue.reason == "level" and source.minimumLevel then
            nextTitle = "Reach character level " .. source.minimumLevel
            nextMeta = "Required for " .. spellName(issue.id)
          elseif issue.reason == "prerequisite" and source.kind == "quest" and active then
            local step = { kind = "trainRank", id = issue.id, source = source }
            nextTitle, nextMeta, difficulty, spell, item = nextAction(step, active, recipes, true)
          end
          break
        end
      end
    end
    view.card.itemId, view.card.spellId = item, item == nil and spell or nil
    view.nextTitle:SetText(nextTitle)
    view.nextMeta:SetText(nextMeta or "")
    if difficulty then view.nextMeta:SetTextColor(difficulty[2], difficulty[3], difficulty[4])
    else view.nextMeta:SetTextColor(0.8, 0.82, 0.78) end
    local icon = iconFor(item, spell)
    if icon then view.icon:SetTexture(icon); view.icon:Show() else view.icon:Hide() end
    local function cost(value, known)
      return value and E.Window.Money(value) or ("unknown (" .. E.Window.Money(known) .. " priced)")
    end
    local summary = plan and #plan.steps > 0 and ("Materials to " .. reach .. "   " .. cost(plan.purchaseCopper, plan.knownPurchaseCopper) ..
      ((plan.knownTrainingCopper > 0 or plan.unknownTrainingCount > 0) and
        ("     Training   " .. cost(plan.trainingCopper, plan.knownTrainingCopper)) or "")) or ""
    if view.goal == "netVendor" and summary ~= "" then
      summary = summary .. (plan.netVendorCopper and ("     After known vendor sales   " .. E.Window.Money(plan.netVendorCopper)) or
        "     After vendor sales   Unknown")
    end
    view.summary:SetText(summary)
    local note = plan and not plan.inventoryKnown and "Open your bags to check materials." or ""
    if active and active.newerBuild and note == "" then note = "Recipe data from " .. E.ProfessionLevelingData.build end
    if plan and plan.status == "invalid" then note = "Choose a target between your current skill and 300." end
    if issue then note = (REASONS[issue.reason] or issue.reason) .. " at skill " .. issue.skill end
    if plan and active and note == "" then
      if type(active.copper) == "number" and plan.knownPurchaseCopper + plan.knownTrainingCopper > active.copper then
        note = "Priced purchases and training exceed your current gold."
      elseif view.kind == "choices" then
        note = "Choose a route to update the steps and shopping list."
      else
        local first = plan.steps[1]
        if first and first.kind == "craft" and plan.inventoryKnown then note = "Uses your learned recipes and current bags." end
      end
    end
    view.note:SetText(note)
    if plan and view.kind == "route" then
      local steps = {}
      for _, step in ipairs(plan.steps) do
        local previous = steps[#steps]
        if step.kind == "craft" and previous and previous.kind == "craft" and previous.id == step.id
          and previous.toSkill == step.skill then
          previous.toSkill = step.toSkill
          previous.crafts = previous.crafts + step.crafts
          previous.probabilistic = previous.probabilistic or step.probabilistic
        else
          local row = {}
          for key, value in pairs(step) do row[key] = value end
          steps[#steps + 1] = row
        end
      end
      for _, step in ipairs(steps) do
        local crafting = step.kind == "craft"
        local title = crafting and craftTitle(step) or ((step.kind == "trainRank" and "Train " or "Learn ") .. spellName(step.id))
        local key = step.kind .. ":" .. step.id .. ":" .. step.skill
        local detail, plot = ""
        if view.selected == key and active then detail, plot = routeDetails(step, recipes[step.id], active) end
        lines[#lines + 1] = { key = key, title = title,
          value = crafting and ("Skill " .. step.skill .. " to " .. step.toSkill ..
            (step.probabilistic and "   ·   Estimated" or "")) or ("At skill " .. step.skill),
          detail = detail, plot = plot, itemId = stepItem(step, recipes[step.id]), spellId = step.id }
      end
    elseif plan and active and view.kind == "choices" then
      for _, choice in ipairs(active.choices or {}) do
        if #choice.plan.steps > 0 then lines[#lines + 1] = compareLine(choice, active, recipes) end
      end
      if #lines == 0 then lines[1] = { title = "No route to compare", value = "" } end
    elseif plan and active and view.kind == "outputs" then
      local now = time()
      for _, row in ipairs(plan.producedLeftovers) do
        local paid = E.Ledger and E.Ledger.PaidItemSummary(active.characterRealm, row.itemId, now - 7 * 86400, now)
        lines[#lines + 1] = { key = row.itemId, itemId = row.itemId, title = itemName(row.itemId), value = row.count .. " left over",
          detail = paid and ("Paid units on this realm in the last 7 days: " .. paid.units) or "Demand unknown" }
      end
      if #lines == 0 then lines[1] = { title = "No confirmed leftovers", value = "" } end
    elseif plan and active then
      for _, row in ipairs(plan.cart) do
        local price = active.prices[row.itemId]
        local source = price and price.at and ("Scan " .. date("!%Y-%m-%d", price.at))
          or price and price.source and (price.source .. (price.observed and " " .. price.observed or "")) or "Price unavailable"
        if row.pricing == "beyond" then source = source .. "  |  Beyond recorded depth"
        elseif row.pricing == "shortfall" then source = source .. "  |  Insufficient listed stock" end
        lines[#lines + 1] = { key = row.itemId, itemId = row.itemId, material = true, title = itemName(row.itemId),
          value = "In bags " .. row.owned .. "    Craft " .. row.produced .. "    Buy " .. row.need,
          detail = "Vendor " .. row.vendor .. "    AH " .. row.auction .. "  |  " .. source ..
            (row.unpriced > 0 and ("  |  " .. row.unpriced .. " unpriced") or "") }
      end
      if #lines == 0 then lines[1] = { title = "No materials needed", value = "" } end
    end
  end
  renderRows(view, lines)
end

function V.Changed()
  local active = V.Active
  if active and (active.owner ~= E.CharacterKey() or active.place ~= E.AuctionPlace()) then active = nil end
  if E.Shopping and E.Shopping.source == "leveling" then E.Shopping.Invalidate("leveling") end
  local frame = E.Window and E.Window.frame
  local page = frame and frame.professions
  if page and page.mode == "leveling" and E.Window.view == "professions" and frame:IsShown() then V.Refresh(page.leveling, true)
  elseif active and E.Shopping and E.Shopping.source == "leveling" then V.Plan(active.profession.id, active.target, active.modeled, active.goal, active.routeKey) end
  if E.Shopping and E.Shopping.source == "leveling" and E.Shopping.OnChange then E.Shopping.OnChange() end
end

local pending
function V.Schedule()
  if not V.Active or pending then return end
  if not (C_Timer and C_Timer.After) then V.Changed(); return end
  pending = true
  C_Timer.After(0.2, function() pending = nil; V.Changed() end)
end
