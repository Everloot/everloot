import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

// Two items players named (1001, 1002) and one the name rule holds back (999): its game file tooltip exists but may be
// unreleased, so the compare page must never print its name, item level or numbers.
const tip = (name: string, level: number) => ({
  name, color: "#ffffff", quality: "Common", icon: null, partial: true, label: "found in game files, unconfirmed · build 1.60.1.70658",
  lines: [`Item Level ${level}`, "+[?] Stamina", "+[?] Strength", "+[?] Agility"], why: [], level, required: 1,
});
const TIPS = new Map([[1001, tip("Iron Sword", 20)], [1002, tip("Steel Sword", 25)], [999, tip("Secret Blade", 60)]]);
/** Headpieces whose requirement read fails. */
const unreadHeads = new Set<number>();
const HEADS = new Map([[22267, "Spellweaver's Turban"], [18727, "Crimson Felt Hat"], [16846, "Giantstalker's Helmet"]]);
for (const [id, name] of HEADS) TIPS.set(id, tip(name, 60));
const fact = (f: string, value: number, reporters = 3) => ({ fact: f, value, reporters, build: "1.60.1.70658", lastSeen: "2026-12-01T00:00:00.000Z" });
const REPORTED: Record<number, unknown> = {
  1001: { shown: [fact("stamina", 5), fact("strength", 3)], contested: ["agility"] },
  1002: { shown: [fact("stamina", 8), fact("agility", 2)], unconfirmed: [fact("strength", 4, 2)], contested: [] },
  999: { shown: [fact("stamina", 40)], contested: [] },
};
const asked: number[] = [];
let newerBuild = false;
let highRequirement = false;

