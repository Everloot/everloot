"""Shopping alerts (shopping.lua, view_shopping.lua): every list checked against the player's own completed scan, shown
in the Everloot window away from the auction house for an hour, one chat line per scan, and a switch that clears them.

The scan itself (which rows count, and that a partial scan never gets here) is auction_contract.py's.
"""
from pathlib import Path

import window_world

root = Path(__file__).resolve().parent.parent

EXTRA = ("modules/shopping.lua",)
LOCAL = """
clock = 1793620800
time = function() return clock end
date = function(format, at) return os.date(format or '!%Y-%m-%dT%H:%M:%SZ', at or clock) end
combat = false
InCombatLockdown = function() return combat end
"""

HELPERS = """
E, S, U = Everloot, Everloot.Shopping, Everloot.Window
realm = E.CurrentAuctionMarket()
assert(realm and E:MarketHouse() == 'Alliance', 'the fixture reads a realm and a house')
function lines()
  local n, last = 0, nil
  for _, p in ipairs(printed) do if p:find('Shopping alerts:', 1, true) then n, last = n + 1, p end end
  return n, last
end
-- What auctions.lua does when a full scan has loaded every row.
function scan(listings, house, at, where)
  clock = clock + 1
  local added, total = S.RecordWatchScan(where or realm, house or 'Alliance', at or clock, listings)
  if added and added > 0 then S.AnnounceAlerts(where or realm, house or 'Alliance') end
  return added, total
end
function listOf(name, items)
  assert(S.Create(name))
  for _, it in ipairs(items) do assert(S.Set(it[1], 1, it[2], it[3])) end
end
function open() assert(U.Open('shopping'), U.failed); return U.frame.shopping end
-- The game's shared tooltip: one owner, and a new owner starts it empty. Hiding keeps the owner here, the harder case.
function tooltip()
  local tip = { lines = {} }
  function tip.SetOwner(self, owner) self.owner, self.lines, self.open = owner, {}, false end
  function tip.IsOwned(self, owner) return self.owner == owner end
  function tip.AddLine(self, line) self.lines[#self.lines + 1] = line end
  function tip.Show(self) self.open = true end
  function tip.Hide(self) self.lines, self.open = {}, false end
  GameTooltip = tip
end
function text() return GameTooltip.open and table.concat(GameTooltip.lines, '\\n') or nil end
function redraw() U.Views.shopping.refresh(U.frame) end
function visible(v)
  local out = {}
  for _, row in ipairs(v.rows) do if row.shown ~= false and row.alert then out[#out + 1] = row end end
  return out
end
"""


def world(saved="nil"):
    lua = window_world.fresh(saved, LOCAL, extra=EXTRA)
    lua.execute((root / "modules" / "view_shopping.lua").read_text(encoding="utf-8"))
    lua.execute(HELPERS)
    return lua


