import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { HIDDEN_REALMS } from "@kb/market-scan-counts";
import { cloudConfig, createUploadStore, receivedKey, type CloudConfig } from "./upload-store.js";

const cloud: CloudConfig = {
  r2AccountId: "acct",
  r2AccessKeyId: "AKID",
  r2SecretAccessKey: "secret",
  r2Bucket: "everloot-uploads",
  supabaseUrl: "https://sb.example",
  supabaseServiceKey: "svc",
};

interface Call { url: string; method: string; headers: Headers; body: string }

/** A fetch that records every call and answers from a list of [url-prefix, method, response] routes. */
function fakeFetch(routes: Array<[string, string, (url: string) => Response]>) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push({ url: req.url, method: req.method, headers: req.headers, body: await req.text() });
    const hit = routes.find(([prefix, method]) => req.url.startsWith(prefix) && req.method === method);
    const response = hit ? hit[2](req.url) : new Response("no route", { status: 404 });
    if (response.ok && req.method === "GET") response.headers.set("etag", '"fixture"');
    return response;
  }) as typeof fetch;
  return { fn, calls };
}

/** The snapshot a write stored: its part list, and the events of the parts it wrote, in order. */
function storedSnapshot(calls: Call[]) {
  const list = JSON.parse(calls.find((c) => c.method === "PUT" && c.url === `${R2}snapshots/corpus.json`)!.body);
  const parts = new Map(calls.filter((c) => c.method === "PUT" && c.url.startsWith(`${R2}snapshots/corpus/`)).map((c) => [c.url, c.body]));
  const events = (list.parts as string[]).flatMap((key) => JSON.parse(parts.get(`${R2}${key}`)!) as { record: unknown }[]);
  return { list, events };
}

const R2 = "https://acct.r2.cloudflarestorage.com/everloot-uploads/";
const now = () => new Date("2026-10-04T12:00:00Z");
const capturedAt = "2026-10-04T07:00:00.000Z";

/** Schema-valid records: a corpus normalizer parses stored rows, so a kind-only fixture is not a fixture. */
const lootRow = (over: Record<string, unknown> = {}) => ({
  kind: "loot" as const,
  eventId: "event:1",
  installId: "install-1",
  capturedAt,
  sourceNpcId: 1234,
  items: [{ itemId: 456, count: 2 }],
  ...over,
});
const questRow = () => ({
  kind: "quest",
  eventId: "event:2",
  installId: "install-1",
  capturedAt,
  questId: 55,
  title: "Road to Westfall",
  level: 12,
  rewardItemIds: [],
});
const npcRow = () => ({
  kind: "npc_sighting" as const,
  eventId: "event:3",
  installId: "install-1",
  capturedAt,
  npcId: 1234,
  name: "Forest Spider",
  mapId: 141,
  x: 42.5,
  y: 61,
  level: 60,
  reaction: "hostile" as const,
});
const vendorRow = () => ({
  kind: "vendor",
  eventId: "event:4",
  installId: "install-1",
  capturedAt,
  vendorNpcId: 7,
  items: [{ itemId: 456, priceCopper: 100 }],
});

const payload = { addonVersion: "0.1.0", records: [lootRow(), npcRow()] };

test.each(["2026-10-04T00:01:00Z", "2026-10-03T23:59:00Z"])("idle market folds only across a UTC day (%s)", async generatedAt => {
  const { fn, calls } = fakeFetch([
    [`${R2}snapshots/market.json`, "GET", () => Response.json({ version: 3, generatedAt, state: { version: 3, realms: {} }, seenUploadIds: [] })],
    ["https://sb.example/rest/v1/uploads", "GET", () => Response.json([])],
    [`${R2}snapshots/market.json`, "PUT", () => new Response(null)],
  ]);
  const result = await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).writeMarket({ idle: true });
  const sameDay = generatedAt.startsWith("2026-10-04");
  expect(result.skipped === true).toBe(sameDay);
  expect(calls.some(c => new URL(c.url).origin === "https://sb.example")).toBe(!sameDay);
  expect(calls.some(c => c.method === "PUT")).toBe(!sameDay);
});

test("idle probe is one strict watermark query with limit one and no corpus rewrite", async () => {
  const { fn, calls } = fakeFetch([
    [`${R2}snapshots/corpus.json`, "GET", () => Response.json({ records: [], generatedAt: "2026-09-27", lastReceivedAt: capturedAt })],
    ["https://sb.example/rest/v1/uploads", "GET", () => Response.json([])],
    [`${R2}cron/last-run.json`, "GET", () => Response.json({ generatedAt: "2026-09-27T00:10:30Z", dataAsOf: "2026-09-27", completionPending: false, settledWeek: "2026-W39" })],
  ]);
  const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
  expect(await store.snapshotWork()).toEqual({ idle: true, retryRollups: false, dataAsOf: "2026-09-27", settledWeek: "2026-W39", heartbeatAt: "2026-09-27T00:10:30Z" });
  const index = calls.filter(c => new URL(c.url).origin === "https://sb.example");
  expect(index).toHaveLength(1);
  expect(new URL(index[0].url).searchParams.get("limit")).toBe("1");
  expect(new URL(index[0].url).searchParams.get("received_at")).toBe(`gt.${capturedAt}`);
  expect(calls.every(c => c.method === "GET")).toBe(true);
});

test("the corpus mark reads the snapshot's time from its header alone: no part and no upload is read", async () => {
  const { fn, calls } = fakeFetch([
    [`${R2}snapshots/corpus.json`, "GET", () => Response.json({ parts: ["snapshots/corpus/1.json"], generatedAt: "2026-10-04T11:10:00.000Z", lastReceivedAt: capturedAt })],
    [`${R2}snapshots/corpus/`, "GET", () => Response.json([])],
  ]);
  expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).loadCorpusMark()).toEqual({
    dataAsOf: "2026-10-04T11:10:00.000Z", unreachable: false,
  });
  expect(calls).toHaveLength(1);
  expect(new URL(calls[0].url).pathname).toBe("/everloot-uploads/snapshots/corpus.json");
});

test("the corpus mark has no age before the first snapshot, and says unreachable when the read fails", async () => {
  const missing = fakeFetch([[`${R2}snapshots/corpus.json`, "GET", () => new Response(null, { status: 404 })]]);
  expect(await createUploadStore({ cloud, localDir: "unused", fetch: missing.fn, now }).loadCorpusMark()).toEqual({ dataAsOf: null, unreachable: false });
  const invalid = fakeFetch([[`${R2}snapshots/corpus.json`, "GET", () => Response.json({ generatedAt: "not a time" })]]);
  expect(await createUploadStore({ cloud, localDir: "unused", fetch: invalid.fn, now }).loadCorpusMark()).toEqual({ dataAsOf: null, unreachable: false });
  const down = createUploadStore({ cloud, localDir: "unused", fetch: (async () => { throw new Error("network down"); }) as typeof fetch, now });
  expect(await down.loadCorpusMark()).toEqual({ dataAsOf: null, unreachable: true });
});

test.each([
  ["a rejected fetch", () => { throw new Error("network down"); }],
  ["malformed JSON", () => new Response("{not json", { status: 200 })],
])("a non-idle heartbeat failure (%s) does not block pending uploads", async (_name, heartbeat) => {
  const { fn } = fakeFetch([
    [`${R2}snapshots/corpus.json`, "GET", () => Response.json({ records: [], generatedAt: "2026-09-27", lastReceivedAt: capturedAt })],
    ["https://sb.example/rest/v1/uploads", "GET", () => Response.json([{ id: "u-2" }])],
    [`${R2}cron/last-run.json`, "GET", heartbeat],
  ]);
  expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).snapshotWork()).toEqual({
    idle: false, retryRollups: false, dataAsOf: "2026-09-27", settledWeek: null, heartbeatAt: null,
  });
});

test("the stored-views job reads the heartbeat's snapshot time and pending flag; none before the first run; a failed read throws", async () => {
  const read = (heartbeat: () => Response) => createUploadStore({ cloud, localDir: "unused", fetch: fakeFetch([[`${R2}cron/last-run.json`, "GET", heartbeat]]).fn, now }).readCronRun();
  expect(await read(() => Response.json({ generatedAt: "2026-09-27T00:10:30Z", dataAsOf: "2026-09-27T00:10:12Z", completionPending: true, settledWeek: "2026-W39" })))
    .toEqual({ generatedAt: "2026-09-27T00:10:30Z", dataAsOf: "2026-09-27T00:10:12Z", completionPending: true });
  // A heartbeat from before a field existed reads as not pending, with no time.
  expect(await read(() => Response.json({}))).toEqual({ generatedAt: null, dataAsOf: null, completionPending: false });
  expect(await read(() => new Response(null, { status: 404 }))).toBeNull();
  await expect(read(() => new Response(null, { status: 503 }))).rejects.toThrow("cron heartbeat read failed (503)");
});

test.each(["2026-09-26", "2026-09-27"])("idle probe retries an unfinished fold (%s)", async dataAsOf => {
  const { fn } = fakeFetch([
    [`${R2}snapshots/corpus.json`, "GET", () => Response.json({ records: [], generatedAt: "2026-09-27" })],
    ["https://sb.example/rest/v1/uploads", "GET", () => Response.json([])],
    [`${R2}cron/last-run.json`, "GET", () => Response.json({ dataAsOf, completionPending: true })],
  ]);
  expect((await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).snapshotWork()).retryRollups).toBe(true);
});

