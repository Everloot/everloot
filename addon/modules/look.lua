-- The shared look of the Everloot window: every colour, size and mark in one place, and the parts pages are built
-- from: text, card, button, tabs, row, progress bar, and the cards, marks and lines of a chain of steps. The
-- Attunements page is built from them; the other pages are not yet. The window uses the combat log icon.
-- Loading this file draws nothing, and it registers no events and records nothing. A part is made only on request.
-- Text uses the window's fonts (window.lua), which are the client's own.
-- Buttons, tabs and rows keep their look in OnEnter, OnLeave, OnEnable, OnDisable, OnShow and OnHide: a page adds to
-- those with HookScript, never SetScript. OnClick is the page's own.

local E = Everloot
local U = E.Window
if not (U and U.Text) then return end
local L = {}
U.Look = L

local HEX = {
  page = "15171a", card = "1f2225", line = "3a3b35",
  alternate = "1b1d20",       -- every other table row, and off buttons
  hover = "2a2e31",           -- the row or tab under the mouse, and a button at rest
  buttonHover = "3b4045", selected = "2c381b",
  field = "0f1012",           -- text field, tooltip
  text = "f4efdd", second = "c9c3b0", quiet = "949081", heading = "f0c75a",
  on = "9cf03a",              -- on, and the line of whatever is selected
  done = "7fb530", doneMark = "3d5c1f", main = "3f6a17",
  progress = "d2a94a", rested = "6f5f33", track = "34362f",
  edge = "7a6a4c", warning = "f5b83d", danger = "ff6b6b",
}
L.COLORS = {}
for name, hex in pairs(HEX) do
  local n = tonumber(hex, 16)
  L.COLORS[name] = { math.floor(n / 65536) / 255, math.floor(n / 256) % 256 / 255, n % 256 / 255, 1 }
end

-- Text: labels, body and numbers, a card's title, a page's or character's name, one big number.
L.TEXT = { label = 12, body = 13, title = 15, name = 22, big = 30 }
-- Heights, and the two line weights, in the window's own units.
L.SIZES = {
  button = 24, quietButton = 20, tab = 25, bar = 8, thinBar = 5,
  tableRow = 22, itemRow = 24, groupRow = 26, tallRow = 40,
  line = 1, mark = 2,
}
-- The marks in media/marks.tga: white shapes in a row of eight cells, coloured here. `box` is the size of the whole
-- cell on screen, `small` a second size some marks have. "open" is also "sorted down".
L.MARKS = {
  check = { cell = 0, box = 12 }, closed = { cell = 1, box = 14 }, open = { cell = 2, box = 14 },
  sortedUp = { cell = 3, box = 14 }, ring = { cell = 4, box = 16, small = 10 },
  diamond = { cell = 5, box = 18, small = 12 }, -- only if L.Diamond's turned square looks rough in the game
  page = { cell = 6, box = 16 }, dot = { cell = 7, box = 10 },
}
-- The side of the square that L.Diamond turns: 11 is about 16 wide on screen, 8 about 11.
L.DIAMONDS = { now = { side = 11, color = "heading" }, playing = { side = 8, color = "on" } }
local COLORS, SIZES, MARKS = L.COLORS, L.SIZES, L.MARKS

local function color(name) return (assert(COLORS[name], "no such colour")) end

local function paintFill(texture, name)
  texture:SetShown(name ~= nil)
  if name then texture:SetColorTexture(unpack(color(name))) end
end

local function newFill(frame, name)
  local t = frame:CreateTexture(nil, "BACKGROUND")
  t:SetAllPoints()
  paintFill(t, name)
  return t
end

-- Lines ------------------------------------------------------------------------------------------------------

-- Every part with lines, so a new window scale can reach them; weak, so this list keeps no part alive.
local parts = setmetatable({}, { __mode = "k" })

