import { expect, test } from "vitest";
import { emptyMarket, houseKey, realmKey, type MarketState } from "@kb/market";
import { reachableHouses, sellAdvice } from "./assistant-sell-advice";

const now = new Date("2026-12-18T12:00:00Z");
const realm = "CAMWOW US1 Realm 4 PvP";
/** One public closed day per item: [min, market, quantity, reporters]. */
function marketOf(houses: Partial<Record<"Alliance" | "Horde" | "Neutral", Record<number, [number, number, number, number]>>>): MarketState {
  const state = emptyMarket();
  state.realms[realmKey(realm)] = { name: realm, items: {} };
  state.houses = {};
  for (const [house, items] of Object.entries(houses)) {
    state.houses[houseKey(realm, house as "Alliance")] = {
      name: realm,
      items: Object.fromEntries(Object.entries(items!).map(([id, day]) => [id, { open: {}, closed: { "2026-12-17": day } }])),
    };
  }
  return state;
}
const bags = { location: "bags" as const, capturedAt: "2026-12-18T10:00:00.000Z", items: [{ itemId: 2589, count: 20 }, { itemId: 2592, count: 4 }, { itemId: 9999, count: 1 }] };
const bank = { location: "bank" as const, capturedAt: "2026-12-17T10:00:00.000Z", items: [{ itemId: 2589, count: 5 }] };
const base = { locations: [bags, bank], realm, faction: "Horde", place: "both" as const, limit: 20, now };

test("a character sells in its own faction's house and the neutral one", () => {
  expect(reachableHouses("Horde")).toEqual(["Horde", "Neutral"]);
  expect(reachableHouses("alliance")).toEqual(["Alliance", "Neutral"]);
  expect(reachableHouses(null)).toEqual(["Alliance", "Horde", "Neutral"]);
});

test("saved stock is ranked by its best reachable value; the other faction's house never counts", () => {
  const market = marketOf({
    Horde: { 2589: [40, 50, 120, 4], 2592: [90, 100, 30, 3] },
    Neutral: { 2589: [60, 70, 40, 3] },
    // Higher, but a Horde character cannot sell there.
    Alliance: { 2589: [400, 500, 80, 5] },
  });
  const advice = sellAdvice({ ...base, market: { state: market, dataAsOf: "2026-12-18T11:00:00.000Z" } });
  expect(advice.connected).toBe(true);
  if (!advice.connected || !("totals" in advice)) throw new Error("expected priced advice");
  expect(advice.market).toMatchObject({ realm, houses: ["Horde", "Neutral"], dataAsOf: "2026-12-18T11:00:00.000Z" });
  expect(advice.capturedAt).toEqual({ bags: bags.capturedAt, bank: bank.capturedAt });
  expect(advice.items.map(({ itemId, count, best }) => [itemId, count, best.house, best.unit, best.total])).toEqual([
    [2589, 25, "Neutral", 70, 1750],
    [2592, 4, "Horde", 100, 400],
  ]);
  expect(advice.items[0]).toMatchObject({ bags: 20, bank: 5 });
  expect(advice.items[0].quotes.map(({ house, listed, reporters, day }) => [house, listed, reporters, day])).toEqual([
    ["Horde", 120, 4, "2026-12-17"], ["Neutral", 40, 3, "2026-12-17"],
  ]);
  expect(advice.totals).toEqual({ pricedItems: 2, shownItems: 2, estimateCopper: 2150 });
  // No public value: counted, never valued as zero.
  expect(advice.unpriced).toEqual({ items: 1, itemIds: [9999] });
});

test("one location can be valued alone, and the list respects its limit", () => {
  const market = marketOf({ Horde: { 2589: [40, 50, 120, 4], 2592: [90, 100, 30, 3] } });
  const bank = sellAdvice({ ...base, place: "bank", market: { state: market, dataAsOf: null } });
  if (!bank.connected || !("totals" in bank)) throw new Error("expected priced advice");
  expect(bank.items.map(({ itemId, count }) => [itemId, count])).toEqual([[2589, 5]]);
  expect(bank.capturedAt).toEqual({ bank: "2026-12-17T10:00:00.000Z" });
  const top = sellAdvice({ ...base, limit: 1, market: { state: market, dataAsOf: null } });
  if (!top.connected || !("totals" in top)) throw new Error("expected priced advice");
  expect(top.items).toHaveLength(1);
  expect(top.totals?.pricedItems).toBe(2);
});

test("an unknown realm or a missing market reads nothing instead of zero", () => {
  const market = marketOf({ Horde: { 2589: [40, 50, 120, 4] } });
  const elsewhere = sellAdvice({ ...base, realm: "Nowhere Realm", market: { state: market, dataAsOf: null } });
  expect(elsewhere).toMatchObject({ connected: true, items: [], market: { realmStatus: "unknown" }, unpriced: { items: 3 } });
  expect(sellAdvice({ ...base, market: null })).toMatchObject({ connected: false, reason: expect.stringContaining("unrecorded, not zero") });
});

test("a thin or stale item has no market value, so it is listed as unpriced", () => {
  const market = marketOf({ Horde: { 2589: [40, 50, 3, 3] } });
  const thin = sellAdvice({ ...base, market: { state: market, dataAsOf: null } });
  if (!thin.connected || !("totals" in thin)) throw new Error("expected priced advice");
  expect(thin.items).toEqual([]);
  expect(thin.unpriced.itemIds).toEqual([2589, 2592, 9999]);
});
