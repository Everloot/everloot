"""Waylaid Crates (crates.lua, crates_window.lua): made-up crate texts read into bundles, matched to items, priced and
shown. Every crate, material and price here is invented for the test; only the two items named "Dark Iron Ore" are real.
"""
import json
import re
import struct

from lupa.lua51 import LuaRuntime
from window_world import fresh, root

MODULES = ("modules/auction_seen.lua", "modules/inventory.lua", "modules/disenchant_data.lua", "modules/disenchant.lua")

# --- What the two modules may do -------------------------------------------------------------------------------------
code = {name: "\n".join(re.sub(r"--.*", "", line) for line in (root / "modules" / name).read_text(encoding="utf-8").splitlines())
        for name in ("crates.lua", "crates_window.lua")}
toc = (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()
order = [toc.index("modules\\" + name) for name in ("inventory.lua", "disenchant.lua", "crafting.lua", "crates.lua", "crates_window.lua")]
assert order == sorted(order), "the page loads after the rules it reads"
for name, source in code.items():
    assert not re.search(r"C_(AuctionHouse|TradeSkillUI|Container|Mail|QuestLog|GossipInfo|MerchantFrame)\b|UseContainerItem|UseItem|CastSpell|"
                         r"PostAuction|PlaceAuctionBid|PickupContainerItem|BuyMerchantItem|AcceptQuest|CompleteQuest|GetQuestReward|"
                         r"SendMail|RunMacro|hooksecurefunc", source), \
        f"{name} makes no item-use, quest, buying, selling, posting or moving call"
    assert "EverlootDB." not in source.replace("EverlootDB.scanNames", "").replace("EverlootDB.vendorUnitPrices[E.CharacterKey()]", ""), f"{name} keeps nothing in the saved file"
    assert "E:Store" not in source, name
# Every name from outside the module, and every capitalized field or method it names: a game call these lists do not have
# fails here, whatever it does and however it is written.
OUTSIDE = {
    "crates.lua": {"Everloot", "EverlootDB", "C_Item", "C_Spell", "GetLocale", "issecretvalue", "date", "ipairs", "math", "next",
                   "pairs", "pcall", "table", "time", "tonumber", "tostring", "type"},
    "crates_window.lua": {"Everloot", "CreateFrame", "UIParent", "UISpecialFrames", "ipairs", "math", "pcall", "table", "tostring"},
}
FIELDS = {
    "crates.lua": {
        # the game's
        "GetItemSpell", "IsItemDataCachedByID", "RequestLoadItemDataByID", "GetSpellDescription", "RequestLoadSpellData",
        # the addon's own
        "AuctionSeen", "CharacterKey", "Context", "Crafting", "Crates", "CurrentAuctionMarket", "CurrentBags", "Disenchant",
        "EachLocalScanName", "Id", "Inventory", "ItemIdFrom", "Loaded", "MarketHouse", "Name", "OwnScan", "Parse", "Price",
        "PriceFile", "Quote", "Read", "Readable", "Retry", "STALE_DAYS", "Stamp", "Store"},
    "crates_window.lua": {
        # the game's: the window's own frames, and the events it hears
        "CreateFontString", "Hide", "IsShown", "RegisterEvent", "SetClampedToScreen", "SetEnabled", "SetFrameStrata", "SetHeight",
        "SetHighlightTexture", "SetJustifyH", "SetJustifyV", "SetPoint", "SetScript", "SetShown", "SetSize", "SetText",
        "SetTextColor", "SetWidth", "SetWordWrap", "Show", "GET_ITEM_INFO_RECEIVED", "ITEM_DATA_LOAD_RESULT",
        "SPELL_DATA_LOAD_RESULT", "SPELL_TEXT_UPDATE",
        # the addon's own
        "Coins", "Crates", "CratesView", "Loaded", "Open", "Read", "Retry", "Stamp"},
}


def names(source):
    """The globals and the capitalized fields that Lua itself finds in the source, read from its compiled form. So a local
    is never taken for a global, and C_Item.X, C_Item["X"], C_Item:X() and local api = C_Item; api.X are all the field X."""
    chunk = LuaRuntime(encoding=None).execute(b"return string.dump(assert(loadstring(...)))", source.encode("utf-8"))
    assert chunk[:12] == b"\x1bLuaQ\0\1\4\x08\4\x08\0", "compiled Lua 5.1, 64-bit, little-endian"
    at, outside, fields = 12, set(), set()

    def take(form):
        nonlocal at
        at += struct.calcsize("<" + form)
        return struct.unpack_from("<" + form, chunk, at - struct.calcsize("<" + form))[0]

    def text():
        nonlocal at
        size = take("Q")
        at += size
        return chunk[at - size:at - 1].decode("latin-1") if size else ""

    def function():
        nonlocal at
        text()
        take("12s")  # its lines and sizes
        steps = [take("I") for _ in range(take("i"))]
        read = {0: lambda: None, 1: lambda: take("B"), 3: lambda: take("d"), 4: text}
        constants = [read[take("B")]() for _ in range(take("i"))]
        assert len(constants) <= 256, "past this a field name is no longer part of its step"
        for step in steps:
            code = step & 63
            if code in (5, 7):  # GETGLOBAL, SETGLOBAL
                outside.add(constants[step >> 14])
            key = step >> 23 if code == 9 else step >> 14 & 511 if code in (6, 11) else 0  # SETTABLE; GETTABLE, SELF
            if key >= 256:
                fields.add(constants[key - 256])
        for _ in range(take("i")):
            function()
        for _ in range(take("i")):
            take("i")  # line numbers
        for _ in range(take("i")):
            text()
            take("8s")  # locals
        for _ in range(take("i")):
            text()  # outer locals

    function()
    assert at == len(chunk), "read to the end"
    return outside, {field for field in fields if isinstance(field, str) and field[:1].isupper()}


def listed(name, source):
    # A name put together at run time cannot be read here, so the two game tables take no brackets at all.
    return names(source) == (OUTSIDE[name], FIELDS[name]) and not re.search(r"\b(?:item|spell|C_Item|C_Spell)\s*\[", source)


for name, source in code.items():
    assert listed(name, source), (name, [sorted(found ^ known) for found, known in zip(names(source), (OUTSIDE[name], FIELDS[name]))])
    # Harmless calls that are not on the lists, each in a function that never runs.
    for call in ("GetTime()", "wipe({})", "_G.print()", "local print = print; print()", "C_Item.GetItemCount(1)", 'C_Item["GetItemCount"](1)',
                 "C_Item['GetItemCount'](1)", "C_Item [ [[GetItemCount]] ](1)", 'C_Item["GetItem" .. "Count"](1)',
                 "local api = C_Item; api.GetItemCount(1)", 'local api = C_Item; api["GetItemCount"](1)', "UIParent:GetName()"):
        assert not listed(name, source + "\nlocal function unused() " + call + " end"), f"{name}: {call} went unnoticed"
    assert listed(name, source + "\nlocal function unused() local wipe = tostring; wipe('GetTime()') end"), "a local or a text is no game call"
assert set(re.findall(r"\b\d{4,}\b", code["crates.lua"])) == {"2147483647", "11099", "11370"}, "no crate, bundle or price list in the code"
# One generated file may hold the crate list, labelled and stamped with its build (docs/DATA_POLICY.md); no other file may.
table = json.loads((root.parent / "web" / "src" / "data" / "game-data" / "client-crates.json").read_text(encoding="utf-8"))
crate_ids = re.compile(r"\b(?:" + "|".join([*table["crates"], *table["skipped"]]) + r")\b")
holders = [path.relative_to(root).as_posix() for path in sorted(root.rglob("*"))
           if path.suffix in {".lua", ".toc", ".json"} and "tests" not in path.parts
           and ("client-crates" in (text := path.read_text(encoding="utf-8")) or crate_ids.search(text))]
assert holders == ["modules/crate_data.lua"], f"the crate list is in crate_data.lua and nowhere else: {holders}"
crate_data = (root / "modules" / "crate_data.lua").read_text(encoding="utf-8")
assert 'label = "Found in game files, unconfirmed"' in crate_data and f'build = "{table["build"]["version"]}"' in crate_data

API = """
UnitGUID = function() return 'Player-1-0000EV1D' end
bags, bagsBroken = {}, false      -- { id, count }
C_Container = {
  GetContainerNumSlots = function(id) if bagsBroken then error('no bags') end; return id == 0 and 30 or 0 end,
  GetContainerItemInfo = function(id, slot)
    local b = bags[slot]
    return b and { itemID = b[1], stackCount = b[2], isBound = false } or nil
  end,
}
locale = 'enUS'
GetLocale = function() return locale end
names, spells, texts, cached, asked = {}, {}, {}, {}, {}
local function info(key)
  for id, name in pairs(names) do if id == key or name == key then return name, 'item:' .. id, 1, 1, 1, '', '', 1, '', 1, 0, 7 end end
end
C_Item = {
  GetItemInfo = info, GetItemNameByID = function(id) return names[id] end,
  GetItemSpell = function(id) if spells[id] then return 'Stock Crate', spells[id] end end,
  IsItemDataCachedByID = function(id) return cached[id] == true end,
  RequestLoadItemDataByID = function(id) asked[#asked + 1] = 'item ' .. id end,
}
C_Spell = {
  GetSpellDescription = function(id) return texts[id] end,
  RequestLoadSpellData = function(id) asked[#asked + 1] = 'spell ' .. id end,
}
"""


def world():
    lua = fresh(api=API, extra=MODULES)
    for name in ("crates.lua", "crates_window.lua"):
        lua.execute((root / "modules" / name).read_text(encoding="utf-8"))
    lua.execute(r"""
E, K = Everloot, Everloot.Crates
-- The test stands in for the price rule itself: { unit, fresh, label } for each house.
realPrice, prices, house = E.Disenchant.Price, { Alliance = {}, Horde = {} }, 'Alliance'
E.MarketHouse = function() return house end
E.CurrentAuctionMarket = function() return 'Forever' end
E.Disenchant.Price = function(realm, id)
  assert(realm == 'Forever')
  local p = prices[house] and prices[house][id]
  if not p then return nil, false end
  if type(p) == 'number' then return p, true, 'your scan 2026-10-30' end
  return p[1], p[2], p[3]
end
HEAD = 'Fill the crate with any bundle from the following list:|cnIQ1:\r\n'
function crate(id, text, name)
  names[id] = name or ('Waylaid Crate: Test ' .. id)
  spells[id], texts[id * 10] = id * 10, text
  bags[#bags + 1] = { id, 1 }
end
function first() return K.Read().crates[1] end
function eq(a, b, what) if a ~= b then error((what or '') .. ': expected ' .. tostring(b) .. ', got ' .. tostring(a), 2) end end
""")
    return lua


def case(more: str):
    world().execute(more)


# --- The text: the shape in the game files, colours, line breaks, separators ------------------------------------------
case(r"""
local b, notes = K.Parse(HEAD .. '- 20 Test Root\r\n- 10 Khaz\'s Test-Leaf (Fine)|r')
eq(#b, 2); eq(b[1].count, 20); eq(b[1].name, 'Test Root'); eq(b[2].count, 10); eq(b[2].name, "Khaz's Test-Leaf (Fine)")
eq(#notes, 1); eq(notes[1], 'Fill the crate with any bundle from the following list:')
b, notes = K.Parse('- 1,200 |cffffffffTest Root|r|n-  2.000.000  |Hitem:5:0|h[Test Leaf]|h\r-\194\1605 Test\194\160Ore |T1:0|t\n\n- 45 A|A:x:1:1|a')
eq(#b, 4); eq(b[1].count, 1200); eq(b[1].name, 'Test Root'); eq(b[2].count, 2000000); eq(b[2].name, 'Test Leaf')
eq(b[3].count, 5); eq(b[3].name, 'Test Ore'); eq(b[4].name, 'A'); eq(#notes, 0)
for _, line in ipairs({ '- $M3 Test Root', '- Test Root', '- 1.5 Test Root', '- 12,00 Test Root', '- 1,200.300 Test Root', '- 1,2000 Test Root',
  '- 0 Test Root', '- 20', '- 1 200 Test Root', '- 5 to 10', '- 5 - 10 Test Root', '- 5-10 Test Root', '- 20x Test Root', '- 20 |xTest', '- 20 Test|x Root', '- 1234,567 Test Root', '- 20, Test Root', '20 Test Root',
  'Bring 20 Test Root', '- 99999999999 Test Root', '- 4294967296 Test Root' }) do
  b, notes = K.Parse(HEAD .. line)
  eq(#b, 1, line); eq(#notes, 1, line)
  if line == '- 5 to 10' then eq(b[1].name, 'to 10') else eq(b[1].count, nil, line); eq(b[1].name, nil, line); eq(b[1].text, line) end
end
b = K.Parse('Read the label.'); eq(#b, 0)
b, notes = K.Parse('Bring 20 Test Root'); eq(#b, 1, 'a number above any list'); eq(b[1].count, nil); eq(#notes, 0)
-- Below the heading, or below a bundle, every line belongs to the list. Above it, only what reads like a sentence is a note.
for _, line in ipairs({ '\226\128\162 several Test Leaf', 'several Test Leaf', '* Test Leaf', '(Test Leaf)' }) do
  b, notes = K.Parse(HEAD .. '- 20 Test Root\r\n' .. line); eq(#b, 2, line); eq(b[2].text, line); eq(b[2].count, nil); eq(#notes, 1)
  b, notes = K.Parse(HEAD .. line .. '\r\n\r\n- 20 Test Root'); eq(#b, 2, line); eq(b[1].count, nil); eq(b[2].count, 20); eq(#notes, 1)
  b, notes = K.Parse('Any of these\n- 20 Test Root\n' .. line); eq(#b, 2, line); eq(#notes, 1)
end
b, notes = K.Parse('\226\128\162 several Test Leaf\n- 20 Test Root'); eq(#b, 2); eq(#notes, 0)
b, notes = K.Parse('Sealed.\n"Handle with care"\n(Fragile)\nBundles:\n- 20 Test Root'); eq(#b, 1); eq(#notes, 4)
""")

# --- One and five bundles: needed, held, missing, costs, the marks ------------------------------------------------------
case(r"""
crate(100, HEAD .. '- 20 Test Root|r')
names[1] = 'Test Root'; bags[2] = { 1, 5 }; bags[3] = { 1, 3 }
prices.Alliance[1] = 7
local out = K.Read()
eq(#out.crates, 1); eq(out.house, 'Alliance'); eq(out.open, nil); eq(out.pending, nil)
local c, b = out.crates[1], out.crates[1].bundles[1]
eq(c.state, 'list'); eq(#c.bundles, 1); eq(b.id, 1); eq(b.have, 8); eq(b.missing, 12); eq(b.unit, 7); eq(b.label, 'your scan 2026-10-30')
eq(b.full, 140); eq(b.finish, 84); eq(c.cheapest, b); eq(c.finish, b); eq(c.somePriced, false); eq(c.someFinish, false)
eq(#asked, 0)
""")
case(r"""
crate(100, HEAD .. '- 20 Test Root\r\n- 10 Test Leaf\r\n- 40 Test Ore\r\n- 5 Test Hide\r\n- 2 Test Gem|r')
for i, n in ipairs({ 'Test Root', 'Test Leaf', 'Test Ore', 'Test Hide', 'Test Gem' }) do names[i] = n end
bags[2] = { 3, 38 }
prices.Alliance = { 10, 12, 6, 100, 90 }
local c = first()
eq(#c.bundles, 5)
for i, name in ipairs({ 'Test Root', 'Test Leaf', 'Test Ore', 'Test Hide', 'Test Gem' }) do eq(c.bundles[i].name, name, 'same order as the text') end
eq(c.cheapest, c.bundles[2]); eq(c.cheapest.full, 120); eq(c.finish, c.bundles[3]); eq(c.finish.finish, 12)
-- Some without a price: still marked, and the page can say it is only among those with one.
prices.Alliance[4] = nil; c = first()
eq(c.somePriced, true); eq(c.someFinish, true); eq(c.bundles[4].full, nil); eq(c.bundles[4].finish, nil); eq(c.bundles[4].why, 'No price at this house')
-- A bundle that is already complete needs no price to be finished.
bags[3] = { 4, 6 }; c = first()
eq(c.bundles[4].missing, 0); eq(c.bundles[4].finish, 0); eq(c.bundles[4].full, nil); eq(c.finish, c.bundles[4]); eq(c.someFinish, false)
-- A tie to finish goes to the bundle that is cheapest in full.
bags = { bags[1], { 1, 20 }, { 2, 10 } }; c = first()
eq(c.finish, c.bundles[2]); eq(c.cheapest, c.bundles[2])
prices.Alliance = {}; c = first()
eq(c.cheapest, nil)
""")

# --- Old price, two houses, no house, merchants, bags -------------------------------------------------------------------
case(r"""
crate(100, HEAD .. '- 20 Test Root\n- 10 Test Leaf|r')
names[1], names[2] = 'Test Root', 'Test Leaf'
prices.Alliance = { { 1, false, 'your scan 2026-01-01' }, 50 }; prices.Horde = { 3 }
local c = first()
eq(c.bundles[1].full, nil); eq(c.bundles[1].why, 'Price is old or uncertain: your scan 2026-01-01'); eq(c.cheapest, c.bundles[2])
house = 'Horde'; c = first()
eq(c.bundles[1].full, 60); eq(c.bundles[2].full, nil, 'never the other house'); eq(c.cheapest, c.bundles[1])
prices.Horde[1] = 0; eq(first().bundles[1].full, nil, 'zero is not a price')
house = nil; c = first()
eq(c.cheapest, nil); eq(c.bundles[1].why, 'This auction house is not known')
local context = E.Crafting.Context
E.Crafting.Context = function(realm, h, options)
  local ctx = context(realm, h, options)
  if realm == nil then
    local quote = ctx.Quote
    ctx.Quote = function(self, id) if id == 1 then return { unit = 1 } end; return quote(self, id) end
  else ctx.Quote = function() error('merchant prices are read without the house') end end
  return ctx
end
unitEvidence({ [2] = 4 })
c = first()
eq(c.bundles[2].full, 40); eq(c.bundles[2].label, 'a merchant price you saw ' .. date()); eq(c.bundles[2].why, nil); eq(c.bundles[1].full, nil, 'only a merchant quote counts')
house = 'Alliance'; eq(first().bundles[2].unit, 4); prices.Alliance[2] = 3; eq(first().bundles[2].unit, 3, 'the cheaper of the two')
-- While the price file is being checked, a missing price could still turn out to be the cheapest: no mark at all.
local file = E.PriceFile
prices.Alliance = { 5 }; c = first(); eq(c.cheapest, c.bundles[2]); eq(c.checking, nil)
E.PriceFile = function() return { status = 'verifying' } end
local out = K.Read(); c = out.crates[1]; eq(out.waiting, true)
eq(c.bundles[1].full, 100); eq(c.bundles[2].full, nil); eq(c.bundles[2].why, 'Price data is still being checked'); eq(c.checking, true); eq(c.cheapest, nil); eq(c.finish, nil)
prices.Alliance[2] = 3; c = first(); eq(c.checking, nil); eq(c.cheapest, c.bundles[2], 'every price is known without the file')
E.PriceFile = file
bagsBroken = true
local none, why = K.Read(); eq(none, nil); assert(why:find('could not be read'))
""")

# --- Names: none, several, the shared one, whole names only -------------------------------------------------------------
case(r"""
crate(100, HEAD .. '- 20 Test Root\n- 10 Dark Iron Ore|r')
prices.Alliance = { [1] = 5, [2] = 5, [3] = 5, [11099] = 1, [11370] = 1 }
names[2] = 'Test Rootling'
local out = K.Read(); local c = out.crates[1]
eq(c.bundles[1].id, nil); eq(c.bundles[1].why, 'Everloot has not seen an item with this name yet'); eq(c.bundles[1].name, 'Test Root'); eq(c.bundles[1].count, 20)
eq(c.bundles[1].have, nil); eq(out.open, true, 'an item that loads later can still answer it')
EverlootDB.scanNames = { Forever = { [3] = 'test root' } }
eq(first().bundles[1].id, nil, 'the exact name only')
EverlootDB.scanNames = { Forever = { [1] = 'Test Root' } }
eq(first().bundles[1].id, 1); eq(first().bundles[1].full, 100)
EverlootDB.scanNames.Other = { [3] = 'Test Root' }
c = first(); eq(c.bundles[1].id, nil); eq(c.bundles[1].why, 'More than one item has this name'); eq(c.bundles[1].full, nil)
EverlootDB.scanNames.Other = nil
bags[2] = { 3, 1 }; names[3] = 'Test Root'
eq(first().bundles[1].why, 'More than one item has this name', 'the bags count as well')
EverlootDB.scanNames, names[1], bags[3] = {}, 'Test Root', { 1, 1 }
eq(first().bundles[1].why, 'More than one item has this name', 'both are held, whichever one the client names first')
bags[3], bags[2], names[3] = nil, nil, nil
eq(first().bundles[1].id, 1)
-- The real readers. Every scan kept on a character adds its names, also one that another scan hides from the prices.
do
  local live, current = E.LiveRealm, E.CurrentRealm
  E.LiveRealm, E.CurrentRealm = function() return nil end, function() return 'Forever' end
  local function saved(at, id, scanHouse) return { at = at, house = scanHouse, names = { [id] = 'Test Root' }, items = {} } end
  local function why(scans, what, key)
    EverlootDB.localAuctionScans = { [key or E.CharacterKey()] = scans }
    local b = first().bundles[1]
    eq(b.why, 'More than one item has this name', what); eq(b.id, nil, what); eq(b.full, nil, what)
  end
  why({ Alliance = { full = saved(1, 5, 'Alliance') } }, "this house's scan names another item")
  why({ unknown = { full = saved(1, 5) } }, 'a scan with no recorded house names another item')
  why({ Alliance = { full = saved(2, 1, 'Alliance') }, unknown = { full = saved(1, 5) } }, "older than this house's scan")
  why({ Alliance = { full = saved(1, 1, 'Alliance') }, unknown = { full = saved(2, 5) } }, "newer than this house's scan")
  why({ Alliance = { full = saved(1, 5, 'Alliance'), sample = saved(2, 1, 'Alliance') } }, 'behind a newer sample')
  why({ Horde = { full = saved(1, 5, 'Horde') } }, "another house's scan")
  why({ unknown = { full = saved(1, 5) } }, "another character's scan", 'Someone else')
  -- Names only: with one item under the name, the scan with no recorded house adds no price.
  prices.Alliance[1] = nil
  EverlootDB.localAuctionScans = { [E.CharacterKey()] = { unknown = { full = { at = 2, names = { [1] = 'Test Root' }, items = { [1] = { 1, 9, 99, 7, 7 } } } } } }
  E.ownScanCache = nil
  local stand = E.Disenchant.Price
  E.Disenchant.Price = realPrice
  eq(first().bundles[1].id, 1); eq(first().bundles[1].full, nil, 'a scan with no recorded house prices nothing')
  E.Disenchant.Price = stand
  prices.Alliance[1] = 5
  EverlootDB.localAuctionScans, E.LiveRealm, E.CurrentRealm = nil, live, current
end
eq(first().bundles[1].id, 1)
-- Only one of the two Dark Iron Ores has been seen, either one: still no price.
for _, id in ipairs({ 11099, 11370 }) do
  names[11099], names[11370] = nil, nil
  names[id] = 'Dark Iron Ore'
  c = first(); eq(c.bundles[2].id, nil); eq(c.bundles[2].why, 'More than one item has this name'); eq(c.bundles[2].full, nil); eq(c.cheapest, c.bundles[1]); eq(c.somePriced, true)
end
""")
case(r"""
-- Two recipes that name different items alike make the name unclear, even when the client names only one.
crate(100, HEAD .. '- 20 Test Root|r')
names[1] = 'Test Root'; prices.Alliance[1] = 5
local context = E.Crafting.Context
E.Crafting.Context = function(...)
  local ctx = context(...)
  ctx.Id = function(_, name) eq(name, 'Test Root'); return nil, true end
  return ctx
end
eq(first().bundles[1].why, 'More than one item has this name')
-- A recipe names one item and the client's own lookup another.
E.Crafting.Context = function(...)
  local ctx = context(...)
  ctx.Id = function() return 4 end
  return ctx
end
names[4] = 'Test Root'
E.ItemIdFrom = function() return 1 end
eq(first().bundles[1].why, 'More than one item has this name')
names[4] = 'Another Root'
eq(first().bundles[1].id, 1)
""")

# --- An unreadable line, loading, no list, no API, another language ------------------------------------------------------
case(r"""
crate(100, HEAD .. '- 20 Test Root\n- some Test Leaf|r')
names[1] = 'Test Root'; prices.Alliance[1] = 5
local c = first()
eq(#c.bundles, 2); eq(c.unread, true); eq(c.cheapest, nil); eq(c.finish, nil); eq(c.bundles[1].full, 100); eq(c.bundles[2].text, '- some Test Leaf')
""")
case(r"""
crate(100, '')
local out = K.Read(); eq(out.crates[1].state, 'loading'); eq(out.open, true); eq(table.concat(asked, ','), 'spell 1000')
K.Read(); eq(#asked, 1, 'asked once'); K.Retry(); K.Read(); eq(#asked, 2)
texts[1000] = nil; eq(first().state, 'loading')
texts[1000] = HEAD .. '- 20 Test Root|r'; eq(first().state, 'list')
texts[1000] = 'Read the label to identify the shipment.'; out = K.Read(); eq(out.crates[1].state, 'none'); eq(out.open, nil); eq(out.crates[1].cheapest, nil)
asked = {}; spells[100] = nil; eq(first().state, 'loading'); eq(asked[1], 'item 100')
cached[100] = true; eq(first().state, 'none')
issecretvalue = function(v) return v == true end; eq(first().state, 'loading', 'a hidden answer proves nothing'); issecretvalue = nil
issecretvalue = function(v) return v == 1000 end
spells[100], cached[100] = 1000, nil; out = K.Read(); eq(out.crates[1].state, 'failed', 'a hidden value is not read'); eq(out.open, true)
issecretvalue = function(v) return v == texts[1000] end; eq(first().state, 'failed', 'nor a hidden text')
issecretvalue = nil
-- A call that fails is not a crate without a list, even when the item is loaded.
local spellOf, textOf = C_Item.GetItemSpell, C_Spell.GetSpellDescription
cached[100] = true; C_Item.GetItemSpell = function() error('no') end; out = K.Read(); eq(out.crates[1].state, 'failed'); eq(out.open, true)
C_Item.GetItemSpell = spellOf; C_Spell.GetSpellDescription = function() error('no') end; eq(first().state, 'failed'); C_Spell.GetSpellDescription = textOf
spells[100] = nil; out = K.Read(); eq(out.crates[1].state, 'none'); eq(out.open, true, 'a spell that comes later still counts')
-- The client says that a load failed, or that it worked and there is no text. Only for what was asked, until asked again.
spells[100], texts[1000] = 1000, ''; K.Retry()
eq(K.Loaded('spell', 1000, false), false, 'not asked for'); eq(first().state, 'loading')
eq(K.Loaded('spell', nil, false), false); eq(K.Loaded('spell', 7, false), false); eq(first().state, 'loading')
eq(K.Loaded('spell', 1000, false), true); out = K.Read(); eq(out.crates[1].state, 'failed'); eq(out.open, true)
eq(K.Loaded('spell', 1000, true), false); out = K.Read(); eq(out.crates[1].state, 'empty'); eq(out.open, true)
eq(K.Loaded('spell', 1000), false); eq(first().state, 'empty', 'a text event does not say how the load went')
K.Loaded('spell', 1000, false); eq(K.Loaded('spell', 1000), false); eq(first().state, 'failed'); K.Retry(); eq(first().state, 'loading')
spells[100], cached[100] = nil, nil; eq(first().state, 'loading'); eq(K.Loaded('item', 100, false), true); eq(first().state, 'failed')
eq(K.Loaded('item', 100, true), false); out = K.Read(); eq(out.crates[1].state, 'empty', 'loaded, and still no text'); eq(out.open, true)
-- A request that could not be made is not waited for. Refresh tries it again.
local loadItem, loadSpell = C_Item.RequestLoadItemDataByID, C_Spell.RequestLoadSpellData
for _, broken in ipairs({ function() error('no') end, false }) do
  C_Item.RequestLoadItemDataByID, C_Spell.RequestLoadSpellData = broken, broken
  K.Retry(); out = K.Read(); eq(out.crates[1].state, 'failed'); eq(out.open, true)
  bags[2] = { 77, 1 }; out = K.Read(); eq(out.pending, nil); eq(out.unnamed, true); bags[2] = nil
  spells[100] = 1000; eq(first().state, 'failed'); spells[100] = nil
end
C_Item.RequestLoadItemDataByID, C_Spell.RequestLoadSpellData = loadItem, loadSpell
eq(first().state, 'failed'); K.Retry(); eq(first().state, 'loading')
C_Item.GetItemSpell = nil; eq(first().state, 'missing')
bags[2] = { 77, 1 }; out = K.Read(); eq(out.pending, true); eq(#out.crates, 1); eq(asked[#asked], 'item 77'); eq(out.unnamed, nil)
K.Loaded('item', 77, false); out = K.Read(); eq(out.pending, nil); eq(out.unnamed, true); eq(out.open, true)
K.Retry(); eq(K.Read().pending, true); K.Loaded('item', 77, true); out = K.Read(); eq(out.pending, nil, 'loaded without a name'); eq(out.unnamed, true)
locale = 'deDE'; local none, why = K.Read(); eq(none, nil); assert(why:find('English client only'))
locale = 'enGB'; assert(K.Read())
locale = nil; eq((K.Read()), nil)
""")

# --- Two crates that need the same material, and other items -------------------------------------------------------------
case(r"""
crate(101, HEAD .. '- 30 Test Root|r', 'Waylaid Crate: B'); crate(100, HEAD .. '- 20 Test Root|r', 'Waylaid Crate: A')
crate(102, HEAD .. '- 20 Test Root|r', 'My Waylaid Crate')
names[1] = 'Test Root'; bags[#bags + 1] = { 1, 20 }; bags[#bags + 1] = { 100, 2 }; prices.Alliance[1] = 5
local out = K.Read()
eq(#out.crates, 2); eq(out.crates[1].name, 'Waylaid Crate: A'); eq(out.crates[1].held, 3); eq(out.crates[1].bundles[1].missing, 0); eq(out.crates[2].bundles[1].missing, 10)
""")

# --- The window ----------------------------------------------------------------------------------------------------
case(r"""
SlashCmdList.EVERLOOT('crates')
local f = EverlootCrates
assert(f and f.shown); assert(f.head.text:find('No Waylaid Crate in this character\'s bags. Put one in', 1, true)); eq(f.note.text, ''); assert(not f.rows[1].shown)
crate(100, HEAD .. '- 20 Test Root\n- 10 Test Leaf\n- 5 Test Ore|r'); crate(101, '')
names[1], names[2] = 'Test Root', 'Test Leaf'; prices.Alliance = { 10, 30 }; bags[#bags + 1] = { 2, 9 }
-- Marked by events, then one refresh.
local reads, read = 0, K.Read
K.Read = function() reads = reads + 1; return read() end
f.scripts.OnEvent(f, 'GET_ITEM_INFO_RECEIVED'); f.scripts.OnUpdate(f, .3); eq(reads, 0, 'nothing here waits for an item')
f.scripts.OnEvent(f, 'BAG_UPDATE_DELAYED'); f.scripts.OnEvent(f, 'BAG_UPDATE_DELAYED'); f.scripts.OnUpdate(f, .3); f.scripts.OnUpdate(f, .3); eq(reads, 1)
eq(f.rows[1].name.text, 'Waylaid Crate: Test 100'); assert(f.rows[1].sub.text:find('Cheapest of the bundles with a price: 20 Test Root, 2s', 1, true), f.rows[1].sub.text)
assert(f.rows[1].info.text:find('Least to finish from your bags, of the bundles with a price: 10 Test Leaf, 30c for the missing 1', 1, true), f.rows[1].info.text)
assert(f.rows[2].sub.text:find('Loading', 1, true)); assert(f.note.text:find('Every crate counts the same bags', 1, true))
f.rows[1].scripts.OnClick(f.rows[1])
eq(f.title.text, 'Waylaid Crate: Test 100'); assert(f.back.shown)
local r = f.rows
eq(r[1].name.text, '20 Test Root  (cheapest with a price)'); eq(r[1].sub.text, '0 in bags, 20 missing'); assert(r[1].info.text:find('each, your scan 2026-10-30', 1, true)); eq(r[1].full.text, E.Coins(200))
eq(r[2].sub.text, '9 in bags, 1 missing'); assert(r[2].rest.text:find('for the missing', 1, true))
eq(r[3].name.text, '5 Test Ore'); eq(r[3].sub.text, 'In bags: unknown'); eq(r[3].info.text, 'Everloot has not seen an item with this name yet'); eq(r[3].full.text, 'Unknown'); eq(r[3].rest.text, '')
for _, text in ipairs({ 'Fill the crate with any bundle', "Merchant's Favor: Unknown. Coin: Unknown", 'Estimates', 'Alliance house', 'Buying many can cost more', 'Unconfirmed: materials are matched by name' }) do
  assert(f.note.text:find(text, 1, true), text .. ' / ' .. f.note.text)
end
r[1].scripts.OnClick(r[1]); eq(f.title.text, 'Waylaid Crate: Test 100', 'a bundle row does nothing')
-- A text that arrives later fills in without a reload.
f.back.scripts.OnClick(); f.rows[2].scripts.OnClick(f.rows[2]); assert(f.head.text:find('Loading', 1, true)); assert(not f.rows[1].shown)
names[3] = 'Test Ore'; prices.Alliance[3] = 1
texts[1010] = HEAD .. '- 5 Test Ore\n- 1 |cxx|r'; f.scripts.OnEvent(f, 'SPELL_TEXT_UPDATE'); f.scripts.OnUpdate(f, .3)
eq(f.rows[1].name.text, '5 Test Ore'); eq(f.rows[2].name.text, 'Not readable'); eq(f.rows[2].sub.text, 'The crate says: - 1 ||cxx')
assert(f.head.text:find('no bundle is marked as cheapest', 1, true)); eq(f.rows[1].full.text, E.Coins(5))
-- A new scan is noticed without an event; nothing new, nothing read.
f.scripts.OnUpdate(f, 1.1)
local before, own = reads, E.OwnScan
f.scripts.OnUpdate(f, 1.1); eq(reads, before)
E.OwnScan = function() return { at = 5, scanId = 'new', items = {} } end
f.scripts.OnUpdate(f, 1.1); eq(reads, before + 1); E.OwnScan = own; f.scripts.OnUpdate(f, 1.1); reads = before + 1
house = 'Horde'; f.scripts.OnUpdate(f, 1.1); eq(reads, before + 2); eq(f.rows[1].full.text, 'Unknown')
-- The crate leaves the bags: back to the list. Unread bags and another language say so and show no row.
bags = { bags[1] }; bags[1][2] = 2; f.refresh.scripts.OnClick(); assert(not f.back.shown); eq(f.rows[1].name.text, 'Waylaid Crate: Test 100 ×2')
bags[2] = { 101, 1 }; f.refresh.scripts.OnClick(); assert(not f.back.shown, 'a crate that comes back does not open by itself'); bags[2] = nil; f.refresh.scripts.OnClick()
f.rows[1].scripts.OnClick(f.rows[1]); assert(f.head.text:find('You hold 2; the figures are for one', 1, true)); assert(f.head.text:find('No bundle has a current price', 1, true))
bagsBroken = true; f.refresh.scripts.OnClick(); assert(f.head.text:find('could not be read', 1, true) and not f.rows[1].shown); eq(f.note.text, '')
bagsBroken, locale = false, 'frFR'; f.refresh.scripts.OnClick(); assert(f.head.text:find('English client only', 1, true))
locale, bags = 'enUS', { { 77, 1 } }; f.refresh.scripts.OnClick(); assert(f.head.text:find('still loading', 1, true))
f.scripts.OnEvent(f, 'ITEM_DATA_LOAD_RESULT', 77, false); f.scripts.OnUpdate(f, .3); assert(f.head.text:find('could not load some items', 1, true))
bags[2] = { 100, 1 }; f.scripts.OnEvent(f, 'BAG_UPDATE_DELAYED'); f.scripts.OnUpdate(f, .3); assert(f.note.text:find('could not load some items', 1, true))
""")

# --- A load that fails ends the wait and says so; a later text still fills in -----------------------------------------------
case(r"""
crate(100, ''); names[1] = 'Test Root'; prices.Alliance[1] = 5
E.CratesView.Open(); local f = EverlootCrates
f.rows[1].scripts.OnClick(f.rows[1]); assert(f.head.text:find('Loading', 1, true))
local reads, read = 0, K.Read
K.Read = function() reads = reads + 1; return read() end
f.scripts.OnEvent(f, 'SPELL_DATA_LOAD_RESULT', 9, false); f.scripts.OnUpdate(f, .3); eq(reads, 0, 'another spell')
f.scripts.OnEvent(f, 'SPELL_DATA_LOAD_RESULT', 1000, false); f.scripts.OnUpdate(f, .3); eq(reads, 1); assert(f.head.text:find('could not load this crate', 1, true), f.head.text)
eq(#asked, 1, 'not asked again by itself'); f.refresh.scripts.OnClick(); eq(#asked, 2); assert(f.head.text:find('Loading', 1, true))
f.scripts.OnEvent(f, 'SPELL_DATA_LOAD_RESULT', 1000, true); f.scripts.OnUpdate(f, .3); assert(f.head.text:find('no text for this crate right now', 1, true))
f.scripts.OnEvent(f, 'SPELL_TEXT_UPDATE', 1000); f.scripts.OnUpdate(f, .3); assert(f.head.text:find('no text for this crate right now', 1, true), 'a text event without a text')
local loadSpell = C_Spell.RequestLoadSpellData; C_Spell.RequestLoadSpellData = function() error('no') end
f.refresh.scripts.OnClick(); assert(f.head.text:find('could not load this crate', 1, true), 'no request was made'); C_Spell.RequestLoadSpellData = loadSpell
texts[1000] = HEAD .. '- 20 Test Root|r'; f.scripts.OnEvent(f, 'SPELL_TEXT_UPDATE', 1000); f.scripts.OnUpdate(f, .3)
eq(f.rows[1].name.text, '20 Test Root  (cheapest)')
-- A failed read of a loaded item, then the text.
cached[100] = true; local spellOf = C_Item.GetItemSpell
C_Item.GetItemSpell = function() error('no') end; f.refresh.scripts.OnClick(); assert(f.head.text:find('could not load this crate', 1, true))
C_Item.GetItemSpell = spellOf; f.scripts.OnEvent(f, 'SPELL_TEXT_UPDATE', 1000); f.scripts.OnUpdate(f, .3); eq(f.rows[1].name.text, '20 Test Root  (cheapest)')
""")

# --- The open page follows a realm scan and drops a price that gets too old, with the real price rule ----------------------
case(r"""
E.Disenchant.Price = realPrice
crate(100, HEAD .. '- 20 Test Root\n- 10 Test Leaf|r'); names[1], names[2] = 'Test Root', 'Test Leaf'
local function scanned(id, at, one, two)
  EverlootDB.records.auction_snapshot = { { scanId = id, house = 'Alliance', items = { { 1, 9, 99, one, one }, { 2, 9, 99, two, two } } } }
  EverlootDB.houseScans = { Forever = { Alliance = { scanId = id, at = at } } }
  E.ownScanCache = nil
end
local LIMIT = E.STALE_DAYS * 86400
now = 6000000; scanned('a', now, 10, 50)
E.CratesView.Open(); local f = EverlootCrates
f.rows[1].scripts.OnClick(f.rows[1]); eq(f.rows[1].full.text, E.Coins(200))
local function look(one, two) f.scripts.OnUpdate(f, 1.1); eq(f.rows[1].full.text, one and E.Coins(one * 20) or 'Unknown'); eq(f.rows[2].full.text, two and E.Coins(two * 10) or 'Unknown') end
scanned('b', now, 30, 50); look(30, 50)
now = now + LIMIT; look(30, 50); now = now + 1; look(); assert(f.rows[1].info.text:find('Price is old or uncertain: your scan', 1, true))
-- One search, dated by itself: the scan's row gets too old first.
now = 6600000; scanned('c', now, 10, 50)
local seen = E.AuctionSeen.Store('Forever', 'Alliance', true)
seen[2] = { 2, 9, 99, 40, 40, now + 30 }; E.AuctionSeen.revision = E.AuctionSeen.revision + 1
now = now + LIMIT; look(10, 40); now = now + 1; look(nil, 40)
now = 6600030 + LIMIT; look(nil, 40); now = now + 1; look()
-- Another search result for the same item, in the same minute.
now = 6600000; scanned('d', now - 60, 10, 50); seen[2] = { 2, 9, 99, 40, 40, now }; E.AuctionSeen.revision = E.AuctionSeen.revision + 1; look(10, 40)
seen[2] = { 2, 9, 99, 20, 20, now }; E.AuctionSeen.revision = E.AuctionSeen.revision + 1; look(10, 20)
-- What else has an age is read again each minute, and not more often.
local reads, read = 0, K.Read
K.Read = function() reads = reads + 1; return read() end
now = now + 60; f.scripts.OnUpdate(f, 1.1); eq(reads, 1); now = now + 59; f.scripts.OnUpdate(f, 1.1); eq(reads, 1); now = now + 1; f.scripts.OnUpdate(f, 1.1); eq(reads, 2)
""")
case(r"""
local lines = {}
for i = 1, 8 do names[i] = 'Test ' .. string.char(64 + i); prices.Alliance[i] = i; lines[i] = '- 2 ' .. names[i] end
crate(100, HEAD .. table.concat(lines, '\n'))
E.CratesView.Open(); local f = EverlootCrates
f.rows[1].scripts.OnClick(f.rows[1]); eq(f.page.text, 'Page 1 of 2'); assert(f.head.text:find('Cheapest bundle: 2 Test A, ', 1, true))
eq(f.rows[1].name.text, '2 Test A  (cheapest)'); assert(not f.head.text:find('Least to finish', 1, true), 'the same bundle is named once')
f.next.scripts.OnClick(); eq(f.rows[1].name.text, '2 Test G'); assert(not f.rows[3].shown); f.prev.scripts.OnClick(); eq(f.page.text, 'Page 1 of 2')
E.PriceFile = function() return { status = 'verifying' } end; f.refresh.scripts.OnClick(); assert(f.note.text:find('still being checked', 1, true))
prices.Alliance[8] = nil; f.refresh.scripts.OnClick(); assert(f.head.text:find('Cheapest bundle: unknown. Price data is still being checked', 1, true)); eq(f.rows[1].name.text, '2 Test A')
""")
# --- A newer shared price wins over an older own scan, as in crafting costs --------------------------------------------
case(r"""
now = 1792497600 -- 2026-10-20 12:00 UTC
date = function(format, at) return os.date(format, at or now) end
E.Disenchant.Price = realPrice
EverlootDB.records.auction_snapshot = { { scanId = 'old', realm = 'Forever', house = 'Alliance', part = 1, parts = 1,
  capturedAt = '2026-10-19T11:00:00Z', items = { { 1, 2, 20, 1000, 1000 } } } }
EverlootDB.houseScans = { Forever = { Alliance = { scanId = 'old', at = now - 25 * 3600 } } }
local fresh = '1,100,90,100,50,2026-10-20,3;2,250,245,250,50,2026-10-20,3'
EverlootPricesDB = { realms = { ['forever|alliance'] = { data = fresh, sum = E.Adler32(fresh), dataAsOf = '2026-10-20' } } }
E:ResetPrices()
eq(E.Crafting.Context('Forever', 'Alliance', { scan = true, source = 'everloot' }):Quote(1).unit, 100)
crate(100, HEAD .. '- 20 Test Root')
names[1] = 'Test Root'; bags[2] = { 1, 5 }
local b = first().bundles[1]
eq(b.unit, 100); eq(b.full, 2000); eq(b.finish, 1500)
""")
print("crates contract passed")
