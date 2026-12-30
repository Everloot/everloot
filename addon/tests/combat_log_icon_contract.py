"""Run with: python addon/tests/combat_log_icon_contract.py (needs lupa)

The marks of the window's new look (addon/media/marks.tga, named in addon/modules/look.lua) and the first thing that
uses them: the combat log icon beside the window's close button. Every name must point to the cell that holds its shape.
The icon is tried in its four states against the real dungeon recording module: a run that pauses, one that goes on, a
raid, another addon's log, a game that does not answer, and what the hover and the click do in each.
"""
import struct
from window_world import fresh, root

# --- The picture file: every named cell holds the shape its name says, and the other cells are empty ---
raw = (root / "media" / "marks.tga").read_bytes()
id_len, cmap, kind, _, _, _, _, _, width, height, depth, desc = struct.unpack("<BBBHHBHHHHBB", raw[:18])
assert (kind, cmap, depth, desc & 0x0F, width, height) == (2, 0, 32, 8, 256, 64), "an uncompressed 32-bit picture, both sides a power of two"
assert desc & 0x20, "stored with its first row at the top"
assert len(raw) >= 18 + id_len + width * height * 4
assert sorted(p.name for p in (root / "media").iterdir()) == ["crest.tga", "marks.tga"], "no other picture file"


def cell(n):
    """The cell's shape as 32 rows of True and False."""
    left, top = n % 8 * 32, n // 8 * 32
    return [[raw[18 + id_len + ((top + y) * width + left + x) * 4 + 3] >= 128 for x in range(32)] for y in range(32)]


def measure(n):
    rows = cell(n)
    wide = [sum(r) for r in rows]
    tall = [sum(c) for c in zip(*rows)]
    ys, xs = [y for y, w in enumerate(wide) if w], [x for x, h in enumerate(tall) if h]
    return {"w": xs[-1] - xs[0] + 1, "h": ys[-1] - ys[0] + 1, "middle": rows[16][16],
            "top": wide[ys[0]], "bottom": wide[ys[-1]], "left": tall[xs[0]], "right": tall[xs[-1]], "area": sum(wide)}


SHAPES = {
    "check": lambda m: m["w"] > m["h"] and m["area"] < 0.5 * m["w"] * m["h"],
    "closed": lambda m: m["h"] > m["w"] and m["left"] > 3 * m["right"],
    "open": lambda m: m["w"] > m["h"] and m["top"] > 3 * m["bottom"],
    "sortedUp": lambda m: m["w"] > m["h"] and m["bottom"] > 3 * m["top"],
    "ring": lambda m: m["w"] == m["h"] and not m["middle"],
    "diamond": lambda m: m["w"] == m["h"] and m["middle"] and m["area"] < 0.6 * m["w"] * m["h"],
    "page": lambda m: m["h"] > m["w"] and m["area"] > 0.4 * m["w"] * m["h"] and m["left"] > 0.5 * m["h"] and m["bottom"] > 0.5 * m["w"],
    "dot": lambda m: m["w"] == m["h"] and m["middle"] and 0.7 * m["w"] * m["h"] < m["area"] < 0.9 * m["w"] * m["h"],
}
MARKS = {  # name: cell, box, second box
    "check": (0, 12, None), "closed": (1, 14, None), "open": (2, 14, None), "sortedUp": (3, 14, None),
    "ring": (4, 16, 10), "diamond": (5, 18, 12), "page": (6, 16, None), "dot": (7, 10, None),
}

