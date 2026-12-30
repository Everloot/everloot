"""The stub game world the window contracts share: a frame API that keeps what the window sets, the player's
own character, and fresh(), which loads the addon files in TOC order around the window. Imported by the tests,
not a test itself.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[1]

WORLD = """
now = 1000000
time = function() return now end
date = function() return '2026-10-30T10:00:00Z' end
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
function said(pattern) for _, p in ipairs(printed) do if string.find(p, pattern) then return true end end return false end
SlashCmdList = {}
UIParent = { GetWidth = function() return 1920 end, GetHeight = function() return 1080 end }
UISpecialFrames = {}
SECRET = {}
issecretvalue = function(v) return SECRET[v] == true end
-- Local merchant unit evidence (openworld.lua) for this character, observed now on this client build: one item for
-- money alone at each price. Call it after the addon has loaded.
function unitEvidence(prices)
  -- Evidence belongs to a character: give the player an id when the test world has none.
  if not UnitGUID then UnitGUID = function(unit) if unit == 'player' then return 'Player-1-0000EV1D' end end end
  EverlootDB.clientBuild = EverlootDB.clientBuild or '1.60.1.71139'
  local mine = {}
  for id, copper in pairs(prices) do mine[id] = { copper = copper, at = time(), build = EverlootDB.clientBuild } end
  EverlootDB.vendorUnitPrices = { [Everloot.CharacterKey()] = mine }
end

-- A frame API that accepts every call and keeps what the window sets, so a test can read it back. As in the game,
-- a named frame becomes a global and a new frame is shown until something hides it.
created = {}
failOn = nil
local Frame = {}
Frame.__index = function(self, key)
  local own = rawget(Frame, key)
  if own then return own end
  return function() end
