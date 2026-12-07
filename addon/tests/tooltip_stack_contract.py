"""Run with: uv run --with lupa --with jsonschema python addon/tests/tooltip_stack_contract.py

The vendor price in every item tooltip, under its own switch, and the stack line behind Shift: hover a stack, hold
Shift, and one line says what the whole stack is worth at a vendor, at the lowest buyout the tooltip shows, and after
this house's cut. The count comes from the game's own tooltip getter while it builds the tooltip, else from the count
the setter hooks stored for the same item; a hidden tooltip forgets it. Pressing Shift rebuilds the hovered frame's
tooltip once; moving to another stack of the same item with Shift held rebuilds it with that stack's count before it
is painted. Without Shift, or on a single item, nothing is added.
"""
from pathlib import Path
from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[1]

lua = LuaRuntime()
lua.execute("""
date = os.date
time = os.time
printed = {}
print = function(msg) printed[#printed + 1] = tostring(msg) end
SlashCmdList = {}
frames = {}
CreateFrame = function()
  local f = {
    RegisterEvent = function() end, UnregisterEvent = function() end,
    SetScript = function(self, _, fn) self.onEvent = fn end, HookScript = function() end,
  }
  frames[#frames + 1] = f
  return f
end
GetRealmName = function() return 'Forever' end
UnitFactionGroup = function() return 'Alliance', 'Alliance' end
UnitGUID = function() return 'Player-1-0000000A' end
UnitClass = function() return 'Mage', 'MAGE' end
UnitLevel = function() return 60 end
UnitName = function() return 'Anna' end
ITEMS = { [2589] = 'Linen Cloth', [4306] = 'Silk Cloth' }
GetItemInfo = function(id)
  local name = ITEMS[id]
  if not name then return nil end
  return name, '|Hitem:' .. id .. '|h[' .. name .. ']|h', 1, 1, 1, 'Trade Goods', 'Cloth', 20, '', 0, 13
end
shift = false
IsShiftKeyDown = function() return shift end
hooks = 0
hooksecurefunc = function(object, key, callback)
  local original = object[key]
  hooks = hooks + 1
  object[key] = function(self, ...) original(self, ...); callback(self, ...) end
end
tooltipCalls = {}
Enum = { TooltipDataType = { Item = 0 } }
TooltipDataProcessor = { AddTooltipPostCall = function(kind, f) table.insert(tooltipCalls, f) end }
-- The slots a player hovers: two stacks of linen, one piece of silk, and a merchant row.
bagItems = { ['0:3'] = { id = 2589, count = 20 }, ['0:4'] = { id = 2589, count = 5 }, ['0:5'] = { id = 4306, count = 1 } }
merchantItems = { [2] = { id = 2589, count = 10 } }
C_Container = { GetContainerItemInfo = function(bag, slot)
  local it = bagItems[bag .. ':' .. slot]
  return { stackCount = it.count, itemID = it.id }
end }
GetMerchantItemInfo = function(index) return 'Linen Cloth', 'tex', 100, merchantItems[index].count end
GameTooltip = { lines = {}, rows = {}, scripts = {}, shown = false, processing = false }
function GameTooltip:GetName() return 'GameTooltip' end
function GameTooltip:AddLine(text) table.insert(self.lines, text) end
function GameTooltip:AddDoubleLine(l, r) table.insert(self.lines, l .. ' | ' .. r); table.insert(self.rows, { l, r }) end
function GameTooltip:HookScript(name, f) self.scripts[name] = f end
function GameTooltip:IsShown() return self.shown end
function GameTooltip:GetOwner() return self.owner end
function GameTooltip:SetOwner(owner) self.owner = owner; self.shown = true end
function GameTooltip:Hide() self.shown = false; if self.scripts.OnHide then self.scripts.OnHide(self) end end
function GameTooltip:GetItem() local id = self.itemId; return ITEMS[id], '|Hitem:' .. id .. '|h[' .. ITEMS[id] .. ']|h' end
-- The game's setters: clear, then build with the post-calls, as the tooltip data mixin does, in one call.
local function build(self, id, getter, ...)
  if self.scripts.OnTooltipCleared then self.scripts.OnTooltipCleared(self) end
  self.lines, self.rows, self.itemId = {}, {}, id
  if self.processing then self.processingInfo = { getterName = getter, getterArgs = { ... } } end
  for _, f in ipairs(tooltipCalls) do f(self, { id = id }) end
  self.processingInfo = nil
end
function GameTooltip:SetBagItem(bag, slot) build(self, bagItems[bag .. ':' .. slot].id, 'GetBagItem', bag, slot) end
function GameTooltip:SetMerchantItem(index) build(self, merchantItems[index].id, 'GetMerchantItem', index) end
function text() return table.concat(GameTooltip.lines, '\\n') end
function row(left)
  for _, r in ipairs(GameTooltip.rows) do if r[1] == left then return r[2] end end
end
function slotOwner(bag, slot)
  local o = { enters = 0, scripts = {} }
  o.GetScript = function(self, name) return self.scripts[name] end
  o.scripts.OnEnter = function(self) self.enters = self.enters + 1; GameTooltip:SetOwner(self); GameTooltip:SetBagItem(bag, slot) end
  return o
end
EverlootPricesDB = {}
""")
for file in ["core.lua", "modules/roster.lua", "modules/ledger.lua", "modules/prices.lua", "modules/drops.lua", "modules/options.lua"]:
    lua.execute((root / file).read_text(encoding="utf-8"))

