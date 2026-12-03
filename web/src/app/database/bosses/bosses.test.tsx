import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
vi.mock("@/components/ui/OpenData", () => ({ default: ({ text, report }: { text: string; report?: { type: string; id: number } }) => <pre data-open-data data-report={report ? `${report.type} ${report.id}` : ""}>{text}</pre> }));
// Storage is down unless a test hands in sightings: the page is then the game files' encounter alone.
const world = vi.hoisted(() => ({ npcs: [] as unknown[] }));
const state = vi.hoisted(() => ({ seen: { unreachable: true } as Record<string, unknown>, loot: new Map<string, unknown>(), reads: [] as string[] }));
vi.mock("@/lib/rollup-compute", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rollup-compute")>()),
  loadLootTables: async () => { state.reads.push("loot"); return { tables: { sources: state.loot, leftOut: 0 }, unreachable: false, dataAsOf: "2026-11-05T00:00:00Z" }; },
  loadItemFacts: async () => ({ rates: [], names: [], npcs: [], unreachable: false }),
  loadWorldFacts: async () => { state.reads.push("world"); return { npcs: world.npcs, quests: [], vendors: [], unreachable: false }; },
}));
vi.mock("@/lib/instances", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/instances")>()),
  loadSightings: async () => state.seen,
  loadInstanceSightings: async () => state.seen,
}));
const clears = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/progression", () => ({ loadInstanceClears: async () => clears.value }));
const renders = vi.hoisted(() => ({ npcs: new Map<number, { url: string; size: number }>() }));
vi.mock("@/lib/game-renders", () => ({ loadRenders: async () => { state.reads.push("renders"); return { npcs: renders.npcs, items: new Map() }; } }));
const art = vi.hoisted(() => ({ assets: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => art.assets,
}));

import BossPage, { generateMetadata } from "./[boss]/page";
import BossListPage from "./page";

const page = async (segment: string) => renderToStaticMarkup(await BossPage({ params: Promise.resolve({ boss: segment }) }));
const list = async (search: Record<string, string> = {}) => renderToStaticMarkup(await BossListPage({ searchParams: Promise.resolve(search) }));
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const panel = (html: string, id: string) => html.split(`data-tab-panel="${id}"`)[1]?.split("data-tab-panel=")[0] ?? "";

// SYNTHETIC: three installs killed Oggleflint in Ragefire Chasm and tie creature 11517 to it.
const INSTALLS = ["install-a", "install-b", "install-c"];
const killed = INSTALLS.map((installId) => ({ installId, encounterId: 2732, name: "Oggleflint", instanceMapId: 389, success: true, npcIds: [11517], capturedAt: "2026-11-04T20:00:00Z" }));
const reported = () => { state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed } }; };

afterEach(() => { state.seen = { unreachable: true }; state.loot = new Map(); state.reads = []; clears.value = null; renders.npcs = new Map(); art.assets = null; });

test("a boss page from the game files alone: its name marked unconfirmed, its instance linked, its place in the files' order", async () => {
  const html = await page("2733-taragaman-the-hungerer");
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(html).toMatch(/<h1[^>]*>Taragaman the Hungerer<\/h1>/);
  expect(html).toMatch(/data-entity-meta[^>]*>.*Dungeon boss.*Encounter 2733.*data-badge="files"/);
  expect(html).toContain('href="/database/instances/389-ragefire-chasm"');
  expect(text(html)).toMatch(/\|Order\|2 of 4\|/);
  // Storage down: the loot is unrecorded, not empty. Up with no report: no creature, so no loot, saying why.
  expect(text(panel(html, "loot"))).toContain("Storage unreachable.");
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  expect(text(panel(await page("2733-taragaman-the-hungerer"), "loot"))).toContain("no creature is tied to this boss");
  // The other bosses of the instance, in order, this one not linked to itself.
  const others = panel(html, "instance");
  expect(others).toContain('href="/database/bosses/2732-oggleflint"');
  expect(others).toContain('href="/database/bosses/2735-bazzalan"');
  expect(others).not.toContain('href="/database/bosses/2733-taragaman-the-hungerer"');
  expect(text(html)).toContain("Found in game files, unconfirmed");
  expect(html).toContain('data-report="Boss 2733"');
});

