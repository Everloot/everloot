-- Controls Blizzard's file writer. The addon keeps only the boundaries of recordings it started.
local E = Everloot
local D = {}
E.DungeonRecording = D

local RETURN_WINDOW, MAX_HISTORY = 120, 50
local session, panel, offered, outsideAt
local nextChange = 0

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, value = pcall(fn, ...)
  if ok then return E.Readable(value) end
end

local function integer(value, min)
  return type(value) == "number" and value >= min and value < 2147483648 and value == math.floor(value)
end

-- False means a confirmed exit. A missing answer must not stop a recording during a loading screen.
local function dungeon()
  if type(IsInInstance) ~= "function" or type(GetInstanceInfo) ~= "function" then return end
  local ok, inside, kind = pcall(IsInInstance)
  if not ok then return end
  inside, kind = E.Readable(inside), E.Readable(kind)
  if inside == false or kind == "none" or (inside == true and type(kind) == "string" and kind ~= "party") then return false end
  if inside ~= true or kind ~= "party" then return end
  local known, name, actual, difficulty, _, _, _, _, mapId = pcall(GetInstanceInfo)
  if not known or E.Readable(actual) ~= "party" then return end
  name, difficulty, mapId = E.Readable(name), E.Readable(difficulty), E.Readable(mapId)
  local guid = read(UnitGUID, "player")
  if not integer(mapId, 1) or not integer(difficulty, 0) or type(guid) ~= "string" or #guid > 64 or not guid:match("^Player%-%d+%-%x+$") then return end
  return { guid = guid, mapId = mapId, difficulty = difficulty,
    name = type(name) == "string" and #name > 0 and #name <= 100 and not name:find("[%c|]") and name or "Dungeon" }
end

local function placeKey(place)
  return place.guid .. ":" .. place.mapId .. ":" .. place.difficulty
end

local function markOffered(key)
  offered, EverlootDB.dungeonRecordingOffered = key, key
end

local function advanced()
  return read(C_CVar and C_CVar.GetCVarBool, "advancedCombatLogging") == true
end

local function setWriter(active)
  if type(LoggingCombat) ~= "function" then return false end
  read(LoggingCombat, active)
  return read(LoggingCombat) == active
end

local function paint()
  if E.Minimap and E.Minimap.UpdateRecording then E.Minimap.UpdateRecording() end
end

local function hide()
  if panel then panel:Hide() end
end

local function remember(endedAt)
  if endedAt > session.startedAt then
    local list = EverlootDB.dungeonRecordings
    if type(list) ~= "table" then list = {}; EverlootDB.dungeonRecordings = list end
    while #list >= MAX_HISTORY do table.remove(list, 1) end
    list[#list + 1] = { guid = session.guid, mapId = session.mapId, difficulty = session.difficulty,
      name = session.name, startedAt = session.startedAt, endedAt = endedAt }
  end
  session, EverlootDB.dungeonRecordingActive = nil, nil
  hide()
  paint()
end

local function pause(now)
  if not session.owns then return true end
  local active = read(LoggingCombat)
  if active == false then session.owns = false; return true end
  if active ~= true or now < nextChange then return false end
  if setWriter(false) then session.owns = false; return true end
  nextChange = now + 10
  return false
end

function D.IsRecording()
  return session ~= nil and session.owns == true and read(LoggingCombat) == true
end

--- Where the run stands: "Recording", "Pausing", "Paused" or "Stopping"; "Dungeon" in a five-player dungeon with no
--- run open; nil anywhere else. It only reads.
function D.Phase()
  if not session then return dungeon() and "Dungeon" or nil end
  return session.stopAt and "Stopping" or session.leftAt and (session.owns and "Pausing" or "Paused") or "Recording"
end

function D.Status()
  if not session then return end
  local seconds = (read(GetServerTime) or session.startedAt) - session.startedAt
  return string.format("%s · %s · %d:%02d", D.Phase(), session.name, math.floor(math.max(0, seconds) / 60), math.max(0, seconds) % 60)
end

function D.Action()
  if session then return "Stop dungeon run" end
  if not dungeon() then return end
  local active = read(LoggingCombat)
  if active == false then return "Start dungeon run" end
  if active == true then return "Combat logging on" end
end

local function start(place, now)
  if read(LoggingCombat) ~= false or not advanced() or not setWriter(true) then return false end
  place.startedAt, place.lastSeen, place.owns = now, now, true
  session, EverlootDB.dungeonRecordingActive = place, place
  hide()
  paint()
  return true
end

function D.Click()
  local now = read(GetServerTime)
  local place = dungeon()
  if session then
    if not integer(now, 1) then return true end
    session.stopAt = session.leftAt or now
    if pause(now) then
      remember(session.stopAt)
      print("Everloot: Dungeon run stopped. Reload or log out to save the run, then open the log in Desktop Reports.")
    else
      print("Everloot: The game has not stopped logging yet. Everloot will try again.")
    end
    return true
  end
  if not place then return false end
  markOffered(placeKey(place))
  if read(LoggingCombat) == true then
    print("Everloot: Combat logging is already on. Use the original logger to stop it.")
  elseif not advanced() then
    print("Everloot: Enable Advanced Combat Logging under Options > Network, then start the dungeon run.")
  elseif not integer(now, 1) or not start(place, now) then
    print("Everloot: The game could not start the run. Try again outside combat.")
  end
  hide()
  return true
end

function D.Open()
  local place = dungeon()
  if not session and not place then return end
  if not panel then
    panel = CreateFrame("Frame", "EverlootDungeonRecording", UIParent, "BackdropTemplate")
    panel:SetSize(240, 68)
    panel:SetFrameStrata("HIGH")
    panel:SetClampedToScreen(true)
    panel:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = false, edgeSize = 12, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
    panel:SetBackdropColor(.06, .07, .06, .96)
    panel.title = panel:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    panel.title:SetPoint("TOPLEFT", 12, -11)
    panel.title:SetWidth(216)
    panel.title:SetJustifyH("LEFT")
    local action = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
    action:SetSize(144, 22)
    action:SetPoint("BOTTOMLEFT", 10, 10)
    action:SetScript("OnClick", D.Click)
    panel.action = action
    local dismiss = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
    dismiss:SetSize(62, 22)
    dismiss:SetPoint("BOTTOMRIGHT", -10, 10)
    dismiss:SetText("Close")
    dismiss:SetScript("OnClick", hide)
  end
  panel:ClearAllPoints()
  if Minimap then panel:SetPoint("TOPRIGHT", Minimap, "TOPLEFT", -8, -6)
  else panel:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", -24, -110) end
  panel.title:SetText(D.Status() or place.name)
  panel.action:SetText(D.Action() or "Combat log unavailable")
  panel:Show()
end

local function update()
  local place, now = dungeon(), read(GetServerTime)
  if place == nil or not integer(now, 1) then return end
  if session then
    if session.completeAt and now >= session.completeAt then session.stopAt = session.stopAt or session.leftAt or session.completeAt end
    local same = place and placeKey(place) == placeKey(session)
    if session.stopAt or (place and not same) then
      session.stopAt = session.stopAt or session.leftAt or session.lastSeen
      if pause(now) then remember(session.stopAt) end
    elseif not place then
      session.leftAt = session.leftAt or now
      if pause(now) and now - session.leftAt >= RETURN_WINDOW then remember(session.leftAt) end
    elseif session.leftAt then
      local active = read(LoggingCombat)
      if now - session.leftAt >= RETURN_WINDOW then
        session.stopAt = session.leftAt
        if pause(now) then remember(session.stopAt) end
      elseif session.owns and active == true then
        session.leftAt, session.lastSeen = nil, now
      elseif active == true then
        remember(session.leftAt) -- while paused, another source started the writer
      elseif active == false and advanced() and now >= nextChange then
        if setWriter(true) then session.owns, session.leftAt, session.lastSeen = true, nil, now
        else nextChange = now + 10 end
      end
    elseif read(LoggingCombat) == false then
      remember(now) -- the native slash command stopped the writer
    else
      session.lastSeen = now
    end
  end

  if not place then
    outsideAt = outsideAt or now
    hide()
  else
    if outsideAt and now - outsideAt >= RETURN_WINDOW then markOffered(nil) end
    outsideAt = nil
    local mode = EverlootDB.dungeonRecording
    if mode ~= "off" and not session and offered ~= placeKey(place) and read(LoggingCombat) == false and read(InCombatLockdown) ~= true then
      markOffered(placeKey(place))
      if not (mode == "automatic" and start(place, now)) then D.Open() end
    end
  end
  if panel and panel:IsShown() and session then panel.title:SetText(D.Status()) end
  paint()
end

E:RegisterModule("dungeonRecording", function()
  if type(LoggingCombat) ~= "function" then return "native combat logging unavailable" end
  local lifecycle = CreateFrame("Frame", nil, UIParent)
  for _, event in ipairs({ "PLAYER_ENTERING_WORLD", "ZONE_CHANGED_NEW_AREA", "PLAYER_REGEN_ENABLED" }) do lifecycle:RegisterEvent(event) end
  -- Dungeon Finder's reward signal marks its own completed runs. Other parties close on exit or Stop.
  pcall(lifecycle.RegisterEvent, lifecycle, "LFG_COMPLETION_REWARD")
  local entered = false
  lifecycle:SetScript("OnEvent", function(_, event, _, reloading)
    if not entered then
      if event ~= "PLAYER_ENTERING_WORLD" then return end
      entered = true
      local previous = EverlootDB.dungeonRecordingOffered
      markOffered(reloading == true and type(previous) == "string" and previous or nil)
      local saved = EverlootDB.dungeonRecordingActive
      if type(saved) == "table" and integer(saved.startedAt, 1) and integer(saved.lastSeen, saved.startedAt)
          and (not saved.leftAt or integer(saved.leftAt, saved.startedAt)) and (not saved.stopAt or integer(saved.stopAt, saved.startedAt))
          and (not saved.completeAt or integer(saved.completeAt, saved.startedAt))
          and integer(saved.mapId, 1) and integer(saved.difficulty, 0) and type(saved.guid) == "string" and type(saved.name) == "string" then
        session = saved
        markOffered(placeKey(saved))
        if reloading ~= true then remember(saved.leftAt or saved.lastSeen) end
      end
    end
    if event == "LFG_COMPLETION_REWARD" and session then
      local place, now = dungeon(), read(GetServerTime)
      if place and placeKey(place) == placeKey(session) and integer(now, 1) and not session.completeAt then
        session.completeAt = now + 3 -- allow the game's last encounter row to reach the file
      end
    end
    update()
  end)
  local elapsed = 0
  lifecycle:SetScript("OnUpdate", function(_, seconds)
    if not session then return end
    elapsed = elapsed + seconds
    if elapsed >= 1 then elapsed = 0; update() end
  end)
  return "ready for dungeon recordings"
end)
