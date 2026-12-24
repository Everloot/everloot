import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { edgeDegraded } from "@/lib/cf-edge-cache";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn(), lootDown: false }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus },
}));
// The loot tables are a read of their own: one test fails it while the world facts read fine.
vi.mock("@/lib/rollup-compute", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/rollup-compute")>();
  return {
    ...real,
    loadLootTables: async () => (store.lootDown ? { tables: { sources: new Map(), leftOut: 0 }, unreachable: true, dataAsOf: null } : real.loadLootTables()),
  };
});
vi.mock("@/lib/zone-lore", () => ({
  zoneLore: (_mapId: number, name: string) => name === "Westfall"
    ? { name, text: "Westfall is a farming zone.", href: "/lore/1-westfall", sourceUrl: "https://example.test/Westfall", licence: "CC BY-SA 4.0" }
    : null,
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));

// The asset manifest: no map art unless a test hands it in.
const art = vi.hoisted(() => ({ assets: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => art.assets,
}));

// The names the item lists read (lib/item-view): real unless a test hands some in.
const listNames = vi.hoisted(() => ({ names: null as unknown }));
vi.mock("@/lib/item-view", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/item-view")>();
  return { ...real, loadListNames: async () => listNames.names ?? real.loadListNames() };
});

import ZonesPage, { generateMetadata as zonesMetadata } from "./page";
import ZonePage, { generateMetadata } from "./[zone]/page";
import { EntityRelations } from "@/components/EntityRelations";
import { CLIENT_LABEL, type Edge } from "@kb/edges";

const sighting = (installId: string, npcId: number, name: string, mapId: number, x: number, y: number) => ({
  kind: "npc_sighting", installId, eventId: `e:${installId}:${npcId}`, capturedAt: "2026-10-10T00:00:00.000Z",
  npcId, name, mapId, x, y, positionKind: "npc",
});
const three = (npcId: number, name: string, mapId: number, x: number, y: number) => ["a", "b", "c"].map((i) => sighting(`install-${i}`, npcId, name, mapId, x, y));
const corpus = (records: unknown[]) => ({ uploads: 3, records, dataAsOf: "2026-10-10T00:00:00.000Z" });
const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const props = (zone: string, search: Record<string, string> = {}) => ({ params: Promise.resolve({ zone }), searchParams: Promise.resolve(search) });

beforeEach(() => { listNames.names = null; store.loadCorpus.mockReset(); store.lootDown = false; art.assets = null; });
// The fixture wiki has a published zone page for Westfall; the committed one keeps it a draft, which gets no link.
beforeAll(() => { vi.stubEnv("WIKI_DIR", fileURLToPath(new URL("../../../test/wiki", import.meta.url))); });
afterAll(() => { vi.unstubAllEnvs(); });

test("the index groups released zones by continent and links each one; held-back zones are left out", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const page = await html(ZonesPage({}));
  expect(page).toContain("Eastern Kingdoms");
  expect(page).toContain("Kalimdor");
  expect(page).toContain('href="/database/zones/1436-westfall"');
  expect(page).toContain('href="/database/zones/1411-durotar"');
  for (const held of ["Mount Hyjal", "Riverglades", "Shen&#x27;dralas"]) expect(page).not.toContain(held);
  expect((await zonesMetadata({})).alternates?.canonical).toBe("/database/zones");
});

test("the index is a database list: data width, zones A to Z, a dash for a count nobody reported, no all-zero column", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const page = await html(ZonesPage({}));
  expect(page).toContain('data-container="data"');
  expect(page.indexOf(">Duskwood<")).toBeLessThan(page.indexOf(">Elwynn Forest<"));
  expect(page.indexOf(">Elwynn Forest<")).toBeLessThan(page.indexOf(">Westfall<"));
  // Westfall's one NPC is a 1; the other zones' NPC cells are dashes, never 0. Nobody reported a vendor or a quest anywhere.
  expect(page).not.toMatch(/tabular-nums[^"]*">0</);
  for (const header of [">Vendors<", ">Quests<"]) expect(page).not.toContain(header);
  expect(page).toContain(">NPCs<");
});

test("a zone page shows its confirmed NPCs, its lore, and the map link; the name is not enough for an indexed page", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).toContain("Westfall");
  expect(page).toContain('href="/database/npcs/100"');
  expect(page).toContain("Guard Orin");
  expect(page).toContain("Westfall is a farming zone.");
  expect(page).toContain('href="/lore/1-westfall"');
  // The archived text is from the retail-era wiki and can describe later expansions; the page says so.
  expect(page).toContain("may describe later expansions");
  expect(page).toContain('href="/map?zone=1436"');
  expect(page).toContain('data-badge="files"');
  expect((await generateMetadata(props("1436-westfall"))).robots).toMatchObject({ index: true });
});

test("QA round 11: zone positions always show one decimal, so 40, 50 reads 40.0, 50.0 beside 55.7, 62.9", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).toContain(">40.0, 50.0<");
  expect(page).not.toContain(">40, 50<");
});

test("a zone with two installs and no entrance is noindex and says what is missing", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1450, 40, 50).slice(0, 2)));
  const page = await html(ZonePage(props("1450-moonglade")));
  expect(page).toContain("Players have not confirmed anything in Moonglade yet.");
  expect(page).not.toContain("Guard Orin");
  expect((await generateMetadata(props("1450-moonglade"))).robots).toMatchObject({ index: false });
});

