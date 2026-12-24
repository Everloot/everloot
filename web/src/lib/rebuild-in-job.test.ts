import { afterEach, beforeEach, expect, test, vi } from "vitest";

// A full rebuild in the stored-views job, end to end over an in-memory R2 and upload index: the request the route saves,
// the job run that takes it, and what readers see before, during and after. Only the stored views are left out.
vi.mock("@/lib/stored-views-run", () => ({ releaseKept: () => {}, runStoredViewsJob: vi.fn() }));

const BUCKET = "/everloot-uploads/";
const capturedAt = "2026-10-04T07:00:00.000Z";
const SNAPSHOT = "snapshots/corpus.json";
const MARKET = "snapshots/market.json";
const COMPLETION = "snapshots/completion.json";
const CENSUS = "snapshots/census/index.json";
const POINTER = "snapshots/generation.json";
const HEARTBEAT = "cron/last-run.json";
const REQUEST = "cron/rebuild-request.json";

interface Row { id: string; object_key: string; received_at: string }

/** One upload with a row for the snapshot and for each rollup. Its item id and install id find it in what was stored. */
function upload(n: number) {
  const installId = `install-${n}`;
  const base = { installId, capturedAt };
  return { records: [
    { ...base, kind: "loot", eventId: `loot:${n}`, sourceNpcId: 1234, items: [{ itemId: 4700 + n, count: 1 }] },
    { ...base, kind: "auction_snapshot", eventId: `scan:${n}`, realm: "Forever", scanId: `scan-${n}`, part: 1, parts: 1, items: [[4700 + n, 3, 60, 100, 105]] },
    { ...base, kind: "title_catalog", eventId: `title:${n}`, titleId: 4700 + n, name: "Private" },
    { ...base, kind: "census_self", eventId: `census_self:2026-10-04:${String(n).repeat(24)}`, characterKey: String(n).repeat(64), serverId: 4395,
      race: "Orc", class: "SHAMAN", level: 20, faction: "Horde", realm: "Forever" },
  ] };
}

/** R2 with real conditional writes and listing, and the upload index. `before` runs ahead of each request and may answer it. */
function storage() {
  const objects = new Map<string, { body: string; etag: string }>();
  const rows: Row[] = [];
  let version = 0;
  const hooks: { before: ((method: string, key: string) => void | Response | Promise<void | Response>) | null } = { before: null };
  const put = (key: string, body: string) => { objects.set(key, { body, etag: `"v${++version}"` }); };
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.hostname === "sb.example") {
      if (!url.pathname.endsWith("/uploads")) return Response.json([]);
      const [, op, since] = /^(gte?)\.(.+)$/.exec(url.searchParams.get("received_at") ?? "") ?? [];
      return Response.json(rows.filter((r) => !since || Date.parse(r.received_at) > Date.parse(since) || (op === "gte" && Date.parse(r.received_at) === Date.parse(since))));
    }
    if (url.searchParams.has("list-type")) {
      const keys = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get("prefix")!)).sort();
      return new Response(`<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}</ListBucketResult>`);
    }
    const key = decodeURIComponent(url.pathname.split(BUCKET)[1]);
    const body = req.method === "PUT" ? await req.text() : "";
    const answer = await hooks.before?.(req.method, key);
    if (answer) return answer;
    const held = objects.get(key);
    if (req.method === "GET" || req.method === "HEAD") {
      return held ? new Response(req.method === "GET" ? held.body : null, { headers: { etag: held.etag } }) : new Response(null, { status: 404 });
    }
    const match = req.headers.get("if-match");
    if ((match && match !== held?.etag) || (req.headers.get("if-none-match") === "*" && held)) return new Response(null, { status: 412 });
    if (req.method === "DELETE") { objects.delete(key); return new Response(null, { status: 204 }); }
    put(key, body);
    return new Response(null, { status: 200, headers: { etag: objects.get(key)!.etag } });
  };
  return {
    fetch, objects, hooks,
    add(n: number) {
      const key = `uploads/u${n}.json`;
      put(key, JSON.stringify(upload(n)));
      rows.push({ id: `u${n}`, object_key: key, received_at: `2026-10-04T08:0${n}:00+00:00` });
    },
    /** An upload deleted at its source: the raw file and its index row. */
    remove(n: number) {
      objects.delete(`uploads/u${n}.json`);
      rows.splice(rows.findIndex((r) => r.id === `u${n}`), 1);
    },
    json: (key: string) => JSON.parse(objects.get(key)!.body),
  };
}

