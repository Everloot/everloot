import Breadcrumbs from "@/components/Breadcrumbs";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

const facts = vi.hoisted(() => ({ rates: [] as unknown[], names: [] as unknown[], npcs: [] as unknown[], unreachable: false }));
const observed = vi.hoisted(() => ({ edges: [] as unknown[] }));
vi.mock("@/lib/rollup-compute", () => ({
  loadItemFacts: async () => facts,
  loadReportedItemFacts: async () => ({ shown: [], contested: [], progress: [], unreachable: false }),
  loadWorldFacts: async () => ({ npcs: [], quests: [], vendors: [], unreachable: false }),
  loadCraftedItems: async () => ({ items: new Set<number>(), unreachable: false }),
  loadObservedEdges: async () => ({ edges: observed.edges, unreachable: false, dataAsOf: null }),
  loadLootTables: async () => ({ tables: { sources: new Map(), leftOut: 0 }, unreachable: false, dataAsOf: null }),
}));
vi.mock("@/lib/upload-store", () => ({ STORAGE_UNREACHABLE: "Storage unavailable" }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/database/items",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (href: string) => { throw new Error(`NEXT_REDIRECT ${href}`); },
  useRouter: () => ({ push: () => {} }),
}));

import ItemPage, { generateMetadata } from "./[id]/page";
import SubclassPage, { generateMetadata as subclassMetadata } from "./[id]/[subclass]/page";
import ItemsPage from "./page";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { CLIENT_TAXONOMY } from "@/lib/items";
import { slotOf } from "@kb/item-taxonomy";
import { PER_PAGE } from "../list-parts";
import { edgeDegraded } from "@/lib/cf-edge-cache";

const props = (id: string, search: Record<string, string> = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(search) });
const sub = (id: string, subclass: string, search: Record<string, string> = {}) => ({ params: Promise.resolve({ id, subclass }), searchParams: Promise.resolve(search) });
const html = async (el: Promise<ReactNode> | ReactNode) => renderToStaticMarkup(await el);

const items = (search: Record<string, string> = {}) => ItemsPage({ searchParams: Promise.resolve(search) });

test("/database/items lists every item, 50 a page, with the classes (plural) in its filter bar", async () => {
  const page = await html(items());
  expect(page).toContain('href="/database/items/weapons"');
  expect(page).toContain(">Weapons<");
  expect(page.match(/<tr /g)).toHaveLength(PER_PAGE);
  expect(page).toContain(`>${CLIENT_TAXONOMY.items.length.toLocaleString("en-US")}</span> items`);
  // No provenance line and no visible breadcrumb on a data page; the BreadcrumbList stays for search engines.
  expect(page).not.toContain("data-source-line");
  expect(page).not.toContain('aria-label="Breadcrumb"');
  expect(renderToStaticMarkup(<Breadcrumbs />) + page).toContain('"@type":"BreadcrumbList"');
});

test("a word in the item slot is a class page; a subclass page filters by slot and quality and pages", async () => {
  const cls = await html(ItemPage(props("armor")));
  expect(cls).toContain("<h1");
  expect(cls).toContain("Armor");
  expect(cls).toContain('href="/database/items/armor/cloth"');
  const cloth = await html(SubclassPage(sub("armor", "cloth", { slot: "chest" })));
  expect(cloth).not.toContain("data-source-line");
  expect(cloth).toContain(">Chest<");
  expect(cloth).not.toContain(">Head<\/td>");
  const chest = CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === 1 && [5, 20].includes(r[3])).length;
  expect(cloth).toContain(`>${chest.toLocaleString("en-US")}</span> items`);
  if (chest > PER_PAGE) expect(cloth).toContain('href="/database/items/armor/cloth?slot=chest&amp;page=2"');
});