test("another slug redirects to the canonical address; a bad or held-back zone is a 404", async () => {
  store.loadCorpus.mockResolvedValue(corpus([]));
  await expect(html(ZonePage(props("1436")))).rejects.toThrow("REDIRECT /database/zones/1436-westfall");
  await expect(html(ZonePage(props("1436-old-name")))).rejects.toThrow("REDIRECT /database/zones/1436-westfall");
  await expect(html(ZonePage(props("2482-mount-hyjal")))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(ZonePage(props("westfall")))).rejects.toThrow("NEXT_NOT_FOUND");
  expect((await generateMetadata(props("2482-mount-hyjal"))).robots).toMatchObject({ index: false });
});

test("storage down reads unavailable, never an empty list, and stays out of the index", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).not.toContain("No NPC has a confirmed position");
  expect(edgeDegraded(page)).toBe(true);
  expect((await generateMetadata(props("1436-westfall"))).robots).toMatchObject({ index: false });
});

test("a relation to a released zone links the zone page; a held-back zone gets no link", () => {
  const seen = (toId: number): Edge => ({ fromKind: "npc", fromId: 100, rel: "located_in", toKind: "zone", toId, evidence: "observed", build: null, installs: 3, firstSeen: null, lastSeen: null });
  const out = renderToStaticMarkup(<EntityRelations kind="npc" id={100} observed={[seen(1436), seen(2482)]} client={[]} />);
  expect(out).toContain('href="/database/zones/1436-westfall"');
  expect(out).toContain(">Westfall<");
  expect(out).not.toContain("/map?zone=");
  expect(out).not.toContain("Hyjal");
  expect(out).toContain("zone 2482");
});

test("a zone with nothing confirmed says so once, above the lists, and a zone with a confirmed NPC does not", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50).slice(0, 2)));
  const empty = await html(ZonePage(props("1450-moonglade")));
  expect(empty).toContain("Players have not confirmed anything in Moonglade yet.");
  expect(empty).toContain("A fact appears when 3 installs agree on it");
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  expect(await html(ZonePage(props("1436-westfall")))).not.toContain("Players have not confirmed anything");
});

test("an empty zone page makes one addon call; its empty lists are single muted lines with none", async () => {
  store.loadCorpus.mockResolvedValue(corpus([]));
  const page = await html(ZonePage(props("1429-elwynn-forest")));
  expect(page.match(/href="\/addon"/g)).toHaveLength(1);
  // The game files' places fill one tab, so the tabs stay; every list players fill is empty, and says so in one muted line.
  expect(page).toContain('role="tab"');
  expect(page).toContain(">Places");
  expect(page.match(/data-empty-state/g)).toHaveLength(1);
  expect(page).toContain("No entrance recorded yet: the game files place none here and players have not confirmed one.");
});

test("the zone index says a dash is unrecorded, not none, and says so plainly when no zone has anything", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const some = await html(ZonesPage({}));
  expect(some).toContain("A dash means nobody has confirmed anything of that kind in the zone yet. It does not mean there is none.");
  store.loadCorpus.mockResolvedValue(corpus([]));
  const none = await html(ZonesPage({}));
  expect(none).toContain("Players have not confirmed anything in any zone yet");
  expect(none).not.toContain("A dash means");
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const down = await html(ZonesPage({}));
  expect(down).not.toContain("Players have not confirmed anything in any zone yet");
  expect(edgeDegraded(down)).toBe(true);
  expect(edgeDegraded(none)).toBe(false);
});

// Items players looted from sources with a confirmed pin in the zone.
const loot = (installId: string, source: { npc?: number; obj?: number }, items: number[], place: Record<string, unknown> = {}) => ({
  kind: "loot", sourceEvidence: "loot-api", installId, eventId: `loot:${installId}:${source.npc ?? ""}:${source.obj ?? ""}:${items.join(",")}`,
  capturedAt: "2026-10-10T00:00:00.000Z", ...(source.npc ? { sourceNpcId: source.npc } : {}), ...(source.obj ? { sourceObjectId: source.obj } : {}),
  items: items.map((itemId) => ({ itemId, count: 1 })), ...place,
});
const installs = ["install-a", "install-b", "install-c"];
const minimap = (objectId: number, name: string, mapId: number) => installs.map((installId) => ({
  kind: "object_sighting", installId, eventId: `obj:${installId}:${objectId}`, capturedAt: "2026-10-10T00:00:00.000Z", objectId, name, mapId, x: 30.1, y: 50.2,
}));

test("a zone with items lists what 3 installs looted from its confirmed NPCs and objects, with sources, frequency and the method", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    loot("install-a", { npc: 100 }, [750, 2589]), loot("install-b", { npc: 100 }, [750]), loot("install-c", { npc: 100 }, [750]),
    ...minimap(77, "Battered Chest", 1436),
    ...installs.map((i) => loot(i, { obj: 77 }, [4496])),
  ]));
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).toContain(">Items<");
  expect(page).toContain('href="/database/items/750"');
  expect(page).toContain('href="/database/items/2589"');
  expect(page).toContain('href="/database/items/4496"');
  expect(page).toContain('href="/database/npcs/100"');
  expect(page).toContain('href="/database/objects/77"');
  // Item 750 is in all 3 of the NPC's windows, 2589 in 1 of 3; the method is shown under the table.
  expect(page).toContain("100.0%");
  expect(page).toContain("33.3%");
  expect(page).toContain("Observed frequency is the loot windows holding the item");
  expect(page).not.toContain("No item has an agreed drop");
});

