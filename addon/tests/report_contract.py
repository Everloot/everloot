"""Run with: uv run --with lupa python addon/tests/report_contract.py

Report a problem (modules/report.lua): the Settings page button, the Home page button and /everloot report open one
window whose block names the addon version, the client build, the realm, the faction, class and level, the open page
and the modules, never the character's name or the install id; Copy details selects the block, Open everloot.app/report
selects the address; nothing is recorded until the player presses Send with my next upload.

The in-game report waits on E.GAME_REPORTS (core.lua). Off, as on main and in every nightly: the window is the
copy-only one, nothing can be saved, Settings has no new switch and no chat line is said. On: the window says, before
anything is saved, that a filed report becomes a public issue on Everloot's GitHub; Send with my next upload checks what
happened (20 to 4000 characters) and the part (a tool the site's form lists for the addon), then saves one bug_report
row with a random report id and the block; at most 5 wait, the oldest goes first, and one older than 30 days is
dropped, at every load as well as when the window opens. The block lists each module's name and state only (never
/everloot status or a module's note) and the file and line of the last errors Everloot caught (core.lua E.Guard), never
an error's message. The error chat line is off by default.
"""
import json
import re
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\report.lua" in toc, "the report window is in the TOC"
assert toc.index("modules\\window.lua") < toc.index("modules\\report.lua"), "it loads after the window, whose look it borrows"
toc_files = {line.strip().replace("\\", "/") for line in toc.splitlines() if line.strip() and not line.startswith("#")}
core_text = (root / "core.lua").read_text(encoding="utf-8")
listed = set(re.findall(r'"([\w/]+\.lua)"', core_text[core_text.index("E.SHIPPED_FILES = {}"):core_text.index("function E.ErrorPlace")]))
assert listed == toc_files, f"E.SHIPPED_FILES matches Everloot.toc: missing {sorted(toc_files - listed)}, extra {sorted(listed - toc_files)}"
source = (root / "modules" / "report.lua").read_text(encoding="utf-8")
code = "\n".join(line.split("--")[0] for line in source.splitlines())
for word in ["RegisterEvent", "SendAddonMessage", "UnitName", "UnitGUID", "installId", "seterrorhandler"]:
    assert word not in code, f"the report window reads and shows only: {word} found"
# It writes one kind only, its own.
assert re.findall(r"E:Store\(([^,]+),", code) == ["R.KIND"] and 'R.KIND = "bug_report"' in code, "it stores bug_report rows only"
core_code = "\n".join(line.split("--")[0] for line in (root / "core.lua").read_text(encoding="utf-8").splitlines())
assert "seterrorhandler" not in core_code, "the game's global error handler is never replaced"
assert re.search(r"^E\.GAME_REPORTS = false$", core_code, re.M), "in-game reports stay off on main and in nightlies"
assert "E:Status" not in code and "E.Status" not in code, "the report never reads /everloot status (install id, free-text notes)"
# The part list is the site's: the report form's addon tools, then Something else, in the same order.
tools = json.loads((root.parent / "web" / "src" / "data" / "report-tools.json").read_text(encoding="utf-8"))
addon_group = next(g for g in tools["groups"] if g["area"] == "addon")
site = [(t["slug"], t["label"]) for t in addon_group["tools"]] + [(tools["other"]["slug"], tools["other"]["label"])]
ours = re.findall(r'\{ "([a-z0-9-]+)", "((?:[^"\\]|\\.)*)" \}', source[source.index("R.TOOLS = {"):])
assert ours == site, "R.TOOLS matches web/src/data/report-tools.json (addon, then other); regenerate it from the JSON"
assert "UISpecialFrames" in code, "Escape closes it"

