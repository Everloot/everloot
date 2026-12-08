"""Run with: uv run --with lupa python addon/tests/realm_identity_contract.py

One realm identity (core.lua E.RealmIdentity): the server id in the player's GUID, which Forever always gives, and the
realm name, live from the client or remembered for that id from an earlier login when the client hands back a blank.
The roster stores both, gold snapshots and money events keep flowing on the remembered name, the Gold page groups
characters by server id so a character first seen with a blank name sits under its own realm, and the long realm
names read short ("CAMWOW US1 Realm 4 PvP" is "Realm 4 PvP") wherever the player reads them.
"""
import zlib
from window_world import fresh

FULL = "CAMWOW US1 Realm 4 PvP"
ME = "%08x" % zlib.adler32(b"abcd-1234:Player-4-0ABCDEF1")
API = """
realmName = ''
GetRealmName = function() return realmName end
UnitGUID = function(unit) if unit == 'player' then return 'Player-4-0ABCDEF1' end end
GameTooltip = { lines = {}, shown = false }
function GameTooltip:SetOwner(owner) self.owner, self.lines = owner, {} end
function GameTooltip:AddLine(t) self.lines[#self.lines + 1] = { t } end
function GameTooltip:AddDoubleLine(l, r) self.lines[#self.lines + 1] = { l, r } end
function GameTooltip:Show() self.shown = true end
function GameTooltip:Hide() self.shown = false end
function tipText() local out = {} for _, l in ipairs(GameTooltip.lines) do out[#out + 1] = l[1] .. (l[2] and (' = ' .. l[2]) or '') end return table.concat(out, ' / ') end
"""

# The short label, on every shape the realm list has, and on names that are not Forever's.
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", API)
lua.execute("""
local E = Everloot
assert(E.RealmLabel('CAMWOW US1 Realm 4 PvP') == 'Realm 4 PvP', tostring(E.RealmLabel('CAMWOW US1 Realm 4 PvP')))
assert(E.RealmLabel('CAMWOW US1 Realm 9 RPPVP') == 'Realm 9 RP-PvP', tostring(E.RealmLabel('CAMWOW US1 Realm 9 RPPVP')))
assert(E.RealmLabel('CAMWOW EU1 Realm 1 PVE') == 'Realm 1 PvE' and E.RealmLabel('CAMWOW US1 Realm 10 rp') == 'Realm 10 RP', 'the ruleset word reads as the site writes it')
assert(E.RealmLabel('CAMWOW US1 Realm 2 RP PvP') == 'Realm 2 RP-PvP' and E.RealmLabel('CAMWOW US1 Realm 2 RP-PvP') == 'Realm 2 RP-PvP', 'RP-PvP in two words or one')
assert(E.RealmLabel('Forever US PvP') == 'Forever US PvP', 'a regional market keeps its name')
assert(E.RealmLabel('Nightfall') == 'Nightfall' and E.RealmLabel('Some Realm Hardcore') == 'Some Realm Hardcore', 'an unknown shape is unchanged')
assert(E.RealmLabel(nil) == nil and E.RealmLabel('') == nil, 'nothing in, nothing out')
""")

