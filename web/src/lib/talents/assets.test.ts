import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { openDb } from "@kb/db";
import { replaceSourceRows } from "@kb/entities";
import { snapshot } from "@kb/snapshot";
import { assetsBaseUrl, CREDIT, hasNodeFrames, loadGameAssets, parseManifest } from "./assets";

const BASE = "https://assets.example.test/wow_classic_beta-70450-84bea423";
const file = (name: string, w = 50, h = 50) => ({ file: name, width: w, height: h, bytes: 1, sha256: "0".repeat(64) });
const frames = Object.fromEntries(
  ["circle", "square"].flatMap((s) => ["gray", "green", "yellow"].map((st) => [`talents-node-${s}-${st}`, file(`frames/talents-node-${s}-${st}.webp`)])),
);
const manifest = {
  schema: "everloot.game-assets/1",
  label: "found in game files, unconfirmed",
  build: { product: "wow_classic_beta", buildId: 70450, version: "1.60.1.70450", buildConfig: "b".repeat(32), extractedAt: "2026-10-18T00:00:00.000Z" },
  spells: {
    "101": { spellId: 1001, name: "Talent 1", icon: "5001.webp", passive: true, description: { text: "Deals 25 damage.", unresolved: [] } },
    "102": { spellId: 1002, name: "Talent 2", icon: null, passive: false, description: { text: "Does 4 and [?].", unresolved: ["$q9"] } },
    "103": { spellId: 1003, name: "Talent 3", icon: null, passive: null, description: null },
  },
  icons: { "5001": file("icons/5001.webp", 64, 64) },
  frames,
  backgrounds: { "warrior:Arms": { element: "talents-background-warrior-arms", nearest: false } },
  counts: {},
  missingFrames: [],
};

afterEach(() => vi.unstubAllEnvs());

test("a good manifest becomes icon URLs under the folder, tooltip text and frame pieces", () => {
  const a = parseManifest(manifest, BASE)!;
  expect(a.version).toBe("1.60.1.70450");
  expect(a.spells.get(101)).toEqual({ icon: `${BASE}/icons/5001.webp`, passive: true, text: "Deals 25 damage.", partial: false });
  expect(a.spells.get(102)).toMatchObject({ icon: null, partial: true });
  expect(a.spells.get(103)).toMatchObject({ text: null, partial: false });
  expect(a.frames.get("talents-node-circle-green")).toEqual({ url: `${BASE}/frames/talents-node-circle-green.webp`, width: 50, height: 50 });
  expect(hasNodeFrames(a)).toBe(true);
});

test("a talent's text at each rank is read when the manifest has it, and a manifest without it still reads", () => {
  const ranks = [{ text: "Deals 13 damage.", unresolved: [] }, { text: "Deals [?] damage.", unresolved: ["$q9"] }];
  const a = parseManifest({ ...manifest, spells: { ...manifest.spells, "101": { ...manifest.spells["101"], ranks } } }, BASE)!;
  expect(a.spells.get(101)?.ranks).toEqual([{ text: "Deals 13 damage.", partial: false }, { text: "Deals [?] damage.", partial: true }]);
  expect(a.spells.get(102)?.ranks).toBeUndefined();
  // The manifest live before the ranks were extracted.
  expect(parseManifest(manifest, BASE)!.spells.get(101)?.ranks).toBeUndefined();
});

test("a manifest without the node frames still gives icons and tooltips, but not the frame look", () => {
  const a = parseManifest({ ...manifest, frames: {} }, BASE)!;
  expect(a.spells.size).toBe(3);
  expect(hasNodeFrames(a)).toBe(false);
});

test.each([
  ["another schema", { ...manifest, schema: "everloot.game-assets/2" }],
  ["no spells", { ...manifest, spells: {} }],
  ["a path that climbs out of the folder", { ...manifest, spells: { "101": { ...manifest.spells["101"], icon: "../secret.webp" } } }],
  ["a path that is a URL", { ...manifest, spells: { "101": { ...manifest.spells["101"], icon: "https://evil.test/x.webp" } } }],
  ["not an object", "<html>"],
  ["null", null],
])("%s is refused, so the page shows the text tiles", (_name, bad) => {
  expect(parseManifest(bad, BASE)).toBeNull();
});