test("a boss 3 installs report: kills, installs, the creature linked, its loot table and its model picture", async () => {
  reported();
  state.loot = new Map([["npc:11517", {
    windows: 6, installs: new Set(INSTALLS), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z",
    items: new Map([[14149, { windows: 6, installs: new Set(INSTALLS) }]]),
  }]]);
  renders.npcs = new Map([[11517, { url: "https://a.test/renders/x.webp", size: 512 }]]);
  const html = await page("2732-oggleflint");
  // The addon's count, so it does not read as the linked characters' kills the Kills tab lists.
  expect(text(html)).toMatch(/\|Kills reported by the addon\|3\|/);
  expect(text(html)).toMatch(/\|Last seen\|Nov 4, 2026\|/);
  // QA round 14: the installs that agree sit beside the kill count in one row, not as a label of their own that the
  // two-column facts list can leave at the top of the next column.
  expect(html).toMatch(/<dt[^>]*>Kills reported by the addon<\/dt><dd[^>]*>(?:<[^>]*>)*3(?:<[^>]*>)*\s*<span[^>]*data-agreement="3"/);
  expect(html).not.toMatch(/<dt[^>]*>Installs<\/dt>/);
  expect(html).toContain('href="/database/npcs/11517"');
  const loot = panel(html, "loot");
  expect(loot).toContain('href="/database/items/14149"');
  expect(text(loot)).toContain("confirmed by 3 players");
  expect(html).toContain('src="https://a.test/renders/x.webp"');
});

test("a boss whose rows name no creature reads no aggregate or render manifest unless the stored boss names tie one, and then says so", async () => {
  // SYNTHETIC: Forever's ENCOUNTER_END names no creature; uploads carry no npcIds key, which instanceFactsFromRecords
  // stores as [] (kb/test/instances.test.ts reads the raw shape).
  const rows = killed.map((r) => ({ ...r, npcIds: [] }));
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: rows }, bossNames: [] };
  const empty = await page("2732-oggleflint");
  expect(text(panel(empty, "loot"))).toContain("no creature is tied to this boss");
  expect(text(panel(empty, "loot"))).toContain("upload your saved file");
  expect(text(empty)).not.toContain("Creature tied by matching name");
  expect(state.reads).toEqual([]);
  // A group fight's name never ties, even to a stored candidate of that name.
  state.seen = { ...state.seen, instances: { entrances: [], encounters: rows.map((r) => ({ ...r, instanceMapId: 531, encounterId: 715, name: "Twin Emperors" })) }, bossNames: [{ npcId: 99715, name: "Twin Emperors" }] };
  expect(text(await page("715-twin-emperors"))).not.toContain("Creature tied by matching name");
  expect(state.reads).toEqual([]);
  // bossNames holds only NPCs that passed nameTieCandidates (rank boss, 3 installs looted items, a name no other NPC has).
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: rows }, bossNames: [{ npcId: 11517, name: "Oggleflint" }] };
  state.loot = new Map([["npc:11517", {
    windows: 6, installs: new Set(INSTALLS), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z",
    items: new Map([[14149, { windows: 6, installs: new Set(INSTALLS) }]]),
  }]]);
  const html = await page("2732-oggleflint");
  expect(html).toContain('href="/database/npcs/11517"');
  expect(text(html)).toContain("Creature tied by matching name");
  expect(panel(html, "loot")).toContain('href="/database/items/14149"');
  expect(state.reads.sort()).toEqual(["loot", "renders", "world"]);
});

test("linked characters' kills of the boss are counts only, with no character named", async () => {
  const { instanceClears } = await import("@/lib/dungeon-clears");
  const k = (encounterId: number, killCount: number) => ({ instanceMapId: 389, encounterId, difficulty: 1, firstKillAt: "2026-11-10T00:00:00Z", lastKillAt: "2026-11-20T00:00:00Z", killCount });
  clears.value = instanceClears(389, [
    { region: "us", slug: "mira-dawn", name: "Mira", surname: "Dawn", kills: [k(2732, 2)] },
    { region: "eu", slug: "tavi-reed", name: "Tavi", surname: "Reed", kills: [k(2732, 5), k(2733, 1)] },
  ]);
  const html = await page("2732-oggleflint");
  // The tab names its source, apart from the addon's count in the facts.
  expect(html).toMatch(/aria-controls="[^"]*-panel-kills"[^>]*>Desktop App kills</);
  const kills = text(panel(html, "kills"));
  expect(kills).toContain("2 linked characters have killed this boss, 7 kills in all.");
  expect(kills).toContain("First synced kill Nov 10, 2026");
  for (const name of ["Mira", "Tavi"]) expect(html).not.toContain(name);
  clears.value = null;
  expect(await page("2732-oggleflint")).not.toContain('data-tab-panel="kills"');
});

