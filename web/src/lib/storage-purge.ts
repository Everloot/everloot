/**
 * The scheduled storage purges, run by GET /api/cron/purge (src/app/api/cron/purge/route.ts) on the Worker's own
 * schedule instead of only at the end of a successful refresh or crawl:
 *
 * - `blizzard_auctions_purge()` deletes Blizzard auction price rows and house document times past 30 days
 *   (20261113120000_blizzard_auctions.sql). Blizzard Developer API Terms cap that data at 30 days; the GitHub
 *   Actions `purge` job stays as a backup.
 * - `armory_purge()` deletes armory rows past their windows, including `armory_rank_snapshots` past 7 days
 *   (20261204120000_armory_rank_snapshot_retention.sql).
 * - `armory_purge_hidden()` deletes the rows a hide had to leave because they were in use, as during the daily rank
 *   copy (20261229130000_armory_hide_during_rank_copy.sql). It skips rows still in use; the next hour takes them.
 *
 * All of them are SECURITY DEFINER and granted only to service_role. This file names the Blizzard purge but reads
 * no price row: blizzard-auctions.test.ts lists it as an allowed user for that reason.
 *
 * PostgREST's "no such function" (PGRST202) and "no such table" (42P01) answers mean the migration is not applied
 * yet, so there is nothing to purge; every other failure is a failure. A failure of one purge does not stop the
 * others, and the route answers 500 so the trigger is recorded as failed and retries next hour.
 */

export type PurgeName = "blizzardAuctions" | "armory" | "armoryHidden";

/** Rows each purge deleted; null when its function (or a table it reads) is not there yet. */
export type PurgeCounts = Record<PurgeName, number | null>;

export type StoragePurgeResult =
  | { ok: true; purged: PurgeCounts }
  | { ok: false; reason: "unconfigured" | "failed"; error: string; purged: PurgeCounts };

const PURGES: readonly { name: PurgeName; fn: string }[] = [
  { name: "blizzardAuctions", fn: "blizzard_auctions_purge" },
  { name: "armory", fn: "armory_purge" },
  { name: "armoryHidden", fn: "armory_purge_hidden" },
];

/** Above PostgREST's 8 s statement timeout, so its error is the one reported rather than this client's. */
const PURGE_TIMEOUT_MS = 20_000;

type Absent = { absent: true };
type Purged = { absent: false; rows: number };

async function purge(
  fn: string,
  url: string,
  key: string,
  doFetch: typeof fetch,
): Promise<Absent | Purged> {
  const response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(PURGE_TIMEOUT_MS),
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: "{}",
  });
  if (response.ok) {
    const count = await response.json().catch(() => null);
    if (typeof count === "number" && Number.isInteger(count) && count >= 0) return { absent: false, rows: count };
    throw new Error(`${fn} answered with an unexpected count`);
  }
  if (response.status === 404) {
    const said = (await response.json().catch(() => null)) as { code?: unknown } | null;
    if (said?.code === "PGRST202" || said?.code === "42P01") return { absent: true };
  }
  throw new Error(`${fn} answered ${response.status}`);
}

export async function runStoragePurges(
  env: Record<string, string | undefined> = process.env,
  doFetch: typeof fetch = fetch,
): Promise<StoragePurgeResult> {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const purged: PurgeCounts = { blizzardAuctions: null, armory: null, armoryHidden: null };
  if (!url || !key) return { ok: false, reason: "unconfigured", error: "storage purge is not configured", purged };

  const failures: string[] = [];
  // One after the other: all delete from the live database, and two heavy statements at once serve nothing.
  for (const { name, fn } of PURGES) {
    try {
      const result = await purge(fn, url, key, doFetch);
      purged[name] = result.absent ? null : result.rows;
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (failures.length) return { ok: false, reason: "failed", error: failures.join("; "), purged };
  return { ok: true, purged };
}
