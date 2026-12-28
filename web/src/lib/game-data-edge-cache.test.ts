import { describe, expect, test, vi } from "vitest";
import type { EdgeCacheStore } from "./cf-edge-cache";
import { EDGE_KEY_ORIGIN, EDGE_TTL_SECONDS, READ_LOG_SAMPLE, edgeFileKey, edgeGeneration, gameDataReadLine, logGameDataRead, readEdgeFile, writeEdgeFile } from "./game-data-edge-cache";
import {
  forgetItemLevels, forgetPrivateReads, loadItemNames, loadItemSetNames, loadLegacyEffects, loadQuestNames, loadSpellNames, parseSiteManifest, PRIVATE_MALFORMED, privateStoreFromEnv,
  readItemLevels, readItemTips, readNamesFile, type PrivateStore,
} from "./game-assets";
import { loadCoverageExpected } from "./coverage-compute";
import { itemIndex, shard0, siteManifest } from "./game-assets.fixture";

/** A Cache API fake: keeps responses by URL, as caches.default does at one location. */
function fakeStore() {
  const entries = new Map<string, Response>();
  const store: EdgeCacheStore = {
    match: async (key) => entries.get(key.url)?.clone(),
    put: async (key, value) => { entries.set(key.url, value); },
  };
  return { store, entries };
}

const HOUR = EDGE_TTL_SECONDS * 1000;
const ENV = { GAME_DATA_S3_ENDPOINT: "https://r2.example.test", GAME_DATA_BUCKET: "everloot-game-data", GAME_DATA_ACCESS_KEY_ID: "id", GAME_DATA_SECRET_ACCESS_KEY: "secret" };

describe("game-data edge cache keys", () => {
  test("bucket and path segments are encoded, so different files never share a key", () => {
    const keys = [
      edgeFileKey("b", "wowf-1/items/1.json", 5),
      edgeFileKey("b", "wowf-1/items/2.json", 5),
      edgeFileKey("b2", "wowf-1/items/1.json", 5),
      edgeFileKey("b", "wowf-1/items/1.json", 6),
      // A segment that itself holds an encoded slash, a `?` or a `#` must not alias another path.
      edgeFileKey("b", "wowf-1/items%2F1.json", 5),
      edgeFileKey("b", "wowf-1/items/1.json?v=2", 5),
      edgeFileKey("b", "wowf-1/items/1.json#parsed", 5),
      edgeFileKey("b/wowf-1", "items/1.json", 5),
    ].map((k) => k.url);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k.startsWith(`${EDGE_KEY_ORIGIN}/file/`)).toBe(true);
  });

  test("the generation changes on the hour and is the same everywhere", () => {
    const t = Date.UTC(2026, 11, 4, 10, 0, 0);
    expect(edgeGeneration(t)).toBe(edgeGeneration(t + HOUR - 1));
    expect(edgeGeneration(t + HOUR)).toBe(edgeGeneration(t) + 1);
  });
});

describe("game-data edge cache copies", () => {
  test("a copy is read back for its generation only", async () => {
    const { store } = fakeStore();
    await writeEdgeFile(store, "b", "wowf-1/items/1.json", '{"a":1}', 10);
    expect(await readEdgeFile(store, "b", "wowf-1/items/1.json", 10)).toBe('{"a":1}');
    expect(await readEdgeFile(store, "b", "wowf-1/items/1.json", 11)).toBeNull();
  });

  test("no store (outside a Worker) reads and writes nothing", async () => {
    expect(await readEdgeFile(null, "b", "p", 1)).toBeNull();
    await expect(writeEdgeFile(null, "b", "p", "{}", 1)).resolves.toBeUndefined();
  });
});

