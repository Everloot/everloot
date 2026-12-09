import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { armoryCharacter } from "@/lib/armory.fixture";
import { createMemoryArmoryStore, type MemoryArmoryStore } from "@/lib/armory-store";
import type { ItemTip } from "@/lib/game-assets";

const state = vi.hoisted(() => ({
  store: null as MemoryArmoryStore | null,
  levels: vi.fn(),
  tips: vi.fn(),
  facts: vi.fn(),
  names: vi.fn(),
}));
vi.mock("@/lib/armory-store", async (original) => ({ ...await original<typeof import("@/lib/armory-store")>(), armoryStore: () => state.store }));
vi.mock("@/lib/game-assets", async (original) => ({
  ...await original<typeof import("@/lib/game-assets")>(),
  loadSiteAssets: async () => null,
  loadItemLevels: state.levels,
  loadItemTips: state.tips,
}));
vi.mock("@/lib/shown-item-names", () => ({ loadShownNames: state.names }));
vi.mock("@/lib/rollup-compute", async (original) => ({
  ...await original<typeof import("@/lib/rollup-compute")>(), loadReportedItemFacts: state.facts,
}));
vi.mock("@/app/tools/item-compare/gear-acquisition", () => ({
  GearAcquisition: ({ itemId, path }: { itemId: number; path: string }) => <div data-acquisition={itemId} data-path={path} />,
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, useRouter: () => ({ push: () => {} }) }));

import Page, { metadata } from "./page";

const PATH = "/armory/us/ember-vale/gear";
const FETCHED_AT = "2026-12-08T20:05:27.000Z";
// Same tooltip lines as the verified public Fire Mage snapshot, with a synthetic character identity.
const mage = armoryCharacter({
  slug: "ember-vale", region: "us", name: "Ember", surname: "Vale", class: "Mage", classId: 8, level: 60, fetchedAt: FETCHED_AT,
  equipment: [{ itemId: 22267, slot: "HEAD", name: "Spellweaver's Turban", level: null, quality: "Rare", inventoryType: "HEAD",
    tip: { slot: "Head", kind: "Cloth", armor: 73, bonus_stats: ["+10 Hit", "+33 Spell Power", "+13 Spirit"] } }],
});
const circlet: ItemTip = {
  name: "Dreamweave Circlet", color: "#ffffff", quality: "Rare", lines: ["Item Level 50", "+[?] Intellect"],
  icon: null, label: "Game files · build 1.60.1.71309", partial: true, why: [], level: 50, required: 45, binding: 1,
};
// Synthetic level-60 Priest. 4320 is cloth boots and 20048 plate boots in the game files' item taxonomy.
const priest = armoryCharacter({
  slug: "dawn-ash", region: "us", name: "Dawn", surname: "Ash", class: "Priest", classId: 5, level: 60, fetchedAt: FETCHED_AT,
  equipment: [
    { itemId: 2569, slot: "FEET", name: "Linen Boots", level: null, quality: "Uncommon", inventoryType: "FEET", tip: { slot: "Feet", kind: "Cloth", armor: 20 } },
    { itemId: 18723, slot: "NECK", name: "Animated Chain Necklace", level: null, quality: "Rare", inventoryType: "NECK" },
  ],
});
const params = Promise.resolve({ region: "us", slug: "ember-vale" });
const render = async (query: Record<string, string> = { slot: "head" }, slug = "ember-vale") =>
  renderToStaticMarkup(await Page({ params: slug === "ember-vale" ? params : Promise.resolve({ region: "us", slug }), searchParams: Promise.resolve(query) }));
const BOOTS = new Map([[4320, "Cloth Boots of Testing"], [20048, "Plate Greaves of Testing"]]);
const priestNames = () => state.names.mockResolvedValue({
  facts: { names: [], rates: [], npcs: [], unreachable: false },
  agreed: BOOTS, matched: null, showsTip: (id: number) => BOOTS.has(id),
});

beforeEach(() => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  state.store = createMemoryArmoryStore(() => new Date("2026-12-09T04:00:00Z"));
  state.store.putCharacter(mage);
  state.store.putCharacter(priest);
  state.names.mockReset().mockResolvedValue({
    facts: { names: [], rates: [], npcs: [], unreachable: false },
    agreed: new Map([[10041, "Dreamweave Circlet"], [16846, "Giantstalker’s Helmet"]]),
    matched: null, showsTip: (id: number) => id === 10041 || id === 16846,
  });
  state.levels.mockReset().mockResolvedValue(new Map([[10041, { required: 45 }]]));
  state.tips.mockReset().mockResolvedValue(new Map([[10041, circlet]]));
  state.facts.mockReset().mockResolvedValue({
    shown: [{ fact: "intellect", value: 10, build: "1.60.1.71309", reporters: 3, lastSeen: null }],
    contested: [], unreachable: false,
  });
});
afterEach(() => vi.unstubAllEnvs());

