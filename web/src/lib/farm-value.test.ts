import { expect, test } from "vitest";
import { farmValue, farmValuePerHour, type FarmQuote } from "./farm-value";

const loot = {
  windows: 50, reporters: 4, averageCopper: 10,
  items: [{ itemId: 1, units: 25 }, { itemId: 2, units: 10 }],
};
const quote: FarmQuote = { unit: 100, quantity: 20, day: "2026-12-12", reporters: 3, ageDays: 1, change1d: null };
const vendors = new Map([[1, 20], [2, 30]]);

test("uses stack yields, counts coin once and compares vendor with after-cut auction value", () => {
  const value = farmValue(loot, new Map([[1, quote]]), vendors);

  expect(value).toMatchObject({ coin: 1000, vendor: 2600, potential: 6350, quoted: 1, unvalued: 0 });
  expect(value?.items[0]).toMatchObject({ itemId: 1, units: 50, vendor: 1000, auction: 4750 });
});

test("keeps stale, thin and missing quotes out of the potential total", () => {
  const unusable = [[undefined, "Unrecorded"], [{ ...quote, ageDays: 3 }, "Stale quote"], [{ ...quote, quantity: 5 }, "Thin market"]] as const;
  for (const [missing, status] of unusable) {
    const value = farmValue(loot, new Map(missing ? [[1, missing]] : []), new Map([[2, 30]]));
    expect(value).toMatchObject({ vendor: 1600, potential: null, quoted: 0, unvalued: 1 });
    expect(value?.items.find((item) => item.itemId === 1)?.quoteStatus).toBe(status);
  }
});

test("requires corroboration and enough windows and scales only priced projections with a valid pace", () => {
  expect(farmValue({ ...loot, windows: 49 }, new Map(), vendors)).toBeNull();
  expect(farmValue({ ...loot, reporters: 2 }, new Map(), vendors)).toBeNull();
  expect(farmValuePerHour(6350, 40, 60)).toEqual([2540, 3810]);
  expect(farmValuePerHour(null, 40, 60)).toBeNull();
  expect(farmValuePerHour(6350, 60, 40)).toBeNull();
});