test("the Items table names, colours and marks each item as its own page and the drop tables do", async () => {
  store.loadCorpus.mockResolvedValue(corpus([...three(100, "Guard Orin", 1436, 40, 50), ...installs.map((i) => loot(i, { npc: 100 }, [990002]))]));
  // SYNTHETIC id 990002: named only by the names file's game file name, quality 2 (uncommon).
  listNames.names = {
    agreed: new Map(), named: { has: () => true }, degraded: false, unreachable: false,
    matched: { version: "1", wiki: { name: "w", url: "u" }, names: new Map([[990002, { name: "Files Cloak", color: "#1eff00", quality: 2, wikiPage: null, source: "files" }]]) },
    showsTip: () => true,
  };
  const page = await html(ZonePage(props("1436-westfall")));
  // This file's next/link mock drops the class, so the quality colour is lib/item-look's own test; the name and mark are here.
  expect(page).toMatch(/<a href="\/database\/items\/990002">Files Cloak<\/a><span data-badge="files"/);
  expect(page).not.toContain(">Item 990002<");
});

test("a source fewer than 3 installs looted adds no item, and an unpinned source adds none either", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...installs.slice(0, 2).map((i) => loot(i, { npc: 100 }, [750])),
    // NPC 200 has 3 installs of loot but no confirmed pin anywhere.
    ...installs.map((i) => loot(i, { npc: 200 }, [2589])),
  ]));
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).not.toContain('href="/database/items/750"');
  expect(page).not.toContain('href="/database/items/2589"');
  // No item: no "Items (0)" tab beside the NPC that has a row.
  expect(page).not.toContain('data-tab-panel="items"');
});

test("herbs gathered at a spot 3 installs placed are items found here too, and link the herbalism page", async () => {
  const at = { mapId: 1411, x: 50, y: 50 };
  store.loadCorpus.mockResolvedValue(corpus(installs.map((i) => loot(i, { obj: 1618 }, [2447], { ...at, gatherKind: "herb", sourceObjectName: "Peacebloom" }))));
  const page = await html(ZonePage(props("1411-durotar")));
  expect(page).toContain('href="/database/items/2447"');
  expect(page).toContain('href="/database/objects/1618"');
  expect(page).toContain('href="/tools/professions/herbalism#gather"');
  expect(page).not.toContain('href="/tools/professions/mining#gather"');
  // A herb spot 3 installs placed is something players confirmed, so the zone does not say nobody did.
  expect(page).not.toContain("Players have not confirmed anything");
  expect(page).not.toContain("No player has reported it yet.");
  expect(page).toContain("1 looted item");
});

test("an empty zone says what a fact needs and links coverage, but no farming, gathering or wiki page it has nothing for", async () => {
  store.loadCorpus.mockResolvedValue(corpus([]));
  const page = await html(ZonePage(props("1411-durotar")));
  expect(page).toContain("A fact appears when 3 installs agree on it");
  expect(page).toContain('href="/database/coverage/1411-durotar"');
  expect(page).not.toContain("Farming and gathering");
  expect(page).not.toContain("/tools/farming-routes");
  expect(page).not.toContain("/tools/professions/");
  expect(page).not.toContain('href="/wiki/');
});

test("the header links the coverage page and the published wiki page, and farming where a mob's loot is public", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...installs.map((i) => loot(i, { npc: 100 }, [750])),
  ]));
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).toContain('href="/database/coverage/1436-westfall"');
  expect(page).toContain('href="/wiki/test-zone"');
  expect(page).toContain("Farming and gathering");
  expect(page).toContain('href="/tools/farming-routes"');
});

test("a mob with no pin links farming from the zone where 3 installs looted its kills; kills with no place link none", async () => {
  const kills = (place: Record<string, unknown>) => installs.map((i) => loot(i, { npc: 300 }, [750], { lootType: "kill", ...place }));
  store.loadCorpus.mockResolvedValue(corpus(kills({ mapId: 1436, x: 40, y: 50 })));
  expect(await html(ZonePage(props("1436-westfall")))).toContain('href="/tools/farming-routes"');
  expect(await html(ZonePage(props("1411-durotar")))).not.toContain('href="/tools/farming-routes"');
  // An older addon's kill windows carry no place: the same loot, no zone and no error.
  // (Another date: the aggregates are kept per corpus count and date.)
  store.loadCorpus.mockResolvedValue({ ...corpus(kills({})), dataAsOf: "2026-10-11T00:00:00.000Z" });
  expect(await html(ZonePage(props("1436-westfall")))).not.toContain('href="/tools/farming-routes"');
});

