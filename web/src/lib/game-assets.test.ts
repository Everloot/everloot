import v8 from "node:v8";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { CURRENT_BUILD, TABLES } from "@/data/game-data/raid";
import { CLIENT_BAGS } from "@/data/game-data/client-bags";
import {
  pendingSiteAssets, privateReads,
  assetUrl, BANNER_MAP, buildFolder, classAndProfessionIcons, continentArt, creditWhat, emblems, FETCH_TIMEOUT_MS, forgetItemLevels, forgetPrivateReads, forgetSiteAssets, iconUrl,
  instanceThumbs, isItemNamesFile, itemIconUrl, itemShard, itemTip, gameNameFor, launchArt, loadingArt, loadItemNames, loadItemLevels, readItemNames, readItemLevels, loadItemSetNames, loadItemTips,loadQuestNames, loadSpellNames, loadSiteAssets, parseSiteManifest, poiIcons, PRIVATE_MALFORMED, PRIVATE_UNREACHABLE, privateStoreFromEnv, raidArt, readItemTips, readQuestNames, readSpellNames, type ItemNames,
} from "./game-assets";
import type { EdgeCacheStore } from "./cf-edge-cache";
import { itemTipText, qualityColor, tipLines, tooltipMoney, WHY } from "./item-names";
import { cameraBox, zoneArtShown, ZONE_ART_ZOOM, type Box, type Camera } from "./map-view";
import { itemIndex, memoryStore, shard0, siteManifest } from "./game-assets.fixture";

const BASE = "https://assets.example.test/wow_classic_beta-70450-84bea423";
const FOLDER = "wow_classic_beta-70450-84bea423";
const privateFiles = { [`${FOLDER}/items.json`]: itemIndex, [`${FOLDER}/items/0.json`]: shard0 };

beforeEach(() => { forgetPrivateReads(); forgetSiteAssets(); });

/** A shared read as another request left it. The rejection is handled here, so only the code under test can miss it. */
const shared = <T,>(read: Promise<T>) => { read.catch(() => {}); return { at: Date.now(), read }; };
/** A read's value once it has one, for a test that must not wait on a read that hangs. */
const answered = <T,>(read: Promise<T>) => { const out: { value?: T } = {}; void read.then((value) => { out.value = value; }); return out; };
afterEach(() => vi.unstubAllEnvs());

test("URL builders put every file under the build's folder", () => {
  expect(assetUrl(BASE, "maps/13.webp")).toBe(`${BASE}/maps/13.webp`);
  expect(iconUrl(BASE, "6001.webp")).toBe(`${BASE}/icons/6001.webp`);
  expect(itemIconUrl(BASE, 132889)).toBe(`${BASE}/icons/132889.webp`);
  expect(itemShard(511, 512)).toBe(0);
  expect(itemShard(512, 512)).toBe(1);
  expect(buildFolder(BASE)).toBe(FOLDER);
  expect(buildFolder("https://assets.example.test")).toBeNull();
});

test("a full manifest becomes ready URLs: classes, professions with icons, buff spells and maps with their small copies", () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  expect(a.version).toBe("1.60.1.70450");
  expect(a.classes.get("warrior")).toEqual({ name: "Warrior", icon: `${BASE}/icons/6001.webp`, trees: [
    { name: "Fury", icon: `${BASE}/icons/6003.webp` }, { name: "Arms", icon: `${BASE}/icons/6002.webp` }, { name: "Protection", icon: null },
  ] });
  // A profession without an icon is left out rather than drawn empty.
  expect([...a.professions.keys()]).toEqual(["alchemy", "riding"]);
  expect(a.spellIcons.get(6673)).toBe(`${BASE}/icons/8001.webp`);
  expect(a.maps.find((m) => m.uiMapId === 1429)).toMatchObject({ url: `${BASE}/maps/1429.webp`, smallUrl: `${BASE}/maps/1429-small.webp`, kind: "zone", heldBack: false });
});

test("a manifest from before the site-wide art (talent art only, with its icon list) still reads, with nothing to show", () => {
  const later = ["classes", "professions", "spellIcons", "maps", "spellTips", "loadingScreens", "races", "factions", "poi", "logo"];
  const talentsOnly = { ...Object.fromEntries(Object.entries(siteManifest).filter(([k]) => !later.includes(k))), icons: {} };
  const a = parseSiteManifest(talentsOnly, BASE)!;
  expect(a.classes.size + a.professions.size + a.spellIcons.size + a.maps.length).toBe(0);
  expect(a.spellTips.size + a.loadingScreens.size + a.races.size + a.factions.size).toBe(0);
  expect(a.instanceMaps?.size).toBe(0);
  expect(a.logo).toBeNull();
  expect(poiIcons(a)).toEqual({});
  expect(launchArt(a)).toBeNull();
  expect(classAndProfessionIcons(a)).toEqual({ classes: [], professions: [] });
});

test("reviewed floor images resolve inside the asset folder by instance MapID", () => {
  const floor = { floorId: 1, name: "Lower", file: "maps/1550-2798fa7e6601.webp", width: 1002, height: 668, heldBack: false };
  const a = parseSiteManifest({ ...siteManifest, instanceMaps: { "389": [floor] } }, BASE)!;
  expect(a.instanceMaps?.get(389)).toEqual([{ floorId: 1, name: "Lower", url: `${BASE}/${floor.file}`, width: 1002, height: 668, heldBack: false }]);
  expect(parseSiteManifest({ ...siteManifest, instanceMaps: { "389": [{ ...floor, file: "https://other.test/floor.webp" }] } }, BASE)).toBeNull();
});

test.each([
  ["another schema", { ...siteManifest, schema: "everloot.game-assets/2" }],
  ["a map path that climbs out of the folder", { ...siteManifest, maps: { "13": { ...siteManifest.maps["13"], file: "../x.webp" } } }],
  ["an icon that is a URL", { ...siteManifest, spellIcons: { "1": "https://evil.test/x.webp" } }],
  ["a logo path that climbs out of the folder", { ...siteManifest, logo: { ...siteManifest.logo, file: "../logo.webp" } }],
  ["a loading screen that is a URL", { ...siteManifest, loadingScreens: { "0": { ...siteManifest.loadingScreens["0"], file: "https://evil.test/x.webp" } } }],
  ["not an object", "<html>"],
])("%s is refused", (_name, bad) => {
  expect(parseSiteManifest(bad, BASE)).toBeNull();
});

test("unset: nothing is fetched and every reader gives nothing to draw", async () => {
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", "");
  const fetcher = vi.fn();
  const store = memoryStore(privateFiles);
  expect(await loadSiteAssets(undefined, fetcher)).toBeNull();
  expect((await loadItemTips(null, [9, 25], store)).size).toBe(0);
  expect(fetcher).not.toHaveBeenCalled();
  expect(store.reads).toEqual([]);
  expect(raidArt(null, TABLES[CURRENT_BUILD])).toBeNull();
  expect(continentArt(null, 0, true)).toBeNull();
  expect(classAndProfessionIcons(null)).toEqual({ classes: [], professions: [] });
  expect(loadingArt(null, 0)).toBeNull();
  expect(instanceThumbs(null, true)).toEqual({});
  expect(launchArt(null)).toBeNull();
  expect(emblems(null)).toEqual({ races: new Map(), factions: new Map() });
});

