import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { edgeDegraded } from "@/lib/cf-edge-cache";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
// Storage is down unless a test hands in sightings: the pages are then built from the game files alone, which is
// where the level comes from.
const state = vi.hoisted(() => ({ seen: { unreachable: true } as Record<string, unknown>, loot: new Map<string, unknown>(), quests: [] as unknown[], npcs: [] as unknown[], worldDown: false, lootDown: false }));
vi.mock("@/lib/rollup-compute", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rollup-compute")>()),
  loadLootTables: async () => (state.lootDown ? { unreachable: true } : { tables: { sources: state.loot, leftOut: 0 }, unreachable: false, dataAsOf: "2026-11-05T00:00:00Z" }),
  loadItemFacts: async () => ({ rates: [], names: [], npcs: [], unreachable: false }),
  loadWorldFacts: async () => (state.worldDown ? { unreachable: true } : { npcs: state.npcs, quests: state.quests, vendors: [], unreachable: false }),
}));
// No lore archive here: the lookup answers "no page" (a missing release is an outage, which marks the page degraded).
vi.mock("@/lib/lore", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/lore")>()), loreForEntity: async () => null }));
// Linked characters' public clears: none unless a test hands them in (null is the switch off, "unreachable" a failed read).
const clears = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/progression", () => ({ readInstanceClears: async () => clears.value }));
vi.mock("@/lib/instances", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/instances")>()),
  loadSightings: async () => state.seen,
  loadInstanceSightings: async () => state.seen,
}));

// The asset manifest: no art unless a test hands in loading screens.
const art = vi.hoisted(() => ({ assets: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => art.assets,
}));

// Model pictures: none unless a test hands one in.
const renders = vi.hoisted(() => ({ npcs: new Map<number, { url: string; size: number }>() }));
vi.mock("@/lib/game-renders", () => ({ loadRenders: async () => ({ npcs: renders.npcs, items: new Map() }) }));

// The names the item lists and hover cards read: the real ones unless a test hands the page some.
const listNames = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/item-view", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/item-view")>();
  return { ...real, loadListNames: async () => (listNames.value as Awaited<ReturnType<typeof real.loadListNames>> | null) ?? real.loadListNames() };
});

import { instanceFactsFromRecords } from "@kb/instances";
import InstancesPage from "./page";
import InstancePage, { generateMetadata as instanceMetadata } from "./[instance]/page";

/** One tab panel's markup, up to the next panel: the sections are tabs, so each test reads only its own. */
const panel = (html: string, id: string) => html.split(`data-tab-panel="${id}"`)[1]?.split("data-tab-panel=")[0] ?? "";
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
/** The cells of the list row that links to `href`, in column order. */
const cells = (html: string, href: string) => {
  const row = html.split("<tr").slice(1).find((r) => r.includes(`href="${href}"`)) ?? "";
  return [...row.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((m) => text(m[1]!).replace(/^\||\|$/g, ""));
};

test("the finder combines level, zone and type and carries them through sorting and name search", async () => {
  const html = renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve({ level: "16-20", zone: "1436-westfall", type: "dungeon", per: "25" }) }));
  expect(html).toContain('href="/database/instances/36-deadmines"');
  expect(html).not.toContain('href="/database/instances/389-ragefire-chasm"');
  expect(html).not.toContain('href="/database/instances/409-molten-core"');
  expect(html).toMatch(/href="\/database\/instances\?[^" ]*level=16-20[^" ]*zone=1436-westfall[^" ]*type=dungeon[^" ]*sort=name[^" ]*per=25"/);
  for (const [key, value] of [["level", "16-20"], ["zone", "1436-westfall"], ["type", "dungeon"], ["per", "25"]]) {
    expect(html).toContain(`<input type="hidden" name="${key}" value="${value}"/>`);
  }
});

test("raid preparation stays reachable before the global unlock even when a raid has no database page", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T22:59:59Z"));
  try {
    const html = renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve({}) }));
    const group = html.split("data-raids-opening")[1]!.split("</section>")[0]!;
    expect(text(group)).toContain("Raids opening Dec 9");
    expect(group).toContain('href="/database/instances/249-onyxia-s-lair"');
    expect(group).toContain('href="/database/instances/249-onyxia-s-lair#attunement"');
    for (const name of ["The Barrow Deeps", "Hyjal Summit"]) {
      expect(group).toMatch(new RegExp(`<a[^>]*href="/news/wow-forever-raids-dec-9-onyxia-attunement"[^>]*>${name}</a>`));
    }
    for (const size of [10, 20, 40]) expect(group).toContain(`${size} players`);
    expect(group).toMatch(/href="\/tools\/raid"[^>]*>Plan your raid<\/a>/);
    expect(group).toMatch(/href="\/database\/items\/16309"[^>]*>Drakefire Amulet<\/a>/);
    expect(text(group)).toMatch(/Carry the\s*\|Drakefire Amulet\|\s*to enter Onyxia’s Lair/);
    expect(group).toMatch(/href="\/news\/wow-forever-raid-week-boss-loot-tables"[^>]*>Record boss loot<\/a>/);
    expect(group).toContain('<time dateTime="2026-12-09T23:00:00Z">3:00 p.m. PST</time>');
    expect(group).toMatch(/href="\/changes\/[^"]*30552119[^"]*"/);
    vi.setSystemTime(new Date("2026-12-08T16:29:59Z"));
    expect(renderToStaticMarkup(await InstancesPage({}))).not.toContain('href="/news/wow-forever-raid-week-boss-loot-tables"');
    vi.setSystemTime(new Date("2026-12-09T23:00:00Z"));
    expect(text(renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve({}) })))).toContain("Raids that opened Dec 9");
  } finally {
    vi.useRealTimers();
  }
});

test("the raids card gives the Barrow Deeps and Hyjal Summit entry facts Blizzard published, each with its source", async () => {
  const html = renderToStaticMarkup(await InstancesPage({}));
  const group = html.split("data-raids-opening")[1]!.split("</section>")[0]!;
  const raid = (name: string) => group.split("<li").find((li) => li.includes(`>${name}</a>`)) ?? "";
  expect(text(raid("The Barrow Deeps"))).toContain("Within Mount Hyjal; entrances through Mount Hyjal, Winterspring and Blackmaw Hold");
  expect(text(raid("Hyjal Summit"))).toContain("Summit of Mount Hyjal, near the World Tree Nordrassil");
  for (const name of ["The Barrow Deeps", "Hyjal Summit"]) {
    const li = raid(name);
    expect(text(li)).toContain("Level 60 · No attunement named by Blizzard");
    expect(text(li)).toContain("unverified until players enter");
    expect(li).toContain('href="https://news.blizzard.com/en-us/article/24320506/world-of-warcraft-forever-raids-go-live-december-9"');
  }
  expect(text(group)).toContain("All three raids reset weekly, at the same time in each region, as Blizzard currently plans.");
});