API = """
UnitGUID = function() return 'Player-1-0001' end
GetBuildInfo = function() return '1.60.1', '71309', 'Dec 1 2026', 16001 end
"""
# --- Off (main, nightlies): the copy-only window, nothing saved, no new switch, no chat line ---
off = fresh("{ installId = 'abcd-1234', toggles = {}, reportNudge = true }", API, extra=("modules/report.lua",))
off.execute("""
local E, R = Everloot, Everloot.Report
assert(E.GAME_REPORTS == false, 'off')
SlashCmdList.EVERLOOT('report')
local f = R.frame
assert(f and f.shown and not rawget(f, 'send') and not rawget(f, 'what') and not rawget(f, 'steps') and not rawget(f, 'toolName'), 'nothing to write or send')
assert(f.caption.text == 'No account needed. Press Copy details, then paste the block into the form at everloot.app/report and say what happened. Nothing is sent from the game.', f.caption.text)
assert(f.copy.text == 'Copy details' and f.open.text == 'Open everloot.app/report')
assert(f.block.text:find('Everloot ' .. E.VERSION, 1, true) == 1 and not f.block.text:find('abcd-1234', 1, true))
local saved, why = R.Queue('Something went wrong with the ledger today.', 'gold-ledger')
assert(saved == nil and why:find('Copy details', 1, true), 'nothing can be saved')
assert(#(EverlootDB.records.bug_report or {}) == 0, 'no row')
for _, r in ipairs(E.Options.ROWS) do assert(r.key ~= 'reportNudge', 'no new Settings switch') end
E.NoteError('auctions', 'boom')
assert(not said('something in Everloot broke'), 'no chat line, even with the old saved switch on')
""")