test("storage down shows no Items tab, no empty items copy and no farming links, but still the coverage link", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).not.toContain(">Items<");
  expect(page).not.toContain("No item has an agreed drop");
  expect(page).not.toContain("Farming and gathering");
  expect(page).toContain('href="/database/coverage/1436-westfall"');
});

test("an item two sources drop is one row and one in the count, with each source's own numbers under it", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...installs.map((i) => loot(i, { npc: 100 }, [750, 2589])),
    ...minimap(77, "Battered Chest", 1436),
    ...installs.map((i) => loot(i, { obj: 77 }, [750])),
  ]));
  const page = await html(ZonePage(props("1436-westfall")));
  // Two items, not three rows: 750 once, with both sources.
  expect(page.match(/href="\/database\/items\/750"/g)).toHaveLength(1);
  expect(page).toMatch(/<span[^>]*>2<\/span> items/);
  expect(page).toContain("2 sources");
  const detail = page.slice(page.indexOf("data-item-sources"));
  expect(detail).toContain('href="/database/npcs/100"');
  expect(detail).toContain('href="/database/objects/77"');
  expect(detail).toContain("100.0% (43.9%–100.0%) · small sample · 3 of 3 loots · 3 installs");
  // The single-source item keeps its own columns, and on a phone its source and numbers sit under its name.
  expect(page).toContain('href="/database/items/2589"');
  const under = page.slice(page.indexOf('href="/database/items/2589"')).match(/<div class="dt-meta">(.*?)<\/div>/)![1];
  expect(under).toContain('href="/database/npcs/100"');
  expect(under).toContain("100.0% (43.9%–100.0%) · small sample · 3 of 3 loots · 3 installs");
  // The item with two sources opens them there too.
  expect(page.slice(page.indexOf('href="/database/items/750"'))).toMatch(/<div class="dt-meta"><details data-item-sources/);
});

test("the Items tab pages 50 to a page like the database lists; a bad or past-the-end page is a 404", async () => {
  const ids = Array.from({ length: 60 }, (_, n) => 1000 + n);
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...installs.map((i) => loot(i, { npc: 100 }, ids)),
  ]));
  const first = await html(ZonePage(props("1436-westfall")));
  expect(first).toContain('href="/database/items/1049"');
  expect(first).not.toContain('href="/database/items/1050"');
  expect(first).toContain("1–50");
  expect(first).toContain('href="/database/zones/1436-westfall?page=2#items"');
  const second = await html(ZonePage(props("1436-westfall", { page: "2" })));
  expect(second).toContain('href="/database/items/1050"');
  expect(second).toContain('href="/database/items/1059"');
  expect(second).not.toContain('href="/database/items/1049"');
  await expect(html(ZonePage(props("1436-westfall", { page: "3" })))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(ZonePage(props("1436-westfall", { page: "0" })))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(ZonePage(props("1436-westfall", { page: "x" })))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("when only the loot tables cannot be read the Items tab says so, the page is marked degraded, and the rest stays", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...installs.map((i) => loot(i, { npc: 100 }, [750])),
  ]));
  store.lootDown = true;
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).toContain("Items could not be read right now.");
  expect(page).not.toContain("No item has an agreed drop");
  expect(page).not.toContain('href="/database/items/750"');
  expect(edgeDegraded(page)).toBe(true);
  // The pins, the Coverage link and the other tabs are untouched.
  expect(page).toContain('href="/database/npcs/100"');
  expect(page).toContain('href="/database/coverage/1436-westfall"');
  store.lootDown = false;
  expect(edgeDegraded(await html(ZonePage(props("1436-westfall"))))).toBe(false);
});

test("a zone page shows the terrain types the game files give it and the gear whose effect works there", async () => {
  store.loadCorpus.mockResolvedValue(corpus([]));
  const page = await html(ZonePage(props("1436-westfall")));
  // After what players confirmed, closed until asked for, its summary counting the gear.
  expect(page.indexOf('aria-labelledby="known"')).toBeLessThan(page.indexOf("data-zone-terrain"));
  const section = page.slice(page.indexOf("data-zone-terrain"));
  expect(section).toMatch(/<details[^>]*id="terrain"/);
  expect(section).not.toMatch(/<details[^>]*open/);
  expect(section).toMatch(/Terrain: \d+ items? whose effect works? here/);
  expect(section).toContain('href="/database/terrain#forest-and-grassland"');
  expect(section).toContain('href="/database/terrain#wasteland"');
  expect(section).not.toContain("#desert");
  // The Staff of Westfall's run speed works in the zone list its spell names (Elwynn, Westfall, Redridge, the Deadmines).
  expect(section).toContain('href="/database/items/2042"');
  expect(section).toContain('href="/database/spells/1292011"');
  expect(section).toContain("+2% run speed");
  expect(section).toContain('href="/database/zones/1429-elwynn-forest"');
});

