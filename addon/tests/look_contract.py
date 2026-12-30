"""Run with: python addon/tests/look_contract.py (needs lupa)

The shared look of the Everloot window (addon/modules/look.lua). The colours and sizes below are the approved ones,
written out a second time on purpose: a value that changes by accident fails here. Then every part in every state:
button, tab, row, card, text and progress bar. Pages do not use the parts yet, so apart from the combat log icon
(combat_log_icon_contract.py) the window must be the same with and without the file.
"""
import window_world
from window_world import fresh, root

COLORS = {
    "page": "15171a", "card": "1f2225", "line": "3a3b35", "alternate": "1b1d20", "hover": "2a2e31",
    "buttonHover": "3b4045", "selected": "2c381b", "field": "0f1012", "text": "f4efdd", "second": "c9c3b0",
    "quiet": "949081", "heading": "f0c75a", "on": "9cf03a", "done": "7fb530", "doneMark": "3d5c1f",
    "main": "3f6a17", "progress": "d2a94a", "rested": "6f5f33", "track": "34362f", "edge": "7a6a4c",
    "warning": "f5b83d", "danger": "ff6b6b",
}
TEXT = {"label": 12, "body": 13, "title": 15, "name": 22, "big": 30}
SIZES = {
    "button": 24, "quietButton": 20, "tab": 25, "bar": 8, "thinBar": 5,
    "tableRow": 22, "itemRow": 24, "groupRow": 26, "tallRow": 40, "line": 1, "mark": 2,
}

# On top of the shared stub: what the parts need the game to do. A button the game has disabled gets no click, and
# hooks are kept by the script they belong to.
API = """
local Frame = getmetatable(CreateFrame('Frame'))
function Frame.HookScript(self, script, f)
  self.hooks[#self.hooks + 1] = f
  self.hooked = rawget(self, 'hooked') or {}
  self.hooked[script] = self.hooked[script] or {}
  table.insert(self.hooked[script], f)
end
function run(self, script, ...)
  if self.scripts[script] then self.scripts[script](self, ...) end
  for _, f in ipairs((rawget(self, 'hooked') or {})[script] or {}) do f(self, ...) end
end
function Frame.Disable(self) if not rawget(self, 'disabled') then self.disabled = true; run(self, 'OnDisable') end end
function Frame.Enable(self) if rawget(self, 'disabled') then self.disabled = false; run(self, 'OnEnable') end end
function Frame.SetEnabled(self, on) if on then self:Enable() else self:Disable() end end
function Frame.SetMotionScriptsWhileDisabled(self, on) self.motion = on end
function Frame.Click(self) if not rawget(self, 'disabled') then run(self, 'OnClick', 'LeftButton') end end
function Frame.SetFont(self, path, size) self.font, self.size = path, size; return true end
function Frame.SetShadowOffset(self, x, y) self.shadow = { x, y } end
function Frame.SetColorTexture(self, r, g, b, a) self.color = { r, g, b, a } end
function Frame.SetWordWrap(self, on) self.wrap = on end
function Frame.SetHeight(self, h) self.height = h end
function Frame.SetPoint(self, ...) self.point = { ... }; self.points = rawget(self, 'points') or {}; self.points[(...)] = { ... } end
function Frame.ClearAllPoints(self) self.points = {} end
function Frame.SetFontString(self, s) self.fontString = s end
function Frame.SetText(self, t) self.text = t; if rawget(self, 'fontString') then self.fontString.text = t end end
function Frame.IsTruncated(self) return #(rawget(self, 'text') or '') * 6 > self:GetWidth() end
function Frame.GetEffectiveScale() return scale end
scale = 1
GameTooltip = { lines = {}, shown = false,
  SetOwner = function(self, owner) self.owner, self.lines = owner, {} end,
  AddLine = function(self, t, r, g, b, wrap) assert(wrap, 'a long name wraps in the tooltip'); table.insert(self.lines, t) end,
  Show = function(self) self.shown = true end, Hide = function(self) self.shown = false end }

function hex(c)
  if not c then return 'none' end
  return string.format('%02x%02x%02x', math.floor(c[1] * 255 + 0.5), math.floor(c[2] * 255 + 0.5), math.floor(c[3] * 255 + 0.5))
end
function fillOf(part) return part.fill.shown and hex(part.fill.color) or 'none' end
function is(got, want, what) if got ~= want then error(what .. ': ' .. tostring(got) .. ', expected ' .. tostring(want), 2) end end
"""