lua = fresh("{ installId = 'abcd-1234', toggles = {} }", API, extra=("modules/report.lua",), after_core="Everloot.GAME_REPORTS = true")
lua.execute("""
local E = Everloot
assert(E.Report and E.Report.Open, 'the module is loaded')
assert(not E.Report.frame, 'nothing is built until asked')

-- /everloot report opens the window with the block.
SlashCmdList.EVERLOOT('report')
local f = E.Report.frame
assert(f and f.shown, 'the command opens the window')
assert(f == EverlootReportFrame, 'the window has a name, for Escape')
local found = false
for _, name in ipairs(UISpecialFrames) do if name == 'EverlootReportFrame' then found = true end end
assert(found, 'it is one of the frames Escape closes')
local block = f.block.text
assert(block:find('Everloot ' .. E.VERSION, 1, true) == 1, 'the block starts with the version: ' .. block)
assert(block:find('Client 1.60.1 build 71309', 1, true), 'the client build')
assert(block:find('Realm Forever', 1, true), 'the realm as the game names it')
assert(block:find('Character Alliance Shaman level 24', 1, true), 'faction, class and level, no name: ' .. block)
assert(not block:find('Samplechar', 1, true), 'never the character name')
assert(not block:find('abcd-1234', 1, true), 'never the install id')
assert(block:find('Modules:', 1, true) and block:find('\\n  options: on', 1, true), 'each module by name and state: ' .. block)
assert(f.url.text == 'https://everloot.app/report', 'the address box holds the form address')
assert(f.caption.text:find('everloot.app/report', 1, true) and f.caption.text:find('Nothing is sent', 1, true))
-- Before anything is saved, the window says a filed report becomes public.
assert(f.caption.text:find("If the team files it, it becomes a public issue on Everloot's GitHub", 1, true), f.caption.text)

-- Copy details selects the block; Open everloot.app/report selects the address.
local focused, highlighted = {}, {}
for _, box in ipairs({ f.block, f.url }) do
  box.SetFocus = function(self) focused[#focused + 1] = self end
  box.HighlightText = function(self) highlighted[#highlighted + 1] = self end
end
f.copy.scripts.OnClick(f.copy)
assert(focused[1] == f.block and highlighted[1] == f.block, 'Copy details focuses and selects the block')
assert(said('Ctrl%+C'), 'and says to press Ctrl+C')
f.open.scripts.OnClick(f.open)
assert(focused[2] == f.url and highlighted[2] == f.url, 'Open selects the address')
assert(f.copy.text == 'Copy details' and f.open.text == 'Open everloot.app/report' and f.close.text == 'Close')
f.close.scripts.OnClick(f.close)
assert(f.shown == false, 'Close hides it')

-- Typing in the box changes nothing: the text is put back.
f.block.GetText = function(self) return 'edited' end
f.block.scripts.OnTextChanged(f.block, true)
assert(f.block.text == block, 'the block is read only')

-- The Home page footer button opens the same window, with a fresh block.
assert(E.Window.Open(), 'the window opens')
local home = E.Window.frame
assert(home.reportButton and home.reportButton.text == 'Report a problem', 'the Home footer has the button')
home.reportButton.scripts.OnClick(home.reportButton)
assert(f.shown and E.Report.frame == f, 'one window, reopened')
assert(f.block.text:find('Window open on home', 1, true), 'the open page is named: ' .. f.block.text)
f:Hide()

-- The Settings page has the button at the top with its one line.
E.Options.Open()
local page = E.Options.page
assert(page and page.report and page.report.text == 'Report a problem', 'the Settings page has the button')
assert(page.reportNote and page.reportNote.text == 'Something broken? Report it, no account needed.')
assert(page.report.point and page.report.point[1] == 'TOPRIGHT', 'at the top of the page')
page.report.scripts.OnClick(page.report)
assert(f.shown, 'it opens the window')

-- Nothing was recorded.
for kind, rows in pairs(EverlootDB.records or {}) do assert(#rows == 0, kind .. ' rows were written') end
""")
# The in-game report: what happened, the part, Send with my next upload.
lua.execute("""
local E, R = Everloot, Everloot.Report
assert(E.Window.frame:IsShown(), 'the Everloot window is still open')
SlashCmdList.EVERLOOT('report')
assert(R.frame.tool == 'everloot-window', 'with the window open, the part is the window')
E.Window.frame:Hide()
SlashCmdList.EVERLOOT('report')
local f = R.frame
assert(f.send and f.send.text == 'Send with my next upload', 'the send button')
assert(f.caption.text:find('privately to the Everloot team', 1, true) and f.caption.text:find('public issue', 1, true), f.caption.text)
assert(not f.caption.text:find('never shown', 1, true), 'no promise the filing would break')
assert(f.tool == 'something-else' and f.toolName.text == 'Part: Something else', 'no window open: Something else')

-- Too short: nothing is saved and the window says why.
f.what.text = '  it broke  '
f.send.scripts.OnClick(f.send)
assert(f.sent.text:find('at least 20', 1, true), f.sent.text)
assert(#(EverlootDB.records.bug_report or {}) == 0, 'nothing saved')

-- The part: the arrows step through the list; the search narrows it.
f.nextTool.scripts.OnClick(f.nextTool)
assert(f.tool == 'everloot-window', 'after Something else comes the first tool: ' .. f.tool)
f.prevTool.scripts.OnClick(f.prevTool)
assert(f.tool == 'something-else', 'and back')
f.filter.text = 'gold led'
f.filter.scripts.OnTextChanged(f.filter, true)
assert(f.tool == 'gold-ledger' and f.toolName.text == 'Part: Gold ledger', 'the search picks the match: ' .. f.tool)
f.filter.text = ''

-- An error Everloot caught goes in the block, without the folder or the character's name.
local before = #E.Errors()
local ok = E.Guard('sales', function() error('Interface/AddOns/Everloot-0.3.20/modules/sales_history.lua:12: Samplechar has no row', 0) end)
assert(ok == false, 'Guard returns the pcall result')
local a, b, c = E.Guard('fine', function() return 1, nil, 3 end)
assert(a == true and b == 1 and c == nil, 'Guard passes the results through')
assert(#E.Errors() == math.min(before + 1, E.ERRORS_KEPT), 'only the failure is kept: ' .. table.concat(E.Errors(), ' | '))
assert(not said('something in Everloot broke'), 'the error chat line is off by default')

-- Free text from a module note, the window's error or a paused kind never reaches the block: only names and states.
E:SetNote('options', 'reply from C:\\Users\\Bob\\secret for Samplechar')
EverlootDB.paused = { census = true }
local noLocation = E.Guard('ask', function() error('Bob whispered something private', 0) end)
assert(noLocation == false)
-- A place is kept only at the start of the message, in Everloot's folder, for a file Everloot ships.
E.Guard('mail', function() error('Interface/AddOns/Everloot/modules/Bobsecret.lua:3: boom', 0) end)
E.Guard('relay', function() error('relayed: Interface/AddOns/Everloot/modules/ledger.lua:9: from Bob', 0) end)

f.what.text = 'The ledger shows no sales after I sold three items.'
f.steps.text = 'Sell an item, open the ledger.'
f.send.scripts.OnClick(f.send)
assert(said("public issue on Everloot's GitHub"), 'the chat line after saving says it too')
local rows = EverlootDB.records.bug_report
assert(rows and #rows == 1, 'one report waits')
local row = rows[1]
assert(row.area == 'addon' and row.tool == 'gold-ledger', 'the area and the part')
assert(row.what == 'The ledger shows no sales after I sold three items.' and row.steps == 'Sell an item, open the ledger.')
assert(row.reportId:find('^[A-Za-z0-9-]+$') and #row.reportId >= 8 and #row.reportId <= 64, 'a report id: ' .. row.reportId)
assert(row.eventId and row.capturedAt, 'stored like every row')
assert(row.installId == nil, 'the uploader adds the install id, the row does not carry it')
assert(row.block:find('Everloot ' .. E.VERSION, 1, true) == 1, 'the block')
assert(row.block:find('Last errors:', 1, true) and row.block:find('sales: Everloot/modules/sales_history.lua:12\\n', 1, true), row.block)
assert(row.block:find('ask: details left out', 1, true), 'an error without an Everloot file and line keeps nothing: ' .. row.block)
assert(row.block:find('mail: details left out', 1, true), 'a file Everloot does not ship is left out: ' .. row.block)
assert(row.block:find('relay: details left out', 1, true), 'a place inside the message is left out: ' .. row.block)
for _, word in ipairs({ 'Samplechar', 'abcd-1234', 'AddOns', 'has no row', 'Bob', 'secret', 'whispered', 'reply from', 'paused', 'ledger.lua', 'relayed', 'boom' }) do
  assert(not row.block:find(word, 1, true), 'the queued block holds no ' .. word .. ': ' .. row.block)
end
assert(row.block:find('\\n  options: on', 1, true), 'the module is listed by name and state')
assert(f.what.text == '' and f.steps.text == '', 'the boxes are cleared')
assert(f.sent.text:find('Saved. It goes out with your next Desktop App or website upload.', 1, true) and f.sent.text:find('1 saved report.', 1, true), f.sent.text)
-- Copy details holds the same block, with the same limits.
SlashCmdList.EVERLOOT('report')
assert(f.block.text:find('sales: Everloot/modules/sales_history.lua:12\\n', 1, true), 'the shipped place is copied: ' .. f.block.text)
assert(f.block.text:find('mail: details left out', 1, true) and f.block.text:find('relay: details left out', 1, true), f.block.text)
for _, word in ipairs({ 'Samplechar', 'abcd-1234', 'has no row', 'Bob', 'secret', 'whispered', 'paused', 'ledger.lua', 'relayed', 'boom' }) do
  assert(not f.block.text:find(word, 1, true), 'the copied block holds no ' .. word .. ': ' .. f.block.text)
end
EverlootDB.paused = nil

-- A part the site does not list is refused.
local saved, why = R.Queue('Something went wrong with the thing.', 'not-a-tool')
assert(saved == nil and why:find('part', 1, true), 'unknown part')

-- At most 5 wait: the oldest goes first.
for i = 2, 6 do assert(R.Queue('Report number ' .. i .. ' says what happened here.', 'home')) end
assert(#rows == 5, 'five wait: ' .. #rows)
assert(rows[1].what:find('number 2', 1, true) and rows[5].what:find('number 6', 1, true), 'the first report went')
local ids = {}
for _, r in ipairs(rows) do assert(not ids[r.reportId], 'report ids differ'); ids[r.reportId] = true end
assert(not (EverlootDB.paused or {}).bug_report, 'the kind never pauses')

-- A report older than 30 days is dropped.
rows[1].capturedAt = '2026-09-01T10:00:00Z'
assert(R.Waiting() == 4, 'the old one went')

-- The chat line, once turned on: once a session, and not again within a day.
EverlootDB.reportNudge = true
E.NoteError('auctions', 'boom')
assert(said('something in Everloot broke. /everloot report to tell us'), 'the line is said')
local n = #printed
E.NoteError('auctions', 'boom again')
assert(#printed == n, 'once a session')
assert(EverlootDB.reportNudgedAt == now, 'the time is kept for the daily limit')

-- The ring keeps the last 5.
for i = 1, 7 do E.NoteError('m' .. i, 'e' .. i) end
local kept = E.Errors()
assert(#kept == 5 and kept[5]:find('m7: details left out', 1, true) and kept[1]:find('m3: ', 1, true), 'the last five')
""")