test("a players-reported Barrow Deeps or Hyjal Summit page puts Blizzard's entry facts after its quick facts and before its tabs; other instances have none", async () => {
  // SYNTHETIC: three installs zoned into a raid named Hyjal Summit from the same spot in Winterspring.
  const entrances = ["install-a", "install-b", "install-c"].map((installId) => ({ installId, instanceMapId: 9001, name: "Hyjal Summit", instanceType: "raid", mapId: 1452, x: 60, y: 30, capturedAt: "2026-11-04T20:00:00Z" }));
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances, encounters: [] } };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "9001-hyjal-summit" }) }));
    expect(html.indexOf('id="entry"')).toBeGreaterThan(html.indexOf('data-slot="top"'));
    expect(html.indexOf('id="entry"')).toBeLessThan(html.indexOf('role="tablist"'));
    expect(text(html.split("data-entity-sidebar")[1]!)).toContain("A level 60 raid for 20 players.");
    const entry = text(html.split('id="entry"')[1]!.split("</section>")[0]!);
    expect(entry).toMatch(/\|Raid size\|20 players\|/);
    expect(entry).toContain("Summit of Mount Hyjal, near the World Tree Nordrassil");
    expect(entry).toMatch(/No attunement named by Blizzard\s*\|unverified until players enter/);
    expect(entry).toContain("Weekly, at the same time as every raid in your region");
    expect(entry).toContain("Blizzard’s launch article");
    expect(entry).toContain("Blizzard’s raid overview");
    expect(text(html)).toMatch(/\|Level\|60\|Blizzard\|/);
    expect(text(html)).toMatch(/\|Players\|20\|Blizzard\|/);
  } finally {
    state.seen = { unreachable: true };
  }
  const other = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "409-molten-core" }) }));
  expect(other).not.toContain('id="entry"');
});

test("the phone's Filters button counts New in Forever with the other filters, and Clear filters lifts it too", async () => {
  const page = async (search: Record<string, string>) => renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve(search) }));
  const count = (html: string) => new JSDOM(html).window.document.querySelector('[for="filter-sheet-instance-filters"]')?.textContent?.trim();
  expect(count(await page({}))).toBe("Filters");
  expect(count(await page({ new: "1" }))).toBe("Filters (1)");
  const both = await page({ type: "raid", new: "1", per: "25" });
  expect(count(both)).toBe("Filters (2)");
  const clear = [...both.matchAll(/<a[^>]*href="([^"]*)"[^>]*>Clear 2 filters<\/a>/g)].map((m) => m[1]);
  expect(clear.length).toBeGreaterThan(0);
  for (const href of clear) expect(href).toBe("/database/instances?per=25");
});

test("New in Forever includes announced dungeons under the same finder, without inventing a database record", async () => {
  const html = renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve({ level: "29", zone: "1416-alterac-mountains", new: "1" }) }));
  const row = html.split("<tr").find((r) => r.includes("City of Dalaran")) ?? "";
  expect(text(row)).toContain("28–33");
  expect(text(row)).toContain("Blizzard announcement");
  expect(row).not.toContain('href="/database/instances/');
  expect(row).not.toContain('href="/wiki/');
  // The table only: the raids card above it names Blackmaw Hold as a Barrow Deeps entrance.
  expect(html.slice(html.indexOf("<table"))).not.toContain("Blackmaw Hold");
  expect(html).toContain("https://worldofwarcraft.blizzard.com/en-us/news/24301455");
});

test("the list has a Level column and starts with the lowest level; a range the files lack is a dash", async () => {
  const html = renderToStaticMarkup(await InstancesPage({}));
  // A sortable header carries the arrow of the order the list is in.
  const headers = [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => text(m[1]!).replace(/[|▲▼]/g, ""));
  expect(headers).toEqual(expect.arrayContaining(["Name", "Type", "Level", "Entered from"]));
  // The table only: the raids group above it links Onyxia's Lair first.
  const rows = [...html.slice(html.indexOf("<table")).matchAll(/href="\/database\/instances\/(\d+)-[a-z0-9-]*"/g)].map((m) => Number(m[1]));
  expect(rows[0]).toBe(389); // Ragefire Chasm, level 13 in the files
  expect(rows.indexOf(389)).toBeLessThan(rows.indexOf(409)); // Molten Core, level 60
  expect(rows.indexOf(409)).toBeLessThan(rows.indexOf(249)); // Both level 60, in alphabetical order.
  const col = headers.indexOf("Level");
  expect(cells(html, "/database/instances/389-ragefire-chasm")[col]).toBe("13");
  expect(cells(html, "/database/instances/409-molten-core")[col]).toBe("60");
  expect(cells(html, "/database/instances/249-onyxia-s-lair")[col]).toMatch(/60.*announced/);
});

test("an instance's page title is the database pages' own: the name, then WoW Forever and its kind", async () => {
  const title = async (segment: string) => (await instanceMetadata({ params: Promise.resolve({ instance: segment }) })).title;
  expect(await title("389-ragefire-chasm")).toBe("Ragefire Chasm – WoW Forever dungeon");
  expect(await title("409-molten-core")).toBe("Molten Core – WoW Forever raid");
});

test("an instance's page lists its level from the files or from Blizzard's raid announcement", async () => {
  const facts = async (segment: string) => text(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: segment }) })));
  expect(await facts("389-ragefire-chasm")).toMatch(/\|Level\|13\|/);
  expect(await facts("409-molten-core")).toMatch(/\|Level\|60\|/);
  expect(await facts("249-onyxia-s-lair")).toMatch(/\|Level\|60\|Blizzard\|/);
});

