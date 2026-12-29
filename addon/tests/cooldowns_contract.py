"""Profession cooldowns survive character changes and never turn unreadable values into Ready."""
from pathlib import Path
from window_world import fresh

API = """
MinimapCluster = CreateFrame('Frame', nil, UIParent)
UnitName = function() return 'Balbic', 'Morning Star' end
SetPortraitTexture = function(texture, unit) texture.portraitUnit = unit end
CLASS_ICON_TCOORDS = { SHAMAN = { 0.5, 0.75, 0.25, 0.5 } }
guid = 'Player-1-0001'
UnitGUID = function() return guid end
GetServerTime = function() return now end
GetTime = function() return 500 end
combat = false
InCombatLockdown = function() return combat end
known = { [17187] = true, [17559] = true }
IsPlayerSpell = function(id) return known[id] == true end
function cooldown(start, duration)
  return { startTime = start, duration = duration, isEnabled = true, modRate = 1 }
end
spells = { [17187] = cooldown(490, 600), [17559] = cooldown(490, 900) }
names = { [17187] = 'Transmute: Arcanite', [17559] = 'Transmute: Fire to Earth', [18560] = 'Mooncloth' }
C_Spell = { GetSpellCooldown = function(id) return spells[id] end, GetSpellName = function(id) return names[id] end }
bagCount, bankCount = 1, 0
C_Item = { GetItemCount = function(_, includeBank) return bagCount + (includeBank and bankCount or 0) end }
shaker = { 0, 0, 1 }
C_Container = { GetItemCooldown = function() return shaker[1], shaker[2], shaker[3] end }
"""

MODULE = "modules/cooldowns.lua"
FILES = ("modules/recipe_cooldown_data.lua", MODULE)
toc = (Path(__file__).parents[1] / "Everloot.toc").read_text(encoding="utf-8")
assert toc.index("modules\\recipe_cooldown_data.lua") < toc.index("modules\\cooldowns.lua")
assert toc.index(MODULE.replace("/", "\\")) < toc.index("modules\\view_professions.lua")

