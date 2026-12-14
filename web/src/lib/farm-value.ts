import { DROP_SETTLE_MIN_WINDOWS } from "@kb/drop-rate-settling";

export interface FarmLoot {
  windows: number;
  reporters: number;
  averageCopper: number | null;
  items: { itemId: number; units: number }[];
}

export interface FarmQuote {
  unit: number | null;
  quantity: number;
  day: string;
  reporters: number;
  ageDays: number;
  change1d: number | null;
}

export const MIN_FARM_WINDOWS = DROP_SETTLE_MIN_WINDOWS;
export const MAX_FARM_PRICE_AGE_DAYS = 2;

/** Scale only to observed loot windows. The auction figure assumes the priced drops sell at the quoted price. */
export function farmValue(loot: FarmLoot, quotes: ReadonlyMap<number, FarmQuote>, vendors: ReadonlyMap<number, number>, auctionCut = 0.05) {
  if (loot.windows < MIN_FARM_WINDOWS || loot.reporters < 3) return null;
  const scale = 100 / loot.windows;
  const coin = loot.averageCopper === null ? null : loot.averageCopper * 100;
  const items = loot.items.map(({ itemId, units: total }) => {
    const units = total * scale;
    const price = quotes.get(itemId);
    const recent = price && price.ageDays <= MAX_FARM_PRICE_AGE_DAYS && price.ageDays >= 0;
    const sell = vendors.get(itemId);
    const vendor = sell === undefined ? null : sell * units;
    const auction = recent && price.unit !== null && price.quantity > 5 ? price.unit * units * (1 - auctionCut) : null;
    const quoteStatus = !price ? "Unrecorded" : !recent ? "Stale quote" : auction === null ? "Thin market" : "";
    return { itemId, units, vendor, auction, quote: price ?? null, quoteStatus, value: Math.max(vendor ?? 0, auction ?? 0) };
  }).sort((a, b) => b.value - a.value || a.itemId - b.itemId);
  const quoted = items.filter((item) => item.auction !== null).length;
  const unvalued = items.filter((item) => item.auction === null && item.vendor === null).length;
  return {
    coin, items, quoted, unvalued,
    vendor: coin !== null || items.some((item) => item.vendor !== null) ? (coin ?? 0) + items.reduce((sum, item) => sum + (item.vendor ?? 0), 0) : null,
    potential: quoted ? (coin ?? 0) + items.reduce((sum, item) => sum + item.value, 0) : null,
  };
}

export function farmValuePerHour(per100: number | null, low: number, high: number): [number, number] | null {
  if (per100 === null || !Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high < low) return null;
  return [per100 * low / 100, per100 * high / 100];
}
