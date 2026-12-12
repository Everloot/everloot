-- Class training (#1937, phase 1 of #1935). At a class trainer's window this remembers what the trainer lists, in
-- EverlootDB.classTraining[<class file name>]: plain saved state shared by this account's characters of that class,
-- never a record kind and never uploaded. After a level-up (once combat ends) a small window lists the remembered
-- skills this character can now train and does not know, their total cost and the trainer last seen.
-- Only what this player's own characters saw at a trainer: nothing comes from outside the game.
-- Read-only: it never targets, moves, casts, trains or buys, never changes the trainer window's filters and never
-- touches the action bars. Profession recipes stay with professions.lua.
--
-- Client calls (all guarded):
--   GetNumTrainerServices, GetTrainerServiceInfo (name, serviceType, texture, reqLevel, subText, category; the order
--   Forever's trainer window reads, docs/2026-10-18-addon-0.3.2-beta-checklist.md), GetTrainerServiceSkillReq,
--   GetTrainerServiceCost, GetTrainerServiceLevelReq (when the client has it), C_Trainer.GetTrainerType (when the
--   client has it; only General counts, so pet trainers are skipped), IsTradeskillTrainer,
--   E.TrainerServiceIdentity (professions.lua), IsPlayerSpell / C_SpellBook.IsSpellKnown / IsSpellKnown.

local E = Everloot
local T = {}
E.ClassTraining = T

local SWITCH = "class_training"
local MAX_SERVICES = 500
local LIST_WIDTH = 310
T.NO_DATA = "Visit your class trainer once and Everloot will remember what they teach."
local STATUSES = { available = true, unavailable = true, used = true }

local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d, e = pcall(fn, ...)
  if not ok then return nil end
  return E.Readable(a), E.Readable(b), E.Readable(c), E.Readable(d), E.Readable(e)
end

local function whole(n)
  return type(n) == "number" and n >= 0 and n <= 9007199254740991 and n == math.floor(n)
end

local function words(value, max)
  return type(value) == "string" and value ~= "" and #value <= max and value or nil
end

local function playerClass()
  local _, class = read(UnitClass, "player")
  return words(class, 40)
end

--- The remembered list for a class file name (this character's when nil): { trainer = {...}, spells = { [id] = {...} } }.
function T.Data(class)
  class = class or playerClass()
  local all = EverlootDB and EverlootDB.classTraining
  return class and type(all) == "table" and all[class] or nil
end

local function requiredLevel(index, infoLevel)
  local level = read(GetTrainerServiceLevelReq, index)
  if whole(level) then return level end
  return whole(infoLevel) and infoLevel or nil
end

--- True only when the client confirms the open window is a class trainer. A pet or profession trainer, and a
--- classification call that fails, both count as "not confirmed": nothing is stored then.
--- Forever's own trainer window asks C_Trainer.GetTrainerType (Enum.TrainerType: General 0, Tradeskills 2, Pet 3).
local function classTrainer()
  local api = type(C_Trainer) == "table" and C_Trainer.GetTrainerType
  if type(api) == "function" then
    local ok, kind = pcall(api)
    if not ok then return false end
    kind = E.Readable(kind)
    local types = type(Enum) == "table" and Enum.TrainerType
    local general = type(types) == "table" and types.General or 0
    if kind ~= general then return false end
  end
  if type(IsTradeskillTrainer) ~= "function" then return false end
  local ok, trade = pcall(IsTradeskillTrainer)
  if not ok then return false end
  trade = E.Readable(trade)
  return trade == false or trade == nil or trade == 0
end

--- The row's profession requirement: false when the client confirms there is none, nil when it can't tell.
local function noSkillReq(index)
  if type(GetTrainerServiceSkillReq) ~= "function" then return nil end
  local ok, skill = pcall(GetTrainerServiceSkillReq, index)
  if not ok then return nil end
  return not words(E.Readable(skill), 80)
end

--- Reads the open trainer window. A pet or profession trainer, an unclassified window, a profession row, a header
--- and a row without a readable spell ID are skipped; nothing is stored by name.
function T.Capture()
  if not E:IsEnabled(SWITCH) then return 0 end
  if not classTrainer() then return 0 end
  local class = playerClass()
  local count = read(GetNumTrainerServices)
  if not class or not whole(count) or count == 0 then return 0 end
  local me = E.CharacterKey and E.CharacterKey() or nil
  local found = {}
  for i = 1, math.min(count, MAX_SERVICES) do
    local name, serviceType, _, infoLevel, subText = read(GetTrainerServiceInfo, i)
    local identity = words(name, 120) and serviceType ~= "header" and noSkillReq(i)
      and E.TrainerServiceIdentity and E.TrainerServiceIdentity(i)
    local spellId = identity and identity.spellId
    if spellId then
      local cost = read(GetTrainerServiceCost, i)
      found[#found + 1] = { spellId = spellId, name = name, rank = words(subText, 40),
        level = requiredLevel(i, infoLevel), cost = whole(cost) and cost or nil,
        status = STATUSES[serviceType] and serviceType or nil }
    end
  end
  if #found == 0 then return 0 end
  local zone = words(read(GetRealZoneText), 80) or words(read(GetZoneText), 80)
  local subzone = words(read(GetSubZoneText), 80)
  local trainer = { npcId = E.NpcIdFromGuid and E.NpcIdFromGuid(read(UnitGUID, "npc")) or nil,
    name = words(read(UnitName, "npc"), 80), zone = zone, subzone = subzone ~= zone and subzone or nil, at = time() }
  EverlootDB.classTraining = type(EverlootDB.classTraining) == "table" and EverlootDB.classTraining or {}
  local data = EverlootDB.classTraining[class] or {}
  EverlootDB.classTraining[class] = data
  data.spells = data.spells or {}
  data.trainer = trainer
  -- "used" belongs to the character that saw it: kept per opaque character key, never applied to an alt.
  data.learned = type(data.learned) == "table" and data.learned or {}
  local mine = me and (type(data.learned[me]) == "table" and data.learned[me] or {}) or nil
  if me then data.learned[me] = mine end
  for _, s in ipairs(found) do
    s.trainerNpcId, s.at = trainer.npcId, trainer.at
    data.spells[s.spellId] = s
    if mine then mine[s.spellId] = s.status == "used" or nil end
  end
  return #found
end

local function known(spell, learned)
  local yes = read(IsPlayerSpell, spell.spellId)
  if type(yes) ~= "boolean" then yes = read(C_SpellBook and C_SpellBook.IsSpellKnown, spell.spellId) end
  if type(yes) ~= "boolean" then yes = read(IsSpellKnown, spell.spellId) end
  if type(yes) == "boolean" then return yes end
  -- No call could tell: what a trainer showed this same character as "used" is the only evidence left.
  return learned ~= nil and learned[spell.spellId] == true
end

--- The remembered skills at `level` or below that this character doesn't know: { new = {...}, older = {...},
--- count, cost, costMissing }, or nil when this class has nothing remembered.
function T.Due(level)
  local data = T.Data()
  if not data or type(data.spells) ~= "table" or next(data.spells) == nil then return nil end
  local due = { new = {}, older = {}, count = 0, cost = 0, costMissing = false }
  local me = E.CharacterKey and E.CharacterKey() or nil
  local learned = me and type(data.learned) == "table" and type(data.learned[me]) == "table" and data.learned[me] or nil
  for _, spell in pairs(data.spells) do
    if whole(spell.level) and spell.level <= level and not known(spell, learned) then
      table.insert(spell.level == level and due.new or due.older, spell)
      due.count = due.count + 1
      if spell.cost then due.cost = due.cost + spell.cost else due.costMissing = true end
    end
  end
  local function order(a, b)
    if a.level ~= b.level then return a.level < b.level end
    if a.name ~= b.name then return a.name < b.name end
    return a.spellId < b.spellId
  end
  table.sort(due.new, order)
  table.sort(due.older, order)
  return due
end

function T.TrainerHint()
  local data = T.Data()
  local t = data and data.trainer
  if type(t) ~= "table" or not t.name then return nil end
  local parts = { t.name }
  if t.subzone then parts[#parts + 1] = t.subzone end
  if t.zone then parts[#parts + 1] = t.zone end
  return "Last seen: " .. table.concat(parts, ", ") .. " (seen by your characters)"
end

function T.Summary(due)
  local total = (due.costMissing and "at least " or "") .. E.Coins(due.cost)
  return string.format("%d skill%s, %s total", due.count, due.count == 1 and "" or "s", total)
end

--- Every due skill, one per line; the window scrolls, so nothing is cut off.
local function lines(due, level)
  local out = {}
  local function section(title, list)
    if #list == 0 then return end
    out[#out + 1] = title
    for _, s in ipairs(list) do
      out[#out + 1] = "  " .. s.name .. (s.rank and (" (" .. s.rank .. ")") or "") .. ": "
        .. (s.cost and E.Coins(s.cost) or "cost unknown")
    end
  end
  section("New at level " .. level, due.new)
  section("Still to train", due.older)
  if due.count == 0 then out[#out + 1] = "Nothing left to train at level " .. level .. "." end
  return table.concat(out, "\n")
end

local frame

local function label(parent, template, x, y, width)
  local font = parent:CreateFontString(nil, "OVERLAY", template)
  font:SetPoint("TOPLEFT", x, y)
  font:SetWidth(width)
  font:SetJustifyH("LEFT")
  font:SetJustifyV("TOP")
  return font
end

local function build()
  frame = CreateFrame("Frame", "EverlootClassTraining", UIParent, "BasicFrameTemplateWithInset")
  frame:Hide()
  frame:SetSize(360, 420)
  frame:SetPoint("CENTER")
  frame:SetClampedToScreen(true)
  frame:SetFrameStrata("DIALOG")
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", frame.StartMoving)
  frame:SetScript("OnDragStop", frame.StopMovingOrSizing)
  if UISpecialFrames then UISpecialFrames[#UISpecialFrames + 1] = "EverlootClassTraining" end
  frame.title = label(frame, "GameFontNormal", 12, -7, 300)
  frame.title:SetText("Class training")
  frame.summary = label(frame, "GameFontHighlight", 16, -34, 328)
  -- The list scrolls so every due skill is reachable, however many there are.
  local made, scroll = pcall(CreateFrame, "ScrollFrame", nil, frame, "UIPanelScrollFrameTemplate")
  if not made or not scroll then scroll = CreateFrame("ScrollFrame", nil, frame) end
  scroll:SetPoint("TOPLEFT", frame, "TOPLEFT", 16, -58)
  scroll:SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", -32, 48)
  local child = CreateFrame("Frame", nil, scroll)
  child:SetSize(LIST_WIDTH, 1)
  scroll:SetScrollChild(child)
  frame.scroll, frame.listChild = scroll, child
  frame.list = label(child, "GameFontHighlightSmall", 0, 0, LIST_WIDTH)
  frame.hint = label(frame, "GameFontDisableSmall", 16, -380, 328)
end

local function fitList()
  local ok, height = pcall(frame.list.GetStringHeight, frame.list)
  height = ok and type(height) == "number" and height > 0 and height or 1
  pcall(frame.listChild.SetHeight, frame.listChild, height)
  if frame.scroll.SetVerticalScroll then pcall(frame.scroll.SetVerticalScroll, frame.scroll, 0) end
end

--- Opens the window for `level` with what is due; false when this class has nothing remembered.
function T.Open(level)
  local due = T.Due(level)
  if not due then return false end
  if not frame then build() end
  frame.summary:SetText(T.Summary(due))
  frame.list:SetText(lines(due, level))
  fitList()
  frame.hint:SetText(T.TrainerHint() or "")
  frame:Show()
  return true
end

local function inCombat()
  return read(InCombatLockdown) == true or read(UnitAffectingCombat, "player") == true
end

local pending

local function levelUp(level)
  -- Off, or a nonsense level: a queued level-up is dropped, never shown later on an unrelated combat end.
  if not E:IsEnabled(SWITCH) or not whole(level) then pending = nil; return end
  if inCombat() then pending = level; return end
  pending = nil
  local due = T.Due(level)
  if due and due.count > 0 then T.Open(level) end
end

--- /everloot training: the window for this character's level, or why it can't open.
function T.Command()
  if not E:IsEnabled(SWITCH) then
    print("Everloot: class training is off. Turn it on under Helpers in /everloot options.")
    return
  end
  local level = read(UnitLevel, "player")
  if not whole(level) or not T.Open(level) then print("Everloot: " .. T.NO_DATA) end
end

local listener = CreateFrame("Frame")
for _, event in ipairs({ "TRAINER_SHOW", "TRAINER_UPDATE", "PLAYER_LEVEL_UP", "PLAYER_REGEN_ENABLED" }) do
  pcall(listener.RegisterEvent, listener, event)
end
listener:SetScript("OnEvent", function(_, event, arg)
  if event == "TRAINER_SHOW" or event == "TRAINER_UPDATE" then
    T.Capture()
  elseif event == "PLAYER_LEVEL_UP" then
    levelUp(E.Readable(arg))
  elseif event == "PLAYER_REGEN_ENABLED" and pending then
    levelUp(pending)
  end
end)
