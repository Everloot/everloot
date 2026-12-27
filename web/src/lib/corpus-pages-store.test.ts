import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PUBLIC_RECORD_KINDS, type IntakeRecord } from "@everloot/protocol";
import { publicRecords, type CorpusState } from "@kb/corpus";
import { authorizeRecord, type PublicationState } from "@kb/publication";

// The feed's route reads this corpus, so its answer can be compared with the files.
const feed = vi.hoisted(() => ({ corpus: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({
  uploadStore: { loadCorpusTagged: async () => ({ corpus: feed.corpus(), tag: null }), loadCorpusStamp: async () => null },
  sharingStore: { authorityMark: async () => ({ key: "a", until: null }), markOf: () => null },
}));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { api: async () => ({ allowed: true, retryAfter: 0 }) } }));

import { GET } from "@/app/api/corpus/public/route";
import { published } from "@/lib/public-install";
import {
  byKindFile, CORPUS_PAGES_BLOCK, CORPUS_PAGES_INDEX, CORPUS_PAGES_PREFIX, CORPUS_PAGES_RULES, feedRecords, parseCorpusPagesIndex, recordsFile,
  writeCorpusPages, type CorpusPagesIndex, type CorpusPagesSource,
} from "./corpus-pages-store";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "synthetic-id", r2SecretAccessKey: "synthetic-secret", r2Bucket: "bucket" };
const ROOT = "https://acct.r2.cloudflarestorage.com/bucket";
const START = Date.parse("2026-12-24T12:00:00.000Z");
const MINUTE = 60_000;

const at = "2026-12-20T00:00:00.000Z";
const rec = (kind: string, n: number, more: object = {}) =>
  ({ kind, installId: `private-install-${n % 5}`, eventId: `event-${String(n).padStart(5, "0")}`, capturedAt: at, ...more }) as unknown as IntakeRecord;
/** Three public kinds mixed through each other, names with multi-byte letters, and a kind the feed never serves. */
const mixed = (count: number) => Array.from({ length: count }, (_, n) =>
  n % 7 === 0 ? rec("addon_seen", n) : n % 3 === 0 ? rec("quest", n, { title: `Épée des Âmes ${n}` }) : n % 3 === 1 ? rec("loot", n, { sourceNpcId: n }) : rec("vendor", n));

/** The private bucket as R2 answers it: strong ETags, conditional writes, two keys to a listing page. */
function bucket() {
  const files = new Map<string, { body: Buffer; etag: string }>();
  const calls: { method: string; url: string; key: string }[] = [];
  let version = 0;
  /** Answers in place of the bucket when it returns something. `land` stores the write first, as when only the answer is lost. */
  const hook: { on?: (call: { method: string; key: string }, land: () => Promise<Response>) => Response | Promise<Response> | undefined } = {};
  const put = (key: string, body: Buffer | string) => { files.set(key, { body: Buffer.from(body), etag: `"v${++version}"` }); };
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const key = url.pathname.replace(/^\/bucket\/?/, "");
    calls.push({ method: req.method, url: req.url, key });
    const answer = async (): Promise<Response> => {
      const held = files.get(key);
      if (url.searchParams.has("list-type")) {
        const keys = [...files.keys()].filter((k) => k.startsWith(url.searchParams.get("prefix")!)).sort();
        const from = Number(url.searchParams.get("continuation-token") ?? 0);
        const more = from + 2 < keys.length;
        return new Response(`<ListBucketResult>${keys.slice(from, from + 2).map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ""}</ListBucketResult>`);
      }
      if (req.method === "PUT") {
        const match = req.headers.get("if-match");
        if ((match && held?.etag !== match) || (req.headers.get("if-none-match") === "*" && held)) return new Response(null, { status: 412 });
        put(key, Buffer.from(await req.arrayBuffer()));
        return new Response(null, { headers: { etag: files.get(key)!.etag } });
      }
      if (req.method === "DELETE") { files.delete(key); return new Response(null, { status: 204 }); }
      if (!held) return new Response(null, { status: 404 });
      return new Response(req.method === "HEAD" ? null : new Uint8Array(held.body), { headers: { etag: held.etag, "content-length": String(held.body.length) } });
    };
    return (await hook.on?.({ method: req.method, key }, answer)) ?? answer();
  }) as typeof globalThis.fetch;
  const index = () => { const held = files.get(CORPUS_PAGES_INDEX); return held ? parseCorpusPagesIndex(held.body.toString("utf8")) : null; };
  const folders = () => [...new Set([...files.keys()].filter((k) => k.startsWith(CORPUS_PAGES_PREFIX)).map((k) => k.split("/")[2]))].sort();
  return { files, calls, hook, put, fetch, index, folders };
}

/** What a run finds: one snapshot, one set of permissions. A test changes the fields between runs or during one. */
function world(records: IntakeRecord[] = mixed(40)) {
  const now = { records, stamp: '"s1"', epoch: "epoch-1" as string | null | undefined, mark: null as string | null | undefined, allowed: { key: "mark-1", until: null as number | null }, clock: START, unreachable: false };
  const source: CorpusPagesSource = {
    stamp: async () => now.stamp,
    load: async () => ({ corpus: { uploads: 3, records: now.records, dataAsOf: at, unreachable: now.unreachable }, tag: now.unreachable ? null : now.stamp }),
    marker: async () => {
      if (now.epoch === undefined) throw new Error("the snapshot could not be read");
      return { tag: now.stamp, epoch: now.epoch };
    },
    authority: async () => now.allowed,
    markOf: () => now.mark,
  };
  const r2 = bucket();
  const run = () => writeCorpusPages(source, { cloud, fetch: r2.fetch, now: () => now.clock });
  return { now, source, r2, run };
}