# Every list, not only the open one; the same item on two lists; at, over and under the maximum; no maximum.
lua = world()
lua.execute("""
listOf('Potions', { { 101, 500, 'Silverleaf' }, { 102, 200, 'Peace|bloom' }, { 103, nil, 'No limit' } })
listOf('Raid', { { 101, 300, 'Silverleaf' }, { 104, 99, 'Too dear' } })
listOf('Open one', { { 105, 50, 'Not listed' } })
assert(S.Active().name == 'Open one')
-- 101: 400 each, under 500 and over 300. 102: exactly 200. 103: no maximum. 104: 199 for two rounds up to 100, over 99.
local added, total = scan({ [101] = { { 900, 1, 900 }, { 1200, 3, 1200 } }, [102] = { { 200, 1, 200 } }, [103] = { { 1, 1, 1 } },
  [104] = { { 199, 2, 199 } } })
assert(added == 2 and total == 2, tostring(added) .. '/' .. tostring(total))
local n, line = lines()
assert(n == 1 and line:find('your Alliance scan saw 2 shopping targets at or under your maximum', 1, true), line)
assert(line:find('Open the Everloot window, Shopping', 1, true), 'the line says where to read them')
local rows, house = S.Alerts()
assert(#rows == 2 and house == 'Alliance')
assert(rows[1].itemId == 101 and rows[1].price == 400 and rows[1].at == clock and rows[1].house == 'Alliance' and rows[1].realm == realm and rows[1].current)
assert(#rows[1].lists == 2 and rows[1].lists[1].name == 'Potions' and rows[1].lists[1].met and rows[1].lists[1].max == 500, 'one alert, both lists')
assert(rows[1].lists[2].name == 'Raid' and rows[1].lists[2].met == false and rows[1].lists[2].max == 300, 'each list has its own maximum')
assert(rows[2].itemId == 102 and rows[2].lists[1].met, 'a price equal to the maximum counts')

-- The page: readable with the auction house closed.
assert(not E.auctionHouseOpen)
local v = open()
local shown = visible(v)
assert(#shown == 2 and v.title.text == 'Shopping alerts · 2' and v.empty.text == '')
local r = shown[1]
assert(r.name.text == 'Silverleaf' and r.price.text == E.Coins(400) .. ' each', r.price.text)
assert(r.lists.text == 'Potions: max ' .. E.Coins(500) .. ' · Raid: max ' .. E.Coins(300) .. ' (not met)', r.lists.text)
assert(r.scan.text:find('Alliance auction house · seen less than a minute ago (12:00 UTC)', 1, true)
  and not r.scan.text:find('not your current', 1, true), r.scan.text)
assert(shown[2].name.text == 'Peace||bloom', 'a pipe in a name is text: ' .. shown[2].name.text)
assert(v.note.text:find('What your own scan saw', 1, true) and v.note.text:find('may be gone', 1, true) and v.note.text:find('an hour after', 1, true))

-- The same matches again say nothing; one more match says the whole count once.
assert(select(2, scan({ [101] = { { 1, 1, 400 } }, [102] = { { 1, 1, 200 } } })) == 2)
assert(lines() == 1, 'no line for matches already showing')
assert(scan({ [101] = { { 1, 1, 400 } }, [102] = { { 1, 1, 200 } }, [105] = { { 1, 1, 50 } } }) == 1)
n, line = lines()
assert(n == 2 and line:find('saw 3 shopping targets', 1, true), line)

-- Edited and removed targets, at once and without a scan.
S.Set(105, 1, 49)
assert(#S.Alerts() == 2, 'a lower maximum removes its alert')
S.Set(105, 1, 50)
assert(#S.Alerts() == 3, 'and raising it brings the alert back while the scan is fresh')
S.Set(105, 1, nil)
assert(#S.Alerts() == 2, 'no maximum, no alert')
S.Select(2); S.Remove(101)
rows = S.Alerts()
assert(#rows == 2 and #rows[1].lists == 1 and rows[1].lists[1].name == 'Potions', 'the other list keeps its own')
S.Select(1); S.Delete()
assert(#S.Alerts() == 0, 'a deleted list takes its alerts with it')
clock = clock + 2
local view = U.frame.views.shopping
view.scripts.OnUpdate(view, 1.1)
assert(#visible(v) == 0 and v.empty.text:find('After your next full scan', 1, true), v.empty.text)
""")

# Expiry, replayed, old and future scans.
lua = world()
lua.execute("""
listOf('A', { { 101, 500, 'Silverleaf' } })
scan({ [101] = { { 1, 1, 400 } } })
local at = clock
local v = open()
assert(#visible(v) == 1)
clock = at + 3600
assert(#S.Alerts() == 1, 'an hour old to the second still shows')
assert(S.ScanAlert(S.Active().items[1]).price == 400)
local over = { itemId = S.Active().items[1].itemId, max = 399 }
assert(not S.ScanAlert(over), 'Sniper shows nothing over the maximum'); over.max = nil; assert(not S.ScanAlert(over))
clock = at + 3601
assert(#S.Alerts() == 0 and not S.ScanAlert(S.Active().items[1]), 'gone an hour after the scan')
local view = U.frame.views.shopping
view.scripts.OnUpdate(view, 0.5); assert(#visible(v) == 1)
view.scripts.OnUpdate(view, 0.6); assert(#visible(v) == 0, 'the open page drops it without a click')
assert(scan({ [101] = { { 1, 1, 400 } } }) == 1 and lines() == 2, 'the same price in a later scan is a new alert')
assert(not S.RecordWatchScan(realm, 'Alliance', clock, { [101] = { { 1, 1, 1 } } }), 'the same scan twice is ignored')
assert(not S.RecordWatchScan(realm, 'Alliance', clock - 10, { [101] = { { 1, 1, 1 } } }), 'an older scan is ignored')
assert(not S.RecordWatchScan(realm, 'Alliance', clock + 10, { [101] = { { 1, 1, 1 } } }), 'a scan from the future is ignored')
assert(not S.RecordWatchScan(realm, 'Neutral', clock - 3601, { [101] = { { 1, 1, 1 } } }), 'an hour-old scan is ignored')
assert(not S.RecordWatchScan(realm, nil, clock, {}) and not S.RecordWatchScan(nil, 'Alliance', clock, {}), 'no realm or house, no alert')
assert(S.Alerts()[1].price == 400)
assert(scan({}) == 0 and #S.Alerts() == 0, 'a newer scan without the item ends its alert')
""")

