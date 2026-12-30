"""Run with: uv run --with lupa python addon/tests/ui_window_contract.py

The Everloot window (modules/window.lua): built the first time it opens, from the minimap button or
/everloot window, and drawn only from what the client and the saved file hold. A value it cannot read is a
dash, never a number. It registers no events, so recording never runs through it: an error inside it closes
the window and leaves capture as it was, and the off switch keeps it from being built at all. Its crest sits
centred on the top edge with EVERLOOT in gold beneath it, and the settings page borrows its look at load without building it. The item
tooltip keeps its lines under one "Everloot" header, and the crest texture ships in the addon zip.
"""
import shutil
import zlib
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile
from window_world import AFTER, BEFORE, WORLD, fresh  # noqa: F401

root = Path(__file__).parents[1]
repo = root.parent

# --- The file itself: no events, no hooks on the recording frame, the game's own fonts and the edges ---
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\window.lua" in toc, "the window is in the TOC"
assert toc.index("modules\\window.lua") < toc.index("modules\\minimap.lua"), "the window loads before the minimap button"
source = (root / "modules" / "window.lua").read_text(encoding="utf-8")
code = "\n".join(line.split("--")[0] for line in source.splitlines())
# The window and every view file read and display only.
for path in [root / "modules" / "window.lua", *sorted((root / "modules").glob("view_*.lua"))]:
    text = path.read_text(encoding="utf-8")
    lines = "\n".join(line.split("--")[0] for line in text.splitlines())
    for word in ["RegisterEvent", "HookScript", "hooksecurefunc", "E:Store", "EverlootDB.records[", "SendAddonMessage"]:
        assert word not in lines, f"{path.name} reads and displays only: {word} found"
    assert "Coming soon" not in text, f"no stubs in {path.name}"
assert "Fonts\\\\FRIZQT__.TTF" in code and "Fonts\\\\ARIALN.TTF" in code, "Friz Quadrata headings, Arial Narrow numbers"
assert "UI-Tooltip-Border" in code and "SetBackdropBorderColor" in code, "the stock tooltip edge, tinted, for the borrowed look"
assert "UI-DialogBox-Gold-Border" in code, "the open window's gold dialog edge"
assert "Coming soon" not in source, "no stubs in the window"
prices = (root / "modules" / "prices.lua").read_text(encoding="utf-8")
for word in ["CreateTexture", "CreateFontString", "SetFont"]:
    assert word not in prices, f"the tooltip uses AddLine and |T..|t only: {word} found in prices.lua"

# --- The crest: a power-of-two, 32-bit uncompressed TGA where the code looks for it ---
crest = (root / "media" / "crest.tga").read_bytes()
id_len, cmap, kind, _, _, _, _, _, width, height, depth, desc = struct.unpack("<BBBHHBHHHHBB", crest[:18])
assert kind == 2 and depth == 32 and desc & 0x0F == 8, "uncompressed true colour with 8 alpha bits"
assert width == height and width in (64, 128) and len(crest) == 18 + id_len + width * height * 4, (width, height, len(crest))
assert 'Interface\\\\AddOns\\\\Everloot\\\\media\\\\crest' in code and 'Interface\\\\AddOns\\\\Everloot\\\\media\\\\crest:14:14' in prices

# --- It builds under the stub frame API and shows only real values ---
# The key core.lua's E.CharacterKey gives this install and player GUID.
ME = "%08x" % zlib.adler32(b"abcd-1234:Player-1-0001")
API = ("UnitGUID = function() return 'Player-1-0001' end\n"
       "cursor = { 500, 300 }\n"
       "GetCursorPosition = function() return cursor[1], cursor[2] end\n"
       "date = os.date\n"
       "RAID_CLASS_COLORS.MAGE = { r = 0.25, g = 0.78, b = 0.92 }\n"
       "RAID_CLASS_COLORS.ROGUE = { r = 1, g = 0.96, b = 0.41 }\n"
       # This character's progress, read from the game (completion.lua's live reads): achievements 1 and 2 earned, 3 not,
       # Orgrimmar exalted and Darkspear Trolls friendly.
       "GetAchievementInfo = function(id) if id >= 1 and id <= 4 then return id, 'Name', 10, id <= 2, 1, 1, 26 end end\n"
       "factions = { { factionID = 76, reaction = 8 }, { factionID = 530, reaction = 5 } }\n"
       "C_Reputation = { GetNumFactions = function() return #factions end, GetFactionDataByIndex = function(i) return factions[i] end }\n")
SAVED = f"""{{ installId = 'abcd-1234', toggles = {{}}, records = {{
    recipe_observed = {{ {{ profession = 'Cooking' }}, {{ profession = 'Cooking' }} }},
    lockout_owned = {{ {{ characterKey = 'bbbb0002', instance = 'Karazhan', resetAt = '2030-01-01T00:00:00Z' }}, {{ characterKey = 'bbbb0002', instance = 'Gruul', resetAt = '2030-01-02T00:00:00Z' }}, {{ characterKey = 'bbbb0002', instance = 'Magtheridon', resetAt = '1970-01-02T00:00:00Z' }}, {{ characterKey = 'zzzz', instance = 'Other' }},
      {{ characterKey = '{ME}', instance = 'Molten Core', bossesKilledCount = 3, bossesTotal = 10, resetAt = '2030-01-01T00:00:00Z' }},
      {{ characterKey = '{ME}', instance = 'Onyxia', bossesKilledCount = 1, bossesTotal = 1, resetAt = '2030-01-01T00:00:00Z' }},
      {{ characterKey = '{ME}', instance = 'Zul Gurub', bossesKilledCount = 0, bossesTotal = 10, resetAt = '1970-01-02T00:00:00Z' }} }},
    achievement_catalog = {{ {{ achievementId = 1, name = 'Level 10' }}, {{ achievementId = 2, name = 'Explore Durotar' }}, {{ achievementId = 3, name = 'Journeyman Fisherman' }}, {{ achievementId = 4, name = 'Zul Farrak' }} }},
    achievement_owned = {{ {{ characterKey = 'zzzz9999', achievementId = 4, completed = true }} }},
    reputation_catalog = {{ {{ factionId = 76, name = 'Orgrimmar' }}, {{ factionId = 530, name = 'Darkspear Trolls' }}, {{ factionId = 2600, name = 'A Major Faction', major = true }} }},
    reputation_owned = {{ {{ characterKey = 'zzzz9999', factionId = 530, reaction = 8 }} }},
    title_catalog = {{ {{ titleId = 1, name = 'Private' }}, {{ titleId = 2, name = 'Corporal' }}, {{ titleId = 3, name = 'Scout' }} }},
    title_owned = {{ {{ characterKey = '{ME}', titleIds = {{ 2 }} }}, {{ characterKey = 'zzzz9999', titleIds = {{ 1, 3 }} }} }} }},
  ledger = {{ events = {{
    {{ at = 1000000 - 3600, key = '{ME}', category = 'quest', copper = 12345 }},
    {{ at = 1000000 - 7200, key = '{ME}', category = 'flight', copper = 77 }},
    {{ at = 1000000 - 8 * 86400, key = '{ME}', category = 'vendor', copper = 5000000 }},
    {{ at = 1000000 - 3600, key = 'aaaa0001', category = 'quest', copper = 999 }},
  }} }},
  roster = {{
    ['{ME}'] = {{ name = 'Samplechar', realm = 'Forever', class = 'SHAMAN', level = 24, copper = 1312745, lastSeen = 1794052800,
      professions = {{ {{ name = 'Mining', rank = 112, maxRank = 150 }}, {{ name = 'Cooking', rank = 1, maxRank = 75 }} }} }},
    aaaa0001 = {{ name = 'Alt', realm = 'Forever', class = 'ROGUE', level = 12, copper = 500 }},
    bbbb0002 = {{ name = 'Mage', realm = 'Nightfall', class = 'MAGE', level = 30 }},
  }} }}"""
