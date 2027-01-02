-- Everloot window, Collection: achievements, reputation, titles, quest chains, dungeons and raids with their bosses'
-- drops, mounts, battle pets, toys and flight paths, drawn as completionist addons draw them: an overview with each
-- area's done of total, then inside an area a tree of headings that open and close, each with how much of it is done,
-- an icon on each row, a green check for done and a red cross for missing. Achievements sit under their category (and
-- its parent), reputation under the reputation window's headers, quests under their chain, mounts and pets under the
-- source the journal gives, flight paths under their continent. An area is read when it is opened; the overview reads
-- each area once per scope and character, then keeps each area's count from its last read, so opening an area
-- refreshes its row and nothing else is read again. Scrolling, opening a heading and Missing only redraw from that read.
-- The lists are the catalog rows the completion tracker (completion.lua) wrote; titles, lockouts and boss kills are the
-- rows it and owned.lua wrote, read through Everloot:Rows. Achievements, reputation, completed quests, mounts, pets and
-- toys are not recorded: they are read from the game when the view draws, so they are this character's only; so are
-- the flight paths, from the flight map's nodes on every continent under the top of the world map (C_TaxiMap). A boss's
-- drops are the public drop rates the Desktop App wrote into the price file (drops.lua), from the creatures this
-- install saw in that encounter or, failing that, the creatures the file names as the boss is named; whether a drop is
-- collected (its mount, pet, toy or appearance) is read from the game. This character by default; Account joins every
-- character in the roster (roster.lua) for titles, lockouts and boss kills, and names the one that holds each item.
-- Display only: it reads, the one button runs /everloot completion on, the command the player could type, and
-- nothing here records. It registers no events; the window builds it the first time Collection is opened.

local E = Everloot
if not (E.Window and E.Window.Views) then return end
local U = E.Window
local COLORS, text, surface = U.COLORS, U.Text, U.Surface

local W = 604          -- the view frame window.lua gives every view (W - MAIN - 12 wide)
local ROWS, ROW_H = 12, 18
local TRACK_H = ROWS * ROW_H -- the scroll track runs beside the rows
-- Two rows of section buttons: { key, label, width }.
local SECTIONS = { { "overview", "Overview", 80 }, { "achievements", "Achievements", 100 }, { "reputation", "Reputation", 92 },
  { "titles", "Titles", 62 }, { "quests", "Quests", 66 }, { "raids", "Dungeons & raids", 140, true }, { "mounts", "Mounts", 72 },
  { "pets", "Pets", 60 }, { "toys", "Toys", 60 }, { "flights", "Flight paths", 96 } }
-- The overview's rows, in order: { section, label, icon }. Icons the Forever client ships.
local AREAS = { { "achievements", "Achievements", "Achievement_General" }, { "reputation", "Reputation", "INV_BannerPVP_02" },
  { "titles", "Titles", "INV_Scroll_03" }, { "quests", "Quests", "INV_Misc_Map_01" },
  { "raids", "Dungeons & raids", "INV_Misc_Head_Dragon_01" }, { "mounts", "Mounts", "Ability_Mount_RidingHorse" },
  { "pets", "Pets", "INV_Box_PetCarrier_01" }, { "toys", "Toys", "INV_Misc_Toy_10" },
  { "flights", "Flight paths", "Ability_Mount_Wyvern_01" } }
local SCOPES = { { "character", "This character", 110 }, { "account", "Account", 80 } }
local EXALTED = 8
local STANDINGS = { "Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted" }
local OFF_TEXT = "The completion tracker reads the game's achievement, reputation, title and quest chain lists, and records "
  .. "the titles you hold, this week's raid lockouts and your boss kills, never writing back. This page shows your "
  .. "achievements, reputation and quests from the game as it draws; they are not recorded. The lists and your titles leave "
  .. "from the upload page; lockouts and boss kills never go in an upload. Boss kills are not being recorded while this "
  .. "is off, so dungeons and raids cannot show yours: press Turn on, or type /everloot completion on."
local TURNED_ON = "Turned on. /reload to start reading."
local NOTHING_READ = "Nothing read yet. Open the achievements, reputation or titles window, then /reload."
local NO_CHAINS = "No quest chains read yet. They are read at login and each time you turn in a quest."
local NOTHING_MISSING = "Nothing missing here."
local NO_KEY = "This character cannot be identified yet."
local NO_MOUNTS = "The game lists no mounts on this client."
local NO_PETS = "The Pet Journal lists no pets here. Open it once (Collections), clear its filters, then come back."
local NO_TOYS = "The Toy Box lists no toys here. Open it once (Collections), clear its filters, then come back."
local NO_FLIGHTS = "The game lists no flight paths here."
-- The columns: the name after the indent, the open/close button and the icon; the detail from DETAIL_X, narrower
-- beside a bar; the mark at the right edge.
local INDENT, NAME_END, DETAIL_X = 14, 296, 304
local DETAIL_W, DETAIL_WIDE, REPUTATION_DETAIL_W = 140, 262, 224
-- The game's ready-check marks, as completionist lists draw them: a green check for done, a red cross for missing.
local DONE_MARK, MISSING_MARK = "Interface\\RaidFrame\\ReadyCheck-Ready", "Interface\\RaidFrame\\ReadyCheck-NotReady"
local OPEN_BUTTON, CLOSED_BUTTON = "Interface\\Buttons\\UI-MinusButton-Up", "Interface\\Buttons\\UI-PlusButton-Up"
local GOLD = { 1, 0.82, 0, 1 } -- the game's heading yellow (GameFontNormal)
local QUESTION = "Interface\\Icons\\INV_Misc_QuestionMark"

local refresh

-- A click redraws the view; an error closes the window as any other view error does.
local function redraw()
  local ok, err = pcall(refresh, U.frame)
  if not ok then U.Fail(err) end
end

local function box(parent, x, y, w, h)
  local b = CreateFrame("Frame", nil, parent)
  b:SetPoint("TOPLEFT", x, y)
  b:SetSize(w, h)
  return surface(b)
end

local function button(parent, label, w, onClick)
  local b = U.Control(parent, label, w)
  b:SetScript("OnClick", function() onClick(); redraw() end)
  return b
end

local function lit(b, on)
  if on then b:LockHighlight() else b:UnlockHighlight() end
end

