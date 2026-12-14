-- Live range checks for the selected enemy. Only display preferences are saved.
local E = Everloot
local R = {}
E.TargetRange = R

local frame, marker, plate, plateUnit, character, selected
local spells, names, ordered = {}, {}, {}
local defaults, recent, automatic, single = {}, {}, {}, nil
local unlocked, elapsed = false, 0
local passiveHint = false
local lastReport = { inside = {}, outside = {} } -- every learned attack with a live answer, from the last sample
local placed, defaultAnchor, defaultSide, markerSide
local canvas = { .055, .059, .051, .94 }
local bronze = { .478, .416, .298, 1 }
local textColor = { .957, .937, .867, 1 }
local muted = { .788, .765, .69, 1 }
local neutral = { .54, .55, .51, 1 }
local green = { .612, .941, .227 }
local red = { 1, .46, .42 }
local colors = { IN = green, OUT = red }
-- Where the dot sits on the selected enemy's nameplate. Left by default: the game stacks crowd-control and
-- class icons on the plate's right, where the dot used to be.
local SIDES = { left = { "RIGHT", "LEFT", -4, 0 }, right = { "LEFT", "RIGHT", 4, 0 }, top = { "BOTTOM", "TOP", 0, 2 } }
R.SIDES = { "left", "right", "top" }

local function plateSide()
  local side = EverlootDB.targetRangePlateSide
  return SIDES[side] and side or "left"
end

-- Reference spell families, in preference order. Their ranges always come from the client.
local profiles = {
  WARRIOR = { 78, 100 },       -- Heroic Strike, Charge
  PALADIN = { 20271, 879 },    -- Judgement, Exorcism
  HUNTER = { 75, 3044 },       -- Auto Shot, Arcane Shot
  ROGUE = { 1752, 2098 },      -- Sinister Strike, Eviscerate
  PRIEST = { 585, 589 },       -- Smite, Shadow Word: Pain
  SHAMAN = { 403, 8050 },      -- Lightning Bolt, Flame Shock
  MAGE = { 116, 133 },         -- Frostbolt, Fireball
  WARLOCK = { 686, 172, 348 },  -- Shadow Bolt, Corruption, Immolate
  DRUID = { 5176, 8921 },      -- Wrath, Moonfire
}
local catProfile = { 1082, 5221, 1822 } -- Claw, Shred, Rake
local bearProfile = { 6807, 779 }       -- Maul, Swipe
local spellEvents = { "PLAYER_ENTERING_WORLD", "PLAYER_EQUIPMENT_CHANGED", "SPELLS_CHANGED",
  "ACTIVE_PLAYER_SPECIALIZATION_CHANGED", "TRAIT_CONFIG_UPDATED", "PLAYER_TALENT_UPDATE", "UPDATE_SHAPESHIFT_FORM" }

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, a, b, c = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b), E.Readable(c) end
end

local function number(value)
  return type(value) == "number" and value == value and math.abs(value) < math.huge
end

local function targetIsAttackable()
  return read(UnitCanAttack, "player", "target") == true and read(UnitIsDeadOrGhost, "target") == false
end

local function spellInRange(spell)
  return read(C_Spell and C_Spell.IsSpellInRange, spell.id, "target")
end

