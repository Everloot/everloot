-- Everloot prices in item tooltips: the player's own latest full scan, and community market values
-- the companion wrote into the EverlootPrices slot addon (checksummed; they show after /reload), with the
-- game's own vendor price beside them. The drop sources in the same file (modules/drops.lua) follow the
-- prices in the same tooltip, and the player's own sales and purchases of the item from the gold ledger (ledger.lua)
-- sit between them. Display only: nothing here talks to the network or acts on the auction house.

local E = Everloot

--- The auction house whose prices this character sees: the open auctioneer's (a goblin house is "Neutral"), else the
--- character's faction house. Each house is its own market. Nil when neither can be read: then no community price is
--- shown, never another house's.
function E:MarketHouse()
  if E.auctionHouseKind then return E.auctionHouseKind end
  if E.auctionHouseOpen and not E.LiveRealm() and E.ForeverAuctionMarket() then return nil end
  if not UnitFactionGroup then return nil end
  local ok, group = pcall(UnitFactionGroup, "player")
  group = ok and E.Readable(group)
  if group == "Alliance" or group == "Horde" then return group end
  return nil
end

-- Whether the rows of a scan are still kept and none of them names a house.
local function houseless(scanId)
  local found = false
  for _, row in ipairs(EverlootDB.records.auction_snapshot or {}) do
    if row.scanId == scanId then
      if row.house then return false end
      found = true
    end
  end
  return found
end

--- The player's latest full scan of one auction house on this realm (`house` defaults to E:MarketHouse()):
--- { at, house, items = { [itemId] = {id, auctions, quantity, min, value} } }. Scans are indexed by realm and house
--- (EverlootDB.houseScans). A scan stored before that is found through the realm's latest scan. Another house's scan
--- is never returned. A scan whose house was not recorded prices nothing for a known house: only a caller that prints
--- where its price comes from asks for it with `labelled`, and gets it when this house has no scan or an older one.
--- Its `house` is nil.
local function ownScanBase(realm, house, forDisplay, labelled)
  -- With the current house unread there is no house to price for: only a labelled caller gets a scan.
  if not house and not labelled then return nil end
  local localScan = E.LocalAuctionScan and E:LocalAuctionScan(house, forDisplay)
  if localScan and not localScan.house and not labelled then localScan = nil end
  if localScan and realm and (E.LiveRealm() or realm ~= E.CurrentRealm()) then localScan = nil end
  if localScan then
    -- A scan kept on this character only (the realm was not read): a copy that says so, the saved one untouched.
    local copy = {}
    for k, v in pairs(localScan) do copy[k] = v end
    copy.characterOnly = true
    localScan = copy
  end
  if not realm then return localScan end
  local byHouse = EverlootDB.houseScans and EverlootDB.houseScans[realm]
  local latest = EverlootDB.lastScans and EverlootDB.lastScans[realm]
  local last = house and byHouse and byHouse[house] or latest
  if labelled and latest and latest.at > last.at and houseless(latest.scanId) then last = latest end
  if not last or (localScan and localScan.at > last.at) then return localScan end
  -- One slot for the labelled scan and one for the house's own, so reading both never rebuilds either.
  local cache = E.ownScanCache or {}
  E.ownScanCache = cache
  local slot, other = labelled and "labelled" or "house", labelled and "house" or "labelled"
  local cached = cache[slot]
  if not (cached and cached.scanId == last.scanId) then cached = cache[other] end
  if not (cached and cached.scanId == last.scanId) then
    local items, scanHouse, found = {}, nil, false
    for _, row in ipairs(EverlootDB.records.auction_snapshot or {}) do
      if row.scanId == last.scanId then
        found = true
        scanHouse = scanHouse or row.house
        for _, item in ipairs(row.items) do items[item[1]] = item end
      end
    end
    if not found then return localScan end
    cached = { scanId = last.scanId, at = last.at, house = scanHouse, items = items, by = last.by }
  end
  cache[slot] = cached
  if cached.house ~= house and (cached.house or not labelled) then return localScan end
  return cached
end

--- The scan with this house's seen rows laid over it (auction_seen.lua): an item searched since the scan carries its
--- search result instead, with `seenAt` in its sixth slot; with no scan at all, the seen rows stand alone.
--- `forDisplay` also takes a partial sample; `labelled` also takes a scan with no recorded house (see ownScanBase).
function E:OwnScan(realm, house, forDisplay, labelled)
  house = house or E:MarketHouse()
  local own = ownScanBase(realm, house, forDisplay, labelled)
  local seen = E.AuctionSeen
  if seen and realm and house then return seen.Overlay(realm, house, own) end
  return own
end

E.THIN_UNITS = 5          -- as kb/src/market.ts: this many units listed or fewer is a thin market
E.STALE_DAYS = 2          -- an item's newest public day or the price file older than this many days shows a stale marker
E.PRICE_FILE_ROWS = 2000  -- as kb/src/market.ts MAX_PRICE_ROWS: the most items one realm's price file holds
local VERIFY_SLICE = 20000 -- checksum characters per frame, so a large price file never stalls the client

--- Days since 1970-01-01 for a "YYYY-MM-DD..." string, or nil. Civil-date arithmetic, no os library.
function E.DayNumber(text)
  local y, m, d = tostring(text):match("^(%d%d%d%d)-(%d%d)-(%d%d)")
  if not y then return nil end
  y, m, d = tonumber(y), tonumber(m), tonumber(d)
  if m <= 2 then y = y - 1 end
  local era = math.floor(y / 400)
  local yoe = y - era * 400
  local doy = math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1
  local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
end

-- Short English dates keep tooltip evidence readable in every client language.
local MONTHS = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" }
function E.ShortDay(text)
  local month, day = tostring(text):match("^%d%d%d%d%-(%d%d)%-(%d%d)")
  month, day = tonumber(month), tonumber(day)
  if month and MONTHS[month] and day >= 1 and day <= 31 then return MONTHS[month] .. " " .. day end
end

function E.ListedCount(n)
  local text = string.format("%.0f", n):reverse():gsub("(%d%d%d)", "%1,"):reverse()
  return (text:gsub("^,", ""))
end

function E.StaleDay(text)
  local today, seen = E.DayNumber(date("!%Y-%m-%d")), E.DayNumber(text)
  if today and seen and today - seen > E.STALE_DAYS then return E.ShortDay(text) end
end

-- Community prices per realm and house ("forever|horde"): { status = "verifying" | "ready" | "bad", data, asOf, house }.
local community = {}

-- The last built tooltip block, reused for the game's own rapid rebuilds (see addLines); a price reset drops it.
local built = { key = nil, at = nil, usedAt = nil, lines = nil, amounts = false }

-- What to draw again when a check of the shared prices ends, by what asked: one entry each, run once.
local waiting = {}
local function checkEnded()
  local run = waiting
  waiting = {}
  for _, f in pairs(run) do pcall(f) end
end

--- Runs `f` once when the running check of the shared prices ends, passed or failed; a later call with the same `key`
--- replaces the earlier one. The caller reads the prices again then, and asks again if another check has started.
function E.AfterPriceCheck(key, f) waiting[key] = f end

function E:ResetPrices()
  community = {}
  built.key = nil
  if E.Disenchant then E.Disenchant.Reset() end
  if E.ResetDrops then E:ResetDrops() end
  if E.ResetSourceIndex then E.ResetSourceIndex() end
  checkEnded() -- a check cut short here never ends: what waited for it looks again
end

