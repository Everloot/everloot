-- Everloot gold per hour: a session tracker for the player's own farming. It counts the items the player
-- loots, the money they loot or get from quests and what they sell to vendors, while a session runs
-- (pauses excluded). Items are valued from the player's own last scan when it is from the shared price's day or
-- later, else the Everloot market value (the file the Desktop App or companion writes), else the vendor price, and
-- every value says which it used. While that file is still being checked nothing is valued yet.
-- Finished sessions stay in EverlootDB.gph.sessions (the last 50) for the Desktop App. They are not
-- records: no uploader reads them and nothing here is sent anywhere. Display only: nothing here acts.

local E = Everloot
local G = {}
E.Gph = G

G.HISTORY = 50     -- finished sessions kept
G.MAX_ITEMS = 200  -- distinct items one session counts
G.MAX_ZONES = 10   -- zones one session names, and measures
G.MAX_MADE_ROOM = 40  -- zones that made room for another one whose time an open session keeps
G.RANK_SECONDS = 600  -- a zone measured for less than this shows its number but is not ranked by it
G.AH_CUT = 0.05    -- the faction houses' cut, as the site's calculator took it
G.TOP = 5          -- items the window lists
G.AWAY_SECONDS = 1800  -- away longer than this (or for an unknown time), an open session waits instead of resuming

local panel
local merchantOpen, lootOpen = false, false
local lastMoney = nil
local measured, measuredSince  -- the zone the running session's time, items and money go to now, and since when

local function say(msg) print("Everloot: " .. msg) end

local function data()
  local db = EverlootDB.gph
  if type(db) ~= "table" then db = {}; EverlootDB.gph = db end
  if type(db.sessions) ~= "table" then db.sessions = {} end
  if db.cut == nil then db.cut = true end
  return db
end

local ownerKey
local function current()
  local db = EverlootDB and EverlootDB.gph
  local session = type(db) == "table" and db.current or nil
  if session and session.characterKey then
    ownerKey = ownerKey or E.CharacterKey()
    if session.characterKey ~= ownerKey then return nil end
  end
  return session
end
G.Current = current

--- The open session that belongs to another character, as { character, realm }, or nil. `unknown` is true while the
--- game has not said yet who this character is.
function G.OtherOwner()
  local db = EverlootDB and EverlootDB.gph
  local session = type(db) == "table" and db.current or nil
  if not session or current() then return nil end
  return { character = session.character, realm = session.realm, unknown = ownerKey == nil }
end

local function playerMoney()
  if not GetMoney then return nil end
  local ok, copper = pcall(GetMoney)
  if ok and type(copper) == "number" and copper >= 0 then return copper end
  return nil
end

local function zoneName()
  for _, fn in ipairs({ GetRealZoneText, GetZoneText }) do
    if fn then
      local ok, zone = pcall(fn)
      zone = E.Readable(zone)
      if ok and type(zone) == "string" and zone ~= "" then return zone end
    end
  end
  return nil
end

--- Seconds the session has run, pauses left out.
function G.Elapsed(s)
  return (s.elapsed or 0) + (s.runningSince and math.max(0, time() - s.runningSince) or 0)
end

-- A game format string ("You receive loot: %sx%d.") as an anchored Lua pattern, or nil.
local function pattern(format)
  if type(format) ~= "string" or format == "" then return nil end
  local p = format:gsub("([%(%)%.%%%+%-%*%?%[%]%^%$])", "%%%1")
  p = p:gsub("%%%%s", "(.+)"):gsub("%%%%d", "(%%d+)")
  return "^" .. p .. "$"
end

