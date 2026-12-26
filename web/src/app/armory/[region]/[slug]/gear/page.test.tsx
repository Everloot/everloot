// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { armoryCharacter } from "@/lib/armory.fixture";
import { createMemoryArmoryStore, type MemoryArmoryStore } from "@/lib/armory-store";
import type { ItemTip } from "@/lib/game-assets";

/** What the requirement read gives: the ones read, and the ids whose read failed. */
const requirements = (levels: Map<number, { required: number; level?: number }>, unread: readonly number[] = []) => ({ levels, unread: new Set(unread) });
const state = vi.hoisted(() => ({
  store: null as MemoryArmoryStore | null,
  levels: vi.fn(),
  tips: vi.fn(),
  facts: vi.fn(),
  names: vi.fn(),
  icons: vi.fn(),
  fileLevels: new Map<number, number>(),
  assets: null as { base: string; version: string } | null,
}));
vi.mock("@/lib/armory-store", async (original) => ({ ...await original<typeof import("@/lib/armory-store")>(), armoryStore: () => state.store }));
vi.mock("@/lib/game-assets", async (original) => ({
  ...await original<typeof import("@/lib/game-assets")>(),
  loadSiteAssets: async () => state.assets,
  readItemLevels: state.levels,
  loadItemTips: state.tips,
}));
vi.mock("@/lib/item-icons", () => ({ loadItemIcons: state.icons }));
vi.mock("@/lib/equipped-item-tips", async (original) => {
  const real = await original<typeof import("@/lib/equipped-item-tips")>();
  // The equipped item's game file level, where a test gives one: these tests have no asset files to read.
  return { ...real, loadEquippedItems: async (...args: Parameters<typeof real.loadEquippedItems>) => ({ ...await real.loadEquippedItems(null, args[1], null, args[3]), levels: state.fileLevels }) };
});
vi.mock("@/lib/shown-item-names", () => ({ loadShownNames: state.names }));
vi.mock("@/lib/rollup-compute", async (original) => ({
  ...await original<typeof import("@/lib/rollup-compute")>(), loadReportedItemFacts: state.facts,
}));
vi.mock("@/app/tools/item-compare/gear-acquisition", () => ({
  GearAcquisition: ({ itemId, path }: { itemId: number; path: string }) => <div data-acquisition={itemId} data-path={path} />,
}));
vi.mock("next/link", () => ({ default: ({ href, children, prefetch: _, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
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

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const tile = (html: string, slot: string) => doc(html).querySelector(`[data-slot-tile="${slot}"]`);
/** The candidate rows as "name | item level | against equipped", in words. */
const rows = (html: string) => [...doc(html).querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent).join(" | "));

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
  state.levels.mockReset().mockResolvedValue(requirements(new Map([[10041, { required: 45, level: 50 }]])));
  state.icons.mockReset().mockResolvedValue(new Map());
  state.assets = null;
  state.fileLevels = new Map([[22267, 61]]);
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
  state.levels.mockResolvedValue(requirements(new Map([[4320, { required: 50 }], [20048, { required: 55 }]])));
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
    expect(tile(html, "feet")?.textContent, slot).toBe("FeetLinen Boots");
    expect(html, slot).toContain('href="/armory/us/dawn-ash"');
    expect(html, slot).not.toContain("20 Armor");
    if (slot) expect(html, slot).toContain("Gear alternatives cover equipped armor");
  }
  expect(state.names).not.toHaveBeenCalled();
  expect(state.levels).not.toHaveBeenCalled();
  expect(state.tips).not.toHaveBeenCalled();
});

test("says whose gear it is, with a way back, and marks the picked slot by more than its colour", async () => {
  const html = await render({ slot: "head", b: "10041" });
  const page = doc(html);
  const back = page.querySelector(`a[href="/armory/us/ember-vale"]`)!;
  expect(back.textContent).toBe("Back to Ember Vale");
  expect(back.compareDocumentPosition(page.querySelector("h1")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(page.querySelector("[data-page-header]")!.textContent).toContain("Ember Vale · US · Mage. Compare an equipped item with another this class can wear at level 60. The list is not ranked.");
  const head = tile(html, "head")!;
  expect(head.getAttribute("aria-current")).toBe("page");
  expect(head.querySelector("svg")).not.toBeNull();
  expect(head.textContent).toBe("HeadSpellweaver's Turban");
  expect(page.querySelector("[data-picked-slot]")!.textContent).toBe("Head: Spellweaver's Turban");
  expect(page.body.textContent).toContain("Neck, rings, trinkets and weapons are not covered yet.");
  // Another slot is not marked.
  state.store!.putCharacter({ ...mage, equipment: [...mage.equipment, { itemId: 2569, slot: "FEET", name: "Linen Boots", level: null, quality: "Uncommon", inventoryType: "FEET" }] });
  const feet = tile(await render({ slot: "head" }), "feet")!;
  expect(feet.hasAttribute("aria-current")).toBe(false);
  expect(feet.querySelector("svg")).toBeNull();
});

test("a row gives the item level and the difference from the equipped item, and says where both come from", async () => {
  const lower = await render({ slot: "head", b: "10041" });
  expect(rows(lower)).toEqual(["Dreamweave Circlet | 50 | −11"]);
  expect(doc(lower).querySelector("tbody a")!.getAttribute("aria-current")).toBe("true");
  expect(doc(lower).querySelector("[data-level-note]")!.textContent).toBe("Item levels come from the game files. Equipped: Spellweaver's Turban, item level 61 in the game files.");
  // Blizzard's own level comes before the files', as on the character's page.
  state.store!.putCharacter({ ...mage, equipment: [{ ...mage.equipment[0], level: 45 }] });
  const higher = await render();
  expect(rows(higher)).toEqual(["Dreamweave Circlet | 50 | +5"]);
  expect(doc(higher).querySelector("[data-level-note]")!.textContent).toContain("item level 45 in Blizzard’s armory read.");
  state.store!.putCharacter({ ...mage, equipment: [{ ...mage.equipment[0], level: 50 }] });
  expect(rows(await render())).toEqual(["Dreamweave Circlet | 50 | Same"]);
});

test("an unknown level on either side is left unknown, never compared", async () => {
  state.fileLevels = new Map();
  const html = await render();
  expect(rows(html)).toEqual(["Dreamweave Circlet | 50 | —Unknown"]);
  expect(doc(html).querySelector("[data-level-note]")!.textContent).toContain("The item level of Spellweaver's Turban is unknown, so nothing is compared with it.");
  state.fileLevels = new Map([[22267, 61]]);
  state.levels.mockResolvedValue(requirements(new Map([[10041, { required: 45, level: 0 }]])));
  expect(rows(await render())).toEqual(["Dreamweave Circlet | —Unknown | —Unknown"]);
});

test("requirements that could not be read are not reported as no matching items", async () => {
  state.levels.mockImplementation(async (_assets: unknown, ids: readonly number[]) => requirements(new Map(), ids));
  const failed = await render();
  expect(failed).toContain("The item requirements could not be read, so nothing is listed. Try again later.");
  expect(failed).not.toContain("No matching headgear");
  const none = await render({ slot: "head", q: "zzzz" });
  expect(none).toContain("No matching headgear with known requirements. Try another name.");
});

test("a partly failed requirement read is not reported as no matching items", async () => {
  // Cloth head items in the game files' taxonomy, with made-up names for the search.
  const OTHER = 4322, HAT = 18727;
  const names = new Map([[10041, "Dreamweave Circlet"], [OTHER, "Second Circlet of Testing"], [HAT, "Crimson Felt Hat"]]);
  state.names.mockResolvedValue({ facts: { names: [], rates: [], npcs: [], unreachable: false }, agreed: names, matched: null, showsTip: (id: number) => names.has(id) });
  const search = { slot: "head", q: "circlet" };
  // One match needs level 61, the other's read failed.
  state.levels.mockResolvedValue(requirements(new Map([[10041, { required: 61 }]]), [OTHER]));
  const partial = await render(search);
  expect(partial).toContain("The requirements of some matching items could not be read, so nothing is listed. Try again later.");
  expect(partial).not.toContain("No matching headgear");
  // Only the picked item, outside the search, was read: every match failed.
  state.levels.mockResolvedValue(requirements(new Map([[HAT, { required: 50 }]]), [10041, OTHER]));
  const outside = await render({ ...search, b: String(HAT) });
  expect(outside).toContain("The item requirements could not be read, so nothing is listed. Try again later.");
  expect(outside).not.toContain("No matching headgear");
  // Some listed, some failed: the list says it is short.
  state.levels.mockResolvedValue(requirements(new Map([[10041, { required: 45, level: 50 }]]), [OTHER]));
  const short = await render(search);
  expect(rows(short)).toHaveLength(1);
  expect(short).toContain("Some matching items are not listed because their requirements could not be read.");
  // The picked item's own read failed: it is not called unsuitable.
  const picked = await render({ ...search, b: String(OTHER) });
  expect(picked).toContain("The requirements of the picked item could not be read.");
  expect(picked).not.toContain("Choose an eligible item");
  // Every match read, none wearable at 60, or the files give one no numbers: a real "no match", though the picked item failed.
  state.levels.mockResolvedValue(requirements(new Map([[10041, { required: 61 }]]), [HAT]));
  const none = await render({ ...search, b: String(HAT) });
  expect(none).toContain("No matching headgear with known requirements. Try another name.");
  expect(none).not.toContain("so nothing is listed");
});

test("icons are asked for the equipped armor and the listed items only", async () => {
  state.assets = { base: "https://assets.example/wow_classic_beta-71309-abc", version: "1.60.1.71309" };
  state.icons.mockResolvedValue(new Map([[22267, "https://assets.example/turban.webp"]]));
  const html = await render({ slot: "head" });
  expect(state.icons).toHaveBeenLastCalledWith(state.assets, [22267, 10041]);
  expect(tile(html, "head")!.querySelector("img")!.getAttribute("src")).toBe("https://assets.example/turban.webp");
  // No art of its own: the game's question mark, not another item's icon.
  expect(doc(html).querySelector("tbody img")!.getAttribute("src")).toContain("134400");
  await render({}, "dawn-ash");
  expect(state.icons).toHaveBeenLastCalledWith(state.assets, [2569]);
  await state.store!.hide("us", "dawn-ash");
  state.icons.mockClear();
  await expect(render({}, "dawn-ash")).rejects.toThrow("NEXT_NOT_FOUND");
  expect(state.icons).not.toHaveBeenCalled();
});

test("the chosen realm and house stay when the slot, the item or the search changes", async () => {
  const page = doc(await render({ slot: "head", b: "10041", realm: "whitemane", house: "horde" }));
  for (const link of page.querySelectorAll("[data-slot-tile], tbody a")) {
    const query = new URL(link.getAttribute("href")!, "https://everloot.app").searchParams;
    expect(query.get("realm")).toBe("whitemane");
    expect(query.get("house")).toBe("horde");
  }
  const form = page.querySelector("form")!;
  expect(Object.fromEntries([...form.querySelectorAll<HTMLInputElement>("input")].map((i) => [i.name, i.value])))
    .toEqual({ slot: "head", realm: "whitemane", house: "horde", q: "" });
});