let cloud: ReturnType<typeof storage>;
/** A new process: the modules loaded again, so nothing one run kept in memory reaches the next. */
async function fresh() {
  vi.resetModules();
  return { pass: await import("./snapshot-pass"), request: await import("./rebuild-request"), store: (await import("./upload-store")).uploadStore };
}
const jobRun = async () => (await fresh()).pass.runJobFold();
const ask = async () => (await fresh()).request.requestRebuild();
const state = async () => (await (await fresh()).request.readRebuildRequest())?.state;

/** Where the served files are: ordinary folds write the pointer too, with no folder until a rebuild is served. */
const servedFolder = (): string => (cloud.objects.has(POINTER) ? cloud.json(POINTER).folder : null) ?? "snapshots/";
/** The uploads each served file holds, found the way a reader gets to them. */
function served() {
  const folder = servedFolder();
  const at = (key: string) => folder + key.slice("snapshots/".length);
  const holding = (text: string) => [1, 2, 3, 4].filter((n) => text.includes(String(4700 + n)));
  const census = cloud.json(at(CENSUS));
  const days = Object.keys(census.days).map((day) => cloud.json(at(`snapshots/census/${day}.json`)));
  return {
    snapshot: holding(cloud.json(at(SNAPSHOT)).parts.map((key: string) => cloud.objects.get(key)!.body).join("")),
    market: holding(cloud.objects.get(at(MARKET))!.body),
    completion: holding(cloud.objects.get(at(COMPLETION))!.body),
    census: days.flatMap((d) => d.rows.map((r: { installId: string }) => Number(r.installId.slice(-1)))).sort(),
  };
}
/** The snapshot's own time in the served set, which the heartbeat must name. */
const servedTime = () => cloud.json(`${servedFolder()}corpus.json`).generatedAt;
/** Stop a run just before the first request `at` picks: `reached` once it is there, `resume` lets it go on. */
function pause(at: (method: string, key: string) => boolean) {
  let resume!: () => void;
  let arrived!: () => void;
  const reached = new Promise<void>((resolve) => { arrived = resolve; });
  let held = false;
  cloud.hooks.before = (method, key) => {
    if (held || !at(method, key)) return undefined;
    held = true;
    arrived();
    return new Promise<void>((resolve) => { resume = resolve; });
  };
  return { reached, resume: () => resume() };
}
const all = (uploads: number[]) => ({ snapshot: uploads, market: uploads, completion: uploads, census: uploads });

beforeEach(async () => {
  cloud = storage();
  vi.stubGlobal("fetch", cloud.fetch);
  for (const [key, value] of Object.entries({
    R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "AKID", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "everloot-uploads",
    SUPABASE_URL: "https://sb.example", SUPABASE_SERVICE_ROLE_KEY: "svc", EVERLOOT_TRUSTED_INSTALLS: "",
  })) vi.stubEnv(key, value);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-04T12:00:00.000Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const n of [1, 2, 3]) cloud.add(n);
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "none" });
  expect(served()).toEqual(all([1, 2, 3]));
  vi.setSystemTime(new Date("2026-10-04T12:10:00.000Z"));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("a deleted upload is gone from the snapshot and every rollup after a rebuild, and an ordinary run keeps it out", async () => {
  cloud.remove(2);
  // An ordinary run only adds: the deleted upload stays.
  await jobRun();
  expect(served()).toEqual(all([1, 2, 3]));
  await ask();
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "done", pass: { ok: true, completion: { rebuilding: false } } });
  expect(served()).toEqual(all([1, 3]));
  cloud.add(4);
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  const { pass, request } = await fresh();
  await request.moveRebuildRequest((await request.readRebuildRequest())!.id, "done");
  expect(await pass.runJobFold()).toMatchObject({ status: "folded", rebuild: "none" });
  expect(served()).toEqual(all([1, 3, 4]));
  const read = await (await fresh()).store.loadCensus();
  expect(read.rows.map((r) => r.installId)).toEqual(["install-1", "install-3", "install-4"]);
});

