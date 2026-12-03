-- Live range checks for the selected NPC. Only display preferences are saved.
local E = Everloot
local R = {}
E.TargetRange = R

local frame, label, character, selected
local spells, ordered = {}, {}
local unlocked, elapsed = false, 0
local neutral = { .88, .90, .93 }
local green = { .50, .95, .68 }
local red = { 1, .52, .50 }

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, a, b, c = pcall(fn, ...)
  if ok then return E.Readable(a), E.Readable(b), E.Readable(c) end
end

local function number(value)
  return type(value) == "number" and value == value and math.abs(value) < math.huge
end

local function addSpell(slot, bank)
  local _, _, id = read(C_SpellBook.GetSpellBookItemType, slot, bank)
  if not number(id) or spells[id] or read(C_Spell.IsSpellHarmful, id) ~= true then return end
  local info = read(C_Spell.GetSpellInfo, id)
  if type(info) ~= "table" then return end
  local name = E.Readable(info.name)
  local low, high = E.Readable(info.minRange), E.Readable(info.maxRange)
  if type(name) ~= "string" or not (number(low) and number(high) and low >= 0 and high > low) then return end
  local spell = { id = id, name = name, low = low, high = high }
  spells[id] = spell
  ordered[#ordered + 1] = spell
end

local function loadSpells()
  spells, ordered = {}, {}
  character = E.CharacterKey()
  local saved = EverlootDB.targetRangeSpells
  selected = character and type(saved) == "table" and saved[character] or nil
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player
  if not (bank and C_SpellBook and C_Spell) then return end
  local lines = read(C_SpellBook.GetNumSpellBookSkillLines)
  if not number(lines) then return end
  for line = 1, lines do
    local info = read(C_SpellBook.GetSpellBookSkillLineInfo, line)
    if type(info) == "table" then
      local offset, count = E.Readable(info.itemIndexOffset), E.Readable(info.numSpellBookItems)
      if number(offset) and number(count) then
        for slot = offset + 1, offset + count do addSpell(slot, bank) end
      end
    end
  end
end

local function sample()
  local lower, upper, selectedRange = 0, math.huge, nil
  for _, spell in ipairs(ordered) do
    local inRange = read(C_Spell and C_Spell.IsSpellInRange, spell.id, "target")
    if spell.id == selected then selectedRange = inRange end
    if inRange == true then
      lower, upper = math.max(lower, spell.low), math.min(upper, spell.high)
    elseif inRange == false and spell.low == 0 then
      -- A failed check with a positive minimum could mean the target is too close.
      lower = math.max(lower, spell.high)
    end
  end
  local text = "Range unavailable"
  if lower < upper then
    if upper < math.huge then
      text = lower > 0 and string.format("%g–%g yd", lower, upper) or string.format("≤%g yd", upper)
    elseif lower > 0 then
      text = string.format(">%g yd", lower)
    end
  end
  if not selected then return text, neutral end
  if selectedRange == true then return text .. "  ·  In range", green end
  if selectedRange == false then
    local tooClose = lower < upper and upper < spells[selected].low
    return text .. (tooClose and "  ·  Too close" or "  ·  Out of range"), red
  end
  return text .. "  ·  Spell range unavailable", neutral
end

local function render(text, color)
  if label:GetText() ~= text then
    label:SetText(text)
    label:SetTextColor(unpack(color))
    frame:SetWidth(math.max(66, (label:GetStringWidth() or 0) + 18))
  end
  frame:Show()
end

local function refresh()
  if EverlootDB.targetRange ~= true then return end
  if unlocked then
    render("Drag to position", neutral)
  elseif read(UnitCanAttack, "player", "target") == true
      and read(UnitIsPlayer, "target") == false and read(UnitIsDeadOrGhost, "target") == false then
    render(sample())
  else
    frame:Hide()
  end
end

local function setPosition(x, y)
  frame:ClearAllPoints()
  frame:SetPoint("CENTER", UIParent, "CENTER", x, y)
end

local function stopMoving(self)
  if not self.moving then return end
  self.moving = nil
  self:StopMovingOrSizing()
  self:SetUserPlaced(false) -- Everloot restores this anchor from its own preferences.
  local x, y = self:GetCenter()
  if not (number(x) and number(y)) then return end
  x, y = x - UIParent:GetWidth() / 2, y - UIParent:GetHeight() / 2
  setPosition(x, y)
  EverlootDB.targetRangePosition = { x = x, y = y }
end

local function build()
  frame = CreateFrame("Frame", "EverlootTargetRange", UIParent)
  frame:Hide()
  frame:SetSize(66, 24)
  frame:SetMovable(true)
  frame:SetClampedToScreen(true)
  frame:EnableMouse(false)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", function(self)
    if unlocked then
      self:StartMoving()
      self.moving = true
    end
  end)
  frame:SetScript("OnDragStop", stopMoving)
  frame:SetScript("OnHide", stopMoving)
  local pos = EverlootDB.targetRangePosition
  if type(pos) == "table" and number(pos.x) and number(pos.y) then
    setPosition(pos.x, pos.y)
  else
    setPosition(0, -86)
  end
  local bg = frame:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(.05, .06, .08, .87)
  label = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  label:SetPoint("CENTER")
  frame:SetScript("OnEvent", function(_, event)
    if event == "PLAYER_LEAVING_WORLD" then frame:Hide(); return end
    if event == "SPELLS_CHANGED" or event == "PLAYER_ENTERING_WORLD" or event == "PLAYER_EQUIPMENT_CHANGED" then
      loadSpells()
    end
    elapsed = 0
    refresh()
  end)
  frame:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + dt
    if elapsed >= .2 then elapsed = 0; refresh() end
  end)