API = r"""
local Frame = getmetatable(CreateFrame('Frame'))
-- Textures remember their owner, and keep what the marks set.
local plain = Frame.CreateTexture
function Frame.CreateTexture(self, _, layer) local t = plain(self); t.parent, t.layer = self, layer; return t end
function Frame.SetTexCoord(self, ...) self.coords = { ... } end
function Frame.SetVertexColor(self, r, g, b) self.color = { r, g, b } end
function Frame.SetColorTexture(self, r, g, b) self.color = { r, g, b } end
function Frame.SetRotation(self, angle) self.angle = angle end
function Frame.SetHeight(self, h) self.height = h end
GameTooltip = { lines = {}, shown = false,
  SetOwner = function(self, owner) self.owner, self.lines = owner, {} end,
  AddLine = function(self, t, r, g, b, wrap) assert(wrap, 'long hints wrap'); table.insert(self.lines, t) end,
  Show = function(self) self.shown = true end, Hide = function(self) self.shown = false end }
function hex(c)
  return string.format('%02x%02x%02x', math.floor(c[1] * 255 + 0.5), math.floor(c[2] * 255 + 0.5), math.floor(c[3] * 255 + 0.5))
end
function is(got, want, what) if got ~= want then error(what .. ': ' .. tostring(got) .. ', expected ' .. tostring(want), 2) end end

-- The game's log and dungeons, as in dungeon_recording_contract.py.
now = 1796695200
log, advanced, refuse = false, true, false
changes = {}
LoggingCombat = function(value)
  if value ~= nil then changes[#changes + 1] = value; if not refuse then log = value end end
  return log
end
GetServerTime = function() return now end
UnitGUID = function() return 'Player-1-00ABCD' end
instance = 'none'
Minimap = CreateFrame('Frame', nil, UIParent)
function Minimap:IsObjectType(kind) return kind == 'Frame' end
IsInInstance = function() return instance ~= 'none', instance end
GetInstanceInfo = function() return 'Test dungeon', instance, 1, nil, nil, nil, nil, 36 end
C_CVar = { GetCVarBool = function(key) if key == 'advancedCombatLogging' then return advanced end end }
function enter(kind, first)
  instance = kind
  for _, f in ipairs(created) do
    if f.events.LFG_COMPLETION_REWARD and f.scripts.OnEvent then f.scripts.OnEvent(f, 'PLAYER_ENTERING_WORLD', first, false) end
  end
  tick(0)
end
-- The run's own second first, then the window's.
function tick(seconds)
  now = now + seconds
  for _, f in ipairs(created) do
    if f.events.LFG_COMPLETION_REWARD and f.scripts.OnUpdate then f.scripts.OnUpdate(f, math.max(1, seconds)) end
  end
  local w = Everloot.Window.frame
  if w then w.scripts.OnUpdate(w, 1) end
end
"""
START = r"""
U, L, D = Everloot.Window, Everloot.Window.Look, Everloot.DungeonRecording
EverlootDB.dungeonRecording = 'off' -- no offer panel; runs start with a click
enter('none', true)
assert(U.Open('home'))
f = U.frame
icon = f.combatLogButton
function click() icon.scripts.OnClick(icon) end
-- The state in full: its colours, its shape, and nothing of the other states.
function looks(state, what)
  local want = ({ off = { '949081', '3a3b35' }, ready = { 'f0c75a', 'f0c75a', 'ring' }, on = { '9cf03a', '9cf03a', 'dot' },
    paused = { 'f5b83d', 'f5b83d', 'bars' } })[state]
  is(icon.state, state, what)
  is(icon:IsShown(), true, what .. ' is shown')
  is(hex(icon.page.color), want[1], what .. ' page')
  for _, edge in ipairs(icon.edges) do is(hex(edge.color), want[2], what .. ' edge') end
  is(icon.ring.shown, want[3] == 'ring', what .. ' ring')
  is(icon.dot.shown, want[3] == 'dot', what .. ' dot')
  for _, bar in ipairs(icon.bars) do is(bar.shown, want[3] == 'bars', what .. ' bars') end
  is(icon.gap.shown, want[3] ~= nil, what .. ' gap')
  is(hex(icon.gap.color), hex(icon.fill.color), what .. ' gap has the fill colour')
end
function hover() icon.scripts.OnEnter(icon); local t = table.concat(GameTooltip.lines, '|'); icon.scripts.OnLeave(icon); return t end
function hints(...)
  local t = hover()
  for _, words in ipairs({ ... }) do assert(t:find(words, 1, true), 'the hover says "' .. words .. '": ' .. t) end
  return t
end
"""


def world(api=""):
    lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", api=API + api, extra=("modules/dungeon_recording.lua",))
    lua.execute(START)
    return lua


lua = world()
named = {name: (m["cell"], m["box"], m["small"]) for name, m in lua.eval("L.MARKS").items()}
assert named == MARKS, f"the names, cells and sizes of the marks: {named}"
for name, mark in lua.eval("L.MARKS").items():
    fits = [n for n in range(8) if SHAPES[name](measure(n))]
    assert fits == [mark["cell"]], f"{name} points to cell {mark['cell']}, but its shape is in {fits}"
