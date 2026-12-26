import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  missingTip: false, iconOnly: new Map<number, string>(),
  assets: null as unknown, names: [] as unknown[], tipCalls: [] as number[][], levelCalls: [] as number[][], matched: null as unknown,
  levels: new Map<number, { level: number; required: number; binding: number }>(),
  progress: [] as { fact: "armor"; reporters: number; build: string }[],
  renders: null as unknown, renderCalls: 0,
  indexed: true, tipLines: [] as string[],
}));
vi.mock("@/lib/game-renders", () => ({ loadRenders: async () => { state.renderCalls++; return state.renders; } }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => state.assets,
  loadItemNames: async () => state.matched,
  loadItemTips: async (_assets: unknown, ids: readonly number[]) => {
    state.tipCalls.push([...ids]);
    if (state.missingTip) return new Map();
    return new Map(ids.map((id) => [id, { name: `Game name ${id}`, color: "#fff", quality: "Common", icon: `https://assets.example.test/b/icons/i${id}.webp`, lines: state.tipLines, partial: false, why: [], label: "found in game files, unconfirmed · build 1.60.1.70450", level: 0, required: 0, binding: 0, ...state.levels.get(id) }]));
  },
  // The lists' level and binding filters and sorts: the same numbers as the tooltips above, without them.
  loadItemLevels: async (_assets: unknown, ids: readonly number[]) => {
    state.levelCalls.push([...ids]);
    if (state.missingTip) return new Map();
    return new Map(ids.map((id) => [id, { level: 0, required: 0, binding: 0, ...state.levels.get(id) }]));
  },
  // The item page's read for an item without a tooltip: its icon, and whether the build's item index was read.
  readItemTips: async (_assets: unknown, ids: readonly number[]) => ({
    tips: new Map(), unreachable: false, degraded: false, indexed: state.indexed,
    icons: new Map(ids.flatMap((id) => (state.iconOnly.has(id) ? [[id, state.iconOnly.get(id)!] as const] : []))),
  }),
}));
vi.mock("@/lib/item-icons", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/item-icons")>()),
  loadItemIcons: async (_assets: unknown, ids: readonly number[]) => new Map(ids.flatMap((id) => (state.iconOnly.has(id) ? [[id, state.iconOnly.get(id)!] as const] : []))),
}));
vi.mock("@/lib/rollup-compute", () => ({
  loadItemFacts: async () => ({ rates: [], names: state.names, npcs: [], unreachable: false }),
  loadWorldFacts: async () => ({ npcs: [], quests: [], vendors: [], unreachable: false }),
  loadInstanceFacts: async () => ({ entrances: [], encounters: [], sightings: [], unreachable: false, dataAsOf: null }),
  loadCraftedItems: async () => ({ items: new Set<number>(), unreachable: false }),
  loadObservedEdges: async () => ({ edges: [], unreachable: false, dataAsOf: null }),
  loadLootTables: async () => ({ tables: { sources: new Map(), leftOut: 0 }, unreachable: false, dataAsOf: null }),
  loadReportedItemFacts: async () => ({ shown: [], contested: [], progress: state.progress, unreachable: false }),
}));
vi.mock("@/lib/upload-store", () => ({ STORAGE_UNREACHABLE: "Storage unavailable", uploadStore: { loadCompletion: async () => ({ state: null, dataAsOf: null, unreachable: true }), loadCensus: async () => ({ rows: [], dataAsOf: null, unreachable: false }) } }));
vi.mock("next/link", () => ({ default: ({ href, children, style, title }: { href: string; children: ReactNode; style?: object; title?: string }) => <a href={href} title={title} style={style}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, useRouter: () => ({ push: () => {} }) }));

import ItemPage, { generateMetadata } from "./[id]/page";
import SubclassPage, { generateMetadata as subclassMetadata } from "./[id]/[subclass]/page";
import { NAME_TITLE } from "./category-page";
import { CREDIT } from "@/lib/talents/assets";
import { CLIENT_EDGES } from "@/lib/edges";
import { CLIENT_TAXONOMY, NAME_SOURCE } from "@/lib/items";
import { PER_PAGE } from "../list-parts";
import sitemap from "@/lib/site-sitemap";

