import { savedInventory, type InventoryLocation } from "../../../companion/src/inventory-sender";
import { soldCraftsIn } from "./character-crafting";

interface PaidSale { itemId?: number; name?: string; count: number; total: number; at: number }
interface FarmSession { zone?: string; singleZone: boolean; endedAt: string; seconds: number; coin: number; itemValue: number }
interface OwnedListing { itemId: number; name?: string; quantity: number; buyout?: number; seconds?: number }
export interface CharacterActivity {
  stock: InventoryLocation[];
  sales: PaidSale[];
  farms: FarmSession[];
  recipes: ReturnType<typeof soldCraftsIn>;
  listings?: { observedAt: number; visitedHouse: string; items: OwnedListing[] };
  travel?: { zone?: string; hearth?: string };
}

const record = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const whole = (n: unknown, min: number, max = 2_147_483_647): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const label = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit
  && !/[\p{Cc}\p{Cf}|]/u.test(value) ? value.trim() || undefined : undefined;

function ownedListingsIn(value: unknown): CharacterActivity["listings"] {
  const capture = record(value);
  if (!capture || !whole(capture.observedAt, 1, 4_102_444_800) ||
      (capture.visitedHouse !== "Alliance" && capture.visitedHouse !== "Horde" && capture.visitedHouse !== "Neutral")) return undefined;
  const empty = record(capture.items);
  const rows = empty && Object.keys(empty).length === 0 ? [] : capture.items;
  if (!Array.isArray(rows) || rows.length > 500) return undefined;
  const items: OwnedListing[] = [];
  for (const value of rows) {
    const row = record(value);
    if (!row || !whole(row.itemId, 1, 2_000_000_000) || !whole(row.quantity, 1, 100_000)) return undefined;
    const buyout = whole(row.buyout, 0, Number.MAX_SAFE_INTEGER) ? row.buyout : undefined;
    const seconds = whole(row.seconds, 0, 7 * 86_400) ? row.seconds : undefined;
    items.push({ itemId: row.itemId, name: label(row.name, 80), quantity: row.quantity, buyout, seconds });
  }
  return { observedAt: capture.observedAt, visitedHouse: capture.visitedHouse, items };
}

/** Local facts indexed by the opaque roster key within one account save. */
export function characterActivityIn(db: Record<string, unknown>): Map<string, CharacterActivity> {
  const activities = new Map<string, CharacterActivity>();
  const inventory = db.inventoryCapture === true ? record(db.inventory) : undefined;
  const toggles = record(db.toggles);
  const listings = toggles?.gold !== false && toggles?.auctions !== false ? record(db.ownedListings) : undefined;
  for (const [key, value] of Object.entries(record(db.roster) ?? {})) {
    const row = record(value);
    if (!row || !/^[0-9a-f]{8}$/.test(key)) continue;
    const zone = toggles?.roster !== false ? label(row.zone, 100) : undefined;
    const hearth = toggles?.roster !== false ? label(row.bind, 100) : undefined;
    activities.set(key, { stock: savedInventory(inventory?.[key]), sales: [], farms: [], recipes: [],
      listings: ownedListingsIn(listings?.[key]), ...(zone || hearth ? { travel: { zone, hearth } } : {}) });
  }
  const sales = record(db.ledger)?.sales;
  if (toggles?.gold !== false && Array.isArray(sales)) {
    for (const value of sales.slice(-2000)) {
      const sale = record(value);
      if (typeof sale?.key !== "string" || sale.status !== "paid" || !whole(sale.at, 1, 4_102_444_800)
        || !whole(sale.count, 1, 100_000) || !whole(sale.total, 1)) continue;
      const itemId = whole(sale.itemId, 1, 2_000_000_000) ? sale.itemId : undefined;
      activities.get(sale.key)?.sales.push({ itemId, name: label(sale.itemName, 80), count: sale.count, total: sale.total, at: sale.at });
    }
  }
  for (const [key, activity] of activities) {
    const soldItems = new Set(activity.sales.flatMap(({ itemId }) => itemId === undefined ? [] : [itemId]));
    activity.recipes = soldCraftsIn(db, key, soldItems);
  }
  const farms = record(db.gph)?.sessions;
  if (Array.isArray(farms)) {
    for (const value of farms.slice(-50)) {
      const farm = record(value), money = record(farm?.money);
      // Older sessions could continue on a different alt. Only sessions written with a roster key are attributable.
      if (farm?.v !== 1 || typeof farm.characterKey !== "string" || typeof farm.endedAt !== "string"
        || !Number.isFinite(Date.parse(farm.endedAt)) || !whole(farm.seconds, 1) || !whole(farm.itemValue, 0)
        || !whole(money?.loot, 0) || !whole(money?.quest, 0)) continue;
      const zone = label(farm.zone, 100);
      activities.get(farm.characterKey)?.farms.push({ zone, singleZone: Boolean(zone && Array.isArray(farm.zones) && farm.zones.length === 1 && farm.zones[0] === zone), endedAt: farm.endedAt,
        seconds: farm.seconds, coin: money.loot + money.quest, itemValue: farm.itemValue });
    }
  }
  return activities;
}
