import { expect, test, vi } from "vitest";
vi.mock("@/lib/upload-store", () => ({ uploadStore: {}, sharingStore: {} }));
vi.mock("@/lib/stored-views-run", () => ({ releaseKept: () => {}, runStoredViewsJob: vi.fn() }));
vi.mock("@/lib/rebuild-request", () => ({ readRebuildRequest: vi.fn(async () => null), moveRebuildRequest: vi.fn() }));
import type { RebuildState } from "./rebuild-request";
import { nothingToFold, REBUILD_WORK, runJob, runJobFold, type JobFold, type SnapshotPass, type SnapshotWork } from "./snapshot-pass";

const work = (idle: boolean, retryRollups = false): SnapshotWork => ({ idle, retryRollups, dataAsOf: "2026-11-22T14:10:12Z", settledWeek: null });
const folded: SnapshotPass = {
  ok: true, folded: true, result: { added: 2, dataAsOf: "2026-11-22T14:20:12Z" }, market: { added: 1, scans: 1 },
  completion: { added: 0, remaining: 0, trimmed: 0, rebuilding: false }, census: null,
};

test("a run has nothing to fold only when no upload is new, every rollup is caught up, and it is not a rebuild", () => {
  expect(nothingToFold(work(true))).toBe(true);
  expect(nothingToFold(work(true, true))).toBe(false);
  expect(nothingToFold(work(false))).toBe(false);
  expect(nothingToFold(work(true), true)).toBe(false);
});

test("the job folds when the probe finds new uploads or a pending rollup, and never on a run with nothing to fold", async () => {
  const pass = vi.fn(async () => folded);
  const sweep = vi.fn(async () => ({ folders: 0, objects: 0 }));
  expect(await runJobFold({ work: async () => work(false), pass, sweep })).toMatchObject({ status: "folded" });
  expect(pass).toHaveBeenLastCalledWith(false, work(false));
  expect(await runJobFold({ work: async () => work(true, true), pass, sweep })).toMatchObject({ status: "folded" });
  expect(await runJobFold({ work: async () => work(true), pass, sweep })).toMatchObject({ status: "idle", pass: null });
  expect(pass).toHaveBeenCalledTimes(2);
  expect(sweep).toHaveBeenCalledTimes(3);
});

test("a failed fold is reported, and a failed sweep is logged without failing the fold", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const failed: SnapshotPass = { ok: false, error: "market rollup failed", result: { added: 2, dataAsOf: null }, market: null, completion: null };
  expect(await runJobFold({ work: async () => work(false), pass: async () => failed, sweep: async () => ({ folders: 1, objects: 20 }) }))
    .toMatchObject({ status: "failed", swept: { folders: 1, objects: 20 } });
  expect(await runJobFold({ work: async () => work(false), pass: async () => folded, sweep: async () => { throw new Error("list failed"); } }))
    .toMatchObject({ status: "folded", swept: null });
  // A probe or a fold that throws is a failed fold, not a crashed run: the views still get built.
  expect(await runJobFold({ work: async () => { throw new Error("upload index probe failed (503)"); }, sweep: async () => ({ folders: 0, objects: 0 }) }))
    .toMatchObject({ status: "failed", pass: { ok: false, error: "upload index probe failed (503)" } });
  expect(await runJobFold({ work: async () => work(false), pass: async () => { throw new Error("cron heartbeat write failed (500)"); }, sweep: async () => ({ folders: 0, objects: 0 }) }))
    .toMatchObject({ status: "failed" });
  vi.restoreAllMocks();
});

/** The saved rebuild request, as the job sees it. */
function saved(state: RebuildState, id = "one", served: string | null = null) {
  const moves: [string, RebuildState, string?][] = [];
  return { moves, served: vi.fn(async () => served),
    read: vi.fn(async () => ({ id, state, requestedAt: "2026-12-24T09:00:00.000Z", changedAt: "2026-12-24T09:00:00.000Z" })),
    move: vi.fn(async (of: string, to: RebuildState, error?: string) => { moves.push(error ? [of, to, error] : [of, to]); return true; }) };
}
const census = { added: 1, remaining: 0 } as unknown as Extract<SnapshotPass, { ok: true }>["census"];
const sweep = async () => ({ folders: 0, objects: 0 });

test("a waiting rebuild folds everything from empty without asking the probe, and stays open until the views are rewritten", async () => {
  const rebuild = saved("waiting");
  const pass = vi.fn(async () => ({ ...folded, census }));
  const probe = vi.fn(async () => work(true));
  expect(await runJobFold({ work: probe, pass, sweep, rebuild })).toMatchObject({ status: "folded", rebuild: "done", request: "one" });
  expect(pass).toHaveBeenCalledExactlyOnceWith(true, REBUILD_WORK, { finish: true, request: "one" });
  expect(probe).not.toHaveBeenCalled();
  expect(rebuild.moves).toEqual([["one", "running"], ["one", "folded"]]);
});

