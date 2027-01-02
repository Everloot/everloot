"""Run with: uv run --with lupa --with jsonschema python addon/tests/auction_tab_contract.py

The Everloot tab at the auction house: a new install has scans on and is told once what they read; the
tab sits after Blizzard's tabs without joining their tab system; its panel scans only on a click, shows
whether the last scan is saved for the Desktop App, shares with a /reload, and hides when
a Blizzard tab is clicked or the house closes. It uses native WoW fonts, gold headings and standard controls, even with the main window loaded.

The price lookup shows the tooltip's own lines, never text re-read for numbers: a label and its value on one
row where a line has both, the line's text otherwise, each in the line's colour. Every row stays inside a
scrolling area above the footer, at the panel's full width or a narrow one, so a long label or warning
wraps instead of running into a value. A price that is missing, still being checked or behind a failed
checksum is said in words, never shown as a number.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime

WORLD = """
now = 1000000
time = function() return now end
date = function() return '2026-10-20T10:00:00Z' end
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
function said(pattern) for _, p in ipairs(printed) do if string.find(p, pattern, 1, true) then return true end end return false end
SlashCmdList = {}
reloads = 0
ReloadUI = function() reloads = reloads + 1 end
hooks = {}
hooksecurefunc = function(name, f) hooks[name] = f end
ChatEdit_InsertLink = function() end
SECRET = {}
issecretvalue = function(v) return v ~= nil and SECRET[v] == true end

-- What a font string measures: six pixels a character and twelve a line, a texture two characters, colour codes
-- and link wrappers nothing; it wraps at its width when it has one.
local function visible(t)
  t = tostring(t or '')
  t = t:gsub('|T.-|t', 'XX')
  t = t:gsub('|c%x%x%x%x%x%x%x%x', ''):gsub('|r', ''):gsub('|H.-|h', ''):gsub('|h', '')
  return t
end

frames = {}
local Frame = {}
Frame.__index = function(self, key)
  local own = rawget(Frame, key)
  if own then return own end
  return function() end