def world():
    lua = fresh(api=API)
    lua.execute("L = Everloot.Window.Look; parent = CreateFrame('Frame')")
    return lua


# One place, and the approved values.
lua = world()
assert {k: lua.globals().hex(v) for k, v in lua.eval("L.COLORS").items()} == COLORS, "a colour changed"
assert all(c[4] == 1 for c in lua.eval("L.COLORS").values()), "the colours are solid"
assert dict(lua.eval("L.TEXT").items()) == TEXT, "a text size changed"
assert min(TEXT.values()) >= 12, "no text under 12"
assert dict(lua.eval("L.SIZES").items()) == SIZES, "a size changed"

# The parts use those values and no others: no second colour or path in the code.
source = (root / "modules" / "look.lua").read_text(encoding="utf-8")
code = "\n".join(line.split("--")[0] for line in source.splitlines())
for name, value in COLORS.items():
    assert code.count(value) == 1, f"{name} ({value}) is written once"
assert "Interface\\" not in code and "Fonts\\" not in code, "no picture file and no font of its own"
assert "RegisterEvent" not in code and "EverlootDB" not in code and ":Store(" not in code, "it records nothing"

# Text: size, colour, shadow, the client's font.
lua.execute("""
for name, size in pairs(L.TEXT) do
  local s = L.Text(parent, name, 'heading')
  is(s.size, size, name); is(hex(s.color), 'f0c75a', name)
  is(s.shadow[1], 1, 'shadow'); is(s.shadow[2], -1, 'shadow')
  assert(rawget(s, 'wrap') ~= false, 'plain text wraps when the page gives it a width')
end
is(hex(L.Text(parent, 'body').color), 'f4efdd', 'normal text')
is(L.Text(parent, 'body', nil, true).font, Everloot.Window.NARROW, 'numbers use the number font')
assert(not pcall(L.Text, parent, 'tiny'), 'only the five sizes')
assert(not pcall(L.Text, parent, 'body', 'purple'), 'only the named colours')
""")
cyrillic = fresh(api=API + """
STANDARD_TEXT_FONT = 'Fonts\\\\FRIZQT___CYR.TTF'
NumberFontNormal = { GetFont = function() return 'Fonts\\\\ARIALN_CYR.TTF' end }
""")
cyrillic.execute("""
local L, parent = Everloot.Window.Look, CreateFrame('Frame')
is(L.Text(parent, 'body').font, 'Fonts\\\\FRIZQT___CYR.TTF', 'the font the client sets for its language')
is(L.Text(parent, 'body', nil, true).font, 'Fonts\\\\ARIALN_CYR.TTF', 'and its number font')
is(L.Button(parent, 'x', 90).label.font, 'Fonts\\\\FRIZQT___CYR.TTF', 'also on a button')
""")

# Card.
lua.execute("""
local card = L.Card(parent, 200, 80)
is(card.width, 200, 'card'); is(card.height, 80, 'card')
is(fillOf(card), '1f2225', 'card fill'); is(#card.edges, 4, 'card edges')
for _, e in ipairs(card.edges) do is(hex(e.color), '3a3b35', 'card line') end
""")

