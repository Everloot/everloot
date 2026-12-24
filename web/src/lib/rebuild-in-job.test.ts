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

/** The uploads each served file holds, found the way a reader gets to them. */
function served() {
  const holding = (text: string) => [1, 2, 3, 4].filter((n) => text.includes(String(4700 + n)));
  const census = cloud.json(CENSUS);
  const days = Object.keys(census.days).map((day) => cloud.json(`${census.folder ?? "snapshots/census/"}${day}.json`));
  return {
    snapshot: holding(cloud.json(SNAPSHOT).parts.map((key: string) => cloud.objects.get(key)!.body).join("")),
    market: holding(cloud.objects.get(MARKET)!.body),
    completion: holding(cloud.objects.get(COMPLETION)!.body),
    census: days.flatMap((d) => d.rows.map((r: { installId: string }) => Number(r.installId.slice(-1)))).sort(),
  };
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

test("while a rebuild runs, readers get a complete version of every file", async () => {
  cloud.remove(2);
  await ask();
  const seen = new Set<string>();
  cloud.hooks.before = () => { for (const [name, uploads] of Object.entries(served())) seen.add(`${name} ${uploads.join()}`); };
  await jobRun();
  cloud.hooks.before = null;
  expect([...seen].filter((s) => !/ 1,2,3$| 1,3$/.test(s))).toEqual([]);
  expect(served()).toEqual(all([1, 3]));
});

const stops: [string, (method: string, key: string) => boolean][] = [
  ["the snapshot's parts", (m, k) => m === "PUT" && k.startsWith("snapshots/corpus/")],
  ["the snapshot", (m, k) => m === "PUT" && k === SNAPSHOT],
  ["the market rollup", (m, k) => m === "PUT" && k === MARKET],
  ["the completion rollup", (m, k) => m === "PUT" && k === COMPLETION],
  ["the census day files", (m, k) => m === "PUT" && k.startsWith("snapshots/census/") && k !== CENSUS],
  ["the census index", (m, k) => m === "PUT" && k === CENSUS],
];
test.each(stops)("a job killed at %s leaves complete files and a request the next run reports as failed; asking again finishes it", async (_name, at) => {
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
  for (const uploads of Object.values(served())) expect([[1, 2, 3], [1, 3]]).toContainEqual(uploads);
  vi.setSystemTime(new Date("2026-10-04T12:20:00.000Z"));
  expect(await jobRun()).toMatchObject({ rebuild: "failed", request: null });
  expect(await state()).toBe("failed");
  // It stays red and does not start again by itself.
  expect(await jobRun()).toMatchObject({ rebuild: "failed" });
  await ask();
  expect(await jobRun()).toMatchObject({ status: "folded", rebuild: "done" });
  expect(served()).toEqual(all([1, 3]));
});

test.each([["the snapshot", SNAPSHOT], ["the market rollup", MARKET], ["the completion rollup", COMPLETION], ["the census", CENSUS]])(
  "an ordinary fold that read %s before the rebuild cannot bring a deleted upload back", async (_name, target) => {
    cloud.add(4);
    const before = await fresh();
    // The ordinary fold stops just before it writes this file; the whole rebuild runs there.
    let resume!: () => void;
    let reached!: () => void;
    const paused = new Promise<void>((resolve) => { reached = resolve; });
    let held = false;
    cloud.hooks.before = (method, key) => {
      if (held || method !== "PUT" || key !== target) return undefined;
      held = true;
      reached();
      return new Promise<void>((resolve) => { resume = resolve; });
    };
    const ordinary = before.pass.runJobFold();
    await paused;
    cloud.remove(2);
    vi.setSystemTime(new Date("2026-10-04T12:12:00.000Z"));
    await ask();
    expect(await jobRun()).toMatchObject({ rebuild: "done" });
    expect(served()).toEqual(all([1, 3, 4]));
    resume();
    await ordinary;
    expect(served()).toEqual(all([1, 3, 4]));
  });

test("a rebuild that loses a race to an ordinary fold says it failed, and never writes over the newer file", async () => {
  cloud.remove(2);
  await ask();
  let raced = false;
  cloud.hooks.before = (method, key) => {
    if (raced || method !== "PUT" || key !== MARKET) return;
    raced = true;
    const { body } = cloud.objects.get(MARKET)!;
    cloud.objects.set(MARKET, { body, etag: '"another run"' });
  };
  expect(await jobRun()).toMatchObject({ status: "failed", rebuild: "failed", pass: { error: "market rollup failed" } });
  expect(cloud.objects.get(MARKET)!.etag).toBe('"another run"');
  expect(cloud.json(REQUEST)).toMatchObject({ state: "failed", error: "market rollup failed" });
  await ask();
  await jobRun();
  expect(served()).toEqual(all([1, 3]));
});

test("a census a rebuild replaced is deleted an hour later, and only that", async () => {
  cloud.objects.set("snapshots/census/notes.txt", { body: "x", etag: '"n"' });
  const folders = () => [...cloud.objects.keys()].filter((k) => k.startsWith("snapshots/census/")).sort();
  const first = folders();
  cloud.remove(2);
  await ask();
  await jobRun();
  // Kept for a page still reading the version before it.
  expect(folders()).toEqual(expect.arrayContaining(first));
  const left = "snapshots/census/20261004T120500000Z-0123abcd/2026-10-04.json";
  const young = "snapshots/census/20261004T130500000Z-0123abcd/2026-10-04.json";
  for (const key of [left, young]) cloud.objects.set(key, { body: "{}", etag: '"f"' });
  vi.setSystemTime(new Date("2026-10-04T13:20:00.000Z"));
  const { store } = await fresh();
  expect(await store.sweepCensusFiles()).toEqual({ folders: 2, objects: 2 });
  const { folder } = cloud.json(CENSUS);
  expect(folders()).toEqual([`${folder}2026-10-04.json`, young, CENSUS, "snapshots/census/notes.txt"].sort());
  expect(served().census).toEqual([1, 3]);
  // Without a readable index nothing is deleted.
  cloud.objects.set(CENSUS, { body: JSON.stringify({ ...cloud.json(CENSUS), folder: "uploads/" }), etag: '"bad"' });
  expect(await store.sweepCensusFiles(0)).toEqual({ folders: 0, objects: 0 });
  await expect(store.writeCensus()).rejects.toThrow(/rebuild/);
});
