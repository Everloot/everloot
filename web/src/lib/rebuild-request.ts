import { r2Client, r2Config, type R2Config } from "./upload-store";

/**
 * A full rebuild asked for with `?rebuild=1` while the fold is on the stored-views job (EVERLOOT_SNAPSHOT at "job"):
 * the snapshot route saves the request here and starts the job, and the job run that takes it folds the snapshot and
 * the rollups from empty (lib/snapshot-pass.ts). It is stored, not passed to the workflow, because GitHub keeps only
 * one waiting run of the job: an ordinary start could replace the run that carried the flag.
 *
 * "waiting" until a job run takes it, "running" until everything is folded and served, "folded" until a run has
 * rewritten every view from it with the new snapshot's date, then "done"; or "failed" with the reason. A failed one is
 * not tried again by itself, except when an upload was deleted just as the rebuilt files were switched on, or that could
 * not be checked: then it goes back to "waiting", with the reason, and the next run rebuilds again. Job runs never
 * overlap, so a run that finds "running" knows the one before it stopped part way and marks it failed. A new
 * `?rebuild=1` replaces the request whatever its state.
 */
export const REBUILD_REQUEST_KEY = "cron/rebuild-request.json";

export type RebuildState = "waiting" | "running" | "folded" | "failed" | "done";
export interface RebuildRequest { id: string; state: RebuildState; requestedAt: string; changedAt: string; error?: string }

type Deps = { cloud?: R2Config | null; fetch?: typeof fetch; now?: () => number };
const STATES: readonly string[] = ["waiting", "running", "folded", "failed", "done"] satisfies RebuildState[];

async function call(cloud: R2Config, init: { method: string; headers: Record<string, string>; body?: string }, deps: Deps): Promise<Response> {
  const url = `https://${cloud.r2AccountId}.r2.cloudflarestorage.com/${cloud.r2Bucket}/${REBUILD_REQUEST_KEY}`;
  const req = await r2Client(cloud).sign(url, init);
  return (deps.fetch ?? fetch)(req, { signal: AbortSignal.timeout(10_000) });
}

const cloudOf = (deps: Deps) => (deps.cloud === undefined ? r2Config() : deps.cloud);
const time = (deps: Deps) => new Date((deps.now ?? Date.now)()).toISOString();

async function read(cloud: R2Config, deps: Deps): Promise<{ request: RebuildRequest; etag: string } | null> {
  const res = await call(cloud, { method: "GET", headers: { "accept-encoding": "identity" } }, deps);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`rebuild request read failed (${res.status})`);
  const etag = res.headers.get("etag");
  const request = await res.json().catch(() => null) as RebuildRequest | null;
  if (!etag || etag.startsWith("W/") || typeof request?.id !== "string" || !STATES.includes(request.state)) {
    throw new Error("rebuild request is invalid: send ?rebuild=1 again");
  }
  return { request, etag };
}

/** Save a new request over whatever is there. Throws when it cannot be saved: nothing has been asked for then. */
export async function requestRebuild(deps: Deps = {}): Promise<RebuildRequest> {
  const cloud = cloudOf(deps);
  if (!cloud) throw new Error("a rebuild request needs the cloud store");
  const at = time(deps);
  const request: RebuildRequest = { id: crypto.randomUUID(), state: "waiting", requestedAt: at, changedAt: at };
  const res = await call(cloud, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(request) }, deps);
  if (!res.ok) throw new Error(`rebuild request write failed (${res.status})`);
  return request;
}

/** The last request, or null when none was ever made (or there is no cloud store). */
export async function readRebuildRequest(deps: Deps = {}): Promise<RebuildRequest | null> {
  const cloud = cloudOf(deps);
  return cloud ? (await read(cloud, deps))?.request ?? null : null;
}

/** Move request `id` to `state`. False, changing nothing, when a newer request has replaced it. */
export async function moveRebuildRequest(id: string, state: RebuildState, error?: string, deps: Deps = {}): Promise<boolean> {
  const cloud = cloudOf(deps);
  if (!cloud) throw new Error("a rebuild request needs the cloud store");
  const current = await read(cloud, deps);
  if (current?.request.id !== id) return false;
  const { requestedAt } = current.request;
  const next: RebuildRequest = { id, state, requestedAt, changedAt: time(deps), ...(error ? { error } : {}) };
  const res = await call(cloud, { method: "PUT", headers: { "content-type": "application/json", "if-match": current.etag }, body: JSON.stringify(next) }, deps);
  if (res.status === 412) return false;
  if (!res.ok) throw new Error(`rebuild request write failed (${res.status})`);
  return true;
}