test("a zone page shows its map art as the header icon and its map in the map slot; with no art, no icon and the outline in the side column", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const rect = { left: 0, top: 0, right: 1, bottom: 1 };
  art.assets = { maps: [{ uiMapId: 1436, kind: "zone", name: "Westfall", continentId: 0, heldBack: false, url: "https://a.test/maps/1436.webp", smallUrl: "https://a.test/maps/1436-small.webp", rect }] };
  const page = await html(ZonePage(props("1436-westfall")));
  const header = page.split("data-entity-header")[1]?.split("</header>")[0] ?? "";
  expect(header).toContain('src="https://a.test/maps/1436-small.webp"');
  // With art, the map with its pins is the map slot, and the side column has no second copy of it.
  const map = page.split('data-slot="map"')[1] ?? "";
  expect(map).toContain('src="https://a.test/maps/1436.webp"');
  expect(map).toContain("left:40%;top:50%");
  expect(page).not.toContain("data-zone-preview");
  // Sentinel Hill's flight master is on the map too, hollow (the game files place it), and named in the legend.
  expect(map).toMatch(/data-mark="flight" data-agreed="false"/);
  expect(map).toContain("Sentinel Hill, Westfall · ");
  expect(map).toContain(">Flight master<");
  art.assets = null;
  const plain = await html(ZonePage(props("1436-westfall")));
  expect(plain.split("data-entity-header")[1]?.split("</header>")[0]).not.toContain("data-game-icon");
  expect(plain.split('class="entity-box')[1]).toContain("data-zone-preview");
});

test("the zone page title names only the lists the page has", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  expect((await generateMetadata(props("1436-westfall"))).title).toBe("Westfall – WoW Forever Zone: NPCs and Map");
  store.loadCorpus.mockResolvedValue(corpus([...three(100, "Guard Orin", 1436, 40, 50), ...sidedQuest(7, 100, 12, "alliance")]));
  expect((await generateMetadata(props("1436-westfall"))).title).toBe("Westfall – WoW Forever Zone: Quests, NPCs and Map");
  store.loadCorpus.mockResolvedValue(corpus([]));
  expect((await generateMetadata(props("1436-westfall"))).title).toBe("Westfall – WoW Forever Zone: Map");
});

// A zone page reads like a zone guide: whose land it is, the creature levels players agree on, and quick facts.
const traits = (npcId: number, name: string, mapId: number, x: number, y: number, extra: Record<string, unknown>) =>
  three(npcId, name, mapId, x, y).map((r) => ({ ...r, ...extra }));
const sidedQuest = (questId: number, giverNpcId: number, level: number, faction: "alliance" | "horde") => installs.map((installId) => ({
  kind: "quest", installId, eventId: `q:${installId}:${questId}`, capturedAt: "2026-10-10T00:00:00.000Z", questId, title: `Quest ${questId}`, level, giverNpcId, rewardItemIds: [], faction,
}));

test("the header says whose territory the game files make the zone, and the creature levels players agree on, labelled", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...traits(100, "Guard Orin", 1436, 40, 50, { level: 55, reaction: "friendly" }),
    ...traits(101, "Defias Thug", 1436, 41, 51, { level: 11, reaction: "hostile" }),
    ...traits(102, "Young Fleshripper", 1436, 42, 52, { level: 14, reaction: "neutral" }),
  ]));
  const header = (await html(ZonePage(props("1436-westfall")))).split("data-entity-header")[1]?.split("</header>")[0] ?? "";
  expect(header).toMatch(/text-faction-alliance[^>]*>Alliance territory</);
  // The guard's 55 is a townsperson's level, not the zone's.
  // The range says how many creatures it rests on (QA round 14) and, on hover, where it comes from.
  expect(header).toMatch(/Levels 11–14(?:<[^>]*>)*\s*\(from 2 creatures seen\)/);
  expect(header).toMatch(/data-zone-levels[^>]*title="The lowest and highest level of the creatures players saw here/);
  expect(header).not.toContain("Creatures 11");
  store.loadCorpus.mockResolvedValue(corpus([]));
  const contested = (await html(ZonePage(props("1434-stranglethorn-vale")))).split("data-entity-header")[1]?.split("</header>")[0] ?? "";
  expect(contested).toContain(">Contested territory<");
  expect(contested).toContain("Levels unknown yet");
  // Storage down: no range and no "unknown yet" either.
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const down = (await html(ZonePage(props("1436-westfall")))).split("data-entity-header")[1]?.split("</header>")[0] ?? "";
  expect(down).not.toContain("Levels");
});

test("the zone list shows each zone's level range from the creatures players saw, a dash without one, and sorts by it", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...traits(100, "Guard Orin", 1436, 40, 50, { level: 55, reaction: "friendly" }),
    ...traits(101, "Defias Thug", 1436, 41, 51, { level: 11, reaction: "hostile" }),
    ...traits(102, "Young Fleshripper", 1436, 42, 52, { level: 14, reaction: "neutral" }),
    ...traits(200, "Scorpid Worker", 1411, 42, 68, { level: 3, reaction: "hostile" }),
  ]));
  const page = await html(ZonesPage({}));
  expect(page).toContain(">Levels<");
  expect(page).toMatch(/data-zone-levels="true" title="Levels 11–14, from 2 creatures players saw here">11–14</);
  expect(page).toMatch(/data-zone-levels="true" title="Levels 3, from 1 creature players saw here">3</);
  // A zone nobody saw a creature in gets a dash, never "Levels unknown yet" in a cell; the note says where the range comes from.
  expect(page).not.toContain("Levels unknown yet");
  expect(page).toContain("Levels are the lowest and highest level of the creatures players saw in the zone; the game files give no range.");
  // The phone line names the range beside the continent.
  expect(page).toContain("Eastern Kingdoms · Levels 11–14");
  // Sorted by level: Durotar (3) before Westfall (11–14), and a zone with no range after both.
  const sorted = await html(ZonesPage({ searchParams: Promise.resolve({ sort: "levels" }) }));
  expect(sorted.indexOf(">Durotar<")).toBeLessThan(sorted.indexOf(">Westfall<"));
  expect(sorted.indexOf(">Westfall<")).toBeLessThan(sorted.indexOf(">Elwynn Forest<"));
  expect(sorted).toContain('href="/database/zones?sort=-levels"');
  // No creature seen anywhere: no column and no note.
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const none = await html(ZonesPage({}));
  expect(none).not.toContain(">Levels<");
  expect(none).not.toContain("data-levels-note");
});

