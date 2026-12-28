-- Two more lists on the Deals page, from the player's own latest scan of this house: Disenchant (the average value of
-- the materials after the house's cut is above the buyout) and Vendor (a merchant pays more than the buyout).
-- A full scan holds thousands of items, so the work runs a few items per frame, only while the page is open, and asks
-- the client to load item details in small batches. An item the client has not loaded is counted as not checked, never
-- guessed. Reads the scan, the price file and the client's item data. Records, sends and buys nothing.
local E = Everloot
local L = {}
E.DealLists = L

L.VENDOR_FLOOR = 100      -- copper: the smallest vendor gain listed, 1 silver
L.SHOWN = 30              -- rows on the page
L.STEP = 100              -- items read per frame
L.LOAD_STEP = 50          -- item details asked for per second
L.LOAD_LIMIT = 500        -- item details asked for before the player has to press "Check more items"
local IDLE = 3            -- seconds without the page asking before the work pauses
local KINDS = { disenchant = "Disenchant", vendor = "Vendor" }

local job
local round = 0           -- counts the rebuilds after a price went out of date, so the page is told

local function whole(n) return type(n) == "number" and n >= 0 and n == math.floor(n) and n <= 9007199254740991 end

-- The item classes that can be disenchanted at all, from the disenchant groups themselves.
local gearClasses
local function canBeGear(id, item)
  if not gearClasses then
    gearClasses = {}
    for _, band in ipairs(E.DISENCHANT_BANDS) do gearClasses[band[2]] = true end
  end
  local class = item and item.class
  if class == nil then
    local instant = C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant
    if type(instant) == "function" then
      local ok, _, _, _, _, _, classID = pcall(instant, id)
      class = ok and E.Readable(classID) or nil
    end
  end
  return class == nil or gearClasses[class] == true
end

--- What one disenchant of this group is worth on average after the cut, and how many were observed. Nil with a reason
--- when nothing was observed, or when any material has no price, an old one, or a thin one.
local function bandValue(j, band)
  local known = j.bands[band]
  if known then return known.net, known.reason, known.count end
  local D = E.Disenchant
  known = {}
  j.bands[band] = known
  local rows = D.Yields(band)
  if not rows or #rows == 0 then
    known.reason = "yields"
    return nil, known.reason
  end
  local scan = E:OwnScan(j.realm, j.house)
  for _, row in ipairs(rows) do
    known.count = math.min(known.count or row.n, row.n)
    -- D.Price answers from the player's own scan first and judges only its age, so its size is checked here.
    local own = scan and scan.house == j.house and scan.items[row.id]
    if own and whole(own[5]) then
      if not (whole(own[3]) and own[3] > E.THIN_UNITS) then known.reason = "price" end
      -- When D.Price stops calling this price current. A price-file one ends with the UTC day, which the hour in the
      -- list's key covers.
      local ends = (own[6] or scan.scanAt or scan.at) + E.STALE_DAYS * 86400
      if ends >= time() and ends < (j.expires or math.huge) then j.expires = ends end
    end
  end
  local value = D.Compare(j.realm, nil, rows, nil, true)
  if value.missing or not value.fresh or not value.net then known.reason = "price" end
  if not known.reason then known.net = value.net end
  return known.net, known.reason, known.count
end

