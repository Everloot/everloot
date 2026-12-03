"""Target Range uses live range evidence and keeps only preferences in SavedVariables."""
from lupa.lua51 import LuaRuntime

from window_world import WORLD, root


def load(saved="nil"):
    lua = LuaRuntime()
    lua.execute(WORLD)
    lua.execute(f"EverlootDB = {saved}")
    lua.execute("""
    UnitGUID = function() return 'Player-1-1234' end
    target, distance, calls = 'mob', 25, 0
    UnitCanAttack = function() return target ~= 'friendly' and target ~= nil end
    UnitIsDeadOrGhost = function() return target == 'dead' end
    UnitIsPlayer = function() return target == 'player' end
    local book = { 10, 20, 30, 40 }
    local info = {
      [10] = {name = 'Melee', minRange = 0, maxRange = 5},
      [20] = {name = 'Short cast', minRange = 0, maxRange = 20},
      [30] = {name = 'Long cast', minRange = 0, maxRange = 30},
      [40] = {name = 'Auto Shot', minRange = 8, maxRange = 35},
    }
    Enum.SpellBookSpellBank = { Player = 0 }
    C_SpellBook = {
      GetNumSpellBookSkillLines = function() return 1 end,
      GetSpellBookSkillLineInfo = function() return { itemIndexOffset = 0, numSpellBookItems = #book } end,
      GetSpellBookItemType = function(slot) return 1, book[slot], book[slot] end,
    }
    C_Spell = {
      IsSpellHarmful = function(id) return info[id] ~= nil end,
      GetSpellInfo = function(id) return info[id] end,
      IsSpellInRange = function(id, unit)
        assert(unit == 'target')
        calls = calls + 1
        if restricted or (onlyShot and id ~= 40) then return nil end
        if secretResult then return secretResult end
        if inconsistent then return id == 10 end
        local spell = info[id]
        return distance >= spell.minRange and distance <= spell.maxRange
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
assert(frame.shown and options.IsOn(row))
readout('20–30 yd')
command('Range spell Auto Shot')
assert(readout('20–30 yd  ·  In range').color[2] > .7)
command('range spell 99999')
readout('20–30 yd  ·  In range')

distance = 4
tickRange()
assert(readout('≤5 yd  ·  Too close').color[1] > .8)
onlyShot = true
tickRange()
readout('Range unavailable  ·  Out of range')
onlyShot = false
distance = 42
tickRange()
readout('>30 yd  ·  Out of range')
distance = 33
refreshRange('PLAYER_TARGET_CHANGED')
readout('30–35 yd  ·  In range')
secretResult = {}; SECRET[secretResult] = true
tickRange()
readout('Range unavailable  ·  Spell range unavailable')
secretResult = nil
inconsistent = true
tickRange()
readout('Range unavailable  ·  Out of range')
inconsistent = false

for _, other in ipairs({ 'dead', 'friendly', 'player' }) do
  target = other
  local before = calls
  refreshRange('PLAYER_TARGET_CHANGED')
  tickRange()
  assert(not frame.shown and calls == before, 'ineligible targets hide and stop sampling')
end
target = nil
refreshRange('PLAYER_TARGET_CHANGED')
assert(not frame.shown)

function frame:GetCenter() return 1010, 440 end
command('range move')
assert(frame.shown)
readout('Drag to position')
frame.scripts.OnDragStart(frame)
frame.scripts.OnDragStop(frame)
assert(EverlootDB.targetRangePosition.x == 50 and EverlootDB.targetRangePosition.y == -100)
command('range move')
assert(not frame.shown)
target = 'mob'
refreshRange('PLAYER_TARGET_CHANGED')
command('range spell |cff71d5ff|Hspell:30|h[Long cast]|h|r')
readout('30–35 yd  ·  Out of range')
command('range spell clear')
readout('30–35 yd')
C_SpellBook = nil
refreshRange('SPELLS_CHANGED')
readout('Range unavailable')
local before = calls
options.Set(row, false)
refreshRange('PLAYER_TARGET_CHANGED')
tickRange()
assert(not frame.shown and next(frame.events) == nil and calls == before and not options.IsOn(row))
assert(next(EverlootDB.records) == nil, 'range samples stay out of records')
""")

lua = load("{ targetRange = true, targetRangePosition = { x = 50, y = -100 } }")
lua.execute("""
local frame = EverlootTargetRange
assert(frame.shown and frame.point[2] == UIParent and frame.point[4] == 50 and frame.point[5] == -100)
readout('20–30 yd')
""")
print("Target Range contract: PASS")
