-- Farm helper: one window for a farming session. Above, the farm the player picked and the gold per hour session (gph.lua)
-- with one button to start or stop it; below, one of three lists. A farm is a zone, picked for mining or for herbs in
-- Suggested farms; it stays picked until the player picks another or clears it, and the session never depends on it. Suggested farms (farm_suggest.lua) is what ore and herbs sell for and the
-- zones they are found in. Your spots is where the player gathered, grouped when close together, each with the time
-- since it was last mined or picked. A spot is where the player stood when the loot window opened, not the node itself, and
-- the age is all it says: the game does not tell when a node returns, so nothing here guesses it.
-- Your zones is the player's own gold per hour in each zone, from their finished sessions (gph.lua).
-- While a session runs, an arrow points to the next spot (farm_arrow.lua) and the spots are marked on the world map and
-- the minimap (farm_marks.lua); this file says which spots they may use and keeps their settings.
-- Everything stays in EverlootDB.farm. It is not a record: it never goes through E:Store, no uploader reads it and
-- nothing here is sent or shared. Display only: it moves, targets, casts, uses and gathers nothing. farm_contract.py
-- lists every game call this file may make. Opened by the Farm helper button in the window's Gold tab (view_gold.lua) or
-- /everloot gph farm; the switch is EverlootDB.toggles.farm.

local E = Everloot
local F = {}
E.Farm = F

F.MAX_SPOTS = 2000       -- spots kept; past that the one not visited for the longest time makes room
F.GROUP_YARDS = 60       -- a spot this close to another one is in its group
F.SAME_SPOT_YARDS = 10   -- the same kind of node this close is the same spot, mined from a few yards apart
F.VISIT_SECONDS = 120    -- loot windows on one spot within this time are one visit
-- Used only when the client gives no world position: about how many yards 1% of a zone map is. Rough on purpose.
F.YARDS_PER_PERCENT = 40
F.ROWS = 12              -- list rows the window shows at once
F.SESSION_SECONDS = 1    -- while shown, how often the session's numbers are read again
F.LIST_SECONDS = 10      -- and the list, when nothing new was gathered
F.NAME_TRIES = 5         -- how many times the list is read again, a second apart, while an item's name or the price file loads

local KIND_NAME = { ore = "Ore", herb = "Herb" }
local KIND_WORK = { ore = "Mining", herb = "Herbs" }
local WIDTH, HEIGHT, ROW_HEIGHT = 560, 604, 18

local panel
local offset, showOff = 0, false
local mode, onlyKind, onlyMap = "farms", nil, nil  -- "farms", "spots" or "zones"; ore, herb or both; one zone's spots or all
local revision, tries = 0, 0  -- counts changes to the saved spots; how often a loading name was waited for
local notSaved  -- why the last node was not saved, as the window says it; nil when it was

local function say(msg) print("Everloot: " .. msg) end

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b) end
end

--- The saved spots and groups, or nil while nothing was ever saved (`create` makes the table).
local function data(create)
  local db = EverlootDB.farm
  if type(db) ~= "table" then
    if not create then return nil end
    db = {}
    EverlootDB.farm = db
  end
  if type(db.spots) ~= "table" then db.spots = {} end
  if type(db.groups) ~= "table" then db.groups = {} end
  db.nextGroup = type(db.nextGroup) == "number" and db.nextGroup or 1
  return db
end

-- Where the player stands: the zone map and the place on it (0 to 100), and the world position in yards when the
-- client gives one. Nil without a place, as in an instance.
local function place()
  if not (C_Map and C_Map.GetBestMapForUnit and C_Map.GetPlayerMapPosition) then return nil end
  local mapId = read(C_Map.GetBestMapForUnit, "player")
  if type(mapId) ~= "number" then return nil end
  local pos = read(C_Map.GetPlayerMapPosition, mapId, "player")
  local x, y = type(pos) == "table" and E.Readable(pos.x), type(pos) == "table" and E.Readable(pos.y)
  if type(x) ~= "number" or type(y) ~= "number" then return nil end
  local here = { mapId = mapId, x = x * 100, y = y * 100 }
  if C_Map.GetWorldPosFromMapPos then
    local continent, world = read(C_Map.GetWorldPosFromMapPos, mapId, pos)
    local wx, wy = type(world) == "table" and E.Readable(world.x), type(world) == "table" and E.Readable(world.y)
    if type(continent) == "number" and type(wx) == "number" and type(wy) == "number" then
      here.continent, here.wx, here.wy = continent, wx, wy
    end
  end
  if C_Map.GetMapInfo then
    local info = read(C_Map.GetMapInfo, mapId)
    local name = type(info) == "table" and E.Readable(info.name)
    if type(name) == "string" and name ~= "" then here.zone = name end
  end
  return here
end

