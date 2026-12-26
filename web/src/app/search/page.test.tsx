import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { buildLoreRelease } from "@/test/lore-release";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

let release = "";
beforeAll(async () => { release = await buildLoreRelease(); });
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); vi.restoreAllMocks(); namesRead.pending = null; siteSearch.names = undefined; facts.quests = null; facts.npcs = null; });

const siteSearch = vi.hoisted(() => ({ groups: [] as unknown[], names: undefined as unknown }));
const namesRead = vi.hoisted(() => ({ pending: null as Promise<unknown> | null }));
vi.mock("@/lib/site-search", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/site-search")>()), siteSearch: async (_q: string, options: { names?: unknown }) => { siteSearch.names = options.names; await options.names; return siteSearch.groups; } }));
vi.mock("@/lib/shown-search-names", () => ({ loadSearchShown: () => (namesRead.pending ?? Promise.resolve({ items: new Map(), npcs: new Map(), quests: new Map() })).then((names) => ({ names, showsTip: () => false })) }));
const icons = vi.hoisted(() => ({ asked: [] as number[][], map: new Map<number, string>() }));
vi.mock("@/lib/item-icons", () => ({ shownItemIcons: async (ids: number[]) => { icons.asked.push(ids); return { icons: icons.map, unknown: icons.map.size ? "https://assets.everloot.app/b/icons/134400.webp" : null }; } }));
// The Characters and Guilds groups load in the browser; here a marker shows where they would sit, and the fallback.
vi.mock("./PeopleResults", () => ({
  default: ({ q, characters, guilds, empty, unasked }: { q: string; characters: boolean; guilds: boolean; empty?: ReactNode; unasked?: ReactNode }) => (
    <div data-people={q} data-kinds={[characters && "characters", guilds && "guilds"].filter(Boolean).join(" ")}>{empty}{unasked && <div data-unasked="">{unasked}</div>}</div>
  ),
  PeopleTabCount: ({ kind }: { kind: string }) => <span data-tab-count={kind} />,
}));
// The quest and NPC facts beside the overview's hits come from the lists' own row builders over the aggregate; here the
// rows a test sets stand in for them, and with none set the aggregate is unreachable.
const facts = vi.hoisted(() => ({ quests: null as unknown[] | null, npcs: null as unknown[] | null }));
vi.mock("@/lib/rollup-compute", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rollup-compute")>()),
  loadWorldFacts: async () => ({ npcs: [], quests: [], vendors: [], unreachable: facts.quests === null && facts.npcs === null, dataAsOf: null }),
  computeRollups: async () => ({ rates: [], measuredZeros: [], rejected: [], stats: { uploads: 0, lootWindows: 0, records: 0, unreachable: false, dataAsOf: null } }),
}));
vi.mock("@/lib/world-lists", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/world-lists")>()),
  publicQuests: () => facts.quests ?? [],
  npcRows: () => facts.npcs ?? [],
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

async function render(query: Record<string, string>, path = release) {
  vi.stubEnv("KB_SNAPSHOT_PATH", path);
  const { default: SearchPage } = await import("./page");
  return renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve(query) }));
}

/** The full lore list, which `in=lore` opens from the overview's lore group. */
const renderLore = (query: Record<string, string>, path = release) => render({ in: "lore", ...query }, path);

test("the page starts search without waiting for its independent name loader", async () => {
  let finish!: (value: unknown) => void;
  namesRead.pending = new Promise((resolve) => { finish = resolve; });
  const { default: SearchPage } = await import("./page");
  const answer = SearchPage({ searchParams: Promise.resolve({ q: "Linen Cloth" }) });
  await Promise.resolve();
  // The names promise handed to the search is still pending: the page did not wait for the loader before searching.
  let settled = false;
  (siteSearch.names as Promise<unknown>).then(() => { settled = true; });
  await Promise.resolve();
  const passedPendingNames = !settled;
  finish({ items: new Map(), npcs: new Map(), quests: new Map(), objects: new Map() });
  await answer;
  expect(passedPendingNames).toBe(true);
});