test("while a rebuild runs, readers get one complete set of files, the old one or the new one", async () => {
  cloud.remove(2);
  await ask();
  const seen = new Set<string>();
  cloud.hooks.before = () => { seen.add(JSON.stringify(served())); };
  await jobRun();
  cloud.hooks.before = null;
  expect([...seen]).toEqual([JSON.stringify(all([1, 2, 3])), JSON.stringify(all([1, 3]))]);
  expect(served()).toEqual(all([1, 3]));
});

const stops: [string, (method: string, key: string) => boolean][] = [
  ["the snapshot's parts", (m, k) => m === "PUT" && k.startsWith("snapshots/corpus/")],
  ["the snapshot", (m, k) => m === "PUT" && k.endsWith("/corpus.json")],
  ["the market rollup", (m, k) => m === "PUT" && k.endsWith("/market.json")],
  ["the completion rollup", (m, k) => m === "PUT" && k.endsWith("/completion.json")],
  ["the census day files", (m, k) => m === "PUT" && k.endsWith("/2026-10-04.json")],
  ["the census index", (m, k) => m === "PUT" && k.endsWith("/census/index.json")],
  ["the pointer", (m, k) => m === "PUT" && k === POINTER],
];
test.each(stops)("a job killed at %s leaves the old files served and a request the next run reports as failed; asking again finishes it", async (_name, at) => {
  cloud.remove(2);
  await ask();
  // Killed: from this write on the process does nothing more, so the request stays "running".
  let killed!: () => void;
  const dead = new Promise<void>((resolve) => { killed = resolve; });
  cloud.hooks.before = (method, key) => at(method, key) ? (killed(), new Promise<never>(() => {})) : undefined;
  void jobRun();
  await dead;
  cloud.hooks.before = null;
  expect(await state()).toBe("running");
  expect(served()).toEqual(all([1, 2, 3]));
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ rebuild: "failed", request: null });
  expect(await state()).toBe("failed");
  // It stays red and does not start again by itself.
  expect(await jobRun()).toMatchObject({ rebuild: "failed" });
  await ask();
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "done" });
  expect(served()).toEqual(all([1, 3]));
});

test.each([["the snapshot", SNAPSHOT], ["the market rollup", MARKET], ["the completion rollup", COMPLETION], ["the census", CENSUS], ["the heartbeat", HEARTBEAT]])(
  "an ordinary fold that read %s before the rebuild cannot bring a deleted upload back", async (_name, target) => {
    cloud.add(4);
    const before = await fresh();
    // The ordinary fold stops just before it writes this file; the whole rebuild runs there.
    const { reached, resume } = pause((method, key) => method === "PUT" && key === target);
    const ordinary = before.pass.runJobFold();
    await reached;
    cloud.remove(2);
    vi.setSystemTime(new Date("2026-10-04T12:12:00.000Z"));
    await ask();
    expect(await jobRun()).toMatchObject({ rebuild: "done" });
    expect(served()).toEqual(all([1, 3, 4]));
    resume();
    await ordinary;
    expect(served()).toEqual(all([1, 3, 4]));
    expect(cloud.json(HEARTBEAT).dataAsOf).toBe(servedTime());
  });