test("the quick facts link the zone's dungeons and flight masters from the game files, and count what players agreed on", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...sidedQuest(7, 100, 12, "alliance"),
  ]));
  const page = await html(ZonePage(props("1436-westfall")));
  const facts = page.split('data-slot="top"')[1]?.split("</section>")[0] ?? "";
  expect(facts).toMatch(/Dungeons and raids<\/dt><dd[^>]*>(?:<[^>]*>)*Deadmines/);
  expect(facts).toContain('href="/database/instances/36-deadmines"');
  expect(facts).toMatch(/Flight masters<\/dt><dd[^>]*>(?:<[^>]*>)*Sentinel Hill, Westfall/);
  // Each flight master opens its own spot on the world map.
  expect(facts).toMatch(/href="\/map\?[^"]*zone=1436[^"]*"[^>]*>Sentinel Hill, Westfall</);
  expect(facts).toMatch(/NPCs<\/dt><dd[^>]*>(?:<[^>]*>)*1</);
  expect(facts).toMatch(/Quests<\/dt><dd[^>]*>(?:<[^>]*>)*1</);
  // Nothing agreed of a kind: no row for it, not a zero.
  expect(facts).not.toContain(">Vendors<");
  expect(facts).not.toContain(">Objects<");
  // Stranglethorn's two Booty Bay masters, one per side, say which side each serves.
  store.loadCorpus.mockResolvedValue(corpus([]));
  const stv = (await html(ZonePage(props("1434-stranglethorn-vale")))).split('data-slot="top"')[1]?.split("</section>")[0] ?? "";
  expect(stv).toMatch(/Booty Bay, Stranglethorn(?:<[^>]*>)*\s*\((?:<[^>]*>)*Alliance/);
  expect(stv).toMatch(/Booty Bay, Stranglethorn(?:<[^>]*>)*\s*\((?:<[^>]*>)*Horde/);
  expect(stv).not.toContain(">NPCs<");
});

test("the Flights tab lists the direct flights from the zone's flight masters, each with a time, a cost and a map link", async () => {
  store.loadCorpus.mockResolvedValue(corpus([]));
  const page = await html(ZonePage(props("1436-westfall")));
  expect(page).toContain("Flights from here");
  // The caption names the table twice (its aria-label, then the caption itself); the table body follows the second.
  const table = page.split("Flights from Westfall").at(-1)?.split("</table>")[0] ?? "";
  // Westfall has one flight master, so the rows say where to, not where from.
  expect(table).not.toContain(">From<");
  expect(table).toContain(">To<");
  expect(table).toMatch(/href="\/map\/eastern-kingdoms\?pin=f2"[^>]*>Stormwind, Elwynn</);
  expect(table).toMatch(/about \d+ min(?: \d+ s)?/);
  // The cost is coins, the time the addon's reading, and the data labelled as the game files'.
  expect(table).toContain('<use href="#coin-s"');
  expect(page).toContain("data-flights-note");
  expect(page).toContain("30 yards a second");
  expect(page).toContain(CLIENT_LABEL);
  // Two masters in a zone: the rows say which one each flight leaves from.
  const stv = (await html(ZonePage(props("1434-stranglethorn-vale")))).split("Flights from Stranglethorn Vale").at(-1)?.split("</table>")[0] ?? "";
  expect(stv).toContain(">From<");
  expect(stv).toMatch(/<td[^>]*>Booty Bay, Stranglethorn(?:<[^>]*>)*\s*\((?:<[^>]*>)*Alliance/);
});

test("the tabs open on Quests, each with its level and side in colour, then NPCs with their rank badge and level", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...traits(100, "Guard Orin", 1436, 40, 50, { level: 55, reaction: "friendly" }),
    ...traits(103, "Old Murk-Eye", 1436, 30, 30, { level: 20, reaction: "hostile", rank: "elite" }),
    ...sidedQuest(7, 100, 12, "alliance"),
  ]));
  const page = await html(ZonePage(props("1436-westfall")));
  const tabs = [...page.matchAll(/role="tab"[^>]*>(?:<[^>]*>)*([A-Za-z ]+)/g)].map((m) => m[1].trim());
  expect(tabs.slice(0, 2)).toEqual(["Quests", "NPCs"]);
  const quests = page.split('data-tab-panel="quests"')[1]?.split("data-tab-panel")[0] ?? "";
  expect(quests).toMatch(/text-faction-alliance[^>]*>Alliance</);
  expect(quests).toMatch(/>12</);
  // The giver stands in the zone, so its agreed name is the link's text, not its id.
  expect(quests).toMatch(/href="\/database\/npcs\/100"[^>]*>Guard Orin</);
  const npcs = page.split('data-tab-panel="npcs"')[1]?.split("data-tab-panel")[0] ?? "";
  expect(npcs).toMatch(/Old Murk-Eye(?:<[^>]*>)*\s*(?:<[^>]*>)*Elite/);
  expect(npcs).toMatch(/>20</);
  // A normal NPC gets no badge.
  expect(npcs.match(/data-badge="neutral"/g)).toHaveLength(1);
});

