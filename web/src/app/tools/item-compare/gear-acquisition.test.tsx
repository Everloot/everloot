import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import type { ItemFacts } from "@kb/item-page";

// The acquisition panel under a picked alternative of the Fire Mage headgear pilot: where it comes from, what players
// reported (with its tier), the map positions only where 3 installs agree and the zone is a public one, and the one
// realm and house the reader chose. Nothing is inferred: no realm, no house, no price from another house or realm.

const ITEM = 5001;
const ZONES: Record<number, { mapId: number; name: string }> = { 1429: { mapId: 1429, name: "Elwynn Forest" } };

const sighting = (installId: string, npcId: number, name: string, mapId: number, x: number, y: number) => ({ installId, npcId, name, mapId, x, y });
const rate = (key: { sourceNpcId?: number; sourceObjectId?: number }, kills: number, drops: number, reporters: number) =>
  ({ ...key, itemId: ITEM, kills, drops, rate: drops / kills, reporters, public: reporters >= 3 });

const FACTS: ItemFacts = {
  rates: [
    rate({ sourceNpcId: 100 }, 40, 3, 3), // confirmed, with an agreed pin in a public zone
    rate({ sourceNpcId: 101 }, 10, 1, 1), // one player: weak, no pin
    rate({ sourceNpcId: 102 }, 8, 2, 3), // confirmed, pin on a map the site holds back
    rate({ sourceObjectId: 200 }, 6, 1, 3), // an object: no pin from item facts
  ],
  names: [],
  npcs: [
    ...["a", "b", "c"].map((i) => sighting(i, 100, "Defias Mage", 1429, 40.5, 60.2)),
    sighting("a", 101, "Lone Caster", 1429, 10, 10),
    ...["a", "b", "c"].map((i) => sighting(i, 102, "Hidden Boss", 9999, 50, 50)),
  ],
};
const EMPTY: ItemFacts = { rates: [], names: [], npcs: [] };

const NAMES = {
  npcs: new Map([[100, { name: "Defias Mage", tier: "confirmed" }], [101, { name: "Lone Caster", tier: "reported" }], [102, { name: "Hidden Boss", tier: "confirmed" }]]),
  objects: new Map([[200, { name: "Ancient Chest", tier: "confirmed" }]]),
};

const realm = (slug: string, name: string) => ({ key: slug, slug, name, ruleset: "forever" });
const STORMRAGE = realm("stormrage", "Stormrage");
const MANKRIK = realm("mankrik", "Mankrik");
const row = (r: ReturnType<typeof realm>, house: string, day: string, market: number) =>
  ({ realm: r, house, value: { itemId: ITEM, day, market, min: market - 100 }, points: [{ day, reporters: house === "Horde" ? 1 : 3 }], listings: null, updatedAt: null });
let ROWS = [
  row(STORMRAGE, "Alliance", "2026-12-05", 111_100),
  row(STORMRAGE, "Horde", "2026-12-01", 222_200),
  row(MANKRIK, "Horde", "2026-12-06", 333_300),
];
let marketFails = false;
let hasRecipe = false;
const recipeCalls: unknown[] = [];