# The settings row for the chat line: off unless turned on, applies at once.
lua.execute("""
local row
for _, r in ipairs(Everloot.Options.ROWS) do if r.key == 'reportNudge' then row = r end end
assert(row and row.field and row.defaultOff and row.live, 'a Settings switch, off by default, in the builds with reports')
EverlootDB.reportNudge = nil
assert(Everloot.Options.IsOn(row) == false, 'off when never set')
""")

# A module that fails to start, and the window's own error, are kept too; the daily limit holds across sessions.
lua2 = fresh("{ installId = 'abcd-1234', toggles = {}, reportNudge = true, reportNudgedAt = 1000000 - 3600 }", API, extra=("modules/report.lua",), after_core="Everloot.GAME_REPORTS = true")
lua2.execute("""
local E = Everloot
E.Window.Fail('C:\\\\Games\\\\WoW\\\\Interface\\\\AddOns\\\\Everloot\\\\modules\\\\window.lua:9: bad view')
local kept = E.Errors()
assert(#kept >= 1 and kept[#kept]:find('window: Everloot/modules/window.lua:9', 1, true), kept[#kept])
assert(not kept[#kept]:find('Games', 1, true) and not kept[#kept]:find('bad view', 1, true), 'no folder, no message: ' .. kept[#kept])
local f = (SlashCmdList.EVERLOOT('report') or true) and E.Report.frame
assert(f.block.text:find('Window closed after an error', 1, true) and not f.block.text:find('bad view', 1, true), f.block.text)
assert(not said('something in Everloot broke'), 'an hour after the last line: not again today')
""")