const BASE = "https://assets.example.test/b";
const made = CLIENT_EDGES.find((e) => e.rel === "created_by")!;
const assets = {
  base: BASE, version: "1.60.1.70450", label: "found in game files, unconfirmed",
  classes: new Map(), professions: new Map(), maps: [], familyIcons: new Map(),
  spellIcons: new Map([[made.toId, `${BASE}/icons/spell.webp`]]),
};
const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const props = (id: string) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });
const agreed = (itemId: number) => ["a", "b", "c"].map((installId) => ({ installId, itemId, name: `Agreed ${itemId}` }));

beforeEach(() => { state.iconOnly = new Map(); state.missingTip = false; state.assets = null; state.names = []; state.tipCalls = []; state.levelCalls = []; state.matched = null; state.levels = new Map(); state.progress = []; state.renders = null; state.renderCalls = 0; state.indexed = true; state.tipLines = []; });

test("a below-threshold item fact shows report progress even without a game-file tooltip", async () => {
  state.progress = [{ fact: "armor", reporters: 1, build: "1.60.1.70450" }];
  const page = await html(ItemPage(props(String(made.fromId))));
  expect(page).toContain("Armor: 1 of 3 installs reported");
  expect(page).toContain("Not yet confirmed");
  expect(state.tipCalls).toEqual([]);
});

test("an unreported item: the creating spell's icon, but no game file tooltip; the credit is the site footer's", async () => {
  state.assets = assets;
  const page = await html(ItemPage(props(String(made.fromId))));
  expect(page).toContain(`${BASE}/icons/spell.webp`);
  expect(page).not.toContain(CREDIT);
  expect(page).not.toContain(`i${made.fromId}.webp`);
  expect(state.tipCalls).toEqual([]);
});

test("without the manifest there is no icon and no credit", async () => {
  const page = await html(ItemPage(props(String(made.fromId))));
  expect(page).not.toContain("<img");
  expect(page).not.toContain(CREDIT);
});

test("a category list asks for game file names and icons only for items players reported", async () => {
  state.assets = assets;
  const cloth = CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === 1).slice(0, 3).map((r) => r[0]);
  state.names = agreed(cloth[1]);
  const page = await html(SubclassPage({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve({}) }));
  expect(state.tipCalls).toEqual([[cloth[1]]]);
  expect(page).toContain(`i${cloth[1]}.webp`);
  expect(page).not.toContain(`i${cloth[0]}.webp`);
  // The players' agreed name wins over the game file name.
  expect(page).toContain(`Agreed ${cloth[1]}`);
  // The credit is the site footer's now (density spec, 2026-10-20), not a line on the list.
  expect(page).not.toContain(CREDIT);
});

/** Names the game files and the Warcraft Wiki agree on, as loadItemNames gives them, for the given ids. */
const matchedNames = (ids: number[]) => ({
  version: "1.60.1.70450",
  wiki: { name: "Warcraft Wiki (Internet Archive dump, 2023-11-13)", url: "https://warcraft.wiki.gg" },
  names: new Map(ids.map((id) => [id, { name: `Wiki name ${id}`, color: "#a335ee", quality: 4, wikiPage: `https://warcraft.wiki.gg/wiki/Wiki_${id}` }])),
});
const clothIds = () => CLIENT_TAXONOMY.items.filter((r) => r[1] === 4 && r[2] === 1).map((r) => r[0]);
const cloth = () => SubclassPage({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve({}) });

test("a named item the files give only an icon for (no ItemSparse row) shows that icon, unconfirmed, not the question mark", async () => {
  state.assets = assets;
  state.missingTip = true;
  state.matched = matchedNames([7230]);
  state.iconOnly = new Map([[7230, `${BASE}/icons/135661.webp`]]);
  const page = await html(ItemPage(props("7230")));
  expect(page).toMatch(new RegExp(`<img src="${BASE}/icons/135661\\.webp"[^>]*border-q-epic`));
  expect(page).not.toContain(`${BASE}/icons/134400.webp`);
  expect(page).toContain("data-unconfirmed");
});

test("the audited item keeps its quality when its icon and taxonomy quality are missing: the question mark from the asset folder, the theme's token on the name", async () => {
  state.assets = assets;
  state.missingTip = true;
  state.matched = matchedNames([7230]);
  const page = await html(ItemPage(props("7230")));
  expect(page).toMatch(new RegExp(`<img src="${BASE}/icons/134400\\.webp"[^>]*border-q-epic`));
  expect(page).toMatch(/<h1 class="[^"]*text-q-epic"[^>]*>Wiki name 7230<\/h1>/);
  expect(page).not.toContain("<h1 style=");
  expect(page).not.toContain("border-dashed");
});