vi.mock("@/lib/names", () => ({ loadDropSourceNames: async () => NAMES }));
vi.mock("@/lib/edges", () => ({
  loadEdges: async () => ({ observed: hasRecipe ? [{ fromKind: "item", fromId: ITEM, rel: "created_by", toKind: "spell", toId: 77, evidence: "observed", installs: 3 }] : [], client: [], unreachable: false, dataAsOf: null }),
}));
vi.mock("@/lib/professions", () => ({
  craftingLinks: (id: number, market?: unknown) => {
    recipeCalls.push(market);
    return id === ITEM ? [{ key: 77, profession: "Tailoring", href: `/tools/professions/tailoring?recipe=77${market ? "&scoped=1" : ""}#recipe-shopping` }] : [];
  },
}));
vi.mock("@/lib/upload-store", () => ({
  uploadStore: { loadMarket: async () => { if (marketFails) throw new Error("down"); return { state: { fake: true } }; } },
}));
vi.mock("@kb/market", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kb/market")>()),
  marketHouses: () => ({ Stormrage: ["Alliance", "Horde"], Mankrik: ["Horde"] }),
}));
vi.mock("@/lib/zones", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/zones")>()), zoneByMapId: (id: number) => ZONES[id] }));
vi.mock("@/lib/auction-house", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auction-house")>()),
  itemRows: () => ROWS,
  realmForSlug: (_state: unknown, _now: Date, slug: string) => [STORMRAGE, MANKRIK].find((r) => r.slug === slug) ?? null,
  scansPaused: () => false,
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/tools/item-compare", useSearchParams: () => new URLSearchParams() }));

import { lostOnPhone } from "@/test/phone-facts";
import { GearAcquisition } from "./gear-acquisition";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };

type Search = Record<string, string | string[] | undefined>;
const CONTEXT = { mode: "mage-head", a: "5001", b: "5002", q: "turban" };
const render = async (search: Search = CONTEXT, facts: ItemFacts = FACTS, itemId = ITEM) =>
  renderToStaticMarkup(await GearAcquisition({ itemId, facts, search })).replaceAll("&amp;", "&");
const price = (html: string) => html.match(/<section[^>]*data-gear-market[^>]*>.*?<\/section>/s)?.[0] ?? "";

beforeEach(() => { ROWS = [row(STORMRAGE, "Alliance", "2026-12-05", 111_100), row(STORMRAGE, "Horde", "2026-12-01", 222_200), row(MANKRIK, "Horde", "2026-12-06", 333_300)]; marketFails = false; hasRecipe = false; recipeCalls.length = 0; });

test("a source players confirmed links its page, and one reported by a single player never reads as confirmed", async () => {
  const html = await render();
  expect(html).toContain('href="/database/npcs/100"');
  expect(html).toContain("Defias Mage");
  expect(html).toMatch(/confirmed by 3 installs/);
  const weak = html.match(/<li[^>]*data-source="npc-101"[^>]*>.*?<\/li>/s)?.[0] ?? "";
  expect(weak).toContain('href="/database/npcs/101"');
  expect(weak).toContain("reported by 1 install");
  expect(weak).not.toMatch(/confirmed/);
  expect(weak).not.toContain("Lone Caster");
  expect(html).toContain('href="/database/objects/200"');
  expect(html).toContain("Ancient Chest");
});

test("a map position needs 3 installs and a public zone; the /way line is copyable and names the zone", async () => {
  const html = await render();
  expect(html).toContain("/way Elwynn Forest 40.5 60.2 Defias Mage");
  expect(html).toContain("Copy /way");
  // One /way only: the lone caster has no agreed pin, the held-back map's pin has no public zone, the object has none.
  expect(html.match(/\/way /g)?.length).toBe(1);
  expect(html).not.toContain("50, 50");
  expect(html).not.toContain("10, 10");
  expect(html).not.toContain("Hidden Boss 50");
});

test("no player report: it says so, links the item page and invents no source, pin or coordinates", async () => {
  const html = await render(CONTEXT, EMPTY);
  expect(html).toContain("No drops reported in a loot window yet");
  expect(html).toContain(`href="/database/items/${ITEM}#dropped-by"`);
  expect(html).not.toContain("/way");
  expect(html).not.toContain("/database/npcs/");
  expect(html).not.toMatch(/confirmed/i);
});

test("the item page link is always there, for vendors, recipes and quests the panel does not list", async () => {
  expect(await render()).toContain(`href="/database/items/${ITEM}#dropped-by"`);
});

test("a recipe link only where a public created_by relation exists, scoped to the chosen realm and house", async () => {
  expect(await render()).not.toContain("recipe-shopping");
  hasRecipe = true;
  const html = await render({ ...CONTEXT, realm: "stormrage", house: "horde" });
  expect(html).toContain("/tools/professions/tailoring?recipe=77&scoped=1#recipe-shopping");
  expect(html).toContain("Tailoring");
  expect(recipeCalls.at(-1)).toEqual({ realm: "stormrage", house: "horde" });
  await render();
  expect(recipeCalls.at(-1)).toBeUndefined();
});

test("a price is for the one realm and house chosen, with its scan day and the link to that market", async () => {
  const section = price(await render({ ...CONTEXT, realm: "stormrage", house: "horde" }));
  expect(section).toContain("Stormrage");
  expect(section).toContain("Dec 1, 2026");
  expect(section).toContain('href="/tools/auctions/stormrage/5001?house=horde"');
  expect(section).toContain("1 reporter");
  expect(lostOnPhone(new JSDOM(section).window.document.querySelector("table")!)).toEqual([]);
  // Not the Alliance house of the same realm, nor the Horde house of another realm.
  expect(section).not.toContain("Dec 5, 2026");
  expect(section).not.toContain("Dec 6, 2026");
  expect(section).not.toContain("Mankrik");
});

test("a realm slug never quotes a different realm key that normalizes to the same slug", async () => {
  ROWS = [row({ ...STORMRAGE, key: "another-realm" }, "Horde", "2026-12-06", 333_300)];
  const section = price(await render({ ...CONTEXT, realm: "stormrage", house: "horde" }));
  expect(section).toContain("No public price");
  expect(section).not.toContain("Dec 6, 2026");
});

test("a house with no public price shows none: no other house or realm stands in for it", async () => {
  const section = price(await render({ ...CONTEXT, realm: "stormrage", house: "neutral" }));
  expect(section).toMatch(/No public (auction )?price/i);
  expect(section).not.toMatch(/Dec \d, 2026/);
  expect(section).not.toContain("/tools/auctions/stormrage/5001");
  expect(section).not.toContain("Mankrik");
});

test("a realm with no public price at all reads the same way", async () => {
  const section = price(await render({ ...CONTEXT, realm: "nowhere", house: "horde" }));
  expect(section).toMatch(/No public (auction )?price/i);
  expect(section).not.toMatch(/Dec \d, 2026/);
});

test("with only a realm or only a house chosen, no price is shown and none is picked for the reader", async () => {
  for (const search of [{ ...CONTEXT, realm: "stormrage" }, { ...CONTEXT, house: "horde" }, CONTEXT]) {
    const section = price(await render(search));
    expect(section).toMatch(/Choose a realm and a house/i);
    expect(section).not.toMatch(/Dec \d, 2026/);
  }
});

test("the realm and house choices keep mode, a, b and q, and carry nothing else", async () => {
  const html = await render({ ...CONTEXT, evil: "1", realm: "stormrage", house: "horde" });
  const hrefs = [...html.matchAll(/href="([^"]*item-compare[^"]*)"/g)].map((m) => m[1]!);
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) {
    const query = new URLSearchParams(href.split("?")[1]!.split("#")[0]);
    expect(Object.fromEntries([...query].filter(([k]) => k in CONTEXT))).toEqual(CONTEXT);
    expect(query.has("evil")).toBe(false);
  }
  expect(hrefs.some((h) => h.includes("realm=mankrik"))).toBe(true);
  expect(hrefs.some((h) => h.includes("house=neutral"))).toBe(true);
  expect(hrefs.every((h) => h.endsWith("#gear-market"))).toBe(true);
});

