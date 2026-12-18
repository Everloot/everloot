import { describe, expect, test } from "vitest";
import { CRAFT_GAP_BAR, CRAFT_SIGN_BAR, PRICE_GAP_BAR, marginAgreement, marginCall, median, passes, priceAgreement } from "../src/market-compare.js";

// Every number here is invented.
const prices = (entries: [number, number][]) => new Map(entries);
const margins = (entries: [number, number][]) => new Map(entries.map(([id, profit]) => [id, { profit }]));
const refs = (entries: [number, number, number][]) => new Map(entries.map(([id, profit, price]) => [id, { profit, price }]));

test("median takes the middle value, or the mean of the middle two", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 3, 2])).toBe(2.5);
});

describe("priceAgreement", () => {
  test("equal maps score no gap", () => {
    const same = prices([[1, 100], [2, 250], [3, 4000]]);
    expect(priceAgreement(same, new Map(same))).toEqual({ itemsCompared: 3, medianGap: 0 });
  });

  test("items on one side only are left out", () => {
    const score = priceAgreement(prices([[1, 110], [2, 999], [3, 50]]), prices([[1, 100], [4, 7], [3, 50]]));
    expect(score).toEqual({ itemsCompared: 2, medianGap: 0.05 });
  });

  test("a price of zero on the other side, or a broken figure, is not compared", () => {
    expect(priceAgreement(prices([[1, 10], [2, Number.NaN], [3, -5]]), prices([[1, 0], [2, 10], [3, 10]])))
      .toEqual({ itemsCompared: 0, reason: "no item is priced on both sides" });
  });

  test("no overlap gives no score and says why", () => {
    expect(priceAgreement(prices([[1, 10]]), prices([[2, 10]]))).toEqual({ itemsCompared: 0, reason: "no item is priced on both sides" });
    expect(priceAgreement(new Map(), prices([[2, 10]]))).toEqual({ itemsCompared: 0, reason: "one side prices no items" });
  });

  test("passes at the bar and fails just past it", () => {
    const at = priceAgreement(prices([[1, 110]]), prices([[1, 100]]));
    expect(at).toEqual({ itemsCompared: 1, medianGap: PRICE_GAP_BAR });
    expect(passes("prices", at)).toBe(true);
    expect(passes("prices", priceAgreement(prices([[1, 1101]]), prices([[1, 1000]])))).toBe(false);
    expect(passes("prices", priceAgreement(new Map(), new Map()))).toBe(false);
  });
});

describe("marginAgreement", () => {
  test("equal maps agree on every sign with no gap", () => {
    const score = marginAgreement(margins([[10, 50], [11, -20]]), refs([[10, 50, 500], [11, -20, 300]]));
    expect(score).toEqual({ itemsCompared: 2, signAgreement: 1, medianGap: 0 });
    expect(passes("crafting", score)).toBe(true);
  });

  test("recipes on one side only are left out, and a result value of zero is not compared", () => {
    const score = marginAgreement(margins([[10, 50], [12, 9], [13, 5]]), refs([[10, 50, 500], [14, 1, 100], [13, 5, 0]]));
    expect(score).toEqual({ itemsCompared: 1, signAgreement: 1, medianGap: 0 });
  });

  test("profit, break-even and loss are three calls: break-even against a 1-copper loss disagrees", () => {
    // The case from review: break-even here, a loss of 1 there, on a 100-copper result.
    const one = marginAgreement(margins([[2, 0]]), refs([[2, -1, 100]]));
    expect(one).toEqual({ itemsCompared: 1, signAgreement: 0, medianGap: 0.01 });
    expect(passes("crafting", one)).toBe(false);
    expect(marginAgreement(margins([[2, 0]]), refs([[2, 1, 100]]))).toMatchObject({ signAgreement: 0 });

    const score = marginAgreement(margins([[1, 10], [2, 0], [3, -10], [4, 0]]), refs([[1, -10, 100], [2, -1, 100], [3, -10, 100], [4, 0, 100]]));
    expect(score).toEqual({ itemsCompared: 4, signAgreement: 0.5, medianGap: 0.005 });
    expect(passes("crafting", score)).toBe(false);
  });

  test("marginCall names each call", () => {
    expect([5, 0, -0, -5].map(marginCall)).toEqual([1, 0, 0, -1]);
  });

  test("no overlap gives no score and says why", () => {
    expect(marginAgreement(margins([[1, 10]]), refs([[2, 10, 100]]))).toEqual({ itemsCompared: 0, reason: "no recipe is priced on both sides" });
    expect(marginAgreement(margins([[1, 10]]), new Map())).toEqual({ itemsCompared: 0, reason: "one side prices no recipes" });
    expect(passes("crafting", marginAgreement(new Map(), new Map()))).toBe(false);
  });

  test("passes at both bars and fails just past either", () => {
    // 17 of 20 agree (0.85): the last 3 are a gain here and break-even there. Every gap is 15 on 100 (0.15).
    const ours = margins(Array.from({ length: 20 }, (_, i): [number, number] => [i, i < 17 ? 30 : 15]));
    const theirs = refs(Array.from({ length: 20 }, (_, i): [number, number, number] => [i, i < 17 ? 15 : 0, 100]));
    const at = marginAgreement(ours, theirs);
    expect(at).toEqual({ itemsCompared: 20, signAgreement: CRAFT_SIGN_BAR, medianGap: CRAFT_GAP_BAR });
    expect(passes("crafting", at)).toBe(true);

    // 16 of 20 agree: recipe 16 is now break-even here and a gain there. Under the sign bar.
    const fewer = margins(Array.from({ length: 20 }, (_, i): [number, number] => [i, i < 16 ? 30 : i === 16 ? 0 : 15]));
    expect(passes("crafting", marginAgreement(fewer, theirs))).toBe(false);

    // Every sign agrees, but the gap is 16 of 100: over the gap bar.
    const wider = margins(Array.from({ length: 20 }, (_, i): [number, number] => [i, i < 17 ? 31 : 16]));
    const over = marginAgreement(wider, theirs);
    expect(over).toMatchObject({ signAgreement: CRAFT_SIGN_BAR, medianGap: 0.16 });
    expect(passes("crafting", over)).toBe(false);
  });
});