// Eye of Rend: no ItemSparse row, so the names file has its name from the wiki alone, with no quality (loadItemNames).
const eyeOfRend = () => ({
  version: "1.60.1.70450",
  wiki: { name: "Warcraft Wiki (Internet Archive dump, 2023-11-13)", url: "https://warcraft.wiki.gg" },
  names: new Map([[12587, { name: "Eye of Rend", color: "#ffffff", wikiPage: "https://warcraft.wiki.gg/wiki/Eye_of_Rend", source: "wiki" as const }]]),
});
const frameOf = (page: string) => page.slice(page.indexOf("data-tooltip-frame"), page.indexOf("</section>", page.indexOf("data-tooltip-frame")));

test("an item the files carry nothing for says so inside the box, with the build read, and claims no quality", async () => {
  state.assets = assets;
  state.missingTip = true;
  state.matched = eyeOfRend();
  const page = await html(ItemPage(props("12587")));
  expect(frameOf(page)).toMatch(/data-card-missing[^>]*>The game files read so far carry no stats for this item \(build 70450\)</);
  // No quality is known: the title is plain, and neither the summary nor the facts call it Common.
  expect(page).toMatch(/<h1 class="(?![^"]*text-q-)[^"]*"[^>]*>Eye of Rend<\/h1>/);
  expect(page).not.toMatch(/Leather · common/i);
});

test("without the build's item index read, the box says nothing about what the files hold", async () => {
  state.assets = assets;
  state.missingTip = true;
  state.indexed = false;
  state.matched = eyeOfRend();
  expect(await html(ItemPage(props("12587")))).not.toContain("data-card-missing");
});

test("a covered item: no line about missing stats, and its sell price as a fact when the files give one", async () => {
  state.assets = assets;
  state.matched = matchedNames([7230]);
  state.tipLines = ["Binds when equipped", "Sell Price: 1g 2s 3c"];
  const page = await html(ItemPage(props("7230")));
  expect(page).not.toContain("data-card-missing");
  expect(page).toMatch(/Sell price<\/dt><dd[^>]*>(?:<[^>]*>)*1g 2s 3c</);
  state.tipLines = ["Binds when equipped"];
  expect(await html(ItemPage(props("7230")))).not.toContain("Sell price");
});

// The build watch's records list 291874 as new in 1.60.1.71091 and 2892's binding and sell price as changed in 71139
// (web/src/data/game-data/changes/). Items already in 71037, the first build compared, have no such fact.
test("an item a compared build added says which build in its facts; one that was there all along says nothing", async () => {
  state.assets = assets;
  state.matched = matchedNames([291874, 7230]);
  expect(await html(ItemPage(props("291874")))).toMatch(/Added in build<\/dt><dd[^>]*>(?:<[^>]*>)*1\.60\.1\.71091</);
  expect(await html(ItemPage(props("7230")))).not.toContain("Added in build");
});

test("an item that shows no tooltip says nothing about the builds that added or changed it", async () => {
  state.assets = assets;
  const page = await html(ItemPage(props("2892")));
  expect(page).not.toContain("Added in build");
  expect(page).not.toContain("Changes across builds");
});

test("an item's changes across builds list the parts each build changed, never the values", async () => {
  state.assets = assets;
  state.matched = matchedNames([2892]);
  const page = await html(ItemPage(props("2892")));
  expect(page).toMatch(/data-slot="changes"[\s\S]*Changed in build (?:<[^>]*>)*1\.60\.1\.71139</);
  expect(page).toMatch(/<li>Binding changed<\/li><li>Sell price changed<\/li>/);
  expect(page).not.toContain("Added in build");
});

test("a category row without an icon shows the question mark from the same asset folder", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.names = agreed(ids[1]);
  state.missingTip = true;
  const page = await html(SubclassPage({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve({ unnamed: "1" }) }));
  expect(page).toContain(`${BASE}/icons/134400.webp`);
  expect(page).not.toContain("assets.everloot.app");
});

test("a named category row the files give only an icon for shows that icon, as its page does, not the question mark", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.missingTip = true;
  state.matched = { ...eyeOfRend(), names: new Map([[ids[0], { name: `Wiki name ${ids[0]}`, color: "#ffffff", wikiPage: "https://warcraft.wiki.gg/wiki/W", source: "wiki" as const }]]) };
  state.iconOnly = new Map([[ids[0], `${BASE}/icons/135661.webp`]]);
  const page = await html(cloth());
  expect(page).toMatch(new RegExp(`<img src="${BASE}/icons/135661\\.webp"[^>]*>(?:<[^>]*>)*Wiki name ${ids[0]}<`));
  expect(page).not.toMatch(new RegExp(`icons/134400\\.webp"[^>]*>(?:<[^>]*>)*Wiki name ${ids[0]}<`));
});