for n in range(8, 16):
    assert not any(any(row) for row in cell(n)), f"cell {n} is empty"

# --- The marks and the diamonds as pages will draw them ---
lua.execute(r"""
local parent = CreateFrame('Frame')
for name, mark in pairs(L.MARKS) do
  local t = L.Mark(parent, name, 'second')
  is(t.path, 'Interface\\AddOns\\Everloot\\media\\marks', name)
  is(t.width, mark.box, name); is(t.height, mark.box, name); is(hex(t.color), 'c9c3b0', name)
  is(table.concat(t.coords, ' '), table.concat({ mark.cell / 8, (mark.cell + 1) / 8, 0, 0.5 }, ' '), name .. ' cell')
end
is(L.Mark(parent, 'ring', 'second', L.MARKS.ring.small).width, 10, 'a second size')
assert(not pcall(L.Mark, parent, 'star', 'second'), 'only the named marks')
for kind, want in pairs({ now = { 11, 'f0c75a' }, playing = { 8, '9cf03a' } }) do
  local d = L.Diamond(parent, kind)
  is(d.width, want[1], kind); is(d.height, want[1], kind); is(hex(d.color), want[2], kind); is(d.angle, math.pi / 4, kind)
  is(d.path, 'Interface\\Buttons\\WHITE8X8', kind .. ' is a flat square')
end
assert(not pcall(L.Diamond, parent, 'later'), 'only the two diamonds')
""")

# --- Its place: left of the close button, inside the gold edge and above the views, on every page. Everything is
# placed in the window's own units, so the smallest window keeps the same gaps ---
lua.execute(r"""
is(icon.width, 24, 'icon'); is(icon.height, 22, 'icon')
is(icon.point[1], 'TOPRIGHT', 'place'); is(icon.point[2], f.close, 'place'); is(icon.point[3], 'TOPLEFT', 'place')
assert(icon.point[4] < 0, 'it stops short of the close button')
local top = f.close.point[3] + icon.point[5]
assert(top <= -12 and top - icon.height >= -48, 'below the gold edge and above the views')
-- The crest and the name are centred and the page name starts at the left; the icon stays in the right quarter. 40 is
-- more than the close button takes.
assert(f.width - 40 + icon.point[4] - icon.width > f.width * 0.75, 'far from the crest and the page name')
is(icon.page.path, U.MARKS, 'page'); is(icon.page.width, 16, 'the page is not smaller than 16')
is(icon.ring.width, 10, 'ring'); is(icon.dot.width, 10, 'dot'); is(icon.gap.width, 12, 'the gap is 2 bigger')
is(icon.gap.path, U.MARKS, 'gap'); is(icon.gap.coords[1], 7 / 8, 'the gap is a dot')
assert(icon.page.layer == 'BORDER' and icon.gap.layer == 'ARTWORK' and icon.ring.layer == 'OVERLAY' and icon.dot.layer == 'OVERLAY', 'page, gap, shape')
for _, t in ipairs({ icon.gap, icon.ring, icon.dot }) do
  assert(t.point[2] == icon and t.point[3] == 'BOTTOMRIGHT' and t.point[4] + 6 <= -1 and t.point[5] - 6 >= 1, 'inside the edge')
end
for _, item in ipairs(U.NAV) do
  U.Select(item.key)
  assert(f.combatLogButton == icon and icon:IsShown() and icon.parent == f, item.key .. ' has the icon')
end
""")

