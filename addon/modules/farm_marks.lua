-- Farm helper marks: while a gold per hour session runs, a mark for each of the player's ore and herb spots on the
-- world map and on the minimap. The spots are the ones the arrow may use (farm.lua): those of the picked farm, or of
-- the zone the player is in when none is picked, without the groups switched off. The world map shows the ones that
-- are on the map it shows; the minimap the ones in its reach, following its zoom and, when it turns with the player,
-- the player's facing. In a dungeon or raid and where the game gives no position nothing is shown, and the minimap
-- shows nothing when it turns and the game gives no facing. Nothing is guessed.
-- The marks are plain textures of the addon's own on two frames of its own that take no mouse: no map pin, no data
-- provider and nothing the game protects. None is made in combat. Display only: it moves, targets, casts, uses and
-- gathers nothing, and it saves nothing; farm.lua keeps the four settings of the Helpers settings page.
-- farm_marks_contract.py lists every game call this file may make. The switch is the farm helper's
-- (EverlootDB.toggles.farm).

local E = Everloot
local M = {}
E.FarmMarks = M

M.TICK_SECONDS = 0.2  -- while a session runs, how often the marks are placed again: five times a second
M.LOOK_SECONDS = 1    -- after a failure, how long until the next try
M.TEXTURE = "Interface\\AddOns\\Everloot\\media\\mark"
M.SIZES = { small = 8, medium = 12, large = 16 }  -- how wide a mark is on the screen, by the size the player chose

local TINT = { ore = { 1, 0.7, 0.2 }, herb = { 0.35, 0.85, 0.4 } }
-- What a minimap shape another addon reports may name after its hyphen: a side, or a corner.
local SIDES, CORNERS = " TOP BOTTOM LEFT RIGHT ", " TOPLEFT TOPRIGHT BOTTOMLEFT BOTTOMRIGHT "
local READY = "ready (marks on the map and minimap while a session runs)"

local driver     -- what places the marks again; the game runs it only while it is shown
local map, mini  -- the two layers: a frame of the addon's own over the world map's canvas, and one over the minimap
local failed = false

-- What went wrong, for /everloot status.
local function report(err)
  failed = true
  E:SetNote("farmmarks", "error: " .. tostring(err))
end

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a = pcall(fn, ...)
  if ok then return E.Readable(a) end
end

local function usable(n)
  return type(n) == "number" and n > 0
end

local function among(names, name)
  return string.find(names, " " .. name .. " ", 1, true) ~= nil
end

--- Where a spot stands on the minimap: right and up from its middle, in the minimap's own units. `north` and `west`
--- are the yards from the player to the spot, `radius` the yards the minimap shows from its middle to its edge and
--- `half` half its width. `facing` is the player's facing when the minimap turns with the player, counted as the game
--- counts it; nil when north is up. It makes no game call.
function M.Offset(north, west, radius, half, facing)
  local scale = half / radius
  if not facing then return -west * scale, north * scale end
  local sin, cos = math.sin(facing), math.cos(facing)
  return (north * sin - west * cos) * scale, (north * cos + west * sin) * scale
end

--- Whether a place `x` right and `y` up from the minimap's middle is on the minimap, which reaches `reach` from its
--- middle. It is round as the game draws it, or has the shape another addon reports through GetMinimapShape: "SQUARE",
--- or a name that says which corners are round ("CORNER-TOPLEFT": that one; "SIDE-LEFT": the two on that side;
--- "TRICORNER-TOPLEFT": all but the one opposite). A name it does not know counts as round. It makes no game call.
function M.Inside(x, y, reach, shape)
  if math.abs(x) > reach or math.abs(y) > reach then return false end
  local vertical, horizontal = y >= 0 and "TOP" or "BOTTOM", x >= 0 and "RIGHT" or "LEFT"
  local form, where = string.match(shape or "", "^(%u+)-(%u+)$")
  local round = true
  if shape == "SQUARE" then round = false
  elseif form == "CORNER" and among(CORNERS, where) then round = where == vertical .. horizontal
  elseif form == "SIDE" and among(SIDES, where) then round = where == vertical or where == horizontal
  elseif form == "TRICORNER" and among(CORNERS, where) then round = where ~= (y >= 0 and "BOTTOM" or "TOP") .. (x >= 0 and "LEFT" or "RIGHT") end
  return not round or x * x + y * y <= reach * reach