test("changing the Armory market stays on the character's gear page with only the slot, alternative and search", async () => {
  const path = "/armory/us/ember-vale/gear";
  const search = { ...CONTEXT, slot: "feet", realm: "stormrage", house: "horde", evil: "1" };
  const html = renderToStaticMarkup(await GearAcquisition({ itemId: ITEM, facts: FACTS, search, path })).replaceAll("&amp;", "&");
  const links = [...html.matchAll(/href="([^"]+#gear-market)"/g)].map((m) => new URL(m[1]!, "https://everloot.app"));
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    expect(link.pathname).toBe(path);
    expect(link.searchParams.get("slot")).toBe("feet");
    expect(link.searchParams.get("b")).toBe(CONTEXT.b);
    expect(link.searchParams.get("q")).toBe(CONTEXT.q);
    expect(link.searchParams.has("a")).toBe(false);
    expect(link.searchParams.has("mode")).toBe(false);
    expect(link.searchParams.has("evil")).toBe(false);
  }
  expect(links.some((link) => link.searchParams.get("realm") === "mankrik" && link.searchParams.get("house") === "horde")).toBe(true);
});

test("an unreadable market says prices are unavailable and the sources still show", async () => {
  marketFails = true;
  const html = await render({ ...CONTEXT, realm: "stormrage", house: "horde" });
  expect(price(html)).toMatch(/unavailable/i);
  expect(html).toContain('href="/database/npcs/100"');
});

test("a price is a dated public scan, never called live or current", async () => {
  const html = await render({ ...CONTEXT, realm: "stormrage", house: "horde" });
  expect(price(html)).toMatch(/scan/i);
  expect(html).not.toMatch(/\b(live|current|currently|right now)\b/i);
});