describe("the private store through the shared cache", () => {
  test("a second isolate at the same location reads the shared copy, not the bucket", async () => {
    forgetPrivateReads();
    const { store } = fakeStore();
    const fetcher = vi.fn(async () => Response.json({ n: 1 }));
    const first = privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!;
    expect(await first.read("wowf-1/items/1.json")).toEqual({ n: 1 });
    // Another isolate: its own per-isolate map is empty.
    forgetPrivateReads();
    const second = privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!;
    expect(await second.read("wowf-1/items/1.json")).toEqual({ n: 1 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  test("a names file of the wrong shape is neither shared nor used from the shared cache", async () => {
    forgetPrivateReads();
    const { store, entries } = fakeStore();
    const path = "wowf-1/item-names.json";
    const good = { ok: true };
    const parse = (raw: unknown) => ((raw as { ok?: boolean }).ok ? raw : PRIVATE_MALFORMED);
    let body: unknown = { ok: false };
    const fetcher = vi.fn(async () => Response.json(body));
    const open = () => privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!;
    expect(await open().readParsed!(path, parse)).toBe(PRIVATE_MALFORMED);
    expect(entries.size).toBe(0);
    // A bad copy shared earlier: the corrected file in the bucket is used, and replaces it.
    await writeEdgeFile(store, ENV.GAME_DATA_BUCKET, path, JSON.stringify(body), edgeGeneration());
    body = good;
    forgetPrivateReads();
    expect(await open().readParsed!(path, parse)).toEqual(good);
    forgetPrivateReads();
    expect(await open().readParsed!(path, parse)).toEqual(good);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test("a shared item shard with a broken record is read from the bucket again after a minute, here and on a new instance", async () => {
    const path = "70450/items/0.json";
    const assets = parseSiteManifest(siteManifest, "https://assets.example.test/build/70450")!;
    for (const newInstance of [false, true]) {
      vi.useFakeTimers({ now: Date.UTC(2026, 11, 4, 10, 5, 0), toFake: ["Date"] });
      try {
        forgetPrivateReads();
        const { store } = fakeStore();
        let shard: unknown = { ...shard0, 25: { n: 5 } };
        let shardReads = 0;
        const fetcher = async (input: Request) => {
          if (input.url.endsWith("/items.json")) return Response.json(itemIndex);
          shardReads++;
          return Response.json(shard);
        };
        const tips = () => readItemTips(assets, [25], privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store));
        // Shared by an instance that never asked for the broken record.
        await writeEdgeFile(store, ENV.GAME_DATA_BUCKET, path, JSON.stringify(shard), edgeGeneration());
        expect(await tips()).toMatchObject({ degraded: true });
        shard = shard0;
        // Within the minute the bucket is not asked on every page view.
        expect(await tips()).toMatchObject({ degraded: true });
        expect(shardReads).toBe(0);
        vi.setSystemTime(Date.now() + 61_000);
        if (newInstance) forgetPrivateReads();
        const fixed = await tips();
        expect(fixed.degraded).toBe(false);
        expect(fixed.tips.get(25)?.name).toBe("Worn Shortsword");
        expect(shardReads).toBe(1);
        // The corrected file is shared again.
        forgetPrivateReads();
        expect((await tips()).degraded).toBe(false);
        expect(shardReads).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    }
  });

  test("regression: a file rewritten in place is read again in the next generation, not served stale", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 4, 10, 5, 0));
      forgetPrivateReads();
      const { store } = fakeStore();
      let body = { text: "old" };
      const fetcher = vi.fn(async () => Response.json(body));
      expect(await privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!.read("wowf-1/legacy-perk-effects.json")).toEqual({ text: "old" });
      body = { text: "new" };
      // Same generation: the shared copy is still the old file, as the per-isolate map would be.
      vi.setSystemTime(Date.UTC(2026, 11, 4, 10, 50, 0));
      forgetPrivateReads();
      expect(await privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!.read("wowf-1/legacy-perk-effects.json")).toEqual({ text: "old" });
      // Next generation: the bucket is read again and the new file is served.
      vi.setSystemTime(Date.UTC(2026, 11, 4, 11, 0, 0));
      forgetPrivateReads();
      expect(await privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!.read("wowf-1/legacy-perk-effects.json")).toEqual({ text: "new" });
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test("regression: two builds' folders, and two files, never share a copy", async () => {
    forgetPrivateReads();
    const { store } = fakeStore();
    const fetcher = vi.fn(async (req: Request) => Response.json({ url: req.url }));
    const read = (p: string) => { forgetPrivateReads(); return privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, store)!.read(p); };
    const a = await read("wowf-71091-3cd52a7a/items/4.json") as { url: string };
    const b = await read("wowf-71139-7a16decd/items/4.json") as { url: string };
    const c = await read("wowf-71139-7a16decd/item-names.json") as { url: string };
    expect(a.url).toContain("wowf-71091-3cd52a7a/items/4.json");
    expect(b.url).toContain("wowf-71139-7a16decd/items/4.json");
    expect(c.url).toContain("wowf-71139-7a16decd/item-names.json");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  test("a missing file or a failed read is not kept in the shared cache", async () => {
    forgetPrivateReads();
    const { store, entries } = fakeStore();
    const missing = vi.fn(async () => new Response("<Error/>", { status: 404 }));
    expect(await privateStoreFromEnv(ENV, missing as unknown as typeof fetch, store)!.read("wowf-1/none.json")).toBeNull();
    forgetPrivateReads();
    const down = vi.fn(async () => new Response("<Error/>", { status: 503 }));
    await privateStoreFromEnv(ENV, down as unknown as typeof fetch, store)!.read("wowf-1/busy.json");
    expect(entries.size).toBe(0);
  });
});

/** Item files behind a private store with the shared cache; `cold` is a page on an instance that kept nothing. */
function itemFiles(shard: unknown) {
  const { store } = fakeStore();
  const files = { index: itemIndex as unknown, shard, shardReads: 0, indexReads: 0 };
  const fetcher = async (input: Request) => {
    if (input.url.endsWith("/items.json")) { files.indexReads++; return Response.json(files.index); }
    files.shardReads++;
    return Response.json(files.shard);
  };
  const assets = parseSiteManifest(siteManifest, "https://assets.example.test/build/70450")!;
  const open = (edge: EdgeCacheStore | null = store) => privateStoreFromEnv(ENV, fetcher as unknown as typeof fetch, edge)!;
  return { store, files, assets, open };
}
/** Runs at five past the hour, so the minutes a test passes stay in one generation. */
async function atFivePast(run: (pass: (ms: number) => void) => Promise<void>) {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 4, 10, 5, 0), toFake: ["Date"] });
  try {
    forgetPrivateReads();
    await run((ms) => vi.setSystemTime(Date.now() + ms));
  } finally {
    vi.useRealTimers();
  }
}
const BROKEN_SHARD = { ...shard0, 25: { n: 5 } };

describe("a shared item shard with a broken record", () => {
  test("costs new instances one download a minute while it stays broken, and the repaired file is read and shared", () => atFivePast(async (pass) => {
    const { files, assets, open } = itemFiles(BROKEN_SHARD);
    const cold = () => { forgetPrivateReads(); return readItemTips(assets, [25], open()); };
    for (let i = 0; i < 4; i++) { expect((await cold()).degraded).toBe(true); pass(250); }
    expect(files.shardReads).toBe(1);
    // A minute after the file was read, not after the last instance found it.
    pass(58_000);
    expect((await cold()).degraded).toBe(true);
    expect(files.shardReads).toBe(1);
    pass(1_001);
    for (let i = 0; i < 4; i++) expect((await cold()).degraded).toBe(true);
    expect(files.shardReads).toBe(2);
    files.shard = shard0;
    pass(61_000);
    for (let i = 0; i < 4; i++) expect((await cold()).tips.get(25)?.name).toBe("Worn Shortsword");
    expect(files.shardReads).toBe(3);
  }));

  test("still answers for its good records", () => atFivePast(async () => {
    const { files, assets, open } = itemFiles(BROKEN_SHARD);
    await readItemTips(assets, [25], open());
    forgetPrivateReads();
    expect((await readItemTips(assets, [9], open())).tips.get(9)?.name).toBe("Linen Cloth");
    expect(files.shardReads).toBe(1);
  }));

  test("an instance that kept the broken file does not undo a corrected shared copy", () => atFivePast(async (pass) => {
    const { store, files, assets, open } = itemFiles(BROKEN_SHARD);
    const path = "70450/items/0.json";
    // Read here for a good record, so nothing marked it.
    await readItemTips(assets, [9], open());
    await writeEdgeFile(store, ENV.GAME_DATA_BUCKET, path, JSON.stringify(shard0), edgeGeneration());
    pass(1_000);
    expect((await readItemTips(assets, [25], open())).degraded).toBe(true);
    forgetPrivateReads();
    expect((await readItemTips(assets, [25], open())).degraded).toBe(false);
    expect(files.shardReads).toBe(1);
  }));

  test("is asked for again after a minute with no shared cache", () => atFivePast(async (pass) => {
    const { files, assets, open } = itemFiles(BROKEN_SHARD);
    expect((await readItemTips(assets, [25], open(null))).degraded).toBe(true);
    files.shard = shard0;
    pass(61_000);
    expect((await readItemTips(assets, [25], open(null))).degraded).toBe(false);
    expect(files.shardReads).toBe(2);
  }));

  for (const [where, newInstance, edge] of [["on the same instance", false, true], ["on a new instance", true, true], ["with no shared cache", false, false]] as const) {
    test(`gives a repaired item's name after a minute ${where}`, () => atFivePast(async (pass) => {
      const { files, assets, open } = itemFiles(BROKEN_SHARD);
      const read = () => readItemLevels(assets, [9, 25], edge ? open() : open(null));
      const before = await read();
      expect(before.failed).toBe(true);
      expect(before.levels.get(9)?.name).toBe("Linen Cloth");
      expect(before.levels.has(25)).toBe(false);
      files.shard = shard0;
      // Within the minute the bucket is not asked on every search.
      pass(59_000);
      expect((await read()).failed).toBe(true);
      expect(files.shardReads).toBe(1);
      pass(2_000);
      if (newInstance) forgetPrivateReads();
      const after = await read();
      expect(after.failed).toBe(false);
      expect(after.levels.get(25)?.name).toBe("Worn Shortsword");
      expect(files.shardReads).toBe(2);
    }));
  }

  test("costs new instances one download a minute while it stays broken", () => atFivePast(async (pass) => {
    const { files, assets, open } = itemFiles(BROKEN_SHARD);
    const cold = () => { forgetPrivateReads(); return readItemLevels(assets, [25], open()); };
    for (let i = 0; i < 4; i++) { expect((await cold()).failed).toBe(true); pass(250); }
    expect(files.shardReads).toBe(1);
    pass(60_000);
    for (let i = 0; i < 4; i++) expect((await cold()).failed).toBe(true);
    expect(files.shardReads).toBe(2);
  }));

  test("a shard or an index that is no such file is asked for again after a minute too", async () => {
    for (const broken of ["shard", "index"] as const) await atFivePast(async (pass) => {
      const { files, assets, open } = itemFiles(shard0);
      const good = files[broken];
      files[broken] = ["not one"];
      expect((await readItemLevels(assets, [25], open())).failed).toBe(true);
      files[broken] = good;
      pass(61_000);
      expect((await readItemLevels(assets, [25], open())).levels.get(25)?.name).toBe("Worn Shortsword");
    });
  });
});

/* ---------- #1920 AC-3: every reader of the bucket shares its files ---------- */

const BASE = "https://assets.example.test/build/70450";
const VERSION = "1.60.1.70450";
const WIKI = { name: "Warcraft Wiki", url: "https://warcraft.wiki.gg", licence: "CC-BY-SA-4.0" };
const LEGACY_BUILD = { product: "wow_classic_beta", buildId: 70450, version: VERSION, buildConfig: "b".repeat(32), extractedAt: "2026-10-18T00:00:00.000Z", definitions: "test" };
const named = (schema: string, names: unknown, wiki = false) => ({ schema, build: { version: VERSION }, ...(wiki ? { wiki: WIKI } : {}), names });
/** Invented files by name; a shard is the last path segment being a number. */
const FILES: Record<string, unknown> = {
  "items.json": itemIndex,
  "item-names.json": named("everloot.item-names/1", { 25: { n: "Test Sword", q: 1 } }, true),
  "quest-names.json": named("everloot.quest-names/1", { 7: { n: "Test Quest", w: "Test_Quest" } }, true),
  "item-set-names.json": named("everloot.item-set-names/1", { 1: "Test Set" }),
  "spell-names.json": named("everloot.spell-names/1", { 6673: "Test Shout" }),
  "wiki-npc-names.json": named("everloot.wiki-npc-names/2", { "Test Guard": { n: "Test Guard", w: "Test_Guard" } }, true),
  "legacy-perk-effects.json": { schema: "everloot.legacy-perk-effects/1", build: LEGACY_BUILD, spells: { 5: { spellId: 5, description: { text: "Test effect", unresolved: [] } } } },
  "coverage-expected.json": { version: 1, zones: [{ zone: "1436", types: { npc: 4 }, fields: { npc: { name: 2, level: 2 } } }] },
};
const READERS: [string, (store: PrivateStore) => Promise<unknown>][] = [
  ["item tips", (s) => readItemTips(parseSiteManifest(siteManifest, BASE)!, [25], s)],
  ["item levels", (s) => readItemLevels(parseSiteManifest(siteManifest, BASE)!, [25], s)],
  ["item names", (s) => loadItemNames(VERSION, BASE, s)],
  ["quest names", (s) => loadQuestNames(VERSION, BASE, s)],
  ["item set names", (s) => loadItemSetNames(VERSION, BASE, s)],
  ["spell names", (s) => loadSpellNames(VERSION, BASE, s)],
  // loadWikiEntityNames, with the store handed in.
  ["wiki names", (s) => readNamesFile("wiki-npc-names.json", VERSION, BASE, s, () => ({ version: VERSION }))],
  ["legacy effects", (s) => loadLegacyEffects(LEGACY_BUILD, s)],
  ["coverage", (s) => loadCoverageExpected(BASE, s)],
];
/** One location: a shared cache, a bucket that counts, and a new isolate per call of `isolate`. */
function location(answer: (file: string) => Response = (file) => Response.json(/^\d+\.json$/.test(file) ? shard0 : FILES[file])) {
  const { store, entries } = fakeStore();
  const bucket = vi.fn(async (input: Request) => answer(new URL(input.url).pathname.split("/").pop()!));
  const isolate = () => {
    forgetPrivateReads();
    forgetItemLevels();
    return privateStoreFromEnv(ENV, bucket as unknown as typeof fetch, store)!;
  };
  return { entries, bucket, isolate };
}

describe("every reader of the private bucket", () => {
  test.each(READERS)("%s: a new isolate reads the shared copy and gives the same answer", (_name, read) => atFivePast(async () => {
    const here = location();
    const first = await read(here.isolate());
    const asked = here.bucket.mock.calls.length;
    expect(asked).toBeGreaterThan(0);
    // A fixture the reader refuses would pass the comparison below with nothing read.
    expect(first).not.toBeNull();
    expect(await read(here.isolate())).toEqual(first);
    expect(here.bucket).toHaveBeenCalledTimes(asked);
  }));

  test.each(READERS)("%s: a missing file or a failed read is never shared", (_name, read) => atFivePast(async () => {
    for (const status of [404, 503]) {
      const here = location(() => new Response("<Error/>", { status }));
      await read(here.isolate());
      const asked = here.bucket.mock.calls.length;
      expect(here.entries.size).toBe(0);
      await read(here.isolate());
      expect(here.bucket.mock.calls.length).toBe(asked * 2);
    }
  }));

  test.each(READERS)("%s: a new generation starts a new key", (_name, read) => atFivePast(async (pass) => {
    const here = location();
    await read(here.isolate());
    const asked = here.bucket.mock.calls.length, keys = here.entries.size;
    pass(HOUR);
    await read(here.isolate());
    expect(here.bucket.mock.calls.length).toBe(asked * 2);
    expect(here.entries.size).toBe(keys * 2);
  }));
});

test("coverage counts of the wrong shape are never shared, so a new isolate reads the corrected file", () => atFivePast(async () => {
  let file: unknown = { any: "other shape" };
  const here = location(() => Response.json(file));
  expect(await loadCoverageExpected(BASE, here.isolate())).toBeNull();
  expect(here.entries.size).toBe(0);
  file = FILES["coverage-expected.json"];
  expect(await loadCoverageExpected(BASE, here.isolate())).toMatchObject({ zones: [{ zone: "1436", types: { npc: 4 } }] });
  expect(here.bucket).toHaveBeenCalledTimes(2);
  expect(await loadCoverageExpected(BASE, here.isolate())).not.toBeNull();
  expect(here.bucket).toHaveBeenCalledTimes(2);
}));

test("a legacy effects file of the wrong shape is not shared either", () => atFivePast(async () => {
  const here = location(() => Response.json({ schema: "other" }));
  expect(await loadLegacyEffects(LEGACY_BUILD, here.isolate())).toEqual({});
  expect(here.entries.size).toBe(0);
}));

describe("the sampled read count", () => {
  test("every reader has its own label, from the bucket and from the shared copy", () => atFivePast(async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const lines = () => log.mock.calls.splice(0).map(([line]) => String(line));
    const of = (outcome: string, ...labels: string[]) => labels.map((label) => `game-data ${outcome} ${label} 1/100`);
    const LABELS: Record<string, string[]> = {
      "item tips": ["item-index:tooltip", "item-shard:tooltip"], "item levels": ["item-index:level", "item-shard:level"],
      "item names": ["item-names"], "quest names": ["quest-names"], "item set names": ["item-set-names"], "spell names": ["spell-names"],
      "wiki names": ["wiki-npc-names"], "legacy effects": ["legacy-effects"], coverage: ["coverage"],
    };
    expect(Object.keys(LABELS)).toEqual(READERS.map(([name]) => name));
    expect(new Set(Object.values(LABELS).flat()).size).toBe(Object.values(LABELS).flat().length);
    try {
      for (const [name, read] of READERS) {
        const here = location();
        await read(here.isolate());
        expect(lines(), name).toEqual(of("BUCKET", ...LABELS[name]!));
        await read(here.isolate());
        expect(lines(), name).toEqual(of("SHARED", ...LABELS[name]!));
      }
    } finally {
      random.mockRestore();
      log.mockRestore();
    }
  }));

  test("a line names the reader and how the read ended, never a path, a build or a bucket", () => {
    expect(gameDataReadLine("wowf-1/items/12.json", "BUCKET", "level")).toBe("game-data BUCKET item-shard:level 1/100");
    expect(gameDataReadLine("wowf-1/items/12.json", "BUCKET")).toBe("game-data BUCKET item-shard 1/100");
    expect(gameDataReadLine("wowf-1/items.json", "SHARED")).toBe("game-data SHARED item-index 1/100");
    expect(gameDataReadLine("wowf-1/wiki-spell-names.json", "MISSING")).toBe("game-data MISSING wiki-spell-names 1/100");
    expect(gameDataReadLine("wowf-1/secret-names.json", "FAILED")).toBe("game-data FAILED other 1/100");
    expect(gameDataReadLine("wowf-1/secret-plan.json", "FAILED")).toBe("game-data FAILED other 1/100");
  });

  test("one read in a hundred is logged, and only where there is a shared cache", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      logGameDataRead("a/items.json", "BUCKET", undefined, 1 / READ_LOG_SAMPLE);
      expect(log).not.toHaveBeenCalled();
      forgetPrivateReads();
      const ok = (async () => Response.json({ n: 1 })) as unknown as typeof fetch;
      await privateStoreFromEnv(ENV, ok, null)!.read("a/items.json");
      expect(log).not.toHaveBeenCalled();
      const { store } = fakeStore();
      for (const status of [200, 200, 404, 503]) {
        forgetPrivateReads();
        const answer = (async () => (status === 200 ? Response.json({ n: 1 }) : new Response("", { status }))) as unknown as typeof fetch;
        await privateStoreFromEnv(ENV, answer, store)!.read(status === 200 ? "a/items.json" : `a/items/${status}.json`);
      }
      expect(log.mock.calls.map(([line]) => line)).toEqual([
        "game-data BUCKET item-index 1/100", "game-data SHARED item-index 1/100", "game-data MISSING item-shard 1/100", "game-data FAILED item-shard 1/100",
      ]);
    } finally {
      random.mockRestore();
      log.mockRestore();
    }
  });
});
