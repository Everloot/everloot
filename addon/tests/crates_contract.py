"""Waylaid Crates (crates.lua, crates_window.lua): made-up crate texts read into bundles, matched to items, priced and
shown. Every crate, material and price here is invented for the test; only the two items named "Dark Iron Ore" are real.
"""
import re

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
    assert "EverlootDB." not in source.replace("EverlootDB.scanNames", ""), f"{name} keeps nothing in the saved file"
    assert "E:Store" not in source, name
assert set(re.findall(r"(?:item|spell|C_Item|C_Spell)\.(\w+)", code["crates.lua"])) == {
    "GetItemSpell", "IsItemDataCachedByID", "RequestLoadItemDataByID", "GetSpellDescription", "RequestLoadSpellData"}
assert set(re.findall(r"\b\d{4,}\b", code["crates.lua"])) == {"2147483647", "11099", "11370"}, "no crate, bundle or price list in the code"
for path in root.rglob("*"):
    if path.suffix in {".lua", ".toc", ".json"} and "tests" not in path.parts:
        text = path.read_text(encoding="utf-8")
        assert "client-crates" not in text and "248697" not in text, f"no crate data in {path.name}"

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
prices, house = { Alliance = {}, Horde = {} }, 'Alliance'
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
  if realm == nil then ctx.Quote = function(_, id) if id == 2 then return { unit = 4, vendor = true } elseif id == 1 then return { unit = 1 } end end end
  return ctx
end
c = first()
eq(c.bundles[2].full, 40); eq(c.bundles[2].label, 'a merchant price you saw'); eq(c.bundles[2].why, nil); eq(c.bundles[1].full, nil, 'only a merchant quote counts')
house = 'Alliance'; eq(first().bundles[2].unit, 4); prices.Alliance[2] = 3; eq(first().bundles[2].unit, 3, 'the cheaper of the two')
E.PriceFile = function() return { status = 'verifying' } end; eq(K.Read().waiting, true)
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
local own = E.OwnScan
E.OwnScan = function() return { at = 1, names = { [5] = 'Test Root' }, prices = {} } end
eq(first().bundles[1].why, 'More than one item has this name', "this character's scan names another item"); E.OwnScan = own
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
issecretvalue = function(v) return v == 1000 end
spells[100], cached[100] = 1000, nil; eq(first().state, 'loading', 'a hidden value is not read')
issecretvalue = nil
C_Item.GetItemSpell = nil; eq(first().state, 'missing')
bags[2] = { 77, 1 }; out = K.Read(); eq(out.pending, true); eq(#out.crates, 1); eq(asked[#asked], 'item 77')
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
for _, text in ipairs({ 'Fill the crate with any bundle', "Merchant's Favor: Unknown. Coin: Unknown", 'Estimates', 'Alliance house', 'Buying many can cost more' }) do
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
local before, scan = reads, { at = 5 }
f.scripts.OnUpdate(f, 1.1); eq(reads, before)
E.LocalAuctionScan = function() return scan end
f.scripts.OnUpdate(f, 1.1); eq(reads, before + 1)
house = 'Horde'; f.scripts.OnUpdate(f, 1.1); eq(reads, before + 2); eq(f.rows[1].full.text, 'Unknown')
-- The crate leaves the bags: back to the list. Unread bags and another language say so and show no row.
bags = { bags[1] }; bags[1][2] = 2; f.refresh.scripts.OnClick(); assert(not f.back.shown); eq(f.rows[1].name.text, 'Waylaid Crate: Test 100 ×2')
bags[2] = { 101, 1 }; f.refresh.scripts.OnClick(); assert(not f.back.shown, 'a crate that comes back does not open by itself'); bags[2] = nil; f.refresh.scripts.OnClick()
f.rows[1].scripts.OnClick(f.rows[1]); assert(f.head.text:find('You hold 2; the figures are for one', 1, true)); assert(f.head.text:find('No bundle has a current price', 1, true))
bagsBroken = true; f.refresh.scripts.OnClick(); assert(f.head.text:find('could not be read', 1, true) and not f.rows[1].shown); eq(f.note.text, '')
bagsBroken, locale = false, 'frFR'; f.refresh.scripts.OnClick(); assert(f.head.text:find('English client only', 1, true))
locale, bags = 'enUS', { { 77, 1 } }; f.refresh.scripts.OnClick(); assert(f.head.text:find('still loading', 1, true))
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
""")
print("crates contract passed")