end
function Frame.SetScript(self, script, f) self.scripts[script] = f; if script == 'OnEvent' then self.onEvent = f end end
function Frame.HookScript(self, script, f) self.hooks[#self.hooks + 1] = f; self.hooked[script] = f end
function Frame.SetText(self, t) self.text = t end
function Frame.SetEnabled(self, enabled) self.enabled = enabled end
function Frame.IsEnabled(self) return rawget(self, 'enabled') ~= false end
function Frame.Enable(self) self.enabled = true end
function Frame.Disable(self) self.enabled = false end
function PanelTemplates_SelectTab(tab) tab.selected = true; tab:Disable() end
function PanelTemplates_DeselectTab(tab) tab.selected = false; tab:Enable() end
function Frame.GetText(self) return self.text end
function Frame.Show(self) self.shown = true end
function Frame.Hide(self) self.shown = false end
function Frame.SetShown(self, shown) self.shown = not not shown end
function Frame.IsShown(self) return self.shown end
function Frame.HasFocus(self) return self.focus end
function Frame.ClearAllPoints(self) self.points = {} end
function Frame.SetPoint(self, point, ...) assert(select(1, ...) ~= self, 'cannot anchor a frame to itself'); self.points = rawget(self, 'points') or {}; self.points[point] = { ... } end
function Frame.SetWidth(self, w) self.width = w end
function Frame.SetHeight(self, h) self.height = h end
function Frame.SetSize(self, w, h) self.width, self.height = w, h end
function Frame.GetWidth(self) return rawget(self, 'width') or 0 end
function Frame.GetHeight(self) return rawget(self, 'height') or 0 end
function Frame.GetUnboundedStringWidth(self) return 6 * #visible(rawget(self, 'text')) end
function Frame.GetStringWidth(self)
  local n, w = 6 * #visible(rawget(self, 'text')), rawget(self, 'width')
  return (w and w > 0) and math.min(n, w) or n
end
function Frame.GetStringHeight(self)
  local n, w = 6 * #visible(rawget(self, 'text')), rawget(self, 'width')
  return 12 * ((w and w > 0) and math.max(1, math.ceil(n / w)) or 1)
end
function Frame.SetFont(self, path, size) self.font, self.size = path, size; return true end
function Frame.SetTextColor(self, r, g, b, a) self.color = { r, g, b, a } end
function Frame.SetJustifyH(self, j) self.justifyH = j end
function Frame.SetTexture(self, path) self.path = path end
function Frame.SetColorTexture(self, r, g, b, a) self.colorTexture = { r, g, b, a } end
function Frame.SetBackdrop(self, b) self.backdrop = b end
function Frame.SetBackdropColor(self, r, g, b, a) self.bg = { r, g, b, a } end
function Frame.SetBackdropBorderColor(self, r, g, b, a) self.border = { r, g, b, a } end
function Frame.SetScrollChild(self, child) self.child = child end
function Frame.SetFrameLevel(self, l) self.level = l end
function Frame.GetFrameLevel(self) return rawget(self, 'level') or 1 end
function Frame.SetValue(self, v) self.value = v end
function Frame.SetMinMaxValues(self, low, high) self.low, self.high = low, high end
function Frame.GetVerticalScroll(self) return rawget(self, 'offset') or 0 end
function Frame.SetVerticalScroll(self, v) self.offset = v end
local function region() return setmetatable({ scripts = {}, hooks = {}, hooked = {} }, Frame) end
function Frame.CreateFontString(self, _, _, template) local s = region(); s.template = template; return s end
function Frame.CreateTexture(self) local t = region(); self.textures = rawget(self, 'textures') or {}; table.insert(self.textures, t); return t end
function Frame.RegisterEvent(self, e) self.events[e] = true end
rejected = { PanelTabButtonTemplate = true }
CreateFrame = function(kind, name, parent, template)
  if template and rejected[template] then error('unknown template ' .. template) end
  local f = setmetatable({ kind = kind, name = name, parent = parent, template = template, scripts = {}, hooks = {}, hooked = {}, events = {}, shown = true }, Frame)
  table.insert(frames, f)
  -- The real PanelTabButtonTemplate has parentArray="Tabs". Creation registers the tab.
  if template == 'PanelTabButtonTemplate' and parent then
    parent.Tabs = parent.Tabs or {}
    table.insert(parent.Tabs, f)
  end
  return f
end
timers = {}
C_Timer = { After = function(seconds, f) table.insert(timers, { seconds = seconds, f = f }) end }
function drain() while #timers > 0 do table.remove(timers, 1).f() end end
function fire(event, arg1) for _, hook in ipairs(Everloot.frame.hooks) do hook(nil, event, arg1) end end

GetRealmName = function() return 'Forever' end
UnitFactionGroup = function() return 'Horde', 'Horde' end
UnitExists = function() return false end
LINEN = '|cffffffff|Hitem:2589::|h[Linen Cloth]|h|r'
-- Forever (build 70959) has no global GetItemInfo: only C_Item names an item, and only a loaded one.
C_Item = { GetItemInfo = function(item) if item == 2589 or item == 'Linen Cloth' then return 'Linen Cloth', LINEN end end }
TooltipDataProcessor = { AddTooltipPostCall = function(_, callback) itemTooltip = callback end }
Enum = { TooltipDataType = { Item = 0 } }

rows = { { 2589, 20, 2000, 'Linen Cloth' }, { 765, 5, 500, 'Silverleaf' } }
replicateCalls = 0
C_AuctionHouse = {
  ReplicateItems = function() replicateCalls = replicateCalls + 1 end,
  GetNumReplicateItems = function() return #rows end,
  GetReplicateItemInfo = function(i)
    local r = rows[i]
    return r[4], 1, r[2], 1, true, 1, 0, 0, 0, r[3], 0, false, nil, nil, nil, 0, r[1], true
  end,
}

-- The house opens on a loaded addon; the panel's anchors on the house make it 784 wide, its results 200 high.
function openHouse()
  Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
  blizzardTabs = { CreateFrame('Button', 'Buy'), CreateFrame('Button', 'Sell'), CreateFrame('Button', 'Auctions') }
  AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
  if setupAuctionHouse then setupAuctionHouse(AuctionHouseFrame) end
  AuctionHouseFrame.Tabs = blizzardTabs
  -- The house's border and portrait, at the levels PortraitFrameTemplate gives them (build 70959).
  AuctionHouseFrame.NineSlice = CreateFrame('Frame'); AuctionHouseFrame.NineSlice.level = 2
  AuctionHouseFrame.PortraitContainer = CreateFrame('Frame'); AuctionHouseFrame.PortraitContainer.level = 400
  blizzardTabs[3]:SetHeight(32)
  fire('AUCTION_HOUSE_SHOW')
end
function showPanel()
  local T = Everloot.AuctionTab
  T.panel.width = 784
  T.tab.scripts.OnClick()
  T.panel.results.height = 200
end

function lookup(text)
  local box = Everloot.AuctionTab.panel.lookup
  box:SetText(text)
  box.scripts.OnEnterPressed(box)
end

local function pair(line)
  return type(line.left) == 'string' and line.left ~= '' and type(line.right) == 'string' and line.right ~= ''
end

-- The rows on screen now: { pair = true, label, value } or { text }, each with its colour. Rows a longer earlier
-- result needed stay hidden.
function shown()
  local p = Everloot.AuctionTab.panel
  local out = {}
  for i = 1, p.used do
    local row = p.rows[i]
    assert(row.label.shown == row.value.shown and row.note.shown ~= row.value.shown, 'a row is a label and value or one line of text')
    if row.value.shown then
      out[i] = { pair = true, label = row.label.text, value = row.value.text, color = row.label.color, valueColor = row.value.color }
    else
      out[i] = { text = row.note.text, color = row.note.color }
    end
  end
  for i = p.used + 1, #p.rows do
    local row = p.rows[i]
    assert(not row.label.shown and not row.value.shown and not row.note.shown, 'a row from an earlier, longer result is hidden')
  end
  return out
end

-- Everything the rows say, as one string, for scope and warning words wherever a line keeps them.
function shownText()
  local parts = {}
  for _, row in ipairs(shown()) do parts[#parts + 1] = row.pair and (row.label .. ' ' .. row.value) or row.text end
  return table.concat(parts, '\\n')
end

-- The rows say exactly what the price lines say, in order, in each line's colour; `skip` rows come first.
function sameAsLines(lines, skip)
  skip = skip or 0
  local rows = shown()
  assert(#rows == #lines + skip, 'one row per price line: ' .. #rows .. ' rows for ' .. #lines .. ' lines')
  for i, line in ipairs(lines) do
    local row = rows[i + skip]
    if pair(line) then
      assert(row.pair and row.label == line.left and row.value == line.right, 'a label and its value: ' .. tostring(line.text))
      assert(row.valueColor[1] == 1 and row.valueColor[2] == 1 and row.valueColor[3] == 1, 'amounts in white, as the tooltip writes them')
    else
      assert(not row.pair and row.text == line.text, 'a line without both parts shows its text: ' .. tostring(line.text))
    end
    assert(row.color[1] == line.r and row.color[2] == line.g and row.color[3] == line.b, 'each row keeps its line colour')
  end
end

-- Nothing in the results overlaps: the item or message, then each row below the one before; a label and its value
-- share a row and never touch; all of it inside the results column and the scrolling content.
function checkLayout()
  local p = Everloot.AuctionTab.panel
  local content, column = p.results.child, p.results.width
  assert(column and column > 0 and content.width == column, 'the content is as wide as the results column')
  local bottom = 0
  local function below(fs)
    local at = fs.points.TOPLEFT
    assert(at[1] == content, 'rows live in the scrolling content')
    local top = -at[4]
    assert(top >= bottom, 'rows never overlap: ' .. tostring(fs.text))
    assert(at[3] >= 0 and at[3] + fs.width <= column, 'text stays inside the results column: ' .. tostring(fs.text))
    return top
  end
  local head = p.message.shown and p.message or p.item
  assert(head.shown and not (p.message.shown and p.item.shown), 'an item heading or a message, not both')
  local top = below(head)
  bottom = top + head:GetStringHeight()
  if p.unit.shown then
    local right = p.unit.points.TOPRIGHT
    assert(p.item.shown and right[1] == content and -right[4] == top, 'per unit shares the heading row')
    assert(p.item.points.TOPLEFT[3] + p.item.width < right[3] - p.unit.width, 'the heading never runs into per unit')
    bottom = math.max(bottom, top + p.unit:GetStringHeight())
  end
  for i = 1, p.used do
    local row = p.rows[i]
    if row.value.shown then
      local top = below(row.label)
      local right = row.value.points.TOPRIGHT
      assert(right[1] == content and -right[4] == top, 'a label and its value share one row')
      assert(row.label.points.TOPLEFT[3] + row.label.width < right[3] - row.value.width, 'a label never runs into its value')
      assert(right[3] <= column and row.value.justifyH == 'RIGHT', 'values line up on the right edge of the column')
      bottom = top + math.max(row.label:GetStringHeight(), row.value:GetStringHeight())
    else
      bottom = below(row.note) + row.note:GetStringHeight()
    end
  end
  assert(content.height >= bottom, 'the last row is inside the scrolling content')
end

function checkScroll()
  local p = Everloot.AuctionTab.panel
  local scroll, content = p.results, p.results.child
  scroll.scripts.OnMouseWheel(scroll, -1000)
  assert(scroll.offset == math.max(0, content.height - scroll.height), 'scrolling down reaches the last row')
  scroll.scripts.OnMouseWheel(scroll, 1000)
  assert(scroll.offset == 0, 'scrolling back reaches the first row')
end

-- Price lines as the tooltip may give them: aligned pairs, plain lines, a long warning, a long localised label,
-- native coin textures and a line with a label but no value.
LONG = 'Precio de mercado de la comunidad en todas las casas de subastas del reino, por unidad, para esta casa de subastas y todos los objetos de esta categoria'
STALE = '  STALE: newest public day 2026-10-01 is 19 days old; the Everloot Desktop App refreshes it, then /reload. Check current prices before choosing a buyout.'
STUB = {
  { text = 'Everloot market 2s 5c · per unit · Alliance house', left = 'Everloot market · per unit · Alliance house',
    right = '2|TInterface\\\\MoneyFrame\\\\UI-SilverIcon:0:0:2:0|t 5|TInterface\\\\MoneyFrame\\\\UI-CopperIcon:0:0:2:0|t', r = 0.9, g = 0.8, b = 0.5 },
  { text = '  min 2s 0c', left = '  min', right = '2s 0c', r = 0.9, g = 0.8, b = 0.5 },
  { text = '  40 up · 3 reporters · 2026-10-20', r = 0.6, g = 0.6, b = 0.6 },
  { text = STALE, r = 1, g = 0.4, b = 0.4 },
  { text = LONG .. ' 12g 34s 56c', left = LONG, right = '12g 34s 56c', r = 0.9, g = 0.8, b = 0.5 },
  { text = 'Your scan: min 1s 0c', left = 'Your scan: min', right = '1s 0c', r = 0.6, g = 0.8, b = 1 },
  { text = 'A label without a value', left = 'A label without a value', r = 1, g = 1, b = 1 },
}
"""

root = Path(__file__).parents[1]
BASE = ["core.lua", "modules/auctions.lua", "modules/prices.lua", "modules/auctiontab.lua"]
STYLED = BASE + ["modules/window.lua"]  # the TOC loads the window's file after the tab's


def fresh(files, api: str = ""):
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(api)
    for file in files:
        lua.execute((root / file).read_text(encoding="utf-8"))
    return lua


sample = fresh(BASE)
sample.execute("""
local A = C_AuctionHouse
local key = { itemID = 2589, itemLevel = 0, itemSuffix = 0, battlePetSpeciesID = 0 }
A.IsThrottledMessageSystemReady = function() return true end
A.SendBrowseQuery = function() end
A.GetBrowseResults = function() return { { itemKey = key } } end
A.HasFullBrowseResults = function() return true end
A.RequestMoreBrowseResults = function() end
A.SendSearchQuery = function() end
A.GetItemKeyInfo = function() return { isCommodity = false } end
A.GetNumItemSearchResults = function() return 1 end
A.GetItemSearchResultInfo = function() return { itemKey = key, quantity = 2, auctionID = 1, buyoutAmount = 200 } end
A.HasFullItemSearchResults = function() return true end
A.RequestMoreItemSearchResults = function() end
A.GetNumCommoditySearchResults = function() return 0 end
A.GetCommoditySearchResultInfo = function() end
A.HasFullCommoditySearchResults = function() return true end
A.RequestMoreCommoditySearchResults = function() end
openHouse()
showPanel()
local T = Everloot.AuctionTab
local p = T.panel
p.scanButton.scripts.OnClick()
table.remove(timers, 1).f() -- Full scan times out.
table.remove(timers, 1).f() -- Start the fallback browse.
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
table.remove(timers, 1).f() -- Start the item search.
fire('ITEM_SEARCH_RESULTS_UPDATED', key)
drain()
T.Refresh()
assert(#EverlootDB.records.auction_scan == 1 and Everloot:OwnScan('Forever') == nil)
assert(p.shareButton.enabled, 'a new shared partial sample can be saved even without a full scan')
assert(p.status.text:find('Captured a partial sample', 1, true), p.status.text)
assert(p.footer.text:find('ready to save', 1, true), p.footer.text)
-- After a timeout the tab and the chat line both say how many items got new prices and that the rest did not.
assert(p.footer.text:find('New prices for 1 item; all other prices were not refreshed and keep their earlier age.', 1, true), p.footer.text)
assert(p.footer.text:find('No full scan on this realm yet.', 1, true), p.footer.text)
assert(said('stored 1 search rows') and said('New prices for 1 item; all other prices were not refreshed'), table.concat(printed, ' | '))
p.shareButton.scripts.OnClick()
assert(reloads == 1, 'saving a partial sample reloads the UI')
""")


lua = fresh(STYLED)
lua.execute("""
openHouse()
showPanel()
local p, tab = Everloot.AuctionTab.panel, Everloot.AuctionTab.tab
assert(rawget(p, 'intro') == nil, 'scan instructions must not crowd the main page')
assert(p.searchButton and p.helpButton, 'lookup has a visible Search action and optional scan help')
assert(p.shareButton.text == 'Save scan' and not p.shareButton.enabled, 'saving is explicit and unavailable without an unsaved scan')
assert(p.status.text == 'No scan on this realm yet.', 'readiness is not repeated below Scan prices')
assert(tab.points.BOTTOMLEFT and tab.points.BOTTOMLEFT[2] == 'BOTTOMRIGHT' and tab:GetHeight() == blizzardTabs[3]:GetHeight(), 'tab shares the native tabs bottom edge and height')
assert(tab.selected, 'Everloot is styled as the active tab')
""")

# Blizzard re-anchors its own auction tabs 3 apart at load (PanelTemplates_AnchorTabs) and sizes them with 20 padding
# and a 70 minimum (AuctionHouseFrameTabMixin, build 70959). The Everloot tab does the same, so it sits beside
# Auctions instead of over it; the template's OnShow resizes with no padding, so it is sized again after.
lua = fresh(STYLED, """
resized = {}
PanelTemplates_TabResize = function(tab, padding, absolute, minWidth) resized[#resized + 1] = { tab = tab, padding = padding, absolute = absolute, minWidth = minWidth } end
""")
lua.execute("""
openHouse()
local tab = Everloot.AuctionTab.tab
local at = tab.points.BOTTOMLEFT
assert(at[1] == blizzardTabs[3] and at[2] == 'BOTTOMRIGHT' and at[3] == 3 and at[4] == 0, 'beside Auctions with the native gap of 3, not over it')
local last = resized[#resized]
assert(last.tab == tab and last.padding == 20 and last.absolute == nil and last.minWidth == 70, 'sized like the native tabs')
local n = #resized
assert(tab.hooked.OnShow, 'sized again when shown')
tab.hooked.OnShow(tab)
assert(#resized == n + 1 and resized[n + 1].padding == 20 and resized[n + 1].minWidth == 70, 'the native sizing after the template resizes it')
""")

# Standalone addon tabs can be added after Everloot and never appear in the native Tabs table.
lua = fresh(STYLED, """
local function bounds(frame, l, r, b, t)
  frame.GetLeft = function() return l end
  frame.GetRight = function() return r end
  frame.GetBottom = function() return b end
  frame.GetTop = function() return t end
  frame.GetObjectType = function() return 'Button' end
end
UIParent = { GetRight = function() return 1200 end, GetBottom = function() return 0 end }
local edge = 800
setupAuctionHouse = function(house)
  bounds(house, 100, 800, 300, 800)
  house.GetRight = function() return edge end
  for i, tab in ipairs(blizzardTabs) do bounds(tab, 120 + 93 * (i - 1), 210 + 93 * (i - 1), 268, 300) end
  house.addonTabs = {}
  house.GetChildren = function(self) return unpack(self.addonTabs) end
end
function addAddonTab(label, l, r)
  local tab = CreateFrame('Button', nil, AuctionHouseFrame)
  tab:SetText(label)
  bounds(tab, l, r, 268, 300)
  table.insert(AuctionHouseFrame.addonTabs, tab)
  return tab
end
function narrowHouse() edge = 665 end
""")
lua.execute("""
openHouse()
local T = Everloot.AuctionTab
local first = addAddonTab('Disenchantry', 399, 499)
local second = addAddonTab('Waylaid', 502, 592)
second.GetBottom = function() return 259 end -- A taller custom template still occupies the row.
assert(T.tab.scripts.OnUpdate, 'recheck the space when tabs arrive after attachment')
T.tab.scripts.OnUpdate(T.tab, .5)
local spot = T.tab.points.BOTTOMLEFT
assert(spot[1] == AuctionHouseFrame and spot[3] == 495, 'the next clear slot follows both addon tabs')
assert(#AuctionHouseFrame.Tabs == 3 and rawget(first, 'points') == nil, 'do not change the native registry or third-party anchors')
showPanel()
first.hooked.OnClick(first)
assert(not T.panel.shown, 'clicking an unregistered addon tab dismisses the Everloot page')
assert(Everloot:Status():find('auctionhouse: ready; tab: in the row', 1, true), Everloot:Status())
narrowHouse()
T.tab.scripts.OnUpdate(T.tab, .5)
assert(T.tab.points.BOTTOMLEFT and T.tab.points.BOTTOMLEFT[3] == 495,
  'a row past the house edge keeps the tab in the row while the screen has room, as other addons tabs do')
UIParent.GetRight = function() return 640 end
T.tab.scripts.OnUpdate(T.tab, .5)
local overflow = T.tab.points.TOPLEFT
assert(overflow[1] == AuctionHouseFrame and overflow[4] < -32, 'past the screen edge the tab uses clear space below the other tabs')
assert(Everloot:Status():find('tab: second row below the window', 1, true), Everloot:Status())
UIParent.GetRight = function() return 1200 end
second:Hide()
T.tab.scripts.OnUpdate(T.tab, .5)
assert(T.tab.points.BOTTOMLEFT[3] == 402, 'a slot becomes available again when another tab hides')
local registered = addAddonTab('Also registered', 502, 580)
table.insert(AuctionHouseFrame.Tabs, registered)
T.tab.scripts.OnUpdate(T.tab, .5)
assert(T.tab.points.BOTTOMLEFT[3] == 483 and #AuctionHouseFrame.Tabs == 4, 'a newly registered tab also gets its space, in the row while the screen has room')
assert(#first.hooks == 1 and #registered.hooks == 1, 'repeat layouts do not install duplicate click hooks')
""")

lua = fresh(STYLED, """
rejected.PanelTabButtonTemplate = false
local function bounds(frame, l, r, b, t)
  frame.GetLeft = function() return l end
  frame.GetRight = function() return r end
  frame.GetBottom = function() return b end
  frame.GetTop = function() return t end
  frame.GetObjectType = function() return 'Button' end
end
UIParent = { GetRight = function() return 1200 end, GetBottom = function() return 0 end }
setupAuctionHouse = function(house)
  bounds(house, 100, 800, 300, 800)
  for i, tab in ipairs(blizzardTabs) do bounds(tab, 120 + 93 * (i - 1), 210 + 93 * (i - 1), 268, 300) end
  house.GetChildren = function() end
  house.CloseButton = CreateFrame('Button', nil, house)
  house.CloseButton:SetFrameLevel(510)
  table.insert(blizzardTabs, { bookkeeping = true })
end
function waylaidTab()
  local tab = CreateFrame('Button', 'WaylaidHelperAHTab', AuctionHouseFrame, 'PanelTabButtonTemplate')
  tab:SetText('Waylaid')
  bounds(tab, 399, 489, 268, 300)
  return tab
end
""")
lua.execute("""
openHouse()
local T = Everloot.AuctionTab
assert(T.tab and T.panel and not T.failed, 'a plain table in the house Tabs array does not break the attach: ' .. tostring(T.failureReason))
assert(T.tab.points.BOTTOMLEFT[1] == AuctionHouseFrame and T.tab.points.BOTTOMLEFT[3] == 299,
  'the tab sits after the last tab-shaped entry, the plain table skipped: ' .. tostring(T.tab.points.BOTTOMLEFT[3]))
local waylaid = waylaidTab()
assert(#AuctionHouseFrame.Tabs == 5 and AuctionHouseFrame.Tabs[5] == waylaid, 'Waylaid registers itself after the plain entry')
T.tab.scripts.OnUpdate(T.tab, .5)
assert(T.tab.points.BOTTOMLEFT[1] == AuctionHouseFrame and T.tab.points.BOTTOMLEFT[3] == 392,
  'Everloot moves past the Waylaid tab that took its spot: ' .. tostring(T.tab.points.BOTTOMLEFT[3]))
assert(Everloot:Status():find('auctionhouse: ready; tab: in the row', 1, true), Everloot:Status())
-- The header button: beside the close button, one level above it, toggling the same page as the tab.
local header
for _, f in ipairs(frames) do if rawget(f, 'name') == 'EverlootAuctionHeaderButton' then header = f end end
assert(header and header.parent == AuctionHouseFrame and header.text == 'Everloot', 'an Everloot button in the house header')
assert(header.points.RIGHT[1] == AuctionHouseFrame.CloseButton and header.points.RIGHT[2] == 'LEFT' and header.level == 511,
  'beside the close button, one level above it: ' .. tostring(header.level))
header.scripts.OnClick(header)
assert(T.panel.shown, 'the header button opens the Everloot page')
header.scripts.OnClick(header)
assert(not T.panel.shown, 'and closes it')
""")

lua = fresh(STYLED, """
PanelTemplates_SelectTab = function() error('tab textures unavailable') end
PanelTemplates_DeselectTab = function() error('tab textures unavailable') end
""")
lua.execute("""
openHouse()
showPanel()
assert(Everloot.AuctionTab.panel.shown, 'unsupported tab styling does not break the page')
Everloot.AuctionTab.Hide()
assert(not Everloot.AuctionTab.panel.shown, 'unsupported tab styling does not trap the player in Everloot')
""")

lua = fresh(STYLED)
lua.execute("""
-- A new install: scans on, and the first visit says once what they read.
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
assert(EverlootDB.toggles.auctions == true, 'a new install starts with auction scans on')
blizzardTabs = { CreateFrame('Button', 'Buy'), CreateFrame('Button', 'Sell'), CreateFrame('Button', 'Auctions') }
AuctionHouseFrame = CreateFrame('Frame', 'AuctionHouseFrame')
AuctionHouseFrame.Tabs = blizzardTabs
AuctionHouseFrame.NineSlice = CreateFrame('Frame'); AuctionHouseFrame.NineSlice.level = 2
AuctionHouseFrame.PortraitContainer = CreateFrame('Frame'); AuctionHouseFrame.PortraitContainer.level = 400
printed = {}
Everloot.auctionHintFrame.onEvent(nil, 'AUCTION_HOUSE_SHOW')
assert(said('Everloot tab') and said('never sellers') and said('/everloot auctions off'), table.concat(printed, ' | '))
fire('AUCTION_HOUSE_SHOW')

-- The tab: after Blizzard's tabs, a fallback template when theirs is missing, no fallback button.
local T = Everloot.AuctionTab
assert(T.tab and T.tab.text == 'Everloot' and T.tab.parent == AuctionHouseFrame, 'the Everloot tab is on the house')
assert(T.tab.template == 'CharacterFrameTabButtonTemplate', 'a missing tab template falls back to the next one')
assert(Everloot.scanButton == nil, 'with the tab there is no separate scan button')
for _, tab in ipairs(blizzardTabs) do assert(tab.hooked.OnClick, 'each Blizzard tab hides the panel') end
assert(T.panel and not T.panel.shown, 'the panel starts hidden')
assert(replicateCalls == 0, 'opening the house never scans')
-- The house's Auctions page keeps its selected top tab at level 300 and the Sell page its controls at 350; its
-- dialogs start at 1000. The panel sits between, so no page control shows through it and a dialog still covers it.
assert(T.panel.level > 350 and T.panel.level < 1000, 'the panel sits above the house pages and under its dialogs: ' .. tostring(T.panel.level))

-- Native fonts and a gold heading, even when the main Everloot window is available.
local p = T.panel
assert(p.helpButton.scripts.OnEnter and p.helpButton.scripts.OnLeave, 'scan instructions are available on hover')
assert(p.title.text == 'Everloot' and p.title.template == 'GameFontNormalLarge', 'native gold heading')
-- The house's portrait hangs 57 into the panel's top left corner: the heading starts past it, and the border and the
-- portrait sit above the panel while it shows (the ring whole, the portrait's lower half there), back after.
assert(p.title.points.TOPLEFT[1] == p and p.title.points.TOPLEFT[3] >= 50, 'the heading starts right of the portrait: ' .. tostring(p.title.points.TOPLEFT[3]))
assert(p.scanButton.points.TOPLEFT[4] <= -46, 'the scan row sits below the portrait')
showPanel()
assert(T.house.PortraitContainer.level == p.level + 1 and T.house.NineSlice.level == p.level + 1, 'the portrait and the border are lifted above the shown panel')
T.Hide()
assert(T.house.PortraitContainer.level == 400 and T.house.NineSlice.level == 2, 'hidden, the panel gives the house its levels back')
assert(rawget(p, 'crest') == nil and rawget(p.status, 'font') == nil, 'native fonts rather than the main window style')
assert(Everloot.Window.frame == nil, 'opening the auction house does not build the main window')
assert(Everloot.scanPrompt == nil, 'no floating reminder alongside the tab')

-- The panel: status, a scan on click, and the saved state.
showPanel()
assert(T.panel.shown, 'the tab shows the panel')
assert(p.scanButton.text == 'Scan prices' and p.scanButton.enabled, 'one available scan action')
assert(T.panel.status.text == 'No scan on this realm yet.', T.panel.status.text)
assert(p.message.shown and p.message.text == "Type an item's name or id, or shift-click an item here." and p.used == 0, 'the lookup starts with how to use it')
assert(not p.progress.shown and p.status.shown, 'between scans the status line is there and the bar is not')
T.panel.scanButton.scripts.OnClick()
assert(replicateCalls == 1, 'Scan prices starts one scan')
assert(p.scanButton.text == 'Scanning...' and not p.scanButton.enabled, 'busy scan action disabled')
assert(not string.find(T.panel.status.text, 'Scanning', 1, true), 'scan state belongs on its button only')
-- The bar across the top, beside the title: the wait says its seconds and the most the scan allows, filling toward
-- them; the last-scan line stays where it was.
now = now + 3
T.Refresh()
assert(p.progress.shown and p.status.shown, 'the running scan shows its bar at the top and keeps the status line')
assert(p.progress.text.text == "Waiting for the house's listings: 3 s, up to 90 s", p.progress.text.text)
assert(math.abs(p.progress.value - 3 / 90) < 0.001 and p.progress.low == 0 and p.progress.high == 1, 'the wait fills toward the seconds allowed: ' .. tostring(p.progress.value))
assert(p.progress.kind == 'StatusBar' and p.progress.text.template == 'GameFontHighlightSmall', 'a native status bar with the game font')
assert(p.progress.points.TOPLEFT[1] == p.helpButton and p.progress.points.BOTTOMLEFT[1] == p.helpButton, 'the bar starts beside the help button, as tall as it')
assert(p.progress.width >= 300 and p.progress.width <= 784 - 16 - 22 - 8 - 16 - 16, 'the bar ends before the panel edge: ' .. tostring(p.progress.width))
if type(rawget(p, 'shop')) == 'table' then T.SetMode('shop'); assert(p.progress.shown, 'the bar stays at the top on the shopping page'); T.SetMode('lookup') end
fire('REPLICATE_ITEM_LIST_UPDATE')
drain()
now = now + 122
T.Refresh()
assert(not p.progress.shown and p.status.shown, 'the scan reported: the bar is gone and the status line stays')
assert(p.scanButton.text == 'Scan prices' and p.scanButton.enabled, 'the scan button is ready once the previous scan finishes')
local status = T.panel.status.text
assert(string.find(status, 'Last scan on this realm: 2 items, 2 min ago.', 1, true), status)
assert(string.find(p.footer.text, 'Not saved yet', 1, true), 'a scan from this session is not in the saved file yet')
assert(p.shareButton.enabled and p.shareButton.text == 'Save scan', 'an unsaved scan can be saved explicitly')

-- Lookup by id: the tooltip's own lines, one row each, under the item and the realm they are for.
lookup('2589')
local lines = Everloot.PriceLines('Forever', 2589)
assert(#lines >= 1, 'the player scanned this item')
sameAsLines(lines)
assert(p.item.shown and p.item.text:find(LINEN, 1, true) and p.item.text:find('Forever', 1, true), 'the result names the item and the realm: ' .. p.item.text)
assert(p.unit.shown and p.unit.text == 'per unit', 'every amount is per unit, said once beside the heading as in the tooltip')
assert(p.item.template == 'GameFontNormal' and rawget(p.item, 'font') == nil,
  "the client's own item and realm names keep the game's font object, which draws every alphabet it shows")
assert(shownText():find('Your scan', 1, true), 'the player\\'s own scan is shown: ' .. shownText())
checkLayout()
local plain = {}
for i, line in ipairs(lines) do plain[i] = line.text end
assert(T.Lookup('2589') == table.concat(plain, '\\n'), 'T.Lookup still gives the plain lines: ' .. T.Lookup('2589'))
-- A loaded item's name works; an item nobody priced, or nothing typed, says so.
lookup('Linen Cloth')
sameAsLines(lines)
lookup('99999')
assert(p.message.shown and p.message.text:find('No Everloot price file in the game yet:', 1, true) and p.used == 0 and not p.item.shown, p.message.text)
assert(not p.unit.shown, 'no amounts, no unit')
assert(T.Lookup('99999'):find('No Everloot price file in the game yet:', 1, true))
lookup('')
assert(p.message.text == "Type an item's name or id, or shift-click an item here.", p.message.text)
-- A name the client has not loaded is found among the names the scan's rows gave; part of a name lists the
-- matches with the scan's own prices; a name nothing matches says so, not the hint.
assert(EverlootDB.scanNames.Forever[765] == 'Silverleaf', 'the scan kept the names its rows carried')
lookup('silverleaf')
assert(shownText():find('Your scan', 1, true) and p.item.text:find('Item 765', 1, true), 'a scanned item found by its name alone: ' .. tostring(p.item.text))
lookup('l')
assert(p.item.shown and p.item.text:find('Items named like "l"', 1, true) and p.item.text:find('Forever', 1, true), p.item.text)
assert(shownText():find('2 items in your scans match "l". Type one full name:', 1, true), shownText())
assert(shownText():find('Linen Cloth  ·  min 1s 0c  ·  20 listed', 1, true) and shownText():find('Silverleaf  ·  min 1s 0c  ·  5 listed', 1, true), shownText())
assert(not p.unit.shown, 'a list of matches has no per-unit heading')
checkLayout()
lookup('Peacebloom')
assert(p.message.shown and p.message.text:find('No item named "Peacebloom" in your scans of this realm', 1, true) and p.used == 0, p.message.text)
assert(Everloot.ItemIdFrom('SILVERLEAF') == 765 and Everloot.ItemIdFrom('silver') == nil, 'the exact name alone resolves to an id')

-- A shift-clicked item goes into the box while it has focus.
local box = T.panel.lookup
box.focus = true
hooks.ChatEdit_InsertLink('|cffffffff|Hitem:765::|h[Silverleaf]|h|r')
assert(box.text == '|cffffffff|Hitem:765::|h[Silverleaf]|h|r', 'a shift-clicked item goes into the focused box')
box.focus = false

-- The companion's community prices: the same rows as the tooltip, with their scope and their age.
""")
lua.execute((root / "tests" / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("""
local T, p = Everloot.AuctionTab, Everloot.AuctionTab.panel
Everloot:ResetPrices()
lookup('2589')
sameAsLines((Everloot.PriceLines('Forever', 2589)))
-- A Horde character at a Horde auctioneer: the Horde house's price, named; never the Alliance price of the same realm.
assert(shownText():find('Horde house', 1, true) and not shownText():find('Alliance', 1, true), 'a community price names its house: ' .. shownText())
assert(shownText():find('Your scan', 1, true), 'the player\\'s own scan is still there: ' .. shownText())
checkLayout()
lookup('765')
sameAsLines((Everloot.PriceLines('Forever', 765)))
assert(shownText():find('unrecorded', 1, true) and shownText():find('STALE', 1, true), 'an unrecorded, stale price says both: ' .. shownText())
checkLayout()

-- Aligned rows from the shared lines: label left, value right, the fallback text, each line's colour, the window's fonts.
local real = Everloot.PriceLines
Everloot.PriceLines = function() return STUB, { status = 'ready' } end
p.lookup:SetText('2589')
p.searchButton.scripts.OnClick()
sameAsLines(STUB)
checkLayout()
for i = 1, p.used do
  local row = p.rows[i]
  if row.value.shown then assert(row.label.template == 'GameFontHighlight' and row.value.template == 'GameFontHighlight', 'native label and value fonts, nothing below 12 px') end
end
assert(p.rows[5].label:GetStringHeight() > 12 and p.rows[5].value:GetStringHeight() == 12, 'a long label wraps beside its value, which stays on one line')
assert(p.rows[4].note:GetStringHeight() > 12, 'a long warning wraps inside the column')

-- A narrow panel: the column narrows, labels wrap, values keep their edge, nothing collides.
p.hooked.OnSizeChanged(p, 280, 450)
assert(p.results.width <= 280 - 32, 'the results fit a narrow panel: ' .. p.results.width)
assert(p.scanButton.width <= p.results.width and p.status.width <= p.results.width, 'scan controls fit a narrow page')
assert(p.shareButton.points.BOTTOMRIGHT[1] == p, 'saving is a footer action')
sameAsLines(STUB)
checkLayout()
p.hooked.OnSizeChanged(p, 784, 450)
checkLayout()
assert(p.results.width == 784 - 32 - 26, 'the results span the page, the scroll bar at its right edge: ' .. p.results.width)

-- Long results scroll inside their area above the footer; a new lookup starts at the top.
local bottom = p.results.points.BOTTOMLEFT
assert(bottom[1] == p.footer and bottom[2] == 'TOPLEFT' and bottom[4] >= 4, 'the results end above the footer, however many lines it wraps to')
assert(p.footer.points.BOTTOMLEFT[1] == p and p.footer.width + p.shareButton.width <= p.width - 32, 'the footer leaves room for Save scan')
p.results.ScrollBar = CreateFrame('Slider')
function p.results.ScrollBar.SetShown(self, shown) self.shown = shown end
lookup('2589')
assert(p.results.ScrollBar.shown == false, 'no scroll bar when the result fits')
p.results.height = 60
lookup('2589')
assert(p.results.ScrollBar.shown == true, 'a scroll bar when the result is longer than its area')
assert(p.results.scrollBarHideable == true, "Blizzard's scroll frame hides its own bar with no range")
checkScroll()
p.results.scripts.OnMouseWheel(p.results, -1000)
assert(p.results.offset > 0)
lookup('2589')
assert(p.results.offset == 0, 'a new result starts at its top')
local many = {}
for i = 1, 40 do many[i] = { text = 'line ' .. i, left = 'Label ' .. i, right = i .. 'c', r = 1, g = 1, b = 1 } end
Everloot.PriceLines = function() return many, { status = 'ready' } end
lookup('2589')
assert(p.used == 40)
sameAsLines(many)
checkLayout()
checkScroll()
Everloot.PriceLines = function() return { many[1] }, { status = 'ready' } end
lookup('2589')
sameAsLines({ many[1] })
p.results.height = 200
-- Lines with no amount (an older reader's plain lines) show as text, and the heading claims no unit.
local plainLines = { { text = 'Everloot market 2s 5c · per unit · Alliance house', r = 0.9, g = 0.8, b = 0.5 } }
Everloot.PriceLines = function() return plainLines, { status = 'ready' } end
lookup('2589')
sameAsLines(plainLines)
assert(p.item.shown and not p.unit.shown, 'plain lines carry their own words')
checkLayout()

-- Missing prices are said, never shown as numbers: still checking, a failed checksum, a full file, none yet.
local function says(lines, entry, words)
  Everloot.PriceLines = function() return lines, entry end
  lookup('2589')
  return p.message.shown and p.used == 0 and not p.item.shown and p.message.text:find(words, 1, true) ~= nil
end
assert(says({}, { status = 'verifying' }, 'still being checked'), p.message.text)
assert(says({}, { status = 'bad' }, 'failed their checksum'), p.message.text)
assert(says({}, { status = 'bad', silent = true }, 'has no data for Forever yet:'), p.message.text)
local file = EverlootPricesDB
EverlootPricesDB = nil
assert(says({}, { status = 'bad', silent = true }, 'No Everloot price file in the game yet:'), p.message.text)
EverlootPricesDB = file
assert(says({}, { status = 'ready', full = true }, '2,000 items'), p.message.text)
assert(says({}, { status = 'ready' }, 'no public day (3 reporters) and no scan of your own'), p.message.text)
-- The player's own scan still shows behind a failed checksum, which is said first.
local own = { { text = 'Your scan: min 1s 0c', left = 'Your scan: min', right = '1s 0c', r = 0.6, g = 0.8, b = 1 } }
Everloot.PriceLines = function() return own, { status = 'bad' } end
lookup('2589')
local first = shown()[1]
assert(not first.pair and first.text:find('failed their checksum', 1, true), 'the failed checksum comes first: ' .. tostring(first.text))
sameAsLines(own, 1)
checkLayout()
assert(T.Lookup('2589'):find('failed their checksum', 1, true) and T.Lookup('2589'):find('Your scan: min 1s 0c', 1, true), T.Lookup('2589'))
Everloot.PriceLines = function() return own, { status = 'verifying' } end
lookup('2589')
assert(shown()[1].text:find('still being checked', 1, true), 'community prices still being checked are said beside an own scan')
sameAsLines(own, 1)
Everloot.PriceLines = real

-- A realm name or item link the client will not let the addon read is missing, never an error.
SECRET.Forever = true
lookup('2589')
assert(p.message.text:find('did not identify this auction market', 1, true), p.message.text)
assert(T.StatusLines()[1] == 'No scan on this realm yet.')
SECRET.Forever = nil
SECRET[LINEN] = true
lookup('2589')
assert(p.item.text:find('Item 2589', 1, true) and not p.item.text:find('Linen', 1, true), p.item.text)
SECRET[LINEN] = nil

-- Share now is a /reload; a Blizzard tab and closing the house hide the panel.
T.panel.shareButton.scripts.OnClick()
assert(reloads == 1, 'Share now reloads the UI so the file is written')
blizzardTabs[2].hooked.OnClick()
assert(not T.panel.shown, 'a Blizzard tab hides the panel')
T.tab.scripts.OnClick()
fire('AUCTION_HOUSE_CLOSED')
assert(not T.panel.shown, 'closing the house hides the panel')
local before = #frames
fire('AUCTION_HOUSE_SHOW')
assert(#frames == before, 'reopening the house builds nothing new')

-- A scan from before this load is in the saved file, so the Desktop App can send it.
EverlootDB.lastScans.Forever.at = 999000
Everloot.ownScanCache = nil
T.Refresh()
assert(string.find(T.panel.footer.text, 'Saved in your file', 1, true), T.panel.footer.text)
assert(not T.panel.shareButton.enabled, 'an already-saved scan does not offer another reload')
""")

# Reopening the house and module changes redraw the action without scanning automatically.
lua.execute("""
local T = Everloot.AuctionTab
local calls = replicateCalls
T.Refresh()
assert(T.panel.scanButton.text == 'Scan prices' and T.panel.scanButton.enabled, 'reopen shows a ready action')
assert(replicateCalls == calls, 'reopening never starts a scan')
T.panel.scanButton.scripts.OnClick()
local previousChunk = Everloot.SCAN_CHUNK
Everloot.SCAN_CHUNK = 1
fire('REPLICATE_ITEM_LIST_UPDATE')
fire('AUCTION_HOUSE_CLOSED')
fire('AUCTION_HOUSE_SHOW')
showPanel()
drain()
Everloot.SCAN_CHUNK = previousChunk
T.Refresh()
assert(T.panel.scanButton.text == 'Scan prices' and T.panel.scanButton.enabled, 'an interrupted scan can be retried after reopening')
assert(T.panel.status.text:find('Auction House closed', 1, true), 'the panel explains the failed attempt after reopening: ' .. T.panel.status.text)
EverlootDB.toggles.auctions = false
T.Refresh()
assert(not T.panel.scanButton.enabled, 'disabled recording cannot be started from the tab')
""")

# Scans off before the addon loads: the tab is still on the house for the price lookup, the shopping lists and the
# rest; only scanning is held back, and the panel says how to turn it on. Nothing starts a scan.
lua = fresh(STYLED)
lua.execute("""
EverlootDB = { toggles = { auctions = false } }
openHouse()
local T = Everloot.AuctionTab
assert(EverlootDB.toggles.auctions == false, 'loading keeps the switch off')
assert(T.tab and T.tab.text == 'Everloot' and T.tab.parent == AuctionHouseFrame, 'with scans off the Everloot tab is still on the house')
printed = {}
Everloot.auctionHintFrame.onEvent(nil, 'AUCTION_HOUSE_SHOW')
assert(said('Everloot tab') and said('/everloot auctions on'), 'the first visit names the tab and how to turn scans on: ' .. table.concat(printed, ' | '))
showPanel()
T.Refresh()
assert(not T.panel.scanButton.enabled and T.panel.scanButton.text == 'Scans off',
  'the Scan button is off and says so: ' .. tostring(T.panel.scanButton.text))
assert(T.panel.status.text:find('Auction scans are off', 1, true) and T.panel.status.text:find('/everloot auctions on', 1, true),
  'the status says how to turn scans on: ' .. tostring(T.panel.status.text))
local calls = replicateCalls
T.panel.scanButton.scripts.OnClick()
SlashCmdList.EVERLOOT('scan')
assert(replicateCalls == calls, 'no scan starts with scans off')
assert(said('auction scans are off'), table.concat(printed, ' | '))
local status = Everloot:Status()
assert(status:find('auctions: off by toggle', 1, true) and status:find('auctionhouse: ready', 1, true), status)
EverlootDB.toggles.auctions = true
T.Refresh()
assert(T.panel.scanButton.enabled and T.panel.scanButton.text == 'Scan prices', 'turning scans on readies the button without a reload')
""")

# Blizzard disables its selected tab. The overlay must still let a real click return directly to it,
# while restoring Blizzard's selection state when closed or a different native tab is selected.
lua = fresh(STYLED)
lua.execute("""
openHouse()
local T, house = Everloot.AuctionTab, AuctionHouseFrame
house.selectedTab = 1
for i, tab in ipairs(blizzardTabs) do
  tab.isDisabled = false
  tab:SetEnabled(i ~= house.selectedTab)
  tab.scripts.OnClick = function()
    house.selectedTab = i
    for n, native in ipairs(blizzardTabs) do native:SetEnabled(n ~= i and not native.isDisabled) end
  end
end
local function click(tab)
  if not tab:IsEnabled() then return end
  tab.scripts.OnClick()
  tab.hooked.OnClick()
end
T.Show()
assert(blizzardTabs[1]:IsEnabled() and house.selectedTab == 1, 'Buy can be clicked without changing native selection')
assert(not blizzardTabs[1].selected and T.tab.selected, 'only Everloot looks selected while its page is open')
click(blizzardTabs[1])
assert(not T.panel.shown and not blizzardTabs[1]:IsEnabled(), 'a real Buy click returns to native Buy')
T.Show()
click(blizzardTabs[2])
assert(not T.panel.shown and blizzardTabs[1]:IsEnabled() and not blizzardTabs[2]:IsEnabled(),
  'selecting Sell restores Buy and keeps Sell selected')
T.Show()
T.Hide()
assert(not blizzardTabs[2]:IsEnabled(), 'toggling Everloot closed restores the selected tab')
blizzardTabs[2].isDisabled = true
T.Show()
assert(not blizzardTabs[2]:IsEnabled(), 'an independently disabled native tab stays disabled')
T.Hide()
""")

# The supported native template registers itself in Tabs. Never anchor it to itself or leave it
# in Blizzard's tab system (which would treat it as a Buy/Sell/Auctions display mode).
lua = fresh(STYLED, "rejected.PanelTabButtonTemplate = false")
lua.execute("""
openHouse()
local T = Everloot.AuctionTab
assert(T.tab and T.panel and not T.failed, 'the native tab template must build')
assert(#AuctionHouseFrame.Tabs == 3, 'Everloot stays outside Blizzard display-mode tabs')
assert(T.tab.points.BOTTOMLEFT[1] == blizzardTabs[3] and T.tab.points.BOTTOMLEFT[1] ~= T.tab,
  'Everloot follows the last native tab, never itself')
assert(not T.tab.hooked.OnClick, 'the Everloot click must not also hide its own panel')
T.tab.scripts.OnClick()
assert(T.panel.shown, 'native template opens Everloot')
blizzardTabs[1].hooked.OnClick()
assert(not T.panel.shown, 'Buy still returns to the native interface')
""")

# A panel error must leave the native AH usable, with one fallback action and an inspectable cause.
lua = fresh(STYLED, """
local create = CreateFrame
CreateFrame = function(kind, name, parent, template)
  local frame = create(kind, name, parent, template)
  if name == 'EverlootAuctionPanel' and not brokenPanel then
    brokenPanel = frame
    local setScript = frame.SetScript
    frame.SetScript = function(self, script, fn)
      if script == 'OnUpdate' then error('panel update unavailable') end
      setScript(self, script, fn)
    end
  end
  return frame
end
""")
lua.execute("""
openHouse()
local T = Everloot.AuctionTab
assert(T.failed and T.failureReason:find('panel update unavailable', 1, true), 'the real failure is retained for diagnosis')
assert(not brokenPanel.shown, 'a partial panel never obscures the native AH')
assert(Everloot.scanButton and Everloot.scanPrompt == nil, 'one fallback action without a popup')
Everloot.scanButton.scripts.OnClick()
assert(replicateCalls == 1, 'fallback still scans on click')
local header
for _, f in ipairs(frames) do if rawget(f, 'name') == 'EverlootAuctionHeaderButton' then header = f end end
assert(header and header.shown, 'the header button is there even when the tab could not be built')
header.scripts.OnClick(header)
assert(T.notice and T.notice.shown and T.notice.text:find('panel update unavailable', 1, true)
  and T.notice.text:find('/everloot status', 1, true), 'the button says why and where to look: ' .. tostring(T.notice and T.notice.text))
assert(Everloot:Status():find('auctionhouse: tab failed: panel update unavailable; header button only', 1, true), Everloot:Status())
fire('AUCTION_HOUSE_CLOSED')
assert(not T.notice.shown, 'the notice goes with the house')
fire('AUCTION_HOUSE_SHOW')
assert(T.tab and T.panel and not T.failed, 'the next open tries the attach again: ' .. tostring(T.failureReason))
assert(not Everloot.scanButton.shown, 'and the fallback button retires')
assert(Everloot:Status():find('auctionhouse: ready', 1, true), Everloot:Status())
""")

# --- Without the window's file (an older install): the game's dialog look, the same rows ---
lua = fresh(BASE)
lua.execute("""
openHouse()
local T = Everloot.AuctionTab
assert(T.tab and T.panel and not T.failed, 'the tab builds without the window file')
local p = T.panel
assert(p.backdrop.bgFile == 'Interface\\\\Buttons\\\\WHITE8X8' and p.bg[4] == 1,
  'the active Everloot page must be opaque: native categories and results cannot bleed through')
assert(p.points.TOPLEFT[4] == -32,
  'the page covers the native search bar as well as the category/results area, below the house title')
assert(p.title.text == 'Everloot' and rawget(p, 'crest') == nil, "the game's own heading")
showPanel()
Everloot.PriceLines = function() return STUB, { status = 'ready' } end
lookup('2589')
sameAsLines(STUB)
checkLayout()
checkScroll()
""")

# --- A client without the scroll frame template: a plain scroll frame, still scrolled by the wheel ---
lua = fresh(STYLED, "rejected.UIPanelScrollFrameTemplate = true")
lua.execute("""
openHouse()
local T = Everloot.AuctionTab
assert(T.tab and not T.failed and T.panel.results.kind == 'ScrollFrame' and rawget(T.panel.results, 'template') == nil, 'a plain scroll frame')
showPanel()
Everloot.PriceLines = function() return STUB, { status = 'ready' } end
lookup('2589')
sameAsLines(STUB)
T.panel.results.height = 40
checkLayout()
checkScroll()
""")

# --- Task 6: the shopping page's recipe-plan source, on a client without the browse search ---
PLANNED = ["core.lua", "modules/auctions.lua", "modules/inventory.lua", "modules/crafting_plan.lua", "modules/prices.lua",
           "modules/shopping.lua", "modules/auctiontab.lua", "modules/window.lua", "modules/crafting.lua"]
lua = fresh(PLANNED, """
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000000A' end end
UnitClass = function() return 'Mage', 'MAGE' end
UnitLevel = function() return 30 end
UnitName = function() return 'Alpha' end
NUM_BAG_SLOTS = 4
C_Container = { GetContainerNumSlots = function(b) return b == 0 and 16 or 0 end, GetContainerItemInfo = function() end }
""")
lua.execute("""
openHouse()
showPanel()
local E, T, S, CP = Everloot, Everloot.AuctionTab, Everloot.Shopping, Everloot.CraftingPlan
T.SetMode('shop')
local shop = T.panel.shop
assert(shop.plannedButton.shown and shop.plannedButton.text == 'Planned reagents' and not shop.views[1].shown)
shop.plannedButton.scripts.OnClick()
assert(S.source == 'plan' and shop.empty.shown and shop.empty.text:find('Add to shopping list', 1, true), shop.empty.text)
assert(shop.views[1].shown and shop.views[1].text == 'Recipe reagents' and not shop.views[2].shown,
  'Leveling materials is hidden without the leveling view')
assert(not shop.itemBox.shown and not shop.wantBox.shown and not shop.maxBox.shown and not shop.newButton.shown and not shop.lines[1].shown)
shop.needButton.scripts.OnClick()
assert(S.message:find('No recipe plan', 1, true), S.message)
assert(CP.ReplaceKnown(E.CharacterKey(), 197, { { recipeId = 3001, learned = true, itemId = 2996, minimum = 1, maximum = 1,
  reagents = { { itemId = 2589, count = 2 } } } }, false))
assert(CP.Put(E.CharacterKey(), 197, 3001, 2).ok)
T.Refresh()
assert(shop.rows[1].shown and shop.rows[1].name.text == 'Linen Cloth' and shop.rows[1].want.text == '4', tostring(shop.rows[1].want.text))
shop.needButton.scripts.OnClick()
assert(S.message == 'This client has no auction house search.', S.message)
-- The page's controls stay inside it and do not overlap.
local right = shop.backButton.points.TOPLEFT[3] + shop.backButton:GetWidth()
assert(right <= 752, 'the buttons fit the page: ' .. right)
assert(shop.needButton.points.TOPLEFT[3] >= shop.routeButton.points.TOPLEFT[3] + shop.routeButton:GetWidth(), 'Buying plan then Search next needed')
shop.backButton.scripts.OnClick()
assert(S.source == 'manual' and shop.itemBox.shown and shop.newButton.shown and shop.searchButton.shown and not shop.needButton.shown)
""")

workspace = fresh(BASE + ["modules/drops.lua", "modules/shopping.lua", "modules/auctionmarket.lua", "modules/sales_history.lua", "modules/ledger.lua",
    "modules/disenchant_data.lua", "modules/disenchant.lua", "modules/sellcheck.lua", "modules/deallists.lua"], """
UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000000A' end end
UnitClass = function() return 'Mage', 'MAGE' end
UnitLevel = function() return 30 end
function setupAuctionHouse(house)
  house.ItemBuyFrame = CreateFrame('Frame', nil, house)
  house.ItemBuyFrame.BackButton = CreateFrame('Button', nil, house.ItemBuyFrame)
  house.CommoditiesBuyFrame = CreateFrame('Frame', nil, house)
  local display = CreateFrame('Frame', nil, house.CommoditiesBuyFrame)
  house.CommoditiesBuyFrame.BuyDisplay = display
  display.BuyButton = CreateFrame('Button', nil, display)
end
""")
workspace.execute("""
openHouse()
showPanel()
local E, T, S = Everloot, Everloot.AuctionTab, Everloot.Shopping
local p = T.panel
assert(not T.failed and #p.workspace == 5 and p.workspace[4].view == 'deals', 'the workspace opens inside the Auction House')
assert(p.workspaceView == 'market', 'the Auction House tools open on Market')
p.workspace[3].scripts.OnClick()
assert(p.rows[1].action.text == 'Add a price target', 'an empty Sniper has an obvious next action')
p.rows[1].action.scripts.OnClick()
assert(p.mode == 'shop' and p.shop.addButton.text == 'Save target' and p.shop.inputLabels[3].text == 'Most to pay each',
  'the target flow opens a labelled shopping form')
p.shop.itemBox:SetText('Linen Cloth')
p.shop.addButton.scripts.OnClick()
assert(p.mode == 'shop' and p.shop.message.text:find('most you would pay', 1, true), 'a blank max gets an explanation at the form')
p.shop.maxBox:SetText('40c')
p.shop.addButton.scripts.OnClick()
assert(p.mode == 'lookup' and p.workspaceView == 'sniper' and S.Active().items[1].max == 40,
  'saving a target returns to Sniper ready to check it')
local function checksum(s)
  local a, b = 1, 0
  for i = 1, #s do a = (a + s:byte(i)) % 65521; b = (b + a) % 65521 end
  return b * 65536 + a
end
local row = '2589,40,30,20,400,2026-10-20,3;765,20,10,40,40,2026-10-20,3'
EverlootPricesDB = { realms = { ['forever|horde'] = { data = row, sum = checksum(row), dataAsOf = '2026-10-20T11:00:00Z' } } }
C_Item.GetItemInfoInstant = function(id)
  return id, 'Trade Goods', id == 2589 and 'Cloth' or 'Herbs'
end
E:ResetPrices()
p.workspace[1].scripts.OnClick()
drain(); T.Refresh()
assert(p.tileCount == 2 and p.marketTiles[1].caption.text == 'Cloth' and p.marketTiles[1].changeText.text == '+100.0%',
  'the Market overview opens with categories and their price movement')
assert(p.marketGuide.shown and p.marketGuide.text:find('median', 1, true), 'the comparison is explained above the map')
assert(p.workspace[1].fill.colorTexture[1] > p.workspace[2].fill.colorTexture[1], 'the active Market section is visually distinct')
assert(p.marketTiles[1]:GetWidth() > p.marketTiles[2]:GetWidth(), 'more units listed get a wider tile')
assert(p.marketTiles[1]:GetHeight() == p.marketTiles[2]:GetHeight(), 'category tiles fill the board on a shared edge')
EverlootPricesDB.realms['forever|horde'].daily = '2589,500'
EverlootPricesDB.realms['forever|horde'].dailySum = checksum('2589,500')
E:ResetPrices()
p.workspace[1].scripts.OnClick()
drain(); T.Refresh()
assert(p.marketTiles[1].changeText.text == '+5.0%' and p.marketTiles[2].changeText.text == '--',
  'verified daily changes replace the historical comparison, and missing data looks distinct from a flat price')
p.marketToggle.scripts.OnClick()
assert(p.tileCount == 0 and p.item.text:find('Horde', 1, true), 'market table opens for this house')
assert(p.rows[1].note.shown and p.rows[1].note.text:find('Click an item for its history', 1, true),
  'the table says what it lists and what a click does: ' .. tostring(p.rows[1].note.text))
assert(p.rows[3].action.text == 'Linen Cloth' and p.rows[3].action.detail.text:find('400', 1, true), 'listed quantity orders the table')
assert(p.rows[4].action.detail.text:find('unavailable', 1, true), 'missing changes are labelled')
p.rows[2].action.scripts.OnClick()
assert(p.rows[3].action.text ~= 'Linen Cloth', 'sorting by lowest ask changes the order')
p.lookup:SetText('2589')
p.lookup.scripts.OnEnterPressed(p.lookup)
assert(p.used == 3 and p.rows[3].action.text == 'Linen Cloth', 'searching the table by item ID filters its rows')
p.lookup:SetText('Linen')
p.searchButton.scripts.OnClick()
assert(p.used == 3 and p.rows[3].action.text == 'Linen Cloth', 'search matches part of the item name')
p.lookup:SetText('no such item')
p.searchButton.scripts.OnClick()
assert(p.rows[3].note.text:find('No matching items for "no such item"', 1, true), 'empty search results name the search: ' .. tostring(p.rows[3].note.text))
p.lookup:SetText('2589')
p.searchButton.scripts.OnClick()
p.rows[3].action.scripts.OnClick()
assert(p.workspaceView == 'details', 'a table row opens existing item history and depth')
p.workspace[1].scripts.OnClick()
p.marketToggle.scripts.OnClick()
assert(p.tileCount == 2, 'switching back restores the category heatmap')
p.marketTiles[1].scripts.OnClick()
assert(p.tileCount == 1 and p.marketTiles[1].caption.text == 'Linen Cloth' and p.marketBack.shown,
  'a category filters the map to its own items')
p.marketBack.scripts.OnClick()
assert(p.tileCount == 2 and not p.marketBack.shown, 'All categories returns to the overview')
p.marketTiles[1].scripts.OnClick()
EverlootDB.records.auction_snapshot = {
  { scanId = 'complete', part = 1, parts = 1, realm = 'Forever', house = 'Horde', capturedAt = '2026-10-20T10:00:00Z', items = {{ 2589, 1, 5, 30, 35 }} },
  { scanId = 'other house', part = 1, parts = 1, realm = 'Forever', house = 'Alliance', capturedAt = '2026-10-20T10:00:00Z', items = {{ 2589, 1, 5, 4, 5 }} },
  { scanId = 'incomplete', part = 1, parts = 2, realm = 'Forever', house = 'Horde', capturedAt = '2026-10-20T11:00:00Z', items = {{ 2589, 1, 5, 15, 16 }} },
}
p.marketTiles[1].scripts.OnClick()
assert(p.workspaceView == 'details' and p.item.text:find('Linen Cloth', 1, true), 'clicking a tile opens the same item detail')
local bars = 0
for _, r in ipairs(p.rows) do if rawget(r, 'bar') and r.bar.shown then bars = bars + 1 end end
assert(bars == 1, 'history includes only the complete scan from this auction house')
-- Two complete scans of this house two hours apart: the units that left are drawn as a likely-sales heat map, a
-- day header and one price band of seven cells, each cell a square with its own tooltip.
local scanDay = date('!%Y-%m-%d'):sub(1, 10)
local priorSnapshots = EverlootDB.records.auction_snapshot
EverlootDB.records.auction_snapshot = {
  { scanId = 'h1', part = 1, parts = 1, realm = 'Forever', house = 'Horde', capturedAt = scanDay .. 'T08:00:00Z', items = {{ 2589, 3, 50, 30, 35 }} },
  { scanId = 'h2', part = 1, parts = 1, realm = 'Forever', house = 'Horde', capturedAt = scanDay .. 'T10:00:00Z', items = {{ 2589, 2, 38, 32, 35 }} },
}
EverlootDB.likelySales = nil
T.ShowDetails(2589)
local cellRows, headerRow, bandRow = 0, nil, nil
for _, r in ipairs(p.rows) do
  if (rawget(r, 'cellCount') or 0) > 0 then cellRows = cellRows + 1; headerRow = headerRow or r; bandRow = r end
end
assert(cellRows == 2 and headerRow.cellCount == 7 and headerRow.cells[7].caption.text ~= '' and bandRow.cells[7].shown,
  'the likely-sales heat map: a day header and one price band of seven cells: ' .. cellRows)
local hadTooltip = GameTooltip
GameTooltip = { SetOwner = function() end, SetText = function(self, t) self.text = t end, Show = function(self) self.shown = true end, Hide = function(self) self.shown = false end }
bandRow.cells[7].scripts.OnEnter(bandRow.cells[7])
assert(GameTooltip.shown and (GameTooltip.text or ''):find('about 12 units', 1, true), 'a cell says what likely sold that day in that band: ' .. tostring(GameTooltip.text))
bandRow.cells[7].scripts.OnLeave(bandRow.cells[7])
assert(not GameTooltip.shown, 'and hides it on leave')
GameTooltip = hadTooltip
EverlootDB.likelySales = nil
EverlootDB.records.auction_snapshot = priorSnapshots
local series = '2589,2026-10-12,25,3;2589,2026-10-20,40,3'
EverlootPricesDB.realms['forever|horde'].history = series
EverlootPricesDB.realms['forever|horde'].historySum = checksum(series)
E:ResetPrices()
T.ShowDetails(2589)
drain(); T.Refresh()
assert(p.detailDays == 7 and p.rows[2].action.text:find('30-day', 1, true), 'public history starts with seven days')
p.rows[2].action.scripts.OnClick()
local extended = 0
for _, line in ipairs(E.AuctionMarket.Details(2589, p.detailDays).lines) do
  if line.left and line.left:find('3 reporters', 1, true) then extended = extended + 1 end
end
assert(p.detailDays == 30 and extended == 2, 'switching to 30 days includes older public points')

AuctionHouseFrameDisplayMode = { Buy = 1, Auctions = 3, ItemBuy = 4, CommoditiesBuy = 5 }
Enum = { AuctionHouseFilter = { ExactMatch = 7 } }
function AuctionHouseFrame:SetDisplayMode(mode) self.displayMode = mode end
function AuctionHouseFrame:GetDisplayMode() return self.displayMode end
function AuctionHouseFrame:SetSearchText(name) self.searchText = name; return true end
function AuctionHouseFrame:SendBrowseQuery() self.buyQueries = (rawget(self, 'buyQueries') or 0) + 1 end
function AuctionHouseFrame:GetCategoriesList() return { SetSelectedCategory = function() end } end
C_AuctionHouse.IsThrottledMessageSystemReady = function() return true end
T.Hide()
AuctionHouseFrame:SetDisplayMode(4)
local exact = { itemID = 765, itemLevel = 10, itemSuffix = -6, battlePetSpeciesID = 0 }
local different = { itemID = 765, itemLevel = 10, itemSuffix = -7, battlePetSpeciesID = 0 }
AuctionHouseFrame.ItemBuyFrame.itemKey = exact
local function summary(host)
  for _, frame in ipairs(frames) do
    if frame.parent == host and rawget(frame, 'caption') then
      frame.scripts.OnShow()
      return frame
    end
  end
  error('No inline Everloot summary on Blizzard Buy')
end
local itemCard = summary(AuctionHouseFrame.ItemBuyFrame)
assert(itemCard.caption.text == 'AH low (shared)' and itemCard.price.text == E.PriceCoinIcons(10) and not p.shown,
  'item Buy prioritizes a shared lowest listing even when there is no personal scan')
local function results(event, key) p.workspaceEvents.scripts.OnEvent(p.workspaceEvents, event, key) end
C_AuctionHouse.GetItemKeyInfo = function(key) return { isCommodity = key.itemID == 2589 } end
C_AuctionHouse.GetItemKeyFromItem = function(location) return location.key end
C_AuctionHouse.HasFullItemSearchResults = function(key) return key == exact end
C_AuctionHouse.GetNumItemSearchResults = function() return 2 end
C_AuctionHouse.GetItemSearchResultInfo = function(_, index) return ({
  { itemKey = exact, quantity = 2, buyoutAmount = 65, auctionID = 1, containsAccountItem = false, containsOwnerItem = false },
  { itemKey = exact, quantity = 1, buyoutAmount = 1, auctionID = 2, containsAccountItem = true, totalNumberOfOwners = 1 },
})[index] end
results('ITEM_SEARCH_RESULTS_UPDATED', different)
assert(not E.AuctionMarket.PostingDepth({ key = exact }), 'a different suffix cannot start an exact quote')
results('ITEM_SEARCH_RESULTS_UPDATED', exact)
local post = E.AuctionMarket.PostingDepth({ key = exact })
assert(post and #post.rows == 1 and post.minimum == 32.5, 'competitor unit price uses stack buyout and excludes own items')
assert(summary(AuctionHouseFrame.ItemBuyFrame).price.text == E.PriceCoinIcons(1),
  'the live Buy low also includes the player’s listing while competitor quotes exclude it')
AuctionHouseFrame.ItemBuyFrame.itemKey = different
assert(summary(AuctionHouseFrame.ItemBuyFrame).caption.text == 'AH low (shared)', 'a different variant does not inherit a live low')
AuctionHouseFrame.ItemBuyFrame.itemKey = exact
assert(not E.AuctionMarket.PostingDepth({ key = different }), 'an exact quote cannot price another suffix')
E.auctionHouseKind = 'Alliance'
assert(not E.AuctionMarket.PostingDepth({ key = exact }), 'an exact quote does not carry across houses')
E.auctionHouseKind = 'Horde'
T.tab.scripts.OnClick()
assert(p.detailItem == 2589, 'the tools tab does not automatically navigate to the native selection')
T.Hide()
AuctionHouseFrame:SetDisplayMode(5)
AuctionHouseFrame.CommoditiesBuyFrame.GetItemID = function() return 2589 end
local market = E.CurrentAuctionMarket()
EverlootDB.houseScans = { [market] = { Horde = { scanId = 'complete', at = time() } } }
local commodityCard = summary(AuctionHouseFrame.CommoditiesBuyFrame.BuyDisplay)
assert(commodityCard.caption.text == 'AH low (scan)' and commodityCard.scanCaption.text == 'Market estimate' and not p.shown,
  'commodity Buy leads with the lowest listing and keeps the estimate separate')
local linen = E.AuctionMarket.BuySummary(2589)
assert(commodityCard.price.text == linen.lowest and commodityCard.scanPrice.text == linen.estimate,
  'prices appear on their own without a clipped inline date')
assert(not summary(AuctionHouseFrame.ItemBuyFrame).caption.shown, 'a different native mode clears the old summary')
local function hover()
  local lines = {}
  local tip = {
    AddLine = function(_, left) lines[#lines + 1] = left end,
    AddDoubleLine = function(_, left) lines[#lines + 1] = left end,
  }
  itemTooltip(tip, { id = 2589 })
  return table.concat(lines, ' ')
end
EverlootDB.tooltip = 'full'
assert(hover():find('Market value', 1, true) and not hover():find('Historical', 1, true),
  'the usual Buy hover remains compact even with full tooltips selected')
assert(hover():find('AH low (scan)', 1, true), 'the compact hover says what the item was listed for')
IsShiftKeyDown = function() return true end
assert(hover():find('Historical', 1, true), 'shift-hover preserves the player’s full tooltip')
IsShiftKeyDown = nil
local linenKey = { itemID = 2589, itemLevel = 0, itemSuffix = 0, battlePetSpeciesID = 0 }
local depthFull = false
C_AuctionHouse.HasFullCommoditySearchResults = function(id) return id == 2589 and depthFull end
C_AuctionHouse.GetNumCommoditySearchResults = function() return 4 end
C_AuctionHouse.GetCommoditySearchResultInfo = function(_, index) return ({
  { itemID = 2589, quantity = 8, unitPrice = 40, containsAccountItem = false, containsOwnerItem = false },
  { itemID = 2589, quantity = 200, unitPrice = 41, containsAccountItem = false, containsOwnerItem = false },
  { itemID = 2589, quantity = 5, unitPrice = 30, containsAccountItem = false, containsOwnerItem = false },
  { itemID = 2589, quantity = 50, unitPrice = 10, containsAccountItem = true, containsOwnerItem = true, totalNumberOfOwners = 1 },
})[index] end
results('COMMODITY_SEARCH_RESULTS_UPDATED', 2589)
assert(not E.AuctionMarket.Depth(2589), 'an incomplete price book is withheld')
depthFull = true
results('COMMODITY_SEARCH_RESULTS_ADDED', 2589)
assert(E.AuctionMarket.Depth(2589), 'a complete response for the selected Buy item is captured')
local savedPrices, savedScans = EverlootPricesDB, EverlootDB.houseScans
EverlootPricesDB, EverlootDB.houseScans = nil, nil
E:ResetPrices()
assert(summary(AuctionHouseFrame.CommoditiesBuyFrame.BuyDisplay).caption.text == 'AH low (live)'
  and commodityCard.price.text == E.PriceCoinIcons(10), 'native Buy can show a live low without either saved price source')
E.AuctionMarket.ClearDepth()
assert(summary(AuctionHouseFrame.CommoditiesBuyFrame.BuyDisplay).caption.text == 'No AH price yet',
  'an empty Buy summary clearly distinguishes missing data from a zero price')
assert(commodityCard.scanCaption.shown and commodityCard.scanCaption.text == 'Use Everloot > Scan prices',
  'the empty Buy summary gives a first action')
EverlootPricesDB, EverlootDB.houseScans = savedPrices, savedScans
E:ResetPrices()
results('COMMODITY_SEARCH_RESULTS_ADDED', 2589)
T.tab.scripts.OnClick()
lookup('2589')
p.rows[1].action.scripts.OnClick()
assert(AuctionHouseFrame.displayMode == 1 and AuctionHouseFrame.searchText == 'Linen Cloth' and AuctionHouseFrame.buyQueries == 1 and not p.shown,
  'details hand off a single native search without buying')

showPanel()
C_AuctionHouse.GetOwnedAuctions = function() return {
  { itemKey = linenKey, quantity = 5, buyoutAmount = 150, timeLeftSeconds = 1800, status = 0 },
  { itemKey = { itemID = 765 }, quantity = 2, buyoutAmount = 100, status = 1 },
} end
C_AuctionHouse.HasFullOwnedAuctionResults = function() return true end
p.workspace[2].scripts.OnClick()
assert(p.workspaceView == 'owned' and p.used == 4 and p.rows[3].action.text:find('Linen Cloth', 1, true), 'only active auctions appear')
assert(p.rows[2].action:GetWidth() < p.rows[3].action:GetWidth(),
  'the management command is compact while the auction record uses the row')
assert(p.rows[3].action.detail.shown and p.rows[3].action.detail.text:find('30 min', 1, true),
  'price and expiry are aligned separately from the item name')
assert(p.rows[4].label.text:find('Matches lowest competing ask', 1, true), 'active listing compares with the current house')
local ownerKey = E.CharacterKey()
fire('OWNED_AUCTIONS_UPDATED')
local owned = EverlootDB.ownedListings[ownerKey]
assert(owned.visitedHouse == 'Horde' and #owned.items == 1 and owned.items[1].itemId == 2589
  and owned.items[1].buyout == 150 and owned.items[1].seconds == 1800, 'only active native lots stay in the local save')
local nativeOwned = C_AuctionHouse.GetOwnedAuctions
C_AuctionHouse.GetOwnedAuctions = function() return { { itemKey = linenKey, quantity = 5 } } end
fire('OWNED_AUCTIONS_UPDATED')
assert(EverlootDB.ownedListings[ownerKey] == owned, 'an unreadable owned row cannot replace the complete snapshot')
C_AuctionHouse.GetOwnedAuctions = function() return {} end
C_AuctionHouse.HasFullOwnedAuctionResults = function() return false end
fire('OWNED_AUCTIONS_UPDATED')
assert(EverlootDB.ownedListings[ownerKey] == owned, 'an incomplete list cannot report owned listings as empty')
C_AuctionHouse.HasFullOwnedAuctionResults = function() return true end
fire('OWNED_AUCTIONS_UPDATED')
assert(#EverlootDB.ownedListings[ownerKey].items == 0, 'a complete empty result replaces old listings')
C_AuctionHouse.GetOwnedAuctions = nativeOwned
p.rows[2].action.scripts.OnClick()
assert(AuctionHouseFrame.displayMode == 3 and not p.shown, 'owned listing management hands off to Blizzard')

showPanel()
assert(S.Set(2589, 20, 40, 'Linen Cloth'))
local partial = E.AuctionMarket.CapQuote(S.Active().items[1])
assert(partial.under == 13 and partial.quantity == 13 and partial.cost == 470,
  'only other sellers count, with partial coverage and the inclusive cap priced correctly')
assert(S.Set(2589, 6, 40, 'Linen Cloth'))
local fullQuote = E.AuctionMarket.CapQuote(S.Active().items[1])
assert(fullQuote.under == 13 and fullQuote.quantity == 6 and fullQuote.cost == 190,
  'a full estimate takes the cheapest units even when results arrive out of order')
assert(not E.AuctionMarket.CapQuote({ itemId = 765, want = 6, max = 40 }), 'another item cannot borrow the estimate')
local below = E.AuctionMarket.CapQuote({ itemId = 2589, want = 6, max = 29 })
assert(below.quantity == 0 and below.cost == 0, 'an offer from the player does not fill a low price cap')
local function nativeCapTooltip()
  local lines = {}
  GameTooltip = { SetOwner = function() end, SetText = function() end,
    AddLine = function(_, line) lines[#lines + 1] = line end,
    AddDoubleLine = function() end, Show = function() end }
  local mode = AuctionHouseFrame:GetDisplayMode()
  AuctionHouseFrame:SetDisplayMode(5)
  commodityCard.details.scripts.OnEnter(commodityCard.details)
  AuctionHouseFrame:SetDisplayMode(mode)
  GameTooltip = nil
  return table.concat(lines, '\\n')
end
local nativeQuote = nativeCapTooltip()
assert(nativeQuote:find('6 of 6 at or below your cap', 1, true) and nativeQuote:find(E.Coins(190), 1, true),
  'the native commodity Buy details show the estimated cost for the active shopping target')
assert(S.Set(2589, 20, 40, 'Linen Cloth'))
assert(S.RecordWatchScan(market, E:MarketHouse(), now, { [2589] = { { 36, 2, 72 } } }) == 1)
assert(not S.RecordWatchScan(market, E:MarketHouse(), now, { [2589] = { { 10, 1, 10 } } }),
  'replayed completion data cannot overwrite the established watch')
assert(not S.RecordWatchScan(market, E:MarketHouse(), now - S.WATCH_AGE - 1, { [2589] = { { 10, 1, 10 } } }),
  'an obsolete scan is ignored when it arrives')
local checks = 0
C_AuctionHouse.SendBrowseQuery = function() checks = checks + 1 end
C_AuctionHouse.GetBrowseResults = function() return {{ itemKey = { itemID = 2589 }, minPrice = 33, totalQuantity = 200 }} end
p.workspace[3].scripts.OnClick()
assert(checks == 0 and p.rows[1].action.text == 'Add a price target', 'opening Sniper never sends a search')
local depthLine, watchLine, check
for i = 1, p.used do
  local row = p.rows[i]
  if row.note.shown and row.note.text:find('13 of 20 at or below your cap', 1, true)
      and row.note.text:find(E.Coins(470), 1, true) then depthLine = true end
  if row.note.shown and row.note.text:find('scan at', 1, true) and row.note.text:find('met your cap', 1, true)
      and row.note.text:find('Press Check', 1, true) and row.note.text:find('Kept for an hour', 1, true)
      and row.note.text:find(E.Coins(36), 1, true) then watchLine = true end
  if row.clickable and row.action.text == 'Check Linen Cloth' then check = row.action end
end
assert(depthLine and check, 'the exact quantity at the inclusive cap does not count higher asks')
assert(watchLine, 'the dated scan match appears separately from the live Buy estimate')
check.scripts.OnClick()
assert(checks == 1, 'a target check sends one search')
S.frame.scripts.OnEvent(S.frame, 'AUCTION_HOUSE_BROWSE_RESULTS_ADDED'); T.Refresh()
assert(p.rows[p.used].action.text:find('in Buy', 1, true), 'a fresh under-cap observation offers the native Buy handoff')
now = now + 61
T.Refresh()
assert(not p.rows[p.used].action.text:find('in Buy', 1, true), 'an old quote is not presented as a deal')
assert(not E.AuctionMarket.Depth(2589), 'the price book also expires')
assert(not E.AuctionMarket.CapQuote(S.Active().items[1]), 'the cap estimate expires with the Buy results')
assert(not nativeCapTooltip():find('at or below your cap', 1, true), 'native Buy hides the expired estimate too')

p.workspace[5].scripts.OnClick()
assert(p.item.text:find('last 24 hours', 1, true) and p.used == 1, 'ledger describes the character and its confirmed-sales window')
assert(E.Ledger.RecordSale(E.CharacterKey(), { itemName = 'Linen Cloth', count = 40, total = 800 }))
p.workspace[5].scripts.OnClick()
assert(p.rows[1].note.text:find('40 units in 1 confirmed', 1, true), 'only paid local receipts count as sales')
lookup('2589')
local ownSales
for _, line in ipairs(E.AuctionMarket.Details(2589, 7).lines) do
  if line.text and line.text:find('40 units in 1 sale', 1, true) then ownSales = true end
end
assert(ownSales, 'item detail identifies personal 24-hour receipts')
lookup('99999')
assert(p.workspaceView == 'details' and p.item.text:find('99999', 1, true), 'an item detail can open without a price')
T.SetMode('shop')
assert(not p.workspace[1].shown and not p.results.shown, 'Shopping keeps its own page')
T.SetMode('lookup')
assert(p.workspace[1].shown and p.results.shown, 'closing Shopping restores the workspace')

local crowded = {}
for i = 1, 22 do
  crowded[i] = (3000 + i) .. ',40,30,25,' .. (200 - i) .. ',2026-10-20,3'
end
local crowdedData = table.concat(crowded, ';')
EverlootPricesDB.realms['forever|horde'] = { data = crowdedData, sum = checksum(crowdedData) }
C_Item.GetItemInfoInstant = function(id) return id, 'Trade Goods', id <= 3020 and 'Ammo' or 'Herbs' end
E:ResetPrices(); drain()
local tiles = E.AuctionMarket.Top()
local herbs = E.AuctionMarket.Top('Herbs')
assert(#tiles == 2 and tiles[2].category == 'Herbs' and #herbs == 2,
  'categories remain available even when one category has many more items')

-- Deals: the latest scan's items at least 40% under this house's market value and 10s saved after the 5% cut, deepest
-- first, by the Market treemap's category, each with the Buy handoff. Thin, stale and missing values are skipped.
local market = E.CurrentAuctionMarket()
local dealRows = table.concat({
  '3001,10000,9000,10000,50,2026-10-20,3',   -- scan 5000: 50% under, saves 4500 after the cut
  '3002,10000,9000,10000,50,2026-10-20,1',   -- scan 6500: 35% under, not a deal
  '3003,2000,1500,2000,50,2026-10-20,3',     -- scan 1000: 50% under, but saves 900, under the 10s floor
  '3004,10000,9000,10000,3,2026-10-20,3',    -- scan 2000: thin market value
  '3005,10000,9000,10000,50,2026-10-10,3',   -- scan 2000: stale market value
  '4001,20000,9000,20000,50,2026-10-20,1',   -- scan 8000: 60% under, Herbs
}, ';')
EverlootPricesDB.realms['forever|horde'] = { data = dealRows, sum = checksum(dealRows), dataAsOf = '2026-10-20T11:00:00Z' }
E:ResetPrices(); drain()
local localScan = E.LocalAuctionScan
E.LocalAuctionScan = nil
EverlootDB.records.auction_snapshot = { { scanId = 'deals', part = 1, parts = 1, realm = market, house = 'Horde',
  capturedAt = '2026-10-20T10:00:00Z', items = {
    { 3001, 1, 5, 5000, 5000 }, { 3002, 1, 5, 6500, 6500 }, { 3003, 1, 5, 1000, 1000 }, { 3004, 1, 5, 2000, 2000 },
    { 3005, 1, 5, 2000, 2000 }, { 4001, 1, 5, 8000, 8000 }, { 4002, 1, 5, 100, 100 } } } }
EverlootDB.houseScans = { [market] = { Horde = { scanId = 'deals', at = time() } } }
local rows, own, cut, categories = E.AuctionMarket.Deals()
assert(own and cut == 0.05 and #rows == 2, 'two deals pass the 40% and 10s thresholds; got ' .. #rows)
assert(rows[1].id == 4001 and rows[2].id == 3001 and rows[1].discount > rows[2].discount, 'deepest discount first')
assert(rows[2].save == 4500 and rows[2].min == 5000 and rows[2].market == 10000 and rows[2].category == 'Ammo')
assert(#categories == 2 and categories[1].name == 'Ammo' and categories[2].name == 'Herbs' and categories[2].count == 1)
local herbs = E.AuctionMarket.Deals('Herbs')
assert(#herbs == 1 and herbs[1].id == 4001, 'a category narrows the list')

showPanel()
p.workspace[4].scripts.OnClick()
assert(p.workspaceView == 'deals' and p.item.text == 'Deals · Horde', p.item.text)
assert(p.marketGuide.shown and p.marketGuide.text:find('40%% or more under market value') and p.marketGuide.text:find('after the 5%% cut'),
  'the caption says the thresholds: ' .. p.marketGuide.text)
local ammo, open
for i = 1, p.used do
  local row = p.rows[i]
  if row.clickable and row.action.text == 'Ammo · 1' then ammo = row.action end
  if row.clickable and row.action.text:find('in Buy', 1, true) and not open then open = row.action end
end
assert(ammo and open and open.text:find('4001', 1, true), 'categories to pick and the deepest deal offers Buy first')
ammo.scripts.OnClick()
assert(p.item.text == 'Deals · Ammo' and p.rows[2].action.text == 'All categories', 'a picked category, with the way back')
local said
for i = 1, p.used do if p.rows[i].note.shown and p.rows[i].note.text:find('50%% under') then said = p.rows[i].note.text end end
assert(said and said:find('you save', 1, true), 'a deal row says the discount and the saving')

-- The page's other list, Vendor: picked at the top, redrawn when its reading ends, with the same Buy handoff. A
-- Disenchant list is not offered, and a name the page does not know opens the first list.
local function press(label)
  for i = 1, p.used do
    if p.rows[i].clickable and p.rows[i].action.text == label then p.rows[i].action.scripts.OnClick(); return true end
  end
end
local function shows(words)
  for i = 1, p.used do if p.rows[i].note.shown and p.rows[i].note.text:find(words, 1, true) then return true end end
end
local info, loaded = C_Item.GetItemInfo, false
C_Item.GetItemInfo = function(id) if not loaded then return end return 'Item ' .. id, 'item:' .. id, 1, 1, 1, '', '', 1, '', 1, id == 4002 and 300 or 0, 7 end
assert(press('Show list: Vendor') and p.item.text == 'Deals · Vendor · Horde' and shows('the game is loading their details'), p.item.text)
loaded = true
local shown = p.shown
p.shown = true
drain(); T.Refresh()
p.shown = shown
assert(shows('a vendor pays 3s 0c · gain 2s 0c') and not press('Show list: Vendor'), 'the finished list shows by itself')
local function offered()
  local lists = {}
  for i = 1, p.used do
    local list = p.rows[i].clickable and p.rows[i].action.text:match('^Show list: (.+)')
    if list then lists[#lists + 1] = list end
  end
  return table.concat(lists, ',')
end
assert(offered() == 'Under market', offered())
assert(press('Show list: Under market') and p.item.text == 'Deals · Ammo', 'back where the first list was')
assert(offered() == 'Vendor' and not press('Show list: Disenchant'), offered())
p.dealsList = 'disenchant'
p.workspace[4].scripts.OnClick()
assert(p.item.text == 'Deals · Ammo' and not shows('isenchant'), p.item.text)
p.dealsList = 'market'
C_Item.GetItemInfo = info

-- A newer scan whose house was not recorded (#1980): the Buy card and Deals keep this house's own scan, and are blank
-- without one. Only a tooltip shows it, and even the compact line says its house is unknown.
table.insert(EverlootDB.records.auction_snapshot, { scanId = 'no-house', part = 1, parts = 1, realm = market,
  capturedAt = '2026-10-20T11:00:00Z', items = { { 3001, 1, 5, 7, 7 }, { 4001, 1, 5, 7, 7 }, { 3002, 1, 5, 7, 7 }, { 4002, 1, 5, 7, 7 } } })
local savedLast = EverlootDB.lastScans
EverlootDB.lastScans = { [market] = { scanId = 'no-house', at = time() + 60 } }
E.ownScanCache = nil
local function compactQuote()
  for _, line in ipairs((E.PriceLines(market, 4002))) do
    if line.buyout then return line.buyout.value, tostring(line.buyout.source) end
  end
end
local card = E.AuctionMarket.BuySummary(4002)
assert(card.lowLabel == 'AH low (scan)' and card.lowest == E.PriceCoinIcons(100), 'the Buy card keeps the Horde scan: ' .. tostring(card.lowest))
local value, source = compactQuote()
assert(value == 7 and source:find('house not recorded', 1, true), 'the tooltip has the newer scan and says its house is unknown: ' .. tostring(source))
rows, own = E.AuctionMarket.Deals()
assert(own.house == 'Horde' and #rows == 2 and rows[1].min == 8000 and rows[2].min == 5000, 'Deals compares the Horde scan only')
card = E.AuctionMarket.BuySummary(4002)
assert(card.lowest == E.PriceCoinIcons(100), 'reading the tooltip first changes no Buy price')
EverlootDB.houseScans = nil
E.ownScanCache = nil
card = E.AuctionMarket.BuySummary(4002)
assert(card.lowest == nil and card.lowLabel == nil, 'no scan of this house: the Buy card gives no scan price')
assert(E.AuctionMarket.Deals() == nil, 'and Deals has nothing to compare')
local kept = E.LocalAuctionScan
E.LocalAuctionScan = function(_, _, display)
  return display and { at = time() + 120, partial = true, items = { [4002] = { 4002, 1, 5, 9, 9 } } } or nil
end
assert(E.AuctionMarket.BuySummary(4002).lowest == nil and E.AuctionMarket.Deals() == nil, 'nor does a partial sample of an unknown house')
-- The current house is unread too: neither the saved scan nor the sample prices the Buy card, the labelled tooltip
-- still says where its price comes from, and a live result still counts.
local readHouse, readLocal = E.MarketHouse, E.LocalAuctionScan
E.MarketHouse = function() return nil end
assert(E.AuctionMarket.BuySummary(4002).lowest == nil, 'an unread house takes no price from an unknown sample')
E.LocalAuctionScan = function() return nil end
card = E.AuctionMarket.BuySummary(4002)
assert(card.lowest == nil and card.lowLabel == nil, 'an unread house takes no price from a scan with no house: ' .. tostring(card.lowest))
assert(E.AuctionMarket.Deals() == nil, 'and lists no deals')
local unread
for _, line in ipairs((E.PriceLines(market, 4002))) do
  if line.text:find('house not recorded', 1, true) then unread = true end
end
assert(unread, 'the tooltip keeps the scan and says its house was not recorded')
local readSelection, readDepth = E.AuctionMarket.NativeSelection, E.AuctionMarket.Depth
E.AuctionMarket.NativeSelection = function() return 4002, true end
E.AuctionMarket.Depth = function(id) return id == 4002 and { listingMinimum = 11 } or nil end
card = E.AuctionMarket.BuySummary(4002)
assert(card.lowLabel == 'AH low (live)' and card.lowest == E.PriceCoinIcons(11), 'a live result still shows')
E.AuctionMarket.NativeSelection, E.AuctionMarket.Depth = readSelection, readDepth
E.MarketHouse, E.LocalAuctionScan = readHouse, readLocal
E.LocalAuctionScan = kept
table.remove(EverlootDB.records.auction_snapshot)
EverlootDB.lastScans = savedLast

-- No scan of this house: the page says to scan first.
EverlootDB.houseScans = nil
E.ownScanCache = nil
assert(E.AuctionMarket.Deals() == nil)
p.workspace[4].scripts.OnClick()
assert(shows('Scan this auction house first'), 'no scan says what to do')
-- Both lists stay in reach with nothing scanned, and each says the same.
assert(press('Show list: Vendor') and p.item.text == 'Deals · Vendor' and shows('Scan this auction house first'))
assert(press('Show list: Under market') and p.item.text == 'Deals' and shows('Scan this auction house first'))
E.LocalAuctionScan = localScan

-- The command: /everloot deals opens the page at the house; off says how to turn it back on.
p.workspace[1].scripts.OnClick()
SlashCmdList.EVERLOOT('deals')
assert(p.shown and p.workspaceView == 'deals', '/everloot deals opens Deals')
SlashCmdList.EVERLOOT('deals off')
assert(EverlootDB.deals == false)
SlashCmdList.EVERLOOT('deals on')
assert(EverlootDB.deals == true)
""")

print("Lua 5.1 auction tab: scan and save, native tabs, price lookup, and the market, item detail, current auctions, Sniper and ledger workflows passed")