--- Adler-32 of `data` in slices of VERIFY_SLICE characters, one per frame; `done(ok)` gets the verdict.
--- Same arithmetic as E.Adler32 (the companion's checksum), split so it can pause between frames.
local function verify(data, sum, done)
  local a, b, i, n = 1, 0, 1, #data
  local function slice()
    local last = math.min(n, i + VERIFY_SLICE - 1)
    for k = i, last do
      a = (a + data:byte(k)) % 65521
      b = (b + a) % 65521
    end
    i = last + 1
    if i <= n and C_Timer and C_Timer.After then
      C_Timer.After(0, slice)
    elseif i <= n then
      return slice()
    else
      done(b * 65536 + a == sum)
    end
  end
  slice()
end

E.VerifyChecksum = verify

--- One house of one realm in EverlootPricesDB, keyed "realm|house" in lower case (`house` defaults to E:MarketHouse()):
--- "itemId,market,min,historical,quantity,day,reporters;..." with an Adler-32 `sum` over that string. A blank market is
--- unrecorded. The string is searched, not parsed: a tooltip finds its one row, so a large file costs nothing until its
--- checksum has passed. A block keyed by the realm alone comes from an older file whose values may mix both factions:
--- it is never read as this house's price (`legacy` says it is there), because a blended price can be far from what
--- this house charges and nothing in it says which house it came from. Without a house nothing is read (`noHouse`).
local function communityFor(realm, house)
  if not realm then return { status = "bad", silent = true } end
  house = house or E:MarketHouse()
  if not house then return { status = "bad", silent = true, noHouse = true } end
  local key = realm:lower() .. "|" .. house:lower()
  local entry = community[key]
  if entry == nil then
    local realms = type(EverlootPricesDB) == "table" and EverlootPricesDB.realms
    local db = type(realms) == "table" and realms[key]
    local where = realm .. " (" .. house .. " auction house)"
    if type(db) ~= "table" then
      entry = { status = "bad", silent = true, legacy = type(realms) == "table" and type(realms[realm:lower()]) == "table" or nil }
    elseif type(db.data) ~= "string" or type(db.sum) ~= "number" then
      entry = { status = "bad" }
      print("Everloot: community prices for " .. where .. " failed their checksum and are not shown.")
    else
      entry = { status = "verifying", data = ";" .. db.data .. ";", asOf = db.dataAsOf }
      community[key] = entry
      verify(db.data, db.sum, function(ok)
        if community[key] ~= entry then return end -- reset while checking
        entry.status = ok and "ready" or "bad"
        if ok then
          -- A file with this many rows was cut at the cap: an item it lacks may still have a public price.
          local _, separators = entry.data:gsub(";", "")
          entry.full = separators - 1 >= E.PRICE_FILE_ROWS
        else
          entry.data = nil
          print("Everloot: community prices for " .. where .. " failed their checksum and are not shown.")
        end
        checkEnded()
      end)
    end
    entry.house = house
    community[key] = entry
  end
  return entry
end

local function communityRowText(text)
  local id, market, min, historical, quantity, day, reporters =
    text:match("^(%d+),(%d*),(%d+),(%d+),(%d+),([%d%-]+),(%d+)$")
  if not id then return nil end
  return {
    id = tonumber(id), market = tonumber(market), min = tonumber(min), historical = tonumber(historical),
    quantity = tonumber(quantity), day = day, reporters = tonumber(reporters),
  }
end

local function communityRow(entry, itemId)
  if entry.status ~= "ready" then return nil end
  local from = entry.data:find(";" .. itemId .. ",", 1, true)
  if from then return communityRowText(entry.data:match("^;([^;]+)", from)) end
end

function E:CommunityPriceRows(realm, house)
  local entry = communityFor(realm, house)
  if entry.status ~= "ready" then return nil, entry.status end
  if not entry.rows then
    entry.rows = {}
    for row in entry.data:gmatch("[^;]+") do entry.rows[#entry.rows + 1] = communityRowText(row) end
  end
  if entry.daily == nil then
    entry.daily = false
    local key = realm:lower() .. "|" .. entry.house:lower()
    local realms = type(EverlootPricesDB) == "table" and EverlootPricesDB.realms
    local db = type(realms) == "table" and realms[key]
    if type(db) == "table" and type(db.daily) == "string" and type(db.dailySum) == "number" then
      entry.dailyPending = true
      verify(db.daily, db.dailySum, function(ok)
        entry.dailyPending = false
        if not ok then return end
        local daily = {}
        for row in db.daily:gmatch("[^;]+") do
          local id, bp = row:match("^(%d+),(-?%d+)$")
          if id then daily[tonumber(id)] = tonumber(bp) / 100 end
        end
        entry.daily = daily
      end)
    end
  end
  return entry.rows, entry.dailyPending and "verifying" or entry.status, entry.daily
end

function E:CommunityHistory(realm, id, house)
  local entry = communityFor(realm, house)
  if entry.status ~= "ready" then return nil, entry.status end
  if entry.history == nil then
    entry.history = false
    local key = realm:lower() .. "|" .. entry.house:lower()
    local realms = type(EverlootPricesDB) == "table" and EverlootPricesDB.realms
    local db = type(realms) == "table" and realms[key]
    if type(db) == "table" and type(db.history) == "string" and type(db.historySum) == "number" then
      entry.historyPending = true
      verify(db.history, db.historySum, function(ok)
        entry.historyPending = false
        if not ok then return end
        local history = {}
        for row in db.history:gmatch("[^;]+") do
          local item, day, price, reporters = row:match("^(%d+),([%d%-]+),(%d+),(%d+)$")
          item = tonumber(item)
          if item and E.DayNumber(day) then
            local series = history[item] or {}
            series[#series + 1] = { day = day, price = tonumber(price), reporters = tonumber(reporters) }
            history[item] = series
          end
        end
        entry.history = history
      end)
    end
  end
  return entry.history and entry.history[id], entry.historyPending and "verifying" or "ready"
end

--- The community row for one item in one house of a realm ({ market, min, historical, quantity, day, reporters }), or
--- nil while the file is missing, being checked or failed its checksum, or the house is unknown. `house` defaults to
--- E:MarketHouse(). The gold-per-hour tracker reads it.
function E:CommunityPrice(realm, itemId, house)
  return communityRow(communityFor(realm, house), itemId)
end

--- The state of one house of a realm in the price file ({ status = "verifying" | "ready" | "bad", asOf, silent, house,
--- legacy, noHouse }), for the window's crafting costs to say how old their market values are and which house they are
--- for. `silent` is a realm and house the file has no entry for; `legacy` an older realm-only block that is not read.
function E:PriceFile(realm, house)
  local entry = communityFor(realm, house)
  return { status = entry.status, asOf = entry.asOf, silent = entry.silent, house = entry.house, legacy = entry.legacy, noHouse = entry.noHouse }
end

local function hex(r, g, b) return string.format("|cff%02x%02x%02x", r * 255, g * 255, b * 255) end

-- The tooltip's colours: fel green for the header only, Everloot's price gold for labels, the player's own scan in
-- blue, amounts in white, the Home window's muted text for evidence (dates, units, reporters), red for warnings.
local HEAD, LABEL, OWN = { 0.612, 0.941, 0.227 }, { 0.9, 0.8, 0.5 }, { 0.6, 0.8, 1 }
local VALUE, META, WARN = { 1, 1, 1 }, { 0.788, 0.765, 0.69 }, { 1, 0.4, 0.4 }

--- Copper as the game shows money in tooltips: each amount before the game's own coin icon, the same amounts as
--- E.Coins. For the value column only; chat and every plain line keep E.Coins' letters.
local function coinIcons(copper)
  local function coin(n, kind) return n .. "|TInterface\\MoneyFrame\\UI-" .. kind .. "Icon:0:0:2:0|t" end
  local gold, silver, coins = math.floor(copper / 10000), math.floor(copper % 10000 / 100), copper % 100
  local text = (gold > 0) and (coin(gold, "Gold") .. " " .. coin(silver, "Silver") .. " ")
    or ((silver > 0) and (coin(silver, "Silver") .. " ") or "")
  return text .. coin(coins, "Copper")
end
E.PriceCoinIcons = coinIcons

--- A word in the value column (unrecorded, no sell price), in the evidence colour so it never reads as an amount.
local function quiet(word) return hex(META[1], META[2], META[3]) .. word .. "|r" end

-- Forever's realm names end in their ruleset, as the game's realm list splits them: "CAMWOW US1 Realm 4 PvP". The
-- website files and colours realms by the same words (web/src/lib/realms.ts `rulesetFromName`, tokens `realm-*`).
-- RP-PvP may be one word ("CAMWOW US1 Realm 9 RPPVP" in the list players copied).
local RULESETS = {
  { suffix = "rp%-pvp", label = "RP-PvP", r = 1, g = 0.5, b = 0.25 },
  { suffix = "rp pvp", label = "RP-PvP", r = 1, g = 0.5, b = 0.25 },
  { suffix = "rppvp", label = "RP-PvP", r = 1, g = 0.5, b = 0.25 },
  { suffix = "pvp", label = "PvP", r = 1, g = 0.3, b = 0.3 },
  { suffix = "pve", label = "PvE", r = 0.4, g = 0.85, b = 0.4 },
  { suffix = "normal", label = "PvE", r = 0.4, g = 0.85, b = 0.4 },
  { suffix = "rp", label = "RP", r = 0.45, g = 0.7, b = 1 },
  { suffix = "hardcore", label = "Hardcore", r = 1, g = 0.82, b = 0 },
}

--- A realm's name without its ruleset, and the ruleset ({ label, r, g, b }), or the whole name and nil.
function E.RealmRuleset(realm)
  local lower = realm:lower()
  for _, rule in ipairs(RULESETS) do
    local cut = lower:find("[%s%-]" .. rule.suffix .. "$")
    if cut and cut > 1 then return realm:sub(1, cut - 1), rule end
  end
  return realm, nil
end

--- The header's right column: the realm the prices are from as the player reads it (core.lua E.RealmLabel), its
--- ruleset split off in its own colour, and the unit of every amount below: "Realm 4 PvP · per unit". The market
--- line names its auction house.
local function headerRight(realm, count)
  local unit = count and ("for " .. count) or "per unit"
  if not realm then return quiet((unit:gsub("^%l", string.upper))) end
  local name, rule = E.RealmRuleset(E.RealmLabel(realm) or realm)
  local ruleset = rule and (" " .. hex(rule.r, rule.g, rule.b) .. rule.label .. "|r") or ""
  return quiet(name) .. ruleset .. quiet(" · " .. unit)
end

--- The game's vendor price for one unit, in copper: 0 when vendors do not buy the item, nil when it is unknown (the
--- item is not loaded yet, the client has no item reader, or the reader fails or answers with a secret). Unknown is
--- never 0.
local function vendorPrice(itemId)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) ~= "function" then return nil end
  -- name, link, quality, item level, required level, type, subtype, stack, slot, icon, sell price
  local ok, _, link, _, _, _, _, _, _, _, _, sell = pcall(info, itemId)
  -- A stand-in for an item the client has not loaded has no link, and its sell price is not the item's.
  if not ok or type(E.Readable(link)) ~= "string" then return nil end
  sell = E.Readable(sell)
  if type(sell) ~= "number" or sell < 0 or sell ~= math.floor(sell) then return nil end
  return sell
end

--- The tooltip's note for an older realm-only price file, with or without an own scan beside it.
local LEGACY_TIP = "no community price: the price file is from before houses were kept apart; refresh it in the Desktop App"

--- The price lines for one item on the player's realm, as { text, r, g, b }: the community market value
--- from the companion's file (with its freshness), the player's own last scan, and the vendor price beside them.
--- The tooltip and the chat command show the same lines, so they always agree. `text` is plain, for chat; a line
--- holding one amount also has `left` (its label) and `right` (the amount in coin icons, or a word when there is
--- none) for the tooltip's two columns, and a long warning has `wrap`.
local function priceLines(realm, itemId, atMerchant)
  local out = {}
  local function add(text, color, left, right, wrap, copper)
    out[#out + 1] = { text = text, r = color[1], g = color[2], b = color[3], left = left, right = right, wrap = wrap, compact = color == WARN,
      copper = copper }
  end
  local entry = communityFor(realm)
  local row = communityRow(entry, itemId)
  if row then
    local thin = row.quantity <= E.THIN_UNITS
    local unrecorded = thin and "unrecorded (thin)" or "unrecorded"
    -- Each auction house is its own market: the value is this house's, and the line says which.
    local house = entry.house .. " house"
    add("Everloot market " .. (row.market and E.Coins(row.market) or unrecorded) .. " · per unit · " .. house, LABEL,
      "Market value · " .. house, row.market and coinIcons(row.market) or quiet(unrecorded), nil, row.market)
    out[#out].compact = row.market ~= nil
    add("  min " .. E.Coins(row.min), LABEL, "  Min buyout", coinIcons(row.min), nil, row.min)
    if row.min > 0 then
      out[#out].buyout = { label = "AH low (shared)", value = row.min, day = row.day }
    end
    add("  historical " .. E.Coins(row.historical), LABEL, "  Historical", coinIcons(row.historical), nil, row.historical)
    add(string.format("  %s listed%s · %d %s · %s", E.ListedCount(row.quantity), thin and " (thin)" or "",
      row.reporters, row.reporters == 1 and "reporter" or "reporters", E.ShortDay(row.day) or row.day), META)
    -- Two separate facts. The item's newest public day says how old its prices are; the file's build time says
    -- how long since the companion last ran. A file built today can still hold an item nobody scanned for a week.
    local today = E.DayNumber(date("!%Y-%m-%d"))
    local seen = E.DayNumber(row.day)
    if not seen or not today then
      add("  public day unknown (stale?)", WARN, nil, nil, true)
    elseif today - seen > E.STALE_DAYS then
      add(string.format("  STALE: newest public day %s is %d days old", row.day, today - seen), WARN, nil, nil, true)
    end
    local built = E.DayNumber(entry.asOf or "")
    if not built or not today then
      add("  price file age unknown (stale?)", WARN, nil, nil, true)
    elseif today - built > E.STALE_DAYS then
      add(string.format("  OLD FILE: built %s; the Everloot Desktop App refreshes it, then /reload", entry.asOf:sub(1, 10)), WARN, nil, nil, true)
    end
  end
  local own = E:OwnScan(realm, nil, true, true)
  local item = own and own.items[itemId]
  if item and item[6] then
    -- A search result seen since the scan (auction_seen.lua): this item's newest fact, with its own age.
    local age = E.AuctionSeen and E.AuctionSeen.Age(item) or "seen"
    local label = "Your search, " .. age
    if type(item[7]) == "string" then label = label .. " · by " .. item[7] end
    if item[3] == 0 then
      add(label .. ": none listed", OWN, label, quiet("none listed"))
    else
      add(label .. ": min " .. E.Coins(item[4]) .. " · per unit", OWN, label .. " · min buyout", coinIcons(item[4]), nil, item[4])
      out[#out].compact = true
      if type(item[4]) == "number" and item[4] > 0 then
        out[#out].buyout = { label = "AH low (seen)", value = item[4], day = date("!%Y-%m-%d", item[6]),
          source = type(item[7]) == "string" and ("by " .. item[7]) or nil }
      end
      add("  value " .. E.Coins(item[5]), OWN, "  Value", coinIcons(item[5]), nil, item[5])
      add(string.format("  %s listed", E.ListedCount(item[3])), META)
    end
  elseif item then
    local scanAt = own.scanAt or own.at
    local hours = math.floor((time() - scanAt) / 3600)
    local label = own.partial and "Your partial sample" or "Your scan"
    add(label .. ": min " .. E.Coins(item[4]) .. " · per unit", OWN, label .. " · min buyout", coinIcons(item[4]), nil, item[4])
    out[#out].compact = true
    if type(item[4]) == "number" and item[4] > 0 then
      out[#out].buyout = { label = own.partial and "AH low (sample)" or "AH low (scan)", value = item[4], day = date("!%Y-%m-%d", scanAt) }
    end
    local quote = out[#out].buyout
    if not own.partial then add("  value " .. E.Coins(item[5]), OWN, "  Value", coinIcons(item[5]), nil, item[5]) end
    -- Whose scan and which house: the name only when the scan pointer recorded it (never guessed), the house only
    -- with it, so a scan saved before names were kept reads as it always did.
    local source = ""
    if own.characterOnly then
      source = " · this character only"
    elseif type(own.by) == "string" then
      source = " · by " .. own.by .. (own.house and (" · " .. own.house .. " house") or "")
    end
    if not own.house then source = source .. " · house not recorded" end
    -- The compact auction house tooltip keeps only the quote, so the quote carries its source too.
    if quote and source ~= "" then quote.source = source:sub(#" · " + 1) end
    add(string.format("  %s %s · %s%s", E.ListedCount(item[3]), own.partial and "sampled" or "listed",
      hours < 1 and "under 1 h ago" or (hours .. " h ago"), source), META)
  end
  -- The game's own vendor price, for comparison beside an auction price; by itself it is no reason for these lines.
  if #out > 0 and not atMerchant then
    local sell = vendorPrice(itemId)
    if sell and sell > 0 then
      add("Vendor " .. E.Coins(sell) .. " · per unit", LABEL, "Vendor", coinIcons(sell), nil, sell)
      out[#out].vendor = sell
      -- The sell check's verdict (modules/sellcheck.lua): this house's current value after its cut is no more than this.
      if E.SellCheck and E.SellCheck.VendorBeats and E.SellCheck.VendorBeats(realm, itemId) then
        add("A vendor pays more than this house, after its cut", WARN, nil, nil, true)
      end
    elseif sell == 0 then
      add("Vendor: no sell price", LABEL, "Vendor", quiet("no sell price"))
      out[#out].vendor = 0
    end
  end
  return out, entry
end

E.PriceLines = priceLines

-- What this install's own rows say about an item, read from the saved file and never written to it: the vendors it
-- saw selling the item (`vendor` rows), the known recipes the item is a basic reagent of (`recipe_observed` rows) and
-- the map a source was met on (`npc_sighting` and `object_sighting` rows). Each kind is indexed once, then only
-- the rows stored since, as E:SourceName does; a cleared kind is read again.
local own
local function resetOwn() own = { vendors = {}, reagents = {}, maps = {}, read = {} } end
resetOwn()
E.ResetSourceIndex = resetOwn

local OWN_ROWS = {
  vendor = function(row)
    if type(row.vendorNpcId) ~= "number" or type(row.items) ~= "table" then return end
    for _, item in ipairs(row.items) do
      local itemId = type(item) == "table" and item.itemId
      if type(itemId) == "number" then
        local list = own.vendors[itemId] or {}
        own.vendors[itemId] = list
        if not list[row.vendorNpcId] then
          list[row.vendorNpcId] = true
          list[#list + 1] = row.vendorNpcId
        end
      end
    end
  end,
  recipe_observed = function(row)
    -- Known recipes only, each once: a recipe is observed again at every colour change. The reagents carry the
    -- item's name as the client showed it, so the count is kept by name.
    local key = row.learned == true and (row.recipeId or row.recipe)
    if not key or type(row.reagents) ~= "table" then return end
    for _, reagent in ipairs(row.reagents) do
      local name = type(reagent) == "table" and reagent.item
      if type(name) == "string" then
        local set = own.reagents[name] or { n = 0 }
        own.reagents[name] = set
        if not set[key] then
          set[key] = true
          set.n = set.n + 1
        end
      end
    end
  end,
  npc_sighting = function(row)
    if type(row.npcId) == "number" and type(row.mapId) == "number" and own.maps["n" .. row.npcId] == nil then
      own.maps["n" .. row.npcId] = row.mapId
    end
  end,
  object_sighting = function(row)
    if type(row.objectId) == "number" and type(row.mapId) == "number" and own.maps["o" .. row.objectId] == nil then
      own.maps["o" .. row.objectId] = row.mapId
    end
  end,
}

local function indexOwnRows()
  local records = type(EverlootDB) == "table" and EverlootDB.records
  if type(records) ~= "table" then return end
  for kind in pairs(OWN_ROWS) do
    local rows = records[kind]
    if type(rows) == "table" and #rows < (own.read[kind] or 0) then resetOwn() end -- the rows were cleared
  end
  for kind, each in pairs(OWN_ROWS) do
    local rows = records[kind]
    if type(rows) == "table" then
      for i = (own.read[kind] or 0) + 1, #rows do
        if type(rows[i]) == "table" then each(rows[i]) end
      end
      own.read[kind] = #rows
    end
  end
end

--- The zone's name for a UiMap id, as the client names it, or nil. A name is display text only: its pipes are doubled.
local function zoneName(mapId)
  local get = type(C_Map) == "table" and C_Map.GetMapInfo
  if type(get) ~= "function" then return nil end
  local ok, info = pcall(get, mapId)
  local name = ok and type(info) == "table" and E.Readable(info.name)
  if type(name) ~= "string" or name == "" then return nil end
  return (name:gsub("|", "||"))
end

function E.SourceZone(kind, id)
  indexOwnRows()
  local mapId = own.maps[(kind == "npc" and "n" or "o") .. id]
  if mapId then return zoneName(mapId) end
end

--- The item's name as the client knows it, or nil while it is not loaded.
local function itemName(itemId)
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) ~= "function" then return nil end
  local ok, name = pcall(info, itemId)
  name = ok and E.Readable(name)
  return type(name) == "string" and name ~= "" and name or nil
end

--- The source lines for one item, muted, at most one of each, as { text, r, g, b, wrap }: who sells it (this
--- install's own vendor sighting first, else the file's public vendors), how many recipes it is a reagent of (the
--- recipes this install knows first, else the file's public count) and the zone this install met a drop source in.
--- Display only, from rows already in the saved file and the slot file; nothing is recorded, and no other player's
--- name appears: the vendors are NPCs and the zones are the map names.
function E:SourceLines(itemId)
  indexOwnRows()
  local out = {}
  local function add(text, source) out[#out + 1] = { text = text, r = META[1], g = META[2], b = META[3], wrap = true, source = source } end
  local public = E.PublicSources and E:PublicSources(itemId)
  local function npcName(id)
    return (E.SourceName and E:SourceName("npc", id)) or (public and public.names[("n" .. id)]) or ("NPC " .. id)
  end
  local vendors, suffix = own.vendors[itemId], " (your sighting)"
  if not vendors or #vendors == 0 then vendors, suffix = public and public.vendors, "" end
  if vendors and #vendors > 0 then
    local more = #vendors - 1
    add("Sold by " .. npcName(vendors[1]) .. (more > 0 and string.format(" and %d more", more) or "") .. suffix, "vendor")
  end
  local name = itemName(itemId)
  local known = name and own.reagents[name]
  if known and known.n > 0 then
    add(string.format("Reagent for %d recipe%s you know", known.n, known.n == 1 and "" or "s"), "known")
  elseif public and public.reagentOf > 0 then
    add(string.format("Reagent for %d recipe%s", public.reagentOf, public.reagentOf == 1 and "" or "s"))
  end
  local zones, seen = {}, {}
  for _, s in ipairs((E.DropSources and E:DropSources(itemId)) or {}) do
    local mapId = own.maps[(s.kind == "npc" and "n" or "o") .. s.id]
    local zone = mapId and zoneName(mapId)
    if zone and not seen[zone] then
      seen[zone] = true
      zones[#zones + 1] = zone
    end
  end
  if #zones > 0 then
    local more = #zones - 1
    add("Seen in " .. zones[1] .. (more > 0 and string.format(" and %d more zone%s", more, more == 1 and "" or "s") or ""), "zone")
  end
  return out
end

--- One part of the item tooltip is on unless the player turned it off on the settings page: "tooltipMarket" (the
--- price lines), "tooltipHistory" (the player's own sales and purchases) or "tooltipSources" (drops, vendors,
--- reagents, zones). Read on every hover, so a switch applies at once.
function E.TooltipShows(field)
  return not (type(EverlootDB) == "table" and EverlootDB[field] == false)
end

local function plural(n, word) return n .. " " .. word .. (n == 1 and "" or "s") end

--- The player's own history with the item on this realm, from the gold ledger, as { text, r, g, b, left, right }
--- like the price lines: the last sale (its UTC day and price per unit), the average sale and the units sold over the
--- ledger's window, sales whose letter has not been taken yet, and the average paid where the ledger knows both the
--- item and the price of a purchase. Every amount says the window; with no history there are no lines at all.
--- One lookup in the ledger's item index per hover.
local function historyLines(realm, itemId)
  local out = {}
  local L = E.Ledger
  local name = L and L.ItemHistory and itemName(itemId)
  local h = name and L.ItemHistory(realm, name)
  if not h then return out end
  local function add(text, color, left, right)
    out[#out + 1] = { text = text, r = color[1], g = color[2], b = color[3], left = left, right = right }
  end
  local window = "last " .. L.WINDOW_DAYS .. " days"
  if h.sales > 0 then
    local on = date("!%Y-%m-%d", h.lastAt)
    add("Your last sale " .. E.Coins(h.lastUnit) .. " · per unit · " .. on, OWN, "Your last sale · " .. on, coinIcons(h.lastUnit))
    add("  average sale " .. E.Coins(h.average) .. " · " .. window, OWN, "  Average sale · " .. window, coinIcons(h.average))
    add(string.format("  %s sold in %s, %s", plural(h.units, "unit"), plural(h.sales, "sale"), window), META)
  end
  if h.pending > 0 then
    -- The sold notice names the item; its gold arrives with the mailbox letter, so these have no price yet.
    add(string.format("%s%s in the last 2 days, paid when you take the mailbox letter",
      h.sales > 0 and "  and " or "Your sales: ", plural(h.pending, h.sales > 0 and "more sale" or "sale")), META)
  end
  if h.purchases > 0 then
    add("Your average paid " .. E.Coins(h.averagePaid) .. " · " .. window, OWN, "Your average paid · " .. window, coinIcons(h.averagePaid))
    add(string.format("  %s bought in %s, %s", plural(h.bought, "unit"), plural(h.purchases, "purchase"), window), META)
  end
  return out
end

E.ItemActivityLines = historyLines

--- The lowest buyout among price lines, picked as the compact tooltip picks it (the newest of the shared minimum and
--- your own scan), and its source word from the label ("scan", "sample", "shared"), or nil.
local function lowestOf(lines)
  local low
  for _, line in ipairs(lines) do
    if line.buyout and (not low or line.buyout.day >= low.day) then low = line.buyout end
  end
  if low then return low.value, low.label:match("%((.-)%)") or "AH", low.day end
end

--- The lowest buyout the tooltip's price lines show for an item on an auction market, plus its source and UTC day.
function E.LowestNow(realm, itemId)
  return lowestOf((priceLines(realm, itemId)))
end

--- One line comparing what the player paid with the lowest buyout now: "You paid X · lowest now Y (scan)". Only for
--- an item the gold ledger has an auction purchase of (item and count named), on this realm; the paid figure is the
--- ledger's average per unit over its window. Nil without a purchase or without a current lowest price.
local function paidVsNowLine(itemId, lines)
  local L = E.Ledger
  local name = L and L.ItemHistory and itemName(itemId)
  local h = name and L.ItemHistory(E.CurrentRealm(), name)
  if not h or h.purchases == 0 or not h.averagePaid then return nil end
  local low, word = lowestOf(lines)
  if not low then return nil end
  local left = "You paid " .. E.Coins(h.averagePaid) .. " · lowest now (" .. word .. ")"
  return { text = "You paid " .. E.Coins(h.averagePaid) .. " · lowest now " .. E.Coins(low) .. " (" .. word .. ")",
    r = OWN[1], g = OWN[2], b = OWN[3], left = left, right = coinIcons(low) }
end

--- The count of the stack a tooltip is for, read two ways. While the game builds an item tooltip its data mixin keeps
--- the getter it used and its arguments (processingInfo: GetBagItem with bag and slot, GetMerchantItem with the index,
--- and so on), and the count comes from the matching game reader. Outside that window the count the setter hooks
--- below stored for this item is used, and only for the same item, so a count never leaks to another tooltip.
local COUNT_OF = {
  GetBagItem = function(bag, slot)
    if type(C_Container) == "table" and C_Container.GetContainerItemInfo then
      local info = C_Container.GetContainerItemInfo(bag, slot)
      return type(info) == "table" and info.stackCount or nil
    end
    local _, count = GetContainerItemInfo(bag, slot)
    return count
  end,
  GetInventoryItem = function(unit, slot) return GetInventoryItemCount(unit, slot) end,
  GetMerchantItem = function(index) local _, _, _, quantity = GetMerchantItemInfo(index); return quantity end,
  GetBuybackItem = function(index) local _, _, _, quantity = GetBuybackItemInfo(index); return quantity end,
  GetGuildBankItem = function(tab, slot) local _, count = GetGuildBankItemInfo(tab, slot); return count end,
  GetInboxItem = function(index, attachment) local _, _, _, count = GetInboxItem(index, attachment); return count end,
  GetTradePlayerItem = function(index) local _, _, quantity = GetTradePlayerItemInfo(index); return quantity end,
  GetTradeTargetItem = function(index) local _, _, quantity = GetTradeTargetItemInfo(index); return quantity end,
  GetLootItem = function(slot) local _, _, quantity = GetLootSlotInfo(slot); return quantity end,
}
local SETTERS = { SetBagItem = "GetBagItem", SetInventoryItem = "GetInventoryItem", SetMerchantItem = "GetMerchantItem",
  SetBuybackItem = "GetBuybackItem", SetGuildBankItem = "GetGuildBankItem", SetInboxItem = "GetInboxItem",
  SetTradePlayerItem = "GetTradePlayerItem", SetTradeTargetItem = "GetTradeTargetItem", SetLootItem = "GetLootItem" }

--- Whether the copy a tooltip is for is bound to the player, read the same two ways as the count: a bag slot from the
--- container's own flag, a worn item always (equipping binds it; bank slots are not worn and are left unknown).
--- Elsewhere the client cannot say and nil is returned, which the disenchant line treats as not bound.
local BOUND_OF = {
  GetBagItem = function(bag, slot)
    if type(C_Container) == "table" and C_Container.GetContainerItemInfo then
      local info = C_Container.GetContainerItemInfo(bag, slot)
      local bound = type(info) == "table" and E.Readable(info.isBound)
      if type(bound) == "boolean" then return bound end
    end
  end,
  GetInventoryItem = function(unit, slot)
    if unit == "player" and type(slot) == "number" and slot >= 1 and slot <= 19 then return true end
  end,
}

local function countFrom(getter, args)
  local read = COUNT_OF[getter]
  if not read or type(args) ~= "table" then return nil end
  local ok, n = pcall(read, unpack(args))
  n = ok and E.Readable(n)
  if type(n) == "number" and n >= 1 and n % 1 == 0 then return n end
end

local function boundFrom(getter, args)
  local read = BOUND_OF[getter]
  if not read or type(args) ~= "table" then return nil end
  local ok, bound = pcall(read, unpack(args))
  if ok and type(bound) == "boolean" then return bound end
end

-- The bound state behind a tooltip, read as the count is: from the game's processing info while it builds, else
-- from what the setter hook stored for this same item.
local function boundState(tooltip, itemId)
  local info = tooltip.processingInfo
  if type(info) == "table" and type(info.getterName) == "string" then
    local bound = boundFrom(info.getterName, info.getterArgs)
    if bound ~= nil then return bound end
  end
  if tooltip.everlootCountFor == itemId then return tooltip.everlootBound end
end

local function stackCount(tooltip, itemId)
  local info = tooltip.processingInfo
  if type(info) == "table" and type(info.getterName) == "string" then
    local n = countFrom(info.getterName, info.getterArgs)
    if n then return n, true end
  end
  if tooltip.everlootCountFor == itemId then return tooltip.everlootCount, false end
end

-- A millisecond clock for the build cache, the rebuild throttle and the status counters: the client's profiler clock,
-- else its frame clock; nil on a client with neither, which then builds every tooltip in full as before.
local function clock()
  if type(debugprofilestop) == "function" then
    local ok, v = pcall(debugprofilestop)
    if ok and type(v) == "number" then return v end
  end
  if type(GetTime) == "function" then
    local ok, v = pcall(GetTime)
    if ok and type(v) == "number" then return v * 1000 end
  end
end

-- What the tooltip work costs, for /everloot status: builds and rebuilds this minute and the last build's time.
local stats = { minute = nil, builds = 0, rebuilds = 0, lastMs = nil, noteAt = nil }
local NOTE_BASE = "ready (prices in item tooltips; community prices after the Everloot Desktop App writes them and /reload)"
local function bump(kind, ms)
  local now = clock()
  local minute = now and math.floor(now / 60000) or 0
  if stats.minute ~= minute then stats.minute, stats.builds, stats.rebuilds = minute, 0, 0 end
  stats[kind] = stats[kind] + 1
  if ms then stats.lastMs = ms end
  if not now or not stats.noteAt or now - stats.noteAt > 1000 then
    stats.noteAt = now
    E:SetNote("prices", string.format("%s; tooltips: %d builds, %d rebuilds this minute, last build %s", NOTE_BASE,
      stats.builds, stats.rebuilds, stats.lastMs and string.format("%.1f ms", stats.lastMs) or "untimed"))
  end
end

--- The item a tooltip shows now, by id, from its link; nil when the client cannot say.
local function itemOf(tooltip)
  if type(tooltip.GetItem) ~= "function" then return nil end
  local ok, _, link = pcall(tooltip.GetItem, tooltip)
  link = ok and E.Readable(link)
  return type(link) == "string" and tonumber(link:match("item:(%d+)")) or nil
end

-- Rebuilds the tooltip with Shift's state: by calling again the setter the hooks below recorded (SetBagItem with its
-- bag and slot, and so on), which does only the tooltip's own work; a tooltip set some other way gets the hovered
-- frame's OnEnter again, as Auctionator and TSM do. Never from inside itself. A rebuild asked for by a key edge comes
-- at most once per 0.2 s per tooltip, so a held or bounced key cannot stack builds.
local REBUILD_GAP_MS = 200
local rerunning = false
local function rerun(tooltip, throttled)
  if rerunning then return false end
  local now = clock()
  if throttled and now and tooltip.everlootRerunAt and now - tooltip.everlootRerunAt < REBUILD_GAP_MS then return false end
  local setter = tooltip.everlootSetter
  local call
  if type(setter) == "table" and type(tooltip[setter[1]]) == "function" then
    call = function() tooltip[setter[1]](tooltip, unpack(setter[2])) end
  else
    local owner = type(tooltip.GetOwner) == "function" and tooltip:GetOwner()
    local enter = type(owner) == "table" and type(owner.GetScript) == "function" and owner:GetScript("OnEnter")
    if type(enter) ~= "function" then return false end
    call = function() enter(owner) end
  end
  rerunning = true
  if now then tooltip.everlootRerunAt = now end
  bump("rebuilds")
  pcall(call)
  rerunning = false
  return true
end

--- Stores the stack count behind each tooltip setter that has one. The hook runs after the tooltip was built, so when
--- Shift is down and the block was drawn with another count (none on a first hover, or the last stack's for the same
--- item), the tooltip is rebuilt once, before the frame is painted. A hidden tooltip forgets its count.
local function hookCounts(tooltip)
  if type(hooksecurefunc) ~= "function" or type(tooltip) ~= "table" or tooltip.everlootCounted then return end
  tooltip.everlootCounted = true
  for setter, getter in pairs(SETTERS) do
    if type(tooltip[setter]) == "function" then
      hooksecurefunc(tooltip, setter, function(self, ...)
        local args = { ... }
        local count, bound = countFrom(getter, args), boundFrom(getter, args)
        -- The item from the tooltip's link, else the one the block was drawn for inside this same setter call (a
        -- client whose tooltip names no link).
        local drawn = self.everlootDrawn
        local id = itemOf(self) or (type(drawn) == "table" and drawn.id) or nil
        self.everlootCount, self.everlootCountFor, self.everlootBound = count, id or false, bound
        self.everlootSetter = { setter, args }
        -- The block was drawn before this count was known (a first hover, or the last stack's count): with Shift
        -- down it is rebuilt once with the right count; otherwise the drawn record just learns it, so a later Shift
        -- press knows there is a stack to show.
        if count and id and drawn and drawn.id == id and not drawn.fromInfo and drawn.count ~= count then
          if IsShiftKeyDown and IsShiftKeyDown() then rerun(self) else drawn.count = count end
        end
        -- A bound copy drawn as if it could be sold at the house (a client whose tooltip carries no processing
        -- info): rebuilt once, throttled, so its disenchant line compares against the vendor.
        if bound == true and id and drawn and drawn.id == id and drawn.bound ~= true then rerun(self, true) end
      end)
    end
  end
  if type(tooltip.HookScript) == "function" then
    tooltip:HookScript("OnHide", function(self)
      self.everlootCount, self.everlootCountFor, self.everlootDrawn, self.everlootSetter, self.everlootBound = nil, nil, nil, nil, nil
    end)
  end
end

--- The vendor copper the price lines carry on their Vendor row, so every line of one tooltip says the same value.
local function vendorOf(lines)
  for _, line in ipairs(lines) do if line.vendor ~= nil then return line.vendor end end
end

-- Replaces the first `old` in `s` with `new`, plainly (no patterns).
local function replacePlain(s, old, new)
  local i, j = s:find(old, 1, true)
  if not i then return s end
  return s:sub(1, i - 1) .. new .. s:sub(j + 1)
end

--- The lines with every per-unit amount read for a stack of `count`: the coins column and the plain text say the
--- stack's total and "· per unit" reads "· for N". A line without a unit amount is kept as it is, and the lowest
--- buyout a line carries stays per unit for the parts that compare prices. The lines given are not changed.
local function scaled(lines, count)
  local out = {}
  for i, line in ipairs(lines) do
    if type(line.copper) == "number" then
      local copy = {}
      for k, v in pairs(line) do copy[k] = v end
      local total = line.copper * count
      copy.right = coinIcons(total)
      copy.text = replacePlain(replacePlain(line.text, E.Coins(line.copper), E.Coins(total)), " · per unit", " · for " .. count)
      copy.total = total
      out[i] = copy
    else
      out[i] = line
    end
  end
  return out
end

--- The tooltip: price lines, then the player's own history, then drop lines, then the source lines. Once the Desktop
--- App's file is in the game and its prices have been checked, what is missing is said in one muted line; without the
--- file a tooltip carries no Everloot line it has no value for. Each of the three parts can be switched off on the
--- settings page (E.TooltipShows).
-- The crest's diamond, cut from media/crest.tga (128px), drawn inline before the name.
local TOOLTIP_HEADER = "|TInterface\\AddOns\\Everloot\\media\\crest:14:14:0:0:128:128:36:92:36:92|t Everloot"

local function merchantPrices(realm, itemId)
  local function row(label, amount, missing)
    return { left = label, right = amount and coinIcons(amount) or quiet(missing),
      text = label .. ": " .. (amount and E.Coins(amount) or missing), r = LABEL[1], g = LABEL[2], b = LABEL[3], copper = amount }
  end
  local sell = vendorPrice(itemId)
  local vendor = row("Vendor pays", sell and sell > 0 and sell or nil, sell == 0 and "no sell price" or "unavailable")
  local house = E:MarketHouse()
  local cut = house and E.SellCheck and E.SellCheck.Cut(house)
  local value, current
  if cut and E.Disenchant and E.Disenchant.Price then value, current = E.Disenchant.Price(realm, itemId) end
  local net = current and value and value > 0 and math.floor(value * (1 - cut)) or nil
  local label = cut and string.format("AH est. after %d%% cut", math.floor(cut * 100 + 0.5)) or "AH estimate"
  local checking = house and E.Disenchant and E.Disenchant.Checking and E.Disenchant.Checking(realm)
  return vendor, row(label, net, checking and "still being checked" or house and "no recent quote" or "auction house unknown")
end

-- The game's bag buttons set their tooltip again every frame while the mouse rests on them, so the block was built
-- 60 times a second. One built block is kept for a moment and reused while nothing it reads has changed: the item,
-- the count, Shift, the mode, the merchant, the switches, the price file's state, the own scan and the seen rows.
local BUILD_KEEP_MS = 1500
local buildLines
local SWITCHES = { "tooltipMarket", "tooltipHistory", "tooltipSources", "tooltipPaidNow", "tooltipVendor", "tooltipDisenchant", "tooltipLikelySales" }
local function buildKey(realm, itemId, mode, atMerchant, shift, count, alt, bound)
  local bits = {}
  for i, name in ipairs(SWITCHES) do bits[i] = E.TooltipShows(name) and "1" or "0" end
  local own = E.ownScanCache and E.ownScanCache.labelled
  local seen = E.AuctionSeen and E.AuctionSeen.revision
  local entry = communityFor(realm)
  return table.concat({ tostring(realm), tostring(E:MarketHouse()), tostring(itemId), mode, atMerchant and "m" or "-",
    shift and "s" or "-", alt and "a" or "-", bound and "b" or "-", tostring(count or 0), tostring(entry.status), tostring(entry.full), tostring(own and own.scanId),
    tostring(seen), table.concat(bits) }, "|")
end

-- One-time writ pilot. Blizzard made writs one-time on 2026-12-08; the client's quest-start data ties the Golden Scale
-- Gauntlets writ (item 264078) to quest 94278. Only that item asks, and the answer is read on every hover, outside the
-- cached price block, so it follows the quest without a price reset. Nothing is saved. "No completion recorded" is
-- all a missing flag can say: how completions from before the change were migrated is not verified, so it never
-- claims the character may take the writ.
local WRIT_QUESTS = { [264078] = 94278 }

local function questCall(method, questId)
  local api = C_QuestLog and C_QuestLog[method]
  if type(api) ~= "function" then return nil end
  local ok, value = pcall(api, questId)
  if ok then return E.Readable(value) end
end

--- The one status line under an item tooltip for a one-time writ, or nil for any other item.
local function writLine(itemId)
  local questId = WRIT_QUESTS[itemId]
  if not questId then return nil end
  local done = questCall("IsQuestFlaggedCompleted", questId)
  local state
  if done == true then
    state = "Completed on this character"
  elseif questCall("IsOnQuest", questId) == true then
    state = "Quest in your log"
  elseif done == false then
    state = "No completion recorded"
  else
    state = "Completion unknown"
  end
  return { text = state .. " · one-time writ", r = META[1], g = META[2], b = META[3], wrap = true }
end

local function addLines(tooltip, itemId)
  local shift = IsShiftKeyDown and IsShiftKeyDown() or false
  -- Alt held over an item: the full detail, whatever the Detail setting says and even at the auction house, where
  -- the block is otherwise kept short. Off stays off.
  local alt = IsAltKeyDown and IsAltKeyDown() or false
  local compactAH = E.auctionHouseOpen and E.AuctionMarket and not shift and not alt
  local mode = type(EverlootDB) == "table" and EverlootDB.tooltip or "full"
  if mode == "off" then return end
  if compactAH then mode = "compact" end
  -- Whether Alt would show more than this block: said in the header, and what an Alt edge checks before a rebuild.
  local expandable = mode == "compact"
  if alt and expandable then mode, expandable = "full", false end
  local realm = E.CurrentAuctionMarket()
  local count, fromInfo = stackCount(tooltip, itemId)
  local bound = boundState(tooltip, itemId)
  tooltip.everlootDrawn = { id = itemId, count = count or 0, fromInfo = fromInfo == true, shift = shift, alt = alt, expandable = expandable, bound = bound }
  -- Drawn while the shared prices are still being checked: built again when that ends, if the same item still shows.
  if communityFor(realm).status == "verifying" then
    E.AfterPriceCheck(tooltip, function()
      local drawn = tooltip.everlootDrawn
      if drawn and drawn.id == itemId and type(tooltip.IsShown) == "function" and tooltip:IsShown() then rerun(tooltip) end
    end)
  end
  local stacked = count and count > 1
  local now = clock()
  local key = now and buildKey(realm, itemId, mode, (MerchantFrame and MerchantFrame.IsShown and MerchantFrame:IsShown()) and true or false, shift, count, alt, bound)
  local lines, amounts
  -- Reused only on a later tick than its last use: the same instant means the same frame's work, or a clock that
  -- does not move, and then the block is built in full.
  if key and built.key == key and built.usedAt and now > built.usedAt and now - built.at < BUILD_KEEP_MS then
    lines, amounts = built.lines, built.amounts
    built.usedAt = now
  else
    lines, amounts = buildLines(tooltip, itemId, realm, mode, compactAH, shift, count, stacked, bound)
    if key then built.key, built.at, built.usedAt, built.lines, built.amounts = key, now, now, lines, amounts end
  end
  -- Drawn after the cached block, never stored in it: the block is shared and reused for a moment.
  local writ = writLine(itemId)
  if #lines == 0 and not writ then return end
  -- The game's two-column line puts each amount in a column beside its label; a tooltip without it gets every
  -- line's plain text instead, so nothing is lost.
  local columns = type(tooltip.AddDoubleLine) == "function"
  -- One header, only when there is something to show: the crest inline and "Everloot" in fel green, with the realm
  -- the prices are from and the unit of every amount below said once beside it.
  if columns and amounts then
    local unit = headerRight(realm, stacked and shift and count or nil) .. (stacked and not shift and quiet(" · Shift for the stack") or "")
      .. (expandable and quiet(" · Alt for full") or "")
    tooltip:AddDoubleLine(TOOLTIP_HEADER, unit, HEAD[1], HEAD[2], HEAD[3], META[1], META[2], META[3])
  else
    tooltip:AddLine(TOOLTIP_HEADER, HEAD[1], HEAD[2], HEAD[3])
  end
  for _, line in ipairs(lines) do
    if columns and line.left and line.right then
      tooltip:AddDoubleLine(line.left, line.right, line.r, line.g, line.b, VALUE[1], VALUE[2], VALUE[3])
    else
      tooltip:AddLine(line.text, line.r, line.g, line.b, line.wrap)
    end
  end
  if writ then tooltip:AddLine(writ.text, writ.r, writ.g, writ.b, writ.wrap) end
end

-- Builds the block's lines once: the price lines are read one time and shared by every part that needs them.
buildLines = function(tooltip, itemId, realm, mode, compactAH, shift, count, stacked, bound)
  -- Without the file the tooltip stays quiet, so the first item tooltip says once per install, in chat, where
  -- community prices come from. A line in every tooltip would repeat it forever to players who never install the app.
  local market, history, sources = E.TooltipShows("tooltipMarket"), E.TooltipShows("tooltipHistory"), E.TooltipShows("tooltipSources")
  local atMerchant = market and MerchantFrame and MerchantFrame.IsShown and MerchantFrame:IsShown()
  if market and type(EverlootPricesDB) ~= "table" and not EverlootDB.priceFileHint then
    EverlootDB.priceFileHint = true
    print("Everloot: community prices in item tooltips come from the Everloot Desktop App (everloot.app/addon), which writes them into the game; until then tooltips show only your own auction scans. /everloot price [item] says what Everloot has for an item.")
  end
  local paidNow = E.TooltipShows("tooltipPaidNow")
  local lines, entry
  if market then lines, entry = E.PriceLines(realm, itemId, atMerchant) else lines, entry = {}, communityFor(realm) end
  local quoted = market and lines
  -- The price lines a part reads when the tooltip hides them: built once here, never a second time below.
  local full = quoted
  local function fullLines()
    if not full then full = E.PriceLines(realm, itemId) end
    return full
  end
  if mode == "compact" then
    local compact, low = {}, nil
    for _, line in ipairs(lines) do
      if line.buyout then
        if not low or line.buyout.day >= low.buyout.day then low = line end
      elseif line.compact then
        compact[#compact + 1] = line
      end
    end
    if low then
      local quote = low.buyout
      -- Whose scan or search the quote is from, when it was recorded: without it the line reads as it always did.
      local label = quote.label .. (quote.source and (" · " .. quote.source) or "")
      table.insert(compact, 1, { text = label .. ": " .. E.Coins(quote.value), left = label, right = low.right,
        r = low.r, g = low.g, b = low.b })
    end
    lines = compact
    if compactAH and sources then
      local counts = E.AuctionMarket.SourceCounts(itemId)
      if counts.npc + counts.vendor + counts.object > 0 then
        local summary = string.format("Reported · |cff9cda75%d mobs|r · |cffffcd78%d vendors|r · |cff8dc8ff%d objects|r",
          counts.npc, counts.vendor, counts.object)
        lines[#lines + 1] = { text = summary, r = META[1], g = META[2], b = META[3] }
      end
    end
    history, sources, paidNow = false, false, false
  end
  local priced = #lines
  if atMerchant then
    local vendor, ah = merchantPrices(realm, itemId)
    table.insert(lines, 1, ah)
    table.insert(lines, 1, vendor)
  end
  -- What a vendor pays, in every item tooltip (its own switch), unless the price lines or the merchant rows carry it;
  -- the auction house's compact tooltip stays as short as it is.
  -- The unit vendor price every part of this block shows: the Vendor row's when the price lines carry one, else the
  -- game's, read once.
  local sell = vendorOf(lines)
  if sell == nil then sell = vendorPrice(itemId) end
  if not atMerchant and not compactAH and E.TooltipShows("tooltipVendor") then
    local carried = false
    for _, line in ipairs(lines) do if line.left == "Vendor" then carried = true end end
    if not carried and sell and sell > 0 then
      lines[#lines + 1] = { text = "Vendor pays " .. E.Coins(sell) .. " · per unit", left = "Vendor pays", right = coinIcons(sell),
        r = LABEL[1], g = LABEL[2], b = LABEL[3], vendor = sell, copper = sell }
    elseif not carried and stacked and shift then
      -- The stack's vendor total cannot be said: the row says why instead of staying out.
      local why = sell == 0 and "none" or "unknown"
      lines[#lines + 1] = { text = "Vendor pays: " .. why, left = "Vendor pays", right = quiet(why), r = LABEL[1], g = LABEL[2], b = LABEL[3] }
    end
  end
  -- Shift over a stack: every per-unit amount reads for the whole stack, the Auctionator habit; the header says "for N".
  if stacked and shift then lines = scaled(lines, count) end
  if history then
    for _, line in ipairs(historyLines(E.CurrentRealm(), itemId)) do lines[#lines + 1] = line end
  end
  -- At the auction house with Shift held: what likely sold near this price this week, from the player's own scans.
  if market and E.SalesHistory and E.auctionHouseOpen and IsShiftKeyDown and IsShiftKeyDown() and E.TooltipShows("tooltipLikelySales") then
    local okSales, sold = pcall(E.SalesHistory.TooltipLine, realm, E:MarketHouse(), itemId)
    if okSales and sold then lines[#lines + 1] = sold end
  end
  if paidNow then
    lines[#lines + 1] = paidVsNowLine(itemId, fullLines())
  end
  if E.Disenchant and E.TooltipShows("tooltipDisenchant") then
    for _, line in ipairs(E.Disenchant.Lines(realm, itemId, mode == "compact", bound)) do lines[#lines + 1] = line end
  end
  -- The unit and the realm belong to the price amounts; a drop rate is neither per unit nor per realm.
  local amounts = false
  for _, line in ipairs(lines) do amounts = amounts or line.right ~= nil end
  local dropLines, dropNote
  if sources then dropLines, dropNote = E:DropLines(itemId) end
  local missing = {}
  if type(EverlootPricesDB) == "table" and entry.status ~= "verifying" then
    if market and priced == 0 then
      if entry.status == "bad" and not entry.silent then
        missing[#missing + 1] = "community prices failed their checksum"
      elseif entry.full then
        missing[#missing + 1] = "not in the local price file, which keeps 2,000 items"
      elseif entry.noHouse then
        missing[#missing + 1] = "this character's auction house is unknown, so no community price"
      elseif entry.legacy then
        missing[#missing + 1] = LEGACY_TIP
      else
        missing[#missing + 1] = realm and ("no price on " .. realm .. " yet") or "auction market unknown"
      end
    elseif market and entry.legacy then
      -- Your own scan answers, but the community price is gone because the file is older: say why on its own.
      missing[#missing + 1] = LEGACY_TIP
    end
    missing[#missing + 1] = dropNote
  end
  for _, line in ipairs(dropLines or {}) do lines[#lines + 1] = line end
  if #missing > 0 then
    -- Under the Everloot header the note needs no "Everloot:" of its own: "No price on Forever yet · no drop source ...".
    local note = table.concat(missing, " · "):gsub("^%l", string.upper)
    lines[#lines + 1] = { text = note, r = META[1], g = META[2], b = META[3], wrap = true }
  end
  -- Sold by, reagent for, seen in: this install's own rows need no file, so they show with or without one.
  if sources then
    for _, line in ipairs(E:SourceLines(itemId)) do lines[#lines + 1] = line end
  end
  return lines, amounts
end

--- The item id in what the player typed after /everloot price: a shift-clicked link, a bare id, or the
--- name of an item this client has seen (the game only knows names it has loaded).
function E.ItemIdFrom(text)
  text = tostring(text or ""):gsub("^%s+", ""):gsub("%s+$", "")
  local id = text:match("|Hitem:(%d+)") or text:match("^item:(%d+)") or text:match("^(%d+)$")
  if id then return tonumber(id) end
  if text == "" then return nil end
  -- Forever (build 70959) has no global GetItemInfo: its Blizzard_Deprecated files no longer define it, so only
  -- C_Item.GetItemInfo names an item, and only one the client has loaded. A name it does not know is looked for
  -- among the names the player's scans of this realm gave with their rows.
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  if type(info) == "function" then
    local ok, _, link = pcall(info, text)
    link = ok and E.Readable(link)
    local id = type(link) == "string" and tonumber(link:match("item:(%d+)"))
    if id then return id end
  end
  return (E.ScanItemsNamed(E.CurrentAuctionMarket(), text))
end

--- The items this realm's scans named whose name holds `text`, case-insensitively: the id of the one named exactly
--- so, else nil and every match as { id, name }, sorted by name. Empty with no scan names or nothing typed.
function E.ScanItemsNamed(realm, text)
  local names = type(EverlootDB) == "table" and type(EverlootDB.scanNames) == "table" and EverlootDB.scanNames[realm]
  local scan = E:OwnScan(realm, nil, true, true)
  if scan and scan.names then names = scan.names end
  text = tostring(text or ""):gsub("^%s+", ""):gsub("%s+$", ""):lower()
  if type(names) ~= "table" or text == "" then return nil, {} end
  local matches = {}
  for id, name in pairs(names) do
    local lower = name:lower()
    if lower == text then return id, { { id, name } } end
    if lower:find(text, 1, true) then matches[#matches + 1] = { id, name } end
  end
  table.sort(matches, function(a, b) return a[2] < b[2] end)
  return nil, matches
end

--- Why a price command found nothing, said exactly: no file, a file without this realm, a file that failed its
--- checksum, a full file (the item may be public but cut), or a small file that simply has no price for it.
local function missingNote(realm, entry)
  if not realm then return "The game did not identify this auction market. Scan at an auction house for local prices." end
  if entry.status == "verifying" then return "The price file is still being checked; try again in a moment." end
  if entry.status == "bad" and not entry.silent then
    return "The community prices for " .. realm .. " failed their checksum and were not used: refresh them with the Everloot Desktop App, then /reload."
  end
  if entry.status == "bad" then
    if type(EverlootPricesDB) ~= "table" then
      return "No Everloot price file in the game yet: the Everloot Desktop App writes it, then /reload."
    end
    if entry.noHouse then
      return "Everloot cannot tell this character's auction house, so it shows no community price: each house is its own market."
    end
    if entry.legacy then
      return "The Everloot price file is from before auction houses were kept apart: its prices may mix both factions, so they are not shown. Refresh it with the Everloot Desktop App, then /reload."
    end
    local where = entry.house and ("the " .. entry.house .. " auction house on " .. realm) or realm
    return "The Everloot price file has no data for " .. where .. " yet: scan its auction house or follow it in the Desktop App, then /reload."
  end
  if entry.full then
    return "Not in this realm's price file, which keeps only the 2,000 items with the most units listed. A public price may still be on the website."
  end
  return "No price for this item on this realm yet: no public day (3 reporters) and no scan of your own."
end

E.PriceMissingNote = missingNote

--- Percent-encodes every byte outside [A-Za-z0-9-_.~] so a realm with an apostrophe or non-ASCII letters is a valid URL
--- value. The ranges are spelled out: %w follows the C locale and can count a Latin-1 lead byte as a letter.
local function encode(s)
  return (s:gsub("[^A-Za-z0-9%-_%.~]",function(c) return string.format("%%%02X", c:byte()) end))
end

--- /everloot price <item>: the same lines as the tooltip, in chat, anywhere in the world. Read from the
--- files already in the game (the companion's prices and the player's own scans); nothing is fetched.
--- The full history, every realm and the chart are on the site.
function E.PriceCommand(text, tries)
  local id = E.ItemIdFrom(text)
  if not id then
    print("Everloot: shift-click an item into the command (/everloot price [item]), or give its item id.")
    return
  end
  local realm = E.CurrentAuctionMarket()
  local lines, entry = priceLines(realm, id)
  -- A large price file is checked a slice per frame the first time it is read; wait for it.
  if entry.status == "verifying" and (tries or 0) < 100 and C_Timer and C_Timer.After then
    return C_Timer.After(0, function() E.PriceCommand(text, (tries or 0) + 1) end)
  end
  local info = (type(C_Item) == "table" and C_Item.GetItemInfo) or GetItemInfo
  local named, _, link = pcall(info or error, id)
  local name = named and E.Readable(link) or ("item " .. id)
  print("Everloot price: " .. name .. (realm and (" on " .. realm) or "") .. (entry.house and (", " .. entry.house .. " auction house") or ""))
  -- A failed checksum, or an older realm-only file, is said even when the player's own scan answers: the community
  -- prices were there to be shown.
  if #lines == 0 or (entry.status == "bad" and not entry.silent) or entry.legacy then print("  " .. missingNote(realm, entry)) end
  for _, line in ipairs(lines) do print(hex(line.r, line.g, line.b) .. line.text .. "|r") end
  for _, line in ipairs(historyLines(E.CurrentRealm(), id)) do print(hex(line.r, line.g, line.b) .. line.text .. "|r") end
  local dropLines, dropNote = E:DropLines(id)
  for _, line in ipairs(dropLines or {}) do print(hex(line.r, line.g, line.b) .. line.text .. "|r") end
  if dropNote and type(EverlootPricesDB) == "table" then print("  " .. dropNote:gsub("^%l", string.upper)) end
  for _, line in ipairs(E:SourceLines(id)) do print(hex(line.r, line.g, line.b) .. line.text .. "|r") end
  local url = realm and ("tools/auctions?realm=" .. encode(realm) .. "&item=" .. id) or ("tools/auctions/item/" .. id)
  print("  Full history and other realms: everloot.app/" .. url)
end

--- The post-call runs for every item tooltip, and comparing an item opens ShoppingTooltip1 and 2 (ItemRefShoppingTooltip1
--- and 2 from a chat link) beside the main one, each with its own item. The block belongs on the main tooltip only;
--- on the comparison tooltips it repeated up to three times on one hover.
local function isComparison(tooltip)
  local name = type(tooltip.GetName) == "function" and tooltip:GetName()
  return type(name) == "string" and name:find("ShoppingTooltip%d+$") ~= nil
end

E:RegisterModule("prices", function()
  if not (TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall and Enum and Enum.TooltipDataType) then
    error("tooltip API unavailable", 0)
  end
  if not E.pricesHooked then
    TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, function(tooltip, data)
      if tooltip and tooltip.AddLine and type(data) == "table" and type(data.id) == "number" and not isComparison(tooltip) then
        local started = clock()
        pcall(addLines, tooltip, data.id)
        local ended = clock()
        bump("builds", started and ended and (ended - started) or nil)
      end
    end)
    E.pricesHooked = true
  end
  hookCounts(GameTooltip)
  if not E.TooltipKeysFrame then
    -- Shift or Alt pressed or released over an item tooltip: rebuild it so the stack totals, or the full detail, come
    -- and go live.
    local keys = CreateFrame("Frame")
    E.TooltipKeysFrame = keys
    pcall(keys.RegisterEvent, keys, "MODIFIER_STATE_CHANGED")
    keys:SetScript("OnEvent", function(_, event, key, state)
      if event ~= "MODIFIER_STATE_CHANGED" then return end
      local isShift, isAlt = key == "LSHIFT" or key == "RSHIFT", key == "LALT" or key == "RALT"
      if not isShift and not isAlt then return end
      local tip = GameTooltip
      local drawn = type(tip) == "table" and tip.everlootDrawn
      if not drawn or not (tip.IsShown and tip:IsShown()) then return end
      local waitAndRerun
      if isAlt then
        -- Alt only matters when the block drawn is shorter than the full detail, or was expanded by Alt.
        local altDown
        if state == nil then altDown = IsAltKeyDown and IsAltKeyDown() or false else altDown = (state == 1 or state == true) end
        if drawn.alt == altDown then return end
        if altDown and not drawn.expandable then return end
        waitAndRerun = true
      end
      if waitAndRerun then
        if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
          if tip.everlootRebuildWaiting then return end
          tip.everlootRebuildWaiting = true
          C_Timer.After(0, function()
            tip.everlootRebuildWaiting = nil
            if tip.IsShown and tip:IsShown() then rerun(tip, true) end
          end)
        else
          rerun(tip, true)
        end
        return
      end
      -- Nothing to redraw: the block already shows this Shift state (the event's own state, which the key reader
      -- may not show yet), or there is no stack and no auction house tooltip whose shape Shift changes. The count
      -- is the block's, else the one the setter hooks stored for the block's item.
      local down
      if state == nil then down = IsShiftKeyDown and IsShiftKeyDown() or false else down = (state == 1 or state == true) end
      if drawn.shift == down then return end
      local count = drawn.count
      if count < 2 and tip.everlootCountFor == drawn.id and type(tip.everlootCount) == "number" then count = tip.everlootCount end
      if count < 2 and not E.auctionHouseOpen then return end
      -- The key's state reaches the key reader by the next frame; the rebuild waits for it where the client can wait.
      if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
        if tip.everlootRebuildWaiting then return end
        tip.everlootRebuildWaiting = true
        C_Timer.After(0, function()
          tip.everlootRebuildWaiting = nil
          if tip.IsShown and tip:IsShown() then rerun(tip, true) end
        end)
      else
        rerun(tip, true)
      end
    end)
  end
  return NOTE_BASE
end)