# Another house on this realm is marked, another realm never shows, and an unreadable house makes nothing current.
lua = world()
lua.execute("""
listOf('A', { { 101, 500, 'Silverleaf' }, { 102, 500, 'Peacebloom' } })
scan({ [102] = { { 1, 1, 90 } } }, 'Horde', nil, 'Elsewhere')
assert(#S.Alerts() == 0, 'another realm never shows')
scan({ [101] = { { 1, 1, 300 } } }, 'Neutral')
scan({ [101] = { { 1, 1, 400 } } })
local rows = S.Alerts()
assert(#rows == 2 and rows[1].house == 'Alliance' and rows[1].current and rows[1].price == 400, 'your house first')
assert(rows[2].house == 'Neutral' and rows[2].current == false and rows[2].price == 300)
assert(S.ScanAlert(S.Active().items[1]).price == 400, 'Sniper keeps to the current house')
local v = open()
local shown = visible(v)
assert(#shown == 2 and not shown[1].scan.text:find('not your current', 1, true)
  and shown[2].scan.text:find('Neutral auction house', 1, true) and shown[2].scan.text:find('not your current auction house', 1, true))
E.auctionHouseKind = 'Neutral'
assert(S.Alerts()[1].house == 'Neutral' and S.Alerts()[1].current and not S.Alerts()[2].current, 'the open house is the current one')
E.auctionHouseKind = nil
UnitFactionGroup = function() return nil end
rows = S.Alerts()
assert(#rows == 2 and not rows[1].current and not rows[2].current and not S.ScanAlert(S.Active().items[1]), 'house unknown, nothing is current')
clock = clock + 3700
U.Views.shopping.refresh(U.frame)
assert(v.empty.text:find('Your auction house could not be read', 1, true), v.empty.text)
""")

# A regional market scanned at a house that is not the character's own stays readable after walking away.
lua = world()
lua.execute("""
listOf('A', { { 101, 500, 'Silverleaf' } })
E.LiveRealm = function() return nil end
E.CurrentRealm = function() return nil end
E.ForeverAuctionMarket = function() return 'Forever EU PvE' end
scan({ [101] = { { 1, 1, 300 } } }, 'Neutral', nil, 'Forever EU PvE')
assert(E.CurrentAuctionMarket() == nil, 'the own house has no scan, so the market is not chosen')
local rows = S.Alerts()
assert(#rows == 1 and rows[1].house == 'Neutral' and not rows[1].current)
""")

# Combat holds the line, says it once afterwards, and drops it when nothing matches any more.
lua = world()
lua.execute("""
listOf('A', { { 101, 500, 'Silverleaf' } })
combat = true
scan({ [101] = { { 1, 1, 400 } } })
assert(lines() == 0, 'nothing in combat')
combat = false
S.frame.scripts.OnEvent(S.frame, 'PLAYER_REGEN_ENABLED')
S.frame.scripts.OnEvent(S.frame, 'PLAYER_REGEN_ENABLED')
assert(lines() == 1, 'once after it')
combat = true
scan({}); scan({ [101] = { { 1, 1, 400 } } })
S.Remove(101)
combat = false
S.frame.scripts.OnEvent(S.frame, 'PLAYER_REGEN_ENABLED')
assert(lines() == 1, 'a target removed meanwhile is not announced')
S.Set(101, 1, 500)
combat = true
scan({}); scan({ [101] = { { 1, 1, 400 } } })
clock = clock + 3700; combat = false
S.frame.scripts.OnEvent(S.frame, 'PLAYER_REGEN_ENABLED')
assert(lines() == 1, 'nor one that has expired')
""")