# --- Outside a dungeon: off, on by hand, off again ---
lua.execute(r"""
looks('off', 'outside'); hints('Combat log: off', 'Click to start it', 'file on this computer')
click(); is(log, true, 'a click starts the log'); looks('on', 'by hand'); hints('Combat log: on', 'Click to stop it.')
click(); is(log, false, 'a click stops it'); looks('off', 'stopped'); is(#changes, 2, 'one write a click')
-- The mouse over the icon lights its fill, the gap with it, and the hints follow the state while it stays there.
icon.scripts.OnEnter(icon); is(hex(icon.fill.color), '3b4045', 'mouse over'); looks('off', 'mouse over')
log = true; tick(1)
assert(GameTooltip.shown and GameTooltip.lines[1] == 'Combat log: on', 'the open hover follows the log')
icon.scripts.OnLeave(icon); is(GameTooltip.shown, false, 'gone with the mouse'); looks('on', '/combatlog in chat')
log = false; tick(1); is(GameTooltip.shown, false, 'no hover without the mouse')

-- Advanced Combat Logging off: the hover says so and how to fix it, and the click names the icon.
advanced = false; tick(1); looks('off', 'basic'); hints('A click cannot start it yet', 'Advanced Combat Logging is off', 'Options > Network')
click(); is(log, false, 'no basic log'); assert(said('Enable Advanced Combat Logging in Options > Network, then click the combat log icon again'))
assert(not said('Start combat log'), 'no message names the old button')
advanced = nil; tick(1); assert(not hover():find('Advanced'), 'outside, no answer does not hold a click back')
advanced = true

-- A raid is no dungeon run: no gold light, and a click is the plain log.
enter('raid'); looks('off', 'raid'); hints('Click to start it'); is(D.Phase(), nil, 'raid')
click(); looks('on', 'raid, by hand'); is(D.Status(), nil, 'no run in a raid'); is(EverlootDB.dungeonRecordingActive, nil, 'no run in a raid')
click(); is(log, false, 'raid')
for _, kind in ipairs({ 'pvp', 'arena', 'scenario' }) do enter(kind); looks('off', kind) end
enter('none')
""")

# --- A dungeon run: ready, on, paused, on again, paused, over ---
lua.execute(r"""
local writes = #changes
enter('party'); looks('ready', 'dungeon'); hints('Combat log: ready', 'Click to record this dungeon run'); is(#changes, writes, 'showing it writes nothing')
advanced = false; tick(1); looks('ready', 'basic'); hints('cannot start the dungeon run yet', 'Advanced Combat Logging is off', 'Options > Network')
click(); is(log, false, 'no basic run'); looks('ready', 'basic')
advanced = nil; tick(1); hints('cannot start the dungeon run yet', 'does not say if Advanced Combat Logging is on', 'Options > Network')
advanced = true; tick(1)
click(); is(log, true, 'the run starts'); looks('on', 'run'); is(D.Phase(), 'Recording', 'run')
hints('Combat log: on', 'Recording · Test dungeon · 0:00', 'Click to stop the dungeon run and the log')
tick(30)
enter('none'); is(log, false, 'left the dungeon'); looks('paused', 'left'); is(D.Phase(), 'Paused', 'left')
hints('Combat log: paused', 'Paused · Test dungeon', 'within 2 minutes', 'Click to end it now')
tick(15); looks('paused', 'still out')
enter('party'); is(log, true, 'back'); looks('on', 'back'); is(D.Phase(), 'Recording', 'back')
enter('none'); looks('paused', 'left again')
-- Back with the option turned off: the run waits, and the hover says for what.
advanced = false; enter('party'); looks('paused', 'waiting'); hints('Advanced Combat Logging is off', 'Options > Network')
advanced = true; tick(1); looks('on', 'goes on')
enter('none'); tick(130); looks('off', 'over'); is(#EverlootDB.dungeonRecordings, 1, 'one run kept')
-- No pause click: a click on a running or a paused run ends it.
enter('party'); click(); tick(5); click(); is(log, false, 'stopped'); looks('ready', 'stopped inside'); is(D.Status(), nil, 'stopped')
click(); tick(5); enter('none'); looks('paused', 'left'); click(); looks('off', 'ended while paused'); is(D.Status(), nil, 'ended')
-- The game refuses to stop the log: the icon stays on.
enter('party'); click(); tick(5); refuse = true; click(); is(D.Phase(), 'Stopping', 'refused'); looks('on', 'refused')
refuse = false; tick(11); looks('ready', 'stopped after all'); is(next(EverlootDB.records), nil, 'nothing for the uploader')
enter('none')

-- Until Everloot asks the game again, a click cannot stop the log. The hover is read in that wait, before the timer.
local function waits(what)
  is(D.Phase(), 'Stopping', what)
  local t = hints('Stopping · Test dungeon', 'waiting for the game to stop the log', 'will try again by itself')
  assert(not t:lower():find('click', 1, true), what .. ': no word about a click: ' .. t)
end
local function refused() enter('party'); click(); tick(5); refuse = true; click(); refuse = false; return now, #changes, #EverlootDB.dungeonRecordings end
local ended, asked, runs = refused()
waits('just refused'); tick(4); waits('4 seconds later')
is(log, true, 'the log is still on'); is(#changes, asked, 'the game is not asked during the wait'); is(#EverlootDB.dungeonRecordings, runs, 'the run is not closed yet')
tick(7); is(log, false, 'Everloot stops the log by itself'); is(#changes, asked + 1, 'asked once more'); is(D.Status(), nil, 'the run is over')
is(#EverlootDB.dungeonRecordings, runs + 1, 'the run is kept'); is(EverlootDB.dungeonRecordings[runs + 1].endedAt, ended, 'with the time of the first click')
looks('ready', 'after the wait'); hints('Click to record this dungeon run'); enter('none')
-- A click in the wait asks nothing of the game, and the hover stays the same. So it does without an answer.
ended, asked = refused(); tick(4); click(); is(log, true, 'the click does not stop the log'); is(#changes, asked, 'the click asks nothing'); waits('after a click')
log = nil; tick(0); waits('no answer'); log = true
tick(11); is(log, false, 'stopped by itself'); is(D.Status(), nil, 'over'); enter('none')

-- Another logger in a dungeon: the hover says a click does not stop it, and it does not.
log = true; enter('party'); looks('on', 'other logger'); hints('a click will not stop it', '/combatlog')
writes = #changes; click(); assert(log and #changes == writes, 'left alone'); looks('on', 'other logger')
log = false; enter('none')
""")

