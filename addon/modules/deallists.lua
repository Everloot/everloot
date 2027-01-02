-- One more list on the Deals page, from the player's own latest scan of this house: Vendor, items a merchant pays more
-- for than the buyout. Weapons and armor are left out and counted, because the scan keeps one price per item id and not
-- per version (item level, suffix), and a merchant's price depends on the version.
-- A full scan holds thousands of items, so the work runs a few items per frame, only while the page is open, and asks
-- the client to load item details in small batches. An item whose class or vendor price the client has not given is
-- counted as not checked, never guessed. Reads the scan and the client's item data. Records, sends and buys nothing.
local E = Everloot
local L = {}
E.DealLists = L

L.VENDOR_FLOOR = 100      -- copper: the smallest vendor gain listed, 1 silver
L.SHOWN = 30              -- rows on the page
L.STEP = 100              -- items read per frame
L.LOAD_STEP = 50          -- item details asked for per second
L.LOAD_LIMIT = 500        -- item details asked for before the player has to press "Check more items"
local IDLE = 3            -- seconds without the page asking before the work pauses

local job

local function whole(n) return type(n) == "number" and n >= 0 and n == math.floor(n) and n <= 9007199254740991 end

--- Reads one item; true when nothing is left open. A listed weapon or armor is counted once and never priced or loaded.
local function check(j, id)
  local scanned = j.items[id]
  local min, listed = E.Readable(scanned[4]), E.Readable(scanned[3])
  if not whole(min) or min == 0 or not whole(listed) or listed == 0 then return true end
  local item = E.Disenchant.Item(id)
  local gear, class = E.Disenchant.CanBeGear(id, item)
  if class == nil then return false end
  if gear then
    j.gear = j.gear + 1
    return true
  end
  if not item or not whole(item.sell) then return false end
  if item.sell - min >= L.VENDOR_FLOOR then
    j.rows[#j.rows + 1] = { id = id, min = min, value = item.sell, gain = item.sell - min }
  end
  return true
end

local function settle(j)
  table.sort(j.rows, function(a, b)
    if a.gain ~= b.gain then return a.gain > b.gain end
    return a.id < b.id
  end)
  j.unchecked = #j.queue
  j.revision = j.revision + 1
end

--- One slice of the work: the seconds to wait before the next one, or nil when it is done.
local work = {}
function work.read(j)
  for _ = 1, L.STEP do
    local id = j.ids[j.next]
    if not id then
      j.next = 1
      j.phase = #j.queue > 0 and "load" or "ready"
      settle(j)
      return j.phase == "load" and 0 or nil
    end
    j.next = j.next + 1
    if not check(j, id) then j.queue[#j.queue + 1] = id end
  end
  return 0
end

function work.load(j)
  local ask = C_Item and C_Item.RequestLoadItemDataByID
  local last = math.min(#j.queue, L.LOAD_LIMIT, j.asked + L.LOAD_STEP)
  if type(ask) == "function" then
    for i = j.asked + 1, last do pcall(ask, j.queue[i]) end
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
      for _, id in ipairs(j.kept) do queue[#queue + 1] = id end
      j.queue, j.asked, j.phase = queue, 0, "ready"
      settle(j)
      return nil
    end
    local id = j.queue[j.next]
    j.next = j.next + 1
    if not check(j, id) then j.kept[#j.kept + 1] = id end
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

--- Where the list stands for this house, starting or resuming the work: { status, stamp, scan, rows, unchecked, gear }.
--- `status`: "off", "checking" (which market's scans count is not known yet), "scan" (no scan yet), "house" (the scan has no recorded house), "reading", "loading" or "ready".
--- `unchecked` counts the items the client has not described yet, `gear` the weapons and armor left out. `stamp` changes
--- when the page has something new to show.
function L.State()
  if EverlootDB.deals == false then job = nil; return { status = "off", stamp = "off" } end
  local realm, house = E.CurrentAuctionMarket(), E:MarketHouse()
  local own = realm and house and E:OwnScan(realm, house, true)
  if not own then
    -- A scan with no recorded house is never compared; it only changes what the page tells the player to do.
    local status = E.MarketChecking() and "checking" or realm and house and E:OwnScan(realm, house, true, true) and "house"
      or "scan"
    job = nil
    return { status = status, stamp = status }
  end
  local key = table.concat({ realm, house, tostring(own.scanId), tostring(own.scanAt or own.at), tostring(own.partial),
    tostring(E.AuctionSeen and E.AuctionSeen.revision) }, "|")
  if not job or job.key ~= key then
    local ids = {}
    for id in pairs(own.items) do ids[#ids + 1] = id end
    table.sort(ids)
    job = { key = key, scan = own, items = own.items, ids = ids, next = 1, phase = "read", paused = true, revision = 0,
      asked = 0, rows = {}, queue = {}, gear = 0, unchecked = 0 }
  end
  job.touched = time()
  if job.paused then job.paused = nil; step(job) end
  local phase = job.phase
  return { status = phase == "read" and "reading" or phase == "ready" and "ready" or "loading",
    stamp = key .. "|" .. job.revision, scan = own, rows = job.rows, unchecked = job.unchecked, gear = job.gear }
end

--- Asks the client for the next items it had not loaded. Only from the page's own button.
function L.CheckMore()
  local state = L.State()
  if state.status ~= "ready" or #job.queue == 0 then return end
  job.phase, job.asked, job.revision = "load", 0, job.revision + 1
  step(job)
end

local function items(n) return E.ListedCount(n) .. (n == 1 and " item" or " items") end

local function scanLabel(own)
  local at = own.scanAt or own.at
  local when = E.ShortDay(date("%Y-%m-%d", at)) .. ", " .. date("%H:%M", at)
  if own.seenOnly then return "your searches only, not a full scan, " .. when end
  local label = (own.partial and "partial sample, not a full scan, " or "your scan, ") .. when
  local since = own.seen and own.seen.since or 0
  return since > 0 and label .. ", " .. items(since) .. " searched since" or label
end

--- The list as the page's own lines: { item, guide, lines }. `act` supplies the controls: `action(label,
--- callback)` for a pressable line, `buy(row)` for "Open in Buy", `redraw()` after "Check more items".
function L.Page(act)
  local state, lines = L.State(), {}
  local function say(text) lines[#lines + 1] = { text = text } end
  local page = { item = "Deals · Vendor", lines = lines, stamp = state.stamp }
  if state.status == "off" then say("Deals is off."); return page end
  if state.status == "checking" then
    say("Prices are being checked. The list fills in when that is done.")
    return page
  elseif state.status == "scan" then
    say("Scan this auction house first. This list compares the buyouts in your latest scan.")
    return page
  elseif state.status == "house" then
    say("Your latest scan did not record its auction house, so this list cannot use it. Scan this auction house again.")
    return page
  end
  page.item = page.item .. " · " .. E:MarketHouse()
  page.guide = string.format("Vendor price minus the buyout, for one unit · %s or more gained · no auction cut · %s",
    E.Coins(L.VENDOR_FLOOR), scanLabel(state.scan))
  if state.status == "reading" then
    say("Reading your scan. The list appears by itself.")
    return page
  end
  local rows, unchecked = state.rows, state.unchecked
  if #rows == 0 then
    say(string.format("Nothing checked in this scan sells to a vendor for at least %s more than its buyout.",
      E.Coins(L.VENDOR_FLOOR)))
  end
  for i = 1, math.min(#rows, L.SHOWN) do
    local row = rows[i]
    local name = E.Shopping.Shown(E.AuctionMarket.Name(row.id))
    say(string.format("%s · %s each · a vendor pays %s · gain %s", name, E.Coins(row.min), E.Coins(row.value),
      E.Coins(row.gain)))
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
  if state.gear > 0 then
    say(items(state.gear) .. " left out: weapons and armor can be listed in several versions, and your scan does not say "
      .. "which one a price belongs to.")
  end
  say("Buyouts are asking prices from your scan; they may be gone. Nothing is bought for you.")
  return page
end