end

local function inInstance()
  return read(IsInInstance) == true
end

local function inCombat()
  return read(InCombatLockdown) == true
end

-- One frame of the addon's own over `parent`, which takes no mouse, and the marks made on it so far.
local function layer(name, parent)
  local f = CreateFrame("Frame", name, parent)
  f:SetAllPoints(parent)
  f:EnableMouse(false)
  f.marks, f.used, f.short = {}, 0, false
  return f
end

-- Before the marks of a layer are placed again: none is used yet, and none was found missing.
local function begin(f)
  f.used, f.short = 0, false
end

-- One mark of a layer at `x`, `y` from the layer's `corner`. A new one is made only when the layer has none left, and
-- never in combat: then this spot and the ones after it go without until the marks are placed again after it.
local function put(f, spot, corner, x, y, size)
  if f.short then return end
  local mark = f.marks[f.used + 1]
  if not mark then
    if inCombat() then
      f.short = true
      return
    end
    mark = f:CreateTexture(nil, "ARTWORK")
    mark:SetTexture(M.TEXTURE)
    f.marks[f.used + 1] = mark
  end
  f.used = f.used + 1
  local tint = TINT[spot.kind == "herb" and "herb" or "ore"]
  mark:SetVertexColor(tint[1], tint[2], tint[3])
  mark:SetSize(size, size)
  mark:SetPoint("CENTER", f, corner, x, y)
  mark:Show()
end

-- After the marks of a layer were placed: the opacity the player chose, and no mark left over from last time.
local function finish(f)
  local F = E.Farm
  f:SetAlpha(tonumber(string.match(F.Mark("opacity"), "%d+")) / 100)
  for i = f.used + 1, #f.marks do f.marks[i]:Hide() end
end

-- A layer that left the screen keeps no marks, so that the world map does not open with those of the map it showed
-- last. Done once, not at every look.
local function clear(f)
  if f.used == 0 then return end
  f.used = 0
  for i = 1, #f.marks do f.marks[i]:Hide() end
end

-- The minimap: each spot in its reach, at its place from the player. It needs the player's world position and how far
-- the minimap shows; when the minimap turns with the player it needs the facing too. Without them it shows none.
local function drawMini(here, spots)
  local F = E.Farm
  begin(mini)
  local width, radius = E.Readable(Minimap:GetWidth()), C_Minimap and read(C_Minimap.GetViewRadius)
  local turns, facing = C_CVar and read(C_CVar.GetCVarBool, "rotateMinimap"), nil
  if turns == true then
    facing = read(GetPlayerFacing)
    if type(facing) ~= "number" then turns = nil end
  end
  if here and usable(width) and usable(radius) and turns ~= nil then
    local shape, size, half = read(GetMinimapShape), M.SIZES[F.Mark("size")], width / 2
    if type(shape) ~= "string" then shape = nil end
    for _, spot in ipairs(spots) do
      -- Yards are compared on one continent only; a player without a world position has no continent either.
      if spot.wx and spot.continent == here.continent then
        local x, y = M.Offset(spot.wx - here.wx, spot.wy - here.wy, radius, half, facing)
        -- A mark that would reach over the edge is left out, not moved onto the edge.
        if M.Inside(x, y, half - size / 2, shape) then put(mini, spot, "CENTER", x, y, size) end
      end
    end
  end
  finish(mini)
end

-- The level at which the game draws its points of interest on the world map: above the map's own picture, which the
-- game draws far above the canvas, and below the player's own place.
local function poiLevel()
  local ok, level = pcall(function()
    return WorldMapFrame:GetPinFrameLevelsManager():GetValidFrameLevel("PIN_FRAME_LEVEL_AREA_POI")
  end)
  if ok then return E.Readable(level) end
end