test("pairs the stored Armory tooltip and a separately sourced alternative without using a typed worn ID", async () => {
  const html = await render({ slot: "head", a: "16846", b: "10041", q: "circlet" });
  expect(html).toContain("Spellweaver&#x27;s Turban");
  expect(html).toContain("73 Armor");
  expect(html).toContain("+10 Hit");
  expect(html).toContain("+33 Spell Power");
  expect(html).toContain("From Blizzard&#x27;s API");
  expect(html).toContain("Data from Blizzard Entertainment");
  expect(html).toContain(FETCHED_AT);
  expect(html).toContain("Dreamweave Circlet");
  expect(html).toContain("+10 Intellect");
  expect(html).toContain("build 1.60.1.71309");
  expect(html).toContain(`data-acquisition="10041" data-path="${PATH}"`);
  expect(html).toContain(`href="${PATH}?slot=head&amp;b=10041&amp;q=circlet"`);
  expect(html).not.toContain("Giantstalker");
  expect(html).not.toContain("B - A");
  expect(metadata.robots).toMatchObject({ index: false });
});

test("hiding the public character makes the same URL a 404 before any item data is read", async () => {
  expect(await render()).toContain("Spellweaver&#x27;s Turban");
  await state.store!.hide("us", "ember-vale");
  state.names.mockClear();
  state.levels.mockClear();
  state.tips.mockClear();
  await expect(render({ slot: "head", b: "10041" })).rejects.toThrow("NEXT_NOT_FOUND");
  expect(state.names).not.toHaveBeenCalled();
  expect(state.levels).not.toHaveBeenCalled();
  expect(state.tips).not.toHaveBeenCalled();
});

test("requires an eligible stored Mage and does not read an ineligible candidate from a direct URL", async () => {
  const html = await render({ slot: "head", b: "16846" });
  expect(html).toContain("Choose an eligible item from the results.");
  expect(html).not.toContain("Giantstalker");
  expect(state.tips).not.toHaveBeenCalled();
  expect(state.facts).not.toHaveBeenCalled();
  state.store!.putCharacter({ ...mage, level: 59 });
  await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
});

test("an independently withheld candidate cannot borrow visibility from the equipped Armory item", async () => {
  state.names.mockResolvedValueOnce({ facts: { rates: [] }, agreed: new Map([[10041, "Dreamweave Circlet"]]), matched: null, showsTip: () => false });
  const html = await render({ slot: "head", b: "10041" });
  expect(html).toContain("Spellweaver&#x27;s Turban");
  expect(html).not.toContain("Dreamweave Circlet");
  expect(state.levels).not.toHaveBeenCalled();
  expect(state.tips).not.toHaveBeenCalled();
  expect(state.facts).not.toHaveBeenCalled();
});

test("a level-60 Priest gets cloth boots, not plate, as alternatives to the equipped boots", async () => {
  priestNames();
  state.levels.mockResolvedValue(new Map([[4320, { required: 50 }], [20048, { required: 55 }]]));
  const html = await render({ slot: "feet", q: "testing" }, "dawn-ash");
  expect(html).toContain("Linen Boots");
  expect(html).toContain("20 Armor");
  expect(html).toContain("From Blizzard&#x27;s API");
  expect(html).toContain("Results use Priest class and level requirements");
  expect(html).toContain("Search boots by name");
  expect(html).toContain('href="/armory/us/dawn-ash/gear?slot=feet&amp;b=4320&amp;q=testing"');
  expect(html).not.toContain("Plate Greaves of Testing");
  // A plate item typed into the address is not read either.
  const direct = await render({ slot: "feet", b: "20048" }, "dawn-ash");
  expect(direct).toContain("Choose an eligible item from the results.");
  expect(state.tips).not.toHaveBeenCalled();
  // The same search as a Warrior offers the plate boots.
  state.store!.putCharacter({ ...priest, class: "Warrior", classId: 1 });
  expect(await render({ slot: "feet", q: "testing" }, "dawn-ash")).toContain("Plate Greaves of Testing");
});

test("hiding the character makes a non-head slot a 404 before any item data is read", async () => {
  priestNames();
  expect(await render({ slot: "feet" }, "dawn-ash")).toContain("Linen Boots");
  await state.store!.hide("us", "dawn-ash");
  state.names.mockClear();
  state.levels.mockClear();
  state.tips.mockClear();
  await expect(render({ slot: "feet", b: "4320" }, "dawn-ash")).rejects.toThrow("NEXT_NOT_FOUND");
  expect(state.names).not.toHaveBeenCalled();
  expect(state.levels).not.toHaveBeenCalled();
  expect(state.tips).not.toHaveBeenCalled();
});

test("a missing, unsupported or empty slot shows the equipped slots to choose from and reads no item data", async () => {
  for (const slot of [undefined, "neck", "finger_1", "main_hand", "chest", "nonsense"]) {
    const html = await render(slot === undefined ? {} : { slot, b: "4320" }, "dawn-ash");
    expect(html, slot).toContain('href="/armory/us/dawn-ash/gear?slot=feet"');
    expect(html, slot).not.toContain("slot=neck");
    expect(html, slot).toContain("Feet · Linen Boots");
    expect(html, slot).not.toContain("20 Armor");
    if (slot) expect(html, slot).toContain("Gear alternatives cover equipped armor");
  }
  expect(state.names).not.toHaveBeenCalled();
  expect(state.levels).not.toHaveBeenCalled();
  expect(state.tips).not.toHaveBeenCalled();
});