# Blank name at login: no name, the server id alone. One login with the name present remembers it for that id; the
# next blank login reads the remembered name, and the roster stores both the name and the id.
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", API)
lua.execute(f"""
local E, R = Everloot, Everloot.Roster
assert(E.CharacterKey() == '{ME}', 'the seeded key is this character')
local name, id, source = E.RealmIdentity()
assert(name == nil and id == '4' and source == 'unknown', 'blank client, nothing remembered: ' .. tostring(name) .. ' ' .. tostring(id) .. ' ' .. tostring(source))
assert(E.CurrentRealm() == nil and E.LiveRealm() == nil)
fire('PLAYER_ENTERING_WORLD')
assert(E:Count('gold_snapshot') == 0, 'no realm to file the snapshot under yet')
local row = EverlootDB.roster['{ME}']
assert(row and row.realm == nil and row.realmId == '4', 'the roster keeps the id even without a name: ' .. tostring(row and row.realmId))

realmName = '{FULL}'
name, id, source = E.RealmIdentity()
assert(name == '{FULL}' and id == '4' and source == 'client', "the client's own word")
assert(EverlootDB.realmNames['4'] == '{FULL}', 'remembered for the id, locally')
fire('PLAYER_ENTERING_WORLD')
assert(EverlootDB.roster['{ME}'].realm == '{FULL}' and EverlootDB.roster['{ME}'].realmId == '4')
assert(E:Count('gold_snapshot') == 1, 'a snapshot under the live name')

realmName = ''
name, id, source = E.RealmIdentity()
assert(name == '{FULL}' and id == '4' and source == 'remembered', 'blank again: the remembered name: ' .. tostring(source))
assert(E.CurrentRealm() == '{FULL}' and E.LiveRealm() == nil, "CurrentRealm reads the remembered name; LiveRealm stays the client's own word")
-- A fresh row for this character (as a saved file from before the fix has) fills from the remembered identity.
EverlootDB.roster['{ME}'] = {{ name = 'Samplechar', realm = '', class = 'SHAMAN', level = 24 }}
EverlootDB.goldSnapshotAt = nil
now = now + 120
fire('PLAYER_ENTERING_WORLD')
local rows = R.Rows()
assert(#rows == 1 and rows[1].realm == '{FULL}' and rows[1].realmId == '4', 'R.Update fills realm and realmId while the client is blank')
assert(E:Count('gold_snapshot') == 2 and E:Rows('gold_snapshot')[2].realm == '{FULL}', 'snapshots keep flowing on the remembered name')
fire('MERCHANT_SHOW')
money = money + 100
fire('PLAYER_MONEY')
local events = E:Rows('money_event')
assert(#events == 1 and events[1].realm == '{FULL}' and events[1].category == 'vendor', 'money events too')

-- The status line names the full realm, the short label, the server id and where the name came from.
local status = E:Status()
assert(status:find('  realm: {FULL} (shown as Realm 4 PvP), server id 4, from remembered', 1, true), status)
realmName = '{FULL}'
assert(E:Status():find('  realm: {FULL} (shown as Realm 4 PvP), server id 4, from the client', 1, true), E:Status())
realmName = ''
EverlootDB.realmNames = nil
assert(E:Status():find('  realm: unknown, server id 4, from unknown', 1, true), E:Status())
""")

# A saved file from before the fix: a row whose realm is blank is repaired at load when the identity is known.
lua = fresh(f"""{{ installId = 'abcd-1234', toggles = {{}}, records = {{}}, realmNames = {{ ['4'] = '{FULL}' }},
  roster = {{ ['{ME}'] = {{ name = 'Samplechar', realm = '', class = 'SHAMAN', level = 24, copper = 10 }} }} }}""", API)
lua.execute(f"""
local row = EverlootDB.roster['{ME}']
assert(row.realm == '{FULL}' and row.realmId == '4', 'repaired at load: ' .. tostring(row.realm) .. ' ' .. tostring(row.realmId))
""")

# The Gold page: two characters on server 4, one saved with a blank realm, under ONE header labelled short; its hover
# names the full realm and the server id. A character with neither realm nor id stays under Realm unknown, last.
lua = fresh(f"""{{ installId = 'abcd-1234', toggles = {{}}, records = {{}}, realmNames = {{ ['4'] = '{FULL}' }},
  roster = {{
    ['{ME}'] = {{ name = 'Samplechar', realm = '', realmId = '4', class = 'SHAMAN', level = 24, copper = 1000 }},
    aaaa0002 = {{ name = 'Alt', realm = '{FULL}', realmId = '4', class = 'MAGE', level = 30, copper = 250 }},
    aaaa0003 = {{ name = 'Lost', class = 'MAGE', level = 5, copper = 7 }},
  }} }}""", API)
lua.execute(f"""
local U = Everloot.Window
assert(U.Open('gold') == true, U.failed)
local g = EverlootWindow.gold
local function shown(rows) local n = 0; for _, r in ipairs(rows) do if r.shown then n = n + 1 end end; return n end
local rows = g.rows
assert(shown(rows) == 5, 'one realm line and two characters, then Realm unknown and one character: ' .. shown(rows))
assert(rows[1].name.text == 'Realm 4 PvP', 'the short label with the ruleset: ' .. tostring(rows[1].name.text))
local names = {{ rows[2].name.text, rows[3].name.text }}
table.sort(names)
assert(names[1] == 'Alt' and names[2] == 'Samplechar', 'both characters under the one header')
assert(rows[4].name.text == 'Realm unknown' and rows[5].name.text == 'Lost', tostring(rows[4].name.text))
rows[1].scripts.OnEnter(rows[1])
assert(tipText():find('{FULL}', 1, true) and tipText():find('Server id 4', 1, true) and tipText():find('Realm total = ' .. U.Money(1250), 1, true), tipText())
rows[4].scripts.OnEnter(rows[4])
assert(tipText():find('Log in with this character once to place it.', 1, true), tipText())
assert(g.realmTotals['{FULL}'] == 1250 and g.accountTotal == 1257)
assert(not U.failed, U.failed)
""")

print("realm identity contract: PASS")
