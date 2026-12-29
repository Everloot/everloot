"""Run with: uv run --with lupa --with jsonschema python addon/tests/options_contract.py

The settings page: registered with the Settings API when the client has it, else the older interface
options, else shown as a window by /everloot options. With sub-pages, Everloot is an overview and the switches
sit on seven pages under it (General, Tooltips, Auction House, Helpers, Data Sharing, then Actions with a button for
each command that has no switch and Commands listing every command beside its control), each switch on exactly one; a sub-page the game refuses sends /everloot options to the one page with every switch. The
Ask box is not on the settings page (/ask still works). One switch per module and the first-visit introduction; a switch
with a /everloot command runs it (so off deletes rows exactly as in chat), the others set the toggle; the
boxes show the saved state; Reload now reloads. Every switch stays reachable in a scrolling list above the
footer at any width. Settings use native fonts and gold headings; the standalone fallback keeps a dark backdrop.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[1]
WORLD = """
time = function() return 1000000 end
date = function() return '2026-10-20T10:00:00Z' end
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
SlashCmdList = {}
UIParent = {}
reloads = 0
ReloadUI = function() reloads = reloads + 1 end
local Frame = {}
Frame.__index = function(self, key)
  local own = rawget(Frame, key)
  if own then return own end
  return function() end
