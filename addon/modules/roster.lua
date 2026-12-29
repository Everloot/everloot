-- Own characters only: one row per character the player logs in with, for the window's Home. Name, realm,
-- class token, level, faction, gold (only while the gold module is on) and professions, under the same opaque
-- key the completion module uses (core.lua, E.CharacterKey). It is not a record: nothing here goes through
-- E:Store and EverlootDB.records is never written. Desktop can send the character's surname with its own linked
-- boss history. The roster table itself is kept on the computer.
-- No other player's name is read.
--
-- Calls, each guarded and read through E.Readable; a missing or unreadable value records nothing for that field:
--   UnitName, GetRealmName, UnitClass, UnitLevel, UnitFactionGroup, GetMoney, GetProfessions, GetProfessionInfo
-- XP, gear summary and condition, combat stats, and guild membership are kept for the character view.

local E = Everloot
local R = {}
E.Roster = R

local MAX_TEXT = 64

--- Bumped by every write to EverlootDB.roster, so a reader that caches by realm membership (the ledger's item history)
--- sees a change without walking the roster.
R.revision = 0
R.playtimeRevision = 0
local playtime, pendingPlaytime
local pendingEquipment

--- One guarded call to a global game function: its values, or nothing on a missing function or an error.
local function call(name, ...)
  local fn = _G[name]
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d = pcall(fn, ...)
  if not ok then return nil end
  return E.Readable(a), E.Readable(b), E.Readable(c), E.Readable(d)
end

local function text(value)
  if type(value) ~= "string" or value == "" or #value > MAX_TEXT then return nil end
  return value
end

local function whole(value)
  if type(value) ~= "number" or value < 0 or value ~= math.floor(value) then return nil end
  return value
end

--- The profession list, or nil when this client has no profession API. Each entry: name, icon, rank, maxRank.
local function readProfessions()
  if type(GetProfessions) ~= "function" or type(GetProfessionInfo) ~= "function" then return nil end
  -- Five slots (two professions, archaeology, fishing, cooking); one the character has not filled is nil.
  local got = { pcall(GetProfessions) }
  if not got[1] then return nil end
  local list = {}
  for slot = 2, 6 do
    local index = got[slot]
    if type(index) == "number" then
      local okInfo, name, icon, rank, maxRank = pcall(GetProfessionInfo, index)
      name = okInfo and E.Readable(name)
      if text(name) then
        list[#list + 1] = { name = name, icon = whole(E.Readable(icon)), rank = whole(E.Readable(rank)), maxRank = whole(E.Readable(maxRank)),
          primary = slot <= 3 }
      end
    end
  end
  return list
end

local function numeric(value)
  if type(value) == "number" and value >= 0 and value < math.huge then return value end
end

local ATTRIBUTES = { "strength", "agility", "stamina", "intellect", "spirit" }

local function readStats()
  local stats = {}
  for i, key in ipairs(ATTRIBUTES) do
    local _, effective = call("UnitStat", "player", i)
    stats[key] = numeric(effective)
  end
  local _, armor = call("UnitArmor", "player")
  stats.armor = numeric(armor)
  stats.health = numeric((call("UnitHealthMax", "player")))
  stats.resource = numeric((call("UnitPowerMax", "player")))
  local _, resource = call("UnitPowerType", "player")
  stats.resourceType = text(resource)
  local power, bonus, penalty = call("UnitAttackPower", "player")
  if numeric(power) and type(bonus) == "number" and type(penalty) == "number" then
    stats.attackPower = numeric(power + bonus + penalty)
  end
  power, bonus, penalty = call("UnitRangedAttackPower", "player")
  if numeric(power) and type(bonus) == "number" and type(penalty) == "number" then
    stats.rangedAttackPower = numeric(power + bonus + penalty)
  end
  if type(GetSpellBonusDamage) == "function" then
    for school = 2, 7 do
      local spellPower = numeric((call("GetSpellBonusDamage", school)))
      if spellPower then stats.spellPower = math.max(stats.spellPower or 0, spellPower) end
    end
  end
  stats.healing = numeric((call("GetSpellBonusHealing")))
  stats.crit = numeric((call("GetCritChance")))
  stats.spellCrit = numeric((call("GetSpellCritChance")))
  stats.dodge = numeric((call("GetDodgeChance")))
  stats.parry = numeric((call("GetParryChance")))
  stats.block = numeric((call("GetBlockChance")))
  -- A restricted read can expose the power type by itself.
  for key in pairs(stats) do if key ~= "resourceType" then return stats end end
end

-- Slots with combat gear on Forever. The fallback measures occupied slots, excluding shirts and tabards.
local GEAR_SLOTS = { 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18 }

-- Save one complete slot list only on native equipment events. An unreadable item ID is not an empty slot.
local function captureEquipment()
  local key = E:IsEnabled("roster") and E.CharacterKey()
  local row = key and EverlootDB.roster and EverlootDB.roster[key]
  if not row or type(GetInventoryItemID) ~= "function" then return end
  if call("InCombatLockdown") == true then pendingEquipment = key; return end
  pendingEquipment = nil
  local slots = {}
  for slot = 0, 19 do
    local ok, id = pcall(GetInventoryItemID, "player", slot)
    if not ok or (issecretvalue and issecretvalue(id)) then return end
    local entry = { slot = slot }
    if id ~= nil then
      if not whole(id) or id < 1 or id > 2000000000 then return end
      entry.itemId = id
      local current, maximum = call("GetInventoryItemDurability", slot)
      if whole(current) and whole(maximum) and maximum >= 1 and maximum <= 1000000 and current <= maximum then
        entry.current, entry.maximum = current, maximum
      end
    end
    slots[#slots + 1] = entry
  end
  local serverAt = whole((call("GetServerTime")))
  local serverClock = serverAt and serverAt > 0 and serverAt <= 4102444800
  row.equipmentCondition = { observedAt = serverClock and serverAt or time(), slots = slots, serverClock = serverClock and true or nil }
  R.revision = R.revision + 1
end

local function readItemLevel()
  local _, equipped = call("GetAverageItemLevel")
  if numeric(equipped) and equipped > 0 then return equipped, "equipped" end
  local itemLevel = C_Item and C_Item.GetDetailedItemLevelInfo or GetDetailedItemLevelInfo
  if type(itemLevel) ~= "function" or type(GetInventoryItemID) ~= "function" then return end
  local total, count = 0, 0
  for _, slot in ipairs(GEAR_SLOTS) do
    local id = call("GetInventoryItemID", "player", slot)
    local link = call("GetInventoryItemLink", "player", slot)
    if id or link then
      if type(link) ~= "string" then return nil, "pending" end
      local ok, level = pcall(itemLevel, link)
      level = ok and numeric(E.Readable(level))
      if not level or level == 0 then return nil, "pending" end
      total, count = total + level, count + 1
    end
  end
  if count > 0 then return total / count, "occupied" end
  return nil, "empty"
end

local function questRead(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, first, second = pcall(fn, ...)
  if ok then return E.Readable(first), E.Readable(second) end
end

function R.QuestLog(includeObjectives)
  local api = C_QuestLog
  if type(api) ~= "table" then return nil end
  local count, expected = questRead(api.GetNumQuestLogEntries)
  if not whole(count) or count > 1000 then return nil end
  local rows, complete, seen = {}, true, {}
  for index = 1, count do
    local info = questRead(api.GetInfo, index)
    if type(info) ~= "table" then complete = false
    elseif E.Readable(info.isHeader) ~= true and E.Readable(info.isHidden) ~= true then
      local id, title = E.Readable(info.questID), text(E.Readable(info.title))
      if whole(id) and id > 0 and id <= 2000000000 and title and #title <= 160 and not seen[id] and #rows < 100 then
        seen[id] = true
        local ready = questRead(api.ReadyForTurnIn, id)
        if type(ready) ~= "boolean" then
          local status = E.Readable(info.isComplete)
          if status == true or status == 1 then ready = true
          elseif status == false or status == 0 then ready = false end
        end
        local row = { id = id, title = title, ready = ready }
        if includeObjectives then
          local objectives = questRead(api.GetQuestObjectives, id)
          if type(objectives) == "table" and #objectives <= 20 then
            local saved = {}
            for _, value in ipairs(objectives) do
              local obj = E.Readable(value)
              local label = type(obj) == "table" and text(E.Readable(obj.text))
              local have = label and E.Readable(obj.numFulfilled)
              local need = label and E.Readable(obj.numRequired)
              if label and #label <= 240 then
                saved[#saved + 1] = { text = label,
                  have = whole(have) and have <= 1000000 and have or nil,
                  need = whole(need) and need <= 1000000 and need or nil,
                  finished = E.Readable(obj.finished) == true }
              end
            end
            if #saved == #objectives then row.objectives = saved end
          end
        end
        rows[#rows + 1] = row
      else complete = false end
    end
  end
  return rows, complete and (expected == nil or expected == #rows)
end

local function updateGuild(row)
  if call("IsInGuild") == false then
    row.guild = { member = false }
    return
  end
  local name, rank = call("GetGuildInfo", "player")
  name = text(name)
  if not name then return end
  local total, online = call("GetNumGuildMembers")
  total, online = whole(total), whole(online)
  local level = whole((call("GetGuildLevel")))
  row.guild = {
    member = true, name = name, rank = text(rank),
    count = total and total > 0 and total or nil,
    online = total and total > 0 and online and online <= total and online or nil,
    level = level and level > 0 and level or nil, seen = time(),
  }
end

--- This character's own facts into EverlootDB.roster[key]; a value that cannot be read leaves that field as it was.
--- keepProfessions skips the profession read: at logout the book reads empty and would wipe the stored list.
--- moneyEvent says the purse itself changed (PLAYER_MONEY): only then is a read of 0 believed over a stored
--- balance, because the purse also reads 0 at logout and in the first moments after login.
function R.Update(includeDetails, keepProfessions, moneyEvent)
  if not E:IsEnabled("roster") then return end
  local key, class, level = E.CharacterKey()
  if not key then return end
  EverlootDB.roster = EverlootDB.roster or {}
  local row = EverlootDB.roster[key] or {}
  EverlootDB.roster[key] = row
  R.revision = R.revision + 1
  local name, surname = call("UnitName", "player")
  row.name = text(name) or row.name
  row.surname = text(surname)
  -- The realm the client names, else the one remembered for this server id (core.lua E.RealmIdentity): a character
  -- first seen while the client's name was blank is not left without a realm, and the id itself is stored so the Gold
  -- page can group by the server when a name is missing.
  local realm, realmId = E.RealmIdentity()
  row.realm = text(realm) or row.realm
  row.realmId = realmId or row.realmId
  row.class = class
  row.className = text((call("UnitClass", "player"))) or row.className
  row.race = text((call("UnitRace", "player"))) or row.race
  row.zone = text((call("GetRealZoneText"))) or row.zone
  row.bind = text((call("GetBindLocation"))) or row.bind
  local xp, maximum = whole((call("UnitXP", "player"))), whole((call("UnitXPMax", "player")))
  if xp and maximum then
    row.xp, row.xpMax = xp, maximum
    if type(GetXPExhaustion) == "function" then
      local ok, rested = pcall(GetXPExhaustion)
      if ok then
        local visible = E.Readable(rested)
        if whole(visible) then row.rested = visible
        elseif type(rested) == "nil" then row.rested = 0 end
      end
    end
  end
  if includeDetails ~= false then
    local itemLevel, itemLevelSource = readItemLevel()
    if itemLevelSource then row.itemLevel, row.itemLevelSource = itemLevel, itemLevel and itemLevelSource end
    local stats = readStats()
    if stats then row.stats, row.statsSeen = stats, time() end
    local _, effective = call("UnitResistance", "player", 2)
    local fire = whole(effective)
    row.fireResistance = fire and fire <= 1000000 and { value = fire, observedAt = time() } or nil
    updateGuild(row)
  end
  row.level = level
  row.faction = text((call("UnitFactionGroup", "player"))) or row.faction
  row.lastSeen = time()
  if keepProfessions and E.Attunements then
    local onyxia = E.Attunements.OnyxiaReadiness()
    if onyxia then onyxia.observedAt = row.lastSeen end
    row.onyxia = onyxia
  end
  if keepProfessions then
    local quests, complete = R.QuestLog(true)
    if quests then row.questLog = { observedAt = row.lastSeen, quests = quests, complete = complete } end
  end
  if E:IsEnabled("gold") then
    local copper = whole((call("GetMoney")))
    if copper == 0 and not moneyEvent and (whole(row.copper) or 0) > 0 then copper = nil end
    if copper then
      row.copper = copper
      row.peakCopper = math.max(whole(row.peakCopper) or 0, copper)
    end
  else
    row.copper, row.peakCopper = nil, nil
  end
  local professions = not keepProfessions and readProfessions()
  if keepProfessions then
    row.professions = row.professions or {}
  elseif professions then
    row.professions = professions
    E:SetNote("roster", "ready")
  else
    row.professions = row.professions or {}
    E:SetNote("roster", "ready; professions: no API")
  end
end

--- The key of the character logged in now, or nil when it cannot be read.
function R.Current()
  return (E.CharacterKey())
end

--- Ask for the game's asynchronous playtime reply only when the player clicks its local read control.
function R.RequestPlaytime()
  local key = R.Current()
  if not key or not E:IsEnabled("roster") or type(RequestTimePlayed) ~= "function" then return end
  if InCombatLockdown and call("InCombatLockdown") == true then return end
  local now = time()
  if pendingPlaytime and pendingPlaytime.key == key and now - pendingPlaytime.requestedAt < 30 then return end
  if playtime and playtime.key == key and now - playtime.observedAt < 10 then return end
  pendingPlaytime = { key = key, requestedAt = now }
  R.playtimeRevision = R.playtimeRevision + 1
  if not pcall(RequestTimePlayed) then pendingPlaytime = nil end
end

--- The latest local reading and whether the client's reply is still pending.
function R.Playtime()
  local key = R.Current()
  if not key or not E:IsEnabled("roster") then return nil, false end
  return playtime and playtime.key == key and playtime or nil,
    pendingPlaytime and pendingPlaytime.key == key and time() - pendingPlaytime.requestedAt < 30
end

--- Every stored character as { key, name, realm, realmId, class, level, faction, professions, lastSeen, copper,
--- peakCopper }, sorted by realm, then name.
function R.Rows()
  local out = {}
  local roster = EverlootDB and EverlootDB.roster
  -- A saved entry this file cannot read (not a table, or not under a text key) is left out, and the sort compares
  -- only text, so one damaged character cannot stop the list for every caller.
  for key, row in pairs(type(roster) == "table" and roster or {}) do
    if type(key) == "string" and type(row) == "table" then
      local copy = { key = key }
      for field, value in pairs(row) do copy[field] = value end
      copy.professions = copy.professions or {}
      out[#out + 1] = copy
    end
  end
  local function sortText(value) return type(value) == "string" and value or "" end
  table.sort(out, function(a, b)
    local ra, rb = sortText(a.realm), sortText(b.realm)
    if ra ~= rb then return ra < rb end
    local na, nb = sortText(a.name), sortText(b.name)
    if na ~= nb then return na < nb end
    return a.key < b.key
  end)
  return out
end

--- How far into the level a character was when last seen (0 to 1), or nil when either number is missing.
local function levelShare(row)
  local xp, needed = row.xp, row.xpMax
  if type(xp) == "number" and type(needed) == "number" and needed > 0 then return xp / needed end
end

--- Sorts Rows() in place, furthest along first, and returns it: the order Home and Characters share. Highest level;
--- then the larger share of the level, or at the maximum level the higher item level; then the name. A missing value
--- goes last in its step. Rows() keeps its own order, which other pages use.
function R.SortByProgress(rows)
  local function number(value) return type(value) == "number" and value or -1 end
  local function progress(row)
    if number(row.level) >= E.MAX_LEVEL then return number(row.itemLevel) end
    return number(levelShare(row))
  end
  table.sort(rows, function(a, b)
    local la, lb = number(a.level), number(b.level)
    if la ~= lb then return la > lb end
    local pa, pb = progress(a), progress(b)
    if pa ~= pb then return pa > pb end
    local na, nb = type(a.name) == "string" and a.name or "", type(b.name) == "string" and b.name or ""
    if na ~= nb then return nb == "" or (na ~= "" and na < nb) end
    return a.key < b.key
  end)
  return rows
end

--- Removes one character from the roster.
function R.Forget(key)
  if E.Inventory then E.Inventory.Forget(key) end
  if E.Cooldowns then E.Cooldowns.Forget(key) end
  if EverlootDB and type(EverlootDB.ownedListings) == "table" then EverlootDB.ownedListings[key] = nil end
  if EverlootDB and EverlootDB.roster then EverlootDB.roster[key] = nil end
  R.revision = R.revision + 1
end

E:RegisterModule("roster", function()
  local f = E.frame
  -- A row saved while the client's realm name was blank: filled from the identity now, when it is known, so the
  -- saved file from before this fix does not keep the character under "Realm unknown" until its next login.
  local key = R.Current()
  local row = key and type(EverlootDB.roster) == "table" and EverlootDB.roster[key]
  if row and not text(row.realm) then
    local realm, realmId = E.RealmIdentity()
    if realm then row.realm = realm end
    if realmId then row.realmId = realmId end
  end
  local watched = {
    PLAYER_ENTERING_WORLD = true, PLAYER_LEVEL_UP = true, SKILL_LINES_CHANGED = true,
    PLAYER_MONEY = true, PLAYER_XP_UPDATE = true, UPDATE_EXHAUSTION = true,
    ZONE_CHANGED_NEW_AREA = true, HEARTHSTONE_BOUND = true, PLAYER_EQUIPMENT_CHANGED = true, PLAYER_LOGOUT = true,
    PLAYER_AVG_ITEM_LEVEL_UPDATE = true, PLAYER_GUILD_UPDATE = true, GUILD_ROSTER_UPDATE = true,
    TIME_PLAYED_MSG = true, UPDATE_INVENTORY_DURABILITY = true, PLAYER_REGEN_ENABLED = true,
  }
  for name in pairs(watched) do
    pcall(function() f:RegisterEvent(name) end)
  end
  local detailEvents = {
    PLAYER_ENTERING_WORLD = true, PLAYER_LEVEL_UP = true, PLAYER_EQUIPMENT_CHANGED = true,
    PLAYER_AVG_ITEM_LEVEL_UPDATE = true, PLAYER_LOGOUT = true,
  }
  f:HookScript("OnEvent", function(_, event, unit, second)
    if not watched[event] then return end
    if event == "PLAYER_REGEN_ENABLED" then
      if pendingEquipment and pendingEquipment == R.Current() then captureEquipment() end
      pendingEquipment = nil
      return
    end
    if event == "UPDATE_INVENTORY_DURABILITY" then captureEquipment(); return end
    if event == "TIME_PLAYED_MSG" then
      if not pendingPlaytime then return end
      local key, now = R.Current(), time()
      local total, level = whole(E.Readable(unit)), whole(E.Readable(second))
      if E:IsEnabled("roster") and pendingPlaytime.key == key and now - pendingPlaytime.requestedAt < 30
        and total and total <= 2147483647 and level and level <= total then
        playtime = { key = key, total = total, level = level, observedAt = now }
      end
      pendingPlaytime = nil
      R.playtimeRevision = R.playtimeRevision + 1
      return
    end
    if event == "PLAYER_LOGOUT" or (event == "PLAYER_ENTERING_WORLD" and
      ((playtime and playtime.key ~= R.Current()) or (pendingPlaytime and pendingPlaytime.key ~= R.Current()))) then
      playtime, pendingPlaytime = nil, nil
      R.playtimeRevision = R.playtimeRevision + 1
    end
    if event == "PLAYER_LOGOUT" then pendingEquipment = nil end
    if event == "PLAYER_MONEY" and not E:IsEnabled("gold") then return end
    if event == "GUILD_ROSTER_UPDATE" or event == "PLAYER_GUILD_UPDATE" then
      if event == "PLAYER_GUILD_UPDATE" and unit and unit ~= "player" then return end
      local key = E:IsEnabled("roster") and R.Current()
      local row = key and EverlootDB.roster and EverlootDB.roster[key]
      if row then updateGuild(row) end
      return
    end
    R.Update(detailEvents[event] == true, event == "PLAYER_LOGOUT", event == "PLAYER_MONEY")
    if event == "PLAYER_ENTERING_WORLD" or event == "PLAYER_EQUIPMENT_CHANGED" or event == "PLAYER_LOGOUT" then
      pendingEquipment = nil
      captureEquipment()
    end
  end)
  return "ready"
end)