test.each(["corpus.json", "market.json", "completion.json", "census/index.json"])(
  "a rebuild that cannot write %s fails with the whole old set still served", async (file) => {
    cloud.remove(2);
    await ask();
    const before = cloud.objects.get(HEARTBEAT)!.etag;
    cloud.hooks.before = (method, key) => (method === "PUT" && key.endsWith(`/${file}`) ? new Response(null, { status: 500 }) : undefined);
    expect(await jobRun()).toMatchObject({ status: "failed", rebuild: "failed" });
    cloud.hooks.before = null;
    expect(served()).toEqual(all([1, 2, 3]));
    expect(cloud.objects.get(HEARTBEAT)!.etag).toBe(before);
    expect(cloud.json(REQUEST)).toMatchObject({ state: "failed" });
    await ask();
    expect(await jobRun()).toMatchObject({ rebuild: "done" });
    expect(served()).toEqual(all([1, 3]));
  });

test.each<[string, () => void]>([
  ["an ordinary fold wrote the served snapshot", () => cloud.objects.set(SNAPSHOT, { ...cloud.objects.get(SNAPSHOT)!, etag: '"another fold"' })],
  ["another rebuild was served", () => cloud.objects.set(POINTER, { etag: '"other"',
    body: JSON.stringify({ version: 1, folder: "snapshots/gen/20261004T120900000Z-0123abcd/", publishedAt: "2026-10-04T12:10:00.000Z" }) })],
])("a rebuild is not served when %s meanwhile", async (_name, other) => {
  await ask();
  let raced = false;
  cloud.hooks.before = (method, key) => {
    if (raced || method !== "PUT" || !key.endsWith("/census/index.json")) return;
    raced = true;
    other();
  };
  const pointer = () => cloud.objects.get(POINTER)!.etag;
  const first = pointer();
  expect(await jobRun()).toMatchObject({ rebuild: "failed", pass: { error: "the finished rebuild could not be served" } });
  expect(raced).toBe(true);
  expect(pointer()).toBe(_name.startsWith("another") ? '"other"' : first);
});

test.each([["before any rebuild was served", false], ["after one was", true]])("a rebuild paused as it moves the pointer is refused when an ordinary fold finishes there, %s", async (_name, again) => {
  if (again) { await ask(); await jobRun(); vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z")); }
  const folder = servedFolder();
  await ask();
  const rebuilding = await fresh();
  const { reached, resume } = pause((method, key) => method === "PUT" && key === POINTER);
  const job = rebuilding.pass.runJobFold();
  await reached;
  // Every check of the rebuild is behind it. The cron Worker folds a new upload, all the way to its heartbeat.
  cloud.add(4);
  const { store, pass } = await fresh();
  expect(await pass.runSnapshotPass(false, await store.snapshotWork())).toMatchObject({ ok: true, folded: true });
  resume();
  expect(await job).toMatchObject({ status: "failed", rebuild: "failed" });
  expect(servedFolder()).toBe(folder);
  expect(served()).toEqual(all([1, 2, 3, 4]));
  expect(cloud.json(HEARTBEAT).dataAsOf).toBe(servedTime());
});

test.each<[string, (method: string, key: string) => boolean]>([
  ["the snapshot", (m, k) => m === "PUT" && k.endsWith("/corpus.json")],
  ["the market rollup", (m, k) => m === "PUT" && k.endsWith("/market.json")],
  ["the completion rollup", (m, k) => m === "PUT" && k.endsWith("/completion.json")],
  ["the census index", (m, k) => m === "PUT" && k.endsWith("/census/index.json")],
])("an upload deleted while a rebuild writes %s is never left in some files and out of others", async (_name, at) => {
  await ask();
  const { reached, resume } = pause(at);
  const job = jobRun();
  await reached;
  cloud.remove(2);
  resume();
  expect(await job).toMatchObject({ rebuild: "failed" });
  expect(served()).toEqual(all([1, 2, 3]));
  await ask();
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ rebuild: "done" });
  expect(served()).toEqual(all([1, 3]));
});

