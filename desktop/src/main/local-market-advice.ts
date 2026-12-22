import type { InventoryLocation } from "../../../companion/src/inventory-sender";
import { evaluateCraft, HOUSE_CUT, utcToday, type ItemQuotes } from "../../../web/src/lib/crafting-profit";
import { priceRows, type PricesFile } from "./market";

/**
 * Selling and crafting advice for the local stdio connector, from the Everloot prices file the Desktop app writes into
 * the game folder and the character's own save. The same public market values the in-game tooltip shows; nothing here
 * estimates sales or volume, and a missing value is unknown, never zero.
 */
export type House = "Alliance" | "Horde" | "Neutral";
export type SellPlace = "bags" | "bank" | "both";
export const ADVICE_LIMIT = 50;
/** Quotes older than this are left out; the craft math also marks any older than its own two-day limit as stale. */
const MAX_AGE_DAYS = 14;
const PRICES_MISSING = "No Everloot prices file in this game folder. Turn on Prices in the Everloot Desktop App so it writes one, then ask again. Values are unknown, not zero.";

export const SELL_NOTES = [
  "Values are the market values in the Everloot prices file on this computer, per unit in copper, before the auction house cut and deposit. They are not a promise of a sale.",
  "listed is the units seen on that scan day, not how many sell.",
  "Only houses this character can use are compared. A location never captured is not counted.",
];
export const CRAFT_NOTES = [
  "verdict compares one craft's product, sold at the character's own auction house after its cut, with selling the same materials there after the cut. craft means crafting earns more than selling the materials; sell-materials means it does not.",
  "buyAndCraftProfit is the product's sale after the cut minus buying every material (or a merchant price this character saw, when lower). A positive value means buying the materials to craft is worth it.",
  "Yield is the average of the saved minimum and maximum per craft. Check cooldowns, current listings and the profession window before spending gold.",
];

/** The houses a character of this faction can sell in: its own and the neutral one. Unknown faction: all three. */
export function reachableHouses(faction: string | null | undefined): House[] {
  return faction === "Alliance" || faction === "Horde" ? [faction, "Neutral"] : ["Alliance", "Horde", "Neutral"];
}

function ageDays(day: string, now: Date): number | null {
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(at) ? Math.floor((now.getTime() - at) / 86_400_000) : null;
}

export interface HouseQuote { house: House; unit: number | null; min: number; listed: number; day: string; ageDays: number; reporters: number }

/** One item's quotes on one realm in the given houses, at most 14 days old, from the prices file. */
export function houseQuotes(prices: PricesFile, realm: string, itemId: number, houses: readonly House[], now: Date): HouseQuote[] {
  const wanted = realm.trim().toLowerCase();
  return priceRows(prices, itemId).flatMap((row) => {
    const house = row.house as House | null;
    const age = ageDays(row.day, now);
    if (row.realm !== wanted || !house || !houses.includes(house) || age === null || age < 0 || age > MAX_AGE_DAYS) return [];
    return [{ house, unit: row.market, min: row.min, listed: row.quantity, day: row.day, ageDays: age, reporters: row.reporters }];
  });
}

function realmData(prices: PricesFile, realm: string, houses: readonly House[]) {
  const wanted = realm.trim().toLowerCase();
  const dates = prices.realms.filter((r) => r.realm === wanted && r.house && houses.includes(r.house as House)).flatMap(({ dataAsOf }) => dataAsOf ?? []);
  return { realmInFile: dates.length > 0 || prices.realms.some((r) => r.realm === wanted), dataAsOf: dates.sort().at(-1) ?? null };
}

const clampLimit = (limit: number) => Math.min(Math.max(1, Math.floor(limit)), ADVICE_LIMIT);

export interface SellInput {
  locations: readonly InventoryLocation[];
  prices: PricesFile | null;
  realm: string;
  faction: string | null | undefined;
  place: SellPlace;
  limit: number;
  now: Date;
}