const parse = (body: Buffer) => body.toString("utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as IntakeRecord);
const bodyOf = (r2: ReturnType<typeof bucket>, index: CorpusPagesIndex, name: "records" | "by-kind") => r2.files.get(`${CORPUS_PAGES_PREFIX}${index.folder}/${name}.ndjson`)!.body;
/** The records of one block, read by byte offsets alone, as a reader with a range request would. */
const block = (body: Buffer, starts: number[], n: number, end: number) => parse(body.subarray(starts[n], starts[n + 1] ?? end));

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("the files hold what the feed answers with", () => {
  const secret = "k".repeat(32);
  const records = mixed(2 * CORPUS_PAGES_BLOCK * 3 + 17);
  const answer = async (query: string) => {
    const body = await (await GET(new Request(`https://everloot.app/api/corpus/public${query}`))).json();
    return body.records as IntakeRecord[];
  };
  beforeEach(() => { vi.stubEnv("EVERLOOT_CHARACTER_KEY", secret); feed.corpus.mockReturnValue({ uploads: 3, records }); });

  test("every kind: the same records in the same order", async () => {
    const { r2, run } = world(records);
    expect(await run()).toMatchObject({ written: true });
    const index = r2.index()!;
    const all = parse(bodyOf(r2, index, "records"));
    const live = await answer("");
    expect(live.length).toBe(index.total);
    expect(all.map((r) => published(r, secret))).toEqual(live);
  });

  test("one kind, and several: the same records, block by block", async () => {
    const { r2, run } = world(records);
    await run();
    const index = r2.index()!;
    const body = bodyOf(r2, index, "by-kind");
    const read = (kind: string) => {
      const k = index.byKind.kinds.find((x) => x.kind === kind)!;
      const blocks = k.blocks.map((_, n) => block(body, k.blocks, n, k.start + k.bytes));
      expect(blocks.slice(0, -1).every((b) => b.length === CORPUS_PAGES_BLOCK)).toBe(true);
      expect(blocks.flat()).toHaveLength(k.total);
      return blocks.flat().map((r) => published(r, secret));
    };
    expect(index.byKind.kinds.map((k) => k.kind)).toEqual(["loot", "quest", "vendor"]);
    expect(index.byKind.kinds[0].blocks.length).toBeGreaterThan(1);
    for (const kind of ["loot", "quest", "vendor"]) expect(read(kind)).toEqual(await answer(`?kinds=${kind}`));
    // Several kinds: the same records, but kind after kind, where the feed mixes them in event order.
    const live = await answer("?kinds=loot,vendor");
    const joined = [...read("loot"), ...read("vendor")];
    const byEvent = (list: { eventId?: string }[]) => [...list].sort((a, b) => a.eventId!.localeCompare(b.eventId!));
    expect(byEvent(joined as never)).toEqual(byEvent(live));
  });

  test("a block starts at its byte, also after letters of more than one byte", () => {
    const list = feedRecords(records);
    const { body, file } = recordsFile(list);
    expect(file.bytes).toBe(body.length);
    expect(file.blocks).toHaveLength(Math.ceil(list.length / CORPUS_PAGES_BLOCK));
    for (let n = 0; n < file.blocks.length; n++) {
      expect(block(body, file.blocks, n, file.bytes)).toEqual(list.slice(n * CORPUS_PAGES_BLOCK, (n + 1) * CORPUS_PAGES_BLOCK));
    }
  });

  test("no records make empty files and a complete index", async () => {
    expect(byKindFile([]).file).toEqual({ bytes: 0, kinds: [] });
    const { r2, run } = world([]);
    expect(await run()).toEqual({ written: true, removed: 0 });
    expect(r2.index()).toMatchObject({ total: 0, records: { bytes: 0, blocks: [] } });
    expect(await run()).toMatchObject({ written: false });
  });
});

describe("private storage", () => {
  test("every call goes to the uploads bucket and to this feature's own keys", async () => {
    const { r2, run, now } = world();
    await run();
    now.stamp = '"s2"';
    await run();
    for (const { url, key } of r2.calls) {
      expect(url.startsWith(`${ROOT}/`) || url.startsWith(`${ROOT}?list-type=2&prefix=snapshots%2Fcorpus-pages%2F`)).toBe(true);
      expect(key === "" || key === CORPUS_PAGES_INDEX || key.startsWith(CORPUS_PAGES_PREFIX)).toBe(true);
    }
  });

  test("the bucket comes from the uploads store's settings; without them nothing is written anywhere", async () => {
    const { r2, source } = world();
    for (const name of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(name, "");
    await expect(writeCorpusPages(source, { fetch: r2.fetch })).rejects.toThrow("need the cloud store");
    expect(r2.calls).toEqual([]);
    vi.stubEnv("R2_ACCOUNT_ID", "acct"); vi.stubEnv("R2_ACCESS_KEY_ID", "synthetic-id"); vi.stubEnv("R2_SECRET_ACCESS_KEY", "synthetic-secret"); vi.stubEnv("R2_BUCKET", "bucket");
    await writeCorpusPages(source, { fetch: r2.fetch, now: () => START });
    expect(r2.calls.length).toBeGreaterThan(0);
    expect(r2.calls.every((c) => c.url.startsWith(ROOT))).toBe(true);
  });

  test("the install ids are in the data files only: not in the index, the result, a log line or an error", async () => {
    const said: unknown[] = [];
    for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...a) => { said.push(a); });
    const { r2, run, now } = world();
    const result = await run();
    expect(bodyOf(r2, r2.index()!, "records").toString("utf8")).toContain("private-install-");
    now.stamp = '"s2"';
    r2.hook.on = ({ method, key }) => (method === "PUT" && key.endsWith("by-kind.ndjson") ? new Response("private-install-1", { status: 500 }) : undefined);
    const failure = await run().catch((err: Error) => err);
    expect(failure).toBeInstanceOf(Error);
    for (const text of [JSON.stringify(result), JSON.stringify(r2.index()), JSON.stringify(said), String(failure), (failure as Error).stack ?? ""]) {
      expect(text).not.toContain("private-install-");
    }
  });

  test("only the job's step uses this file: no route, page or tool", () => {
    const src = join(process.cwd(), "src");
    const users = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(?:ts|tsx|js|mjs)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /corpus-pages-store["']|snapshots\/corpus-pages/.test(readFileSync(join(src, f), "utf8")))
      .map((f) => f.replace(/\\/g, "/")).sort();
    expect(users).toEqual(["lib/corpus-pages-store.ts", "lib/stored-views-run.ts"]);
  });
});

describe("one complete set or the old one", () => {
  test("a set that already matches is left alone, without reading the corpus again", async () => {
    const { r2, run, source } = world();
    await run();
    const load = vi.spyOn(source, "load");
    const before = r2.index();
    expect(await run()).toEqual({ written: false, removed: 0 });
    expect(load).not.toHaveBeenCalled();
    expect(r2.index()).toEqual(before);
  });

  const stops: [string, (call: { method: string; key: string }) => boolean][] = [
    ["the first data file", (c) => c.method === "PUT" && c.key.endsWith("/records.ndjson")],
    ["the check of its size", (c) => c.method === "HEAD" && c.key.endsWith("/records.ndjson")],
    ["the second data file", (c) => c.method === "PUT" && c.key.endsWith("/by-kind.ndjson")],
    ["the index", (c) => c.method === "PUT" && c.key === CORPUS_PAGES_INDEX],
  ];
  test.each(stops)("a run killed at %s leaves the old index and its files; the next run deletes what it left", async (_, hit) => {
    const { r2, run, now } = world();
    await run();
    const old = r2.index()!;
    now.stamp = '"s2"'; now.clock += 15 * MINUTE;
    // Killed: from that call on nothing the run asks for happens, its own clean-up included.
    let dead = false;
    r2.hook.on = (call) => {
      if (!dead && hit(call) && !call.key.includes(old.folder)) dead = true;
      if (dead) throw new Error("killed");
      return undefined;
    };
    await expect(run()).rejects.toThrow("killed");
    expect(r2.index()).toEqual(old);
    expect(parse(bodyOf(r2, old, "records"))).toHaveLength(old.total);
    const left = r2.folders().filter((f) => f !== old.folder);
    r2.hook.on = undefined;
    now.clock += 15 * MINUTE;
    expect(await run()).toMatchObject({ written: true });
    expect(r2.index()!.snapshot).toBe('"s2"');
    expect(r2.folders()).toEqual([old.folder, r2.index()!.folder].sort());
    for (const folder of left) expect(r2.folders()).not.toContain(folder);
  });

  test("a run that fails but still lives deletes its own files at once", async () => {
    const { r2, run, now } = world();
    await run();
    const old = r2.index()!;
    now.stamp = '"s2"';
    r2.hook.on = ({ method, key }) => (method === "PUT" && key.endsWith("by-kind.ndjson") ? new Response(null, { status: 503 }) : undefined);
    await expect(run()).rejects.toThrow("corpus feed file write failed (503)");
    expect(r2.index()).toEqual(old);
    expect(r2.folders()).toEqual([old.folder]);
  });

  test("a file stored short is never named by an index", async () => {
    const { r2, run } = world();
    r2.hook.on = ({ method, key }) => {
      if (method !== "PUT" || !key.endsWith("records.ndjson")) return undefined;
      r2.put(key, "{}\n");
      return new Response(null);
    };
    await expect(run()).rejects.toThrow("not stored whole");
    expect(r2.files.size).toBe(0);
  });

  test("the snapshot moves on during the build: no index", async () => {
    const { r2, run, now } = world();
    r2.hook.on = ({ method, key }) => { if (method === "PUT" && key.endsWith("by-kind.ndjson")) now.stamp = '"s2"'; return undefined; };
    await expect(run()).rejects.toThrow("the snapshot changed while");
    expect(r2.files.size).toBe(0);
  });

  test("the corpus read is not the snapshot the run started from, or could not be read: nothing is written", async () => {
    const { r2, run, now, source } = world();
    const load = source.load;
    source.load = async (stamp) => ({ ...(await load(stamp)), tag: '"older"' });
    await expect(run()).rejects.toThrow("the snapshot changed before");
    source.load = load;
    now.unreachable = true;
    await expect(run()).rejects.toThrow("corpus unreachable");
    expect(r2.files.size).toBe(0);
  });

  test("another writer replaced the index meanwhile: it is not overwritten", async () => {
    const { r2, run, now } = world();
    await run();
    now.stamp = '"s2"';
    const other = JSON.stringify({ ...r2.index()!, snapshot: '"other"' });
    r2.hook.on = ({ method, key }) => { if (method === "PUT" && key.endsWith("by-kind.ndjson")) r2.put(CORPUS_PAGES_INDEX, other); return undefined; };
    await expect(run()).rejects.toThrow("index write failed (412)");
    expect(r2.index()!.snapshot).toBe('"other"');
  });

  test("the index landed but its answer was lost: it is read back and the run is done", async () => {
    for (const lost of [() => { throw new Error("connection lost"); }, () => new Response(null, { status: 503 }), () => new Response(null)]) {
      const { r2, run, now } = world();
      await run();
      now.stamp = '"s2"'; now.clock += MINUTE;
      r2.hook.on = ({ method, key }, land) => (method === "PUT" && key === CORPUS_PAGES_INDEX ? land().then(lost) : undefined);
      expect(await run()).toMatchObject({ written: true });
      expect(r2.index()!.snapshot).toBe('"s2"');
    }
  });

  test("the index landed, its answer was lost and it cannot be read back: its files stay, and the next run accepts the set", async () => {
    const { r2, run } = world();
    let sent = false;
    r2.hook.on = ({ method, key }, land) => {
      if (key !== CORPUS_PAGES_INDEX) return undefined;
      if (method === "GET") return sent ? new Response(null, { status: 503 }) : undefined;
      sent = true;
      return land().then(() => { throw new Error("connection lost"); });
    };
    await expect(run()).rejects.toThrow("connection lost");
    r2.hook.on = undefined;
    const index = r2.index()!;
    expect(parse(bodyOf(r2, index, "records"))).toHaveLength(index.total);
    expect(await run()).toEqual({ written: false, removed: 0 });
  });

  test("a damaged index, an older rules version or a lost data file: the next run writes a new set", async () => {
    const { r2, run } = world();
    await run();
    r2.put(CORPUS_PAGES_INDEX, "{\"version\":1,");
    expect(await run()).toMatchObject({ written: true });
    expect(r2.folders()).toEqual([r2.index()!.folder]);
    r2.put(CORPUS_PAGES_INDEX, JSON.stringify({ ...r2.index()!, rules: CORPUS_PAGES_RULES - 1 }));
    expect(await run()).toMatchObject({ written: true });
    expect(r2.index()!.rules).toBe(CORPUS_PAGES_RULES);
    r2.files.delete(`${CORPUS_PAGES_PREFIX}${r2.index()!.folder}/by-kind.ndjson`);
    expect(await run()).toMatchObject({ written: true });
  });
});

describe("sharing permissions", () => {
  test("a changed permission writes a new set for the same snapshot", async () => {
    const { r2, run, now } = world();
    now.mark = "mark-1";
    await run();
    expect(r2.index()).toMatchObject({ authority: "mark-1", expiresAt: null });
    now.mark = "mark-2"; now.allowed = { key: "mark-2", until: null };
    now.records = now.records.slice(0, 20);
    expect(await run()).toMatchObject({ written: true });
    expect(r2.index()).toMatchObject({ authority: "mark-2", snapshot: '"s1"', total: feedRecords(now.records).length });
  });

  test("a permission that ran out writes a new set, though nothing else changed", async () => {
    const { r2, run, now } = world();
    now.mark = "mark-1"; now.allowed = { key: "mark-1", until: START + 30 * MINUTE };
    await run();
    expect(r2.index()!.expiresAt).toBe(START + 30 * MINUTE);
    now.clock = START + 29 * MINUTE;
    expect(await run()).toMatchObject({ written: false });
    now.clock = START + 30 * MINUTE;
    now.allowed = { key: "mark-1", until: null };
    expect(await run()).toMatchObject({ written: true });
  });

  test("records that name nobody stay valid whatever the permissions do", async () => {
    const { r2, run, now } = world();
    await run();
    expect(r2.index()).toMatchObject({ authority: null, expiresAt: null });
    now.allowed = { key: "mark-9", until: START - 1 };
    expect(await run()).toMatchObject({ written: false });
  });

  // The last moment: the index write itself. The snapshot is another key, so no condition on the write covers it.
  const late: [string, (w: ReturnType<typeof world>) => void, string][] = [
    ["the snapshot is rebuilt", ({ now }) => { now.stamp = '"s3"'; now.epoch = "epoch-2"; }, "the snapshot changed"],
    ["a permission is withdrawn", ({ now }) => { now.allowed = { key: "mark-2", until: null }; }, "the sharing permissions changed"],
    ["a permission runs out", ({ now }) => { now.clock = START + 30 * MINUTE; }, "the sharing permissions changed"],
  ];
  test.each(late)("%s while the index is written: the index before it comes back, or none", async (_, change, message) => {
    for (const first of [true, false]) {
      const w = world();
      const { r2, run, now } = w;
      now.mark = "mark-1"; now.allowed = { key: "mark-1", until: START + 30 * MINUTE };
      if (!first) { await run(); now.stamp = '"s2"'; now.clock += MINUTE; }
      const old = r2.index();
      let done = false;
      r2.hook.on = ({ method, key }) => { if (!done && method === "PUT" && key === CORPUS_PAGES_INDEX) { done = true; change(w); } return undefined; };
      await expect(run()).rejects.toThrow(message);
      expect(done).toBe(true);
      expect(r2.index()).toEqual(old);
      expect(r2.folders()).toEqual(old ? [old.folder] : []);
      // The next run starts from what is true now.
      now.mark = "mark-2"; now.allowed = { key: "mark-2", until: null }; now.clock += MINUTE;
      expect(await run()).toMatchObject({ written: true });
      expect(r2.index()).toMatchObject({ snapshot: now.stamp, epoch: now.epoch, authority: "mark-2" });
    }
  });

  test.each(late)("%s while the index is written and its answer is lost: the index before it comes back", async (_, change, message) => {
    const w = world();
    const { r2, run, now } = w;
    now.mark = "mark-1"; now.allowed = { key: "mark-1", until: START + 30 * MINUTE };
    await run();
    const old = r2.index()!;
    now.stamp = '"s2"'; now.clock += MINUTE;
    let done = false;
    // Every index write lands and loses its answer, the one that takes the index back too.
    r2.hook.on = ({ method, key }, land) => {
      if (method !== "PUT" || key !== CORPUS_PAGES_INDEX) return undefined;
      return land().then(() => { if (!done) { done = true; change(w); } throw new Error("connection lost"); });
    };
    await expect(run()).rejects.toThrow(message);
    expect(r2.index()).toEqual(old);
    expect(r2.folders()).toEqual([old.folder]);
  });

  test("the snapshot is rebuilt while the permissions are looked up after the index write: the index before it comes back", async () => {
    const { r2, run, now, source } = world();
    await run();
    const old = r2.index()!;
    now.stamp = '"s2"'; now.clock += MINUTE;
    const landed = () => r2.index()!.folder !== old.folder;
    let done = false;
    source.authority = async () => { if (!done && landed()) { done = true; now.stamp = '"s3"'; now.epoch = "epoch-2"; } return now.allowed; };
    await expect(run()).rejects.toThrow("the snapshot changed");
    expect(done).toBe(true);
    expect(r2.index()).toEqual(old);
    // The next run learns of the rebuild and keeps nothing from before it.
    expect(await run()).toMatchObject({ written: true });
    expect(r2.index()).toMatchObject({ epoch: "epoch-2", previous: null });
    expect(r2.folders()).toEqual([r2.index()!.folder]);
  });

  test("a rebuilt snapshot changes again during the index write: no index comes back, and no older set", async () => {
    const { r2, run, now } = world();
    await run();
    now.stamp = '"s2"'; now.epoch = "epoch-2"; now.clock += MINUTE;
    r2.hook.on = ({ method, key }) => { if (method === "PUT" && key === CORPUS_PAGES_INDEX) now.stamp = '"s3"'; return undefined; };
    await expect(run()).rejects.toThrow("the snapshot changed");
    expect(r2.index()).toBeNull();
    expect(r2.folders()).toEqual([]);
  });

  test("the index cannot be taken back: the next run replaces it, and after a rebuild its files go", async () => {
    const { r2, run, now } = world();
    let writes = 0;
    r2.hook.on = ({ method, key }) => {
      if (method !== "PUT" || key !== CORPUS_PAGES_INDEX) return undefined;
      if (++writes === 1) { now.stamp = '"s2"'; now.epoch = "epoch-2"; return undefined; }
      return new Response(null, { status: 503 });
    };
    await expect(run()).rejects.toThrow("the snapshot changed");
    const stale = r2.index()!.folder;
    r2.hook.on = undefined;
    now.clock += MINUTE;
    expect(await run()).toMatchObject({ written: true });
    expect(r2.index()).toMatchObject({ snapshot: '"s2"', epoch: "epoch-2" });
    expect(r2.folders()).not.toContain(stale);
  });

  test("a permission that runs out while the snapshot is checked for the last time gives no index", async () => {
    const { r2, run, now, source } = world();
    now.mark = "mark-1"; now.allowed = { key: "mark-1", until: START + MINUTE };
    let looks = 0;
    source.stamp = async () => { if (++looks === 3) now.clock = START + MINUTE; return now.stamp; };
    await expect(run()).rejects.toThrow("the sharing permissions changed");
    expect(r2.calls.some((c) => c.method === "PUT" && c.key === CORPUS_PAGES_INDEX)).toBe(false);
    expect(r2.files.size).toBe(0);
  });

  test("the result, which a public log prints, holds no counts, sizes or memory; the private index does", async () => {
    const { r2, run } = world();
    expect(Object.keys(await run()).sort()).toEqual(["removed", "written"]);
    expect(r2.index()!.build).toEqual({ ms: expect.any(Number), peakMb: expect.any(Number) });
  });

  test("a permission that changes or runs out during the build, or that is not known, gives no index", async () => {
    const changed = world();
    changed.now.mark = "mark-1";
    changed.r2.hook.on = ({ method, key }) => { if (method === "PUT" && key.endsWith("by-kind.ndjson")) changed.now.allowed = { key: "mark-2", until: null }; return undefined; };
    await expect(changed.run()).rejects.toThrow("the sharing permissions changed");
    const ended = world();
    ended.now.mark = "mark-1"; ended.now.allowed = { key: "mark-1", until: START + MINUTE };
    ended.r2.hook.on = ({ method, key }) => { if (method === "PUT" && key.endsWith("by-kind.ndjson")) ended.now.clock = START + MINUTE; return undefined; };
    await expect(ended.run()).rejects.toThrow("the sharing permissions changed");
    const unknown = world();
    unknown.now.mark = undefined;
    await expect(unknown.run()).rejects.toThrow("not known");
    for (const { r2 } of [changed, ended, unknown]) expect(r2.files.size).toBe(0);
  });
});

describe("older sets", () => {
  test("the replaced set stays for an hour, then goes; never more than two are kept", async () => {
    const { r2, run, now } = world();
    const names: string[] = [];
    for (let n = 1; n <= 3; n++) {
      now.stamp = `"s${n}"`;
      await run();
      names.push(r2.index()!.folder);
      now.clock += 15 * MINUTE;
    }
    expect(r2.folders()).toEqual(names.slice(1).sort());
    now.clock = Date.parse(r2.index()!.previous!.replacedAt) + 60 * MINUTE;
    expect(await run()).toEqual({ written: false, removed: 2 });
    expect(r2.folders()).toEqual([names[2]]);
  });

  test("after a full rebuild every older set goes at once, and the index does not name one", async () => {
    const { r2, run, now } = world();
    await run();
    now.stamp = '"s2"'; now.clock += MINUTE;
    await run();
    expect(r2.folders()).toHaveLength(2);
    now.stamp = '"s3"'; now.epoch = "epoch-2"; now.clock += MINUTE;
    now.records = now.records.slice(0, 10);
    expect(await run()).toMatchObject({ written: true, removed: 4 });
    expect(r2.index()).toMatchObject({ epoch: "epoch-2", previous: null });
    expect(r2.folders()).toEqual([r2.index()!.folder]);
  });

  test("a clean-up that fails after a rebuild fails the run, and the next one finishes it", async () => {
    const { r2, run, now } = world();
    await run();
    const old = r2.index()!.folder;
    now.stamp = '"s2"'; now.epoch = "epoch-2"; now.clock += MINUTE;
    r2.hook.on = ({ method }) => (method === "DELETE" ? new Response(null, { status: 500 }) : undefined);
    await expect(run()).rejects.toThrow("clean-up failed (500)");
    expect(r2.folders()).toEqual([old]);
    r2.hook.on = undefined;
    expect(await run()).toEqual({ written: true, removed: 2 });
    expect(r2.folders()).toEqual([r2.index()!.folder]);
  });

  const refusals: [string, (w: ReturnType<typeof world>) => void][] = [
    ["the first data file", ({ r2 }) => { r2.hook.on = ({ method, key }) => (method === "PUT" && key.endsWith("/records.ndjson") ? new Response(null, { status: 503 }) : undefined); }],
    ["the second data file", ({ r2 }) => { r2.hook.on = ({ method, key }) => (method === "PUT" && key.endsWith("/by-kind.ndjson") ? new Response(null, { status: 503 }) : undefined); }],
    ["the index", ({ r2 }) => { r2.hook.on = ({ method, key }) => (method === "PUT" && key === CORPUS_PAGES_INDEX ? new Response(null, { status: 503 }) : undefined); }],
    ["the permissions", ({ source }) => { source.authority = async () => { throw new Error("no permissions"); }; }],
    ["the records, for want of permissions", ({ now }) => { now.unreachable = true; }],
    ["the permissions behind the records", ({ now }) => { now.mark = undefined; }],
  ];
  test.each(refusals)("after a full rebuild the sets from before it go, though the new build fails at %s", async (_, refuse) => {
    const w = world();
    const { r2, run, now } = w;
    await run();
    now.stamp = '"s2"'; now.clock += MINUTE;
    await run();
    const before = r2.folders();
    expect(before).toHaveLength(2);
    now.stamp = '"s3"'; now.epoch = "epoch-2"; now.clock += MINUTE;
    now.records = now.records.slice(0, 10);
    refuse(w);
    await expect(run()).rejects.toThrow();
    for (const folder of before) expect(r2.folders()).not.toContain(folder);
  });

  test("a snapshot that could not be read says nothing about a rebuild: the older set stays", async () => {
    const { r2, run, now } = world();
    await run();
    const old = r2.index()!;
    now.stamp = '"s2"'; now.epoch = undefined; now.unreachable = true;
    await expect(run()).rejects.toThrow("the snapshot could not be read");
    expect(r2.index()).toEqual(old);
    expect(r2.folders()).toEqual([old.folder]);
  });

  test("a snapshot without a marker says nothing about a rebuild either: the older set stays", async () => {
    const { r2, run, now } = world();
    await run();
    const old = r2.index()!;
    now.stamp = '"s2"'; now.epoch = null; now.unreachable = true;
    await expect(run()).rejects.toThrow("corpus unreachable");
    expect(r2.index()).toEqual(old);
    expect(r2.folders()).toEqual([old.folder]);
    now.unreachable = false;
    expect(await run()).toMatchObject({ written: true });
    expect(r2.index()).toMatchObject({ epoch: null, previous: { folder: old.folder } });
  });

  describe("through the real snapshot reads", () => {
    const SNAPSHOT = "snapshots/corpus.json", PART = "snapshots/corpus/rebuilt/0.json";
    /** A served set, then a snapshot with `epoch` whose events are in one part, read by the real store. `db` counts looks at the upload index. */
    async function served(epoch: string) {
      const w = world();
      await w.run();
      const old = w.r2.index()!;
      w.now.clock += MINUTE;
      w.r2.put(SNAPSHOT, JSON.stringify({ format: 2, parts: [PART], epoch, generatedAt: at, uploads: 0, state: { version: 1, conflicts: [], legacyRecords: 0 } }));
      w.r2.put(PART, "[]");
      const { createUploadStore } = await vi.importActual<typeof import("./upload-store")>("./upload-store");
      const seen = { db: 0 };
      const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (new Request(input, init).url.startsWith("https://db.example/")) { seen.db++; return Response.json([]); }
        return w.r2.fetch(input, init);
      }) as typeof globalThis.fetch;
      const store = createUploadStore({ cloud: { ...cloud, supabaseUrl: "https://db.example", supabaseServiceKey: "test-only" }, localDir: "unused", fetch });
      Object.assign(w.source, { stamp: store.loadCorpusStamp, marker: store.loadCorpusEpoch, load: (stamp: string) => store.loadCorpusTagged(stamp, true) });
      w.r2.calls.length = 0;
      return { ...w, old, seen };
    }

    test("a rebuilt snapshot whose part cannot be read: the rebuild is noticed and the older files go, before any data is read", async () => {
      const { r2, run, old } = await served("epoch-2");
      let left: string[] | null = null;
      r2.hook.on = ({ method, key }) => {
        if (method !== "GET" || key !== PART) return undefined;
        left ??= r2.folders();
        return new Response(null, { status: 503 });
      };
      await expect(run()).rejects.toThrow("corpus unreachable");
      expect(left).toEqual([]);
      expect(r2.folders()).not.toContain(old.folder);
      r2.hook.on = undefined;
      expect(await run()).toMatchObject({ written: true });
      expect(r2.index()).toMatchObject({ epoch: "epoch-2", previous: null });
    });

    test("the same without a rebuild: the older files stay", async () => {
      const { r2, run, old } = await served("epoch-1");
      r2.hook.on = ({ method, key }) => (method === "GET" && key === PART ? new Response(null, { status: 503 }) : undefined);
      await expect(run()).rejects.toThrow("corpus unreachable");
      expect(r2.index()).toEqual(old);
      expect(r2.folders()).toEqual([old.folder]);
    });

    test.each([
      ["is gone", 404, 1], ["cannot be read", 503, 1], ["is gone after its marker was read", 404, 2], ["cannot be read after its marker was", 503, 2],
    ])("the check finds a snapshot and then it %s: nothing is built from raw uploads and the good set stays", async (_, status, from) => {
      const { r2, run, old, seen } = await served("epoch-1");
      let reads = 0;
      r2.hook.on = ({ method, key }) => (method === "GET" && key === SNAPSHOT && ++reads >= from ? new Response(null, { status }) : undefined);
      await expect(run()).rejects.toThrow();
      expect(seen.db).toBe(0);
      expect(r2.calls.filter((c) => c.method === "PUT" || c.method === "DELETE")).toEqual([]);
      expect(r2.index()).toEqual(old);
      expect(r2.folders()).toEqual([old.folder]);
    });

    test.each([["cannot be read", () => new Response(null, { status: 503 })], ["is not whole", () => new Response('{"epoch":"epo')], ["is not an object", () => new Response("null")]])(
      "the marker of a rebuilt snapshot %s: that is no sign of a rebuild, so the older files stay until it is read", async (_, answer) => {
        const { r2, run, old } = await served("epoch-2");
        r2.hook.on = ({ method, key }) => (method === "GET" && key === SNAPSHOT ? answer() : undefined);
        await expect(run()).rejects.toThrow();
        expect(r2.folders()).toEqual([old.folder]);
        r2.hook.on = undefined;
        expect(await run()).toMatchObject({ written: true });
        expect(r2.folders()).not.toContain(old.folder);
      });
  });

  test("a leftover file that cannot be deleted does not hide a rebuild: the older set still goes", async () => {
    const { r2, run, now } = world();
    await run();
    const { folder } = r2.index()!;
    const stuck = `${CORPUS_PAGES_PREFIX}20261224T100000000Z-0123abcd/records.ndjson`;
    r2.put(stuck, "left");
    r2.hook.on = ({ method, key }) => (method === "DELETE" && key === stuck ? new Response(null, { status: 500 }) : undefined);
    now.stamp = '"s2"'; now.clock += MINUTE;
    // No rebuild: the run fails and the set stays.
    await expect(run()).rejects.toThrow("clean-up failed (500)");
    expect(r2.folders()).toContain(folder);
    now.stamp = '"s3"'; now.epoch = "epoch-2";
    await expect(run()).rejects.toThrow("clean-up failed (500)");
    expect(r2.folders()).not.toContain(folder);
  });

  test("one file that cannot be deleted after a rebuild does not keep the others", async () => {
    const { r2, run, now } = world();
    await run();
    const { folder } = r2.index()!;
    now.stamp = '"s2"'; now.epoch = "epoch-2";
    r2.hook.on = ({ method, key }) => (method === "DELETE" && key.endsWith("by-kind.ndjson") ? new Response(null, { status: 500 }) : undefined);
    await expect(run()).rejects.toThrow("clean-up failed (500)");
    expect([...r2.files.keys()].filter((k) => k.includes(folder))).toEqual([`${CORPUS_PAGES_PREFIX}${folder}/by-kind.ndjson`]);
  });

  test("clean-up deletes this feature's own files only", async () => {
    const { r2, run } = world();
    const mine = `${CORPUS_PAGES_PREFIX}20261224T100000000Z-0123abcd/records.ndjson`;
    const others = [
      "snapshots/corpus.json", "snapshots/corpus/20261224T100000000Z-0123abcd/0.json", "uploads/2026-12-24/a.json",
      `${CORPUS_PAGES_PREFIX}20261224T100000000Z-0123abcd/notes.txt`, `${CORPUS_PAGES_PREFIX}backup/records.ndjson`,
      `${CORPUS_PAGES_PREFIX}20261224T100000000Z-0123abcd/old/records.ndjson`,
    ];
    for (const key of [mine, ...others]) r2.put(key, "kept");
    expect(await run()).toMatchObject({ written: true, removed: 1 });
    expect(r2.files.has(mine)).toBe(false);
    for (const key of others) expect(r2.files.get(key)?.body.toString()).toBe("kept");
  });
});