test("the folder URL is read from the variable; anything that is not http(s) counts as unset", () => {
  expect(assetsBaseUrl(undefined)).toBeNull();
  expect(assetsBaseUrl("  ")).toBeNull();
  expect(assetsBaseUrl("javascript:alert(1)")).toBeNull();
  expect(assetsBaseUrl("not a url")).toBeNull();
  expect(assetsBaseUrl("https://assets.example.test/build/")).toBe("https://assets.example.test/build");
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", "http://localhost:4455/b");
  expect(assetsBaseUrl()).toBe("http://localhost:4455/b");
});

test("fallback: with no URL nothing is fetched; a failing, non-OK or garbled manifest gives null and never throws", async () => {
  const fetcher = vi.fn();
  expect(await loadGameAssets(null, fetcher)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();

  expect(await loadGameAssets(BASE, vi.fn().mockRejectedValue(new Error("network")))).toBeNull();
  expect(await loadGameAssets(BASE, vi.fn().mockResolvedValue(new Response("nope", { status: 404 })))).toBeNull();
  expect(await loadGameAssets(BASE, vi.fn().mockResolvedValue(new Response("<html>", { status: 200 })))).toBeNull();
  expect(await loadGameAssets(BASE, vi.fn().mockResolvedValue(Response.json({ schema: "x" })))).toBeNull();
});

test("a good fetch reads manifest.json from the folder", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(manifest));
  const a = await loadGameAssets(BASE, fetcher);
  expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/manifest.json`);
  expect(a?.spells.size).toBe(3);
});

test("the credit line is the one the data policy names", () => {
  expect(CREDIT).toBe("Icons, tooltip text and interface art are © Blizzard Entertainment, Inc. Everloot is a fan project and is not affiliated with or endorsed by Blizzard.");
  expect(readFileSync(join(__dirname, "../../../../docs/DATA_POLICY.md"), "utf8").replace(/\s+/g, " ")).toContain(CREDIT);
});

// The API, the MCP server and the data downloads carry ids and facts, never the files or the text.
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name === "data" || name === ".next") return [];
    return statSync(p).isDirectory() ? sources(p) : /\.(ts|tsx|mjs|js)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}
const root = join(__dirname, "../../../..");

// The pages that show Blizzard's art, and the modules that read it for them. Nothing else may.
const SHOWS_ART = new Set([
  // The class index and hub display the calculator's class icons. Hubs also show tree icons, and their spell levels page shows spell icons and names.
  "web/src/app/classes/page.tsx", "web/src/app/classes/[class]/page.tsx", "web/src/app/classes/[class]/spells/page.tsx",
  // The group planner shows the same class icons on its buttons and places.
  "web/src/app/classes/group/page.tsx",
  // Lightweight armory equipment icons and race/class portrait fallback.
  "web/src/app/armory/profile.tsx", "web/src/app/armory/[region]/[slug]/page.tsx",
  "web/src/app/armory/[region]/[slug]/gear/page.tsx", // public Armory equipment plus independently visible alternatives
  // The player directory's 16 px class icons beside each name (one style rule per class).
  "web/src/app/players/page.tsx", "web/src/app/players/class-icons.tsx",
  // Two characters' equipment side by side, with the same icons and tooltips.
  "web/src/app/armory/compare/page.tsx",
  // Approved entity share icons use the same page art switch and item visibility rule.
  "web/src/lib/og-card.tsx", "web/src/app/database/items/[id]/opengraph-image.tsx",
  "web/src/lib/talents/assets.ts", "web/src/lib/game-assets.ts", "web/src/lib/game-assets.fixture.ts",
  // Model pictures for the item and NPC pages (docs/ASSETS.md, "Model pictures").
  "web/src/lib/game-renders.ts",
  // The character refresh reads item levels only, no art, and keeps the address out of its log.
  "web/scripts/armory-crawl.ts",
  "web/src/app/tools/raid/RaidBuilder.tsx",
  "web/src/app/page.tsx", "web/src/app/sign-in/page.tsx", "web/src/app/sign-up/page.tsx", "web/src/components/AuthShell.tsx", "web/src/app/map/map-screen.tsx", "web/src/app/tools/raid/RaidView.tsx", "web/src/app/tools/auctions/page.tsx", "web/src/app/tools/auctions/art.ts",
  "web/src/app/tools/professions/page.tsx", "web/src/app/tools/professions/[profession]/page.tsx", "web/src/app/tools/professions/[profession]/gathering/guide.tsx", "web/src/app/database/drops/page.tsx", "web/src/app/database/items/[id]/page.tsx", "web/src/app/database/items/category-page.tsx",
  "web/src/lib/tooltip.ts", // the embeddable hover card: one item per request
  "web/src/app/tools/item-compare/page.tsx", // the item page's visibility rule gates both tooltip reads
  "web/src/app/database/vendors/[id]/page.tsx", "web/src/app/database/npcs/[id]/page.tsx", "web/src/app/database/quests/[id]/page.tsx", "web/src/app/changes/page.tsx", "web/src/app/changes/[post]/page.tsx", "web/src/app/lore/page.tsx", "web/src/lib/spell-mentions.ts", "web/src/app/wow-forever/page.tsx", "web/src/app/tools/talents/page.tsx",
  "kb/src/cli.ts", "web/scripts/upload-game-assets.mjs", "web/scripts/game-assets-upload.mjs",
  "web/src/app/database/zones/[zone]/page.tsx",
  // An object page draws its minimap positions on the zone's map art (database/EntityMap.tsx), as the NPC and zone pages do.
  "web/src/app/database/objects/[id]/page.tsx",
  // The quest page's social card reads the quest titles under the page's rule. Text only, no art.
  "web/src/app/database/quests/[id]/opengraph-image.tsx",
  // The dungeon and raid list's small loading screens, and the zone list's small map pictures.
  "web/src/app/database/instances/page.tsx", "web/src/app/database/zones/page.tsx",
  // A dungeon or raid page's boss loot: the item names and icons of the drop rows, as the NPC page shows them.
  "web/src/app/database/instances/[instance]/page.tsx",
  // Dungeon floor art and its loading-screen fallback, plus the signed-in home's raid artwork.
  "web/src/app/database/instances/[instance]/instance-maps.tsx",
  "web/src/app/home/page.tsx",
  "web/src/components/home/RaidBrief.tsx",
  // A boss page: its creature's loot (item names and icons), as the instance page shows it, and its model picture.
  "web/src/app/database/bosses/[boss]/page.tsx",
  // The terrain page: the item names and icons of the gear bound to each terrain type, as the zone pages show them.
  "web/src/app/database/terrain/page.tsx",
  // An item set page: its pieces' names and icons under the item name rule, and the set and bonus spell names and
  // icons, as the item and spell pages show them. The set list reads the set names only, no art.
  "web/src/app/database/item-sets/[id]/page.tsx", "web/src/app/database/item-sets/page.tsx",
  // The spell page: the spell's icon and its text come from the same manifest as the item's (read in load-spell.ts,
  // which the page's text-only social card shares for the name and the 404).
  "web/src/app/database/spells/[id]/page.tsx", "web/src/app/database/spells/[id]/load-spell.ts",
  // The spell page's name rule (files, tooltip, then wiki), which the /changes build card shares to name changed spells.
  // Names only, no art.
  "web/src/lib/shown-spell-names.ts",
  // The item set page's social card reads the set names under the page's rule. Text only, no art.
  "web/src/app/database/item-sets/[id]/opengraph-image.tsx",
  // The mount, companion pet and currency pages: their icon, by id, from the same manifest.
  "web/src/app/database/mounts/[id]/page.tsx", "web/src/app/database/pets/[id]/page.tsx", "web/src/app/database/currencies/[id]/page.tsx",
  // Their lists: the same icon beside each row's name, by the same id.
  "web/src/app/database/mounts/page.tsx", "web/src/app/database/pets/page.tsx", "web/src/app/database/currencies/page.tsx",
  // The toy list: the icon and quality of the toy's item, where its item page shows them. No tooltip.
  "web/src/app/database/toys/page.tsx",
  // The achievement list and pages: each achievement's icon by id, and on a page the reward item's tooltip.
  "web/src/app/database/achievements/page.tsx", "web/src/app/database/achievements/[id]/page.tsx",
  // The hunter pet family list and pages: the family icons and the icons and names of the spells on its skill line.
  "web/src/app/database/pet-families/page.tsx", "web/src/app/database/pet-families/[id]/page.tsx",
  // The collections page: one icon per category tile (class, profession, faction emblem or an achievement of it), by name or id.
  "web/src/app/tools/collections/page.tsx", "web/src/app/tools/collections/category-icon.ts",
  // The Alliance and Horde faction pages: the faction emblem in the header, as the race and class table shows it.
  "web/src/app/database/factions/[id]/page.tsx",
  // The spell list reads the spell names to list them, under the quest list's rule, and the icon its spell page shows. No tooltip.
  "web/src/app/database/spells/page.tsx",
  // The database index reads the spell names for the count beside the link, the way the sitemap reads
  // the item names only to know whether a category has enough to list; and its grid's card icons (map pins, class,
  // profession, pet, currency and faction icons the manifest names), which database-home.ts picks. No tooltip.
  "web/src/app/database/(hub)/page.tsx", "web/src/lib/database-home.ts",
  // The quest list's reward icons, under the item lists' rule (reported or wiki-named items only).
  "web/src/app/database/quests/page.tsx",
  // Chain quests read the same quest names as the quest list; no art or tooltip.
  "web/src/app/database/quest-chains/[id]/page.tsx",
  // The site-wide credit (footer → /methodology#credits): reads only the manifest's build and label, no art.
  "web/src/app/methodology/page.tsx",
  // The chat's suggestion cards: the warrior and Tailoring icons, as the home page shows the class and profession icons.
  "web/src/app/chat/page.tsx",
  // Chat's dungeon answer links only to released loading art and the existing interior maps tab.
  "web/src/lib/chat/dungeon-answer.ts",
  // The item names shown from the game files and the Warcraft Wiki: read for the item pages, and by the sitemap
  // only to know whether a category has enough names to list.
  "web/src/lib/shown-item-names.ts", "web/src/lib/site-sitemap.ts", "web/scripts/upload-item-names.mjs",
  // The spell and item set names, read by the database sitemap only to know whether a page is named: ids out, no names.
  "web/src/lib/database-sitemap.ts",
  // The same names and the quest titles for the site's own search (/search and /search/suggest), never /api/suggest.
  "web/src/lib/shown-search-names.ts",
  // The hover card on the site's own database links, one entity per request, under the pages' rules; and the
  // icons beside the item hits of /search and the type-ahead, for the items whose pages show them.
  "web/src/lib/site-card.ts", "web/src/lib/item-icons.ts",
  // An item in another page's drop table (an NPC's, a boss's, an instance's): the name, quality and icon its own page
  // and hover card show, under the same gate.
  "web/src/lib/item-look.ts",
  // Farming displays item names and uses vendor values from the same tooltips, labelled as game-file estimates.
  "web/src/app/tools/farming-routes/rankings.tsx",
  // A character page's equipped items: names and icons under the same rule, for the gear the page shows.
  "web/src/lib/showcase-gear-art.ts",
  // Gear Blizzard's armory reports equipped: its tooltips, or the armory's name with the files' icon (docs/DATA_POLICY.md).
  "web/src/lib/equipped-item-tips.ts",
  // Blizzard's equipment on a linked character's page and its owner's preview: item tips as the armory page draws them.
  "web/src/app/characters/armory-part.tsx", "web/src/app/characters/[ruleset]/[realm]/[name]/page.tsx",
  "web/src/app/me/characters/links/[id]/page.tsx",
  // The item lists' stored view: the same shown names as shown-item-names.ts, read from the cron's file instead of the corpus.
  "web/src/lib/item-view.ts",
  // The same names and quest titles for the entity tokens on a wiki page.
  "web/src/lib/wiki-names.ts", "web/src/lib/wiki-entity-names.ts",
  // Dungeon wiki pages show loading-screen art under the approved page-banner extension.
  "web/src/app/wiki/[slug]/page.tsx", "web/src/app/wiki/dungeon-facts.tsx",
  // The coverage score's expected counts (coverage-expected.json, counts only) sit beside the names in the private bucket.
  "web/src/lib/coverage-compute.ts",
  // The tools index's card icons, and the class, profession and faction icons Plans and Alts on this device draw
  // (read on the server by the two pages through workspace-icons.ts, passed to the client as URLs).
  "web/src/app/tools/page.tsx", "web/src/app/tools/builds/page.tsx", "web/src/app/tools/alts/page.tsx", "web/src/lib/workspace-icons.ts",
  // The daily market report's stored view: one icon for the report's featured good, which has a public auction value,
  // under the same rule as the Auction House pages (tools/auctions/art.ts).
  "web/src/lib/auction-report-store.ts",
  // The Auction House boards' stored view: the shown name of each item with a public auction value, under the same rule
  // as the Auction House pages (tools/auctions/art.ts), read from the tooltips in the cron instead of on each page.
  "web/src/lib/market-boards.ts",
  // The landing page's newest facts: the icon and quality of items that just reached three installs, as /database/recent lists them.
  "web/src/lib/home-live.ts",
  // An on-demand armory read: an equipped item's level from the files when Blizzard's equipment answer leaves it out
  // (since 2026-11-27). Only the number is read; no name, icon or tooltip.
  "web/src/lib/armory-lookup.ts",
  // The one-time repair of armory rows stored without item levels: the same number, written to a SQL file the owner
  // reviews; no name, icon or tooltip.
  "web/scripts/repair-armory-item-levels.ts",
  "web/src/app/tools/legacy/perk-art.ts",
  // item_page's one-item facts (DATA_POLICY.md, the 2026-12-28 amendment): quality, levels, binding, sell price and
  // stack size, only where the item's page shows its tooltip. No name, icon or tooltip text leaves it
  // (item-file-facts.test.ts), and the MCP mount imports only this file, never the readers below.
  "web/src/lib/item-file-facts.ts",
]);

test("nothing outside the pages that show the art can read the asset URL or the manifest modules", () => {
  const offenders = [...sources(join(root, "web/src")), ...sources(join(root, "kb/src")), ...sources(join(root, "addon")), ...sources(join(root, "web/scripts"))]
    .map((p) => ({ p: relative(root, p).replaceAll("\\", "/"), text: readFileSync(p, "utf8") }))
    .filter(({ p, text }) => /GAME_ASSETS_URL|GAME_DATA_(S3|BUCKET|ACCESS|SECRET|REGION)|talents\/assets|\.\/assets"|game-assets/.test(text) && !SHOWS_ART.has(p) && !p.startsWith("web/src/components/talents/") && !p.startsWith("web/src/components/game/") && !p.startsWith("kb/src/client-assets"))
    .map(({ p }) => p);
  expect(offenders).toEqual([]);
  // And the API and MCP code, specifically, never imports the talents folder or the site-wide reader at all.
  // Nor the item names: the shown names, the reader for them and the name ledger stay out of the API, the MCP
  // server and the bulk download (docs/DATA_POLICY.md, "Item names from the game files and the Warcraft Wiki"),
  // and so do the quest titles, item set names and spell names beside them.
  const api = [
    ...sources(join(root, "web/src/app/api")), ...sources(join(root, "web/src/app/mcp")), join(root, "web/src/lib/mcp-mount.ts"),
    join(root, "web/src/lib/bulk-export.ts"), join(root, "web/scripts/export-bulk.ts"), ...sources(join(root, "kb/src")).filter((p) => /mcp|exporters/.test(p)),
  ];
  // site-search.ts serves /api/suggest too: the shown names reach it only as an argument from a page.
  for (const p of [...api, join(root, "web/src/lib/site-search.ts")]) expect(readFileSync(p, "utf8"), p).not.toMatch(/talents\/(assets|catalogs)|GAME_ASSETS|GAME_DATA_(S3|BUCKET|ACCESS|SECRET|REGION)|game-assets|game-renders|components\/game\/|shown-item-names|shown-search-names|src\/item-names|loadItemNames|loadShownNames|src\/game-names|loadQuestNames|loadItemSetNames|loadSpellNames/);
});

let release = "";
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-assets-mcp-"));
  const source = openDb(join(dir, "source.sqlite"));
  await replaceSourceRows(source, "curated", ["lore_page"], [{ kind: "lore_page", extId: "1", name: "Thrall", body: "Warchief of the Horde", gameVersion: "lore", sourceUrl: "https://example.test/thrall", retrievedAt: "2023-11-13" }]);
  release = join(dir, "release", "release.sqlite");
  snapshot(source, release, new Date("2026-10-10T00:00:00Z"));
  source.close();
});

test("with the asset URL set, the public MCP server's answers never contain it", async () => {
  vi.doMock("@/lib/intake-quota", () => ({ intakeQuota: { mcp: vi.fn().mockResolvedValue({ allowed: true, retryAfter: 0 }) } }));
  vi.doMock("@/lib/upload-store", () => ({ uploadStore: { loadCorpus: vi.fn().mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-10T06:30:00.000Z" }) } }));
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", "https://assets.example.test/wow_classic_beta-70450-84bea423");
  vi.stubEnv("KB_SNAPSHOT_PATH", release);
  vi.stubEnv("EVERLOOT_MCP_PUBLIC", "1");
  vi.resetModules();
  const { POST } = await import("../../app/mcp/public/route");
  const rpc = (id: number, method: string, params: unknown) => POST(new Request("https://everloot.app/mcp/public", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  }));
  const bodies = [
    await (await rpc(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } })).text(),
    await (await rpc(2, "tools/list", {})).text(),
    await (await rpc(3, "tools/call", { name: "search_knowledge", arguments: { query: "Thrall" } })).text(),
  ];
  for (const b of bodies) expect(b).not.toMatch(/assets\.example\.test|\.webp|GAME_ASSETS|Blizzard Entertainment, Inc\./);
  expect(bodies[2]).toContain("Thrall");
});
