local E = Everloot
local U = E.Window
if not U then return end

-- The window's Market page: the shared prices for your auction house, your latest scan and its deals, readable
-- anywhere. The pages themselves come from auctionmarket.lua and are drawn by the auction tab's own code, so both
-- places say the same thing. Reads the price file and saved scans only: no scan, search, sale, bid or purchase
-- starts here, nothing is recorded and nothing is sent. "Open in Buy" shows only at an open auction house, where it
-- does what the Everloot tab's own does.
local COLORS, text = U.COLORS, U.Text
local WIDTH, SCROLLBAR, TOP = 604, 26, -74
local MATCHES = 20      -- names from your scans listed under a search
local CHECK_EVERY = 0.5 -- seconds between looks at whether the house, the price file or the scan changed

local P = { view = "table", query = "", order = "quantity", days = 7 }
E.MarketPage = P

local redraw

local function dealsOn() return EverlootDB.deals ~= false end

-- The auction tab's Buy handoff, only where there is a house to open it in.
local function canBuy()
  local T = E.AuctionTab
  return E.auctionHouseOpen == true and T and T.OpenInBuy and T.house and T.panel and true or false
end

local function buy(id, name)
  if not canBuy() then return redraw() end
  local ok = E.AuctionTab.OpenInBuy({ itemId = id, name = name, want = 1 })
  P.notice = not ok and (E.Shopping.message or "Buy is unavailable.") or nil
  redraw()
end

local function show(view)
  P.view, P.notice = view, nil
  redraw(true)
end

local function openItem(id)
  if P.view ~= "item" then P.from = P.view end
  P.item, P.days = id, 7
  show("item")
end

local function entry(label, callback, detail)
  return { text = label, action = callback, detail = detail, listRow = detail ~= nil }
end

-- "Dec 20 14:05", marked "(old)" by the same two-day rule as the prices.
local function when(at)
  local day = date("!%Y-%m-%d", at)
  return (E.ShortDay(day) or day) .. " " .. date("!%H:%M", at) .. " UTC" .. (E.StaleDay(day) and " (old)" or "")
end

-- The scan's own time. A search since then moves `at`, never `scanAt`, and is named with its own time.
local function scanTime(own)
  local at = own.scanAt or own.at
  return when(at) .. (own.at > at and " · latest search " .. when(own.at) or "")
end

-- What this page can show now: the realm and house its prices are for, the price file's state and your scan.
local function state()
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local now = { realm = realm, house = house }
  if realm and house then
    now.file = E:PriceFile(realm, house)
    now.scan = E:OwnScan(realm, house, true)
  end
  return now
end

-- Changes when something the page shows, or a control on it, has to change.
local function stamp(now)
  local file, scan = now.file or {}, now.scan or {}
  return table.concat({ tostring(now.realm), tostring(now.house), tostring(E.auctionHouseOpen == true),
    tostring(E.auctionHouseKind), tostring(canBuy()),
    tostring(dealsOn()), tostring(file.status), tostring(file.asOf), tostring(scan.scanAt), tostring(scan.at), tostring(scan.house), tostring(scan.partial) }, "|")
end

local function headline(now)
  local place = (E.RealmLabel(now.realm) or now.realm) .. " · " .. now.house .. " Auction House"
  if E.auctionHouseOpen then
    return place .. (E.auctionHouseKind and " · the house you are at" or " · your faction's house; Everloot could not read the one you are at")
  end
  return place .. " · your faction's house; you are not at an auctioneer"
end

local function sources(now)
  local file, scan, out = now.file, now.scan, {}
  if file.status == "ready" then
    local day = file.asOf and (E.ShortDay(file.asOf) or file.asOf)
    out[1] = day and ("Shared prices as of " .. day .. (E.StaleDay(file.asOf) and " (old)" or "")) or "Shared prices, date not recorded"
  elseif file.status == "verifying" then out[1] = "Checking the price file…"
  elseif file.status == "bad" and not file.silent then out[1] = "The price file failed its check; refresh prices in Everloot Desktop"
  else out[1] = "No shared prices for this house" end
  if not scan then out[2] = "no scan of this house"
  elseif not scan.house then out[2] = "your scan from " .. when(scan.scanAt or scan.at) .. " did not record its auction house"
  elseif scan.seenOnly then out[2] = "your auction searches, " .. scanTime(scan)
  else out[2] = (scan.partial and "your partial scan, " or "your scan, ") .. scanTime(scan) end
  return table.concat(out, " · ")
end

local function noPrices(now)
  local file = now.file
  return not now.scan and file.status ~= "ready" and file.status ~= "verifying"
end

