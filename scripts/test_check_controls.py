"""Run: python scripts/test_check_controls.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from check_controls import action_names, entries, problems, row_commands  # noqa: E402

CORE = '''
SLASH_EVERLOOT1 = "/everloot"
SlashCmdList["EVERLOOT"] = function(msg)
  local question = type(msg) == "string" and msg:match("^%s*[Aa][Ss][Kk]%s+(.+)$")
  local gph = msg:match("^gph%f[%s%z]%s*(.-)%s*$")
  if msg == "window" and E.Window then
  elseif msg == "census on" or msg == "census off" then
  elseif msg == "status" or msg == "" then
end
'''
ASK = 'SLASH_EVERLOOTASK1 = "/ask"'
OPTIONS = '''
O.ROWS = {
  { key = "census", group = "data", command = "census", label = "Census", text = "Players seen." },
}
O.GROUPS = {}
O.ACTIONS = {
  { action = "status", button = "Print status", label = "Status in chat", text = "Prints it.", run = function() end },
}
O.CONTROLS = {
  { command = "window", page = "Minimap", control = "the Everloot button", module = "minimap.lua", match = "E.Window.Toggle" },
  { command = "status", page = "Settings, Actions", control = "Print status", action = true },
  { command = "census", page = "Settings, Data Sharing", control = "the switch Census", switch = true },
  { command = "ask", page = "Settings, Actions", control = "the Ask box", action = true },
  { command = "gph", page = "Window, Home tab", control = "the Start button", module = "window.lua", match = "gphButton" },
}
E.Controls = {}
'''
MODULES = {"minimap.lua": "function M.Click() E.Window.Toggle() end", "window.lua": "f.gphButton = toggle"}


def read_module(name):
    return MODULES.get(name)


assert {e["command"] for e in entries(OPTIONS)} == {"window", "status", "census", "ask", "gph"}
assert row_commands(OPTIONS) == {"census"} and action_names(OPTIONS) == {"status"}

# ask claims a button O.ACTIONS lacks; everything else is proven.
found = problems(CORE, CORE + ASK, OPTIONS, read_module)
assert found == ['addon/modules/options.lua: /everloot ask claims a button but O.ACTIONS has no action = "ask"'], found

complete = OPTIONS.replace('  { action = "status"', '  { action = "ask", button = "Ask", label = "Ask", text = "Asks.", run = function() end },\n  { action = "status"')
assert problems(CORE, CORE + ASK, complete, read_module) == []

# A command with no line at all, a module control the file lacks, a missing file, and a row that is no switch.
missing = complete.replace('  { command = "gph"', '  { command = "nothing", page = "x", control = "y", module = "gone.lua", match = "z" },\n  { command = "gph"')
found = problems(CORE + '\n  elseif msg == "version" then\n', CORE + ASK, missing, read_module)
assert "addon/modules/options.lua: /everloot version has no visible control in O.CONTROLS" in found, found
assert "addon/modules/options.lua: /everloot nothing names gone.lua, which does not exist" in found, found
wrong = complete.replace('match = "gphButton"', 'match = "noSuchButton"').replace('command = "census", page', 'command = "window", page')
found = problems(CORE, CORE + ASK, wrong, read_module)
assert "addon/modules/window.lua: the control for /everloot gph ('noSuchButton') is not in the file" in found, found
assert 'addon/modules/options.lua: /everloot window claims a switch but no settings row has command = "window"' in found, found
assert "addon/modules/options.lua: /everloot census has no visible control in O.CONTROLS" in found, found
print("check_controls: ok")