-- `units` thick, but never thinner than that many pixels of the screen: at a small scale the game would otherwise
-- drop some lines. Without the game's helper the line keeps its units.
local function thickness(frame, units)
  local ok, size = pcall(function()
    return PixelUtil.GetNearestPixelSize(units, frame:GetEffectiveScale(), units)
  end)
  return ok and tonumber(size) or units
end

local function fitLines(part)
  for _, line in ipairs(part.lines) do
    local size = thickness(part, line.units)
    if line.across then line.texture:SetHeight(size) else line.texture:SetWidth(size) end
  end
  if part.afterFit then part:afterFit() end
end

--- Call when the scale of the window changes while it is open. A part also does this whenever it shows.
function L.Refit()
  for part in pairs(parts) do fitLines(part) end
end

local function newLine(part, layer, name, units, across, from, to)
  local t = part:CreateTexture(nil, layer)
  if from then t:SetPoint(from); t:SetPoint(to) end
  t:SetColorTexture(unpack(color(name)))
  if not parts[part] then
    part.lines, part.afterFit, parts[part] = {}, false, true
    part:HookScript("OnShow", fitLines)
  end
  part.lines[#part.lines + 1] = { texture = t, units = units, across = across }
  fitLines(part)
  return t
end

local function newEdges(part, name)
  return {
    newLine(part, "BORDER", name, SIZES.line, true, "TOPLEFT", "TOPRIGHT"),
    newLine(part, "BORDER", name, SIZES.line, true, "BOTTOMLEFT", "BOTTOMRIGHT"),
    newLine(part, "BORDER", name, SIZES.line, false, "TOPLEFT", "BOTTOMLEFT"),
    newLine(part, "BORDER", name, SIZES.line, false, "TOPRIGHT", "BOTTOMRIGHT"),
  }
end

-- Marks ------------------------------------------------------------------------------------------------------

--- One mark of L.MARKS in a colour of L.COLORS. `size` is its box when nil.
function L.Mark(parent, name, colorName, size, layer)
  local mark = assert(MARKS[name], "no such mark")
  local t = parent:CreateTexture(nil, layer or "ARTWORK")
  t:SetSize(size or mark.box, size or mark.box)
  t:SetTexture(U.MARKS)
  t:SetTexCoord(mark.cell / 8, (mark.cell + 1) / 8, 0, 0.5)
  t:SetVertexColor(unpack(color(colorName)))
  return t
end

--- "now" (gold) or "playing" (green): a flat square turned an eighth of a circle, as on the flight bar.
function L.Diamond(parent, kind)
  local look = assert(L.DIAMONDS[kind], "no such diamond")
  local t = parent:CreateTexture(nil, "ARTWORK")
  t:SetSize(look.side, look.side)
  t:SetTexture(U.FLAT)
  t:SetVertexColor(unpack(color(look.color)))
  if t.SetRotation then pcall(t.SetRotation, t, math.pi / 4) end
  return t
end

-- What each state of a step looks like: a shape of its own, so nobody needs to tell the colours apart. The page says
-- the state in words beside it. A state the game did not give ("unknown") has no mark.
local STEPS = { complete = "check", active = "diamond", next = "ring", blocked = "square", unknown = false }

--- The mark of one step, 18 x 18. Set it with mark:SetState("complete", "active", "next", "blocked" or "unknown").
function L.StepMark(parent)
  local m = CreateFrame("Frame", nil, parent)
  m:SetSize(MARKS.diamond.box, MARKS.diamond.box)
  m.shapes = { check = L.Mark(m, "check", "done"), diamond = L.Diamond(m, "now"), ring = L.Mark(m, "ring", "heading") }
  m.shapes.square = CreateFrame("Frame", nil, m)
  m.shapes.square:SetSize(8, 8)
  m.shapes.square.edges = newEdges(m.shapes.square, "quiet")
  for _, shape in pairs(m.shapes) do shape:SetPoint("CENTER") end
  function m:SetState(state)
    local want = STEPS[state]
    assert(want ~= nil, "no such state")
    for name, shape in pairs(self.shapes) do shape:SetShown(name == want) end
  end
  m:SetState("unknown")
  return m
end

--- The lines that join a page's cards, drawn on `parent` behind them. Each drawing is lines:Begin(), one lines:Add for
--- each line from its top left corner, and lines:End(), which hides what an earlier drawing needed and this one not.
function L.Connectors(parent)
  local set = { list = {}, used = 0 }
  function set:Begin() self.used = 0 end
  function set:Add(x, y, length, across, colorName)
    self.used = self.used + 1
    local line = self.list[self.used]
    if not line then
      newLine(parent, "BORDER", colorName, SIZES.mark, across)
      line = parent.lines[#parent.lines]
      self.list[self.used] = line
    end
    line.across = across
    local thick = thickness(parent, line.units)
    line.texture:ClearAllPoints()
    line.texture:SetPoint("TOPLEFT", x, y)
    line.texture:SetSize(across and length or thick, across and thick or length)
    line.texture:SetColorTexture(unpack(color(colorName)))
    line.texture:Show()
  end
  function set:End()
    for i = self.used + 1, #self.list do self.list[i].texture:Hide() end
  end
  return set
end

-- Text and card ----------------------------------------------------------------------------------------------

--- Text in one of L.TEXT's sizes and a colour of L.COLORS ("text" when nil); `number` for the narrow number font.
--- It wraps once the page gives it a width.
function L.Text(parent, size, colorName, number)
  return U.Text(parent, assert(L.TEXT[size], "no such text size"), number and U.NARROW or nil, color(colorName or "text"))
end

function L.Card(parent, width, height)
  local card = CreateFrame("Frame", nil, parent)
  card:SetSize(width, height)
  card.fill = newFill(card, "card")
  card.edges = newEdges(card, "line")
  return card
end

--- A picture of the game's own, given by its path, without the frame drawn into its border.
function L.Icon(parent, size)
  local t = parent:CreateTexture(nil, "ARTWORK")
  t:SetSize(size, size)
  t:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  return t
end

-- What buttons, tabs and rows share --------------------------------------------------------------------------

local function isCut(s)
  if s.IsTruncated then return s:IsTruncated() end
  local full = s.GetUnboundedStringWidth and tonumber((s:GetUnboundedStringWidth()))
  return full ~= nil and full > s:GetWidth()
end

-- Texts that do not fit show in full while the mouse is over the part, and so do its hints: { text, colour } each.
local function showCut(part)
  if type(GameTooltip) ~= "table" then return end
  for _, s in ipairs(part.texts) do
    if s:IsShown() and isCut(s) then
      if not part.tip then GameTooltip:SetOwner(part, "ANCHOR_RIGHT") end
      part.tip = true
      GameTooltip:AddLine(s:GetText(), 1, 1, 1, true)
    end
  end
  for _, hint in ipairs(part.hints) do
    if not part.tip then GameTooltip:SetOwner(part, "ANCHOR_RIGHT") end
    part.tip = true
    local c = color(hint[2] or "text")
    GameTooltip:AddLine(hint[1], c[1], c[2], c[3], true)
  end
  if part.tip then GameTooltip:Show() end
end

local function leave(part)
  part.over = false
  part:Paint()
  if part.tip then GameTooltip:Hide() end
  part.tip = false
end

--- A plain frame shows those of `texts` that do not fit in full while the mouse is over it.
function L.ShowCut(frame, texts)
  frame.texts, frame.hints, frame.tip = texts, {}, false
  frame:EnableMouse(true)
  local function close(self)
    if self.tip then GameTooltip:Hide() end
    self.tip = false
  end
  frame:SetScript("OnEnter", showCut)
  frame:SetScript("OnLeave", close)
  frame:SetScript("OnHide", close)
end

-- A clickable part with three facts, each kept apart: `over` (the mouse), `selected` (the page's choice) and `off`
-- (the game's own disabled state, so a part that looks off is one the game does not click). `paint` draws them.
local function newClickable(parent, width, height, paint)
  local b = CreateFrame("Button", nil, parent)
  b:SetSize(width, height)
  b.texts, b.hints, b.over, b.selected, b.off, b.tip = {}, {}, false, false, false, false
  b.fill = newFill(b)
  b.Paint = paint
  function b:SetSelected(selected)
    self.selected = selected and true or false
    self:Paint()
  end
  -- An off part still shows its full name on hover.
  if b.SetMotionScriptsWhileDisabled then b:SetMotionScriptsWhileDisabled(true) end
  b:SetScript("OnEnter", function(self) self.over = true; self:Paint(); showCut(self) end)
  b:SetScript("OnLeave", leave)
  b:SetScript("OnHide", leave)
  b:SetScript("OnEnable", function(self) self.off = false; self:Paint() end)
  b:SetScript("OnDisable", function(self) self.off = true; self:Paint() end)
  return b
end

-- Quiet text is hard to read on a lit fill. Other text keeps its colour, also one the page gave it.
local function paintQuiet(part)
  local lit = part.selected or part.over
  for _, s in ipairs(part.quiet) do s:SetTextColor(unpack(color(lit and "second" or "quiet"))) end
end

-- One text of a row or card, on one line; the page places it and gives it a width. Cut short, it shows on hover.
local function addText(part, size, colorName, number)
  local s = L.Text(part, size, colorName, number)
  s:SetWordWrap(false)
  part.texts[#part.texts + 1] = s
  if colorName == "quiet" then part.quiet[#part.quiet + 1] = s; part:Paint() end
  return s
end

local function newCaption(b, size, caption)
  local label = L.Text(b, size)
  label:SetPoint("TOPLEFT", 4, 0)
  label:SetPoint("BOTTOMRIGHT", -4, 0)
  label:SetJustifyH("CENTER")
  label:SetWordWrap(false)
  b:SetFontString(label)
  b:SetText(caption)
  b.label = label
  b.texts[1] = label
end

-- Button -----------------------------------------------------------------------------------------------------

-- { fill, edge, text } of each kind in each state. Off is one look for every kind, and has no green.
local OFF = { "alternate", "line", "quiet" }
local BUTTONS = {
  normal = { rest = { "hover", "edge", "text" }, over = { "buttonHover", "heading", "text" },
    selected = { "selected", "on", "text" } },
  main = { rest = { "main", "on", "text" }, over = { "main", "heading", "text" },
    selected = { "selected", "on", "text" } },
  quiet = { rest = { nil, "line", "second" }, over = { "hover", "heading", "text" },
    selected = { "selected", "line", "text" } },
}

local function paintButton(b)
  local looks = BUTTONS[b.style]
  local look = b.off and OFF or b.selected and looks.selected or b.over and looks.over or looks.rest
  paintFill(b.fill, look[1])
  for _, edge in ipairs(b.edges) do edge:SetColorTexture(unpack(color(look[2]))) end
  b.label:SetTextColor(unpack(color(look[3])))
end

--- `style` is "normal" (when nil), "main" for the one green button of a page, or "quiet" for rows and small controls.
--- Turn it off and on with the game's own Disable and Enable; mark the chosen one of a group with SetSelected.
function L.Button(parent, caption, width, style)
  style = style or "normal"
  assert(BUTTONS[style], "no such button style")
  local quiet = style == "quiet"
  local b = newClickable(parent, width, quiet and SIZES.quietButton or SIZES.button, paintButton)
  b.style = style
  b.edges = newEdges(b, "line")
  newCaption(b, quiet and "label" or "body", caption)
  b:Paint()
  return b
end

-- The combat log icon ----------------------------------------------------------------------------------------

-- Each state has its own shape in the corner, so nobody needs to tell the colours apart.
local LOG = {
  off = { tone = "quiet", edge = "line" },
  ready = { tone = "heading", edge = "heading", ring = true },
  on = { tone = "on", edge = "on", dot = true },
  paused = { tone = "warning", edge = "warning", bars = true },
}

local function paintLog(b)
  local look = LOG[b.state]
  local fill = b.over and "buttonHover" or "hover"
  paintFill(b.fill, fill)
  for _, edge in ipairs(b.edges) do edge:SetColorTexture(unpack(color(look.edge))) end
  b.page:SetVertexColor(unpack(color(look.tone)))
  -- The gap between the page and the shape on its corner.
  b.gap:SetVertexColor(unpack(color(fill)))
  b.gap:SetShown(b.state ~= "off")
  b.ring:SetShown(look.ring == true)
  b.dot:SetShown(look.dot == true)
  for _, bar in ipairs(b.bars) do bar:SetShown(look.bars == true) end
end

--- 24 x 22. Set it with icon:SetState("off", "ready", "on" or "paused", hints); the hints show under the mouse and
--- follow the state while it stays there.
function L.LogIcon(parent)
  local b = newClickable(parent, 24, 22, paintLog)
  b.state, b.edges = "off", newEdges(b, "line")
  b.page = L.Mark(b, "page", "quiet", nil, "BORDER")
  b.page:SetPoint("CENTER", -3, 0)
  local function corner(t, x) t:SetPoint("CENTER", b, "BOTTOMRIGHT", -7 + (x or 0), 7) return t end
  b.gap = corner(L.Mark(b, "dot", "hover", MARKS.dot.box + 2, "ARTWORK"))
  b.ring = corner(L.Mark(b, "ring", "heading", MARKS.ring.small, "OVERLAY"))
  b.dot = corner(L.Mark(b, "dot", "on", nil, "OVERLAY"))
  b.bars = {}
  for i, x in ipairs({ -2, 2 }) do
    local bar = corner(b:CreateTexture(nil, "OVERLAY"), x)
    bar:SetSize(2, 7)
    bar:SetColorTexture(unpack(color("warning")))
    b.bars[i] = bar
  end
  function b:SetState(state, hints)
    assert(LOG[state], "no such state")
    self.state, self.hints = state, hints
    self:Paint()
    if self.over then self.tip = false; showCut(self) end
  end
  b:Paint()
  return b
end

-- Tabs -------------------------------------------------------------------------------------------------------

local function paintTab(t)
  local selected = t.selected and not t.off
  local over = t.over and not t.off
  paintFill(t.fill, selected and "selected" or over and "hover" or nil)
  t.mark:SetShown(selected)
  t.label:SetTextColor(unpack(color(t.off and "quiet" or (selected or over) and "text" or "second")))
end

--- A strip of tabs over one line. `list` holds { key, caption, width } from left to right. A click selects the tab
--- and then calls onSelect(key); strip:Select(key) selects without the call. The tabs are in strip.tabs by key.
function L.Tabs(parent, width, list, onSelect)
  local strip = CreateFrame("Frame", nil, parent)
  strip:SetSize(width, SIZES.tab)
  strip.line = newLine(strip, "BORDER", "line", SIZES.line, true, "BOTTOMLEFT", "BOTTOMRIGHT")
  strip.tabs = {}
  function strip:Select(key)
    self.selected = key
    for k, tab in pairs(self.tabs) do tab:SetSelected(k == key) end
  end
  local x = 0
  for _, info in ipairs(list) do
    local key = info[1]
    local tab = newClickable(strip, info[3], SIZES.tab, paintTab)
    tab:SetPoint("TOPLEFT", x, 0)
    tab.mark = newLine(tab, "ARTWORK", "on", SIZES.mark, true, "BOTTOMLEFT", "BOTTOMRIGHT")
    newCaption(tab, "body", info[2])
    tab:SetScript("OnClick", function()
      if strip.selected == key then return end
      strip:Select(key)
      if onSelect then onSelect(key) end
    end)
    tab:Paint()
    strip.tabs[key] = tab
    x = x + info[3]
  end
  return strip
end

-- Row --------------------------------------------------------------------------------------------------------

local ROWS = { table = SIZES.tableRow, item = SIZES.itemRow, group = SIZES.groupRow, tall = SIZES.tallRow }

local function paintRow(row)
  paintFill(row.fill, row.selected and "selected" or row.over and "hover" or row.alternate and "alternate" or nil)
  row.mark:SetShown(row.selected)
  paintQuiet(row)
end

--- `kind` is "table", "item", "group" or "tall" (a group with two lines). `alternate` tints every other table row.
function L.Row(parent, width, kind, alternate)
  local row = newClickable(parent, width, assert(ROWS[kind], "no such row"), paintRow)
  row.alternate, row.quiet = alternate and true or false, {}
  row.mark = newLine(row, "ARTWORK", "on", SIZES.mark, false, "TOPLEFT", "BOTTOMLEFT")
  row.AddText = addText
  row:Paint()
  return row
end

-- A card to click ---------------------------------------------------------------------------------------------

local function paintCard(card)
  paintFill(card.fill, card.selected and "selected" or card.over and "hover" or "card")
  local edge = card.selected and "on" or (card.over or card.current) and "heading" or "line"
  for _, t in ipairs(card.edges) do t:SetColorTexture(unpack(color(edge))) end
  paintQuiet(card)
end

--- A card the player can click. card:SetCurrent marks the one to do now with a gold edge, card:SetSelected the one the
--- page shows. card:AddText is a row's.
function L.CardButton(parent, width, height)
  local card = newClickable(parent, width, height, paintCard)
  card.current, card.quiet, card.edges, card.AddText = false, {}, newEdges(card, "line"), addText
  function card:SetCurrent(current)
    self.current = current and true or false
    self:Paint()
  end
  card:Paint()
  return card
end

-- Progress bar -----------------------------------------------------------------------------------------------

local function layBar(bar)
  local width = bar:GetWidth()
  bar.fill:SetShown(bar.share > 0)
  if bar.share > 0 then bar.fill:SetWidth(width * bar.share) end
  local rested = bar.restedShare > bar.share
  bar.rested:SetShown(rested)
  bar.tick:SetShown(rested)
  if not rested then return end
  bar.rested:SetWidth(width * bar.restedShare)
  local x = math.min(width * bar.restedShare, width - bar.tick:GetWidth())
  bar.tick:ClearAllPoints()
  bar.tick:SetPoint("TOPLEFT", x, 2)
  bar.tick:SetPoint("BOTTOMLEFT", x, -2)
end

--- Gold while it runs, green once it is full. `thin` for the lower one.
function L.Bar(parent, width, thin)
  local bar = CreateFrame("Frame", nil, parent)
  bar:SetSize(width, thin and SIZES.thinBar or SIZES.bar)
  bar.share, bar.restedShare = 0, 0
  bar.track = newFill(bar, "track")
  local function part(layer, name)
    local t = bar:CreateTexture(nil, layer)
    t:SetPoint("TOPLEFT"); t:SetPoint("BOTTOMLEFT")
    paintFill(t, name)
    return t
  end
  bar.rested = part("BORDER", "rested")
  bar.fill = part("ARTWORK", "progress")
  bar.tick = newLine(bar, "OVERLAY", "text", SIZES.line, false)
  --- `rested` is how much more of `max` is rested, for experience. No value or no max is an empty bar, not a full one.
  function bar:SetProgress(value, max, rested)
    value, max, rested = tonumber(value) or 0, tonumber(max) or 0, tonumber(rested) or 0
    local known = max > 0
    self.share = known and math.max(0, math.min(1, value / max)) or 0
    self.restedShare = known and math.min(1, self.share + rested / max) or 0
    paintFill(self.fill, self.share >= 1 and "done" or "progress")
    layBar(self)
  end
  bar:SetScript("OnSizeChanged", layBar)
  bar.afterFit = layBar -- the tick can be wider at a new scale, and must still end on the bar
  layBar(bar)
  return bar
end
