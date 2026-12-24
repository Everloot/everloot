import { sharingStore, uploadStore, type Generation } from "@/lib/upload-store";
import { releaseKept, runStoredViewsJob } from "@/lib/stored-views-run";
import { moveRebuildRequest, readRebuildRequest } from "@/lib/rebuild-request";

export type SnapshotWork = Awaited<ReturnType<typeof uploadStore.snapshotWork>>;
export type SnapshotResult = { added: number; skipped?: boolean; dataAsOf: string | null; uploads?: number; from?: string | null };
export type MarketResult = { added: number; scans: number; remaining?: number; dropped?: number; released?: number; trimmedDays?: number };
export type CompletionResult = { added: number; remaining: number; trimmed: number; rebuilding: boolean };
export type CensusResult = { added: number; rows: number; remaining: number; skipped?: boolean };

/** `beat: false` is a rebuild that is served but whose heartbeat could not be written: the next run writes it. */
export type SnapshotPass =
  | { ok: true; result: SnapshotResult; market: MarketResult; completion: CompletionResult; census: CensusResult | null; folded: boolean; beat?: false }
  /** `again`: a rebuild was served, or may have been, but its files may still hold a deleted upload. It must run again. */
  | { ok: false; error: string; result: SnapshotResult | null; market: MarketResult | null; completion: CompletionResult | null; again?: true };

/** What a rebuild folds: everything, whatever the last heartbeat says. */
export const REBUILD_WORK: SnapshotWork = { idle: false, retryRollups: false, dataAsOf: null, settledWeek: null };

/** True when a run has nothing to fold: no new upload and every rollup caught up with the heartbeat. */
export const nothingToFold = (work: SnapshotWork, rebuild = false) => work.idle && !work.retryRollups && !rebuild;

/**
 * The snapshot cron's folding (#1354): extends the corpus snapshot with new uploads, then folds them into the market,
 * completion and census rollups, then writes the heartbeat. The rollups keep their own watermarks, so they run whether
 * or not the corpus step succeeded: a corpus that has grown past what one run can parse must not freeze prices. A
 * failed corpus, market or completion step leaves the heartbeat alone, and the next run retries the same uploads.
 * The cron Worker runs it (app/api/cron/snapshot/route.ts); with EVERLOOT_SNAPSHOT at "job" the stored-views job runs
 * it on a GitHub runner instead whenever there is something to fold (scripts/stored-views.ts): the Worker has to hold
 * the whole corpus to write it, and the corpus outgrew its 128 MB.
 * A pass folds into the files served when it started (their generation). A rebuild with `finish`, the job's, writes a
 * new generation instead, folds until nothing is left over, and serves it in one write once every step succeeded; the
 * first failed step ends it, with the old files still served. It lists the uploads once and folds that list into every
 * file, so an upload deleted meanwhile cannot leave some of them and stay in others. `request` is the rebuild asked for,
 * which the served pointer names once the upload list, read again after the switch, still has every upload. Without `finish` the Worker rebuilds the served files in
 * place, a batch of the completion rollup per run.
 */