describe("upload store, cloud mode", () => {
  test("a stored upload is a signed R2 object plus one index row", async () => {
    const { fn, calls } = fakeFetch([
      [R2, "PUT", () => new Response(null, { status: 200 })],
      ["https://sb.example/rest/v1/uploads", "POST", () => new Response(null, { status: 201 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.putUpload("u-1", "install-1", payload)).toBe(true);

    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toBe(`${R2}uploads/2026-10-04/u-1.json`);
    expect(calls[0].headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(JSON.parse(calls[0].body)).toEqual(payload);

    expect(calls[1].headers.get("apikey")).toBe("svc");
    expect(JSON.parse(calls[1].body)).toEqual({
      id: "u-1",
      install_id: "install-1",
      record_count: 2,
      bytes: JSON.stringify(payload).length,
      object_key: "uploads/2026-10-04/u-1.json",
    });
  });

  test("an R2 failure is not persisted and writes no index row", async () => {
    const { fn, calls } = fakeFetch([[R2, "PUT", () => new Response("down", { status: 500 })]]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.putUpload("u-1", "install-1", payload)).toBe(false);
    expect(calls).toHaveLength(1);
  });

  test("an R2 put whose fetch rejects names the R2 half, not the store", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fn } = fakeFetch([[R2, "PUT", () => { throw new TypeError("fetch failed"); }]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).putUpload("u-1", "install-1", payload)).toBe(false);
    expect(log).toHaveBeenLastCalledWith("upload u-1: R2 put failed", expect.any(TypeError));
    log.mockRestore();
  });

  test("an index failure is not persisted, because the reader only sees indexed uploads", async () => {
    const { fn } = fakeFetch([
      [R2, "PUT", () => new Response(null, { status: 200 })],
      ["https://sb.example/rest/v1/uploads", "POST", () => new Response("bad", { status: 400 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.putUpload("u-1", "install-1", payload)).toBe(false);
  });

  test("each half of a failed store names itself in the log, with the body that says why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r2Down = fakeFetch([[R2, "PUT", () => new Response("<Code>AccessDenied</Code>", { status: 403 })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: r2Down.fn, now }).putUpload("u-1", "install-1", payload)).toBe(false);
    expect(log).toHaveBeenLastCalledWith("upload u-1: R2 put failed (403): <Code>AccessDenied</Code>");
    // A row the table refuses is refused again, so it is tried once.
    const refused = fakeFetch([
      [R2, "PUT", () => new Response(null, { status: 200 })],
      ["https://sb.example/rest/v1/uploads", "POST", () => Response.json({ code: "22P05", message: "unsupported Unicode escape sequence" }, { status: 400 })],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: refused.fn, now }).putUpload("u-2", "install-1", payload)).toBe(false);
    expect(refused.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(log).toHaveBeenLastCalledWith(expect.stringMatching(/^upload u-2: R2 object stored but index insert failed \(400\): .*22P05/));
    log.mockRestore();
  });

  test.each([
    ["a 5xx", () => new Response("upstream", { status: 503 })],
    ["a dropped connection", () => { throw new TypeError("fetch failed"); }],
  ])("an index insert that fails with %s is tried once more", async (_, first) => {
    let posts = 0;
    const { fn, calls } = fakeFetch([
      [R2, "PUT", () => new Response(null, { status: 200 })],
      ["https://sb.example/rest/v1/uploads", "POST", () => (++posts === 1 ? first() : new Response(null, { status: 201 }))],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).putUpload("u-1", "install-1", payload)).toBe(true);
    const inserts = calls.filter((c) => c.method === "POST");
    expect(inserts).toHaveLength(2);
    expect(inserts[1].body).toBe(inserts[0].body);
  });

  test("a 409 on the second try is the first try's row, so the upload is stored", async () => {
    let posts = 0;
    const { fn } = fakeFetch([
      [R2, "PUT", () => new Response(null, { status: 200 })],
      ["https://sb.example/rest/v1/uploads", "POST", () => {
        if (++posts === 1) throw new TypeError("fetch failed");
        return Response.json({ code: "23505" }, { status: 409 });
      }],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).putUpload("u-1", "install-1", payload)).toBe(true);
  });

  test("an index insert that fails twice is not persisted", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fn, calls } = fakeFetch([
      [R2, "PUT", () => new Response(null, { status: 200 })],
      ["https://sb.example/rest/v1/uploads", "POST", () => new Response("upstream", { status: 503 })],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).putUpload("u-1", "install-1", payload)).toBe(false);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(2);
    expect(log).toHaveBeenCalledWith("upload u-1: R2 object stored but index insert failed (503): upstream");
    log.mockRestore();
  });

  test("the corpus reads indexed objects, skips a corrupt one, and caches", async () => {
    const { fn, calls } = fakeFetch([
      ["https://sb.example/rest/v1/uploads", "GET", () => Response.json([{ object_key: "uploads/a.json" }, { object_key: "uploads/b.json" }])],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [lootRow(), questRow()] })],
      [`${R2}uploads/b.json`, "GET", () => new Response("{not json")],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    const corpus = await store.loadCorpus();
    expect(corpus).toEqual({ uploads: 2, records: [lootRow(), questRow()], dataAsOf: "2026-10-04T12:00:00.000Z" });

    const before = calls.length;
    await store.loadCorpus();
    expect(calls.length).toBe(before);
  });

  test("a waitlist signup is one row, and a repeat is ignored by the table", async () => {
    const { fn, calls } = fakeFetch([["https://sb.example/rest/v1/waitlist", "POST", () => new Response(null, { status: 201 })]]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.putWaitlist({ toolSlug: "auctions", email: "a@b.co", ts: "2026-10-04T12:00:00Z" })).toBe(true);
    expect(calls[0].headers.get("prefer")).toContain("resolution=ignore-duplicates");
    expect(JSON.parse(calls[0].body)).toEqual({ email: "a@b.co", tool_slug: "auctions", created_at: "2026-10-04T12:00:00Z" });
  });
});

describe("corpus snapshot", () => {
  const SNAP = `${R2}snapshots/corpus.json`;
  const INDEX = "https://sb.example/rest/v1/uploads";

  /** A snapshot store that answers 304 to its current ETag, and can hold its GETs until released. */
  function snapshotStore() {
    const state = { etag: '"v1"', generatedAt: "2026-10-04T11:00:00.000Z", gets: [] as (string | null)[], gate: null as Promise<void> | null };
    const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const asked = req.headers.get("if-none-match");
      state.gets.push(asked);
      if (state.gate) await state.gate;
      if (asked === state.etag) return new Response(null, { status: 304 });
      return Response.json({ generatedAt: state.generatedAt, uploads: 1, records: [lootRow()], lastReceivedAt: null, lastIds: [] }, { headers: { etag: state.etag } });
    }) as typeof fetch;
    return { state, fn };
  }

  test("an expired corpus is asked for with its ETag: unchanged, it is not downloaded or parsed again and the records stay one array", async () => {
    const { state, fn } = snapshotStore();
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 1000 });
      const first = await store.loadCorpus();
      expect(first.records).toEqual([lootRow()]);
      expect((await store.loadCorpus()).records).toBe(first.records);
      expect(state.gets).toEqual([null]);

      clock.mockReturnValue(1000);
      const again = await store.loadCorpus();
      expect(state.gets).toEqual([null, '"v1"']);
      expect(again.records).toBe(first.records);
      expect(again.dataAsOf).toBe("2026-10-04T11:00:00.000Z");

      state.etag = '"v2"'; state.generatedAt = "2026-10-04T11:10:00.000Z";
      clock.mockReturnValue(2000);
      const changed = await store.loadCorpus();
      expect(state.gets).toEqual([null, '"v1"', '"v1"']);
      expect(changed.dataAsOf).toBe("2026-10-04T11:10:00.000Z");
      expect(changed.records).not.toBe(first.records);
    } finally {
      clock.mockRestore();
    }
  });

  test("the stamp names the snapshot without reading it, and a read corpus carries the tag it was read under", async () => {
    const { state, fn } = snapshotStore();
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 1000 });
      expect(await store.loadCorpusStamp()).toBe('"v1"');
      expect(state.gets).toEqual([null]);
      expect((await store.loadCorpusTagged()).tag).toBe('"v1"');
      state.etag = '"v2"';
      // The isolate still holds the v1 copy: its tag stays v1 while the stamp already names v2, so nothing is filed under v2.
      expect(await store.loadCorpusStamp()).toBe('"v2"');
      expect((await store.loadCorpusTagged()).tag).toBe('"v1"');
      clock.mockReturnValue(1000);
      expect((await store.loadCorpusTagged()).tag).toBe('"v2"');
      state.etag = 'W/"v3"';
      expect(await store.loadCorpusStamp()).toBeNull();
    } finally {
      clock.mockRestore();
    }
    const down = createUploadStore({ cloud, localDir: "unused", fetch: (async () => new Response("down", { status: 503 })) as unknown as typeof fetch, now });
    expect(await down.loadCorpusStamp()).toBeNull();
    expect(await down.loadCorpusTagged()).toEqual({ corpus: { uploads: 0, records: [], unreachable: true }, tag: null });
  });

  test("a warm copy older than the stamp the caller names is read again at once, not served until it expires", async () => {
    const { state, fn } = snapshotStore();
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
      const first = await store.loadCorpusTagged('"v1"');
      expect(first.tag).toBe('"v1"');
      expect(await store.loadCorpusTagged('"v1"')).toMatchObject({ tag: '"v1"' });
      expect(state.gets).toEqual([null]);
      state.etag = '"v2"'; state.generatedAt = "2026-10-04T11:10:00.000Z";
      // Still inside cacheMs: without a stamp the held copy answers; with the newer stamp it is read again.
      expect((await store.loadCorpusTagged()).tag).toBe('"v1"');
      const fresh = await store.loadCorpusTagged('"v2"');
      expect(fresh.tag).toBe('"v2"');
      expect(fresh.corpus.dataAsOf).toBe("2026-10-04T11:10:00.000Z");
      expect(fresh.corpus.records).toEqual([lootRow()]);
      expect(state.gets).toEqual([null, '"v1"']);
      expect((await store.loadCorpusTagged('"v2"')).corpus.dataAsOf).toBe("2026-10-04T11:10:00.000Z");
      expect(state.gets).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  test("while one request reads a newer corpus, the others answer from the copy held instead of reading a second one", async () => {
    const { state, fn } = snapshotStore();
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 1000 });
      const first = await store.loadCorpus();
      clock.mockReturnValue(1000);
      state.etag = '"v2"'; state.generatedAt = "2026-10-04T11:10:00.000Z";
      let release!: () => void;
      state.gate = new Promise((r) => { release = r; });
      const reading = store.loadCorpus();
      await vi.waitFor(() => expect(state.gets).toHaveLength(2));
      const meanwhile = await store.loadCorpus();
      expect(meanwhile.records).toBe(first.records);
      expect(state.gets).toHaveLength(2);
      release();
      expect((await reading).dataAsOf).toBe("2026-10-04T11:10:00.000Z");
      expect((await store.loadCorpus()).dataAsOf).toBe("2026-10-04T11:10:00.000Z");
      expect(state.gets).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  test("with no copy held yet, requests that arrive during the first read wait for it instead of each parsing their own copy", async () => {
    const { state, fn } = snapshotStore();
    let release!: () => void;
    state.gate = new Promise((r) => { release = r; });
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    const reads = [store.loadCorpus(), store.loadCorpusTagged().then((r) => r.corpus), store.loadCorpus()];
    await vi.waitFor(() => expect(state.gets).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    // Before: every one of them sent its own GET and parsed its own copy beside the others.
    expect(state.gets).toHaveLength(1);
    release();
    const [a, b, c] = await Promise.all(reads);
    expect(a.records).toEqual([lootRow()]);
    expect(b.records).toBe(a.records);
    expect(c.records).toBe(a.records);
    expect(state.gets).toEqual([null]);
  });

  test("a request waiting on another's first read that never settles (a canceled request) reads on its own after the wait", async () => {
    let calls = 0;
    const fn = (async () => {
      calls++;
      if (calls === 1) return new Promise<Response>(() => {});
      return Response.json({ generatedAt: "2026-10-04T11:00:00.000Z", uploads: 1, records: [lootRow()], lastReceivedAt: null, lastIds: [] }, { headers: { etag: '"v1"' } });
    }) as unknown as typeof fetch;
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000, corpusWaitMs: 30 });
    void store.loadCorpus();
    await vi.waitFor(() => expect(calls).toBe(1));
    const waited = await store.loadCorpus();
    expect(waited.records).toEqual([lootRow()]);
    expect(calls).toBe(2);
  });

  test("a waiter that named a newer stamp than the shared first read returned reads again", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let calls = 0;
    const fn = (async () => {
      const tag = ++calls === 1 ? '"v1"' : '"v2"';
      if (calls === 1) await gate;
      return Response.json({ generatedAt: "2026-10-04T11:00:00.000Z", uploads: 1, records: [lootRow()], lastReceivedAt: null, lastIds: [] }, { headers: { etag: tag } });
    }) as unknown as typeof fetch;
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    const first = store.loadCorpusTagged();
    await vi.waitFor(() => expect(calls).toBe(1));
    const newer = store.loadCorpusTagged('"v2"');
    release();
    expect((await first).tag).toBe('"v1"');
    expect((await newer).tag).toBe('"v2"');
    expect(calls).toBe(2);
  });

  /** A corpus GET per call, in order: each answer may wait on a gate, fail, or never settle. */
  function scripted(answers: Array<{ tag?: string; gate?: Promise<void>; status?: number; hang?: true }>) {
    const calls: number[] = [];
    /** Each GET's signal, and whether it has settled: a read is running while neither has happened. */
    const gets: Array<{ signal: AbortSignal | null; settled: boolean }> = [];
    let peak = 0;
    const running = () => gets.filter((g) => !g.settled && !g.signal?.aborted).length;
    /** Resolves once `n` GETs have reached the network (signing is real async work, so tests wait on this, not a poll). */
    const waits: Array<{ n: number; resolve: () => void }> = [];
    const reached = (n: number) => new Promise<void>((resolve) => { if (calls.length >= n) resolve(); else waits.push({ n, resolve }); });
    const fn = (async (input: RequestInfo | URL) => {
      calls.push(calls.length + 1);
      for (const w of waits.filter((w) => calls.length >= w.n)) { waits.splice(waits.indexOf(w), 1); w.resolve(); }
      const get = { signal: input instanceof Request ? input.signal : null, settled: false };
      gets.push(get);
      peak = Math.max(peak, running());
      const answer = answers[Math.min(calls.length, answers.length) - 1];
      // A canceled request's read: it never settles, and ignores the abort too (the worst case for the gate).
      if (answer.hang) return new Promise<Response>(() => {});
      try { return await answerOf(answer); } finally { get.settled = true; }
    }) as unknown as typeof fetch;
    async function answerOf(answer: { tag?: string; gate?: Promise<void>; status?: number }): Promise<Response> {
      if (answer.gate) await answer.gate;
      if (answer.status) return new Response("down", { status: answer.status });
      return Response.json({ generatedAt: "2026-10-04T11:00:00.000Z", uploads: 1, records: [lootRow()], lastReceivedAt: null, lastIds: [] }, { headers: { etag: answer.tag ?? '"v1"' } });
    }
    return { calls, fn, gets, reached, peak: () => peak };
  }
  function gated() {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    return { gate, release };
  }

  test("when the shared first read fails, its waiters join one replacement read instead of each reading", async () => {
    const { gate, release } = gated();
    const { calls, fn } = scripted([{ gate, status: 503 }, { tag: '"v1"' }]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    const leader = store.loadCorpus().catch(() => null);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const waiters = [store.loadCorpus(), store.loadCorpus(), store.loadCorpus()];
    release();
    for (const corpus of await Promise.all(waiters)) expect(corpus.records).toEqual([lootRow()]);
    await leader;
    // Before: each waiter started its own replacement (4 reads).
    expect(calls).toHaveLength(2);
  });

  test("when the shared first read never settles, the first waiter to give up reads and the rest join it", async () => {
    const { calls, fn } = scripted([{ hang: true }, { tag: '"v1"' }]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000, corpusWaitMs: 30 });
    void store.loadCorpus();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const waiters = [store.loadCorpus(), store.loadCorpus(), store.loadCorpus()];
    for (const corpus of await Promise.all(waiters)) expect(corpus.records).toEqual([lootRow()]);
    expect(calls).toHaveLength(2);
  });

  /**
   * 1 leader + 4 waiters on a cold isolate, with fake setTimeout/Date and corpusWaitMs 30; reads answer from `answers` in
   * order. Each read signs its request before it fetches (real async work), so `at(ms, reads)` waits until that many GETs
   * reached the network (an explicit gate, not a poll: the clock is fake), lets the callers settle, and reports the GETs
   * so far, how many callers got the corpus and how many got an unreachable one.
   */
  async function stalledReads(answers: Parameters<typeof scripted>[0], steps: (at: (ms: number, reads: number) => Promise<{ reads: number; served: number; failed: number }>, script: ReturnType<typeof scripted>) => Promise<void>) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const script = scripted(answers);
      const store = createUploadStore({ cloud, localDir: "unused", fetch: script.fn, now, cacheMs: 60_000, corpusWaitMs: 30 });
      const settle = async (rounds = 20) => { for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r)); };
      let served = 0;
      let failed = 0;
      const count = (p: Promise<{ unreachable?: boolean }>) => void p.then((c) => { if (c.unreachable) failed++; else served++; });
      count(store.loadCorpus());
      await script.reached(1);
      for (let i = 0; i < 4; i++) count(store.loadCorpus());
      await settle();
      let clock = 0;
      await steps(async (ms, reads) => {
        await vi.advanceTimersByTimeAsync(ms - clock);
        clock = ms;
        await script.reached(reads);
        await settle();
        return { reads: script.calls.length, served, failed };
      }, script);
    } finally {
      vi.useRealTimers();
    }
  }

  test("when reads stall in a row, one read runs at a time: each stalled read is aborted at its limit before the next starts", async () => {
    await stalledReads([{ hang: true }, { hang: true }, { tag: '"v1"' }], async (at, script) => {
      expect(await at(29, 1)).toEqual({ reads: 1, served: 0, failed: 0 });
      // The first read reaches its limit: it is aborted, and one waiter's read replaces it while the rest join that one.
      expect(await at(30, 2)).toEqual({ reads: 2, served: 0, failed: 1 });
      // The second stalls too: aborted, one replacement, and every caller still waiting gets its answer from it.
      expect(await at(60, 3)).toEqual({ reads: 3, served: 3, failed: 2 });
      // Before: waiters whose waits ended together each started a full read beside the stalled ones (4 at once).
      expect(script.peak()).toBe(1);
      expect(script.gets.slice(0, 2).map((g) => g.signal?.aborted)).toEqual([true, true]);
    });
  });

  test("however many reads stall, no caller starts a read past the cap, and each gives up after a fixed total wait", async () => {
    await stalledReads([{ hang: true }], async (at, script) => {
      expect(await at(30, 2)).toEqual({ reads: 2, served: 0, failed: 1 });
      expect(await at(60, 3)).toEqual({ reads: 3, served: 0, failed: 2 });
      // 3 x corpusWaitMs: the slot is free, so one last waiter reads; the other has used its budget and gives up (an
      // unreachable corpus) instead of reading beside it.
      expect(await at(90, 4)).toEqual({ reads: 4, served: 0, failed: 4 });
      // That read is bounded by its own limit too.
      expect(await at(120, 4)).toEqual({ reads: 4, served: 0, failed: 5 });
      expect(script.peak()).toBe(1);
      expect(script.gets.every((g) => g.signal?.aborted)).toBe(true);
    });
  });

  test("a read for another stamp waits for the running one to end instead of reading beside it", async () => {
    const { gate, release } = gated();
    const script = scripted([{ tag: '"v1"' }, { gate, tag: '"v2"' }, { tag: '"v3"' }]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: script.fn, now, cacheMs: 60_000 });
    expect((await store.loadCorpusTagged()).tag).toBe('"v1"');
    const v2 = store.loadCorpusTagged('"v2"');
    await vi.waitFor(() => expect(script.calls).toHaveLength(2));
    const v3 = store.loadCorpusTagged('"v3"');
    await new Promise((r) => setTimeout(r, 20));
    // The cap is one read: the v3 caller waits for the slot instead of parsing a second copy beside the v2 read.
    expect(script.calls).toHaveLength(2);
    release();
    expect((await v2).tag).toBe('"v2"');
    expect((await v3).tag).toBe('"v3"');
    expect(script.calls).toHaveLength(3);
    expect(script.peak()).toBe(1);
  });

  test("with no snapshot, a stalled full scan is aborted at its limit: its uploads stop and the next scan runs alone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      // 40 indexed uploads: 3 batches. Every upload GET stalls until its signal aborts, then fails as a canceled fetch does.
      const index = Array.from({ length: 40 }, (_, i) => ({ id: `u${i}`, object_key: `uploads/u${i}.json`, received_at: "2026-10-04T07:00:00+00:00" }));
      const uploads: Array<{ signal: AbortSignal | null; settled: boolean }> = [];
      const waits: Array<{ n: number; resolve: () => void }> = [];
      const reached = (n: number) => new Promise<void>((resolve) => { if (uploads.length >= n) resolve(); else waits.push({ n, resolve }); });
      const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        if (req.url.startsWith(SNAP)) return new Response("missing", { status: 404 });
        if (req.url.startsWith(INDEX)) return Response.json(index);
        const get = { signal: req.signal, settled: false };
        uploads.push(get);
        for (const w of waits.filter((w) => uploads.length >= w.n)) { waits.splice(waits.indexOf(w), 1); w.resolve(); }
        return new Promise<Response>((_, reject) => {
          req.signal.addEventListener("abort", () => { get.settled = true; reject(req.signal.reason); });
        });
      }) as unknown as typeof fetch;
      const live = () => uploads.filter((g) => !g.settled && !g.signal?.aborted).length;
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000, corpusWaitMs: 30 });
      const first = store.loadCorpus();
      await reached(16);
      const second = store.loadCorpus();
      await vi.advanceTimersByTimeAsync(30);
      expect(await first).toMatchObject({ unreachable: true });
      // The first scan's batch was aborted and it started no second batch; the waiter's own scan is the only one live.
      await reached(32);
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      expect(uploads.slice(0, 16).every((g) => g.signal?.aborted)).toBe(true);
      expect(uploads).toHaveLength(32);
      // Before: the expired scan's GETs carried no signal and kept running beside the new scan's (32 live at once).
      expect(live()).toBe(16);
      await vi.advanceTimersByTimeAsync(30);
      expect(await second).toMatchObject({ unreachable: true });
      expect(live()).toBe(0);
      expect(uploads).toHaveLength(32);
    } finally {
      vi.useRealTimers();
    }
  });

  test("waiters that named a newer stamp than the shared first read returned share one read for it", async () => {
    const { gate, release } = gated();
    const { calls, fn } = scripted([{ gate, tag: '"v1"' }, { tag: '"v2"' }]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    const first = store.loadCorpusTagged();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const newer = [store.loadCorpusTagged('"v2"'), store.loadCorpusTagged('"v2"'), store.loadCorpusTagged('"v2"')];
    release();
    expect((await first).tag).toBe('"v1"');
    for (const read of await Promise.all(newer)) expect(read.tag).toBe('"v2"');
    expect(calls).toHaveLength(2);
  });

  test("a slow first read that finishes after a newer replacement does not put the older copy back", async () => {
    const { gate, release } = gated();
    const { calls, fn } = scripted([{ gate, tag: '"v1"' }, { tag: '"v2"' }]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000, corpusWaitMs: 30 });
    const slow = store.loadCorpusTagged();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect((await store.loadCorpusTagged('"v2"')).tag).toBe('"v2"');
    // The v1 read reached its limit and was aborted, so its own caller has no corpus. A fetch that ignores the abort
    // still finishes later:
    expect((await slow).tag).toBeNull();
    release();
    await new Promise((r) => setTimeout(r, 20));
    // Before: the v1 read finishing last replaced the kept v2, so a caller without a stamp was served v1.
    expect((await store.loadCorpusTagged()).tag).toBe('"v2"');
    expect(calls).toHaveLength(2);
  });

  test("with no copy held, a failed read is unreachable, never an empty corpus", async () => {
    const fn = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 1000 });
    expect(await store.loadCorpus()).toEqual({ uploads: 0, records: [], unreachable: true });
  });

  test("the first snapshot reads every indexed upload and records where it stopped", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json([
        { id: "a", object_key: "uploads/a.json", received_at: "2026-10-04T07:00:00+00:00" },
        { id: "b", object_key: "uploads/b.json", received_at: "2026-10-04T08:00:00+00:00" },
      ])],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [lootRow()] })],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ records: [questRow()] })],
      [`${R2}snapshots/corpus/`, "PUT", () => new Response(null, { status: 200 })],
      [SNAP, "PUT", () => new Response(null, { status: 200 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.writeSnapshot()).toMatchObject({ uploads: 2, added: 2 });
    const { list, events } = storedSnapshot(calls);
    expect(list).toMatchObject({
      format: 2,
      generatedAt: "2026-10-04T12:00:00.000Z",
      uploads: 2,
      lastReceivedAt: "2026-10-04T08:00:00+00:00",
      lastIds: ["b"],
    });
    expect(list.records).toBeUndefined();
    expect(events.map((e) => e.record)).toEqual([lootRow(), questRow()]);
    // Only the part list is written conditionally, and after the parts, which go to a folder of their own.
    const put = calls.find((c) => c.method === "PUT" && c.url === SNAP)!;
    expect(put.headers.get("if-none-match")).toBe("*");
    expect(calls.findIndex((c) => c.url === SNAP && c.method === "PUT")).toBeGreaterThan(calls.findIndex((c) => c.url.startsWith(`${R2}snapshots/corpus/`)));
  });

  test("a later snapshot reads only uploads it has not seen", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => Response.json({
        generatedAt: "x", uploads: 2, records: [lootRow(), questRow()],
        lastReceivedAt: "2026-10-04T08:00:00+00:00", lastIds: ["b"],
      })],
      [INDEX, "GET", () => Response.json([
        { id: "b", object_key: "uploads/b.json", received_at: "2026-10-04T08:00:00+00:00" },
        { id: "c", object_key: "uploads/c.json", received_at: "2026-10-04T09:00:00+00:00" },
      ])],
      [`${R2}uploads/c.json`, "GET", () => Response.json({ records: [vendorRow()] })],
      [`${R2}snapshots/corpus/`, "PUT", () => new Response(null, { status: 200 })],
      [SNAP, "PUT", () => new Response(null, { status: 200 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.writeSnapshot()).toMatchObject({ uploads: 3, added: 1 });
    expect(calls.some((c) => c.url.endsWith("uploads/b.json"))).toBe(false);
    expect(calls.find((c) => c.method === "GET" && c.url.startsWith(INDEX))!.url).toContain("received_at=gte.2026-10-04T08%3A00%3A00%2B00%3A00");
    const { list, events } = storedSnapshot(calls);
    // Stored once, as replay events in the parts. The part list has no records array, so a reader from before the
    // parts refuses it instead of reading an empty corpus.
    expect(list.records).toBeUndefined();
    expect(events.map((e) => e.record)).toEqual([lootRow(), questRow(), vendorRow()]);
    expect(list.lastIds).toEqual(["c"]);
  });

  test("an unreadable object is not a silent empty corpus and is not cached", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json([{ object_key: "uploads/a.json" }])],
      [`${R2}uploads/a.json`, "GET", () => new Response("down", { status: 500 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    expect(await store.loadCorpus()).toEqual({ uploads: 0, records: [], unreachable: true });
    const before = calls.length;
    await store.loadCorpus();
    expect(calls.length).toBeGreaterThan(before);
  });

  test("a failed snapshot read is unreachable, not an empty corpus", async () => {
    const { fn } = fakeFetch([[SNAP, "GET", () => new Response("down", { status: 500 })]]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });
    expect(await store.loadCorpus()).toEqual({ uploads: 0, records: [], unreachable: true });
  });

  test("a missed object is not written into the snapshot", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json([{ id: "a", object_key: "uploads/a.json", received_at: "2026-10-04T07:00:00+00:00" }])],
      [`${R2}uploads/a.json`, "GET", () => new Response("down", { status: 500 })],
      [`${R2}snapshots/corpus/`, "PUT", () => new Response(null, { status: 200 })],
      [SNAP, "PUT", () => new Response(null, { status: 200 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    await expect(store.writeSnapshot()).rejects.toThrow(/unreadable/);
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
  });

  test("pages read the snapshot in one request when it exists", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => Response.json({ generatedAt: "x", uploads: 5, records: [lootRow()], lastReceivedAt: null, lastIds: [] })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.loadCorpus()).toEqual({ uploads: 5, records: [lootRow()], dataAsOf: null });
    expect(calls).toHaveLength(1);
  });

  test("a snapshot read reports when the snapshot was built, not when the page asked", async () => {
    const { fn } = fakeFetch([
      [SNAP, "GET", () => Response.json({ generatedAt: "2026-10-04T11:50:00.000Z", uploads: 1, records: [lootRow()], lastReceivedAt: null, lastIds: [] })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect((await store.loadCorpus()).dataAsOf).toBe("2026-10-04T11:50:00.000Z");
  });
});

describe("corpus normalization", () => {
  const SNAP = `${R2}snapshots/corpus.json`;
  const INDEX = "https://sb.example/rest/v1/uploads";
  const badRows: unknown[] = [
    { kind: "flying_mounts", installId: "install-1" },
    { ...lootRow(), sourceNpcId: 0, sourceObjectId: undefined },
    { ...lootRow(), capturedAt: "yesterday" },
    "not a record",
  ];

  test("a stored local file contributes only its valid records, and still counts as one upload", async () => {
    const dir = mkdtempSync(join(tmpdir(), "everloot-corpus-"));
    mkdirSync(join(dir, "uploads"));
    writeFileSync(join(dir, "uploads", "u-1.json"), JSON.stringify({ addonVersion: "0.1.0", records: [lootRow(), ...badRows] }));
    const store = createUploadStore({ cloud: null, localDir: dir, now, cacheMs: 0 });

    expect(await store.loadCorpus()).toEqual({ uploads: 1, records: [lootRow()], dataAsOf: "2026-10-04T12:00:00.000Z" });
  });

  test("nested extra fields are stripped from a stored object", async () => {
    const dir = mkdtempSync(join(tmpdir(), "everloot-corpus-"));
    mkdirSync(join(dir, "uploads"));
    const nested = lootRow({ items: [{ itemId: 456, count: 2, smuggle: true }] });
    writeFileSync(join(dir, "uploads", "u-1.json"), JSON.stringify({ addonVersion: "0.1.0", records: [nested] }));
    const store = createUploadStore({ cloud: null, localDir: dir, now, cacheMs: 0 });

    expect(await store.loadCorpus()).toEqual({ uploads: 1, records: [lootRow()], dataAsOf: "2026-10-04T12:00:00.000Z" });
  });

  test("an existing snapshot is normalized on read and stays normalized in the cache", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => Response.json({
        generatedAt: "x", uploads: 1, records: [lootRow(), ...badRows],
        lastReceivedAt: null, lastIds: [],
      })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 60_000 });

    expect(await store.loadCorpus()).toEqual({ uploads: 1, records: [lootRow()], dataAsOf: null });
    expect(await store.loadCorpus()).toEqual({ uploads: 1, records: [lootRow()], dataAsOf: null });
    expect(calls).toHaveLength(1);
  });

  test("the next snapshot write normalizes the prior records it carries forward", async () => {
    const { fn, calls } = fakeFetch([
      [SNAP, "GET", () => Response.json({
        generatedAt: "x", uploads: 1, records: [lootRow(), ...badRows],
        lastReceivedAt: "2026-10-04T08:00:00+00:00", lastIds: ["b"],
      })],
      [INDEX, "GET", () => Response.json([
        { id: "c", object_key: "uploads/c.json", received_at: "2026-10-04T09:00:00+00:00" },
      ])],
      [`${R2}uploads/c.json`, "GET", () => Response.json({ records: [vendorRow(), ...badRows] })],
      [`${R2}snapshots/corpus/`, "PUT", () => new Response(null, { status: 200 })],
      [SNAP, "PUT", () => new Response(null, { status: 200 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });

    expect(await store.writeSnapshot()).toMatchObject({ uploads: 2, added: 1 });
    expect(storedSnapshot(calls).events.map((e) => e.record)).toEqual([lootRow(), vendorRow()]);
  });

  test("a corpus larger than the 2000-row request cap keeps every valid record", async () => {
    // Distinct installs, not random ones: two random ids collided about 2% of runs and deduplicated to 2000.
    const records = Array.from({ length: 2001 }, (_, i) => lootRow({ installId: `install-${i}` }));
    const { fn } = fakeFetch([
      [SNAP, "GET", () => Response.json({ generatedAt: "x", uploads: 2001, records, lastReceivedAt: null, lastIds: [] })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 0 });

    const corpus = await store.loadCorpus();
    expect(corpus.records).toHaveLength(2001);
  });

  test("a snapshot with no records array is unreachable, not an empty corpus", async () => {
    const { fn } = fakeFetch([
      [SNAP, "GET", () => Response.json({ generatedAt: "x", uploads: 3, lastReceivedAt: null, lastIds: [] })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 0 });

    expect(await store.loadCorpus()).toEqual({ uploads: 0, records: [], unreachable: true });
  });
});

describe("upload store, local mode", () => {
  test("production without complete cloud configuration never writes to local disk", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const dir = join(mkdtempSync(join(tmpdir(), "everloot-prod-config-")), "missing");
      const store = createUploadStore({ cloud: null, localDir: dir });
      expect(await store.putUpload("u-1", "install-1", payload)).toBe(false);
      expect(await store.putWaitlist({ toolSlug: "tool", email: "user@example.test", ts: capturedAt })).toBe(false);
      expect((await store.loadCorpus()).unreachable).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });
  test("cloud mode needs every variable", () => {
    expect(cloudConfig({})).toBeNull();
    expect(cloudConfig({
      R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "b", R2_SECRET_ACCESS_KEY: "c", R2_BUCKET: "d",
      SUPABASE_URL: "https://e", SUPABASE_SERVICE_ROLE_KEY: "f",
    })).toEqual({
      r2AccountId: "a", r2AccessKeyId: "b", r2SecretAccessKey: "c", r2Bucket: "d",
      supabaseUrl: "https://e", supabaseServiceKey: "f",
    });
    expect(cloudConfig({ R2_ACCOUNT_ID: "a", SUPABASE_URL: "https://e" })).toBeNull();
  });

  test("without cloud variables an upload round-trips through the local folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "everloot-store-"));
    const store = createUploadStore({ cloud: null, localDir: dir, now, cacheMs: 0 });
    expect(await store.putUpload("u-1", "install-1", payload)).toBe(true);
    expect(await store.loadCorpus()).toEqual({ uploads: 1, records: payload.records, dataAsOf: "2026-10-04T12:00:00.000Z" });
  });

  test("a missing local directory is empty, not unreachable", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "everloot-store-")), "missing");
    const store = createUploadStore({ cloud: null, localDir: dir, now, cacheMs: 0 });
    expect(await store.loadCorpus()).toEqual({ uploads: 0, records: [], dataAsOf: "2026-10-04T12:00:00.000Z" });
  });
});