end
function Frame.SetScript(self, script, f) self.scripts[script] = f; if script == 'OnEvent' then self.onEvent = f end end
function Frame.HookScript(self, script, f) table.insert(self.hooks, f); self.hooks[script] = f end
function Frame.SetSize(self, w, h) self.width = w; self.height = h end
function Frame.SetWidth(self, w) self.width = w end
function Frame.SetHeight(self, h) self.height = h end
function Frame.GetWidth(self) return rawget(self, 'width') or 560 end
function Frame.GetHeight(self) return rawget(self, 'height') or 220 end
function Frame.SetPoint(self, point, ...) self.points = rawget(self, 'points') or {}; self.points[point] = { ... } end
function Frame.GetStringHeight(self) return 12 * math.max(1, math.ceil(#(rawget(self, 'text') or '') * 6 / (rawget(self, 'width') or 560))) end
function Frame.SetScrollChild(self, child) self.child = child end
function Frame.GetVerticalScroll(self) return rawget(self, 'offset') or 0 end
function Frame.SetVerticalScroll(self, value) self.offset = value end
function Frame.SetText(self, t) self.text = t end
function Frame.GetText(self) return rawget(self, 'text') end
function Frame.SetChecked(self, v) self.checked = v and true or false end
function Frame.GetChecked(self) return self.checked end
function Frame.Show(self)
  if rawget(self, 'shown') then return end
  self.shown = true
  local f = self.scripts.OnShow
  if f then f(self) end
end
function Frame.Hide(self) self.shown = false end
function Frame.SetParent(self, p) self.parentSet = p end
function Frame.SetFont(self, path, size) self.font, self.size = path, size; return true end
function Frame.SetTextColor(self, r, g, b, a) self.color = { r, g, b, a } end
function Frame.SetTexture(self, path) self.path = path end
function Frame.SetColorTexture(self, r, g, b, a) self.colorTexture = { r, g, b, a } end
function Frame.SetBackdrop(self, b) self.backdrop = b end
function Frame.SetBackdropColor(self, r, g, b, a) self.bg = { r, g, b, a } end
function Frame.SetBackdropBorderColor(self, r, g, b, a) self.border = { r, g, b, a } end
function Frame.CreateFontString(self) return setmetatable({ scripts = {}, hooks = {} }, Frame) end
function Frame.CreateTexture(self)
  local t = setmetatable({ scripts = {}, hooks = {} }, Frame)
  self.textures = rawget(self, 'textures') or {}
  table.insert(self.textures, t)
  return t
end
function Frame.RegisterEvent(self, e) self.events[e] = true end
CreateFrame = function(kind, name, parent, template)
  return setmetatable({ kind = kind, name = name, parent = parent, template = template, scripts = {}, hooks = {}, events = {}, shown = true }, Frame)
end

-- Every switch stays reachable in a bounded viewport, including small panels and long descriptions.
function checkRows(page)
  local scroll = rawget(page, 'scroll')
  assert(scroll and scroll.child, 'settings need a scrolling viewport, not controls spilling off the page')
  for _, width in ipairs({ 560, 320 }) do
    scroll.width, scroll.height = width, 220
    scroll.hooks.OnSizeChanged(scroll, width, 220)
    local child = scroll.child
    local previousBottom = 0
    for _, box in ipairs(page.boxes) do
      local at = box.points.TOPLEFT
      local top = -at[4]
      assert(top >= previousBottom, 'wrapped row descriptions must not overlap the next control')
      assert(at[3] >= 0 and at[3] + 38 + box.label.width <= width and at[3] + 38 + box.description.width <= width,
        'labels and descriptions stay inside the list')
      previousBottom = top + math.max(32, 4 + box.label:GetStringHeight() + 2 + box.description:GetStringHeight())
    end
    assert(child.height >= previousBottom, 'the last description must be inside scrollable content')
    scroll.scripts.OnMouseWheel(scroll, -1000)
    assert(scroll.offset == math.max(0, child.height - scroll.height), 'scrolling down reaches the last settings')
    scroll.scripts.OnMouseWheel(scroll, 1000)
    assert(scroll.offset == 0, 'scrolling back reaches the first settings')
  end
  assert(page.reload.parent == page and page.reload.points.BOTTOMLEFT, 'Reload remains at the fixed panel footer')
end
"""


def fresh(api: str, saved: str = "nil", window: bool = False):
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(api)
    lua.execute(f"EverlootDB = {saved}")
    # The TOC loads the window's file after this one; the page is built at ADDON_LOADED, once both are in.
    for file in ["core.lua", "modules/census.lua", "modules/target_range.lua", "modules/dungeon_recording.lua", "modules/options.lua"] + (["modules/window.lua"] if window else []):
        lua.execute((root / file).read_text(encoding="utf-8"))
    lua.execute("Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')")
    return lua


SETTINGS = """
registered = {}
opened = nil
Settings = {
  RegisterCanvasLayoutCategory = function(frame, name) local c = { frame = frame, name = name, ID = 42 }; function c:GetID() return self.ID end; return c end,
  RegisterAddOnCategory = function(c) registered[#registered + 1] = c end,
  OpenToCategory = function(id) opened = id; SettingsPanel.shown = true end,
}
SettingsPanel = { shown = false, IsShown = function(self) return self.shown end }
"""

# --- Modern client: the Settings API ---
lua = fresh(SETTINGS)
lua.execute("""
local O = Everloot.Options
assert(O.how == 'settings' and #registered == 1 and registered[1].name == 'Everloot' and registered[1].frame == O.page, 'the page is an AddOns category')
assert(string.find(Everloot:Status(), 'options: ready (settings', 1, true), Everloot:Status())
SlashCmdList.EVERLOOT('options')
assert(opened == 42, '/everloot options opens the category')

-- The boxes show the saved state: a new install has auctions, the census and player names on.
assert(not O.page.shown, 'built hidden; the game shows it when picked')
O.page:Show()
local byKey = {}
for _, box in ipairs(O.page.boxes) do byKey[box.row.key] = box end
assert(#O.page.boxes == #O.ROWS and byKey.auctions.checked and byKey.census.checked and byKey.scanPrompt.checked and byKey.players.checked)
assert(byKey.gear == nil and byKey.talents == nil, 'no switch for gear or talents, which are no longer recorded')
assert(byKey.actionCooldownNumbers == nil, 'omit the shortcut when the client has no cooldown setting')
assert(string.find(O.page.note.text, 'Everloot ' .. Everloot.VERSION, 1, true))

-- Every switch stays reachable in a bounded viewport, including small panels and long descriptions.
checkRows(O.page)
assert(O.page.title.text == 'Everloot' and rawget(O.page, 'crest') == nil, "without the window file: the game's own heading")

-- A command row runs its command: census off deletes the census rows, as in chat.
EverlootDB.records.census_seen = { { guid = 'Player-1-0000000A' } }
byKey.census.checked = false
byKey.census.scripts.OnClick(byKey.census)
assert(EverlootDB.toggles.census == false and EverlootDB.records.census_seen == nil or #EverlootDB.records.census_seen == 0, 'census off from the page deletes its rows')
local said = false
for _, line in ipairs(printed) do if string.find(line, 'census off', 1, true) then said = true end end
assert(said, 'the page says what changed, like the command')
assert(string.find(O.page.note.text, 'Changes apply after a reload.', 1, true))

-- The first-visit introduction is a top-level setting; a module without a command sets its toggle.
byKey.scanPrompt.checked = false
byKey.scanPrompt.scripts.OnClick(byKey.scanPrompt)
assert(EverlootDB.scanPrompt == false and not byKey.scanPrompt.checked)
byKey.gold.checked = false
byKey.gold.scripts.OnClick(byKey.gold)
assert(EverlootDB.toggles.gold == false and not byKey.gold.checked)
byKey.gold.checked = true
byKey.gold.scripts.OnClick(byKey.gold)
assert(EverlootDB.toggles.gold == true)

O.page.reload.scripts.OnClick()
assert(reloads == 1, 'Reload now reloads')
""")

# The cooldown shortcut shares the game's preference and only writes on a click.
lua = fresh(SETTINGS + """
nativeCooldowns, nativeWrites, refuseCooldownChange = true, 0, false
C_CVar = {
  GetCVarBool = function(key)
    assert(key == 'countdownForCooldowns')
    return nativeCooldowns
  end,
  SetCVar = function(key, value)
    assert(key == 'countdownForCooldowns' and (value == '1' or value == '0'))
    nativeWrites = nativeWrites + 1
    if refuseCooldownChange then return false end
    nativeCooldowns = value == '1'
    return true
  end,
}
""")
lua.execute("""
local O = Everloot.Options
O.page:Show()
local cooldowns
for _, box in ipairs(O.page.boxes) do
  if box.row.key == 'actionCooldownNumbers' then cooldowns = box end
end
assert(cooldowns and cooldowns.row.group == 'general', 'native cooldown numbers are in General')
assert(cooldowns.checked and nativeWrites == 0, 'preserve the existing client setting on load')
cooldowns.checked = false
cooldowns.scripts.OnClick(cooldowns)
assert(not nativeCooldowns and nativeWrites == 1 and not cooldowns.checked)
assert(not O.changed and reloads == 0 and EverlootDB.actionCooldownNumbers == nil)
cooldowns.checked = true
cooldowns.scripts.OnClick(cooldowns)
assert(cooldowns.checked and nativeCooldowns and nativeWrites == 2)
nativeCooldowns = false
O.page:Hide()
O.page:Show()
assert(not cooldowns.checked and nativeWrites == 2, 'reopening reflects changes made in the native settings')
refuseCooldownChange = true
cooldowns.checked = true
cooldowns.scripts.OnClick(cooldowns)
assert(not cooldowns.checked and not nativeCooldowns, 'a rejected write restores the real value')
""")

# --- With sub-pages: an overview, five pages that hold every switch once, then Actions and Commands ---
SPLIT = SETTINGS + """
subs = {}
refuse = nil
Settings.RegisterCanvasLayoutSubcategory = function(parent, frame, name)
  if name == refuse then error('refused') end
  local c = { parent = parent, frame = frame, name = name, ID = 100 + #subs }
  subs[#subs + 1] = c
  return c
end
"""
for window in (False, True):
    lua = fresh(SPLIT, window=window)
    lua.execute("""
local O = Everloot.Options
assert(O.how == 'settings' and #registered == 1 and registered[1].frame == O.page, 'Everloot is still the AddOns category')
assert(#subs == 7, 'seven pages under it')
local names = {}
for i, c in ipairs(subs) do
  names[i] = c.name
  assert(c.parent == registered[1], 'each page sits under Everloot')
end
assert(table.concat(names, '|') == 'General|Tooltips|Auction House|Helpers|Data Sharing|Actions|Commands', table.concat(names, '|'))
-- The overview: no switches, what the file holds, where the switches went, Reload now.
assert(#O.page.boxes == 0 and #O.page.added == #O.AddedRows(), 'the overview holds no switches, only what you have added')
assert(string.find(O.page.intro.text, 'General, Tooltips, Auction House, Helpers and Data Sharing', 1, true), 'the overview says where the switches are')
assert(O.page.reload and O.page.note)
assert(rawget(O.page, 'ask') == nil, 'no ask box')
-- Every row on exactly one page, in O.ROWS order within it; each page short enough to read without scrolling.
local seen = {}
-- A switch changed by command before a page was ever opened: the first visit shows the saved state.
SlashCmdList.EVERLOOT('census off')
for i, c in ipairs(subs) do
  local page = c.frame
  assert(not page.shown, O.GROUPS[i].name .. ' stays hidden until it is picked')
  assert(page == O.groupPages[O.GROUPS[i].key] and page.name == O.GROUPS[i].name)
  assert(page.intro.text == O.GROUPS[i].intro and page.title.text ~= nil)
  assert(rawget(page, 'added') == false, 'what you have added stays on the overview')
  if O.GROUPS[i].key == 'actions' then
    assert(#page.boxes == 0 and #page.actions == #O.ACTIONS, 'Actions holds the command buttons and no switches')
  elseif O.GROUPS[i].key == 'commands' then
    assert(#page.boxes == 0 and #page.commandLines == #O.CONTROLS, 'Commands lists every command beside its control')
  else
    assert(#page.boxes >= 2 and #page.boxes <= 12, O.GROUPS[i].name .. ' has ' .. #page.boxes .. ' switches')
  end
  local last = 0
  for _, box in ipairs(page.boxes) do
    assert(box.row.group == O.GROUPS[i].key, box.row.key .. ' is on its own page')
    assert(not seen[box.row.key], box.row.key .. ' is on one page only')
    seen[box.row.key] = true
    local at
    for n, row in ipairs(O.ROWS) do if row == box.row then at = n end end
    assert(at > last, 'O.ROWS order within a page'); last = at
  end
  page:Show()
  for _, box in ipairs(page.boxes) do
    assert(box.points and box.points.TOPLEFT, box.row.key .. ' is laid out on the first visit')
    assert((box.row.choices and box.text == (O.Choice(box.row):gsub('^%l', string.upper))) or box.checked == O.IsOn(box.row), box.row.key .. ' shows the saved state on the first visit')
  end
  checkRows(page)
end
local tooltipPage = O.groupPages.tooltips
assert(tooltipPage.tooltipPreview.text:find('Market value', 1, true))
local savedMarket = EverlootDB.tooltipMarket
EverlootDB.tooltipMarket = false
O.Refresh()
assert(not tooltipPage.tooltipPreview.text:find('Market value', 1, true))
assert(tooltipPage.tooltipPreview.text:find('Last sale', 1, true))
EverlootDB.tooltipMarket = savedMarket
O.Refresh()
local censusBox
for _, box in ipairs(O.groupPages.data.boxes) do if box.row.key == 'census' then censusBox = box end end
assert(censusBox and not censusBox.checked, 'census off by command shows unticked on the first visit')
for _, row in ipairs(O.ROWS) do assert(seen[row.key], row.key .. ' has a page') end
assert(#O.Boxes() == #O.ROWS, 'every switch once across the pages')
-- The groups the rows name exist, and a switch on a page still sets its module and refreshes the others.
for _, row in ipairs(O.ROWS) do
  local known = false
  for _, g in ipairs(O.GROUPS) do if g.key == row.group then known = true end end
  assert(known, row.key .. ' names a known page')
end
local census
for _, box in ipairs(O.groupPages.data.boxes) do if box.row.key == 'census' then census = box end end
census.checked = false
census.scripts.OnClick(census)
assert(EverlootDB.toggles.census == false and not census.checked, 'a switch on a page sets its module')
assert(string.find(O.groupPages.general.note.text, 'Changes apply after a reload.', 1, true), 'every footer says a reload applies it')
SlashCmdList.EVERLOOT('options')
assert(opened == 42, '/everloot options opens Everloot, the overview')
""")

# A page the game refuses: its switches stay reachable, /everloot options opens the one page with all of them.
lua = fresh(SPLIT.replace("refuse = nil", "refuse = 'Auction House'"))
lua.execute("""
local O = Everloot.Options
assert(O.splitFailed and #subs == 6 and O.groupPages.auction == nil, 'the refused page is not listed')
SlashCmdList.EVERLOOT('options')
assert(opened == nil, 'not sent to a list that lacks switches')
assert(O.whole and O.whole.shown and #O.whole.boxes == #O.ROWS and O.close, 'a window with every switch')
for _, box in ipairs(O.whole.boxes) do
  assert(box.points and box.points.TOPLEFT and ((box.row.choices and box.text == (O.Choice(box.row):gsub('^%l', string.upper))) or box.checked == O.IsOn(box.row)), box.row.key .. ' laid out and ticked in the window')
end
""")

# The game's panel failing to open: the window shows every switch, not the empty overview.
lua = fresh(SPLIT + "Settings.OpenToCategory = function() error('no panel') end")
lua.execute("""
local O = Everloot.Options
SlashCmdList.EVERLOOT('options')
assert(O.whole and O.whole.shown and #O.whole.boxes == #O.ROWS, 'the window holds every switch')
for _, box in ipairs(O.whole.boxes) do
  assert(box.points and box.points.TOPLEFT and ((box.row.choices and box.text == (O.Choice(box.row):gsub('^%l', string.upper))) or box.checked == O.IsOn(box.row)), box.row.key .. ' laid out and ticked in the window')
end
""")

# The game ignoring the request without an error: the panel never shows, so the window opens instead.
lua = fresh(SPLIT + "Settings.OpenToCategory = function(id) opened = id end")
lua.execute("""
local O = Everloot.Options
SlashCmdList.EVERLOOT('options')
assert(opened == 42 and not SettingsPanel.shown, 'asked, but the panel stayed closed')
assert(O.whole and O.whole.shown and #O.whole.boxes == #O.ROWS, 'the window holds every switch')
for _, box in ipairs(O.whole.boxes) do
  assert(box.points and box.points.TOPLEFT and ((box.row.choices and box.text == (O.Choice(box.row):gsub('^%l', string.upper))) or box.checked == O.IsOn(box.row)), box.row.key .. ' laid out and ticked in the window')
end
""")

# --- Every switch a module checks has a row on the page ---
# The scan reads the sources: each IsEnabled("x") and each module registered under its own name is a switch
# the player can need to turn off, so it needs an O.ROWS key (the rows come from this runtime, so a typo in
# options.lua shows up here). The names below are the exceptions, each with its reason.
import re
rows = set(lua.eval("(function() local t = {} for _, r in ipairs(Everloot.Options.ROWS) do t[#t + 1] = r.key end return t end)()").values())
OWN_SWITCH_OK = {
    # Only in builds that carry the pulls module (E.RUN_RECORDS); options.lua appends its row under that gate.
    "pulls",
    # Registered under their own name but record nothing: displays, planners and tools. No row to stop.
    "ask", "conveniences", "gph", "minimap", "plan", "planner", "prices", "raid", "options",
    # Stores item facts, but its init returns "off" when the openworld switch is off, so that row is its switch.
    "itemfacts",
    # Local capture uses the default-off inventoryCapture field, verified in inventory_contract.py.
    "inventory",
    # The auction house events and the Everloot tab: a display that records nothing; every scan path checks the
    # "auctions" switch itself (auction_tab_contract.py: scans off keeps the tab and starts no scan).
    "auctionhouse",
    # Keeps only the to-do entries the player adds, in this file; it records nothing about the game. Its automatic boss
    # ticks read what the "completion" switch keeps (todo_contract.py).
    "todo",
}
sources = sorted((root / "modules").glob("*.lua")) + [root / "core.lua"]
wanted = {}
follows = {}  # module -> the switch it follows (the third RegisterModule argument, as `end, "completion")`)
for path in sources:
    text = path.read_text(encoding="utf-8")
    for name in re.findall(r'IsEnabled\("(\w+)"\)', text):
        wanted.setdefault(name, path.name)
    own = re.findall(r'RegisterModule\("(\w+)"', text)
    toggle = re.findall(r'^end, "(\w+)"\)', text, re.M)
    for name in own:
        if toggle:
            follows[name] = toggle[0]
        else:
            wanted.setdefault(name, path.name)
assert follows, "the scan found no module that follows another's switch; the pattern is stale"
missing = sorted(name for name in wanted if name not in rows and name not in OWN_SWITCH_OK)
assert not missing, "modules without a switch on the settings page (add an O.ROWS row, or allowlist with a reason): " + ", ".join(f"{n} ({wanted[n]})" for n in missing)
assert all(t in rows for t in follows.values()), "a module follows a switch that has no row: " + ", ".join(f"{m} -> {t}" for m, t in follows.items())
# The minimap button is a field row (EverlootDB.minimapButton), not a toggle, so no IsEnabled call names it.
assert "minimapButton" in rows and "EverlootDB.minimapButton" in (root / "modules" / "minimap.lua").read_text(encoding="utf-8")
assert 'key = "minimapButton", group = "general", field = true' in (root / "modules" / "options.lua").read_text(encoding="utf-8")
assert 'key = "pulls"' in (root / "modules" / "options.lua").read_text(encoding="utf-8"), "the pulls allowlist entry needs its gated row"

# --- Older client: interface options ---
lua = fresh("""
added = {}; openCalls = 0
InterfaceOptions_AddCategory = function(frame) added[#added + 1] = frame end
InterfaceOptionsFrame_OpenToCategory = function(frame) openCalls = openCalls + 1 end
""")
lua.execute("""
local O = Everloot.Options
assert(O.how == 'interface' and added[1] == O.page and O.page.name == 'Everloot')
SlashCmdList.EVERLOOT('options')
assert(openCalls == 2, 'the older frame is asked twice, as it needs on a first open')
assert(#added == 8 and #O.page.boxes == 0, 'older Options has an overview and seven child pages')
local seen = {}
for i, group in ipairs(O.GROUPS) do
  local page = added[i + 1]
  assert(page.parent == 'Everloot' and page.name == group.name, 'native child category')
  for _, box in ipairs(page.boxes) do
    assert(not seen[box.row.key] and box.row.group == group.key, 'each setting has one home')
    seen[box.row.key] = true
  end
  checkRows(page)
end
for _, row in ipairs(O.ROWS) do assert(seen[row.key], row.key .. ' is reachable') end
""")

# Older Options can refuse a child too; no switch may become unreachable.
lua = fresh("""
InterfaceOptions_AddCategory = function(frame)
  if frame.name == 'Helpers' then error('child unavailable') end
end
InterfaceOptionsFrame_OpenToCategory = function() error('should use complete fallback') end
""")
lua.execute("""
local O = Everloot.Options
assert(O.splitFailed and O.groupPages.helpers == nil, 'refused legacy child is recorded')
SlashCmdList.EVERLOOT('options')
assert(O.whole and O.whole.shown and #O.whole.boxes == #O.ROWS, 'fallback keeps every switch')
checkRows(O.whole)
""")

# --- Neither: /everloot options shows the page as a window ---
lua = fresh("")
lua.execute("""
local O = Everloot.Options
assert(O.how == 'window')
SlashCmdList.EVERLOOT('settings')
assert(O.page.shown and O.windowed and O.page.parentSet == UIParent and O.close, 'a window with a close button')
assert(O.page.backdrop.bgFile == 'Interface\\\\DialogFrame\\\\UI-DialogBox-Background', "without the window file: the game's dialog")
SlashCmdList.EVERLOOT('options')
assert(O.page.shown, 'opening again shows the same window')
""")

# --- With the window's file: the Everloot look, and the window itself still built only when opened ---
lua = fresh(SETTINGS, window=True)
lua.execute("""
local O = Everloot.Options
local page = O.page
assert(O.how == 'settings' and registered[1].frame == page, 'still an AddOns category')
assert(rawget(page, 'crest') == nil and rawget(page.title, 'font') == nil, 'settings keep native headings and fonts')
assert(Everloot.Window.frame == nil and EverlootWindow == nil, 'settings do not build the main window')
for _, box in ipairs(page.boxes) do
  assert(rawget(box.label, 'font') == nil and rawget(box.description, 'font') == nil, 'native control fonts')
end
page:Show()
checkRows(page)

-- What you've added: one line per kind of row in the saved file, filled when the page shows.
assert(#page.added == #O.AddedRows(), 'one line per populated kind')
for i, text in ipairs(O.AddedRows()) do
  assert(page.added[i].text == text, page.added[i].text)
end
assert(page.addedHeading.text == "What you've added", 'the block has its title')
-- The controls behave as before: a switch and Reload now. The Ask box is gone from settings (/ask still works).
local census
for _, box in ipairs(page.boxes) do if box.row.key == 'census' then census = box end end
census.checked = false
census.scripts.OnClick(census)
assert(EverlootDB.toggles.census == false and not census.checked, 'a switch still sets its module')
assert(rawget(page, 'ask') == nil, 'no ask box on the settings page')
page.reload.scripts.OnClick()
assert(reloads == 1, 'Reload now reloads')
""")

# The same page on its own: the window's flat dark panel and bronze edge.
lua = fresh("", window=True)
lua.execute("""
local O = Everloot.Options
assert(O.how == 'window')
SlashCmdList.EVERLOOT('options')
local page = O.page
assert(page.shown and O.close, 'a window with a close button')
assert(page.backdrop and page.backdrop.bgFile == 'Interface\\\\Buttons\\\\WHITE8X8' and page.backdrop.edgeFile == 'Interface\\\\Tooltips\\\\UI-Tooltip-Border', 'the window backdrop')
assert(page.bg[1] < 0.1 and page.border[1] > page.border[3], 'dark inside a bronze edge')
""")

# --- Player names: asked once, a few seconds after the loading screen, never in combat ---
TIMERS = """
timers = {}
C_Timer = { After = function(seconds, f) timers[#timers + 1] = { seconds = seconds, f = f } end }
combat = false
InCombatLockdown = function() return combat end
function runTimers() local due = timers; timers = {}; for _, t in ipairs(due) do t.f() end; return due end
function said(text) for _, line in ipairs(printed) do if string.find(line, text, 1, true) then return true end end return false end
"""

# The one-time player names question is for an install from before player names were on by default, still off.
OLD_OFF = "{ installId = 'abcd-1234', toggles = { players = false }, records = {} }"
lua = fresh(SETTINGS + TIMERS, saved=OLD_OFF, window=True)
lua.execute("""
local O = Everloot.Options
EverlootDB.setupAsked = true -- the feature chooser, asked first, is tested below
assert(EverlootDB.toggles.players == false and EverlootDB.playersAsked == nil, 'player names stay off and unasked')
local listen = O.askFrame
assert(listen and listen.events.PLAYER_ENTERING_WORLD, 'the install waits for the loading screen to end')
assert(#timers == 0 and O.prompt == nil, 'nothing is asked at load')
listen.onEvent(listen, 'PLAYER_ENTERING_WORLD')
assert(#timers == 1 and timers[1].seconds == O.ASK_DELAY and O.ASK_DELAY >= 5, 'asked a few seconds after the loading screen')
-- In combat the question waits.
combat = true
runTimers()
assert(O.prompt == nil and #timers == 1 and timers[1].seconds == O.COMBAT_RETRY, 'never during combat; tried again later')
combat = false
runTimers()
local p = O.prompt
assert(p and p.shown and p.parent == UIParent, 'the question is shown out of combat')
local text = p.body.text
for _, part in ipairs({ 'name, realm, race, class, level and guild of your own characters and of players you target, mouse over or group with',
  'bosses your guild kills', '/everloot players off', 'everloot.app/players/opt-out', 'asks this once', 'off until you choose' }) do
  assert(string.find(text, part, 1, true), 'the question says: ' .. part)
end
assert(p.crest and p.title.text == 'Everloot' and p.backdrop.bgFile == 'Interface\\\\Buttons\\\\WHITE8X8', "the Everloot window's look")
assert(p.on.text == 'Turn on' and p.off.text == 'Leave off', 'two answers')
assert(p.height > 100 and p.body.width <= p.width - 32, 'the text sits inside the question')
O.AskPlayers()
assert(#timers == 0, 'a question already on screen is not asked again')

-- Leave off: still off, never asked again.
p.off.scripts.OnClick(p.off)
assert(not p.shown and EverlootDB.toggles.players == false and EverlootDB.playersAsked == true, 'leave off keeps it off and is remembered')
assert(said('player names stay off') and said('/everloot players on'), 'the answer is said in chat')
O.AskPlayers()
assert(not p.shown and #timers == 0, 'never asked again after an answer')
""")

# Turn on: the same as /everloot players on, with its full chat line.
lua = fresh(SETTINGS + TIMERS, saved=OLD_OFF, window=True)
lua.execute("""
local O = Everloot.Options
EverlootDB.setupAsked = true
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
runTimers()
O.prompt.on.scripts.OnClick(O.prompt.on)
assert(EverlootDB.toggles.players == true and EverlootDB.playersAsked == true and not O.prompt.shown, 'turn on sets the module on')
assert(said('players on. It records the name, realm') and said('/reload to apply'), 'the players-on line is said')
""")

# A choice made by hand, before the question, answers it: chat or the settings switch.
lua = fresh(SETTINGS + TIMERS, saved=OLD_OFF, window=True)
lua.execute("""
local O = Everloot.Options
EverlootDB.setupAsked = true
SlashCmdList.EVERLOOT('players off')
assert(EverlootDB.playersAsked == true, '/everloot players off answers the question')
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
runTimers()
assert(O.prompt == nil, 'not asked after a choice made by hand')
""")
lua = fresh(SETTINGS + TIMERS, saved=OLD_OFF, window=True)
lua.execute("""
local O = Everloot.Options
local players
for _, box in ipairs(O.page.boxes) do if box.row.key == 'players' then players = box end end
players.checked = true
players.scripts.OnClick(players)
assert(EverlootDB.toggles.players == true and EverlootDB.playersAsked == true, 'the settings switch answers it too')
""")

# Saved answers, and an install that already has players on, are never asked: no listener at all.
for saved in ("{ installId = 'abcd-1234', toggles = { players = false }, playersAsked = true, setupAsked = true, records = {} }",
              "{ installId = 'abcd-1234', toggles = { players = true }, setupAsked = true, records = {} }"):
    lua = fresh(SETTINGS + TIMERS, saved=saved, window=True)
    lua.execute("assert(Everloot.Options.askFrame == nil, 'nothing waits to ask')")
# An install from before the question, with players off, is asked once.
lua = fresh(SETTINGS + TIMERS, saved=OLD_OFF, window=True)
lua.execute("assert(Everloot.Options.askFrame, 'an upgraded install with players off is asked')")
# A new install already has player names on: after the chooser, the question is never asked.
lua = fresh(SETTINGS + TIMERS, window=True)
lua.execute("""
local O = Everloot.Options
assert(EverlootDB.toggles.players == true and not O.PlayersAskDue(), 'a new install is on, so the question is not owed')
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
runTimers()
O.AnswerSetup('everything')
runTimers()
assert(O.prompt == nil, 'the player names question is never shown to a new install')
""")

# Without the window's file: the game's dialog and a plain heading.
lua = fresh(TIMERS, saved=OLD_OFF)
lua.execute("""
local O = Everloot.Options
EverlootDB.setupAsked = true
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
runTimers()
assert(O.prompt.shown and O.prompt.backdrop.bgFile == 'Interface\\\\DialogFrame\\\\UI-DialogBox-Background', "the game's dialog")
assert(O.prompt.title.text == 'Everloot: player names')
""")

# --- The feature chooser: asked once per install, new and upgraded alike, before player names ---
lua = fresh(SETTINGS + TIMERS, window=True)
lua.execute("""
local O = Everloot.Options
assert(EverlootDB.setupAsked == nil and O.SetupDue(), 'a new install owes the chooser')
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
combat = true
runTimers()
assert(O.setup == nil and #timers == 1 and timers[1].seconds == O.COMBAT_RETRY, 'never during combat; tried again later')
combat = false
runTimers()
local f = O.setup
assert(f and f.parent == UIParent and O.prompt == nil, 'the chooser comes first; player names wait')
assert(f.crest and f.title.text == 'Everloot' and f.backdrop.bgFile == 'Interface\\\\Buttons\\\\WHITE8X8', "the Everloot window's look")
assert(f.choices.everything.text == 'Everything' and f.choices.collect.text == 'Collect data only'
  and f.choices.choose.text == 'Choose myself', 'three answers')
assert(string.find(f.choices.collect.description.text, 'Auctionator', 1, true), 'collect only says other addons stay in charge')
assert(string.find(f.upload.text, 'Desktop App', 1, true) and string.find(f.upload.text, 'everloot.app/addon', 1, true),
  'the chooser says where the Desktop App is')
for _, word in ipairs({ 'census', 'player names', 'addon list', 'completion tracker' }) do
  assert(string.find(f.intro.text, word, 1, true), 'the intro says the ' .. word .. ' keeps its own switch')
end
for _, part in ipairs({ 'Player names are on', 'name, realm, race, class, level and guild', '/everloot players off',
  'deletes the rows', 'everloot.app/players/opt-out' }) do
  assert(string.find(f.players.text, part, 1, true), 'the chooser says about player names: ' .. part)
end
assert(f.height > 150 and f.intro.width <= f.width - 32 and f.upload.width <= f.width - 32 and f.players.width <= f.width - 32,
  'the text sits inside the window')
O.AskSetup()
assert(#timers == 0, 'a chooser already on screen is not asked again')

-- Collect data only: collection on, everything else on screen off; the consent switches are untouched.
EverlootDB.toggles.census, EverlootDB.toggles.completion, EverlootDB.toggles.addons = true, true, true
f.choices.collect.scripts.OnClick(f.choices.collect)
local t = EverlootDB.toggles
assert(t.openworld and t.professions and t.mapbounds and t.auctions, 'collection stays on, auction scans included')
assert(t.window == false and t.buttons == false and t.gold == false and t.roster == false and t.guild == false,
  'the window, the button drawer and the your-characters switches go off')
assert(t.gear == nil and t.talents == nil, 'no gear or talents switch is written')
assert(EverlootDB.minimapButton == false and EverlootDB.tooltip == 'off' and EverlootDB.scanPrompt == false
  and EverlootDB.autoVendor == false and EverlootDB.mailCollect == false, 'minimap button, tooltip lines, scan reminder and chores off')
assert(t.census == true and t.completion == true and t.addons == true and t.players == true, 'consent switches keep their own state')
assert(EverlootDB.setupAsked == true and not O.SetupDue(), 'answered once')
assert(said('collecting data only') and said('/everloot setup'), 'the answer is said in chat')
assert(f.shown and f.done.shown and f.reload.shown and f.later.text == 'Later' and not f.choices.collect.shown,
  'a reload is offered for what changes only after one')
assert(O.prompt == nil, 'player names wait for the reload or Later')
f.reload.scripts.OnClick(f.reload)
assert(reloads == 1, 'Reload now reloads')
f.later.scripts.OnClick(f.later)
assert(not f.shown and O.prompt == nil, 'Later closes it; a new install has player names on, so nothing more is asked')
""")

# Asked again only by /everloot setup; Everything after Collect data only turns the helpers back on.
lua = fresh(SETTINGS + TIMERS, saved=OLD_OFF, window=True)
lua.execute("""
local O = Everloot.Options
O.AnswerSetup('collect')
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
runTimers()
assert(O.prompt and O.prompt.shown, 'not asked again at the next load; player names are')
O.prompt:Hide()
SlashCmdList.EVERLOOT('setup')
local f = O.setup
assert(f and f.shown and f.choices.everything.shown and not f.done.shown, '/everloot setup asks again, from the answers')
f.choices.everything.scripts.OnClick(f.choices.everything)
local t = EverlootDB.toggles
assert(t.window and t.gold and t.roster and t.guild and t.auctions, 'every feature back on')
assert(EverlootDB.minimapButton == true and EverlootDB.tooltip == 'full' and EverlootDB.scanPrompt == true, 'tooltip, button and reminder back')
assert(t.buttons == false, 'the button drawer stays its own choice')
assert(f.done.shown and f.reload.shown, 'a reload is offered')
""")

# Everything on a new install changes nothing, so no reload is offered.
lua = fresh(SETTINGS + TIMERS, window=True)
lua.execute("""
local O = Everloot.Options
O.AskSetup()
local f = O.setup
f.choices.everything.scripts.OnClick(f.choices.everything)
assert(not f.shown and reloads == 0 and said('every feature on'), 'nothing to reload; the chooser closes')
assert(O.prompt == nil, 'player names are already on, so they are not asked')
""")

# An upgraded install is asked too; Choose myself keeps every switch and opens the settings.
lua = fresh(SETTINGS + TIMERS, saved="{ installId = 'abcd-1234', toggles = { window = false, gold = false }, tooltip = 'compact', records = {} }", window=True)
lua.execute("""
local O = Everloot.Options
assert(O.askFrame, 'an upgraded install is asked too')
O.askFrame.onEvent(O.askFrame, 'PLAYER_ENTERING_WORLD')
runTimers()
local f = O.setup
f.choices.choose.scripts.OnClick(f.choices.choose)
assert(EverlootDB.setupAsked == true and not f.shown, 'Choose myself answers it')
assert(EverlootDB.toggles.window == false and EverlootDB.toggles.gold == false and EverlootDB.tooltip == 'compact', 'every switch kept')
assert(opened ~= nil, 'the settings open')
""")

# Without the window's file: the game's dialog and a plain title.
lua = fresh(TIMERS)
lua.execute("""
local O = Everloot.Options
O.AskSetup()
assert(O.setup.shown and O.setup.backdrop.bgFile == 'Interface\\\\DialogFrame\\\\UI-DialogBox-Background', "the game's dialog")
assert(O.setup.title.text == 'Everloot: features')
""")

# --- Turning off a row that deletes rows asks first when the click comes from the page ---
POPUP = """
StaticPopupDialogs = {}
shown = nil
StaticPopup_Show = function(which, ...) shown = { which, ... }; return {} end
"""
lua = fresh(POPUP + SETTINGS)
lua.execute("""
local O = Everloot.Options
local byKey = {}
for _, box in ipairs(O.page.boxes) do byKey[box.row.key] = box end
local function census5()
  EverlootDB.records.census_seen = { {}, {}, {}, {}, {} }
  EverlootDB.toggles.census = true
  shown = nil
end
local dialog = StaticPopupDialogs.EVERLOOT_TURN_OFF
assert(dialog and dialog.timeout == 0 and dialog.whileDead == 1 and dialog.hideOnEscape == 1, 'the dialog is registered')
assert(string.find(dialog.text, 'Turn off %s and delete %d recorded rows?', 1, true))

-- Unticking asks, and deletes nothing yet.
census5()
byKey.census.checked = false
byKey.census.scripts.OnClick(byKey.census)
assert(shown and shown[1] == 'EVERLOOT_TURN_OFF' and shown[2] == 'Census' and shown[3] == 5, 'asks with the label and the row count')
assert(#EverlootDB.records.census_seen == 5 and EverlootDB.toggles.census == true, 'nothing is deleted before the answer')
assert(dialog.text == 'Turn off %s and delete %d recorded rows? They have not necessarily been uploaded.', 'census rows upload: ' .. dialog.text)
assert(byKey.census.checked, 'the switch stays ticked while the question is open')
-- Cancel leaves the rows and the tick.
byKey.census.checked = false
dialog.OnCancel()
assert(#EverlootDB.records.census_seen == 5 and EverlootDB.toggles.census == true and byKey.census.checked, 'cancel keeps rows and re-ticks')
-- Accept deletes and sets the toggle.
byKey.census.checked = false
byKey.census.scripts.OnClick(byKey.census)
dialog.OnAccept()
assert(EverlootDB.toggles.census == false and EverlootDB.records.census_seen == nil, 'accept turns it off and deletes the rows')
assert(not byKey.census.checked)

-- No rows: no question, the command runs.
EverlootDB.records.census_seen = nil
EverlootDB.toggles.census = true
shown = nil
byKey.census.checked = false
byKey.census.scripts.OnClick(byKey.census)
assert(shown == nil and EverlootDB.toggles.census == false, 'with no rows it turns off without asking')

-- Turning on never asks.
shown = nil
byKey.census.checked = true
byKey.census.scripts.OnClick(byKey.census)
assert(shown == nil and EverlootDB.toggles.census == true)

-- The slash command stays direct.
census5()
SlashCmdList.EVERLOOT('census off')
assert(shown == nil and EverlootDB.records.census_seen == nil and EverlootDB.toggles.census == false, 'the slash command deletes without a question')

-- Rows without a deleting command are unchanged.
byKey.gold.checked = false
byKey.gold.scripts.OnClick(byKey.gold)
byKey.scanPrompt.checked = false
byKey.scanPrompt.scripts.OnClick(byKey.scanPrompt)
assert(shown == nil and EverlootDB.toggles.gold == false and EverlootDB.scanPrompt == false)

-- Gold deletes only wealth_owned, which never leaves the computer: the question does not talk about uploads.
EverlootDB.toggles.gold = true
EverlootDB.records.wealth_owned = { {}, {} }
byKey.gold.checked = false
byKey.gold.scripts.OnClick(byKey.gold)
assert(shown and shown[1] == 'EVERLOOT_TURN_OFF' and shown[3] == 2, 'the gold switch asks')
assert(dialog.text == 'Turn off %s and delete %d recorded rows?', 'local-only rows were never to be uploaded: ' .. dialog.text)
dialog.OnCancel()
-- Completion deletes uploaded catalogs as well as local-only rows: the sentence stays.
EverlootDB.records.lockout_owned = { {} }
EverlootDB.toggles.completion = true
shown = nil
byKey.completion.checked = false
byKey.completion.scripts.OnClick(byKey.completion)
assert(shown and dialog.text:find('not necessarily been uploaded', 1, true), dialog.text)
dialog.OnCancel()

-- The other deleting rows count their own kinds.
EverlootDB.records.addon_seen = { {}, {} }
EverlootDB.toggles.addons = true
byKey.addons.checked = false
byKey.addons.scripts.OnClick(byKey.addons)
assert(shown and shown[2] == 'Installed addon list' and shown[3] == 2 and #EverlootDB.records.addon_seen == 2)
dialog.OnCancel()
shown = nil
EverlootDB.records.player_seen, EverlootDB.records.guild_kill = { {} }, { {}, {} }
EverlootDB.toggles.players = true
byKey.players.checked = false
byKey.players.scripts.OnClick(byKey.players)
assert(shown and shown[3] == 3, 'players counts player rows and guild kills')
dialog.OnCancel()
shown = nil
EverlootDB.records.title_owned, EverlootDB.records.lockout_owned = { {} }, { {} }
EverlootDB.toggles.completion = true
byKey.completion.checked = false
byKey.completion.scripts.OnClick(byKey.completion)
assert(shown and shown[3] == 2, 'completion counts every kind it deletes')
""")

# A client without the popup function runs the command directly, as before.
lua = fresh(SETTINGS)
lua.execute("""
local O = Everloot.Options
local census
for _, box in ipairs(O.page.boxes) do if box.row.key == 'census' then census = box end end
EverlootDB.records.census_seen = { {}, {} }
census.checked = false
census.scripts.OnClick(census)
assert(EverlootDB.toggles.census == false and EverlootDB.records.census_seen == nil, 'no StaticPopup: the command runs')
""")

# Every populated record kind is counted, including future kinds, and the mode cycles without changing switches.
lua = fresh(SETTINGS, window=True)
lua.execute("""
local O = Everloot.Options
EverlootDB.records.guild_kill = { {}, {} }
EverlootDB.records.future_kind = { {} }
O.page:Show()
local lines = {}
for _, line in ipairs(O.page.added) do if line.shown ~= false then lines[#lines + 1] = line.text end end
local text = table.concat(lines, '|')
assert(text:find('Guild kills: 2', 1, true) and text:find('future_kind: 1', 1, true), 'every populated kind is counted: ' .. text)
EverlootDB.records.future_kind = {}
O.Refresh()
for _, line in ipairs(O.page.added) do assert(line.shown == false or not line.text:find('future_kind', 1, true), 'empty kinds disappear') end
local mode, world
for _, box in ipairs(O.page.boxes) do
  if box.row.key == 'tooltip' then mode = box end
  if box.row.key == 'openworld' then world = box end
end
assert(world.description.text:find('stats on the item tooltips', 1, true), 'World names item facts')
assert(mode and mode.text == 'Full', 'the default tooltip mode is full')
mode.scripts.OnClick(mode)
assert(EverlootDB.tooltip == 'compact' and mode.text == 'Compact', 'one click selects compact')
mode.scripts.OnClick(mode)
assert(EverlootDB.tooltip == 'off' and mode.text == 'Off', 'next click selects off')
mode.scripts.OnClick(mode)
assert(EverlootDB.tooltip == 'full' and mode.text == 'Full', 'next click selects full')
assert(EverlootDB.tooltipMarket == nil and EverlootDB.tooltipSources == nil, 'the individual switches keep their values')
""")

# Profit in the profession window: one switch per character, live. While CraftProfit is loaded a character that never
# chose starts off; an explicit choice wins over that; the Everloot window off (Collect data only) wins over both.
lua = fresh(SETTINGS)
lua.execute("""
local O = Everloot.Options
guid = 'Player-1-0000AAAA'
UnitGUID = function() return guid end
UnitClass = function() return 'Mage', 'MAGE' end
UnitLevel = function() return 30 end
local row
for _, r in ipairs(O.ROWS) do if r.key == 'nativeCrafting' then row = r end end
assert(row and row.group == 'helpers' and row.live, 'a live switch on the Helpers page')
assert(row.text:find('CraftProfit', 1, true) and row.text:find('This character only', 1, true)
  and row.text:find('Collect data only', 1, true), row.text)
assert(O.IsOn(row) and O.NativeCrafting() == true and select(2, O.NativeCrafting()) == 'default')
C_AddOns = { IsAddOnLoaded = function(name) return name == 'CraftProfit' end }
assert(not O.IsOn(row) and O.NativeCrafting() == false and select(2, O.NativeCrafting()) == 'craftprofit',
  'CraftProfit loaded: off until this character chooses')
local box
for _, b in ipairs(O.Boxes()) do if b.row.key == 'nativeCrafting' then box = b end end
O.Refresh()
assert(box and not box.checked, 'the switch shows the detection default')
box.checked = true
box.scripts.OnClick(box)
assert(O.IsOn(row) and box.checked and O.NativeCrafting() == true and select(2, O.NativeCrafting()) == 'chosen',
  'the explicit choice wins over detection')
assert(not O.changed, 'applies at once, without a reload')
-- "Turn off here" in the profession window updates an open Options page.
O.SetNativeCrafting(false)
assert(not box.checked, 'the switch follows a choice made in the profession window')
O.SetNativeCrafting(true)
assert(box.checked)
assert(type(EverlootDB.nativeCrafting) == 'table' and not tostring(next(EverlootDB.nativeCrafting)):find('Player', 1, true),
  'saved under the opaque character key, never the GUID')
guid = 'Player-1-0000BBBB'
assert(not O.IsOn(row) and select(2, O.NativeCrafting()) == 'craftprofit', 'another character keeps its own default')
guid = 'Player-1-0000AAAA'
EverlootDB.toggles.window = false
assert(O.NativeCrafting() == false and select(2, O.NativeCrafting()) == 'recorder', 'Collect data only wins')
assert(O.IsOn(row), "the switch still shows the character's own choice")
EverlootDB.toggles.window = nil
box.checked = false
box.scripts.OnClick(box)
assert(EverlootDB.nativeCrafting[Everloot.CharacterKey()] == false and select(2, O.NativeCrafting()) == 'chosen')
C_AddOns = nil
assert(not O.IsOn(row) and O.NativeCrafting() == false, 'an explicit off stays off without CraftProfit')
""")

# The crafting price source (crafting_sources.lua): Everloot, and nothing saved, while that module is not loaded; then
# only the source name and the fallback switch are saved, and the button text says both.
lua = fresh(SETTINGS)
lua.execute("""
local O = Everloot.Options
assert(O.CraftSource() == 'everloot' and select(2, O.CraftSource()) == false and O.CraftSourceText() == 'Prices: Everloot')
O.SetCraftSource('tsm', true)
assert(EverlootDB.craftSource == nil and O.CraftSource() == 'everloot', 'nothing saved without the price sources module')
""")
lua.execute((root / "modules" / "crafting_sources.lua").read_text(encoding="utf-8"))
lua.execute("""
local O = Everloot.Options
O.SetCraftSource('tsm', true)
assert(O.CraftSource() == 'tsm' and select(2, O.CraftSource()) == true and O.CraftSourceText() == 'Prices: TSM, else Everloot')
local n = 0
for k in pairs(EverlootDB.craftSource) do n = n + 1; assert(k == 'name' or k == 'fallback', k) end
assert(n == 2 and EverlootDB.craftSource.name == 'tsm' and EverlootDB.craftSource.fallback == true)
assert(O.NextCraftSource() == 'everloot' and O.CraftSourceText() == 'Prices: Everloot', 'after TSM with fallback: Everloot')
O.SetCraftSource('auctionator', false)
assert(O.CraftSourceText() == 'Prices: Auctionator')
EverlootDB.craftSource = { name = 'CraftProfit', fallback = true }
assert(O.CraftSource() == 'everloot' and select(2, O.CraftSource()) == false, 'an unknown saved source reads as Everloot')
""")

print("Lua 5.1 options: Settings API, interface options or a window; one switch per module; command rows run their command; every switch inside a scrolling list at any width; native headings/fonts on both Options APIs, complete fallback on a refused child; Reload now; the feature chooser (Everything, Collect data only, Choose myself) asked once per install before player names, and again by /everloot setup; player names asked once, after the loading screen and out of combat")