test("a rebuild folds one list of uploads: one that arrives meanwhile is folded by the next run", async () => {
  await ask();
  const { reached, resume } = pause((method, key) => method === "PUT" && key.endsWith("/market.json"));
  const job = jobRun();
  await reached;
  cloud.add(4);
  resume();
  expect(await job).toMatchObject({ status: "folded", rebuild: "done" });
  expect(served()).toEqual(all([1, 2, 3]));
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ status: "folded" });
  expect(served()).toEqual(all([1, 2, 3, 4]));
});

test("a rebuild whose heartbeat fails is served and done, not failed, and the next run writes the heartbeat", async () => {
  cloud.remove(2);
  await ask();
  cloud.hooks.before = (method, key) => (method === "PUT" && key === HEARTBEAT ? new Response(null, { status: 503 }) : undefined);
  expect(await jobRun()).toMatchObject({ status: "failed", rebuild: "done", request: cloud.json(REQUEST).id });
  expect(served()).toEqual(all([1, 3]));
  expect(await state()).toBe("folded");
  cloud.hooks.before = null;
  expect(cloud.json(HEARTBEAT).dataAsOf).not.toBe(servedTime());
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "done" });
  expect(cloud.json(HEARTBEAT).dataAsOf).toBe(servedTime());
});

test.each([["and the pointer can be read again", false], ["and the pointer cannot be read again", true]])("a rebuild whose pointer write lands but loses its answer is served, %s", async (_name, unreadable) => {
  cloud.remove(2);
  await ask();
  const real = cloud.fetch;
  let dropped = false;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const pointer = req.url.includes(`/${POINTER}`);
    if (pointer && dropped && unreadable && req.method === "GET") return new Response(null, { status: 503 });
    const res = await real(req);
    if (!pointer || req.method !== "PUT" || dropped) return res;
    dropped = true;
    throw new TypeError("network connection lost");
  });
  expect(await jobRun()).toMatchObject({ rebuild: unreadable ? "failed" : "done" });
  expect(dropped).toBe(true);
  expect(served()).toEqual(all([1, 3]));
  vi.stubGlobal("fetch", real);
  // Without the pointer nobody knows whether it is served, so nothing vouches for it: the next run rebuilds again.
  expect(await state()).toBe(unreadable ? "waiting" : "folded");
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ status: unreadable ? "folded" : "idle", rebuild: "done", request: cloud.json(REQUEST).id });
  expect(await state()).toBe("folded");
  expect(cloud.json(HEARTBEAT).dataAsOf).toBe(servedTime());
});

/** The pointer writes of one job run, in order: the switch to the rebuilt files, then the note that they were checked. */
const pointerWrite = (nth: number) => {
  let seen = 0;
  return (method: string, key: string) => method === "PUT" && key === POINTER && ++seen === nth;
};

test("an upload deleted while the rebuild is switched on: the run is failed, and the next run rebuilds without it", async () => {
  await ask();
  const { reached, resume } = pause(pointerWrite(1));
  const job = jobRun();
  await reached;
  cloud.remove(2);
  resume();
  const run = await job;
  expect(run).toMatchObject({ status: "failed", rebuild: "failed", request: null });
  expect(run.pass).toMatchObject({ ok: false, error: "an upload was deleted while the rebuild was being served" });
  // The deleted upload is in the served files until that next run: the switch cannot be made to wait for a deletion.
  expect(served()).toEqual(all([1, 2, 3]));
  expect(cloud.json(REQUEST)).toMatchObject({ state: "waiting", error: "an upload was deleted while the rebuild was being served" });
  expect(cloud.json(POINTER).rebuild).toBeUndefined();
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "done", request: cloud.json(REQUEST).id });
  expect(served()).toEqual(all([1, 3]));
  expect(cloud.json(POINTER).rebuild).toBe(cloud.json(REQUEST).id);
});