test.each<[string, () => Promise<SnapshotPass>, string]>([
  ["a rollup fails", async () => ({ ok: false, error: "market rollup failed", result: null, market: null, completion: null }), "market rollup failed"],
  ["the census fails", async () => ({ ok: false, error: "census snapshot failed", result: null, market: null, completion: null }), "census snapshot failed"],
  ["the fold throws", async () => { throw new Error("cron heartbeat write failed (500)"); }, "cron heartbeat write failed (500)"],
])("a rebuild is saved as failed when %s", async (_name, pass, error) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const rebuild = saved("waiting");
  expect(await runJobFold({ pass, sweep, rebuild })).toMatchObject({ rebuild: "failed", request: null });
  expect(rebuild.moves).toEqual([["one", "running"], ["one", "failed", error]]);
  vi.restoreAllMocks();
});

test("a rebuild whose views did not all follow is not folded again: ordinary folds go on and the views are written again", async () => {
  const rebuild = saved("folded");
  const pass = vi.fn(async () => folded);
  expect(await runJobFold({ work: async () => work(false), pass, sweep, rebuild })).toMatchObject({ status: "folded", rebuild: "done", request: "one" });
  expect(pass).toHaveBeenCalledExactlyOnceWith(false, work(false));
  expect(rebuild.moves).toEqual([]);
});

test("a rebuild that cannot be saved as folded is reported as failed, and nothing closes it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const rebuild = saved("waiting");
  rebuild.move.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("rebuild request write failed (503)"));
  expect(await runJobFold({ pass: async () => ({ ...folded, census }), sweep, rebuild })).toMatchObject({ status: "folded", rebuild: "failed", request: null });
  vi.restoreAllMocks();
});

test("a rebuild that stopped part way, or failed, is reported by every run while ordinary folds go on; it never starts again by itself", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const state of ["running", "failed"] as const) {
    const rebuild = saved(state);
    const pass = vi.fn(async () => folded);
    expect(await runJobFold({ work: async () => work(false), pass, sweep, rebuild })).toMatchObject({ status: "folded", rebuild: "failed", request: null });
    expect(pass).toHaveBeenCalledExactlyOnceWith(false, work(false));
    expect(rebuild.moves.map(([, to]) => to)).toEqual(state === "running" ? ["failed"] : []);
  }
  vi.restoreAllMocks();
});

test.each(["running", "failed"] as const)("a rebuild saved as %s that the served files name was served: only its views are left", async (state) => {
  const rebuild = saved(state, "one", "one");
  const pass = vi.fn(async () => folded);
  expect(await runJobFold({ work: async () => work(false, true), pass, sweep, rebuild })).toMatchObject({ status: "folded", rebuild: "done", request: "one" });
  expect(pass).toHaveBeenCalledExactlyOnceWith(false, work(false, true));
  expect(rebuild.moves).toEqual([["one", "folded"]]);
});

test("a stopped rebuild whose served files cannot be read stays as it is for the next run", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const rebuild = { ...saved("running"), served: async () => { throw new Error("generation read failed (503)"); } };
  expect(await runJobFold({ work: async () => work(true), pass: vi.fn(), sweep, rebuild })).toMatchObject({ rebuild: "failed", request: null });
  expect(rebuild.moves).toEqual([]);
  vi.restoreAllMocks();
});

test("a served rebuild without its heartbeat keeps its request open, and the job is red", async () => {
  const rebuild = saved("waiting");
  const fold = await runJobFold({ pass: async () => ({ ...folded, census, beat: false }), sweep, rebuild });
  expect(fold).toMatchObject({ status: "failed", rebuild: "done", request: "one" });
  expect(rebuild.moves).toEqual([["one", "running"], ["one", "folded"]]);
  const views = vi.fn(async (opts?: { failedBefore?: string[] }) => ({ failed: [...opts?.failedBefore ?? []] }) as never);
  const move = vi.fn(async () => true);
  expect(await runJob({ fold: true, rewriteViews: false }, { fold: async () => fold, views, move })).toMatchObject({ failed: ["snapshot", "rebuild"] });
  expect(views).toHaveBeenCalledExactlyOnceWith({ rebuild: true, failedBefore: ["snapshot"] });
  expect(move).not.toHaveBeenCalled();
});

