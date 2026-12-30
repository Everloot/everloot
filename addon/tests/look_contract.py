"""Run with: python addon/tests/look_contract.py (needs lupa)

The shared look of the Everloot window (addon/modules/look.lua). The colours and sizes below are the approved ones,
written out a second time on purpose: a value that changes by accident fails here. Then every part in every state:
button, tab, row, card, text, progress bar and the marks and lines of a chain. Only the Attunements page
(attunements_contract.py) is built from the parts, so apart from that page and the combat log icon
(combat_log_icon_contract.py) the window must be the same with and without the file.
"""
import window_world
from window_world import API, fresh, root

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

# A card to click: gold for the one to do now, green for the one the page shows, and the hover of a row.
lua = world()
lua.execute("""
local card = L.CardButton(parent, 330, 38)
local function edges() return hex(card.edges[1].color) end
is(fillOf(card) .. ' ' .. edges(), '1f2225 3a3b35', 'at rest')
card:SetCurrent(true)
is(fillOf(card) .. ' ' .. edges(), '1f2225 f0c75a', 'the one to do now')
card:SetSelected(true)
is(fillOf(card) .. ' ' .. edges(), '2c381b 9cf03a', 'the one the page shows')
card:SetSelected(false); card:SetCurrent(false)
local name, zone = card:AddText('label'), card:AddText('label', 'quiet')
name:SetWidth(40); zone:SetWidth(40)
name:SetText('A name far too long for its card'); zone:SetText('Zone')
is(zone.wrap, false, 'one line'); is(hex(zone.color), '949081', 'quiet at rest')
run(card, 'OnEnter')
is(fillOf(card) .. ' ' .. edges(), '2a2e31 f0c75a', 'under the mouse')
is(hex(zone.color), 'c9c3b0', 'quiet text is lit under the mouse')
is(table.concat(GameTooltip.lines, '|'), 'A name far too long for its card', 'a cut name shows in full')
run(card, 'OnLeave')
is(GameTooltip.shown, false, 'and goes'); is(fillOf(card), '1f2225', 'back at rest')

-- The five states of a step differ by shape, not only by colour.
local mark = L.StepMark(parent)
local function shape()
  local shown = {}
  for name, s in pairs(mark.shapes) do if s.shown then shown[#shown + 1] = name end end
  return table.concat(shown, ' ')
end
is(shape(), '', 'nothing before the page says')
for state, want in pairs({ complete = 'check', active = 'diamond', next = 'ring', blocked = 'square', unknown = '' }) do
  mark:SetState(state)
  is(shape(), want, state)
end
assert(not pcall(mark.SetState, mark, 'other'), 'an unknown state is an error')
is(#mark.shapes.square.edges, 4, 'the square is an outline')

-- Lines between cards: used again by the next drawing, and still seen at a small scale.
local page = CreateFrame('Frame')
local lines = L.Connectors(page)
lines:Begin(); lines:Add(10, -20, 30, false, 'done'); lines:Add(10, -50, 80, true, 'line'); lines:End()
local down, across = lines.list[1].texture, lines.list[2].texture
is(down.width .. 'x' .. down.height, '2x30', 'down'); is(across.width .. 'x' .. across.height, '80x2', 'across')
is(hex(down.color) .. ' ' .. hex(across.color), '7fb530 3a3b35', 'the colours')
is(down.points.TOPLEFT[2] .. ' ' .. down.points.TOPLEFT[3], '10 -20', 'the place')
lines:Begin(); lines:Add(0, 0, 60, true, 'line'); lines:End()
is(#lines.list, 2, 'no new line'); is(down.shown, true, 'the first is used again'); is(across.shown, false, 'the other is hidden')
is(down.width .. 'x' .. down.height, '60x2', 'and lies across now')
PixelUtil = { GetNearestPixelSize = function(units) return units * 1.5 end }
L.Refit()
is(down.width .. 'x' .. down.height, '60x3', 'a new scale changes the weight, not the length')

local icon = L.Icon(parent, 28)
is(icon.width .. 'x' .. icon.height, '28x28', 'an icon')

-- A plain frame shows its cut texts too, and only those.
local head = CreateFrame('Frame')
local long, short = L.Text(head, 'name'), L.Text(head, 'label')
long:SetWidth(30); short:SetWidth(300); long:SetText('A long chain name'); short:SetText('Short')
L.ShowCut(head, { long, short })
run(head, 'OnEnter')
is(GameTooltip.shown, true, 'it shows'); is(table.concat(GameTooltip.lines, '|'), 'A long chain name', 'the cut one')
run(head, 'OnLeave')
is(GameTooltip.shown, false, 'and goes')
""")

# The file loads right after the window, before the pages.
toc = (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()
assert toc.index("modules\\look.lua") == toc.index("modules\\window.lua") + 1, "look.lua follows window.lua"

# Every page but Attunements is the same with and without the file: the same widgets with the same colours, sizes, places and words.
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
local function missing()
  local note = Everloot.Window.frame.note
  return note.shown and tostring(note.text):find('did not load', 1, true) ~= nil
end
for _, item in ipairs(Everloot.Window.NAV) do
  if item.key ~= 'attunements' then
    Everloot.Window.Select(item.key)
    assert(not missing(), item.key .. ' has its real page')
  end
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
Everloot.Window.Select('attunements')
assert(missing() == (Everloot.Window.Look == nil), 'the Attunements page needs the shared look, and says so without it')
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
