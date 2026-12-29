-- Farm helper arrow: while a gold per hour session runs, a small arrow that points to the player's next ore or herb
-- spot, with its distance. The spots are the farm helper's own (farm.lua): those of the picked farm, or of the zone the
-- player is in when none is picked, without the groups switched off. A.Order puts them in order: longest waiting first,
-- distance counted. Where the game gives no facing the arrow is left out and the direction is said in words
-- ("north-east"). In a dungeon or raid, where the game gives no position, and outside the picked farm nothing is shown.
-- Nothing is guessed. Display only: it moves, targets, casts, uses and gathers nothing, and it saves nothing but the
-- place the player dragged it to, which farm.lua keeps.
-- farm_arrow_contract.py lists every game call this file may make. The switch is the farm helper's
-- (EverlootDB.toggles.farm); the Arrow button in the helper's window turns the arrow alone off.

local E = Everloot
local A = {}
E.FarmArrow = A

A.TURN_SECONDS = 0.1  -- while the arrow shows, how often position and facing are read again
A.LOOK_SECONDS = 1    -- how often the next spot is chosen again; also how often it looks while it has none to show
A.NEAR_YARDS = 60     -- a spot nearer than this counts as this far, so that standing beside one does not make it win
A.ARRIVE_YARDS = 15   -- this close the player is at the spot: mined or found empty, the arrow goes on to the next
A.MAP_WIDE = 1.5      -- a zone map is this much wider than high; used only when the client gives no world position
A.TEXTURE = "Interface\\AddOns\\Everloot\\media\\arrow"
-- Where it stands until the player drags it, from the middle of the screen: above the character and below the game's
-- red messages, which end 202 above the middle on the smallest screen.
A.PLACE_X = 0
A.PLACE_Y = 140

local KIND_NAME = { ore = "Ore", herb = "Herb" }
local KIND_DONE = { ore = "mined", herb = "picked" }
local COMPASS = { "north", "north-west", "west", "south-west", "south", "south-east", "east", "north-east" }
local READY = "ready (an arrow to your next spot while a session runs)"

local frame
local target     -- what the arrow points to now: { spot, yards, waited }
local seen = {}  -- by spot: when the player was last at it. In memory only, so it is gone after a reload.
local failed = false

-- What went wrong, for /everloot status.
local function report(err)
  failed = true
  E:SetNote("farmarrow", "error: " .. tostring(err))
end

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a = pcall(fn, ...)
  if ok then return E.Readable(a) end
end

--- The spots in the order the arrow takes them, best first, each as { spot, yards, waited }: longest waiting first,
--- distance counted. A spot counts by the seconds it has waited for each yard of the way to it. So of two spots equally
--- far, the one that waited longer comes first; of two that waited equally long, the nearer one. A spot has waited
--- since it was last mined or picked, or since the player was last at it (`seenAt`, by spot), whichever is later: one
--- found empty waits again. A spot the player was at less than F.VISIT_SECONDS ago comes after every other one. Spots
--- that cannot be compared with `here`, as on another continent, are left out. It makes no game call and changes
--- nothing it is given.
function A.Order(spots, here, now, seenAt)
  local F = E.Farm
  local list = {}
  for _, spot in ipairs(spots) do
    local yards = F.Yards(spot, here)
    if yards then
      local waited = math.max(0, now - math.max(spot.last, seenAt and seenAt[spot] or 0))
      list[#list + 1] = { spot = spot, yards = yards, waited = waited, fresh = waited < F.VISIT_SECONDS,
        score = waited / math.max(yards, A.NEAR_YARDS) }
    end
  end
  table.sort(list, function(a, b)
    if a.fresh ~= b.fresh then return b.fresh end
    if a.score ~= b.score then return a.score > b.score end
    if a.waited ~= b.waited then return a.waited > b.waited end
    if a.yards ~= b.yards then return a.yards < b.yards end
    if a.spot.x ~= b.spot.x then return a.spot.x < b.spot.x end
    return a.spot.y < b.spot.y
  end)
  return list
end

