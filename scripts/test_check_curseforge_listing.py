"""Run: python scripts/test_check_curseforge_listing.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from check_curseforge_listing import commands, plain, problems, slash_commands, switches, tool_names  # noqa: E402

CORE = '''
SLASH_EVERLOOT1 = "/everloot"
SlashCmdList["EVERLOOT"] = function(msg)
  local question = type(msg) == "string" and msg:match("^%s*[Aa][Ss][Kk]%s+(.+)$")
  local range = type(msg) == "string" and msg:match("^%s*[Rr][Aa][Nn][Gg][Ee]%f[%s%z]%s*(.-)%s*$")
  if plan and E.PlanCommand and msg:lower():match("^%s*plan%f[%s%z]") then return end
  local gph = msg:match("^gph%f[%s%z]%s*(.-)%s*$")
  if msg == "window" and E.Window then
  elseif msg == "census on" or msg == "census off" then
  elseif msg == "status" or msg == "" then
end
'''
ASK = 'SLASH_EVERLOOTASK1 = "/ask"'
OPTIONS = '''
O.ROWS = {
  { key = "window", group = "general", label = "Everloot window",
    text = "The window." },
  { key = "pulls", group = "data", command = "pulls", label = "Boss pulls", text = "Hidden." },
}
O.ROWS[#O.ROWS + 1] = { key = "tooltip", group = "tooltips", field = true, live = true,
  choices = { "full", "compact", "off" }, label = "Detail",
  text = "Full, compact or off." }
local CHOICES = { { key = "everything", label = "Everything", text = "All of it." } }
'''
INVENTORY = '''# Addon features

## Tools

| Tool | How to open it |
| --- | --- |
| Gold per hour | `/everloot gph start` |
| Everloot window | `/everloot window`; switch "Everloot window" |
| Census | `/everloot census on`, `off` |
| Talent plans | `/everloot plan <code>` |
| /ask | `/ask <question>` |
| Tooltips | switch "Detail" |
| Target Range | `/everloot range on`, `off` |

## Not shown on the listing

| `/everloot status` | a support aid |
'''
LISTING = '''<!-- /everloot nothing -->
<p>Gold per hour: <code>/everloot gph start</code>. Talent plans with <code>/everloot plan</code>, <code>/ask</code>.</p>
<p>The <code>/everloot window</code> opens. The census: <code>/everloot census on</code>. Tooltips &amp; more.</p>
<p>Everloot window</p>
<p>Target Range: <code>/everloot range on</code>.</p>
'''

# What core.lua registers: plain words, on/off pairs, case-kept routes and the letter-class /ask and range routes.
assert commands(CORE) == {"ask", "range", "plan", "gph", "window", "census", "status"}
assert slash_commands(CORE + ASK) == {"/everloot", "/ask"}
# Settings rows, including one whose label follows a choices table on the next line; setup answers are not switches.
assert switches(OPTIONS) == {"Everloot window", "Boss pulls", "Detail"}
assert tool_names(INVENTORY) == ["Gold per hour", "Everloot window", "Census", "Talent plans", "/ask", "Tooltips", "Target Range"]
assert "tooltips & more" in plain(LISTING) and "nothing" not in plain(LISTING)

# The fixture is complete: status is allowlisted and Boss pulls is an unreleased switch.
assert problems(CORE, CORE + ASK, OPTIONS, LISTING, INVENTORY) == [], problems(CORE, CORE + ASK, OPTIONS, LISTING, INVENTORY)

# Deleting a feature line from the listing fails, for the command and for the inventory's tool name.
without_census = LISTING.replace("The census: <code>/everloot census on</code>.", "")
found = problems(CORE, CORE + ASK, OPTIONS, without_census, INVENTORY)
assert any("/everloot census is registered" in p for p in found), found
assert any('tool "Census"' in p for p in found), found

# A letter-class route like range is checked in both files too.
found = problems(CORE, CORE + ASK, OPTIONS, LISTING.replace("<code>/everloot range on</code>", ""), INVENTORY)
assert any("/everloot range is registered" in p and "listing" in p for p in found), found

# A new command must reach both files; /everloot planner does not count as /everloot plan.
core_new = CORE + 'elseif msg == "bagcheck" then\n'
found = problems(core_new, core_new + ASK, OPTIONS, LISTING, INVENTORY)
assert len([p for p in found if "bagcheck" in p]) == 2, found
assert problems(CORE, CORE + ASK, OPTIONS, LISTING.replace("/everloot plan<", "/everloot planner<"), INVENTORY)

# A new switch must be named in the inventory, quoted; a word elsewhere in the page does not count.
options_new = OPTIONS + '{ key = "census", group = "data", command = "census", label = "Census", text = "x" }\n'
assert any('switch "Census"' in p for p in problems(CORE, CORE + ASK, options_new, LISTING, INVENTORY))

# The /ask slash command must be in both files, and an allowlisted command still needs its inventory line.
found = problems(CORE, CORE + ASK, OPTIONS, LISTING.replace("<code>/ask</code>", ""), INVENTORY)
assert any("/ask is a slash command but not in the listing" in p for p in found), found
found = problems(CORE, CORE + ASK, OPTIONS, LISTING, INVENTORY.replace("| `/everloot status` | a support aid |", ""))
assert any("/everloot status is registered" in p and "inventory" in p for p in found), found

print("check_curseforge_listing: 14 cases pass")