test("Onyxia's attunement and faction starter pins stand between its facts and its data tabs, even without player reports", async () => {
  const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "249-onyxia-s-lair" }) }));
  expect(html.indexOf('id="attunement"')).toBeGreaterThan(html.indexOf('data-slot="top"'));
  expect(html.indexOf('id="attunement"')).toBeLessThan(html.indexOf('role="tablist"'));
  // The header carries no navigation of its own: the facts link the steps, and the tabs do the rest.
  const header = html.split("data-entity-header")[1]!.split("</header>")[0]!;
  expect(header).not.toContain('href="#');
  expect(html.match(/href="#attunement"/g)).toHaveLength(1);
  for (const id of ["maps", "entrance", "quests", "loot"]) {
    expect(html).not.toContain(`href="#${id}"`);
    expect(html).toContain(`id="${id}"`); // the hash other pages link still lands on the tabs
  }
  const short = text(html.split("data-entity-sidebar")[1]!);
  expect(short).toContain("A level 60 raid for 40 players.");
  expect(short).toContain("Every raider must carry the Drakefire Amulet.");
  expect(html).toContain('href="/database/items/16309"');
  expect(html).toContain('id="attunement-alliance"');
  expect(html).toContain('id="attunement-horde"');
  expect(html).toContain("/map?zone=1428&amp;x=85.8&amp;y=69");
  expect(html).toContain("/map?zone=1418&amp;x=5.8&amp;y=47.5");
  expect(html).toContain("General Drakkisath");
  expect(html).toMatch(/<code[^>]*>\/everloot<\/code>[^<]*Attunements[^<]*Onyxia’s Lair/);
  expect(html).toContain("Set waypoint");
  const other = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  expect(other).not.toContain('id="attunement"');
});

test("with storage down, an instance's page lists the bosses the game files give it, each marked unconfirmed; the list shows their count", async () => {
  const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "409-molten-core" }) }));
  const bosses = panel(html, "bosses");
  expect(bosses).toContain("Ragnaros");
  expect(bosses.indexOf("Lucifron")).toBeLessThan(bosses.indexOf("Ragnaros")); // the files' order
  const rows = bosses.split("<tr").slice(2); // the header row and the caption split
  expect(rows.length).toBeGreaterThan(5);
  for (const r of rows) expect(r).toContain('data-badge="files"');
  // No row has a report, so the report columns are left out rather than filled with [?].
  const headers = [...bosses.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => text(m[1]!).replace(/\|/g, ""));
  expect(headers).toEqual(["Boss"]);
  for (const r of rows) expect(r).not.toContain("[?]");
  // The entrance the files give is labelled as such, beside the line saying none is confirmed.
  expect(text(panel(html, "entrance"))).toContain("in the game files, not confirmed by players");
  expect(text(html)).toMatch(/\|Bosses confirmed\|\[\?\]\|unconfirmed\|the game files list 11\|/);
  const list = renderToStaticMarkup(await InstancesPage({}));
  const col = [...list.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => text(m[1]!).replace(/\|/g, "")).indexOf("Bosses");
  expect(cells(list, "/database/instances/409-molten-core")[col]).toMatch(/unconfirmed\|11$/);
  // Both renders are marked for the edge cache, which keeps them a minute rather than an hour.
  expect(edgeDegraded(html)).toBe(true);
  expect(edgeDegraded(list)).toBe(true);
});

test("on night one, each boss one install reported shows 1 of 3, and nothing it reported reads as confirmed", async () => {
  // SYNTHETIC: one install killed each of Ragefire Chasm's four encounters once.
  const encounters = [2732, 2733, 2734, 2735].map((encounterId) => ({ installId: "install-a", encounterId, name: "Reported name", instanceMapId: 389, success: true, npcIds: [1], capturedAt: "2026-11-04T20:00:00Z" }));
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters } };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    const bosses = panel(html, "bosses");
    // The files' names stay, marked unconfirmed; the one install's name, kills and dates are not shown.
    for (const r of bosses.split("<tr").slice(2)) expect(r).toContain('data-badge="files"');
    expect(bosses).not.toContain("Reported name");
    const headers = [...bosses.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => text(m[1]!).replace(/\|/g, ""));
    expect(headers).toEqual(["Boss", "Installs"]);
    const row = bosses.split("<tr").find((r) => r.includes("Oggleflint")) ?? "";
    expect(row).toContain('data-agreement="1"');
    expect(text(row)).toContain("|1 of 3|");
    expect(text(row)).toContain("1 of 3 installs reported");
    expect(text(bosses)).toContain("No boss here has 3 installs reporting it yet. Kills and last seen show once one does.");
    // Four waiting: a count, not four names.
    expect(text(html)).toMatch(/\|Bosses confirmed\|0 of 4 confirmed · 4 waiting\|/);
  } finally {
    state.seen = { unreachable: true };
  }
});

test("the facts say how many bosses are confirmed out of the files' list, and why an entrance 3 installs zoned in from is still unconfirmed", async () => {
  // SYNTHETIC: three installs killed three of Ragefire Chasm's four encounters and zoned in, each from a different map.
  const installs = ["install-a", "install-b", "install-c"];
  const encounters = installs.flatMap((installId) => [2732, 2733, 2734].map((encounterId) => ({ installId, encounterId, name: "Reported name", instanceMapId: 389, success: true, npcIds: [1], capturedAt: "2026-11-04T20:00:00Z" })));
  const entrances = installs.map((installId, i) => ({ installId, instanceMapId: 389, name: "Ragefire Chasm", instanceType: "party", mapId: [1454, 1411, 1413][i]!, x: 50, y: 50, capturedAt: "2026-11-04T20:00:00Z" }));
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances, encounters } };
  try {
    const facts = text(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) })));
    // The one still waiting is named from the files' list, and the row carries no unconfirmed marker: 3 are confirmed.
    expect(facts).toMatch(/\|Bosses confirmed\|3 of 4 confirmed · 1 waiting \([A-Z][^)|]+\)\|/);
    expect(facts).not.toMatch(/\|Bosses confirmed\|[^|]*\|unconfirmed\|/);
    expect(facts).not.toContain("Bosses reported");
    expect(facts).toMatch(/\|Entrance\|[^]*?in the files; 3 installs zoned in, not yet 3 from the same place\|/);
  } finally {
    state.seen = { unreachable: true };
  }
});

