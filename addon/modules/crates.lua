-- What the material bundles of the Waylaid Crates in the bags cost here. Any one bundle fills a crate.
-- The bundles are read live from the crate itself: its use spell and that spell's own text, one "- 20 Material" line per
-- bundle. No crate or bundle list is kept in the addon. It adds no price rule of its own:
--   auction     Disenchant.Price: this house only, with the addon's age and thin market rule
--   merchants   Context:Quote with no auction house, a unit price this character saw
--   bags        Inventory.CurrentBags, read now
-- Everything is worked out when asked and nothing is saved, uploaded, used, turned in, bought, sold or moved.
local E = Everloot
local K = {}
E.Crates = K

local CRATE = "^Waylaid Crate" -- how the English client names every crate
local LANGUAGES = { enUS = true, enGB = true }
-- Two different items are both named "Dark Iron Ore", so that name never says which one a crate wants. This holds even
-- when this character has seen only one of them.
local SAME_NAME = { [11099] = true, [11370] = true }

local function whole(n) return type(n) == "number" and n >= 1 and n <= 2147483647 and n == math.floor(n) end

-- A client call that may be missing, fail or give a hidden value.
local function read(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a = pcall(fn, ...)
  if not ok then return nil end
  return E.Readable(a)
end

-- One value of a client call, and true when there is one that cannot be read: the call failed or the value is hidden.
local function value(index, fn, ...)
  local got = { pcall(fn, ...) }
  if not got[1] then return nil, true end
  if issecretvalue and issecretvalue(got[index + 1]) then return nil, true end
  return got[index + 1]
end

-- Each missing text or item is asked for once, so an answer that brings nothing cannot start a loop of requests. A request
-- that could not be made has failed: no answer to it will come.
local asked, answers = {}, {}
local function ask(fn, kind, id)
  local key = kind .. id
  if asked[key] then return end
  asked[key] = true
  if not pcall(fn, id) then answers[key] = "failed" end
end

--- Lets the next read ask the client again for what is still missing.
function K.Retry() asked, answers = {}, {} end

--- The client's answer to a load, kind "item" or "spell": kept when it was asked for here, so what is still missing after
--- it is "failed" or "empty" and no longer "loading". An event that does not say whether a load worked changes nothing
--- here. True when it failed.
function K.Loaded(kind, id, loaded)
  if type(loaded) ~= "boolean" or not whole(id) or not asked[kind .. id] then return false end
  answers[kind .. id] = loaded and "empty" or "failed"
  return not loaded
end

local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end

-- The text without colours, pictures and link wrapping, with one kind of line break and space.
local function plain(text)
  return (text:gsub("\r\n?", "\n"):gsub("|n", "\n"):gsub("\194\160", " ")
    :gsub("|cn[%w_]+:", ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
    :gsub("|T.-|t", ""):gsub("|A.-|a", ""):gsub("|H.-|h%[?(.-)%]?|h", "%1"))
end

-- 20, 1,200 or 1.200. Anything else, such as 1.5 or 12,00, is not a count.
local function count(digits)
  if digits:find("[,.]") then
    local mark = digits:match("[,.]")
    local first, rest = digits:match("^(%d%d?%d?)([,.].+)$")
    if not first then return nil end
    if rest:gsub("%" .. mark .. "%d%d%d", "") ~= "" then return nil end
    digits = first .. rest:gsub("%D", "")
  end
  local n = tonumber(digits)
  return whole(n) and n or nil
end

--- The bundles in a crate's text, in its order: { { text, count, name } }, where a line that cannot be read has only its
--- text. Every line after the heading (which ends with a colon) or after the first bundle belongs to the list, whatever it
--- looks like; before that, a line that has a digit or does not start like a sentence does too. Also the lines before the
--- list, so the page can show them.
function K.Parse(text)
  local bundles, notes, list = {}, {}, false
  for line in (plain(text) .. "\n"):gmatch("(.-)\n") do
    line = trim(line)
    if line ~= "" and (list or line:find("%d") or not line:find("^[A-Za-z\"'(]")) then
      list = true
      local digits, name = line:match("^%-%s*(%d[%d,.]*)%s+(.+)$")
      local n = digits and count(digits)
      -- A digit or a leftover code in front means the count or the name was not what it seems.
      if n and not name:find("^[%d%p]") and not name:find("|", 1, true) then
        bundles[#bundles + 1] = { text = line, count = n, name = name }
      else
        bundles[#bundles + 1] = { text = line }
      end
    elseif line ~= "" then
      notes[#notes + 1] = line
      list = line:find(":$") ~= nil
    end
  end
  return bundles, notes
end

-- One look at the names and prices.
local function look()
  local C = E.Crafting
  local house, realm = E:MarketHouse(), E.CurrentAuctionMarket()
  return {
    house = house, realm = realm,
    names = C.Context(realm, house, { source = "everloot" }),
    -- With no realm and house there is no auction price, so its quotes are the merchant prices alone.
    merchants = C.Context(nil, nil, { source = "everloot" }),
    prices = {},
  }
end

-- Which items carry each wanted name, among every item this install can name: the client's own lookup, the recipes read,
-- the scans and the bags. Whole names only.
local function match(view, wanted, held)
  local found = {}
  for name in pairs(wanted) do found[name] = {} end
  local function try(id, name)
    if found[name] and type(id) == "number" then found[name][id] = true end
  end
  local function check(id)
    if id then try(id, view.names:Name(id)) end
  end
  for name in pairs(wanted) do
    local id, several = view.names:Id(name)
    if several then found[name].several = true end
    check(id)
    check(E.ItemIdFrom(name))
  end
  for _, names in pairs(EverlootDB and type(EverlootDB.scanNames) == "table" and EverlootDB.scanNames or {}) do
    if type(names) == "table" then for id, name in pairs(names) do try(id, name) end end
  end
  -- An item's name is the same in every house, so a scan with no recorded house counts here too. It gives no price.
  for _, labelled in ipairs({ false, true }) do
    local scan = E:OwnScan(view.realm, nil, true, labelled)
    for id, name in pairs(scan and type(scan.names) == "table" and scan.names or {}) do try(id, name) end
  end
  for id in pairs(held or {}) do check(id) end
  return found
end

-- The one item with this name, or nil and why there is not exactly one.
local function only(ids)
  local item
  for id in pairs(ids) do
    if id == "several" or SAME_NAME[id] or item then return nil, "More than one item has this name" end
    item = id
  end
  if not item then return nil, "Everloot has not seen an item with this name yet" end
  return item
end

-- A reason that goes away by itself. While one bundle has it, no bundle is called the cheapest.
local CHECKING = "Price data is still being checked"

-- Context:Quote does not say when a merchant price was seen, so the day comes from the saved entry it was read from.
local function merchantLabel(id)
  return "a merchant price you saw " .. date("!%Y-%m-%d", EverlootDB.vendorUnitPrices[E.CharacterKey()][id].at)
end

-- What one unit costs here: { unit, label } or { why }.
local function cost(view, id)
  local p = view.prices[id]
  if p then return p end
  p = {}
  view.prices[id] = p
  if not view.house then p.why = "This auction house is not known"
  else
    local unit, fresh, label = E.Disenchant.Price(view.realm, id)
    if not whole(unit) then
      if E:PriceFile(view.realm, view.house).status == "verifying" then
        p.why = CHECKING -- it may turn out cheaper than the merchant
        return p
      end
      p.why = "No price at this house"
    elseif not fresh then p.why = "Price is old or uncertain: " .. tostring(label)
    else p.unit, p.label = unit, label end
  end
  local q = view.merchants:Quote(id)
  if q and q.vendor and whole(q.unit) and (not p.unit or q.unit < p.unit) then
    p.unit, p.label, p.why = q.unit, merchantLabel(id), nil
  end
  return p
end

-- The crate's own text, or nil and its state: "loading" while the client has not sent it, "failed" when the client could
-- not load it or gave something that cannot be read, "empty" when the load worked and there is still no text, "none" when
-- the item has no spell.
local function crateText(id)
  local item, spell = type(C_Item) == "table" and C_Item or {}, type(C_Spell) == "table" and C_Spell or {}
  if type(item.GetItemSpell) ~= "function" or type(spell.GetSpellDescription) ~= "function" then return nil, "missing" end
  local spellId, unreadable = value(2, item.GetItemSpell, id)
  if unreadable then return nil, "failed" end
  if not whole(spellId) then
    if read(item.IsItemDataCachedByID, id) == true then return nil, "none" end
    ask(item.RequestLoadItemDataByID, "item", id)
    return nil, answers["item" .. id] or "loading"
  end
  local text
  text, unreadable = value(1, spell.GetSpellDescription, spellId)
  if unreadable then return nil, "failed" end
  if type(text) ~= "string" or trim(text) == "" then
    ask(spell.RequestLoadSpellData, "spell", spellId)
    return nil, answers["spell" .. spellId] or "loading"
  end
  return text
end

-- Marks the lowest full cost and the lowest cost to finish. A crate with a line that could not be read, or with a price
-- that is still being checked, gets no mark.
local function mark(crate)
  local priced, finished = 0, 0
  for _, b in ipairs(crate.bundles) do
    if not b.count then crate.unread = true end
    if b.why == CHECKING then crate.checking = true end
    if b.full then priced = priced + 1 end
    if b.finish then finished = finished + 1 end
  end
  if crate.unread or crate.checking then return end
  for _, b in ipairs(crate.bundles) do
    if b.full and (not crate.cheapest or b.full < crate.cheapest.full) then crate.cheapest = b end
    if b.finish and (not crate.finish or b.finish < crate.finish.finish) then crate.finish = b end
  end
  -- On a tie the bundle that is cheapest in full is also the one to finish.
  if crate.finish and crate.cheapest and crate.cheapest.finish == crate.finish.finish then crate.finish = crate.cheapest end
  crate.somePriced = priced < #crate.bundles
  crate.someFinish = finished < #crate.bundles
end

--- The crates in the bags, by name: { crates, house, pending, unnamed, open, waiting }, where pending says that an item is
--- still loading, unnamed that one has no name after its load, and open that an item or text the client sends later could change
--- the answer; or nil and the reason. Each crate has id, name, held, state ("list", "loading", "failed", "empty", "none"
--- or "missing"), unread, checking, notes and bundles; each bundle has text and, once read, count,
--- name, id, have, missing, unit, label, full (all of it), finish (what is missing) and why a price is blank.
function K.Read()
  if not LANGUAGES[read(GetLocale) or ""] then
    return nil, "Everloot can read crate texts in the English client only. Nothing is shown, so nothing is guessed."
  end
  local held = E.Inventory and E.Inventory.CurrentBags and E.Inventory.CurrentBags()
  if type(held) ~= "table" then return nil, "Your bags could not be read. Try Refresh." end
  local view = look()
  local out = { crates = {}, house = view.house }
  local wanted = {}
  for id, copies in pairs(held) do
    local name = view.names:Name(id)
    if not name then
      out.open = true
      ask(type(C_Item) == "table" and C_Item.RequestLoadItemDataByID, "item", id)
      if answers["item" .. id] then out.unnamed = true else out.pending = true end
    elseif name:find(CRATE) then
      local crate = { id = id, name = name, held = copies, bundles = {}, notes = {} }
      out.crates[#out.crates + 1] = crate
      local text, state = crateText(id)
      if text then
        crate.bundles, crate.notes = K.Parse(text)
        state = #crate.bundles > 0 and "list" or "none"
      elseif state ~= "missing" then
        out.open = true
      end
      crate.state = state
      for _, b in ipairs(crate.bundles) do if b.name then wanted[b.name] = true end end
    end
  end
  table.sort(out.crates, function(a, b)
    if a.name ~= b.name then return a.name < b.name end
    return a.id < b.id
  end)
  local found = next(wanted) and match(view, wanted, held) or {}
  for _, crate in ipairs(out.crates) do
    for _, b in ipairs(crate.bundles) do
      if b.count then
        b.id, b.why = only(found[b.name])
        if not b.id then out.open = true end
        if b.id then
          b.have = held[b.id] or 0
          b.missing = math.max(0, b.count - b.have)
          local p = cost(view, b.id)
          b.unit, b.label, b.why = p.unit, p.label, p.why
          if p.unit then b.full = p.unit * b.count end
          -- A bundle already in the bags needs nothing more, whatever the material costs.
          if b.missing == 0 then b.finish = 0 elseif p.unit then b.finish = p.unit * b.missing end
        end
      end
    end
    mark(crate)
  end
  out.waiting = view.house and E:PriceFile(view.realm, view.house).status == "verifying" or false
  return out
end

--- Changes whenever a scan, a search result or the house could change the answer, and when a price gets too old. The scan
--- and the searches are checked against the age rule each time; the minute covers what else has an age, the merchant prices
--- and the public days.
function K.Stamp()
  local house, realm = E:MarketHouse(), E.CurrentAuctionMarket()
  local scan = house and E:OwnScan(realm, house) or nil
  local at, now = scan and (scan.scanAt or scan.at), time()
  local oldest, searches = now - E.STALE_DAYS * 24 * 60 * 60, 0
  for _, row in pairs(E.AuctionSeen and E.AuctionSeen.Store(realm, house) or {}) do
    if row[6] >= oldest then searches = searches + 1 end
  end
  return table.concat({ tostring(realm), tostring(house), tostring(scan and scan.scanId), tostring(at), tostring(at and at >= oldest),
    tostring(E.AuctionSeen and E.AuctionSeen.revision), searches, math.floor(now / 60) }, "|")
end