test("a category row shows a name the game files and the wiki agree on, in its quality colour, its source in the hover card and in words for a screen reader, no printed label", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.matched = matchedNames([ids[0]]);
  state.names = agreed(ids[1]);
  const page = await html(cloth());
  expect(page).toContain(`Wiki name ${ids[0]}`);
  expect(page).toContain("color:#a335ee");
  // The source is in the link's hover card (/database/card), not a plain title that would double it.
  expect(page).not.toContain(`title="${NAME_TITLE.wiki}"`);
  // A wiki name says so once, in a note above the table, not under every row (QA round 5: an epic list read
  // "(name from the warcraft wiki)" on each line); the link's text stays the name alone.
  expect(page).toContain(`>Wiki name ${ids[0]}</a>`);
  expect(page).not.toContain("(name from the warcraft wiki)");
  expect(page.match(/data-name-note[^>]*>[^<]*Warcraft Wiki/g)).toHaveLength(1);
  expect(page.indexOf("data-name-note")).toBeLessThan(page.indexOf("<table"));
  expect(page).not.toMatch(/<a [^>]*>[^<]*<span class="sr-only">/);
  // Players' names keep first place and say so; every other row stays "Item N" with none.
  expect(page).toContain(`Agreed ${ids[1]}`);
  expect(page).not.toContain(`title="${NAME_TITLE.players}"`);
  expect(page).toContain(`>Agreed ${ids[1]}</a><span class="sr-only"> (name confirmed by players)</span>`);
  expect(page).not.toContain(`>Item ${ids[2]}<`);
  expect(page).toContain("do not name yet");
  // No source line, no wiki link and no credit line on the list (density spec, 2026-10-20).
  expect(page).not.toContain(NAME_SOURCE.wiki);
  expect(page).not.toContain(NAME_SOURCE.players);
  expect(page).not.toContain("warcraft.wiki.gg/wiki/");
  // Tooltip facts are asked for the matched item and the reported one only, in the list's order: the item players
  // have seen (its agreed name) leads.
  expect(state.tipCalls).toEqual([[ids[1], ids[0]]]);
  expect(await html(SubclassPage({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve({ unnamed: "1" }) }))).toContain(`>Item ${ids[2]}<`);
});

test("a name from the game files alone shows with the unconfirmed marker", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.matched = { ...matchedNames([]), names: new Map([[ids[0], { name: `File name ${ids[0]}`, color: "#a335ee", wikiPage: null, source: "files" }]]) };
  const page = await html(cloth());
  expect(page).toContain(`File name ${ids[0]}`);
  expect(page).toContain('data-badge="files"');
  expect(page).not.toContain(`>File name ${ids[0]}</a><span class="sr-only">`);
});

test("a list with both a wiki name and a files-only name credits the wiki and explains the mark once", async () => {
  state.assets = assets;
  const ids = clothIds();
  const both = matchedNames([ids[0]]);
  state.matched = { ...both, names: new Map<number, object>([...both.names, [ids[1], { name: `File name ${ids[1]}`, color: "#a335ee", wikiPage: null, source: "files" }]]) };
  const page = await html(cloth());
  expect(page).toContain(`File name ${ids[1]}`);
  expect(page.match(/data-files-note/g)).toHaveLength(1);
  expect(page).toMatch(/data-name-note[^>]*>Other names players have not confirmed yet are from the Warcraft Wiki\.</);
  expect(page).not.toContain("marked unconfirmed");
});

test("without the names file a category shows Item N and no wiki credit", async () => {
  const page = await html(cloth());
  expect(page).not.toContain(NAME_TITLE.wiki);
  expect(page).not.toContain("Warcraft Wiki contributors");
});

test("wiki-matched names count toward the half a category needs to be indexed and listed in the sitemap", async () => {
  const ids = clothIds();
  const half = Math.ceil(Math.min(ids.length, PER_PAGE) / 2);
  state.matched = matchedNames(ids.slice(0, half - 1));
  expect((await subclassMetadata({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve({}) })).robots).toMatchObject({ index: false });
  expect((await sitemap())!.map((e) => new URL(e.url).pathname)).not.toContain("/database/items/armor/cloth");
  // One player-agreed name makes up the half with the matched ones.
  state.names = agreed(ids[half - 1]);
  expect((await subclassMetadata({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve({}) })).robots).toMatchObject({ index: true });
  expect((await sitemap())!.map((e) => new URL(e.url).pathname)).toContain("/database/items/armor/cloth");
});