test("an instance's page links its prep page only when a published wiki page binds it; a draft gets no link", async () => {
  vi.stubEnv("WIKI_DIR", fileURLToPath(new URL("../../../test/wiki", import.meta.url)));
  try {
    const page = async (segment: string) => renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: segment }) }));
    // The published fixture binds the Deadmines; the draft fixture binds Ragefire Chasm.
    const prepared = await page("36-deadmines");
    expect(prepared.split('data-slot="top"')[0]).toMatch(/<a\b[^>]*href="\/wiki\/test-dungeon"[^>]*>Prepare for this dungeon<\/a>/);
    expect(prepared.split("data-entity-header")[1]!.split("</header>")[0]).not.toContain('href="#');
    const draft = await page("389-ragefire-chasm");
    expect(draft).not.toContain("Prepare for this");
    expect(draft).not.toContain("/wiki/");
  } finally {
    vi.unstubAllEnvs();
  }
});

test("with the wiki unreadable, an instance's page still renders, with no prep link", async () => {
  vi.stubEnv("WIKI_DIR", fileURLToPath(new URL("./no-such-wiki", import.meta.url)));
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "36-deadmines" }) }));
    expect(html).toContain("Bosses");
    expect(html).not.toContain("Prepare for this");
  } finally {
    vi.unstubAllEnvs();
  }
});

test("the list's Guide column links a published prep page and, for a raid, the raid builder; a draft gets no link", async () => {
  vi.stubEnv("WIKI_DIR", fileURLToPath(new URL("../../../test/wiki", import.meta.url)));
  try {
    const html = renderToStaticMarkup(await InstancesPage({}));
    const headers = [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => text(m[1]!).replace(/\|/g, ""));
    const col = headers.indexOf("Guide");
    expect(col).toBeGreaterThan(-1);
    expect(cells(html, "/database/instances/409-molten-core")[col]).toContain("Raid builder");
    const row = (href: string) => html.split("<tr").find((r) => r.includes(`href="${href}"`)) ?? "";
    expect(row("/database/instances/409-molten-core")).toContain('href="/tools/raid"');
    expect(row("/database/instances/389-ragefire-chasm")).not.toContain('href="/tools/raid"');
    // The published fixture binds the Deadmines; the draft fixture binds Ragefire Chasm.
    expect(row("/database/instances/36-deadmines")).toContain('href="/wiki/test-dungeon"');
    expect(row("/database/instances/389-ragefire-chasm")).not.toContain("/wiki/");
  } finally {
    vi.unstubAllEnvs();
  }
});

// SYNTHETIC: three installs killed one Ragefire Chasm encounter and tie the same creature to it.
const INSTALLS = ["install-a", "install-b", "install-c"];
const killed = (instanceMapId: number, encounterId: number, npcId: number) =>
  INSTALLS.map((installId) => ({ installId, encounterId, name: "Oggleflint", instanceMapId, success: true, npcIds: [npcId], capturedAt: "2026-11-04T20:00:00Z" }));
/** Loot windows on one creature: `windows` from each install, every one holding item 14149. */
const looted = (npcId: number, installs: string[], windows: number) => new Map([[`npc:${npcId}`, {
  windows: windows * installs.length, installs: new Set(installs), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z",
  items: new Map([[14149, { windows: windows * installs.length, installs: new Set(installs) }]]),
}]]);
const lootOf = async (segment: string) => panel(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: segment }) })), "loot");

test("an instance's page lists each boss's loot: the creature's own loot table, linked to the items", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  state.loot = looted(11517, INSTALLS, 2);
  try {
    const loot = await lootOf("389-ragefire-chasm");
    expect(text(loot)).toContain("|Oggleflint|");
    expect(loot).toContain('href="/database/npcs/11517"');
    const row = loot.split("<tr").find((r) => r.includes('href="/database/items/14149"')) ?? "";
    // Six windows, all six holding the item, from 3 installs.
    expect(text(row)).toContain("|6|6|100.0% (61.0%–100.0%) · small sample|confirmed by 3 players|");
    expect(text(loot)).toContain("Data as of 2026-11-05.");
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
  }
});

test("a boss tied to its creature by loot timing lists that creature's loot, as one whose rows list it does", async () => {
  // SYNTHETIC: the encounter rows list no creature; on one night three installs looted 11517, Oggleflint's listed
  // creature, 30 to 90 s after their kills.
  const facts = instanceFactsFromRecords(["2026-11-04T20:00:00Z"].flatMap((night) => INSTALLS.flatMap((installId, i) => [
    { kind: "encounter", installId, capturedAt: night, encounterId: 2732, name: "Oggleflint", instanceMapId: 389, success: true },
    { kind: "loot", installId, capturedAt: new Date(Date.parse(night) + (30 + i * 30) * 1000).toISOString(), sourceNpcId: 11517, lootType: "kill", sourceEvidence: "loot-api", items: [{ itemId: 14149, count: 1 }] },
  ])));
  expect(facts.timingTies).toEqual([{ instanceMapId: 389, encounterId: 2732, npcId: 11517, installs: 3 }]);
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: facts };
  state.loot = looted(11517, INSTALLS, 2);
  try {
    const loot = await lootOf("389-ragefire-chasm");
    expect(loot).toContain('href="/database/npcs/11517"');
    expect(loot).toContain('href="/database/items/14149"');
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
  }
});

test("a boss whose creature one install looted shows the reported rate; one nobody looted says so beside it", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  state.loot = looted(11517, ["install-a"], 2);
  try {
    const short = await lootOf("389-ragefire-chasm");
    expect(text(short)).toContain("reported by 1 player");
    expect(short).toContain("/database/items/");
    // A second boss is tied to a creature nobody looted: its line says so, and its row has no loot to open.
    state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [...killed(389, 2732, 11517), ...killed(389, 2735, 11519)] } };
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    expect(text(panel(html, "loot"))).toContain("Nobody has looted this NPC in Forever yet.");
    expect(html.match(/>View loot</g)).toHaveLength(1);
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
  }
});

test("with no creature tied to any boss, one line under the tabs says so and no link leads to an empty loot tab; storage down keeps the tab and says it", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517).slice(0, 1) } };
  state.loot = looted(11517, INSTALLS, 2);
  try {
    // The files list four encounters; one install is short of 3, so no creature is tied to any of them.
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    expect(html).not.toContain('data-tab-panel="loot"');
    expect(html).not.toContain("View loot");
    expect(html.match(/boss loot shows once 3 installs report which creature dropped it\./g)).toHaveLength(1);
    expect(html).not.toContain("/database/npcs/11517");
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
  }
  const down = await lootOf("389-ragefire-chasm");
  expect(text(down)).toContain("Storage unreachable.");
  expect(down).not.toContain("<table");
});

