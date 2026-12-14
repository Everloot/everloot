"""Target Range uses live range evidence and keeps only preferences in SavedVariables."""
from lupa.lua51 import LuaRuntime

from window_world import WORLD, root


def load(saved="nil"):
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(f"EverlootDB = {saved}")
    lua.execute("""
    UnitGUID = function() return 'Player-1-1234' end
    rangeClass = 'WARLOCK'
    UnitClass = function() return rangeClass, rangeClass end
    target, distance, calls = 'mob', 25, 0
    UnitCanAttack = function() return target ~= 'friendly' and target ~= nil end
    UnitIsDeadOrGhost = function() return target == 'dead' end
    PlayerFrame = CreateFrame('Frame', 'PlayerFrame', UIParent)
    PetFrame = CreateFrame('Frame', 'PetFrame', UIParent)
    PetFrame:Hide()
    function PetFrame:GetBottom() return petBottom or 100 end
    function PetFrame:GetEffectiveScale() return 1 end
    IsShiftKeyDown = function() return shiftDown == true end
    plate = CreateFrame('Frame', nil, UIParent)
    function plate:GetFrameLevel() return 1 end
    function plate:GetUnit() return 'nameplate1' end
    function plate:IsForbidden() return plateForbidden == true end
    UnitIsUnit = function(unit, other) return unit == 'nameplate1' and other == 'target' end
    C_NamePlate = { GetNamePlateForUnit = function(unit)
      assert(unit == 'target')
      if not plateUnavailable then return plate end
    end }
    UnitDistanceSquared = function(unit)
      assert(unit == 'target')
      return exactDistance and exactDistance ^ 2, exactChecked
    end
    book = { 10, 20, 30, 40 }
    spellInfo = {
      [10] = {name = 'Melee', minRange = 0, maxRange = 5},
      [20] = {name = 'Short cast', minRange = 0, maxRange = 20},
      [30] = {name = 'Shadow Bolt', minRange = 0, maxRange = 30},
      [40] = {name = 'Auto Shot', minRange = 8, maxRange = 35},
      [78] = {name = 'Heroic Strike', minRange = 0, maxRange = 0, actualRange = 7},
      [172] = {name = 'Corruption', minRange = 0, maxRange = 30},
      [348] = {name = 'Immolate', minRange = 0, maxRange = 35},
      [5176] = {name = 'Wrath', minRange = 0, maxRange = 30},
      [1082] = {name = 'Claw', minRange = 0, maxRange = 0, actualRange = 7},
    }
    CAT_FORM = 1
    GetShapeshiftFormID = function() return activeForm end
    Enum.SpellBookSpellBank = { Player = 0 }
    C_SpellBook = {
      GetNumSpellBookSkillLines = function() return 1 end,
      GetSpellBookSkillLineInfo = function() return { itemIndexOffset = 0, numSpellBookItems = #book } end,
      GetSpellBookItemType = function(slot)
        local id = book[slot]
        if id == 30 then return 1, 686, boltOverride or id end
        return 1, id, id
      end,
    }
    C_Spell = {
      IsSpellHarmful = function(id) return spellInfo[id] ~= nil end,
      GetSpellInfo = function(id) return spellInfo[id] end,
      IsSpellInRange = function(id, unit)
        assert(unit == 'target')
        calls = calls + 1
        if restricted or (onlyShot and id ~= 40) or id == unavailableSpell then return nil end
        if secretResult then return secretResult end
        if inconsistent then return id == 10 end
        local spell = spellInfo[id]
        return distance >= spell.minRange and distance <= (spell.actualRange or spell.maxRange)
      end,
    }
    function refreshRange(event, ...)
      local frame = EverlootTargetRange
      if frame.events[event] then frame.scripts.OnEvent(frame, event, ...) end
    end
    function tickRange(dt)
      local frame = EverlootTargetRange
      if frame.shown then frame.scripts.OnUpdate(frame, dt or .2) end
    end
    function readout(expected)
      for _, widget in ipairs(created) do
        if widget.kind == 'FontString' and widget.text == expected then return widget end
      end
      error('missing range readout: ' .. expected)
    end
    """)
    files = (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()
    for file in files:
        path = file.replace("\\", "/")
        if path in {"core.lua", "modules/target_range.lua", "modules/options.lua"}:
            lua.execute((root / path).read_text(encoding="utf-8"))
    lua.execute("fire('ADDON_LOADED', 'Everloot')")
    return lua


lua = load("{ installId = 'range-test' }")
lua.execute("""
local command = SlashCmdList.EVERLOOT
local options = Everloot.Options
local row
for _, entry in ipairs(options.RowsOf('general')) do
  if entry.label == 'Target Range' then row = entry end
end
assert(row and not options.IsOn(row), 'upgraded installs opt in from General settings')
assert(calls == 0 and not EverlootTargetRange, 'no updates or HUD before opt-in')
options.Set(row, true)
local frame = EverlootTargetRange
function frame:UnregisterAllEvents() self.events = {}; self.unitEvents = {} end
function frame:EnableMouse(enabled) self.mouseEnabled = enabled end
function frame:GetEffectiveScale() return 1 end
assert(frame.shown and options.IsOn(row))
-- The lower-left portrait layout in the QA screenshot places the pet below it.
assert(frame.point[2] == PlayerFrame and frame.point[3] == 'BOTTOMLEFT', 'default HUD sits below the player')
assert(frame.backdrop and frame.backdrop.edgeFile:find('UI%-Tooltip%-Border'), 'HUD uses the game frame trim')
PetFrame:Show()
refreshRange('UNIT_PET', 'player')
assert(frame.point[2] == PetFrame and frame.point[3] == 'BOTTOMLEFT', 'keep the pet frame clear')
petBottom = 12
tickRange()
assert(frame.point[2] == PetFrame and frame.point[3] == 'RIGHT', 'place beside the pet when the bottom is too close')
petBottom = nil
PetFrame:Hide()
tickRange()
assert(frame.point[2] == PlayerFrame)
local marker = EverlootTargetRangeMarker
assert(marker and marker.shown and marker.parentSet == plate, 'only the selected nameplate gets a marker')
-- The dot starts on the plate's left: the game stacks crowd-control icons on the right. The side is a General
-- choice and a command; a change moves the dot on the next tick without a new target.
assert(marker.point[1] == 'RIGHT' and marker.point[2] == plate and marker.point[3] == 'LEFT', 'the dot sits left of the nameplate')
local sideRow
for _, entry in ipairs(options.RowsOf('general')) do if entry.label == 'Range dot on the nameplate' then sideRow = entry end end
assert(sideRow and sideRow.choices[1] == 'left' and sideRow.choices[3] == 'top' and options.Choice(sideRow) == 'left', 'a General choice, left by default')
command('range side top')
tickRange()
assert(marker.point[1] == 'BOTTOM' and marker.point[3] == 'TOP' and EverlootDB.targetRangePlateSide == 'top' and options.Choice(sideRow) == 'top', 'top')
EverlootDB.targetRangePlateSide = 'right'
tickRange()
assert(marker.point[1] == 'LEFT' and marker.point[3] == 'RIGHT', 'the settings choice moves the dot too')
command('range side sideways')
assert(EverlootDB.targetRangePlateSide == 'right' and said('left, right or top'), 'an unknown side changes nothing')
command('range side left')
tickRange()
assert(marker.point[1] == 'RIGHT' and marker.point[3] == 'LEFT')
readout('~20–30 yd')
readout('Shadow Bolt')
assert(marker.rangeFill.path:find('TempPortraitAlphaMask'), 'nameplate signal uses a round texture')
assert(not marker.rangeCutout.shown, 'a shorter situational spell does not drive the Warlock range color')
unavailableSpell = 20
tickRange()
readout('~8–30 yd')
unavailableSpell = nil
distance = 17
tickRange()
readout('~8–20 yd')
assert(marker.rangeCutout.shown == false, 'the class spell is in range and the diamond is filled')
exactDistance, exactChecked = 17, true
tickRange()
readout('17 yd')
exactChecked = false
tickRange()
readout('~8–20 yd')
exactDistance = nil
plateUnavailable = true
refreshRange('NAME_PLATE_UNIT_REMOVED', 'nameplate1')
assert(not marker.shown and frame.shown, 'removing a plate leaves the player badge')
plateUnavailable = false
refreshRange('NAME_PLATE_UNIT_ADDED', 'nameplate1')
assert(marker.shown)
refreshRange('NAME_PLATE_UNIT_REMOVED', 'nameplate2')
assert(marker.shown, 'another enemy losing its nameplate leaves the selected marker alone')
local previous = plate
plate = CreateFrame('Frame', nil, UIParent)
plate.GetFrameLevel, plate.GetUnit, plate.IsForbidden = previous.GetFrameLevel, previous.GetUnit, previous.IsForbidden
refreshRange('PLAYER_TARGET_CHANGED')
assert(marker.shown and marker.parentSet == plate, 'switching targets moves the same marker')
plateForbidden = true
tickRange()
assert(not marker.shown, 'restricted nameplates are skipped')
plateForbidden = false
distance = 25
command('Range spell Auto Shot')
readout('~20–30 yd')
readout('Auto Shot')
command('range spell 99999')
readout('Auto Shot')

distance = 4
tickRange()
readout('≤5 yd')
readout('Auto Shot')
onlyShot = true
tickRange()
readout('— yd')
onlyShot = false
distance = 42
tickRange()
readout('>35 yd')
assert(marker.rangeCutout.shown, 'out-of-range diamond is hollow')
distance = 33
refreshRange('PLAYER_TARGET_CHANGED')
readout('~30–35 yd')
secretResult = {}; SECRET[secretResult] = true
tickRange()
readout('— yd')
assert(not marker.shown, 'unknown range clears the previous marker')
secretResult = nil
inconsistent = true
tickRange()
readout('— yd')
inconsistent = false

target, restricted = 'player', true
refreshRange('PLAYER_TARGET_CHANGED')
readout('— yd')
assert(frame.shown and not marker.shown, 'a restricted enemy player gets a neutral badge')
restricted = false

for _, other in ipairs({ 'dead', 'friendly' }) do
  target = other
  local before = calls
  refreshRange('PLAYER_TARGET_CHANGED')
  tickRange()
  assert(not frame.shown and not marker.shown and calls == before, 'ineligible targets hide and stop sampling')
end
target = nil
refreshRange('PLAYER_TARGET_CHANGED')
assert(not frame.shown)

function frame:GetCenter() return 1010, 440 end
target = 'mob'
refreshRange('PLAYER_TARGET_CHANGED')
frame.scripts.OnDragStart(frame)
assert(frame.moving ~= true, 'an ordinary drag does not grab the HUD')
shiftDown = true
refreshRange('MODIFIER_STATE_CHANGED', 'LSHIFT', 1)
assert(frame.mouseEnabled, 'holding Shift enables HUD dragging')
frame.scripts.OnDragStart(frame)
assert(frame.moving == true)
shiftDown = false
refreshRange('MODIFIER_STATE_CHANGED', 'LSHIFT', 0)
frame.scripts.OnDragStop(frame)
assert(not frame.mouseEnabled and EverlootDB.targetRangePosition.x == 50 and EverlootDB.targetRangePosition.y == -100)
PetFrame:Show()
refreshRange('UNIT_PET', 'player')
assert(frame.point[2] == UIParent, 'pet changes respect a manually placed HUD')
command('range reset')
assert(frame.point[2] == PetFrame and EverlootDB.targetRangePosition == nil)
DEFAULT_CHAT_FRAME = CreateFrame('Frame', nil, UIParent)
function DEFAULT_CHAT_FRAME:GetBottom() return chatBottom end
function DEFAULT_CHAT_FRAME:GetEffectiveScale() return 1 end
chatBottom = 100
command('range anchor chat')
assert(frame.point[2] == DEFAULT_CHAT_FRAME and frame.point[1] == 'TOPLEFT' and frame.point[5] <= -24,
  'place the badge below chat with room for its edit box')
chatBottom = 15
tickRange()
assert(frame.point[2] == DEFAULT_CHAT_FRAME and frame.point[1] == 'BOTTOMLEFT' and frame.point[5] >= 24,
  'use the space above chat with room for its tabs')
command('range anchor player')
assert(frame.point[2] == PetFrame, 'restore the player or pet anchor')
PetFrame:Hide()
target = nil
refreshRange('PLAYER_TARGET_CHANGED')
command('range move')
assert(frame.shown and frame.mouseEnabled and not marker.shown)
readout('Drag to position')
frame.scripts.OnDragStart(frame)
frame.scripts.OnDragStop(frame)
assert(EverlootDB.targetRangePosition.x == 50 and EverlootDB.targetRangePosition.y == -100)
command('range move')
assert(not frame.shown and not frame.mouseEnabled)
target = 'mob'
refreshRange('PLAYER_TARGET_CHANGED')
command('range spell |cff71d5ff|Hspell:30|h[Shadow Bolt]|h|r')
readout('Shadow Bolt')
assert(marker.rangeCutout.shown)
spellInfo[31] = {name = 'Empowered Shadow Bolt', minRange = 0, maxRange = 36}
boltOverride = 31
refreshRange('TRAIT_CONFIG_UPDATED')
readout('Empowered Shadow Bolt')
assert(not marker.rangeCutout.shown, 'the active talent override increases the range')
command('range spell clear')
readout('Empowered Shadow Bolt')
assert(next(EverlootDB.targetRangeSpells) == nil)

book = { 20, 30, 172, 348 }
refreshRange('SPELLS_CHANGED')
readout('2 of 4 attacks reach')
assert(not marker.rangeCutout.shown, 'the Warlock signal covers most of the class attacks')
printed = {}
command('range check')
assert(said('Empowered Shadow Bolt.*listed 36 yd.*in range'), 'report uses the active talent override')
assert(said('Corruption.*listed 30 yd.*out of range'), 'report checks each spell independently')
assert(said('Immolate.*listed 35 yd.*in range'))
assert(not said('Short cast.*tracked'), 'situational attacks do not count toward the class default')
assert(said('Empowered Shadow Bolt.*tracked'))
printed = {}
command('range check |cff71d5ff|Hspell:686|h[Shadow Bolt]|h|r')
assert(said('Empowered Shadow Bolt.*listed 36 yd'))
assert(not said('Corruption'), 'specific spell checks do not list the whole spellbook')
assert(next(EverlootDB.targetRangeSpells) == nil, 'inspecting a spell does not select it')
refreshRange('UNIT_SPELLCAST_SUCCEEDED', 'player', 'cast1', 20)
readout('2 of 4 attacks reach')
refreshRange('UNIT_SPELLCAST_SUCCEEDED', 'player', 'cast2', 20)
refreshRange('UNIT_SPELLCAST_SUCCEEDED', 'player', 'cast3', 172)
refreshRange('UNIT_SPELLCAST_SUCCEEDED', 'player', 'cast4', 172)
readout('2 of 4 attacks reach')
assert(marker.rangeCutout.shown, 'repeated personal casts adapt the typical range')
refreshRange('ACTIVE_PLAYER_SPECIALIZATION_CHANGED')
readout('2 of 4 attacks reach')

-- The words count every learned attack the client answers for; the colour still follows the tracked set.
book = { 10, 20, 30, 40, 172, 348 }
distance = 25
refreshRange('SPELLS_CHANGED')
for i, id in ipairs({ 172, 172, 348, 348 }) do refreshRange('UNIT_SPELLCAST_SUCCEEDED', 'player', 'cast' .. i, id) end
readout('4 of 6 attacks reach')
assert(not marker.rangeCutout.shown, 'the two tracked attacks reach, so the dot is green')
GameTooltip = { lines = {}, SetOwner = function() end, ClearLines = function(self) self.lines = {} end,
  AddLine = function(self, text) self.lines[#self.lines + 1] = text end, Show = function() end, Hide = function() end,
  IsOwned = function() return true end }
MouseIsOver = function(widget) return widget == frame and hovering end
hovering = true
tickRange()
assert(not frame.mouseEnabled and table.concat(GameTooltip.lines, '|'):find('Shift', 1, true), 'plain hover teaches Shift without grabbing clicks')
hovering = false
MouseIsOver = nil
frame.scripts.OnEnter(frame)
local inside, outside, section = 0, 0, nil
for _, line in ipairs(GameTooltip.lines) do
  if line:find('^In range') then section = 'in' elseif line:find('^Out of range') then section = 'out'
  elseif line:find('^  ') then if section == 'in' then inside = inside + 1 else outside = outside + 1 end end
end
assert(GameTooltip.lines[2] == 'In range (4)' and inside == 4 and outside == 2, 'the badge lists every attack in and out of range: ' .. inside .. '/' .. outside)
assert(table.concat(GameTooltip.lines, '|'):find('Auto Shot · 8–35 yd', 1, true), 'each attack carries its listed yards')
frame.scripts.OnLeave(frame)
GameTooltip = nil

rangeClass, book, distance = 'WARRIOR', { 78, 20 }, 6
refreshRange('SPELLS_CHANGED')
readout('Heroic Strike')
assert(not marker.rangeCutout.shown, 'melee uses the live range even without nominal yards')
distance = 8
tickRange()
assert(marker.rangeCutout.shown, 'melee falls out of active reach')
printed = {}
command('range check Heroic Strike')
assert(said('Heroic Strike.*no listed yards.*out of range'), 'melee status remains available without a numeric reach')
target = nil
printed = {}
command('range check Heroic Strike')
assert(said('Heroic Strike.*no listed yards.*select a living enemy'))
target = 'mob'

rangeClass, book = 'DRUID', { 5176, 1082 }
refreshRange('SPELLS_CHANGED')
readout('Wrath')
activeForm = CAT_FORM
refreshRange('UPDATE_SHAPESHIFT_FORM')
readout('Claw')
assert(marker.rangeCutout.shown)

command('range reset')
assert(frame.point[2] == PlayerFrame and EverlootDB.targetRangePosition == nil, 'reset restores the portrait anchor')
C_SpellBook = nil
refreshRange('SPELLS_CHANGED')
readout('— yd')
local before = calls
options.Set(row, false)
refreshRange('PLAYER_TARGET_CHANGED')
tickRange()
assert(not frame.shown and not marker.shown and next(frame.events) == nil and calls == before and not options.IsOn(row))
assert(next(EverlootDB.records) == nil, 'range samples stay out of records')
""")

lua = load("{ targetRange = true, targetRangePosition = { x = 50, y = -100 } }")
lua.execute("""
local frame = EverlootTargetRange
assert(frame.shown and frame.point[2] == UIParent and frame.point[4] == 50 and frame.point[5] == -100)
readout('~20–30 yd')
""")
print("Target Range contract: PASS")