lua.execute("""
EverlootDB = nil
Everloot.frame.onEvent(nil, 'ADDON_LOADED', 'Everloot')
local E = Everloot
local coins = E.PriceCoinIcons
local today = date('!%Y-%m-%d')
-- Linen has a community price on this house (the companion's file, checked without a timer, so at once); silk has none.
local data = '2589,1300,1200,1250,50,' .. today .. ',3'
EverlootPricesDB = { realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = today .. 'T00:00:00Z' } } }
E:ResetPrices()
Everloot.SellCheck = { Cut = function() return 0.05 end }
E:InitModules()
assert(#tooltipCalls == 1, 'the tooltip is hooked once')
assert(hooks == 2 and GameTooltip.everlootCounted, 'the two setters this client has are hooked once: ' .. hooks)
assert(E.TooltipKeysFrame and E.TooltipKeysFrame.onEvent, 'a frame listens for Shift')

-- A first hover without Shift: the prices and the vendor line as before, no stack line.
local linen = slotOwner(0, 3)
linen.scripts.OnEnter(linen)
assert(text():find('Min buyout', 1, true) and row('Vendor') == coins(13), 'prices with the vendor beside them: ' .. text())
assert(not text():find('Stack of', 1, true), 'no Shift, no stack line')
assert(GameTooltip.everlootCount == 20 and GameTooltip.everlootCountFor == 2589, 'the setter hook stored the stack count for its item')

-- Shift pressed: the hovered frame's tooltip is rebuilt once, and the stack line names the whole stack.
shift = true
E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', 'LSHIFT', 1)
assert(linen.enters == 2, 'Shift reruns the owner OnEnter once: ' .. linen.enters)
local stack = row('Stack of 20')
assert(stack, 'a stack line for 20 units: ' .. text())
assert(stack:find('vendor ' .. coins(260), 1, true), 'the vendor pays 20 x 13c: ' .. stack)
assert(stack:find('AH low ' .. coins(24000), 1, true), 'the lowest buyout 20 x 12s: ' .. stack)
assert(stack:find('after cut ' .. coins(22800), 1, true), '5% off the auction total: ' .. stack)
assert(text():find('Shift for the stack', 1, true), 'the header says Shift is the way: ' .. GameTooltip.rows[1][2])
-- A key that is not Shift, or a hidden tooltip, reruns nothing.
E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', 'LCTRL', 1)
assert(linen.enters == 2, 'Control is not Shift')
-- The chat command's plain text carries the same line shape.
assert(E.PriceLines, 'price lines are shared with chat')

-- Shift held, moving to a smaller stack of the same item: the count stored for the first stack is not painted; the
-- hook sees the new count and rebuilds before the frame shows, so the line reads the stack under the mouse.
local small = slotOwner(0, 4)
small.scripts.OnEnter(small)
assert(small.enters == 2, 'the second stack is rebuilt once with its own count: ' .. small.enters)
assert(row('Stack of 5') and not row('Stack of 20'), 'the stack under the mouse: ' .. text())
assert(row('Stack of 5'):find('vendor ' .. coins(65), 1, true), '5 x 13c: ' .. row('Stack of 5'))

-- A single item: no stack line, and with no price lines the vendor line stands alone under its switch.
local silk = slotOwner(0, 5)
silk.scripts.OnEnter(silk)
assert(not text():find('Stack of', 1, true), 'one unit has no stack')
assert(row('Vendor pays') == coins(13) and not text():find('Min buyout', 1, true), 'the vendor price alone: ' .. text())
assert(not text():find('Shift for the stack', 1, true), 'no stack, no Shift hint')
EverlootDB.tooltipVendor = false
silk.scripts.OnEnter(silk)
assert(not row('Vendor pays') and not text():find('13', 1, true), 'the switch off leaves silk without the vendor line: ' .. text())
EverlootDB.tooltipVendor = nil
shift = false
linen.scripts.OnEnter(linen)
assert(linen.enters == 3 and row('Vendor') == coins(13) and not row('Vendor pays'), 'linen keeps its one vendor line, never two: ' .. text())
shift = true

-- A hidden tooltip forgets the count, so the next hover of another frame starts clean.
GameTooltip:Hide()
assert(GameTooltip.everlootCount == nil and GameTooltip.everlootDrawn == nil, 'hidden: no count kept')
E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', 'LSHIFT', 0)
assert(linen.enters == 3, 'a hidden tooltip is not rebuilt: ' .. linen.enters)

-- The game's own getter arguments, while it builds the tooltip, give the count on the first pass: no rebuild needed.
GameTooltip.processing = true
local fresh = slotOwner(0, 3)
fresh.scripts.OnEnter(fresh)
assert(fresh.enters == 1 and row('Stack of 20'), 'processingInfo gives the count at once: ' .. text())
local merchant = { enters = 0, scripts = {} }
merchant.GetScript = function(self, name) return self.scripts[name] end
merchant.scripts.OnEnter = function(self) self.enters = self.enters + 1; GameTooltip:SetOwner(self); GameTooltip:SetMerchantItem(2) end
merchant.scripts.OnEnter(merchant)
assert(merchant.enters == 1 and row('Stack of 10'), 'a merchant row counts its quantity: ' .. text())
shift = false
merchant.scripts.OnEnter(merchant)
assert(not row('Stack of 10') and text():find('Shift for the stack', 1, true), 'Shift up: the hint stays, the line goes')

-- Re-entrancy: an OnEnter that fires the Shift event itself does not loop.
shift = true
local loud = slotOwner(0, 3)
local inner = loud.scripts.OnEnter
loud.scripts.OnEnter = function(self) inner(self); E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', 'LSHIFT', 1) end
GameTooltip.processing = false
E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', 'LSHIFT', 1)   -- rebuilds the merchant row's frame, not loud
loud.scripts.OnEnter(loud)
assert(loud.enters <= 3, 'a rerun inside a rerun is refused: ' .. loud.enters)
""")
print("tooltip stack contract PASS: a vendor line in every item tooltip under its switch; Shift over a stack adds one line with the stack's vendor, lowest-buyout and after-cut totals, rebuilt live from the game's getter or the setter hooks")
