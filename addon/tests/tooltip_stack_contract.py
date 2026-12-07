"""Run with: uv run --with lupa --with jsonschema python addon/tests/tooltip_stack_contract.py

The vendor price in every item tooltip, under its own switch, and the stack line behind Shift: hover a stack, hold
Shift, and one line says what the whole stack is worth at a vendor, at the lowest buyout the tooltip shows, and after
this house's cut. The count comes from the game's own tooltip getter while it builds the tooltip, else from the count
the setter hooks stored for the same item; a hidden tooltip forgets it. Pressing Shift rebuilds the tooltip once, by
the setter the hooks recorded, never twice within 0.2 s and never when the block would read the same; moving to
another stack of the same item with Shift held rebuilds it with that stack's count before it is painted. The price
lines are read once per build, a built block is reused for the game's own rapid rebuilds for a moment, the stack line
says when the vendor price is unknown, and /everloot status counts the work. Without Shift, or on a single item,
nothing is added.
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
-- The client's millisecond clock, moved by hand.
ms = 1000
debugprofilestop = function() return ms end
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
-- The slots a player hovers: two stacks of linen, one piece of silk, four of an item the client has not loaded,
-- and a merchant row.
bagItems = { ['0:3'] = { id = 2589, count = 20 }, ['0:4'] = { id = 2589, count = 5 }, ['0:5'] = { id = 4306, count = 1 },
  ['0:6'] = { id = 7777, count = 4 } }
merchantItems = { [2] = { id = 2589, count = 10 } }
C_Container = { GetContainerItemInfo = function(bag, slot)
  local it = bagItems[bag .. ':' .. slot]
  return { stackCount = it.count, itemID = it.id }
end }
GetMerchantItemInfo = function(index) return 'Linen Cloth', 'tex', 100, merchantItems[index].count end
builds = 0
GameTooltip = { lines = {}, rows = {}, scripts = {}, shown = false, processing = false }
function GameTooltip:GetName() return 'GameTooltip' end
function GameTooltip:AddLine(text) table.insert(self.lines, text) end
function GameTooltip:AddDoubleLine(l, r) table.insert(self.lines, l .. ' | ' .. r); table.insert(self.rows, { l, r }) end
function GameTooltip:HookScript(name, f) self.scripts[name] = f end
function GameTooltip:IsShown() return self.shown end
function GameTooltip:GetOwner() return self.owner end
function GameTooltip:SetOwner(owner) self.owner = owner; self.shown = true end
function GameTooltip:Hide() self.shown = false; if self.scripts.OnHide then self.scripts.OnHide(self) end end
function GameTooltip:GetItem()
  local id = self.itemId
  if not ITEMS[id] then return nil end
  return ITEMS[id], '|Hitem:' .. id .. '|h[' .. ITEMS[id] .. ']|h'
end
-- The game's setters: clear, then build with the post-calls, as the tooltip data mixin does, in one call.
local function build(self, id, getter, ...)
  builds = builds + 1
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
-- Linen and the unloaded item have a community price on this house (the companion's file, checked without a timer,
-- so at once); silk has none.
local data = '2589,1300,1200,1250,50,' .. today .. ',3;7777,600,500,550,40,' .. today .. ',3'
EverlootPricesDB = { realms = { ['forever|alliance'] = { data = data, sum = E.Adler32(data), dataAsOf = today .. 'T00:00:00Z' } } }
E:ResetPrices()
Everloot.SellCheck = { Cut = function() return 0.05 end }
E:InitModules()
assert(#tooltipCalls == 1, 'the tooltip is hooked once')
assert(hooks == 2 and GameTooltip.everlootCounted, 'the two setters this client has are hooked once: ' .. hooks)
assert(E.TooltipKeysFrame and E.TooltipKeysFrame.onEvent, 'a frame listens for Shift')
-- Every read of the price lines is counted: one per build, never a second for a part that needs them again.
priceCalls = 0
local readLines = E.PriceLines
E.PriceLines = function(...) priceCalls = priceCalls + 1; return readLines(...) end
local function press(key, down) E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', key, down) end

-- A first hover without Shift: the prices and the vendor line as before, no stack line.
local linen = slotOwner(0, 3)
linen.scripts.OnEnter(linen)
assert(text():find('Min buyout', 1, true) and row('Vendor') == coins(13), 'prices with the vendor beside them: ' .. text())
assert(not text():find('Stack of', 1, true), 'no Shift, no stack line')
assert(GameTooltip.everlootCount == 20 and GameTooltip.everlootCountFor == 2589, 'the setter hook stored the stack count for its item')
assert(builds == 1 and priceCalls == 1, 'one build, one read of the price lines: ' .. builds .. '/' .. priceCalls)
assert(GameTooltip.everlootSetter and GameTooltip.everlootSetter[1] == 'SetBagItem', 'the hook recorded the setter and its arguments')

-- Shift pressed: the tooltip is rebuilt once by the recorded setter, not by the frame's whole OnEnter, and the stack
-- line names the whole stack with the vendor value the Vendor row shows.
shift = true
press('LSHIFT', 1)
assert(builds == 2 and linen.enters == 1, 'Shift rebuilds once through the setter: builds ' .. builds .. ', enters ' .. linen.enters)
local stack = row('Stack of 20')
assert(stack, 'a stack line for 20 units: ' .. text())
assert(stack:find('vendor ' .. coins(260), 1, true), 'the vendor pays 20 x 13c: ' .. stack)
assert(stack:find('AH low ' .. coins(24000), 1, true), 'the lowest buyout 20 x 12s: ' .. stack)
assert(stack:find('after cut ' .. coins(22800), 1, true), '5% off the auction total: ' .. stack)
assert(text():find('Shift for the stack', 1, true), 'the header says Shift is the way: ' .. GameTooltip.rows[1][2])
assert(priceCalls == 2, 'the stack line reused the build\\'s own price lines: ' .. priceCalls)
-- The same key again, or a key that is not Shift: the block already shows this state, nothing is rebuilt.
press('LSHIFT', 1)
press('LCTRL', 1)
assert(builds == 2, 'a repeated or foreign key rebuilds nothing: ' .. builds)
-- Shift released at once: the block would change, but a second rebuild within 0.2 s waits.
shift = false
press('LSHIFT', 0)
assert(builds == 2 and row('Stack of 20'), 'no second rebuild within 0.2 s: ' .. builds)
ms = ms + 300
press('LSHIFT', 0)
assert(builds == 3 and not row('Stack of 20') and text():find('Shift for the stack', 1, true), 'after 0.2 s the release is drawn: the hint stays, the line goes')

-- The game's bag buttons set the tooltip again every frame: within a moment the built block is reused and the
-- price lines are not read again; after the moment they are.
shift = true
ms = ms + 300
press('LSHIFT', 1)
assert(builds == 4 and priceCalls == 4 and row('Stack of 20'), 'a fresh state is built: ' .. builds .. '/' .. priceCalls)
ms = ms + 16; linen.scripts.OnEnter(linen)
ms = ms + 16; linen.scripts.OnEnter(linen)
assert(builds == 6 and priceCalls == 4 and row('Stack of 20'), 'two more sets of the same tooltip on later frames reuse the block: ' .. builds .. '/' .. priceCalls)
linen.scripts.OnEnter(linen)
assert(builds == 7 and priceCalls == 5, 'a set in the same instant is built in full, so a clock that does not move never serves a stale block: ' .. builds .. '/' .. priceCalls)
ms = ms + 2000
linen.scripts.OnEnter(linen)
assert(builds == 8 and priceCalls == 6, 'after the moment the block is built again: ' .. builds .. '/' .. priceCalls)

-- Shift held, moving to a smaller stack of the same item: the count stored for the first stack is not painted; the
-- hook sees the new count and rebuilds before the frame shows, so the line reads the stack under the mouse.
local small = slotOwner(0, 4)
small.scripts.OnEnter(small)
assert(small.enters == 1 and builds == 10, 'the second stack is rebuilt once, by the setter, with its own count: ' .. small.enters .. '/' .. builds)
assert(row('Stack of 5') and not row('Stack of 20'), 'the stack under the mouse: ' .. text())
assert(row('Stack of 5'):find('vendor ' .. coins(65), 1, true), '5 x 13c: ' .. row('Stack of 5'))

-- A single item: no stack line, and with no price lines the vendor line stands alone under its switch; Shift up or
-- down over it rebuilds nothing, since the block cannot change.
local silk = slotOwner(0, 5)
silk.scripts.OnEnter(silk)
assert(not text():find('Stack of', 1, true), 'one unit has no stack')
assert(row('Vendor pays') == coins(13) and not text():find('Min buyout', 1, true), 'the vendor price alone: ' .. text())
assert(not text():find('Shift for the stack', 1, true), 'no stack, no Shift hint')
local before = builds
shift = false; ms = ms + 300; press('LSHIFT', 0)
shift = true; ms = ms + 300; press('LSHIFT', 1)
assert(builds == before, 'one unit outside the auction house: Shift rebuilds nothing: ' .. builds .. ' vs ' .. before)
EverlootDB.tooltipVendor = false
silk.scripts.OnEnter(silk)
assert(not row('Vendor pays') and not text():find('13', 1, true), 'the switch off leaves silk without the vendor line: ' .. text())
EverlootDB.tooltipVendor = nil
shift = false
linen.scripts.OnEnter(linen)
assert(row('Vendor') == coins(13) and not row('Vendor pays'), 'linen keeps its one vendor line, never two: ' .. text())
shift = true

-- A hidden tooltip forgets the count and the setter, so the next hover of another frame starts clean.
GameTooltip:Hide()
assert(GameTooltip.everlootCount == nil and GameTooltip.everlootDrawn == nil and GameTooltip.everlootSetter == nil, 'hidden: nothing kept')
before = builds
ms = ms + 300
press('LSHIFT', 0)
assert(builds == before, 'a hidden tooltip is not rebuilt: ' .. builds)

-- The game's own getter arguments, while it builds the tooltip, give the count on the first pass: no rebuild at all.
GameTooltip.processing = true
local fresh = slotOwner(0, 3)
before = builds
fresh.scripts.OnEnter(fresh)
assert(fresh.enters == 1 and builds == before + 1 and row('Stack of 20'), 'processingInfo gives the count at once, one build: ' .. text())
local merchant = { enters = 0, scripts = {} }
merchant.GetScript = function(self, name) return self.scripts[name] end
merchant.scripts.OnEnter = function(self) self.enters = self.enters + 1; GameTooltip:SetOwner(self); GameTooltip:SetMerchantItem(2) end
merchant.scripts.OnEnter(merchant)
assert(merchant.enters == 1 and row('Stack of 10'), 'a merchant row counts its quantity: ' .. text())
shift = false
merchant.scripts.OnEnter(merchant)
assert(not row('Stack of 10') and text():find('Shift for the stack', 1, true), 'Shift up: the hint stays, the line goes')

-- An item the client has not loaded: the vendor part says unknown instead of vanishing; once loaded, the total.
shift = true
local dust = slotOwner(0, 6)
dust.scripts.OnEnter(dust)
local line = row('Stack of 4')
assert(line and line:find('vendor unknown', 1, true) and line:find('AH low ' .. coins(2000), 1, true), 'unknown vendor is said: ' .. tostring(line))
ITEMS[7777] = 'Mystery Dust'
ms = ms + 2000
dust.scripts.OnEnter(dust)
line = row('Stack of 4')
assert(line and line:find('vendor ' .. coins(52), 1, true), 'loaded: 4 x 13c: ' .. tostring(line))

-- /everloot status counts the work.
local status = E:Status()
if type(status) == 'table' then status = table.concat(status, '\\n') end
assert(status:find('tooltips: %d+ builds, %d+ rebuilds this minute, last build [%d%.]+ ms'), 'status counts builds: ' .. status)

-- Re-entrancy: an OnEnter that fires the Shift event itself does not loop.
local loud = slotOwner(0, 3)
local inner = loud.scripts.OnEnter
loud.scripts.OnEnter = function(self) inner(self); press('LSHIFT', 1) end
GameTooltip.processing = false
before = builds
loud.scripts.OnEnter(loud)
assert(builds <= before + 3, 'a rerun inside a rerun is refused: ' .. (builds - before))
""")
print("tooltip stack contract PASS: a vendor line in every item tooltip under its switch; Shift over a stack adds one line with the stack's vendor, lowest-buyout and after-cut totals, rebuilt once by the recorded setter, throttled, cached for the game's rapid rebuilds, with the vendor said unknown when it is, and counted in /everloot status")