/** The saved bags and bank ranked by the best market value in the houses the character can sell in. */
export function localSellAdvice(input: SellInput) {
  const used = input.locations.filter(({ location }) => input.place === "both" || location === input.place);
  const counts = new Map<number, { bags: number; bank: number }>();
  for (const { location, items } of used) {
    if (location !== "bags" && location !== "bank") continue;
    for (const { itemId, count } of items) {
      const entry = counts.get(itemId) ?? { bags: 0, bank: 0 };
      entry[location] += count;
      counts.set(itemId, entry);
    }
  }
  const capturedAt = Object.fromEntries(used.map(({ location, capturedAt }) => [location, capturedAt]));
  if (!input.prices) return { connected: false, reason: PRICES_MISSING, capturedAt };
  const houses = reachableHouses(input.faction);
  const { realmInFile, dataAsOf } = realmData(input.prices, input.realm, houses);
  const market = { realm: input.realm.trim(), houses, faction: input.faction ?? null, dataAsOf, realmInFile, source: "Everloot prices file on this computer" };
  const priced = [];
  const unpriced: number[] = [];
  for (const [itemId, { bags, bank }] of counts) {
    const quotes = houseQuotes(input.prices, input.realm, itemId, houses, input.now);
    const best = quotes.filter((quote) => quote.unit !== null).sort((a, b) => b.unit! - a.unit!)[0];
    if (!best) { unpriced.push(itemId); continue; }
    const count = bags + bank;
    priced.push({ itemId, count, bags, bank, best: { house: best.house, unit: best.unit!, total: best.unit! * count }, quotes });
  }
  priced.sort((a, b) => b.best.total - a.best.total || a.itemId - b.itemId);
  const shown = priced.slice(0, clampLimit(input.limit));
  return {
    connected: true,
    market,
    capturedAt,
    items: shown,
    totals: { pricedItems: priced.length, shownItems: shown.length, estimateCopper: priced.reduce((sum, item) => sum + item.best.total, 0) },
    unpriced: { items: unpriced.length, itemIds: unpriced.sort((a, b) => a - b).slice(0, 50) },
    notes: SELL_NOTES,
  };
}

export interface LearnedCraft {
  recipeId: number;
  name: string | null;
  itemId: number | null;
  minimum: number | null;
  maximum: number | null;
  reagents: { itemId: number; count: number }[] | null;
  cooldown: boolean;
  unavailable: boolean;
}

export interface CraftInput {
  crafts: readonly LearnedCraft[];
  /** Saved bags and bank, only when the player shared them; null leaves out how many crafts the stock covers. */
  stock: readonly InventoryLocation[] | null;
  /** Paid auction receipts of this character, for its own realized prices. */
  sales: readonly { itemId?: number; count: number; total: number; at: number }[];
  /** A merchant price per unit this character saw, by item. */
  vendor: (itemId: number) => number | null;
  prices: PricesFile | null;
  realm: string;
  faction: string | null | undefined;
  limit: number;
  now: Date;
}