describe("market rollup", () => {
  const MARKET = `${R2}snapshots/market.json`;
  const INDEX = "https://sb.example/rest/v1/uploads";
  // Three installs on one day make the item public (kb/src/market.ts).
  const scan = (installId: string, minUnit: number) => ({
    kind: "auction_snapshot", eventId: `scan:${installId}`, installId, capturedAt,
    realm: "Forever", scanId: `scan-${installId}`, part: 1, parts: 1, items: [[2589, 3, 60, minUnit, minUnit + 5]],
  });
  // The run's scan counts: one market row per install here. A realm the market has not published is not named.
  const counted = (realm: string, n: number) => ({ day: "2026-10-04", realm, house: "unknown", scans: n, scanners: n });
  const hidden = (n: number) => [counted(HIDDEN_REALMS, n)];
  // The scan-count tally: none stored before these runs, so each run's new complete scans are all it holds.
  const TALLY = `${R2}snapshots/market-scan-tally.json`;
  const tallyPut: Parameters<typeof fakeFetch>[0][number] = [TALLY, "PUT", () => new Response(null, { status: 200 })];
  const tallied = (n: number, held = n) => ({ scans: held, pending: 0, completed: n, bad: 0, dropped: 0, bytes: expect.any(Number) });
  const marketPut = (calls: Call[]) => calls.find((c) => c.method === "PUT" && c.url === MARKET)!;
  const index =(ids: string[]) => ids.map((id, i) => ({ id, object_key: `uploads/${id}.json`, received_at: `2026-10-04T0${i}:00:00+00:00` }));

  test("the first rollup reads every upload, keeps only full scans, and creates the object", async () => {
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a", "b", "c"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [scan("install-1", 100), lootRow()] })],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ records: [scan("install-2", 200)] })],
      [`${R2}uploads/c.json`, "GET", () => Response.json({ records: [scan("install-3", 300)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      tallyPut,
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    const result = await store.writeMarket();
    // Forever is public after this run (3 installs), so its scans are counted by name; these scans name no house.
    expect(result).toEqual({ added: 3, scans: 3, remaining: 0, dropped: 0, released: 0, trimmedDays: 0, scanCounts: [counted("Forever", 3)], scanTally: tallied(3) });
    expect(JSON.stringify(result)).not.toMatch(/install-|reporter/);
    const put = marketPut(calls);
    expect(put.headers.get("if-none-match")).toBe("*");
    // The tally is created after the market, and holds no install id.
    const tallyWrite = calls.findIndex((c) => c.method === "PUT" && c.url === TALLY);
    expect(tallyWrite).toBeGreaterThan(calls.indexOf(put));
    expect(calls[tallyWrite]!.headers.get("if-none-match")).toBe("*");
    expect(calls[tallyWrite]!.body).not.toContain("install-");
    const body = JSON.parse(put.body);
    expect(body).toMatchObject({ version: 3, generatedAt: "2026-10-04T12:00:00.000Z", lastReceivedAt: "2026-10-04T02:00:00+00:00", lastIds: ["c"] });
    expect(body.seenUploadIds).toBeUndefined();
    expect(Object.keys(body.state.realms.forever.items)).toEqual(["2589"]);
    // Uploads older than the 60-day history can only hold pruned days, so they are never read.
    expect(calls.find((c) => c.url.startsWith(INDEX))!.url).toContain("received_at=gte.2026-08-03T12%3A00%3A00.000Z");
  });

  test("a later rollup lists only uploads since its watermark, skips the ids sharing it, and replaces the object it read", async () => {
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => Response.json({ version: 3, generatedAt: "x", state: { version: 3, realms: {} }, lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"] })],
      [INDEX, "GET", () => Response.json(index(["a", "b"]))],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ records: [scan("install-2", 200)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      // The tally has read what the market had, so it counts this run's uploads with it.
      [TALLY, "GET", () => Response.json({ version: 1, scans: {}, cursor: { lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"] } })],
      tallyPut,
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    expect(await store.writeMarket()).toEqual({ added: 1, scans: 1, remaining: 0, dropped: 0, released: 0, trimmedDays: 0, scanCounts: hidden(1), scanTally: tallied(1) });
    // The listing starts at the watermark, not 62 days back: the index is never read whole again.
    expect(calls.find((c) => c.url.startsWith(INDEX))!.url).toContain("received_at=gte.2026-10-04T00%3A00%3A00%2B00%3A00");
    expect(calls.filter((c) => c.url.startsWith(INDEX))).toHaveLength(1);
    expect(calls.some((c) => c.url.endsWith("uploads/a.json"))).toBe(false);
    const put = marketPut(calls);
    expect(put.headers.get("if-match")).toBe('"fixture"');
    expect(JSON.parse(put.body)).toMatchObject({ lastReceivedAt: "2026-10-04T01:00:00+00:00", lastIds: ["b"] });
    // The tally moves with the market.
    expect(JSON.parse(calls.find((c) => c.method === "PUT" && c.url === TALLY)!.body).cursor)
      .toEqual({ lastReceivedAt: "2026-10-04T01:00:00+00:00", lastIds: ["b"] });
  });

  test("a rollup from before the watermark is read once more over the whole window, its seen ids skipped, and written with a watermark", async () => {
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => Response.json({ version: 3, generatedAt: "x", state: { version: 3, realms: {} }, seenUploadIds: ["a", "gone"] })],
      [INDEX, "GET", () => Response.json(index(["a", "b"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [scan("install-1", 100)] })],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ records: [scan("install-2", 200)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      tallyPut,
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    // There is no tally yet beside an older market: after the market is saved it reads the uploads the market
    // already holds (a) as well as b, so the count covers the whole window from its first report.
    expect(await store.writeMarket()).toEqual({
      added: 1, scans: 1, remaining: 0, dropped: 0, released: 0, trimmedDays: 0, scanCounts: hidden(2),
      scanTally: { ...tallied(2), catchUp: { read: 2, remaining: 0 } },
    });
    expect(calls.find((c) => c.url.startsWith(INDEX))!.url).toContain("received_at=gte.2026-08-03T12%3A00%3A00.000Z");
    // The market skips a; only the tally's catch-up, after the market write, reads it.
    const aRead = calls.findIndex((c) => c.url.endsWith("uploads/a.json"));
    expect(aRead).toBeGreaterThan(calls.indexOf(marketPut(calls)));
    const body = JSON.parse(marketPut(calls).body);
    expect(body).toMatchObject({ lastReceivedAt: "2026-10-04T01:00:00+00:00", lastIds: ["b"] });
    expect(body.seenUploadIds).toBeUndefined();
  });

  test("a backlog is folded a batch per run, the watermark moving to the last upload folded, and the rest reported", async () => {
    const first = fakeFetch([
      [MARKET, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a", "b", "c"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [scan("install-1", 100)] })],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ records: [scan("install-2", 200)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      tallyPut,
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: first.fn, now, marketBatch: 2 }).writeMarket())
      .toEqual({ added: 2, scans: 2, remaining: 1, dropped: 0, released: 0, trimmedDays: 0, scanCounts: hidden(2), scanTally: tallied(2) });
    expect(first.calls.some((c) => c.url.endsWith("uploads/c.json"))).toBe(false);
    const written = JSON.parse(marketPut(first.calls).body);
    const tallyWritten = first.calls.find((c) => c.method === "PUT" && c.url === TALLY)!.body;
    expect(written).toMatchObject({ lastReceivedAt: "2026-10-04T01:00:00+00:00", lastIds: ["b"] });
    // The next run continues after b; an upload sharing b's time is a tie it still reads.
    const tie = { id: "b2", object_key: "uploads/b2.json", received_at: "2026-10-04T01:00:00+00:00" };
    const second = fakeFetch([
      [MARKET, "GET", () => new Response(JSON.stringify(written), { headers: { etag: '"fixture"' } })],
      [INDEX, "GET", () => Response.json([index(["a", "b", "c"])[1], tie, index(["a", "b", "c"])[2]])],
      [`${R2}uploads/b2.json`, "GET", () => Response.json({ records: [scan("install-4", 250)] })],
      [`${R2}uploads/c.json`, "GET", () => Response.json({ records: [scan("install-3", 300)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      [TALLY, "GET", () => new Response(tallyWritten)],
      tallyPut,
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: second.fn, now, marketBatch: 2 }).writeMarket())
      // Four installs over two runs publish Forever; the count is the whole window's, carried in the tally.
      .toEqual({ added: 2, scans: 2, remaining: 0, dropped: 0, released: 0, trimmedDays: 0, scanCounts: [counted("Forever", 4)], scanTally: tallied(2, 4) });
    expect(second.calls.some((c) => c.url.endsWith("uploads/b.json"))).toBe(false);
    expect(second.calls.find((c) => c.method === "PUT" && c.url === TALLY)!.headers.get("if-match")).toBe('"fixture"');
    const body = JSON.parse(marketPut(second.calls).body);
    expect(body).toMatchObject({ lastReceivedAt: "2026-10-04T02:00:00+00:00", lastIds: ["c"] });
    expect(Object.keys(body.state.realms.forever.items["2589"].open["2026-10-04"])).toEqual(["install-1", "install-2", "install-4", "install-3"]);
  });

  test("an unreadable upload writes nothing, so it is read again next time", async () => {
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a"]))],
      [`${R2}uploads/a.json`, "GET", () => new Response("down", { status: 500 })],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
    await expect(store.writeMarket()).rejects.toThrow(/unreadable/);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  test("pages read the rollup; a missing or failed one is unavailable, never an empty market", async () => {
    const state = { version: 3, realms: {} };
    const ok = fakeFetch([[MARKET, "GET", () => Response.json({ version: 3, generatedAt: "2026-10-04T11:50:00.000Z", state, seenUploadIds: [] })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: ok.fn, now }).loadMarket())
      .toEqual({ state, dataAsOf: "2026-10-04T11:50:00.000Z" });
    // Before the first cron run there is no rollup: that is not "no scans uploaded".
    const missing = fakeFetch([[MARKET, "GET", () => new Response("missing", { status: 404 })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: missing.fn, now }).loadMarket())
      .toEqual({ state: null, dataAsOf: null, unreachable: true });
    const down = fakeFetch([[MARKET, "GET", () => new Response("down", { status: 500 })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: down.fn, now }).loadMarket())
      .toEqual({ state: null, dataAsOf: null, unreachable: true });
  });

  describe("the pages' read of the rollup", () => {
    const state = { version: 3, realms: {} };
    const rollup = () => Response.json({ version: 3, generatedAt: "2026-10-04T11:50:00.000Z", state, seenUploadIds: [] });

    test("pages that arrive together share one read", async () => {
      let reads = 0;
      const fn = (async () => { reads++; await new Promise((r) => setTimeout(r, 5)); return rollup(); }) as typeof fetch;
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
      const all = await Promise.all(Array.from({ length: 20 }, () => store.loadMarket()));
      expect(reads).toBe(1);
      expect(all.every((m) => JSON.stringify(m.state) === JSON.stringify(state))).toBe(true);
      await store.loadMarket();
      expect(reads).toBe(1);
    });

    test("when the rollup cannot be read, the copy held answers for a while and the read waits before it is tried again", async () => {
      let healthy = true;
      let reads = 0;
      const fn = (async () => { reads++; return healthy ? rollup() : new Response("down", { status: 500 }); }) as typeof fetch;
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, cacheMs: 20, marketStaleMs: 400, marketRetryMs: 150 });
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      expect((await store.loadMarket()).state).toEqual(state);
      healthy = false;
      await sleep(30);
      // Past its cache time the read fails, and the copy held is served, not an unrecorded market.
      expect(await store.loadMarket()).toMatchObject({ dataAsOf: "2026-10-04T11:50:00.000Z" });
      expect(reads).toBe(2);
      await store.loadMarket();
      await store.loadMarket();
      expect(reads).toBe(2);
      await sleep(160);
      await store.loadMarket();
      expect(reads).toBe(3);
      // Past the stale limit it is unrecorded again.
      await sleep(400);
      expect(await store.loadMarket()).toEqual({ state: null, dataAsOf: null, unreachable: true });
      // And it recovers on the first good read.
      healthy = true;
      await sleep(160);
      expect((await store.loadMarket()).state).toEqual(state);
    });

    test("a read that never answers does not hold a page past its limit, nor the pages after it", async () => {
      let hang = true;
      let reads = 0;
      let stuck!: () => void;
      const reached = new Promise<void>((resolve) => { stuck = resolve; });
      const fn = (async () => { reads++; if (!hang) return rollup(); stuck(); return new Promise<Response>(() => {}); }) as typeof fetch;
      // A fake clock: the limit passes only when the test moves it, so a busy machine (signing is real work) never
      // lets it lapse early on the read that should answer, and the stuck read costs no real time.
      vi.useFakeTimers();
      try {
        const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, marketReadMs: 60 });
        const both = Promise.all([store.loadMarket(), store.loadMarket()]);
        // Past the limit only once the read is really out (signing the request comes first), as a hung R2 call is.
        await reached;
        await vi.advanceTimersByTimeAsync(60);
        const [first, second] = await both;
        expect(first).toEqual({ state: null, dataAsOf: null, unreachable: true });
        expect(second).toEqual({ state: null, dataAsOf: null, unreachable: true });
        expect(reads).toBe(1);
        // The stuck read is dropped after its limit: the next page starts its own and gets the answer.
        hang = false;
        expect((await store.loadMarket()).state).toEqual(state);
        expect(reads).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  test("every R2 call carries a time limit: 25 s to read, 45 s to write, and the caller's own when it gives one", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        return req.method === "PUT" ? new Response(null) : new Response("{}", { headers: { etag: '"x"' } });
      }) as typeof fetch;
      const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now });
      await store.writeCronRun(false, null, null);
      await store.loadMarket();
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([45_000, 12_000]);
      timeout.mockClear();
      await store.snapshotWork().catch(() => {});
      expect(timeout.mock.calls.every(([ms]) => ms === 25_000 || ms === 10_000)).toBe(true);
    } finally { timeout.mockRestore(); }
  });

  test("local mode folds the local uploads on read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "everloot-market-"));
    mkdirSync(join(dir, "uploads"));
    ["install-1", "install-2", "install-3"].forEach((id, i) =>
      writeFileSync(join(dir, "uploads", `${id}.json`), JSON.stringify({ records: [scan(id, (i + 1) * 100)] })));
    const market = await createUploadStore({ cloud: null, localDir: dir, now, cacheMs: 0 }).loadMarket();
    expect(market.dataAsOf).toBe("2026-10-04T12:00:00.000Z");
    expect(Object.keys(market.state!.realms.forever.items["2589"].open["2026-10-04"])).toHaveLength(3);
  });

  test("installs behind one upload address count once in the rollup", async () => {
    const same = "0123456789abcdef";
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a", "b", "c"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ reporter: same, records: [scan("install-1", 100)] })],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ reporter: same, records: [scan("install-2", 200)] })],
      [`${R2}uploads/c.json`, "GET", () => Response.json({ reporter: same, records: [scan("install-3", 300)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
    ]);
    await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).writeMarket();
    const body = JSON.parse(calls.find((c) => c.method === "PUT")!.body);
    const open = body.state.realms.forever.items["2589"].open["2026-10-04"];
    expect(Object.values(open).map((v) => (v as unknown[])[5])).toEqual([same, same, same]);
    // Three installs, one address: not a public day.
    const { itemMarket } = await import("@kb/market");
    expect(itemMarket(body.state, "Forever", 2589, now()).points).toEqual([]);
  });

  test("an upload names at most 3 realms in the rollup, whatever its file says", async () => {
    const realms = ["Aaa", "Bbb", "Ccc", "Ddd", "Eee"];
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: realms.map((realm) => ({ ...scan("install-1", 100), realm })) })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
    ]);
    await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).writeMarket();
    expect(Object.keys(JSON.parse(calls.find((c) => c.method === "PUT")!.body).state.realms)).toEqual(["aaa", "bbb", "ccc"]);
  });

  test("a rollup past its size limit sheds its oldest closed days and is written, and says so", async () => {
    const { foldMarket, emptyMarket } = await import("@kb/market");
    const day = (d: string, id: string, price: number) => ({ ...scan(id, price), eventId: `scan:${id}:${d}`, scanId: `scan-${id}-${d}`, capturedAt: `${d}T10:00:00Z` });
    const old = ["install-1", "install-2", "install-3"].flatMap((id) => [day("2026-09-10", id, 100), day("2026-09-11", id, 100)]);
    const prev = foldMarket(emptyMarket(), old, now());
    expect(Object.keys(prev.realms.forever!.items["2589"]!.closed)).toEqual(["2026-09-10", "2026-09-11"]);
    const stored = JSON.stringify({ version: 3, generatedAt: "2026-10-04T11:50:00.000Z", state: prev, seenUploadIds: [] });
    const { fn, calls } = fakeFetch([
      [MARKET, "GET", () => new Response(stored, { headers: { etag: '"fixture"' } })],
      [INDEX, "GET", () => Response.json(index(["a"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [scan("install-1", 100)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      tallyPut,
    ]);
    // One byte short of what the whole rollup needs: the oldest day goes, and the rest fits.
    const whole = JSON.stringify({
      version: 3, generatedAt: "2026-10-04T12:00:00.000Z", state: foldMarket(prev, [scan("install-1", 100)], now()),
      lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"],
    });
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, marketMaxBytes: whole.length - 1 });
    expect(await store.writeMarket()).toEqual({ added: 1, scans: 1, remaining: 0, dropped: 0, released: 0, trimmedDays: 1, scanCounts: [counted("Forever", 1)], scanTally: tallied(1) });
    const body = JSON.parse(marketPut(calls).body);
    expect(Object.keys(body.state.realms.forever.items["2589"].closed)).toEqual(["2026-09-11"]);
    expect(Object.keys(body.state.realms.forever.items["2589"].open["2026-10-04"])).toEqual(["install-1"]);
  });

  test("a rollup past its size limit is not written, and one past it on read is unavailable", async () => {
    const big = fakeFetch([
      [MARKET, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [scan("install-1", 100)] })],
    ]);
    await expect(createUploadStore({ cloud, localDir: "unused", fetch: big.fn, now, marketMaxBytes: 200 }).writeMarket()).rejects.toThrow(/size limit/);
    expect(big.calls.some((c) => c.method === "PUT")).toBe(false);
    const state = { version: 3, realms: {} };
    const stored = JSON.stringify({ version: 3, generatedAt: "2026-10-04T11:50:00.000Z", state, seenUploadIds: [] });
    const read = fakeFetch([[MARKET, "GET", () => new Response(stored, { headers: { etag: '"fixture"' } })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: read.fn, now, marketMaxBytes: stored.length - 1 }).loadMarket())
      .toEqual({ state: null, dataAsOf: null, unreachable: true });
  });

  test("a rollup in an old or unknown shape stops a normal run but a rebuild replaces it", async () => {
    const routes = (): Parameters<typeof fakeFetch>[0] => [
      [MARKET, "GET", () => Response.json({ version: 2, state: { version: 2, realms: {} }, seenUploadIds: [] })],
      [INDEX, "GET", () => Response.json(index(["a"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [scan("install-1", 100)] })],
      [MARKET, "PUT", () => new Response(null, { status: 200 })],
      tallyPut,
    ];
    const stuck = fakeFetch(routes());
    await expect(createUploadStore({ cloud, localDir: "unused", fetch: stuck.fn, now }).writeMarket()).rejects.toThrow(/rebuild/);
    expect(stuck.calls.some((c) => c.method === "PUT")).toBe(false);
    const rebuilt = fakeFetch(routes());
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: rebuilt.fn, now }).writeMarket({ rebuild: true })).toEqual({ added: 1, scans: 1, remaining: 0, dropped: 0, released: 0, trimmedDays: 0, scanCounts: hidden(1), scanTally: tallied(1) });
    expect(marketPut(rebuilt.calls).headers.get("if-match")).toBe('"fixture"');
  });

  describe("scan-count tally", () => {
    // One scan in three parts, captured once: the parts arrive in separate uploads.
    const part = (n: number) => ({ ...scan("install-1", 100), eventId: `scan:install-1:${n}`, scanId: "scan-install-1-big", part: n, parts: 3 });
    type Route = Parameters<typeof fakeFetch>[0][number];
    // Upload `a` arrives at 00:00, `b` at 01:00 and so on; the index answers like the real one, from `received_at=gte.`.
    const arrived = (id: string) => `2026-10-04T0${"abcdefghi".indexOf(id)}:00:00+00:00`;
    const indexSince = (ids: string[]) => (url: string) => {
      const since = new URL(url).searchParams.get("received_at")?.replace(/^gte\./, "");
      return Response.json(ids.map((id) => ({ id, object_key: `uploads/${id}.json`, received_at: arrived(id) }))
        .filter((r) => !since || Date.parse(r.received_at) >= Date.parse(since)));
    };
    /** One cron run over the uploads so far, with the tally and market as the last run stored them (null: none). */
    const run = (uploads: Record<string, unknown[]>, stored: string | null, extra: Route[] = [], market: string | null = null) => {
      const ids = Object.keys(uploads);
      return fakeFetch([
        ...extra,
        [MARKET, "GET", () => (market === null ? new Response("missing", { status: 404 }) : new Response(market))],
        [INDEX, "GET", indexSince(ids)],
        ...ids.map((id): Route => [`${R2}uploads/${id}.json`, "GET", () => Response.json({ records: uploads[id] })]),
        [MARKET, "PUT", () => new Response(null, { status: 200 })],
        ...(stored === null ? [] : [[TALLY, "GET", () => new Response(stored)] as Route]),
        tallyPut,
      ]);
    };
    const tallyBody = (calls: Call[]) => calls.find((c) => c.method === "PUT" && c.url === TALLY)!.body;
    const marketBody = (calls: Call[]) => marketPut(calls).body;
    const write = (f: ReturnType<typeof fakeFetch>, opts?: { rebuild?: boolean }) => createUploadStore({ cloud, localDir: "unused", fetch: f.fn, now }).writeMarket(opts);
    const reads = (calls: Call[], id: string) => calls.filter((c) => c.url.endsWith(`uploads/${id}.json`)).length;

    test("a scan whose parts land in separate runs counts once, in the run its last part arrives", async () => {
      const uploads: Record<string, unknown[]> = { a: [part(1)] };
      const first = run({ ...uploads }, null);
      expect(await write(first)).toMatchObject({ scanCounts: [], scanTally: { scans: 1, pending: 1, completed: 0 } });
      uploads.b = [part(2), part(1)];
      const second = run({ ...uploads }, tallyBody(first.calls), [], marketBody(first.calls));
      expect(await write(second)).toMatchObject({ scanCounts: [], scanTally: { scans: 1, pending: 1, completed: 0 } });
      uploads.c = [part(3)];
      const third = run({ ...uploads }, tallyBody(second.calls), [], marketBody(second.calls));
      expect(await write(third)).toMatchObject({ scanCounts: hidden(1), scanTally: { scans: 1, pending: 0, completed: 1 } });
      // The whole scan uploaded again in a later run is not counted again.
      uploads.d = [part(1), part(2), part(3)];
      const fourth = run({ ...uploads }, tallyBody(third.calls), [], marketBody(third.calls));
      const r4 = await write(fourth);
      expect(r4).toMatchObject({ scanCounts: hidden(1), scanTally: { scans: 1, pending: 0, completed: 0 } });
      // Level with the market all along: no run read an upload twice.
      expect(r4.scanTally?.catchUp).toBeUndefined();
      expect(["a", "b", "c"].map((id) => reads(fourth.calls, id))).toEqual([0, 0, 0]);
    });

    test("a failed tally write is recovered by the next run: it reads again what the market folded meanwhile", async () => {
      const uploads: Record<string, unknown[]> = { a: [part(1)] };
      const first = run({ ...uploads }, null);
      await write(first);
      const savedTally = tallyBody(first.calls);
      // Run 2 folds b (part 2) into the market and saves it, but the tally write loses a race (412).
      uploads.b = [part(2)];
      const second = run({ ...uploads }, savedTally, [[TALLY, "PUT", () => new Response(null, { status: 412 })]], marketBody(first.calls));
      const r2 = await write(second);
      // Unfinished: the heartbeat marks the run pending, so the next run is not an idle one that skips the tally.
      expect(r2).toMatchObject({ added: 1, scanTally: { error: "scan tally write failed (412)", unfinished: true } });
      expect(r2.scanCounts).toBeUndefined();
      expect(JSON.parse(marketBody(second.calls))).toMatchObject({ lastReceivedAt: arrived("b"), lastIds: ["b"] });
      // Run 3 starts from the market saved by run 2 (after b) and the tally saved by run 1 (after a).
      uploads.c = [part(3)];
      const third = run({ ...uploads }, savedTally, [], marketBody(second.calls));
      const r3 = await write(third);
      // The market folds c and the tally counts it with the fold; after the market write the tally reads b again (the
      // upload it missed), and the scan completes.
      expect(r3).toMatchObject({ added: 1, scanCounts: hidden(1), scanTally: { scans: 1, pending: 0, completed: 1, catchUp: { read: 1, remaining: 0 } } });
      expect(r3.scanTally?.error).toBeUndefined();
      expect(r3.scanTally?.unfinished).toBeUndefined();
      expect(["a", "b", "c"].map((id) => reads(third.calls, id))).toEqual([0, 1, 1]);
      const marketWrite = third.calls.indexOf(marketPut(third.calls));
      expect(third.calls.findIndex((c) => c.url.endsWith("uploads/b.json"))).toBeGreaterThan(marketWrite);
      const tallyWrite = third.calls.find((c) => c.method === "PUT" && c.url === TALLY)!;
      expect(tallyWrite.headers.get("if-match")).toBe('"fixture"');
      expect(JSON.parse(tallyWrite.body).cursor).toEqual({ lastReceivedAt: arrived("c"), lastIds: ["c"] });
      // Level again: run 4 counts with the market and reads nothing twice.
      uploads.d = [scan("install-2", 100)];
      const fourth = run({ ...uploads }, tallyBody(third.calls), [], marketBody(third.calls));
      const r4 = await write(fourth);
      expect(r4).toMatchObject({ added: 1, scanCounts: hidden(2) });
      expect(r4.scanTally?.catchUp).toBeUndefined();
      expect(["a", "b", "c"].map((id) => reads(fourth.calls, id))).toEqual([0, 0, 0]);
    });

    test("a tally behind the market reports no counts until it is level, even across runs", async () => {
      // A market that has folded a, b and c, and no tally beside it.
      const uploads: Record<string, unknown[]> = { a: [part(1)], b: [part(2)], c: [part(3)] };
      const built = run({ ...uploads }, null);
      await write(built);
      const market = marketBody(built.calls);
      // b cannot be read this run: the catch-up stops before its batch and keeps its cursor. d arrives meanwhile and
      // is counted with the fold.
      uploads.d = [scan("install-2", 100)];
      const blocked = run({ ...uploads }, null, [[`${R2}uploads/b.json`, "GET", () => new Response("down", { status: 500 })]], market);
      const r1 = await write(blocked);
      expect(r1).toMatchObject({ added: 1, scanTally: { catchUp: { read: 0, remaining: 3 }, unfinished: true } });
      expect(r1.scanCounts).toBeUndefined();
      expect(r1.scanTally?.error).toBeUndefined();
      // The gap left over is saved with the tally: a to c still to read, d read already.
      const saved = JSON.parse(tallyBody(blocked.calls));
      expect(saved.cursor).toEqual({ lastReceivedAt: null, lastIds: [] });
      expect(saved.gap).toEqual({ to: { lastReceivedAt: arrived("c"), lastIds: ["c"] }, ahead: { lastReceivedAt: arrived("d"), lastIds: ["d"] } });
      // The next run reads only the gap, not d again, and reports the whole window.
      const next = run({ ...uploads }, tallyBody(blocked.calls), [], marketBody(blocked.calls));
      expect(await write(next)).toMatchObject({ scanCounts: hidden(2), scanTally: { scans: 2, completed: 1, catchUp: { read: 3, remaining: 0 } } });
      expect(reads(next.calls, "d")).toBe(0);
      const level = JSON.parse(tallyBody(next.calls));
      expect(level.cursor).toEqual({ lastReceivedAt: arrived("d"), lastIds: ["d"] });
      expect(level.gap).toBeUndefined();
    });

    test("a stored tally over its size limit is not read into memory: the count starts again", async () => {
      // A body that never ends unless the reader stops: only the size limit ends the read.
      let pulled = 0;
      const endless = () => new Response(new ReadableStream<Uint8Array>({
        pull(controller) { pulled += 1; controller.enqueue(new Uint8Array(1024 * 1024).fill(32)); },
      }));
      const big = run({ a: [scan("install-1", 100)] }, null, [[TALLY, "GET", endless]]);
      expect(await write(big)).toMatchObject({ scanCounts: hidden(1), scanTally: tallied(1) });
      expect(pulled).toBeLessThanOrEqual(12);
      expect(big.calls.find((c) => c.method === "PUT" && c.url === TALLY)!.headers.get("if-match")).toBe('"fixture"');
      // A declared length over the limit is refused before the body is read.
      pulled = 0;
      const declared = run({ a: [scan("install-1", 100)] }, null, [[TALLY, "GET", () => {
        const res = endless();
        res.headers.set("content-length", String(9 * 1024 * 1024));
        return res;
      }]]);
      expect(await write(declared)).toMatchObject({ scanCounts: hidden(1), scanTally: tallied(1) });
      expect(pulled).toBeLessThanOrEqual(1);
    });

    test("a tally that cannot be read or saved never stops the market: the count is left out and the error reported", async () => {
      const unreadable = run({ a: [scan("install-1", 100)] }, null, [[TALLY, "GET", () => new Response("down", { status: 500 })]]);
      const r1 = await createUploadStore({ cloud, localDir: "unused", fetch: unreadable.fn, now }).writeMarket();
      expect(r1).toMatchObject({ added: 1, scanTally: { error: "scan tally read failed (500)", unfinished: true } });
      expect(r1.scanCounts).toBeUndefined();
      expect(marketPut(unreadable.calls)).toBeDefined();
      // An unreadable tally is never overwritten by a run that could not read it.
      expect(unreadable.calls.some((c) => c.method === "PUT" && c.url === TALLY)).toBe(false);

      const conflict = run({ a: [scan("install-1", 100)] }, null, [[TALLY, "PUT", () => new Response(null, { status: 412 })]]);
      const r2 = await createUploadStore({ cloud, localDir: "unused", fetch: conflict.fn, now }).writeMarket();
      expect(r2).toMatchObject({ added: 1, scanTally: { error: "scan tally write failed (412)", unfinished: true } });
      expect(r2.scanCounts).toBeUndefined();
      expect(marketPut(conflict.calls)).toBeDefined();
    });

    test("a tally without a strong ETag is reported but not retried: a retry would fail the same", async () => {
      const base = run({ a: [scan("install-1", 100)] }, JSON.stringify({ version: 1, scans: {}, cursor: { lastReceivedAt: null, lastIds: [] } }));
      // The fixture fetch gives every read a strong ETag; this storage answers the tally with a weak one.
      const weak = { ...base, fn: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const res = await base.fn(input, init);
        const req = input instanceof Request ? input : null;
        if (req?.url === TALLY && req.method === "GET") return new Response(res.body, { status: res.status, headers: { etag: 'W/"weak"' } });
        return res;
      }) as typeof fetch };
      const r = await write(weak);
      expect(r).toMatchObject({ added: 1, scanTally: { error: "scan tally has no strong ETag" } });
      expect(r.scanTally?.unfinished).toBeUndefined();
    });

    test("catch-up stops at the market's place: an upload tied with it but not folded yet waits for the fold", async () => {
      // b and b2 arrive in the same instant; a market from before the watermark folds two uploads this run (a, b), so
      // the tie straddles the fold limit and b2 is left for the next run.
      const at = (h: number) => `2026-10-04T0${h}:00:00+00:00`;
      const rows = [["a", at(0)], ["b", at(1)], ["b2", at(1)]].map(([id, received_at]) => ({ id, object_key: `uploads/${id}.json`, received_at }));
      const installs: Record<string, string> = { a: "install-1", b: "install-2", b2: "install-3" };
      const f = fakeFetch([
        [MARKET, "GET", () => Response.json({ version: 3, generatedAt: "x", state: { version: 3, realms: {} }, seenUploadIds: ["gone"] })],
        [INDEX, "GET", () => Response.json(rows)],
        ...rows.map((r): Route => [`${R2}${r.object_key}`, "GET", () => Response.json({ records: [scan(installs[r.id]!, 100)] })]),
        [MARKET, "PUT", () => new Response(null, { status: 200 })],
        tallyPut,
      ]);
      const result = await createUploadStore({ cloud, localDir: "unused", fetch: f.fn, now, marketBatch: 2 }).writeMarket();
      // The market's place is b; the catch-up reads up to it and not b2, so the count holds what the market holds.
      expect(JSON.parse(marketBody(f.calls))).toMatchObject({ lastReceivedAt: at(1), lastIds: ["b"] });
      expect(result).toMatchObject({ added: 2, remaining: 1, scanCounts: hidden(2), scanTally: { catchUp: { read: 2, remaining: 0 } } });
      expect(reads(f.calls, "b2")).toBe(0);
      expect(JSON.parse(tallyBody(f.calls)).cursor).toEqual({ lastReceivedAt: at(1), lastIds: ["b"] });
    });

    test("catch-up keeps microsecond receive times apart: an upload just before the market's place in the same millisecond is read", async () => {
      // b and c arrive 800 microseconds apart, inside one millisecond: Date.parse gives both the same value. The
      // market's place is c; b is strictly before it and already folded, so the catch-up must read it.
      const rows = [
        ["a", "2026-10-04T00:00:00+00:00"],
        ["b", "2026-10-04T23:00:00.1231+00:00"],
        ["c", "2026-10-04T23:00:00.1239+00:00"],
      ].map(([id, received_at]) => ({ id, object_key: `uploads/${id}.json`, received_at }));
      expect(Date.parse(rows[1]!.received_at)).toBe(Date.parse(rows[2]!.received_at));
      const installs: Record<string, string> = { a: "install-1", b: "install-2", c: "install-3" };
      const f = fakeFetch([
        [MARKET, "GET", () => Response.json({ version: 3, generatedAt: "x", state: { version: 3, realms: {} }, seenUploadIds: ["gone"] })],
        [INDEX, "GET", () => Response.json(rows)],
        ...rows.map((r): Route => [`${R2}${r.object_key}`, "GET", () => Response.json({ records: [scan(installs[r.id]!, 100)] })]),
        [MARKET, "PUT", () => new Response(null, { status: 200 })],
        tallyPut,
      ]);
      const result = await createUploadStore({ cloud, localDir: "unused", fetch: f.fn, now }).writeMarket();
      expect(JSON.parse(marketBody(f.calls))).toMatchObject({ lastReceivedAt: rows[2]!.received_at, lastIds: ["c"] });
      // Three scanners make the realm public, so the count carries its name; all three scans are counted.
      expect(result).toMatchObject({ added: 3, scanCounts: [{ realm: "Forever", scans: 3, scanners: 3 }], scanTally: { catchUp: { read: 3, remaining: 0 } } });
      // One read by the market fold and one by the catch-up: b is not dropped.
      expect(reads(f.calls, "b")).toBe(2);
    });

    test("receive times compare to the microsecond, whatever the zone spelling", () => {
      expect(receivedKey("2026-10-04T23:00:00.1231+00:00")).toBe("2026-10-04T23:00:00.123100");
      expect(receivedKey("2026-10-04T23:00:00.1231+00:00")).not.toBe(receivedKey("2026-10-04T23:00:00.1239+00:00"));
      expect(receivedKey("2026-10-04T23:00:00.1231+00:00") < receivedKey("2026-10-04T23:00:00.1239+00:00")).toBe(true);
      expect(receivedKey("2026-10-04T23:00:00.123100Z")).toBe(receivedKey("2026-10-04 23:00:00.1231+00"));
      expect(receivedKey("2026-10-05T01:00:00.5+02:00")).toBe("2026-10-04T23:00:00.500000");
      expect(receivedKey("2026-10-04T23:00:00+00:00")).toBe("2026-10-04T23:00:00.000000");
      expect(receivedKey("not a time")).toBe("not a time");
    });

    test("catch-up keeps to its time budget: one bounded index page, and no read once the budget is spent", async () => {
      const uploads: Record<string, unknown[]> = { a: [part(1)], b: [part(2)], c: [part(3)] };
      const built = run({ ...uploads }, null);
      await write(built);
      uploads.d = [scan("install-2", 100)];
      // The listing is one page, up to the market's place, sized for the uploads it may read.
      const listed = run({ ...uploads }, null, [], marketBody(built.calls));
      await write(listed);
      const catchUpList = listed.calls.filter((c) => c.url.startsWith(INDEX))[1]!.url;
      expect(catchUpList).toContain(`received_at=lte.${encodeURIComponent(arrived("c"))}`);
      expect(catchUpList).toContain("limit=501");
      expect(catchUpList).not.toContain("offset=");
      // With no time left the catch-up reads nothing: the market is saved, the counts stay off and the run is pending.
      const spent = run({ ...uploads }, null, [], marketBody(built.calls));
      const r = await createUploadStore({ cloud, localDir: "unused", fetch: spent.fn, now, tallyCatchUpMs: 0 }).writeMarket();
      expect(r).toMatchObject({ added: 1, scanTally: { catchUp: { read: 0 }, unfinished: true } });
      expect(r.scanTally!.catchUp!.remaining).toBeGreaterThan(0);
      expect(r.scanCounts).toBeUndefined();
      expect(["a", "b", "c"].map((id) => reads(spent.calls, id))).toEqual([0, 0, 0]);
      expect(spent.calls.filter((c) => c.url.startsWith(INDEX))).toHaveLength(1);
      // The gap is saved, so the next run with time reads it.
      expect(JSON.parse(tallyBody(spent.calls)).gap).toEqual({ to: { lastReceivedAt: arrived("c"), lastIds: ["c"] }, ahead: { lastReceivedAt: arrived("d"), lastIds: ["d"] } });
    });

    test("a tally of the wrong shape starts again from empty and is replaced; a rebuild starts it empty", async () => {
      const junk = run({ a: [scan("install-1", 100)] }, JSON.stringify({ version: 9 }));
      expect(await createUploadStore({ cloud, localDir: "unused", fetch: junk.fn, now }).writeMarket())
        .toMatchObject({ scanCounts: hidden(1), scanTally: tallied(1) });
      expect(junk.calls.find((c) => c.method === "PUT" && c.url === TALLY)!.headers.get("if-match")).toBe('"fixture"');

      const counted1 = run({ a: [scan("install-1", 100)] }, null);
      await createUploadStore({ cloud, localDir: "unused", fetch: counted1.fn, now }).writeMarket();
      // The same upload folded again by a rebuild is counted once, not added to the stored tally.
      const rebuild = run({ a: [scan("install-1", 100)], b: [scan("install-2", 100)] }, tallyBody(counted1.calls));
      expect(await createUploadStore({ cloud, localDir: "unused", fetch: rebuild.fn, now }).writeMarket({ rebuild: true }))
        .toMatchObject({ scanCounts: hidden(2), scanTally: tallied(2) });
    });
  });
});

describe("completion rollup", () => {
  const COMPLETION = `${R2}snapshots/completion.json`;
  const INDEX = "https://sb.example/rest/v1/uploads";
  const title = (installId: string, n: number) => ({ kind: "title_catalog", eventId: `t:${installId}:${n}`, installId, capturedAt, titleId: 4, name: "Private" });
  const index = (ids: string[]) => ids.map((id, i) => ({ id, object_key: `uploads/${id}.json`, received_at: `2026-10-04T0${i}:00:00+00:00` }));

  test("the cron folds uploads into its own object, and the next run starts after the last one it read", async () => {
    const first = fakeFetch([
      [COMPLETION, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a", "b"]))],
      [`${R2}uploads/a.json`, "GET", () => Response.json({ records: [title("install-1", 1), lootRow()] })],
      [`${R2}uploads/b.json`, "GET", () => Response.json({ records: [title("install-2", 1)] })],
      [COMPLETION, "PUT", () => new Response(null, { status: 200 })],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: first.fn, now }).writeCompletion()).toEqual({ added: 2, remaining: 0, trimmed: 0, rebuilding: false });
    const put = first.calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("if-none-match")).toBe("*");
    const stored = JSON.parse(put.body);
    expect(stored).toMatchObject({ version: 2, lastReceivedAt: "2026-10-04T01:00:00+00:00", lastIds: ["b"] });
    expect(stored.state.catalog.t["4"][0].v).toEqual(["i:install-1", "i:install-2"]);

    const second = fakeFetch([
      [COMPLETION, "GET", () => Response.json(stored)],
      [INDEX, "GET", () => Response.json([...index(["a", "b"]).slice(1), { id: "c", object_key: "uploads/c.json", received_at: "2026-10-04T02:00:00+00:00" }])],
      [`${R2}uploads/c.json`, "GET", () => Response.json({ records: [title("install-3", 1)] })],
      [COMPLETION, "PUT", () => new Response(null, { status: 200 })],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: second.fn, now }).writeCompletion()).toEqual({ added: 1, remaining: 0, trimmed: 0, rebuilding: false });
    expect(second.calls.find((c) => c.url.startsWith(INDEX))!.url).toContain("received_at=gte.2026-10-04T01%3A00%3A00%2B00%3A00");
    expect(second.calls.some((c) => c.url.endsWith("uploads/b.json"))).toBe(false);
    const put2 = second.calls.find((c) => c.method === "PUT")!;
    expect(put2.headers.get("if-match")).toBe('"fixture"');
    expect(JSON.parse(put2.body).state.catalog.t["4"][0].v).toHaveLength(3);
  });

  test("the corpus every page reads carries no completion row; only the completion read does", async () => {
    const dir = mkdtempSync(join(tmpdir(), "everloot-completion-"));
    mkdirSync(join(dir, "uploads"));
    ["install-1", "install-2", "install-3"].forEach((id) =>
      writeFileSync(join(dir, "uploads", `${id}.json`), JSON.stringify({ records: [title(id, 1), { ...lootRow(), installId: id, eventId: `l:${id}` }] })));
    const store = createUploadStore({ cloud: null, localDir: dir, now, cacheMs: 0 });
    const corpus = await store.loadCorpus();
    expect(corpus.records.length).toBeGreaterThan(0);
    expect(corpus.records.some((r) => (r as { kind: string }).kind === "title_catalog")).toBe(false);
    const completion = await store.loadCompletion();
    expect(completion.state!.catalog.t["4"][0].v).toHaveLength(3);
  });

  test("a missing or failed rollup is unavailable, never an empty one", async () => {
    const missing = fakeFetch([[COMPLETION, "GET", () => new Response("missing", { status: 404 })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: missing.fn, now }).loadCompletion())
      .toEqual({ state: null, dataAsOf: null, unreachable: true });
    const odd = fakeFetch([[COMPLETION, "GET", () => Response.json({ version: 2, state: { version: 1 }, lastIds: [] })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: odd.fn, now }).loadCompletion())
      .toEqual({ state: null, dataAsOf: null, unreachable: true });
  });

  /** R2 and the upload index in memory: objects are really stored, and the index honours received_at=gte. */
  function memoryCloud(uploads: Record<string, unknown>, rows: { id: string; object_key: string; received_at: string }[], onPut?: (key: string) => void) {
    const objects = new Map<string, string>();
    const etags = new Map<string, string>();
    let version = 0;
    const reads: string[] = [];
    const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.url.startsWith(INDEX)) {
        const since = /received_at=gte\.([^&]+)/.exec(req.url);
        return Response.json(rows.filter((r) => !since || r.received_at >= decodeURIComponent(since[1])));
      }
      const key = decodeURIComponent(new URL(req.url).pathname.split("/everloot-uploads/")[1]);
      if (key.startsWith("uploads/")) {
        reads.push(key);
        return key in uploads ? Response.json(uploads[key]) : new Response("gone", { status: 404 });
      }
      if (req.method === "GET") return objects.has(key) ? new Response(objects.get(key), { headers: { etag: etags.get(key)! } }) : new Response("missing", { status: 404 });
      if (req.method === "HEAD") return objects.has(key) ? new Response(null, { headers: { etag: etags.get(key)! } }) : new Response(null, { status: 404 });
      if (req.method === "PUT") {
        objects.set(key, await req.text()); etags.set(key, `"v${++version}"`);
        onPut?.(key);
        return new Response(null, { status: 200 });
      }
      if (req.method === "DELETE") {
        const match = req.headers.get("if-match");
        if (match && match !== etags.get(key)) return new Response(null, { status: 412 });
        objects.delete(key); etags.delete(key);
        return new Response(null, { status: 204 });
      }
      return new Response("no route", { status: 404 });
    }) as typeof fetch;
    /** Another run writing an object directly (a concurrent ?rebuild=1). */
    const write = (key: string, body: string) => { objects.set(key, body); etags.set(key, `"v${++version}"`); };
    return { fn, objects, reads, write };
  }
  const SERVED = "snapshots/completion.json";
  const REBUILD = "snapshots/completion-rebuild.json";
  const stamp = (i: number) => `2026-10-04T0${Math.floor(i / 3600)}:${String(Math.floor(i / 60) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}+00:00`;
  const many = (n: number) => {
    const rows = Array.from({ length: n }, (_, i) => ({ id: `u${i}`, object_key: `uploads/u${i}.json`, received_at: stamp(i) }));
    const uploads: Record<string, unknown> = Object.fromEntries(rows.map((r, i) => [r.object_key, { records: [title(`install-${i}`, 1)] }]));
    return { rows, uploads };
  };

  test("a run folds at most a batch; a rebuild is folded aside and replaces the served rollup only when complete", async () => {
    const { rows, uploads } = many(3);
    const mem = memoryCloud(uploads, rows);
    const store = () => createUploadStore({ cloud, localDir: "unused", fetch: mem.fn, now, completionBatch: 2 });
    const voters = (key: string) => JSON.parse(mem.objects.get(key)!).state.catalog.t["4"][0].v.length;
    expect(await store().writeCompletion()).toEqual({ added: 2, remaining: 1, trimmed: 0, rebuilding: false });
    expect(JSON.parse(mem.objects.get(SERVED)!)).toMatchObject({ lastReceivedAt: stamp(1), lastIds: ["u1"] });
    expect(await store().writeCompletion()).toEqual({ added: 1, remaining: 0, trimmed: 0, rebuilding: false });
    expect(voters(SERVED)).toBe(3);
    expect(await store().writeCompletion()).toEqual({ added: 0, remaining: 0, trimmed: 0, rebuilding: false });
    // A rebuild starts aside: the served rollup keeps its complete lists meanwhile.
    expect(await store().writeCompletion({ rebuild: true })).toEqual({ added: 2, remaining: 1, trimmed: 0, rebuilding: true });
    expect(voters(SERVED)).toBe(3);
    expect(voters(REBUILD)).toBe(2);
    // The next ordinary run continues the rebuild, swaps it in and removes it.
    expect(await store().writeCompletion()).toEqual({ added: 1, remaining: 0, trimmed: 0, rebuilding: false });
    expect(mem.objects.has(REBUILD)).toBe(false);
    expect(voters(SERVED)).toBe(3);
  });

  test("a ?rebuild=1 that starts between a finished rebuild's swap and its cleanup is not deleted", async () => {
    const { rows, uploads } = many(3);
    let racing = false;
    const mem = memoryCloud(uploads, rows, (key) => {
      // The moment the finished rebuild is swapped in, another run starts a new rebuild.
      if (racing && key === SERVED) { racing = false; mem.write(REBUILD, JSON.stringify({ version: 2, generatedAt: "x", state: { version: 2, catalog: { a: {}, f: {}, t: {}, q: {} }, owned: {} }, lastReceivedAt: null, lastIds: [] })); }
    });
    const store = () => createUploadStore({ cloud, localDir: "unused", fetch: mem.fn, now, completionBatch: 2 });
    await store().writeCompletion({ rebuild: true });
    expect(mem.objects.has(REBUILD)).toBe(true);
    racing = true;
    expect(await store().writeCompletion()).toMatchObject({ remaining: 0, rebuilding: false });
    // The new rebuild survived, and the next run continues it.
    expect(JSON.parse(mem.objects.get(REBUILD)!).lastReceivedAt).toBeNull();
    expect(await store().writeCompletion()).toMatchObject({ added: 2, rebuilding: true });
  });

  test("a run stops at its time budget after a whole batch and saves its place, so no input can stall the rollup", async () => {
    const { rows, uploads } = many(130);
    const mem = memoryCloud(uploads, rows);
    const run = () => createUploadStore({ cloud, localDir: "unused", fetch: mem.fn, now, completionBudgetMs: 0 }).writeCompletion();
    expect(await run()).toMatchObject({ added: 64, remaining: 66 });
    expect(JSON.parse(mem.objects.get(SERVED)!).lastReceivedAt).toBe(stamp(63));
    expect(await run()).toMatchObject({ added: 64, remaining: 2 });
    expect(await run()).toMatchObject({ added: 2, remaining: 0 });
    expect(JSON.parse(mem.objects.get(SERVED)!).state.catalog.t["4"][0].v).toHaveLength(64);
  });

  test("an unreadable upload keeps the batches before it and fails, so the next run starts at it", async () => {
    const { rows, uploads } = many(100);
    delete uploads["uploads/u70.json"];
    const mem = memoryCloud(uploads, rows);
    const run = () => createUploadStore({ cloud, localDir: "unused", fetch: mem.fn, now }).writeCompletion();
    await expect(run()).rejects.toThrow(/unreadable; the uploads before it were saved/);
    expect(JSON.parse(mem.objects.get(SERVED)!).lastReceivedAt).toBe(stamp(63));
    mem.reads.length = 0;
    await expect(run()).rejects.toThrow(/unreadable/);
    // Reads of a batch run in parallel after each request is signed, so their order is not fixed: the run
    // starts at u64 when no earlier upload is read and u64 is.
    const read = mem.reads.map((key) => Number(/u(\d+)\.json$/.exec(key)![1]));
    expect(Math.min(...read)).toBe(64);
  });

  test("when the grant lookup fails, a trim keeps every character of an install that holds a grant", async () => {
    const rows = Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, object_key: `uploads/u${i}.json`, received_at: stamp(i) }));
    const uploads = Object.fromEntries(rows.map((r, i) => [r.object_key, { publicationGrants: ["a".repeat(64)], records: [
      { kind: "quest_owned", installId: `install-${i}`, eventId: `q:${i}`, capturedAt, characterKey: "0a1b2c3d", class: "MAGE", level: 40, questIds: [1, 2, 3] },
      ...Array.from({ length: 40 }, (_, k) => ({ ...title(`install-${i}`, k), titleId: 100 + i * 40 + k, name: `Junk ${i} ${k}` })),
    ] }]));
    const mem = memoryCloud(uploads, rows);
    const result = await createUploadStore({ cloud, localDir: "unused", fetch: mem.fn, now, completionMaxBytes: 9000 })
      .writeCompletion({ authority: async () => { throw new Error("sharing store down"); } });
    expect(result.trimmed).toBeGreaterThan(0);
    const owned = JSON.parse(mem.objects.get(SERVED)!).state.owned;
    expect(Object.values(owned).map((i) => Object.keys((i as { characters: object }).characters).length)).toEqual([1, 1, 1, 1]);
  });

  test("a stored rollup with an install called __proto__ reads back as an ordinary install", async () => {
    const records = [{ kind: "title_owned", installId: "__proto__", eventId: "p:1", capturedAt, characterKey: "0a1b2c3d", class: "MAGE", level: 40, titleIds: [4] }];
    const mem = memoryCloud({ "uploads/u0.json": { records } }, [{ id: "u0", object_key: "uploads/u0.json", received_at: stamp(0) }]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: mem.fn, now, cacheMs: 0 });
    await store.writeCompletion();
    expect(mem.objects.get(SERVED)).toContain('"__proto__":{');
    const read = await store.loadCompletion();
    expect(Object.keys(read.state!.owned)).toEqual(["__proto__"]);
    expect(read.state!.owned["__proto__"].characters["0a1b2c3d"].t).toEqual([4]);
    expect(read.state!.owned["constructor"]).toBeUndefined();
  });

  test("installs behind one upload address vote once, and the address hash never reaches what is read", async () => {
    const same = "0123456789abcdef";
    const { fn, calls } = fakeFetch([
      [COMPLETION, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a", "b", "c"]))],
      ...["a", "b", "c"].map((id, i): Parameters<typeof fakeFetch>[0][number] =>
        [`${R2}uploads/${id}.json`, "GET", () => Response.json({ reporter: same, records: [title(`install-${i + 1}`, 1)] })]),
      [COMPLETION, "PUT", () => new Response(null, { status: 200 })],
    ]);
    await createUploadStore({ cloud, localDir: "unused", fetch: fn, now }).writeCompletion();
    const body = JSON.parse(calls.find((c) => c.method === "PUT")!.body);
    expect(body.state.catalog.t["4"][0].v).toEqual([`r:${same}`]);
    const { agreedCatalog } = await import("@kb/completion-rollup");
    expect(agreedCatalog(body.state).titles.size).toBe(0);
  });

  test("a rollup heading past its size limit is trimmed and written, not refused; one past it on read is unavailable", async () => {
    const junk = (id: string, n: number) => ({ records: Array.from({ length: 40 }, (_, i) => ({ ...title(id, n * 100 + i), titleId: 1000 + n * 100 + i, name: `Junk ${n} ${i}` })) });
    const big = fakeFetch([
      [COMPLETION, "GET", () => new Response("missing", { status: 404 })],
      [INDEX, "GET", () => Response.json(index(["a", "b", "c", "d"]))],
      ...["a", "b", "c", "d"].map((id, n): Parameters<typeof fakeFetch>[0][number] => [`${R2}uploads/${id}.json`, "GET", () => Response.json(junk(`install-${n + 1}`, n))]),
      [COMPLETION, "PUT", () => new Response(null, { status: 200 })],
    ]);
    const result = await createUploadStore({ cloud, localDir: "unused", fetch: big.fn, now, completionMaxBytes: 6000 }).writeCompletion({
      authority: async () => ({ grants: [], suppressions: [] }),
    });
    expect(result.added).toBe(4);
    expect(result.trimmed).toBeGreaterThan(0);
    const put = big.calls.find((c) => c.method === "PUT")!;
    expect(Buffer.byteLength(put.body)).toBeLessThanOrEqual(6000);
    const read = fakeFetch([[COMPLETION, "GET", () => new Response(put.body, { headers: { etag: '"fixture"' } })]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: read.fn, now, completionMaxBytes: put.body.length - 1 }).loadCompletion())
      .toEqual({ state: null, dataAsOf: null, unreachable: true });
  });
});

