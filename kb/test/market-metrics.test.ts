import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { THIN_UNITS, emptyMarket, foldMarket, type MarketState, type MarketValue, type PublicDay } from "../src/market.js";
import {
  DEALS_FLOOR, DEALS_UNDER, STALE_DAYS, dealOf, economySummary, houseDeals, itemRange7d, range7d,
} from "../src/market-metrics.js";

const NOW = new Date("2026-10-20T12:00:00Z");
const DAY_MS = 86_400_000;
const ago = (n: number) => new Date(NOW.getTime() - n * DAY_MS).toISOString().slice(0, 10);

const value = (market: number | null, extra: Partial<MarketValue> = {}): MarketValue => ({
  itemId: 2589, market, min: 0, historical: market ?? 0, quantity: 20, day: ago(0), ageDays: 0, reporters: 3, thin: false, ...extra,
});

// ---- Deals ----

test("exactly 40% under with exactly 10s saved after the cut is a deal", () => {
  // Neutral house, 15% cut: floor(4000 × 0.85) - 2400 = 1000.
  expect(dealOf(2400, value(4000), "Neutral", NOW)).toEqual({
    itemId: 2589, min: 2400, market: 4000, discount: 0.4, save: 1000, reporters: 3, day: ago(0),
  });
});

test("39% under is not a deal, however much it saves", () => {
  expect(dealOf(6100, value(10_000), "Horde", NOW)).toBeNull();
  expect(dealOf(6000, value(10_000), "Horde", NOW)).toMatchObject({ discount: 0.4, save: 3500 });
});

test("50% under that saves under 10s after the cut is not a deal", () => {
  // floor(1800 × 0.95) - 900 = 810.
  expect(dealOf(900, value(1800), "Alliance", NOW)).toBeNull();
});

test("the neutral house takes 15%, the faction houses 5%", () => {
  // 40% under a 30s value: a faction house saves floor(2850) - 1800 = 1050, the neutral house floor(2550) - 1800 = 750.
  expect(dealOf(1800, value(3000), "Horde", NOW)).toMatchObject({ save: 1050 });
  expect(dealOf(1800, value(3000), "Alliance", NOW)).toMatchObject({ save: 1050 });
  expect(dealOf(1800, value(3000), "Neutral", NOW)).toBeNull();
});

test("a missing, thin or stale market value is skipped", () => {
  const deal = (v: MarketValue | null) => dealOf(1000, v, "Horde", NOW);
  expect(deal(value(10_000))).not.toBeNull();
  expect(deal(null)).toBeNull();
  expect(deal(value(null))).toBeNull();
  expect(deal(value(10_000, { quantity: THIN_UNITS }))).toBeNull();
  expect(deal(value(10_000, { quantity: THIN_UNITS + 1 }))).not.toBeNull();
  expect(deal(value(10_000, { day: ago(STALE_DAYS) }))).not.toBeNull();
  expect(deal(value(10_000, { day: ago(STALE_DAYS + 1) }))).toBeNull();
  // A day after today is a client clock, not a fresh price.
  expect(deal(value(10_000, { day: ago(-1) }))).toBeNull();
  expect(dealOf(0, value(10_000), "Horde", NOW)).toBeNull();
});

test("the thresholds match the addon's", () => {
  const market = readFileSync(new URL("../../addon/modules/auctionmarket.lua", import.meta.url), "utf8");
  const prices = readFileSync(new URL("../../addon/modules/prices.lua", import.meta.url), "utf8");
  const constant = (lua: string, name: string) => Number(new RegExp(`^${name.replace(".", "\\.")}\\s*=\\s*([\\d.]+)`, "m").exec(lua)?.[1]);
  expect(constant(market, "M.DEALS_UNDER")).toBe(DEALS_UNDER);
  expect(constant(market, "M.DEALS_FLOOR")).toBe(DEALS_FLOOR);
  expect(constant(prices, "E.STALE_DAYS")).toBe(STALE_DAYS);
  expect(constant(prices, "E.THIN_UNITS")).toBe(THIN_UNITS);
});

// ---- Folded fixtures: three installs per item and day make the day public ----

type Row = { item: number; min: number; market: number; quantity: number };

/** Folds days oldest first, each on its own day, as the cron would have. */
function fold(days: Array<[daysAgo: number, rows: Row[]]>, house = "Horde"): MarketState {
  let state = emptyMarket();
  for (const [n, rows] of [...days].sort((a, b) => b[0] - a[0])) {
    const at = new Date(NOW.getTime() - n * DAY_MS);
    const scans = ["install-a", "install-b", "install-c"].map((installId) => ({
      kind: "auction_snapshot", installId, capturedAt: `${ago(n)}T10:00:00Z`, realm: "Forever", house,
      items: rows.map((r) => [r.item, 3, r.quantity, r.min, r.market]),
    }));
    state = foldMarket(state, scans, at);
  }
  return state;
}

