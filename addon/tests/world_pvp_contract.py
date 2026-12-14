"""Exercise the local world PvP journal through the addon load and native event hooks."""
from pathlib import Path

from lupa.lua51 import LuaRuntime

addon = Path(__file__).parents[1]
module = addon / "modules" / "world_pvp.lua"

WORLD = r"""
if not fresh_install then EverlootDB = { toggles = { worldpvp = enabled } } end
SlashCmdList = {}
print = function() end
date = os.date
time = os.time
frames = {}
CreateFrame = function()
  local f = { events = {}, hooks = {} }
  function f:RegisterEvent(event)
    if event == 'PARTY_KILL' and unsupported then error('event unavailable') end
    self.events[event] = true
  end
  function f:UnregisterEvent(event) self.events[event] = nil end
  function f:SetScript(_, fn) self.handler = fn end
  function f:HookScript(_, fn) self.hooks[#self.hooks + 1] = fn end
  frames[#frames + 1] = f
  return f
end
function send(event, ...)
  for _, f in ipairs(frames) do
    if f.events[event] then
      if f.handler then f.handler(f, event, ...) end
      for _, fn in ipairs(f.hooks) do fn(f, event, ...) end
    end
  end
end
mine, alt = 'Player-1200-00ABCDEF', 'Player-1200-00ACAEEF'
victim, other = 'Player-1200-001234AB', 'Player-1200-005432BC'
nameByGuid = { [victim] = 'First Surname', [other] = 'First Surname' }
secret = {}
issecretvalue = function(v) return rawequal(v, secret) end
owner = mine
UnitGUID = function(unit) assert(unit == 'player'); return owner end
inside, instanceType, instanceId = false, 'none', 0
IsInInstance = function() return inside, instanceType end
GetInstanceInfo = function() return 'World', instanceType, 0, nil, nil, nil, nil, instanceId end
uptime, serverTime = 50, 1796695200
GetTime = function() return uptime end
GetServerTime = function() return serverTime end
nameReads = 0
GetPlayerInfoByGUID = function(guid)
  nameReads = nameReads + 1
  assert(type(guid) == 'string' and guid:match('^Player%-'))
  return nil, nil, nil, nil, nil, nameByGuid[guid], secret
end
function rows(guid)
  return (EverlootDB.worldPvP and EverlootDB.worldPvP[guid]) or {}
end
"""


def world(enabled, unsupported=False, missing_api=None, fresh_install=False, options=False):
    lua = LuaRuntime()
    lua.globals().enabled = enabled
    lua.globals().unsupported = unsupported
    lua.globals().fresh_install = fresh_install
    lua.execute(WORLD)
    if missing_api:
        lua.globals()[missing_api] = None
    lua.execute((addon / "core.lua").read_text(encoding="utf-8"))
    lua.execute(module.read_text(encoding="utf-8"))
    lua.execute("send('ADDON_LOADED', 'Everloot')")
    if options:
        lua.execute((addon / "modules" / "options.lua").read_text(encoding="utf-8"))
    return lua