# Button: every kind in every state. The states win in this order: off, selected, mouse over, rest.
lua.execute("""
local WANT = { -- fill, edge, text
  normal = { rest = { '2a2e31', '7a6a4c', 'f4efdd' }, over = { '3b4045', 'f0c75a', 'f4efdd' }, selected = { '2c381b', '9cf03a', 'f4efdd' } },
  main = { rest = { '3f6a17', '9cf03a', 'f4efdd' }, over = { '3f6a17', 'f0c75a', 'f4efdd' }, selected = { '2c381b', '9cf03a', 'f4efdd' } },
  quiet = { rest = { 'none', '3a3b35', 'c9c3b0' }, over = { '2a2e31', 'f0c75a', 'f4efdd' }, selected = { '2c381b', '3a3b35', 'f4efdd' } },
}
local OFF = { '1b1d20', '3a3b35', '949081' }
local function looks(b, want, what)
  is(fillOf(b), want[1], what .. ' fill')
  is(#b.edges, 4, what .. ' edges')
  for _, e in ipairs(b.edges) do is(hex(e.color), want[2], what .. ' edge') end
  is(hex(b.label.color), want[3], what .. ' text')
end
for style, want in pairs(WANT) do
  local b = L.Button(parent, 'Go', 90, style)
  local clicks = 0
  b:SetScript('OnClick', function() clicks = clicks + 1 end)
  is(b.height, style == 'quiet' and 20 or 24, style .. ' height')
  is(b.label.size, style == 'quiet' and 12 or 13, style .. ' text size')
  is(b.text, 'Go', style)
  looks(b, want.rest, style .. ' at rest')
  run(b, 'OnEnter'); looks(b, want.over, style .. ' mouse over')
  is(b.selected, false, 'mouse over does not select')
  b:SetSelected(true); looks(b, want.selected, style .. ' selected, mouse over')
  run(b, 'OnLeave'); looks(b, want.selected, style .. ' selected')
  is(b.over, false, 'selected is not mouse over')
  b:Click(); is(clicks, 1, style .. ' is clickable')
  -- Off, whatever else it is: one look, no green, no click.
  b:Disable(); looks(b, OFF, style .. ' off, selected')
  b:Click(); is(clicks, 1, style .. ' off is not clicked')
  b:SetSelected(false); looks(b, OFF, style .. ' off')
  run(b, 'OnEnter'); looks(b, OFF, style .. ' off, mouse over')
  -- Back on under the mouse, then hidden there: the next time it shows, it is at rest.
  b:Enable(); looks(b, want.over, style .. ' on again, mouse over')
  b:Click(); is(clicks, 2, style .. ' is clickable again')
  run(b, 'OnHide'); looks(b, want.rest, style .. ' hidden under the mouse')
end
is(L.Button(parent, 'Go', 90).style, 'normal', 'the plain button is the default')
assert(not pcall(L.Button, parent, 'Go', 90, 'loud'), 'only the three kinds')
""")

# Tabs.
lua.execute("""
local picked = {}
local strip = L.Tabs(parent, 300, { { 'a', 'First', 80 }, { 'b', 'Second', 90 }, { 'c', 'Third', 70 } },
  function(key) picked[#picked + 1] = key end)
is(strip.height, 25, 'tabs'); is(hex(strip.line.color), '3a3b35', 'line under all'); is(strip.line.height, 1, 'line under all')
local a, b, c = strip.tabs.a, strip.tabs.b, strip.tabs.c
is(a.points.TOPLEFT[2], 0, 'first'); is(b.points.TOPLEFT[2], 80, 'second'); is(c.points.TOPLEFT[2], 170, 'third')
local function looks(tab, fill, words, line, what)
  is(fillOf(tab), fill, what .. ' fill'); is(hex(tab.label.color), words, what .. ' text'); is(tab.mark.shown, line, what .. ' green line')
end
is(a.height, 25, 'tab'); is(a.label.size, 13, 'tab text'); is(a.mark.height, 2, 'green line'); is(hex(a.mark.color), '9cf03a', 'green line')
strip:Select('a')
is(#picked, 0, 'the page selecting a tab is not a click')
looks(a, '2c381b', 'f4efdd', true, 'selected'); looks(b, 'none', 'c9c3b0', false, 'at rest')
run(b, 'OnEnter'); looks(b, '2a2e31', 'f4efdd', false, 'mouse over')
run(a, 'OnEnter'); looks(a, '2c381b', 'f4efdd', true, 'selected, mouse over'); run(a, 'OnLeave')
b:Click(); run(b, 'OnLeave')
looks(b, '2c381b', 'f4efdd', true, 'clicked'); looks(a, 'none', 'c9c3b0', false, 'the one before it')
b:Click(); is(table.concat(picked, ','), 'b', 'one call for the tab picked, none for clicking it again')
c:Disable(); c:Click(); run(c, 'OnEnter')
looks(c, 'none', '949081', false, 'off'); is(strip.selected, 'b', 'an off tab is not picked')
strip:Select('c'); looks(c, 'none', '949081', false, 'off and selected')
""")