test("houseDeals lists the house's deals, deepest discount first, from the newest day's minimum or a fresher one", () => {
  const state = fold([
    [3, [{ item: 1, min: 9000, market: 10_000, quantity: 40 }, { item: 2, min: 9000, market: 10_000, quantity: 40 }]],
    [0, [{ item: 1, min: 5000, market: 10_000, quantity: 40 }, { item: 2, min: 3000, market: 10_000, quantity: 40 }, { item: 3, min: 9900, market: 10_000, quantity: 40 }]],
  ]);
  expect(houseDeals(state, "Forever", "Horde", NOW).map((d) => [d.itemId, d.min])).toEqual([[2, 3000], [1, 5000]]);
  expect(houseDeals(state, "Forever", "Horde", NOW, new Map([[3, 1000]])).map((d) => d.itemId)).toEqual([3]);
  // Another house has its own values: none here.
  expect(houseDeals(state, "Forever", "Alliance", NOW)).toEqual([]);
});

// ---- Economy ----

test("listed gold is the sum of market value × units listed, worked by hand", () => {
  const state = fold([[0, [{ item: 1, min: 100, market: 200, quantity: 50 }, { item: 2, min: 1000, market: 1500, quantity: 10 }]]]);
  // 200 × 50 + 1500 × 10 = 25,000 copper.
  expect(economySummary(state, "Forever", "Horde", NOW)).toEqual({ items: 2, listedGold: 25_000, weekOverWeek: null });
});

test("week over week is null without a full prior week", () => {
  const item = (market: number) => [{ item: 1, min: market - 10, market, quantity: 50 }];
  expect(economySummary(fold([[0, item(200)]]), "Forever", "Horde", NOW).weekOverWeek).toBeNull();
  // Stored days start inside the prior week: it is not full.
  expect(economySummary(fold([[10, item(100)], [0, item(200)]]), "Forever", "Horde", NOW).weekOverWeek).toBeNull();
  // The history reaches back far enough but nothing was scanned this week.
  expect(economySummary(fold([[13, item(100)], [8, item(100)]]), "Forever", "Horde", NOW).weekOverWeek).toBeNull();
});

test("week over week rises and falls with the listed gold", () => {
  const item = (market: number) => [{ item: 1, min: market - 10, market, quantity: 50 }];
  const rising = economySummary(fold([[13, item(100)], [9, item(100)], [2, item(200)], [0, item(200)]]), "Forever", "Horde", NOW);
  expect(rising.weekOverWeek).toEqual({ thisWeek: 10_000, lastWeek: 5000, change: 1, direction: "up" });
  const falling = economySummary(fold([[13, item(200)], [0, item(100)]]), "Forever", "Horde", NOW);
  expect(falling.weekOverWeek).toEqual({ thisWeek: 5000, lastWeek: 10_000, change: -0.5, direction: "down" });
  expect(economySummary(fold([[13, item(100)], [0, item(100)]]), "Forever", "Horde", NOW).weekOverWeek?.direction).toBe("flat");
});

// ---- 7-day low / high ----

const point = (daysAgo: number, min: number, thin = false): PublicDay => ({
  day: ago(daysAgo), min, market: min + 10, quantity: thin ? THIN_UNITS : 40, reporters: 3, thin,
});

test("the 7-day low and high are the lowest and highest daily minimum", () => {
  expect(range7d([point(6, 300), point(4, 100), point(1, 500), point(0, 200)], NOW)).toEqual({
    low: 100, lowDay: ago(4), high: 500, highDay: ago(1), days: 4,
  });
});

test("thin days and days older than 7 stay out", () => {
  expect(range7d([point(7, 1), point(9, 9999), point(3, 1, true), point(2, 400), point(0, 600)], NOW)).toEqual({
    low: 400, lowDay: ago(2), high: 600, highDay: ago(0), days: 2,
  });
});

test("fewer than 2 days give null", () => {
  expect(range7d([], NOW)).toBeNull();
  expect(range7d([point(0, 100)], NOW)).toBeNull();
  expect(range7d([point(0, 100), point(1, 50, true), point(8, 70)], NOW)).toBeNull();
});

test("itemRange7d reads an item's public days in one house", () => {
  const state = fold([
    [5, [{ item: 1, min: 120, market: 150, quantity: 40 }]],
    [0, [{ item: 1, min: 90, market: 150, quantity: 40 }]],
  ]);
  expect(itemRange7d(state, "Forever", 1, NOW, "Horde")).toEqual({ low: 90, lowDay: ago(0), high: 120, highDay: ago(5), days: 2 });
  expect(itemRange7d(state, "Forever", 1, NOW, "Alliance")).toBeNull();
});

test("the module reads only the player market: no other price source is imported", () => {
  const source = readFileSync(new URL("../src/market-metrics.ts", import.meta.url), "utf8");
  const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
  expect(imports.length).toBeGreaterThan(0);
  for (const line of imports) expect(line).toMatch(/from "(@everloot\/protocol|\.\/auction-fees\.js|\.\/market\.js)"/);
  expect(imports.join("\n")).not.toMatch(/ahledger|blizzard/i);
});