test("a tied creature nobody looted is a line under the tabs, not an empty loot tab or a link to one", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  const page = async () => renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  try {
    const none = await page();
    expect(none).not.toContain('data-tab-panel="loot"');
    expect(none).not.toContain("View loot");
    expect(none).toContain("No loot reported yet: nobody has looted the creatures tied to the bosses here.");
    // Looted, and nothing in the windows: that is a report, so it keeps its tab.
    state.loot = new Map([["npc:11517", { windows: 6, installs: new Set(INSTALLS), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z", items: new Map() }]]);
    const empty = await page();
    expect(text(panel(empty, "loot"))).toContain("No items observed in");
    expect(empty).toContain("View loot");
    expect(empty).not.toContain("No loot reported yet");
    // A failed read is not "none" either.
    state.lootDown = true;
    const down = await page();
    expect(text(panel(down, "loot"))).toContain("Storage unreachable.");
    expect(down).toContain("View loot");
    expect(down).not.toContain("No loot reported yet");
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
    state.lootDown = false;
  }
});

test("the entrance column and its line follow the data: one line while none is confirmed, the column once one is", async () => {
  const none = "No entrance listed here is confirmed yet.";
  const list = async () => renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve({}) }));
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  const before = await list();
  expect(before).not.toContain("Entrance confirmed");
  expect(before).toContain(none);
  // The files' mark is explained once, above the rows, and stands beside the count in the Bosses column and in the line
  // a phone reads instead of that column.
  expect(before.match(/data-files-note/g)).toHaveLength(1);
  const row = before.split("<tr").find((r) => r.includes('href="/database/instances/389-ragefire-chasm"')) ?? "";
  const marked = row.split('data-badge="files"').slice(1).map((after) => text(after.slice(after.indexOf('class="sr-only"'))));
  expect(marked).toHaveLength(2);
  expect(marked.some((words) => /unconfirmed\W*4 bosses in game files/.test(words))).toBe(true);
  const entrances = ["install-a", "install-b", "install-c"].map((installId) => ({ installId, instanceMapId: 389, name: "Ragefire Chasm", instanceType: "party", mapId: 1454, x: 0.5, y: 0.5 }));
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances, encounters: [] } };
  const after = await list();
  expect(after).toContain("Entrance confirmed");
  expect(after).not.toContain(none);
});

test("the list labels an instance the game files place no entrance for, with the reason in the name cell's title", async () => {
  // SYNTHETIC: three installs killed a boss in instance 3002, for which the files place no entrance and no kill
  // statistic gives a name.
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(3002, 3369, 1) } };
  try {
    const html = renderToStaticMarkup(await InstancesPage({}));
    const row = html.split("<tr").find((r) => r.includes('href="/database/instances/3002"')) ?? "";
    expect(text(row)).toContain("|Instance 3002|no entrance in the game files|");
    expect(row).toMatch(/title="The game files place no entrance for this instance[^"]*"/);
    expect(text(row)).toContain("Entrance unrecorded · 1 of 2 bosses confirmed");
    // A named instance carries no such label.
    expect(html.split("<tr").find((r) => r.includes('href="/database/instances/389-ragefire-chasm"'))).not.toContain("no entrance in the game files");
    // The note squares the list's count with the hub's "in game files" one: the extra row is the players'.
    const { instanceRows } = await import("@/lib/instances");
    const files = instanceRows().size;
    expect(html).toContain(`data-instance-count-note`);
    expect(text(html)).toContain(`${files} are placed by the game files; 1 more is known only from what players reported, listed by its id until a name is known.`);
    // The same split, short, beside the title: the hub's "in game files" number and the extra rows.
    const header = html.split("data-page-header")[1]?.split("</header>")[0] ?? "";
    expect(text(header)).toContain(`${files} in game files · 1 from player reports only`);
  } finally {
    state.seen = { unreachable: true };
  }
});

test("instance 2999 takes the name the game files' kill statistic for its boss Rath'mael gives, marked as such", async () => {
  // SYNTHETIC: three installs killed Witherfang in instance 2999, for which the files place no entrance.
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(2999, 3353, 1) } };
  try {
    const list = renderToStaticMarkup(await InstancesPage({}));
    const row = list.split("<tr").find((r) => r.includes('href="/database/instances/2999-ruins-of-lordaeron"')) ?? "";
    expect(text(row)).toContain("|Ruins of Lordaeron|unconfirmed|name from the game files|");
    expect(row).toContain('title="The game files place no entrance for this instance and 3 installs have not agreed on its name. The name is from the game files."');
    // The statistic's own title is never quoted.
    expect(row).not.toContain("Kills (");
    expect(list).not.toContain("Instance 2999");
    const newList = renderToStaticMarkup(await InstancesPage({ searchParams: Promise.resolve({ new: "1", q: "Ruins of Lordaeron" }) }));
    expect(newList).toContain('href="/database/instances/2999-ruins-of-lordaeron"');
    expect(text(newList)).toContain("Level 15–20 (announced)");
    const page = text(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "2999-ruins-of-lordaeron" }) })));
    expect(page).toContain("|Name|Ruins of Lordaeron|unconfirmed|name from the game files; they place no entrance for it|");
    expect(page).not.toContain("Kills (");
  } finally {
    state.seen = { unreachable: true };
  }
});

// SYNTHETIC: quest reports filed under Shadowfang Keep in the quest log, by three installs and by two.
const reportedQuest = (questId: number, title: string, category: string, installs: string[], capturedAt = "2026-11-04T20:00:00Z") =>
  installs.map((installId) => ({ installId, questId, title, level: 22, giverNpcId: 3849, rewardItemIds: [], category, capturedAt }));
const questsOf = async (segment: string) => panel(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: segment }) })), "quests");