# Rows.
lua.execute("""
for kind, height in pairs({ table = 22, item = 24, group = 26, tall = 40 }) do
  for _, alternate in ipairs({ false, true }) do
    local row = L.Row(parent, 300, kind, alternate)
    local name, quiet, class = row:AddText('body'), row:AddText('label', 'quiet'), row:AddText('body')
    class:SetTextColor(1, 0, 0)
    local function looks(fill, words, line, what)
      what = kind .. ' ' .. what
      is(fillOf(row), fill, what .. ' fill'); is(row.mark.shown, line, what .. ' green line')
      is(hex(quiet.color), words, what .. ' quiet text')
      is(hex(name.color), 'f4efdd', what .. ' name'); is(hex(class.color), 'ff0000', what .. ' keeps a colour the page gave')
    end
    local rest = alternate and '1b1d20' or 'none'
    is(row.height, height, kind); is(row.mark.width, 2, 'green line'); is(hex(row.mark.color), '9cf03a', 'green line')
    assert(row.mark.points.TOPLEFT and row.mark.points.BOTTOMLEFT, 'the green line is at the left')
    looks(rest, '949081', false, 'at rest')
    run(row, 'OnEnter'); looks('2a2e31', 'c9c3b0', false, 'mouse over')
    row:SetSelected(true); looks('2c381b', 'c9c3b0', true, 'selected, mouse over')
    run(row, 'OnLeave'); looks('2c381b', 'c9c3b0', true, 'selected')
    is(hex(row:AddText('label', 'quiet').color), 'c9c3b0', 'quiet text added to a selected row')
    row:SetSelected(false); looks(rest, '949081', false, 'at rest again')
  end
end
assert(not pcall(L.Row, parent, 300, 'huge'), 'only the four rows')
""")

# Names too long for their place show in full on hover, also on an off button; others open no tooltip.
lua.execute("""
local long = 'Archmage Someone of the Very Long Name'
local row = L.Row(parent, 300, 'item')
local name, where = row:AddText('body'), row:AddText('label', 'quiet')
is(name.wrap, false, 'a row keeps its height')
name:SetWidth(120); where:SetWidth(120); name:SetText('Short'); where:SetText('Here')
run(row, 'OnEnter'); is(GameTooltip.shown, false, 'nothing is cut'); run(row, 'OnLeave')
name:SetText(long); run(row, 'OnEnter')
is(GameTooltip.owner, row, 'tooltip'); is(table.concat(GameTooltip.lines, '|'), long, 'only the cut text'); is(GameTooltip.shown, true, 'tooltip')
run(row, 'OnLeave'); is(GameTooltip.shown, false, 'gone with the mouse')
name:Hide(); run(row, 'OnEnter'); is(GameTooltip.shown, false, 'a hidden text is not told'); run(row, 'OnLeave')
local b = L.Button(parent, long, 90)
b.label:SetWidth(82); b:Disable()
is(b.motion, true, 'the game tells an off button about the mouse')
run(b, 'OnEnter'); is(GameTooltip.lines[1], long, 'off button'); run(b, 'OnHide'); is(GameTooltip.shown, false, 'gone with the button')
-- Another tooltip on screen is not ours to close.
local short = L.Button(parent, 'Go', 90); short.label:SetWidth(82)
run(short, 'OnEnter'); GameTooltip:Show(); run(short, 'OnLeave'); is(GameTooltip.shown, true, 'left alone')
""")

