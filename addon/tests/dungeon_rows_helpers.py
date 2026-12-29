"""The Dungeons & raids page the dungeon and raid row contracts share: a world with the shipped instance table, the page
opened and its whole list read by scrolling it. Imported by the tests, not a test itself.
"""
from window_world import fresh

API = """
date = os.date
UnitGUID = function() return 'Player-1-0001' end
GetInstanceInfo = function() return 'Dungeon', 'party', 1, nil, nil, nil, nil, 90 end
IsInInstance = function() return true, 'party' end
GameTooltip = { lines = {} }
function GameTooltip:SetOwner() self.lines = {} end
function GameTooltip:AddLine(t) self.lines[#self.lines + 1] = t end
function GameTooltip:Show() end
function GameTooltip:Hide() end
"""
HELPERS = r"""
E, U = Everloot, Everloot.Window
NOT_READY = 'Interface\\RaidFrame\\ReadyCheck-NotReady'
function click(b) b.scripts.OnClick(b) end
function open(scope)
  assert(U.Open('collection'), U.failed)
  c = EverlootWindow.collection
  click(c.sections.raids)
  click(c.scopes[scope or 'character'])
end
-- Every row of the list, read by scrolling it, and each dungeon's bosses marked done.
function list()
  local wheel, all, byName = c.rows[1].parent.scripts.OnMouseWheel, {}, {}
  wheel(nil, 1000)
  local last
  repeat
    last = c.rows.offset
    for i, row in ipairs(c.rows) do
      if row.shown and not all[last + i] then
        all[last + i] = { name = row.name.text, detail = row.detail.text, heading = row.toggle.shown,
          done = row.done.shown and row.done.path ~= NOT_READY, marked = row.done.shown, item = row.item, frame = row }
        byName[row.name.text] = all[last + i]
      end
    end
    wheel(nil, -1)
  until c.rows.offset == last
  return all, byName
end
function hover(text)
  c.rows[1].parent.scripts.OnMouseWheel(nil, 1000)
  for _, row in ipairs(c.rows) do
    if row.shown and row.name.text == text then row.scripts.OnEnter(row); return table.concat(GameTooltip.lines, ' | ') end
  end
  error('not on screen: ' .. text)
end
"""


def world():
    lua = fresh("{ installId = 'abcd-1234', toggles = { completion = true }, records = {} }", API,
                extra=("modules/instance_data.lua", "modules/completion.lua", "modules/boss_kills.lua"))
    lua.execute(HELPERS)
    return lua
