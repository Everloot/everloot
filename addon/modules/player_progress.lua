-- Read only the realm-scoped public dungeon summary Desktop last wrote.
local E = Everloot
local green = { 0.612, 0.941, 0.227 }
local bar, shown
local P = {}
E.PlayerProgress = P

local function realmKey(realm)
  return realm:lower():gsub("’", "'"):gsub("[%s%-]+", " "):match("^%s*(.-)%s*$")
end

local function realmId(unit)
  local guid = E.Readable(UnitGUID(unit))
  return type(guid) == "string" and guid:match("^Player%-(%d+)%-")
end

function P.Dungeons(realm, name, surname)
  if type(realm) ~= "string" or type(name) ~= "string" or type(surname) ~= "string"
    or realm == "" or name == "" or surname == "" then return nil, nil, "identity" end
  local snapshot = type(EverlootProgressDB) == "table" and EverlootProgressDB[realmKey(realm)]
  if type(snapshot) ~= "table" then return nil, nil, "feed" end
  -- The site counts on its own dungeon list, which can be older than the one Collection shows.
  local catalog = E.InstanceData and E.InstanceData.progressCatalog
  if not catalog or snapshot.catalog ~= catalog then return nil, nil, "catalog" end
  if type(snapshot.expiresAt) ~= "number" or snapshot.expiresAt <= time() then return nil, nil, "expired" end
  if type(snapshot.total) ~= "number" or snapshot.total < 1 or snapshot.total > 100
    or type(snapshot.players) ~= "table" then return nil, nil, "feed" end
  local count = snapshot.players[name .. " " .. surname]
  if type(count) == "number" and count >= 0 and count <= snapshot.total then return count, snapshot.total end
  return nil, nil, "missing"
end

local function addProgress(tooltip)
  if tooltip ~= GameTooltip or shown or not E:IsEnabled("completion") then return end
  local _, unit = tooltip:GetUnit()
  unit = E.Readable(unit)
  if type(unit) ~= "string" or not E.Readable(UnitIsPlayer(unit)) then return end
  local here = realmId("player")
  if not here or realmId(unit) ~= here then return end
  -- CurrentRealm may have a previously read realm for this same player GUID.
  local realm = E.CurrentRealm()
  if not realm then return end
  local name, surname = UnitName(unit, true)
  local count, total = P.Dungeons(realm, E.Readable(name), E.Readable(surname))
  if count == nil then return end
  shown = true
  tooltip:AddLine(string.format("Everloot  %d/%d dungeons", count, total), unpack(green))
  if bar then
    bar:SetMinMaxValues(0, total)
    bar:SetValue(count)
    GameTooltip_InsertFrame(tooltip, bar)
  end
end

E:RegisterModule("player_progress", function()
  if not (GameTooltip and GameTooltip.GetUnit and TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall
    and Enum and Enum.TooltipDataType and Enum.TooltipDataType.Unit) then return "unavailable on this client" end
  if type(GameTooltip_InsertFrame) == "function" then
    bar = CreateFrame("StatusBar", nil, GameTooltip)
    bar:SetSize(76, 3)
    bar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
    bar:SetStatusBarColor(unpack(green))
    local back = bar:CreateTexture(nil, "BACKGROUND")
    back:SetAllPoints()
    back:SetColorTexture(0.23, 0.24, 0.21, 1)
    bar:Hide()
  end
  local function reset()
    shown = nil
    if bar then bar:Hide() end
  end
  GameTooltip:HookScript("OnTooltipCleared", reset)
  GameTooltip:HookScript("OnHide", reset)
  TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Unit, function(tooltip)
    pcall(addProgress, tooltip)
  end)
  return "ready (public dungeon progress from Everloot Desktop)"
end, "completion")