test("filters, sort and page live in the URL in one order; several values join with commas; an unknown sort is a 404", async () => {
  const many = await html(SubclassPage(sub("armor", "cloth", { quality: "epic,rare", sort: "-id" })));
  // The quality menu offers turning each value off and others on, keeping the sort.
  expect(many).toContain('href="/database/items/armor/cloth?quality=rare&amp;sort=-id"');
  expect(many).toContain('href="/database/items/armor/cloth?quality=uncommon,rare,epic&amp;sort=-id"');
  // The sorted column says so, and its header turns the order around.
  // (Ascending by id is its own URL: the plain list opens on the named items first.)
  expect(many).toMatch(/aria-sort="descending"[^>]*>[\s\S]*?href="\/database\/items\/armor\/cloth\?quality=rare,epic&amp;sort=id"/);
  await expect(html(SubclassPage(sub("armor", "cloth", { sort: "price" })))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("an unknown filter value (a hand-typed or old link) shows the list without it and says so, never a 404", async () => {
  const all = await html(items());
  const total = `>${CLIENT_TAXONOMY.items.length.toLocaleString("en-US")}</span> items`;
  for (const [search, note] of [
    [{ quality: "4" }, 'No such quality: “4”.'],
    [{ quality: "epic,shiny" }, 'No such quality: “shiny”.'],
    [{ slot: "tail" }, 'No such slot: “tail”.'],
    [{ src: "chest" }, 'No such source: “chest”.'],
    [{ skill: "basket-weaving" }, 'No such profession: “basket-weaving”.'],
    [{ bind: "glue" }, 'No such binding: “glue”.'],
    [{ ilvl: "high" }, 'No such item level: “high”.'],
    [{ crafted: "yes" }, 'No such crafted setting: “yes”.'],
  ] as [Record<string, string>, string][]) {
    const page = await html(items(search));
    expect(page, JSON.stringify(search)).toContain("data-unknown-filter");
    expect(page, JSON.stringify(search)).toContain(note);
    expect(page).toMatch(/<tr /);
  }
  // The known value stays on; the unknown one only drops out.
  expect(await html(items({ quality: "epic,shiny" }))).toContain('href="/database/items?quality=epic"');
  expect(await html(items({ quality: "4" }))).toContain(total);
  expect(all).not.toContain("data-unknown-filter");
  // Such a URL is not the plain list: never indexed.
  expect((await subclassMetadata(sub("armor", "cloth", { quality: "4" }))).robots).toMatchObject({ index: false });
});

test("game-file filters: crafted, reagent, set piece and profession narrow the rows; zero rows say so with removable chips", async () => {
  const crafted = await html(items({ crafted: "1", skill: "tailoring" }));
  expect(crafted).toContain("Tailoring");
  expect(crafted).toMatch(/<tr /);
  const none = await html(SubclassPage(sub("armor", "cloth", { set: "1", quality: "poor" })));
  expect(none).toContain("No items match these filters.");
  expect(none).toContain('href="/database/items/armor/cloth?quality=poor"');
  expect(none).toContain('href="/database/items/armor/cloth"');
});

test("filtered, sorted and searched views are noindex with the plain category as canonical; a later plain page is its own", async () => {
  for (const search of [{ quality: "epic" }, { sort: "name" }, { q: "robe" }, { quality: "epic", page: "2" }] as Record<string, string>[]) {
    const m = await subclassMetadata(sub("armor", "cloth", search));
    expect(m.robots).toMatchObject({ index: false, follow: true });
    expect(m.alternates?.canonical).toBe("/database/items/armor/cloth");
  }
  const second = await subclassMetadata(sub("armor", "cloth", { page: "2" }));
  expect(second.alternates?.canonical).toBe("/database/items/armor/cloth?page=2");
  expect(second.title).toMatch(/^WoW Forever Cloth \(Armor\): [\d,]+ Items – Page 2$/);
  const { generateMetadata: allMetadata } = await import("./page");
  expect((await allMetadata({ searchParams: Promise.resolve({}) })).robots).toBeUndefined();
  expect((await allMetadata({ searchParams: Promise.resolve({ seen: "1" }) })).robots).toMatchObject({ index: false });
  expect((await allMetadata({ searchParams: Promise.resolve({ page: "3" }) })).alternates?.canonical).toBe("/database/items?page=3");
});

// QA round 13: Plate filtered to feet read "Plate (Armor): 134 Items", as if the 134 were every plate item.
test("a category title with a slot filter names the slot", async () => {
  const feet = await subclassMetadata(sub("armor", "plate", { slot: "feet" }));
  expect(feet.title).toMatch(/^WoW Forever Plate Feet \(Armor\): [\d,]+ Items?$/);
  expect(String(feet.description)).toMatch(/^All [\d,]+ Plate Feet \(Armor\) items in WoW: Forever/);
  const two = await subclassMetadata(sub("armor", "plate", { slot: "hands,feet" }));
  expect(two.title).toMatch(/^WoW Forever Plate (?:Hands and Feet|Feet and Hands) \(Armor\): [\d,]+ Items?$/);
  expect((await subclassMetadata(sub("armor", "plate"))).title).toMatch(/^WoW Forever Plate \(Armor\): [\d,]+ Items$/);
  // The heading names the slot as the title does.
  expect(await html(SubclassPage(sub("armor", "plate", { slot: "feet" })))).toMatch(/<h1[^>]*>Plate Feet<\/h1>/);
  expect(await html(SubclassPage(sub("armor", "plate")))).toMatch(/<h1[^>]*>Plate<\/h1>/);
});

test("category titles lead with WoW Forever and the item count; descriptions carry no build or source wording", async () => {
  const weapons = CLIENT_TAXONOMY.classes.find((c) => c.slug === "weapons")!;
  const m = await generateMetadata(props("weapons"));
  expect(m.title).toBe(`WoW Forever Weapons: All ${weapons.items.toLocaleString("en-US")} Items`);
  for (const meta of [m, await subclassMetadata(sub("trade-goods", "cloth"))]) {
    expect(String(meta.description)).toMatch(/^All [\d,]+ .+ items in WoW: Forever, with filters/);
    expect(String(meta.description)).not.toMatch(/build|game files|unconfirmed/i);
  }
});

test("the first, singular class URLs move to the plural ones for good, filters kept", async () => {
  await expect(html(ItemPage(props("weapon")))).rejects.toThrow("NEXT_REDIRECT /database/items/weapons");
  await expect(html(SubclassPage(sub("weapon", "one-handed-swords", { quality: "epic" })))).rejects.toThrow("NEXT_REDIRECT /database/items/weapons/one-handed-swords?quality=epic");
  expect((await generateMetadata(props("weapon"))).robots).toMatchObject({ index: false });
  // A class whose plural is its own name (Armor) has no old URL to move.
  await expect(html(ItemPage(props("armors")))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("unknown categories and pages are a 404, not an empty page", async () => {
  await expect(html(ItemPage(props("dragons")))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(SubclassPage(sub("armor", "lances")))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(SubclassPage(sub("armor", "cloth", { page: "9999" })))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a plain category page is indexed once half the rows it shows have a name, and the named rows come first", async () => {
  // No names yet: every category page is a list of "Item N", so none is indexed.
  expect((await subclassMetadata(sub("weapons", "one-handed-swords"))).robots).toMatchObject({ index: false, follow: true });
  expect((await generateMetadata(props("weapons"))).robots).toMatchObject({ index: false, follow: true });
  const swords = CLIENT_TAXONOMY.subclasses.find((s) => s.slug === "one-handed-swords")!;
  const all = CLIENT_TAXONOMY.items.filter((r) => r[1] === swords.classId && r[2] === swords.id).map((r) => r[0]);
  expect(all.length).toBeGreaterThan(PER_PAGE * 2);
  // Named items from the end of the id order: they lead the plain list anyway.
  const late = all.slice(-PER_PAGE);
  const name = (ids: number[]) => ids.flatMap((itemId) => ["a", "b", "c"].map((installId) => ({ installId, itemId, name: `Sword ${itemId}` })));
  const half = Math.ceil(PER_PAGE / 2);
  try {
    facts.names = name(late.slice(0, half - 1));
    expect((await subclassMetadata(sub("weapons", "one-handed-swords"))).robots).toMatchObject({ index: false });
    facts.names = name(late.slice(0, half));
    expect((await subclassMetadata(sub("weapons", "one-handed-swords"))).robots).toMatchObject({ index: true });
    const list = await html(SubclassPage(sub("weapons", "one-handed-swords", { unnamed: "1" })));
    const firstRow = list.slice(list.indexOf("<tbody"));
    expect(firstRow.indexOf(`Sword ${late[0]}`)).toBeGreaterThan(-1);
    expect(firstRow.indexOf(`Sword ${late[0]}`)).toBeLessThan(firstRow.indexOf(`>Unnamed item <span class="text-meta font-normal text-muted">ID ${all[0]}</span>`));
    // Page 2 holds no named row, so it stays out; a filter stays out whatever the names.
    expect((await subclassMetadata(sub("weapons", "one-handed-swords", { page: "2" }))).robots).toMatchObject({ index: false });
    expect((await subclassMetadata(sub("weapons", "one-handed-swords", { quality: "epic" }))).robots).toMatchObject({ index: false });
    // Enough names spill onto page 2 and index it too.
    facts.names = name(all.slice(-(PER_PAGE + half)));
    expect((await subclassMetadata(sub("weapons", "one-handed-swords", { page: "2" }))).robots).toMatchObject({ index: true });
    // Two installs are not an agreed name.
    facts.names = name(late.slice(0, half)).filter((row) => row.installId !== "c");
    expect((await subclassMetadata(sub("weapons", "one-handed-swords"))).robots).toMatchObject({ index: false });
  } finally {
    facts.names = [];
  }
});

test("an item page shows its category path, slot and quality, with no source line or build", async () => {
  const row = CLIENT_TAXONOMY.items.find((r) => r[1] === 4 && r[2] === 1 && r[4] === 4)!;
  const page = await html(ItemPage(props(String(row[0]))));
  expect(page).toContain('href="/database/items/armor"');
  expect(page).toContain('href="/database/items/armor/cloth"');
  expect(page).toContain("Epic");
  expect(page).not.toContain("data-source-line");
  expect(page).not.toMatch(/game files, unconfirmed/i);
  // No build on the page; the Report wrong data link names it only inside the form's prefilled title.
  expect(page.replace(/href="https:\/\/github\.com\/Everloot\/everloot\/issues\/new\?[^"]*"/g, "")).not.toContain(CLIENT_LAYER.build.version);
  // Without the asset files the header has no icon, so no icon frame either (the marker is on the icon: item-quality.test.tsx).
  expect(page).not.toContain("data-game-icon");
  // No breadcrumb on screen; the trail stays as JSON-LD.
  expect(page).not.toContain('aria-label="Breadcrumb"');
  expect(page).toContain('"@type":"BreadcrumbList"');
  expect(page).toContain('"item":"https://everloot.app/database/items/armor/cloth"');
  // Empty relation tabs are left out, never a bare "(0)" tab before the ones with rows.
  expect(page).not.toMatch(/role="tab"[^>]*>[^<]*<span[^>]*> \(0\)/);
});

test("the Source column and filter: reported items show where they come from, the filter keeps its place in pager, menus and name box", async () => {
  const cloth = CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === 1).map((r) => r[0]);
  const [dropped, plain] = cloth;
  facts.rates = [{ itemId: dropped, sourceNpcId: 5, kills: 9, drops: 3, rate: 0.33, reporters: 3, public: true }];
  try {
    const all = await html(SubclassPage(sub("armor", "cloth")));
    expect(all).toContain(">Source<");
    expect(all).toContain(">Drop</td>");
    // Only the reported item has a source; the rest of the page shows a dash.
    expect(all.match(/>Drop<\/td>/g)).toHaveLength(1);
    expect(all).toContain(">Source</a></th>");
    // The column is read over the category: a page or a filtered result with no reported row keeps it, so it does not
    // come and go from page to page or vanish under a filter.
    if (cloth.length > PER_PAGE) expect(await html(SubclassPage(sub("armor", "cloth", { unnamed: "1", sort: "-id" })))).toContain(">Source</a></th>");
    expect(await html(SubclassPage(sub("armor", "cloth", { q: "#" + plain })))).toContain(">Source</a></th>");
    const epic = CLIENT_TAXONOMY.items.find((r) => r[1] === 4 && r[2] === 1 && r[4] === 4);
    if (epic && epic[0] !== dropped) {
      const filtered = await html(SubclassPage(sub("armor", "cloth", { quality: "epic", unnamed: "1" })));
      // The menu counts with the quality on (no epic cloth has a source, so it has nothing to offer); the column stays.
      expect(filtered).not.toContain('data-filter="src"');
      expect(filtered).toContain(">Source</a></th>");
    }
    // A category where no item has a source has neither the menu nor the column.
    expect(await html(SubclassPage(sub("armor", "plate")))).not.toContain(">Source</a></th>");
    const only = await html(SubclassPage(sub("armor", "cloth", { src: "drop", quality: "epic" })));
    expect(only).toContain("No items match these filters.");
    expect(only).toContain('href="/database/items/armor/cloth?src=drop"');
    const hit = await html(SubclassPage(sub("armor", "cloth", { src: "drop", sort: "-seen" })));
    expect(hit).toContain(`href="/database/items/${dropped}"`);
    expect(hit.match(/<tr /g)).toHaveLength(1);
    // The source menu turns it off, the other menus and the header links keep it, and the name box carries it as a hidden field.
    expect(hit).toContain('href="/database/items/armor/cloth?sort=-seen"');
    expect(hit).toContain('href="/database/items/armor?src=drop&amp;sort=-seen"');
    // (The quality menu offers the qualities of the rows the list can show: here the reported item's.)
    expect(hit).toMatch(/href="\/database\/items\/armor\/cloth\?quality=[a-z]+&amp;src=drop&amp;sort=-seen"/);
    expect(hit).toMatch(/<input[^>]*name="src"[^>]*value="drop"|<input[^>]*value="drop"[^>]*name="src"/);
  } finally {
    facts.rates = [];
  }
});

test("a Sort menu offers every column's order, for a phone where only the name column shows", async () => {
  const page = await html(items());
  const menu = page.split('data-filter="sort"')[1]?.split("</details>")[0] ?? "";
  for (const label of ["Name", "Type", "Slot", "Item level", "Req. level", "Source", "ID"]) expect(menu).toContain(`>${label}<`);
  expect(menu).toContain('href="/database/items?sort=-ilvl"');
  expect(menu).toContain('href="/database/items?sort=name"');
  // The default order (named items first) is the menu's reset choice; a chosen order is named on the menu's button.
  expect(menu).toMatch(/href="\/database\/items"[^>]*>(?:<[^>]*>)*Named first/);
  expect(await html(items({ sort: "-ilvl" }))).toMatch(/data-filter="sort"(?:[^<]|<(?!\/summary>))*Sort: <span class="text-fg">Item level<\/span>/);
});

test("a quality filter with no sort chosen lists by item level, highest first; a chosen sort stays", async () => {
  const ids = (page: string) => [...(page.split("<tbody")[1] ?? "").matchAll(/<tr[^>]*>[\s\S]*?href="\/database\/items\/(\d+)/g)].map((m) => m[1]);
  const epic = await html(items({ quality: "epic" }));
  expect(ids(epic).length).toBeGreaterThan(0);
  expect(ids(epic)).toEqual(ids(await html(items({ quality: "epic", sort: "-ilvl" }))));
  expect(epic).toMatch(/aria-sort="descending"[^>]*>(?:<[^>]*>)*Item level/);
  const menu = epic.split('data-filter="sort"')[1]?.split("</details>")[0] ?? "";
  expect(menu).toMatch(/href="\/database\/items\?quality=epic"[^>]*>(?:<[^>]*>)*Item level, highest first/);
  // The plain list keeps named-first, and an explicit order wins over the quality default.
  expect(await html(items())).not.toMatch(/aria-sort="descending"[^>]*>(?:<[^>]*>)*Item level/);
  expect(ids(await html(items({ quality: "epic", sort: "name" })))).toEqual(ids(await html(items({ quality: "epic", sort: "name" }))));
  expect(await html(items({ quality: "epic", sort: "name" }))).toMatch(/aria-sort="ascending"[^>]*>(?:<[^>]*>)*Name/);
});

test("a quality filter's item-level order is named above the list, so a phone (name column only) sees it too", async () => {
  expect(await html(items({ quality: "epic" }))).toMatch(/data-sort-note[^>]*>Sorted by item level, highest first\./);
  for (const search of [{}, { quality: "epic", sort: "name" }, { slot: "feet" }] as Record<string, string>[]) {
    expect(await html(items(search)), JSON.stringify(search)).not.toContain("data-sort-note");
  }
});

test("each menu counts what the list would hold with every other filter on (faceted counts)", async () => {
  const T = CLIENT_TAXONOMY;
  const count = (page: string, menu: string, label: string) => {
    const part = page.split(`data-filter="${menu}"`)[1]?.split("</details>")[0] ?? "";
    const m = new RegExp(`>${label}</span><span class="tabular-nums text-muted">([\\d,]+)<`).exec(part);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  };
  const isEpic = (r: (typeof T.items)[number]) => r[4] === 4;
  const isFeet = (r: (typeof T.items)[number]) => slotOf(r[3])?.slug === "feet";
  const epic = await html(items({ quality: "epic" }));
  // The Slot and Class menus honour the quality; the Quality menu ignores its own filter.
  expect(count(epic, "slot", "Feet")).toBe(T.items.filter((r) => isEpic(r) && isFeet(r)).length);
  expect(count(epic, "class", "All classes")).toBe(T.items.filter(isEpic).length);
  const armor = T.classes.find((c) => c.slug === "armor")!;
  expect(count(epic, "class", "Armor")).toBe(T.items.filter((r) => isEpic(r) && r[1] === armor.id).length);
  expect(count(epic, "quality", "Rare")).toBe(T.items.filter((r) => r[4] === 3).length);
  // Two filters: each menu counts with the other one on.
  const both = await html(items({ quality: "epic", slot: "feet" }));
  expect(count(both, "quality", "Epic")).toBe(T.items.filter((r) => isEpic(r) && isFeet(r)).length);
  expect(count(both, "slot", "Chest")).toBe(T.items.filter((r) => isEpic(r) && ["chest"].includes(slotOf(r[3])?.slug ?? "")).length);
  // A class page's Type menu counts its types with the filters on.
  const cloth = T.subclasses.find((s) => s.classId === armor.id && s.slug === "cloth")!;
  const armorEpic = await html(ItemPage(props("armor", { quality: "epic" })));
  expect(count(armorEpic, "type", "Cloth")).toBe(T.items.filter((r) => isEpic(r) && r[1] === armor.id && r[2] === cloth.id).length);
});

test("a vendor's zone column names released zones only; a zone held back from the site is a dash, never a raw id", async () => {
  const seen = { evidence: "observed", build: null, installs: 4, firstSeen: "2026-11-20T00:00:00.000Z", lastSeen: "2026-11-25T00:00:00.000Z" };
  const itemId = CLIENT_TAXONOMY.items[0][0];
  observed.edges = [
    { ...seen, fromKind: "item", fromId: itemId, rel: "sold_by", toKind: "npc", toId: 900001 },
    { ...seen, fromKind: "item", fromId: itemId, rel: "sold_by", toKind: "npc", toId: 900002 },
    // 2548 is a zone map.json holds back (heldBackZones); 1411 is Durotar, a released zone with a page.
    { ...seen, fromKind: "npc", fromId: 900001, rel: "located_in", toKind: "zone", toId: 2548 },
    { ...seen, fromKind: "npc", fromId: 900002, rel: "located_in", toKind: "zone", toId: 1411 },
  ];
  try {
    const page = await html(ItemPage(props(String(itemId))));
    expect(page).toContain(">Zone<");
    expect(page).toContain(">Durotar</a>");
    expect(page).not.toMatch(/zone 2548/i);
    expect(page).not.toContain("Riverglades");
  } finally {
    observed.edges = [];
  }
});

test("development leftovers are out of a list by default, counted honestly, and one click or an id brings them back", async () => {
  const cloth = CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === 1).map((r) => r[0]);
  const [dev, real] = cloth;
  const total = cloth.length;
  const name = (itemId: number, label: string) => ["a", "b", "c"].map((installId) => ({ installId, itemId, name: label }));
  facts.names = [...name(dev, "Deprecated Cloth Cap"), ...name(real, "Linen Cap")];
  try {
    const list = await html(SubclassPage(sub("armor", "cloth", { unnamed: "1" })));
    expect(list).toContain("Linen Cap");
    expect(list).not.toContain("Deprecated Cloth Cap");
    // The total, the title and the control all say one item is held back.
    expect(list).toContain(`>${(total - 1).toLocaleString("en-US")}</span> items`);
    expect(list).toContain("Show 1 development leftover");
    expect(list).toContain('href="/database/items/armor/cloth?dev=1&amp;unnamed=1"');
    // The plain list folds the unnamed items away, so its title counts the one named item it shows.
    expect(String((await subclassMetadata(sub("armor", "cloth"))).title)).toMatch(/: 1 Item$/);
    expect(String((await subclassMetadata(sub("armor", "cloth", { unnamed: "1" }))).title)).toContain(`${(total - 1).toLocaleString("en-US")} Items`);
    // Asked for, the leftover is listed and the control turns around; the view is its own URL and stays out of search.
    const all = await html(SubclassPage(sub("armor", "cloth", { dev: "1", unnamed: "1" })));
    expect(all).toContain("Deprecated Cloth Cap");
    expect(all).toContain(`>${total.toLocaleString("en-US")}</span> items`);
    expect(all).toContain("Hide 1 development leftover");
    expect(all).toContain('href="/database/items/armor/cloth?unnamed=1"');
    expect(all).toContain("dev=1&amp;unnamed=1&amp;sort=");
    const m = await subclassMetadata(sub("armor", "cloth", { dev: "1", unnamed: "1" }));
    expect(m.robots).toMatchObject({ index: false });
    expect(m.alternates?.canonical).toBe("/database/items/armor/cloth");
    // Its id finds it without the switch; its name does not.
    expect(await html(SubclassPage(sub("armor", "cloth", { q: String(dev) })))).toContain("Deprecated Cloth Cap");
    expect(await html(SubclassPage(sub("armor", "cloth", { q: "cloth cap" })))).not.toContain("Deprecated Cloth Cap");
    expect(await html(SubclassPage(sub("armor", "cloth", { q: "cloth cap", dev: "1" })))).toContain("Deprecated Cloth Cap");
    // Its own page says what it is, and stays out of search.
    const page = await html(ItemPage(props(String(dev))));
    expect(page).toContain("The game files mark this as a development item");
    expect((await generateMetadata(props(String(dev)))).robots).toMatchObject({ index: false });
    expect(await html(ItemPage(props(String(real))))).not.toContain("development item");
  } finally {
    facts.names = [];
  }
});

test("items no source names are one line above the list, sort last when shown, and the unrecorded view lists them plainly", async () => {
  const cloth = CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === 1);
  const [first, second] = cloth.map((r) => r[0]);
  const name = (itemId: number, label: string) => ["a", "b", "c"].map((installId) => ({ installId, itemId, name: label }));
  facts.names = [...name(second, "Linen Cap")];
  const total = cloth.length;
  try {
    const list = await html(SubclassPage(sub("armor", "cloth")));
    // Only the named row is listed; the line counts the rest and says when names come.
    expect(list.match(/<tr /g)).toHaveLength(1);
    expect(list).toContain("Linen Cap");
    expect(list).not.toContain(`ID ${first}<`);
    expect(list).toContain(`${(total - 1).toLocaleString("en-US")} items the game files do not name yet.`);
    expect(list).toMatch(/Their names arrive from the addon (after launch on November 4, 2026|as players see them)\./);
    expect(list).toContain('href="/database/items/armor/cloth?unnamed=1"');
    expect(list).toContain(`>${"1"}</span> item`);
    // One line holds what is held back, with a toggle for each part.
    expect(list.match(/data-hidden-items/g)).toHaveLength(1);
    expect(list).toContain(`Show ${(total - 1).toLocaleString("en-US")} unnamed items`);
    // Expanded: the named row first, then the ids with the placeholder tile; the view is its own URL, noindex.
    const open = await html(SubclassPage(sub("armor", "cloth", { unnamed: "1" })));
    expect(open.indexOf("Linen Cap")).toBeLessThan(open.indexOf(`>Unnamed item <span class="text-meta font-normal text-muted">ID ${first}</span>`));
    expect(open).toContain(`>${total.toLocaleString("en-US")}</span> items`);
    expect(open).toContain(`Hide the ${(total - 1).toLocaleString("en-US")} unnamed items`);
    // Without the asset files there is no icon, not even the question mark.
    expect(open).not.toContain("<img");
    const m = await subclassMetadata(sub("armor", "cloth", { unnamed: "1" }));
    expect(m.robots).toMatchObject({ index: false });
    expect(m.alternates?.canonical).toBe("/database/items/armor/cloth");
    // An id lookup finds an unnamed item without the switch.
    expect(await html(SubclassPage(sub("armor", "cloth", { q: String(first) })))).toContain(`>Unnamed item <span class="text-meta font-normal text-muted">ID ${first}</span>`);
    // The unrecorded view is what the reader asked for: plain rows, no fold line.
    const unrecorded = CLIENT_TAXONOMY.items.find((r) => r[1] === 4 && r[2] === 1 && r[4] === null && r[0] !== second);
    if (unrecorded) {
      const view = await html(SubclassPage(sub("armor", "cloth", { quality: "unrecorded" })));
      expect(view).toContain(`>Unnamed item <span class="text-meta font-normal text-muted">ID ${unrecorded[0]}</span>`);
      expect(view).not.toContain("do not name yet");
    }
  } finally {
    facts.names = [];
  }
});

test("with no development names the list shows no control", async () => {
  expect(await html(SubclassPage(sub("armor", "cloth")))).not.toContain("development leftover");
});

test("the profession menu leaves out a development profession unless the leftovers are asked for", async () => {
  const plain = await html(ItemPage(props("trade-goods")));
  expect(plain).toContain("?skill=tailoring");
  expect(plain).not.toContain("Test Profession [DNT]");
  expect(await html(ItemPage(props("trade-goods", { dev: "1" })))).toContain("Test Profession [DNT]");
});

/* ---------- A class context (class hubs) ---------- */

const rows = (page: string) => page.slice(page.indexOf("<tbody"), page.indexOf("</tbody>"));

test("a class context narrows the list to what the class can use by the game files, labelled, and nothing is called best", async () => {
  const plain = await html(SubclassPage(sub("armor", "cloth")));
  const mage = await html(SubclassPage(sub("armor", "cloth", { class: "mage", level: "25", role: "damage" })));
  // Every class has cloth, so the cloth list keeps its rows.
  expect(rows(plain).match(/<tr /g)?.length).toBeGreaterThan(0);
  expect(rows(mage)).toBe(rows(plain));
  expect(mage).toContain('href="/classes/mage?level=25&amp;role=damage"');
  expect(mage).toContain("Only items a Mage can use by level 25: weapon and armor types from the class&#x27;s proficiencies and each item&#x27;s class restriction, found in game files, unconfirmed.");
  expect(mage).toContain("The role does not change the list.");
  // Plate is a page of its own: a Mage has none of it, at any level.
  const plate = await html(SubclassPage(sub("armor", "plate", { class: "mage" })));
  expect(plate).toContain("No items in this category a Mage can use.");
  expect(plate).toContain("Only items a Mage can use: ");
  for (const page of [mage, plate]) expect(page).not.toMatch(/best in slot|\bBiS\b|best for|recommended/i);
  expect(plain).not.toContain("data-class-context");
});

test("plate shows for a Warrior from level 40, and the chip's cross takes the narrowing off", async () => {
  const at39 = await html(SubclassPage(sub("armor", "plate", { class: "warrior", level: "39" })));
  const at40 = await html(SubclassPage(sub("armor", "plate", { class: "warrior", level: "40" })));
  expect(at39).toContain("No items in this category a Warrior can use by level 39.");
  expect(rows(at40).match(/<tr /g)?.length).toBeGreaterThan(0);
  expect(at39).toContain('href="/database/items/armor/plate"');
});

test("the all-items list for a Mage counts fewer items, keeps cloth and wands, and says how many the files do not decide", async () => {
  const page = await html(items({ class: "mage" }));
  const total = Number(/>([\d,]+)<\/span> items/.exec(page)![1].replace(/,/g, ""));
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThan(CLIENT_TAXONOMY.items.length);
  expect(page).toMatch(/[\d,]+ items the files do not decide for a class \(rings, relics, items with no class data\) are kept\./);
  // The class menu counts what the narrowed list holds.
  expect(page).toContain(`>${total.toLocaleString("en-US")}</span>`);
  const wands = await html(SubclassPage(sub("weapons", "wands", { class: "mage" })));
  expect(rows(wands).match(/<tr /g)?.length).toBeGreaterThan(0);
  const shields = await html(SubclassPage(sub("armor", "shields", { class: "mage" })));
  expect(shields).toContain("No items in this category a Mage can use.");
});

test("a level offers the required-level filter, on the levels items show; the context never sets it by itself", async () => {
  const page = await html(items({ class: "mage", level: "25" }));
  expect(page).toContain('href="/database/items?req=1-25&amp;class=mage&amp;level=25"');
  expect(page).toContain("Filter to required level 25 or lower");
  // A required level already chosen is kept, and none is offered over it.
  const chosen = await html(items({ req: "11-20", class: "mage", level: "25" }));
  expect(chosen).not.toContain("Filter to required level");
  expect(chosen).toContain('href="/database/items?req=11-20"');
  // Without a level there is nothing to offer.
  expect(await html(items({ class: "mage" }))).not.toContain("Filter to required level");
});

test("a required level the menu does not list shows as its own choice, so the filter the level offers is visible", async () => {
  const page = await html(items({ req: "1-25", class: "mage", level: "25" }));
  expect(page).toMatch(/Req\. level: <span class="text-fg">1–25<\/span>/);
  expect(page).toContain('href="/database/items?class=mage&amp;level=25"');
});

test("taking the context off keeps every filter; the list's own links, menus and name box keep the context", async () => {
  const page = await html(SubclassPage(sub("armor", "cloth", { quality: "rare,epic", sort: "-id", class: "mage", level: "25", role: "damage" })));
  // The chip's cross: the same view without the context.
  expect(page).toContain('href="/database/items/armor/cloth?quality=rare,epic&amp;sort=-id"');
  // A quality choice, the type menu and Clear filters keep the context; Clear filters keeps nothing else.
  expect(page).toContain('href="/database/items/armor/cloth?quality=epic&amp;sort=-id&amp;class=mage&amp;level=25&amp;role=damage"');
  expect(page).toContain('href="/database/items/armor?quality=rare,epic&amp;sort=-id&amp;class=mage&amp;level=25&amp;role=damage"');
  expect(page).toContain('href="/database/items/armor/cloth?class=mage&amp;level=25&amp;role=damage"');
  expect(page).toMatch(/<input[^>]*name="role"[^>]*value="damage"/);
});

test("an old singular category address moves to the plural one with its class context, when the context reads", async () => {
  await expect(html(ItemPage(props("weapon", { quality: "rare", class: "mage", level: "25" })))).rejects.toThrow(/^NEXT_REDIRECT \/database\/items\/weapons\?quality=rare&class=mage&level=25$/);
  await expect(html(SubclassPage(sub("weapon", "one-handed-swords", { class: "warrior", role: "tank" })))).rejects.toThrow(/^NEXT_REDIRECT \/database\/items\/weapons\/one-handed-swords\?class=warrior&role=tank$/);
  // A context the page cannot read is not carried on.
  await expect(html(ItemPage(props("weapon", { quality: "rare", class: "deathknight" })))).rejects.toThrow(/^NEXT_REDIRECT \/database\/items\/weapons\?quality=rare$/);
});

test("a class context the page cannot read is named and left out, and the page is not a 404", async () => {
  const page = await html(items({ class: "deathknight", sort: "name" }));
  expect(page).toContain("&quot;deathknight&quot; is not one of the nine classes. This page leaves the class out.");
  expect(page).toContain('href="/database/items?sort=name"');
  expect(page).not.toContain("class=deathknight");
});

test("an address with a class context is noindex, with the plain category as its canonical", async () => {
  for (const search of [{ class: "mage" }, { class: "mage", level: "25", role: "damage" }, { class: "deathknight" }, { class: "mage", page: "2" }] as Record<string, string>[]) {
    const m = await subclassMetadata(sub("armor", "cloth", search));
    expect(m.robots, JSON.stringify(search)).toMatchObject({ index: false, follow: true });
    expect(m.alternates?.canonical, JSON.stringify(search)).toBe("/database/items/armor/cloth");
  }
  const { generateMetadata: allMetadata } = await import("./page");
  const all = await allMetadata({ searchParams: Promise.resolve({ class: "mage", level: "25" }) });
  expect(all.robots).toMatchObject({ index: false, follow: true });
  expect(all.alternates?.canonical).toBe("/database/items");
});

test("with upload storage out of reach, an item page and the item lists are marked degraded for the edge cache", async () => {
  const id = String(CLIENT_TAXONOMY.items[0]![0]);
  expect(edgeDegraded(await html(ItemPage(props(id))))).toBe(false);
  expect(edgeDegraded(await html(items()))).toBe(false);
  facts.unreachable = true;
  try {
    expect(edgeDegraded(await html(ItemPage(props(id))))).toBe(true);
    expect(edgeDegraded(await html(items()))).toBe(true);
    expect(edgeDegraded(await html(SubclassPage(sub("armor", "cloth"))))).toBe(true);
  } finally {
    facts.unreachable = false;
  }
});

test("the Slot menu lists the slots in the character window's order, head to feet, then the weapons", async () => {
  const labels = (page: string) => [...(page.split('data-filter="slot"')[1]?.split("</details>")[0] ?? "").matchAll(/class="fm-lbl[^"]*">([^<]+)</g)].map((m) => m[1]);
  const order = ["Head", "Neck", "Shoulder", "Back", "Chest", "Shirt", "Tabard", "Wrist", "Hands", "Waist", "Legs", "Feet", "Finger", "Trinket",
    "Main Hand", "One-Hand", "Two-Hand", "Off Hand", "Shield", "Held In Off-hand", "Ranged", "Thrown", "Ammo", "Quiver", "Relic", "Bag"];
  for (const page of [await html(items()), await html(ItemPage(props("weapons"))), await html(ItemPage(props("armor")))]) {
    const shown = labels(page);
    expect(shown.length).toBeGreaterThan(1);
    expect(shown.every((s) => order.includes(s)), shown.join(", ")).toBe(true);
    expect(shown).toEqual([...shown].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  }
});

test("a category's title counts what its list shows: the same filters, the unnamed items folded away the same", async () => {
  const plate = CLIENT_TAXONOMY.subclasses.find((s) => s.classId === 4 && s.slug === "plate")!;
  const ids = CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === plate.id).map((r) => r[0]);
  const feet = CLIENT_TAXONOMY.items.find((r) => r[1] === 4 && r[2] === plate.id && slotOf(r[3])?.slug === "feet")![0];
  // Three named plate items, one of them boots: the lists fold the rest away as unnamed.
  facts.names = [...ids.slice(0, 2), feet].flatMap((itemId) => ["a", "b", "c"].map((installId) => ({ installId, itemId, name: `Plate ${itemId}` })));
  const shown = (page: string) => /([\d,]+)<\/span> items?</.exec(page)?.[1];
  try {
    for (const [meta, page] of [
      [await generateMetadata(props("armor")), await html(ItemPage(props("armor")))],
      [await subclassMetadata(sub("armor", "plate")), await html(SubclassPage(sub("armor", "plate")))],
      [await subclassMetadata(sub("armor", "plate", { slot: "feet" })), await html(SubclassPage(sub("armor", "plate", { slot: "feet" })))],
    ] as const) {
      const count = shown(page);
      expect(count).toBeDefined();
      expect(String(meta.title)).toMatch(new RegExp(`: (All )?${count} Items?$`));
      expect(String(meta.description)).toContain(`All ${count} `);
    }
  } finally {
    facts.names = [];
  }
});

// QA round 13: the Sold by tab said "last seen 43 h ago" over rows saying "last seen 2026-11-26". Rows give the day in
// the site's day form; the line above keeps its relative time only beside the absolute one in its title.
test("an item's Sold by rows give the day as Nov 25, 2026, and the line above pairs its relative time with the absolute one", async () => {
  const seen = { evidence: "observed", build: null, installs: 4, firstSeen: "2026-11-20T00:00:00.000Z", lastSeen: "2026-11-25T03:11:00.000Z" };
  const itemId = CLIENT_TAXONOMY.items[0][0];
  observed.edges = [{ ...seen, fromKind: "item", fromId: itemId, rel: "sold_by", toKind: "npc", toId: 900001 }];
  try {
    const page = await html(ItemPage(props(String(itemId))));
    expect(page).toContain("4 installs, last seen Nov 25, 2026");
    expect(page).not.toContain("last seen 2026-11-25");
    expect(page).toMatch(/last seen <time dateTime="2026-11-25T03:11:00.000Z" title="Nov 25, 2026, 03:11 UTC">[^<]+ ago<\/time>/);
  } finally {
    observed.edges = [];
  }
});

test("on a phone the active filters show under the Filters button as chips, each a link that drops that filter alone", async () => {
  const page = await html(SubclassPage(sub("armor", "plate", { slot: "feet", quality: "epic" })));
  const row = /<p data-filter-chips[^>]*>([\s\S]*?)<\/p>/.exec(page);
  expect(row).not.toBeNull();
  // Shown below 640 px only: from there the menus show their own choices.
  expect(row![0]).toMatch(/class="[^"]*sm:hidden/);
  expect(row![1]).toMatch(/<a href="\/database\/items\/armor\/plate\?quality=epic"[^>]*>Feet<span aria-hidden="true">×<\/span><span class="sr-only">\(remove\)<\/span><\/a>/);
  expect(row![1]).toMatch(/<a href="\/database\/items\/armor\/plate\?slot=feet"[^>]*>Epic<span aria-hidden="true">×/);
  const plain = await html(SubclassPage(sub("armor", "plate")));
  expect(plain).not.toContain("data-filter-chips");
});

test("rows whose name repeats on the page say what tells them apart beside the name", async () => {
  const swords = CLIENT_TAXONOMY.subclasses.find((s) => s.slug === "one-handed-swords")!;
  const [a, b, c] = CLIENT_TAXONOMY.items.filter((r) => r[1] === swords.classId && r[2] === swords.id).map((r) => r[0]).slice(-3);
  const name = (itemId: number, n: string) => ["a", "b", "c"].map((installId) => ({ installId, itemId, name: n }));
  try {
    facts.names = [...name(a!, "Twin Blade"), ...name(b!, "Twin Blade"), ...name(c!, "Lone Blade")];
    const list = await html(SubclassPage(sub("weapons", "one-handed-swords", { q: "blade" })));
    const row = (id: number) => list.split("<tr").find((r) => r.includes(`href="/database/items/${id}"`)) ?? "";
    // No item level in the tooltips here, so the IDs tell them apart.
    expect(row(a!)).toMatch(new RegExp(`>Twin Blade</a>(?:<span class="sr-only">[^<]*</span>)?<span[^>]*>ID ${a}</span>`));
    expect(row(b!)).toMatch(new RegExp(`>Twin Blade</a>(?:<span class="sr-only">[^<]*</span>)?<span[^>]*>ID ${b}</span>`));
    expect(row(c!)).not.toContain(`>ID ${c}</span>`);
  } finally {
    facts.names = [];
  }
});

test("#1923 an off-bracket level range moves to its bracket on the page too (an RSC request), and one no bracket holds is a 404", async () => {
  await expect(html(SubclassPage(sub("armor", "cloth", { ilvl: "13-27", quality: "epic" })))).rejects.toThrow("NEXT_REDIRECT /database/items/armor/cloth?quality=epic&ilvl=11-20");
  await expect(subclassMetadata(sub("armor", "cloth", { req: "7" }))).rejects.toThrow("NEXT_REDIRECT /database/items/armor/cloth?req=1-10");
  await expect(html(SubclassPage(sub("armor", "cloth", { req: "61-70" })))).rejects.toThrow("NEXT_NOT_FOUND");
  // A bracket renders.
  expect(await html(SubclassPage(sub("armor", "cloth", { ilvl: "11-20" })))).toContain("<h1");
});

test("#1923 a page past the end of the list is a 404, even with a level filter, and the last page still renders", async () => {
  await expect(html(SubclassPage(sub("armor", "cloth", { page: "9999" })))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(SubclassPage(sub("armor", "cloth", { page: "9999", ilvl: "11-20" })))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(subclassMetadata(sub("armor", "cloth", { page: "9999" }))).rejects.toThrow("NEXT_NOT_FOUND");
  expect(await html(SubclassPage(sub("armor", "cloth", { page: "2" })))).toContain("<h1");
});