test("a second attempt that stops part way is failed: the first one's served files do not vouch for it", async () => {
  await ask();
  const first = pause(pointerWrite(1));
  const job = jobRun();
  await first.reached;
  cloud.remove(2);
  first.resume();
  await job;
  const second = pause((method, key) => method === "PUT" && key.endsWith("/market.json"));
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  void jobRun();
  await second.reached;
  cloud.hooks.before = null;
  vi.setSystemTime(new Date("2026-10-04T12:50:00.000Z"));
  expect(await jobRun()).toMatchObject({ rebuild: "failed", request: null });
  expect(await state()).toBe("failed");
});

test("a job killed between the switch and the check is failed, not done", async () => {
  await ask();
  const { reached } = pause(pointerWrite(2));
  void jobRun();
  await reached;
  cloud.remove(2);
  cloud.hooks.before = null;
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ rebuild: "failed", request: null });
  expect(await state()).toBe("failed");
});

test("an upload list that cannot be read after the switch is no success: the next run rebuilds again", async () => {
  cloud.remove(2);
  await ask();
  const real = cloud.fetch;
  let switched = false;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    if (switched && new URL(req.url).pathname.endsWith("/uploads")) return new Response(null, { status: 503 });
    const pointer = req.method === "PUT" && req.url.includes(`/${POINTER}`);
    const res = await real(req);
    if (pointer) switched = true;
    return res;
  });
  expect(await jobRun()).toMatchObject({ status: "failed", rebuild: "failed", request: null });
  expect(switched).toBe(true);
  expect(await state()).toBe("waiting");
  vi.stubGlobal("fetch", real);
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "done" });
});

test("a rebuild stays open until the views carry the new snapshot's date", async () => {
  cloud.remove(2);
  await ask();
  const old = servedTime();
  const { runStoredViewsJob } = await vi.importActual<typeof import("./stored-views-run")>("./stored-views-run");
  const written: (string | null)[] = [];
  const run = async () => {
    const { pass, store } = await fresh();
    return pass.runJob({ fold: true, rewriteViews: false }, { views: (opts) => runStoredViewsJob(opts, {
      heartbeat: store.readCronRun, record: async () => {}, history: async () => {},
      run: (async (o: { dataAsOf: string | null }) => { written.push(o.dataAsOf); return { failed: [], timings: {} }; }) as never,
    }) });
  };
  cloud.hooks.before = (method, key) => (method === "PUT" && key === HEARTBEAT ? new Response(null, { status: 503 }) : undefined);
  expect((await run()).failed).toEqual(["snapshot", "rebuild"]);
  // Still failing on the next run: still open.
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect((await run()).failed).toEqual(["snapshot", "rebuild"]);
  expect(written).toEqual([old, old]);
  expect(await state()).toBe("folded");
  cloud.hooks.before = null;
  vi.setSystemTime(new Date("2026-10-04T12:30:00.000Z"));
  expect((await run()).failed).toEqual([]);
  expect(written[2]).toBe(servedTime());
  expect(await state()).toBe("done");
});

test("a job killed right after its rebuild was served is not reported as failed: the next run finishes it", async () => {
  cloud.remove(2);
  await ask();
  const { reached } = pause((method, key) => method === "PUT" && key === HEARTBEAT);
  void jobRun();
  await reached;
  cloud.hooks.before = null;
  expect(await state()).toBe("running");
  expect(served()).toEqual(all([1, 3]));
  // An ordinary fold on the Worker in between keeps the pointer's note of which rebuild it serves.
  cloud.add(4);
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  const { store, pass } = await fresh();
  expect(await pass.runSnapshotPass(false, await store.snapshotWork())).toMatchObject({ ok: true });
  expect(await jobRun()).toMatchObject({ rebuild: "done", request: cloud.json(REQUEST).id });
  expect(served()).toEqual(all([1, 3, 4]));
  expect(cloud.json(HEARTBEAT).dataAsOf).toBe(servedTime());
});