test("an item page with a matched name shows it with its icon and tooltip facts, marked unconfirmed, and is indexed; credits are the footer's", async () => {
  state.assets = assets;
  const id = clothIds()[0];
  state.matched = matchedNames([id]);
  const page = await html(ItemPage(props(String(id))));
  expect(page).toContain(`Wiki name ${id}</h1>`);
  expect(page).toMatch(new RegExp(`data-unconfirmed[^>]*>(?:<[^>]+>)*?<img[^>]*i${id}\\.webp`));
  // The tooltip card, as for an item players reported (DATA_POLICY, item names: facts follow the name), under the name
  // the page and its hover card show (lib/item-tooltip.ts), not a second one.
  expect(page).toMatch(new RegExp(`data-tooltip-frame[^>]*>[\\s\\S]*Wiki name ${id}`));
  expect(page).not.toContain(`Game name ${id}`);
  // No source line on the page: the Warcraft Wiki and Blizzard credits are in the site footer and /methodology#credits.
  expect(page).not.toContain(NAME_SOURCE.wiki);
  expect(page).not.toContain(CREDIT);
  expect(page).not.toMatch(/game files, unconfirmed/i);
  expect(state.tipCalls).toEqual([[id]]);
  const meta = await generateMetadata(props(String(id)));
  expect(meta.title).toBe(`Wiki name ${id} – WoW Forever item`);
  // A description of the page, not of where the name comes from (no provenance in the search snippet).
  expect(meta.description).toMatch(new RegExp(`^Wiki name ${id} is a [a-z]+ Armor item \\(Cloth\\) in WoW: Forever\\.`));
  expect(String(meta.description).replace(`Wiki name ${id}`, "")).not.toMatch(/wiki|game files|build|confirmed/i);
  expect(meta.robots).toMatchObject({ index: true });
  // An item with no name from any source stays "Item N", with no tooltip facts, and out of search.
  const other = clothIds()[1];
  state.tipCalls = [];
  const plain = await html(ItemPage(props(String(other))));
  expect(plain).toContain(`Item ${other}</h1>`);
  expect(plain).not.toContain("Game name");
  expect(state.tipCalls).toEqual([]);
  expect((await generateMetadata(props(String(other)))).robots).toMatchObject({ index: false });
});

test("item level and required level columns, from the tooltip facts of items players reported or the name rule names", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.matched = matchedNames([ids[0]]);
  state.names = agreed(ids[1]);
  for (const id of ids.slice(0, 3)) state.levels.set(id, { level: 17, required: 12, binding: 2 });
  const page = await html(cloth());
  expect(page).toContain(">Item level<");
  expect(page).toContain(">Req. level<");
  // Two rows show their levels; the third has facts in the files but neither a reported item nor a matched name.
  expect(page.match(/>17<\/td>/g)).toHaveLength(2);
  expect(page.match(/>12<\/td>/g)).toHaveLength(2);
  expect(state.tipCalls.flat()).not.toContain(ids[2]);
});

/** The cloth list with these filters: the ids of its rows, in order, and its markup. */
async function clothRows(search: Record<string, string>) {
  const page = await html(SubclassPage({ params: Promise.resolve({ id: "armor", subclass: "cloth" }), searchParams: Promise.resolve(search) }));
  return { page, rows: [...page.matchAll(/<tr[^>]*>[\s\S]*?href="\/database\/items\/(\d+)"/g)].map((m) => Number(m[1])) };
}