-- Own loot only: the "You receive loot" lines. Items pushed into the bags (quest rewards, purchases,
-- crafts) and other players' loot use other strings and are not counted.
local lootPatterns
local function ownLoot(text)
  if not lootPatterns then
    lootPatterns = {}
    for _, entry in ipairs({ { LOOT_ITEM_SELF_MULTIPLE, true }, { LOOT_ITEM_SELF, false } }) do
      local p = pattern(entry[1])
      if p then lootPatterns[#lootPatterns + 1] = { p, entry[2] } end
    end
  end
  for _, entry in ipairs(lootPatterns) do
    local link, count = text:match(entry[1])
    if link then
      local id = tonumber(link:match("item:(%d+)"))
      if id then return id, entry[2] and tonumber(count) or 1 end
    end
  end
  return nil
end

-- Copper in a money line ("You loot 1 Gold, 2 Silver, 3 Copper"), from the game's own coin words.
local function copperIn(text)
  return E.CoinText(text) or 0
end

--- Money lines can be read when the client has its coin words; otherwise money looted while a loot
--- window is open is counted from the change in the player's money.
local function moneyFromChat()
  return type(GOLD_AMOUNT) == "string" and type(SILVER_AMOUNT) == "string" and type(COPPER_AMOUNT) == "string"
end

local function vendorPrice(itemId)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if not info then return nil end
  local result = { pcall(info, itemId) }
  -- name, link, quality, level, required level, type, subtype, stack, slot, icon, sell price
  local sell = result[1] and result[12]
  return type(sell) == "number" and sell > 0 and sell or nil
end

local function itemName(itemId)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  local ok, name, link = false, nil, nil
  if info then ok, name, link = pcall(info, itemId) end
  return ok and (link or name) or ("item " .. itemId)
end

-- `waiting` of an open session: true while the player, back after a long break, has not said what to do with it;
-- "save" or "new" once the player stopped it and only its prices are missing ("new" also begins the next session).
-- It is in the saved file, so a reload before the prices are checked does not lose the stop.
local function stopped(s) return s.waiting == "save" or s.waiting == "new" end

-- Where a session's items are valued: here and now, or, once it is stopped, the auction house it was stopped at
-- (`stoppedAt`), wherever the player is by then. A stop saved before that was noted knows no house: its items get no
-- auction price, never another house's. Until the shared prices are checked (that always ends, passed or failed)
-- nothing says which of the shared price and the own scan is the newer.
local function market(s)
  local at = stopped(s) and (s.stoppedAt or {}) or E.AuctionMarketHere()
  local realm, checking = E.MarketAt(at)
  return { realm = realm, house = at.house, checking = checking }
end

--- One unit's value and where it came from: "scan" (the player's own last full scan, or a search since, when it is
--- from the shared price's day or later, as Context:EverlootMarket in crafting.lua has it), "market" (the Everloot
--- market value on this realm), "vendor" (the game's sell price), "none", or "checking" while the shared prices are
--- still being checked. `cut` takes the auction house's 5% from market and scan values: they are prices someone pays,
--- not what the seller keeps. `at` is the auction house to value it at (see `market`), else the one here.
function G.Value(itemId, cut, at)
  at = at or market({})
  if at.checking then return 0, "checking" end
  local realm, house = at.realm, at.house
  local unit, source = 0, "none"
  local row = realm and house and E.CommunityPrice and E:CommunityPrice(realm, itemId, house)
  local own = house and E.OwnScan and E:OwnScan(realm, house)
  local scanned = own and own.items[itemId]
  local shared = row and row.market and row.market > 0
  if scanned and scanned[5] and scanned[5] > 0 then
    -- An item searched since the scan (auction_seen.lua) is dated by its own time.
    local day = shared and E.DayNumber(row.day)
    local at = scanned[6] or own.scanAt or own.at
    if not day or (at and math.floor(at / 86400) >= day) then unit, source = scanned[5], "scan" end
  end
  if source == "none" and shared then unit, source = row.market, "market" end
  if source == "none" then
    local sell = vendorPrice(itemId)
    if sell then unit, source = sell, "vendor" end
  end
  if cut and (source == "market" or source == "scan") then unit = math.floor(unit * (1 - G.AH_CUT)) end
  return unit, source
end

--- The session's numbers now: items valued and sorted by value, totals and gold per hour. `cut`
--- defaults to the player's setting (/everloot gph cut on|off). While the shared prices are still being checked
--- (`checking`) a session with items has no itemValue, total or perHour.
function G.Summary(s, cut)
  if cut == nil then cut = data().cut end
  local items, itemValue, sources = {}, 0, { market = 0, scan = 0, vendor = 0, none = 0, checking = 0 }
  local at = market(s)
  for id, count in pairs(s.counts or {}) do
    local unit, source = G.Value(id, cut, at)
    items[#items + 1] = { id, count, unit, source }
    itemValue = itemValue + unit * count
    sources[source] = sources[source] + 1
  end
  table.sort(items, function(a, b)
    local va, vb = a[2] * a[3], b[2] * b[3]
    if va ~= vb then return va > vb end
    return a[1] < b[1]
  end)
  local money = s.money or {}
  local total = itemValue + (money.loot or 0) + (money.quest or 0)
  local seconds = G.Elapsed(s)
  if sources.checking > 0 then return { items = items, sources = sources, seconds = seconds, checking = true } end
  return {
    items = items, itemValue = itemValue, sources = sources, total = total, seconds = seconds,
    perHour = seconds > 0 and math.floor(total * 3600 / seconds) or 0,
  }
end

local function addZone(s)
  local zone = zoneName()
  if not zone then return end
  s.zone = s.zone or zone
  for _, z in ipairs(s.zones) do if z == zone then return end end
  if #s.zones < G.MAX_ZONES then s.zones[#s.zones + 1] = zone end
end

-- Ends the time in the zone being measured.
local function leaveZone(s)
  local zone = measured and s.byZone and s.byZone[measured]
  if zone then zone.seconds = zone.seconds + math.max(0, time() - measuredSince) end
  measured, measuredSince = nil, nil
end

-- Follows the player's zone while the session runs, so that time, items and money go to the zone they came from. It is
-- also asked before each loot, for a border the game has not announced yet. While the farm helper is switched off, the
-- zone has no name or the session has its MAX_ZONES, nothing is measured, neither time nor gold. A zone the player
-- only crossed, where nothing was earned, makes room for a new one, the shortest stay first, so that travel does not
-- use up the zones of a long session. Its time is kept in the session's `madeRoom`, by zone name: when the player
-- comes back and earns there, the zone's rate is over all the time spent in it, not over the last stay only. At most
-- MAX_MADE_ROOM times are kept. With that many, a zone that has none pushes no zone out and is not measured, so no kept
-- time is dropped; from then on every zone entered changes places with one or is not measured, so the number never
-- falls and such a zone is not measured later in the session from part of its time. A session without `byZone` was
-- started by an older version and is not measured at all.
local function followZone(s)
  if not s or not s.runningSince then return end
  addZone(s)
  if not s.byZone then return end
  local zone = not s.zonesFull and E:IsEnabled("farm") and zoneName() or nil
  if zone == measured then return end
  leaveZone(s)
  if not zone then return end
  if not s.byZone[zone] then
    local known, crossed = 0, nil
    for name, z in pairs(s.byZone) do
      known = known + 1
      if z.loot == 0 and z.quest == 0 and not next(z.items) then
        local least = crossed and s.byZone[crossed]
        if not least or z.seconds < least.seconds or (z.seconds == least.seconds and name < crossed) then crossed = name end
      end
    end
    local kept = type(s.madeRoom) == "table" and s.madeRoom or nil
    local before = kept and kept[zone]
    if known >= G.MAX_ZONES then
      if not crossed then return end
      if not kept then kept = {}; s.madeRoom = kept end
      if before == nil then
        -- A zone with no kept time adds one: the zone that makes room for it. At the limit it is not measured.
        local count = 0
        for _ in pairs(kept) do count = count + 1 end
        if count >= G.MAX_MADE_ROOM then return end
      end
      kept[crossed] = s.byZone[crossed].seconds
      s.byZone[crossed] = nil
    end
    if kept then kept[zone] = nil end
    s.byZone[zone] = { seconds = type(before) == "number" and before > 0 and before or 0, loot = 0, quest = 0, items = {} }
  end
  measured, measuredSince = zone, time()
end

--- The farm helper was switched on or off: the time in the zone ends at the switch, or starts there.
function G.FollowSwitch()
  local s = current()
  if s then followZone(s) end
end

local function newSession()
  local name = UnitName and E.Readable(UnitName("player"))
  local realm = E.CurrentRealm()
  local _, realmId = E.RealmIdentity()
  ownerKey = E.CharacterKey()
  local s = {
    v = 1,
    characterKey = ownerKey,
    character = type(name) == "string" and name or nil,
    realm = type(realm) == "string" and realm or nil,
    startedAt = date("!%Y-%m-%dT%H:%M:%SZ"),
    elapsed = 0, runningSince = time(),
    counts = {}, distinct = 0,
    money = { loot = 0, quest = 0, vendor = 0 },
    zones = {},
    -- Always there, also with the helper off: empty means that nothing was measured, missing means an older version.
    byZone = {}, realmId = realmId,
  }
  measured, measuredSince = nil, nil
  followZone(s)
  return s
end

local function running()
  local s = current()
  return s and s.runningSince and s or nil
end

--- True once the session holds as many kinds of items as it can count: a new kind is left out of the total.
function G.AtItemLimit(s)
  return (s.distinct or 0) >= G.MAX_ITEMS
end

local function addItem(itemId, count)
  local s = running()
  if not s or count < 1 then return end
  followZone(s)
  if s.counts[itemId] then
    s.counts[itemId] = s.counts[itemId] + count
  elseif not G.AtItemLimit(s) then
    s.distinct = s.distinct + 1
    s.counts[itemId] = count
  elseif measured then
    -- This item is not counted, so from here on a zone's number would be too low: its time stops with it. One picked up
    -- while nothing is measured, as with the helper off, is missing from no zone.
    leaveZone(s)
    s.zonesFull = true
  end
  if measured then
    local items = s.byZone[measured].items
    items[itemId] = (items[itemId] or 0) + count
  end
  if G.AtItemLimit(s) and not s.limitTold then
    s.limitTold = true
    say(string.format("this session holds %d kinds of items, the most it can count. New kinds are no longer counted, so the total may be too low.", G.MAX_ITEMS))
  end
end

local function addMoney(kind, copper)
  local s = running()
  if s and type(copper) == "number" and copper >= 1 and copper == math.floor(copper) then
    s.money[kind] = s.money[kind] + copper
    followZone(s)
    if measured and kind ~= "vendor" then
      local zone = s.byZone[measured]
      zone[kind] = zone[kind] + copper
    end
  end
end

local function pause(s)
  leaveZone(s)
  s.elapsed = G.Elapsed(s)
  s.runningSince = nil
end

local function resume(s)
  s.stoppedAt = nil
  s.waiting, s.leftAt, s.leftUnknown, s.resumeOnLogin = nil, nil, nil, nil
  s.runningSince = time()
  followZone(s)
  lastMoney = playerMoney()
end

-- Unix time of a "2026-10-20T10:00:00Z" text, or nil.
local function unixTime(iso)
  if type(iso) ~= "string" then return nil end
  local y, m, d, hh, mm, ss = iso:match("^(%d+)-(%d+)-(%d+)T(%d+):(%d+):(%d+)Z$")
  if not y then return nil end
  y, m, d = tonumber(y), tonumber(m), tonumber(d)
  -- Days since 1970-01-01, counting years from March so a leap day ends one.
  if m <= 2 then y, m = y - 1, m + 12 end
  local days = 365 * y + math.floor(y / 4) - math.floor(y / 100) + math.floor(y / 400) + math.floor((153 * (m - 3) + 2) / 5) + d - 719469
  return days * 86400 + hh * 3600 + mm * 60 + ss
end

-- When a session that waits ended: the moment the player left or stopped it. Where nothing noted that moment (a
-- crash, or a session saved by an older version), the last moment it is known to have been open.
local function leftMoment(s)
  if s.leftAt then return s.leftAt end
  local started = unixTime(s.startedAt)
  return started and started + (s.elapsed or 0) or nil
end

--- How a session that waits is saved, for the texts that offer it: with the moment the player left, or, where that
--- is not known, with leftMoment's estimate.
function G.SavedAs(s)
  if s.leftUnknown then return "with an estimated end time" end
  return "as of when you left"
end

-- The session's zones as they are saved: what each was measured at, valued with the units the session's items got.
local function zonesOf(s, items)
  if not s.byZone then return nil end
  local unit, out = {}, {}
  for _, item in ipairs(items) do unit[item.itemId] = item.unit end
  for name, zone in pairs(s.byZone) do
    local total = zone.loot + zone.quest
    for id, count in pairs(zone.items) do total = total + count * (unit[id] or 0) end
    out[name] = { seconds = zone.seconds, loot = zone.loot, quest = zone.quest, items = zone.items, total = total }
  end
  return out
end

--- Close the session into the saved history: items frozen with the value and source they had now.
local function finish()
  local db = data()
  local s = current()
  if not s then return nil end
  leaveZone(s)
  local sum = G.Summary(s, db.cut)
  local items = {}
  for _, item in ipairs(sum.items) do
    items[#items + 1] = { itemId = item[1], count = item[2], unit = item[3], source = item[4] }
  end
  local ended = s.waiting and leftMoment(s) or nil
  local saved = {
    v = 1, characterKey = s.characterKey, character = s.character, realm = s.realm, zone = s.zone, zones = s.zones,
    startedAt = s.startedAt, endedAt = date("!%Y-%m-%dT%H:%M:%SZ", ended), seconds = sum.seconds,
    money = s.money, items = items, itemValue = sum.itemValue, total = sum.total, perHour = sum.perHour,
    cut = db.cut and G.AH_CUT or 0,
    byZone = zonesOf(s, items), realmId = s.realmId,
  }
  db.sessions[#db.sessions + 1] = saved
  while #db.sessions > G.HISTORY do table.remove(db.sessions, 1) end
  db.current = nil
  return saved
end

-- Whether a saved session was on the realm the player is on now: by server id where both are known, else by name, which
-- can be the one saved for this character (E.CurrentRealm). One that cannot be matched does not count.
local function onThisRealm(session, realm, realmId)
  if session.realmId and realmId then return session.realmId == realmId end
  return realm ~= nil and session.realm == realm
end

--- The player's own gold per hour in each zone, from the finished sessions on this realm only: a list of { zone,
--- perHour, seconds, sessions, ranked }, best first. A session with `byZone` counts what it measured in each zone. One
--- from before that counts when it names one zone; with several zones its gold cannot be told apart, so it is left out.
--- A zone measured for less than RANK_SECONDS comes after the others, with `ranked` false.
function G.ZoneRates()
  local sessions = type(EverlootDB.gph) == "table" and EverlootDB.gph.sessions
  local _, realmId = E.RealmIdentity()
  local realm = E.CurrentRealm()
  local byName, list = {}, {}
  local function add(name, seconds, total)
    if type(name) ~= "string" or type(seconds) ~= "number" or type(total) ~= "number" or seconds <= 0 then return end
    local zone = byName[name]
    if not zone then
      zone = { zone = name, seconds = 0, total = 0, sessions = 0 }
      byName[name] = zone
      list[#list + 1] = zone
    end
    zone.seconds, zone.total, zone.sessions = zone.seconds + seconds, zone.total + total, zone.sessions + 1
  end
  for _, session in ipairs(type(sessions) == "table" and sessions or {}) do
    if type(session) == "table" and onThisRealm(session, realm, realmId) then
      if type(session.byZone) == "table" then
        for name, zone in pairs(session.byZone) do
          if type(zone) == "table" then add(name, zone.seconds, zone.total) end
        end
      elseif type(session.zones) == "table" and #session.zones == 1 then
        add(session.zones[1], session.seconds, session.total)
      end
    end
  end
  for _, zone in ipairs(list) do
    zone.perHour = math.floor(zone.total * 3600 / zone.seconds)
    zone.ranked = zone.seconds >= G.RANK_SECONDS
  end
  table.sort(list, function(a, b)
    if a.ranked ~= b.ranked then return a.ranked end
    if a.perHour ~= b.perHour then return a.perHour > b.perHour end
    if a.seconds ~= b.seconds then return a.seconds > b.seconds end
    return a.zone < b.zone
  end)
  return list
end

local function clock(seconds)
  return string.format("%d:%02d:%02d", math.floor(seconds / 3600), math.floor(seconds % 3600 / 60), seconds % 60)
end

local SOURCE_LABEL = { market = "market", scan = "your scan", vendor = "vendor", none = "no price" }
G.CHECKING = "Prices are still being checked. The total follows by itself."
G.SAVE_LATER = "Stopped. It is saved by itself when the prices have been checked."

--- What to say in place of the total while it has none.
function G.CheckingText(s) return stopped(s) and G.SAVE_LATER or G.CHECKING end

--- "Running", "Paused", "Stopped" (it is saved by itself, see `stopped`) or "Waiting" (the player was away).
function G.StateText(s)
  return stopped(s) and "Stopped" or s.waiting and "Waiting" or s.runningSince and "Running" or "Paused"
end

--- What the window shows (and /everloot gph show prints without a window).
function G.Lines()
  local db = data()
  local s = current()
  if not s then
    if db.current then return { "Switch to the character that started the farming session to continue it." } end
    local last = db.sessions[#db.sessions]
    local lines = { "No session running. /everloot gph start begins one." }
    if last then
      lines[#lines + 1] = string.format("Last: %s in %s, %s/hour over %s.", E.Coins(last.total), last.zone or "?",
        E.Coins(last.perHour), clock(last.seconds))
    end
    return lines
  end
  local sum = G.Summary(s, db.cut)
  local lines = {
    string.format("%s  %s  %s", G.StateText(s), clock(sum.seconds), zoneName() or s.zone or ""),
    sum.checking and G.CheckingText(s) or string.format("Total %s  |  %s / hour", E.Coins(sum.total), E.Coins(sum.perHour)),
    sum.checking and string.format("Kinds of items: %d", #sum.items)
      or string.format("Items %s (market %d, your scan %d, vendor %d, no price %d)", E.Coins(sum.itemValue),
      sum.sources.market, sum.sources.scan, sum.sources.vendor, sum.sources.none),
    string.format("Money looted %s, quests %s", E.Coins(s.money.loot), E.Coins(s.money.quest)),
  }
  if s.waiting == true then
    table.insert(lines, 2, "Waiting since you were away. Resume continues it, Stop saves it " .. G.SavedAs(s) .. ".")
  end
  if G.AtItemLimit(s) then
    lines[#lines + 1] = "New kinds of items are no longer counted; the total may be too low."
  end
  if s.money.vendor > 0 then
    lines[#lines + 1] = "Sold to vendors " .. E.Coins(s.money.vendor) .. " (already in the item values)"
  end
  for i = 1, math.min(G.TOP, #sum.items) do
    local item = sum.items[i]
    lines[#lines + 1] = sum.checking and string.format("  %s x%d", itemName(item[1]), item[2])
      or string.format("  %s x%d  %s  %s", itemName(item[1]), item[2], E.Coins(item[2] * item[3]), SOURCE_LABEL[item[4]])
  end
  lines[#lines + 1] = "Auction cut 5%: " .. (db.cut and "taken from market and scan values" or "off")
  return lines
end

local function refresh()
  -- Every start, pause and stop ends here: the farm helper's arrow and its marks show only while a session runs.
  if E.FarmArrow then E.FarmArrow.Check() end
  if E.FarmMarks then E.FarmMarks.Check() end
  if panel and panel:IsShown() then
    panel.body:SetText(table.concat(G.Lines(), "\n"))
    local s = current()
    panel.toggle:SetText((s and s.runningSince) and "Pause" or (s and "Resume" or "Start"))
  end
end

local function buildPanel()
  if panel then return panel end
  if not CreateFrame then return nil end
  local ok, frame = pcall(CreateFrame, "Frame", "EverlootGphFrame", UIParent, "BackdropTemplate")
  if not ok or not frame then ok, frame = pcall(CreateFrame, "Frame", "EverlootGphFrame", UIParent) end
  if not ok or not frame then return nil end
  local built = pcall(function()
    frame:SetSize(320, 270)
    frame:SetPoint("CENTER")
    frame:SetMovable(true)
    frame:EnableMouse(true)
    frame:SetClampedToScreen(true)
    frame:RegisterForDrag("LeftButton")
    frame:SetScript("OnDragStart", frame.StartMoving)
    frame:SetScript("OnDragStop", frame.StopMovingOrSizing)
    if frame.SetBackdrop then
      frame:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
        tile = true, tileSize = 16, edgeSize = 16, insets = { left = 4, right = 4, top = 4, bottom = 4 } })
    end
    local title = frame:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    title:SetPoint("TOPLEFT", 14, -12)
    title:SetText("Everloot gold per hour")
    frame.body = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    frame.body:SetPoint("TOPLEFT", 14, -34)
    frame.body:SetWidth(292)
    frame.body:SetJustifyH("LEFT")
    frame.body:SetJustifyV("TOP")
    local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
    close:SetPoint("TOPRIGHT", -2, -2)
    local toggle = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
    toggle:SetSize(90, 22)
    toggle:SetPoint("BOTTOMLEFT", 14, 12)
    toggle:SetScript("OnClick", function()
      local s = current()
      E.GphCommand((s and s.runningSince) and "pause" or "start")
    end)
    frame.toggle = toggle
    local stop = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
    stop:SetSize(90, 22)
    stop:SetPoint("LEFT", toggle, "RIGHT", 6, 0)
    stop:SetText("Stop")
    stop:SetScript("OnClick", function() E.GphCommand("stop") end)
    -- Once a second while shown: the clock and gold per hour move even when nothing drops.
    local wait = 0
    frame:SetScript("OnUpdate", function(_, dt)
      wait = wait + (dt or 0)
      if wait >= 1 then wait = 0; refresh() end
    end)
  end)
  if not built then return nil end
  panel = frame
  return panel
end

local function show()
  local frame = buildPanel()
  if not frame then
    for _, line in ipairs(G.Lines()) do print(line) end
    return
  end
  frame:Show()
  refresh()
end

local function otherOwnerText()
  say("switch to the character that started the farming session to manage it.")
end

--- Begins a session, or resumes the open one, and opens no window. False when the open one is another character's.
function G.Start()
  local db, s = data(), current()
  if db.current and not s then otherOwnerText(); return false end
  if s and s.runningSince then say("gold per hour is already running.")
  elseif s then resume(s); say("gold per hour resumed.")
  else
    db.current = newSession()
    lastMoney = playerMoney()
    say("gold per hour started. /everloot gph pause, stop or reset.")
  end
  refresh()
  return true
end

-- Whether the game can already price the session: right after a login it may not have loaded the items yet, and a value
-- read then would be saved as "no price".
local function pricesReadable(s)
  local ready = true
  for id in pairs(s.counts or {}) do
    if itemName(id) == "item " .. id then
      ready = false
      if type(C_Item) == "table" and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
    end
  end
  return ready
end

-- Saves a stopped session once the prices can be read. After LOAD_TRIES seconds it goes on without the items the game
-- did not load.
local LOAD_TRIES = 10
local function saveStopped(s, tries)
  if s ~= current() or not stopped(s) then return end
  if tries > 0 and not pricesReadable(s) and C_Timer and C_Timer.After then
    C_Timer.After(1, function() saveStopped(s, tries - 1) end)
    return
  end
  G.Stop(s.waiting == "new")
end

--- Saves the open session and opens no window. Returns the saved session, or nil when there was none to save. While the
--- shared prices are still being checked its values are not known: the clock stops now and the session is saved by
--- itself when the check ends, also after a reload, unless the player resumes or discards it first. With `startNew`
--- the next session begins once it is saved.
function G.Stop(startNew)
  if data().current and not current() then otherOwnerText(); return nil end
  local s = current()
  if s and G.Summary(s).checking then
    if s.runningSince then pause(s) end
    if not stopped(s) then
      if not s.waiting then s.leftAt = time() end -- it ends now, not when the check does
      s.stoppedAt = E.AuctionMarketHere() -- and is valued at this auction house, also after a reload
      say("your session has stopped. The prices are still being checked; it is saved by itself when that is done.")
    end
    s.waiting = startNew and "new" or "save"
    E.AfterPriceCheck("gph", function() saveStopped(s, LOAD_TRIES) end)
    refresh()
    return nil
  end
  local unknownHouse = s and stopped(s) and not s.stoppedAt
  local saved = finish()
  if saved then
    say(string.format("session saved: %s in %s, %s/hour over %s. Your sessions stay in this file; nothing is uploaded.",
      E.Coins(saved.total), saved.zone or "?", E.Coins(saved.perHour), clock(saved.seconds)))
    if unknownHouse then say("it was stopped with an older version that did not note the auction house, so its items have no auction price.") end
  else say("no session to stop.") end
  if saved and startNew then G.Start() end
  refresh()
  return saved
end

--- /everloot gph [start | pause | stop | reset | show | hide | cut on|off | history | farm]
function E.GphCommand(arg)
  local word = (arg or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  local db = data()
  local s = current()
  if word == "" or word == "show" then return show() end
  if word == "hide" then if panel then panel:Hide() end return end
  if word == "farm" and E.Farm then return E.Farm.Toggle() end
  if db.current and not s and (word == "start" or word == "resume" or word == "stop" or word == "reset" or word == "pause") then
    return otherOwnerText()
  end
  if word == "start" or word == "resume" then
    G.Start()
    show()
  elseif word == "pause" then
    if s and s.runningSince then pause(s); say("gold per hour paused. /everloot gph start resumes.")
    else say("no running session to pause.") end
    refresh()
  elseif word == "stop" then
    G.Stop()
  elseif word == "reset" then
    db.current = nil
    say("session discarded, nothing saved.")
    refresh()
  elseif word == "cut on" or word == "cut off" then
    db.cut = (word == "cut on")
    say("auction cut " .. (db.cut and "on: 5% is taken from market and scan values." or "off."))
    refresh()
  elseif word == "history" then
    if #db.sessions == 0 then return say("no saved sessions yet.") end
    for i = #db.sessions, math.max(1, #db.sessions - 4), -1 do
      local h = db.sessions[i]
      print(string.format("  %s  %s  %s  %s/hour  %s", h.startedAt:sub(1, 10), h.zone or "?", clock(h.seconds), E.Coins(h.perHour), E.Coins(h.total)))
    end
  else
    say("gold per hour: /everloot gph start | pause | stop | reset | show | hide | cut on|off | history | farm")
  end
end

local function resumeSavedSession()
  local s = current()
  if not s then return end
  measured, measuredSince = nil, nil
  if stopped(s) then saveStopped(s, LOAD_TRIES) end
  if s.waiting then return end
  local away = s.leftAt and time() - s.leftAt
  if away and away >= 0 and away <= G.AWAY_SECONDS then
    -- A reload or a short break: a running session goes on, a paused one stays paused.
    if s.resumeOnLogin then s.runningSince = time() end
    s.resumeOnLogin, s.leftAt = nil, nil
    followZone(s)
    return
  end
  -- Away too long, or for an unknown time (the game closed without a logout, or an older version saved the
  -- session): it waits, paused, until the player continues or saves it.
  local crashed = s.runningSince ~= nil
  s.leftUnknown = s.leftAt == nil or nil
  s.leftAt = s.leftAt or s.runningSince
  s.runningSince, s.resumeOnLogin, s.waiting = nil, nil, true
  say((crashed and "your gold per hour session was paused when the game closed." or "your gold per hour session waits, because you were away.")
    .. " /everloot gph start resumes it, /everloot gph stop saves it " .. G.SavedAs(s) .. ".")
end

local function onEvent(event, ...)
  if event == "PLAYER_ENTERING_WORLD" then
    if not ownerKey then
      ownerKey = E.CharacterKey()
      local s = ownerKey and current()
      if s and s.characterKey then resumeSavedSession() end
    end
    followZone(running())
    return
  end
  if event == "PLAYER_LOGOUT" then
    -- A reload or logout pauses the clock and notes the time; resumeSavedSession decides when the player is back.
    local s = current()
    if s and not s.waiting then
      if s.runningSince then pause(s); s.resumeOnLogin = true end
      s.leftAt = time()
    end
    return
  end
  if event == "MERCHANT_SHOW" then merchantOpen = true; return end
  if event == "MERCHANT_CLOSED" then merchantOpen = false; return end
  if event == "LOOT_OPENED" then lootOpen = true; return end
  if event == "LOOT_CLOSED" then lootOpen = false; return end
  if event == "PLAYER_MONEY" then
    local copper = playerMoney()
    if copper and lastMoney then
      local delta = copper - lastMoney
      if delta > 0 and merchantOpen then addMoney("vendor", delta)
      elseif delta > 0 and lootOpen and not moneyFromChat() then addMoney("loot", delta) end
    end
    lastMoney = copper
    return
  end
  local s = running()
  if not s then return end
  local text = E.Readable((...))
  if event == "CHAT_MSG_LOOT" and type(text) == "string" then
    local id, count = ownLoot(text)
    if id then addItem(id, count) end
  elseif event == "CHAT_MSG_MONEY" and type(text) == "string" and moneyFromChat() then
    addMoney("loot", copperIn(text))
  elseif event == "QUEST_TURNED_IN" then
    -- questID, xpReward, moneyReward
    local _, _, reward = ...
    addMoney("quest", reward)
  elseif event == "ZONE_CHANGED_NEW_AREA" then
    followZone(s)
  end
end

E:RegisterModule("gph", function()
  data()
  ownerKey = E.CharacterKey()
  resumeSavedSession()
  lastMoney = playerMoney()
  if not E.gphHooked then
    local f = E.frame
    for _, name in ipairs({ "CHAT_MSG_LOOT", "CHAT_MSG_MONEY", "QUEST_TURNED_IN", "PLAYER_MONEY", "MERCHANT_SHOW", "MERCHANT_CLOSED",
      "LOOT_OPENED", "LOOT_CLOSED", "ZONE_CHANGED_NEW_AREA", "PLAYER_ENTERING_WORLD", "PLAYER_LOGOUT" }) do
      pcall(f.RegisterEvent, f, name)
    end
    f:HookScript("OnEvent", function(_, event, ...)
      local ok, err = pcall(onEvent, event, ...)
      if not ok then E:SetNote("gph", "error: " .. tostring(err)) end
    end)
    E.gphHooked = true
  end
  return "ready (gold per hour: /everloot gph start; sessions stay in this file)"
end)
