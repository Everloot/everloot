import { expect, test, vi } from "vitest";
import { runStoredViewsJob, stepRunner, type StoredViewsResult } from "./stored-views-run";

const history = async () => {};
/** The corpus feed's files, already up to date. */
const corpusPages = async () => ({ written: false, removed: 0 });
const none: StoredViewsResult = {
  settled: null, itemView: null, npcFacts: null, aggregates: null, searchNames: null, farmAreas: null, instanceFacts: null, rankingWeeks: null, censusView: null, auctionHistory: null, professions: null, mapPins: null, mapCells: null, creatureHeat: null, agreedMounts: null,
  databaseActivity: null, guildLadder: null, sharedFacts: null, marketBoards: null, coverage: null, auctionReports: null, failed: [], timings: {},
};

test("the job builds the views for the heartbeat's snapshot, adding no uploads, and holds the reports while a rollup is pending", async () => {
  const run = vi.fn(async () => ({ ...none, failed: ["coverage"] }));
  const record = vi.fn(async () => {});
  const beat = { generatedAt: "2026-11-21T04:00:30Z", dataAsOf: "2026-11-21T04:00:12Z", completionPending: false };
  expect(await runStoredViewsJob({}, { heartbeat: async () => beat, run, record, history, corpusPages })).toMatchObject({ dataAsOf: "2026-11-21T04:00:12Z", failed: ["coverage"] });
  expect(run).toHaveBeenLastCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-11-21T04:00:12Z", reportsDue: true, retries: 1 });
  await runStoredViewsJob({ rebuild: true }, { heartbeat: async () => ({ ...beat, completionPending: true }), run, record, history, corpusPages });
  expect(run).toHaveBeenLastCalledWith({ added: 0, rebuild: true, dataAsOf: "2026-11-21T04:00:12Z", reportsDue: false, retries: 1 });
});

test("a finished run leaves its heartbeat with the snapshot it built, its failed steps and how long each step took", async () => {
  const run = vi.fn(async () => ({ ...none, failed: ["coverage"], timings: { settled: 1200, coverage: 800 } }));
  const record = vi.fn(async () => {});
  let clock = Date.parse("2026-11-22T13:00:00Z");
  const now = () => (clock += 15_000);
  const beat = { generatedAt: "2026-11-22T12:50:30Z", dataAsOf: "2026-11-22T12:50:12Z", completionPending: false };
  await runStoredViewsJob({}, { heartbeat: async () => beat, run, record, now, history, corpusPages });
  expect(record).toHaveBeenCalledWith({
    finishedAt: "2026-11-22T13:00:30.000Z", dataAsOf: "2026-11-22T12:50:12Z", failed: ["coverage"], seconds: 15,
    timings: { settled: 1200, coverage: 800 },
  });
});

test("the corpus feed's files are written last; a failure is tried once more, then named, and stops nothing else", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const order: string[] = [];
  const beat = { generatedAt: "2026-12-24T12:00:30Z", dataAsOf: "2026-12-24T12:00:12Z", completionPending: false };
  const record = vi.fn(async () => { order.push("heartbeat"); });
  const deps = {
    heartbeat: async () => beat, record, retryWaitMs: 0,
    run: async () => { order.push("views"); return { ...none, settled: { written: true } } as unknown as StoredViewsResult; },
    history: async () => { order.push("history"); },
  };
  const failed = await runStoredViewsJob({}, { ...deps, corpusPages: async () => { order.push("feed"); throw new Error("the snapshot could not be read"); } });
  expect(order).toEqual(["views", "history", "feed", "feed", "heartbeat"]);
  expect(failed).toMatchObject({ corpusPages: null, failed: ["corpusPages"], settled: { written: true } });
  expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ failed: ["corpusPages"] }));
  expect(JSON.stringify(error.mock.calls)).toContain("corpus feed files");
  const feed = { written: true, removed: 2 };
  const done = await runStoredViewsJob({}, { ...deps, corpusPages: async () => feed });
  expect(done).toMatchObject({ corpusPages: feed, failed: [] });
  // The result is printed in a public log and the heartbeat is read by /api/health: neither says how long this step took.
  expect(done.timings).toEqual(none.timings);
  expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ timings: none.timings }));
  vi.restoreAllMocks();
});