test("a failing, non-OK, garbled or slow manifest is null and never throws", async () => {
  expect(await loadSiteAssets(BASE, vi.fn().mockRejectedValue(new Error("network")))).toBeNull();
  expect(await loadSiteAssets(BASE, vi.fn().mockResolvedValue(new Response("nope", { status: 404 })))).toBeNull();
  expect(await loadSiteAssets(BASE, vi.fn().mockResolvedValue(new Response("<html>")))).toBeNull();
  const fetcher = vi.fn().mockResolvedValue(Response.json(siteManifest));
  expect((await loadSiteAssets(BASE, fetcher))?.version).toBe("1.60.1.70450");
  expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/manifest.json`);
  // Every read carries a timeout, so a bucket that never answers cannot hold the page.
  const signal = (fetcher.mock.calls[0][1] as RequestInit).signal!;
  expect(signal).toBeInstanceOf(AbortSignal);
  forgetSiteAssets();
  vi.useFakeTimers();
  try {
    const hang = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    const pending = loadSiteAssets(BASE, hang as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
    expect(await pending).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("item tooltips come from the private bucket only, read only the shards the page needs, for the same build", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const store = memoryStore(privateFiles);
  const tips = await loadItemTips(a, [9, 25, 9, 4000, -1], store);
  // 4000 is in shard 7, which the private folder does not have: no read for it.
  expect(store.reads).toEqual([`${FOLDER}/items.json`, `${FOLDER}/items/0.json`]);
  expect(tips.get(9)).toMatchObject({ name: "Linen Cloth", quality: "Common", icon: `${BASE}/icons/132889.webp`, label: "found in game files, unconfirmed · build 1.60.1.70450" });
  expect(tips.get(25)?.icon).toBeNull();
  expect(tips.has(4000)).toBe(false);
  // No private bucket, an index for another build, a broken shard or no ids: plain links, nothing read past that.
  expect((await loadItemTips(a, [9], null)).size).toBe(0);
  expect((await loadItemTips(a, [9], memoryStore({ ...privateFiles, [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } }))).size).toBe(0);
  expect((await loadItemTips(a, [9], memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: { "9": { n: 1 } } }))).size).toBe(0);
  const idle = memoryStore(privateFiles);
  expect((await loadItemTips(a, [], idle)).size).toBe(0);
  expect(idle.reads).toEqual([]);
});

test("a private read that failed is told apart from an item with no tooltip: the index, or the shard it needs", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const failing = (path: string) => ({ read: async (p: string) => (p === path ? PRIVATE_UNREACHABLE : (privateFiles as Record<string, unknown>)[p] ?? null) });
  expect(await readItemTips(a, [9], memoryStore(privateFiles))).toMatchObject({ unreachable: false });
  expect((await readItemTips(a, [9], memoryStore(privateFiles))).tips.has(9)).toBe(true);
  for (const path of [`${FOLDER}/items.json`, `${FOLDER}/items/0.json`]) {
    const read = await readItemTips(a, [9], failing(path));
    expect(read.unreachable, path).toBe(true);
    expect(read.tips.size, path).toBe(0);
    // The plain reader still just draws no tooltip.
    expect((await loadItemTips(a, [9], failing(path))).size, path).toBe(0);
  }
  // A file that is not there, or for another build, is no failure.
  expect((await readItemTips(a, [9], memoryStore({}))).unreachable).toBe(false);
});

test("a broken item folder is told apart from an item with no tooltip: a listed shard missing or not a shard, or a bad record", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const withShard = (shard?: unknown) => memoryStore({ [`${FOLDER}/items.json`]: itemIndex, ...(shard === undefined ? {} : { [`${FOLDER}/items/0.json`]: shard }) });
  expect(await readItemTips(a, [9, 25], withShard(shard0))).toMatchObject({ unreachable: false, degraded: false });
  for (const [why, store] of [["missing", withShard()], ["array", withShard([shard0["9"]])], ["string", withShard("x")], ["record", withShard({ ...shard0, "9": { n: 1 } })]] as const) {
    const read = await readItemTips(a, [9], store);
    expect(read, why).toMatchObject({ unreachable: false, degraded: true });
    // The plain reader still just draws no tooltip.
    expect((await loadItemTips(a, [9], store)).size, why).toBe(0);
  }
  // A bad record for another item, an item the shard does not hold, no index or another build: not degraded.
  expect((await readItemTips(a, [25, 30], withShard({ ...shard0, "9": { n: 1 } }))).degraded).toBe(false);
  expect((await readItemTips(a, [9], memoryStore({}))).degraded).toBe(false);
  expect((await readItemTips(a, [9], memoryStore({ [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } }))).degraded).toBe(false);
});

test("whether the build's item index was read, so a page may say the files hold nothing for an item", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  // Read: the item the shard does not hold is one the files carry nothing for.
  const read = await readItemTips(a, [30], memoryStore({ [`${FOLDER}/items.json`]: itemIndex, [`${FOLDER}/items/0.json`]: shard0 }));
  expect(read).toMatchObject({ indexed: true, unreachable: false, degraded: false });
  expect(read.tips.has(30)).toBe(false);
  // No index, another build's index, or no bucket: nothing is known about the files.
  expect((await readItemTips(a, [30], memoryStore({}))).indexed).toBe(false);
  expect((await readItemTips(a, [30], memoryStore({ [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } }))).indexed).toBe(false);
  expect((await readItemTips(a, [30], null)).indexed).toBe(false);
});

/** A shard whose records count how often a reader looks at them (the item name is read by every check of a record). */
function countingShard(shard: Record<string, Record<string, unknown>>) {
  const looks = { keys: 0, records: 0 };
  const records = Object.fromEntries(Object.entries(shard).map(([id, r]) => [id, new Proxy(r, { get: (t, k) => { if (k === "n") looks.records++; return Reflect.get(t, k); } })]));
  return { looks, shard: new Proxy(records, { ownKeys: (t) => { looks.keys++; return Reflect.ownKeys(t); } }) };
}

test("the item lists' levels: the numbers each listed item's tooltip has, for its ids only, and none where there is no tooltip", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const levels = await loadItemLevels(a, [9, 25, 9, 4000, -1], memoryStore(privateFiles));
  const tips = await loadItemTips(a, [9, 25], memoryStore(privateFiles));
  expect([...levels]).toEqual([[9, { level: 5, required: 0, binding: 0, name: tips.get(9)!.name }], [25, { level: 2, required: 5, binding: 2, name: tips.get(25)!.name }]]);
  for (const [id, x] of levels) expect(x).toEqual({ level: tips.get(id)!.level, required: tips.get(id)!.required, binding: tips.get(id)!.binding, name: tips.get(id)!.name });
  // As with the tooltips: a bad record, another build, no bucket, no manifest or no ids give none. (A build's files never
  // change, so its levels are kept per build: each case below starts without them.)
  forgetItemLevels();
  expect((await loadItemLevels(a, [9, 25], memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: { ...shard0, "9": { n: 1 } } }))).has(9)).toBe(false);
  forgetItemLevels();
  expect((await loadItemLevels(a, [9], memoryStore({ ...privateFiles, [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } }))).size).toBe(0);
  expect((await loadItemLevels(a, [9], null)).size).toBe(0);
  expect((await loadItemLevels(null, [9], memoryStore(privateFiles))).size).toBe(0);
  const idle = memoryStore(privateFiles);
  expect((await loadItemLevels(a, [], idle)).size).toBe(0);
  expect(idle.reads).toEqual([]);
});

test("a held record that cannot be read makes the levels incomplete; an unknown item or an icon-only one does not", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const read = async (record: unknown) => {
    forgetItemLevels();
    const store = memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: { ...shard0, "9": record } });
    // Asked twice: the kept answer is as incomplete as the first.
    return [await readItemLevels(a, [9, 25], store), await readItemLevels(a, [9, 25], store)];
  };
  for (const record of [{ ...shard0["9"], l: "5" }, { n: 1 }, null]) for (const { levels, complete } of await read(record)) {
    expect([[...levels.keys()], complete], JSON.stringify(record)).toEqual([[25], false]);
  }
  for (const record of [{ i: 1 }, undefined]) for (const { levels, complete } of await read(record)) {
    expect([[...levels.keys()], complete], JSON.stringify(record)).toEqual([[25], true]);
  }
  forgetItemLevels();
});

test("a shard as read is checked once: later pages on the same read look nothing up again, a new read is checked anew", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const first = countingShard(shard0);
  const store = memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: first.shard });
  expect((await loadItemTips(a, [9], store)).has(9)).toBe(true);
  const walked = first.looks.keys;
  expect(walked).toBeGreaterThan(0);
  // The next page's tooltips: the same object the store keeps, so the shard is not walked again.
  expect((await loadItemTips(a, [25], store)).has(25)).toBe(true);
  expect(first.looks.keys).toBe(walked);
  // A list's levels check each record once; the next list page checks none.
  expect((await loadItemLevels(a, [9, 25], store)).size).toBe(2);
  const once = { ...first.looks };
  expect((await loadItemLevels(a, [9, 25], store)).size).toBe(2);
  expect(first.looks).toEqual(once);
  // The store read the shard again (a new version, so the levels kept for the build are gone too): it is walked and its
  // records are checked again.
  forgetItemLevels();
  const second = countingShard(shard0);
  expect((await loadItemLevels(a, [9, 25], memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: second.shard }))).size).toBe(2);
  expect(second.looks.keys).toBeGreaterThan(0);
  expect(second.looks.records).toBeGreaterThan(0);
});

test("#1923 reads per miss: a list's item levels read the index and shards once per build, not once per uncached render", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const ids = [9, 25, 4000];
  // Before: no levels kept per build, so every uncached list render read the index and each shard through the store.
  const before = memoryStore(privateFiles);
  for (let render = 0; render < 3; render++) { forgetItemLevels(); await loadItemLevels(a, ids, before); }
  expect(before.reads.length).toBe(6);
  // After: the first render reads them; the next renders of any list on this build read nothing.
  forgetItemLevels();
  const after = memoryStore(privateFiles);
  const first = await loadItemLevels(a, ids, after);
  expect(after.reads.length).toBe(2);
  for (let render = 0; render < 2; render++) expect(await loadItemLevels(a, ids, after)).toEqual(first);
  expect(after.reads.length).toBe(2);
  // A wider list later reads only the ids it has not seen; an id already known (with or without a tooltip) is not read again.
  await loadItemLevels(a, [9, 25, 4000, 30], after);
  expect(after.reads.length).toBe(4);
  await loadItemLevels(a, [30, 4000], after);
  expect(after.reads.length).toBe(4);
  // Another build is its own entry.
  const other = memoryStore({ ...privateFiles, [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } });
  await loadItemLevels(a, ids, other);
  expect(other.reads.length).toBe(0);
});

test("#1923 a failed or broken levels read is not kept: the next render asks again", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const broken = memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: "x" });
  await loadItemLevels(a, [9], broken);
  await loadItemLevels(a, [9], broken);
  expect(broken.reads.length).toBe(4);
  const unreachable = { reads: [] as string[], read: async (path: string) => { unreachable.reads.push(path); return PRIVATE_UNREACHABLE; } };
  await loadItemLevels(a, [9], unreachable);
  await loadItemLevels(a, [9], unreachable);
  expect(unreachable.reads.length).toBe(2);
  // Once the store answers, the levels are read and kept.
  const good = memoryStore(privateFiles);
  expect((await loadItemLevels(a, [9], good)).has(9)).toBe(true);
  expect((await loadItemLevels(a, [9], good)).has(9)).toBe(true);
  expect(good.reads.length).toBe(2);
});

test("readItemLevels names the items it could not read, apart from those the files give no numbers for", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const unread = async (ids: number[], store: Parameters<typeof readItemLevels>[2]) => [...(await readItemLevels(a, ids, store)).unread];
  expect(await unread([9], null)).toEqual([9]);
  expect(await unread([9], { read: async () => PRIVATE_UNREACHABLE })).toEqual([9]);
  expect(await unread([9], memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: "x" }))).toEqual([9]);
  // One shard fails: only its items are named, and the rest keep their numbers.
  const files = memoryStore({ ...privateFiles, [`${FOLDER}/items.json`]: { ...itemIndex, shards: { ...itemIndex.shards, "4": { file: "items/4.json" } } } });
  const far = itemIndex.shardSize * 4;
  const part = await readItemLevels(a, [9, far], { read: async (path: string) => path.endsWith("/4.json") ? PRIVATE_UNREACHABLE : files.read(path) });
  expect([part.levels.has(9), [...part.unread]]).toEqual([true, [far]]);
  // A record that is not one is unread, also when the answer comes from the kept numbers.
  const bad = memoryStore({ ...privateFiles, [`${FOLDER}/items/0.json`]: { ...shard0, "9": { n: 1 } } });
  expect(await unread([9], bad)).toEqual([9]);
  expect(await unread([9], bad)).toEqual([9]);
  forgetItemLevels();
  // The files hold nothing for it: read, with no numbers.
  expect(await unread([9, 24], memoryStore(privateFiles))).toEqual([]);
});

test("a levels read says when a file it needed could not be read, and not when there is nothing to read", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const failed = async (files: Record<string, unknown>, ids = [9]) => { forgetItemLevels(); return (await readItemLevels(a, ids, memoryStore({ ...privateFiles, ...files }))).failed; };
  expect(await failed({ [`${FOLDER}/items/0.json`]: PRIVATE_UNREACHABLE })).toBe(true);
  expect(await failed({ [`${FOLDER}/items/0.json`]: "x" })).toBe(true);
  expect(await failed({ [`${FOLDER}/items.json`]: PRIVATE_UNREACHABLE })).toBe(true);
  expect(await failed({ [`${FOLDER}/items.json`]: "x" })).toBe(true);
  // A whole read, an item without a tooltip, no item files, another build's files.
  expect(await failed({}, [9, 4000])).toBe(false);
  expect(await failed({ [`${FOLDER}/items.json`]: null })).toBe(false);
  expect(await failed({ [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } })).toBe(false);
  expect((await readItemLevels(a, [9], null)).failed).toBe(false);
  // No manifest: a failure only where an asset URL is set.
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", "");
  expect((await readItemLevels(null, [9], null)).failed).toBe(false);
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", BASE);
  expect((await readItemLevels(null, [9], null)).failed).toBe(true);
});

test("a levels read tells one broken record from a missing or icon-only one, keeps the rest, and reads the repaired record", async () => {
  forgetItemLevels();
  const a = parseSiteManifest(siteManifest, BASE)!;
  const withRecords = (records: Record<string, unknown>) => memoryStore({ [`${FOLDER}/items.json`]: itemIndex, [`${FOLDER}/items/0.json`]: { ...shard0, ...records } });
  expect((await readItemLevels(a, [9, 30, 31], withRecords({ "30": { i: 135661 } }))).failed).toBe(false);
  forgetItemLevels();
  const other = { ...shard0["9"], n: "Mended Record" };
  const broken = await readItemLevels(a, [9, 40], withRecords({ "40": { ...other, n: 7 } }));
  expect(broken.failed).toBe(true);
  expect([...broken.levels.keys()]).toEqual([9]);
  const mended = await readItemLevels(a, [9, 40], withRecords({ "40": other }));
  expect(mended.failed).toBe(false);
  expect(mended.levels.get(40)?.name).toBe("Mended Record");
});

test("a stack size from a newer shard prints above the sell price; an older shard, or keys this reader does not know, still read", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  // A newer extractor's record: the stack size, and a key no reader knows yet (what a later shard may add).
  const newer = { ...shard0, "9": { ...shard0["9"], ss: 20, zz: [1] } };
  const read = await readItemTips(a, [9], memoryStore({ [`${FOLDER}/items.json`]: itemIndex, [`${FOLDER}/items/0.json`]: newer }));
  expect(read.degraded).toBe(false);
  const lines = read.tips.get(9)!.lines;
  expect(lines.slice(-2)).toEqual(["Stacks to 20", `Sell Price: ${tooltipMoney(shard0["9"].sp)}`]);
  // The shard the site reads today has no stack size: no line, and nothing marked unknown for it.
  const older = (await readItemTips(a, [9], memoryStore(privateFiles))).tips.get(9)!;
  expect(older.lines.some((l) => l.startsWith("Stacks to"))).toBe(false);
  expect(older.partial).toBe(false);
  // A stack of one prints nothing, as the game prints nothing.
  expect(itemTipText({ ...shard0["9"], ss: 1 }).lines.some((l) => l.startsWith("Stacks to"))).toBe(false);
});

test("an item the files give only an icon for reads as an icon, not a tooltip, and is no broken record", async () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const store = memoryStore({ [`${FOLDER}/items.json`]: itemIndex, [`${FOLDER}/items/0.json`]: { ...shard0, "30": { i: 135661 }, "31": { i: 0 } } });
  const read = await readItemTips(a, [9, 30, 31], store);
  expect(read).toMatchObject({ unreachable: false });
  expect([...read.tips.keys()]).toEqual([9]);
  expect(read.icons).toEqual(new Map([[9, `${BASE}/icons/132889.webp`], [30, `${BASE}/icons/135661.webp`]]));
  // 31's record is neither a tooltip nor an icon.
  expect(read.degraded).toBe(true);
  expect((await readItemTips(a, [30], store)).degraded).toBe(false);
});

test("the private bucket needs all four server-only variables, signs its reads, and keeps what it read", async () => {
  expect(privateStoreFromEnv({})).toBeNull();
  expect(privateStoreFromEnv({ GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "private" })).toBeNull();
  const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test/", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
  const fetcher = vi.fn(async (_input: Request) => Response.json(itemIndex));
  const store = privateStoreFromEnv(env, fetcher as unknown as typeof fetch)!;
  expect(await store.read(`${FOLDER}/items.json`)).toEqual(itemIndex);
  expect(await store.read(`${FOLDER}/items.json`)).toEqual(itemIndex);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const request = fetcher.mock.calls[0][0] as unknown as Request;
  expect(request.url).toBe(`https://r2.example.test/everloot-game-data/${FOLDER}/items.json`);
  expect(request.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=id\//);
  const failing = privateStoreFromEnv(env, vi.fn().mockRejectedValue(new Error("down")))!;
  expect(await failing.read(`${FOLDER}/other.json`)).toBe(PRIVATE_UNREACHABLE);
});

test("pages that ask for one private file while it is being read share that read and its one parse", async () => {
  const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
  const names = { schema: "everloot.item-names/1", build: { version: "1.60.1.70450" }, wiki: { name: "Warcraft Wiki", url: "https://warcraft.wiki.gg", licence: "CC-BY-SA-4.0" }, names: { "9": { n: "Hearthstone", q: 1 } } };
  const fetcher = vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return Response.json(names); });
  // Each page builds its own store, as the item page does; the file is the same.
  const reads = await Promise.all(Array.from({ length: 20 }, () => loadItemNames("1.60.1.70450", BASE, privateStoreFromEnv(env, fetcher as unknown as typeof fetch))));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(reads[0]).not.toBe(PRIVATE_UNREACHABLE);
  for (const read of reads) expect(read).toBe(reads[0]);
});

