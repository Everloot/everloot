"""Dungeon recording through game events and its player-click controls."""
from pathlib import Path
from lupa.lua51 import LuaRuntime
from window_world import WORLD

root = Path(__file__).parents[1]
lua = LuaRuntime()
lua.execute(WORLD)
lua.execute(r"""
now = 1796695200
log, advanced, refuseStart, blockedStop = false, true, false, false
changes = {}
LoggingCombat = function(value)
  if value ~= nil then
    changes[#changes + 1] = value
    if not (value and refuseStart or not value and blockedStop) then log = value end
  end
  return log
end
GetServerTime = function() return now end
UnitGUID = function() return 'Player-1-00ABCD' end
instance, map = 'none', 36
Minimap = CreateFrame('Frame', nil, UIParent)
function Minimap:IsObjectType(kind) return kind == 'Frame' end
IsInInstance = function() return instance ~= 'none', instance end
GetInstanceInfo = function() return 'Test dungeon', instance, 1, nil, nil, nil, nil, map end
C_CVar = { GetCVarBool = function() return advanced end }
function send(event, ...)
  for _, f in ipairs(created) do
    if f.events[event] and f.scripts.OnEvent then
      f.scripts.OnEvent(f, event, ...)
    end
  end
end
function enter(kind, first, reload)
  instance = kind
  send('PLAYER_ENTERING_WORLD', first, reload)
end
function tick(seconds)
  now = now + seconds
  for _, f in ipairs(created) do if f.scripts.OnUpdate then f.scripts.OnUpdate(f, seconds) end end
end
""")
files = ("core.lua", "modules/dungeon_recording.lua", "modules/minimap.lua")
for path in files:
    lua.execute((root / path).read_text(encoding="utf-8"))
lua.execute(r"""
fire('ADDON_LOADED', 'Everloot')
local D = Everloot.DungeonRecording
enter('party', true)
assert(D.Action() == 'Start dungeon run' and #changes == 0, 'entering offers one click without starting the writer')
local panel = EverlootDungeonRecording
assert(panel:IsShown(), 'the prompt appears on entry')
panel.action.scripts.OnClick()
assert(log and D.IsRecording() and not panel:IsShown(), 'one player click starts recording and hides the prompt')
local dot = Everloot.Minimap.recording
assert(dot:IsShown(), 'only the minimap indicator remains')
dot.scripts.OnClick()
assert(panel:IsShown() and panel.title.text:find('Test dungeon'), 'the indicator opens the elapsed time and controls')
enter('party', false, true)
assert(log and #changes == 1, 'reload keeps the native writer and does not toggle twice')
tick(30)
enter('none')
assert(not log, 'a corpse run outside pauses the owned writer')
tick(15)
enter('party')
assert(log and D.IsRecording() and #changes == 3, 're-entry continues the run with a fresh native start')
tick(55)
enter('none')
tick(130)
assert(not log and D.Action() == nil, 'a confirmed exit finishes the run')
local stored = EverlootDB.dungeonRecordings
assert(#stored == 1 and stored[1].mapId == 36 and stored[1].startedAt == 1796695200 and stored[1].endedAt == 1796695300,
  'the completed metadata covers the original run and stamps the time of exit')
assert(next(EverlootDB.records) == nil, 'run metadata stays outside the uploader records')

log = true
local count = #changes
enter('party')
assert(D.Action() == 'Combat logging on')
assert(D.Click() and log and #changes == count, 'the dungeon button does not toggle an unowned log')
enter('none')
tick(130)
assert(log and #changes == count, 'recording from another addon survives exit')
log = false
EverlootDB.dungeonRecording = 'automatic'
advanced = false
enter('party')
assert(not log and #changes == count, 'auto mode requires the verified advanced option')
advanced = true
enter('none')
tick(130)
map = 43
enter('party')
assert(log and D.IsRecording(), 'auto mode starts after an eligible entry')
assert(D.Click() and not log, 'explicit stop always ends the owned run')
enter('party')
assert(not log, 'auto mode respects a manual stop within the same visit')
map = 44
enter('party')
assert(log, 'a new dungeon can record automatically')
tick(20)
send('LFG_COMPLETION_REWARD')
assert(log, 'the file writer gets a moment to write the final encounter')
blockedStop = true
tick(4)
assert(log and D.Status():find('Stopping'), 'a refused stop stays pending')
blockedStop = false
tick(11)
assert(not log and not D.IsRecording(), 'dungeon completion stops the writer even if the player stays inside')
enter('party')
assert(not log, 'staying in a completed instance does not start a new run')
""")
lua.execute(r"""
map = 45
enter('party')
assert(log, 'another run starts before a real module reinitialization')
beforeReload = #changes
for _, f in ipairs(created) do
  if f.events.LFG_COMPLETION_REWARD then f.scripts.OnEvent, f.scripts.OnUpdate = nil, nil end
end
""")
for path in files:
    lua.execute((root / path).read_text(encoding="utf-8"))
lua.execute(r"""
fire('ADDON_LOADED', 'Everloot')
enter('party', false, true)
assert(log and Everloot.DungeonRecording.IsRecording() and #changes == beforeReload,
  'a new module restores its owned writer from SavedVariables without toggling it')
tick(40)
assert(Everloot.DungeonRecording.Click() and not log, 'the restored run stops through normal controls')
local recorded = EverlootDB.dungeonRecordings[#EverlootDB.dungeonRecordings]
assert(recorded.mapId == 45 and recorded.endedAt - recorded.startedAt == 40, 'reinitialization preserves the original start time')
beforeReload = #changes
for _, f in ipairs(created) do
  if f.events.LFG_COMPLETION_REWARD then f.scripts.OnEvent, f.scripts.OnUpdate = nil, nil end
end
""")
for path in files:
    lua.execute((root / path).read_text(encoding="utf-8"))
lua.execute(r"""
fire('ADDON_LOADED', 'Everloot')
enter('party', false, true)
assert(not log and #changes == beforeReload, 'reloading to save a manually stopped run does not start it again')
EverlootDB.dungeonRecording = 'off'
map = 46
enter('party')
assert(not log and not EverlootDungeonRecording:IsShown(), 'off suppresses both the entry prompt and automatic writing')
assert(Everloot.DungeonRecording.Click() and log, 'off still allows an explicit start from the window')
""")
print("Dungeon recording contract: PASS")