test("farming and gathering links sit in the quick facts", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Guard Orin", 1436, 40, 50),
    ...installs.map((i) => loot(i, { npc: 100 }, [750])),
  ]));
  const facts = (await html(ZonePage(props("1436-westfall")))).split('data-slot="top"')[1]?.split("</section>")[0] ?? "";
  expect(facts).toContain("Farming and gathering");
  expect(facts).toContain('href="/tools/farming-routes"');
});

test("the zone index counts one entrance in the singular, and explains a dash only where the count columns show", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const page = await html(ZonesPage({}));
  expect(page).not.toContain("1 dungeons and raids");
  expect(page).toMatch(/[^0-9]1 dungeon or raid</);
  expect(page).toMatch(/[^0-9][2-9] dungeons and raids</);
  // Below 640 px the table shows only the zone and its meta line, so there is no dash to explain there.
  expect(page).toMatch(/<span class="hidden sm:inline">A dash means nobody has confirmed anything of that kind in the zone yet\. It does not mean there is none\. <\/span>/);
});

// QA round 14: the zone page lists the quests its quest log header names, says how many NPCs its level range rests on,
// names a map dot on hover and focus, and opens a short terrain list.
const filedQuest = (questId: number, title: string, category: string, giverNpcId: number) => installs.map((installId) => ({
  kind: "quest", installId, eventId: `q:${installId}:${questId}`, capturedAt: "2026-10-10T00:00:00.000Z", questId, title, level: 3, giverNpcId, rewardItemIds: [], category,
}));

test("QA round 14: quests 3 installs file under the zone or one of its subzones are listed and linked, wherever their giver stands", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...three(100, "Gornek", 1411, 42, 68),
    ...filedQuest(788, "Cutting Teeth", "Valley of Trials", 999),
    ...filedQuest(791, "Carry Your Weight", "Durotar", 998),
    ...filedQuest(792, "Elsewhere", "The Barrens", 997),
    ...filedQuest(793, "Two Only", "Durotar", 996).slice(0, 2),
  ]));
  const page = await html(ZonePage(props("1411-durotar")));
  const quests = page.split('data-tab-panel="quests"')[1]?.split("data-tab-panel")[0] ?? "";
  expect(quests).toMatch(/href="\/database\/quests\/788"[^>]*>Cutting Teeth</);
  expect(quests).toMatch(/href="\/database\/quests\/791"[^>]*>Carry Your Weight</);
  expect(quests).not.toContain("/database/quests/792");
  expect(quests).not.toContain("/database/quests/793");
  expect((await generateMetadata(props("1411-durotar"))).title).toBe("Durotar – WoW Forever Zone: Quests, NPCs and Map");
});

test("QA round 14: each map dot names its NPC on hover and keyboard focus", async () => {
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Guard Orin", 1436, 40, 50)));
  const rect = { left: 0, top: 0, right: 1, bottom: 1 };
  art.assets = { maps: [{ uiMapId: 1436, kind: "zone", name: "Westfall", continentId: 0, heldBack: false, url: "https://a.test/maps/1436.webp", smallUrl: "https://a.test/maps/1436-small.webp", rect }] };
  const map = (await html(ZonePage(props("1436-westfall")))).split('data-slot="map"')[1] ?? "";
  // A focusable dot with its name as its label, and the name drawn beside it while hovered or focused.
  expect(map).toMatch(/<span[^>]*tabindex="0"[^>]*aria-label="Guard Orin · 40, 50"/);
  expect(map).toMatch(/data-mark-label[^>]*group-hover:block[^>]*group-focus-visible:block[^>]*>Guard Orin</);
  art.assets = null;
});

test("QA round 14: a terrain list of 3 rows or fewer starts open; a longer one stays closed", async () => {
  store.loadCorpus.mockResolvedValue(corpus([]));
  // Durotar's gear list is 3 rows, Westfall's is longer.
  const short = (await html(ZonePage(props("1411-durotar")))).split("data-zone-terrain")[1] ?? "";
  expect(short).toMatch(/Terrain: 3 items whose effect works here/);
  expect(short).toMatch(/<details[^>]*id="terrain"[^>]*open=""/);
  const long = (await html(ZonePage(props("1436-westfall")))).split("data-zone-terrain")[1] ?? "";
  expect(long).not.toMatch(/<details[^>]*open/);
});