test("an instance's page lists the quests 3 installs file under its name, with installs and last seen; fewer than 3 are left out", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  state.quests = [
    ...reportedQuest(1013, "The Book of Ur", "Shadowfang Keep", INSTALLS),
    ...reportedQuest(1098, "Deathstalkers in Shadowfang", "Shadowfang Keep", INSTALLS.slice(0, 2)),
    ...reportedQuest(1014, "Arugal Must Die", "Silverpine Forest", INSTALLS),
  ];
  try {
    const quests = await questsOf("33-shadowfang-keep");
    const row = quests.split("<tr").find((r) => r.includes('href="/database/quests/1013"')) ?? "";
    expect(text(row)).toContain("|The Book of Ur|");
    expect(row).toContain('href="/database/npcs/3849"');
    expect(row).toContain('data-agreement="3"');
    expect(text(row)).toContain("Nov 4, 2026");
    expect(quests).not.toContain("/database/quests/1098");
    expect(quests).not.toContain("/database/quests/1014");
  } finally {
    state.seen = { unreachable: true };
    state.quests = [];
  }
});

test("an instance with no quest filed under its name says not reported yet; with storage down, that it is down", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  state.quests = reportedQuest(1013, "The Book of Ur", "Shadowfang Keep", INSTALLS);
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    expect(html).not.toContain('data-tab-panel="quests"');
    expect(text(html.split("data-instance-missing")[1]!.split("</ul>")[0]!)).toContain("Not reported yet: no quest has 3 installs filing it under Ragefire Chasm in the quest log.");
  } finally {
    state.seen = { unreachable: true };
    state.quests = [];
  }
  const down = await questsOf("389-ragefire-chasm");
  expect(text(down)).toContain("Storage unreachable.");
  expect(down).not.toContain("<table");
});

test("a world-facts or loot read that fails marks the page for the short edge cache, not a full page", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  const page = async () => renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  try {
    state.loot = looted(11517, INSTALLS, 2);
    expect(edgeDegraded(await page())).toBe(false);
    state.worldDown = true;
    const world = await page();
    expect(edgeDegraded(world)).toBe(true);
    expect(text(world)).toContain("Storage unreachable.");
    state.worldDown = false;
    state.lootDown = true;
    expect(edgeDegraded(await page())).toBe(true);
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
    state.worldDown = false;
    state.lootDown = false;
  }
});

test("the quest installs meter counts the installs that filed it under the header, and last seen is relative to the data date", async () => {
  // SYNTHETIC: three installs file the quest under Shadowfang Keep, a fourth under another header, one report is after the data date.
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  state.quests = [
    ...reportedQuest(1013, "The Book of Ur", "Shadowfang Keep", INSTALLS),
    ...reportedQuest(1013, "The Book of Ur", "Silverpine Forest", ["install-d"]),
    ...reportedQuest(1013, "The Book of Ur", "Shadowfang Keep", ["install-a"], "2026-11-09T20:00:00Z"),
  ];
  try {
    const row = (await questsOf("33-shadowfang-keep")).split("<tr").find((r) => r.includes('href="/database/quests/1013"')) ?? "";
    expect(row).toContain('data-agreement="3"');
    expect(text(row)).toContain("Nov 4, 2026");
    expect(text(row)).not.toContain("2026-11-09");
  } finally {
    state.seen = { unreachable: true };
    state.quests = [];
  }
});

test("an instance's page counts linked characters' clears and each boss's kills, names none, and links the named list", async () => {
  const { instanceClears } = await import("@/lib/dungeon-clears");
  const k = (encounterId: number, last: string, killCount: number) => ({ instanceMapId: 389, encounterId, difficulty: 1, firstKillAt: "2026-11-10T00:00:00Z", lastKillAt: last, killCount });
  const all = [2732, 2733, 2734, 2735];
  clears.value = instanceClears(389, [
    { region: "us", slug: "mira-dawn", name: "Mira", surname: "Dawn", kills: all.map((id) => k(id, "2026-11-20T00:00:00Z", 2)) },
    { region: "eu", slug: "tavi-reed", name: "Tavi", surname: "Reed", kills: all.map((id) => k(id, "2026-11-22T00:00:00Z", 1)) },
    { region: "us", slug: "ash-brook", name: "Ash", surname: "Brook", kills: [k(2732, "2026-11-23T00:00:00Z", 4)] },
  ]);
  const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  const section = panel(html, "clears");
  expect(text(section)).toMatch(/3 linked characters have a synced kill here; 2 have killed every boss/);
  expect(section).toContain('href="/armory/clears/389"');
  // Armory names are Blizzard data and hides apply at once: they stay on the armory's own uncached pages.
  for (const name of ["Mira", "Tavi", "Ash", "/armory/us/"]) expect(section).not.toContain(name);
  const boss = section.split("<tr").find((r) => r.includes("Oggleflint")) ?? "";
  expect([...boss.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((m) => text(m[1]!).replace(/^\||\|$/g, ""))).toEqual(["Oggleflint", "3", "7"]);
  // No linked character has a kill here: a line under the tabs, not a tab of zeroes.
  clears.value = instanceClears(389, []);
  const zero = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  expect(zero).not.toContain('data-tab-panel="clears"');
  expect(zero).toContain("No clears yet: no linked character has a synced boss kill here.");
  clears.value = null;
  const off = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  expect(off).not.toContain('data-tab-panel="clears"');
  // A failed read keeps the tab, says so and is not cached as a full page.
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  try {
    const page = async () => renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    expect(edgeDegraded(await page())).toBe(false);
    clears.value = "unreachable";
    const down = await page();
    expect(text(panel(down, "clears"))).toContain("Storage unreachable.");
    expect(down).not.toContain("No clears yet");
    expect(edgeDegraded(down)).toBe(true);
  } finally {
    state.seen = { unreachable: true };
    clears.value = null;
  }
});

const loading = (mapId: number, heldBack = false) => ({ mapId, name: "Ragefire Chasm", kind: "dungeon", heldBack, url: `https://a.test/loading/${mapId}.webp`, width: 1024, small: { url: `https://a.test/loading/${mapId}-small.webp`, width: 256 } });

test("the maps tab separates interior floor images and the outdoor entrance map", async () => {
  const floor = (floorId: number, heldBack = false) => ({ floorId, name: `Floor ${floorId}`, heldBack, url: `https://a.test/maps/${floorId}.webp`, width: 1002, height: 668 });
  art.assets = { version: "1.60.1.71139", loadingScreens: new Map(), instanceMaps: new Map([[389, [floor(1), floor(2), floor(3, true)]]]),
    maps: [{ kind: "zone", uiMapId: 1454, heldBack: false, url: "https://a.test/maps/orgrimmar.webp" }] };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    const maps = panel(html, "maps");
    expect(maps).toContain('alt="Ragefire Chasm interior map, Floor 1"');
    expect(maps).toContain('alt="Ragefire Chasm interior map, Floor 2"');
    expect(maps).not.toContain("https://a.test/maps/3.webp");
    expect(maps).toContain("Outdoor entrance map");
    expect(maps).toContain("https://a.test/maps/orgrimmar.webp");
  } finally {
    art.assets = null;
  }
});

