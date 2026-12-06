"""Run with: uv run --with lupa python addon/tests/report_contract.py

Report a problem (modules/report.lua): the Settings page button, the Home page button and /everloot report open one
window whose block names the addon version, the client build, the realm, the faction, class and level, the open page
and the modules, never the character's name or the install id; Copy details selects the block, Open everloot.app/report
selects the address; nothing is sent and nothing is recorded.
"""
from pathlib import Path
from window_world import fresh

root = Path(__file__).parents[1]
toc = (root / "Everloot.toc").read_text(encoding="utf-8")
assert "modules\\report.lua" in toc, "the report window is in the TOC"
assert toc.index("modules\\window.lua") < toc.index("modules\\report.lua"), "it loads after the window, whose look it borrows"
source = (root / "modules" / "report.lua").read_text(encoding="utf-8")
code = "\n".join(line.split("--")[0] for line in source.splitlines())
for word in ["RegisterEvent", "E:Store", "EverlootDB.records", "SendAddonMessage", "UnitName", "installId"]:
    assert word not in code, f"the report window reads and shows only: {word} found"
assert "UISpecialFrames" in code, "Escape closes it"

API = """
UnitGUID = function() return 'Player-1-0001' end
GetBuildInfo = function() return '1.60.1', '71309', 'Dec 1 2026', 16001 end
"""
lua = fresh("{ installId = 'abcd-1234', toggles = {} }", API, extra=("modules/report.lua",))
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
assert(block:find('Modules:', 1, true) and block:find('options:', 1, true), 'the module list from /everloot status')
assert(f.url.text == 'https://everloot.app/report', 'the address box holds the form address')
assert(f.caption.text:find('everloot.app/report', 1, true) and f.caption.text:find('Nothing is sent', 1, true))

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
print("report contract PASS: Settings and Home buttons and /everloot report open one window; the block names the version, build, realm, faction, class, level, page and modules, never the character or the install id")
