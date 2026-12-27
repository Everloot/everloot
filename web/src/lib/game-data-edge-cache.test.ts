import { describe, expect, test, vi } from "vitest";
import type { EdgeCacheStore } from "./cf-edge-cache";
import { EDGE_KEY_ORIGIN, EDGE_TTL_SECONDS, edgeFileKey, edgeGeneration, readEdgeFile, writeEdgeFile } from "./game-data-edge-cache";
import { forgetPrivateReads, parseSiteManifest, privateStoreFromEnv, readItemLevels } from "./game-assets";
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