-- The world map: the spots that are on the map it shows, each at its place on that map. The canvas grows as the map
-- is zoomed, so a mark is made smaller by as much and keeps its size on the screen. The layer is lifted to the level
-- of the game's points of interest, or the map's picture would cover the marks; without that level it stays put.
local function drawMap(here, spots)
  local F = E.Farm
  begin(map)
  local level = poiLevel()
  if type(level) == "number" and level ~= map.lifted then
    map.lifted = level
    map:SetFrameLevel(level)
  end
  local shown = read(WorldMapFrame.GetMapID, WorldMapFrame)
  local width, height = E.Readable(map.canvas:GetWidth()), E.Readable(map.canvas:GetHeight())
  local scale = E.Readable(map.canvas:GetScale())
  if here and type(shown) == "number" and usable(width) and usable(height) and usable(scale) then
    local size = M.SIZES[F.Mark("size")] / scale
    for _, spot in ipairs(spots) do
      if spot.mapId == shown then put(map, spot, "TOPLEFT", width * spot.x / 100, -height * spot.y / 100, size) end
    end
  end
  finish(map)
end

-- Places the marks of both layers again. A layer that is missing is made, outside combat. One that is switched off or
-- not on the screen, as the world map is while it is closed, is neither read nor drawn.
local function update()
  local F = E.Farm
  local onMini, onMap = F.Mark("minimap"), F.Mark("map")
  if (onMini and not mini or onMap and not map) and not inCombat() then
    if onMini and not mini and type(Minimap) == "table" then mini = layer("EverlootFarmMinimapMarks", Minimap) end
    local canvas = onMap and not map and type(WorldMapFrame) == "table" and read(WorldMapFrame.GetCanvas, WorldMapFrame)
    if type(canvas) == "table" then
      map = layer("EverlootFarmMapMarks", canvas)
      map.canvas = canvas
    end
  end
  if mini then mini:SetShown(onMini) end
  if map then map:SetShown(onMap) end
  onMini, onMap = onMini and mini ~= nil and mini:IsVisible() == true, onMap and map ~= nil and map:IsVisible() == true
  if mini and not onMini then clear(mini) end
  if map and not onMap then clear(map) end
  if not (onMini or onMap) then return end
  local here = not inInstance() and F.Here() or nil
  local spots = here and F.Route(here) or {}
  if onMini then drawMini(here, spots) end
  if onMap then drawMap(here, spots) end
end

-- No marks for now. The driver goes on, so after a failure the next look tries again.
local function hide()
  if mini then mini:Hide() end
  if map then map:Hide() end
end

local function stop()
  hide()
  if driver then driver:Hide() end
end

-- The helper and at least one of the two kinds of marks are on, and this character's session runs: neither paused
-- nor waiting.
local function wanted()
  local F, G = E.Farm, E.Gph
  if not (F and G and E.gphHooked and E:IsEnabled("farm")) then return false end
  if not (F.Mark("map") or F.Mark("minimap")) then return false end
  local s = G.Current()
  return s ~= nil and s.runningSince ~= nil
end

local function build()
  -- The game runs this only while the driver is shown, and M.Check shows it only while a session runs.
  local f = CreateFrame("Frame", "EverlootFarmMarksFrame", UIParent)
  f:Hide()
  local waited = 0
  f:SetScript("OnUpdate", function(_, dt)
    waited = waited + (dt or 0)
    if waited < (failed and M.LOOK_SECONDS or M.TICK_SECONDS) then return end
    waited = 0
    M.Check()
  end)
  return f
end

--- Shows the marks while there is a reason to, and stops them otherwise. Called when a session starts, pauses or stops
--- (gph.lua), when the helper or one of the marks' settings is switched (options.lua), when the player enters the
--- world, and five times a second while a session runs. A failure hides the marks and stands in /everloot status
--- until a look works again; the next one comes a second later.
function M.Check()
  local ok, err = pcall(function()
    if not wanted() then return stop() end
    if not driver then driver = build() end
    driver:Show()
    update()
    if failed then
      failed = false
      E:SetNote("farmmarks", READY)
    end
  end)
  if not ok then
    report(err)
    pcall(hide)
  end
end

E:RegisterModule("farmmarks", function()
  local f = E.frame
  pcall(function() f:RegisterEvent("PLAYER_ENTERING_WORLD") end)
  -- A session that was running before a reload goes on when the player is back in the world (gph.lua).
  f:HookScript("OnEvent", function(_, event)
    if event == "PLAYER_ENTERING_WORLD" then M.Check() end
  end)
  M.Check()
  return READY
end, "farm")