vi.mock("@/lib/shown-item-names", () => ({
  loadShownNames: async () => ({
    facts: { unreachable: false, names: [], rates: [] },
    agreed: new Map([[1001, "Iron Sword"], [1002, "Steel Sword"], ...HEADS]),
    matched: null, degraded: false,
    named: { has: (id: number) => id === 1001 || id === 1002 || HEADS.has(id) },
    showsTip: (id: number) => id === 1001 || id === 1002 || HEADS.has(id),
  }),
}));
// The search's names: the shown ones, a second item called Iron Sword, and nothing for the held-back 999.
let searchNames: Map<number, string> | null = null;
vi.mock("@/lib/shown-search-names", () => ({
  loadSearchShown: async () => {
    if (!searchNames) throw new Error("names unreachable");
    const items = searchNames;
    return { names: { items, npcs: new Map(), objects: new Map(), quests: new Map() }, showsTip: (id: number) => items.has(id) };
  },
}));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => null,
  readItemLevels: async (_assets: unknown, ids: readonly number[]) => ({
    levels: new Map(ids.filter((id) => HEADS.has(id) && !unreadHeads.has(id)).map((id) => [
      id, { level: 60, required: highRequirement && id === 18727 ? 61 : 58, binding: 1 },
    ])),
    unread: new Set(ids.filter((id) => unreadHeads.has(id))),
  }),
  loadItemTips: async (_assets: unknown, ids: readonly number[]) => { asked.push(...ids); return new Map(ids.filter((id) => TIPS.has(id)).map((id) => [id, TIPS.get(id)!])); },
}));
vi.mock("@/lib/rollup-compute", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rollup-compute")>()),
  loadReportedItemFacts: async (id: number) => {
    asked.push(id);
    const row = REPORTED[id] as { shown: ReturnType<typeof fact>[]; contested: string[] } | undefined;
    if (!row) return { shown: [], contested: [], unreachable: false };
    return { ...row, shown: newerBuild && id === 1002 ? row.shown.map((stat) => ({ ...stat, build: "1.60.1.71309" })) : row.shown, unreachable: false };
  },
}));
vi.mock("@/lib/item-seen", () => ({ loadItemSeen: async () => ({ seen: new Set([1001, 1002, 999, ...HEADS.keys()]), from: new Map(), unreachable: false }) }));
vi.mock("@/lib/edges", () => ({ loadEdges: async () => ({ observed: [], client: [], unreachable: false, dataAsOf: null }) }));
vi.mock("./gear-acquisition", () => ({
  GearAcquisition: ({ itemId }: { itemId: number }) => <section aria-label="How to get it" data-item={itemId} />,
}));
vi.mock("next/link", () => ({ default: ({ href, children, "aria-current": current }: { href: string; children: ReactNode; "aria-current"?: "true" }) => <a href={href} aria-current={current}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, useRouter: () => ({ push: () => {} }), redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

import ItemComparePage from "./page";

const render = async (search: Record<string, string>) => renderToStaticMarkup(await ItemComparePage({ searchParams: Promise.resolve(search) }));
const row = (html: string, label: string) => html.match(new RegExp(`<tr[^>]*>(?:(?!</tr>).)*?${label}(?:(?!</tr>).)*</tr>`, "s"))?.[0] ?? "";

beforeEach(() => { asked.length = 0; newerBuild = false; highRequirement = false; searchNames = new Map([[1001, "Iron Sword"], [1002, "Steel Sword"], ...HEADS]); });

test("with no items asked for, the page is the form", async () => {
  const html = await render({});
  expect(html).toMatch(/<form[^>]*action="\/tools\/item-compare"[^>]*method="get"/);
  expect(html).toContain('name="a"');
  expect(html).toContain('name="b"');
  expect(html).not.toContain("<table");
});

test("an id that is not a whole number compares nothing", async () => {
  const html = await render({ a: "1001", b: "12abc" });
  expect(html).not.toContain("<table");
  expect(html).toContain("item ID");
});

test("a prefilled item leaves the second choice open without reporting an error", async () => {
  const html = await render({ a: "1001" });
  expect(html).toContain('value="Iron Sword (1001)"');
  expect(html).not.toContain("No item found");
});

test("Mage headgear search keeps the worn item and shows matching eligible alternatives by name", async () => {
  const html = await render({ mode: "mage-head", a: "22267", q: "felt hat" });
  expect(html).toContain("Fire Mage headgear");
  expect(html).toContain("Search headgear by name");
  expect(html).toContain("Crimson Felt Hat");
  expect(html).toContain('href="/tools/item-compare?mode=mage-head&amp;a=22267&amp;b=18727&amp;q=felt+hat"');
  expect(html).not.toContain("Giantstalker");
  expect(html).not.toContain("Secret Blade");
  expect(html).not.toContain("<table");
});

test("the chosen piece carries a tick, not only a colour", async () => {
  const html = await render({ mode: "mage-head", a: "22267", b: "18727", q: "felt hat" });
  const list = html.split('headgear alternatives"')[1]!.split("</ul>")[0]!;
  const chips = list.split("<li").slice(1);
  expect(chips.filter((c) => c.includes('aria-current="true"'))).toHaveLength(1);
  for (const c of chips) {
    expect(c.includes("<svg")).toBe(c.includes('aria-current="true"'));
  }
});

test("Mage headgear comparison rejects an item the class cannot equip, even from a direct link", async () => {
  const html = await render({ mode: "mage-head", a: "22267", b: "16846" });
  expect(html).toContain("Choose an eligible Mage headpiece");
  expect(html).not.toContain("Giantstalker");
  expect(html).not.toContain("<table");
  expect(asked).not.toContain(16846);
});

test("a shared Mage headgear comparison keeps the exact market and compares the two named items", async () => {
  const html = await render({ mode: "mage-head", a: "22267", b: "18727", realm: "realm-4", house: "horde" });
  expect(html).toContain("Spellweaver&#x27;s Turban compared with Crimson Felt Hat");
  expect(html).toContain('name="realm" value="realm-4"');
  expect(html).toContain('name="house" value="horde"');
  expect(html).toContain("Equipped");
  expect(html).toContain("Alternative");
  expect(html).toContain('<section aria-label="How to get it" data-item="18727"');
});

test("eligible class and slot alone do not override a higher minimum item level requirement", async () => {
  highRequirement = true;
  const html = await render({ mode: "mage-head", a: "22267", b: "18727" });
  expect(html).toContain("Choose an eligible Mage headpiece");
  expect(html).not.toContain("Crimson Felt Hat");
  expect(html).not.toContain("<table");
});

test("a failed requirement read is not reported as no matching headpiece", async () => {
  unreadHeads.add(18727);
  try {
    const html = await render({ mode: "mage-head", a: "22267", b: "18727", q: "felt hat" });
    expect(html).toContain("The item requirements could not be read, so nothing is listed.");
    expect(html).toContain("The requirements of the picked item could not be read.");
    expect(html).not.toMatch(/No matching headgear|Choose an eligible/);
    expect(await render({ mode: "mage-head", a: "22267", q: "zzzz" })).toContain("No matching headgear with known requirements.");
  } finally { unreadHeads.clear(); }
});

test("two shown items side by side: names, item levels, tooltips and links to their pages", async () => {
  const html = await render({ a: "1001", b: "1002" });
  expect(html).toContain("Iron Sword");
  expect(html).toContain("Steel Sword");
  expect(html).toContain('href="/database/items/1001"');
  expect(html).toContain('href="/database/items/1002"');
  expect(row(html, "Item level")).toMatch(/20.*25/s);
  expect(html.match(/data-tooltip-frame/g)?.length).toBe(2);
  expect(html).toContain('<section aria-label="How to get it" data-item="1002"');
});

test("both items' numbers are the tooltip's own; an unconfirmed one says so, and only a contested or missing one is unknown", async () => {
  const html = await render({ a: "1001", b: "1002" });
  // Stamina: 5 and 8, both agreed by 3 installs: the plain difference, B minus A.
  expect(row(html, "Stamina")).toMatch(/>5<.*>8<.*>\+3</s);
  expect(row(html, "Stamina")).not.toContain("unconfirmed");
  // Strength: 3 agreed against 4 from 2 installs. The tooltip shows that 4 as unconfirmed, so the table does too, and
  // the difference says it rests on an unconfirmed number and takes no better or worse colour.
  expect(html).toContain("+4 Strength");
  const strength = row(html, "Strength");
  expect(strength).toMatch(/>3<.*>4<.*unconfirmed, seen by 2 players.*>\+1<.*>unconfirmed</s);
  expect(strength).not.toContain("Unknown");
  expect(strength).not.toMatch(/text-(accent|danger)/);
  // Agility: installs disagree on A's number: unknown, no difference.
  const agility = row(html, "Agility");
  expect(agility).toContain("Unknown");
  expect(agility).toContain(">2<");
  expect(agility).not.toMatch(/>[+−-]2</);
  // No score or simulation of any kind.
  expect(html).not.toMatch(/score|upgrade|DPS gain/i);
});

test("the item level row gives the difference, with its sign both ways round", async () => {
  expect(row(await render({ a: "1001", b: "1002" }), "Item level")).toMatch(/>20<.*>25<.*>\+5</s);
  expect(row(await render({ a: "1002", b: "1001" }), "Item level")).toMatch(/>25<.*>20<.*>-5</s);
  expect(row(await render({ a: "1001", b: "1001" }), "Item level")).toMatch(/>20<.*>20<.*>0</s);
});

test("a phone keeps both items in view: each field's name over its values, still a table to a screen reader", async () => {
  const html = await render({ a: "1001", b: "1002" });
  expect(html).not.toContain("overflow-x-auto");
  const level = row(html, "Item level");
  expect(level).toMatch(/<tr role="row" class="[^"]*max-sm:grid-cols-3/);
  expect(level).toMatch(/<th role="rowheader" scope="row" class="[^"]*max-sm:col-span-3/);
  expect(level.match(/role="cell"/g)).toHaveLength(3);
});

test("numbers from different builds are visible but do not produce a difference", async () => {
  newerBuild = true;
  const stamina = row(await render({ a: "1001", b: "1002" }), "Stamina");
  expect(stamina).toContain(">5<");
  expect(stamina).toContain(">8<");
  expect(stamina).not.toContain(">+3<");
  expect(stamina).toContain("Different builds");
});

test("an item the name rule holds back shows no name, tooltip or numbers, and none is read", async () => {
  const html = await render({ a: "1001", b: "999" });
  expect(html).not.toContain("Secret Blade");
  expect(html).not.toContain("Item Level 60");
  expect(html).not.toContain(">40<");
  expect(html).not.toContain(">60<");
  expect(html).toContain("Item 999");
  expect(asked).not.toContain(999);
  expect(html).not.toContain('aria-label="How to get it"');
  expect(row(html, "Stamina")).toContain("Unknown");
  expect(html.match(/data-tooltip-frame/g)?.length).toBe(1);
});

const landing = (search: Record<string, string>) => render(search).then(() => null, (error: Error) => error.message);

test("typed names, picked names and IDs all open the same comparison by ID, with no script needed", async () => {
  const to = "REDIRECT /tools/item-compare?a=1001&b=1002";
  expect(await landing({ a: "iron sword", b: "Steel Sword" })).toBe(to);
  expect(await landing({ a: "Iron Sword (1001)", b: "Steel Sword (1002)" })).toBe(to);
  expect(await landing({ a: "1001", b: "#1002" })).toBe(to);
  expect(await landing({ a: "Iron Sword", b: "1002", realm: "realm-4", house: "horde" })).toBe(`${to}&realm=realm-4&house=horde`);
  // Plain IDs are already that address.
  expect(await landing({ a: "1001", b: "1002" })).toBeNull();
});

test("a name two items share is never guessed: the visitor picks, and the other side is kept", async () => {
  searchNames!.set(1003, "Iron Sword");
  const html = await render({ a: "Iron Sword", b: "Steel Sword" });
  expect(html).toContain("Pick item A for “Iron Sword”");
  expect(html).toContain('href="/tools/item-compare?a=1001&amp;b=1002"');
  expect(html).toContain('href="/tools/item-compare?a=1003&amp;b=1002"');
  expect(html).toContain('value="Iron Sword"');
  expect(html).toContain('value="Steel Sword (1002)"');
  expect(html).not.toContain("<table");
});

test("part of a name on both sides offers each side's matches and keeps the other side's text", async () => {
  searchNames!.set(1003, "Iron Mace").set(1004, "Steel Mace");
  const html = await render({ a: "iron", b: "steel" });
  expect(html).toContain('href="/tools/item-compare?a=1001&amp;b=steel"');
  expect(html).toContain('href="/tools/item-compare?a=iron&amp;b=1002"');
});

test("text that finds one item only is that item, without a list of one to pick from", async () => {
  expect(await landing({ a: "Iron Swor", b: "1002" })).toBe("REDIRECT /tools/item-compare?a=1001&b=1002");
});

test("a name in front of an ID with no shown name is what counts, and the ID only when nothing goes by that name", async () => {
  expect(await landing({ a: "Steel Sword (999)", b: "1001" })).toBe("REDIRECT /tools/item-compare?a=1002&b=1001");
  // A near match is asked, never swapped in for the ID.
  const near = await render({ a: "Steel Swor (999)", b: "1001" });
  expect(near).toContain("Pick item A for “Steel Swor (999)”");
  expect(near).toContain('href="/tools/item-compare?a=1002&amp;b=1001"');
  expect(await landing({ a: "Secret Blade (999)", b: "1001" })).toBe("REDIRECT /tools/item-compare?a=999&b=1001");
  // With the names unreadable, a picked item still opens by its ID.
  searchNames = null;
  expect(await landing({ a: "Steel Sword (1002)", b: "1001" })).toBe("REDIRECT /tools/item-compare?a=1002&b=1001");
});

test("a name edited after picking is not compared under the old ID", async () => {
  expect(await landing({ a: "Steel Sword (1001)", b: "1001" })).toBe("REDIRECT /tools/item-compare?a=1002&b=1001");
});

test("a name nobody knows says so and leads back to its field; names that cannot be read say that instead", async () => {
  const none = await render({ a: "Zzyzx Qwv", b: "1002" });
  expect(none).toContain("No item found for “Zzyzx Qwv”");
  expect(none).toContain('href="#compare-a"');
  expect(none).toContain('value="Zzyzx Qwv"');
  searchNames = null;
  const unread = await render({ a: "Iron Sword", b: "1002" });
  expect(unread).toContain("Item names could not be searched right now. An item ID still works here.");
  expect(unread).not.toContain("No item found");
  // IDs still compare without the names.
  expect(await render({ a: "1001", b: "1002" })).toContain("<table");
});

test("a held-back item's name is neither found nor offered", async () => {
  const html = await render({ a: "Secret Blade", b: "1001" });
  expect(html).toContain("No item found for “Secret Blade”");
  expect(html).not.toContain("Item 999");
});

test("the empty page offers a labelled example, only while both names may be shown", async () => {
  const link = 'href="/tools/item-compare?a=22267&amp;b=18727"';
  const html = await render({});
  expect(html).toContain("Example: ");
  expect(html).toContain(`<a ${link}>compare Spellweaver&#x27;s Turban with Crimson Felt Hat</a>`);
  expect(await render({ a: "1001" })).not.toContain("Example: ");
  searchNames!.delete(18727);
  expect(await render({})).not.toContain("Example: ");
});