local function addSpell(slot, bank)
  local _, base, id = read(C_SpellBook.GetSpellBookItemType, slot, bank)
  if not number(id) or read(C_Spell.IsSpellHarmful, id) ~= true or read(C_Spell.IsSpellPassive, id) == true then return end
  if spells[id] then
    if number(base) then spells[base] = spells[id] end
    return
  end
  local info = read(C_Spell.GetSpellInfo, id)
  if type(info) ~= "table" then return end
  local name = E.Readable(info.name)
  local low, high = E.Readable(info.minRange), E.Readable(info.maxRange)
  if type(name) ~= "string" or name == "" then return end
  local hasBounds = number(low) and number(high) and low >= 0 and high > low
  local spell = { id = id, base = number(base) and base or id, name = name,
    low = hasBounds and low or 0, high = hasBounds and high or nil }
  spells[id] = spell
  if number(base) then spells[base] = spell end
  names[name:lower()] = spell
  ordered[#ordered + 1] = spell
end

local function defaultsFor(class)
  local profile = profiles[class]
  if class == "DRUID" then
    local form = read(GetShapeshiftFormID)
    if form and form == CAT_FORM then profile = catProfile end
    if form and form == BEAR_FORM then profile = bearProfile end
  end
  local defaults, seen = {}, {}
  for _, id in ipairs(profile or {}) do
    local spell = spells[id]
    -- Rank IDs can differ from the original spell ID. Use the client's localized name.
    local name = not spell and read(C_Spell.GetSpellName, id)
    if type(name) == "string" then spell = names[name:lower()] end
    if spell and not seen[spell.name] then
      seen[spell.name] = true
      defaults[#defaults + 1] = spell
    end
  end
  if #defaults > 0 then return defaults end
  local fallback
  for _, spell in ipairs(ordered) do
    if not fallback or (spell.high or 0) > (fallback.high or 0) then fallback = spell end
  end
  return { fallback }
end

local function updateAutomatic()
  local counts, practiced = {}, {}
  for _, id in ipairs(recent) do
    local spell = spells[id]
    if spell then
      spell = names[spell.name:lower()] or spell
      counts[spell] = (counts[spell] or 0) + 1
      if counts[spell] == 2 then practiced[#practiced + 1] = spell end
    end
  end
  table.sort(practiced, function(a, b)
    if counts[a] ~= counts[b] then return counts[a] > counts[b] end
    return a.id < b.id
  end)
  -- A single repeated spell or a one-off cast should not displace the class defaults.
  local kit = #practiced >= 2 and practiced or defaults
  automatic, single = {}, #kit == 1 and kit[1] or nil
  for index = 1, math.min(5, #kit) do automatic[kit[index]] = true end
end

local function loadSpells()
  spells, names, ordered, defaults, automatic, single = {}, {}, {}, {}, {}, nil
  local class
  character, class = E.CharacterKey()
  local saved = EverlootDB.targetRangeSpells
  selected = character and type(saved) == "table" and saved[character] or nil
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player
  if not (bank and C_SpellBook and C_Spell) then return end
  local lines = read(C_SpellBook.GetNumSpellBookSkillLines)
  if not number(lines) then return end
  for line = 1, lines do
    local info = read(C_SpellBook.GetSpellBookSkillLineInfo, line)
    if type(info) == "table" and E.Readable(info.isOffSpec) ~= true then
      local offset, count = E.Readable(info.itemIndexOffset), E.Readable(info.numSpellBookItems)
      if number(offset) and number(count) then
        for slot = offset + 1, offset + count do addSpell(slot, bank) end
      end
    end
  end
  defaults = defaultsFor(class)
  updateAutomatic()
  -- Read zero-minimum checks first. They can establish which side of a dead zone a failed check means.
  table.sort(ordered, function(a, b)
    if a.low ~= b.low then return a.low < b.low end
    return a.id < b.id
  end)
end

local function sample()
  local override = spells[selected]
  local reference = override or single
  local inside, votes = 0, 0
  local reach, answered = 0, 0
  local report = { inside = {}, outside = {} }
  local lower, upper = 0, math.huge
  for _, spell in ipairs(ordered) do
    local inRange = spellInRange(spell)
    if type(inRange) == "boolean" then
      answered = answered + 1
      if inRange then reach = reach + 1 end
      local list = inRange and report.inside or report.outside
      list[#list + 1] = spell
    end
    if (spell == override or (not override and automatic[spell])) and type(inRange) == "boolean" then
      votes = votes + 1
      if inRange then inside = inside + 1 end
    end
    if spell.high and inRange == true then
      lower, upper = math.max(lower, spell.low), math.min(upper, spell.high)
    elseif spell.high and inRange == false and lower >= spell.low then
      lower = math.max(lower, spell.high)
    end
  end
  local squared, checked = read(UnitDistanceSquared, "target")
  local text = "— yd"
  if checked == true and number(squared) and squared >= 0 then
    text = string.format("%.0f yd", math.sqrt(squared))
  elseif lower < upper then
    if upper < math.huge then
      text = lower > 0 and string.format("~%g–%g yd", lower, upper) or string.format("≤%g yd", upper)
    elseif lower > 0 then
      text = string.format(">%g yd", lower)
    end
  end
  -- The colour follows the tracked set (the attacks this character uses most, or the chosen one); the words count
  -- every learned attack the client answered for, so a Warlock with twelve attacks never reads "3/3".
  local detail = reference and reference.name
  if not detail and answered > 0 then detail = string.format("%d of %d attacks reach", reach, answered) end
  local status = votes > 0 and (inside * 2 > votes and "IN" or "OUT") or nil
  lastReport = report
  return text, status, detail
end

local function circle(parent, layer, size, x)
  local texture = parent:CreateTexture(nil, layer)
  texture:SetTexture("Interface\\CharacterFrame\\TempPortraitAlphaMask")
  texture:SetSize(size, size)
  texture:SetPoint("CENTER", parent, "LEFT", x, 0)
  return texture
end

local function addSignal(parent, x)
  circle(parent, "BORDER", 13, x):SetVertexColor(unpack(canvas))
  parent.rangeFill = circle(parent, "ARTWORK", 9, x)
  parent.rangeCutout = circle(parent, "OVERLAY", 4, x)
  parent.rangeCutout:SetVertexColor(unpack(canvas))
end

local function tintSignal(parent, status)
  parent.rangeFill:SetVertexColor(unpack(colors[status] or neutral))
  parent.rangeCutout:SetShown(status ~= "IN")
end

local function render(text, status, reference)
  local detail = reference or ""
  if frame.rangeLabel:GetText() ~= text then frame.rangeLabel:SetText(text) end
  if frame.rangeDetail:GetText() ~= detail then frame.rangeDetail:SetText(detail) end
  tintSignal(frame, status)
  frame:Show()
end

local function hideMarker()
  marker:Hide()
  plate, plateUnit = nil, nil
end

local function renderMarker(status)
  local targetPlate = status and read(C_NamePlate and C_NamePlate.GetNamePlateForUnit, "target")
  if not targetPlate or read(targetPlate.IsForbidden, targetPlate) == true then
    hideMarker()
    return
  end
  local side = plateSide()
  if plate ~= targetPlate or markerSide ~= side then
    local anchor = SIDES[side]
    marker:ClearAllPoints()
    marker:SetParent(targetPlate)
    marker:SetPoint(anchor[1], targetPlate, anchor[2], anchor[3], anchor[4])
    marker:SetFrameLevel(targetPlate:GetFrameLevel() + 10)
    plate, markerSide = targetPlate, side
  end
  plateUnit = read(targetPlate.GetUnit, targetPlate)
  tintSignal(marker, status)
  marker:Show()
end

local function updateDefaultPosition()
  if placed or frame.moving == true then return end
  local chat = EverlootDB.targetRangePlacement == "near chat" and (DEFAULT_CHAT_FRAME or ChatFrame1)
  if chat and (read(chat.IsShown, chat) ~= true or read(chat.IsForbidden, chat) == true) then chat = nil end
  local anchor = chat or (PetFrame and PetFrame:IsShown() and PetFrame) or PlayerFrame or UIParent
  local bottom = read(anchor.GetBottom, anchor)
  local scale = read(anchor.GetEffectiveScale, anchor)
  local frameScale = read(frame.GetEffectiveScale, frame)
  local gap = chat and 28 or 6
  local useSide = number(bottom) and number(scale) and number(frameScale)
      and bottom * scale < (frame:GetHeight() + gap) * frameScale
  if chat and (not number(bottom) or not number(scale) or not number(frameScale)) then useSide = true end
  if anchor == defaultAnchor and useSide == defaultSide then return end
  defaultAnchor, defaultSide = anchor, useSide
  frame:ClearAllPoints()
  if anchor == UIParent then
    frame:SetPoint("TOPLEFT", UIParent, "TOPLEFT", 28, -110)
  elseif chat and useSide then
    frame:SetPoint("BOTTOMLEFT", chat, "TOPLEFT", 6, gap)
  elseif chat then
    frame:SetPoint("TOPLEFT", chat, "BOTTOMLEFT", 6, -gap)
  elseif useSide then
    frame:SetPoint("LEFT", anchor, "RIGHT", 8, 0)
  else
    frame:SetPoint("TOPLEFT", anchor, "BOTTOMLEFT", 6, -5)
  end
end

local function refresh()
  if EverlootDB.targetRange ~= true then return end
  updateDefaultPosition()
  if unlocked then
    render("Drag to position")
    hideMarker()
  elseif targetIsAttackable() then
    local text, status, reference = sample()
    render(text, status, reference)
    renderMarker(status)
  else
    frame:Hide()
    hideMarker()
  end
end

local function setPosition(x, y)
  placed = true
  frame:ClearAllPoints()
  frame:SetPoint("CENTER", UIParent, "CENTER", x, y)
end

local function restorePosition()
  local pos = EverlootDB.targetRangePosition
  if type(pos) == "table" and number(pos.x) and number(pos.y) then
    setPosition(pos.x, pos.y)
  else
    placed, defaultAnchor = false, nil
    updateDefaultPosition()
  end
end

local function canDrag()
  return unlocked or read(IsShiftKeyDown) == true
end

local function updateMouse()
  frame:EnableMouse(frame.moving == true or canDrag())
end

local function stopMoving(self)
  if self.moving ~= true then return end
  self.moving = nil
  self:StopMovingOrSizing()
  self:SetUserPlaced(false) -- Everloot restores this anchor from its own preferences.
  updateMouse()
  local x, y = self:GetCenter()
  if not (number(x) and number(y)) then restorePosition(); return end
  x, y = x - UIParent:GetWidth() / 2, y - UIParent:GetHeight() / 2
  setPosition(x, y)
  EverlootDB.targetRangePosition = { x = x, y = y }
end

local function listedYards(spell)
  if not spell.high then return "no listed yards" end
  return spell.low > 0 and string.format("%g–%g yd", spell.low, spell.high) or string.format("%g yd", spell.high)
end

-- Shown while the badge takes the mouse (Shift held, or /everloot range move): ordinary clicks still pass through.
local function showReport(self)
  if not GameTooltip or EverlootDB.targetRange ~= true then return end
  passiveHint = false
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:ClearLines()
  GameTooltip:AddLine("Target Range")
  local function section(title, list, color)
    GameTooltip:AddLine(string.format("%s (%d)", title, #list), color[1], color[2], color[3])
    for _, spell in ipairs(list) do GameTooltip:AddLine("  " .. spell.name .. " · " .. listedYards(spell), 1, 1, 1) end
  end
  section("In range", lastReport.inside, green)
  section("Out of range", lastReport.outside, red)
  GameTooltip:AddLine("Hold Shift and drag to move the badge.", muted[1], muted[2], muted[3])
  GameTooltip:Show()
end

local function hideHover(self)
  passiveHint = false
  if GameTooltip and GameTooltip:IsOwned(self) then GameTooltip:Hide() end
end

local function refreshHover(self)
  if not GameTooltip then return end
  local hovering = read(MouseIsOver, self)
  if hovering == nil then hovering = read(self.IsMouseOver, self) end
  if not self:IsShown() or hovering ~= true then
    if passiveHint then hideHover(self) end
  elseif canDrag() then
    if passiveHint then showReport(self) end
  elseif self.moving ~= true and not passiveHint
      and (not read(GameTooltip.IsShown, GameTooltip) or GameTooltip:IsOwned(self)) then
    passiveHint = true
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:ClearLines()
    GameTooltip:AddLine("Target Range")
    GameTooltip:AddLine("Hold Shift and drag to move. Shift also shows attack ranges.", unpack(muted))
    GameTooltip:Show()
  end
end

local function build()
  frame = CreateFrame("Frame", "EverlootTargetRange", UIParent, "BackdropTemplate")
  frame:Hide()
  frame:SetSize(150, 34)
  frame:EnableMouse(false)
  frame:SetBackdrop({ bgFile = "Interface\\Buttons\\WHITE8X8", edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
    tile = false, edgeSize = 12, insets = { left = 3, right = 3, top = 3, bottom = 3 } })
  frame:SetBackdropColor(unpack(canvas))
  frame:SetBackdropBorderColor(unpack(bronze))
  addSignal(frame, 14)
  local label = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  label:SetPoint("TOPLEFT", 25, -5)
  label:SetTextColor(unpack(textColor))
  local detail = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  detail:SetPoint("TOPLEFT", label, "BOTTOMLEFT", 0, -2)
  detail:SetWidth(119)
  detail:SetJustifyH("LEFT")
  detail:SetWordWrap(false)
  detail:SetTextColor(unpack(muted))
  frame.rangeLabel, frame.rangeDetail = label, detail

  marker = CreateFrame("Frame", "EverlootTargetRangeMarker", UIParent)
  marker:Hide()
  marker:SetSize(14, 14)
  marker:EnableMouse(false)
  addSignal(marker, 7)
  frame:SetFrameStrata("HIGH")
  frame:SetMovable(true)
  frame:SetClampedToScreen(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", function(self)
    if canDrag() then
      self:StartMoving()
      self.moving = true
    end
  end)
  frame:SetScript("OnDragStop", stopMoving)
  frame:SetScript("OnHide", function(self) stopMoving(self); hideHover(self) end)
  frame:SetScript("OnEnter", showReport)
  frame:SetScript("OnLeave", hideHover)
  restorePosition()
  frame:SetScript("OnEvent", function(_, event, unit, _, spellID)
    if event == "MODIFIER_STATE_CHANGED" then updateMouse(); return end
    if event == "UNIT_SPELLCAST_SUCCEEDED" then
      local spell = unit == "player" and spells[E.Readable(spellID)]
      if not spell then return end
      recent[#recent + 1] = spell.base
      if #recent > 12 then table.remove(recent, 1) end
      updateAutomatic()
    end
    if event == "PLAYER_LEAVING_WORLD" then frame:Hide(); hideMarker(); return end
    if event == "NAME_PLATE_UNIT_REMOVED" then
      if plate and (not plateUnit or unit == plateUnit) then hideMarker() end
      return
    end
    if event == "NAME_PLATE_UNIT_ADDED" and read(UnitIsUnit, unit, "target") ~= true then return end
    if event == "PLAYER_ENTERING_WORLD" and frame.moving ~= true then restorePosition() end
    if event == "ACTIVE_PLAYER_SPECIALIZATION_CHANGED" or event == "UPDATE_SHAPESHIFT_FORM" then recent = {} end
    for _, spellEvent in ipairs(spellEvents) do
      if spellEvent == event then loadSpells(); break end
    end
    elapsed = 0
    refresh()
  end)
  frame:SetScript("OnUpdate", function(self, dt)
    elapsed = elapsed + dt
    if elapsed >= .2 then elapsed = 0; refresh(); refreshHover(self) end
  end)
end

local function setEnabled(on)
  EverlootDB.targetRange = on
  if on then
    if not frame then build() end
    updateMouse()
    frame:RegisterEvent("PLAYER_TARGET_CHANGED")
    frame:RegisterEvent("PLAYER_LEAVING_WORLD")
    frame:RegisterEvent("MODIFIER_STATE_CHANGED")
    for _, event in ipairs(spellEvents) do frame:RegisterEvent(event) end
    frame:RegisterEvent("NAME_PLATE_UNIT_ADDED")
    frame:RegisterEvent("NAME_PLATE_UNIT_REMOVED")
    frame:RegisterUnitEvent("UNIT_FLAGS", "target")
    frame:RegisterUnitEvent("UNIT_FACTION", "target")
    frame:RegisterUnitEvent("UNIT_PET", "player")
    frame:RegisterUnitEvent("UNIT_SPELLCAST_SUCCEEDED", "player")
    loadSpells()
    elapsed = 0
    refresh()
  elseif frame then
    stopMoving(frame)
    unlocked = false
    recent = {}
    frame:EnableMouse(false)
    frame:UnregisterAllEvents()
    frame:Hide()
    hideMarker()
  end
end

local function findSpell(query)
  local id = tonumber(query:match("^%d+$") or query:match("|Hspell:(%d+)"))
  return spells[id] or names[query:lower()]
end

local function chooseSpell(query)
  loadSpells()
  if not character then print("Everloot: Target Range needs a readable character to save a spell."); return end
  local spell = findSpell(query)
  if not spell and query:lower() ~= "clear" then
    print("Everloot: choose a learned attack from your spellbook.")
    return
  end
  EverlootDB.targetRangeSpells = type(EverlootDB.targetRangeSpells) == "table" and EverlootDB.targetRangeSpells or {}
  selected = spell and spell.base
  EverlootDB.targetRangeSpells[character] = selected
  refresh()
  print(spell and ("Everloot: Target Range checks " .. spell.name .. ".") or "Everloot: Target Range checks your usual attacks.")
end

local function reportRanges(query)
  loadSpells()
  local list = {}
  if query then
    list[1] = findSpell(query)
  else
    for _, spell in pairs(names) do list[#list + 1] = spell end
    table.sort(list, function(a, b) return a.name < b.name end)
  end
  if #list == 0 then print("Everloot: no matching learned attack found."); return end

  local target, override = targetIsAttackable(), spells[selected]
  for _, spell in ipairs(list) do
    local listed = "no listed yards"
    if spell.high then
      listed = spell.low > 0 and string.format("listed %g–%g yd", spell.low, spell.high)
        or string.format("listed %g yd", spell.high)
    end
    local inRange = target and spellInRange(spell)
    local status = not target and "select a living enemy"
      or (inRange == true and "in range" or (inRange == false and "out of range" or "live check unavailable"))
    local tracked = spell == override or (not override and automatic[spell])
    print(string.format("Everloot: %s%s · %s · %s", spell.name, tracked and " [tracked]" or "", listed, status))
  end
end

local function chooseSide(query)
  local side = query:lower():match("^%s*(%a+)")
  if not SIDES[side] then print("Everloot: /everloot range side left, right or top."); return end
  EverlootDB.targetRangePlateSide = side
  refresh()
  print("Everloot: the range dot sits " .. (side == "top" and "above" or ("to the " .. side .. " of")) .. " the enemy's nameplate.")
end

function R.SetPlacement(value)
  if value ~= "near chat" and value ~= "player frame" then return end
  if frame then stopMoving(frame) end
  EverlootDB.targetRangePlacement = value
  EverlootDB.targetRangePosition = nil
  if frame then restorePosition(); refresh() end
end

function R.Command(text)
  local command = text:lower()
  if command == "on" or command == "off" then
    setEnabled(command == "on")
    print("Everloot: Target Range " .. command .. ".")
  elseif command == "move" and EverlootDB.targetRange == true then
    stopMoving(frame)
    unlocked = not unlocked
    updateMouse()
    refresh()
    print(unlocked and "Everloot: drag Target Range, then type /everloot range move to lock it." or "Everloot: Target Range locked.")
  elseif command == "check" or command:match("^check%s+%S") then
    reportRanges(text:match("^%S+%s+(.+)$"))
  elseif command:match("^spell%s+%S") and EverlootDB.targetRange == true then
    chooseSpell(text:match("^%S+%s+(.+)$"))
  elseif command:match("^side%s+%S") then
    chooseSide(text:match("^%S+%s+(.+)$"))
  elseif command == "anchor chat" or command == "anchor player" then
    R.SetPlacement(command == "anchor chat" and "near chat" or "player frame")
  elseif command == "reset" and EverlootDB.targetRange == true then
    R.SetPlacement(EverlootDB.targetRangePlacement == "near chat" and "near chat" or "player frame")
    print("Everloot: Target Range returned to its saved placement preset.")
  else
    print("Everloot: /everloot range on|off, range move, range reset, range anchor chat|player, range check [attack], range spell <name, link, ID, or clear>, range side left|right|top.")
  end
end

E:RegisterModule("targetRange", function()
  if EverlootDB.targetRange == true then setEnabled(true) end
  return "local display"
end)