test("without a query it shows the form and no results", async () => {
  const html = await render({});
  expect(html).toContain('name="q"');
  expect(html).toContain('action="/search"');
  expect(html).not.toContain("data-entry-list");
  expect(html).not.toContain('href="/lore/');
  expect(html).toContain("Search Everloot");
});

test("without a query it says what a search finds, with each list and four queries to try; a query replaces that with its results", async () => {
  const html = await render({});
  expect(html).toContain('id="search-start"');
  expect(html).toContain("What you can search");
  // Every kind the search covers links its own list, by the name the result groups use, in the order the results come.
  const kinds = [
    ["Items", "/database/items"], ["NPCs", "/database/npcs"], ["Quests", "/database/quests"], ["Objects", "/database/objects"], ["Zones", "/database/zones"],
    ["Dungeons and raids", "/database/instances"], ["Achievements", "/database/achievements"], ["Factions", "/database/factions"], ["Titles", "/database/titles"],
    ["Quest chains", "/database/quest-chains"], ["Classes", "/classes"], ["Wiki", "/wiki"], ["Lore archive", "/lore"], ["Tools", "/tools"], ["Docs", "/docs"],
  ];
  expect(kinds.map(([kind]) => html.indexOf(`>${kind}</a>`))).toEqual([...kinds.map(([kind]) => html.indexOf(`>${kind}</a>`))].sort((a, b) => a - b));
  for (const [kind, href] of kinds) {
    expect(html, kind).toContain(`href="${href}"`);
    expect(html, kind).toContain(`>${kind}</a>`);
  }
  // Each one finds an exact page from the game files alone (site-search.test.ts), so none is a dead end like "Thrall".
  for (const q of ["Elwynn Forest", "Deadmines", "Edwin VanCleef", "6948"]) expect(html, q).toContain(`href="/search?q=${encodeURIComponent(q)}"`);
  expect(html).not.toContain("q=Thrall");
  expect(html).toContain('href="/search?q=Master%20Cooking%20training"');
  expect(html).toContain('placeholder="Search by name, game ID, or task"');
  // The hint never needs a store read: the page asked nothing of the search or the icons.
  expect(icons.asked.at(-1)).toEqual([]);

  siteSearch.groups = [{ type: "npc", heading: "NPCs", results: [{ label: "Thrall", href: "/database/npcs/1", note: "id 1", exact: true }] }];
  const found = await render({ q: "thrall" });
  expect(found).not.toContain('id="search-start"');
  expect(found).not.toContain("What you can search");
  siteSearch.groups = [];
  expect(await render({ q: "zzzz" })).not.toContain("What you can search");
});

test("when the search read a typo, one line says what it searched for instead", async () => {
  siteSearch.groups = [{ type: "item", heading: "Items", total: 1, respelled: "linen cloth", results: [{ label: "Linen Cloth", href: "/database/items/2589", exact: false, id: 2589 }] }];
  expect(await render({ q: "lnen clth" })).toContain("Showing results for linen cloth");
  siteSearch.groups = [{ type: "item", heading: "Items", total: 1, results: [{ label: "Linen Cloth", href: "/database/items/2589", exact: true, id: 2589 }] }];
  expect(await render({ q: "linen cloth" })).not.toContain("Showing results for");
});

test("names are matched as typed, so the corrected spelling is said after them, over the item groups it was used for", async () => {
  siteSearch.groups = [{ type: "item", heading: "Items", total: 1, respelled: "stone", results: [{ label: "Stone", href: "/database/items/1", exact: false, id: 1 }] }];
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const html = await render({ q: "stonez" });
  expect(html.match(/Showing results for/g)).toHaveLength(1);
  const order = ['aria-label="Result types"', "data-people", "Showing results for stone", 'id="results-item"'].map((s) => html.indexOf(s));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(-1);
  siteSearch.groups = [];
});