local function add(j, kind, row)
  local rows = j.rows[kind]
  rows[#rows + 1] = row
end

--- Reads one item for the lists still open in `entry`; true when nothing is left open.
local function check(j, entry)
  local scanned = j.items[entry.id]
  local min, listed = E.Readable(scanned[4]), E.Readable(scanned[3])
  if not whole(min) or min == 0 or not whole(listed) or listed == 0 then return true end
  local id, item = entry.id, E.Disenchant.Item(entry.id)
  if entry.vendor and item and whole(item.sell) then
    entry.vendor = false
    if item.sell - min >= L.VENDOR_FLOOR then
      add(j, "vendor", { id = id, min = min, value = item.sell, gain = item.sell - min })
    end
  end
  if entry.disenchant then
    if E.NO_DISENCHANT[id] or not canBeGear(id, item) then
      entry.disenchant = false
    elseif item and whole(item.class) and whole(item.quality) and whole(item.level) then
      entry.disenchant = false
      local band = E.Disenchant.Band(id, item)
      if band then
        local net, reason, count = bandValue(j, band)
        if reason then
          j.left[reason] = j.left[reason] + 1
        elseif net - min >= E.AuctionMarket.DEALS_FLOOR then
          add(j, "disenchant", { id = id, min = min, value = net, gain = net - min, count = count })
        end
      end
    end
  end
  return not entry.vendor and not entry.disenchant
end

local function settle(j)
  for _, rows in pairs(j.rows) do
    table.sort(rows, function(a, b)
      if a.gain ~= b.gain then return a.gain > b.gain end
      return a.id < b.id
    end)
  end
  j.unchecked = { disenchant = 0, vendor = 0 }
  for _, entry in ipairs(j.queue) do
    if entry.disenchant then j.unchecked.disenchant = j.unchecked.disenchant + 1 end
    if entry.vendor then j.unchecked.vendor = j.unchecked.vendor + 1 end
  end
  j.revision = j.revision + 1
end

--- One slice of the work: the seconds to wait before the next one, or nil when it is done.
local work = {}
function work.wait(j)
  local _, yields = E.Disenchant.Yields(0)
  if yields.status == "verifying" or E:PriceFile(j.realm, j.house).status == "verifying" then return 0.2 end
  j.yields, j.phase = yields.status, "read"
  return 0
end

function work.read(j)
  for _ = 1, L.STEP do
    local id = j.ids[j.next]
    if not id then
      -- Possible gear first: it can fill both lists.
      j.queue, j.next = j.gear, 1
      for _, entry in ipairs(j.other) do j.queue[#j.queue + 1] = entry end
      j.phase = #j.queue > 0 and "load" or "ready"
      settle(j)
      return j.phase == "load" and 0 or nil
    end
    j.next = j.next + 1
    local entry = { id = id, disenchant = true, vendor = true }
    if not check(j, entry) then
      local list = entry.disenchant and j.gear or j.other
      list[#list + 1] = entry
    end
  end
  return 0
end

function work.load(j)
  local ask = C_Item and C_Item.RequestLoadItemDataByID
  local last = math.min(#j.queue, L.LOAD_LIMIT, j.asked + L.LOAD_STEP)
  if type(ask) == "function" then
    for i = j.asked + 1, last do pcall(ask, j.queue[i].id) end
  end
  j.asked = last
  if last < math.min(#j.queue, L.LOAD_LIMIT) then return 1 end
  j.phase, j.next, j.kept = "recheck", 1, {}
  return 2
end

function work.recheck(j)
  for _ = 1, L.STEP do
    if j.next > j.asked then
      -- The ones not asked for yet lead the next round; the ones the client did not answer go last.
      local queue = {}
      for i = j.asked + 1, #j.queue do queue[#queue + 1] = j.queue[i] end
      for _, entry in ipairs(j.kept) do queue[#queue + 1] = entry end
      j.queue, j.asked, j.phase = queue, 0, "ready"
      settle(j)
      return nil
    end
    local entry = j.queue[j.next]
    j.next = j.next + 1
    if not check(j, entry) then j.kept[#j.kept + 1] = entry end
  end
  return 0
end

local function step(j)
  if j ~= job then return end
  if time() - j.touched > IDLE then j.paused = true; return end
  local delay = work[j.phase](j)
  if not delay then return end
  if C_Timer and C_Timer.After then
    C_Timer.After(delay, function() step(j) end)
  else
    j.paused = true
  end
end

--- Where the two lists stand for this house, starting or resuming the work: { status, stamp, scan, rows, unchecked,
--- left, yields }. `status`: "off", "scan" (no scan yet), "house" (the scan has no recorded house), "reading",
--- "loading" or "ready". `stamp` changes when the page has something new to show.
function L.State()
  if EverlootDB.deals == false then job = nil; return { status = "off", stamp = "off" } end
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local own = realm and house and E:OwnScan(realm, house, true)
  if not own then
    -- A scan with no recorded house is never compared; it only changes what the page tells the player to do.
    local status = realm and house and E:OwnScan(realm, house, true, true) and "house" or "scan"
    job = nil
    return { status = status, stamp = status }
  end
  local _, yields = E.Disenchant.Yields(0)
  if job and job.expires and time() > job.expires then round, job.expires = round + 1, nil end
  local key = table.concat({ realm, house, tostring(own.scanId), tostring(own.scanAt or own.at), tostring(own.partial),
    tostring(E.AuctionSeen and E.AuctionSeen.revision), tostring(E:PriceFile(realm, house).asOf),
    tostring(yields.asOf), math.floor(time() / 3600), round }, "|")
  if not job or job.key ~= key then
    local ids = {}
    for id in pairs(own.items) do ids[#ids + 1] = id end
    table.sort(ids)
    job = { key = key, realm = realm, house = house, scan = own, items = own.items, ids = ids, next = 1, phase = "wait",
      paused = true, revision = 0, asked = 0, bands = {}, rows = { disenchant = {}, vendor = {} }, gear = {},
      other = {}, queue = {}, left = { yields = 0, price = 0 }, unchecked = { disenchant = 0, vendor = 0 } }
  end
  job.touched = time()
  if job.paused then job.paused = nil; step(job) end
  local phase = job.phase
  return { status = (phase == "wait" or phase == "read") and "reading" or phase == "ready" and "ready" or "loading",
    stamp = key .. "|" .. job.revision, scan = own, rows = job.rows, unchecked = job.unchecked, left = job.left,
    yields = job.yields }
end

--- Asks the client for the next items it had not loaded. Only from the page's own button.
function L.CheckMore()
  local state = L.State()
  if state.status ~= "ready" or #job.queue == 0 then return end
  job.phase, job.asked, job.revision = "load", 0, job.revision + 1
  step(job)
end

local function items(n) return E.ListedCount(n) .. (n == 1 and " item" or " items") end
local function percent(cut) return math.floor(cut * 100 + 0.5) end

local function scanLabel(own)
  local at = own.scanAt or own.at
  local when = E.ShortDay(date("%Y-%m-%d", at)) .. ", " .. date("%H:%M", at)
  if own.seenOnly then return "your searches only, not a full scan, " .. when end
  local label = (own.partial and "partial sample, not a full scan, " or "your scan, ") .. when
  local since = own.seen and own.seen.since or 0
  return since > 0 and label .. ", " .. items(since) .. " searched since" or label
end

--- One of the two lists as the page's own lines: { item, guide, lines }. `act` supplies the controls: `action(label,
--- callback)` for a pressable line, `buy(row)` for "Open in Buy", `redraw()` after "Check more items".
function L.Page(kind, act)
  local state, lines = L.State(), {}
  local function say(text) lines[#lines + 1] = { text = text } end
  local page = { item = "Deals · " .. KINDS[kind], lines = lines, stamp = state.stamp }
  if state.status == "off" then say("Deals is off."); return page end
  if state.status == "scan" then
    say("Scan this auction house first. This list compares the buyouts in your latest scan.")
    return page
  elseif state.status == "house" then
    say("Your latest scan did not record its auction house, so this list cannot use it. Scan this auction house again.")
    return page
  end
  local vendor = kind == "vendor"
  local cut = E.SellCheck and E.SellCheck.Cut(E:MarketHouse()) or 0.05
  page.item = page.item .. " · " .. E:MarketHouse()
  page.guide = vendor
    and string.format("Vendor price minus the buyout, for one unit · %s or more gained · no auction cut · %s",
      E.Coins(L.VENDOR_FLOOR), scanLabel(state.scan))
    or string.format("Average material value after the %d%% cut, minus the buyout · %s or more gained · %s",
      percent(cut), E.Coins(E.AuctionMarket.DEALS_FLOOR), scanLabel(state.scan))
  if not vendor then
    say("The value is an average: one disenchant can give less. Everloot does not check your enchanting skill.")
  end
  if state.status == "reading" then
    say("Reading your scan. The list appears by itself.")
    return page
  end
  local rows, unchecked = state.rows[kind], state.unchecked[kind]
  if #rows == 0 then
    if not vendor and state.yields ~= "ready" then
      say("The price file on this computer has no observed disenchants, so nothing can be compared.")
    else
      say(string.format(vendor and "Nothing checked in this scan sells to a vendor for at least %s more than its buyout."
        or "Nothing checked in this scan is worth at least %s more as materials.",
        E.Coins(vendor and L.VENDOR_FLOOR or E.AuctionMarket.DEALS_FLOOR)))
    end
  end
  for i = 1, math.min(#rows, L.SHOWN) do
    local row = rows[i]
    local name = E.Shopping.Shown(E.AuctionMarket.Name(row.id))
    if vendor then
      say(string.format("%s · %s each · a vendor pays %s · gain %s", name, E.Coins(row.min), E.Coins(row.value),
        E.Coins(row.gain)))
    else
      say(string.format("%s · %s each · materials average %s after the cut · average gain %s · %s observed %s", name,
        E.Coins(row.min), E.Coins(row.value), E.Coins(row.gain), E.ListedCount(row.count),
        row.count == 1 and "disenchant" or "disenchants"))
    end
    lines[#lines + 1] = act.action("Open " .. name .. " in Buy", function() act.buy(row) end)
  end
  if #rows > L.SHOWN then
    say(string.format("Showing the first %d of %s.", L.SHOWN, items(#rows)))
  end
  if unchecked > 0 then
    if state.status == "loading" then
      say(items(unchecked) .. " not checked yet: the game is loading their details. The list updates by itself.")
    else
      say(items(unchecked) .. " not checked: the game has not loaded their details.")
      lines[#lines + 1] = act.action("Check more items", function() L.CheckMore(); act.redraw() end)
    end
  end
  if not vendor and state.yields == "ready" then
    if state.left.price > 0 then
      say(items(state.left.price) .. " left out: a material has no price here, an old one, or too few listed.")
    end
    if state.left.yields > 0 then
      say(items(state.left.yields) .. " left out: no disenchants observed for that kind of item yet.")
    end
  end
  say("Buyouts are asking prices from your scan; they may be gone. Nothing is bought for you.")
  return page
end