--- Yards between two places, or nil when they cannot be compared.
local function yards(a, b)
  if a.wx and b.wx then
    if a.continent ~= b.continent then return nil end
    return math.sqrt((a.wx - b.wx) ^ 2 + (a.wy - b.wy) ^ 2)
  end
  if a.mapId ~= b.mapId then return nil end
  return math.sqrt((a.x - b.x) ^ 2 + (a.y - b.y) ^ 2) * F.YARDS_PER_PERCENT
end

-- For the arrow (farm_arrow.lua): where the player stands, and the yards between two places.
F.Here = place
F.Yards = yards

-- A node is where it is on one realm only, so spots of another realm are neither matched nor listed. Only the server
-- id says which realm it is: the name can be blank, and two servers can share one, so it is kept but never compared.
-- Nil when the game gives no id: then nothing is saved, listed or switched, since it could be any realm's.
local function thisRealm()
  local name, id = E.RealmIdentity()
  if not id then return nil end
  return { id = id, name = name }
end

local function onRealm(spot, realm)
  return spot.realmId == realm.id
end

local function dropOldest(db)
  local oldest
  for i, spot in ipairs(db.spots) do
    if not oldest or spot.last < db.spots[oldest].last then oldest = i end
  end
  local gone = table.remove(db.spots, oldest)
  for _, spot in ipairs(db.spots) do if spot.group == gone.group then return end end
  db.groups[gone.group] = nil
end

-- The group a new spot joins: the nearest spot's, when that is close enough. Groups the new spot connects become
-- one, but a group the player switched off never takes in, or is taken in by, one that is on.
local function groupFor(db, here, realm)
  local nearest, distance
  local close = {}
  for _, spot in ipairs(db.spots) do
    if onRealm(spot, realm) then
      local d = yards(spot, here)
      if d and d <= F.GROUP_YARDS then
        close[spot.group] = true
        if not distance or d < distance then nearest, distance = spot.group, d end
      end
    end
  end
  if not nearest then
    nearest = db.nextGroup
    db.nextGroup = nearest + 1
    db.groups[nearest] = {}
    return nearest
  end
  local off = db.groups[nearest] and db.groups[nearest].off
  for id in pairs(close) do
    if id ~= nearest and (db.groups[id] and db.groups[id].off) == off then
      for _, spot in ipairs(db.spots) do if spot.group == id then spot.group = nearest end end
      db.groups[id] = nil
    end
  end
  return nearest
end

-- The ores or herbs that came out of a spot, for the zones in the suggested farms.
local function addItems(spot, kind, items)
  local S = E.FarmSuggest
  for _, id in ipairs(S and type(items) == "table" and items or {}) do
    if S.Lists(kind, id) then
      if type(spot.items) ~= "table" then spot.items = {} end
      spot.items[id] = true
    end
  end
end