test("level and binding filters match only items whose facts show; unknown values never match, whatever the files hold", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.matched = matchedNames(ids.slice(0, 3));
  state.names = agreed(ids[3]);
  state.levels = new Map([
    [ids[0], { level: 15, required: 10, binding: 2 }],
    [ids[1], { level: 25, required: 20, binding: 1 }],
    [ids[2], { level: 15, required: 0, binding: 0 }],
    [ids[3], { level: 18, required: 12, binding: 2 }],
    // In the files, but nobody reported it and the wiki does not name it: never read, never matched.
    [ids[4], { level: 15, required: 10, binding: 2 }],
  ]);
  const ilvl = await clothRows({ ilvl: "11-20" });
  // The item players have seen (its agreed name) leads the default order.
  expect(ilvl.rows).toEqual([ids[3], ids[0], ids[2]]);
  // The filter reads the levels of every row that may show them, and only those; the tooltips only of the rows shown.
  expect(state.levelCalls).toEqual([ids.slice(0, 4)]);
  expect(state.tipCalls).toEqual([[ids[3], ids[0], ids[2]]]);
  // No required level is no value: it does not match a required level range.
  expect((await clothRows({ req: "1-10" })).rows).toEqual([ids[0]]);
  expect((await clothRows({ bind: "none" })).rows).toEqual([ids[2]]);
  expect((await clothRows({ bind: "equip", req: "11-20" })).rows).toEqual([ids[3]]);
  // The filter is on in its menu and removable as a chip when nothing matches.
  const none = await clothRows({ ilvl: "81-999" });
  expect(none.rows).toEqual([]);
  expect(none.page).toContain("Item level 81+");
  expect(none.page).toContain('href="/database/items/armor/cloth"');
});

test("sorting by item level or required level puts known values first, low to high or back, ties by id", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.matched = matchedNames(ids.slice(0, 3));
  state.levels = new Map([[ids[0], { level: 15, required: 10, binding: 2 }], [ids[1], { level: 25, required: 0, binding: 1 }], [ids[2], { level: 15, required: 5, binding: 0 }]]);
  expect((await clothRows({ sort: "-ilvl", unnamed: "1" })).rows.slice(0, 4)).toEqual([ids[1], ids[0], ids[2], ids[3]]);
  expect((await clothRows({ sort: "ilvl", unnamed: "1" })).rows.slice(0, 4)).toEqual([ids[0], ids[2], ids[1], ids[3]]);
  // Item 1's "no required level" sorts with the unknown rows, by id.
  expect((await clothRows({ sort: "req", unnamed: "1" })).rows.slice(0, 3)).toEqual([ids[2], ids[0], ids[1]]);
});

test("the pager and the other filters' links keep the level and binding filters", async () => {
  state.assets = assets;
  const ids = clothIds();
  state.matched = matchedNames(ids);
  for (const id of ids) state.levels.set(id, { level: 15, required: 10, binding: 2 });
  const { page, rows } = await clothRows({ ilvl: "11-20", bind: "equip" });
  expect(rows).toHaveLength(PER_PAGE);
  expect(page).toContain('href="/database/items/armor/cloth?ilvl=11-20&amp;bind=equip&amp;page=2"');
  expect(page).toContain('href="/database/items/armor/cloth?quality=poor&amp;ilvl=11-20&amp;bind=equip"');
  // The name box keeps them as hidden fields.
  expect(page).toContain('name="ilvl" value="11-20"');
  expect(page).toContain('name="bind" value="equip"');
});

const MODEL = { url: `https://assets.example.test/renders/${"b".repeat(32)}.webp`, size: 512 };

test("an item page that shows the item's name and icon shows its model picture in the side column; no credit line of its own", async () => {
  state.assets = assets;
  const id = clothIds()[0];
  state.matched = matchedNames([id]);
  state.renders = { npcs: new Map([[id, { ...MODEL, url: "https://assets.example.test/renders/npc.webp" }]]), items: new Map([[id, MODEL]]) };
  const page = await html(ItemPage(props(String(id))));
  const sidebar = page.split("data-entity-sidebar")[1] ?? "";
  expect(sidebar).toMatch(new RegExp(`^[^>]*><div data-slot="media"><div data-model-picture[^>]*><img src="${MODEL.url}" alt="Model of Wiki name ${id}" width="512" height="512" loading="lazy"`));
  // The item's own picture, never the NPC with the same id.
  expect(page).not.toContain("renders/npc.webp");
  expect(page).not.toContain(CREDIT);
  // An item with no picture: nothing in its place.
  state.renders = { npcs: new Map(), items: new Map() };
  expect(await html(ItemPage(props(String(id))))).not.toContain("data-model-picture");
});

test("an item the page shows no name or icon for gets no picture, and renders.json is not read", async () => {
  state.assets = assets;
  const other = clothIds()[1];
  state.renders = { npcs: new Map(), items: new Map([[other, MODEL]]) };
  const page = await html(ItemPage(props(String(other))));
  expect(page).toContain(`Item ${other}</h1>`);
  expect(page).not.toContain("data-model-picture");
  expect(state.renderCalls).toBe(0);
});