test("a heartbeat that cannot be written fails the run, so the job shows red", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const beat = { generatedAt: "2026-11-22T12:50:30Z", dataAsOf: "2026-11-22T12:50:12Z", completionPending: false };
  const result = await runStoredViewsJob({}, { heartbeat: async () => beat, run: async () => none, record: async () => { throw new Error("R2 down"); }, history, corpusPages });
  expect(result.failed).toEqual(["heartbeat"]);
  vi.restoreAllMocks();
});

test("with no heartbeat the snapshot cron has never run, and the job builds nothing", async () => {
  const run = vi.fn(async () => none);
  const record = vi.fn(async () => {});
  await expect(runStoredViewsJob({}, { heartbeat: async () => null, run, record, history, corpusPages })).rejects.toThrow("no cron heartbeat yet");
  expect(run).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
});

test("a failed step is tried again once when retries allow, and named in failed only when the retry fails too", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  const beforeRetry = vi.fn();
  const { step, failed, timings } = stepRunner({ retries: 1, waitMs: 0, beforeRetry });
  let calls = 0;
  expect(await step("settled", "settled list", async () => { if (++calls === 1) throw new Error("read ECONNRESET"); return { written: true }; }))
    .toEqual({ written: true });
  expect(calls).toBe(2);
  // The run forgets a failed shared corpus read there, so the retry reads it again.
  expect(beforeRetry).toHaveBeenCalledOnce();
  expect(await step("coverage", "coverage", async () => { throw new Error("still down"); })).toBeNull();
  expect(failed).toEqual(["coverage"]);
  expect(Object.keys(timings)).toEqual(["settled", "coverage"]);
  const once = stepRunner({ retries: 0, waitMs: 0 });
  let tries = 0;
  expect(await once.step("settled", "settled list", async () => { tries++; throw new Error("down"); })).toBeNull();
  expect(tries).toBe(1);
  expect(once.failed).toEqual(["settled"]);
  vi.restoreAllMocks();
});
test("the day's platform history is written after the views; a failure is named in failed and the heartbeat still lands", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const order: string[] = [];
  const beat = { generatedAt: "2026-11-23T00:00:30Z", dataAsOf: "2026-11-23T00:00:12Z", completionPending: false };
  const record = vi.fn(async () => { order.push("heartbeat"); });
  const result = await runStoredViewsJob({}, {
    heartbeat: async () => beat, record,
    run: async () => { order.push("views"); return none; },
    history: async () => { order.push("history"); throw new Error("R2 down"); },
    corpusPages,
  });
  expect(order).toEqual(["views", "history", "heartbeat"]);
  expect(result.failed).toEqual(["history"]);
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ failed: ["history"] }));
  vi.restoreAllMocks();
});
test("a fold that failed before the views is named first in failed and in the heartbeat, and the views are still built", async () => {
  const beat = { generatedAt: "2026-11-22T15:00:30Z", dataAsOf: "2026-11-22T14:50:12Z", completionPending: false };
  const run = vi.fn(async () => ({ ...none, failed: ["coverage"] }));
  const record = vi.fn(async () => {});
  const result = await runStoredViewsJob({ failedBefore: ["snapshot"] }, { heartbeat: async () => beat, run, record, history, corpusPages });
  expect(run).toHaveBeenCalledOnce();
  expect(result.failed).toEqual(["snapshot", "coverage"]);
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ dataAsOf: "2026-11-22T14:50:12Z", failed: ["snapshot", "coverage"] }));
});
/** runStoredViews with a census in a store that holds nothing else: the other steps fail on the unreachable corpus. */
async function censusRun(opts: {
  files: Map<string, { body: string; stamp: string; authority?: string }>; time: string; loadCensus: () => Promise<unknown>; refuse?: string; retries?: number;
  loadCorpus?: () => Promise<unknown>; loadState?: () => Promise<unknown>;
}) {
  vi.resetModules();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const name of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(name, "synthetic");
  const loadCensus = vi.fn(opts.loadCensus);
  const missing = async () => ({ unreachable: true });
  // As the real store does it: the choices are read with the uploads, and the records keep the mark they were picked under.
  // `pickedUnder` names other choices than the ones around the read.
  const loadState = opts.loadState ?? missing;
  const { markAt } = await import("./sharing-store");
  const markFor = (state: unknown) => markAt({ grants: [], suppressions: [], ...(state as object) }, Date.now());
  const markNow = async () => markFor(await loadState());
  let published: { records: unknown; mark: string } | null = null;
  const loadCorpus = async () => {
    const { key } = await markNow();
    const read = await (opts.loadCorpus ?? missing)() as { records?: unknown; pickedUnder?: unknown };
    published = { records: read.records, mark: read.pickedUnder ? markFor(read.pickedUnder).key : key };
    return read;
  };
  const uploadStore = { loadCensus, loadCensusTime: async () => opts.time, loadCorpus, loadCorpusTagged: loadCorpus, loadMarket: missing, forgetReads: () => {} };
  vi.doMock("@/lib/upload-store", () => ({ uploadStore, sharingStore: {
    forgetPublished: () => { published = null; }, loadState, authorityMark: markNow,
    markOf: (records: unknown) => published && published.records === records ? published.mark : undefined,
  } }));
  vi.stubGlobal("fetch", async (input: Request) => {
    const key = new URL(input.url).pathname.replace("/synthetic/", "");
    if (input.method === "PUT") {
      if (key === opts.refuse) return new Response("down", { status: 503 });
      opts.files.set(key, { body: await input.text(), stamp: input.headers.get("x-amz-meta-data-as-of") ?? "", authority: input.headers.get("x-amz-meta-authority") ?? undefined });
      return new Response(null);
    }
    const file = opts.files.get(key);
    return file ? new Response(input.method === "HEAD" ? null : file.body, { headers: { "x-amz-meta-data-as-of": file.stamp, ...(file.authority && { "x-amz-meta-authority": file.authority }) } }) : new Response("missing", { status: 404 });
  });
  if (opts.retries) vi.stubGlobal("setTimeout", (run: () => void) => { queueMicrotask(run); return 0; });
  try {
    const { runStoredViews } = await import("./stored-views-run");
    const result = await runStoredViews({ added: 0, rebuild: false, dataAsOf: opts.time, reportsDue: false, retries: opts.retries });
    return { result, loadCensus };
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.doUnmock("@/lib/upload-store");
    vi.restoreAllMocks();
  }
}
const WEEKS = "snapshots/ranking-weeks.json";
const COUNTS = "snapshots/census-view.json";

