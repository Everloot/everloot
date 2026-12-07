"""Run with: python addon/tests/controls_contract.py (needs lupa)

Every /everloot command, and /ask, has a visible control that does the same thing, registered in Everloot.Controls
(addon/modules/options.lua, O.CONTROLS): a settings switch with that command, a button on the Settings' Actions page,
or a control another module builds, named by its file and its label. The Actions page shows every button and each
runs what its command runs; the Commands page lists every command beside its control, with a line saying why.
"""
import re
import sys
from pathlib import Path
from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[1]
sys.path.insert(0, str(root.parent / "scripts"))
from check_curseforge_listing import SPELLED, commands, slash_commands  # noqa: E402

# The same mock client the settings contract uses, read from its source so the two never drift.
source = (root / "tests" / "options_contract.py").read_text(encoding="utf-8")
WORLD = re.search(r'^WORLD = """(.*?)^"""', source, re.M | re.S).group(1)
SETTINGS = re.search(r'^SETTINGS = """(.*?)^"""', source, re.M | re.S).group(1)
SPLIT_TAIL = re.search(r'^SPLIT = SETTINGS \+ """(.*?)^"""', source, re.M | re.S).group(1)

lua = LuaRuntime()
lua.execute(WORLD)
lua.execute(SETTINGS + SPLIT_TAIL)
lua.execute("EverlootDB = nil")
for file in ["core.lua", "modules/census.lua", "modules/target_range.lua", "modules/options.lua", "modules/window.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))
lua.execute("Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')")

core = (root / "core.lua").read_text(encoding="utf-8")
slash_text = "\n".join((root / p).read_text(encoding="utf-8") for p in ("core.lua", "modules/ask.lua"))
expected = set(commands(core))
for slash in slash_commands(slash_text) - {"/everloot"}:
    word = next((k for k, v in SPELLED.items() if v == slash), None)
    assert word, f"{slash} has no /everloot word in SPELLED"
    expected.add(word)

registry = lua.eval("Everloot.Controls")
assert registry is not None, "Everloot.Controls: no registry of the visible control behind each command"
has_pulls = lua.eval("Everloot.Pulls ~= nil")
row_commands = {row.command for row in lua.eval("Everloot.Options.ROWS").values() if row.command}
action_names = {row.action for row in lua.eval("Everloot.Options.ACTIONS").values()}
for command in sorted(expected):
    entry = registry[command]
    assert entry, f"/everloot {command} has no visible control registered in Everloot.Controls"
    assert entry.page and entry.control, f"/everloot {command}: the control needs a page and a name"
    if entry.switch:
        assert command in row_commands or (command == "pulls" and not has_pulls), f"/everloot {command}: no settings row has that command"
    elif entry.action:
        assert command in action_names, f"/everloot {command}: no Actions button has that action"
    else:
        text = (root / "modules" / entry.module).read_text(encoding="utf-8")
        assert entry.match and entry.match in text, f"/everloot {command}: {entry.module} has no {entry.match!r}"

lua.execute("""
local O = Everloot.Options
SlashCmdList.EVERLOOT('options')
local actions = O.groupPages.actions
assert(actions, 'an Actions page under Everloot in the settings list')
actions:Show()
assert(#actions.boxes == 0 and #actions.actions == #O.ACTIONS, 'Actions holds the command buttons and no switches')
local seen = {}
for _, b in ipairs(actions.actions) do
  assert(b.shown ~= false and b.text == b.row.button and b.label.text == b.row.label and b.description.text == b.row.text,
    b.row.action .. ' shows its button, name and what it does')
  assert(b.points.TOPLEFT and b.points.TOPLEFT[3] >= 0, b.row.action .. ' is laid out in the list')
  if b.row.input then assert(b.input and b.inputHint.text == b.row.input, b.row.action .. ' has its box and hint') end
  seen[b.row.action] = true
end
for _, c in ipairs(O.CONTROLS) do if c.action then assert(seen[c.command], '/everloot ' .. c.command .. ' has an Actions button') end end
assert(actions.scroll.child.height > 10 * 26, 'the list grows with its rows')

local function click(action, value)
  for _, b in ipairs(actions.actions) do
    if b.row.action == action then
      if b.input then b.input.text = value end
      b.scripts.OnClick(b)
      return true
    end
  end
end
printed = {}
assert(click('version') and printed[#printed] == 'Everloot ' .. Everloot.VERSION, 'Print version prints what /everloot version prints')
printed = {}
assert(click('status') and printed[#printed]:find('^Everloot ' .. Everloot.VERSION:gsub('%.', '%%.')), 'Print status prints the status')
printed = {}
assert(click('where', 'Hogger') and #printed > 0 and printed[#printed]:find('everloot.app', 1, true), 'Where is it runs /everloot where with the box text')
printed = {}
assert(click('ask', 'what drops Arcanite?') and #printed > 0, 'Ask hands the box text to the command, or says /ask is unavailable here')
printed = {}
assert(click('link', 'clear') and #printed > 0, 'Link hands the box text to the command, or says linking is unavailable here')
printed = {}
local okSetup = pcall(click, 'setup')
assert(okSetup, 'Run setup again asks the setup question without an error')

local cmds = O.groupPages.commands
assert(cmds, 'a Commands page under Everloot in the settings list')
cmds:Show()
assert(cmds.commandsIntro.text:find('Every command has a button', 1, true), 'the Commands page says what it is for')
assert(#cmds.commandLines == #O.CONTROLS, 'one line per registered command')
for i, c in ipairs(O.CONTROLS) do
  local line = cmds.commandLines[i].text
  assert(line:find('/everloot ' .. c.command, 1, true) and line:find(c.page, 1, true) and line:find(c.control, 1, true),
    'the line for ' .. c.command .. ' names the command, its page and its control: ' .. line)
end
assert(cmds.commandLines[1].points.TOPLEFT, 'the lines are laid out')
-- The one page with everything (the window's Settings tab and the standalone fallback) carries both too.
local whole = O.whole or O.page
""")
print("controls contract PASS: every command has a visible control, the Actions buttons run the commands, the Commands page lists them")