# The switch: off clears what is kept and keeps nothing more; on starts from the next scan.
lua = world()
lua.execute("""
listOf('A', { { 101, 500, 'Silverleaf' } })
local row
for _, r in ipairs(E.Options.ROWS) do if r.key == 'shoppingAlerts' then row = r end end
assert(row and E.Options.IsOn(row), 'on by default')
combat = true
scan({ [101] = { { 1, 1, 400 } } })
local revision = S.watchRevision
E.Options.Set(row, false)
assert(EverlootDB.shoppingAlerts == false and EverlootDB.shoppingWatches == nil and #S.Alerts() == 0 and not S.ScanAlert(S.Active().items[1]))
assert(S.watchRevision > revision, 'an open Sniper page redraws')
combat = false
S.frame.scripts.OnEvent(S.frame, 'PLAYER_REGEN_ENABLED')
assert(not scan({ [101] = { { 1, 1, 400 } } }) and EverlootDB.shoppingWatches == nil and lines() == 0)
local v = open()
assert(#visible(v) == 0 and v.empty.text:find('Shopping alerts are off', 1, true))
E.Options.Set(row, true)
assert(#S.Alerts() == 0 and scan({ [101] = { { 1, 1, 400 } } }) == 1 and #S.Alerts() == 1)
-- With the window off the line does not point to a page the player cannot open.
E.Options.Set(row, false); E.Options.Set(row, true)
EverlootDB.toggles.window = false
scan({ [101] = { { 1, 1, 400 } } })
local _, line = lines()
assert(line:find('needs the Everloot window, which is off', 1, true), line)
""")

# Pages, no maximum anywhere, and hovering a row.
lua = world()
lua.execute("""
listOf('A', { { 101, nil, 'Silverleaf' } })
local v = open()
assert(v.empty.text:find('No shopping target has a maximum price yet', 1, true), v.empty.text)
local seen = {}
for id = 201, 208 do S.Set(id, 1, 10, 'Item ' .. id); seen[id] = { { 1, 1, 5 } } end
scan(seen)
U.Views.shopping.refresh(U.frame)
assert(#visible(v) == 6 and v.pageText.text == 'Page 1 of 2' and v.next.shown ~= false)
v.next.scripts.OnClick(v.next); v.next.scripts.OnClick(v.next)
assert(#visible(v) == 2 and v.pageText.text == 'Page 2 of 2', 'no page past the last')
tooltip()
v.rows[1].scripts.OnEnter(v.rows[1])
local tip = text()
assert(tip:find('A: max 10c', 1, true) and tip:find('Alliance auction house', 1, true) and tip:find('may be gone', 1, true), tip)
""")

# The open details follow the row under the pointer, and never touch a tooltip something else has taken.
lua = world()
lua.execute("""
listOf('A', { { 101, 500, 'Silverleaf' } })
listOf('B', { { 101, 450, 'Silverleaf' }, { 102, 500, 'Peacebloom' } })
scan({ [101] = { { 1, 1, 400 } }, [102] = { { 1, 1, 300 } } })
local v = open()
tooltip()
redraw()
assert(text() == nil, 'nothing opens by itself')
local row = v.rows[1]
row.scripts.OnEnter(row)
assert(text():find('A: max', 1, true) and text():find('B: max', 1, true), text())
local db = S.DB().lists
local a, b = db[1], db[2]
table.remove(db, 1); redraw()
assert(not text():find('A: max', 1, true) and text():find('B: max', 1, true), 'a removed list leaves the details: ' .. text())
local _, times = text():gsub('B: max', '')
assert(times == 1, 'redrawn, not added to')
table.remove(b.items, 1); redraw()
assert(text():find('Peacebloom', 1, true) and not text():find('Silverleaf', 1, true), 'the row now shows another item')
-- Something else takes the tooltip while the pointer is still on the row.
local other = {}
GameTooltip:SetOwner(other); GameTooltip:AddLine('not ours'); GameTooltip:Show()
redraw()
assert(text() == 'not ours')
row.scripts.OnLeave(row)
assert(text() == 'not ours', 'leaving the row closes only our own')
row.scripts.OnEnter(row)
clock = clock + S.WATCH_AGE + 1; redraw()
assert(#visible(v) == 0 and text() == nil, 'an expired alert closes its details')
row.scripts.OnLeave(row)
scan({ [102] = { { 1, 1, 300 } } }); redraw()
assert(text() == nil, 'left rows do not open again')
row.scripts.OnEnter(row); assert(text())
row.scripts.OnLeave(row); assert(text() == nil)
""")