export async function runSnapshotPass(rebuild: boolean, work: SnapshotWork, opts: { finish?: boolean; request?: string } = {}): Promise<SnapshotPass> {
  const idle = work.idle && !rebuild;
  const served = work.generation ?? await uploadStore.readGeneration();
  const into: Generation | null = rebuild && opts.finish ? uploadStore.newGeneration() : null;
  const gen = into ?? served;
  let result: SnapshotResult | null = null;
  let input: Awaited<ReturnType<typeof uploadStore.listUploads>> = [];
  try {
    if (into) input = await uploadStore.listUploads();
    result = idle ? { added: 0, skipped: true, dataAsOf: work.dataAsOf } : await uploadStore.writeSnapshot({ rebuild, gen: served, ...(into ? { into, input } : {}) });
  } catch (err) {
    console.error("snapshot failed", err);
    if (into) return { ok: false, error: "snapshot failed", result, market: null, completion: null };
  }
  const from = into ? { gen, input } : { gen };
  // The write keeps the corpus it wrote for pages. The rollups below never read it, and beside them it outgrew the
  // Worker on runs with new uploads (#1354).
  releaseKept();
  // `dropped` scans hit a fold cap, `released` open scans were let go to make room for newer ones, and `trimmedDays` of
  // closed history went to fit the size limit: each says the rollup is full, which is otherwise invisible.
  let market: MarketResult | null = null;
  try {
    market = await uploadStore.writeMarket(idle && !work.retryRollups ? { idle: true, gen } : { rebuild, ...from });
    if (into && market.remaining) throw new Error("the market rebuild has uploads left over");
  } catch (err) {
    console.error("market rollup failed", err);
    if (into) return { ok: false, error: "market rollup failed", result, market: null, completion: null };
  }
  // The completion rollup has its own watermark too, and runs after the market so it cannot starve it.
  let completion: CompletionResult | null = null;
  try {
    completion = idle && !work.retryRollups
      ? { added: 0, remaining: 0, trimmed: 0, rebuilding: false }
      : await uploadStore.writeCompletion({ rebuild, ...from, authority: () => sharingStore.loadState() });
    while (opts.finish && completion.rebuilding) {
      const next: CompletionResult = await uploadStore.writeCompletion({ ...from, authority: () => sharingStore.loadState() });
      if (next.rebuilding && next.added === 0) throw new Error("the completion rebuild is not moving");
      completion = { ...next, added: completion.added + next.added, trimmed: completion.trimmed + next.trimmed };
    }
  } catch (err) {
    console.error("completion rollup failed", err);
    if (into) return { ok: false, error: "completion rollup failed", result, market, completion: null };
    completion = null;
  }
  // The census snapshot keeps its own watermark too: pages read it instead of every upload (lib/upload-store.ts).
  // A failure is logged and the pages keep the last snapshot; the next run retries the same uploads.
  let census: CensusResult | null = null;
  try {
    census = await uploadStore.writeCensus(idle && !work.retryRollups ? { idle: true, gen } : { rebuild, ...from });
    if (into && census.remaining) throw new Error("the census rebuild has uploads left over");
  } catch (err) {
    console.error("census snapshot failed", err);
    // An ordinary fold lets a failed census wait for the next run. A rebuild must not: the old census still holds the
    // deleted uploads.
    if (into) return { ok: false, error: "census snapshot failed", result, market, completion };
  }
  releaseKept();
  if (!result) return { ok: false, error: "snapshot failed", result, market, completion };
  if (!market) return { ok: false, error: "market rollup failed", result, market, completion };
  if (!completion) return { ok: false, error: "completion rollup failed", result, market, completion };
  if (into) {
    try {
      const unsure = await uploadStore.publishGeneration(into, served, result.from ?? null, input, opts.request);
      if (unsure) {
        console.error(`rebuild served but not finished: ${unsure}`);
        return { ok: false, error: unsure, result, market, completion, again: true };
      }
    } catch (err) {
      console.error("rebuild not served", err);
      return { ok: false, error: "the finished rebuild could not be served", result, market, completion };
    }
  }
  // The heartbeat: the corpus and the rollups are current. Everything after it is a stored view or file rewritten
  // whenever its stamp is not the snapshot's; /api/health says whether this pipeline runs, not whether every view did.
  // A rollup with uploads left over is pending: the next run folds them even when no new upload arrived. The settled
  // week the heartbeat carried is kept as it was; the settled list's own stamp now carries its week.
  const pending = completion.remaining > 0 || completion.rebuilding || (market.remaining ?? 0) > 0 || (census?.remaining ?? 0) > 0;
  let beat = false;
  try {
    beat = await uploadStore.writeCronRun(pending, result.dataAsOf, work.settledWeek ?? null, gen);
  } catch (err) {
    // A rebuild is served by now, whatever happens to its heartbeat: it must not be reported as unfinished.
    if (!into) throw err;
    console.error("cron heartbeat write failed", err);
  }
  // A rebuild was served while this pass ran: what it folded went into the files that replaced. The next run folds the
  // same uploads again.
  if (!beat && !idle && !into) return { ok: false, error: "a rebuild replaced the files this run folded into", result, market, completion };
  const folded = result.added > 0 || market.added > 0 || completion.added > 0 || (census?.added ?? 0) > 0;
  return { ok: true, result, market, completion, census, folded, ...(into && !beat ? { beat } : {}) };
}