lua = fresh(SAVED, API, extra=("modules/completion.lua",))
lua.execute("""
local U = Everloot.Window
assert(U.frame == nil and EverlootWindow == nil, 'nothing is built at load')
assert(Everloot:Status():find('window: ready'), 'the module reports in /everloot status')
local page = Everloot.Options.page
assert(rawget(page, 'crest') == nil and page.title.text == 'Everloot', 'settings use a native heading independently of the main window')

-- Gold the gold module records: a vendor sale, a quest reward and a flight.
fire('PLAYER_ENTERING_WORLD')
fire('MERCHANT_SHOW'); money = money + 41000; fire('PLAYER_MONEY'); fire('MERCHANT_CLOSED')
fire('QUEST_TURNED_IN', 1, 0, 67500); money = money + 67500; fire('PLAYER_MONEY')
fire('TAXIMAP_OPENED'); money = money - 55; fire('PLAYER_MONEY'); fire('TAXIMAP_CLOSED')
assert(Everloot:Count('money_event') == 3, 'three money events recorded')

table.insert(Everloot.Window.NAV, { key = 'ghost', label = 'Ghost', icon = 'INV_Misc_QuestionMark' })
assert(U.Open() == true, 'the window opens')
local f = EverlootWindow
assert(f == U.frame and f.shown and f.template == 'BackdropTemplate', 'one named window, shown')
-- The open window wears the game's gold dialog edge, untinted, with Blizzard's own size and insets for it.
local b = f.backdrop
assert(b.edgeFile == 'Interface\\\\DialogFrame\\\\UI-DialogBox-Gold-Border' and b.edgeSize == 32, 'the gold dialog edge')
assert(b.insets.left == 11 and b.insets.right == 12 and b.insets.top == 12 and b.insets.bottom == 11, "Blizzard's gold dialog insets")
assert(f.border[1] == 1 and f.border[2] == 1 and f.border[3] == 1, 'untinted, so the edge stays gold')
assert(f.grip.point[1] == 'BOTTOMRIGHT' and f.grip.point[2] <= -12 and f.grip.point[3] >= 12, 'the grip sits inside the gold edge')
-- The grip has its own strip under the views, so it never covers a view's bottom-right button or panel corner.
assert(48 + f.home.height <= f.height - f.grip.point[3] - f.grip.height, 'the grip sits below the views')
assert(f.home.width == 604 and f.home.height == 390, 'every view keeps its 604 x 390 frame')
-- Opaque: the game world does not show through the window.
assert(U.COLORS.canvas[4] == 1, 'the canvas is opaque')
assert(f.crest.path == 'Interface\\\\AddOns\\\\Everloot\\\\media\\\\crest', 'the crest')
-- The title crown: the crest centred on the top edge, half above it, and the name centred beneath it, all above the
-- views and the sidebar, which start 48 below the top.
assert(f.crest.point[1] == 'TOP' and f.crest.point[2] == 0 and f.crest.point[3] == 20 and f.crest.width == 44, 'the crest on the top edge')
assert(f.title.point[1] == 'TOP' and f.title.point[2] == f.crest and f.title.point[3] == 'BOTTOM', 'the name beneath the crest')
assert(f.crest.point[3] - f.crest.width + f.title.point[5] - 18 > -48, 'the crown ends above the views')
assert(f.subtitle.point[1] == 'TOPLEFT' and f.subtitle.point[2] == 20, 'the page name in the top-left corner')

-- The window follows the game state, including a change made outside Everloot.
local active, advanced, changes, refuses = false, false, 0, false
local oldCVar = C_CVar
C_CVar = { GetCVarBool = function(key) assert(key == 'advancedCombatLogging'); return advanced end }
LoggingCombat = function(desired)
  if desired ~= nil then changes = changes + 1; if not refuses then active = desired end end
  return active
end
local log = f.combatLogButton
assert(type(log) == 'table', 'the Everloot window has a combat log icon')
f.scripts.OnUpdate(f, 1)
assert(log.state == 'off' and changes == 0, 'opening and refreshing never starts a log')
log.scripts.OnClick(log)
assert(changes == 0 and said('Enable Advanced Combat Logging in Options > Network, then click the combat log icon again'), 'explain why the game would write an unsupported log')
advanced = true
log.scripts.OnClick(log)
assert(active and log.state == 'on' and changes == 1)
refuses = true
log.scripts.OnClick(log)
assert(active and log.state == 'on' and said('did not stop'), 'a rejected toggle stays visibly on')
refuses = false
log.scripts.OnClick(log)
assert(not active and log.state == 'off' and changes == 3)
active = true
f.scripts.OnUpdate(f, 1)
assert(log.state == 'on' and changes == 3, 'the native slash command state appears without a write')
LoggingCombat = nil
C_CVar = oldCVar
f.scripts.OnUpdate(f, 1)
assert(log.state == 'off' and log.hints[1][1] == 'Combat log: status unknown' and changes == 3)

-- The corner grip, as on the game's chat windows: dragging right by a quarter of the window's width makes it a quarter
-- bigger with the top-left corner held; the size is kept, held to the limits and to the screen, and a right-click
-- puts it back. The next open uses the kept size.
local grip, scale = f.grip, 1
f.SetScale = function(_, s) scale = s end
f.GetScale = function() return scale end
f.GetLeft = function() return 100 end
f.GetTop = function() return 700 end
UIParent.GetEffectiveScale = function() return 1 end
assert(grip and grip.scripts.OnMouseDown and grip.width == 14, 'a grip in the corner')
grip.scripts.OnMouseDown(grip, 'LeftButton')
assert(grip.scripts.OnUpdate, 'a drag follows the cursor')
cursor[1] = 700
grip.scripts.OnUpdate(grip)
assert(scale == 1.25 and EverlootDB.windowScale == 1.25, 'a quarter wider is a quarter bigger: ' .. scale)
assert(f.point[1] == 'TOPLEFT' and f.point[2] == UIParent and f.point[4] == 100 / 1.25 and f.point[5] == 700 / 1.25,
  'the top-left corner stays where it was on screen')
cursor[1] = 9000
grip.scripts.OnUpdate(grip)
assert(scale == 1.5, 'no bigger than one and a half times: ' .. scale)
cursor[1], cursor[2] = 0, 9000
grip.scripts.OnUpdate(grip)
assert(scale == 0.75, 'no smaller than three quarters: ' .. scale)
grip.scripts.OnMouseUp(grip)
assert(grip.scripts.OnUpdate == nil, 'letting go stops the drag')
grip.scripts.OnMouseDown(grip, 'RightButton')
assert(scale == 1 and EverlootDB.windowScale == 1 and grip.scripts.OnUpdate == nil, 'a right-click is the normal size')
EverlootDB.windowScale = 1.4
U.Toggle(); assert(U.Open() == true and scale == 1.4, 'the kept size at the next open: ' .. scale)
UIParent.GetHeight = function() return 600 end
U.Toggle(); assert(U.Open() == true and scale == (600 - 32) / f.height, 'never larger than the screen holds: ' .. scale)
UIParent.GetHeight = function() return 1080 end
EverlootDB.windowScale = nil
U.Toggle(); assert(U.Open() == true and scale == 1, 'normal size until the grip is used')
-- Dragging records the selected position and clamps it back inside a smaller screen on the next open.
f.scripts.OnDragStop(f)
assert(EverlootDB.windowPosition.x == 100 and EverlootDB.windowPosition.y == 700)
UIParent.GetWidth = function() return 850 end
UIParent.GetHeight = function() return 540 end
U.Toggle(); assert(U.Open())
assert(f.point[4] == 50 and f.point[5] == 520, 'the saved top-left corner is restored in screen bounds')
UIParent.GetWidth = function() return 1920 end
UIParent.GetHeight = function() return 1080 end
EverlootDB.windowPosition = nil
assert(f.title.text == 'EVERLOOT' and f.title.color[1] > 0.9 and f.title.color[2] > 0.7 and f.title.color[3] < 0.4,
  'EVERLOOT in gold, as the frame')
assert(f.subtitle.text == 'Home' and f.home.shown ~= false and f.nav.home.on.shown, 'Home is open, its nav item lit')
assert(f.name.text == 'Samplechar' and f.realm.text == 'Forever', f.name.text)
assert(f.class.text:find('^Level 24 Orc |cff0070dd') and f.class.text:find('Shaman'), f.class.text)
assert(f.onHand.text:find('^48|TInterface\\\\MoneyFrame\\\\UI%-GoldIcon') and f.onHand.text:find('96|T.-Silver') and f.onHand.text:find('85|T.-Copper'), f.onHand.text)
assert(f.peak.text:find('^48|T'), 'the peak the gold module saved: ' .. f.peak.text)
assert(f.peak.width + 306 + 24 + 6 <= 444 - 8, 'peak gold ends inside the card')
f.peak.GetUnboundedStringWidth = function(self) return self.text:find('Copper') and 120 or 70 end
U.Refresh()
assert(f.peak.text:find('Silver') and not f.peak.text:find('Copper'), 'a wide peak value compacts to its two largest denominations')
f.peak.GetUnboundedStringWidth = function() return nil end
U.Refresh()
local U0 = Everloot.Window
-- The seeded events (12345 in, 77 out) plus the vendor sale, quest reward and flight the gold module just recorded live.
assert(f.week.text == 'This week: +' .. U0.Money(12345 + 41000 + 67500) .. ' / -' .. U0.Money(77 + 55), 'this character, last 7 days only: ' .. f.week.text)
assert(rawget(f, 'ledger') == nil, 'the Recorded line is the week line now')
-- The account line sums every roster key (Alt's 999 quest reward joins); the character line above does not.
assert(f.weekAccount.text == 'Account this week: +' .. U0.Money(12345 + 41000 + 67500 + 999) .. ' / -' .. U0.Money(77 + 55), 'every character, last 7 days: ' .. f.weekAccount.text)
assert(f.weekAccount.shown, 'the account line shows when it differs from this character')

-- The Missing strip with the tracker off: the recipes line alone (Mining and Fishing have no recipe recorded), then
-- the note and the Turn on button Collection has.
local m = f.missing
assert(m.title.text == 'Missing' and #m.lines == 5, 'five counts')
assert(m.lines[4].shown and m.lines[4].label.text == 'Recipes to read: 2', m.lines[4].label.text)
assert(not m.lines[1].shown and not m.lines[2].shown and not m.lines[3].shown and not m.lines[5].shown, 'tracker counts wait for the tracker')
assert(m.off.shown and m.off.text:find('tracker is off') and m.turnOn.shown and m.turnOn.text == 'Turn on', m.off.text)
assert(m.lines[4].point[2] == m.title and m.lines[4].point[5] == -2 and m.off.point[2] == m.title and m.off.point[5] == -20,
  'the shown line packs to the top, the note under it')
-- Missing hangs under the realm line, so a class or realm that wraps to two lines pushes it down instead of overlapping.
assert(m.title.point[1] == 'TOPLEFT' and m.title.point[2] == f.realm and m.title.point[3] == 'BOTTOMLEFT', 'under the realm')
assert(f.perHour.text == '-' and f.session.text:find('not running') and f.gphButton.text == 'Start', 'no session, no number')

local rows = f.profRows
assert(rows[1].name.text == 'Mining' and rows[1].rank.text == '112 / 150' and rows[1].bar.hi == 150 and rows[1].bar.value == 112)
assert(rows[2].name.text == 'Fishing' and rows[3].name.text == 'Cooking', rows[3].name.text)
assert(rows[4].name.shown == false and rows[4].bar.shown == false, 'unused rows are hidden')

-- Home across alts: realm lines and characters sorted realm then name, class colours, totals, lockouts, last seen.
assert(rawget(f, 'added') == nil and Everloot.Window.ADDED == nil, 'the row counts left the window for Settings')
local r = f.roster
local function shownRows() local n = 0; for _, row in ipairs(r.rows) do if row.shown then n = n + 1 end end; return n end
assert(#r.rows == 10 and shownRows() == 5, 'two realm lines and three characters')
assert(r.rows[1].name.text:find('^Forever') and r.rows[2].name.text == 'Alt' and r.rows[3].name.text == 'Samplechar'
  and r.rows[4].name.text:find('^Nightfall') and r.rows[5].name.text == 'Mage', 'realm, then name')
assert(r.rows[2].name.color[1] == 1 and r.rows[2].name.color[3] == 0.41, 'Alt is rogue yellow')
assert(r.rows[5].name.color[1] == 0.25 and r.rows[5].name.color[3] == 0.92, 'Mage is mage blue')
assert(r.rows[3].name.color[1] < 0.7 and r.rows[3].name.color[2] > 0.9 and r.rows[3].name.color[3] < 0.3, 'this character is marked in the accent colour')
local mine = EverlootDB.roster[Everloot.CharacterKey()].copper
assert(mine == money, 'this character reads gold from the client when the window opens')
assert(r.realmTotals.Forever.text == 'Forever · ' .. Everloot.Window.Money(mine + 500) and r.realmTotals.Forever.copper == mine + 500, r.realmTotals.Forever.text)
assert(r.realmTotals.Nightfall.text == 'Nightfall' and r.realmTotals.Nightfall.copper == nil, 'a realm with no gold read shows just its name')
assert(r.accountTotal.text == 'Account: ' .. Everloot.Window.Money(mine + 500), r.accountTotal.text)
-- The whole amount, every coin, as on the Gold tab's totals; a character with no gold is a dash, not "0c".
assert(r.rows[3].level.text == '24' and r.rows[3].gold.text == Everloot.Window.Money(mine) and r.rows[2].gold.text == Everloot.Window.Money(500), r.rows[2].gold.text)
EverlootDB.roster.aaaa0001.copper = 0
Everloot.Window.Refresh()
assert(r.rows[2].gold.text == '-', 'no gold, a dash: ' .. r.rows[2].gold.text)
-- 100,000 gold and up leaves the copper off, so the amount fits the column (6 px a character, a coin icon 12 px).
local function cellWidth(s) return 6 * #(s:gsub('|T.-|t', 'xx')) end
local goldWidth
for _, c in ipairs(Everloot.Window.ROSTER_COLUMNS) do if c[1] == 'gold' then goldWidth = c[3] end end
EverlootDB.roster.aaaa0001.copper = 1234567890
Everloot.Window.Refresh()
local big = r.rows[2].gold.text
assert(cellWidth(big) <= goldWidth, 'fits: ' .. big .. ' in ' .. goldWidth)
assert(big:find('^123456|T[^|]-UI%-GoldIcon') and big:find(' 78|T[^|]-UI%-SilverIcon') and not big:find('Copper'), big)
EverlootDB.roster.aaaa0001.copper = 999999999
Everloot.Window.Refresh()
assert(r.rows[2].gold.text == Everloot.Window.Money(999999999) and cellWidth(r.rows[2].gold.text) <= goldWidth, 'under 100,000 gold, every coin')
EverlootDB.roster.aaaa0001.copper = 500
Everloot.Window.Refresh()
assert(r.rows[3].profs.text == 'Mining 112, Fishing 20, Cooking 1' and r.rows[2].profs.text == '-', r.rows[3].profs.text)
-- Columns: Gold is wide enough for gold, silver and copper, and a gap keeps its heading apart from Professions.
local col = {}
for _, c in ipairs(Everloot.Window.ROSTER_COLUMNS) do col[c[1]] = c end
assert(col.gold[3] >= 100, 'the gold column fits "20g 82s 65c"')
assert(col.profs[2] - (col.gold[2] + col.gold[3]) >= 10, 'Gold and Professions headings stand apart')
assert(col.seen[2] + col.seen[3] <= 436 and col.lockouts[2] + col.lockouts[3] <= col.seen[2], 'every column inside the row')
-- No character on the list has a raid lockout (the tracker is off): no Raids column, and Professions takes its room.
assert(r.heads.lockouts.shown == false and r.rows[3].lockouts.shown == false, 'no lockouts, no Raids column')
assert(r.rows[3].profs.width == col.seen[2] - col.profs[2] - 4, 'Professions takes the Raids room: ' .. r.rows[3].profs.width)
-- Seen: today, days ago for a week, then a short date.
assert(r.rows[3].seen.text == 'today' and r.rows[2].seen.text == '-', r.rows[3].seen.text)
EverlootDB.roster.aaaa0001.lastSeen = now - 86400
Everloot.Window.Refresh()
assert(r.rows[2].seen.text == '1d ago', r.rows[2].seen.text)
EverlootDB.roster.aaaa0001.lastSeen = now - 6 * 86400
Everloot.Window.Refresh()
assert(r.rows[2].seen.text == '6d ago', r.rows[2].seen.text)
EverlootDB.roster.aaaa0001.lastSeen = now - 8 * 86400
Everloot.Window.Refresh()
assert(r.rows[2].seen.text == os.date('%m-%d', now - 8 * 86400), r.rows[2].seen.text)
EverlootDB.roster.aaaa0001.lastSeen = nil
-- A single known realm needs no group header. Unassigned characters keep an explicit label after the known rows.
local mage = EverlootDB.roster.bbbb0002
EverlootDB.roster.bbbb0002 = nil
Everloot.Window.Refresh()
assert(r.rows[1].name.text == 'Alt' and r.accountTotal.text == 'Account: ' .. Everloot.Window.Money(mine + 500), r.rows[1].name.text)
EverlootDB.roster.unknown = { name = 'Unknown', surname = 'Dawn', level = 6 }
Everloot.Window.Refresh()
assert(r.rows[3].name.text == 'Realm not recorded' and r.rows[4].name.text == 'Unknown Dawn')
assert(not rawget(r.rows[3], 'characterKey') and r.rows[4].characterKey == 'unknown')
r.rows[4].scripts.OnClick(r.rows[4])
assert(U.view == 'characters' and f.characters.detail.name.text == 'Unknown Dawn')
-- A row saved before the class name was stored shows its token as a name, never upper-case; no class, no separator.
for _, line in ipairs(f.characters.rows) do
  if line.shown and line.name.text == 'Alt' then assert(line.meta.text == 'Lv 12  ·  Rogue', 'class token title-cased: ' .. line.meta.text) end
  if line.shown and line.name.text == 'Unknown Dawn' then assert(line.meta.text == 'Lv 6', 'no class, no separator: ' .. line.meta.text) end
end
U.OpenCharacter('aaaa0001')
local identity = f.characters.detail.identity.text
assert(identity:find('Rogue', 1, true) and not identity:find('ROGUE', 1, true), 'the detail line uses the same name: ' .. identity)
-- Five professions: the two trade professions as cards with a skill bar, the three secondaries as chips under
-- them, nothing overlapping and nothing below the page; fewer draw fewer, none says so.
EverlootDB.roster.aaaa0001.professions = { { name = 'Alchemy', rank = 286, maxRank = 300 }, { name = 'Tailoring', rank = 232, maxRank = 300 },
  { name = 'First Aid', rank = 300, maxRank = 300 }, { name = 'Fishing', rank = 183, maxRank = 225 }, { name = 'Cooking', rank = 300, maxRank = 300 } }
U.OpenCharacter('aaaa0001')
local o = f.characters.detail.overview
assert(o.primary[1].shown and o.primary[1].name.text == 'Alchemy' and o.primary[1].rank.text == '286 / 300', 'first trade profession card')
assert(o.primary[1].bar.value == 286 and o.primary[1].bar.hi == 300, 'the card carries a skill bar')
assert(o.primary[2].shown and o.primary[2].name.text == 'Tailoring', 'second trade profession card')
assert(o.primary[2].point[2] >= o.primary[1].point[2] + o.primary[1].width, 'the cards sit side by side')
assert(o.secondary[1].shown and o.secondary[1].rank.text == '300' and o.secondary[1].tooltip == 'First Aid  300 / 300', 'secondaries are chips: ' .. tostring(o.secondary[1].tooltip))
assert(o.secondary[2].rank.text == '183' and o.secondary[3].shown and o.secondary[3].tooltip:find('Cooking', 1, true), 'all three secondaries')
for _, chip in ipairs(o.secondary) do
  assert(chip.point[3] <= o.primary[1].point[3] - o.primary[1].height, 'chips sit under the cards')
  assert(chip.point[3] - chip.height >= -202, 'chips stay inside the page')
end
assert(o.secondary[2].point[2] >= o.secondary[1].point[2] + o.secondary[1].width, 'chips do not overlap')
assert(not o.noProfessions.shown)
EverlootDB.roster.aaaa0001.professions = { { name = 'Mining', rank = 75, maxRank = 150, primary = true }, { name = 'Cooking', rank = 30, maxRank = 75, primary = false } }
U.OpenCharacter('aaaa0001')
assert(o.primary[1].shown and o.primary[1].name.text == 'Mining' and not o.primary[2].shown, 'one trade profession, one card')
assert(o.secondary[1].shown and not o.secondary[2].shown and not o.secondary[3].shown, 'one secondary, one chip')
EverlootDB.roster.aaaa0001.professions = {}
U.OpenCharacter('aaaa0001')
assert(o.noProfessions.shown and not o.primary[1].shown and not o.secondary[1].shown, 'none recorded says so')
EverlootDB.roster.aaaa0001.professions = nil
assert(U.Open('home'))
EverlootDB.roster.unknown = nil
EverlootDB.roster.bbbb0002 = mage
Everloot.Window.Refresh()
assert(r.rows[1].name.text == r.realmTotals.Forever.text, 'two realms: each line carries its total')
EverlootDB.toggles.completion = true
Everloot.Window.Refresh()
-- Magtheridon's and Zul Gurub's reset times have passed: live lockouts only, as the Collection view counts them.
assert(r.rows[5].lockouts.text == '2 raids' and r.rows[3].lockouts.text == '2 raids' and r.rows[2].lockouts.text == '-', r.rows[5].lockouts.text)
assert(r.heads.lockouts.shown and r.rows[3].lockouts.shown and r.rows[3].profs.width == col.profs[3], 'a lockout brings the Raids column back')
EverlootDB.records.lockout_owned[2].resetAt = '1970-01-03T00:00:00Z'
Everloot.Window.Refresh()
assert(r.rows[5].lockouts.text == '1 raid', 'one live, two past their reset: ' .. r.rows[5].lockouts.text)

-- The Missing strip with the tracker on: this character's counts as Collection reads them, achievements and factions
-- from the game and titles and lockouts from rows; the other character's rows never count, and an older addon's
-- achievement and reputation rows were deleted at load. Onyxia is cleared, Molten Core has bosses left, Zul Gurub reset.
local function line(i) return m.lines[i].label.text end
assert(line(1) == 'Achievements left: 2' and line(2) == 'Factions not exalted: 1' and line(3) == 'Titles not held: 2'
  and line(4) == 'Recipes to read: 2' and line(5) == 'Raids not cleared: 1', line(1) .. ' / ' .. line(2) .. ' / ' .. line(3) .. ' / ' .. line(5))
for i = 1, 5 do assert(m.lines[i].shown and m.lines[i].point[2] == m.title and m.lines[i].point[5] == -2 - (i - 1) * 16, 'line ' .. i .. ' in order') end
assert(not m.off.shown and not m.turnOn.shown, 'the note and button leave with the tracker on')
assert(not m.none.shown, 'something is missing')
-- A count of 0 is left out, the rest pack up; with every count at 0 the strip says so.
local missingData = Everloot.Window.MissingData
Everloot.Window.MissingData = function() return { achievements = 0, factions = 3, titles = 0, recipes = 0, raids = 0 } end
Everloot.Window.Refresh()
assert(m.lines[2].shown and m.lines[2].point[5] == -2 and line(2) == 'Factions not exalted: 3', 'the one count left moves to the top')
assert(not m.lines[1].shown and not m.lines[3].shown and not m.lines[4].shown and not m.lines[5].shown and not m.none.shown, 'zeros are hidden')
Everloot.Window.MissingData = function() return { achievements = 0, factions = 0, titles = 0, recipes = 0, raids = 0 } end
Everloot.Window.Refresh()
assert(m.none.shown and m.none.text == 'Nothing missing', 'all done')
for i = 1, 5 do assert(not m.lines[i].shown) end
Everloot.Window.MissingData = missingData
Everloot.Window.Refresh()
assert(not m.none.shown and m.lines[1].shown)
-- A line opens the tab that lists it: the Collection view for the tracker counts, Professions for the recipes.
m.lines[2].scripts.OnClick(m.lines[2])
assert(f.home.shown == false and f.views.collection and f.views.collection.shown and f.subtitle.text == 'Collection', 'a factions line opens Collection')
f.nav.home.scripts.OnClick(f.nav.home)
m.lines[4].scripts.OnClick(m.lines[4])
assert(f.home.shown == false and f.views.professions and f.views.professions.shown and f.subtitle.text == 'Professions', 'the recipes line opens Professions')
f.nav.home.scripts.OnClick(f.nav.home)
assert(f.home.shown and m.lines[1].shown and not f.views.collection.shown and not f.views.professions.shown)
EverlootDB.toggles.completion = false
Everloot.Window.Refresh()
assert(not m.lines[1].shown and m.lines[4].shown and m.off.shown, 'off again: the recipes line stays, the rest wait')
-- Off, with every recipe read: no line, no "Nothing missing" (the tracker counts are unknown), the note under the title.
Everloot.Window.MissingData = function() return { recipes = 0 } end
Everloot.Window.Refresh()
assert(not m.lines[4].shown and not m.none.shown and m.off.shown and m.off.point[5] == -4, 'off and nothing to read: the note alone')
Everloot.Window.MissingData = missingData
Everloot.Window.Refresh()

-- Paging: more than 10 lines show Down only; Down moves a page and clamps at the end; Up goes back.
assert(r.up.shown == false and r.down.shown == false, 'a short list pages nowhere')
for i = 1, 12 do EverlootDB.roster['zz' .. string.format('%02d', i)] = { name = 'Zed' .. string.format('%02d', i), realm = 'Zeta', class = 'MAGE', level = 5 } end
Everloot.Window.Refresh()
assert(shownRows() == 10 and r.rows[1].name.text:find('^Forever') and r.down.shown and not r.up.shown, 'first page, Down only')
r.down.scripts.OnClick(r.down)
assert(r.offset == 10 and r.rows[1].name.text == 'Zed05' and shownRows() == 8, 'second page starts at the 11th line: ' .. r.rows[1].name.text)
assert(r.up.shown and not r.down.shown, 'at the end, Up only')
r.down.scripts.OnClick(r.down)
assert(r.offset == 10, 'the offset is clamped at the end')
r.up.scripts.OnClick(r.up)
assert(r.offset == 0 and r.rows[1].name.text:find('^Forever') and r.down.shown and not r.up.shown, 'Up returns to the first page')

-- Gold per hour from the gph session, and Pause runs the gph command.
EverlootDB.gph.current = { v = 1, elapsed = 0, runningSince = now - 600, counts = {}, distinct = 0,
  money = { loot = 5000, quest = 0, vendor = 0 }, zones = {} }
f.scripts.OnUpdate(f, 1)
assert(f.perHour.text:find('^3|T.-Gold') and f.session.text:find('Running') and f.session.text:find('10 min') and f.gphButton.text == 'Pause', f.perHour.text)
f.gphButton.scripts.OnClick(f.gphButton)
assert(EverlootDB.gph.current.runningSince == nil and f.gphButton.text == 'Resume' and f.session.text:find('^Paused'), 'Pause pauses the session')

-- Sidebar: Home, Gold, Collection, Professions, Settings. A view registers by key; one that did not load says so.
assert(f.nav.ask == nil and f.nav.plan == nil and f.nav.auctions == nil, 'Ask, Build plan and Auctions left the sidebar')
assert(f.nav.gold and f.nav.collection and f.nav.professions and f.nav.settings, 'Home, Gold, Collection, Professions, Settings')
assert(f.nav.disenchanting == nil and Everloot.Window.Views.disenchanting == nil, 'Disenchanting moved into the item tooltip')
-- The strip's click built the real Collection view above; a stub in its place checks that a view is built once, on
-- its first open, and refreshed on each.
f.views.collection = nil
Everloot.Window.Views.collection = { build = function(f, parent) parent.built = true end, refresh = function(f) local v = f.views.collection; v.refreshed = (rawget(v, 'refreshed') or 0) + 1 end }
f.nav.collection.scripts.OnClick(f.nav.collection)
assert(f.home.shown == false and f.views.collection.shown and rawget(f.views.collection, 'built') and f.views.collection.refreshed == 1 and f.subtitle.text == 'Collection')
assert(f.nav.collection.on.shown and not f.nav.home.on.shown, 'fel green marks only the open item')
f.nav.ghost.scripts.OnClick(f.nav.ghost)
assert(f.views.collection.shown == false and f.note.shown and f.note.text:find('did not load'), 'an unregistered view says so')
assert(not f.note.text:find('oon'), 'no coming soon')
f.nav.settings.scripts.OnClick(f.nav.settings)
assert(f.views.settings and f.views.settings.shown and not f.home.shown, 'Settings stays in the Everloot window')
assert(f.subtitle.text == 'Settings' and f.nav.settings.on.shown, 'Settings is the selected view')
local embedded = f.views.settings.page
assert(embedded and embedded.parentSet == f.views.settings, 'the settings page belongs to this view')
assert(rawget(embedded, 'crest') and embedded.title.color[2] > 0.9,
  'embedded Settings keeps the main window crest and green heading')
assert(embedded.scroll.textures and embedded.boxes[1].label.font,
  'embedded Settings keeps the branded surface and fonts')
assert(#embedded.boxes == #Everloot.Options.ROWS, 'every settings row is available inside the window')
assert(type(rawget(embedded, 'search')) == 'table' and type(rawget(embedded, 'categories')) == 'table', 'Settings has search and category navigation')
embedded.categories.tooltips.scripts.OnClick(embedded.categories.tooltips)
for _, box in ipairs(embedded.boxes) do assert(box.shown == (box.row.group == 'tooltips'), 'the selected category shows only its settings') end
embedded.search:SetText('Player pages')
embedded.search.scripts.OnTextChanged(embedded.search)
for _, box in ipairs(embedded.boxes) do
  if box.row.key == 'players' then assert(box.shown, 'search finds a setting in another category') end
  if box.row.key == 'tooltip' then assert(not box.shown, 'search hides unrelated settings') end
end
local seen = {}
for _, box in ipairs(embedded.boxes) do seen[box.row.key] = true end
for _, row in ipairs(Everloot.Options.ROWS) do assert(seen[row.key], row.key .. ' is reachable') end
assert(embedded.reload and rawget(embedded, 'ask') == nil, 'Reload stays, Ask stays out')
f.nav.home.scripts.OnClick(f.nav.home)
assert(f.home.shown and f.note.shown == false)

-- /everloot window toggles it; Escape closes it.
SlashCmdList.EVERLOOT('window')
assert(f.shown == false, 'the command closes an open window')
SlashCmdList.EVERLOOT('window')
assert(f.shown, 'and opens it again')
local escapes = false
for _, name in ipairs(UISpecialFrames) do if name == 'EverlootWindow' then escapes = true end end
assert(escapes, 'Escape closes it')

-- The addon compartment entry (the TOC's AddonCompartmentFunc) toggles the window like the minimap button.
assert(type(Everloot_OnAddonCompartmentClick) == 'function', 'the compartment click is a global function')
assert(f.shown, 'the window is open before the compartment click')
Everloot_OnAddonCompartmentClick('Everloot', 'LeftButton')
assert(f.shown == false, 'the compartment click closes an open window')
Everloot_OnAddonCompartmentClick('Everloot', 'LeftButton')
assert(f.shown, 'and opens it again')

-- No stray globals: only named frames (the window's, and the pages its buttons open) and the one compartment function are new.
local extra = {}
for k, v in pairs(_G) do
  if not globalsBefore[k] and k ~= 'Everloot_OnAddonCompartmentClick' and not (type(v) == 'table' and v.frameName == k and k:find('^Everloot')) then extra[#extra + 1] = tostring(k) end
end
assert(#extra == 0, 'stray globals: ' .. table.concat(extra, ', '))
""")

