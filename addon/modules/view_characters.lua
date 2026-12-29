local E = Everloot
local U = E.Window
if not U then return end

local colors, text = U.COLORS, U.Text
local WIDTH, ROWS, DETAIL_W = 604, 10, 414
local DASH = "—"
-- "level" is the order Home shares (E.Roster.SortByProgress), and the one the page opens with.
local SORTS = {
  { "Last played", "lastSeen" },
  { "Rested XP", "rested" },
  { "Level", "level" },
}
local LEVEL_SORT = 3
local TABS = { { "Overview", 67 }, { "Stats", 50 }, { "Guild", 50 }, { "Wealth", 57 }, { "Details", 58 }, { "Progression", 80 } }
local WEALTH = {
  { "328", "Total gold acquired" }, { "333", "Gold looted" }, { "326", "Quest rewards" },
  { "921", "Vendor sales" }, { "919", "Auction income" }, { "1146", "Spent on travel" },
  { "334", "Most gold ever owned" },
}
local MAX_COPPER = 9007199254740991
local STAT_GROUPS = {
  { title = "Attributes", fields = {
    { "Strength", "strength" }, { "Agility", "agility" }, { "Stamina", "stamina" },
    { "Intellect", "intellect" }, { "Spirit", "spirit" }, { "Armor", "armor" },
    { "Dodge", "dodge", true }, { "Parry", "parry", true },
  } },
  { title = "Combat", fields = {
    { "Attack power", "attackPower" }, { "Ranged attack power", "rangedAttackPower" }, { "Highest spell power", "spellPower" },
    { "Bonus healing", "healing" }, { "Melee crit", "crit", true }, { "Spell crit", "spellCrit", true }, { "Block", "block", true },
  } },
}

local function panel(parent, x, y, w, h)
  local f = CreateFrame("Frame", nil, parent)
  f:SetPoint("TOPLEFT", x, y)
  f:SetSize(w, h)
  return U.Surface(f)
end

local function label(parent, x, y, width, size, color)
  local f = text(parent, size, nil, color or colors.text)
  f:SetPoint("TOPLEFT", x, y)
  f:SetWidth(width)
  f:SetWordWrap(false)
  return f
end

local function counter(parent, x, y, w, caption)
  local block = panel(parent, x, y, w, 48)
  block.caption = label(block, 8, -7, w - 16, 10, colors.muted)
  block.caption:SetText(caption)
  block.value = label(block, 8, -22, w - 16, 15, colors.gold)
  return block
end

local function rowText(parent, x, y, width, caption, labelWidth)
  local title = label(parent, x, y, labelWidth, 10, colors.muted)
  title:SetText(caption)
  return label(parent, x + labelWidth + 4, y, width - labelWidth - 4, 11), title
end

-- The class as the game names it; a row saved before the name was stored has only the token ("PALADIN").
local function classLabel(row)
  if type(row.className) == "string" and row.className ~= "" then return row.className end
  local token = type(row.class) == "string" and row.class or ""
  if token == "" then return nil end
  return token:sub(1, 1):upper() .. token:sub(2):lower()
end

local function nameOf(row)
  local name = row.name or ""
  if row.surname and row.surname ~= "" then name = name .. " " .. row.surname end
  return (name:gsub("|", "||"))
end

local function number(value, style)
  if type(value) ~= "number" or value < 0 or value >= math.huge or value ~= value then return DASH end
  if style == "percent" then return string.format("%.1f%%", value) end
  if style == "itemLevel" then return string.format("%.1f", value) end
  return tostring(math.floor(value + 0.5))
end

local WEBSITE_PROGRESS = {
  identity = "The website needs the character's realm, first name, and surname.",
  feed = "No Desktop dungeon feed is loaded for this realm.",
  catalog = "The website and addon use different dungeon checklists.",
  expired = "The Desktop dungeon feed has expired.",
  missing = "The website has no public dungeon record for this character.",
}
local WEBSITE_BADGE = { identity = "Identity missing", feed = "No website feed", catalog = "Catalog mismatch",
  expired = "Website feed expired", missing = "No website record" }

local function dungeonProgress(row)
  local cleared, total, status
  if E.PlayerProgress then cleared, total, status = E.PlayerProgress.Dungeons(row.realm, row.name, row.surname) end
  local source = cleared ~= nil and "Website" or nil
  if not source and E.InstanceData and U.DungeonKillHistory and U.CountTrackedDungeons then
    local kills, known = U.DungeonKillHistory({ [row.key] = true })
    if known then
      local done, tracked = U.CountTrackedDungeons(E.InstanceData, kills)
      if tracked > 0 then cleared, total, source = done, tracked, "In-game history" end
    end
  end
  return cleared, total, source, status
end

local function refreshDungeons(tile, row)
  local cleared, total, source, status = dungeonProgress(row)
  tile.value:SetText(source and (cleared .. " / " .. total) or DASH)
  tile.source:SetText(source or WEBSITE_BADGE[status] or "No history")
  tile.fromWebsite = source == "Website"
  tile.websiteNote = WEBSITE_PROGRESS[status]
end

-- Rows saved before the roster kept the slot are told apart by the game's English names of the secondaries.
local SECONDARY = { ["First Aid"] = true, Cooking = true, Fishing = true }
local BOOK = "Interface\\Icons\\INV_Misc_Book_09"

local function splitProfessions(list)
  local primary, secondary = {}, {}
  for _, p in ipairs(list) do
    local isPrimary = p.primary
    if isPrimary == nil then isPrimary = not SECONDARY[p.name] end
    if isPrimary and #primary < 2 then primary[#primary + 1] = p
    elseif #secondary < 3 then secondary[#secondary + 1] = p end
  end
  return primary, secondary
end

local function rankText(p)
  return (p.rank or "?") .. (p.maxRank and (" / " .. p.maxRank) or "")
end