test("a finished rebuild, and one replaced before this run could take it, leave an ordinary run as it was", async () => {
  const pass = vi.fn(async () => folded);
  expect(await runJobFold({ work: async () => work(true), pass, sweep, rebuild: saved("done") })).toMatchObject({ status: "idle", rebuild: "none" });
  const replaced = { ...saved("waiting"), move: async () => false };
  expect(await runJobFold({ work: async () => work(true), pass, sweep, rebuild: replaced })).toMatchObject({ status: "idle", rebuild: "none" });
  expect(pass).not.toHaveBeenCalled();
});

test("a request that cannot be read is reported, and the ordinary fold still runs", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const rebuild = { ...saved("waiting"), read: async () => { throw new Error("rebuild request read failed (503)"); } };
  const pass = vi.fn(async () => folded);
  expect(await runJobFold({ work: async () => work(false), pass, sweep, rebuild })).toMatchObject({ status: "folded", rebuild: "failed" });
  expect(pass).toHaveBeenCalledExactlyOnceWith(false, work(false));
  vi.restoreAllMocks();
});

const jobFold = (over: Partial<JobFold> = {}): JobFold => ({ status: "folded", pass: folded, rebuild: "none", request: null, dataAsOf: "2026-11-22T14:20:12Z", swept: null, ...over });
const viewsOf = (failed: string[] = [], dataAsOf: string | null = "2026-11-22T14:20:12Z") => ({ failed, dataAsOf });

test("the views are written again after a rebuild, and only then is its request closed", async () => {
  const order: string[] = [];
  const views = vi.fn(async () => { order.push("views"); return viewsOf(); });
  const move = vi.fn(async () => { order.push("close"); return true; });
  const deps = { views: views as never, move };
  await runJob({ fold: true, rewriteViews: false }, { ...deps, fold: async () => jobFold({ rebuild: "done", request: "one" }) });
  expect(views).toHaveBeenLastCalledWith({ rebuild: true, failedBefore: [] });
  expect(order).toEqual(["views", "close"]);
  expect(move).toHaveBeenCalledExactlyOnceWith("one", "done");
  // An ordinary fold rewrites nothing extra; a failed rebuild makes the run report it.
  await runJob({ fold: true, rewriteViews: false }, { ...deps, fold: async () => jobFold() });
  expect(views).toHaveBeenLastCalledWith({ rebuild: false, failedBefore: [] });
  await runJob({ fold: true, rewriteViews: false }, { ...deps, fold: async () => jobFold({ rebuild: "failed" }) });
  expect(views).toHaveBeenLastCalledWith({ rebuild: false, failedBefore: ["rebuild"] });
  expect(move).toHaveBeenCalledOnce();
});

test("a view that could not be written keeps the rebuild open; the next run writes them all again and closes it", async () => {
  const move = vi.fn(async () => true);
  const fold = async () => jobFold({ rebuild: "done", request: "one" });
  const failing = vi.fn(async () => viewsOf(["items"]));
  expect(await runJob({ fold: true, rewriteViews: false }, { fold, move, views: failing as never })).toMatchObject({ failed: ["items"] });
  expect(move).not.toHaveBeenCalled();
  // Views written from another snapshot than the one served, or from one nobody could name, do not close it either.
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const [seen, of] of [["2026-11-22T14:10:12Z", "2026-11-22T14:20:12Z"], [null, null]]) {
    expect(await runJob({ fold: true, rewriteViews: false }, { fold: async () => jobFold({ rebuild: "done", request: "one", dataAsOf: of }), move,
      views: (async () => viewsOf([], seen)) as never })).toMatchObject({ failed: ["rebuild"] });
  }
  vi.restoreAllMocks();
  expect(move).not.toHaveBeenCalled();
  const views = vi.fn(async () => viewsOf());
  await runJob({ fold: true, rewriteViews: false }, { fold, move, views: views as never });
  expect(views).toHaveBeenLastCalledWith({ rebuild: true, failedBefore: [] });
  expect(move).toHaveBeenCalledExactlyOnceWith("one", "done");
});

test("rewriting the views asks for no fold from empty, and a request that cannot be closed fails the run", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const views = vi.fn(async () => viewsOf());
  const fold = vi.fn(async () => jobFold({ status: "idle" }));
  await runJob({ fold: false, rewriteViews: true }, { views: views as never, fold });
  expect(fold).not.toHaveBeenCalled();
  expect(views).toHaveBeenLastCalledWith({ rebuild: true, failedBefore: [] });
  expect(await runJob({ fold: true, rewriteViews: false }, { views: views as never, fold: async () => jobFold({ rebuild: "done", request: "one" }),
    move: async () => { throw new Error("rebuild request write failed (503)"); } })).toMatchObject({ failed: ["rebuild"] });
  vi.restoreAllMocks();
});
