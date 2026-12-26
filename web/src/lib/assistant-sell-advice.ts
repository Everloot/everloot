import { AUCTION_HOUSES, type AuctionHouse } from "@everloot/protocol";
import { itemMarket, lookupRealm, realmLookupFields, realmName, resolveRealm, type MarketState } from "@kb/market";
import type { LocationCapture } from "./character-inventory-contract";

/**
 * What the approved character could sell from its saved bags and bank, valued from the public full-scan market on its
 * own realm. Only public auction values are used: no game-file facts (sell price, binding), which the MCP may not
 * read (docs/DATA_POLICY.md). Values are medians of public scan days; nothing here estimates sales or volume.
 */
export type SellPlace = "bags" | "bank" | "both";
export const SELL_ADVICE_LIMIT = 50;

export interface SellAdviceInput {
  locations: readonly LocationCapture[];
  market: { state: MarketState; dataAsOf: string | null } | null;
  /** The realm to value on: the character's own unless the caller chose one. */
  realm: string;
  /** The character's faction, which decides the houses it can sell in. */
  faction: string | null;
  place: SellPlace;
  limit: number;
  now: Date;
}

interface HouseQuote {
  house: AuctionHouse;
  /** Market value per unit in copper, or null when no solid public day falls in the last 14 (only the minimum is known). */
  unit: number | null;
  min: number;
  /** Units listed on the newest public scan day: a listing count, not sales. */
  listed: number;
  day: string;
  ageDays: number;
  reporters: number;
  thin: boolean;
}

export const SELL_NOTES = [
  "Values are medians of public full-scan days on this realm, per unit in copper, before the auction house cut and deposit. They are not a promise of a sale.",
  "listed is the units seen on the newest public scan day, not how many sell.",
  "Only houses this character can use are compared. A location never captured is not counted.",
];

/** The houses a character of this faction can sell in: its own and the neutral one. Unknown faction: all three. */
export function reachableHouses(faction: string | null): AuctionHouse[] {
  const own = AUCTION_HOUSES.find((house) => house !== "Neutral" && house.toLowerCase() === faction?.trim().toLowerCase());
  return own ? [own, "Neutral"] : [...AUCTION_HOUSES];
}

export function sellAdvice(input: SellAdviceInput) {
  const { locations, market, place, now } = input;
  const used = locations.filter(({ location }) => place === "both" || location === place);
  const counts = new Map<number, { bags: number; bank: number }>();
  for (const { location, items } of used) {
    for (const { itemId, count } of items) {
      const entry = counts.get(itemId) ?? { bags: 0, bank: 0 };
      entry[location] += count;
      counts.set(itemId, entry);
    }
  }
  const capturedAt = Object.fromEntries(used.map(({ location, capturedAt }) => [location, capturedAt]));
  if (!market) {
    return { connected: false as const, reason: "Market values are unavailable right now. They are unrecorded, not zero.", capturedAt };
  }
  const lookup = resolveRealm(market.state, input.realm, now);
  const realm = lookupRealm(lookup);
  const houses = reachableHouses(input.faction);
  const where = {
    realm: realm ? realmName(market.state, realm) : input.realm.trim(), ...realmLookupFields(lookup),
    houses, faction: input.faction, dataAsOf: market.dataAsOf,
  };
  if (!realm) return { connected: true as const, market: where, capturedAt, items: [], unpriced: { items: counts.size, itemIds: [] }, notes: SELL_NOTES };

  const priced = [];
  const unpriced: number[] = [];
  for (const [itemId, { bags, bank }] of counts) {
    const quotes: HouseQuote[] = houses.flatMap((house) => {
      const { value } = itemMarket(market.state, realm, itemId, now, house);
      return value ? [{
        house, unit: value.market, min: value.min, listed: value.quantity, day: value.day, ageDays: value.ageDays,
        reporters: value.reporters, thin: value.thin,
      }] : [];
    });
    const best = quotes.filter((quote) => quote.unit !== null).sort((a, b) => b.unit! - a.unit!)[0];
    if (!best) { unpriced.push(itemId); continue; }
    const count = bags + bank;
    priced.push({ itemId, count, bags, bank, best: { house: best.house, unit: best.unit!, total: best.unit! * count }, quotes });
  }
  priced.sort((a, b) => b.best.total - a.best.total || a.itemId - b.itemId);
  const shown = priced.slice(0, Math.min(Math.max(1, input.limit), SELL_ADVICE_LIMIT));
  return {
    connected: true as const,
    market: where,
    capturedAt,
    items: shown,
    totals: { pricedItems: priced.length, shownItems: shown.length, estimateCopper: priced.reduce((sum, item) => sum + item.best.total, 0) },
    // Items without a solid public value on this realm: never valued as zero.
    unpriced: { items: unpriced.length, itemIds: unpriced.sort((a, b) => a - b).slice(0, 50) },
    notes: SELL_NOTES,
  };
}