test("a completion rebuild that a newer one replaced is never folded on from, even before it is deleted", async () => {
  // Left by a rebuild on the Worker that had not caught up; the newer rebuild below starts from empty again.
  cloud.objects.set("snapshots/completion-rebuild.json", { etag: '"left"', body: JSON.stringify({ ...cloud.json(COMPLETION), over: cloud.objects.get(COMPLETION)!.etag }) });
  cloud.remove(2);
  const { reached, resume } = pause((method, key) => method === "DELETE" && key.endsWith("completion-rebuild.json"));
  const rebuilding = (await fresh()).store.writeCompletion({ rebuild: true });
  await reached;
  expect(served().completion).toEqual([1, 3]);
  await (await fresh()).store.writeCompletion();
  expect(served().completion).toEqual([1, 3]);
  resume();
  await rebuilding;
  await (await fresh()).store.writeCompletion();
  expect(served().completion).toEqual([1, 3]);
});

test("the files a rebuild replaced are deleted an hour later, and nothing beside them", async () => {
  const keys = () => [...cloud.objects.keys()].filter((k) => k.startsWith("snapshots/")).sort();
  const other = ["snapshots/notes.txt", "snapshots/census/notes.txt", "snapshots/mounts.json", "snapshots/gen/notes.txt"];
  for (const key of [...other, "snapshots/census.json"]) cloud.objects.set(key, { body: "x", etag: '"n"' });
  const first = keys();
  cloud.remove(2);
  await ask();
  await jobRun();
  // Kept for a page still reading the version before it.
  expect(keys()).toEqual(expect.arrayContaining(first));
  const left = "snapshots/gen/20261004T120500000Z-0123abcd/";
  const young = "snapshots/gen/20261004T130500000Z-0123abcd/";
  for (const key of [`${left}market.json`, `${left}census/2026-10-04.json`, `${left}census/notes.txt`, `${left}other.json`, `${young}market.json`]) {
    cloud.objects.set(key, { body: "{}", etag: '"f"' });
  }
  vi.setSystemTime(new Date("2026-10-04T13:20:00.000Z"));
  await (await fresh()).pass.runJobFold();
  const { folder } = cloud.json(POINTER);
  expect(keys().filter((k) => !k.startsWith("snapshots/corpus/"))).toEqual([
    ...other, POINTER, `${left}census/notes.txt`, `${left}other.json`, `${young}market.json`,
    ...["corpus", "market", "completion", "census/index", "census/2026-10-04"].map((name) => `${folder}${name}.json`),
  ].sort());
  expect(served()).toEqual(all([1, 3]));
  // Without a readable pointer nothing is read, written or deleted.
  const { store } = await fresh();
  cloud.objects.set(POINTER, { body: JSON.stringify({ version: 1, folder: "uploads/", publishedAt: "2026-10-04T12:10:00.000Z" }), etag: '"bad"' });
  const count = keys().length;
  await expect(store.sweepGenerations(0)).rejects.toThrow(/pointer is invalid/);
  await expect(store.writeCensus()).rejects.toThrow(/pointer is invalid/);
  expect(keys()).toHaveLength(count);
});

test("a second rebuild replaces the first, and a page that read the first keeps its files for an hour", async () => {
  await ask();
  await jobRun();
  const old = cloud.json(POINTER).folder;
  cloud.remove(2);
  vi.setSystemTime(new Date("2026-10-04T14:00:00.000Z"));
  await ask();
  expect(await jobRun()).toMatchObject({ rebuild: "done" });
  expect(cloud.json(POINTER).folder).not.toBe(old);
  expect(cloud.objects.has(`${old}market.json`)).toBe(true);
  vi.setSystemTime(new Date("2026-10-04T15:10:00.000Z"));
  await jobRun();
  expect([...cloud.objects.keys()].filter((k) => k.startsWith(old))).toEqual([]);
  expect(served()).toEqual(all([1, 3]));
});