export interface JobFold {
  /** "folded": the job folded uploads or caught a rollup up; "idle": nothing to fold; "failed": a step failed (logged). */
  status: "folded" | "idle" | "failed";
  pass: SnapshotPass | null;
  /** "done": everything was folded from empty, by this run or by one whose views did not all follow; "failed": the last rebuild asked for did not finish; else "none". */
  rebuild: "none" | "done" | "failed";
  /** That rebuild, for the job to close once every view is rewritten. */
  request: string | null;
  /** The served snapshot's own time after this run, or null when it could not be told: what the views must carry before that request is closed. */
  dataAsOf: string | null;
  /** Orphaned corpus part folders and replaced generations deleted, or null when the sweep failed (logged). */
  swept: { folders: number; objects: number } | null;
}

/** Every sweep of files no list names any more (lib/upload-store.ts). */
async function sweepAll(): Promise<{ folders: number; objects: number }> {
  const parts = await uploadStore.sweepSnapshotParts();
  const old = await uploadStore.sweepGenerations();
  return { folders: parts.folders + old.folders, objects: parts.objects + old.objects };
}

interface RebuildDeps {
  read: typeof readRebuildRequest; move: typeof moveRebuildRequest;
  /** The request the served rebuild answered, or null. */
  served: () => Promise<string | null>;
}
const rebuildStore: RebuildDeps = { read: readRebuildRequest, move: moveRebuildRequest, served: async () => (await uploadStore.readGeneration()).rebuild ?? null };

/**
 * What this run does about the last rebuild asked for: take a waiting one ("take", with its id), rewrite the views of
 * one that was served without them all ("views", with its id), or say it did not finish. A request still "running" is one
 * whose run stopped part way, since job runs never overlap. When the served files name that request, or one saved as
 * failed, it stopped after they were served and checked: only the views are left. Otherwise it is not tried again by itself: what
 * stopped it once may stop it every time, and ordinary folds must go on. The job stays red until `?rebuild=1` is sent
 * again. A request that cannot be read or taken is reported, and the ordinary fold still runs.
 */
async function takeRebuild(store: RebuildDeps): Promise<{ take: string | null; views: string | null; failed: boolean }> {
  try {
    const last = await store.read();
    if (last?.state === "waiting" && await store.move(last.id, "running")) return { take: last.id, views: null, failed: false };
    if (last?.state === "folded") return { take: null, views: last.id, failed: false };
    if ((last?.state === "running" || last?.state === "failed") && await store.served() === last.id) {
      return await store.move(last.id, "folded") ? { take: null, views: last.id, failed: false } : { take: null, views: null, failed: false };
    }
    if (last?.state === "running") {
      console.error("the last rebuild stopped part way; send ?rebuild=1 to run it again");
      const marked = await store.move(last.id, "failed", "the job stopped before the rebuild was finished");
      return { take: null, views: null, failed: marked };
    }
    return { take: null, views: null, failed: last?.state === "failed" };
  } catch (err) {
    console.error("rebuild request failed", err);
    return { take: null, views: null, failed: true };
  }
}

/**
 * The stored-views job's half of the snapshot cron, with EVERLOOT_SNAPSHOT at "job": the fold, when the cron's probe
 * finds something to fold, or everything from empty when a rebuild was asked for (lib/rebuild-request.ts); then the
 * sweep of files no list names. A run with nothing to fold writes nothing
 * here: the cron Worker writes the heartbeat on those runs itself. A probe or a fold that throws (an unreachable upload
 * index, a heartbeat that cannot be written) is logged and reported as failed, so the views are still built for the
 * last snapshot and the job's heartbeat names it. A failed sweep is logged and never fails the fold.
 */