# A damaged saved price is no price: not on the page, not on the Sniper line, not in chat.
for bad in ("-1", "0", "1.5", "1/0", "-1/0", "0/0", "'400'", "true", "{}", "nil"):
    lua = world("""{ shopping = { active = 1, lists = { { name = 'A', items = { { itemId = 101, want = 1, max = 500, name = 'Silverleaf' },
      { itemId = 102, want = 1, max = 500, name = 'Peacebloom' } } } } },
      shoppingWatches = { ['Forever|Alliance'] = { at = 1793620000, matches = { [101] = { price = %s }, [102] = { price = 400 } } } } }""" % bad)
    lua.execute("""
local rows = S.Alerts()
assert(#rows == 1 and rows[1].itemId == 102, 'page')
local items = S.DB().lists[1].items
assert(S.ScanAlert(items[1]) == nil, 'sniper')
assert(S.ScanAlert(items[2]).price == 400)
S.AnnounceAlerts('Forever', 'Alliance')
local n, line = lines()
assert(n == 1 and line:find('saw 1 shopping target ', 1, true), line)
""")
lua = world("""{ shopping = { active = 1, lists = { { name = 'A', items = { { itemId = 101, want = 1, max = 500 } } } } },
  shoppingWatches = { ['Forever|Alliance'] = { at = 0/0, matches = { [101] = { price = 400 } } } } }""")
lua.execute("assert(#S.Alerts() == 0 and S.ScanAlert(S.DB().lists[1].items[1]) == nil, 'a scan time that is no time')")

# A saved file from the present version: its matches carry the cap they met and still read; damaged ones are ignored.
lua = world("""{ shopping = { active = 1, lists = { { name = 'A', items = { { itemId = 101, want = 1, max = 500, name = 'Silverleaf' },
  { itemId = 102, want = 1, max = 500, name = 'Peacebloom' } } } } },
  shoppingWatches = { ['Forever|Alliance'] = { at = 1793620000, matches = { [101] = { price = 400, cap = 500, at = 1793620000 }, [102] = 'x' } },
    ['Forever|Neutral'] = 7, ['Forever|Horde'] = { at = 'x', matches = {} }, [3] = {} } }""")
lua.execute("""
assert(realm == 'Forever', realm)
local rows = S.Alerts()
assert(#rows == 1 and rows[1].itemId == 101 and rows[1].price == 400 and rows[1].at == 1793620000)
open()
assert(scan({ [101] = { { 1, 1, 400 } }, [102] = { { 1, 1, 400 } } }) == 1, 'a match already saved is not new')
-- The present version reads price, cap and at from .matches; without a cap it shows nothing, and never errors.
local kept = EverlootDB.shoppingWatches['Forever|Alliance']
assert(kept.at == clock and kept.matches[101].price == 400 and kept.matches[101].cap == nil)
assert(EverlootDB.shoppingWatches['Forever|Neutral'] == nil, 'a damaged entry is dropped')
""")
lua = world("{ shoppingWatches = 5 }")
lua.execute("assert(#S.Alerts() == 0); listOf('A', { { 101, 500 } }); assert(scan({ [101] = { { 1, 1, 400 } } }) == 1)")

# Nothing here searches, buys or uploads.
view = (root / "modules" / "view_shopping.lua").read_text(encoding="utf-8")
for banned in ("C_AuctionHouse", "S.Search", "Shopping.Search", "EverlootDB", "RegisterEvent", "E:Store"):
    assert banned not in view, banned

print("Lua 5.1 shopping alerts: every list, one line per scan, readable away from the house, an hour, and a switch: OK")