/** For each learned craft: craft and sell the product, or sell the materials, at the character's own auction house. */
export function craftOrSell(input: CraftInput) {
  const house = input.faction === "Alliance" || input.faction === "Horde" ? input.faction : null;
  if (!house) return { connected: false, reason: "This character has no recorded faction, so its auction house is unknown. Log in with the addon enabled, then ask again." };
  if (!input.prices) return { connected: false, reason: PRICES_MISSING };
  const prices = input.prices;
  const today = utcToday(input.now);
  const cut = HOUSE_CUT[house];
  const quotes = new Map<number, ItemQuotes>();
  const quoteOf = (itemId: number) => {
    let quote = quotes.get(itemId);
    if (!quote) {
      const row = houseQuotes(prices, input.realm, itemId, [house], input.now).find(({ unit }) => unit !== null);
      const vendorUnit = input.vendor(itemId);
      quote = { ...(row ? { market: { unit: row.unit, day: row.day, ageDays: row.ageDays } } : {}), ...(vendorUnit ? { vendorUnit } : {}) };
      quotes.set(itemId, quote);
    }
    return quote;
  };
  const have = new Map<number, number>();
  for (const { location, items } of input.stock ?? []) {
    if (location !== "bags" && location !== "bank") continue;
    for (const { itemId, count } of items) have.set(itemId, (have.get(itemId) ?? 0) + count);
  }
  const since = Math.floor(input.now.getTime() / 1000) - 30 * 86_400;
  const rows = input.crafts.flatMap((craft) => {
    if (!craft.itemId || !craft.reagents?.length) return [];
    for (const { itemId } of craft.reagents) quoteOf(itemId);
    quoteOf(craft.itemId);
    const name = craft.name ?? `Recipe ${craft.recipeId}`;
    const estimate = evaluateCraft({ id: craft.recipeId, name, product: craft.itemId,
      output: { minimum: craft.minimum, maximum: craft.maximum }, reagents: craft.reagents }, quotes, { house, today });
    const productNet = estimate.gross !== null && estimate.cut !== null ? estimate.gross - estimate.cut : null;
    // Selling the materials instead: each at its own market value, after the same cut. Unknown when any has none.
    let materialsGross: number | null = 0;
    for (const { itemId, count } of craft.reagents) {
      const unit = quotes.get(itemId)?.market?.unit;
      materialsGross = typeof unit === "number" && materialsGross !== null ? materialsGross + unit * count : null;
    }
    const materialsNet = materialsGross === null ? null : Math.floor((materialsGross * (100 - cut)) / 100);
    const versusMaterials = productNet !== null && materialsNet !== null ? productNet - materialsNet : null;
    const sold = input.sales.filter((sale) => sale.itemId === craft.itemId && sale.at >= since);
    const units = sold.reduce((sum, sale) => sum + sale.count, 0);
    const covered = input.stock ? Math.min(...craft.reagents.map(({ itemId, count }) => Math.floor((have.get(itemId) ?? 0) / count))) : undefined;
    return [{
      recipeId: craft.recipeId, name, itemId: craft.itemId,
      verdict: versusMaterials === null ? "unknown" as const : versusMaterials > 0 ? "craft" as const : "sell-materials" as const,
      craftVersusMaterials: versusMaterials, productAfterCut: productNet, materialsAfterCut: materialsNet,
      buyAndCraftProfit: estimate.profit, materialsCost: estimate.cost, productUnit: estimate.value, productDay: estimate.valueDay,
      yield: estimate.yield, stale: estimate.stale, reason: versusMaterials === null ? estimate.unavailable ?? "a material has no market value" : null,
      materials: estimate.parts.map(({ itemId, count, unit, source, day }) => ({ itemId, count, unit, source, day,
        ...(input.stock ? { have: have.get(itemId) ?? 0 } : {}) })),
      ...(units ? { yourSales: { units, netPerUnit: Math.floor(sold.reduce((sum, sale) => sum + sale.total, 0) / units), days: 30 } } : {}),
      ...(covered !== undefined ? { craftsFromStock: covered } : {}),
      ...(craft.cooldown || craft.unavailable ? { limited: craft.cooldown ? "cooldown" as const : "unavailable" as const } : {}),
    }];
  });
  rows.sort((a, b) => (a.craftVersusMaterials === null ? 1 : 0) - (b.craftVersusMaterials === null ? 1 : 0)
    || (b.craftVersusMaterials ?? 0) - (a.craftVersusMaterials ?? 0) || a.name.localeCompare(b.name) || a.recipeId - b.recipeId);
  const shown = rows.slice(0, clampLimit(input.limit));
  const { dataAsOf } = realmData(prices, input.realm, [house]);
  return {
    connected: true,
    market: { realm: input.realm.trim(), house, cutPercent: cut, dataAsOf, source: "Everloot prices file on this computer" },
    recipes: shown,
    totals: {
      learned: rows.length, shown: shown.length,
      craft: rows.filter(({ verdict }) => verdict === "craft").length,
      sellMaterials: rows.filter(({ verdict }) => verdict === "sell-materials").length,
      unknown: rows.filter(({ verdict }) => verdict === "unknown").length,
    },
    notes: CRAFT_NOTES,
  };
}