test("an index that is not whole is no index", async () => {
  const { r2, run } = world();
  await run();
  const good = r2.index()!;
  expect(parseCorpusPagesIndex(JSON.stringify(good))).toEqual(good);
  for (const bad of [
    null, [], { ...good, version: 2 }, { ...good, folder: "../uploads" }, { ...good, total: -1 }, { ...good, records: { bytes: 1 } },
    { ...good, byKind: { bytes: 1, kinds: [null] } }, { ...good, previous: { folder: good.folder, replacedAt: "soon" } }, { ...good, epoch: undefined }, { ...good, build: undefined },
  ]) expect(parseCorpusPagesIndex(JSON.stringify(bad))).toBeNull();
});

/**
 * What may be published, on one fixture. When this fails because the outcome was changed on purpose, raise
 * CORPUS_PAGES_RULES and store the new outcome here under the new number: files built under the old rules are then
 * replaced by the next job run. Never store a new outcome under the same number.
 */
describe("the rules version", () => {
  const grant = (more: object) => ({
    tokenHash: "t1", installId: "i1", realm: "Moon Guard", subjectType: "character", subject: "Thrall", categories: ["gold", "gear", "collection"],
    expiresAt: "2027-01-01T00:00:00Z", verifiedBy: "test", evidence: "test", revokedAt: null, ...more,
  });
  const state = {
    grants: [
      grant({}), grant({ tokenHash: "ended", expiresAt: "2026-12-01T00:00:00Z" }), grant({ tokenHash: "revoked", revokedAt: "2026-12-01T00:00:00Z" }),
      grant({ tokenHash: "guild", subjectType: "guild", subject: "Test Guild", categories: ["guild"] }),
      grant({ tokenHash: "jaina", subject: "Jaina" }),
    ],
    suppressions: [{ realm: "moon guard", character: "Hidden" }, { realm: "moon guard", character: "Jaina" }],
  } as unknown as PublicationState;
  const event = (kind: string, id: string, more: object = {}, grants: string[] = []) =>
    ({ record: { kind, installId: "i1", eventId: id, capturedAt: at, ...more }, grants });
  const own = { character: "Thrall", realm: "Moon Guard" };
  const guildRealm = { guildName: "Test Guild", realm: "Moon Guard" };
  const events = [
    // Each kind once, with nothing that names anyone but its kind.
    ...PUBLIC_RECORD_KINDS.map((kind) => event(kind, `plain-${kind}`)),
    ...["addon_seen", "census_seen", "player_seen", "talent_snapshot", "guild_kill"].map((kind) => event(kind, `never-${kind}`)),
    event("loot", "sample", { installId: "sample-1" }),
    // Two Recorder ids of one player count as one; an id of another shape is left out.
    event("loot", "recorder-1", { installId: "ps-00000000000000aa-0000000000000001" }), event("loot", "recorder-2", { installId: "ps-00000000000000aa-0000000000000002" }),
    event("loot", "recorder-3", { installId: "ps-other" }),
    event("gold_snapshot", "gold-yes", own, ["t1"]), event("money_event", "money-yes", own, ["t1"]), event("gear_snapshot", "gear-yes", own, ["t1"]),
    event("collection_owned", "collection-yes", own, ["t1"]), event("gold_snapshot", "gold-none", own),
    event("gold_snapshot", "gold-ended", own, ["ended"]), event("gold_snapshot", "gold-revoked", own, ["revoked"]),
    event("gold_snapshot", "gold-install", { ...own, installId: "i2" }, ["t1"]), event("gold_snapshot", "gold-realm", { ...own, realm: "Other" }, ["t1"]),
    event("gold_snapshot", "gold-other", { ...own, character: "Someone" }, ["t1"]), event("gold_snapshot", "gold-hidden", { ...own, character: "Jaina" }, ["jaina"]),
    event("guild_snapshot", "guild-yes", { ...guildRealm, members: [{ name: "Thrall" }, { name: "Hidden" }] }, ["guild"]),
    event("guild_snapshot", "guild-empty", { ...guildRealm, members: [{ name: "Hidden" }] }, ["guild"]),
    event("guild_snapshot", "guild-category", { ...guildRealm, members: [{ name: "Thrall" }] }, ["t1"]),
    event("attendance", "attendance-yes", { ...guildRealm, present: ["Thrall", "Hidden"] }, ["guild"]),
    event("attendance", "attendance-empty", { ...guildRealm, present: ["Hidden"] }, ["guild"]),
    event("loot_award", "award-yes", { ...guildRealm, recipient: "Thrall" }, ["guild"]), event("loot_award", "award-hidden", { ...guildRealm, recipient: "Hidden" }, ["guild"]),
  ];
  const outcome = () => {
    const corpus = { version: 1, events, conflicts: [], legacyRecords: 0 } as unknown as CorpusState;
    return feedRecords(publicRecords(corpus, (row, grants) => authorizeRecord(row, grants, state, new Date("2026-12-24T00:00:00Z"))));
  };

  test("the fixture reaches each rule", () => {
    const ids = outcome().map((r) => r.eventId!);
    expect(ids.filter((id) => !id.startsWith("plain-"))).toEqual([
      "recorder-1", "recorder-2", "gold-yes", "money-yes", "gear-yes", "collection-yes", "guild-yes", "attendance-yes", "award-yes",
    ]);
    const text = JSON.stringify(outcome());
    expect(text).not.toContain("Hidden");
    expect(new Set(outcome().filter((r) => r.eventId!.startsWith("recorder-")).map((r) => r.installId)).size).toBe(1);
  });

  test("what may be published changes only together with CORPUS_PAGES_RULES", () => {
    const hash = createHash("sha256").update(JSON.stringify([[...PUBLIC_RECORD_KINDS].sort(), outcome()])).digest("hex");
    expect({ rules: CORPUS_PAGES_RULES, hash }).toEqual({ rules: 1, hash: "3852eb8e606399d715f18ee4dc6e53cf1590ef6067a84e0454892cdc362ad62a" });
  });
});