# --- A paused run has let go of the log, so a click ends the run and leaves the log as it is. The hover says that ---
lua.execute(r"""
local function paused()
  enter('party'); click(); is(log, true, 'the run starts'); tick(5)
  enter('none'); is(log, false, 'the pause stops the log'); is(D.Phase(), 'Paused', 'left')
  return #changes, #EverlootDB.dungeonRecordings
end
-- What a click on the paused run did: the run is over and kept, and nothing was asked of the game's log.
local function onlyTheRunEnded(writes, runs, what)
  is(D.Status(), nil, what .. ': the run is over'); is(EverlootDB.dungeonRecordingActive, nil, what .. ': no open run')
  is(#EverlootDB.dungeonRecordings, runs + 1, what .. ': the run is kept'); is(#changes, writes, what .. ': the log is left alone')
end

-- Something else starts the log during the pause.
local writes, runs = paused()
log = true; tick(1); looks('on', 'other log in a pause'); is(D.Phase(), 'Paused', 'still paused')
local t = hints('Combat log: on', 'Paused · Test dungeon', 'Click to end the dungeon run', 'a click will not stop it', '/combatlog')
assert(not t:find('and the log', 1, true), 'no promise to stop the log: ' .. t)
click(); onlyTheRunEnded(writes, runs, 'other log'); is(log, true, 'the other log goes on')
-- With the run gone it is a plain log again, and the hover and the click agree on that too.
looks('on', 'other log, run over'); hints('Click to stop it.'); click(); is(log, false, 'a second click stops it')

-- The game stops saying if the log is on during the pause.
writes, runs = paused()
log = nil; tick(1); looks('off', 'no answer in a pause'); is(D.Phase(), 'Paused', 'still paused')
t = hints('status unknown', 'Paused · Test dungeon', 'Click to end the dungeon run now', 'a click will not change it', '/combatlog')
assert(not t:find('as soon as', 1, true), 'no promise to wait: ' .. t)
click(); onlyTheRunEnded(writes, runs, 'no answer')

-- Without an answer from the start the run still holds the log: there the click does wait, as the hover says.
log = false; enter('party'); click(); tick(5); log = nil; enter('none'); is(D.Phase(), 'Pausing', 'the log is not stopped yet')
hints('status unknown', 'ends the dungeon run as soon as the game answers'); click(); is(D.Phase(), 'Stopping', 'waits')
log = true; tick(1); is(D.Status(), nil, 'over once the game answers'); is(log, false, 'and the log is stopped')
is(next(EverlootDB.records), nil, 'nothing for the uploader')
""")