# --- Fonts follow the client: a CJK or Cyrillic client's own fonts, the Latin paths only as a fallback ---
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", """
STANDARD_TEXT_FONT = 'Fonts\\\\2002.TTF'
NumberFontNormal = { GetFont = function() return 'Fonts\\\\2002B.TTF', 12, '' end }
""")
lua.execute("""
assert(Everloot.Window.Open())
local f = EverlootWindow
assert(f.title.font == 'Fonts\\\\2002.TTF', 'without a quest title font the title uses the client font: ' .. tostring(f.title.font))
assert(f.realm.font == 'Fonts\\\\2002.TTF', 'the realm line too: ' .. tostring(f.realm.font))
assert(f.onHand.font == 'Fonts\\\\2002B.TTF', 'numbers use the client number font: ' .. tostring(f.onHand.font))
assert(Everloot.Window.NARROW == 'Fonts\\\\2002B.TTF')
""")
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", """
STANDARD_TEXT_FONT = 5
NumberFontNormal = { GetFont = function() error('no font') end }
""")
lua.execute("""
assert(Everloot.Window.Open())
assert(EverlootWindow.title.font == 'Fonts\\\\FRIZQT__.TTF' and Everloot.Window.NARROW == 'Fonts\\\\ARIALN.TTF', 'a bad value falls back to the Latin fonts')
""")
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", """
QuestTitleFont = { GetFont = function() return 'Fonts\\\\MORPHEUS.TTF', 18, '' end }
""")
lua.execute("""
assert(Everloot.Window.Open())
local f = EverlootWindow
assert(f.title.font == 'Fonts\\\\MORPHEUS.TTF', 'the name uses the game quest title face: ' .. tostring(f.title.font))
assert(f.realm.font == 'Fonts\\\\FRIZQT__.TTF', 'the other text keeps the text font')
""")

# --- A value the client cannot give, or will not let the addon read, is a dash ---
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", """
GetMoney = nil
GetProfessions = nil
SECRET_NAME = 'Hidden'
SECRET[SECRET_NAME] = true
UnitName = function() return SECRET_NAME end
""")
lua.execute("""
assert(Everloot.Window.Open())
local f = EverlootWindow
assert(f.name.text == '-' and f.onHand.text == '-' and f.peak.text == '-' and f.perHour.text == '-', 'dashes, not numbers')
assert(f.profRows[1].name.text == '-' and f.profRows[1].bar.shown == false, 'no profession book, no bars')
assert(f.week.text == 'This week: -', f.week.text)
assert(f.weekAccount.shown == false, 'the account line says nothing the character line does not: ' .. f.weekAccount.text)
assert(f.roster.accountTotal.text == 'Account: -' and not f.roster.rows[1].shown, 'no characters, no rows')
assert(f.missing.lines[4].label.text == 'Recipes to read: -', 'no profession book, no recipe count: ' .. f.missing.lines[4].label.text)
EverlootDB.toggles.completion = true
Everloot.Window.Refresh()
for i = 1, 5 do assert(f.missing.lines[i].label.text:find(': %-$'), 'no rows read yet, a dash: ' .. f.missing.lines[i].label.text) end
""")

# --- The strip's Turn on button runs /everloot completion on, as Collection's does, and says to /reload ---
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", API)
lua.execute("""
assert(Everloot.Window.Open())
local m = EverlootWindow.missing
assert(EverlootDB.toggles.completion == false and m.turnOn.shown)
m.turnOn.scripts.OnClick(m.turnOn)
assert(EverlootDB.toggles.completion == true, 'Turn on runs /everloot completion on')
assert(m.off.shown and m.off.text == 'Turned on. /reload to start reading.' and not m.turnOn.shown, m.off.text)
assert(m.lines[1].shown and m.lines[1].label.text == 'Achievements left: -', 'the tracker lines show, with nothing read yet')
assert(EverlootWindow.shown and not Everloot.Window.failed)
""")

# --- A forced error inside the window never stops an event from being recorded ---
for failure in [
    "failOn = 'StatusBar'",                                                    # while building
    "Everloot.Window.HomeData = function() error('forced refresh failure') end",  # while refreshing
]:
    lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }")
    lua.execute(failure)
    lua.execute("""
    fire('PLAYER_ENTERING_WORLD')
    local snapshots = Everloot:Count('gold_snapshot')
    assert(Everloot.Window.Open() == false, 'a broken window reports that it did not open')
    assert(Everloot.Window.failed and said('Recording is not affected'), 'the player is told once')
    assert(Everloot:Status():find('window: error, closed until /reload'), Everloot:Status())
    assert((EverlootWindow == nil or EverlootWindow.shown == false) and (Everloot.Window.frame == nil or Everloot.Window.frame.shown == false), 'nothing broken stays on screen')
    assert(Everloot.Window.Open() == false, 'it stays closed this session')
    -- Recording goes on: a merchant sale and looted copper are both stored.
    failOn = nil
    fire('MERCHANT_SHOW'); money = money + 500; fire('PLAYER_MONEY'); fire('MERCHANT_CLOSED')
    GetNumLootItems = function() return 1 end
    GetLootSlotType = function() return 2 end
    GetLootSlotInfo = function() return nil, nil, 1234 end
    fire('LOOT_OPENED')
    local events = EverlootDB.records.money_event
    assert(#events == 2 and events[1].category == 'vendor' and events[1].copper == 500 and events[2].category == 'loot', 'capture is untouched')
    assert(Everloot:Count('gold_snapshot') > snapshots, 'gold snapshots still written')
    """)

# An error in the once-a-second refresh closes the window, and capture still runs.
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }")
lua.execute("""
assert(Everloot.Window.Open())
Everloot.Window.RefreshLive = function() error('forced tick failure') end
EverlootWindow.scripts.OnUpdate(EverlootWindow, 1)
assert(EverlootWindow.shown == false and Everloot.Window.failed, 'the tick error closes the window')
fire('PLAYER_ENTERING_WORLD')
fire('MERCHANT_SHOW'); money = money + 700; fire('PLAYER_MONEY')
assert(EverlootDB.records.money_event[1].copper == 700, 'capture is untouched')
-- The minimap button falls back to the plan workspace or the options page instead.
Minimap = {}
local button = Everloot.Minimap.Button()
button.scripts.OnClick(button, 'LeftButton')
assert(Everloot.Options.page and Everloot.Options.page.shown, 'a failed window hands the click to the options page')
""")

# --- The off switch: nothing is built, and the minimap button opens what it opened before ---
lua = fresh("{ installId = 'abcd-1234', toggles = { window = false }, records = {} }")
lua.execute("""
assert(Everloot:Status():find('window: off by toggle'), Everloot:Status())
local before = #created
assert(Everloot.Window.Open() == false and said('the window is off'), 'off: it does not open')
assert(Everloot.Window.frame == nil and EverlootWindow == nil and #created == before, 'off: not one frame is created')
Minimap = {}
local button = Everloot.Minimap.Button()
button.scripts.OnClick(button, 'LeftButton')
assert(Everloot.Window.frame == nil and Everloot.Options.page.shown, 'the minimap button skips the window')
-- The switch is on the options page, first, and it sets the toggle.
local O = Everloot.Options
assert(O.ROWS[1].key == 'window' and not O.IsOn(O.ROWS[1]))
O.Set(O.ROWS[1], true)
assert(EverlootDB.toggles.window == true and O.IsOn(O.ROWS[1]))
O.Set(O.ROWS[1], false)
assert(EverlootDB.toggles.window == false)
""")

# Without the window's file (an older install) the minimap button opens the options page as before.
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }", window=False)
lua.execute("""
Minimap = {}
local button = Everloot.Minimap.Button()
button.scripts.OnClick(button, 'LeftButton')
assert(Everloot.Options.page.shown)
Everloot.Options.page.shown = false
Everloot_OnAddonCompartmentClick('Everloot', 'LeftButton')
assert(Everloot.Options.page.shown, 'the compartment click falls back the same way')
""")

# --- The tooltip: the same lines under one fel-green header with the crest inline ---
lua = fresh("{ installId = 'abcd-1234', toggles = {}, records = {} }")
lua.execute("assert(#tooltipFor(2589) == 0, 'no file, no header either')")
lua.execute((root / "tests" / "fixtures" / "EverlootPrices.lua").read_text(encoding="utf-8"))
lua.execute("""
Everloot:ResetPrices()
tooltipFor(2589); drain()
local lines = tooltipFor(2589)
local head = lines[1]
assert(head.text == '|TInterface\\\\AddOns\\\\Everloot\\\\media\\\\crest:14:14:0:0:128:128:36:92:36:92|t Everloot', head.text)
assert(head.r < 0.7 and head.g > 0.9 and head.b < 0.3, 'fel green')
assert(lines[2].text:find('^Everloot market 2s 5c'), 'the existing lines follow, unchanged: ' .. lines[2].text)
local headers = 0
for _, l in ipairs(lines) do if l.text:find('media\\\\crest') then headers = headers + 1 end end
assert(headers == 1, 'one header per tooltip')
""")

# --- The pictures ship: the packaging script puts every addon/media TGA in the zip, byte for byte ---
with tempfile.TemporaryDirectory() as tmp:
    copy = Path(tmp)
    shutil.copytree(root, copy / "addon", ignore=shutil.ignore_patterns("tests", "__pycache__"))
    (copy / "scripts").mkdir()
    shutil.copy(repo / "scripts" / "package-addon.py", copy / "scripts" / "package-addon.py")
    subprocess.run([sys.executable, "-I", str(copy / "scripts" / "package-addon.py")], check=True, capture_output=True)
    built = next((copy / "web" / "public" / "downloads").glob("Everloot-*.zip"))
    with ZipFile(built) as archive:
        names = archive.namelist()
        assert "Everloot/media/crest.tga" in names and "Everloot/modules/window.lua" in names, names
        assert archive.read("Everloot/media/crest.tga") == crest, "the texture is stored byte for byte"
        assert archive.read("Everloot/media/marks.tga") == (root / "media" / "marks.tga").read_bytes(), "so are the marks"
        assert [n for n in names if "/media/" in n and not n.endswith("/")] == ["Everloot/media/crest.tga", "Everloot/media/marks.tga"], names

print("Lua 5.1 window: built on first open from the file's own values, dashes for the rest; a UI error or the off switch never touches capture; one tooltip header; the crest ships")