test("a names file is kept as its parsed names, not beside them as the file it was read from", async () => {
  v8.setFlagsFromString("--expose-gc");
  const gc = vm.runInNewContext("gc") as () => void;
  const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
  const files: Record<string, object | null> = { "item-names.json": structuredClone(namesFile), "spell-names.json": structuredClone(spellFile) };
  const read = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new WeakRef(v!)]));
  let calls = 0;
  // Hands each file over once and keeps no reference to it (a vi.fn would keep its results).
  const fetcher = async (request: Request) => {
    calls++;
    const name = request.url.slice(request.url.lastIndexOf("/") + 1);
    const body = files[name];
    files[name] = null;
    return Object.assign(new Response("{}"), { json: async () => body });
  };
  const store = () => privateStoreFromEnv(env, fetcher as unknown as typeof fetch);
  const items = await loadItemNames("1.60.1.70450", BASE, store());
  const spells = await readSpellNames("1.60.1.70450", BASE, store());
  expect((items as ItemNames).names.get(2589)?.name).toBe("Linen Cloth");
  expect(spells !== PRIVATE_UNREACHABLE && spells !== PRIVATE_MALFORMED && spells?.names.get(3275)).toBe("Linen Bandage");
  await new Promise((r) => setTimeout(r, 0));
  gc();
  expect(read["item-names.json"].deref()).toBeUndefined();
  expect(read["spell-names.json"].deref()).toBeUndefined();
  // The parsed names stay kept: the next page reads no file and gets the same names.
  expect(await loadItemNames("1.60.1.70450", BASE, store())).toBe(items);
  expect(await readSpellNames("1.60.1.70450", BASE, store())).toBe(spells);
  expect(calls).toBe(2);
});