test("an id that is no boss of a listed instance is a 404; a wrong slug redirects to the canonical address", async () => {
  await expect(page("999999")).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page("abc")).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page("2732")).rejects.toThrow("REDIRECT /database/bosses/2732-oggleflint");
  const meta = await generateMetadata({ params: Promise.resolve({ boss: "2732-oggleflint" }) });
  expect(meta.title).toBe("Oggleflint – WoW Forever boss");
  expect(meta.robots).toEqual({ index: false, follow: true }); // storage down: not indexed
});

test("the list: every boss with its instance and order, filtered by name or id", async () => {
  const html = await list();
  expect(html).toContain('href="/database/bosses/2732-oggleflint"');
  expect(html).toContain('href="/database/instances/389-ragefire-chasm"');
  expect(text(html)).toContain("found in game files, unconfirmed");
  const found = await list({ q: "oggle" });
  expect(found).toContain("Oggleflint");
  expect(found).not.toContain("Bazzalan");
  expect(await list({ q: "2735" })).toContain('href="/database/bosses/2735-bazzalan"');
});

test("the header links the previous and next boss in the instance's encounter order, and the ends link one side only", async () => {
  // The Deadmines in the files: Rhahk'Zor, Sneed, Miner Johnson, Gilnid, ... Edwin VanCleef.
  const aside = (html: string) => html.split("data-boss-nav")[1]?.split("</nav>")[0] ?? "";
  const sneed = aside(await page("2742-sneed"));
  expect(sneed).toContain('<a href="/database/bosses/2741-rhahk-zor">← Rhahk&#x27;Zor</a>');
  expect(sneed).toContain('<a href="/database/bosses/3676-miner-johnson">Miner Johnson →</a>');
  const first = aside(await page("2741-rhahk-zor"));
  expect(first).not.toContain("←");
  expect(first).toContain('<a href="/database/bosses/2742-sneed">Sneed →</a>');
  const last = aside(await page("2747-edwin-vancleef"));
  expect(last).toContain("← Cookie");
  expect(last).not.toContain("→");
});

test("the top band shows the instance's loading screen when the upload has it, and no box when not", async () => {
  expect(await page("2742-sneed")).not.toContain("data-entity-art");
  art.assets = { loadingScreens: new Map([[36, { mapId: 36, name: "The Deadmines", kind: "dungeon", heldBack: false, url: "https://a.test/loading/36.webp", width: 1024 }]]) };
  expect(await page("2742-sneed")).toMatch(/data-entity-art[^]*src="https:\/\/a.test\/loading\/36.webp"/);
  art.assets = { loadingScreens: new Map([[36, { mapId: 36, name: "The Deadmines", kind: "dungeon", heldBack: true, url: "https://a.test/loading/36.webp", width: 1024 }]]) };
  expect(await page("2742-sneed")).not.toContain("data-entity-art");
});

test("the loot tab opens first when it has rows; with none, the other tabs come first", async () => {
  const tabOrder = (html: string) => [...html.matchAll(/data-tab-panel="([^"]+)"/g)].map((m) => m[1]);
  expect(tabOrder(await page("2733-taragaman-the-hungerer"))[0]).not.toBe("loot");
  reported();
  state.loot = new Map([["npc:11517", {
    windows: 6, installs: new Set(INSTALLS), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z",
    items: new Map([[14149, { windows: 6, installs: new Set(INSTALLS) }]]),
  }]]);
  expect(tabOrder(await page("2732-oggleflint"))[0]).toBe("loot");
});

test("a reported boss's facts give its creature's agreed level, and its loot pages by ?drops=", async () => {
  reported();
  world.npcs = INSTALLS.map((installId) => ({ installId, npcId: 11517, name: "Oggleflint", mapId: 389, x: 50, y: 50, positionKind: "npc", level: 16, capturedAt: "2026-11-04T20:00:00Z" }));
  state.loot = new Map([["npc:11517", {
    windows: 40, installs: new Set(INSTALLS), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z",
    items: new Map(Array.from({ length: 30 }, (_, i) => [20000 + i, { windows: i + 1, installs: new Set(INSTALLS) }])),
  }]]);
  try {
    const html = await page("2732-oggleflint");
    expect(text(html)).toMatch(/\|Level\|16\|/);
    const items = (h: string) => [...panel(h, "loot").matchAll(/href="\/database\/items\/(\d+)"/g)].length;
    expect(items(html)).toBe(25);
    expect(panel(html, "loot")).toContain('href="/database/bosses/2732-oggleflint?drops=2#loot"');
    const second = renderToStaticMarkup(await BossPage({ params: Promise.resolve({ boss: "2732-oggleflint" }), searchParams: Promise.resolve({ drops: "2" }) }));
    expect(items(second)).toBe(5);
  } finally {
    world.npcs = [];
  }
});