test("the ranking weeks and the census counts share one read of the census, made only when one of the two is behind", async () => {
  const files = new Map<string, { body: string; stamp: string }>();
  const at = "2026-11-23T02:41:00.000Z";
  const loadCensus = async () => ({ rows: [], dataAsOf: at });
  const first = await censusRun({ files, time: at, loadCensus });
  expect(first.result).toMatchObject({ rankingWeeks: { written: true }, censusView: { written: true } });
  expect(first.loadCensus).toHaveBeenCalledOnce();
  const { rankingWeeks } = await import("./rankings");
  expect(JSON.parse(files.get(WEEKS)!.body)).toEqual(JSON.parse(JSON.stringify({ version: 1, revision: "weeks-1", dataAsOf: at, weeks: rankingWeeks([], at) })));

  const idle = await censusRun({ files, time: at, loadCensus });
  expect(idle.result).toMatchObject({ rankingWeeks: { written: false }, censusView: { written: false } });
  expect(idle.loadCensus).not.toHaveBeenCalled();

  // The first run after this step ships: the ranking weeks are current and only the counts are missing.
  files.delete(COUNTS);
  const weeks = files.get(WEEKS);
  const counts = await censusRun({ files, time: at, loadCensus });
  expect(counts.result).toMatchObject({ rankingWeeks: { written: false }, censusView: { written: true } });
  expect(counts.loadCensus).toHaveBeenCalledOnce();
  expect(files.get(WEEKS)).toBe(weeks);
});

