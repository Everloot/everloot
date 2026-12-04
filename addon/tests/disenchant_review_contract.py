"""Open and refresh the live, read-only disenchant bag review."""
from window_world import fresh, root


lua = fresh(api="""
bag = {
  { itemID = 100, stackCount = 1, isBound = false },
  { itemID = 100, stackCount = 1, isBound = true },
  { itemID = 101, stackCount = 2, isBound = false },
  { itemID = 102, stackCount = 1, isBound = false },
  { itemID = 103, stackCount = 1 },
  { itemID = 104, stackCount = 1, isBound = false },
}
reads = 0
C_Container = {
  GetContainerNumSlots = function(id) return id == 0 and 8 or 0 end,
  GetContainerItemInfo = function(id, slot) assert(id == 0); reads = reads + 1; return bag[slot] end,
  UseContainerItem = function() error('read-only review cannot use a bag item') end,
}
GetItemInfo = function(id)
  local names = { [100] = 'Example Robe', [101] = 'Example Boots', [102] = 'Example Gloves', [103] = 'Example Hat',
    [104] = 'Food', [200] = 'Strange Dust' }
  return names[id], 'item:' .. id, 2, 10, 1, '', '', 1, '', 123, 20, id < 104 and 4 or 7
end
""", extra=("modules/inventory.lua", "modules/disenchant_data.lua", "modules/disenchant.lua", "modules/sellcheck.lua"))

toc = (root / "Everloot.toc").read_text(encoding="utf-8")
if "modules\\disenchant_review.lua" in toc:
    lua.execute((root / "modules/disenchant_review.lua").read_text(encoding="utf-8"))

lua.execute("""
local D = Everloot.Disenchant
D.Yields = function(band)
  assert(band == 4)
  return { { id = 200, hit = 10, n = 10, mean = 2, min = 1, max = 3 } }, { status = 'ready' }
end
D.Price = function(realm, id)
  assert(realm == 'Forever')
  if id == 200 then return 100, true end
  if id == 100 then return 150, true end
  if id == 101 then return 100, true end
  if id == 102 then return 80, false end
  return 50, true
end
local before = reads
SlashCmdList.EVERLOOT('disenchant')
local panel = EverlootDisenchantReview
assert(panel and panel.shown, 'the slash command opens the standalone review')
assert(reads > before and not EverlootDB.inventoryCapture and not EverlootDB.inventory, 'only read the current bags')
assert(panel.rows[1].name.text == 'Example Robe (bound)' and panel.rows[1].gain.text == '+' .. Everloot.Coins(170))
assert(panel.rows[2].name.text == 'Example Boots ×2' and panel.rows[2].gain.text == '+' .. Everloot.Coins(95))
assert(panel.rows[3].name.text == 'Example Robe' and panel.rows[3].gain.text == '+' .. Everloot.Coins(48))
assert(panel.rows[4].gain.text == 'Sale price uncertain')
assert(panel.rows[5].gain.text == 'Binding unknown')
assert(not panel.rows[6].shown, 'non-gear stays outside the list')
assert(panel.detail.text:find('Strange Dust', 1, true) and panel.detail.text:find('Vendor', 1, true))
panel.rows[2].scripts.OnClick(panel.rows[2])
assert(panel.detail.text:find('Example Boots', 1, true) and panel.detail.text:find('Strange Dust', 1, true))
bag[1], bag[2] = nil, nil
panel.scripts.OnEvent(panel, 'BAG_UPDATE_DELAYED')
assert(panel.rows[1].name.text == 'Example Boots ×2' and not panel.rows[4].shown)
assert(not EverlootDB.disenchantLog and next(EverlootDB.records) == nil, 'a review saves neither bag contents nor results')
D.Price = function() return nil, false end
panel.refresh.scripts.OnClick()
assert(panel.rows[1].gain.text == 'Material price missing', 'missing material prices never get a numeric rank')
panel:Hide()
before = reads
panel.scripts.OnEvent(panel, 'BAG_UPDATE_DELAYED')
assert(reads == before, 'closing the review stops the bag reads')
""")
print("Disenchant bag review contract: PASS")