end

local function setEnabled(on)
  EverlootDB.targetRange = on
  if on then
    if not frame then build() end
    frame:RegisterEvent("PLAYER_TARGET_CHANGED")
    frame:RegisterEvent("PLAYER_ENTERING_WORLD")
    frame:RegisterEvent("PLAYER_LEAVING_WORLD")
    frame:RegisterEvent("PLAYER_EQUIPMENT_CHANGED")
    frame:RegisterEvent("SPELLS_CHANGED")
    frame:RegisterUnitEvent("UNIT_FLAGS", "target")
    frame:RegisterUnitEvent("UNIT_FACTION", "target")
    loadSpells()
    elapsed = 0
    refresh()
  elseif frame then
    stopMoving(frame)
    unlocked = false
    frame:EnableMouse(false)
    frame:UnregisterAllEvents()
    frame:Hide()
  end
end

local function chooseSpell(query)
  loadSpells()
  if not character then print("Everloot: Target Range needs a readable character to save a spell."); return end
  local id = tonumber(query:match("^%d+$") or query:match("|Hspell:(%d+)"))
  local spell = spells[id]
  if not spell and query:lower() ~= "clear" then
    for _, candidate in ipairs(ordered) do
      if candidate.name:lower() == query:lower() then spell = candidate end
    end
    if not spell then print("Everloot: choose a learned attack with a yard range from your spellbook."); return end
  end
  EverlootDB.targetRangeSpells = type(EverlootDB.targetRangeSpells) == "table" and EverlootDB.targetRangeSpells or {}
  selected = spell and spell.id
  EverlootDB.targetRangeSpells[character] = selected
  refresh()
  print(spell and ("Everloot: Target Range checks " .. spell.name .. ".") or "Everloot: Target Range shows distance only.")
end

function R.Command(text)
  local command = text:lower()
  if command == "on" or command == "off" then
    setEnabled(command == "on")
    print("Everloot: Target Range " .. command .. ".")
  elseif command == "move" and EverlootDB.targetRange == true then
    stopMoving(frame)
    unlocked = not unlocked
    frame:EnableMouse(unlocked)
    refresh()
    print(unlocked and "Everloot: drag Target Range, then type /everloot range move to lock it." or "Everloot: Target Range locked.")
  elseif command:match("^spell%s+%S") and EverlootDB.targetRange == true then
    chooseSpell(text:match("^%S+%s+(.+)$"))
  else
    print("Everloot: /everloot range on|off, range move, range spell <name, link, ID, or clear>.")
  end
end

E:RegisterModule("targetRange", function()
  if EverlootDB.targetRange == true then setEnabled(true) end
  return "local display"
end)