test("a reader waits at most half of FETCH_TIMEOUT_MS on another page's read, then reads the file itself", async () => {
  vi.useFakeTimers();
  try {
    const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
    // A Worker drops the work of a request that was canceled: the first read never settles.
    const stuck = privateStoreFromEnv(env, vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch)!;
    void stuck.read(`${FOLDER}/items.json`);
    const fetcher = vi.fn(async () => Response.json(itemIndex));
    const read = privateStoreFromEnv(env, fetcher as unknown as typeof fetch)!.read(`${FOLDER}/items.json`);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2);
    expect(await read).toEqual(itemIndex);
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test("a file that is not there is null; a bucket that cannot be read (an error, a timeout, a 5xx) says so", async () => {
  const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
  const answer = (status: number) => privateStoreFromEnv(env, vi.fn(async () => new Response("<Error/>", { status })) as unknown as typeof fetch)!;
  expect(await answer(404).read(`${FOLDER}/missing.json`)).toBeNull();
  expect(await answer(503).read(`${FOLDER}/busy.json`)).toBe(PRIVATE_UNREACHABLE);
  expect(await answer(403).read(`${FOLDER}/denied.json`)).toBe(PRIVATE_UNREACHABLE);
  const slow = privateStoreFromEnv(env, vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")))!;
  expect(await slow.read(`${FOLDER}/slow.json`)).toBe(PRIVATE_UNREACHABLE);
  // The item names say which: no file is no names; an unread bucket is a render that is missing them.
  const down = { read: async () => PRIVATE_UNREACHABLE };
  expect(await loadItemNames("1.60.1.70450", BASE, down)).toBe(PRIVATE_UNREACHABLE);
  expect(await loadItemNames("1.60.1.70450", BASE, memoryStore({}))).toBeNull();
});

test("an item tooltip reads like the game's and marks the stat amounts the tables do not give", () => {
  const text = itemTipText(shard0["25"]);
  expect(text.lines).toEqual(["Binds when equipped", "Unique", "One-Hand · Sword", "[?] - [?] Damage · Speed 1.90", "([?] damage per second)", "+[?] Stamina", "+[?] Strength", "Requires Level 5", "Item Level 2", '"Old."', "Sell Price: 7c"]);
  expect(text.partial).toBe(true);
  expect(itemTipText(shard0["9"]).partial).toBe(false);
  // A stat kind without a word is left out, not printed as "unknown stat 51".
  const odd = itemTipText({ ...shard0["9"], st: [51] });
  expect(odd.lines.join(" ")).not.toContain("unknown");
  expect(odd.partial).toBe(false);
  expect(qualityColor(3)).toMatch(/^#/);
  expect(itemTip(shard0["9"], { base: BASE, version: "v", label: "l" }).color).toBe(qualityColor(1));
});

test("a bag's tooltip prints its slot count from the game files' bag table in place of the bare Bag line", () => {
  const [id, bag] = Object.entries(CLIENT_BAGS.bags).find(([, b]) => b.subclass === 0)!;
  const record = { ...shard0["9"], n: "A bag", s: 18, c: 1, sc: 0 };
  expect(itemTipText(record).lines).toContain("Bag");
  const lines = itemTip(record, { base: BASE, version: "v", label: "l" }, Number(id)).lines;
  expect(lines).toContain(`${bag.slots} Slot Bag`);
  expect(lines).not.toContain("Bag");
  // An item the bag table does not list keeps its lines.
  expect(itemTip(shard0["9"], { base: BASE, version: "v", label: "l" }, 9).lines).toEqual(itemTipText(shard0["9"]).lines);
});

test("every placeholder kind comes with its reason in plain words, once", () => {
  expect(itemTipText(shard0["25"]).why).toEqual([WHY.stats, WHY.damage]);
  expect(itemTipText(shard0["9"]).why).toEqual([]);
  expect(itemTipText({ ...shard0["9"], c: 4, sc: 1, s: 20 }).why).toEqual([WHY.armor]);
  expect(tipLines(itemTipText(shard0["25"])).slice(-2)).toEqual([WHY.stats, WHY.damage]);
  for (const line of Object.values(WHY)) expect(line).toMatch(/^\[\?\] .+: .+\.$/);
});

test("the set, the Unique-Equipped category, the restrictions and the effects print where the game prints them", () => {
  const helm = {
    ...shard0["9"], c: 4, sc: 4, s: 1, r: 60, l: 66, u: 1, t: "Shiny.",
    is: { id: 1, n: "Synthetic Battlegear" }, lc: "Unique-Equipped: Synthetic Signet (1)",
    cr: ["Classes: Warrior"], rq: ["Requires Synthetic Guild - Honored"], fx: ["Equip: Synthetic effect.", "Use: Restores [?] health."],
  };
  const text = itemTipText(helm);
  expect(text.lines).toEqual([
    "Unique-Equipped: Synthetic Signet (1)", "Head · Plate", "[?] Armor", "Classes: Warrior", "Requires Level 60", "Requires Synthetic Guild - Honored",
    "Item Level 66", "Equip: Synthetic effect.", "Use: Restores [?] health.", "Set: Synthetic Battlegear", '"Shiny."', "Sell Price: 13c",
  ]);
  expect(text.why).toEqual([WHY.armor, WHY.effect]);
  // A requirement the files do not name is marked and explained; so is a set without a name.
  expect(itemTipText({ ...helm, rq: ["Requires PvP rank [?]"], is: { id: 2, n: null } }).why).toEqual([WHY.armor, WHY.restriction, WHY.effect, WHY.set]);
});

test("a record from an older shard says its restrictions, set and effects are not known, rather than that it has none", () => {
  const older = { ...shard0["9"], cr: undefined, rq: undefined, fx: undefined };
  const text = itemTipText(older);
  expect(text.lines).toEqual(expect.arrayContaining(["Restrictions: [?]", "Set: [?]", "Equip and Use: [?]"]));
  expect(text.why).toEqual([WHY.older]);
  expect(text.partial).toBe(true);
  // An empty list from a newer shard is "none": no placeholder.
  expect(itemTipText(shard0["9"]).lines.join(" ")).not.toContain("[?]");
});

test("a weapon with no stats still marks its damage, and worn armor its armor value, as not in the tables", () => {
  const plain = itemTipText({ ...shard0["25"], st: [], b: 0, u: 0, r: 1, t: undefined });
  expect(plain.lines).toEqual(["One-Hand · Sword", "[?] - [?] Damage · Speed 1.90", "([?] damage per second)", "Item Level 2", "Sell Price: 7c"]);
  expect(plain.partial).toBe(true);
  const chest = { ...shard0["9"], c: 4, sc: 1, s: 20 };
  expect(itemTipText(chest).lines.slice(0, 2)).toEqual(["Chest · Cloth", "[?] Armor"]);
  expect(itemTipText(chest).partial).toBe(true);
  // A shirt, a ring (armor subclass 0) and a libram carry no armor line, and nothing else gets a damage line.
  for (const r of [{ ...chest, s: 4 }, { ...chest, sc: 0, s: 11 }, { ...chest, sc: 7, s: 28 }, { ...shard0["9"], d: 1500 }]) {
    expect(itemTipText(r).lines.join(" ")).not.toMatch(/Armor|Damage|damage per second/);
  }
});

test("the raid builder's icons match the buff table: trees by name, not position, and families by their spells", () => {
  const art = raidArt(parseSiteManifest(siteManifest, BASE), TABLES[CURRENT_BUILD])!;
  expect(art.classes).toEqual({ warrior: `${BASE}/icons/6001.webp` });
  // The table lists Arms, Fury, Protection; the manifest had Fury first.
  expect(art.trees.warrior).toEqual([`${BASE}/icons/6002.webp`, `${BASE}/icons/6003.webp`, null]);
  expect(art.families["battle-shout"]).toBe(`${BASE}/icons/8001.webp`);
  expect(art.families["demoralizing-shout"]).toBeUndefined();
});

test("class and profession icons come in the game's order, only the professions the site names", () => {
  const icons = classAndProfessionIcons(parseSiteManifest(siteManifest, BASE));
  expect(icons.classes.map((c) => c.key)).toEqual(["warrior"]);
  expect(icons.professions.map((p) => p.key)).toEqual(["Alchemy"]);
});

test("map pictures land on the stitched map; held-back zones wait for spoilers, the continent picture does not", () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  const off = continentArt(a, 0, false)!;
  expect(off.continent?.uiMapId).toBe(13);
  expect(off.zones.map((z) => z.uiMapId).sort()).toEqual([1426, 1429]);
  // World y runs west and x north; the stitched map is x east, y south.
  expect(off.zones.find((z) => z.uiMapId === 1429)).toMatchObject({ x: -1000, y: -500, width: 1000, height: 1000, smallUrl: `${BASE}/maps/1429-small.webp` });
  const on = continentArt(a, 0, true)!;
  expect(on.continent?.uiMapId).toBe(13);
  expect(on.zones.map((z) => z.uiMapId).sort()).toEqual([1426, 1429, 2548]);
  expect(continentArt(a, 1, true)).toBeNull();
});

const frame: Box = { x: -4000, y: -4000, width: 8000, height: 8000 };
const at = (zoom: number, cx: number, cy: number): [Camera, Box] => [{ zoom, cx, cy }, cameraBox(frame, { zoom, cx, cy })];

test("the map legend's icons come by category, only the categories the upload has pieces for", () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  expect(poiIcons(a)).toEqual({ dungeon: `${BASE}/poi/Dungeon.webp`, flight: `${BASE}/poi/TaxiNode_Neutral.webp` });
  expect(poiIcons(null)).toEqual({});
  // A piece under a name that is not a legend category is ignored.
  expect(poiIcons(parseSiteManifest({ ...siteManifest, poi: { boats: { file: "poi/Boat.webp", width: 32, height: 32 } } }, BASE))).toEqual({});
});

test("with a continent picture, a zone's own picture shows only when zoomed in over it, one zone at a time", () => {
  const art = continentArt(parseSiteManifest(siteManifest, BASE)!, 0, false)!;
  expect(zoneArtShown(art, ...at(1, -500, 0))).toEqual([]);
  expect(zoneArtShown(art, ...at(ZONE_ART_ZOOM - 0.25, -500, 0))).toEqual([]);
  expect(zoneArtShown(art, ...at(ZONE_ART_ZOOM, -500, 0)).map((z) => [z.uiMapId, z.url])).toEqual([[1429, `${BASE}/maps/1429.webp`]]);
  // Between two zones, over neither: nothing, rather than a quilt of both.
  expect(zoneArtShown(art, ...at(ZONE_ART_ZOOM, 2000, -2000))).toEqual([]);
});

test("without one, only the zones in view are drawn, from their small copies until zoomed in", () => {
  const art = { ...continentArt(parseSiteManifest(siteManifest, BASE)!, 0, false)!, continent: null };
  // Zoomed out, both zones are in view: small copies.
  expect(zoneArtShown(art, ...at(1, 0, 0)).map((z) => z.url)).toEqual([`${BASE}/maps/1429-small.webp`, `${BASE}/maps/1426-small.webp`]);
  // Zoomed in over Elwynn: only Elwynn, at full size; Dun Morogh is out of view and not drawn.
  expect(zoneArtShown(art, ...at(ZONE_ART_ZOOM * 2, -500, 0)).map((z) => z.url)).toEqual([`${BASE}/maps/1429.webp`]);
  // An upload without small copies falls back to the full picture.
  const noSmall = { ...art, zones: art.zones.map((z) => ({ ...z, smallUrl: null })) };
  expect(zoneArtShown(noSmall, ...at(1, 0, 0)).map((z) => z.url)).toEqual([`${BASE}/maps/1429.webp`, `${BASE}/maps/1426.webp`]);
});

test("loading screens: banners for original maps, a later map's picture only with spoilers", () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  expect(loadingArt(a, BANNER_MAP.raid)).toEqual({
    mapId: 409, name: "Molten Core", kind: "raid", heldBack: false, url: `${BASE}/loading/9409.webp`, width: 1600,
    small: { url: `${BASE}/loading/9409-small.webp`, width: 640 },
  });
  expect(loadingArt(a, 2789)).toBeNull();
  expect(loadingArt(a, 2789, true)?.name).toBe("The Tainted Scar");
  expect(loadingArt(a, 9999, true)).toBeNull();
  // Thumbnails for dungeons and raids by name, small copies, never a continent; the held-back raid waits for spoilers.
  expect(instanceThumbs(a, false)).toEqual({
    Deadmines: `${BASE}/loading/9036-small.webp`, "Scarlet Monastery": `${BASE}/loading/9189-small.webp`, "Molten Core": `${BASE}/loading/9409-small.webp`,
    "Onyxia's Lair": `${BASE}/loading/9249-small.webp`,
  });
  expect(loadingArt(a, BANNER_MAP.lore)?.name).toBe("Scarlet Monastery");
  expect(instanceThumbs(a, true)["The Tainted Scar"]).toBe(`${BASE}/loading/9789-small.webp`);
});

test("the launch banner needs the game's own logo: without it there is no banner and nothing in its place", () => {
  const a = parseSiteManifest(siteManifest, BASE)!;
  expect(launchArt(a)).toEqual({
    logo: { url: `${BASE}/logo/logo-wow-forever-2x.webp`, width: 640, height: 640 },
    background: loadingArt(a, BANNER_MAP.home), version: "1.60.1.70450", label: "found in game files, unconfirmed",
  });
  expect(launchArt(parseSiteManifest({ ...siteManifest, logo: null }, BASE))).toBeNull();
  // A logo with no loading screen still makes a banner, on the plain panel.
  const rest = Object.fromEntries(Object.entries(siteManifest.loadingScreens).filter(([id]) => id !== "249"));
  expect(launchArt(parseSiteManifest({ ...siteManifest, loadingScreens: rest }, BASE))?.background).toBeNull();
});

test("race and faction emblems by the names the site writes, one icon per race", () => {
  const { races, factions } = emblems(parseSiteManifest(siteManifest, BASE));
  expect(races).toEqual(new Map([["Human", `${BASE}/emblems/raceicon128-human-female.webp`], ["Night Elf", `${BASE}/emblems/raceicon128-nightelf-male.webp`]]));
  expect(factions).toEqual(new Map([["Alliance", `${BASE}/emblems/AllianceEmblem.webp`], ["Horde", `${BASE}/emblems/HordeEmblem.webp`]]));
});

test("the raid builder's buffs carry their tooltip, with the build label", () => {
  const art = raidArt(parseSiteManifest(siteManifest, BASE), TABLES[CURRENT_BUILD])!;
  expect(art.familyTips["battle-shout"]).toEqual({
    name: "Battle Shout", icon: `${BASE}/icons/8001.webp`, text: "Raises attack power by 20 for 2 min.", partial: false,
    label: "found in game files, unconfirmed · build 1.60.1.70450",
  });
  expect(Object.keys(art.familyTips)).toEqual(["battle-shout"]);
});

test("a credit line names what the page shows", () => {
  expect(creditWhat("icons", false, "loading screen art")).toBe("Icons and loading screen art");
  expect(creditWhat("icons", "tooltip text", "loading screen art")).toBe("Icons, tooltip text and loading screen art");
  expect(creditWhat(null, "loading screen art")).toBe("Loading screen art");
});

const namesFile = {
  schema: "everloot.item-names/1", build: { version: "1.60.1.70450" },
  wiki: { name: "Warcraft Wiki (Internet Archive dump, 2023-11-13)", url: "https://warcraft.wiki.gg", licence: "CC-BY-SA-4.0" },
  count: 2, names: { 2589: { n: "Linen Cloth", q: 1, w: "Linen_Cloth" }, 19019: { n: "Thunderfury, Blessed Blade of the Windseeker", q: 5, w: "Thunderfury,_Blessed_Blade_of_the_Windseeker" } },
};

test("the shown item names come from one private file for the client layer's build, with colour and wiki link", async () => {
  const store = memoryStore({ [`${FOLDER}/item-names.json`]: namesFile });
  const names = await loadItemNames("1.60.1.70450", BASE, store) as ItemNames | null;
  expect(store.reads).toEqual([`${FOLDER}/item-names.json`]);
  expect(names?.wiki).toEqual({ name: namesFile.wiki.name, url: "https://warcraft.wiki.gg" });
  expect(names?.names.get(19019)).toEqual({ name: "Thunderfury, Blessed Blade of the Windseeker", color: qualityColor(5), quality: 5, wikiPage: "https://warcraft.wiki.gg/wiki/Thunderfury,_Blessed_Blade_of_the_Windseeker", source: "wiki" });
  expect(names?.names.has(9)).toBe(false);
});

test("every id shows; a name without a wiki page is the game files' alone, and one without a quality is drawn common but claims none", async () => {
  const file = { ...namesFile, count: 4, names: { ...namesFile.names, 191666: { n: "Skeletal Steed", q: 4 }, 883: { n: "Deprecated Fire Eyed Skull", w: "Deprecated_Fire_Eyed_Skull" } } };
  const names = await loadItemNames("1.60.1.70450", BASE, memoryStore({ [`${FOLDER}/item-names.json`]: file })) as ItemNames | null;
  expect([...names!.names.keys()].sort((a, b) => a - b)).toEqual([883, 2589, 19019, 191666]);
  expect(names!.names.get(191666)).toEqual({ name: "Skeletal Steed", color: qualityColor(4), quality: 4, wikiPage: null, source: "files" });
  // Only the wiki names it (no ItemSparse row, as Eye of Rend 12587): no quality to give the pages, which then say none.
  expect(names!.names.get(883)).toEqual({ name: "Deprecated Fire Eyed Skull", color: qualityColor(1), wikiPage: "https://warcraft.wiki.gg/wiki/Deprecated_Fire_Eyed_Skull", source: "wiki" });
});

test("without the file, the bucket or the asset URL, or with a file for another build or of another kind, no names show", async () => {
  const store = (file: unknown) => memoryStore({ [`${FOLDER}/item-names.json`]: file });
  expect(await loadItemNames("1.60.1.70450", BASE, memoryStore({}))).toBeNull();
  expect(await loadItemNames("1.60.1.70450", BASE, null)).toBeNull();
  expect(await loadItemNames("1.60.1.70450", null, store(namesFile))).toBeNull();
  expect(await loadItemNames("1.60.1.99999", BASE, store(namesFile))).toBeNull();
  expect(await loadItemNames("1.60.1.70450", BASE, store({ ...namesFile, schema: "everloot.item-names/2" }))).toBeNull();
  // A wiki source under another licence, or a link that is not a page title, makes the whole file unusable.
  expect(await loadItemNames("1.60.1.70450", BASE, store({ ...namesFile, wiki: { ...namesFile.wiki, licence: "CC-BY-NC" } }))).toBeNull();
  expect(await loadItemNames("1.60.1.70450", BASE, store({ ...namesFile, names: { 1: { n: "X", q: 1, w: "\"><script>" } } }))).toBeNull();
});

test("the names file's hand check refuses every file the zod schema it replaced refused, and the page treats it as unreadable", async () => {
  // The schema the reader used before, kept here as the reference.
  const zodSchema = z.object({
    schema: z.literal("everloot.item-names/1"),
    build: z.object({ version: z.string() }),
    wiki: z.object({ name: z.string(), url: z.string().regex(/^https:\/\//), licence: z.literal("CC-BY-SA-4.0") }),
    names: z.record(z.string().regex(/^\d+$/), z.object({ n: z.string().min(1), q: z.number().int().optional(), w: z.string().regex(/^[^\s"<>]+$/).optional() })),
  });
  const entry = (e: unknown) => ({ ...namesFile, names: { 2589: e } });
  const bad: unknown[] = [
    null, [], "names", 1, [namesFile],
    { ...namesFile, schema: undefined }, { ...namesFile, schema: "everloot.item-names/2" },
    { ...namesFile, build: undefined }, { ...namesFile, build: [] }, { ...namesFile, build: { version: 70450 } },
    { ...namesFile, wiki: undefined }, { ...namesFile, wiki: { ...namesFile.wiki, name: null } }, { ...namesFile, wiki: { ...namesFile.wiki, url: "http://warcraft.wiki.gg" } },
    { ...namesFile, wiki: { ...namesFile.wiki, licence: "CC-BY-NC" } },
    { ...namesFile, names: undefined }, { ...namesFile, names: [] }, { ...namesFile, names: null }, { ...namesFile, names: { x1: { n: "X" } } }, { ...namesFile, names: { "-1": { n: "X" } } },
    entry(null), entry([]), entry("Linen Cloth"), entry({}), entry({ n: "" }), entry({ n: 5 }), entry({ n: "X", q: 1.5 }), entry({ n: "X", q: "1" }), entry({ n: "X", q: null }),
    entry({ n: "X", q: 2 ** 53 }), entry({ n: "X", w: "" }), entry({ n: "X", w: "a b" }), entry({ n: "X", w: "a<b" }), entry({ n: "X", w: null }), entry({ n: "X", w: 3 }),
  ];
  const good: unknown[] = [namesFile, { ...namesFile, names: {} }, entry({ n: "X" }), entry({ n: "X", q: 0, extra: true }), { ...namesFile, wiki: { ...namesFile.wiki, more: 1 } }];
  for (const file of [...bad, ...good]) {
    const raw = JSON.parse(JSON.stringify(file) ?? "null");
    expect(isItemNamesFile(raw), JSON.stringify(file)).toBe(zodSchema.safeParse(raw).success);
  }
  for (const file of bad) {
    const raw = JSON.parse(JSON.stringify(file) ?? "null");
    if (raw !== null) expect(await loadItemNames("1.60.1.70450", BASE, memoryStore({ [`${FOLDER}/item-names.json`]: raw })), JSON.stringify(file)).toBeNull();
  }
  expect(good.every((file) => isItemNamesFile(file))).toBe(true);
});

const questFile = {
  schema: "everloot.quest-names/1", build: { version: "1.60.1.70450" }, wiki: namesFile.wiki,
  count: 2, names: { 176: { n: "Wanted: Hogger", w: "Wanted:_Hogger" }, 65593: { n: "Hearts of the Lovers", w: "Hearts_of_the_Lovers" } },
};
const setFile = { schema: "everloot.item-set-names/1", build: { version: "1.60.1.70450" }, count: 2, names: { 1: "The Gladiator", 1570: "Twilight Invoker's Vestments" } };
const spellFile = { schema: "everloot.spell-names/1", build: { version: "1.60.1.70450" }, count: 3, names: { 3275: "Linen Bandage", 16633: "Create Item Visual (DND)", 1316597: "Stock Crate" } };

test("the card's spell name reader distinguishes failed reads and rejects malformed or wrong-build catalogs", async () => {
  expect(await readSpellNames("1.60.1.70450", BASE, { read: async () => PRIVATE_UNREACHABLE })).toBe(PRIVATE_UNREACHABLE);
  for (const file of [null, { ...spellFile, build: { version: "other" } }]) {
    expect(await readSpellNames("1.60.1.70450", BASE, { read: async () => file })).toBeNull();
  }
  for (const file of [{}, "broken", { ...spellFile, names: { 10: null } }]) {
    expect(await readSpellNames("1.60.1.70450", BASE, { read: async () => file })).toBe(PRIVATE_MALFORMED);
  }
  expect(await readSpellNames("1.60.1.70450", BASE, null)).toBeNull();
  const read = await readSpellNames("1.60.1.70450", BASE, memoryStore({ [`${FOLDER}/spell-names.json`]: spellFile }));
  expect(read !== PRIVATE_UNREACHABLE && read !== PRIVATE_MALFORMED && read?.names.get(3275)).toBe("Linen Bandage");
});

test("quest titles, set names and spell names each come from their own private file, every id the file names", async () => {
  const store = memoryStore({ [`${FOLDER}/quest-names.json`]: questFile, [`${FOLDER}/item-set-names.json`]: setFile, [`${FOLDER}/spell-names.json`]: spellFile });
  const quests = await loadQuestNames("1.60.1.70450", BASE, store);
  expect(quests?.wiki).toEqual({ name: namesFile.wiki.name, url: "https://warcraft.wiki.gg" });
  expect([...quests!.names]).toEqual([
    [176, { name: "Wanted: Hogger", wikiPage: "https://warcraft.wiki.gg/wiki/Wanted:_Hogger" }],
    [65593, { name: "Hearts of the Lovers", wikiPage: "https://warcraft.wiki.gg/wiki/Hearts_of_the_Lovers" }],
  ]);
  expect([...(await loadItemSetNames("1.60.1.70450", BASE, store))!.names]).toEqual([[1, "The Gladiator"], [1570, "Twilight Invoker's Vestments"]]);
  expect([...(await loadSpellNames("1.60.1.70450", BASE, store))!.names]).toEqual([[3275, "Linen Bandage"], [16633, "Create Item Visual (DND)"], [1316597, "Stock Crate"]]);
  expect(store.reads).toEqual([`${FOLDER}/quest-names.json`, `${FOLDER}/item-set-names.json`, `${FOLDER}/spell-names.json`]);
});

test("without a file, for another build, or with one file's content under another's name, no names show", async () => {
  expect(await loadQuestNames("1.60.1.70450", BASE, memoryStore({}))).toBeNull();
  expect(await loadQuestNames("1.60.1.99999", BASE, memoryStore({ [`${FOLDER}/quest-names.json`]: questFile }))).toBeNull();
  expect(await loadQuestNames("1.60.1.70450", BASE, memoryStore({ [`${FOLDER}/quest-names.json`]: { ...questFile, wiki: { ...questFile.wiki, licence: "CC-BY-NC" } } }))).toBeNull();
  expect(await loadSpellNames("1.60.1.70450", BASE, memoryStore({ [`${FOLDER}/spell-names.json`]: setFile }))).toBeNull();
  expect(await loadItemSetNames("1.60.1.70450", BASE, null)).toBeNull();
});

test("quest titles that could not be read are PRIVATE_UNREACHABLE to readQuestNames and nothing to loadQuestNames", async () => {
  const down = { read: async () => PRIVATE_UNREACHABLE };
  expect(await readQuestNames("1.60.1.70450", BASE, down)).toBe(PRIVATE_UNREACHABLE);
  expect(await loadQuestNames("1.60.1.70450", BASE, down)).toBeNull();
  expect(await readQuestNames("1.60.1.70450", BASE, memoryStore({}))).toBeNull();
});

test("a relation target takes its name from the loaded files, and says whether the wiki or the game files gave it", () => {
  const of = gameNameFor({
    quests: { version: "v", wiki: { name: "w", url: "u" }, names: new Map([[176, { name: "Wanted: Hogger", wikiPage: "p" }]]) },
    spells: { version: "v", names: new Map([[3275, "Linen Bandage"]]) },
  });
  expect(of("quest", 176)).toEqual({ name: "Wanted: Hogger", source: "wiki" });
  expect(of("spell", 3275)).toEqual({ name: "Linen Bandage", source: "files" });
  expect(of("item_set", 1)).toBeUndefined();
  expect(of("item", 176)).toBeUndefined();
});


test("manifest reads share one fetch and reuse the same Maps until expiry, separately for each URL", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn(async () => Response.json(siteManifest));
    const values = await Promise.all(Array.from({ length: 8 }, () => loadSiteAssets(BASE, fetcher)));
    expect(fetcher).toHaveBeenCalledTimes(1);
    const expected = parseSiteManifest(siteManifest, BASE);
    for (const value of values) {
      expect(value).toBe(values[0]);
      expect(value).toEqual(expected);
    }
    expect(await loadSiteAssets(BASE, fetcher)).toBe(values[0]);
    const other = await loadSiteAssets(`${BASE}-other`, fetcher);
    expect(other?.classes.get("warrior")?.icon).toContain(`${BASE}-other/`);
    await vi.advanceTimersByTimeAsync(3600_000);
    const refreshed = await loadSiteAssets(BASE, fetcher);
    expect(refreshed).toEqual(expected);
    expect(refreshed).not.toBe(values[0]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

test("a manifest read whose request has ended never settles: a second page answers within the fetch timeout, and the next one starts afresh", async () => {
  vi.useFakeTimers();
  try {
    void loadSiteAssets(BASE, vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch);
    const fetcher = vi.fn(async () => Response.json(siteManifest));
    const waiting = answered(Promise.all(Array.from({ length: 5 }, () => loadSiteAssets(BASE, fetcher))));
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS);
    expect(waiting.value?.map((a) => a?.version)).toEqual(Array(5).fill("1.60.1.70450"));
    // The five share the one read that replaced the dead one, and its value is kept for the pages after them.
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await loadSiteAssets(BASE, fetcher)).toBe(waiting.value![0]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test("when every manifest read hangs, a waiting page still gets the no-assets answer at the fetch timeout, and no dead read is left", async () => {
  vi.useFakeTimers();
  try {
    // The fake timers do not drive AbortSignal.timeout.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException("timed out", "TimeoutError")), ms); return c.signal; });
    const dead = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    void loadSiteAssets(BASE, dead);
    const hang = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    const waiting = answered(Promise.all([1, 2, 3].map(() => loadSiteAssets(BASE, hang as unknown as typeof fetch))));
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
    expect(waiting.value).toEqual([null, null, null]);
    const fetcher = vi.fn(async () => Response.json(siteManifest));
    expect((await loadSiteAssets(BASE, fetcher))?.version).toBe("1.60.1.70450");
  } finally {
    vi.mocked(AbortSignal.timeout).mockRestore();
    vi.useRealTimers();
  }
});

test("a shared manifest read that rejects: the page reads the manifest itself", async () => {
  pendingSiteAssets.set(BASE, shared(Promise.reject(new Error("its request has ended"))));
  const fetcher = vi.fn(async () => Response.json(siteManifest));
  const value = await loadSiteAssets(BASE, fetcher);
  expect(value?.version).toBe("1.60.1.70450");
  expect(await loadSiteAssets(BASE, fetcher)).toBe(value);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a shared private read that rejects: the page reads the file itself, and the next one gets the kept value", async () => {
  const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
  privateReads.set(`https://r2.example.test/everloot-game-data/${FOLDER}/items.json`, shared(Promise.reject(new Error("its request has ended"))));
  const fetcher = vi.fn(async () => Response.json(itemIndex));
  const store = privateStoreFromEnv(env, fetcher as unknown as typeof fetch)!;
  expect(await store.read(`${FOLDER}/items.json`)).toEqual(itemIndex);
  expect(await store.read(`${FOLDER}/items.json`)).toEqual(itemIndex);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a private read that never settles holds up only the pages that arrive while it could still answer", async () => {
  vi.useFakeTimers();
  try {
    const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
    void privateStoreFromEnv(env, vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch)!.read(`${FOLDER}/items.json`);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS * 4);
    const late = privateStoreFromEnv(env, vi.fn(async () => Response.json(itemIndex)) as unknown as typeof fetch)!.read(`${FOLDER}/items.json`);
    await vi.advanceTimersByTimeAsync(10);
    expect(await late).toEqual(itemIndex);
  } finally {
    vi.useRealTimers();
  }
});

test("a replacement manifest read that never settles, not even on its signal: the page answers at the fetch timeout and the read leaves the map", async () => {
  vi.useFakeTimers();
  try {
    const dead = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    void loadSiteAssets(BASE, dead);
    const waiting = answered(loadSiteAssets(BASE, dead));
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
    expect(dead).toHaveBeenCalledTimes(2);
    expect(waiting.value).toBeNull();
    expect(pendingSiteAssets.has(BASE)).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test("a manifest read that finishes after a later one answers its own page and does not replace the later copy", async () => {
  vi.useFakeTimers();
  try {
    let finish!: (r: Response) => void;
    const old = loadSiteAssets(BASE, vi.fn(() => new Promise<Response>((r) => { finish = r; })) as unknown as typeof fetch);
    const next = loadSiteAssets(BASE, vi.fn(async () => Response.json(siteManifest)));
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    const found = await next;
    finish(Response.json({ ...siteManifest, build: { ...siteManifest.build, version: "1.60.1.70000" } }));
    expect((await old)?.version).toBe("1.60.1.70000");
    expect(await loadSiteAssets(BASE, vi.fn())).toBe(found);
  } finally {
    vi.useRealTimers();
  }
});

describe("the private store's reads, when others wait on them", () => {
  const env = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };
  const path = `${FOLDER}/items.json`, key = `https://r2.example.test/everloot-game-data/${path}`;
  /** A store whose bucket answers when `finish` is called. */
  const held = (edge: EdgeCacheStore | null = null) => {
    let finish!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((r) => { finish = r; }));
    return { fetcher, store: privateStoreFromEnv(env, fetcher as unknown as typeof fetch, edge)!, finish: (body: unknown, status = 200) => finish(Response.json(body, { status })) };
  };
  // Signing is real, so only the clock and the timeouts are fake.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] }); });
  afterEach(() => { vi.useRealTimers(); });
  const called = (f: { mock: { calls: unknown[] } }) => vi.waitFor(() => expect(f.mock.calls).toHaveLength(1));

  test("a replacement read that never settles: the page answers at the fetch timeout, and the next one starts afresh", async () => {
    const first = held(), second = held();
    void first.store.read(path);
    const waiting = answered(second.store.read(path));
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    await called(second.fetcher);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2);
    expect(waiting.value).toBe(PRIVATE_UNREACHABLE);
    expect(privateReads.has(key)).toBe(false);
    const third = held(), fresh = third.store.read(path);
    await called(third.fetcher);
    third.finish(itemIndex);
    expect(await fresh).toEqual(itemIndex);
  });

  test("a slow read that is still alive answers the pages that stopped waiting on it", async () => {
    const first = held(), second = held();
    const slow = first.store.read(path);
    const waiting = answered(second.store.read(path));
    await called(first.fetcher);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    first.finish(itemIndex);
    expect(await slow).toEqual(itemIndex);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2);
    expect(waiting.value).toEqual(itemIndex);
  });

  test("a read that finishes after a later one does not replace the later copy, here or in the shared cache; a later failure does not either", async () => {
    const put = vi.fn(async (_key: unknown, _copy: Response) => {});
    const edge = { match: async () => undefined, put } as unknown as EdgeCacheStore;
    const first = held(edge), second = held(edge);
    const old = first.store.read(path);
    await called(first.fetcher);
    const next = second.store.read(path);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    await called(second.fetcher);
    second.finish(itemIndex);
    const found = await next;
    first.finish({ ...itemIndex, older: true });
    expect(await old).toEqual({ ...itemIndex, older: true });
    expect(await second.store.read(path)).toBe(found);
    expect(put).toHaveBeenCalledTimes(1);

    forgetPrivateReads();
    const good = held(), bad = held();
    const goodRead = good.store.read(path);
    await called(good.fetcher);
    const badRead = bad.store.read(path);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    await called(bad.fetcher);
    good.finish(itemIndex);
    const kept = await goodRead;
    bad.finish({}, 503);
    expect(await badRead).toBe(kept);
    expect(await bad.store.read(path)).toBe(kept);
  });

  /** A shared cache that keeps copies; the first write of `slow` waits for `release`. */
  const slowEdge = (slow: string) => {
    const copies = new Map<string, Response>();
    let release!: () => void;
    let held: Promise<void> | null = new Promise<void>((r) => { release = r; });
    const isSlow = (url: string) => new URL(url).pathname.endsWith(slow);
    const writes: string[] = [];
    const put = async (req: Request, copy: Response) => {
      const wait = isSlow(req.url) ? held : null;
      if (isSlow(req.url)) { held = null; writes.push(req.url); }
      if (wait) await wait;
      copies.set(req.url, copy.clone());
    };
    const edge = { match: async (req: Request) => copies.get(req.url)?.clone(), put } as unknown as EdgeCacheStore;
    const text = async (is: (url: string) => boolean) => { const url = [...copies.keys()].find(is); return url ? copies.get(url)!.clone().text() : null; };
    return { edge, writes, release, copy: () => text(isSlow), broken: () => text((url) => decodeURIComponent(new URL(url).pathname).endsWith(`${slow}#broken`)) };
  };

  test("a shard found broken while its shared copy is still being written does not stay shared", async () => {
    const slow = slowEdge("/items/0.json"), broken = { 9: { malformed: true } };
    const fetcher = vi.fn(async (req: Request) => Response.json(new URL(req.url).pathname.endsWith("/items.json") ? itemIndex : broken));
    const store = privateStoreFromEnv(env, fetcher as unknown as typeof fetch, slow.edge)!;
    const assets = parseSiteManifest(siteManifest, BASE);
    const first = readItemTips(assets, [9], store);
    await vi.waitFor(() => expect(slow.writes).toHaveLength(1));
    // This page has the file from the kept copy, finds the broken record and marks it before the shared copy exists.
    expect((await readItemTips(assets, [9], store)).degraded).toBe(true);
    expect(await slow.copy()).toBeNull();
    slow.release();
    expect((await first).degraded).toBe(true);
    expect(await slow.copy()).toBe("null");
    expect(JSON.parse((await slow.broken())!)).toMatchObject({ text: JSON.stringify(broken) });
  });

  test("a shared copy whose write ends after a later read kept a newer file does not stay shared", async () => {
    const slow = slowEdge("/items.json"), first = held(slow.edge), second = held(slow.edge);
    const old = first.store.read(path);
    await called(first.fetcher);
    const next = second.store.read(path);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    await called(second.fetcher);
    first.finish({ ...itemIndex, older: true });
    await vi.waitFor(() => expect(slow.writes).toHaveLength(1));
    second.finish(itemIndex);
    expect(await next).toEqual(itemIndex);
    expect(JSON.parse((await slow.copy())!)).toEqual(itemIndex);
    slow.release();
    expect(await old).toEqual({ ...itemIndex, older: true });
    // No file is shared, so the next instance asks the bucket.
    expect(await slow.copy()).toBe("null");
  });

  test.each(["the file", "the broken copy"])("a broken shard that a later read replaced while %s was being written is not shared", async (during) => {
    const shard = `${FOLDER}/items/0.json`, broken = { 9: { malformed: true } }, corrected = { 9: { i: 42 } };
    const slow = slowEdge(during === "the file" ? "/items/0.json" : "/items/0.json%23broken");
    const first = held(slow.edge), second = held(slow.edge);
    const old = first.store.read(shard);
    await called(first.fetcher);
    const next = second.store.read(shard);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    await called(second.fetcher);
    first.finish(broken);
    if (during === "the broken copy") await old;
    else await vi.waitFor(() => expect(slow.writes).toHaveLength(1));
    const marked = first.store.distrust!(shard);
    if (during === "the broken copy") await vi.waitFor(() => expect(slow.writes).toHaveLength(1));
    else await marked;
    second.finish(corrected);
    expect(await next).toEqual(corrected);
    slow.release();
    expect(await old).toEqual(broken);
    await marked;
    // Another instance: the same shared cache, and nothing kept.
    forgetPrivateReads();
    const fresh = held(slow.edge), read = fresh.store.read(shard);
    await called(fresh.fetcher);
    fresh.finish(corrected);
    expect(await read).toEqual(corrected);
  });

  test("a later read that finds a file of the wrong shape does not replace a good names file, and answers with it", async () => {
    const good = held(), wrong = held();
    const names = { schema: "everloot.item-names/1", build: { version: "1.60.1.70450" }, wiki: { name: "Warcraft Wiki", url: "https://warcraft.wiki.gg", licence: "CC-BY-SA-4.0" }, names: { "9": { n: "Fixture", q: 1 } } };
    const first = readItemNames("1.60.1.70450", BASE, good.store);
    await called(good.fetcher);
    const second = readItemNames("1.60.1.70450", BASE, wrong.store);
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS / 2 + 1);
    await called(wrong.fetcher);
    good.finish(names);
    const valid = await first;
    expect(valid).toMatchObject({ version: "1.60.1.70450" });
    wrong.finish({ wrong: true });
    expect(await second).toBe(valid);
    expect(await readItemNames("1.60.1.70450", BASE, wrong.store)).toBe(valid);
  });

  test("a slow write of the shared copy does not cost the page its file", async () => {
    const edge = { match: async () => undefined, put: vi.fn(() => new Promise<void>(() => {})) } as unknown as EdgeCacheStore;
    const { store, fetcher, finish } = held(edge);
    const reading = answered(store.read(path));
    await called(fetcher);
    finish(itemIndex);
    await vi.waitFor(() => expect(edge.put).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
    expect(reading.value).toEqual(itemIndex);
  });
});
