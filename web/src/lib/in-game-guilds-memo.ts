/**
 * What the in-game guild feed (in-game-guilds.ts) keeps per isolate: the armory scan per region and ruleset and the
 * built directory per realm. Its own module so the hide routes can forget it without loading the guild stores.
 */
import { forgetWithKept } from "./kept";

/** Keys kept per map at once; past it, settled entries are dropped (the realm parameter is free text). */
const KEYS_KEPT = 64;
/** How long one read of the shared revision is trusted in this isolate. */
export const REVISION_KEPT_MS = 5_000;

/** A value kept until `until`, or the read in flight that every caller of the key waits on. */
export type Memo<T> = { until: number; value?: T; pending?: Promise<T> };

const maps = new Set<Map<string, unknown>>();

/**
 * Forget every kept armory scan and realm directory in this isolate. The guild and armory hide routes call it, next to
 * their revalidateTag, so a hide is out of this isolate's next answer; other isolates drop theirs when they next read
 * a higher revision (directoryRevision).
 */
export function forgetInGameGuilds(): void {
  for (const map of maps) map.clear();
}
forgetWithKept(forgetInGameGuilds);

type RevisionRead = () => Promise<number | null>;
let revisionKept: { until: number; pending: Promise<number | null> } | null = null;
let builtUnder: number | null = null;

/**
 * The 'guild-directory' row of public.data_revisions (20261203160000_guild_directory_revision.sql), which every guild
 * or Armory hide and unhide raises. Null without storage, before that migration, or when the read fails.
 */
async function readRevision(env: Record<string, string | undefined> = process.env, doFetch: typeof fetch = fetch): Promise<number | null> {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  try {
    const response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/data_revisions?select=revision&scope=eq.guild-directory`, {
      cache: "no-store", signal: AbortSignal.timeout(3_000), headers: { apikey: key, authorization: `Bearer ${key}` },
    });
    if (!response.ok) return null;
    const rows = await response.json() as { revision?: unknown }[];
    const revision = Array.isArray(rows) ? Number(rows[0]?.revision) : NaN;
    return Number.isSafeInteger(revision) ? revision : null;
  } catch { return null; }
}

/**
 * Drop this isolate's kept scans and directories when the shared revision has moved since they were built. The
 * revision is read at most once per REVISION_KEPT_MS, shared by the requests that arrive meanwhile. An unknown
 * revision keeps what is kept: each entry still runs out on its own clock, as before the revision existed.
 */
export async function checkRevision(read: RevisionRead = readRevision, now = Date.now()): Promise<void> {
  if (!revisionKept || now >= revisionKept.until) revisionKept = { until: now + REVISION_KEPT_MS, pending: read() };
  const revision = await revisionKept.pending;
  if (revision === null || revision === builtUnder) return;
  forgetInGameGuilds();
  builtUnder = revision;
}

/** Drop settled entries past their time, and at capacity every settled one; a read in flight is never dropped. */
function prune<T>(kept: Map<string, Memo<T>>, now: number): void {
  for (const [key, memo] of kept) if (!memo.pending && now >= memo.until) kept.delete(key);
  if (kept.size < KEYS_KEPT) return;
  for (const [key, memo] of kept) if (!memo.pending) kept.delete(key);
}

/**
 * The kept value of `key` while fresh, else one read shared by every caller that arrives before it ends (the in-flight
 * pattern of #1577). `load` says how long its answer is kept; 0 keeps nothing. A throw keeps nothing and rethrows.
 */
export function remembered<T>(kept: Map<string, Memo<T>>, key: string, load: () => Promise<{ value: T; keepMs: number }>): Promise<T> {
  maps.add(kept);
  const now = Date.now();
  prune(kept, now);
  const memo = kept.get(key);
  if (memo?.pending) return memo.pending;
  if (memo && "value" in memo) return Promise.resolve(memo.value as T);
  const entry: Memo<T> = { until: 0 };
  const pending = load().then(({ value, keepMs }) => {
    if (kept.get(key) === entry) {
      if (keepMs > 0) kept.set(key, { until: now + keepMs, value });
      else kept.delete(key);
    }
    return value;
  }, (err: unknown) => {
    if (kept.get(key) === entry) kept.delete(key);
    throw err;
  });
  entry.pending = pending;
  kept.set(key, entry);
  return pending;
}