--- The direction from `here` to `spot` in radians, counted counter-clockwise from north as the game counts the player's
--- facing. Nil when the two cannot be compared or are the same place. In the world x runs north and y west; on a zone
--- map x runs east and y south.
function A.Bearing(here, spot)
  local north, west
  if here.wx and spot.wx then
    if here.continent ~= spot.continent then return nil end
    north, west = spot.wx - here.wx, spot.wy - here.wy
  elseif here.mapId == spot.mapId then
    north, west = here.y - spot.y, (here.x - spot.x) * A.MAP_WIDE
  else
    return nil
  end
  if north == 0 and west == 0 then return nil end
  return math.atan2(west, north) % (2 * math.pi)
end

--- A direction in words: "north", "north-west" and so on, the nearest of eight.
function A.Compass(bearing)
  return COMPASS[math.floor(bearing / (math.pi / 4) + 0.5) % 8 + 1]
end

local function plain(text) return (tostring(text):gsub("|", "||")) end

local function nameOf(spot)
  return plain(spot.name or KIND_NAME[spot.kind] or "Node")
end

-- "120 yd". Without a world position the yards come from the zone map's percentages, which is rough, and it says so.
local function distance(entry, here)
  local exact = here.wx and entry.spot.wx
  return string.format(exact and "%d yd" or "about %d yd", math.floor(entry.yards + 0.5))
end

local function inInstance()
  return read(IsInInstance) == true
end

-- Where the player stands and the next spot from there; nothing in an instance or without a position, and no spot
-- where there is none to go to. The spots the player stands at count as seen, and the arrow never points to one of
-- them: with every spot just visited, the next one is the best that is a way off.
local function look()
  local F = E.Farm
  if inInstance() then return nil end
  local here = F.Here()
  if not here then return nil end
  local spots, now = F.Route(here), time()
  for _, spot in ipairs(spots) do
    local yards = F.Yards(spot, here)
    if yards and yards <= A.ARRIVE_YARDS then seen[spot] = now end
  end
  for _, entry in ipairs(A.Order(spots, here, now, seen)) do
    if entry.yards > A.ARRIVE_YARDS then return here, entry end
  end
  return here
end

--- The farm helper window's line about the next spot ("Next spot: Copper Vein, 120 yd north-east, mined 12 min ago"),
--- or nil where there is none to name.
function A.Line()
  local ok, here, entry = pcall(look)
  if not ok then report(here) end
  if not ok or not entry then return nil end
  local spot, bearing = entry.spot, A.Bearing(here, entry.spot)
  return string.format("Next spot: %s, %s%s, %s %s", nameOf(spot), distance(entry, here), bearing and " " .. A.Compass(bearing) or "",
    KIND_DONE[spot.kind] or "visited", E.Farm.Ago(spot.last))
end

local function put(text, value)
  if text.value ~= value then
    text.value = value
    text:SetText(value)
  end
end

-- The end of a drag: the arrow stays where it was let go, and farm.lua keeps the place, so the game need not keep a
-- second one. Also when the arrow hides or lets the mouse go while it is held.
local function drop(self)
  if not self.moving then return end
  self.moving = false
  self:StopMovingOrSizing()
  self:SetUserPlaced(false)
  local x, y = self:GetCenter()
  if type(x) ~= "number" or type(y) ~= "number" then return end
  x, y = x - UIParent:GetWidth() / 2, y - UIParent:GetHeight() / 2
  self:ClearAllPoints()
  self:SetPoint("CENTER", UIParent, "CENTER", x, y)
  local F = E.Farm
  F.PlaceArrow(x, y)
end

--- Draws the arrow again. `choose` also chooses the next spot again; without it only position and facing are read.
function A.Update(choose)
  if not frame then return end
  local F = E.Farm
  local here, entry
  if choose or not target then
    here, entry = look()
  elseif not inInstance() then
    here = F.Here()
    local yards = here and F.Yards(target.spot, here)
    if yards then entry = { spot = target.spot, yards = yards, waited = target.waited } end
  end
  target = entry
  if not entry then return frame:Hide() end
  local bearing, facing = A.Bearing(here, entry.spot), read(GetPlayerFacing)
  -- It turns only when the game says where the player faces; else the direction stands beside the distance in words.
  local turns = false
  if bearing and type(facing) == "number" and frame.arrow.SetRotation then turns = true end
  if turns then frame.arrow:SetRotation(bearing - facing) end
  frame.arrow:SetShown(turns)
  -- The arrow's square takes the mouse, to be dragged. With the direction in words it is empty and lets clicks through.
  if frame.mouse ~= turns then
    drop(frame)
    frame.mouse = turns
    frame:EnableMouse(turns)
  end
  put(frame.name, nameOf(entry.spot))
  put(frame.where, distance(entry, here) .. (not turns and bearing and " " .. A.Compass(bearing) or ""))
  frame:Show()