local function save(kind, name, objectId, items)
  local here, realm = place(), thisRealm()
  notSaved = not here and "The game gave no position for your last node, so it was not saved."
    or not realm and "The game did not say which realm you are on, so your last node was not saved." or nil
  if notSaved then return end
  local db, now = data(true), time()
  revision = revision + 1
  name = E.Readable(name)
  name = type(name) == "string" and name ~= "" and name:sub(1, 80) or nil
  local found, distance
  for _, spot in ipairs(db.spots) do
    -- Another kind of node beside this one (tin next to copper) is a spot of its own, with its own time.
    if spot.kind == kind and spot.objectId == objectId and onRealm(spot, realm) then
      local d = yards(spot, here)
      if d and d <= F.SAME_SPOT_YARDS and (not distance or d < distance) then found, distance = spot, d end
    end
  end
  if found then
    if math.abs(now - found.last) > F.VISIT_SECONDS then found.visits = found.visits + 1 end
    found.last = now
    found.name = name or found.name
    found.realm = realm.name or found.realm
    addItems(found, kind, items)
    return
  end
  while #db.spots >= F.MAX_SPOTS do dropOldest(db) end
  here.kind, here.objectId, here.name, here.last, here.visits = kind, objectId, name, now, 1
  here.realm, here.realmId = realm.name, realm.id
  here.group = groupFor(db, here, realm)
  addItems(here, kind, items)
  db.spots[#db.spots + 1] = here
end

--- One group switched off or on again. Off leaves the list; its spots are kept and still updated.
function F.SetGroup(id, on)
  local db = data()
  if not db or not db.groups[id] then return end
  db.groups[id].off = not on or nil
  revision = revision + 1
  F.Refresh(true)
end

--- The groups on this realm with their spots, the zone the player is in first, then the last visited. `off` gives the
--- switched-off ones. Also returns how many groups are switched off.
function F.Groups(off)
  local db, realm = data(), thisRealm()
  if not db or not realm then return {}, 0 end
  local byId, list, offCount = {}, {}, 0
  for _, spot in ipairs(db.spots) do
    if onRealm(spot, realm) then
      local group = byId[spot.group]
      if not group then
        local isOff = db.groups[spot.group] ~= nil and db.groups[spot.group].off == true
        group = { id = spot.group, off = isOff, spots = {}, last = 0 }
        byId[spot.group] = group
        if isOff then offCount = offCount + 1 end
        if isOff == (off == true) then list[#list + 1] = group end
      end
      group.spots[#group.spots + 1] = spot
      if spot.last >= group.last then group.last, group.zone, group.mapId = spot.last, spot.zone, spot.mapId end
    end
  end
  local here = C_Map and read(C_Map.GetBestMapForUnit, "player")
  table.sort(list, function(a, b)
    local ha, hb = a.mapId == here, b.mapId == here
    if ha ~= hb then return ha end
    if a.last ~= b.last then return a.last > b.last end
    return a.id < b.id
  end)
  for _, group in ipairs(list) do
    table.sort(group.spots, function(a, b)
      if a.last ~= b.last then return a.last > b.last end
      if a.x ~= b.x then return a.x < b.x end
      return a.y < b.y
    end)
  end
  return list, offCount
end

--- Where the player gathered each ore or herb: { [itemId] = { [mapId] = { count = spots, zone = name } } }. This realm
--- only, without the groups switched off. A spot from before the items were kept joins on its next visit. Also returns
--- every zone with a spot, those included: { [mapId] = true }.
function F.ItemZones()
  local out, maps = {}, {}
  for _, group in ipairs((F.Groups())) do
    for _, spot in ipairs(group.spots) do
      maps[spot.mapId] = true
      for id in pairs(type(spot.items) == "table" and spot.items or {}) do
        local zones = out[id] or {}
        out[id] = zones
        local zone = zones[spot.mapId] or { count = 0, zone = spot.zone }
        zones[spot.mapId] = zone
        zone.count = zone.count + 1
      end
    end
  end
  return out, maps
end

--- "just now", "12 min ago", "3 h 5 min ago", "2 d 4 h ago".
function F.Ago(at)
  local minutes = math.floor(math.max(0, time() - at) / 60)
  if minutes < 1 then return "just now" end
  if minutes < 60 then return minutes .. " min ago" end
  local hours = math.floor(minutes / 60)
  if hours < 24 then return string.format("%d h %d min ago", hours, minutes % 60) end
  return string.format("%d d %d h ago", math.floor(hours / 24), hours % 24)
end

local function plain(text) return (tostring(text):gsub("|", "||")) end

local function clock(seconds)
  return string.format("%d:%02d:%02d", math.floor(seconds / 3600), math.floor(seconds % 3600 / 60), seconds % 60)
end

-- A zone's name as the game gives it now, else as it was saved.
local function zoneName(map, saved)
  local info = C_Map and read(C_Map.GetMapInfo, map)
  local name = type(info) == "table" and E.Readable(info.name)
  if type(name) ~= "string" or name == "" then name = type(saved) == "string" and saved or "Map " .. map end
  return plain(name)
end

-- A map id is a whole number above zero.
local function isMap(map)
  return type(map) == "number" and map > 0 and map % 1 == 0
end

-- The farm this character picked, or nil: { map, zone, kind }. Each character has its own, kept under its key
-- (E.CharacterKey, never the name), so one character's farm does not send another one there. A saved pick this
-- version cannot read counts as none, and so does any while the game does not say which character this is.
local function picked()
  local db, who = data(), E.CharacterKey()
  local picks = db and db.picks
  local pick = who and type(picks) == "table" and picks[who]
  if type(pick) ~= "table" or not isMap(pick.map) or not KIND_WORK[pick.kind] then return nil end
  return pick
end

--- Picks a farm: the zone `map`, for "ore" or "herb". Only a click on Pick does this. The session is not touched.
function F.Pick(map, zone, kind)
  if not E:IsEnabled("farm") or not isMap(map) or not KIND_WORK[kind] then return end
  local who = E.CharacterKey()
  if not who then return end
  local db = data(true)
  if type(db.picks) ~= "table" then db.picks = {} end
  db.picks[who] = { map = map, zone = zone, kind = kind }
  F.Refresh(true)
end

--- No farm picked any more on this character. The spots there and the session stay.
function F.ClearPick()
  local db, who = data(), E.CharacterKey()
  if db and who and type(db.picks) == "table" then db.picks[who] = nil end
  F.Refresh(true)
end

-- Whether a map, the player's or a spot's, is the picked zone or lies in it, as a cave with a map of its own does.
local function within(map, zone)
  for _ = 1, 5 do
    if map == zone then return true end
    local info = C_Map and read(C_Map.GetMapInfo, map)
    map = type(info) == "table" and E.Readable(info.parentMapID)
    if type(map) ~= "number" then return false end
  end
  return false
end

--- The spots the arrow (farm_arrow.lua) may point to from `here`, a place as F.Here gives it: those of the picked farm,
--- or with none picked those of the zone the player is in, both kinds. This realm only, without the groups switched
--- off. None while the player is outside the picked farm.
function F.Route(here)
  local db, realm, pick = data(), thisRealm(), picked()
  local spots, inside = {}, {}  -- by map id, so that the game is asked once for each map
  if not db or not realm or pick and not within(here.mapId, pick.map) then return spots end
  for _, spot in ipairs(db.spots) do
    local group = db.groups[spot.group]
    if onRealm(spot, realm) and not (group and group.off) and (not pick or spot.kind == pick.kind) then
      if inside[spot.mapId] == nil then
        if pick then inside[spot.mapId] = within(spot.mapId, pick.map)
        else inside[spot.mapId] = within(spot.mapId, here.mapId) or within(here.mapId, spot.mapId) end
      end
      if inside[spot.mapId] then spots[#spots + 1] = spot end
    end
  end
  return spots
end

--- Whether the arrow may show: on until the player turns it off with the window's Arrow button, also after a reload.
function F.ArrowOn()
  local db = data()
  return not (db and db.arrowOff)
end

--- Where the player dragged the arrow to, right and up from the middle of the screen. Nothing when it was never moved.
function F.ArrowPlace()
  local db = data()
  local at = db and db.arrowAt
  if type(at) == "table" and type(at.x) == "number" and type(at.y) == "number" then return at.x, at.y end
end

--- Keeps the place the player dragged the arrow to, so that it stands there after a reload. Only that drag does this.
function F.PlaceArrow(x, y)
  if type(x) ~= "number" or type(y) ~= "number" then return end
  local db = data(true)
  db.arrowAt = { x = x, y = y }
end

-- The marks on the world map and the minimap (farm_marks.lua). The player sets four things on the Helpers settings
-- page: each of the two on or off, and one size and one opacity for both. The first of each list is what a new
-- install has, and what a saved value this version cannot read counts as.
F.MARK_SETTINGS = { map = { true, false }, minimap = { true, false }, size = { "medium", "large", "small" }, opacity = { "100%", "75%", "50%" } }

--- One setting of the marks: "map" or "minimap" (true or false), "size" or "opacity" (one of its list).
function F.Mark(name)
  local db, choices = data(), F.MARK_SETTINGS[name]
  local marks = db and db.marks
  local saved
  if type(marks) == "table" then saved = marks[name] end
  for _, choice in ipairs(choices) do
    if choice == saved then return saved end
  end
  return choices[1]
end

--- Keeps one setting of the marks, so that it is the same after a reload. Only the settings page does this.
function F.SetMark(name, value)
  for _, choice in ipairs(F.MARK_SETTINGS[name] or {}) do
    if choice == value then
      local db = data(true)
      if type(db.marks) ~= "table" then db.marks = {} end
      db.marks[name] = value
    end
  end
end

--- What stands at the top about the picked farm: the lines, and true when one is picked. Where to go when the player is
--- elsewhere, and that spots are still to come when none is known. It never guesses a place.
function F.PickView()
  local pick = picked()
  if not pick then
    return { "No farm picked. In Suggested farms choose Mining or Herbs, then press Pick beside a zone.", "Start also works without one." }, false
  end
  local name = zoneName(pick.map, pick.zone)
  local lines = { "Picked farm: |cfff0c75a" .. name .. "|r (" .. KIND_WORK[pick.kind] .. ")" }
  local here = C_Map and read(C_Map.GetBestMapForUnit, "player")
  if type(here) ~= "number" then lines[2] = "Go to " .. name .. "."
  elseif not within(here, pick.map) then lines[2] = "You are in " .. zoneName(here) .. ". Go to " .. name .. "." end
  local db, realm = data(), thisRealm()
  local inside = {}  -- by map id, so that the game is asked once for each map
  for _, spot in ipairs(realm and db.spots or {}) do
    if spot.kind == pick.kind and onRealm(spot, realm) then
      if inside[spot.mapId] == nil then inside[spot.mapId] = within(spot.mapId, pick.map) end
      if inside[spot.mapId] then return lines, true end
    end
  end
  if realm and E:IsEnabled("openworld") then
    lines[#lines + 1] = "No " .. pick.kind .. " spots of yours there yet. Each one is added as you gather."
  else
    lines[#lines + 1] = "No " .. pick.kind .. " spots to show there, and none can be saved now. Your spots says why."
  end
  return lines, true
end

-- The next spot and its distance, as the arrow has them (farm_arrow.lua), below the session's numbers.
local function nextSpot(lines)
  local A = E.FarmArrow
  local line = A and A.Line()
  if line then lines[#lines + 1] = line end
end

--- What the upper part shows: the lines, the main button's text (nil hides it) and the second button's.
function F.SessionView()
  local G = E.Gph
  if not G or not E.gphHooked then return { "Gold per hour did not load. /everloot status says why." } end
  local other = G.OtherOwner()
  if other then
    if other.unknown then return { "Waiting for the game to load your character." } end
    local who = other.character and plain(other.character) or "another character"
    if other.character and other.realm then who = who .. " (" .. plain(other.realm) .. ")" end
    return { "A session is still open on " .. who .. ".",
      "Log in to that character and stop it there. Until then no session can start here." }
  end
  local s = G.Current()
  if not s then
    local lines = { "No session running. Start begins one." }
    local sessions = type(EverlootDB.gph) == "table" and EverlootDB.gph.sessions
    local last = type(sessions) == "table" and sessions[#sessions]
    if last then
      lines[2] = string.format("Last: %s, %s / hour over %s", E.Coins(last.total), E.Coins(last.perHour), clock(last.seconds))
    end
    nextSpot(lines)
    return lines, "Start"
  end
  local sum = G.Summary(s)
  local lines = {
    string.format("%s  %s", G.StateText(s), clock(sum.seconds)),
    sum.checking and G.CheckingText(s) or string.format("Total %s  |  %s / hour", E.Coins(sum.total), E.Coins(sum.perHour)),
  }
  if not s.waiting then nextSpot(lines) end
  if s.waiting == true then
    lines[#lines + 1] = "You were away, so this session waits. Continue it, or save it " .. G.SavedAs(s) .. " and start a new one?"
  end
  if G.AtItemLimit(s) then
    lines[#lines + 1] = "New kinds of items are no longer counted in this session, so the total may be too low."
  end
  if s.waiting == true then return lines, "Continue", "Save, start new" end
  return lines, s.runningSince and "Stop" or "Start"
end

local function mainButton()
  local s = E.Gph.Current()
  if s and s.runningSince then E.Gph.Stop() else E.Gph.Start() end
  F.Refresh(true)
end

local function secondButton()
  local s = E.Gph.Current()
  if s and s.waiting == true then E.Gph.Stop(true) end
  F.Refresh(true)
end

-- The window's Arrow button: the arrow alone off or on again. The helper, its spots and the session stay as they are.
local function arrowButton()
  local db = data(true)
  db.arrowOff = not db.arrowOff or nil
  local A = E.FarmArrow
  if A then A.Check() end
  F.Refresh()
end

-- What the player made in each zone (gph.lua), best first. Empty when it cannot be read.
local function zoneRates()
  local G = E.Gph
  if not G or not E.gphHooked then return {} end
  local ok, list = pcall(G.ZoneRates)
  if ok then return list end
  E:SetNote("farm", "error: " .. tostring(list))
  return {}
end

--- What Your zones says above its rows, and the rows: the player's zones by their own gold per hour, then the ones
--- measured too briefly to rank.
function F.ZoneView()
  local list, rows, brief = zoneRates(), {}, false
  if #list == 0 then
    return { "No zone measured yet. Press Start, farm, then press Stop: each zone you farmed is listed here with your own gold per hour." }, rows
  end
  for i, zone in ipairs(list) do
    if not zone.ranked and not brief then
      brief = true
      rows[#rows + 1] = { text = "Under 10 minutes measured, not ranked", muted = true }
    end
    rows[#rows + 1] = { text = string.format("%s%s, over %s", zone.ranked and i .. ". " or "   ", plain(zone.zone), clock(zone.seconds)),
      right = E.Coins(zone.perHour) .. " / hour" }
  end
  return { "Your own gold per hour in each zone, from your finished sessions on this realm, and the time it rests on.",
    "Items count at the value they had when you stopped. Older sessions that covered several zones are left out." }, rows
end

--- What Suggested farms says above its rows, the rows as farm_suggest.lua words them, and whether a
--- name or the price file still loads.
function F.FarmView()
  local S = E.FarmSuggest
  local realm = thisRealm()
  if not S then return { "Suggested farms did not load. /everloot status says why." }, {}, false end
  local ok, list = pcall(S.View, onlyKind, F.ItemZones, revision .. "/" .. (realm and realm.id or "none"))
  if not ok then
    E:SetNote("farm", "error: " .. tostring(list))
    return { "Suggested farms could not be read. /everloot status says why." }, {}, false
  end
  -- Drawn again as soon as the price file's check ends, not at the window's next look.
  if list.checking then E.AfterPriceCheck("farm", function() F.Refresh(true) end) end
  local made = {}
  for _, zone in ipairs(zoneRates()) do
    made[zone.zone] = string.format("you made %s / hour over %s", E.Coins(zone.perHour), clock(zone.seconds))
  end
  local rows, loading = S.Rows(list, made)
  return S.Notes(list, onlyKind), rows, loading or list.checking
end

-- Only the spots in one zone: every group with a spot there, holding just those.
local function inZone(groups)
  local out = {}
  for _, group in ipairs(groups) do
    local here = {}
    for _, spot in ipairs(group.spots) do if spot.mapId == onlyMap.id then here[#here + 1] = spot end end
    if #here > 0 then out[#out + 1] = { id = group.id, off = group.off, spots = here, zone = onlyMap.zone, mapId = onlyMap.id } end
  end
  return out
end

--- What the list says above its rows, and the rows: { group = g } for a group's heading, { spot = s } for a spot.
function F.ListView()
  local groups, offCount = F.Groups(showOff)
  if onlyMap then groups = inZone(groups) end
  local rows, notes = {}, {}
  if not E:IsEnabled("openworld") then
    notes[1] = "No new spots are saved: the open-world module is off. Turn on World in /everloot options, page Data Sharing, then /reload."
  elseif notSaved then
    notes[1] = notSaved
  end
  for _, group in ipairs(groups) do
    rows[#rows + 1] = { group = group }
    for _, spot in ipairs(group.spots) do rows[#rows + 1] = { spot = spot } end
  end
  if #rows == 0 then
    if not thisRealm() then
      notes[1] = "The game has not said which realm you are on, so your spots cannot be shown or saved."
    elseif onlyMap then notes[#notes + 1] = "No spots of yours to show in this zone."
    elseif showOff then notes[#notes + 1] = "No group is switched off."
    elseif offCount > 0 then notes[#notes + 1] = "All your groups are switched off."
    else notes[#notes + 1] = "No spots yet. Mine ore or pick herbs and each place is added here. This list only ever holds places you gathered at." end
  end
  return notes, rows, offCount
end

local function drawRow(row, entry)
  if not entry then row:Hide(); return end
  row:Show()
  row.farm = entry.text and entry.map and { id = entry.map, zone = entry.zone } or false
  row.zone = entry.text and entry.pick and { id = entry.pick, zone = entry.zone, kind = entry.kind } or false
  row.pick:SetShown(row.zone ~= false)
  if entry.text then
    row.groupId = nil
    row.switch:SetShown(row.farm ~= false)
    row.switch:SetWidth(58)
    row.switch:SetText("Show")
    local pick = row.zone and picked()
    local chosen = pick and pick.map == entry.pick and pick.kind == entry.kind
    row.pick:SetText(chosen and "Picked" or "Pick")
    row.label:SetWidth(WIDTH - 32 - (entry.right and 160 or (row.zone or row.farm) and 128 or 0))
    row.label:SetText(chosen and "|cfff0c75a" .. entry.text .. "|r" or entry.muted and "|cffa8a390" .. entry.text .. "|r" or entry.text)
    row.age:SetText(entry.right or "")
    return
  end
  row.label:SetWidth(WIDTH - 132)
  row.groupId = entry.group and entry.group.id or nil
  row.switch:SetShown(entry.group ~= nil)
  if entry.group then
    local group = entry.group
    row.switch:SetWidth(80)
    row.label:SetText(string.format("|cfff0c75a%s: %d %s|r", plain(group.zone or ("Map " .. tostring(group.mapId))),
      #group.spots, #group.spots == 1 and "spot" or "spots"))
    row.age:SetText("")
    row.switch:SetText(group.off and "Switch on" or "Switch off")
  else
    local spot = entry.spot
    row.label:SetText(string.format("   %s  %.1f, %.1f", plain(spot.name or KIND_NAME[spot.kind] or "Node"), spot.x, spot.y))
    row.age:SetText(F.Ago(spot.last))
  end
end

local function drawSession()
  local farm, chosen = F.PickView()
  panel.farm:SetText(table.concat(farm, "\n"))
  panel.clear:SetShown(chosen)
  local lines, main, second = F.SessionView()
  panel.session:SetText(table.concat(lines, "\n"))
  panel.main:SetShown(main ~= nil)
  if main then panel.main:SetText(main) end
  panel.second:SetShown(second ~= nil)
  if second then panel.second:SetText(second) end
  local A = E.FarmArrow
  panel.arrow:SetShown(A ~= nil)
  panel.arrow:SetText(F.ArrowOn() and "Arrow: on" or "Arrow: off")
end

local function drawFarms()
  local notes, rows, loading = F.FarmView()
  tries = loading and tries + 1 or 0
  offset = math.max(0, math.min(offset, #rows - F.ROWS))
  panel.heading:SetText(onlyKind and "Suggested farms: " .. KIND_WORK[onlyKind] or "Suggested farms")
  panel.mode:SetText("Your spots")
  panel.view:Hide()
  return notes, rows
end

local function drawSpots()
  local notes, rows, offCount = F.ListView()
  tries = 0
  offset = math.max(0, math.min(offset, #rows - F.ROWS))
  panel.heading:SetText(onlyMap and "Your spots in " .. onlyMap.zone or showOff and "Switched-off groups" or "Your spots")
  panel.mode:SetText("Suggested farms")
  panel.view:SetShown(onlyMap ~= nil or showOff or offCount > 0)
  panel.view:SetText(onlyMap and "All your spots" or showOff and "Back to your spots" or string.format("Switched off (%d)", offCount))
  return notes, rows
end

local function drawZones()
  local notes, rows = F.ZoneView()
  tries = 0
  offset = math.max(0, math.min(offset, #rows - F.ROWS))
  panel.heading:SetText("Your zones")
  panel.mode:SetText("Suggested farms")
  panel.view:Hide()
  return notes, rows
end

local function drawList()
  local notes, rows
  if mode == "farms" then notes, rows = drawFarms()
  elseif mode == "zones" then notes, rows = drawZones()
  else notes, rows = drawSpots() end
  panel.zones:SetShown(mode ~= "zones")
  panel.ore:SetShown(mode == "farms")
  panel.herb:SetShown(mode == "farms")
  panel.both:SetShown(mode == "farms" and onlyKind ~= nil)
  panel.note:SetText(table.concat(notes, "\n"))
  for i, row in ipairs(panel.rows) do drawRow(row, rows[offset + i]) end
  panel.up:SetShown(offset > 0)
  panel.down:SetShown(offset + F.ROWS < #rows)
end

--- Draws the window again. Does nothing while it is hidden; `list` also reads the spots again.
function F.Refresh(list)
  if not panel or not panel:IsShown() then return end
  if not E:IsEnabled("farm") then panel:Hide(); return end
  drawSession()
  if list then drawList() end
end

local function scroll(by)
  offset = offset + by
  F.Refresh(true)
end

-- The list in the other mode, from its top; `zone` ({ id, zone }) shows only the player's own spots there.
local function switchMode(to, zone)
  mode, onlyMap, showOff, offset = to, zone, false, 0
  F.Refresh(true)
end

-- Mining, Herbs or both in Suggested farms. It changes the list only, not the picked farm.
local function showKind(kind)
  onlyKind, offset = kind, 0
  F.Refresh(true)
end

-- The button above Your spots: one zone's or all of them, the ones shown or the ones switched off.
local function viewButton()
  offset = 0
  if onlyMap then onlyMap = nil else showOff = not showOff end
  F.Refresh(true)
end

local function words(parent, size, color)
  local U = E.Window
  if U and U.Text then return U.Text(parent, size, nil, color and U.COLORS and U.COLORS[color] or nil) end
  return parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
end

local function button(parent, width, onClick)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(width, 22)
  b:SetScript("OnClick", onClick)
  return b
end

local function build()
  local U = E.Window
  local made, f = pcall(CreateFrame, "Frame", "EverlootFarmFrame", UIParent, "BackdropTemplate")
  if not made or not f then f = CreateFrame("Frame", "EverlootFarmFrame", UIParent) end
  f:Hide()
  f:SetSize(WIDTH, HEIGHT)
  f:SetPoint("RIGHT", UIParent, "RIGHT", -60, 0)
  f:SetFrameStrata("HIGH")  -- the Everloot window's own layer; Toggle raises it above that window
  f:SetMovable(true)
  f:EnableMouse(true)
  f:SetClampedToScreen(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", function(self) self:StartMoving() end)
  f:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  if U and U.Backdrop then U.Backdrop(f)
  elseif f.SetBackdrop then
    f:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border", tile = false,
      edgeSize = 14, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
    f:SetBackdropColor(0.055, 0.059, 0.051, 0.96)
  end
  local function line(size, color, y)
    local text = words(f, size, color)
    text:SetPoint("TOPLEFT", 16, y)
    text:SetWidth(WIDTH - 32)
    text:SetJustifyH("LEFT")
    text:SetJustifyV("TOP")
    return text
  end
  line(14, "accent", -14):SetText("Everloot farm helper")
  CreateFrame("Button", nil, f, "UIPanelCloseButton"):SetPoint("TOPRIGHT", -4, -4)
  f.farm = line(12, "text", -36)
  f.farm:SetWidth(WIDTH - 112)
  f.clear = button(f, 70, F.ClearPick)
  f.clear:SetPoint("TOPRIGHT", -16, -38)
  f.clear:SetText("Clear")
  f.session = line(12, "text", -88)
  f.main = button(f, 100, mainButton)
  f.main:SetPoint("TOPLEFT", 16, -174)
  f.second = button(f, 130, secondButton)
  f.second:SetPoint("LEFT", f.main, "RIGHT", 6, 0)
  f.arrow = button(f, 100, arrowButton)
  f.arrow:SetPoint("TOPRIGHT", -16, -174)
  f.heading = line(13, "gold", -206)
  f.heading:SetWidth(WIDTH - 172)
  f.mode = button(f, 130, function() switchMode(mode == "farms" and "spots" or "farms") end)
  f.mode:SetPoint("TOPRIGHT", -16, -200)
  f.ore = button(f, 80, function() showKind("ore") end)
  f.ore:SetPoint("TOPLEFT", 16, -226)
  f.ore:SetText("Mining")
  f.herb = button(f, 80, function() showKind("herb") end)
  f.herb:SetPoint("LEFT", f.ore, "RIGHT", 6, 0)
  f.herb:SetText("Herbs")
  f.both = button(f, 80, function() showKind(nil) end)
  f.both:SetPoint("LEFT", f.herb, "RIGHT", 6, 0)
  f.both:SetText("Show both")
  f.view = button(f, 140, viewButton)
  f.view:SetPoint("TOPLEFT", 16, -226)
  f.note = line(12, "muted", -254)
  f.rows = {}
  for i = 1, F.ROWS do
    local row = CreateFrame("Frame", nil, f)
    row:SetSize(WIDTH - 32, ROW_HEIGHT)
    row:SetPoint("TOPLEFT", 16, -342 - (i - 1) * ROW_HEIGHT)
    row.label = words(row, 12, "text")
    row.label:SetPoint("LEFT", 0, 0)
    row.label:SetWidth(WIDTH - 132)
    row.label:SetJustifyH("LEFT")
    if row.label.SetWordWrap then row.label:SetWordWrap(false) end
    row.age = words(row, 12, "muted")
    row.age:SetPoint("RIGHT", 0, 0)
    row.switch = button(row, 80, function()
      if row.farm then switchMode("spots", row.farm)
      elseif row.groupId then F.SetGroup(row.groupId, showOff) end
    end)
    row.switch:SetHeight(ROW_HEIGHT)
    row.switch:SetPoint("RIGHT", 0, 0)
    row.pick = button(row, 58, function()
      if row.zone then F.Pick(row.zone.id, (row.zone.zone:gsub("||", "|")), row.zone.kind) end
    end)
    row.pick:SetHeight(ROW_HEIGHT)
    row.pick:SetPoint("RIGHT", -64, 0)
    f.rows[i] = row
  end
  f.zones = button(f, 100, function() switchMode("zones") end)
  f.zones:SetPoint("BOTTOMLEFT", 16, 14)
  f.zones:SetText("Your zones")
  f.down = button(f, 60, function() scroll(F.ROWS) end)
  f.down:SetPoint("BOTTOMRIGHT", -16, 14)
  f.down:SetText("Next")
  f.up = button(f, 60, function() scroll(-F.ROWS) end)
  f.up:SetPoint("RIGHT", f.down, "LEFT", -6, 0)
  f.up:SetText("Back")
  if f.EnableMouseWheel then
    f:EnableMouseWheel(true)
    f:SetScript("OnMouseWheel", function(_, delta) scroll(delta > 0 and -3 or 3) end)
  end
  -- The game runs this only while the window is shown, so a hidden window updates nothing.
  local session, list = 0, 0
  f:SetScript("OnUpdate", function(_, dt)
    session, list = session + (dt or 0), list + (dt or 0)
    if session < F.SESSION_SECONDS then return end
    session = 0
    local due = list >= F.LIST_SECONDS or tries > 0 and tries <= F.NAME_TRIES
    if due then list = 0 end
    F.Refresh(due)
  end)
  if type(UISpecialFrames) == "table" then UISpecialFrames[#UISpecialFrames + 1] = "EverlootFarmFrame" end
  return f
end

function F.Hide()
  if panel then panel:Hide() end
end

--- Opens or closes the window (the Gold tab's Farm helper button and /everloot gph farm).
function F.Toggle()
  if panel and panel:IsShown() then return panel:Hide() end
  if not E:IsEnabled("farm") then return say("the farm helper is off. Turn it on in /everloot options, page Helpers.") end
  if not panel then
    local ok, frame = pcall(build)
    if not ok then
      E:SetNote("farm", "error: " .. tostring(frame))
      return say("the farm helper window could not open. /everloot status says why.")
    end
    panel = frame
  end
  offset, showOff, onlyMap, tries = 0, false, nil, 0
  panel:Show()
  panel:Raise()
  F.Refresh(true)
end

--- Called by openworld.lua after it recorded a loot window on an ore vein or herb the player gathered. `objectId` is
--- the kind of node (every Copper Vein has the same one) and `items` a list of the item ids it gave.
function F.Gathered(kind, name, objectId, items)
  if not E:IsEnabled("farm") or not E:IsEnabled("openworld") then return end
  local ok, err = pcall(save, kind, name, objectId, items)
  if not ok then E:SetNote("farm", "error: " .. tostring(err)) end
  F.Refresh(true)
end

E:RegisterModule("farm", function()
  return "ready (Farm helper in the Gold tab or /everloot gph farm; spots stay in this file)"
end)