test("an instance's header and top band show its loading screen when the upload has one, and no picture at all when not", async () => {
  art.assets = { loadingScreens: new Map([[389, loading(389)], [409, loading(409, true)]]) };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    const header = html.split("data-entity-header")[1]?.split("</header>")[0] ?? "";
    expect(header).toContain('src="https://a.test/loading/389-small.webp"');
    const box = html.split('class="entity-box')[1]?.split("</figure>")[0] ?? "";
    expect(box).toContain("data-entity-art");
    expect(box).toContain('src="https://a.test/loading/389.webp"');
    expect(box).toContain('alt="Loading screen of Ragefire Chasm"');
    // A held-back loading screen and an instance with none: no icon, no box, never an empty frame.
    for (const segment of ["409-molten-core", "249-onyxia-s-lair"]) {
      const other = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: segment }) }));
      expect(other).not.toContain("data-game-icon");
      expect(other).not.toContain("data-entity-art");
      expect(other).not.toContain("entity-box");
    }
  } finally {
    art.assets = null;
  }
});

test("an instance's sections are tabs like the other entity pages, in the wide-screen layout; the ones with nothing reported are lines, not tabs", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: [] } };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    expect(html).toContain('class="entity-layout');
    expect(html.split("data-entity-sidebar")[1]).toContain("In short");
    expect(html).toContain('role="tablist"');
    for (const id of ["bosses", "maps", "entrance"]) expect(html).toContain(`data-tab-panel="${id}"`);
    for (const id of ["loot", "quests", "clears"]) expect(html).not.toContain(`data-tab-panel="${id}"`);
    expect(panel(html, "maps")).toContain("Interior floor map unavailable");
    // No 20 px section headings for the data, and the empty lines are the shared one-line EmptyTab, not framed boxes with a button.
    expect(html).not.toMatch(/<h2[^>]*>(Bosses|Loot|Entrance|Quests)</);
    expect(html).not.toContain("btn shrink-0");
    expect(text(html.split("data-instance-missing")[1]!.split("</ul>")[0]!)).toContain("Not reported yet: no quest has 3 installs filing it under Ragefire Chasm in the quest log.");
  } finally {
    state.seen = { unreachable: true };
  }
});

test("each boss in the Bosses tab and the loot section links its boss page", async () => {
  const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
  const bosses = panel(html, "bosses");
  for (const href of ["/database/bosses/2732-oggleflint", "/database/bosses/2735-bazzalan"]) expect(bosses).toContain(`href="${href}"`);
  // One boss has a creature; the ones still waiting are named in the loot tab's pending line, once.
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  state.loot = looted(11517, INSTALLS, 2);
  try {
    const loot = await lootOf("389-ragefire-chasm");
    expect(loot).toContain('href="/database/bosses/2732-oggleflint"');
    expect(loot.match(/data-boss-loot-pending/g)).toHaveLength(1);
    expect(loot.split("data-boss-loot-pending")[1]).toContain('href="/database/bosses/2735-bazzalan"');
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
  }
});

test("an instance's facts give the group size the files give its difficulties and the entrance with its zone", async () => {
  const facts = async (segment: string) => {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: segment }) }));
    return html.split('aria-label="Quick facts"')[1]?.split("</section>")[0] ?? "";
  };
  const deadmines = await facts("36-deadmines");
  expect(text(deadmines)).toMatch(/\|Players\|5\|/);
  // The entrance fact links its outdoor zone and the spot on the map.
  const entrance = deadmines.split(">Entrance<")[1]?.split("</dd>")[0] ?? "";
  expect(entrance).toMatch(/href="\/database\/zones\/[^"]+"/);
  expect(entrance).toMatch(/href="\/map\?[^"]+"/);
  // No difficulty agreed by installs: the files' name is the value, labelled as theirs, not [?] beside it.
  const difficulty = deadmines.split(">Difficulty<")[1]?.split("</dd>")[0] ?? "";
  expect(difficulty).toMatch(/<dd[^>]*>Normal<span[^>]*><span data-badge="files"/);
  expect(difficulty).toMatch(/<\/span>from the game files<\/span>$/);
  expect(text(deadmines)).not.toMatch(/\|Difficulty\|\[\?\]/);
  // Molten Core's difficulties are for 20 and for 40 players in the files.
  expect(text(await facts("409-molten-core"))).toMatch(/\|Players\|20 or 40\|/);
});

/** SYNTHETIC: three installs saw creature `npcId` at `level`. */
const sighted = (npcId: number, level: number) => INSTALLS.map((installId) => ({ installId, npcId, name: "Oggleflint", mapId: 389, x: 50, y: 50, positionKind: "npc", level, capturedAt: "2026-11-04T20:00:00Z" }));
/** Loot windows on one creature from 3 installs: `items` distinct items, item 20000+i in (i+1) of 40 windows. */
const manyItems = (npcId: number, items: number) => new Map([[`npc:${npcId}`, {
  windows: 40, installs: new Set(INSTALLS), first: "2026-11-03T20:00:00Z", last: "2026-11-04T20:00:00Z",
  items: new Map(Array.from({ length: items }, (_, i) => [20000 + i, { windows: i + 1, installs: new Set(INSTALLS) }])),
}]]);

test("the Bosses tab gives each reported boss its creature's picture, agreed level and top three drops", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  state.loot = manyItems(11517, 5);
  state.npcs = sighted(11517, 16);
  renders.npcs = new Map([[11517, { url: "https://a.test/renders/11517.webp", size: 512 }]]);
  try {
    const bosses = panel(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) })), "bosses");
    const headers = [...bosses.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => text(m[1]!).replace(/\|/g, ""));
    expect(headers).toEqual(expect.arrayContaining(["Boss", "Level", "Top drops"]));
    const row = bosses.split("<tr").find((r) => r.includes('href="/database/bosses/2732-oggleflint"')) ?? "";
    expect(row).toContain('src="https://a.test/renders/11517.webp"');
    expect(text(row)).toContain("|16|");
    // The highest chance first: items 20004, 20003, 20002; the other two stay in the Loot tab.
    const drops = [...row.matchAll(/href="\/database\/items\/(\d+)"/g)].map((m) => Number(m[1]));
    expect([...new Set(drops)]).toEqual([20004, 20003, 20002]);
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
    state.npcs = [];
    renders.npcs = new Map();
  }
});