export async function runJobFold(deps: {
  work?: () => Promise<SnapshotWork>; pass?: typeof runSnapshotPass; sweep?: () => Promise<{ folders: number; objects: number }>;
  rebuild?: RebuildDeps;
} = {}): Promise<JobFold> {
  const store = deps.rebuild ?? rebuildStore;
  const { take, views, failed } = await takeRebuild(store);
  let rebuild: JobFold["rebuild"] = failed ? "failed" : views ? "done" : "none";
  let pass: SnapshotPass | null = null;
  let dataAsOf: string | null = null;
  try {
    if (take) {
      pass = await (deps.pass ?? runSnapshotPass)(true, REBUILD_WORK, { finish: true, request: take });
    } else {
      const work = await (deps.work ?? uploadStore.snapshotWork)();
      dataAsOf = work.dataAsOf;
      if (!nothingToFold(work)) pass = await (deps.pass ?? runSnapshotPass)(false, work);
    }
  } catch (err) {
    console.error("snapshot fold failed", err);
    pass = { ok: false, error: err instanceof Error ? err.message : String(err), result: null, market: null, completion: null };
  }
  if (pass) dataAsOf = pass.result?.dataAsOf ?? null;
  if (take) {
    const error = pass?.ok ? null : pass?.error ?? "nothing was folded";
    rebuild = error ? "failed" : "done";
    try {
      // Served, but perhaps with a deleted upload in it: the request waits again, and the next run rebuilds.
      const again = pass?.ok === false && pass.again === true;
      await (error ? store.move(take, again ? "waiting" : "failed", error) : store.move(take, "folded"));
    } catch (err) {
      console.error("rebuild request failed", err);
      rebuild = "failed";
    }
  }
  let swept: JobFold["swept"] = null;
  try {
    swept = await (deps.sweep ?? sweepAll)();
  } catch (err) {
    console.error("file sweep failed", err);
  }
  // A served rebuild without its heartbeat did not fail, and this run is still red: the next one writes the heartbeat.
  return { status: !pass ? "idle" : pass.ok && pass.beat !== false ? "folded" : "failed", pass, rebuild, request: rebuild === "done" ? take ?? views : null, dataAsOf, swept };
}

/**
 * One run of the stored-views job (scripts/stored-views.ts): the fold when `fold` is on, then the views. Two different
 * "rebuilds" meet here. `rewriteViews` (the script's --rebuild) writes every view again from the snapshot as it is. A
 * rebuild asked for with `?rebuild=1` folds the snapshot and the rollups from empty, and then rewrites every view too,
 * because each was built from the old snapshot. That request is closed only once every view was written with the served
 * snapshot's date: until then each run writes them all again, and is red. The views take their date from the heartbeat,
 * so after a rebuild whose heartbeat could not be written they still carry the date before it.
 */
export async function runJob(opts: { fold: boolean; rewriteViews: boolean }, deps: {
  fold?: () => Promise<JobFold>; views?: typeof runStoredViewsJob; move?: typeof moveRebuildRequest;
} = {}) {
  const fold = opts.fold ? await (deps.fold ?? runJobFold)() : null;
  const failedBefore = [...(fold?.status === "failed" ? ["snapshot"] : []), ...(fold?.rebuild === "failed" ? ["rebuild"] : [])];
  const views = await (deps.views ?? runStoredViewsJob)({ rebuild: opts.rewriteViews || fold?.rebuild === "done", failedBefore });
  if (!fold?.request || views.failed.some((name) => !failedBefore.includes(name))) return { fold, ...views };
  if (!fold.dataAsOf || views.dataAsOf !== fold.dataAsOf) {
    console.error("the views do not carry the rebuilt snapshot's date yet; the next run writes them again");
    return { fold, ...views, failed: [...views.failed, "rebuild"] };
  }
  try {
    await (deps.move ?? moveRebuildRequest)(fold.request, "done");
    return { fold, ...views };
  } catch (err) {
    console.error("rebuild request failed", err);
    return { fold, ...views, failed: [...views.failed, "rebuild"] };
  }
}