describe("census by day", () => {
  const DAYS = `${R2}snapshots/census/`;
  const CENSUS_INDEX = `${DAYS}index.json`;
  const SINGLE = `${R2}snapshots/census.json`;
  const INDEX = "https://sb.example/rest/v1/uploads";
  /** A stored census_self row for one character key (64 hex), as intake writes it, dated by its event id. */
  const self = (installId: string, key: string, level = 20, day = "2026-10-04") => ({
    kind: "census_self", installId, capturedAt, eventId: `census_self:${day}:${key.slice(0, 24)}`,
    characterKey: key, serverId: 4395, race: "Orc", class: "SHAMAN", level, faction: "Horde", realm: "Forever",
  });
  const key = (c: string) => c.repeat(64);
  const index = (ids: string[]) => ids.map((id, i) => ({ id, object_key: `uploads/${id}.json`, received_at: `2026-10-04T0${i}:00:00+00:00` }));
  const uploads: Record<string, unknown[]> = {
    a: [self("install-1", key("a")), lootRow()],
    b: [self("install-2", key("b"))],
    c: [self("install-1", key("a"), 22)],
    d: [self("install-3", key("d"), 30, "2026-10-03")],
  };
  const objectRoutes = Object.entries(uploads).map(([id, records]) => [`${R2}uploads/${id}.json`, "GET", () => Response.json({ records })] as [string, string, () => Response]);
  const ok = () => new Response(null, { status: 200 });
  const missing = () => new Response("missing", { status: 404 });
  const day = (d: string, rows: unknown[]) => ({ version: 2, day: d, rows });
  const levels = (rows: { characterKey: string; level: number }[]) => rows.map((r) => [r.characterKey.slice(0, 1), r.level]);
  const puts = (calls: { method: string; url: string }[]) => calls.filter((c) => c.method === "PUT").map((c) => c.url.slice(R2.length));

  test("the first run folds every upload into one file per day and the index last; it equals a full read", async () => {
    const { fn, calls } = fakeFetch([
      [CENSUS_INDEX, "GET", missing], [SINGLE, "GET", missing],
      [INDEX, "GET", () => Response.json(index(["a", "b", "c", "d"]))],
      ...objectRoutes,
      [DAYS, "PUT", ok],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, trusted: new Set() });
    expect(await store.writeCensus()).toEqual({ added: 4, rows: 3, remaining: 0 });
    expect(puts(calls)).toEqual(["snapshots/census/2026-10-03.json", "snapshots/census/2026-10-04.json", "snapshots/census/index.json"]);
    const body = (url: string) => JSON.parse(calls.find((c) => c.method === "PUT" && c.url === `${R2}${url}`)!.body);
    // Last write wins for one install and event: the level 22 copy from upload c.
    expect(levels(body("snapshots/census/2026-10-04.json").rows)).toEqual([["a", 22], ["b", 20]]);
    expect(body("snapshots/census/2026-10-03.json")).toMatchObject({ version: 2, day: "2026-10-03" });
    const written = body("snapshots/census/index.json");
    expect(written).toEqual({ version: 2, generatedAt: "2026-10-04T12:00:00.000Z", days: { "2026-10-03": 1, "2026-10-04": 2 }, lastReceivedAt: "2026-10-04T03:00:00+00:00", lastIds: ["d"] });
    expect(calls.find((c) => c.url === CENSUS_INDEX && c.method === "PUT")!.headers.get("if-none-match")).toBe("*");
    // A page reads the day files back to the same rows one fold of every upload gives.
    const read = fakeFetch([
      [CENSUS_INDEX, "GET", () => Response.json(written)],
      [`${DAYS}2026-10-03.json`, "GET", () => Response.json(body("snapshots/census/2026-10-03.json"))],
      [`${DAYS}2026-10-04.json`, "GET", () => Response.json(body("snapshots/census/2026-10-04.json"))],
    ]);
    const full = fakeFetch([[CENSUS_INDEX, "GET", missing], [SINGLE, "GET", missing], [INDEX, "GET", () => Response.json(index(["a", "b", "c", "d"]))], ...objectRoutes]);
    expect((await createUploadStore({ cloud, localDir: "unused", fetch: read.fn, now, trusted: new Set() }).loadCensus()).rows)
      .toEqual((await createUploadStore({ cloud, localDir: "unused", fetch: full.fn, now, trusted: new Set() }).loadCensus()).rows);
  });

  test("a later run reads and rewrites only the days its new rows fall on, then the index; an idle run reads only the index", async () => {
    const stored = { version: 2, generatedAt: "2026-10-04T01:00:00.000Z", days: { "2026-10-03": 5, "2026-10-04": 1 }, lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"] };
    const { fn, calls } = fakeFetch([
      [CENSUS_INDEX, "GET", () => Response.json(stored)],
      [`${DAYS}2026-10-04.json`, "GET", () => Response.json(day("2026-10-04", [self("install-1", key("a"))]))],
      [INDEX, "GET", () => Response.json(index(["a", "b"]))],
      ...objectRoutes,
      [DAYS, "PUT", ok],
    ]);
    const store = createUploadStore({ cloud, localDir: "unused", fetch: fn, now, trusted: new Set() });
    expect(await store.writeCensus()).toEqual({ added: 1, rows: 7, remaining: 0 });
    expect(calls.find((c) => c.url.startsWith(INDEX))!.url).toContain("received_at=gte.2026-10-04T00%3A00%3A00%2B00%3A00");
    expect(calls.some((c) => c.url.endsWith("uploads/a.json"))).toBe(false);
    // The 10-03 file is neither read nor written: no new row falls on it.
    expect(calls.some((c) => c.url.endsWith("2026-10-03.json"))).toBe(false);
    expect(calls.some((c) => c.url === SINGLE)).toBe(false);
    expect(puts(calls)).toEqual(["snapshots/census/2026-10-04.json", "snapshots/census/index.json"]);
    const dayPut = calls.find((c) => c.method === "PUT" && c.url.endsWith("2026-10-04.json"))!;
    expect(dayPut.headers.get("if-match")).toBe('"fixture"');
    expect(levels(JSON.parse(dayPut.body).rows)).toEqual([["a", 20], ["b", 20]]);
    const indexPut = calls.find((c) => c.method === "PUT" && c.url === CENSUS_INDEX)!;
    expect(indexPut.headers.get("if-match")).toBe('"fixture"');
    expect(JSON.parse(indexPut.body)).toMatchObject({ days: { "2026-10-03": 5, "2026-10-04": 2 }, lastReceivedAt: "2026-10-04T01:00:00+00:00", lastIds: ["b"] });
    calls.length = 0;
    expect(await store.writeCensus({ idle: true })).toEqual({ added: 0, rows: 6, remaining: 0, skipped: true });
    expect(calls.map((c) => c.url)).toEqual([CENSUS_INDEX]);
  });

  test("a new day gets a new file, written only if none exists", async () => {
    const stored = { version: 2, generatedAt: "2026-10-04T01:00:00.000Z", days: { "2026-10-04": 1 }, lastReceivedAt: "2026-10-04T02:00:00+00:00", lastIds: ["c"] };
    const { fn, calls } = fakeFetch([
      [CENSUS_INDEX, "GET", () => Response.json(stored)],
      [`${DAYS}2026-10-03.json`, "GET", missing],
      [`${DAYS}2026-10-04.json`, "GET", () => Response.json(day("2026-10-04", [self("install-1", key("a"))]))],
      // What the index answers past the watermark: c (already folded, at the watermark) and d.
      [INDEX, "GET", () => Response.json(index(["a", "b", "c", "d"]).slice(2))],
      ...objectRoutes,
      [DAYS, "PUT", ok],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: fn, now, trusted: new Set() }).writeCensus()).toEqual({ added: 1, rows: 2, remaining: 0 });
    expect(calls.find((c) => c.method === "PUT" && c.url.endsWith("2026-10-03.json"))!.headers.get("if-none-match")).toBe("*");
  });

  test("a listed day whose file is missing stops the run before anything is written, so its rows are never dropped", async () => {
    const stored = { version: 2, generatedAt: "2026-10-04T01:00:00.000Z", days: { "2026-10-04": 3 }, lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"] };
    const { fn, calls } = fakeFetch([
      [CENSUS_INDEX, "GET", () => Response.json(stored)],
      [`${DAYS}2026-10-04.json`, "GET", missing],
      [INDEX, "GET", () => Response.json(index(["a", "b"]))],
      ...objectRoutes,
      [DAYS, "PUT", ok],
    ]);
    await expect(createUploadStore({ cloud, localDir: "unused", fetch: fn, now, trusted: new Set() }).writeCensus()).rejects.toThrow(/2026-10-04 read failed \(404\)/);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  test("the first run after the single file moves its rows to day files with its watermark, then folds what came since; the file stays", async () => {
    const single = { version: 1, generatedAt: "2026-10-04T01:00:00.000Z", rows: [self("install-1", key("a")), self("install-3", key("d"), 30, "2026-10-03")], lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"] };
    let moved: unknown = null;
    const { fn, calls } = fakeFetch([
      [CENSUS_INDEX, "GET", () => (moved ? Response.json(moved) : missing())],
      [SINGLE, "GET", () => Response.json(single)],
      [`${DAYS}2026-10-04.json`, "GET", () => Response.json(day("2026-10-04", [self("install-1", key("a"))]))],
      [INDEX, "GET", () => Response.json(index(["a", "b"]))],
      ...objectRoutes,
      [CENSUS_INDEX, "PUT", () => new Response(null, { status: 200 })],
      [DAYS, "PUT", ok],
    ]);
    const original = fn;
    const recording = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.method === "PUT" && req.url === CENSUS_INDEX && !moved) moved = JSON.parse(await req.clone().text());
      return original(req);
    }) as typeof fetch;
    const store = createUploadStore({ cloud, localDir: "unused", fetch: recording, now, trusted: new Set() });
    expect(await store.writeCensus()).toEqual({ added: 1, rows: 3, remaining: 0 });
    expect(moved).toEqual({ version: 2, generatedAt: "2026-10-04T12:00:00.000Z", days: { "2026-10-03": 1, "2026-10-04": 1 }, lastReceivedAt: "2026-10-04T00:00:00+00:00", lastIds: ["a"] });
    expect(puts(calls)).toEqual([
      "snapshots/census/2026-10-03.json", "snapshots/census/2026-10-04.json", "snapshots/census/index.json",
      "snapshots/census/2026-10-04.json", "snapshots/census/index.json",
    ]);
    // The move creates the index; the fold after it writes over the index it read back.
    const indexPuts = calls.filter((c) => c.method === "PUT" && c.url === CENSUS_INDEX);
    expect(indexPuts[0].headers.get("if-none-match")).toBe("*");
    expect(indexPuts[1].headers.get("if-match")).toBe('"fixture"');
    expect(calls.some((c) => c.url === SINGLE && c.method !== "GET")).toBe(false);
  });

  test("a page reads the index and every day file, dated by the index, never the uploads or the single file", async () => {
    const stored = { version: 2, generatedAt: "2026-10-04T11:50:00.000Z", days: { "2026-10-03": 1, "2026-10-04": 1 }, lastReceivedAt: null, lastIds: [] };
    const { fn, calls } = fakeFetch([
      [CENSUS_INDEX, "GET", () => Response.json(stored)],
      [`${DAYS}2026-10-03.json`, "GET", () => Response.json(day("2026-10-03", [self("install-1", key("a"), 20, "2026-10-03")]))],
      [`${DAYS}2026-10-04.json`, "GET", () => Response.json(day("2026-10-04", [self("everloot-own", key("b"))]))],
    ]);
    const read = await createUploadStore({ cloud, localDir: "unused", fetch: fn, now, trusted: new Set(["everloot-own"]) }).loadCensus();
    expect(read.dataAsOf).toBe("2026-10-04T11:50:00.000Z");
    // In the order one fold gives: install, then event.
    expect(read.rows.map((r) => r.installId)).toEqual(["everloot-own", "install-1"]);
    // Everloot's own installs are still re-marked at read time.
    expect(read.rows.find((r) => r.installId === "everloot-own")?.reporter).toBe("everloot");
    expect(calls.map((c) => c.url).sort()).toEqual([CENSUS_INDEX, `${DAYS}2026-10-03.json`, `${DAYS}2026-10-04.json`].sort());
    // A day file it cannot read makes the census unreachable, never a partial one.
    const broken = fakeFetch([[CENSUS_INDEX, "GET", () => Response.json(stored)], [`${DAYS}2026-10-04.json`, "GET", () => Response.json(day("2026-10-04", []))]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: broken.fn, now }).loadCensus()).toEqual({ rows: [], dataAsOf: null, unreachable: true });
  });

  test("the census's time comes from the index alone, and is unknown without one", async () => {
    const stored = { version: 2, generatedAt: "2026-10-04T11:50:00.000Z", days: { "2026-10-04": 1 }, lastReceivedAt: null, lastIds: [] };
    const read = fakeFetch([[CENSUS_INDEX, "GET", () => Response.json(stored)]]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: read.fn, now }).loadCensusTime()).toBe("2026-10-04T11:50:00.000Z");
    expect(read.calls.map((c) => c.url)).toEqual([CENSUS_INDEX]);
    for (const answer of [missing, () => Response.json({ version: 9 }), () => new Response("down", { status: 503 })]) {
      expect(await createUploadStore({ cloud, localDir: "unused", fetch: fakeFetch([[CENSUS_INDEX, "GET", answer]]).fn, now }).loadCensusTime()).toBeNull();
    }
  });

  test("before the move a page still reads the single file", async () => {
    const single = { version: 1, generatedAt: "2026-10-04T11:50:00.000Z", rows: [self("install-1", key("a"))], lastReceivedAt: null, lastIds: [] };
    const { fn } = fakeFetch([[CENSUS_INDEX, "GET", missing], [SINGLE, "GET", () => Response.json(single)]]);
    const read = await createUploadStore({ cloud, localDir: "unused", fetch: fn, now, trusted: new Set() }).loadCensus();
    expect(read).toMatchObject({ dataAsOf: "2026-10-04T11:50:00.000Z", rows: [{ installId: "install-1" }] });
  });

  test("an unreadable index stops a normal run and is replaced by a rebuild", async () => {
    const stuck = fakeFetch([[CENSUS_INDEX, "GET", () => Response.json({ version: 9 })]]);
    await expect(createUploadStore({ cloud, localDir: "unused", fetch: stuck.fn, now }).writeCensus()).rejects.toThrow(/rebuild/);
    const rebuilt = fakeFetch([
      [CENSUS_INDEX, "GET", () => Response.json({ version: 9 })],
      [INDEX, "GET", () => Response.json(index(["b"]))],
      ...objectRoutes,
      [DAYS, "PUT", ok],
    ]);
    expect(await createUploadStore({ cloud, localDir: "unused", fetch: rebuilt.fn, now, trusted: new Set() }).writeCensus({ rebuild: true })).toEqual({ added: 1, rows: 1, remaining: 0 });
    expect(rebuilt.calls.find((c) => c.method === "PUT" && c.url === CENSUS_INDEX)!.headers.get("if-match")).toBe('"fixture"');
  });
});
