import { expect, test } from "vitest";
import { itemFactsFromRecords, lootWindowsFromRecords, rollupDrops } from "../src/drop-rollup.js";
import { handleItemPage } from "../src/item-page.js";

test("loot and item_seen records become the same item page the site renders", () => {
  const loot = (installId: string) => ({
    kind: "loot",
    sourceEvidence: "loot-api",
    installId,
    sourceNpcId: 456,
    items: [{ itemId: 1234, count: 1 }],
  });
  const seen = (installId: string) => ({ kind: "item_seen", installId, itemId: 1234, name: "Peacebloom" });
  const facts = itemFactsFromRecords([loot("a"), loot("b"), loot("c"), seen("a"), seen("b"), seen("c"), { kind: "loot" }]);
  expect(facts.rates[0]).toMatchObject({ itemId: 1234, kills: 3, drops: 3, reporters: 3, public: true });
  const text = handleItemPage({ itemId: 1234 }, facts);
  expect(text).toContain("Peacebloom");
  expect(text).toContain("100.0%");
  expect(text).toContain("NPC 456");
});

test("kills that dropped no item are a measured zero once 3 installs agree", () => {
  const empty = (installId: string) => ({ installId, sourceNpcId: 7, items: [] as { itemId: number; count: number }[] });
  const { rates, measuredZeros } = rollupDrops([empty("a"), empty("b"), empty("c"), empty("a")]);
  expect(rates).toHaveLength(0);
  expect(measuredZeros).toEqual([{ sourceNpcId: 7, kills: 4, reporters: 3, tier: "confirmed", public: true }]);
});

test("an empty window still counts in the kills of an item that did drop", () => {
  const { rates, measuredZeros } = rollupDrops([
    { installId: "a", sourceNpcId: 7, items: [{ itemId: 11, count: 1 }] },
    { installId: "b", sourceNpcId: 7, items: [] },
    { installId: "c", sourceNpcId: 7, items: [{ itemId: 11, count: 1 }] },
  ]);
  expect(measuredZeros).toHaveLength(0);
  expect(rates[0]).toMatchObject({ itemId: 11, kills: 3, drops: 2, reporters: 3, public: true });
});

test("empty-window rows add windows to the source and lower the rate; nothing else they claim counts", () => {
  const hit = (installId: string) => ({ kind: "loot", sourceEvidence: "loot-api", lootType: "kill", installId, sourceNpcId: 7, items: [{ itemId: 11, count: 1 }] });
  const empty = (installId: string) => ({ kind: "loot", sourceEvidence: "empty-window", lootType: "kill", installId, sourceNpcId: 7, items: [] });
  const records = [
    hit("a"), hit("b"), hit("c"), empty("a"), empty("b"), empty("c"), empty("c"), empty("a"),
    // Refused by the protocol; the rollup ignores them too rather than count a guessed source.
    { ...empty("a"), items: [{ itemId: 11, count: 1 }] },
    { ...empty("b"), copper: 40 },
    { ...empty("c"), lootType: "skinning" },
    { kind: "loot", installId: "a", sourceNpcId: 7, items: [] },
  ];
  expect(lootWindowsFromRecords(records)).toHaveLength(8);
  const { rates, measuredZeros } = rollupDrops(lootWindowsFromRecords(records));
  expect(measuredZeros).toHaveLength(0);
  expect(rates).toEqual([expect.objectContaining({ sourceNpcId: 7, itemId: 11, kills: 8, drops: 3, reporters: 3, public: true })]);
  expect(rates[0]!.rate).toBeCloseTo(3 / 8);
});

test("two installs do not publish a zero, and an object with no item is the same zero", () => {
  const quiet = rollupDrops([
    { installId: "a", sourceNpcId: 7, items: [] },
    { installId: "b", sourceNpcId: 7, items: [] },
  ]);
  expect(quiet.measuredZeros[0]).toMatchObject({ kills: 2, reporters: 2, public: false });
  const chest = rollupDrops([
    { installId: "a", sourceObjectId: 900, items: [] },
    { installId: "b", sourceObjectId: 900, items: [] },
    { installId: "c", sourceObjectId: 900, items: [] },
  ]);
  expect(chest.measuredZeros[0]).toMatchObject({ sourceObjectId: 900, kills: 3, public: true });
});

test("loot from an object (a chest, a node) is a kill too", () => {
  const open = (installId: string) => ({ kind: "loot", sourceEvidence: "loot-api", installId, sourceObjectId: 900, items: [{ itemId: 77, count: 2 }] });
  const facts = itemFactsFromRecords([open("a"), open("b"), open("c")]);
  expect(facts.rates).toHaveLength(1);
  expect(facts.rates[0]).toMatchObject({ sourceObjectId: 900, itemId: 77, kills: 3, drops: 3, reporters: 3, public: true });
});

test("typed windows: pick-pocket, skinning, disenchant and container windows stay out of the kill table", () => {
  const win = (installId: string, extra: Record<string, unknown>) => ({ kind: "loot", sourceEvidence: "loot-api", installId, items: [{ itemId: 77, count: 1 }], ...extra });
  const records = [
    win("a", { sourceNpcId: 5 }),
    win("b", { sourceNpcId: 5, lootType: "kill" }),
    win("c", { sourceNpcId: 5, lootType: "pickpocket", copper: 40 }),
    win("c", { sourceNpcId: 5, lootType: "skinning" }),
    win("c", { sourceItemId: 2455, lootType: "disenchant" }),
    win("c", { sourceItemId: 6, lootType: "container" }),
    win("c", { sourceObjectId: 900, lootType: "gather" }),
  ];
  expect(lootWindowsFromRecords(records)).toHaveLength(3);
  const facts = itemFactsFromRecords(records);
  expect(facts.rates.find((r) => r.sourceNpcId === 5)).toMatchObject({ kills: 2, drops: 2 });
});

test("stack units and source copper use the existing counted windows", () => {
  const result = rollupDrops(lootWindowsFromRecords([
    { kind: "loot", sourceEvidence: "loot-api", installId: "a", sourceNpcId: 7, copper: 90, items: [{ itemId: 2589, count: 2 }] },
    { kind: "loot", sourceEvidence: "empty-window", lootType: "kill", installId: "b", sourceNpcId: 7, items: [] },
    { kind: "loot", sourceEvidence: "loot-api", lootType: "skinning", installId: "c", sourceNpcId: 7, copper: 999, items: [{ itemId: 2589, count: 9 }] },
    { kind: "loot", sourceEvidence: "loot-api", installId: "c", sourceObjectId: 9, copper: 12, items: [] },
  ]));
  expect(result.rates).toEqual([{ sourceNpcId: 7, itemId: 2589, kills: 2, drops: 1, units: 2, rate: 0.5, reporters: 2, itemReporters: 1, tier: "verified", public: false }]);
  expect(result.sources).toEqual([
    { sourceNpcId: 7, kills: 2, averageCopper: 45 },
    { sourceObjectId: 9, kills: 1, averageCopper: 12 },
  ]);
});

test("duplicate stacks add units but still count only one window with the item", () => {
  const result = rollupDrops([{ installId: "a", sourceNpcId: 7, items: [{ itemId: 2589, count: 2 }, { itemId: 2589, count: 3 }, { itemId: 2589, count: -1 }] }]);
  expect(result.rates[0]).toMatchObject({ units: 5, drops: 1, kills: 1, rate: 1 });
  expect(result.sources[0]).toMatchObject({ averageCopper: 0 });
});