# A report older than 30 days goes at load, before any upload reads the saved file, with or without the window.
for released in ("true", "false"):
    # The test world's clock reads 2026-10-30T10:00:00Z.
    old, recent = "'2026-09-01T10:00:00Z'", "'2026-10-30T10:00:00Z'"
    lua3 = fresh("{ installId = 'abcd-1234', toggles = {}, records = { bug_report = { "
                 f"{{ capturedAt = {old}, reportId = 'old-1', what = 'old' }}, {{ capturedAt = {recent}, reportId = 'new-1', what = 'new' }} }} }} }}",
                 API, extra=("modules/report.lua",), after_core=f"Everloot.GAME_REPORTS = {released}")
    lua3.execute("""
local rows = EverlootDB.records.bug_report
assert(#rows == 1 and rows[1].reportId == 'new-1', 'the old report went at load: ' .. #rows)
assert(not Everloot.Report.frame, 'without opening the window')
""")

print("report contract PASS: one window from the buttons and /everloot report; off on main and nightlies (copy-only window, no switch, no line); the block names the version, build, realm, faction, class, level, page, module states and error places, never the character, a folder, a note, an error message or the install id; the public filing is said before saving; Send with my next upload saves at most 5 checked bug_report rows; old reports go at load; the error line is off by default")