local function number(v) return type(v) == "number" end
local function name(v) return type(v) == "string" and v ~= "" and v or "-" end
local function byName(a, b) return a.name < b.name end
-- " (75%)" after a count, as completionist lists write it; nothing when there is nothing to count.
local function percent(n, total) return total > 0 and (" (" .. math.floor(n * 100 / total) .. "%)") or "" end
-- The non-empty parts of a detail line, joined.
local function joined(...)
  local out = {}
  for i = 1, select("#", ...) do
    local part = select(i, ...)
    if type(part) == "string" and part ~= "" then out[#out + 1] = part end
  end
  return table.concat(out, " · ")
end

-- Items (already in order) under one heading per `item.group`, the headings by name; each item one level under its
-- heading. `open` is whether the headings start open; `prefix` keeps their keys apart from other sections'.
local function grouped(items, prefix, open)
  local groups, order = {}, {}
  for _, item in ipairs(items) do
    local g = item.group
    if not groups[g] then groups[g] = {}; order[#order + 1] = g end
    local list = groups[g]
    list[#list + 1] = item
  end
  table.sort(order)
  local out = {}
  for _, g in ipairs(order) do
    out[#out + 1] = { name = g, detail = "", heading = true, key = prefix .. g, open = open, depth = 0 }
    for _, item in ipairs(groups[g]) do item.depth = 1; out[#out + 1] = item end
  end
  return out
end

-- A journal's source text split at its first label, as the game writes it ("Drop: Ghamoo-ra" is "Drop" and
-- "Ghamoo-ra"); a short text with no label is its own label ("Vendor").
local function source(s)
  local label, rest = s:match("^([^:]+):%s*(.*)$")
  if label and #label <= 30 then return label, rest end
  if s == "" then return "Unknown source", "" end
  if #s <= 30 then return s, "" end
  return "Other", s
end

-- The `n`th value a game call returns; nil when the call is missing or errors.
local function nth(n, fn, ...)
  if type(fn) ~= "function" then return nil end
  local result = { pcall(fn, ...) }
  if not result[1] then return nil end
  return result[n + 1]
end

-- The game's source text on one line, without its colour codes and line breaks.
local function plain(s)
  if type(s) ~= "string" then return "" end
  return (s:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|n", " "):gsub("%s+", " "):gsub("^ ", ""):gsub(" $", ""))
end

-- An item as the client knows it now: its name, icon and quality colour, asked for when its row is drawn. The name may
-- not be cached yet; the client is asked for it, twice at most per item, and the rows on screen draw again a moment
-- later, from the list as last read, when the open section is one that names items.
local NAMED = { raids = true, toys = true }
local pendingNames, asked = false, {}
local function itemFacts(itemId)
  local name, quality, icon
  -- Forever has no global GetItemInfo; C_Item.GetItemInfo names loaded items only.
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) == "function" then
    local ok, n, _, q, _, _, _, _, _, _, t = pcall(info, itemId)
    if ok then name, quality, icon = n, q, t end
  end
  icon = icon or nth(5, C_Item and C_Item.GetItemInfoInstant, itemId) or nth(5, GetItemInfoInstant, itemId)
  asked[itemId] = not name and (asked[itemId] or 0) + 1 or nil
  if asked[itemId] and asked[itemId] <= 2 then
    if C_Item and type(C_Item.RequestLoadItemDataByID) == "function" then pcall(C_Item.RequestLoadItemDataByID, itemId) end
    if not pendingNames and C_Timer and C_Timer.After then
      pendingNames = true
      C_Timer.After(1, function()
        pendingNames = false
        local c = U.frame and U.frame.collection
        if c and U.frame:IsShown() and U.view == "collection" and NAMED[c.section] then
          c.soft = true
          redraw()
        end
      end)
    end
  end
  local color = type(quality) == "number" and type(ITEM_QUALITY_COLORS) == "table" and ITEM_QUALITY_COLORS[quality]
  return name or ("Item " .. itemId), icon, color and { color.r, color.g, color.b, 1 } or nil
end

-- A drop's or toy's row as it is drawn: the item's name (unless the Toy Box named it), its icon and quality colour.
local function facts(item)
  local label, icon, color = itemFacts(item.itemId)
  item.name = item.label or label
  item.icon = item.ownIcon or icon or QUESTION
  item.color = color
end

-- A quest's title, asked for when its row is drawn: only the rows on screen ask. A title the client has not loaded
-- is requested once, and the rows draw again a moment later.
local titles, askedQuests, pendingTitles = {}, {}, false
local function questTitle(id)
  if titles[id] then return titles[id] end
  local QL = C_QuestLog
  local t = QL and nth(1, QL.GetTitleForQuestID, id)
  if type(t) == "string" and t ~= "" then titles[id] = t; return t end
  if not askedQuests[id] and QL then
    askedQuests[id] = true
    if type(QL.RequestLoadQuestByID) == "function" then pcall(QL.RequestLoadQuestByID, id) end
    if not pendingTitles and C_Timer and C_Timer.After then
      pendingTitles = true
      C_Timer.After(1, function()
        pendingTitles = false
        if U.frame and U.frame:IsShown() and U.view == "collection" and U.frame.collection then
          U.frame.collection.soft = true
          redraw()
        end
      end)
    end
  end
  return "Quest " .. id
end

-- Whether this character has an item's collectible, read from the game: its mount, battle pet, toy or appearance.
-- Nil when the item is none of those, or the game cannot say.
local function collected(itemId)
  local MJ, PJ, TB, TC = C_MountJournal, C_PetJournal, C_ToyBox, C_TransmogCollection
  local mountId = MJ and nth(1, MJ.GetMountFromItem, itemId)
  if mountId then
    local has = nth(11, MJ.GetMountInfoByID, mountId)
    if type(has) == "boolean" then return has end
  end
  local species = PJ and nth(13, PJ.GetPetInfoByItemID, itemId)
  if species then
    local owned = nth(1, PJ.GetNumCollectedInfo, species)
    if type(owned) == "number" then return owned > 0 end
  end
  if TB and type(nth(2, TB.GetToyInfo, itemId)) == "string" then -- a toy has a toy name
    local has = nth(1, PlayerHasToy, itemId)
    if type(has) == "boolean" then return has end
  end
  local source = TC and nth(2, TC.GetItemInfo, itemId)
  if source then
    local has = nth(1, TC.PlayerHasTransmogItemModifiedAppearance, source)
    if type(has) == "boolean" then return has end
  end
  return nil
end

-- What a scope covers: `keys`, this character first, then in the account scope every other character in the
-- roster; and, in the account scope only, `holder(key)`, the roster name a detail line ends with. Names come from
-- the roster, the player's own characters in their own saved file.
local function scopeFor(scope, me)
  local s = { keys = { me } }
  if scope ~= "account" or not (E.Roster and E.Roster.Rows) then return s end
  local ok, rows = pcall(E.Roster.Rows)
  local seen, names = { [me] = true }, {}
  for _, r in ipairs(ok and type(rows) == "table" and rows or {}) do
    if type(r) == "table" and type(r.key) == "string" then
      if type(r.name) == "string" and r.name ~= "" then names[r.key] = r.name end
      if not seen[r.key] then seen[r.key] = true; s.keys[#s.keys + 1] = r.key end
    end
  end
  s.holder = function(key) return names[key] or (key == me and "This character") or "Another character" end
  return s
end

-- A detail line, with the holder's name after it in the account scope.
local function held(detail, s, key)
  if not (s.holder and key) then return detail end
  return (detail ~= "" and (detail .. " · ") or "") .. s.holder(key)
end

-- The summary of a section read from the game: in the account scope it says the list is this character's.
local function live(summary, s)
  return s.holder and (summary .. " · this character") or summary
end

-- Each key's ids from the list-of-ids rows of one kind (titles): [key][id] = true.
local function known(kind, s, field)
  local out = {}
  for _, k in ipairs(s.keys) do out[k] = {} end
  for _, r in ipairs(E:Rows(kind)) do
    if type(r) == "table" and out[r.characterKey] and type(r[field]) == "table" then
      for _, id in ipairs(r[field]) do out[r.characterKey][id] = true end
    end
  end
  return out
end

-- Each section returns its items, in order, its summary line (one line beside the scope buttons), what the summary
-- leaves out (shown on its hover, or nil) and, when the area is not counted by its marks (quests count chains), its
-- done and total for the overview. An item is { name, detail, done, heading, depth,
-- icon, color, itemId, spellId, achievementId, bar = { floor, ceiling, standing } }. `done` true draws a check and
-- false a cross; an information line leaves it nil and draws neither. A heading opens and closes the items under it
-- (those after it with a greater `depth`, 0 when left out); `open` is whether it starts open. A heading flagged
-- `incomplete` (a quest chain cut at the tracker's limit) draws a cross and is never finished.
-- In the account scope an item is done when any key holds it; the first key in scope order that does is named.
-- Achievements, reputation and quests are read from the game, so they are this character's (s.keys[1]) in either scope.

-- Achievements under their category, and a category under its parent category when the catalog row names one: the
-- top headings start closed, the categories inside them open. Points show only when an achievement has some.
local function achievements(s)
  local C, me = E.Completion, s.keys[1]
  local items, done, points = {}, 0, 0
  for _, a in ipairs(E:Rows("achievement_catalog")) do
    if type(a) == "table" then
      local completed, when
      if C and C.Achievement then completed, when = C.Achievement(a.achievementId) end
      local pts = number(a.points) and a.points > 0 and a.points or nil
      local parent = type(a.parentCategory) == "string" and a.parentCategory ~= "" and a.parentCategory or nil
      local item = { name = name(a.name), done = completed == true, icon = nth(10, GetAchievementInfo, a.achievementId),
        achievementId = a.achievementId, top = parent or name(a.category), sub = parent and name(a.category) or nil }
      if item.done then
        done, points = done + 1, points + (pts or 0)
        item.when = when
      end
      item.detail = joined(pts and (pts .. " pts"), item.when)
      if item.done then item.detail = held(item.detail, s, me) end
      items[#items + 1] = item
    end
  end
  -- Earned first, newest first; then the rest by name.
  table.sort(items, function(a, b)
    if a.done ~= b.done then return a.done end
    if a.done and a.when ~= b.when then return (a.when or "") > (b.when or "") end
    return byName(a, b)
  end)
  -- top -> { own = its own achievements, subs = sub-category -> achievements }
  local tops, topOrder = {}, {}
  for _, item in ipairs(items) do
    local t = tops[item.top]
    if not t then t = { own = {}, subs = {}, order = {} }; tops[item.top] = t; topOrder[#topOrder + 1] = item.top end
    local list = t.own
    if item.sub then
      list = t.subs[item.sub]
      if not list then list = {}; t.subs[item.sub] = list; t.order[#t.order + 1] = item.sub end
    end
    list[#list + 1] = item
  end
  table.sort(topOrder)
  local out = {}
  for _, top in ipairs(topOrder) do
    local t = tops[top]
    out[#out + 1] = { name = top, detail = "", heading = true, key = "ach:" .. top, open = false, depth = 0 }
    for _, item in ipairs(t.own) do item.depth = 1; out[#out + 1] = item end
    table.sort(t.order)
    for _, sub in ipairs(t.order) do
      out[#out + 1] = { name = sub, detail = "", heading = true, key = "ach:" .. top .. ">" .. sub, open = true, depth = 1 }
      for _, item in ipairs(t.subs[sub]) do item.depth = 2; out[#out + 1] = item end
    end
  end
  return out, live("Achievements: " .. done .. " of " .. #items .. percent(done, #items)
    .. (points > 0 and (" · " .. points .. " points") or ""), s)
end

-- Factions under the reputation window's headers, open; a faction with no header goes under Other. A faction the
-- reputation window does not list now (under a collapsed header) shows "-".
local function reputation(s)
  local C, me = E.Completion, s.keys[1]
  local standing = C and C.Standings and C.Standings() or {}
  local items, exalted, headed = {}, 0, false
  for _, r in ipairs(E:Rows("reputation_catalog")) do
    if type(r) == "table" and not r.major then
      local o = standing[r.factionId]
      local item = { name = name(r.name), detail = "-", done = false }
      if type(r.header) == "string" and r.header ~= "" then item.group, headed = r.header, true else item.group = "Other" end
      if o and number(o.standing) and number(o.floor) and number(o.ceiling) and o.floor <= o.ceiling then
        local label = STANDINGS[o.reaction]
        if label then
          local localized = E.Readable(_G["FACTION_STANDING_LABEL" .. o.reaction])
          if type(localized) == "string" and localized ~= "" then label = localized end
          item.detailWidth = REPUTATION_DETAIL_W
        end
        item.bar = { o.floor, o.ceiling, o.standing }
        item.detail = held(joined(label, o.standing .. " / " .. o.ceiling), s, me)
      end
      if o and number(o.reaction) and o.reaction >= EXALTED then item.done, exalted = true, exalted + 1 end
      items[#items + 1] = item
    end
  end
  table.sort(items, byName)
  local summary = live("Reputation: " .. #items .. (#items == 1 and " faction" or " factions") .. " · " .. exalted .. " exalted", s)
  return headed and grouped(items, "rep:", true) or items, summary
end

local function titles(s)
  local ids = known("title_owned", s, "titleIds")
  local items, n = {}, 0
  for _, t in ipairs(E:Rows("title_catalog")) do
    if type(t) == "table" then
      local holder
      for _, k in ipairs(s.keys) do
        if ids[k][t.titleId] then holder = k; break end
      end
      if holder then n = n + 1 end
      items[#items + 1] = { name = name(t.name), detail = holder and held("", s, holder) or "", done = holder ~= nil }
    end
  end
  table.sort(items, byName)
  return items, "Titles: " .. n .. " of " .. #items .. percent(n, #items)
end

-- The creatures a boss's drops are read from: those this install's own encounter rows saw in that encounter, else the
-- NPCs the drops block names as the boss is named. `how` says which, for the boss's detail line.
local function bossNpcs(instance, boss)
  local ids, seen = {}, {}
  for _, r in ipairs(E:Rows("encounter")) do
    if type(r) == "table" and r.encounterId == boss.id and r.instanceMapId == instance.id and type(r.npcIds) == "table" then
      for _, id in ipairs(r.npcIds) do
        if number(id) and not seen[id] then seen[id] = true; ids[#ids + 1] = id end
      end
    end
  end
  if #ids > 0 then return ids, "seen" end
  if E.NpcsNamed then return E:NpcsNamed(boss.name), "named" end
  return {}, "named"
end

-- One boss's drops as items under it (depth 3): each with the rate players recorded and, for a mount, pet, toy or
-- appearance, whether this character has it; its icon and name in its quality colour are asked for when its row is
-- drawn (facts). Nil and the drops block's status while the block cannot be read.
local function bossDrops(instance, boss)
  if not E.DropsFrom then return nil, "absent" end
  local ready, status = E:DropsFrom("npc", 0) -- the block's state, before any boss is looked up in it
  if not ready then return nil, status end
  local npcs, how = bossNpcs(instance, boss)
  local best, order = {}, {}
  for _, npc in ipairs(npcs) do
    local list, status = E:DropsFrom("npc", npc)
    if not list then return nil, status end
    for _, d in ipairs(list) do
      local kept = best[d.itemId]
      if not kept then order[#order + 1] = d.itemId end
      if not kept or d.drops / d.windows > kept.drops / kept.windows then best[d.itemId] = d end
    end
  end
  table.sort(order, function(a, b)
    local ra, rb = best[a].drops / best[a].windows, best[b].drops / best[b].windows
    if ra ~= rb then return ra > rb end
    return a < b
  end)
  local items = {}
  for _, itemId in ipairs(order) do
    local d = best[itemId]
    items[#items + 1] = { name = "Item " .. itemId, icon = QUESTION, facts = true, itemId = itemId, depth = 3, done = collected(itemId),
      detail = string.format("%.1f%% · %d of %d loot windows", 100 * d.drops / d.windows, d.drops, d.windows) }
  end
  return items, "ready", how
end

-- What the summary says about drops while the block cannot be read: a short form, and the sentence for its hover.
local DROPS_STATUS = { absent = { "none yet", "Drop rates: not in the price file yet (the Desktop App writes it)." },
  verifying = { "checking", "Drop rates: checking the price file." },
  bad = { "failed check", "Drop rates: the price file failed its checksum." } }

-- Both Collection and the character detail count against the same boss lists.
function U.DungeonKillHistory(keys)
  local kills, hasHistory = {}, false
  for _, row in ipairs(E:Rows("boss_kill_owned")) do
    if keys[row.characterKey] and row.instanceMapId and row.encounterId and type(row.lastKillAt) == "string" then
      hasHistory = true
      local id = row.instanceMapId .. ":" .. row.encounterId
      if not kills[id] or row.lastKillAt > kills[id].lastKillAt then kills[id] = row end
    end
  end
  return kills, hasHistory
end

-- Only a dungeon with a complete boss list (`tracked`) can count as cleared.
function U.CountTrackedDungeons(data, kills)
  local cleared, tracked = 0, 0
  for _, instance in ipairs(data.instances) do
    if instance.tracked then
      tracked = tracked + 1
      local complete = true
      for _, boss in ipairs(instance.bosses) do
        if not kills[instance.id .. ":" .. boss.id] then complete = false; break end
      end
      if complete then cleared = cleared + 1 end
    end
  end
  return cleared, tracked
end

local NO_HISTORY = "No boss history recorded"

-- A dungeon's row says how many of its bosses have a recorded kill, the same kills that mark the bosses under it. A
-- list players have not confirmed in full yet says only that: its total is not final, and it is never finished.
local function dungeonRow(row, instance, kills)
  row.ownCount = true
  if not instance.tracked then
    row.unfinished = true
    row.detail = "list incomplete"
    row.tip = "Players have not confirmed every boss here yet, so this dungeon does not count as cleared."
    return
  end
  local killed = 0
  for _, boss in ipairs(instance.bosses) do
    if kills[instance.id .. ":" .. boss.id] then killed = killed + 1 end
  end
  row.detail = killed .. " of " .. #instance.bosses .. (#instance.bosses == 1 and " boss" or " bosses")
end

local NOT_AGREED = "No agreed instances yet"
local NOT_AGREED_DETAIL = "Listed once 3 players' installs agree"
local FOUND = "Found in game files, unconfirmed"

-- The day and hour a lockout resets, as the lockout rows show it.
local function resets(r)
  local day, hour = r.resetAt:match("^(%d+%-%d+%-%d+)T(%d+:%d+)")
  return (r.bossesKilledCount or "-") .. " of " .. (r.bossesTotal or "-") .. " / resets "
    .. (day and (day .. " " .. hour .. " UTC") or r.resetAt)
end

-- What the game itself called the places and bosses this install has already recorded: [map id] = place name and
-- ["map:encounter"] = boss name, from its encounter, entrance and lockout rows. Nothing new is recorded for this.
-- maps is the way back, [place name] = its map id, or false for a name recorded for more than one map.
local function reported()
  local places, bosses, maps = {}, {}, {}
  local function said(v) return type(v) == "string" and v ~= "" and v or nil end
  local function at(name, map)
    if name then maps[name] = (maps[name] == nil or maps[name] == map) and map end
  end
  for _, r in ipairs(E:Rows("instance_entrance")) do
    if type(r) == "table" and r.instanceMapId then
      places[r.instanceMapId] = said(r.name) or places[r.instanceMapId]
      at(said(r.name), r.instanceMapId)
    end
  end
  for _, r in ipairs(E:Rows("lockout_owned")) do
    if type(r) == "table" and r.instanceId then
      places[r.instanceId] = places[r.instanceId] or said(r.instance)
      at(said(r.instance), r.instanceId)
    end
  end
  for _, r in ipairs(E:Rows("encounter")) do
    if type(r) == "table" and r.instanceMapId and r.encounterId and said(r.name) then
      bosses[r.instanceMapId .. ":" .. r.encounterId] = r.name
    end
  end
  return places, bosses, maps
end

-- A recorded kill of a boss no list names: the name the game gave the fight, else its number, and when.
local function reportedKill(kill, bosses, places, s, depth)
  local label = bosses[kill.instanceMapId .. ":" .. kill.encounterId]
  local place = places[kill.instanceMapId]
  return { name = label or ("Boss (encounter " .. kill.encounterId .. ")"), depth = depth,
    detail = held("Last killed " .. kill.lastKillAt:sub(1, 10), s, kill.characterKey),
    tip = (label and "Named as the game reported it" or "The game's number for this fight; no name was recorded")
      .. ". Encounter " .. kill.encounterId .. ", " .. (place and (place .. ", ") or "") .. "map " .. kill.instanceMapId .. "." }
end

-- The released raids (data.raids, a list kept by hand) with this player's recorded kills. Their bosses draw a mark and
-- are in no count: the list is unconfirmed, and two raids have no boss names until players' kills give them. Every other
-- raid in the game files stays behind the player's own switch: until then one line says so, without a name or a number.
-- Marks each lockout and kill it shows in `listed`.
local function raidRows(s, data, keys, kills, now, listed, places, bosses, maps)
  local items = { { name = "Raids", detail = "Released raids, unconfirmed", heading = true, key = "group:Raids", open = true, depth = 0,
    ownCount = true, tip = "Raid sizes and boss numbers are from Blizzard's announcement. Players have not confirmed the raids yet." } }
  local byPlace, byMap, locks, found = {}, {}, {}, {}
  for _, raid in ipairs(data.raids or {}) do
    byPlace[raid.name] = raid
    if raid.id then byMap[raid.id] = raid end
  end
  -- By map number first, the same in every game language; the English name is for a map the list does not know.
  local function raidOf(map, place) return map and byMap[map] or place and byPlace[place] or map and byPlace[places[map]] or nil end
  -- A lockout without a map number takes the one map this install recorded under that name. A name with several maps fits none.
  local function lockoutRaid(r)
    local map = r.instanceId or r.instance and maps[r.instance]
    return map ~= false and raidOf(map, r.instance)
  end
  for _, r in ipairs(E:Rows("lockout_owned")) do
    local raid = keys[r.characterKey] and type(r.resetAt) == "string" and r.resetAt > now and lockoutRaid(r)
    if raid then
      listed[r] = true
      locks[#locks + 1] = { name = raid.name, detail = held(resets(r), s, r.characterKey) }
    end
  end
  table.sort(locks, function(a, b) if a.name ~= b.name then return a.name < b.name end; return a.detail < b.detail end)
  if #locks == 1 then
    items[#items + 1] = { name = "This week's lockout: " .. locks[1].name, detail = locks[1].detail, depth = 1 }
  elseif #locks > 1 then
    local lines = {}
    for i, lock in ipairs(locks) do lines[i] = lock.name .. ": " .. lock.detail end
    items[#items + 1] = { name = "This week's lockouts", detail = #locks .. " saved, hover to see each", depth = 1,
      tip = table.concat(lines, "\n") }
  end
  for id, kill in pairs(kills) do
    local raid = raidOf(kill.instanceMapId)
    if raid then
      found[raid] = found[raid] or {}
      found[raid][id] = kill
    end
  end
  for _, raid in ipairs(data.raids or {}) do
    local mine, named, killed, extra = found[raid] or {}, #raid.bosses > 0, 0, {}
    local row = { name = raid.name, heading = true, key = "raid:" .. raid.name, open = true, depth = 1, ownCount = true,
      detail = raid.players .. " players · " .. raid.bossCount .. (raid.bossCount == 1 and " boss" or " bosses"),
      tip = "Size and boss number from Blizzard's announcement. Raids do not count toward dungeon progress." }
    items[#items + 1] = row
    items[#items + 1] = { name = named and FOUND or "Boss names come from players' kills", depth = 2,
      detail = not named and not next(mine) and "No kill recorded" or "",
      tip = named and "Boss names here are from the game files. Players have not confirmed them yet."
        or "Everloot has no confirmed names for these bosses. A boss you kill while the completion tracker is on is listed here, or "
          .. "under Other recorded kills if the game reports it on a map Everloot does not know." }
    for _, boss in ipairs(raid.bosses) do
      local id = raid.id .. ":" .. boss.id
      local kill = mine[id]
      if kill then listed[id], killed = true, killed + 1 end
      items[#items + 1] = { name = boss.name, done = kill ~= nil, uncounted = true, depth = 2,
        detail = kill and held("Last killed " .. kill.lastKillAt:sub(1, 10), s, kill.characterKey) or "No kill recorded" }
    end
    -- Missing only leaves a raid out once every boss it has is named here and killed.
    if named and #raid.bosses == raid.bossCount then row.left = raid.bossCount - killed end
    for id, kill in pairs(mine) do
      if not listed[id] then listed[id] = true; extra[#extra + 1] = reportedKill(kill, bosses, places, s, 2) end
    end
    table.sort(extra, byName)
    for _, item in ipairs(extra) do items[#items + 1] = item end
  end
  if #(data.raids or {}) == 0 then
    items[#items + 1] = { name = "No raids listed yet", detail = "An addon update adds each released raid", depth = 1 }
  end
  if #(data.spoilerRaids or {}) > 0 then
    if EverlootDB.showUnreleasedRaids ~= true then
      items[#items + 1] = { name = "Other raids are hidden (spoilers)", detail = "Turn on in Settings, General", depth = 1,
        tip = "Raids that are not released stay hidden. To see what the game files hold, turn on Show unreleased raids in Settings, General." }
    else
      for _, raid in ipairs(data.spoilerRaids) do
        items[#items + 1] = { name = raid.name, detail = "Not released · " .. FOUND, heading = true, key = "raid:" .. raid.name,
          open = false, depth = 1, ownCount = true }
        for _, boss in ipairs(raid.bosses) do
          local id = raid.id .. ":" .. boss.id
          local kill = kills[id]
          if kill then listed[id] = true end
          items[#items + 1] = { name = boss.name, depth = 2,
            detail = kill and held("Last killed " .. kill.lastKillAt:sub(1, 10), s, kill.characterKey) or "" }
        end
      end
    end
  end
  return items
end

-- The shipped player agreement gates instances; personal kills never change that public catalog.
local function raids(s)
  local data = E.InstanceData or { instances = {}, asOf = "unknown" }
  local now = date("!%Y-%m-%dT%H:%M:%SZ", time())
  local keys = {}
  for _, key in ipairs(s.keys) do keys[key] = true end
  local items, listed, dropStatus = {}, {}, nil
  local kills, hasHistory = U.DungeonKillHistory(keys)
  local places, bosses, maps = reported()
  local cleared, tracked = U.CountTrackedDungeons(data, kills)
  if tracked > 0 then
    items[#items + 1] = { name = "Dungeon progress", color = COLORS.accent,
      detail = hasHistory and (cleared .. " of " .. tracked .. " cleared") or NO_HISTORY,
      bar = hasHistory and { 0, tracked, cleared } or nil,
      tip = "A dungeon is cleared when each of its bosses has a recorded kill. Dungeons with an incomplete boss list are not counted." }
  end
  for _, group in ipairs({ "Dungeons", "World bosses" }) do
    if group == "World bosses" then
      for _, item in ipairs(raidRows(s, data, keys, kills, now, listed, places, bosses, maps)) do items[#items + 1] = item end
    end
    items[#items + 1] = { name = group, detail = group == "World bosses" and FOUND or "Agreed by players",
      heading = true, key = "group:" .. group, open = true, depth = 0 }
    local instances = {}
    for _, instance in ipairs(data.instances) do
      if instance.group == group then instances[#instances + 1] = instance end
    end
    table.sort(instances, byName)
    for _, instance in ipairs(instances) do
      local row = { name = instance.name, detail = instance.unconfirmed and "Unconfirmed" or "", heading = true,
        key = "instance:" .. instance.id, open = true, depth = 1 }
      if group == "Dungeons" then dungeonRow(row, instance, kills) end
      items[#items + 1] = row
      for _, r in ipairs(E:Rows("lockout_owned")) do
        if keys[r.characterKey] and (r.instanceId == instance.id or r.instance == instance.name)
          and type(r.resetAt) == "string" and r.resetAt > now then
          listed[r] = true
          items[#items + 1] = { name = "This week's lockout", depth = 2, detail = held(resets(r), s, r.characterKey) }
        end
      end
      for _, boss in ipairs(instance.bosses) do
        local kill = kills[instance.id .. ":" .. boss.id]
        if kill then listed[instance.id .. ":" .. boss.id] = true end
        local item = { name = boss.name, done = kill ~= nil, depth = 2,
          detail = kill and held("Last killed " .. kill.lastKillAt:sub(1, 10), s, kill.characterKey) or "No kill recorded" }
        items[#items + 1] = item
        -- Its drops, closed until the boss is opened. A boss with none recorded is a plain row.
        local drops, status, how = bossDrops(instance, boss)
        if not drops then dropStatus = status
        elseif #drops > 0 then
          item.heading, item.key, item.own = true, "boss:" .. instance.id .. ":" .. boss.id, true
          item.tip = how == "seen" and "Drops recorded by players from the creatures you saw in this fight"
            or "Drops recorded by players from an NPC named " .. boss.name
          for _, d in ipairs(drops) do items[#items + 1] = d end
        end
      end
    end
    if #instances == 0 then items[#items + 1] = { name = NOT_AGREED, detail = NOT_AGREED_DETAIL, depth = 1 } end
  end
  -- A lockout the game reports for an instance players have not agreed on yet is still this character's: it is
  -- listed on its own, as the Raids section did before, rather than dropped.
  local other = {}
  for _, r in ipairs(E:Rows("lockout_owned")) do
    if keys[r.characterKey] and not listed[r] and type(r.resetAt) == "string" and r.resetAt > now then
      other[#other + 1] = { depth = 1, name = name(r.instance) .. (type(r.difficulty) == "string" and (" / " .. r.difficulty) or ""),
        detail = held(resets(r), s, r.characterKey),
        done = number(r.bossesKilledCount) and number(r.bossesTotal) and r.bossesKilledCount >= r.bossesTotal or false }
    end
  end
  if #other > 0 then
    table.sort(other, byName)
    items[#items + 1] = { name = "Other lockouts this week", detail = "Not on the agreed list yet", heading = true,
      key = "other", open = true, depth = 0 }
    for _, item in ipairs(other) do items[#items + 1] = item end
  end
  -- A recorded kill no list above shows is still this player's: it is listed with what the game reported, in no count.
  for _, instance in ipairs(data.instances) do places[instance.id] = places[instance.id] or instance.name end
  local rest = {}
  for id, kill in pairs(kills) do
    if not listed[id] then
      local item = reportedKill(kill, bosses, places, s, 1)
      item.name = (places[kill.instanceMapId] or ("Map " .. kill.instanceMapId)) .. ": " .. item.name
      rest[#rest + 1] = item
    end
  end
  if #rest > 0 then
    table.sort(rest, byName)
    items[#items + 1] = { name = "Other recorded kills", detail = "Not on a list above yet", heading = true, key = "otherKills",
      open = true, depth = 0, tip = "Your kills in places or of bosses the lists above do not have. They count toward no total." }
    for _, item in ipairs(rest) do items[#items + 1] = item end
  end
  local status = dropStatus and DROPS_STATUS[dropStatus]
  return items, "Dungeons & raids / as of " .. data.asOf:sub(1, 10) .. (status and (" · drops: " .. status[1]) or ""),
    status and status[2]
end

-- Every mount the game lists for this character, under the kind of source the Mount Journal names (Drop, Vendor,
-- Quest...), by name, with the rest of the source text. A mount the game hides for this character (the other
-- faction's) is left out unless it is collected.
local function mounts(s)
  local MJ = C_MountJournal
  local ids = MJ and nth(1, MJ.GetMountIDs)
  local items, n = {}, 0
  for _, id in ipairs(type(ids) == "table" and ids or {}) do
    local r = { pcall(MJ.GetMountInfoByID, id) }
    local label, spellId, icon, hidden, has = r[2], r[3], r[4], r[11], r[12]
    if r[1] and type(label) == "string" and (has or not hidden) then
      local group, detail = source(plain(nth(3, MJ.GetMountInfoExtraByID, id)))
      local item = { name = label, icon = icon, spellId = spellId, done = has == true, group = group, detail = detail }
      if item.done then n = n + 1 end
      items[#items + 1] = item
    end
  end
  table.sort(items, byName)
  return grouped(items, "mount:", false), live("Mounts: " .. n .. " of " .. #items .. percent(n, #items), s)
end

-- The battle pets the Pet Journal lists under its own filters, one row per species, under the kind of source the
-- journal names, by name.
local function pets(s)
  local PJ = C_PetJournal
  local count = PJ and nth(1, PJ.GetNumPets)
  local items, bySpecies, n = {}, {}, 0
  for i = 1, number(count) and count or 0 do
    local r = { pcall(PJ.GetPetInfoByIndex, i) }
    local species, owned, label, icon, from = r[3], r[4], r[9], r[10], r[13]
    if r[1] and species and type(label) == "string" then
      local item = bySpecies[species]
      if not item then
        local group, detail = source(plain(from))
        item = { name = label, icon = icon, done = false, group = group, detail = detail }
        bySpecies[species] = item
        items[#items + 1] = item
      end
      if owned and not item.done then item.done, n = true, n + 1 end
    end
  end
  table.sort(items, byName)
  return grouped(items, "pet:", false), live("Pets: " .. n .. " of " .. #items .. " species" .. percent(n, #items), s),
    "Counted as the Pet Journal's filters list them."
end

-- Whether this character's faction can use a flight path, as the world map decides which to draw
-- (FlightPointDataProvider:ShouldShowTaxiNode): the other faction's are left out, neutral ones kept.
local function forFaction(nodeFaction, mine)
  local F = Enum and Enum.FlightPathFaction or {}
  if nodeFaction == (F.Horde or 1) then return mine == "Horde" end
  if nodeFaction == (F.Alliance or 2) then return mine == "Alliance" end
  return true
end

-- The flight paths of every continent under the top of the world map, under their continent, by name: done when this
-- character has found it (the flight map's isUndiscovered), read from the game without a flight master. The list starts
-- at the top of the map tree, not at the player's map, so it is the same wherever the player stands; a continent the
-- world map draws no flight paths on (C_TaxiMap.ShouldMapShowTaxiNodes, where the client has it) is left out.
local function flights(s)
  local M, T = C_Map, C_TaxiMap
  local CONTINENT = (Enum and Enum.UIMapType or {}).Continent or 2
  -- The world map's own starting map (else the player's), then up to the map with no parent above it.
  local top = M and T and (nth(1, M.GetFallbackWorldMapID) or nth(1, M.GetBestMapForUnit, "player"))
  for _ = 1, 10 do
    local info = number(top) and nth(1, M.GetMapInfo, top)
    local parent = type(info) == "table" and info.parentMapID
    if not (number(parent) and parent > 0 and type(nth(1, M.GetMapInfo, parent)) == "table") then break end
    top = parent
  end
  local continents = number(top) and nth(1, M.GetMapChildrenInfo, top, CONTINENT, true)
  local shows = T and T.ShouldMapShowTaxiNodes
  local mine = nth(1, UnitFactionGroup, "player")
  local items, seen, n = {}, {}, 0
  for _, continent in ipairs(type(continents) == "table" and continents or {}) do
    local id = type(continent) == "table" and continent.mapID
    local nodes = number(id) and (type(shows) ~= "function" or nth(1, shows, id) ~= false)
      and nth(1, T.GetTaxiNodesForMap, id)
    for _, node in ipairs(type(nodes) == "table" and nodes or {}) do
      if type(node) == "table" and number(node.nodeID) and not seen[node.nodeID] and type(node.name) == "string"
        and forFaction(node.faction, mine) then
        seen[node.nodeID] = true
        local item = { name = node.name, group = name(continent.name), done = node.isUndiscovered == false, detail = "" }
        if item.done then n = n + 1 end
        items[#items + 1] = item
      end
    end
  end
  table.sort(items, byName)
  return grouped(items, "flight:", true), live("Flight paths: " .. n .. " of " .. #items .. percent(n, #items), s)
end

-- The toys the Toy Box lists under its own filters, by name; a toy's quality colour (and its name and icon when the
-- Toy Box gives none) is asked for when its row is drawn.
local function toys(s)
  local TB = C_ToyBox
  local count = TB and nth(1, TB.GetNumFilteredToys)
  local items, n = {}, 0
  for i = 1, number(count) and count or 0 do
    local itemId = nth(1, TB.GetToyFromIndex, i)
    if number(itemId) and itemId > 0 then
      local r = { pcall(TB.GetToyInfo, itemId) }
      local label, icon = r[1] and r[3], r[1] and r[4]
      label = type(label) == "string" and label ~= "" and label or nil
      local has = nth(1, PlayerHasToy, itemId) == true
      items[#items + 1] = { name = label or ("Item " .. itemId), label = label, ownIcon = icon or nil, icon = icon or QUESTION,
        facts = true, itemId = itemId, done = has, detail = "" }
      if has then n = n + 1 end
    end
  end
  table.sort(items, byName)
  return items, live("Toys: " .. n .. " of " .. #items .. percent(n, #items), s), "Counted as the Toy Box's filters list them."
end

-- One heading per chain the tracker read, closed, with a bar of this character's quests done of its total, from the
-- game's list of completed quests; under it each quest, its title asked for when drawn. A chain the tracker cut at its
-- quest limit is never counted complete.
local function questChains(s)
  local C, me = E.Completion, s.keys[1]
  local completed = C and C.CompletedQuests and C.CompletedQuests() or {}
  -- quest id -> the chains holding it, so each key's completed quests are walked once, not once per chain.
  local chains, byQuest = {}, {}
  for _, q in ipairs(E:Rows("quest_chain_catalog")) do
    if type(q) == "table" and type(q.questIds) == "table" and #q.questIds > 0 then
      chains[#chains + 1] = q
      local seen = {}
      for _, id in ipairs(q.questIds) do
        if not seen[id] then
          seen[id] = true
          local list = byQuest[id] or {}
          list[#list + 1] = #chains
          byQuest[id] = list
        end
      end
    end
  end
  local counts = {}
  for id in pairs(completed) do
    for _, c in ipairs(byQuest[id] or {}) do counts[c] = (counts[c] or 0) + 1 end
  end
  local heads, complete = {}, 0
  for c, q in ipairs(chains) do
    local total, n = #q.questIds, counts[c] or 0
    local head = { name = name(q.name), detail = q.truncated and "Partly listed" or "", heading = true,
      key = "chain:" .. tostring(q.questLineId or q.name), open = false, depth = 0, bar = { 0, total, n },
      incomplete = q.truncated and true or nil, chain = q }
    if n >= total and not q.truncated then complete = complete + 1 end
    heads[#heads + 1] = head
  end
  table.sort(heads, byName)
  local items = {}
  for _, head in ipairs(heads) do
    items[#items + 1] = head
    for _, id in ipairs(head.chain.questIds) do
      local has = completed[id] == true
      items[#items + 1] = { questId = id, depth = 1, done = has, detail = has and held("", s, me) or "" }
    end
    head.chain = nil
  end
  -- The overview counts chains too, so its Quests row and this summary agree.
  return items, live("Quests: " .. complete .. " of " .. #heads .. (#heads == 1 and " chain" or " chains") .. " complete"
    .. percent(complete, #heads), s), nil, complete, #heads
end

local function liveQuest(method, ...)
  local api = C_QuestLog and C_QuestLog[method]
  if type(api) ~= "function" then return nil end
  local ok, value = pcall(api, ...)
  if ok then return E.Readable(value) end
end

local function zoneQuests(s)
  local catalog = type(EverlootQuestCatalog) == "table" and EverlootQuestCatalog.schema == 1 and EverlootQuestCatalog
  local zones, seen, done, total, localTotal = {}, {}, 0, 0, 0
  local completed = liveQuest("GetAllCompletedQuestIDs")
  local finished, playerSide = {}, nil
  if type(completed) == "table" then for _, id in ipairs(completed) do finished[id] = true end end
  local identity = EverlootDB and EverlootDB.roster and EverlootDB.roster[s.keys[1]]
  if identity and type(identity.faction) == "string" then playerSide = identity.faction:lower() end
  if not playerSide and type(UnitFactionGroup) == "function" then
    local ok, faction = pcall(UnitFactionGroup, "player")
    faction = ok and E.Readable(faction)
    if type(faction) == "string" then playerSide = faction:lower() end
  end

  local function add(zoneKey, zoneName, q, personal)
    if q.side and q.side ~= "both" and playerSide and q.side ~= playerSide then return end
    local zone = zones[zoneKey]
    if not zone then zone = { name = zoneName, key = zoneKey, npcs = {} }; zones[zoneKey] = zone end
    local key = q.npcId or 0
    local npc = zone.npcs[key]
    if not npc then
      npc = { name = q.npc or (q.npcId and ("NPC " .. q.npcId) or "Giver unknown"), key = key, quests = {}, seen = {} }
      zone.npcs[key] = npc
    elseif q.npc then npc.name = q.npc end
    if npc.seen[q.id] then return end
    npc.seen[q.id] = true
    local completedQuest = finished[q.id] or liveQuest("IsQuestFlaggedCompleted", q.id)
    if type(completedQuest) ~= "boolean" and type(completed) == "table" then completedQuest = false end
    if not seen[q.id] then
      total = total + 1
      if completedQuest then done = done + 1 end
      if personal then localTotal = localTotal + 1 end
      seen[q.id] = true
    end
    local onQuest = completedQuest ~= true and liveQuest("IsOnQuest", q.id) == true
    local state = completedQuest == true and "Completed" or onQuest and "In log" or
      completedQuest == false and "Incomplete" or "Status unknown"
    npc.quests[#npc.quests + 1] = { questId = q.id, name = q.title, fixedTitle = true, depth = 2, done = completedQuest,
      detail = (q.level and ("Lv " .. q.level .. "   ·   ") or "") .. state,
      tip = personal and "Recorded on this install." or "Confirmed by Everloot community reports." }
  end

  local names = {}
  for _, zone in ipairs(catalog and catalog.zones or {}) do
    names[zone.name] = zone.id
    for _, q in ipairs(zone.quests) do add(zone.id, zone.name, q, false) end
  end
  local function plain(str) return str:gsub("|", "||") end
  local offers = EverlootDB and EverlootDB.questOffers
  for _, q in pairs(offers and offers.rows or {}) do
    local zoneName = plain(q.zone)
    names[zoneName] = q.mapId
    add(q.mapId, zoneName, { id = q.id, title = plain(q.title), npcId = q.npcId,
      npc = q.npc and plain(q.npc), level = q.level, side = q.side }, true)
  end
  for _, q in ipairs(E:Rows("quest")) do
    if type(q.questId) == "number" and type(q.title) == "string" and not seen[q.questId] then
      local category = type(q.category) == "string" and plain(q.category) or "Zone unknown"
      add(names[category] or category, category, { id = q.questId, title = plain(q.title), level = q.level,
        npcId = q.giverNpcId, side = q.faction }, true)
    end
  end
  local function ordered(entries)
    local rows = {}
    for _, row in pairs(entries) do rows[#rows + 1] = row end
    table.sort(rows, function(a, b)
      if a.name ~= b.name then return a.name < b.name end
      return tostring(a.key) < tostring(b.key)
    end)
    return rows
  end
  local map
  if C_Map and type(C_Map.GetBestMapForUnit) == "function" then
    local ok, id = pcall(C_Map.GetBestMapForUnit, "player")
    if ok then map = E.Readable(id) end
  end
  local items = {}
  local orderedZones = ordered(zones)
  for i, zone in ipairs(orderedZones) do
    if zone.key == map then
      table.remove(orderedZones, i)
      table.insert(orderedZones, 1, zone)
      break
    end
  end
  for _, zone in ipairs(orderedZones) do
    items[#items + 1] = { name = zone.name, key = "quest-zone:" .. zone.key, heading = true, depth = 0,
      open = zone.key == map, progress = true }
    for _, npc in ipairs(ordered(zone.npcs)) do
      items[#items + 1] = { name = npc.name, key = "quest-giver:" .. zone.key .. ":" .. npc.key,
        heading = true, depth = 1, open = false, progress = true }
      table.sort(npc.quests, function(a, b) return a.name == b.name and a.questId < b.questId or a.name < b.name end)
      for _, q in ipairs(npc.quests) do items[#items + 1] = q end
    end
  end
  local summary = total > 0 and (done .. " / " .. total .. " tracked quests done") or "No zone quests tracked yet"
  local hint = "Quest availability depends on your faction, quest chain and requirements."
  if not catalog then hint = "Showing quests recorded on this install. Everloot Desktop supplies community-confirmed zones and givers." end
  if catalog and catalog.asOf then hint = hint .. " Website snapshot " .. catalog.asOf:sub(1, 10) .. "." end
  if catalog and localTotal > 0 then hint = hint .. " Includes " .. localTotal .. " quests recorded on this install." end
  return items, live(summary, s), hint, done, total
end

local function quests(s)
  local items, summary, hint, done, total = zoneQuests(s)
  if total > 0 then return items, summary, hint, done, total end
  return questChains(s)
end

local READ = { achievements = achievements, reputation = reputation, titles = titles, raids = raids, quests = quests,
  mounts = mounts, pets = pets, toys = toys, flights = flights }
local EMPTY = { quests = NO_CHAINS, mounts = NO_MOUNTS, pets = NO_PETS, toys = NO_TOYS, flights = NO_FLIGHTS }

-- Each heading's count of the marked items under it, as completionist lists show it ("3 / 8 (37%)"), added to its
-- detail, unless its detail is a count already (`ownCount`). A heading's own mark (a boss's kill) counts for the
-- headings above it, not its own. An `unfinished` heading (a boss list still incomplete) always leaves something
-- missing, for the headings above it too. Returns the count over the whole list, done and total, as a heading above
-- everything would show it. An `uncounted` item draws its mark and is in no count (raid bosses).
local function count(items)
  local all, got = 0, 0
  for _, item in ipairs(items) do
    if item.done ~= nil and not item.uncounted then
      all = all + 1
      if item.done then got = got + 1 end
    end
  end
  local stack = {}
  local function close(depth)
    while #stack > 0 and stack[#stack].depth >= depth do
      local h = table.remove(stack)
      if h.total > 0 then
        local tally = h.done_ .. " / " .. h.total .. percent(h.done_, h.total)
        if not h.item.ownCount then
          h.item.detail = (h.item.detail ~= "" and h.item.detail and (h.item.detail .. " · ") or "") .. tally
        end
        h.item.left = h.total - h.done_ + (h.more and 1 or 0)
        if h.item.progress then h.item.bar = { 0, h.total, h.done_ } end
      end
    end
  end
  for _, item in ipairs(items) do
    local depth = item.depth or 0
    close(depth)
    if item.done ~= nil and not item.uncounted then
      for _, h in ipairs(stack) do
        h.total = h.total + 1
        if item.done then h.done_ = h.done_ + 1 end
      end
    end
    if item.heading then
      stack[#stack + 1] = { item = item, depth = depth, total = 0, done_ = 0 }
      if item.unfinished then for _, h in ipairs(stack) do h.more = true end end
    end
  end
  close(-1)
  return got, all
end

-- An area's done and total as the overview shows it: its own count when it gives one (quests count chains), else the
-- marks in its list.
local function tally(list, _, _, g, t)
  local marked, total = count(list)
  if number(g) and number(t) then return g, t end
  return marked, total
end

-- The overview: one row per area with its icon, done of total, percent and a bar, and the overall count in the
-- summary. `areas` keeps each area's count for this scope and character: an area not counted yet is read through its
-- own reader, once; opening an area counts it again (refresh). An area whose reader fails shows a dash, as does one
-- with nothing to count, and the others still show. A row opens its area.
local function overview(s, areas)
  local items, got, all = {}, 0, 0
  for _, a in ipairs(AREAS) do
    local kept = areas[a[1]]
    if kept == nil then
      local ok, g, t = pcall(function() return tally(READ[a[1]](s)) end)
      kept = ok and { g, t } or false
      areas[a[1]] = kept
    end
    local g, t = 0, 0
    if kept then g, t = kept[1], kept[2] end
    got, all = got + g, all + t
    items[#items + 1] = { name = a[2], icon = "Interface\\Icons\\" .. a[3], area = a[1],
      detail = t > 0 and (g .. " / " .. t .. percent(g, t)) or "-", bar = t > 0 and { 0, t, g } or nil,
      done = (t > 0 and g == t) or nil, finished = g == t }
  end
  return items, "Overall: " .. got .. " of " .. all .. percent(got, all),
    s.holder and "Titles and boss kills count across your characters; the rest is this character's." or nil
end
READ.overview = overview

-- The items to draw: those under a closed heading are left out, and with Missing only, every done item and every
-- heading with nothing missing under it.
local function visible(items, open, missing)
  local out, hideBelow = {}, nil
  for _, item in ipairs(items) do
    local depth = item.depth or 0
    if hideBelow and depth <= hideBelow then hideBelow = nil end
    local finished = item.done == true
    -- A heading is finished when nothing under it is missing and its own mark (a boss's kill) is not either.
    if item.heading and item.left then finished = item.left == 0 and item.done ~= false and not item.incomplete end
    if item.area then finished = item.finished end
    local skip = hideBelow ~= nil or (missing and finished)
    if not skip then
      out[#out + 1] = item
      if item.heading then
        local isOpen = open[item.key]
        if isOpen == nil then isOpen = item.open == true end
        item.isOpen = isOpen
        if not isOpen then hideBelow = depth end
      end
    elseif not hideBelow and item.heading then
      hideBelow = depth -- a heading Missing only hides takes everything under it along
    end
  end
  return out
end

local function draw(row, item)
  local x = 4 + (item.depth or 0) * INDENT
  row.item = item
  if item.facts then facts(item) end
  if item.heading then
    row.toggle:SetTexture(item.isOpen and OPEN_BUTTON or CLOSED_BUTTON)
    row.toggle:SetPoint("LEFT", x, 0)
    row.toggle:Show()
  else
    row.toggle:Hide()
  end
  if item.icon then
    row.icon:SetTexture(item.icon)
    row.icon:SetPoint("LEFT", x + 16, 0)
    row.icon:Show()
  else
    row.icon:Hide()
  end
  local nameX = x + 16 + (item.icon and 20 or 0)
  if item.questId and not item.fixedTitle then item.name = questTitle(item.questId) end
  row.name:SetPoint("LEFT", nameX, 0)
  row.name:SetWidth(NAME_END - nameX)
  row.name:SetText(item.name)
  row.name:SetTextColor(unpack(item.color or (item.heading and GOLD) or COLORS.text))
  row.detail:SetText(item.detail or "")
  local done = item.done
  if item.incomplete then done = false end
  if done == nil then row.done:Hide()
  else row.done:SetTexture(done and DONE_MARK or MISSING_MARK); row.done:Show() end
  if item.bar then
    local width = item.detailWidth or DETAIL_W
    row.detail:SetWidth(width)
    row.bar:ClearAllPoints()
    row.bar:SetPoint("LEFT", DETAIL_X + width + 6, 0)
    row.bar:SetSize(DETAIL_WIDE - width - 6, 6)
    row.bar:SetMinMaxValues(item.bar[1], item.bar[2])
    row.bar:SetValue(item.bar[3])
    row.bar:Show()
  else
    row.detail:SetWidth(DETAIL_WIDE)
    row.bar:Hide()
  end
end

-- Fills the list from `items` at its offset, held so the last row stays at the bottom. With no items, the empty line.
-- A list longer than the rows shows a thumb beside them: as tall as the share on screen, as far down as the offset.
local function show(rows, items, empty)
  local n = #items
  rows.offset = math.max(0, math.min(rows.offset, n - ROWS))
  for i, row in ipairs(rows) do
    local item = items[rows.offset + i]
    if item then draw(row, item); row:Show() else row.item = nil; row:Hide() end
  end
  rows.empty:SetText(empty)
  if n == 0 then rows.empty:Show() else rows.empty:Hide() end
  if n > ROWS then
    local h = math.max(12, math.floor(TRACK_H * ROWS / n))
    local room = TRACK_H - h
    rows.thumb:SetSize(4, h)
    rows.thumb:SetPoint("TOP", rows.track, "TOP", 0, -math.floor(room * rows.offset / (n - ROWS) + 0.5))
    rows.track:Show(); rows.thumb:Show()
  else
    rows.track:Hide(); rows.thumb:Hide()
  end
end

function refresh(f)
  local c = f.collection
  -- Turned on this session: the tracker starts reading after /reload, so the page keeps saying so until then.
  if c.turnedOn or not E:IsEnabled("completion") then
    c.offPage:Show(); c.onPage:Hide()
    return
  end
  c.offPage:Hide(); c.onPage:Show()
  for _, s in ipairs(SECTIONS) do lit(c.sections[s[1]], s[1] == c.section) end
  for _, s in ipairs(SCOPES) do lit(c.scopes[s[1]], s[1] == c.scope) end
  c.missingOnly:SetText(c.missing and "Show all" or "Missing only")
  if c.section == "quests" then
    c.questModeButton:SetText((c.questMode == "chains" or (not c.questMode and not EverlootQuestCatalog and not EverlootDB.questOffers and #E:Rows("quest") == 0))
      and "Browse zones" or "Browse chains")
    c.questModeButton:Show()
  else c.questModeButton:Hide() end
  local ok, key = pcall(E.CharacterKey)
  local items, summary, tip, empty = {}, "", nil, NO_KEY
  if ok and key then
    -- Scrolling, opening a heading and Missing only reuse the section as last read; anything else reads it again.
    -- Scrolling also reuses the rows to draw; opening a heading and Missing only work them out again (c.list = nil).
    local cache = c.cache
    if not (c.soft and cache and cache.section == c.section and cache.scope == c.scope and cache.key == key) then
      -- Each area's count for the overview, kept per scope and character; reading an area counts it again.
      local areaKey = c.scope .. ":" .. key
      local areas = c.areas[areaKey] or {}
      c.areas[areaKey] = areas
      local reader = READ[c.section]
      if c.section == "quests" then
        if c.questMode == "chains" then reader = questChains
        elseif c.questMode == "zones" then reader = zoneQuests end
      end
      local all, said, hint, g, t = reader(scopeFor(c.scope, key), areas)
      local done, total = tally(all, said, hint, g, t)
      if c.section ~= "overview" and reader ~= questChains then areas[c.section] = { done, total } end
      cache = { section = c.section, scope = c.scope, key = key, items = all, summary = said, tip = hint }
      c.cache, c.list = cache, nil
      -- A price file still being checked is read again each second until the check ends, while Dungeons & raids is open.
      if c.section == "raids" and said:find("drops: " .. DROPS_STATUS.verifying[1], 1, true) and not c.recheck and C_Timer and C_Timer.After then
        c.recheck = true
        C_Timer.After(1, function()
          c.recheck = false
          if U.frame and U.frame:IsShown() and U.view == "collection" and c.section == "raids" then redraw() end
        end)
      end
    end
    items, summary, tip = cache.items, cache.summary, cache.tip
    empty = c.section == "quests" and (c.questMode == "zones" or EverlootQuestCatalog) and
      "Visit quest givers or sync Everloot Desktop to add quests here." or EMPTY[c.section] or NOTHING_READ
    if #items > 0 then
      c.list = c.list or visible(items, c.open, c.missing)
      items = c.list
      if c.missing and #items == 0 then empty = NOTHING_MISSING end
    end
  end
  c.soft = false
  c.summary:SetText(summary)
  c.summaryTip = tip
  show(c.rows, items, empty)
end

-- The game's tooltip for what a row holds: the item (with Everloot's own lines), the mount's spell, the achievement.
local function tooltip(row)
  local item = row.item
  if not item or type(GameTooltip) ~= "table" then return end
  GameTooltip:SetOwner(row, "ANCHOR_RIGHT")
  if item.itemId and GameTooltip.SetItemByID then GameTooltip:SetItemByID(item.itemId)
  elseif item.spellId and GameTooltip.SetSpellByID then GameTooltip:SetSpellByID(item.spellId)
  elseif item.achievementId and type(GetAchievementLink) == "function" and GetAchievementLink(item.achievementId) then
    GameTooltip:SetHyperlink(GetAchievementLink(item.achievementId))
  else
    GameTooltip:AddLine(item.name, 1, 1, 1)
    if item.detail and item.detail ~= "" then GameTooltip:AddLine(item.detail, nil, nil, nil, true) end
  end
  if item.tip then GameTooltip:AddLine(item.tip, 0.788, 0.765, 0.69, true) end
  if item.heading then GameTooltip:AddLine(item.isOpen and "Click to close" or "Click to open", 0.788, 0.765, 0.69) end
  if item.area then GameTooltip:AddLine("Click to open", 0.788, 0.765, 0.69) end
  GameTooltip:Show()
end

local function build(f, parent)
  local c = { section = "overview", scope = "character", missing = false, sections = {}, scopes = {}, open = {}, areas = {} }
  f.collection = c

  -- Off: what the tracker reads and where its rows go, and the command that turns it on.
  c.offPage = box(parent, 0, 0, W, 160)
  c.offText = text(c.offPage, 12)
  c.offText:SetPoint("TOPLEFT", 10, -10)
  c.offText:SetWidth(W - 20)
  c.offText:SetJustifyV("TOP")
  c.offText:SetText(OFF_TEXT)
  c.turnOn = button(c.offPage, "Turn on", 90, function()
    pcall(SlashCmdList.EVERLOOT, "completion on")
    if E:IsEnabled("completion") then
      c.turnedOn = true
      c.offText:SetText(TURNED_ON)
      c.turnOn:Hide()
    end
  end)
  c.turnOn:SetPoint("BOTTOMLEFT", 10, 10)

  -- On: two rows of sections with the missing-only switch, the summary and the scope under them, then the list.
  c.onPage = CreateFrame("Frame", nil, parent)
  c.onPage:SetPoint("TOPLEFT", 0, 0)
  c.onPage:SetSize(W, 390)
  local x, line = 0, 0
  for _, s in ipairs(SECTIONS) do
    if s[4] then x, line = 0, line + 1 end
    c.sections[s[1]] = button(c.onPage, s[2], s[3], function() c.section = s[1]; c.rows.offset = 0 end)
    c.sections[s[1]]:SetPoint("TOPLEFT", x, -8 - line * 24)
    x = x + s[3] + 4
  end
  c.missingOnly = button(c.onPage, "Missing only", 100, function()
    c.missing, c.rows.offset, c.soft, c.list = not c.missing, 0, true, nil
  end)
  c.missingOnly:SetPoint("TOPRIGHT", 0, -8)
  c.questModeButton = button(c.onPage, "Browse chains", 112, function()
    c.questMode = c.questModeButton:GetText() == "Browse zones" and "zones" or "chains"
    c.rows.offset, c.soft = 0, false
  end)
  c.questModeButton:SetPoint("TOPRIGHT", 0, -32)
  local right = 0
  for i = #SCOPES, 1, -1 do
    local s = SCOPES[i]
    c.scopes[s[1]] = button(c.onPage, s[2], s[3], function() c.scope = s[1]; c.rows.offset = 0 end)
    c.scopes[s[1]]:SetPoint("TOPRIGHT", -right, -60)
    right = right + s[3] + 4
  end
  c.summary = text(c.onPage, 13)
  c.summary:SetPoint("TOPLEFT", 4, -64)
  c.summary:SetWidth(W - 8 - right)
  if c.summary.SetWordWrap then c.summary:SetWordWrap(false) end
  -- The summary is one line; what it leaves out (which lists the Account scope joins, the journal filters, the drops
  -- block's state) shows when the mouse is over it.
  c.summaryHit = CreateFrame("Frame", nil, c.onPage)
  c.summaryHit:SetPoint("TOPLEFT", 0, -60)
  c.summaryHit:SetSize(W - 4 - right, 20)
  if c.summaryHit.EnableMouse then c.summaryHit:EnableMouse(true) end
  c.summaryHit:SetScript("OnEnter", function(self)
    if not c.summaryTip or type(GameTooltip) ~= "table" then return end
    GameTooltip:SetOwner(self, "ANCHOR_BOTTOMLEFT")
    GameTooltip:AddLine(c.summary:GetText() or "", 1, 1, 1)
    GameTooltip:AddLine(c.summaryTip, 0.788, 0.765, 0.69, true)
    GameTooltip:Show()
  end)
  c.summaryHit:SetScript("OnLeave", function() if type(GameTooltip) == "table" then GameTooltip:Hide() end end)

  local list = box(c.onPage, 0, -86, W, TRACK_H + 16)
  local rows = { offset = 0 }
  for i = 1, ROWS do
    -- A row is a button: a heading opens and closes on a click, an overview row opens its area, and every row shows
    -- the game's tooltip on hover. The rows stop short of the scroll track.
    local row = CreateFrame("Button", nil, list)
    row:SetPoint("TOPLEFT", 4, -8 - (i - 1) * ROW_H)
    row:SetSize(W - 16, ROW_H)
    if row.SetHighlightTexture then
      row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
    end
    row.toggle = row:CreateTexture(nil, "ARTWORK")
    row.toggle:SetSize(14, 14)
    row.icon = row:CreateTexture(nil, "ARTWORK")
    row.icon:SetSize(16, 16)
    if row.icon.SetTexCoord then row.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92) end
    row.name = text(row, 12)
    row.detail = text(row, 12)
    row.detail:SetPoint("LEFT", DETAIL_X, 0)
    for _, s in ipairs({ row.name, row.detail }) do if s.SetWordWrap then s:SetWordWrap(false) end end
    row.done = row:CreateTexture(nil, "ARTWORK")
    row.done:SetSize(14, 14)
    row.done:SetPoint("RIGHT", -6, 0)
    local bar = CreateFrame("StatusBar", nil, row)
    bar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
    bar:SetStatusBarColor(unpack(COLORS.accent))
    local back = bar:CreateTexture(nil, "BACKGROUND")
    back:SetAllPoints()
    back:SetColorTexture(0.133, 0.137, 0.114, 1)
    row.bar = bar
    row:SetScript("OnClick", function(self)
      local item = self.item
      if item and item.area then -- an overview row opens its area, read afresh
        c.section, rows.offset = item.area, 0
        redraw()
        return
      end
      if not (item and item.heading and item.key) then return end
      c.open[item.key] = not item.isOpen
      c.soft, c.list = true, nil
      redraw()
      tooltip(self)
    end)
    row:SetScript("OnEnter", tooltip)
    row:SetScript("OnLeave", function() if type(GameTooltip) == "table" then GameTooltip:Hide() end end)
    rows[i] = row
  end
  rows.empty = text(list, 12, nil, COLORS.muted)
  rows.empty:SetPoint("TOPLEFT", 8, -12)
  rows.empty:SetWidth(W - 16)
  -- Where the list is: a thin track beside the rows in the panel's line colour, the thumb in bronze.
  rows.track = list:CreateTexture(nil, "ARTWORK")
  rows.track:SetPoint("TOPRIGHT", -4, -8)
  rows.track:SetSize(4, TRACK_H)
  rows.track:SetColorTexture(unpack(COLORS.line))
  rows.thumb = list:CreateTexture(nil, "OVERLAY")
  rows.thumb:SetColorTexture(unpack(COLORS.bronze))
  -- The mouse wheel scrolls three rows at a time.
  if list.EnableMouseWheel then list:EnableMouseWheel(true) end
  list:SetScript("OnMouseWheel", function(_, delta)
    rows.offset = math.max(0, rows.offset - (tonumber(delta) or 0) * 3)
    c.soft = true
    redraw()
  end)
  c.rows = rows
end

U.Views.collection = { build = build, refresh = refresh }