lua = fresh("{ installId = 'cooldown-test' }", API, extra=FILES)
lua.execute("""
local E = Everloot
local me = E.CharacterKey()
local function sample(event)
  fire(event or 'SPELL_UPDATE_COOLDOWN')
  drain()
end
local function entry(label, character)
  for _, row in ipairs(E.Cooldowns.Rows()) do
    if row.name == label and row.key == (character or me) then return row end
  end
end

local tracker = E.Cooldowns.tracker
function tracker.panel:SetHeight(height) self.height = height end
sample('PLAYER_ENTERING_WORLD')
assert(EverlootDB.professionCooldowns[E.CharacterKey()][17187].reportedAt == GetServerTime(), 'the saved timer records when it was read')
assert(#E.Cooldowns.Rows() == 3, 'each learned transmute has a separate row')
assert(entry('Transmute: Arcanite').remaining == 590)
assert(entry('Transmute: Fire to Earth').remaining == 890)
assert(entry('Salt Shaker').state == 'ready')
for _, rows in pairs(EverlootDB.records) do
  for _, row in ipairs(rows) do
    assert(not row.readyAt, 'cooldowns never enter upload records')
  end
end
local U = E.Window
assert(tracker and tracker.panel.shown and tracker.panel.parent == UIParent, 'tracker lives outside Everloot')
assert(tracker.panel.point[2] == MinimapCluster, 'tracker starts below the minimap')
assert(tracker.panel.height == 20 + 21 and not tracker.rows[1].shown and tracker.summary.shown, 'the tracker starts as a title and one line')
assert(tracker.summary.character.text == 'Balbic Morning Star', 'use the full character name')
assert(tracker.summary.name.text == 'Arcanite' and tracker.summary.status.text == '10m')
assert(tracker.summary.character.color[2] == RAID_CLASS_COLORS.SHAMAN.g)
assert(tracker.summary.icon.portraitUnit == 'player')
-- The panel: Everloot's surface with the bronze tooltip border, a title row with the collapse arrow.
assert(tracker.titleText.text == 'Cooldowns' and tracker.arrow.text == '▸', 'a titled panel with a collapse arrow')
assert(tracker.panel.template == 'BackdropTemplate' and tracker.panel.backdrop.edgeFile:find('UI-Tooltip-Border', 1, true), 'the bronze tooltip border the yard badge uses')
assert(tracker.panel.border[1] == U.COLORS.bronze[1] and tracker.panel.border[2] == U.COLORS.bronze[2], 'the border is tinted bronze')
assert(tracker.panel.width == 220, 'short names keep the panel at its narrowest: ' .. tostring(tracker.panel.width))
tracker.summary.scripts.OnClick()
assert(not tracker.summary.shown and tracker.arrow.text == '▾', 'expanded: the preview line gives way to the groups')
assert(tracker.rows[1].shown and tracker.rows[1].kind == 'header' and tracker.rows[1].name.text == 'Balbic Morning Star', 'one header per character, the character once')
assert(tracker.rows[1].icon.portraitUnit == 'player' and not tracker.rows[1].status.shown, 'the header carries the portrait and no state')
assert(tracker.rows[2].kind == 'recipe' and tracker.rows[2].name.text == 'Arcanite' and tracker.rows[2].status.text == '10m', 'recipes under it, soonest first, short names')
assert(tracker.rows[2].status.color[2] == U.COLORS.muted[2], 'a countdown is muted')
assert(tracker.rows[2].icon.path:find('INV_Misc_Book_09', 1, true), 'no spell texture in this world: the book icon')
assert(tracker.rows[3].name.text == 'Fire to Earth' and tracker.rows[4].name.text == 'Salt Shaker' and tracker.rows[4].status.text == 'Ready')
assert(tracker.rows[4].status.color[2] == U.COLORS.accent[2], 'Ready is lit')
assert(not tracker.rows[5].shown and tracker.panel.height == 20 + 4 * 21 and not tracker.page.shown, 'four lines, no pager')
local headers = 0
for _, line in ipairs(tracker.rows) do if line.shown and line.kind == 'header' then headers = headers + 1 end end
assert(headers == 1, 'one character, one header')
tracker.title.scripts.OnClick()
assert(tracker.panel.height == 20 + 21 and not tracker.rows[1].shown and tracker.summary.shown, 'the panel collapses again')
assert(U.Open('professions'))
local p = U.frame.professions
-- The tracker's switch sits on the Cooldowns page, above the list of the same cooldowns.
assert(p.mode == 'list' and not p.cooldowns.page.shown, 'the cards open first')
p.sections.cooldowns.scripts.OnClick()
assert(p.cooldowns.page.shown and p.trackerRow.shown and p.trackerLabel.text == 'Cooldown tracker', 'the control is labelled')
assert(p.trackerRow.point[1] == 'TOPLEFT' and p.trackerRow.point[3] == 0 and p.trackerRow.height == 20, 'it sits above the list')
assert(p.trackerButton.text == 'Hide', 'a shown tracker offers to hide: ' .. tostring(p.trackerButton.text))
p.trackerButton.scripts.OnClick()
assert(not tracker.panel.shown and EverlootDB.professionTrackerShown == false, 'toggle hides the tracker')
assert(p.trackerButton.text == 'Show', 'a hidden tracker offers to show')
-- The page lists what the tracker lists: the same character, cooldowns, order and states.
local lines = p.cooldowns.lines
assert(lines[1].name.text == 'Balbic Morning Star' and not lines[1].state.shown and not lines[1].icon.shown)
for i = 2, 4 do
  local row = Everloot.Cooldowns.Rows()[i - 1]
  assert(lines[i].name.text == row.name and lines[i].state.text == tracker.rows[i].status.text and lines[i].icon.shown, lines[i].name.text)
end
assert(lines[2].name.text == 'Transmute: Arcanite', 'the page has room for the whole name')
assert(lines[2].state.color[2] == U.COLORS.muted[2] and lines[4].state.color[2] == U.COLORS.accent[2])
p.trackerButton.scripts.OnClick()
assert(tracker.panel.shown and EverlootDB.professionTrackerShown == true, 'toggle reopens the tracker')
assert(p.trackerButton.text == 'Hide', 'the label follows the tracker back')
p.sections.gold.scripts.OnClick()
assert(p.mode == 'crafting' and not p.cooldowns.page.shown)
p.sections.level.scripts.OnClick()
assert(p.mode == 'list' and not p.cooldowns.page.shown)
-- `/everloot tracker` is the command path to the same toggle, for players who do not find the button.
SlashCmdList.EVERLOOT('tracker off')
assert(not tracker.panel.shown and EverlootDB.professionTrackerShown == false, '/everloot tracker off hides the panel')
assert(said('hidden'), 'the command says what it did')
SlashCmdList.EVERLOOT('tracker')
assert(tracker.panel.shown and EverlootDB.professionTrackerShown == true, 'a bare /everloot tracker toggles it back')
assert(said('under the minimap'), 'the command says where the panel is')
SlashCmdList.EVERLOOT('tracker on')
assert(tracker.panel.shown and said('already shown'), 'on while shown changes nothing and says so')
-- The button lives inside the Everloot window (strata HIGH): the panel it shows must not open behind that window.
assert(tracker.panel.strata == 'HIGH', 'the tracker shares the window strata: ' .. tostring(tracker.panel.strata))
assert(tracker.panel.level and tracker.panel.level > U.frame:GetFrameLevel(), 'shown from the button, the tracker sits above the window')
U.frame:Hide()
assert(tracker.panel.shown, 'closing the main window leaves the tracker visible')
tracker.panel.GetRight = function() return 1800 end
tracker.panel.GetTop = function() return 800 end
for _, frame in ipairs(created) do
  if frame.parent == tracker.panel and frame.scripts.OnDragStop then frame.scripts.OnDragStop() end
end
assert(EverlootDB.professionTrackerPosition.x == -120 and EverlootDB.professionTrackerPosition.y == -280)
assert(tracker.panel.point[2] == UIParent, 'a manual position overrides the minimap anchor')
assert(8 + p.footer.width <= 604 + p.listButton.point[2] - p.listButton.width, 'all buttons clear the footer')

local secret = {}
SECRET[secret] = true
spells[17187] = cooldown(secret, 600)
sample()
assert(entry('Transmute: Arcanite').state == 'unknown', 'unreadable only affects that recipe')
assert(entry('Transmute: Fire to Earth').remaining == 890)
spells[17187] = cooldown(490, 600)
sample()
assert(entry('Transmute: Arcanite').remaining == 590)
spells[17187] = cooldown(490, 999999999)
sample()
assert(entry('Transmute: Arcanite').state == 'unknown', 'an implausible duration cannot become Ready')
spells[17187] = cooldown(490, 600)

combat = true
spells[17559] = cooldown(500, 2000)
sample()
assert(entry('Transmute: Fire to Earth').state == 'unknown', 'current reads are deferred in combat')
combat = false
sample('PLAYER_REGEN_ENABLED')
assert(entry('Transmute: Fire to Earth').remaining == 2000)

-- The Salt Shaker (#1929). In the bags, its timer is read from the item's cooldown on every scan.
shaker = { 450, 3600, 1 }
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'cooling' and entry('Salt Shaker').remaining == 3550, 'a shaker in the bags refreshes its timer')
shaker = { 0, 0, 1 }
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'ready', 'and reads Ready once the item is ready')
shaker = { 450, 3600, 1 }
sample('BAG_UPDATE_COOLDOWN')
-- Put in the bank: the bags count 0, the bank count says where it is, and the timer stays.
bagCount, bankCount = 0, 1
sample('BAG_UPDATE_DELAYED')
assert(entry('Salt Shaker') and entry('Salt Shaker').remaining == 3550, 'a shaker in the bank keeps its timer')
-- The bank closed and its contents not known to the client: 0 everywhere is unknown, never gone.
bankCount = 0
sample('BAG_UPDATE_DELAYED')
assert(entry('Salt Shaker') and entry('Salt Shaker').remaining == 3550, 'a count of 0 with the bank closed keeps the timer')
now = now + 3550
assert(entry('Salt Shaker').state == 'ready', 'the kept timer runs out on its own')
now = now - 3550
-- With the bank open and no shaker in the bags or the bank, it is gone.
fire('BANKFRAME_OPENED')
drain()
assert(not entry('Salt Shaker'), 'the bank open and no shaker anywhere clears the timer')
fire('BANKFRAME_CLOSED')
bagCount = 1
shaker = { 0, 0, 1 }
sample('BAG_UPDATE_DELAYED')
assert(entry('Salt Shaker').state == 'ready')

-- A row this file cannot read is left out and the rest of the tracker still draws (#1929).
EverlootDB.professionCooldowns[me][4242] = { name = 42, readyAt = now + 60 }
EverlootDB.professionCooldowns[me][4243] = { name = { 'broken' }, readyAt = now + 60 }
assert(#E.Cooldowns.Rows() == 3, 'the two rows without a readable name are skipped')
tracker.panel.scripts.OnUpdate(tracker.panel, 1)
assert(tracker.summary.name.text == 'Arcanite', 'the tracker still paints its other rows')
EverlootDB.professionCooldowns[me][4242], EverlootDB.professionCooldowns[me][4243] = nil, nil

-- Damaged saved data next to healthy timers: a timer that is not a table, and roster entries the roster cannot
-- sort. The refresh still reads the healthy recipe's new time and the tracker still draws (#1929 review).
EverlootDB.professionCooldowns[me][4244] = true
EverlootDB.roster['Broken-Forever'] = { name = { 'not text' }, realm = 'Forever' }
EverlootDB.roster['Flag-Forever'] = true
spells[17559] = cooldown(500, 2500)
sample('SPELL_UPDATE_COOLDOWN')
assert(entry('Transmute: Fire to Earth').remaining == 2500, 'a healthy timer refreshes beside an unreadable one')
assert(EverlootDB.professionCooldowns[me][4244] == nil, 'the unreadable timer is dropped')
tracker.panel.scripts.OnUpdate(tracker.panel, 1)
assert(tracker.summary.name.text == 'Arcanite', 'the tracker still paints beside a damaged roster')
EverlootDB.roster['Broken-Forever'], EverlootDB.roster['Flag-Forever'] = nil, nil
spells[17559] = cooldown(500, 2000)
sample()

-- A module that raises an error on the shared event frame ahead of the tracker does not stop it (#1929).
table.insert(Everloot.frame.hooks, 1, function() error('another module broke') end)
expectErrors = true
shaker = { 450, 3600, 1 }
sample('BAG_UPDATE_COOLDOWN')
expectErrors = false
table.remove(Everloot.frame.hooks, 1)
assert(#fireErrors == 1, 'the broken module did raise')
assert(entry('Salt Shaker').state == 'cooling', 'the tracker still read the event')
shaker = { 0, 0, 1 }
sample('BAG_UPDATE_COOLDOWN')

-- Dedicated Study, the Legacy perk that raises the lowest tradeskill once a day: not a recipe of any trade skill,
-- so the client's recipe list never names it. It is read like a known spell and shown only to a character who has it.
assert(not entry('Dedicated Study'), 'a character without the perk has no row')
known[1225469] = true
names[1225469] = 'Dedicated Study'
spells[1225469] = cooldown(490, 82800)
sample('SPELLS_CHANGED')
assert(entry('Dedicated Study') and entry('Dedicated Study').remaining == 82790, 'the perk counts down like a recipe')
assert(entry('Dedicated Study').state == 'cooling')
spells[1225469] = cooldown(0, 0)
sample()
assert(entry('Dedicated Study').state == 'ready', 'a finished perk cooldown reads Ready')
known[1225469] = nil
sample('SPELLS_CHANGED')
assert(not entry('Dedicated Study'), 'a character who no longer has the perk loses the row')
spells[1225469] = nil

-- The Salt Shaker's multi-day cooldown (#1932). A 3-day cooldown in the bags reads its time.
shaker = { 450, 3 * 86400, 1 }
C_Container.GetItemCooldown = function() return shaker[1], shaker[2], shaker[3] end
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'cooling' and entry('Salt Shaker').remaining == 450 + 3 * 86400 - 500, 'a 3-day shaker cooldown shows its time')
-- An inconclusive read (start after GetTime()) keeps the known time that is still running.
shaker = { 600, 3 * 86400, 1 }
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'cooling' and entry('Salt Shaker').remaining == 450 + 3 * 86400 - 500, 'an inconclusive read keeps the known time: ' .. tostring(entry('Salt Shaker').state))
-- A timer saved as Unknown by an older build, with a known time still ahead, shows that time again.
EverlootDB.professionCooldowns[me].saltShaker.unknown = true
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'cooling', 'a saved time still ahead is shown again')
-- The kept time passing with no new read: a redraw alone says Unknown, not Ready.
now = now + 3 * 86400
tracker.panel.scripts.OnUpdate(tracker.panel, 1)
assert(entry('Salt Shaker').state == 'unknown', 'a kept time that passed without a read is Unknown: ' .. tostring(entry('Salt Shaker').state))
-- A successful read of a ready item still says Ready.
shaker = { 0, 0, 1 }
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'ready', 'a ready read after the kept time shows Ready')
shaker = { 600, 3 * 86400, 1 }
now = now - 3 * 86400
-- Once the known time has run out, an inconclusive read says Unknown, never Ready.
now = now + 3 * 86400
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'unknown', 'a run-out time with an inconclusive read is Unknown')
now = now - 3 * 86400
-- With no earlier timer, an inconclusive read still says Unknown.
EverlootDB.professionCooldowns[me].saltShaker = nil
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'unknown', 'no known time and an inconclusive read is Unknown')
shaker = { 0, 0, 1 }
sample('BAG_UPDATE_COOLDOWN')
assert(entry('Salt Shaker').state == 'ready')
names[1225469] = nil

-- The trade skill list is authoritative and can discover a third recipe without spellbook support.
local newRecipe = 987654
local recipeSeconds = { [17187] = 1200, [17559] = 2000, [newRecipe] = 3000 }
local recipeNames = { [17187] = names[17187], [17559] = names[17559], [newRecipe] = 'Another learned craft' }
C_TradeSkillUI = {
  GetAllRecipeIDs = function() return {17187, 17559, newRecipe, 42} end,
  GetRecipeInfo = function(id) return { name = recipeNames[id] or 'Unlearned', learned = id ~= 42 } end,
  GetRecipeCooldown = function(id) return recipeSeconds[id] or 5000 end,
}
sample('TRADE_SKILL_SHOW')
assert(entry(names[17187]).remaining == 1200 and entry(names[17559]).remaining == 2000)
assert(entry('Another learned craft').remaining == 3000 and not entry('Unlearned'))
assert(#E.Cooldowns.Rows() == 4, 'spell and profession reads for one recipe do not duplicate it')
sample('TRADE_SKILL_CLOSE')
sample()
assert(entry(names[17187]).remaining == 1200, 'a conflicting spell read does not erase a live recipe timer')
assert(entry('Another learned craft').remaining == 3000, 'recipes outside the built-in list survive a spell scan')

-- Capture the actual saved rows for a fresh Lua VM below.
reloadFixture = string.format([[{ installId = 'cooldown-test',
  roster = { ['%s'] = { name = 'Samplechar', realm = 'Forever' } },
  professionCooldowns = { ['%s'] = {
    [17559] = { readyAt = %d, name = 'Transmute: Fire to Earth' },
    [987654] = { readyAt = %d, name = 'Another learned craft', fromRecipe = true },
    transmute = { readyAt = 99999999 }
  } },
  professionTrackerPosition = { x = %d, y = %d }, professionTrackerShown = false,
}]], me, me, EverlootDB.professionCooldowns[me][17559].readyAt,
  EverlootDB.professionCooldowns[me][newRecipe].readyAt,
  EverlootDB.professionTrackerPosition.x, EverlootDB.professionTrackerPosition.y)

guid = 'Player-1-0002'
known = { [18560] = true }
spells[18560] = cooldown(0, 0)
sample('PLAYER_ENTERING_WORLD')
assert(entry('Mooncloth', E.CharacterKey()).state == 'ready', 'same name, different character')
assert(entry('Transmute: Fire to Earth').remaining == 2000, 'the alt never replaces the other character timer')
assert(tracker.summary.name.text == 'Mooncloth', 'collapsed view prioritizes the current character')
assert(tracker.panel.width > 220 and tracker.panel.width <= 320, 'a long recipe name widens the panel, up to a limit: ' .. tostring(tracker.panel.width))
tracker.summary.scripts.OnClick()
local headers, alt = 0, nil
for _, line in ipairs(tracker.rows) do
  if line.shown and line.kind == 'header' then
    headers = headers + 1
    if headers == 2 then alt = line end
  end
end
assert(headers == 2, 'two characters, two headers: ' .. headers)
assert(tracker.rows[1].kind == 'header' and tracker.rows[2].name.text == 'Mooncloth', 'the current character comes first')
assert(alt and alt.icon.path:find('CharacterCreate%-Classes'), 'offline alts use class icons')
assert(entry('Another learned craft').remaining == 3000, 'the third recipe is visible from another character')
tracker.title.scripts.OnClick()
now = now + 2001
assert(entry('Transmute: Fire to Earth').state == 'ready', 'the server timestamp elapses while the character is offline')
E.Roster.Forget(me)
assert(not entry('Transmute: Fire to Earth'), 'forgetting a character removes its timers')

EverlootDB.toggles.roster = false
sample()
tracker.panel.scripts.OnUpdate(tracker.panel, 1)
assert(#E.Cooldowns.Rows() == 0, 'the roster option also controls cooldown reads and display')
assert(not tracker.panel.shown)
""")

reloaded = fresh(lua.globals().reloadFixture, API, extra=FILES)
reloaded.execute("""
guid = 'Player-1-0002'
known = { [18560] = true }
bagCount = 0
spells[18560] = cooldown(0, 0)
fire('PLAYER_ENTERING_WORLD')
drain()
local rows = Everloot.Cooldowns.Rows()
assert(#rows == 3 and rows[1].name == 'Transmute: Fire to Earth' and rows[1].remaining == 2000)
assert(rows[2].name == 'Another learned craft' and rows[2].remaining == 3000)
assert(rows[3].name == 'Mooncloth', 'old aggregate does not display a phantom timer')
local panel = Everloot.Cooldowns.tracker.panel
assert(not panel.shown and panel.point[4] == -120 and panel.point[5] == -280, 'visibility and position survive reload')
now = now + 2001
assert(Everloot.Cooldowns.Rows()[3].state == 'ready')
""")

print("Profession cooldown contract PASS")
