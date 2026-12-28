-- Everloot in the recipe list of WoW: Forever's profession window (ProfessionsFrame.CraftingPage.RecipeList):
--   Tags: a short signed profit per craft on each visible recipe row. The rows are recycled frames; the tag is set
--     through ScrollUtil's initialized-frame callback, the client's supported hook, from the row's current element
--     data, and cleared on category, divider and released rows, so a recycled row never keeps another recipe's tag.
--   An Everloot list docked beside the window that sorts by profit and filters to profitable recipes: the client has
--     no supported way to sort or filter its own list by an addon value, and its order, categories and filters stay
--     Blizzard's. Clicking a recipe asks the game to open it (C_TradeSkillUI.OpenRecipe). The game can only open a
--     recipe its own search and filters show; the list says when one is hidden instead of claiming it opened.
-- Prices come from Everloot.Crafting through the same context as the Crafting costs page. Display only: it records
-- nothing, and everything here follows Everloot.Crafting.NativeEnabled() (Collect data only, CraftProfit, the
-- character's own choice).

local E, U = Everloot, Everloot.Window
local C = E.Crafting
if not (C and U) then return end
local N = {}
E.NativeRecipes = N

local WIDTH, ROWS, ROW_H = 300, 8, 18
local TOP, OPTIONS_HEIGHT, FOOTER = 48, 44, 30
local GAP = 8
local TAG_W = 96              -- Blizzard's 304 px row reserves no room for an addon: one short line, right-aligned
local FAST_TRIES = 40         -- price-file checks every 0.25 s; after that every 2 s until the window closes
local NEXT_TAG = { money = "margin", margin = "both", both = "money" }
local TAG_LABEL = { money = "Tags: gold", margin = "Tags: margin", both = "Tags: both" }
local HIDDEN = " is hidden by the profession window's search or filters. Clear them to open it."
local LEGEND = "+ is an estimated gain per craft, - a loss. \"old\": a price older than two days. "
  .. "\"no price\": a reagent or the item has no price yet. \"checking\": the price file is still being checked or the game is still loading the item. "
  .. "Sell: AH values the item after this house's cut; Sell: vendor at the game's vendor sell price."
local GAIN, LOSS, MUTED = { 0.5, 0.88, 0.5 }, { 1, 0.5, 0.5 }, { 0.7, 0.7, 0.7 }

-- `session` changes when the window closes, so a timer from before never draws into a later window.
local state = { session = 0, cache = {}, recipes = {}, sort = "profit", profitableOnly = false, tag = "money", offset = 0, tries = 0 }
local tags = setmetatable({}, { __mode = "k" })    -- recipe row frame -> Everloot's tag on it
local hooked = setmetatable({}, { __mode = "k" })  -- scroll boxes with Everloot's callbacks
local hookedPages = setmetatable({}, { __mode = "k" })
local panel, notice, toggle, tab

local function page() return ProfessionsFrame and ProfessionsFrame.CraftingPage end
local function scrollBox()
  local list = page() and page().RecipeList
  return list and list.ScrollBox
end
local function windowShown()
  local crafting = page()
  return ProfessionsFrame and type(ProfessionsFrame.IsShown) == "function" and ProfessionsFrame:IsShown()
    and crafting and (type(crafting.IsShown) ~= "function" or crafting:IsShown())
end
-- The window open with no profession selected: its Overview page, the crafting page hidden under it.
local function overviewShown()
  local crafting = page()
  return ProfessionsFrame and type(ProfessionsFrame.IsShown) == "function" and ProfessionsFrame:IsShown()
    and crafting and type(crafting.IsShown) == "function" and not crafting:IsShown() or false
end

local function positive(value)
  value = E.Readable(value)
  if type(value) == "number" and value > 0 and value % 1 == 0 then return value end
end

-- The recipe a list node stands for, as its row label and the schematic show it: the highest learned rank. Also
-- the node's own recipe ID, the one C_TradeSkillUI.OpenRecipe finds in the list (rank 1 of a ranked recipe).
local function recipeInfoOf(node)
  if type(node) ~= "table" then return nil end
  local data = type(node.GetData) == "function" and node:GetData() or node
  local info = type(data) == "table" and E.Readable(data.recipeInfo)
  if type(info) ~= "table" or not positive(info.recipeID) then return nil end
  local base = info.recipeID
  if Professions and type(Professions.GetHighestLearnedRecipe) == "function" then
    local ok, high = pcall(Professions.GetHighestLearnedRecipe, info)
    if ok and type(high) == "table" and positive(high.recipeID) then info = high end
  end
  return info, base
end

-- One context per open window and price change: every row and the list price the same way.
local function context()
  if not state.context then
    state.context, state.detail, state.checking = U.CraftContext(E.CurrentAuctionMarket(), E:MarketHouse())
  end
  return state.context
end

-- A recipe's estimate, evaluated once per context; nil for a recipe the calculator cannot read (gathering, recraft).
local function estimateFor(info)
  local id = info.recipeID
  local cached = state.cache[id]
  if cached == nil then
    local recipe = state.recipes[id]
    if not recipe and C_TradeSkillUI and C_TradeSkillUI.GetRecipeSchematic then
      local ok, value = pcall(C_TradeSkillUI.GetRecipeSchematic, id, false)
      recipe = E.NativeRecipe(info, ok and value or nil)
      -- Keep successful schematic reads while quotes are verified; unavailable reads can be retried.
      if recipe then state.recipes[id] = recipe end
    end
    cached = recipe and C.Evaluate(recipe, context(), 1) or false
    state.cache[id] = cached
  end
  return cached or nil
end

-- With no profession selected, the recipes this install recorded for the character's professions, every profession
-- at once, each row carrying its profession. Recipe rows name no character, so these are the ones recorded under
-- those profession names by any character of this install, as the Crafting costs page reads them.
local function recorded()
  local book = U.Professions()
  local mine
  if book then
    mine = {}
    for _, prof in ipairs(book) do mine[prof.name] = true end
  end
  local out = {}
  for _, recipe in pairs(C.Recipes()) do
    if not mine or mine[recipe.profession] then
      local key = "recorded|" .. recipe.key
      local row = state.cache[key]
      if row == nil then
        row = C.Evaluate(recipe, context(), 1)
        row.profession = recipe.profession
        state.cache[key] = row
      end
      out[#out + 1] = row
    end
  end
  return out
end

local function paint(s, estimate, mode)
  local text = C.Tag(estimate, mode or state.tag, state.checking)
  if estimate.oldQuote then text = "old " .. text:gsub(" old$", "") end
  s:SetText(text)
  local profit = estimate.profit
  local color = (profit and profit > 0 and GAIN) or (profit and profit < 0 and LOSS) or MUTED
  s:SetTextColor(color[1], color[2], color[3])
end

local function clear(frame)
  local s = tags[frame]
  if s then s:SetText(""); s:Hide() end
end

local schedulePanel

-- Tag one row from what it is bound to now. Anything but a priced recipe clears it.
local function decorate(frame, node)
  local info = state.enabled and windowShown() and recipeInfoOf(node)
  local estimate = info and estimateFor(info)
  if not estimate then return clear(frame) end
  local s = tags[frame]
  if not s then
    s = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    s:SetPoint("RIGHT", frame, "RIGHT", -6, 0)
    s:SetWidth(TAG_W)
    s:SetJustifyH("RIGHT")
    if s.SetWordWrap then s:SetWordWrap(false) end
    if s.SetMaxLines then s:SetMaxLines(1) end
    tags[frame] = s
  end
  paint(s, estimate, state.tag == "both" and "money" or state.tag)
  s:Show()
  -- A recipe the docked list does not have yet: the window's search or filters changed its list.
  if state.ids and not state.ids[info.recipeID] then schedulePanel() end
end

local function refreshTags()
  local box = scrollBox()
  if box and hooked[box] and box.ForEachFrame then
    box:ForEachFrame(function(frame) decorate(frame, frame:GetElementData()) end)
  end
  if not state.enabled or not windowShown() then
    for frame in pairs(tags) do clear(frame) end
  end
end

local function hookList()
  local box = scrollBox()
  if not box or hooked[box] or not (ScrollUtil and ScrollUtil.AddInitializedFrameCallback
    and ScrollUtil.AddReleasedFrameCallback) then return end
  hooked[box] = true
  -- No iterateExisting: the client calls that pass as (frame, elementData), without the owner the live callback gets.
  -- refreshTags, right after, tags the rows already bound.
  ScrollUtil.AddInitializedFrameCallback(box, function(_, frame, node) decorate(frame, node) end, N, false)
  ScrollUtil.AddReleasedFrameCallback(box, function(_, frame) clear(frame) end, N)
end

-- Every recipe the profession window lists now, collapsed categories included, each once (a favourite is also
-- listed under its category). ids maps the priced (highest learned) recipe ID to the list node's own ID.
local function listed()
  local infos, ids = {}, {}
  local box = scrollBox()
  local provider = box and box.GetDataProvider and box:GetDataProvider()
  if provider and provider.ForEach then
    provider:ForEach(function(node)
      local info, base = recipeInfoOf(node)
      if info and not ids[info.recipeID] then
        ids[info.recipeID] = base
        infos[#infos + 1] = info
      end
    end, false)
  end
  return infos, ids
end

-- The recipe the native schematic shows now.
local function selection()
  local form = page() and page().SchematicForm
  local info = form and type(form.GetRecipeInfo) == "function" and E.Readable(form:GetRecipeInfo())
  return type(info) == "table" and positive(info.recipeID) or nil
end

-- A status about the recipe the schematic shows now; it goes once the schematic shows another one.
local function say(text)
  state.message, state.messageFor = text, selection()
end

local function scaleOf(frame)
  return frame and frame.GetEffectiveScale and frame:GetEffectiveScale() or 1
end

-- Forever's profession tabs can extend beyond the frame's right edge.
local function rightEdge(right)
  if not right then return nil end
  local function include(tab)
    if type(tab) ~= "table" or not (tab.IsVisible and tab:IsVisible() and tab.GetRight) then return end
    local edge = tab:GetRight()
    if edge then right = math.max(right, edge * scaleOf(tab) / scaleOf(ProfessionsFrame)) end
  end
  include(ProfessionsFrame.ProfessionsOverviewTab)
  include(ProfessionsFrame.TabSystem)
  local tabs = ProfessionsFrame.rightProfessionTabs
  if type(tabs) == "table" then
    for _, tab in ipairs(tabs) do include(tab) end
  end
  return right
end

local function visible(frame)
  return frame and frame.IsVisible and frame:IsVisible()
end

-- Compare a dock rectangle with another window in profession-window coordinates.
local function clears(frame, left, right, top, height)
  if not visible(frame) then return true end
  local l, r, t, b = frame:GetLeft(), frame:GetRight(), frame:GetTop(), frame:GetBottom()
  if not (left and right and top and l and r and t and b) then return false end
  local ratio = scaleOf(frame) / scaleOf(ProfessionsFrame)
  return right + GAP <= l * ratio or left - GAP >= r * ratio
    or top + GAP <= b * ratio or top - height - GAP >= t * ratio
end

-- The profession window's own rectangle in its coordinates, its profession tab column included; nil edges when the
-- client does not say. A rectangle beside the window must stay clear of all of it, or the list hides the tabs.
local function clearsWindow(left, right, top, height)
  local l = ProfessionsFrame.GetLeft and ProfessionsFrame:GetLeft()
  local r = rightEdge(ProfessionsFrame.GetRight and ProfessionsFrame:GetRight())
  local t = ProfessionsFrame.GetTop and ProfessionsFrame:GetTop()
  local b = ProfessionsFrame.GetBottom and ProfessionsFrame:GetBottom()
  if not (left and right and top and l and r and t and b) then return true end
  return right + GAP <= l or left - GAP >= r or top + GAP <= b or top - height - GAP >= t
end

local function dock(f, explicit, movable)
  if f.dragging == true then return true end
  local auction = AuctionHouseFrame or AuctionFrame
  local ratio = scaleOf(UIParent) / scaleOf(ProfessionsFrame)
  local screenWidth, screenHeight = UIParent:GetWidth() * ratio, UIParent:GetHeight() * ratio
  local height = f:GetHeight()
  local function fits(left, top)
    if top then top = math.max(height, math.min(top, screenHeight)) end
    local right = left and left + WIDTH
    return clears(ObjectiveTrackerFrame or WatchFrame, left, right, top, height)
      and clears(auction, left, right, top, height)
  end
  local position = movable and EverlootDB and EverlootDB.nativeProfitListPosition
  if type(position) == "table" and type(position.x) == "number" and type(position.y) == "number" then
    local left = math.max(0, math.min(position.x, screenWidth - WIDTH))
    -- A saved place is kept only while it leaves the whole window, tabs included, in view.
    if clearsWindow(left, left + WIDTH, screenHeight + position.y, height)
      and (not visible(auction) or fits(left, screenHeight + position.y)) then
      f:ClearAllPoints()
      f:SetPoint("TOPLEFT", UIParent, "TOPLEFT", position.x, position.y)
      return true
    end
  end
  local left = ProfessionsFrame.GetLeft and ProfessionsFrame:GetLeft()
  local frameRight = ProfessionsFrame.GetRight and ProfessionsFrame:GetRight()
  local right = rightEdge(frameRight)
  local top = ProfessionsFrame.GetTop and ProfessionsFrame:GetTop()
  if f.ClearAllPoints then f:ClearAllPoints() end
  if (not right or right + GAP + WIDTH <= screenWidth) and fits(right and right + GAP, top and top - 24) then
    f:SetPoint("TOPLEFT", ProfessionsFrame, "TOPRIGHT", GAP + (right and right - frameRight or 0), -24)
  elseif (not left or left - GAP - WIDTH >= 0)
    and fits(left and left - GAP - WIDTH, top and top - 24) then
    f:SetPoint("TOPRIGHT", ProfessionsFrame, "TOPLEFT", -GAP, -24)
  elseif explicit and not visible(auction) then
    f:SetPoint("CENTER", UIParent, "CENTER", 0, 0)
  else
    return false
  end
  return true
end

local function drawNotice()
  if not notice then return end
  local reason = state.reason
  if state.enabled or reason == "recorder" or not windowShown() then notice:Hide(); return end
  notice.text:SetText(reason == "craftprofit"
    and "CraftProfit is loaded, so Everloot's profit tags and list are off for this character."
    or "Everloot's profit tags and list are off for this character.")
  if dock(notice) then notice:Show() else notice:Hide() end
end

-- The frame the Everloot tab hangs under: the last profession tab the window shows, else its overview tab. The
-- second value says whether the window has a tab column at all (an older frame has none, and keeps the header button).
local function lastTab()
  local tabs = ProfessionsFrame.rightProfessionTabs
  if type(tabs) ~= "table" then return nil, false end
  local last
  for _, frame in ipairs(tabs) do
    if type(frame) == "table" and ((frame.IsVisible and frame:IsVisible()) or (not frame.IsVisible and frame.IsShown and frame:IsShown())) then
      last = frame
    end
  end
  local overview = ProfessionsFrame.ProfessionsOverviewTab
  return last or (type(overview) == "table" and overview or nil), true
end

-- Hangs the Everloot tab under the window's last profession tab, at that tab's size and level; false without a column.
local function placeTab()
  if not tab then return false end
  local anchor, column = lastTab()
  if not (column and anchor) then tab:Hide(); return false end
  local w, h
  if type(anchor.GetSize) == "function" then w, h = anchor:GetSize() end
  if type(w) ~= "number" or type(h) ~= "number" or w <= 0 or h <= 0 then w, h = 40, 42 end
  tab:SetSize(w, h)
  tab.icon:SetSize(math.floor(w * 0.7), math.floor(h * 0.7))
  tab:ClearAllPoints()
  tab:SetPoint("TOPLEFT", anchor, "BOTTOMLEFT", 0, -2)
  local level = type(anchor.GetFrameLevel) == "function" and tonumber(anchor:GetFrameLevel())
  if level then tab:SetFrameLevel(level) end
  tab:Show()
  return true
end

local function drawPanel()
  if not panel then return end
  if not state.enabled or not (windowShown() or overviewShown()) then
    panel:Hide(); toggle:Hide(); if tab then tab:Hide() end; return
  end
  -- The side tab is the way in when the window has a tab column; the header button stands in when it has none.
  local hasTab = placeTab()
  toggle:SetShown(not hasTab)
  if tab then tab.selected:SetShown(EverlootDB and EverlootDB.nativeProfitListOpen == true and panel:IsShown()) end
  if not (EverlootDB and EverlootDB.nativeProfitListOpen == true) then
    toggle:SetText("Profit")
    panel:Hide()
    if tab then tab.selected:Hide() end
    return
  end
  local overview = overviewShown()
  local infos, ids, all = {}, {}, {}
  if overview then
    all = recorded()
  else
    infos, ids = listed()
    for _, info in ipairs(infos) do
      local estimate = estimateFor(info)
      if estimate then all[#all + 1] = estimate end
    end
  end
  state.ids = ids
  local rows, unranked = C.Rank(all, { sort = state.sort, profitableOnly = state.profitableOnly })
  local selected = selection()
  state.offset = math.min(state.offset, math.floor(math.max(#rows - 1, 0) / ROWS) * ROWS)
  local top = TOP + (state.optionsOpen and OPTIONS_HEIGHT or 0)
  local count = math.min(ROWS, #rows - state.offset)
  panel:SetHeight(top + math.max(2, count) * ROW_H + FOOTER)
  if not dock(panel, state.explicitDock, true) then
    toggle:SetText("Profit")
    panel:Hide()
    if tab then tab.selected:Hide() end
    return
  end
  toggle:SetText("Hide profit")
  if tab then tab.selected:Show() end
  for _, control in ipairs({ panel.sort, panel.filter, panel.source, panel.tagMode, panel.destination, panel.off }) do
    control:SetShown(state.optionsOpen == true)
  end
  panel.prices:ClearAllPoints()
  panel.prices:SetPoint("TOPLEFT", 10, 15 - top)
  panel.empty:ClearAllPoints()
  panel.empty:SetPoint("TOPLEFT", 10, -top - 2)
  local visible = false
  for i, line in ipairs(panel.rows) do
    local row = rows[state.offset + i]
    line.estimate = row
    if row then
      line:ClearAllPoints()
      line:SetPoint("TOPLEFT", 6, -top - (i - 1) * ROW_H)
      line.name:SetText(row.profession and (row.name .. " |cff9d9d9d" .. row.profession .. "|r") or row.name)
      line.name:SetWidth(state.tag == "both" and WIDTH - 12 - 146 or WIDTH - 12 - 100)
      line.tag:SetWidth(state.tag == "both" and 140 or 94)
      paint(line.tag, row)
      if selected and row.id == selected then line.selection:Show(); visible = true else line.selection:Hide() end
      line:Show()
    else
      line:Hide()
    end
  end
  panel.sort:SetText(state.sort == "name" and "Sort: name" or "Sort: profit")
  panel.filter:SetText(state.profitableOnly and "Show all" or "Profitable only")
  panel.tagMode:SetText(TAG_LABEL[state.tag])
  panel.destination:SetText(context().destination == "vendor" and "Sell: vendor" or "Sell: AH")
  -- Another addon's prices are named with their unknown age and market, or as unavailable; never as Everloot's.
  local CS = E.CraftingSources
  local short = CS and CS.Short(context().priceSource)
  panel.prices:SetText(short and ("Prices: " .. short)
    or (state.checking and "Checking the price file...") or (U.CraftScanInfo(context()) or "Prices: price file and vendors"))
  local status = state.message
  if not status and selected and ids[selected] then
    local inRows = false
    for _, row in ipairs(rows) do if row.id == selected then inRows = true end end
    if not inRows and state.profitableOnly and not unranked then status = "The selected recipe is hidden by Profitable only." end
    if inRows and not visible then status = "The selected recipe is on another page of this list." end
  end
  if not status and overview then status = "All your professions. Open one to craft." end
  panel.status:SetText(status or "")
  panel.empty:SetText((overview and #all == 0 and "No recipes recorded for your professions yet. Open each profession once.")
    or (not overview and #infos == 0 and "No recipes listed in the profession window.")
    or (unranked and "Prices are being checked. Profitable recipes show here when that is done.")
    or "No recipe shows an estimated profit at these prices.")
  if #rows == 0 then panel.empty:Show() else panel.empty:Hide() end
  local last = math.min(state.offset + ROWS, #rows)
  panel.pageText:SetText(#rows > 0 and string.format("%d-%d of %d", state.offset + 1, last, #rows) or "")
  if state.offset > 0 then panel.up:Show() else panel.up:Hide() end
  if state.offset + ROWS < #rows then panel.down:Show() else panel.down:Hide() end
  panel:Show()
end

local retry
-- Draw tags, the list and the notice from the current settings. While the price file is still being checked, ask
-- again shortly, then less often, until the window closes.
function N.Refresh()
  state.enabled, state.reason = C.NativeEnabled()
  if not (windowShown() or overviewShown()) then
    if panel then panel:Hide() end
    if toggle then toggle:Hide() end
    if notice then notice:Hide() end
    for frame in pairs(tags) do clear(frame) end
    return
  end
  -- Estimates made while the file was being checked are not kept: look again.
  -- Nor those made while the client was still loading a vendor sell price.
  if state.checking or (state.context and state.context.pending) then state.context, state.cache = nil, {} end
  if state.enabled then context() end
  hookList()
  refreshTags()
  drawPanel()
  drawNotice()
  local pending = state.checking or (state.context and state.context.pending)
  for _, row in pairs(state.cache) do if row and row.vendorPending then pending = true; break end end
  if state.enabled and pending then retry() end
end

--- Prices or the auction house changed: price every recipe again.
function N.PricesChanged()
  state.context, state.cache = nil, {}
  N.Refresh()
end

retry = function()
  if state.retrying or not (C_Timer and C_Timer.After) then return end
  state.retrying, state.tries = true, state.tries + 1
  local session = state.session
  C_Timer.After(state.tries > FAST_TRIES and 2 or 0.25, function()
    state.retrying = false
    if state.session == session then N.PricesChanged() end
  end)
end

schedulePanel = function()
  if state.panelPending or not (C_Timer and C_Timer.After) then return end
  state.panelPending = true
  local session = state.session
  C_Timer.After(0, function()
    state.panelPending = false
    if state.session == session then drawPanel() end
  end)
end

-- The game answered an open request (or did not): did the schematic change to that recipe?
local function settle(answered)
  local pending = state.pending
  if not pending then return end
  state.pending, state.asked = nil, pending
  if selection() == pending.id then say("Showing " .. pending.name .. ".")
  elseif answered then say(pending.name .. HIDDEN)
  else say("The game did not open " .. pending.name .. ".") end
  drawPanel()
end

local function open(estimate)
  if not estimate then return end
  local id, name = estimate.id, estimate.name
  state.pending, state.asked = nil, nil
  if overviewShown() then
    -- No profession is open: the recipe cannot be shown until its profession is.
    say("Open " .. (estimate.profession or "its profession") .. " in this window to craft " .. name .. ".")
    drawPanel()
    return
  end
  local _, ids = listed()
  if not ids[id] then
    say(name .. HIDDEN)
  elseif selection() == id then
    say("Showing " .. name .. ".")
  elseif not (C_TradeSkillUI and C_TradeSkillUI.OpenRecipe) then
    say("This client cannot open a recipe from Everloot's list.")
  else
    state.pending = { id = id, name = name }
    say("Opening " .. name .. "...")
    local session = state.session
    -- The game finds a recipe by its list node's ID (rank 1), then shows the highest learned rank.
    pcall(C_TradeSkillUI.OpenRecipe, ids[id])
    if state.pending and C_Timer and C_Timer.After then
      C_Timer.After(3, function()
        if state.session == session and state.pending and state.pending.id == id then settle(false) end
      end)
    end
  end
  drawPanel()
end

local function closed()
  state.session = state.session + 1
  state.recipes = {}
  state.context, state.cache, state.pending, state.asked, state.message, state.ids = nil, {}, nil, nil, nil, nil
  state.retrying, state.panelPending, state.tries, state.checking = false, false, 0, false
  state.explicitDock, state.optionsOpen = nil, nil
  if panel then panel:Hide() end
  if notice then notice:Hide() end
  if toggle then toggle:Hide() end
  if tab then tab:Hide() end
  for frame in pairs(tags) do clear(frame) end
end

-- Left-click opens or closes the list; right-click forgets a dragged place. Shared by the side tab and the header button.
local function toggleList(mouseButton)
  if mouseButton == "RightButton" then
    if EverlootDB then EverlootDB.nativeProfitListPosition = nil end
    state.explicitDock = nil
  else
    if EverlootDB then EverlootDB.nativeProfitListOpen = not panel:IsShown() end
    state.explicitDock = not panel:IsShown()
  end
end

-- An eighth side tab under the window's own profession tabs, in the same tab art (common-sidetab, the atlases
-- LargeSideTabButtonTemplate uses in Forever's SharedUIPanelTemplates.xml) with a game icon in it.
local TAB_ICON = "Interface\\Icons\\INV_Misc_Coin_01"
local function createTab()
  local b = CreateFrame("Button", nil, ProfessionsFrame)
  b.everloot = "tab"
  b.background = b:CreateTexture(nil, "BACKGROUND")
  b.background:SetAllPoints()
  if not pcall(b.background.SetAtlas, b.background, "common-sidetab") then b.background:SetColorTexture(0.08, 0.06, 0.04, 0.9) end
  b.icon = b:CreateTexture(nil, "ARTWORK")
  b.icon:SetPoint("CENTER", -1, 0)
  -- One of the game's own icons, so the tab is as sharp as the profession tabs above it: a purse of coins for
  -- a profit list. The crest stays on the minimap and the window.
  b.icon:SetTexture(TAB_ICON)
  b.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  if type(b.CreateMaskTexture) == "function" then
    local ok, mask = pcall(b.CreateMaskTexture, b)
    if ok and mask and pcall(mask.SetAtlas, mask, "common-sidetab-mask") then
      mask:SetAllPoints(b.icon)
      pcall(b.icon.AddMaskTexture, b.icon, mask)
    end
  end
  b.selected = b:CreateTexture(nil, "OVERLAY")
  b.selected:SetAllPoints()
  if not pcall(b.selected.SetAtlas, b.selected, "common-sidetab-selected") then b.selected:SetColorTexture(1, 0.82, 0, 0.25) end
  b.selected:Hide()
  pcall(b.SetHighlightAtlas, b, "common-sidetab-hover")
  if b.RegisterForClicks then b:RegisterForClicks("LeftButtonUp", "RightButtonUp") end
  b:SetScript("OnClick", function(_, mouseButton) toggleList(mouseButton); drawPanel() end)
  b:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:AddLine("Everloot profit list")
    GameTooltip:AddLine("Open or close the list beside the window. Right-click to reset its place.", 1, 1, 1, true)
    GameTooltip:Show()
  end)
  b:SetScript("OnLeave", function(self) if GameTooltip and GameTooltip:IsOwned(self) then GameTooltip:Hide() end end)
  b:Hide()
  return b
end

local function button(parent, width, label, onClick)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(width, 20)
  b:SetText(label)
  b:SetScript("OnClick", function(self, mouseButton) onClick(self, mouseButton); drawPanel() end)
  return b
end

local function small(parent, template)
  local s = parent:CreateFontString(nil, "OVERLAY", template or "GameFontHighlightSmall")
  s:SetJustifyH("LEFT")
  if s.SetWordWrap then s:SetWordWrap(false) end
  return s
end

-- A header control drawn as gold text, the way the window's own headers read, not a raised red button.
local function textButton(parent, label, onClick)
  local b = CreateFrame("Button", nil, parent)
  b:SetSize(56, 16)
  b.label = b:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  b.label:SetPoint("RIGHT", 0, 0)
  b.label:SetText(label)
  b:SetScript("OnClick", function(self, mouseButton) onClick(self, mouseButton); drawPanel() end)
  b:SetScript("OnEnter", function(self) self.label:SetTextColor(1, 1, 1) end)
  b:SetScript("OnLeave", function(self) self.label:SetTextColor(1, 0.82, 0) end)
  return b
end

-- The page arrows Blizzard's own scroll frames use; a client without the templates gets plain arrows.
local function arrow(parent, up, onClick)
  local ok, b = pcall(CreateFrame, "Button", nil, parent, up and "UIPanelScrollUpButtonTemplate" or "UIPanelScrollDownButtonTemplate")
  if not ok or not b then
    b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
    b:SetText(up and "<" or ">")
  end
  b:SetSize(18, 18)
  b:SetScript("OnClick", function(self, mouseButton) onClick(self, mouseButton); drawPanel() end)
  return b
end

-- Blizzard's own inset panel, the one the window's recipe list sits in: the marble background and the
-- InsetFrameTemplate nine-slice border (Forever's SharedUIPanelTemplates.xml). A client without that template
-- gets a backdrop in the same spirit. Drawn above the window's fixed-level art and pages, like its close button,
-- so it stays visible wherever it is docked or dragged.
local function inset(width, height)
  local ok, f = pcall(CreateFrame, "Frame", nil, ProfessionsFrame, "InsetFrameTemplate")
  if not ok or type(f) ~= "table" then
    f = CreateFrame("Frame", nil, ProfessionsFrame, "BackdropTemplate")
    if f.SetBackdrop then
      f:SetBackdrop({ bgFile = "Interface\\FrameGeneral\\UI-Background-Marble", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
        tile = true, tileSize = 256, edgeSize = 12, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
    end
  end
  f:SetSize(width, height)
  if f.SetClampedToScreen then f:SetClampedToScreen(true) end
  local close = ProfessionsFrame.CloseButton
  local level = type(close) == "table" and close.GetFrameLevel and tonumber(close:GetFrameLevel())
  if level then f:SetFrameLevel(level + 1) end
  return f
end

local function tooltipAnchor(frame)
  local right = frame:GetRight()
  if right and right * scaleOf(frame) + 280 * scaleOf(UIParent) > UIParent:GetWidth() * scaleOf(UIParent) then
    return "ANCHOR_LEFT"
  end
  return "ANCHOR_RIGHT"
end

local function showRow(line)
  local row = line.estimate
  if not (row and GameTooltip) then return end
  GameTooltip:SetOwner(line, tooltipAnchor(line))
  GameTooltip:AddLine(row.name)
  GameTooltip:AddLine("Est. profit per craft: " .. C.Tag(row, "both", state.checking), 1, 1, 1)
  GameTooltip:AddLine("Materials: " .. (row.cost and U.Money(row.cost) or (row.costChecking and "prices are being checked")
    or (row.unpriced .. " reagent" .. (row.unpriced == 1 and "" or "s") .. " without a price")), 1, 1, 1)
  GameTooltip:AddLine(U.CraftValueLine(row, context()), 1, 1, 1, true)
  GameTooltip:AddLine(U.CraftComparison(row, "ah"), 1, 1, 1, true)
  GameTooltip:AddLine(U.CraftComparison(row, "vendor"), 1, 1, 1, true)
  GameTooltip:AddLine(row.profession and ("Open " .. row.profession .. " in this window to craft it.")
    or "Click to open it in the profession window.", 0.8, 0.8, 0.8, true)
  GameTooltip:Show()
end

local function hideTip(owner) if GameTooltip and GameTooltip:IsOwned(owner) then GameTooltip:Hide() end end

local function createPanel()
  local f = inset(WIDTH, TOP + ROWS * ROW_H + FOOTER)
  f.everloot = "list"
  if f.SetMovable then f:SetMovable(true) end
  if f.EnableMouseWheel then f:EnableMouseWheel(true) end
  f:SetScript("OnMouseWheel", function(_, delta)
    state.offset = math.max(0, state.offset - delta * ROWS)
    drawPanel()
  end)
  -- Says plainly that this is Everloot's list, not the profession window's own order.
  f.title = small(f, "GameFontNormal")
  f.title:SetPoint("TOPLEFT", 10, -9)
  f.title:SetText("Everloot profit list")
  f.help = CreateFrame("Frame", nil, f)
  f.help:SetPoint("TOPLEFT", 6, -6)
  f.help:SetSize(WIDTH - 76, 16)
  if f.help.EnableMouse then f.help:EnableMouse(true) end
  if f.help.RegisterForDrag then
    f.help:RegisterForDrag("LeftButton")
    f.help:SetScript("OnDragStart", function()
      f.dragging = true
      f:StartMoving()
    end)
    f.help:SetScript("OnDragStop", function()
      f:StopMovingOrSizing()
      f.dragging = nil
      local left, top = f:GetLeft(), f:GetTop()
      if left and top and EverlootDB then
        local screenTop = UIParent:GetHeight() * scaleOf(UIParent) / scaleOf(f)
        -- Dropped over the window itself: not kept there; the list snaps back to a clear side instead.
        if clearsWindow(left, left + WIDTH, top, f:GetHeight()) then
          EverlootDB.nativeProfitListPosition = { x = left, y = top - screenTop }
        else
          EverlootDB.nativeProfitListPosition = nil
        end
        dock(f, true, true)
      end
    end)
  end
  f.help:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, tooltipAnchor(self))
    GameTooltip:AddLine("Everloot profit list")
    GameTooltip:AddLine("Drag to move. Right-click the Profit list button to reset its position.", 1, 1, 1, true)
    GameTooltip:AddLine(LEGEND, 1, 1, 1, true)
    if state.detail then GameTooltip:AddLine(state.detail, 0.8, 0.8, 0.8, true) end
    GameTooltip:Show()
  end)
  f.help:SetScript("OnLeave", hideTip)
  f.options = textButton(f, "Options", function() state.optionsOpen = not state.optionsOpen end)
  f.options:SetPoint("TOPRIGHT", -10, -9)
  f.sort = button(f, 76, "Sort: profit", function()
    state.sort = state.sort == "name" and "profit" or "name"; state.offset = 0; state.message = nil
  end)
  f.sort:SetPoint("TOPLEFT", 8, -28)
  f.filter = button(f, 92, "Profitable only", function()
    state.profitableOnly = not state.profitableOnly; state.offset = 0; state.message = nil
  end)
  f.filter:SetPoint("TOPLEFT", 86, -28)
  -- The price source, shared with the schematic summary and the Crafting costs page; the line below names it.
  f.source = button(f, 64, "Prices", function()
    local O = E.Options
    if O and O.NextCraftSource then O.NextCraftSource() end
    state.offset = 0
  end)
  f.source:SetPoint("TOPLEFT", 180, -28)
  f.tagMode = button(f, 76, TAG_LABEL.money, function()
    state.tag = NEXT_TAG[state.tag]
    refreshTags()
  end)
  f.tagMode:SetPoint("TOPLEFT", 8, -50)
  -- The destination is shared with the schematic summary and the Crafting costs page.
  f.destination = button(f, 76, "Sell: AH", function()
    local O = E.Options
    if O and O.SetCraftDestination then O.SetCraftDestination(O.CraftDestination() == "vendor" and "ah" or "vendor") end
    state.offset = 0
  end)
  f.destination:SetPoint("TOPLEFT", 86, -50)
  f.off = button(f, 80, "Turn off here", function()
    if E.Options and E.Options.SetNativeCrafting then E.Options.SetNativeCrafting(false) end
  end)
  f.off:SetPoint("TOPLEFT", 164, -50)
  -- The scan line, muted under the title.
  f.prices = small(f)
  f.prices:SetPoint("TOPLEFT", 10, -76)
  f.prices:SetWidth(WIDTH - 20)
  f.prices:SetTextColor(MUTED[1], MUTED[2], MUTED[3])
  f.rows = {}
  for i = 1, ROWS do
    local line = CreateFrame("Button", nil, f)
    line:SetPoint("TOPLEFT", 6, -TOP - (i - 1) * ROW_H)
    line:SetSize(WIDTH - 12, ROW_H)
    -- The same selection and hover art as the window's own recipe rows (Blizzard_ProfessionsRecipeList.xml);
    -- a client without those atlases gets a plain tint.
    line.selection = line:CreateTexture(nil, "BACKGROUND")
    line.selection:SetAllPoints()
    if not pcall(line.selection.SetAtlas, line.selection, "Professions_Recipe_Active") then
      line.selection:SetColorTexture(1, 0.82, 0, 0.15)
    end
    line.selection:Hide()
    if not pcall(line.SetHighlightAtlas, line, "Professions_Recipe_Hover") and line.SetHighlightTexture then
      pcall(line.SetHighlightTexture, line, "Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
    end
    -- The name takes every pixel the price leaves; it is cut with "..." only when it still does not fit.
    line.name = small(line)
    line.name:SetPoint("LEFT", 4, 0)
    line.name:SetWidth(WIDTH - 12 - 100)
    if line.name.SetMaxLines then line.name:SetMaxLines(1) end
    line.tag = small(line)
    line.tag:SetPoint("RIGHT", -4, 0)
    line.tag:SetWidth(94)
    line.tag:SetJustifyH("RIGHT")
    line:SetScript("OnClick", function(self) open(self.estimate) end)
    line:SetScript("OnEnter", showRow)
    line:SetScript("OnLeave", hideTip)
    f.rows[i] = line
  end
  f.empty = small(f)
  f.empty:SetPoint("TOPLEFT", 10, -TOP - 2)
  f.empty:SetWidth(WIDTH - 20)
  if f.empty.SetWordWrap then f.empty:SetWordWrap(true) end
  f.status = small(f)
  f.status:SetPoint("BOTTOMLEFT", 10, 10)
  f.status:SetWidth(WIDTH - 20 - 110)
  if f.status.SetWordWrap then f.status:SetWordWrap(true) end
  -- The footer: "1-8 of N" between two page arrows.
  f.pageText = small(f)
  f.pageText:SetPoint("BOTTOMRIGHT", -50, 12)
  f.pageText:SetWidth(60)
  f.pageText:SetJustifyH("RIGHT")
  f.pageText:SetTextColor(MUTED[1], MUTED[2], MUTED[3])
  f.up = arrow(f, true, function() state.offset = math.max(0, state.offset - ROWS) end)
  f.up:SetPoint("BOTTOMRIGHT", -26, 6)
  f.down = arrow(f, false, function() state.offset = state.offset + ROWS end)
  f.down:SetPoint("BOTTOMRIGHT", -6, 6)
  f:Hide()
  return f
end

local function createNotice()
  local f = inset(WIDTH, 66)
  f.everloot = "notice"
  f.text = small(f)
  f.text:SetPoint("TOPLEFT", 10, -9)
  f.text:SetWidth(WIDTH - 20)
  if f.text.SetWordWrap then f.text:SetWordWrap(true) end
  f.show = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.show:SetSize(150, 20)
  f.show:SetPoint("BOTTOMLEFT", 8, 8)
  f.show:SetText("Show Everloot here")
  f.show:SetScript("OnClick", function()
    if E.Options and E.Options.SetNativeCrafting then E.Options.SetNativeCrafting(true) end
  end)
  f:Hide()
  return f
end

local function attach()
  if not (ProfessionsFrame and page()) then return end
  local crafting = page()
  if type(crafting.HookScript) == "function" and not hookedPages[crafting] then
    hookedPages[crafting] = true
    crafting:HookScript("OnShow", function() N.Refresh() end)
    crafting:HookScript("OnHide", function() N.Refresh() end)
  end
  -- The window can open on its Overview page, with no profession and no trade skill event: follow the frame too.
  if type(ProfessionsFrame.HookScript) == "function" and not hookedPages[ProfessionsFrame] then
    hookedPages[ProfessionsFrame] = true
    ProfessionsFrame:HookScript("OnShow", function() N.Refresh() end)
    ProfessionsFrame:HookScript("OnHide", function() N.Refresh() end)
  end
  if not panel then
    panel = createPanel()
    notice = createNotice()
    tab = createTab()
    toggle = button(ProfessionsFrame, 104, "Profit", function(_, mouseButton) toggleList(mouseButton) end)
    -- Forever draws the frame's title art at fixed high frame levels, so a plain child at the frame's own level
    -- is painted under it and cannot be seen or clicked. Sit beside the close button, one level above it.
    local close = ProfessionsFrame.CloseButton
    local closeLevel = type(close) == "table" and close.GetFrameLevel and tonumber(close:GetFrameLevel())
    if closeLevel then
      toggle:SetPoint("RIGHT", close, "LEFT", -4, 0)
      toggle:SetFrameLevel(closeLevel + 1)
    else
      toggle:SetPoint("TOPRIGHT", ProfessionsFrame, "TOPRIGHT", -36, -6)
      local base = ProfessionsFrame.GetFrameLevel and tonumber(ProfessionsFrame:GetFrameLevel())
      if base then toggle:SetFrameLevel(base + 10) end
    end
    if toggle.RegisterForClicks then toggle:RegisterForClicks("LeftButtonUp", "RightButtonUp") end
    local form = page().SchematicForm
    -- A new schematic: confirm an open request and move the list's highlight.
    if form and type(form.Init) == "function" and hooksecurefunc then
      hooksecurefunc(form, "Init", function()
        if state.pending and selection() == state.pending.id then return settle(true) end
        -- The game can open a recipe after its answer, once its recipe list has updated.
        local asked = state.asked
        if asked and selection() == asked.id then say("Showing " .. asked.name .. ".")
        elseif not state.pending and state.message and selection() ~= state.messageFor then
          -- The player chose another recipe in the window's own list.
          state.message, state.asked = nil, nil
        end
        schedulePanel()
      end)
    end
  end
  N.Refresh()
end

--- The tag Everloot put on a recipe row frame, and the docked list and its notice, for the contract tests.
function N.TagOf(frame) return tags[frame] end
function N.Frames() return panel, notice, tab end

local listener = CreateFrame("Frame")
for _, event in ipairs({ "ADDON_LOADED", "TRADE_SKILL_SHOW", "TRADE_SKILL_CLOSE", "TRADE_SKILL_LIST_UPDATE",
  "TRADE_SKILL_DATA_SOURCE_CHANGED", "NEW_RECIPE_LEARNED", "OPEN_RECIPE_RESPONSE" }) do
  listener:RegisterEvent(event)
end
listener:SetScript("OnEvent", function(_, event, arg)
  if event == "ADDON_LOADED" then
    if arg == "Everloot" or arg == "Blizzard_Professions" then attach() end
  elseif event == "TRADE_SKILL_SHOW" then
    closed() -- a fresh window: nothing from the last one
    attach()
  elseif event == "TRADE_SKILL_CLOSE" then
    closed()
  elseif event == "NEW_RECIPE_LEARNED" then
    state.recipes = {}
    N.PricesChanged()
  elseif event == "TRADE_SKILL_DATA_SOURCE_CHANGED" then
    -- Another profession in the same window: nothing said about the last one applies.
    state.pending, state.asked, state.message, state.offset = nil, nil, nil, 0
    state.recipes, state.cache, state.context = {}, {}, nil
    if panel then N.Refresh() end
  elseif event == "OPEN_RECIPE_RESPONSE" then
    -- Blizzard opens the recipe in its own handler for this event; look once it has.
    local pending, session = state.pending, state.session
    if pending and C_Timer and C_Timer.After then
      C_Timer.After(0, function() if state.session == session and state.pending == pending then settle(true) end end)
    end
  elseif panel then
    N.Refresh()
  end
end)