# Progress bar.
lua.execute("""
local bar = L.Bar(parent, 200)
is(bar.height, 8, 'bar'); is(L.Bar(parent, 200, true).height, 5, 'thin bar')
is(hex(bar.track.color), '34362f', 'track'); is(hex(bar.rested.color), '6f5f33', 'rested'); is(hex(bar.tick.color), 'f4efdd', 'tick'); is(bar.tick.width, 1, 'tick')
local function looks(fill, width, rested, what)
  is(bar.fill.shown and hex(bar.fill.color) or 'none', fill, what)
  if width then is(bar.fill.width, width, what .. ' width') end
  is(bar.rested.shown, rested ~= nil, what .. ' rested'); is(bar.tick.shown, rested ~= nil, what .. ' tick')
  if rested then is(bar.rested.width, rested, what .. ' rested width') end
end
looks('none', nil, nil, 'before a value')
bar:SetProgress(50, 100); looks('d2a94a', 100, nil, 'running')
bar:SetProgress(50, 100, 25); looks('d2a94a', 100, 150, 'rested'); is(bar.tick.points.TOPLEFT[2], 150, 'tick at the end of the rested part')
bar:SetProgress(90, 100, 50); looks('d2a94a', 180, 200, 'rested past the end'); is(bar.tick.points.TOPLEFT[2], 199, 'tick stays on the bar')
bar:SetProgress(50, 100, 0); looks('d2a94a', 100, nil, 'nothing rested')
bar:SetProgress(50, 100, -5); looks('d2a94a', 100, nil, 'rested below zero')
bar:SetProgress(0, 100, 10); looks('none', nil, 20, 'rested only')
bar:SetProgress(100, 100, 25); looks('7fb530', 200, nil, 'done')
bar:SetProgress(120, 100); looks('7fb530', 200, nil, 'over the top')
bar:SetProgress(99.9, 100); is(hex(bar.fill.color), 'd2a94a', 'almost is not done')
bar:SetProgress(-5, 100); looks('none', nil, nil, 'below zero')
bar:SetProgress(nil, nil); looks('none', nil, nil, 'no value is not done')
bar:SetProgress(5, 0); looks('none', nil, nil, 'no max is not done')
bar:SetProgress(50, 100); bar:SetWidth(100); run(bar, 'OnSizeChanged'); is(bar.fill.width, 50, 'follows its own width')
""")

# Lines stay at least their number of screen pixels at the smallest scale, on show and while the window is resized.
lua.execute("""
PixelUtil = { GetNearestPixelSize = function(units, s, least) return math.max(math.floor(units * s + 0.5), least) / s end }
local card, row = L.Card(parent, 200, 80), L.Row(parent, 300, 'item')
is(card.edges[1].height, 1, 'normal size'); is(card.edges[3].width, 1, 'normal size'); is(row.mark.width, 2, 'normal size')
scale = 0.4
run(card, 'OnShow'); is(card.edges[1].height, 2.5, 'one pixel at 0.4'); is(card.edges[3].width, 2.5, 'one pixel at 0.4')
L.Refit(); is(row.mark.width, 5, 'two pixels at 0.4')
scale = 1
local full = L.Bar(parent, 200); full:SetProgress(90, 100, 50)
is(full.tick.points.TOPLEFT[2] + full.tick.width, 200, 'the tick ends on the bar')
scale = 0.75; L.Refit()
assert(full.tick.width > 1, 'the tick is wider at a small scale')
is(full.tick.points.TOPLEFT[2] + full.tick.width, 200, 'the wider tick still ends on the bar')
PixelUtil = nil; L.Refit(); is(row.mark.width, 2, 'without the helper a line keeps its units')
scale = 1
""")