end

-- No arrow for now. What looks once a second goes on, so after a failure the next look tries again.
local function hide()
  target = nil
  if frame then frame:Hide() end
end

local function stop()
  hide()
  if frame then frame.driver:Hide() end
end

-- The helper and its arrow are on, and this character's session runs: neither paused nor waiting.
local function wanted()
  local F, G = E.Farm, E.Gph
  if not (F and G and E.gphHooked and E:IsEnabled("farm") and F.ArrowOn()) then return false end
  local s = G.Current()
  return s ~= nil and s.runningSince ~= nil
end

local function build()
  local F = E.Farm
  local f = CreateFrame("Frame", "EverlootFarmArrowFrame", UIParent)
  f:Hide()
  f:SetSize(64, 64)  -- only the arrow's own square takes the mouse; the two lines below it do not
  local x, y = F.ArrowPlace()
  f:SetPoint("CENTER", UIParent, "CENTER", x or A.PLACE_X, y or A.PLACE_Y)
  f:SetMovable(true)
  f:EnableMouse(true)
  f.mouse, f.moving = true, false
  f:SetClampedToScreen(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", function(self)
    self.moving = true
    self:StartMoving()
  end)
  f:SetScript("OnDragStop", drop)
  f:SetScript("OnHide", drop)
  -- A plain texture of the addon's own, as the feasibility check asked: no map pin and nothing the game protects.
  f.arrow = f:CreateTexture(nil, "ARTWORK")
  f.arrow:SetTexture(A.TEXTURE)
  f.arrow:SetSize(56, 56)
  f.arrow:SetPoint("CENTER", 0, 0)
  f.arrow:SetVertexColor(0.94, 0.78, 0.35)
  -- The game's outlined fonts, and a dark rim in the picture: both stay readable on sand and snow.
  f.name = f:CreateFontString(nil, "OVERLAY", "GameFontNormalOutline")
  f.name:SetPoint("TOP", f, "BOTTOM", 0, -2)
  f.name:SetWidth(180)
  f.where = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightOutline")
  f.where:SetPoint("TOP", f.name, "BOTTOM", 0, -2)
  f.where:SetWidth(180)
  -- The game runs this only while the driver is shown, and A.Check shows it only while a session runs.
  f.driver = CreateFrame("Frame", nil, UIParent)
  f.driver:Hide()
  local turned, chosen = 0, 0
  f.driver:SetScript("OnUpdate", function(_, dt)
    turned, chosen = turned + (dt or 0), chosen + (dt or 0)
    if chosen >= A.LOOK_SECONDS then
      turned, chosen = 0, 0
      return A.Check()
    end
    if not target or turned < A.TURN_SECONDS then return end
    turned = 0
    local ok, err = pcall(A.Update, false)
    if not ok then
      report(err)
      hide()
    end
  end)
  return f
end

--- Shows the arrow while there is a reason to, and stops it otherwise. Called when a session starts, pauses or stops
--- (gph.lua), when the helper or the arrow is switched, when the player enters the world, and once a second while it runs.
--- A failure hides the arrow and stands in /everloot status until a look works again.
function A.Check()
  local ok, err = pcall(function()
    if not wanted() then return stop() end
    if not frame then frame = build() end
    frame.driver:Show()
    A.Update(true)
    if failed then
      failed = false
      E:SetNote("farmarrow", READY)
    end
  end)
  if not ok then
    report(err)
    pcall(hide)
  end
end

E:RegisterModule("farmarrow", function()
  local f = E.frame
  pcall(function() f:RegisterEvent("PLAYER_ENTERING_WORLD") end)
  -- A session that was running before a reload goes on when the player is back in the world (gph.lua).
  f:HookScript("OnEvent", function(_, event)
    if event == "PLAYER_ENTERING_WORLD" then A.Check() end
  end)
  A.Check()
  return READY
end, "farm")