test("a census counts write that fails is named in failed, and the ranking weeks and the last counts stay", async () => {
  const files = new Map([[COUNTS, { body: "last", stamp: "older" }]]);
  const at = "2026-11-23T02:41:00.000Z";
  const { result } = await censusRun({ files, time: at, loadCensus: async () => ({ rows: [], dataAsOf: at }), refuse: COUNTS });
  expect(result).toMatchObject({ rankingWeeks: { written: true }, censusView: null });
  expect(result.failed).toContain("censusView");
  expect(files.get(COUNTS)).toEqual({ body: "last", stamp: "older" });
});

test("a census that could not be read is read again by the retried step, and the next view shares that read", async () => {
  const at = "2026-11-23T02:41:00.000Z";
  let reads = 0;
  const { result, loadCensus } = await censusRun({
    files: new Map(), time: at, retries: 1,
    loadCensus: async () => (++reads === 1 ? { rows: [], dataAsOf: null, unreachable: true } : { rows: [], dataAsOf: at }),
  });
  expect(result).toMatchObject({ rankingWeeks: { written: true }, censusView: { written: true } });
  expect(loadCensus).toHaveBeenCalledTimes(2);
});

const SHARED = "snapshots/shared-facts.json";
const AT = "2026-11-23T02:41:00.000Z";
const mount = { installId: "mine", eventId: "mine:1", capturedAt: AT, kind: "collection_owned", collection: "mounts", itemId: 10 };
const noCensus = async () => ({ rows: [], dataAsOf: AT });

test("a shared facts write that fails is named in failed, and the steps around it still write", async () => {
  const files = new Map([[SHARED, { body: "last", stamp: "older" }]]);
  const { result } = await censusRun({
    files, time: AT, refuse: SHARED, loadCensus: noCensus,
    loadCorpus: async () => ({ uploads: 1, records: [mount], dataAsOf: AT, unreachable: false }),
    loadState: async () => ({ suppressions: [], grants: [] }),
  });
  expect(result.sharedFacts).toBeNull();
  expect(result.failed).toContain("sharedFacts");
  expect(files.get(SHARED)).toEqual({ body: "last", stamp: "older" });
  expect(result).toMatchObject({ professions: { written: true }, databaseActivity: { written: true }, censusView: { written: true } });
});

test("a sharing choice that changes while the uploads are read makes the retry read them again", async () => {
  const files = new Map<string, { body: string; stamp: string }>();
  let reads = 0;
  const { result } = await censusRun({
    files, time: AT, retries: 1, loadCensus: noCensus,
    // The first read ends just after the player hides Ada: its rows are already out of date.
    loadCorpus: async () => ({ uploads: 1, records: ++reads === 1 ? [mount, { ...mount, eventId: "mine:2", itemId: 4242 }] : [mount], dataAsOf: AT, unreachable: false }),
    loadState: async () => ({ suppressions: reads ? [{ realm: "Forever Pioneer", character: "Ada" }] : [], grants: [] }),
  });
  expect(result.failed).not.toContain("sharedFacts");
  expect(result.sharedFacts).toMatchObject({ written: true });
  expect(files.get(SHARED)!.body).not.toContain("4242");
});

test("rows picked under choices that stood only during the read never get the mark of the choices around it", async () => {
  const files = new Map<string, { body: string; stamp: string; authority?: string }>();
  const hidden = { suppressions: [{ realm: "Forever Pioneer", character: "Ada" }], grants: [] };
  let reads = 0;
  const { result } = await censusRun({
    files, time: AT, retries: 1, loadCensus: noCensus,
    // Ada is hidden, shown just while the first rows are picked, and hidden again before that read ends.
    loadCorpus: async () => ++reads === 1
      ? { uploads: 1, records: [mount, { ...mount, eventId: "mine:2", itemId: 4242 }], dataAsOf: AT, unreachable: false, pickedUnder: { suppressions: [], grants: [] } }
      : { uploads: 1, records: [mount], dataAsOf: AT, unreachable: false },
    loadState: async () => hidden,
  });
  expect(reads).toBeGreaterThan(1);
  expect(result.sharedFacts).toEqual({ written: true });
  expect(files.get(SHARED)!.body).not.toContain("4242");
});
