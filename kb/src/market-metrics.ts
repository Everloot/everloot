/**
 * Market numbers built from players' own uploaded scans (#2067, part of #2065): deals, a house's economy summary and
 * an item's 7-day low and high. Pure functions over the player market rollup (kb/src/market.ts); nothing here reads
 * storage, Blizzard's auction data or any third-party price source. No page shows these yet.
 */
import type { AuctionHouse } from "@everloot/protocol";
import { auctionCut } from "./auction-fees.js";
import { THIN_UNITS, itemMarket, realmMarket, trimDays, type MarketState, type MarketValue, type PublicDay } from "./market.js";

const DAY_MS = 86_400_000;

/** A deal's cheapest buyout is at least this far under the market value: the addon's M.DEALS_UNDER (#1285). */
export const DEALS_UNDER = 0.4;
/** And saves at least this much a unit (copper) after the house's cut: the addon's M.DEALS_FLOOR, 10 silver. */
export const DEALS_FLOOR = 1000;
/** A market value whose newest public day is older than this many days is stale: the addon's E.STALE_DAYS. */
export const STALE_DAYS = 2;

const dayOf = (now: Date) => Math.floor(now.getTime() / DAY_MS);

function dayNumber(day: string): number | null {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : null;
}

export interface Deal {
  itemId: number;
  /** The cheapest buyout, copper a unit. */
  min: number;
  market: number;
  /** 1 - min / market. */
  discount: number;
  /** Copper a unit saved after the house's cut: floor(market × (1 - cut)) - min. */
  save: number;
  reporters: number;
  /** The newest public day behind the market value. */
  day: string;
}

/**
 * Whether a cheapest buyout of `min` copper a unit is a deal against `value`, the market value for the same house, as
 * the addon's M.Deals decides it: at least DEALS_UNDER under the market value and at least DEALS_FLOOR saved after the
 * house's cut. A value that is missing, thin (THIN_UNITS units or fewer), older than STALE_DAYS or dated after today
 * is skipped (null), never guessed.
 */
export function dealOf(min: number, value: MarketValue | null | undefined, house: AuctionHouse | null, now: Date): Deal | null {
  if (!value || value.market === null || value.market <= 0 || !(min > 0)) return null;
  if (value.quantity <= THIN_UNITS) return null;
  const day = dayNumber(value.day);
  const today = dayOf(now);
  if (day === null || today < day || today - day > STALE_DAYS) return null;
  if (min > value.market * (1 - DEALS_UNDER)) return null;
  const save = Math.floor(value.market * (1 - auctionCut(house))) - min;
  if (save < DEALS_FLOOR) return null;
  return { itemId: value.itemId, min, market: value.market, discount: 1 - min / value.market, save, reporters: value.reporters, day: value.day };
}

/**
 * The deals in one house of a realm, the deepest discount first. Each item's cheapest buyout is `mins[itemId]` when
 * given (a fresher scan of the same house), else the minimum of the newest public day behind its market value.
 */
export function houseDeals(state: MarketState, realm: string, house: AuctionHouse, now: Date, mins?: ReadonlyMap<number, number>): Deal[] {
  const deals: Deal[] = [];
  for (const value of realmMarket(state, realm, now, house)) {
    const min = mins ? mins.get(value.itemId) : value.min;
    const deal = min === undefined ? null : dealOf(min, value, house, now);
    if (deal) deals.push(deal);
  }
  return deals.sort((a, b) => b.discount - a.discount || a.itemId - b.itemId);
}

export interface WeekOverWeek {
  /** Mean listed gold (copper) of the days with scans in the last 7 days (today and the 6 before). */
  thisWeek: number;
  /** The same for the 7 days before those. */
  lastWeek: number;
  /** (thisWeek - lastWeek) / lastWeek. */
  change: number;
  direction: "up" | "down" | "flat";
}