local function refreshOverview(view, row)
  view.gear.caption:SetText(row.itemLevelSource == "occupied" and "Avg. worn gear iLvl" or "Equipped item level")
  view.gear.value:SetText(number(row.itemLevel, "itemLevel"))
  view.gold.value:SetText(row.copper and U.MoneyShort(row.copper) or DASH)
  refreshDungeons(view.dungeons, row)
  view.zone:SetText(row.zone or DASH)
  view.bind:SetText(row.bind or DASH)
  local guild = type(row.guild) == "table" and row.guild
  view.guild:SetText(guild and (guild.name or (guild.member == false and "No guild")) or DASH)
  local primary, secondary = splitProfessions(row.professions)
  for i, card in ipairs(view.primary) do
    local p = primary[i]
    if p then
      card.icon:SetTexture(p.icon or BOOK)
      card.name:SetText(p.name)
      card.rank:SetText(rankText(p))
      local max = type(p.maxRank) == "number" and p.maxRank > 0 and p.maxRank or 1
      card.bar:SetMinMaxValues(0, max)
      card.bar:SetValue(math.min(type(p.rank) == "number" and p.rank or 0, max))
      card:Show()
    else card:Hide() end
  end
  for i, chip in ipairs(view.secondary) do
    local p = secondary[i]
    if p then
      chip.icon:SetTexture(p.icon or BOOK)
      chip.rank:SetText(tostring(p.rank or "?"))
      chip.tooltip = p.name .. "  " .. rankText(p)
      chip:Show()
    else chip:Hide() end
  end
  view.noProfessions:SetShown(#row.professions == 0)
end

local POWER = { MANA = "Mana", RAGE = "Rage", ENERGY = "Energy", FOCUS = "Focus", RUNIC_POWER = "Runic power" }

local function refreshStats(view, row, playing)
  local stats = type(row.stats) == "table" and row.stats or {}
  view.health.value:SetText(number(stats.health))
  view.resource.caption:SetText(POWER[stats.resourceType] or "Resource")
  view.resource.value:SetText(number(stats.resource))
  for _, field in ipairs(view.fields) do
    field.value:SetText(number(stats[field.key], field.percent and "percent"))
  end
  view.note:SetText(row.statsSeen and ("Recorded " .. date("%Y-%m-%d %H:%M", row.statsSeen)) or
    (playing and "Character stats are unavailable." or "Log in on this character to record its stats."))
end

local function refreshWealth(view, row, roster)
  local latest, count, recorded = {}, 0, 0
  local selected = {}
  for _, member in ipairs(roster) do
    if view.all or member.key == row.key then
      selected[member.key] = true
      count = count + 1
    end
  end
  local enabled = E:IsEnabled("gold")
  if enabled then
    for _, snapshot in ipairs(E:Rows("wealth_owned")) do
      if type(snapshot) == "table" and type(snapshot.capturedAt) == "string" and type(snapshot.stats) == "table"
        and selected[snapshot.characterKey] then
        local previous = latest[snapshot.characterKey]
        if not previous or snapshot.capturedAt > previous.capturedAt then latest[snapshot.characterKey] = snapshot end
      end
    end
  end
  for _ in pairs(latest) do recorded = recorded + 1 end
  for _, metric in ipairs(WEALTH) do
    local id = metric[1]
    local sum, measured = 0, 0
    if not (view.all and id == "334") then
      for _, snapshot in pairs(latest) do
        local amount = snapshot.stats[id]
        if type(amount) == "number" and amount >= 0 and amount <= MAX_COPPER and amount == math.floor(amount) then
          sum, measured = sum + amount, measured + 1
        end
      end
    end
    local amount = measured > 0 and sum <= MAX_COPPER and U.Money(sum) or DASH
    view.values[id]:SetText(view.all and measured > 0 and (amount .. "  (" .. measured .. "/" .. count .. ")") or amount)
  end
  if view.all then view.account:LockHighlight(); view.character:UnlockHighlight()
  else view.character:LockHighlight(); view.account:UnlockHighlight() end
  local snapshot = latest[row.key]
  local detail
  if not enabled then detail = "Turn on Your gold to record lifetime statistics."
  elseif view.all then detail = "From the game's Statistics window · " .. recorded .. " of " .. count
    .. " characters recorded · (n/m) is how many characters each total covers"
  elseif snapshot then detail = "From the game's Statistics window · collected " .. snapshot.capturedAt:sub(1, 10) .. " UTC"
  else detail = "No statistics recorded for this character yet. Log in with it while Your gold is on." end
  view.note:SetText(detail)
  view.peakNote:SetShown(view.all)
end

local function guildBosses(row, guild)
  local bosses, latest = {}, {}
  if not (row.realm and row.faction and E:IsEnabled("players")) then return bosses end
  for _, kill in ipairs(E:Rows("guild_kill")) do
    if kill.guildName == guild and kill.realm == row.realm and kill.faction == row.faction:lower()
      and type(kill.encounterId) == "number" then
      local key = (kill.instanceMapId or 0) .. ":" .. kill.encounterId
      local at = type(kill.capturedAt) == "string" and kill.capturedAt or ""
      if not latest[key] or at > latest[key].at then
        latest[key] = { name = kill.name or ("Boss #" .. kill.encounterId), at = at, key = key }
      end
    end
  end
  for _, kill in pairs(latest) do bosses[#bosses + 1] = kill end
  table.sort(bosses, function(a, b)
    if a.at ~= b.at then return a.at > b.at end
    return a.key < b.key
  end)
  return bosses
end

local function guildLockouts(row, guild)
  local locks, latest = {}, {}
  if not (row.realm and E:IsEnabled("guild")) then return locks end
  local now = date("!%Y-%m-%dT%H:%M:%SZ", time())
  for _, lock in ipairs(E:Rows("raid_lockout")) do
    if lock.guildName == guild and lock.realm == row.realm and type(lock.instance) == "string"
      and type(lock.resetAt) == "string" and lock.resetAt > now then
      local key = lock.instance .. "/" .. (lock.difficulty or "")
      if not latest[key] or (lock.capturedAt or "") > (latest[key].capturedAt or "") then latest[key] = lock end
    end
  end
  for _, lock in pairs(latest) do locks[#locks + 1] = lock end
  table.sort(locks, function(a, b)
    if a.resetAt ~= b.resetAt then return a.resetAt < b.resetAt end
    if a.instance ~= b.instance then return a.instance < b.instance end
    return (a.difficulty or "") < (b.difficulty or "")
  end)
  return locks
end

function U.CharacterGuildActivity(row)
  local guild = row and type(row.guild) == "table" and row.guild.name
  if not guild then return {}, {} end
  return guildBosses(row, guild), guildLockouts(row, guild)
end

local function fillGuildRows(lines, entries, empty)
  for i, line in ipairs(lines) do
    local item = entries[i]
    local at = item and (item.at or item.resetAt)
    line.name:SetText(item and (item.name or item.instance) or (i == 1 and empty or ""))
    line.when:SetText(at and at:match("^%d%d%d%d%-(%d%d%-%d%d)") or "")
  end
end

local function refreshGuild(view, row, playing)
  local guild = type(row.guild) == "table" and row.guild or {}
  view.name:SetText(guild.name or (guild.member == false and "No guild" or "Guild not recorded"))
  view.directory:SetShown(guild.name ~= nil and U.OpenGuilds ~= nil)
  view.rank:SetText((guild.rank and ("Rank  " .. guild.rank) or "") ..
    (guild.level and ((guild.rank and "   ·   " or "") .. "Guild level " .. guild.level) or ""))
  view.members.value:SetText(number(guild.count))
  view.online.value:SetText(number(guild.online))
  view.details:SetShown(guild.name ~= nil)
  local note = ""
  if guild.name then
    local bosses, locks = U.CharacterGuildActivity(row)
    view.bosses.value:SetText(number(#bosses > 0 and #bosses or nil))
    fillGuildRows(view.recent, bosses, "No recorded kills")
    fillGuildRows(view.lockouts, locks, "No active lockouts")
    if playing and not guild.count then note = "Open the guild roster to load member counts."
    elseif guild.seen then note = "Roster read " .. date("%Y-%m-%d %H:%M", guild.seen) end
  elseif guild.member ~= false and not playing then
    note = "Log in on this character to record its guild."
  end
  view.note:SetText(note)
end

local function read(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, first, second, third = pcall(fn, ...)
  if ok then
    local restricted = issecretvalue and (issecretvalue(first) or issecretvalue(second) or issecretvalue(third))
    return E.Readable(first), E.Readable(second), E.Readable(third), not restricted
  end
end

local function whole(value, minimum, maximum)
  return type(value) == "number" and value >= minimum and value <= maximum and value == math.floor(value)
end

local function addLine(lines, name, value)
  local line = { tostring(name):gsub("|", "||"), tostring(value):gsub("|", "||") }
  lines[#lines + 1] = line
  return line
end

local function inventoryText(stock)
  if type(stock) ~= "table" or stock.complete ~= true or not whole(stock.observedAt, 1, 2147483647)
    or type(stock.items) ~= "table" then return "Never observed" end
  local distinct, total = 0, 0
  for id, count in pairs(stock.items) do
    if not whole(id, 1, 2000000000) or not whole(count, 1, 2147483647) then return "Capture unavailable" end
    distinct, total = distinct + 1, total + count
  end
  return distinct .. " distinct · " .. total .. " total · " .. date("%b %d %H:%M", stock.observedAt)
end

local EQUIPMENT = { "Head", "Neck", "Shoulders", "Shirt", "Chest", "Waist", "Legs", "Feet", "Wrist", "Hands",
  "Finger 1", "Finger 2", "Trinket 1", "Trinket 2", "Back", "Main hand", "Off hand", "Ranged", "Tabard", "Ammo" }

local function equippedLines(lines)
  local detailLevel = type(C_Item) == "table" and C_Item.GetDetailedItemLevelInfo or GetDetailedItemLevelInfo
  local damaged, broken, unknown = 0, 0, 0
  local function slotDetails(slot, name)
    local id, _, _, ok = read(GetInventoryItemID, "player", slot)
    if whole(id, 1, 2000000000) then
      local link = read(GetInventoryItemLink, "player", slot)
      local item = type(link) == "string" and link:match("|h%[(.-)%]|h") or nil
      local itemLevel = type(link) == "string" and read(detailLevel, link)
      local durability, maximum, _, hasDurabilityRead = read(GetInventoryItemDurability, slot)
      local value = name
      value = value .. (whole(itemLevel, 1, 10000) and (" · iLvl " .. itemLevel) or " · iLvl unknown")
      if whole(maximum, 1, 1000000) and whole(durability, 0, maximum) then
        value = value .. " · " .. durability .. " / " .. maximum
        if durability < maximum then damaged = damaged + 1 end
        if durability == 0 then broken = broken + 1 end
      elseif hasDurabilityRead and durability == nil and maximum == nil then
        value = value .. " · No durability shown"
      else
        unknown = unknown + 1
        value = value .. " · Durability unknown"
      end
      local entry = addLine(lines, item or ("Item #" .. id), value)
      if item and #link <= 1024 then entry.itemLink = link:match("|H(item:%d+[^|]*)|h") end
      local quality = read(GetInventoryItemQuality, "player", slot)
      local qualityText = whole(quality, 0, 8) and E.Readable(_G["ITEM_QUALITY" .. quality .. "_DESC"])
      if type(qualityText) ~= "string" and whole(quality, 0, 8) then qualityText = "Quality " .. quality end
      addLine(lines, name .. " item ID", tostring(id) .. (type(qualityText) == "string" and (" · " .. qualityText) or ""))
    elseif ok and id == nil then addLine(lines, name, "Empty")
    else
      unknown = unknown + 1
      addLine(lines, name, "Slot unavailable")
    end
  end
  for index, name in ipairs(EQUIPMENT) do slotDetails(index == #EQUIPMENT and 0 or index, name) end
  local bagCount = E.Readable(NUM_TOTAL_EQUIPPED_BAG_SLOTS) or E.Readable(NUM_BAG_SLOTS)
  local container = type(C_Container) == "table" and C_Container or {}
  if whole(bagCount, 4, 5) and type(container.ContainerIDToInventoryID) == "function" then
    for bag = 1, bagCount do
      local slot = read(container.ContainerIDToInventoryID, bag)
      local name = "Equipped bag " .. bag
      if whole(slot, 20, 100) then slotDetails(slot, name) else addLine(lines, name, "Slot unavailable") end
    end
  end
  addLine(lines, "Equipped repair", damaged .. " damaged · " .. broken .. " broken" .. (unknown > 0 and " · partial reading" or ""))
  local canRepair = read(CanMerchantRepair)
  if canRepair == true then
    local price, available = read(GetRepairAllCost)
    addLine(lines, "Merchant repair quote", available == true and whole(price, 0, MAX_COPPER) and E.Coins(price)
      or "Quote unavailable")
  end
end

local function savedEquipmentLines(lines, sample)
  if type(sample) ~= "table" or not whole(sample.observedAt, 1, 253402300799) or type(sample.slots) ~= "table"
    or #sample.slots ~= #EQUIPMENT then return false end
  for i, entry in ipairs(sample.slots) do
    if type(entry) ~= "table" or entry.slot ~= i - 1 or (entry.itemId ~= nil and not whole(entry.itemId, 1, 2000000000)) then
      return false
    end
  end
  addLine(lines, "Equipment captured", date("%b %d %H:%M", sample.observedAt))
  for i = 1, #EQUIPMENT do
    local entry = sample.slots[i == #EQUIPMENT and 1 or i + 1]
    local value = "Empty"
    if entry.itemId then
      value = "Item #" .. entry.itemId .. " · Durability unknown"
      if whole(entry.maximum, 1, 1000000) and whole(entry.current, 0, entry.maximum) then
        value = "Item #" .. entry.itemId .. " · " .. entry.current .. " / " .. entry.maximum
      end
    end
    addLine(lines, EQUIPMENT[i], value)
  end
  return true
end

local function talentLines(lines)
  local talents = E.Talents
  local groups = talents and read(talents.Groups)
  if type(groups) ~= "table" or #groups == 0 then addLine(lines, "Talent groups", "Live talents unavailable"); return end
  for _, group in ipairs(groups) do
    local state = read(talents.State, group.configID)
    local points = 0
    if state then
      for _, node in pairs(state.nodes) do points = points + node.ranks end
    end
    addLine(lines, "Talent group " .. group.group, state
      and (points .. " points spent" .. (group.active and " · Active" or "")) or "Live talents unavailable")
  end
end

local function detailLines(row, playing, inCombat)
  local lines = {}
  local capture = EverlootDB and EverlootDB.inventoryCapture == true
  local stock = capture and type(EverlootDB.inventory) == "table" and EverlootDB.inventory[row.key]
  for _, part in ipairs({ { "bags", "Bags" }, { "bank", "Bank" }, { "mail", "Mail · local" } }) do
    addLine(lines, part[2], capture and inventoryText(type(stock) == "table" and stock[part[1]]) or "Local capture is off")
  end
  local recipeCount = 0
  if E.CraftingPlan then
    for _ in pairs(E.CraftingPlan.Known(row.key)) do recipeCount = recipeCount + 1 end
  end
  addLine(lines, "Known recipes", recipeCount > 0 and (recipeCount .. " recorded") or "No recipes recorded")
  local timers = E.Cooldowns and E.Cooldowns.Rows() or {}
  local count, ready = 0, 0
  for _, timer in ipairs(timers) do
    if timer.key == row.key then
      count = count + 1
      if timer.state == "ready" then ready = ready + 1 end
    end
  end
  addLine(lines, "Craft cooldowns", count > 0 and (ready .. " ready · " .. count .. " tracked") or "No cooldowns recorded")
  if playing and not inCombat then
    equippedLines(lines)
    talentLines(lines)
  else
    if inCombat and playing then addLine(lines, "Equipped slots", "Live detail resumes after combat") end
    if not savedEquipmentLines(lines, row.equipmentCondition) and not playing then
      addLine(lines, "Equipped slots", "Log in on this character to read equipped slots")
    end
  end
  return lines
end

-- These views are sampled on demand and never feed the roster, share card or SavedVariables.
local function legacySpellbookLines()
  local count = read(GetNumSpellTabs)
  if not whole(count, 0, 1000) or type(GetSpellTabInfo) ~= "function"
    or type(GetSpellBookItemName) ~= "function" or type(GetSpellBookItemInfo) ~= "function" then
    return { { "Spellbook", "Learned spells unavailable" } }
  end
  local entries, seen = {}, {}
  local scanned, partial = 0, count > 24
  for tab = 1, math.min(count, 24) do
    local ok, group, _, offset, width, _, offSpec = pcall(GetSpellTabInfo, tab)
    group, offset, width, offSpec = E.Readable(group), E.Readable(offset), E.Readable(width), E.Readable(offSpec)
    if not ok or not whole(offset, 0, 2000) or not whole(width, 0, 2000) then partial = true
    elseif not whole(offSpec, 1, 2000000000) then
      local limit = math.min(width, 600 - scanned)
      if limit < width then partial = true end
      for slot = offset + 1, offset + limit do
        local kind, id = read(GetSpellBookItemInfo, slot, "spell")
        if kind == "SPELL" then
          local name, rank = read(GetSpellBookItemName, slot, "spell")
          if type(name) ~= "string" or name == "" then partial = true
          else
            local key = whole(id, 1, 2000000000) and id or (name .. ":" .. (type(rank) == "string" and rank or ""))
            if not seen[key] then
              seen[key] = true
              local detail = type(group) == "string" and group or "Learned"
              if type(rank) == "string" and rank ~= "" then detail = detail .. " · " .. rank end
              if read(IsPassiveSpell, slot, "spell") == true then detail = detail .. " · Passive" end
              addLine(entries, name, detail)
            end
          end
        elseif kind == nil then partial = true end
      end
      scanned = scanned + limit
    end
  end
  table.insert(entries, 1, { "Spellbook", #entries .. " learned " .. (#entries == 1 and "entry" or "entries")
    .. (partial and " · partial" or "") })
  return entries
end

local function spellbookLines()
  local book = C_SpellBook
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player
  local spell = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.Spell
  if type(book) ~= "table" or bank == nil or spell == nil or type(book.GetSpellBookItemInfo) ~= "function" then
    return legacySpellbookLines()
  end
  local count = read(book.GetNumSpellBookSkillLines)
  if not whole(count, 0, 1000) then return legacySpellbookLines() end
  local entries, seen = {}, {}
  local scanned, partial = 0, count > 24
  for i = 1, math.min(count, 24) do
    local line = read(book.GetSpellBookSkillLineInfo, i)
    if type(line) ~= "table" then partial = true
    elseif E.Readable(line.shouldHide) ~= true and E.Readable(line.isOffSpec) ~= true
      and not whole(E.Readable(line.offSpecID), 1, 2000000000) then
      local offset, width = E.Readable(line.itemIndexOffset), E.Readable(line.numSpellBookItems)
      if not whole(offset, 0, 2000) or not whole(width, 0, 2000) then partial = true
      else
        local limit = math.min(width, 600 - scanned)
        if limit < width then partial = true end
        for slot = offset + 1, offset + limit do
          local item = read(book.GetSpellBookItemInfo, slot, bank)
          if type(item) ~= "table" then partial = true
          elseif E.Readable(item.itemType) == spell then
            local id, name = E.Readable(item.spellID), E.Readable(item.name)
            if not whole(id, 1, 2000000000) then id = E.Readable(item.actionID) end
            if not whole(id, 1, 2000000000) then partial = true
            elseif not seen[id] then
              seen[id] = true
              local group, rank = E.Readable(line.name), E.Readable(item.subName)
              local label = type(name) == "string" and name or ("Spell #" .. id)
              local detail = type(group) == "string" and group or ("Spell #" .. id)
              if type(rank) == "string" and rank ~= "" then detail = detail .. " · " .. rank end
              if E.Readable(item.isPassive) == true then detail = detail .. " · Passive" end
              addLine(entries, label, detail)
            end
          end
        end
        scanned = scanned + limit
      end
    end
  end
  table.insert(entries, 1, { "Spellbook", #entries .. " learned " .. (#entries == 1 and "entry" or "entries")
    .. (partial and " · partial" or "") })
  return entries
end

local function actionLines()
  if type(GetActionInfo) ~= "function" then return { { "Action bars", "Assigned slots unavailable" } } end
  local bars = type(C_ActionBar) == "table" and C_ActionBar or {}
  local spell = type(C_Spell) == "table" and C_Spell or {}
  local entries, partial = {}, false
  for slot = 1, 180 do
    local kind, id, subtype, ok = read(GetActionInfo, slot)
    if not ok then partial = true
    elseif type(kind) == "string" then
      local name = read(bars.GetActionText or GetActionText, slot)
      if (type(name) ~= "string" or name == "") and whole(id, 1, 2000000000) then
        if kind == "spell" then name = read(spell.GetSpellName, id)
        elseif kind == "item" then name = read(GetItemInfo, id) end
      end
      local label = "Slot " .. slot .. " · " .. kind
      if type(subtype) == "string" and subtype ~= "" then label = label .. " · " .. subtype end
      local idText = whole(id, 1, 2000000000) and ("ID " .. id) or nil
      local value = type(name) == "string" and name ~= "" and (idText and (name .. " · " .. idText) or name)
        or idText or "Name unavailable"
      addLine(entries, label, value)
    end
  end
  table.insert(entries, 1, { "Action bars", #entries .. " readable assigned slots" .. (partial and " · partial" or "") })
  return entries
end

-- Display literal, short UTF-8 segments, with no copy control and no game hyperlink markup.
local function macroText(entries, body)
  if type(body) ~= "string" or #body > 1024 then addLine(entries, "", "Macro text unavailable"); return end
  body = body:gsub("\r\n", "\n"):gsub("\r", "\n")
  for line in (body .. "\n"):gmatch("(.-)\n") do
    repeat
      local last = math.min(#line, 28)
      while last < #line and line:byte(last + 1) >= 128 and line:byte(last + 1) < 192 and last > 0 do last = last - 1 end
      if last == 0 and #line > 0 then last = math.min(#line, 28) end
      addLine(entries, "", line:sub(1, last))
      line = line:sub(last + 1)
    until line == ""
  end
end

local function macroLines()
  local entries = { { "Macro text", "Visible only in this local view" } }
  local account, character = read(GetNumMacros)
  if type(GetMacroInfo) ~= "function" or not whole(account, 0, 256) or not whole(character, 0, 64) then
    return { { "Macro text", "Macros unavailable" } }
  end
  local function group(label, first, size)
    for i = first, first + size - 1 do
      local name, _, body = read(GetMacroInfo, i)
      addLine(entries, type(name) == "string" and name or ("Macro slot " .. i), label)
      macroText(entries, body)
    end
  end
  local total = math.min(account + character, 150)
  local accountShown = math.min(account, total)
  group("Account macro", 1, accountShown)
  local offset = E.Readable(MAX_ACCOUNT_MACROS)
  if character > 0 then
    if not whole(offset, account, 256) then addLine(entries, "Character macros", "Slot range unavailable")
    elseif total > accountShown then group("Character macro", offset + 1, total - accountShown)
    end
  end
  if total < account + character then addLine(entries, "Macros", "Showing first " .. total .. " slots") end
  if account == 0 and character == 0 then addLine(entries, "Macros", "No macros") end
  return entries
end

local function walletLines()
  local entries = {}
  local currency = type(C_CurrencyInfo) == "table" and C_CurrencyInfo or {}
  local count = read(currency.GetCurrencyListSize)
  local listed, partial = 0, false
  if whole(count, 0, 1000) and type(currency.GetCurrencyListInfo) == "function" then
    partial = count > 128
    for i = 1, math.min(count, 128) do
      local info = read(currency.GetCurrencyListInfo, i)
      if type(info) ~= "table" then partial = true
      elseif E.Readable(info.isHeader) ~= true then
        local name, amount, maximum = E.Readable(info.name), E.Readable(info.quantity), E.Readable(info.maxQuantity)
        if type(name) ~= "string" or not whole(amount, 0, 2147483647) then partial = true
        else
          local value = whole(maximum, 1, 2147483647) and (amount .. " / " .. maximum) or tostring(amount)
          local id = E.Readable(info.currencyID)
          addLine(entries, name, value .. (whole(id, 1, 2000000000) and (" · #" .. id) or ""))
          listed = listed + 1
        end
      elseif E.Readable(info.isHeaderExpanded) == false then partial = true end
    end
    table.insert(entries, 1, { "Currencies", listed .. " readable entries" .. (partial and " · partial" or "") })
  else addLine(entries, "Currencies", "Wallet unavailable") end
  local exists = read(UnitExists, "pet")
  if exists == true then
    local name, family = read(UnitName, "pet"), read(UnitCreatureFamily, "pet")
    local level = read(UnitLevel, "pet")
    addLine(entries, "Active pet", type(name) == "string" and name or "Name unavailable")
    if type(family) == "string" then addLine(entries, "Pet family", family) end
    if whole(level, 1, 100) then addLine(entries, "Pet level", level) end
    local health, maxHealth = read(UnitHealth, "pet"), read(UnitHealthMax, "pet")
    if whole(maxHealth, 1, 2147483647) and whole(health, 0, maxHealth) then addLine(entries, "Pet health", health .. " / " .. maxHealth) end
    local power, maxPower = read(UnitPower, "pet"), read(UnitPowerMax, "pet")
    if whole(maxPower, 1, 2147483647) and whole(power, 0, maxPower) then addLine(entries, "Pet resource", power .. " / " .. maxPower) end
    local experience, nextLevel = read(GetPetExperience)
    if whole(nextLevel, 1, 2147483647) and whole(experience, 0, nextLevel) then addLine(entries, "Pet experience", experience .. " / " .. nextLevel) end
  else addLine(entries, "Active pet", exists == false and "No active pet" or "Pet state unavailable") end
  return entries
end

local function locationStatus(lines)
  local map = type(C_Map) == "table" and C_Map or {}
  local mapID = read(map.GetBestMapForUnit, "player")
  local point = whole(mapID, 1, 2000000000) and read(map.GetPlayerMapPosition, mapID, "player")
  local x, y
  if point then
    local ok, xx, yy = pcall(function() return point:GetXY() end)
    if ok then x, y = E.Readable(xx), E.Readable(yy) end
  end
  local zone, subzone = read(GetRealZoneText), read(GetSubZoneText)
  addLine(lines, "Zone · local", type(zone) == "string" and zone ~= "" and zone or "Unavailable")
  if type(subzone) == "string" and subzone ~= "" and subzone ~= zone then addLine(lines, "Subzone", subzone) end
  local known = type(x) == "number" and x >= 0 and x <= 1 and type(y) == "number" and y >= 0 and y <= 1
  addLine(lines, "Map position · local", known and string.format("%.2f, %.2f · map %d", x * 100, y * 100, mapID) or "Unavailable")
  local instance, kind, difficulty = read(GetInstanceInfo)
  if type(instance) == "string" and type(kind) == "string" and kind ~= "none" then
    addLine(lines, instance, kind .. (whole(difficulty, 1, 1000) and (" · Difficulty " .. difficulty) or ""))
  end
end

local function auraStatus(lines, filter, header)
  local api = type(C_UnitAuras) == "table" and C_UnitAuras.GetAuraDataByIndex
  if type(api) ~= "function" then addLine(lines, header, "Unavailable"); return end
  local current = read(GetTime)
  local auras, partial = {}, true
  for index = 1, 64 do
    local aura, _, _, ok = read(api, "player", index, filter)
    if not ok then break end
    if aura == nil then partial = false; break end
    local name = type(aura) == "table" and E.Readable(aura.name)
    if type(name) ~= "string" or name == "" then break end
    local count, expires, spell = E.Readable(aura.applications), E.Readable(aura.expirationTime), E.Readable(aura.spellId)
    local status = whole(count, 1, 1000) and (count .. " stacks") or header
    if type(expires) == "number" and expires > 0 and type(current) == "number" and current >= 0 then
      status = status .. " · " .. math.max(0, math.floor(expires - current)) .. "s left"
    end
    if whole(spell, 1, 2000000000) then status = status .. " · #" .. spell end
    addLine(auras, name, status)
  end
  addLine(lines, header, #auras .. " readable" .. (partial and " · partial" or ""))
  for _, aura in ipairs(auras) do lines[#lines + 1] = aura end
end

local function statusLines()
  local lines = {}
  locationStatus(lines)
  local played, pending = E.Roster.Playtime()
  local function duration(seconds)
    return math.floor(seconds / 3600) .. "h " .. math.floor(seconds % 3600 / 60) .. "m"
  end
  if played then
    addLine(lines, "Playtime", duration(played.total) .. " total · " .. duration(played.level) .. " this level")
    addLine(lines, "Playtime observed", date("%b %d %H:%M", played.observedAt))
  else
    addLine(lines, "Playtime", pending and "Waiting for game reply"
      or (type(RequestTimePlayed) == "function" and "Use Read playtime to ask the game" or "Unavailable"))
  end
  auraStatus(lines, "HELPFUL", "Buffs")
  auraStatus(lines, "HARMFUL", "Debuffs")
  return lines
end

local function pvpLines()
  local entries = {}
  local factions = type(C_MajorFactions) == "table" and C_MajorFactions or {}
  -- Forever's PvP character panel uses major faction 2800 for player rank progression.
  local rank = read(factions.GetMajorFactionProgressionInfo, 2800)
  if type(rank) == "table" then
    local level, points = E.Readable(rank.renownLevel), E.Readable(rank.renownReputationEarned)
    local limit, maximum = E.Readable(rank.renownLevelThreshold), E.Readable(rank.maxLevel)
    if whole(level, 0, 1000) then
      addLine(entries, "PvP rank", whole(maximum, 1, 1000) and (level .. " / " .. maximum) or level)
    end
    if whole(points, 0, 2000000000) then
      addLine(entries, "Points at this rank", whole(limit, 1, 2000000000) and (points .. " / " .. limit) or points)
    end
  end
  local hk, dk, highest = read(GetPVPLifetimeStats)
  if not whole(hk, 0, 2000000000) then
    local statistic = read(GetStatistic, 588) -- lifetime honorable kills, as in the Statistics pane
    if type(statistic) == "string" and statistic:match("^[%d,%s]+$") then statistic = tonumber((statistic:gsub("%D", ""))) end
    hk = statistic
  end
  if whole(hk, 0, 2000000000) then addLine(entries, "Lifetime honorable kills", hk) end
  if whole(dk, 0, 2000000000) then addLine(entries, "Lifetime dishonorable kills", dk) end
  if whole(highest, 1, 1000) then addLine(entries, "Highest PvP rank", highest) end
  local season = read(GetCurrentArenaSeason)
  if whole(season, 1, 1000) then
    addLine(entries, "PvP season", season)
    for _, bracket in ipairs({ { 1, "2v2" }, { 2, "3v3" }, { 4, "Rated battlegrounds" } }) do
      local rating, best, weekly = read(GetPersonalRatedInfo, bracket[1])
      -- APIs may be stubs on realms without these brackets. Require positive rating evidence before showing a row.
      if whole(rating, 1, 10000) or whole(best, 1, 10000) or whole(weekly, 1, 10000) then
        addLine(entries, bracket[2], number(rating) .. " rating · " .. number(best) .. " season best")
      end
    end
  end
  if #entries == 0 then addLine(entries, "PvP", "No scores returned by this client") end
  if E.WorldPvP and E:IsEnabled("worldpvp") then
    local kills = E.WorldPvP.Rows()
    addLine(entries, "World PvP killing blows (local)", #kills > 0 and (#kills .. " recorded") or "No killing blows recorded")
    for i = #kills, 1, -1 do
      local kill = kills[i]
      if type(kill) == "table" and type(kill.opponent) == "string" and whole(kill.capturedAt, 1, 4102444800) then
        addLine(entries, kill.opponent, date("!%b %d %H:%M UTC", kill.capturedAt))
      end
    end
  end
  return entries
end

local function questLines(lines)
  local active, complete = E.Roster.QuestLog()
  if not active then addLine(lines, "Active quests", "Quest log unavailable"); return end
  addLine(lines, "Active quests", complete and (#active .. " in log") or "Quest log partly readable")
  for _, quest in ipairs(active) do addLine(lines, quest.title, quest.ready and "Ready to turn in" or "In log") end
end

local function lockoutStamp(value)
  return type(value) == "string" and value:match("^%d%d%d%d%-%d%d%-%d%dT%d%d:%d%d:%d%dZ$")
end

local function recordedLockout(row)
  return type(row.instance) == "string" and #row.instance > 0 and #row.instance <= 120
    and lockoutStamp(row.resetAt) and whole(row.bossesTotal, 1, 100) and whole(row.bossesKilledCount, 0, row.bossesTotal)
end

local function savedLockouts(key)
  local marker, conflict
  for _, row in ipairs(E:Rows("lockout_snapshot_owned")) do
    if type(row) == "table" and row.characterKey == key then
      if not lockoutStamp(row.capturedAt) or not whole(row.lockoutCount, 0, 100)
        or type(row.installId) ~= "string" or #row.installId < 8 or #row.installId > 64 then return {} end
      if not marker or row.capturedAt > marker.capturedAt
        or (row.capturedAt == marker.capturedAt and row.installId < marker.installId) then
        marker, conflict = row, false
      elseif row.capturedAt == marker.capturedAt and row.installId == marker.installId and row.lockoutCount ~= marker.lockoutCount then
        conflict = true
      end
    end
  end
  local locks, newer, identities, invalid = {}, {}, {}, false
  for _, row in ipairs(E:Rows("lockout_owned")) do
    if type(row) == "table" and row.characterKey == key then
      if not marker then
        if recordedLockout(row) then locks[#locks + 1] = row end
      elseif row.capturedAt == marker.capturedAt and row.installId == marker.installId then
        if not recordedLockout(row) then invalid = true
        else
          local identity = tostring(row.instanceId or row.instance) .. ":" .. tostring(row.difficultyId or row.difficulty or "")
          if identities[identity] then invalid = true end
          identities[identity] = true
          locks[#locks + 1] = row
        end
      elseif lockoutStamp(row.capturedAt) and row.capturedAt > marker.capturedAt and recordedLockout(row) then
        newer[#newer + 1] = row
      end
    end
  end
  if #newer > 0 then locks, marker = newer, nil end
  if marker and (conflict or invalid or #locks ~= marker.lockoutCount) then return {} end
  local now = date("!%Y-%m-%dT%H:%M:%SZ", time())
  for i = #locks, 1, -1 do if locks[i].resetAt <= now then table.remove(locks, i) end end
  table.sort(locks, function(a, b) return a.instance < b.instance end)
  return locks, marker and marker.capturedAt
end

local function savedLockoutLines(lines, key, details)
  local locks, capturedAt = savedLockouts(key)
  local status = #locks > 0 and (#locks .. " active") or (capturedAt and "No active lockouts" or "Unavailable")
  local source = capturedAt and (" · saved " .. capturedAt:sub(1, 16):gsub("T", " ") .. " UTC") or (#locks > 0 and " · saved by addon" or "")
  addLine(lines, "Saved lockouts", status .. source)
  for _, fact in ipairs(locks) do
    addLine(lines, fact.instance, number(fact.bossesKilledCount) .. " / " .. number(fact.bossesTotal)
      .. " bosses · resets " .. (details and fact.resetAt:sub(1, 16):gsub("T", " ") .. " UTC" or fact.resetAt:sub(1, 10)))
    if details and type(fact.bosses) == "table" then
      for _, boss in ipairs(fact.bosses) do
        if type(boss) == "table" and type(boss.name) == "string" and type(boss.killed) == "boolean" then
          addLine(lines, boss.name, boss.killed and "Defeated" or "Available")
        end
      end
    end
  end
end

local function detailedLockoutLines(row, playing, inCombat)
  local lines, active, complete, observedAt = {}
  if playing and not inCombat and E.Owned then active, complete, observedAt = E.Owned.LockoutDetails(row.key) end
  if not active then
    local status = (not playing and "Log in on this character for live details")
      or (inCombat and "Live lockouts resume after combat") or "No readable server response yet"
    addLine(lines, "Live lockouts", status)
    savedLockoutLines(lines, row.key, true)
    return lines
  end
  addLine(lines, "Live lockouts", #active .. " active" .. (complete and "" or " · partial"))
  addLine(lines, "Server response", date("!%b %d %H:%M UTC", observedAt))
  for _, entry in ipairs(active) do
    local kind = entry.raid == true and "Raid" or (entry.raid == false and "Dungeon" or "Instance")
    addLine(lines, entry.name, (entry.difficulty or kind) .. (entry.maxPlayers and (" · up to " .. entry.maxPlayers) or ""))
    local reset = entry.resetTime and date("!%b %d %H:%M UTC", entry.resetTime) or "Reset time unavailable"
    addLine(lines, "Lockout", reset .. (entry.extended == true and " · extended" or ""))
    addLine(lines, "Encounter progress", number(entry.killed) .. " / " .. number(entry.count) .. " bosses")
    if entry.locked == false then addLine(lines, "Status", "Unlocked · reset time shown") end
    if type(entry.bosses) ~= "table" then addLine(lines, "Per-boss status", "Unavailable")
    else
      for _, boss in ipairs(entry.bosses) do
        addLine(lines, boss.name, boss.killed == true and "Defeated" or (boss.killed == false and "Available" or "Unknown"))
      end
    end
  end
  local worldBossCount = read(GetNumSavedWorldBosses)
  if whole(worldBossCount, 0, 100) and type(GetSavedWorldBossInfo) == "function" then
    local worldBosses, now, partial = {}, time(), false
    for index = 1, worldBossCount do
      local name, _, reset = read(GetSavedWorldBossInfo, index)
      if type(name) == "string" and whole(reset, 1, 31 * 24 * 3600) then
        addLine(worldBosses, name, date("!%b %d %H:%M UTC", now + reset))
      elseif reset ~= 0 then partial = true end
    end
    addLine(lines, "World boss lockouts", #worldBosses .. " active" .. (partial and " · partial" or ""))
    for _, boss in ipairs(worldBosses) do lines[#lines + 1] = boss end
  end
  return lines
end

local function progressionLines(row, playing, inCombat)
  local lines, titles = {}, {}
  local cleared, tracked, source = dungeonProgress(row)
  addLine(lines, "Dungeons", source and (cleared .. " / " .. tracked .. " · " .. source) or "No history recorded")
  local count = 0
  for _, fact in ipairs(E:Rows("title_owned")) do
    if fact.characterKey == row.key and type(fact.titleIds) == "table" then
      for _, id in ipairs(fact.titleIds) do
        if whole(id, 1, 2000000000) and not titles[id] then titles[id], count = true, count + 1 end
      end
    end
  end
  addLine(lines, "Titles", count > 0 and (count .. " recorded") or "No titles recorded")
  savedLockoutLines(lines, row.key)
  if inCombat then addLine(lines, "Active quests", "Live progression resumes after combat")
  elseif playing then
    questLines(lines)
    local entries = E.Attunements and E.Attunements.Progress() or {}
    for _, entry in ipairs(entries) do
      local chain = entry.state
      addLine(lines, entry.name, chain.complete == nil and "Progress unavailable"
        or (chain.done .. " / " .. #chain.steps .. " attunement steps"))
    end
  else addLine(lines, "Active quests", "Log in on this character to read its quest log") end
  return lines
end

local SHEET_ROWS = 8

local function drawSheet(view)
  for i, visible in ipairs(view.rows) do
    local entry = view.entries[view.offset + i]
    visible.label:SetText(entry and entry[1] or "")
    visible.value:SetText(entry and entry[2] or "")
    visible.label:SetShown(entry ~= nil)
    visible.value:SetShown(entry ~= nil)
    visible.itemTip.itemLink = entry and entry.itemLink
    visible.itemTip:SetShown(visible.itemTip.itemLink ~= nil)
  end
  view.previous:SetEnabled(view.offset > 0)
  view.next:SetEnabled(view.offset + SHEET_ROWS < #view.entries)
  view.range:SetText((view.offset + 1) .. "–" .. math.min(view.offset + SHEET_ROWS, #view.entries) .. " / " .. #view.entries)
end

local function showSheet(view, row, playing)
  local inCombat = playing and read(InCombatLockdown) == true
  if view.setupEntry then view.setupEntry:SetEnabled(playing and not inCombat) end
  if view.simEntry then view.simEntry:SetEnabled(playing and not inCombat and E.SimulationProfile ~= nil) end
  if view.mode and (not playing or inCombat or (view.key and view.key ~= row.key)) then view.setMode(nil) end
  local captures = EverlootDB and EverlootDB.inventoryCapture == true
  local equipment = view.setupEntry and not view.mode and row.equipmentCondition
  local revision = view.lockouts and playing and E.Owned and E.Owned.lockoutRevision
  if view.mode == "status" then
    local _, waiting = E.Roster.Playtime()
    revision = E.Roster.playtimeRevision .. ":" .. tostring(not not waiting)
  elseif view.mode == "pvp" and E.WorldPvP and E:IsEnabled("worldpvp") then
    local kills = E.WorldPvP.Rows()
    revision = kills[#kills] or false
  end
  if view.key == row.key and view.playing == playing and view.inCombat == inCombat and view.captures == captures
    and view.lockoutRevision == revision and view.equipment == equipment then return end
  view.lockoutRevision = revision
  view.equipment = equipment
  view.key, view.playing, view.inCombat, view.captures, view.offset = row.key, playing, inCombat, captures, 0
  view.entries = view.collect(row, playing, inCombat)
  view.observed:SetText("Read " .. date("%H:%M"))
  drawSheet(view)
end

local function showCharacter(v, row, playing, roster)
  local d = v.detail
  d.name:SetText(nameOf(row))
  d.name:SetTextColor(U.ClassColor(row.class))
  d.stripe:SetColorTexture(U.ClassColor(row.class))
  local coords = CLASS_ICON_TCOORDS and row.class and CLASS_ICON_TCOORDS[row.class]
  if coords then
    d.icon:SetTexture("Interface\\TargetingFrame\\UI-Classes-Circles")
    d.icon:SetTexCoord(unpack(coords))
  else
    d.icon:SetTexture("Interface\\Icons\\INV_Misc_Book_09")
    d.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  end
  d.identity:SetText("Level " .. (row.level or "?") .. "  " .. (row.race or "") .. " " ..
    (classLabel(row) or "") .. (row.realm and ("  ·  " .. row.realm) or ""))
  d.played:SetText(playing and "Playing now" or (row.lastSeen and ("Last played " .. date("%Y-%m-%d", row.lastSeen)) or "Last played unknown"))
  d.played:SetTextColor(unpack(playing and colors.accent or colors.muted))
  local progress = row.xp and row.xpMax and row.xpMax > 0
  if progress then
    d.xp:SetMinMaxValues(0, row.xpMax)
    local earned = math.min(row.xp, row.xpMax)
    d.xp:SetValue(earned)
    local rested = math.min(row.rested or 0, row.xpMax - earned)
    if rested > 0 then
      d.rested:ClearAllPoints()
      d.rested:SetPoint("LEFT", d.xp, "LEFT", earned * (DETAIL_W - 28) / row.xpMax, 0)
      d.rested:SetSize(rested * (DETAIL_W - 28) / row.xpMax, 7)
    end
    d.rested:SetShown(rested > 0)
  end
  d.xp:SetShown(not not progress)
  d.xpLabel:SetText(progress and (math.floor(math.min(row.xp / row.xpMax, 1) * 100) .. "% to next level" ..
    (row.rested and row.rested > 0 and ("   ·   " .. row.rested .. " rested XP") or "")) or "Level progress unavailable")
  if v.tab ~= 5 and d.details.mode then d.details.setMode(nil) end
  for i, tab in ipairs(d.tabs) do
    if i == v.tab then tab:LockHighlight() else tab:UnlockHighlight() end
    d.pages[i]:SetShown(i == v.tab)
  end
  if v.tab == 1 then refreshOverview(d.overview, row)
  elseif v.tab == 2 then refreshStats(d.statistics, row, playing)
  elseif v.tab == 3 then refreshGuild(d.guild, row, playing)
  elseif v.tab == 4 then refreshWealth(d.wealth, row, roster)
  elseif v.tab == 5 then showSheet(d.details, row, playing)
  else showSheet(d.progression, row, playing) end
end

local CARD_OPTIONS = { { "professions", "Professions" }, { "progress", "Progress" }, { "gold", "Include gold" } }

local function cardText(value)
  return (tostring(value):gsub("[%c|]", " "))
end

local function refreshCard(view, row)
  local fields, lines = {}, {}
  local name = cardText(nameOf(row))
  local identity = cardText("Level " .. (row.level or "?") .. " " .. (row.race or "") .. " "
    .. (classLabel(row) or "") .. (row.realm and (" · " .. row.realm) or ""))
  view.name:SetText(name)
  view.name:SetTextColor(U.ClassColor(row.class))
  view.identity:SetText(identity)
  for _, option in ipairs(CARD_OPTIONS) do
    local key, title = option[1], option[2]
    view.options[key]:SetText(title .. (view.fields[key] and ": on" or ": off"))
  end
  if view.fields.progress then
    local itemLevel = number(row.itemLevel, "itemLevel")
    if itemLevel ~= DASH then
      fields[#fields + 1] = { row.itemLevelSource == "occupied" and "Avg. worn gear level" or "Equipped item level", itemLevel }
    end
    local done, tracked, source = dungeonProgress(row)
    if source then fields[#fields + 1] = { "Dungeons cleared", done .. " / " .. tracked .. " · " .. source } end
  end
  if view.fields.professions then
    for i = 1, math.min(#row.professions, 5) do
      local profession = row.professions[i]
      fields[#fields + 1] = { cardText(profession.name), rankText(profession) }
    end
  end
  if view.fields.gold and type(row.copper) == "number" and row.copper >= 0 and row.copper <= MAX_COPPER then
    fields[#fields + 1] = { "Gold on character", E.Coins(row.copper) }
  end
  view.empty:SetShown(#fields == 0 and not view.copyBox:IsShown())
  lines[1], lines[2] = name, identity
  for i, slot in ipairs(view.rows) do
    local field = fields[i]
    slot.title:SetText(field and field[1] or "")
    slot.value:SetText(field and field[2] or "")
    if field then lines[#lines + 1] = field[1] .. " — " .. field[2] end
  end
  view.shareText = table.concat(lines, "\n")
  if view.copyBox:IsShown() and view.copyBox:GetText() ~= view.shareText then
    view.copyBox:SetText(view.shareText)
    view.copyBox:HighlightText()
  end
end

local function closeCard(v)
  v.shareCard.fields = nil
  v.shareCard.shareText = nil
  v.shareCard.copyBox:ClearFocus()
  v.shareCard.copyBox:SetText("")
  v.shareCard.copyBox:Hide()
  v.shareCard.copyHint:Hide()
  v.shareCard.panel:Hide()
  v.body:Show()
end

local function refresh(f)
  local v = f.characters
  local rows, current = E.Roster.Rows(), E.Roster.Current()
  if v.sort == LEVEL_SORT then
    E.Roster.SortByProgress(rows)
  else
    local sort = SORTS[v.sort][2]
    table.sort(rows, function(a, b)
      local aa, bb = a[sort] or -1, b[sort] or -1
      if aa ~= bb then return aa > bb end
      if a.name ~= b.name then return (a.name or "") < (b.name or "") end
      return a.key < b.key
    end)
  end
  local selected, played, copper
  local places = {}
  for i, row in ipairs(rows) do
    places[row] = i
    if row.key == v.key then selected = row end
    if row.key == current then played = row end
    if type(row.copper) == "number" then copper = (copper or 0) + row.copper end
  end
  -- Nothing picked yet: the character being played, wherever it stands in the list, and the list scrolls to it.
  if not selected then selected, v.reveal = played or rows[1], true end
  if v.shareCard.fields then
    if selected and selected.key == v.key then return refreshCard(v.shareCard, selected) end
    closeCard(v)
  end
  v.key = selected and selected.key
  v.heading:SetText(#rows .. (#rows == 1 and " character" or " characters"))
  v.balance:SetText(copper and ("Recorded gold  " .. U.MoneyShort(copper)) or "")
  for i, control in ipairs(v.sorts) do if i == v.sort then control:LockHighlight() else control:UnlockHighlight() end end
  if v.reveal and selected then v.offset = math.max(math.min(v.offset, places[selected] - 1), places[selected] - ROWS) end
  v.reveal = nil
  v.offset = math.max(0, math.min(v.offset, #rows - ROWS))
  for i, line in ipairs(v.rows) do
    local row = rows[v.offset + i]
    line.key = row and row.key
    if row then
      line.name:SetText(nameOf(row))
      line.name:SetTextColor(U.ClassColor(row.class))
      local detail = row.key == current and "Playing" or classLabel(row)
      line.meta:SetText("Lv " .. (row.level or "?") .. (detail and ("  ·  " .. detail) or ""))
      line.active:SetShown(row == selected)
      line:Show()
    else line:Hide() end
  end
  v.detail:SetShown(selected ~= nil)
  v.share:SetShown(selected ~= nil)
  v.empty:SetShown(selected == nil)
  if not selected and v.detail.details.mode then v.detail.details.setMode(nil) end
  if selected then showCharacter(v, selected, selected.key == current, rows) end
end

local function buildCard(parent, f, v)
  local p = { panel = CreateFrame("Frame", nil, parent), rows = {}, options = {} }
  p.panel:SetAllPoints()
  p.panel:Hide()
  p.panel:SetScript("OnHide", function() if p.fields then closeCard(v) end end)
  label(p.panel, 28, -11, 260, 14, colors.gold):SetText("Character card preview")
  p.purpose = label(p.panel, 28, -26, 400, 11, colors.muted)
  p.purpose:SetText("A summary of this character to copy and share. Pick what it includes.")
  p.back = U.Control(p.panel, "Back to characters", 133, 22, 11)
  p.back:SetPoint("TOPRIGHT", -28, -6)
  p.back:SetScript("OnClick", function() closeCard(v); refresh(f) end)
  local card = panel(p.panel, 28, -40, 548, 264)
  local stripe = card:CreateTexture(nil, "ARTWORK")
  stripe:SetPoint("TOPLEFT")
  stripe:SetPoint("TOPRIGHT")
  stripe:SetHeight(2)
  stripe:SetColorTexture(unpack(colors.gold))
  p.name = label(card, 20, -18, 507, 24)
  p.identity = label(card, 20, -53, 507, 12, colors.muted)
  p.empty = label(card, 20, -89, 507, 12, colors.muted)
  p.empty:SetText("Nothing to show yet. Turn a section on, or play this character to record its stats.")
  for i = 1, 8 do
    local value, title = rowText(card, 20, -87 - (i - 1) * 20, 507, "", 246)
    value:SetJustifyH("RIGHT")
    p.rows[i] = { title = title, value = value }
  end
  for i, option in ipairs(CARD_OPTIONS) do
    local key = option[1]
    local button = U.Control(p.panel, "", 118, 22, 11)
    button:SetPoint("TOPLEFT", 28 + (i - 1) * 124, -317)
    button:SetScript("OnClick", function() p.fields[key] = not p.fields[key]; refresh(f) end)
    p.options[key] = button
  end
  p.copyHint = label(p.panel, 28, -351, 465, 11, colors.muted)
  p.copyHint:SetText("Press Ctrl+C to copy the selected summary. Press Esc to close it.")
  p.copyHint:Hide()
  p.copyBox = CreateFrame("EditBox", nil, card)
  p.copyBox:SetPoint("TOPLEFT", 20, -87)
  p.copyBox:SetSize(508, 160)
  p.copyBox:SetFontObject(GameFontHighlightSmall)
  p.copyBox:SetMultiLine(true)
  p.copyBox:SetAutoFocus(false)
  p.copyBox:Hide()
  local function showText(show)
    for _, slot in ipairs(p.rows) do slot.title:SetShown(not show); slot.value:SetShown(not show) end
    p.copyHint:SetShown(show)
    if show then
      p.empty:Hide()
      p.copyBox:SetText(p.shareText or "")
      p.copyBox:Show()
      p.copyBox:SetFocus()
      p.copyBox:HighlightText()
    else
      p.copyBox:ClearFocus()
      p.copyBox:SetText("")
      p.copyBox:Hide()
      refresh(f)
    end
    p.copy:SetText(show and "Show card" or "Select text to copy")
  end
  p.copyBox:SetScript("OnEscapePressed", function() showText(false) end)
  p.copy = U.Control(p.panel, "Select text to copy", 126, 22, 11)
  p.copy:SetPoint("TOPRIGHT", -28, -317)
  p.copy:SetScript("OnClick", function() showText(not p.copyBox:IsShown()) end)
  return p
end

local function buildOverview(body)
  local v = {}
  v.gear = counter(body, 0, 0, 123, "Equipped item level")
  v.gold = counter(body, 131, 0, 124, "Gold")
  v.dungeons = counter(body, 263, 0, 123, "Dungeons cleared")
  v.dungeons.value:SetPoint("TOPLEFT", 8, -19)
  v.dungeons.source = label(v.dungeons, 8, -36, 107, 9, colors.muted)
  v.dungeons:EnableMouse(true)
  v.dungeons:SetScript("OnEnter", function(self)
    if not GameTooltip then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:AddLine("Dungeons cleared")
    GameTooltip:AddLine("A dungeon is cleared when each of its bosses has a recorded kill.", 1, 1, 1, true)
    if self.fromWebsite then
      GameTooltip:AddLine("This count is from the website, whose dungeon list can be shorter than the one in Collection.", 1, 1, 1, true)
    end
    if self.websiteNote then GameTooltip:AddLine(self.websiteNote, 1, 1, 1, true) end
    GameTooltip:Show()
  end)
  v.dungeons:SetScript("OnLeave", function()
    if GameTooltip then GameTooltip:Hide() end
  end)
  v.zone = rowText(body, 0, -61, 386, "Zone", 75)
  v.bind = rowText(body, 0, -79, 386, "Hearthstone", 75)
  v.guild = rowText(body, 0, -97, 386, "Guild", 75)
  label(body, 0, -124, 386, 12, colors.gold):SetText("Professions")
  v.noProfessions = label(body, 0, -142, 386, 11, colors.muted)
  v.noProfessions:SetText("No professions recorded.")
  -- The two trade professions as cards in the stat cards' style, each with a skill bar; the secondaries as one
  -- strip of chips under them, icon and rank, the name on hover. No empty slot is drawn at any count.
  v.primary, v.secondary = {}, {}
  for i = 1, 2 do
    local card = panel(body, (i - 1) * 197, -138, 189, 34)
    card.icon = card:CreateTexture(nil, "ARTWORK")
    card.icon:SetPoint("TOPLEFT", 6, -6)
    card.icon:SetSize(22, 22)
    card.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
    card.name = label(card, 34, -5, 90, 11)
    card.rank = label(card, 124, -6, 57, 10, colors.muted)
    card.rank:SetJustifyH("RIGHT")
    card.bar = CreateFrame("StatusBar", nil, card)
    card.bar:SetPoint("TOPLEFT", 34, -21)
    card.bar:SetSize(147, 5)
    card.bar:SetStatusBarTexture("Interface\\Buttons\\WHITE8X8")
    card.bar:SetStatusBarColor(unpack(colors.gold))
    local track = card.bar:CreateTexture(nil, "BACKGROUND")
    track:SetAllPoints()
    track:SetColorTexture(unpack(colors.line))
    card:Hide()
    v.primary[i] = card
  end
  for i = 1, 3 do
    local chip = panel(body, (i - 1) * 64, -177, 58, 20)
    chip.icon = chip:CreateTexture(nil, "ARTWORK")
    chip.icon:SetPoint("TOPLEFT", 3, -2)
    chip.icon:SetSize(16, 16)
    chip.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
    chip.rank = label(chip, 23, -5, 32, 10)
    chip.rank:SetJustifyH("RIGHT")
    chip:EnableMouse(true)
    chip:SetScript("OnEnter", function(self)
      if not (self.tooltip and GameTooltip) then return end
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:SetText(self.tooltip)
      GameTooltip:Show()
    end)
    chip:SetScript("OnLeave", function()
      if GameTooltip then GameTooltip:Hide() end
    end)
    chip:Hide()
    v.secondary[i] = chip
  end
  return v
end

local function buildStats(body)
  local v = { fields = {} }
  v.health = counter(body, 0, 0, 189, "Health")
  v.resource = counter(body, 197, 0, 189, "Resource")
  for column, group in ipairs(STAT_GROUPS) do
    local x = (column - 1) * 197
    label(body, x, -62, 189, 12, colors.gold):SetText(group.title)
    for i, stat in ipairs(group.fields) do
      local value = rowText(body, x, -79 - (i - 1) * 14, 189, stat[1], 118)
      value:SetJustifyH("RIGHT")
      v.fields[#v.fields + 1] = { key = stat[2], percent = stat[3], value = value }
    end
  end
  v.note = label(body, 0, -191, 386, 10, colors.muted)
  return v
end

local function buildWealth(body, onScope)
  local v = { values = {}, all = false }
  v.character = U.Control(body, "This character", 108, 22, 11)
  v.character:SetPoint("TOPLEFT", 0, 0)
  v.character:SetScript("OnClick", function() v.all = false; onScope() end)
  v.account = U.Control(body, "Account", 80, 22, 11)
  v.account:SetPoint("TOPLEFT", 114, 0)
  v.account:SetScript("OnClick", function() v.all = true; onScope() end)
  for i, metric in ipairs(WEALTH) do
    local value = rowText(body, 0, -35 - (i - 1) * 19, 386, metric[2], 138)
    value:SetJustifyH("RIGHT")
    v.values[metric[1]] = value
  end
  v.note = label(body, 0, -173, 386, 10, colors.muted)
  v.peakNote = label(body, 0, -188, 386, 10, colors.muted)
  v.peakNote:SetText("Peak gold is per character and is never added across the account.")
  return v
end

local function guildList(parent, x, title)
  label(parent, x, -110, 190, 11, colors.gold):SetText(title)
  local lines = {}
  for i = 1, 4 do
    local y = -130 - (i - 1) * 14
    local name = label(parent, x, y, 147, 10)
    local when = label(parent, x + 150, y, 38, 9, colors.muted)
    when:SetJustifyH("RIGHT")
    lines[i] = { name = name, when = when, }
  end
  return lines
end

local function buildGuild(body)
  local v = {}
  v.name = label(body, 0, 0, 259, 16, colors.gold)
  v.rank = label(body, 0, -24, 386, 11, colors.muted)
  v.directory = U.Control(body, "Open Guilds", 110, 21, 11)
  v.directory:SetPoint("TOPRIGHT", 0, 0)
  v.details = CreateFrame("Frame", nil, body)
  v.details:SetAllPoints()
  v.members = counter(v.details, 0, -52, 123, "Members")
  v.online = counter(v.details, 131, -52, 124, "Online when read")
  v.bosses = counter(v.details, 263, -52, 123, "Bosses recorded")
  v.recent = guildList(v.details, 0, "Recent guild kills")
  v.lockouts = guildList(v.details, 197, "Raid lockouts · resets")
  v.note = label(body, 0, -190, 386, 10, colors.muted)
  return v
end

local function buildSheet(body, collect, onRefresh, links)
  local v = { rows = {}, links = {}, collect = collect }
  body:SetScript("OnHide", function()
    if v.mode then v.setMode(nil) end
    if v.reset then v.reset() end
    v.key = nil
  end)
  for i, link in ipairs(links) do
    local control = U.Control(body, link[1], 96, 22, 11)
    control:SetPoint("TOPLEFT", (i - 1) * 102, 0)
    control:SetScript("OnClick", function() U.Open(link[2]) end)
    v.links[i] = control
  end
  v.refresh = U.Control(body, "Refresh", 70, 22, 11)
  v.refresh:SetPoint("TOPRIGHT", 0, 0)
  v.refresh:SetScript("OnClick", function()
    if v.mode == "macros" then v.setMode("bars") else v.key = nil end
    if v.mode == "status" then E.Roster.RequestPlaytime() end
    onRefresh()
  end)
  for i = 1, SHEET_ROWS do
    local y = -32 - (i - 1) * 17
    local tip = CreateFrame("Frame", nil, body)
    tip:SetPoint("TOPLEFT", 0, y + 1)
    tip:SetSize(184, 15)
    tip:EnableMouse(true)
    tip:SetScript("OnEnter", function(self)
      if not self.itemLink or not GameTooltip then return end
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      local ok = pcall(GameTooltip.SetHyperlink, GameTooltip, self.itemLink)
      if ok then GameTooltip:Show() else GameTooltip:Hide() end
    end)
    tip:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
    tip:Hide()
    v.rows[i] = { label = label(body, 0, y, 184, 11), value = label(body, 188, y, 198, 10, colors.muted), itemTip = tip }
  end
  local function page(text, x, move)
    local button = U.Control(body, text, 73, 20, 11)
    button:SetPoint("TOPLEFT", x, -177)
    button:SetScript("OnClick", function()
      local nextOffset = v.offset + move
      if nextOffset >= 0 and nextOffset < #v.entries then v.offset = nextOffset; drawSheet(v) end
    end)
    return button
  end
  v.previous = page("Previous", 0, -SHEET_ROWS)
  v.next = page("Next", 79, SHEET_ROWS)
  v.range = label(body, 164, -182, 172, 10, colors.muted)
  v.observed = label(body, 289, -182, 97, 10, colors.muted)
  v.observed:SetJustifyH("RIGHT")
  return v
end

local SETUP = {
  { "Back", nil, 31 }, { "Spells", "spells", 38 }, { "Bars", "bars", 32 }, { "Wallet + pet", "wallet", 59 },
  { "PvP", "pvp", 28 }, { "Status", "status", 37 }, { "Reveal macros", "macros", 70 },
}
local LIVE_DATA = { spells = spellbookLines, bars = actionLines, wallet = walletLines, pvp = pvpLines,
  status = statusLines, macros = macroLines }

local function buildDetails(body, onRefresh)
  local v
  v = buildSheet(body, function(row, playing, inCombat)
    if v.mode == "sim" then
      local profile, reason = E.SimulationProfile.Export()
      v.simHint:SetText(profile and "Ctrl+C copies your profile. The export stays on this computer." or reason)
      v.simBox:SetText(profile or "")
      v.simBox:SetShown(profile ~= nil)
      if profile then v.simBox:SetFocus(); v.simBox:HighlightText() end
      return {}
    end
    if v.mode then return LIVE_DATA[v.mode]() end
    return detailLines(row, playing, inCombat)
  end, onRefresh, { { "Professions", "professions" }, { "Live setup" }, { "Sim profile" } })
  v.setupEntry, v.simEntry, v.setup = v.links[2], v.links[3], {}
  v.simHint = label(body, 0, -33, 386, 11, colors.muted)
  v.simHint:Hide()
  v.simBox = CreateFrame("EditBox", nil, body, "InputBoxTemplate")
  v.simBox:SetPoint("TOPLEFT", 5, -55)
  v.simBox:SetSize(376, 23)
  v.simBox:SetAutoFocus(false)
  v.simBox:Hide()
  local x = 0
  for i, entry in ipairs(SETUP) do
    local button = U.Control(body, entry[1], entry[3], 22, 11)
    button:SetPoint("TOPLEFT", x, 0)
    button:SetScript("OnClick", function()
      v.setMode(v.mode == "macros" and entry[2] == "macros" and "bars" or entry[2])
      onRefresh()
    end)
    button:Hide()
    v.setup[i] = button
    x = x + entry[3] + 3
  end
  function v.setMode(mode)
    if v.mode == "macros" then
      -- Drop cached macro text, including the rendered rows, as soon as this view is left.
      v.entries = {}
      for _, row in ipairs(v.rows) do row.label:SetText(""); row.value:SetText("") end
    end
    if v.mode == "sim" then
      v.simBox:ClearFocus()
      v.simBox:SetText("")
      v.simBox:Hide()
    end
    v.key, v.mode = nil, mode
    v.refresh:SetText(mode == "status" and "Read playtime" or mode == "sim" and "Reread" or "Refresh")
    v.simHint:SetShown(mode == "sim")
    for _, control in ipairs({ v.previous, v.next, v.range, v.observed }) do control:SetShown(mode ~= "sim") end
    for _, control in ipairs(v.links) do control:SetShown(mode == nil) end
    for i, control in ipairs(v.setup) do
      control:SetShown(mode ~= nil and (mode ~= "sim" or i == 1))
      if mode and SETUP[i][2] == mode then control:LockHighlight() else control:UnlockHighlight() end
    end
    v.setup[#SETUP]:SetText(mode == "macros" and "Hide macros" or "Reveal macros")
  end
  v.setupEntry:SetScript("OnClick", function() v.setMode("spells"); onRefresh() end)
  v.simEntry:SetScript("OnClick", function()
    if E.SimulationProfile then v.setMode("sim"); onRefresh() end
  end)
  v.simBox:SetScript("OnEscapePressed", function() v.setMode(nil); onRefresh() end)
  return v
end

local function buildProgression(body, onRefresh)
  local v
  v = buildSheet(body, function(row, playing, inCombat)
    if v.lockouts then return detailedLockoutLines(row, playing, inCombat) end
    return progressionLines(row, playing, inCombat)
  end, onRefresh, { { "Attunements", "attunements" }, { "Collection", "collection" }, { "Lockout details" } })
  local switch = v.links[3]
  switch:SetScript("OnClick", function()
    v.lockouts, v.key = not v.lockouts, nil
    switch:SetText(v.lockouts and "Progression" or "Lockout details")
    onRefresh()
  end)
  function v.reset()
    v.lockouts = false
    switch:SetText("Lockout details")
  end
  return v
end

local function build(f, parent)
  local v = { sort = LEVEL_SORT, tab = 1, offset = 0, rows = {}, sorts = {} }
  f.characters = v
  v.shareCard = buildCard(parent, f, v)
  v.body = CreateFrame("Frame", nil, parent)
  v.body:SetAllPoints()
  parent = v.body
  v.heading = label(parent, 8, -7, 190, 14, colors.gold)
  v.balance = label(parent, 283, -7, 313, 11, colors.muted)
  v.balance:SetJustifyH("RIGHT")
  for i, sort in ipairs(SORTS) do
    local control = U.Control(parent, sort[1], 82, 22, 11)
    control:SetPoint("TOPLEFT", 8 + (i - 1) * 88, -31)
    control:SetScript("OnClick", function() v.sort, v.offset = i, 0; refresh(f) end)
    v.sorts[i] = control
  end

  local roster = panel(parent, 8, -62, 164, 324)
  roster:EnableMouseWheel(true)
  roster:SetScript("OnMouseWheel", function(_, delta)
    v.offset = v.offset + (delta < 0 and 1 or -1)
    refresh(f)
  end)
  for i = 1, ROWS do
    local line = U.Control(roster, "", 156, 30)
    line:SetPoint("TOPLEFT", 4, -4 - (i - 1) * 32)
    line:SetScript("OnClick", function(self) v.key = self.key; refresh(f) end)
    line.name = label(line, 9, -2, 141, 11)
    line.meta = label(line, 9, -16, 141, 10, colors.muted)
    line.active = line:CreateTexture(nil, "ARTWORK")
    line.active:SetPoint("TOPLEFT")
    line.active:SetPoint("BOTTOMLEFT")
    line.active:SetWidth(2)
    line.active:SetColorTexture(unpack(colors.accent))
    v.rows[i] = line
  end

  v.empty = label(parent, 190, -83, 402, 12, colors.muted)
  v.empty:SetText("Log in with a character to start your roster.")
  local d = panel(parent, WIDTH - DETAIL_W - 8, -62, DETAIL_W, 324)
  v.detail = d
  v.share = U.Control(parent, "Preview card", 109, 22, 11)
  v.share:SetPoint("TOPLEFT", 278, -31)
  v.share:SetScript("OnClick", function()
    if d.details.mode then d.details.setMode(nil) end
    v.shareCard.fields = { professions = true, progress = true, gold = false }
    v.shareCard.copy:SetText("Select text to copy")
    for _, slot in ipairs(v.shareCard.rows) do slot.title:Show(); slot.value:Show() end
    v.body:Hide()
    v.shareCard.panel:Show()
    refresh(f)
  end)
  d.stripe = d:CreateTexture(nil, "ARTWORK")
  d.stripe:SetPoint("TOPLEFT")
  d.stripe:SetPoint("TOPRIGHT")
  d.stripe:SetHeight(2)
  d.icon = d:CreateTexture(nil, "ARTWORK")
  d.icon:SetPoint("TOPLEFT", 14, -11)
  d.icon:SetSize(29, 29)
  d.name = label(d, 53, -9, DETAIL_W - 64, 18)
  d.identity = label(d, 53, -31, DETAIL_W - 64, 10)
  d.played = label(d, 14, -48, DETAIL_W - 28, 10, colors.muted)
  d.played:SetJustifyH("RIGHT")
  d.xp = CreateFrame("StatusBar", nil, d)
  d.xp:SetPoint("TOPLEFT", 14, -63)
  d.xp:SetSize(DETAIL_W - 28, 7)
  d.xp:SetStatusBarTexture("Interface\\Buttons\\WHITE8X8")
  d.xp:SetStatusBarColor(unpack(colors.accent))
  local track = d.xp:CreateTexture(nil, "BACKGROUND")
  track:SetAllPoints()
  track:SetColorTexture(unpack(colors.line))
  d.rested = d.xp:CreateTexture(nil, "ARTWORK")
  d.rested:SetColorTexture(0.45, 0.56, 0.38, 1)
  d.xpLabel = label(d, 14, -74, DETAIL_W - 28, 10, colors.muted)
  d.tabs, d.pages = {}, {}
  local tabX = 14
  for i, info in ipairs(TABS) do
    local tab = U.Control(d, info[1], info[2], 21, 11)
    tab:SetPoint("TOPLEFT", tabX, -91)
    tabX = tabX + info[2] + 4
    tab:SetScript("OnClick", function()
      v.tab = i
      if i == 5 then d.details.key = nil elseif i == 6 then d.progression.key = nil end
      refresh(f)
    end)
    d.tabs[i] = tab
    local page = CreateFrame("Frame", nil, d)
    page:SetPoint("TOPLEFT", 14, -121)
    page:SetSize(DETAIL_W - 28, 202)
    d.pages[i] = page
  end
  d.overview = buildOverview(d.pages[1])
  d.statistics = buildStats(d.pages[2])
  d.guild = buildGuild(d.pages[3])
  d.wealth = buildWealth(d.pages[4], function() refresh(f) end)
  d.details = buildDetails(d.pages[5], function() refresh(f) end)
  d.progression = buildProgression(d.pages[6], function() refresh(f) end)
  d.guild.directory:SetScript("OnClick", function() if U.OpenGuilds then U.OpenGuilds(v.key) end end)
end

function U.OpenCharacter(key)
  if not U.Open("characters") then return end
  local view = U.frame.characters
  if view.shareCard.fields then closeCard(view) end
  view.key, view.tab, view.reveal = key, 1, true
  refresh(U.frame)
end

U.Views.characters = { build = build, refresh = function(f)
  E.Roster.Update()
  refresh(f)
end }