world(True).execute(r"""
send('PARTY_KILL', mine, victim)
local row = rows(mine)[1]
assert(row and row.opponent == 'First Surname' and row.capturedAt == serverTime,
  'a direct player killing blow records the readable name and capture time under the exact own GUID')
assert(row.id == 1, 'the first event has a stable id for private history')
assert(next(EverlootDB.records) == nil, 'local journal never enters upload records')
assert(rows(alt)[1] == nil, 'the other character owns no part of the journal')
for key in pairs(row) do
  assert(key == 'capturedAt' or key == 'opponent' or key == 'id', 'journal excludes map data and opponent GUIDs: ' .. key)
end
for _, f in ipairs(frames) do
  for event in pairs(f.events) do
    assert(event == 'ADDON_LOADED' or event == 'PARTY_KILL', 'capture subscribes only to PARTY_KILL')
  end
end

send('PARTY_KILL', mine, other)
send('PARTY_KILL', mine, victim)
assert(#rows(mine) == 2, 'interleaved duplicates are skipped and equal display names are separate victims')
send('PARTY_KILL', alt, victim)
send('PARTY_KILL', victim, mine)
send('PARTY_KILL', mine, mine)
send('PARTY_KILL', 'Pet-1-100-20-30-123-000ABC', victim)
send('PARTY_KILL', mine, 'Creature-0-100-20-30-123-000ABC')
send('PARTY_KILL', mine, 'Player-123')
send('UNIT_DIED', victim)
send('PLAYER_DEAD')
assert(#rows(mine) == 2 and nameReads == 2, 'uncredited events never reach player info')

-- Change the active player without changing the install, clocks, or display names.
assert(Everloot.Adler32(mine) == Everloot.Adler32(alt), 'the fixture must exercise a hash collision')
owner = alt
send('PARTY_KILL', alt, victim)
assert(#rows(mine) == 2 and #rows(alt) == 1, 'an alt has its own capture and duplicate scope')
owner = mine
uptime, serverTime = uptime + 6, serverTime + 6
send('PARTY_KILL', mine, victim)
assert(#rows(mine) == 3 and rows(mine)[3].capturedAt == serverTime, 'a later genuine kill can be recorded')

EverlootDB.toggles.worldpvp = false
send('PARTY_KILL', mine, other)
assert(#rows(mine) == 3 and #rows(alt) == 1, 'disabling stops new records immediately')
""")

OFF = r"""
assert(EverlootDB.toggles.worldpvp == false, 'an explicit opt-out remains off')
for _, f in ipairs(frames) do assert(not f.events.PARTY_KILL, 'off never subscribes to kills') end
send('PARTY_KILL', mine, victim)
assert(EverlootDB.worldPvP == nil and nameReads == 0, 'off creates no journal and reads no identity')
"""
world(False).execute(OFF)
for fresh_install in (False, True):
    world(None, fresh_install=fresh_install).execute(r"""
assert(EverlootDB.toggles.worldpvp == true, 'fresh and old installs default to tracking')
send('PARTY_KILL', mine, victim)
assert(#rows(mine) == 1, 'default capture sees a directly credited kill')
""")

world(True).execute(r"""
EverlootDB.worldPvP = { [mine] = { { opponent = 'Legacy rival', capturedAt = serverTime - 10 } } }
send('ADDON_LOADED', 'Everloot')
local migrated = rows(mine)[1].id
assert(migrated == 1, 'existing journal rows receive a permanent history id')
send('ADDON_LOADED', 'Everloot')
assert(rows(mine)[1].id == migrated, 'a reload preserves assigned ids')
""")

world(True, unsupported=True).execute(r"""
send('PARTY_KILL', mine, victim)
assert(EverlootDB.worldPvP == nil and nameReads == 0, 'a client refusing the event collects nothing')
assert(Everloot:Status():find('worldpvp: disabled:', 1, true), 'an unsupported event reports its state')
""")

world(True, missing_api="GetPlayerInfoByGUID").execute(r"""
for _, f in ipairs(frames) do assert(not f.events.PARTY_KILL, 'missing identity API prevents subscribing') end
assert(Everloot:Status():find('worldpvp: disabled:', 1, true), 'a missing API reports its state')
""")