end
local function new(kind, name, parent, template)
  local f = setmetatable({ kind = kind, frameName = name, parent = parent, template = template, scripts = {}, hooks = {}, events = {}, unitEvents = {}, shown = true }, Frame)
  created[#created + 1] = f
  if name then _G[name] = f end
  return f
end
function Frame.SetScript(self, script, f) self.scripts[script] = f; if script == 'OnEvent' then self.onEvent = f end end
function Frame.HookScript(self, _, f) table.insert(self.hooks, f) end
function Frame.SetText(self, t) self.text = t end
function Frame.SetPoint(self, ...) self.point = { ... } end
function Frame.SetWidth(self, w) self.width = w end
function Frame.SetSize(self, w, h) self.width, self.height = w, h end
function Frame.GetText(self) return self.text end
function Frame.GetWidth(self) return rawget(self, 'width') or 560 end
function Frame.GetHeight(self) return rawget(self, 'height') or 220 end
function Frame.GetStringHeight(self) return 12 * math.max(1, math.ceil(#(rawget(self, 'text') or '') * 6 / (rawget(self, 'width') or 560))) end
function Frame.GetVerticalScroll(self) return rawget(self, 'offset') or 0 end
function Frame.SetVerticalScroll(self, v) self.offset = v end
function Frame.SetParent(self, parent) self.parentSet = parent end
function Frame.SetFrameStrata(self, strata) self.strata = strata end
function Frame.GetFrameStrata(self) return rawget(self, 'strata') or 'MEDIUM' end
function Frame.SetFrameLevel(self, level) self.level = level end
function Frame.GetFrameLevel(self) return rawget(self, 'level') or 1 end
function Frame.Raise(self) self.raised = true end

function Frame.Show(self) self.shown = true end
function Frame.Hide(self) self.shown = false end
function Frame.SetShown(self, shown) self.shown = not not shown end
function Frame.IsShown(self) return self.shown == true end
function Frame.SetTexture(self, path) self.path = path end
function Frame.SetBackdrop(self, b) self.backdrop = b end
function Frame.SetBackdropBorderColor(self, r, g, b) self.border = { r, g, b } end
function Frame.SetFont(self, path, size) self.font = path; return true end
function Frame.SetTextColor(self, r, g, b, a) self.color = { r, g, b, a } end
function Frame.SetMinMaxValues(self, lo, hi) self.lo, self.hi = lo, hi end
function Frame.SetValue(self, v) self.value = v end
function Frame.SetChecked(self, v) self.checked = v and true or false end
function Frame.GetChecked(self) return self.checked end
function Frame.RegisterEvent(self, e) self.events[e] = true end
function Frame.RegisterUnitEvent(self, e, unit) self.events[e] = true; self.unitEvents[e] = unit end
function Frame.CreateFontString(self) return new('FontString') end
function Frame.CreateTexture(self) return new('Texture') end
CreateFrame = function(kind, name, parent, template)
  if failOn == kind then error('forced failure creating a ' .. kind) end
  return new(kind, name, parent, template)
end

-- The core frame dispatches to its OnEvent script, then to every module's hook, as the game does: one chain, so an
-- error in one handler ends the dispatch and the hooks after it miss the event. The error is raised again so a
-- crashing handler fails the test, unless the test set expectErrors; then it is kept in fireErrors.
fireErrors = {}
expectErrors = false
function fire(event, ...)
  local f = Everloot.frame
  local args, n = { ... }, select('#', ...)
  local ok, err = pcall(function()
    f.onEvent(f, event, unpack(args, 1, n))
    for _, hook in ipairs(f.hooks) do hook(f, event, unpack(args, 1, n)) end
  end)
  if not ok then
    if not expectErrors then error(err, 0) end
    fireErrors[#fireErrors + 1] = tostring(err)
  end
  -- A module's own event frame gets the event in a dispatch of its own, untouched by the chain above.
  for _, other in ipairs(created) do
    if other ~= f and other.events[event] and other.onEvent then
      local fine, problem = pcall(other.onEvent, other, event, unpack(args, 1, n))
      if not fine then
        if not expectErrors then error(problem, 0) end
        fireErrors[#fireErrors + 1] = tostring(problem)
      end
    end
  end
end

money = 381240
GetMoney = function() return money end
UnitName = function() return 'Samplechar' end
UnitClass = function() return 'Shaman', 'SHAMAN' end
UnitRace = function() return 'Orc' end
UnitLevel = function() return 24 end
GetRealmName = function() return 'Forever' end
-- An Alliance character: community prices are read from the realm's Alliance auction house.
UnitFactionGroup = function() return 'Alliance', 'Alliance' end
RAID_CLASS_COLORS = { SHAMAN = { r = 0, g = 0.44, b = 0.87 } }
GetProfessions = function() return 1, nil, nil, 4, 5 end
GetProfessionInfo = function(i)
  if i == 1 then return 'Mining', 'Interface\\\\Icons\\\\Trade_Mining', 112, 150 end
  if i == 4 then return 'Fishing', 'Interface\\\\Icons\\\\Trade_Fishing', 20, 75 end
  if i == 5 then return 'Cooking', 'Interface\\\\Icons\\\\INV_Misc_Food_15', 1, 75 end
end
timers = {}
C_Timer = { After = function(seconds, f) table.insert(timers, f) end }
function drain() while #timers > 0 do table.remove(timers, 1)() end end
tooltipCalls = {}
Enum = { TooltipDataType = { Item = 0 } }
TooltipDataProcessor = { AddTooltipPostCall = function(kind, f) table.insert(tooltipCalls, f) end }
function tooltipFor(itemId)
  local tip = { lines = {} }
  tip.AddLine = function(self, text, r, g, b) table.insert(self.lines, { text = text, r = r, g = g, b = b }) end
  for _, f in ipairs(tooltipCalls) do f(tip, { id = itemId }) end
  return tip.lines
end
"""

# The world map and the minimap, for the tests of the farm helper's marks (farm_marks.lua). Not part of WORLD: a test
# adds it to its own API. A frame also keeps its alpha, its tint and what it lies over, and says whether it is on the
# screen; the two maps answer the calls the marks read and count them.
MAP_WORLD = r"""
do
  local Frame = getmetatable(CreateFrame('Frame'))
  function Frame.SetAlpha(self, alpha) self.alpha = alpha end
  function Frame.SetVertexColor(self, r, g, b) self.tint = { r, g, b } end
  function Frame.SetAllPoints(self, over) self.over = over end
  function Frame.GetScale(self) return rawget(self, 'scale') or 1 end
  mouse = {}
  function Frame.EnableMouse(self, on) mouse[#mouse + 1] = { frame = self, on = on } end
  -- On the screen: shown, and so is every frame it stands on.
  function Frame.IsVisible(self)
    if not self.shown then return false end
    local parent = rawget(self, 'parent')
    if type(parent) == 'table' and getmetatable(parent) == Frame then return parent:IsVisible() end
    return true
  end
  -- The textures made on a layer of marks are counted, and none may be made in combat.
  local texture = Frame.CreateTexture
  textures = 0
  function Frame.CreateTexture(self, ...)
    if rawget(self, 'marks') then
      assert(not combat, 'a mark was made in combat')
      textures = textures + 1
    end
    return texture(self, ...)
  end
  -- How often a layer of marks was given a level.
  local setLevel = Frame.SetFrameLevel
  function Frame.SetFrameLevel(self, level)
    if rawget(self, 'marks') then levelSets = levelSets + 1 end
    return setLevel(self, level)
  end
end
combat = false
InCombatLockdown = function() return combat end
-- The world map: closed at first. Its canvas is 1000 wide and 600 high and shows the map `shownMap`.
WorldMapFrame = CreateFrame('Frame', 'WorldMapFrame')
WorldMapFrame.shown = false
canvas = CreateFrame('Frame', nil, WorldMapFrame)
canvas.width, canvas.height, canvas.scale = 1000, 600, 1
shownMap, mapReads = nil, 0
WorldMapFrame.GetCanvas = function() return canvas end
WorldMapFrame.GetMapID = function() mapReads = mapReads + 1; return shownMap end
-- The levels at which the map draws its pins: its points of interest at `poiLevel`, a name it does not know at 2000.
poiLevel, levelReads, levelSets = 2031, 0, 0
levels = { GetValidFrameLevel = function(self, name)
  assert(self == levels)
  levelReads = levelReads + 1
  if name == 'PIN_FRAME_LEVEL_AREA_POI' then return poiLevel end
  return 2000
end }
WorldMapFrame.GetPinFrameLevelsManager = function(self) assert(self == WorldMapFrame); return levels end
function openMap(id) shownMap = id; WorldMapFrame.shown = true end
function closeMap() WorldMapFrame.shown = false end
-- The minimap: 140 wide, showing `viewRadius` yards from its middle; north is up until `rotate` is true.
Minimap = CreateFrame('Frame', 'Minimap')
Minimap.width, Minimap.height = 140, 140
viewRadius, rotate, radiusReads = 100, false, 0
C_Minimap = { GetViewRadius = function() radiusReads = radiusReads + 1; return viewRadius end }
C_CVar = { GetCVarBool = function(name) if name == 'rotateMinimap' then return rotate end end }
-- The marks a layer shows now, and where they stand: 'x,y' in whole numbers, sorted as text.
function marksOf(layer)
  local out = {}
  if layer and layer:IsVisible() then
    for _, mark in ipairs(layer.marks) do if mark:IsShown() then out[#out + 1] = mark end end
  end
  return out
end
function mapMarks() return marksOf(EverlootFarmMapMarks) end
function miniMarks() return marksOf(EverlootFarmMinimapMarks) end
function places(list)
  local out = {}
  for i, mark in ipairs(list) do out[i] = string.format('%d,%d', math.floor(mark.point[4] + 0.5), math.floor(mark.point[5] + 0.5)) end
  table.sort(out)
  return table.concat(out, ' ')
end
function marksRunning() return EverlootFarmMarksFrame ~= nil and EverlootFarmMarksFrame:IsShown() end
-- The game's own clock, a tenth of a second at a time: a driver's script runs only while the driver is shown.
function tick(seconds)
  for _ = 1, math.floor(seconds * 10 + 0.5) do
    if marksRunning() then EverlootFarmMarksFrame.scripts.OnUpdate(EverlootFarmMarksFrame, 0.1) end
    local arrow = EverlootFarmArrowFrame
    if arrow and arrow.driver:IsShown() then arrow.driver.scripts.OnUpdate(arrow.driver, 0.1) end
  end
end
"""

BEFORE = ["core.lua", "modules/auctions.lua", "modules/gold.lua", "modules/roster.lua", "modules/ledger.lua",
          "modules/prices.lua", "modules/drops.lua", "modules/gph.lua", "modules/options.lua"]
AFTER = ["modules/crafting_sources.lua", "modules/crafting.lua", "modules/view_gold.lua", "modules/view_characters.lua", "modules/view_guilds.lua", "modules/view_collection.lua",
         "modules/view_professions.lua", "modules/minimap.lua"]


def fresh(saved: str = "nil", api: str = "", window: bool = True, extra: tuple = ()):
    """`extra` are more files loaded after BEFORE, such as the recording modules a view reads."""
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(api)
    lua.execute(f"EverlootDB = {saved}")
    for file in [*BEFORE, *extra]:
        lua.execute((root / file).read_text(encoding="utf-8"))
    # Every global that exists before the window's file runs; the window may add its own frame name only.
    lua.execute("globalsBefore = {}; for k in pairs(_G) do globalsBefore[k] = true end")
    if window:
        lua.execute((root / "modules" / "window.lua").read_text(encoding="utf-8"))
    for file in AFTER:
        lua.execute((root / file).read_text(encoding="utf-8"))
    lua.execute("Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')")
    return lua