// QA round 15: Durotar's quests had no agreed giver or turn-in, so both columns read "unrecorded" on every row and, at
// 390, squeezed the quest names to a word a line. Each install names a different giver here, so none is agreed.
const ungivenQuest = (questId: number, title: string) => installs.map((installId, i) => ({
  kind: "quest", installId, eventId: `q:${installId}:${questId}`, capturedAt: "2026-10-10T00:00:00.000Z", questId, title, level: 3, giverNpcId: 900 + i, rewardItemIds: [], category: "Durotar",
}));

test("QA round 15: a Giver or Turn-in column with nothing recorded on any row is left out, said once under the table, and names fold on a phone", async () => {
  store.loadCorpus.mockResolvedValue(corpus([...ungivenQuest(788, "Cutting Teeth"), ...ungivenQuest(789, "Sting of the Scorpid")]));
  const quests = (await html(ZonePage(props("1411-durotar")))).split('data-tab-panel="quests"')[1]?.split("data-tab-panel")[0] ?? "";
  expect(quests).toMatch(/>Cutting Teeth</);
  expect(quests).not.toContain("unrecorded<");
  expect(quests).not.toMatch(/<th[^>]*>(?:<[^>]*>)*(?:Giver|Turn-in)</);
  expect(quests).toContain("No quest here has an agreed giver or turn-in NPC yet.");
  // QA round 16: with both NPC columns gone, the caption no longer claims the quests are at confirmed NPCs.
  expect(quests).toContain("<caption class=\"sr-only\">Quests players reported in Durotar</caption>");
  expect(quests).not.toContain("at confirmed NPCs");
  // Below 640 px the quest name keeps the row, with its level and side on a line under it.
  expect(quests).toMatch(/class="dt-meta">Level 3/);
});

test("QA round 15: a column some rows fill stays, and its empty cells still say unrecorded", async () => {
  store.loadCorpus.mockResolvedValue(corpus([...three(100, "Gornek", 1411, 42, 68), ...filedQuest(788, "Cutting Teeth", "Durotar", 100), ...ungivenQuest(789, "Sting of the Scorpid")]));
  const quests = (await html(ZonePage(props("1411-durotar")))).split('data-tab-panel="quests"')[1]?.split("data-tab-panel")[0] ?? "";
  expect(quests).toMatch(/<th[^>]*>(?:<[^>]*>)*Giver</);
  expect(quests).toContain(">Gornek</a>");
  expect(quests).toContain("unrecorded");
  expect(quests).not.toContain("No quest here has an agreed giver");
  expect(quests).toContain("Quests given or turned in at confirmed NPCs in Durotar");
});

test("a zone page lists where the mobs are from the stored cells, each band's fullest squares linking to the map, and nothing without the file", async () => {
  const { loadStoredMapCells } = await import("@/lib/map-cells-store");
  const cell = (i: number, j: number, count: number, top: { id: number; name: string | null; count: number }[]) => ({ mapId: 1411, i, j, count, installs: 2, top });
  const cells = {
    step: 2,
    mobs: {
      all: [cell(20, 30, 14, [{ id: 7, name: "Scorpid Worker", count: 9 }])],
      "1-5": [cell(20, 30, 11, [{ id: 7, name: "Scorpid Worker", count: 9 }, { id: 8, name: null, count: 2 }]), cell(21, 30, 4, []), { ...cell(5, 5, 50, []), mapId: 1429 }],
      "6-10": [cell(40, 10, 3, [{ id: 9, name: "Durotar Tiger", count: 3 }])],
    },
    gathers: { herb: [], ore: [], fishing: [] },
  };
  store.loadCorpus.mockResolvedValue(corpus(three(100, "Gornek", 1411, 42, 68)));
  const spy = vi.spyOn(await import("@/lib/map-cells-store"), "loadStoredMapCells").mockResolvedValue({ dataAsOf: "2026-12-08T00:00:00Z", cells });
  try {
    const page = await html(ZonePage(props("1411-durotar")));
    const section = page.slice(page.indexOf("data-zone-mob-cells"), page.indexOf("</section>", page.indexOf("data-zone-mob-cells")));
    expect(section).toContain("Where the mobs are");
    expect(section).not.toMatch(/density|heat|aggregate/i);
    // The band's squares, fullest first, at their centres, each a spot on the map; the band's link opens the layer.
    expect(section).toContain("Level 1–5");
    expect(section).toContain('href="/map?zone=1411&amp;x=41&amp;y=61">41.0, 61.0</a> (11 sightings: Scorpid Worker, NPC 8)');
    expect(section).toContain('href="/map?zone=1411&amp;x=43&amp;y=61">43.0, 61.0</a> (4 sightings)');
    expect(section).toContain('href="/map?zone=1411&amp;layer=mobs&amp;band=1-5"');
    expect(section).toContain("Level 6–10");
    expect(section).toContain("(3 sightings: Durotar Tiger)");
    expect(section).toContain('href="/map?zone=1411&amp;layer=mobs&amp;band=6-10"');
    // The whole-level table stays out when bands have squares, and another zone's squares never show.
    expect(section).not.toContain("Any level");
    expect(section).not.toContain("50 sightings");
    expect(section).not.toContain("1429");
    spy.mockResolvedValue(null);
    expect(await html(ZonePage(props("1411-durotar")))).not.toContain("data-zone-mob-cells");
  } finally {
    spy.mockRestore();
    expect(loadStoredMapCells).toBeDefined();
  }
});