test("a recommended training guide leads with its faction link and details, ahead of historical lore", async () => {
  const route = "/tools/professions/cooking#training-horde";
  siteSearch.groups = [
    { type: "guide", heading: "Guides", total: 1, results: [{ label: "Cooking training · Horde", href: route, note: "Find the trainer and follow the Horde quest steps.", exact: false, recommended: true }] },
    { type: "lore", heading: "Lore archive", total: 1, results: [{ label: "Master Cooking", href: "/lore/1-cooking", exact: true }] },
  ];
  const html = await render({ q: "Master Cooking training Horde" });
  const answer = html.match(/<section[^>]*data-best-match[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(answer).toContain(`href="${route}"`);
  expect(answer).toContain("Cooking training · Horde");
  expect(answer).toContain("Find the trainer and follow the Horde quest steps.");
  expect(answer).toContain(">Guide</span>");
  expect(answer).toContain('id="results-guide"');
  expect(html).toContain('href="/search?q=Master%20Cooking%20training%20Horde#results-guide"');
  expect(html.match(new RegExp(`href="${route}"`, "g"))).toHaveLength(1);
  expect(html.indexOf("data-best-match")).toBeLessThan(html.indexOf('aria-label="Result types"'));
  expect(html.indexOf("data-best-match")).toBeLessThan(html.indexOf('id="results-lore"'));
  siteSearch.groups = [];
});

test("lore remains browseable as historical context when Forever returns no results", async () => {
  siteSearch.groups = [
    { type: "lore", heading: "Lore archive", total: 1, results: [{ label: "Master Cooking", href: "/lore/1-cooking", exact: true }] },
  ];
  const html = await render({ q: "Master Cooking" });
  expect(html).not.toContain("data-best-match");
  expect(html).toContain("No matching WoW: Forever results.");
  expect(html).toContain("Historical Warcraft Wiki entries");
  expect(html).toContain('href="/search?q=Master%20Cooking&amp;in=lore"');
  siteSearch.groups = [];
});

test("a query shows the groups the site search found, each under its heading, and a link to every lore result", async () => {
  siteSearch.groups = [
    { type: "npc", heading: "NPCs", results: [{ label: "Thrall", href: "/database/npcs/1", note: "id 1", exact: true }] },
    { type: "lore", heading: "Lore archive", results: [{ label: "Thrall", href: "/lore/1-thrall", exact: true }] },
  ];
  const html = await render({ q: "thrall" });
  expect(html).toContain('id="results-npc"');
  expect(html).toContain('href="/database/npcs/1"');
  expect(html.indexOf("NPCs")).toBeLessThan(html.indexOf("Lore archive"));
  expect(html).toContain('href="/search?q=thrall&amp;in=lore"');
  siteSearch.groups = [];
  const none = await render({ q: "zzzz" });
  expect(none).toContain("No results for “zzzz”");
  // An empty search points at the database lists, not the lore archive.
  expect(none).toContain('href="/database/items"');
  expect(none).not.toContain("3 installs");
});

test("item hits lead with the game icon and the quality colour, and no hit carries a plain title tooltip (the hover card says it)", async () => {
  siteSearch.groups = [
    { type: "item", heading: "Items", total: 2, results: [
      { label: "Thunderfury", href: "/database/items/19019", exact: true, id: 19019, quality: 5 },
      { label: "Thunderfury's Hilt", href: "/database/items/5", exact: false, id: 5, quality: 1 },
    ] },
    { type: "lore", heading: "Lore archive", total: 1, results: [{ label: "Thunderfury", href: "/lore/2-thunderfury", note: "A sword.", exact: true }] },
  ];
  icons.asked = [];
  icons.map = new Map([[19019, "https://assets.everloot.app/b/icons/1.webp"]]);
  const html = await render({ q: "thunderfury" });
  expect(icons.asked).toEqual([[19019, 5]]);
  expect(html).toMatch(/<img src="https:\/\/assets\.everloot\.app\/b\/icons\/1\.webp"[^>]*>(<!-- -->)?<a href="\/database\/items\/19019" class="text-q-legendary/);
  // An item without an icon uses the game's question mark from the same asset folder, with its quality border.
  expect(html).toMatch(/<img src="https:\/\/assets\.everloot\.app\/b\/icons\/134400\.webp"[^>]*border-q-common[^>]*>(<!-- -->)?<a href="\/database\/items\/5"/);
  expect(html).toContain("border-q-legendary");
  expect(html.indexOf('id="results-item"')).toBeLessThan(html.indexOf('id="results-lore"'));
  expect(html).not.toMatch(/<a [^>]*title=/);
  icons.map = new Map();
  siteSearch.groups = [];
});

const manyResults = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Potion ${i}`, href: `/database/items/${i + 1}`, exact: false, id: i + 1, quality: 1 }));

test("a scoped search opens the database list with the query, a paged scope too, and the lore list stays", async () => {
  await expect(render({ q: "potion & elixir", in: "item" })).rejects.toThrow("REDIRECT /database/items?q=potion%20%26%20elixir");
  await expect(render({ q: "loremaster", in: "achievement" })).rejects.toThrow("REDIRECT /database/achievements?q=loremaster");
  await expect(render({ q: "", in: "npc" })).rejects.toThrow("REDIRECT /database/npcs");
  expect(await renderLore({ q: "thrall" })).toContain("Search the lore archive");
});

test("the tab row lists All, Characters and Guilds when the text could start a name, then every group with its count opening its list", async () => {
  siteSearch.groups = [
    { type: "quest", heading: "Quests", total: 6, results: [{ label: "Test of Lore", href: "/database/quests/1152", exact: true, id: 1152 }] },
    { type: "lore", heading: "Lore archive", total: 20, results: [{ label: "Test of Lore", href: "/lore/1-test-of-lore", exact: true }] },
  ];
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  const html = await render({ q: "test of lore" });
  const tabs = html.match(/<nav aria-label="Result types"[\s\S]*?<\/nav>/)?.[0] ?? "";
  expect(tabs).toContain('href="/search?q=test%20of%20lore"');
  expect(tabs).toContain('href="/database/quests?q=test%20of%20lore"');
  expect(tabs).toMatch(/Quests<span[^>]*> \(6\)/);
  expect(tabs).toContain('href="/search?q=test%20of%20lore&amp;in=lore"');
  // Spaces never start a character name, so only the Guilds tab joins; a one-word name gets both.
  expect(tabs).not.toContain('href="/players?q=');
  expect(tabs).toContain('href="/rankings?guild=test%20of%20lore#guilds"');
  const thrall = (await render({ q: "thrall" })).match(/<nav aria-label="Result types"[\s\S]*?<\/nav>/)?.[0] ?? "";
  expect(thrall).toContain('href="/players?q=thrall"');
  expect(thrall).toContain('href="/rankings?guild=thrall#guilds"');
  expect([...thrall.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1].split("?")[0])).toEqual(["/search", "/players", "/rankings", "/database/quests", "/search"]);
  // A guild name the Rankings search refuses (digits, a hyphen) gets no tab that would open an empty search.
  const refused = (await render({ q: "ash-2" })).match(/<nav aria-label="Result types"[\s\S]*?<\/nav>/)?.[0] ?? "";
  expect(refused).not.toContain("/rankings?guild=");
  // Their counts come with the rows the browser asks for, in the tab itself (the Characters tab had none beside "(2)").
  expect(thrall).toMatch(/href="\/players\?q=thrall"[^>]*>Characters<span data-tab-count="characters">/);
  expect(thrall).toMatch(/href="\/rankings\?guild=thrall#guilds"[^>]*>Guilds<span data-tab-count="guilds">/);
  // The tabs take their own row under the field, and the group footer opens the list too.
  expect(html.indexOf('name="q"')).toBeLessThan(html.indexOf('aria-label="Result types"'));
  expect(html).toContain(">See all 6 quests</a>");
  expect(html).toMatch(/href="\/search\?q=test%20of%20lore&amp;in=lore"[^>]*>See all 20 lore results<\/a>/);
  siteSearch.groups = [];
});

test("the overview lists what the search gave it and asks for five rows per group", async () => {
  siteSearch.groups = [{ type: "item", heading: "Items", total: 222, results: manyResults(5) }];
  const html = await render({ q: "potion" });
  expect(html).toMatch(/href="\/database\/items\?q=potion"[^>]*>See all 222 items<\/a>/);
  expect(html).not.toContain("Showing");
  siteSearch.groups = [{ type: "item", heading: "Items", total: 3, results: manyResults(3) }];
  expect(await render({ q: "potion" })).not.toContain("See all 3 items");
  siteSearch.groups = [];
});

test("quest rows show level, side and category and NPC rows level, type, zone and drops, from the rows the lists draw; unreachable facts leave the columns out", async () => {
  siteSearch.groups = [
    { type: "quest", heading: "Quests", total: 1, results: [{ label: "Wanted: Hogger", href: "/database/quests/176", exact: true, id: 176 }] },
    { type: "npc", heading: "NPCs", total: 1, results: [{ label: "Hogger", href: "/database/npcs/448", exact: true, id: 448 }] },
  ];
  facts.quests = [{ questId: 176, title: "Wanted: Hogger", level: 10, giverNpcId: 1, turnInNpcId: null, rewards: [], category: "Elwynn Forest", side: "alliance", suggestedGroup: null, tag: null }];
  facts.npcs = [{ npcId: 448, name: "Hogger", pins: [], level: 11, reaction: "hostile", creatureType: "Humanoid", rank: "elite", zone: { mapId: 1429, name: "Elwynn Forest" }, drops: 1 }];
  const html = await render({ q: "hogger" });
  for (const cell of [">Level<", ">Side<", ">Category<", ">Type<", ">Zone<", ">Drops<", ">10<", ">Alliance<", ">Elwynn Forest<", ">11<", ">Humanoid<", ">1<"]) expect(html, cell).toContain(cell);
  // The phone line under the name carries the same facts.
  expect(html).toContain("Level 10 · Elwynn Forest · Alliance · ID 176");
  expect(html).toContain("Level 11 · Humanoid · Elwynn Forest · 1 drop · ID 448");
  facts.quests = null;
  facts.npcs = null;
  const bare = await render({ q: "hogger" });
  expect(bare).toContain('href="/database/npcs/448"');
  expect(bare).toContain('href="/database/quests/176"');
  for (const header of [">Level<", ">Side<", ">Category<", ">Type<", ">Zone<", ">Drops<"]) expect(bare, header).not.toContain(header);
  siteSearch.groups = [];
});

test("characters and guilds join the overview only with their switch on, never in the page's own HTML", async () => {
  siteSearch.groups = [
    { type: "npc", heading: "NPCs", total: 1, results: [{ label: "Thrall", href: "/database/npcs/1", exact: true }] },
    { type: "lore", heading: "Lore archive", total: 1, results: [{ label: "Thrall", href: "/lore/1-thrall", exact: true }] },
    { type: "tool", heading: "Tools", total: 1, results: [{ label: "Thrall tool", href: "/tools/x", exact: false }] },
  ];
  expect(await render({ q: "thrall" })).not.toContain("data-people");
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const players = await render({ q: "thrall" });
  expect(players).toContain('data-people="thrall"');
  // After the exact match and the tabs, before every other group.
  const order = ["data-best-match", 'aria-label="Result types"', "data-people", 'id="results-npc"', 'id="results-tool"', 'id="results-lore"'].map((s) => players.indexOf(s));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(-1);
  vi.unstubAllEnvs();
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  expect(await render({ q: "thrall" })).toContain('data-people="thrall"');
  // A scoped search is the type's own list.
  await expect(render({ q: "thrall", in: "npc" })).rejects.toThrow("REDIRECT /database/npcs?q=thrall");
  siteSearch.groups = [];
});

test("text that cannot start a character or guild name asks for neither", async () => {
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  // Digits are never in a character name.
  expect(await render({ q: "6948" })).not.toContain("data-people");
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  expect(await render({ q: "t" })).not.toContain("data-people");
  // A guild name may be digits, but text with no letter is an id lookup.
  expect(await render({ q: "6948" })).not.toContain("data-people");
});

test("with no database match the character lookup still runs, and the empty line is its fallback", async () => {
  siteSearch.groups = [];
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const html = await render({ q: "zuljinna" });
  expect(html).toMatch(/<div data-people="zuljinna"[^>]*><div[^>]*><p[^>]*>No results for “zuljinna”/);
});

test("the armory alone puts characters and guilds in the overview, with the same two tabs", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  siteSearch.groups = [{ type: "npc", heading: "NPCs", total: 1, results: [{ label: "Thrall", href: "/database/npcs/1", exact: true }] }];
  const html = await render({ q: "thrall" });
  expect(html).toContain('data-people="thrall" data-kinds="characters guilds"');
  expect(html).toContain('data-tab-count="characters"');
  expect(html).toContain('data-tab-count="guilds"');
  // Text that cannot be a character's full name still may be a guild's: the section and the tabs agree.
  const guild = await render({ q: "the ember vale" });
  expect(guild).toContain('data-people="the ember vale" data-kinds="guilds"');
  expect(guild).not.toContain('data-tab-count="characters"');
  expect(guild).toContain('data-tab-count="guilds"');
  expect(await render({ q: "6948" })).not.toContain("data-people");
  siteSearch.groups = [];
});

test("where the names could not be asked for, the page claims only the database and links both searches and the lists", async () => {
  siteSearch.groups = [];
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const html = await render({ q: "zuljinna" });
  const unasked = html.slice(html.indexOf("data-unasked"));
  expect(unasked).toContain("No game or lore results for “zuljinna”");
  expect(unasked).not.toContain("No results for");
  for (const href of ["/players?q=zuljinna", "/rankings?guild=zuljinna#guilds", "/database/items", "/search?q=Deadmines"]) expect(unasked).toContain(`href="${href}"`);
  expect(unasked).toContain("Browse instead");
});

test("the search is a plain GET form, so it works without JavaScript", async () => {
  const html = await render({ q: "thrall" });
  expect(html).toMatch(/<form[^>]*action="\/search"[^>]*method="get"/);
  expect(html).toContain('value="thrall"');
});

test("a query lists 20 hits linking to lore pages, with a next link", async () => {
  const html = await renderLore({ q: "grommash" });
  expect(html.match(/href="\/lore\/1\d\d-zone-\d+"/g)).toHaveLength(20);
  expect(html).toContain('href="/search?q=grommash&amp;in=lore&amp;page=2"');
  expect(html).toContain("lore · 2023");
});

test("the links this page gave out before (page=, type= with no in=) go to the lore list's own address", async () => {
  await expect(render({ q: "grommash", page: "2" })).rejects.toThrow("REDIRECT /search?q=grommash&in=lore&page=2");
  await expect(render({ q: "grommash", type: "zone" })).rejects.toThrow("REDIRECT /search?q=grommash&in=lore&type=zone");
  expect((await renderLore({ q: "grommash", page: "1" })).match(/href="\/lore\/1\d\d-zone-\d+"/g)).toHaveLength(20);
});

test("the last page has no next link; a page past the end says nothing matched", async () => {
  expect(await renderLore({ q: "grommash", page: "2" })).not.toContain("page=3");
  const past = await renderLore({ q: "grommash", page: "3" });
  expect(past).toContain("No more results");
  expect(past).not.toContain("No lore page matches that.");
  expect(past).toContain('href="/search?q=grommash&amp;in=lore"');
  expect(past).not.toContain("page=4");
});

test("page 0 and a non-numeric page behave as page 1", async () => {
  for (const page of ["0", "abc", "-4", "1e300"]) {
    expect(await renderLore({ q: "grommash", page })).toContain("page=2");
  }
});

test("page numbers beyond the cap or beyond 64 bits render no hits, never a crash", async () => {
  for (const page of ["1000000000000000000", "51"]) {
    const html = await renderLore({ q: "grommash", page });
    expect(html).toContain("No more results");
    expect(html).not.toContain("Next");
  }
});

test("no hits offers the wiki's own search for the encoded query", async () => {
  const html = await renderLore({ q: "zzzz notfound" });
  expect(html).toContain("No lore page matches that.");
  expect(html).toContain('href="https://warcraft.wiki.gg/index.php?search=zzzz%20notfound"');
});

test("the page is never indexed and canonicalises to /search", async () => {
  vi.stubEnv("KB_SNAPSHOT_PATH", release);
  const { generateMetadata } = await import("./page");
  const metadata = await generateMetadata({ searchParams: Promise.resolve({ q: "Thrall" }) });
  expect(metadata.robots).toMatchObject({ index: false, follow: true });
  expect(metadata.alternates).toMatchObject({ canonical: "/search" });
});

test("an unavailable release renders the unavailable copy", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await renderLore({ q: "thrall" }, join(tmpdir(), "missing.sqlite"))).toContain("Lore archive unavailable");
});

test("type chips filter the results and keep the query; an unknown type behaves as All", async () => {
  const zones = await renderLore({ q: "grommash", type: "zone" });
  expect(zones).toContain('href="/search?q=grommash&amp;in=lore&amp;type=npc"');
  expect(zones).toContain('href="/search?q=grommash&amp;in=lore"');
  expect(zones.match(/href="\/lore\/1\d\d-zone-\d+"/g)).toHaveLength(20);
  const npcs = await renderLore({ q: "grommash", type: "npc" });
  expect(npcs).toContain("No lore page matches that.");
  const mounts = await renderLore({ q: "grommash", type: "mounts" });
  expect(mounts.match(/href="\/lore\/1\d\d-zone-\d+"/g)).toHaveLength(20);
});

test("type chips are hidden for a release without type data", async () => {
  const html = await renderLore({ q: "grommash" }, await buildLoreRelease({ typed: false }));
  expect(html).not.toContain("type=npc");
});

test("a repeated parameter answers with its first value, never a crash", async () => {
  await expect(render({ q: ["grommash", "thrall"], page: ["2", "9"] } as unknown as Record<string, string>)).rejects.toThrow("REDIRECT /search?q=grommash&in=lore&page=2");
  const html = await renderLore({ q: ["grommash", "thrall"], page: ["2", "9"] } as unknown as Record<string, string>);
  expect(html).toContain('href="/search?q=grommash&amp;in=lore"');
  expect(html).not.toContain("page=3");
});

test.each([
  ["achievement", "Achievements", "/database/achievements"], ["faction", "Factions", "/database/factions"], ["title", "Titles", "/database/titles"],
  ["chain", "Quest chains", "/database/quest-chains"], ["zone", "Zones", "/database/zones"], ["instance", "Dungeons and raids", "/database/instances"],
 ])("a truncated %s group opens its list with the encoded query, and a scoped search lands there", async (type, heading, list) => {
  const results = Array.from({ length: 5 }, (_, i) => ({ label: `Trial ${i}`, href: `/database/${type}/${i}`, exact: false }));
  siteSearch.groups = [{ type, heading, total: 9, results }];
  const html = await render({ q: "Trial & Test" });
  expect(html).toContain(`href="${list}?q=Trial%20%26%20Test"`);
  expect(html).toContain(`See all 9 ${heading.toLowerCase()}`);
  await expect(render({ q: "Trial & Test", in: type })).rejects.toThrow(`REDIRECT ${list}?q=Trial%20%26%20Test`);
  siteSearch.groups = [{ type, heading, total: 5, results }];
  expect(await render({ q: "Trial & Test" })).not.toContain(`See all 5 ${heading.toLowerCase()}`);
  siteSearch.groups = [];
 });

test("an exact name or id leads the page as one best-match card: icon, type, facts and its page's link, above the groups", async () => {
  siteSearch.groups = [
    { type: "item", heading: "Items", total: 2, results: [
      { label: "Thunderfury", href: "/database/items/19019", exact: true, id: 19019, quality: 5, meta: "Sword · One-Hand" },
      { label: "Thunderfury's Hilt", href: "/database/items/5", exact: false, id: 5, quality: 1 },
    ] },
  ];
  icons.map = new Map([[19019, "https://assets.everloot.app/b/icons/1.webp"]]);
  const html = await render({ q: "thunderfury" });
  const card = html.match(/<section[^>]*data-best-match[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(card).toContain("Best match");
  expect(card).toContain('src="https://assets.everloot.app/b/icons/1.webp"');
  // The name is the link the hover card listens for, in its quality colour; the type and facts sit under it.
  expect(card).toMatch(/<a href="\/database\/items\/19019" class="[^"]*text-q-legendary/);
  expect(card).toMatch(/>Item<\/span>/);
  expect(card).toContain("Legendary");
  expect(card).toContain("Sword · One-Hand");
  // The label is a word (sans); only the id is mono.
  expect(card).toMatch(/ID <span class="font-mono tabular-nums">19019<\/span>/);
  expect(html.indexOf("data-best-match")).toBeLessThan(html.indexOf('id="results-item"'));
  icons.map = new Map();

  // No exact hit: no card.
  siteSearch.groups = [{ type: "item", heading: "Items", total: 1, results: [{ label: "Thunderfury's Hilt", href: "/database/items/5", exact: false, id: 5, quality: 1 }] }];
  expect(await render({ q: "thunder" })).not.toContain("data-best-match");
  siteSearch.groups = [];
});

test("a best-match quest, NPC or dungeon shows the facts its row carries", async () => {
  siteSearch.groups = [{ type: "quest", heading: "Quests", total: 1, results: [{ label: "Wanted: Hogger", href: "/database/quests/176", exact: true, id: 176 }] }];
  facts.quests = [{ questId: 176, title: "Wanted: Hogger", level: 10, giverNpcId: 1, turnInNpcId: null, rewards: [], category: "Elwynn Forest", side: "alliance", suggestedGroup: null, tag: null }];
  const quest = (await render({ q: "wanted: hogger" })).match(/<section[^>]*data-best-match[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(quest).toMatch(/>Quest<\/span>/);
  expect(quest).toContain("Level 10");
  expect(quest).toContain("Elwynn Forest");
  expect(quest).toMatch(/text-faction-alliance[^>]*>Alliance</);
  siteSearch.groups = [{ type: "instance", heading: "Dungeons and raids", total: 1, results: [{ label: "The Deadmines", href: "/database/instances/36-the-deadmines", note: "Dungeon, level 18", exact: true, id: 36 }] }];
  const dungeon = (await render({ q: "deadmines" })).match(/<section[^>]*data-best-match[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(dungeon).toMatch(/>Dungeon or raid<\/span>/);
  expect(dungeon).toContain("Dungeon, level 18");
  siteSearch.groups = [];
});

test("each group has a visible heading with its count and a See all link to its tab", async () => {
  siteSearch.groups = [{ type: "item", heading: "Items", total: 222, results: manyResults(5) }];
  const html = await render({ q: "potion" });
  expect(html).toMatch(/<h2 id="results-item-heading" class="(?![^"]*sr-only)[^"]*">Items/);
  expect(html).toMatch(/href="\/database\/items\?q=potion"[^>]*>See all 222 items<\/a>/);
  siteSearch.groups = [];
});

test("rows say what their note says (the dungeon a boss is in) and a class takes its colour", async () => {
  siteSearch.groups = [
    { type: "class", heading: "Classes", total: 1, results: [{ label: "Mage", href: "/classes/mage", note: "Guides, talents and who can play it", exact: true }] },
    { type: "boss", heading: "Bosses", total: 1, results: [{ label: "Edwin VanCleef", href: "/database/bosses/1-edwin-vancleef", note: "Boss in The Deadmines", exact: false, id: 1 }] },
  ];
  const html = await render({ q: "mage" });
  expect(html).toContain("Boss in The Deadmines");
  expect(html).toMatch(/<a href="\/classes\/mage" class="[^"]*text-class-mage/);
  siteSearch.groups = [];
});

test("no results says so with the query, then the kinds a search finds and queries to try", async () => {
  siteSearch.groups = [];
  const html = await render({ q: "zzzz" });
  expect(html).toContain("No results for “zzzz”");
  expect(html).toContain('href="/search?q=Deadmines"');
  expect(html).toContain('href="/database/items"');
  expect(html).toContain('href="/database/npcs"');
});

test("the field is the page's large one", async () => {
  const html = await render({ q: "thrall" });
  expect(html).toMatch(/<input[^>]*id="search-page"[^>]*class="h-12 /);
});
