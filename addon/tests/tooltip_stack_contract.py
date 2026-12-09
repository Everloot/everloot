"""Run with: uv run --with lupa --with jsonschema python addon/tests/tooltip_stack_contract.py

The vendor price in every item tooltip, under its own switch, and the stack totals behind Shift: hover a stack, hold
Shift, and every per-unit price reads for the whole stack, the vendor row included, with the header saying "for N". The count comes from the game's own tooltip getter while it builds the tooltip, else from the count
the setter hooks stored for the same item; a hidden tooltip forgets it. Pressing Shift rebuilds the tooltip once, by
the setter the hooks recorded, never twice within 0.2 s and never when the block would read the same; moving to
another stack of the same item with Shift held rebuilds it with that stack's count before it is painted. The price
lines are read once per build, a built block is reused for the game's own rapid rebuilds for a moment, the vendor row
says when the vendor price is unknown, a client whose tooltip names no item link still ties the count to the drawn
item, the rebuild waits a frame for the key's state, and /everloot status counts the work. Without Shift, or on a single item,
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
alt = false
IsAltKeyDown = function() return alt end
-- The client's next-frame timer, drained by hand.
timers = {}
C_Timer = { After = function(_, f) table.insert(timers, f) end }
function drain() while #timers > 0 do table.remove(timers, 1)() end end
-- Whether the tooltip can name its item's link (a client without that answers nil).
itemLinks = true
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
  if not itemLinks or not ITEMS[id] then return nil end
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
function rowStarting(prefix)
  for _, r in ipairs(GameTooltip.rows) do if r[1]:sub(1, #prefix) == prefix then return r[2] end end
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
local function press(key, down) E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', key, down); drain() end

-- A first hover without Shift: the prices and the vendor line as before, no stack line.
local linen = slotOwner(0, 3)
linen.scripts.OnEnter(linen)
assert(text():find('Min buyout', 1, true) and row('Vendor') == coins(13), 'prices with the vendor beside them: ' .. text())
assert(GameTooltip.rows[1][2]:find('per unit', 1, true), 'no Shift: the amounts are per unit: ' .. GameTooltip.rows[1][2])
assert(GameTooltip.everlootCount == 20 and GameTooltip.everlootCountFor == 2589, 'the setter hook stored the stack count for its item')
assert(builds == 1 and priceCalls == 1, 'one build, one read of the price lines: ' .. builds .. '/' .. priceCalls)
assert(GameTooltip.everlootSetter and GameTooltip.everlootSetter[1] == 'SetBagItem', 'the hook recorded the setter and its arguments')

-- Shift pressed: the tooltip is rebuilt once by the recorded setter, not by the frame's whole OnEnter, and every
-- per-unit amount now reads for the stack, the vendor row with the value it showed per unit, the header saying so.
shift = true
press('LSHIFT', 1)
assert(builds == 2 and linen.enters == 1, 'Shift rebuilds once through the setter: builds ' .. builds .. ', enters ' .. linen.enters)
assert(row('Vendor') == coins(260), 'the vendor row reads for the stack, 20 x 13c: ' .. tostring(row('Vendor')))
assert(row('  Min buyout') == coins(24000), 'the lowest buyout reads 20 x 12s: ' .. tostring(row('  Min buyout')))
assert(rowStarting('Market value') == coins(26000), 'the market value reads 20 x 13s: ' .. tostring(rowStarting('Market value')))
assert(GameTooltip.rows[1][2]:find('for 20', 1, true) and not text():find('Shift for the stack', 1, true), 'the header says the amounts are for 20: ' .. GameTooltip.rows[1][2])
assert(not text():find('Stack of', 1, true), 'no separate stack line')
assert(priceCalls == 2, 'the totals reused the build\\'s own price lines: ' .. priceCalls)
-- The same key again, or a key that is not Shift: the block already shows this state, nothing is rebuilt.
press('LSHIFT', 1)
press('LCTRL', 1)
assert(builds == 2, 'a repeated or foreign key rebuilds nothing: ' .. builds)
-- Shift released at once: the block would change, but a second rebuild within 0.2 s waits.
shift = false
press('LSHIFT', 0)
assert(builds == 2 and row('Vendor') == coins(260), 'no second rebuild within 0.2 s: ' .. builds)
ms = ms + 300
press('LSHIFT', 0)
assert(builds == 3 and row('Vendor') == coins(13) and text():find('Shift for the stack', 1, true), 'after 0.2 s the release is drawn: per unit again, the hint back: ' .. text())

-- The game's bag buttons set the tooltip again every frame: within a moment the built block is reused and the
-- price lines are not read again; after the moment they are.
shift = true
ms = ms + 300
press('LSHIFT', 1)
assert(builds == 4 and priceCalls == 4 and row('Vendor') == coins(260), 'a fresh state is built: ' .. builds .. '/' .. priceCalls)
ms = ms + 16; linen.scripts.OnEnter(linen)
ms = ms + 16; linen.scripts.OnEnter(linen)
assert(builds == 6 and priceCalls == 4 and row('Vendor') == coins(260), 'two more sets of the same tooltip on later frames reuse the block: ' .. builds .. '/' .. priceCalls)
linen.scripts.OnEnter(linen)
assert(builds == 7 and priceCalls == 5, 'a set in the same instant is built in full, so a clock that does not move never serves a stale block: ' .. builds .. '/' .. priceCalls)
ms = ms + 2000
linen.scripts.OnEnter(linen)
assert(builds == 8 and priceCalls == 6, 'after the moment the block is built again: ' .. builds .. '/' .. priceCalls)

-- Shift held, moving to a smaller stack of the same item: the count stored for the first stack is not painted; the
-- hook sees the new count and rebuilds before the frame shows, so the rows read the stack under the mouse.
local small = slotOwner(0, 4)
small.scripts.OnEnter(small)
assert(small.enters == 1 and builds == 10, 'the second stack is rebuilt once, by the setter, with its own count: ' .. small.enters .. '/' .. builds)
assert(row('Vendor') == coins(65) and GameTooltip.rows[1][2]:find('for 5', 1, true), 'the stack under the mouse, 5 x 13c: ' .. text())

-- A single item: per unit, and with no price lines the vendor line stands alone under its switch; Shift up or
-- down over it rebuilds nothing, since the block cannot change.
local silk = slotOwner(0, 5)
silk.scripts.OnEnter(silk)
assert(GameTooltip.rows[1][2]:find('per unit', 1, true), 'one unit stays per unit: ' .. GameTooltip.rows[1][2])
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
assert(fresh.enters == 1 and builds == before + 1 and row('Vendor') == coins(260), 'processingInfo gives the count at once, one build: ' .. text())
local merchant = { enters = 0, scripts = {} }
merchant.GetScript = function(self, name) return self.scripts[name] end
merchant.scripts.OnEnter = function(self) self.enters = self.enters + 1; GameTooltip:SetOwner(self); GameTooltip:SetMerchantItem(2) end
merchant.scripts.OnEnter(merchant)
assert(merchant.enters == 1 and row('Vendor') == coins(130), 'a merchant row counts its quantity, 10 x 13c: ' .. text())
shift = false
merchant.scripts.OnEnter(merchant)
assert(row('Vendor') == coins(13) and text():find('Shift for the stack', 1, true), 'Shift up: per unit, the hint back: ' .. text())

-- An item the client has not loaded: the vendor row says unknown instead of vanishing; once loaded, the total.
shift = true
local dust = slotOwner(0, 6)
dust.scripts.OnEnter(dust)
assert(row('Vendor pays') and row('Vendor pays'):find('unknown', 1, true), 'unknown vendor is said: ' .. text())
assert(row('  Min buyout') == coins(2000), 'the buyout still reads 4 x 5s: ' .. tostring(row('  Min buyout')))
ITEMS[7777] = 'Mystery Dust'
ms = ms + 2000
dust.scripts.OnEnter(dust)
assert(row('Vendor') == coins(52), 'loaded: 4 x 13c: ' .. tostring(row('Vendor')))

-- A client whose tooltip names no item link: the hook still ties the count to the item the block was just drawn
-- for, so Shift finds the stack. The rebuild waits for the next frame, when the key's state has reached the client.
itemLinks = false
GameTooltip:Hide()
shift = false
GameTooltip.processing = false
local blind = slotOwner(0, 3)
blind.scripts.OnEnter(blind)
assert(GameTooltip.everlootCountFor == 2589 and GameTooltip.everlootCount == 20, 'the count is tied to the drawn item without a link: ' .. tostring(GameTooltip.everlootCountFor))
before = builds
shift = true; ms = ms + 300
E.TooltipKeysFrame.onEvent(nil, 'MODIFIER_STATE_CHANGED', 'LSHIFT', 1)
assert(builds == before, 'the rebuild waits for the next frame: ' .. builds .. ' vs ' .. before)
drain()
assert(builds == before + 1 and row('Vendor') == coins(260), 'then the totals appear: ' .. text())
shift = false; ms = ms + 300; press('LSHIFT', 0)
assert(row('Vendor') == coins(13), 'and go on release: ' .. text())
itemLinks = true

-- /everloot status counts the work.
local status = E:Status()
if type(status) == 'table' then status = table.concat(status, '\\n') end
assert(status:find('tooltips: %d+ builds, %d+ rebuilds this minute, last build [%d%.]+ ms'), 'status counts builds: ' .. status)

-- Alt: the full detail while the Detail setting is Compact. Without Alt the block is short and the header offers it;
-- Alt pressed rebuilds once with every section; released, the short block comes back. Full needs no Alt; Off stays off.
GameTooltip:Hide()
shift = false; alt = false
GameTooltip.processing = false
EverlootDB.tooltip = 'compact'
ms = ms + 2000
local short = slotOwner(0, 3)
short.scripts.OnEnter(short)
assert(not text():find('Min buyout', 1, true) and GameTooltip.rows[1][2]:find('Alt for full', 1, true), 'compact: no buyout line, the header offers Alt: ' .. text())
before = builds
alt = true; ms = ms + 300
press('LALT', 1)
assert(builds == before + 1 and text():find('Min buyout', 1, true) and not text():find('Alt for full', 1, true), 'Alt rebuilds once with the full detail: ' .. text())
press('LALT', 1)
assert(builds == before + 1, 'the same state again rebuilds nothing: ' .. builds)
alt = false; ms = ms + 300
press('LALT', 0)
assert(builds == before + 2 and not text():find('Min buyout', 1, true) and text():find('Alt for full', 1, true), 'released: the short block is back: ' .. text())
EverlootDB.tooltip = 'full'
GameTooltip:Hide(); ms = ms + 2000
short.scripts.OnEnter(short)
assert(not text():find('Alt for full', 1, true), 'full: no Alt hint: ' .. text())
before = builds
alt = true; ms = ms + 300
press('LALT', 1)
assert(builds == before, 'Alt over a full block rebuilds nothing: ' .. builds)
alt = false; ms = ms + 300; press('LALT', 0)
assert(builds == before, 'nor its release: ' .. builds)
EverlootDB.tooltip = 'off'
GameTooltip:Hide(); ms = ms + 2000
alt = true
short.scripts.OnEnter(short)
assert(not text():find('Vendor', 1, true) and not text():find('Min buyout', 1, true), 'off stays off with Alt held: ' .. text())
alt = false
EverlootDB.tooltip = 'full'
GameTooltip:Hide(); ms = ms + 2000

-- Re-entrancy: an OnEnter that fires the Shift event itself does not loop.
local loud = slotOwner(0, 3)
local inner = loud.scripts.OnEnter
loud.scripts.OnEnter = function(self) inner(self); press('LSHIFT', 1) end
GameTooltip.processing = false
before = builds
loud.scripts.OnEnter(loud)
assert(builds <= before + 3, 'a rerun inside a rerun is refused: ' .. (builds - before))

-- The one-time writ pilot: Golden Scale Gauntlets writ 264078 starts quest 94278, and Blizzard made writs one-time on
-- 2026-12-08. Hovering that item adds one status line for this character, read live on every hover (never from the
-- cached price block, never saved). Complete, active, nothing recorded and unknown are four different lines, and
-- "nothing recorded" never claims the character is eligible: the pre-hotfix completion migration is unverified.
local WRIT, QUEST = 264078, 94278
bagItems['0:7'] = { id = WRIT, count = 1 }
local pdata = data .. ';' .. WRIT .. ',50000,40000,45000,5,' .. today .. ',3'
EverlootPricesDB = { realms = { ['forever|alliance'] = { data = pdata, sum = E.Adler32(pdata), dataAsOf = today .. 'T00:00:00Z' } } }
E:ResetPrices()
local function shape(t, seen)
  if type(t) ~= 'table' then return tostring(t) end
  local keys = {}
  for k, v in pairs(t) do keys[#keys + 1] = tostring(k) .. '=' .. shape(v) end
  table.sort(keys)
  return '{' .. table.concat(keys, ',') .. '}'
end
local saved = shape(EverlootDB)
questCalls = {}
questFlag, questActive = false, false
local function installQuestLog()
  C_QuestLog = {
    IsQuestFlaggedCompleted = function(id) table.insert(questCalls, 'done:' .. id); return questFlag end,
    IsOnQuest = function(id) table.insert(questCalls, 'on:' .. id); return questActive end,
  }
end
installQuestLog()
EverlootDB.tooltip = 'full'
GameTooltip.processing = false
GameTooltip:Hide(); ms = ms + 2000
local writ = slotOwner(0, 7)
local function hoverAgain() ms = ms + 16; writ.scripts.OnEnter(writ) end
local function onlyWritStatus(expected)
  local n, lower = 0, text():lower()
  for _, phrase in ipairs({ 'completed on this character', 'in your log', 'no completion recorded', 'completion unknown' }) do
    if lower:find(phrase, 1, true) then n = n + 1 end
  end
  assert(n == 1 and lower:find(expected, 1, true) and select(2, lower:gsub('one%-time writ', '')) == 1,
    'exactly one writ status, "' .. expected .. '": ' .. text())
end

-- Nothing recorded: said as that, beside the shared header and the price rows, with no eligibility claim.
writ.scripts.OnEnter(writ)
onlyWritStatus('no completion recorded')
assert(text():find('Everloot', 1, true) and text():find('Min buyout', 1, true), 'the shared header and the price rows stay: ' .. text())
assert(not text():lower():find('eligible', 1, true) and not text():lower():find('can accept', 1, true) and not text():lower():find('available', 1, true),
  'no eligibility claim: ' .. text())
drain()
hoverAgain()
local pricedAt = priceCalls

-- The block is now cached; the next hovers are later frames of the same tooltip. The status still follows the quest,
-- and the price lines are not read again, so no price invalidation is needed for it.
questFlag = true
hoverAgain()
onlyWritStatus('completed on this character')
assert(priceCalls == pricedAt and text():find('Min buyout', 1, true), 'the cached price block served the hover, the status was read live: ' .. priceCalls .. '/' .. pricedAt)
questFlag, questActive = false, true
hoverAgain()
onlyWritStatus('in your log')
assert(priceCalls == pricedAt, 'still the cached block: ' .. priceCalls)
questActive = false
hoverAgain()
onlyWritStatus('no completion recorded')
assert(priceCalls == pricedAt, 'and back to nothing recorded, still the cached block: ' .. priceCalls)

-- An answer that is not an explicit boolean is unknown, never "nothing recorded": the API missing, absent from
-- C_QuestLog, nil, erroring, or a value the client will not let an addon read.
questFlag = nil
hoverAgain()
onlyWritStatus('completion unknown')
questFlag = false
C_QuestLog.IsQuestFlaggedCompleted = function() error('taint') end
hoverAgain()
onlyWritStatus('completion unknown')
assert(text():find('Min buyout', 1, true), 'an erroring quest call leaves the price rows: ' .. text())
installQuestLog()
issecretvalue = function(v) return v == 'secret' end
questFlag = 'secret'
hoverAgain()
onlyWritStatus('completion unknown')
issecretvalue = nil
questFlag = false
C_QuestLog = {}
hoverAgain()
onlyWritStatus('completion unknown')
C_QuestLog = nil
hoverAgain()
onlyWritStatus('completion unknown')
-- An active quest is shown even while the completion flag is unknown.
installQuestLog()
questFlag, questActive = nil, true
hoverAgain()
onlyWritStatus('in your log')
questFlag, questActive = false, false

-- Only the mapped item is asked about, and only its own quest: another item never touches the quest log.
questCalls = {}
GameTooltip:Hide(); ms = ms + 2000
local other = slotOwner(0, 3)
other.scripts.OnEnter(other)
assert(#questCalls == 0 and not text():find('writ', 1, true), 'another item asks nothing and says nothing about writs: ' .. text())
writ.scripts.OnEnter(writ)
assert(#questCalls > 0, 'the writ asks the quest log')
for _, call in ipairs(questCalls) do assert(call:find(':' .. QUEST, 1, true) and call:sub(-#tostring(QUEST)) == tostring(QUEST), 'only quest ' .. QUEST .. ' is asked about: ' .. call) end

-- The Compact detail keeps the line and the header; Details Off shows nothing and asks nothing.
EverlootDB.tooltip = 'compact'
questCalls = {}
GameTooltip:Hide(); ms = ms + 2000
writ.scripts.OnEnter(writ)
onlyWritStatus('no completion recorded')
assert(text():find('Everloot', 1, true) and text():find('Alt for full', 1, true), 'compact keeps the shared header and its Alt hint: ' .. text())
-- The auction house's compact tooltip is the same path with the market open.
local hadMarket, hadOpen = E.AuctionMarket, E.auctionHouseOpen
E.AuctionMarket = { SourceCounts = function() return { npc = 0, vendor = 0, object = 0 } end }
E.auctionHouseOpen = true
EverlootDB.tooltip = 'full'
GameTooltip:Hide(); ms = ms + 2000
writ.scripts.OnEnter(writ)
onlyWritStatus('no completion recorded')
assert(text():find('Alt for full', 1, true), 'the auction house block is the compact one: ' .. text())
questFlag = true
hoverAgain()
onlyWritStatus('completed on this character')
E.AuctionMarket, E.auctionHouseOpen = hadMarket, hadOpen
questFlag = false
EverlootDB.tooltip = 'off'
questCalls = {}
GameTooltip:Hide(); ms = ms + 2000
writ.scripts.OnEnter(writ)
assert(#GameTooltip.lines == 0 and #questCalls == 0, 'Details Off adds nothing and asks nothing: ' .. text() .. '/' .. #questCalls)
EverlootDB.tooltip = 'full'
GameTooltip:Hide(); ms = ms + 2000

-- Nothing about the writ is saved, and it queued no work.
assert(shape(EverlootDB) == saved, 'no new saved field: ' .. shape(EverlootDB))
assert(#timers == 0, 'no timer or request was started')
""")
print("tooltip stack contract PASS: a one-time writ status read live on hover for the mapped item only; a vendor line in every item tooltip under its switch; Shift over a stack turns every per-unit price into the stack's total with the header saying for N, rebuilt once by the recorded setter on the next frame, throttled, cached for the game's rapid rebuilds, the vendor said unknown when it is, the count tied to the drawn item without a link, and counted in /everloot status")