world(True).execute(r"""
for _, rejected in ipairs({ secret, false, 'Player-', '' }) do
  send('PARTY_KILL', rejected, victim)
  send('PARTY_KILL', mine, rejected)
end
send('PARTY_KILL', mine)
owner = secret; send('PARTY_KILL', mine, victim); owner = mine
inside = true; send('PARTY_KILL', mine, victim)
inside, instanceType = nil, nil; send('PARTY_KILL', mine, victim)
instanceType = 'none'
inside = secret; send('PARTY_KILL', mine, victim)
inside = false
instanceType = 'pvp'; send('PARTY_KILL', mine, victim)
instanceType = 'arena'; send('PARTY_KILL', mine, victim)
instanceType = secret; send('PARTY_KILL', mine, victim)
instanceType = 'none'
instanceId = 2995; send('PARTY_KILL', mine, victim) -- Mak'gora arena can claim open world
instanceId = secret; send('PARTY_KILL', mine, victim)
instanceId = nil; send('PARTY_KILL', mine, victim)
instanceId = 0
local instance = GetInstanceInfo
GetInstanceInfo = function() error('restricted') end
send('PARTY_KILL', mine, victim)
GetInstanceInfo = instance
assert(nameReads == 0, 'readable own identity and positive outdoor context precede victim lookup')

for _, badName in ipairs({ secret, '', ' ', false, 'bad\nname', string.rep('X', 65) }) do
  nameByGuid[victim] = badName
  send('PARTY_KILL', mine, victim)
end
nameByGuid[victim] = nil; send('PARTY_KILL', mine, victim)
local playerInfo = GetPlayerInfoByGUID
GetPlayerInfoByGUID = function() error('restricted') end
send('PARTY_KILL', mine, victim)
GetPlayerInfoByGUID = playerInfo
nameByGuid[victim] = 'First Surname'
uptime = secret; send('PARTY_KILL', mine, victim); uptime = 50
serverTime = nil; send('PARTY_KILL', mine, victim)
assert(EverlootDB.worldPvP == nil, 'uncertain values never persist or create an empty journal')
serverTime = 1796695200
inside = nil -- Some clients return nil with a readable 'none', confirmed by GetInstanceInfo.
send('PARTY_KILL', mine, victim)
assert(#rows(mine) == 1, 'unavailable reads do not poison a later complete signal')
""")

world(True).execute(r"""
for i = 1, 64 do
  local id = string.format('Player-1200-%08X', i)
  nameByGuid[id] = 'Opponent'
  send('PARTY_KILL', mine, id)
end
send('PARTY_KILL', mine, victim)
assert(#rows(mine) == 64, 'a saturated duplicate window does not evict a live pair or admit an unchecked kill')
uptime = uptime + 5
send('PARTY_KILL', mine, victim)
assert(#rows(mine) == 65, 'the duplicate window admits new signals once older entries expire')
""")

world(True).execute(r"""
send('PARTY_KILL', mine, victim)
owner = alt
local start = serverTime
for i = 1, 205 do
  uptime, serverTime = uptime + 6, serverTime + 6
  send('PARTY_KILL', alt, victim)
end
assert(#rows(alt) == 200 and #rows(mine) == 1, 'retention is bounded separately for each character')
assert(rows(alt)[1].capturedAt == start + 36 and rows(alt)[200].capturedAt == start + 1230,
  'oldest entries give way to newer ones')
""")

world(True, options=True).execute(r"""
local journal = Everloot.WorldPvP
send('PARTY_KILL', mine, victim)
assert(#journal.Rows() == 1, 'current character sees its own recorded row')
owner = alt
assert(#journal.Rows() == 0, "an alt does not see the first character's rows")
send('PARTY_KILL', alt, other)
assert(#journal.Rows() == 1, 'an alt sees only its record')
owner = secret
assert(#journal.Rows() == 0, 'the journal is empty if current ownership is unreadable')
owner = mine
local settings, row = Everloot.Options
for _, candidate in ipairs(settings.ROWS) do
  if candidate.key == 'worldpvp' then row = candidate end
end
assert(row and settings.IsOn(row), 'the toggle reflects opt-in')
settings.Set(row, false)
assert(not settings.IsOn(row) and EverlootDB.worldPvP == nil and #journal.Rows() == 0,
  'the actual opt-out clears all character journals immediately')
send('PARTY_KILL', mine, victim)
assert(EverlootDB.worldPvP == nil, 'opt-out does not capture again')
settings.Set(row, true)
send('PARTY_KILL', mine, victim)
assert(EverlootDB.worldPvP == nil, 're-enabling needs a reload before subscribing again')
EverlootDB.toggles.options = false -- The Settings frame is outside this event fixture.
send('ADDON_LOADED', 'Everloot')
send('PARTY_KILL', mine, victim)
assert(#journal.Rows() == 1 and #rows(alt) == 0, 'withdrawal reset duplicate state and removed old records')
assert(journal.Rows()[1].id == 3, 'deletion and reload never reuse an uploaded identity')
""")

print("Local world PvP: direct kills, exact ownership, restricted context, duplicates and retention passed")