test("with some bosses confirmed, In short counts them of the table's rows, Installs reads 3 of 3, and the rest show a dash with one note", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    const bosses = panel(html, "bosses");
    const summary = text(html.split('data-slot="summary"')[1] ?? "");
    expect(summary).toContain("Players reported 1 of 4 bosses");
    expect(summary).toContain("The confirmed ones have three installs agreeing, as the Bosses tab&#x27;s Installs column shows.");
    expect(summary).not.toContain("Each has three installs agreeing");
    const confirmed = bosses.split("<tr").find((r) => r.includes('href="/database/bosses/2732-oggleflint"')) ?? "";
    expect(text(confirmed)).toContain("|3 of 3|");
    const pending = bosses.split("<tr").slice(2).filter((r) => !r.includes("2732-oggleflint"));
    expect(pending.length).toBe(3);
    for (const r of pending) {
      expect(r).not.toContain("[?]");
      expect(r).toContain("—");
    }
    // The phone line under each pending boss says "Not confirmed yet"; the legend names that text as well as the dash.
    expect(text(bosses)).toContain("Not confirmed yet");
    expect(text(bosses)).toContain("Not confirmed yet, or — in a column, means 3 installs have not reported that boss yet.");
    // One line above the rows says what the hollow diamond beside a boss named by the game files means.
    expect(pending.some((r) => r.includes('data-badge="files"'))).toBe(true);
    expect(bosses.match(/data-files-note/g)).toHaveLength(1);
    expect(bosses.indexOf("data-files-note")).toBeLessThan(bosses.indexOf("<table"));
  } finally {
    state.seen = { unreachable: true };
  }
});

test("the Loot tab is one table of every boss's drops, highest chance first, paged by ?drops= like the NPC pages", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  state.loot = manyItems(11517, 30);
  try {
    const first = await lootOf("389-ragefire-chasm");
    const rows = (html: string) => [...html.matchAll(/<tr[^]*?<\/tr>/g)].map((m) => m[0]).filter((r) => r.includes("/database/items/"));
    expect(rows(first)).toHaveLength(25);
    // Each row names its boss, linked to the boss page.
    expect(rows(first)[0]).toContain('href="/database/items/20029"');
    expect(rows(first)[0]).toContain('href="/database/bosses/2732-oggleflint"');
    expect(first).toContain('href="/database/instances/389-ragefire-chasm?drops=2#loot"');
    expect(text(first)).toContain("Show all 30");
    const second = panel(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }), searchParams: Promise.resolve({ drops: "2" }) })), "loot");
    expect(rows(second)).toHaveLength(5);
    expect(rows(second).at(-1)).toContain('href="/database/items/20000"');
    const all = panel(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }), searchParams: Promise.resolve({ drops: "all" }) })), "loot");
    expect(rows(all)).toHaveLength(30);
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
  }
});

test("a boss link opens its own shareable loot table with explicit item rarity", async () => {
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: {
    entrances: [], encounters: [...killed(389, 2732, 11517), ...killed(389, 2735, 11519)],
  } };
  state.loot = new Map([...manyItems(11517, 30), ...manyItems(11519, 1)]);
  listNames.value = { agreed: new Map(), named: { has: () => true }, degraded: false, unreachable: false,
    matched: { version: "1", wiki: { name: "w", url: "u" }, names: new Map([[20029, { name: "Fixture Drop", quality: 3, wikiPage: null, source: "files" }]]) },
    showsTip: () => true };
  try {
    const html = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }), searchParams: Promise.resolve({ boss: "2732" }) }));
    expect(panel(html, "bosses")).toContain('href="/database/instances/389-ragefire-chasm?boss=2732#loot"');
    const drops = panel(html, "loot");
    expect(drops).toContain("What Oggleflint drops in Ragefire Chasm");
    expect(drops).toContain("?boss=2732&amp;drops=2#loot");
    expect(drops).toMatch(/data-loot-rarity="(poor|common|uncommon|rare|epic|legendary)"/);
    expect(drops).not.toContain('data-boss-loot="2735"');
  } finally {
    state.seen = { unreachable: true };
    state.loot = new Map();
    listNames.value = null;
  }
});

test("the Terrain tab names each item as its own page and hover card do (the names file), with its unconfirmed mark", async () => {
  // SYNTHETIC names-file rows for the Deadmines terrain gear (Staff of Westfall 2042 is bound to Westfall's ground).
  listNames.value = {
    agreed: new Map(), named: { has: () => true }, degraded: false, unreachable: false,
    matched: { version: "1", wiki: { name: "w", url: "u" }, names: new Map([[2042, { name: "Staff of Westfall", color: "#1eff00", quality: 2, wikiPage: null, source: "files" }]]) },
    showsTip: () => true,
  };
  try {
    const terrain = panel(renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "36-deadmines" }) })), "terrain");
    expect(terrain).toMatch(/<a href="\/database\/items\/2042">Staff of Westfall<\/a>(?:<[^>]*>)*<span data-badge="files"/);
    expect(terrain).not.toContain(">Item 2042<");
  } finally {
    listNames.value = null;
  }
});

test("the list's boss count matches the page: reported of listed when players confirmed only some", async () => {
  // One of Ragefire Chasm's four encounters confirmed by 3 installs; its page lists all four.
  state.seen = { unreachable: false, asOf: new Date("2026-11-05T00:00:00Z"), instances: { entrances: [], encounters: killed(389, 2732, 11517) } };
  try {
    const page = renderToStaticMarkup(await InstancePage({ params: Promise.resolve({ instance: "389-ragefire-chasm" }) }));
    expect(page).toMatch(/role="tab"[^>]*>Bosses<span[^>]*> \(4\)<\/span>/);
    const list = renderToStaticMarkup(await InstancesPage({}));
    const row = list.split("<tr").find((r) => r.includes('href="/database/instances/389-ragefire-chasm"')) ?? "";
    expect(row).toMatch(/>1 of 4</);
    expect(list).toContain("Bosses reads 7 of 8 when 3 installs confirm 7 of the 8 bosses the instance&#x27;s page lists");
  } finally {
    state.seen = { unreachable: true };
  }
});