export interface EconomySummary {
  /** Items with a market value in the house. */
  items: number;
  /** Copper: the sum over items of market value × units listed on the item's newest public day. */
  listedGold: number;
  /** Null unless each day of the prior week (13 to 7 days ago) has stored public data. */
  weekOverWeek: WeekOverWeek | null;
}

/**
 * One house's economy: what everything listed is worth at its typical price, and how that moved against the week
 * before. A day's listed gold is the sum over items of that day's public market value × units; outlier days the
 * market value trims are left out. The prior week (13 to 7 days ago) counts as full only when each of its 7 days has
 * stored public data, so a market that started this week, or one with a gap last week, gets null, not a jump. Both
 * weeks end today: a day ahead of the server clock stays out of the report.
 */
export function economySummary(state: MarketState, realm: string, house: AuctionHouse | null, now: Date): EconomySummary {
  const values = realmMarket(state, realm, now, house);
  let listedGold = 0;
  let items = 0;
  const today = dayOf(now);
  const daily = new Map<number, number>();
  const covered = new Set<number>();
  for (const value of values) {
    if (value.market !== null) {
      listedGold += value.market * value.quantity;
      items += 1;
    }
    // Days after today go before the trim: one could otherwise decide which earlier days it takes out.
    const points = itemMarket(state, realm, value.itemId, now, house).points.filter((p) => (dayNumber(p.day) ?? today) <= today);
    const { trimmed } = trimDays(points);
    for (const p of points) {
      const n = dayNumber(p.day);
      if (n === null) continue;
      covered.add(n);
      if (trimmed.has(p)) continue;
      daily.set(n, (daily.get(n) ?? 0) + p.market * p.quantity);
    }
  }
  return { items, listedGold, weekOverWeek: weekOverWeek(daily, covered, today) };
}

function weekOverWeek(daily: ReadonlyMap<number, number>, covered: ReadonlySet<number>, today: number): WeekOverWeek | null {
  const lastWeekStart = today - 13;
  for (let n = lastWeekStart; n <= today - 7; n += 1) if (!covered.has(n)) return null;
  const mean = (from: number, to: number) => {
    const days = [...daily].filter(([n]) => n >= from && n <= to).map(([, gold]) => gold);
    return days.length ? days.reduce((a, b) => a + b, 0) / days.length : null;
  };
  const thisWeek = mean(today - 6, today);
  const lastWeek = mean(lastWeekStart, today - 7);
  if (thisWeek === null || lastWeek === null || lastWeek <= 0) return null;
  const change = (thisWeek - lastWeek) / lastWeek;
  return { thisWeek: Math.round(thisWeek), lastWeek: Math.round(lastWeek), change, direction: change > 0 ? "up" : change < 0 ? "down" : "flat" };
}

export interface Range7d {
  /** The lowest daily minimum (copper a unit) and its day. */
  low: number;
  lowDay: string;
  /** The highest daily minimum and its day. */
  high: number;
  highDay: string;
  /** The days it rests on. */
  days: number;
}

/**
 * The lowest and highest daily minimum over the last 7 days (today and the 6 before) from an item's public days, as
 * itemMarket gives them. Thin days stay out, as they do for the market value, and so does a day ahead of the server
 * clock. Null with fewer than 2 such days.
 */
export function range7d(points: readonly PublicDay[], now: Date): Range7d | null {
  const today = dayOf(now);
  const days = points.filter((p) => {
    const n = dayNumber(p.day);
    return !p.thin && n !== null && n > today - 7 && n <= today;
  });
  if (days.length < 2) return null;
  let low = days[0]!;
  let high = days[0]!;
  for (const p of days) {
    if (p.min < low.min) low = p;
    if (p.min > high.min) high = p;
  }
  return { low: low.min, lowDay: low.day, high: high.min, highDay: high.day, days: days.length };
}

/** range7d for one item in one house of a realm (or, without `house`, its house-unknown view). */
export function itemRange7d(state: MarketState, realm: string, itemId: number, now: Date, house?: AuctionHouse | null): Range7d | null {
  return range7d(itemMarket(state, realm, itemId, now, house).points, now);
}