# Both ways the open window changes its scale refit a part that stays visible: opening it again, and its grip.
lua = fresh(api=API)
lua.execute("""
local U = Everloot.Window
PixelUtil = { GetNearestPixelSize = function(units, s, least) return math.max(math.floor(units * s + 0.5), least) / s end }
assert(U.Open('home'))
local f = U.frame
local windowScale = 1
f.SetScale = function(_, s) windowScale = s end
f.GetScale = function() return windowScale end
local card = U.Look.Card(f, 200, 80)
card.GetEffectiveScale = function() return windowScale end
EverlootDB.windowScale = 0.75
assert(U.Open('home'))
assert(windowScale == 0.75, 'the window opens again at its smaller scale')
assert(math.abs(card.edges[1].height - 1 / 0.75) < 1e-9, 'opening again refits the lines')
f.grip.scripts.OnMouseDown(f.grip, 'RightButton')
assert(windowScale == 1 and card.edges[1].height == 1, 'the grip refits the lines')
""")

# The file loads right after the window, before the pages.
toc = (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()
assert toc.index("modules\\look.lua") == toc.index("modules\\window.lua") + 1, "look.lua follows window.lua"

# Every page is the same with and without the file: the same widgets with the same colours, sizes, places and words.
# Only the combat log icon, which the window builds from a part, is left out with everything on it.
OWNERS = """
local Frame = getmetatable(CreateFrame('Frame'))
for _, make in ipairs({ 'CreateTexture', 'CreateFontString' }) do
  local plain = Frame[make]
  Frame[make] = function(self) local made = plain(self); made.owner = self; return made end
end
"""
DUMP = """
Everloot.Window.Open('home')
assert(Everloot.Window.frame and Everloot.Window.frame:IsShown(), 'the window opens')
for _, item in ipairs(Everloot.Window.NAV) do
  Everloot.Window.Select(item.key)
  local note = Everloot.Window.frame.note
  assert(not (note.shown and tostring(note.text):find('did not load', 1, true)), item.key .. ' has its real page')
end
assert(Everloot.Window.frame:IsShown(), 'every page builds')
local out = {}
local function show(v)
  if type(v) ~= 'table' then return type(v) == 'function' and 'function' or tostring(v) end
  if rawget(v, 'kind') then return 'widget' end
  local t = {}
  for i = 1, #v do t[i] = show(v[i]) end
  return '{' .. table.concat(t, ',') .. '}'
end
local icon = Everloot.Window.frame.combatLogButton
for _, f in ipairs(created) do if f ~= icon and rawget(f, 'owner') ~= icon then
  local keys = {}
  for _, k in ipairs({ 'kind', 'width', 'height', 'shown', 'text', 'font', 'size', 'color', 'path', 'point' }) do
    keys[#keys + 1] = k .. '=' .. show(rawget(f, k))
  end
  for script in pairs(f.scripts) do keys[#keys + 1] = script end
  table.sort(keys)
  out[#out + 1] = table.concat(keys, ' ')
end end
dump = table.concat(out, '\\n')
"""


def pages():
    lua = fresh("{ installId = 'abcd-1234' }", api=API + OWNERS, extra=("modules/attunement_data.lua", "modules/attunements.lua"))
    lua.execute(DUMP)
    return lua.eval("dump"), lua.eval("Everloot.Window.Look ~= nil")


window_world.AFTER.append("modules/view_attunements.lua")
with_look, loaded = pages()
window_world.AFTER.remove("modules/look.lua")
without_look, still = pages()
assert loaded and not still
assert with_look.count("\n") > 200, "the pages were built"
assert with_look == without_look, "a page changed because look.lua is loaded"
print("look contract PASS: the approved colours and sizes, every part in every state, and the pages as they were")