local function howToGetPrices(title)
  return { item = title, lines = {
    { text = "There are no prices for this auction house on this computer yet. Two ways to get them:" },
    { text = "1. Everloot Desktop (everloot.app/addon): choose Refresh prices, then type /reload in WoW." },
    { text = "2. Visit an auction house, open the Everloot tab and choose Scan prices. A scan shows here when it ends." },
  } }
end

local function categories()
  local tiles, status, comparison = E.AuctionMarket.Top()
  if not tiles then return (E.AuctionMarket.TablePage("", P.order, {})), status end
  local lines = {}
  for _, tile in ipairs(tiles) do
    lines[#lines + 1] = entry(tile.name, function()
      P.filter, P.query = tile.category, ""
      show("table")
    end, E.ListedCount(tile.quantity) .. " listed · " .. (tile.change and string.format("%+.1f%%", tile.change) or "unavailable"))
  end
  if #lines == 0 then lines[1] = { text = "No listings recorded for this house yet." } end
  return { item = "Categories · " .. E:MarketHouse(), guide = "Units listed · Change " .. comparison, lines = lines }, status
end

-- Items in your scans of this realm whose name holds the search. A name may come from any of your scans, so its
-- price shows only from a scan of this very house.
local function scanned(now, lines)
  local _, matches = E.ScanItemsNamed(now.realm, P.query)
  if #matches == 0 then return end
  lines[#lines + 1] = { text = "In your scans" .. (#matches > MATCHES and (" · first " .. MATCHES .. " of " .. #matches) or ""), r = 1, g = 0.82, b = 0 }
  for i = 1, math.min(#matches, MATCHES) do
    local id, name = matches[i][1], matches[i][2]
    local item = now.scan and now.scan.items[id]
    local min = item and tonumber(item[4])
    local detail = "no price"
    if item and not now.scan.house then detail = "house not recorded"
    elseif min and min > 0 then detail = "min " .. E.Coins(min) .. " · " .. E.ListedCount(item[3]) .. " listed" end
    lines[#lines + 1] = entry(E.Shopping.Shown(name), function() openItem(id) end, detail)
  end
end

local function market(now)
  local page, status = E.AuctionMarket.TablePage(P.query, P.order, {
    sort = function() P.order = P.order == "ask" and "quantity" or "ask"; show("table") end,
    open = openItem,
  }, P.filter)
  if P.query ~= "" then scanned(now, page.lines) end
  return page, status
end

local function details()
  local id, page = P.item, E.AuctionMarket.Details(P.item, P.days)
  if page.publicHistory then
    local days = P.days == 7 and 30 or 7
    table.insert(page.lines, 1, entry("Show " .. days .. "-day public price history", function() P.days = days; redraw(true) end))
  end
  if canBuy() then
    table.insert(page.lines, 1, entry("Open in Buy", function() buy(id, E.Shopping.ItemName(id)) end))
  end
  return page, page.pending and "verifying" or "ready"
end

local function deals(now)
  if now.scan and not now.scan.house then
    return { item = "Deals", lines = { { text = "Your latest scan did not record its auction house, so Deals can't compare it. Scan again at an auctioneer." } } }
  end
  local page
  page, P.dealsCategory = E.AuctionMarket.DealsPage(P.dealsCategory, {
    category = function(name) P.dealsCategory = name; redraw(true) end,
    buy = canBuy() and function(row) buy(row.id, row.name) end or nil,
  })
  return page, now.file.status
end

local function compose(now)
  if not now.realm or not now.house then
    return { message = "Everloot could not read which auction house is yours, so no prices are shown." }
  end
  if P.view == "deals" and not dealsOn() then P.view = "table" end
  if P.view == "item" then return details() end
  if noPrices(now) then
    local title = P.view == "deals" and "Deals" or P.view == "categories" and "Categories" or "Market table"
    local page = howToGetPrices(title .. " · " .. now.house)
    if P.view == "table" and P.query ~= "" then scanned(now, page.lines) end
    return page
  end
  if P.view == "deals" then return deals(now) end
  if P.view == "categories" then return categories() end
  return market(now)
end

--- Draws the page from what the file holds now. `top` starts it at its first line; otherwise its place is kept.
function redraw(top)
  local pane = P.pane
  if not pane then return end
  local now = state()
  local known = now.realm and now.house
  P.headline:SetText(known and headline(now) or "Market")
  P.sources:SetText(known and sources(now) or "")
  local at = tonumber(pane.results:GetVerticalScroll()) or 0
  local page, status = compose(now)
  page.mixed = true
  P.pending = status == "verifying"
  P.stamp = stamp(now)
  E.AuctionTab.Render(pane, page)
  if not top then
    local limit = math.max(0, (tonumber(pane.content:GetHeight()) or 0) - (tonumber(pane.results:GetHeight()) or 0))
    pane.results:SetVerticalScroll(math.min(at, limit))
  end
  for view, button in pairs(P.buttons) do
    if view == P.view then button:LockHighlight() else button:UnlockHighlight() end
  end
  P.buttons.deals:SetShown(dealsOn())
  P.back:SetShown(P.view == "item")
  P.footer:SetText(P.notice or "Everloot reads prices already on this computer. Nothing is bought, sold or sent from this page.")
end

local function search(value)
  value = tostring(value or ""):gsub("^%s+", ""):gsub("%s+$", "")
  local id = value ~= "" and E.ItemIdFrom(value)
  if id then return openItem(id) end
  P.query, P.filter = value, nil
  show("table")
end

local function build(_, parent)
  P.headline = text(parent, 14, nil, COLORS.gold)
  P.headline:SetPoint("TOPLEFT", 4, 0)
  P.headline:SetWidth(WIDTH - 8)
  P.headline:SetWordWrap(false)
  P.sources = text(parent, 12, nil, COLORS.muted)
  P.sources:SetPoint("TOPLEFT", 4, -20)
  P.sources:SetWidth(WIDTH - 8)
  P.sources:SetWordWrap(false)

  P.buttons = {}
  local x = 4
  for _, item in ipairs({ { "table", "Market", 74 }, { "categories", "Categories", 90 }, { "deals", "Deals", 64 } }) do
    local view = item[1]
    local b = U.Control(parent, item[2], item[3], 22)
    b:SetPoint("TOPLEFT", x, -44)
    b:SetScript("OnClick", function()
      if view == "table" then
        P.filter, P.query = nil, ""
        P.box:SetText("")
      end
      show(view)
    end)
    P.buttons[view] = b
    x = x + item[3] + 6
  end
  P.back = U.Control(parent, "Back", 60, 22)
  P.back:SetPoint("TOPLEFT", x, -44)
  P.back:SetScript("OnClick", function() show(P.from or "table") end)

  local find = U.Control(parent, "Search", 64, 22)
  find:SetPoint("TOPRIGHT", -4, -44)
  local box = CreateFrame("EditBox", "EverlootMarketSearch", parent, "InputBoxTemplate")
  box:SetSize(196, 20)
  box:SetPoint("RIGHT", find, "LEFT", -8, 0)
  if box.SetAutoFocus then box:SetAutoFocus(false) end
  box:SetScript("OnEnterPressed", function(self) search(self:GetText()); self:ClearFocus() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  find:SetScript("OnClick", function() search(box:GetText()); box:ClearFocus() end)
  P.box, P.find = box, find
  E.AuctionTab.HookLinks(box)

  P.footer = text(parent, 12, nil, COLORS.muted)
  P.footer:SetPoint("BOTTOMLEFT", 4, 2)
  P.footer:SetWidth(WIDTH - 8)
  P.footer:SetWordWrap(false)

  local pane = CreateFrame("Frame", nil, parent)
  pane:SetPoint("TOPLEFT", 0, TOP)
  pane:SetPoint("BOTTOMRIGHT", 0, 20)
  local scroll, content = E.AuctionTab.ResultsPane(pane, WIDTH - SCROLLBAR)
  scroll:SetPoint("TOPLEFT")
  scroll:SetPoint("BOTTOMLEFT")
  pane.column, pane.workspace = WIDTH - SCROLLBAR, false
  pane.marketTiles, pane.marketBack, pane.marketToggle = false, false, false
  pane.marketGuide = content:CreateFontString(nil, "OVERLAY", "GameFontDisable")
  pane.marketGuide:SetJustifyH("LEFT")
  pane.marketGuide:Hide()
  P.pane = pane

  -- Runs only while the page is on screen: the house opening or closing, a new scan and a checked price file.
  local waited = 0
  parent:SetScript("OnUpdate", function(_, elapsed)
    waited = waited + elapsed
    if waited < CHECK_EVERY then return end
    waited = 0
    if P.pending or stamp(state()) ~= P.stamp then redraw() end
  end)
end

U.Views.market = { build = build, refresh = function() redraw() end }

--- Opens the window on this page, at "table", "categories" or "deals". False when the window is off or failed.
function P.Open(view)
  if view == "deals" and not dealsOn() then view = "table" end
  P.view, P.notice = view or P.view, nil
  if view == "table" then
    P.filter, P.query = nil, ""
    if P.box then P.box:SetText("") end
  end
  return U.Open("market")
end