# --- A game that gives no time: a click can then neither start nor end a run. In every place a run can stand the hover
# promises a click only when the click does it, and says so when it does not ---
lua.execute(r"""
local clock, noTime = GetServerTime, 'does not give the time right now'
local function start() enter('party'); click(); is(D.Phase(), 'Recording', 'the run starts'); tick(5) end
local function leave() start(); enter('none'); is(D.Phase(), 'Paused', 'left') end
local cases = {
  { 'ready', 'Dungeon', function() enter('party') end },
  { 'recording', 'Recording', start },
  { 'recording, no answer', 'Recording', function() start(); log = nil end },
  { 'paused', 'Paused', leave },
  { 'paused, other log', 'Paused', function() leave(); log = true end },
  { 'paused, no answer', 'Paused', function() leave(); log = nil end },
  { 'pausing, no answer', 'Pausing', function() start(); log = nil; enter('none') end },
  { 'stopping', 'Stopping', function() start(); refuse = true; click(); refuse = false; tick(5) end },
}
local bad = { { 'nothing', function() end }, { 'an error', function() error('no time') end }, { 'zero', function() return 0 end },
  { 'half a second', function() return now + 0.5 end }, { 'too much', function() return 2147483648 end } }
for _, case in ipairs(cases) do
  local name, phase, set = unpack(case)
  set(); tick(0); is(D.Phase(), phase, name)
  assert(not hover():find(noTime, 1, true), name .. ': no word about the time while the game gives it')
  for _, answer in ipairs(bad) do
    local what = name .. ', the time is ' .. answer[1]
    GetServerTime = answer[2]; tick(0)
    local t = hints(noTime, phase == 'Dungeon' and 'a click cannot start the dungeon run yet' or 'a click cannot end the dungeon run yet')
    for _, promise in ipairs({ 'Click to', 'A click ends', 'goes on by itself' }) do assert(not t:find(promise, 1, true), what .. ' promises "' .. promise .. '": ' .. t) end
    local writes, runs, was = #changes, #EverlootDB.dungeonRecordings, log
    click()
    is(D.Phase(), phase, what .. ': nothing starts or ends'); is(#EverlootDB.dungeonRecordings, runs, what .. ': no run is closed')
    is(#changes, writes, what .. ': the log is not asked'); is(log, was, what .. ': the log is as it was')
  end
  GetServerTime = clock; tick(0)
  assert(not hover():find(noTime, 1, true), name .. ': the usual words come back with the time')
  click()
  if phase == 'Dungeon' then is(D.Phase(), 'Recording', name .. ': starts with the time'); tick(5); click() end
  if log == nil then log = true; tick(11) end
  if D.Phase() == 'Stopping' then tick(11) end
  is(D.Status(), nil, name .. ': the click ends the run with the time')
  log = false; enter('none')
end
-- Advanced Combat Logging off holds the click back first, and the hover names that alone.
enter('party'); advanced = false; GetServerTime = function() end; tick(0)
assert(not hints('cannot start the dungeon run yet', 'Advanced Combat Logging is off'):find(noTime, 1, true), 'one reason at a time')
advanced, GetServerTime = true, clock; enter('none')
-- Outside a dungeon the plain log needs no time.
GetServerTime = function() end; tick(0); hints('Click to start it.'); click(); is(log, true, 'no time needed'); hints('Click to stop it.'); click(); is(log, false, 'nor to stop')
GetServerTime = clock; tick(0)
is(next(EverlootDB.records), nil, 'nothing for the uploader')
""")

# --- A game that does not answer: grey, and the hover says what to do instead ---
lua.execute(r"""
log = nil; tick(1); looks('off', 'no answer'); hints('Combat log: status unknown', 'cannot start or stop it', '/combatlog in chat')
click(); assert(said('the combat log status is unavailable. Try /combatlog in chat'), 'the click says the same')
enter('party'); looks('off', 'no answer in a dungeon'); hints('status unknown')
log = false; tick(1); click(); log = nil; tick(1); looks('off', 'no answer in a run'); hints('status unknown', 'Recording', 'ends the dungeon run as soon as')
LoggingCombat = nil; tick(1); looks('off', 'no such call')
""")

print("combat log icon contract PASS: every mark in its cell, four states against real runs, hints and clicks")
