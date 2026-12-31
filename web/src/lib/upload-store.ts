import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AwsClient } from "aws4fetch";
import { CENSUS_KINDS, parseRecords, type IntakeRecord, type StoredCensusRecord, type StoredUpload } from "@everloot/protocol";
import { mergeCorpus, mergeCorpusBatches, publicRecords, type CorpusState } from "@kb/corpus";
import { HISTORY_DAYS, MARKET_MAX_BYTES, emptyMarket, foldMarket, marketBytes, marketRealms, trimMarket, uploadScans, type FoldStats, type MarketState } from "@kb/market";
import {
  emptyTally, hideRealms, parseTally, pendingScans, tallyRows, tallyScans, type ScanCountRow, type ScanTally, type TallyCursor,
  type TallyStats,
} from "@kb/market-scan-counts";
import { mergeCensusRows } from "@kb/census-rows";
import { TRUSTED_REPORTER, trustedInstalls } from "@kb/trusted-source";
import { createSharingStore } from "./sharing-store";
import { keep } from "./kept";
import {
  COMPLETION_MAX_BYTES, authorizedOwners, emptyCompletion, foldCompletion, isCompletionState, normalizeCompletion, trimCompletion, type CompletionState, type CompletionUpload,
} from "@kb/completion-rollup";
import type { PublicationState } from "@kb/publication";

/**
 * Where uploads and waitlist signups live.
 * Cloud: the raw upload is an R2 object (cheap, the record of truth) and Supabase holds one index
 * row per upload plus the waitlist. Every rollup can be rebuilt from the R2 objects.
 * Pages read one snapshot (`snapshots/corpus.json`, which lists its parts under `snapshots/corpus/`) that a cron
 * job extends with only the uploads it has not seen yet. With no snapshot they fall back to reading every indexed object.
 * Full auction scans skip the corpus: the same cron folds them into `snapshots/market.json`
 * (kb/src/market.ts), which the market page, API and MCP tool read.
 * Local (no cloud variables, i.e. dev): the same files under web/data, as before.
 */

export interface CloudConfig {
  r2AccountId: string;
  r2AccessKeyId: string;
  r2SecretAccessKey: string;
  r2Bucket: string;
  supabaseUrl: string;
  supabaseServiceKey: string;
}

export interface Corpus {
  uploads: number;
  /** Every record already passed its kind schema, so a rollup never reads a row no schema accepted. */
  records: IntakeRecord[];
  /** Set when the read failed. An empty `records` array is then not a count of uploads. */
  unreachable?: boolean;
  legacyRecords?: number;
  /**
   * When these records were current: the snapshot's build time, or the read time for a live read.
   * Null when a snapshot carries no valid time — its age is then unrecorded, never "now".
   */
  dataAsOf?: string | null;
}

/** `etag` is the snapshot object's, so a later read asks R2 whether it changed instead of downloading it again. */
interface RawCorpus { uploads: number; state: CorpusState; unreachable?: boolean; dataAsOf: string | null; etag?: string }

const strongTag = (etag: string | undefined): string | null => (etag && !etag.startsWith("W/") ? etag : null);

function validTime(value: string): string | null {
  return value && Number.isFinite(Date.parse(value)) ? value : null;
}

export interface SnapshotHealth {
  status: "fresh" | "stale" | "missing" | "unavailable" | "local";
  updatedAt: string | null;
  ageSeconds: number | null;
}

export const STORAGE_UNREACHABLE = "Storage unreachable. These figures are unrecorded, not zero.";
export const STORAGE_UNREACHABLE_SHORT = "Storage unreachable";

interface Snapshot extends Corpus {
  conflictTombstones?: string[];
  corpusState?: CorpusState;
  seenUploadIds?: string[];
  etag?: string;
  /** Format 2: the part objects that hold the events, and the previous write's, deleted by the write after next. */
  parts?: string[];
  retired?: string[];
  /**
   * The rebuild marker (#2237): a new one with every full rebuild, carried on by the folds after it. A file built from a
   * snapshot with another marker may still hold a deleted upload. Absent on a snapshot from before the marker.
   */
  epoch?: string;
  generatedAt: string;
  /** received_at of the newest upload included, and the ids sharing it, so ties are not re-read. */
  lastReceivedAt: string | null;
  lastIds: string[];
}

/** Null state means the read failed: market values are then unrecorded, never zero. */
export interface Market {
  state: MarketState | null;
  dataAsOf: string | null;
  unreachable?: boolean;
}

/** Null state means the read failed: completion is then unrecorded, never zero. */
export interface CompletionRead {
  state: CompletionState | null;
  dataAsOf: string | null;
  unreachable?: boolean;
}

/** Stored census rows, folded: one per install and event, the daily caps applied. Null rows mean the read failed. */
export interface CensusRead {
  rows: StoredCensusRecord[];
  dataAsOf: string | null;
  unreachable?: boolean;
}

/** An install's uploads read back for its census cap; past this many the cap cannot be checked, so census rows wait. */
const CENSUS_INSTALL_UPLOADS_MAX = 500;
/** Rows are dated at most 30 days back, so older uploads cannot hold a day that still accepts rows. */
const CENSUS_READ_DAYS = 32;

/**
 * The census rows the cron has folded, so a census, rankings or population read is one object instead of every
 * upload. `mergeCensusRows` gives the same rows whether it folds once or in steps, so the snapshot equals a full fold.
 */
interface CensusSnapshot {
  version: 1;
  generatedAt: string;
  rows: StoredCensusRecord[];
  /** received_at of the newest upload folded in, and the ids sharing it, so ties are not read twice. */
  lastReceivedAt: string | null;
  lastIds: string[];
}
/** Uploads one census run folds at most; the next run continues from where it stopped. */
const CENSUS_UPLOADS_PER_RUN = 2000;

/**
 * The census by UTC day (#1354): `snapshots/census/<day>.json` holds the rows whose `eventId` falls on that day, and
 * `snapshots/census/index.json` the fold watermark and each day's row count. Rows merge by install and event, and the
 * daily caps count per install, kind and day, so each day folds on its own and the days together equal one fold. A run
 * reads and rewrites only the days its new uploads hold, about 1.5 MB, where the single file it replaces (version 1,
 * `snapshots/census.json`, 17.9 MB on 2026-11-20) ran the cron Worker out of memory.
 */
interface CensusIndex {
  version: 2;
  generatedAt: string;
  /** Rows stored per day; a day has a file once it has rows. */
  days: Record<string, number>;
  /** received_at of the newest upload folded in, and the ids sharing it, so ties are not read twice. */
  lastReceivedAt: string | null;
  lastIds: string[];
}
const CENSUS_DAYS = "snapshots/census/";
const CENSUS_INDEX_KEY = `${CENSUS_DAYS}index.json`;
const CENSUS_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC day of a census row, from its event id (`<kind>:<day>:<key>`, records.ts); null for a row that is not one. */
function censusDayOf(row: unknown): string | null {
  const id = (row as { eventId?: unknown } | null)?.eventId;
  const day = typeof id === "string" ? id.split(":")[1] : undefined;
  return day !== undefined && CENSUS_DAY.test(day) ? day : null;
}

/** Rows grouped by their census day, days in order; a row without one is dropped (the stored schemas refuse it too). */
function byCensusDay<T>(rows: readonly T[]): [string, T[]][] {
  const days = new Map<string, T[]>();
  for (const row of rows) {
    const day = censusDayOf(row);
    if (day === null) continue;
    const list = days.get(day);
    if (list) list.push(row); else days.set(day, [row]);
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const censusRowCount = (index: CensusIndex) => Object.values(index.days).reduce((sum, n) => sum + n, 0);

interface CompletionSnapshot {
  version: 2;
  generatedAt: string;
  state: CompletionState;
  /** received_at of the newest upload folded in, and the ids sharing it, so ties are not read twice. */
  lastReceivedAt: string | null;
  lastIds: string[];
}

interface MarketSnapshot {
  version: 3;
  generatedAt: string;
  state: MarketState;
  /** received_at of the newest upload folded in, and the ids sharing it, so ties are not read twice. */
  lastReceivedAt: string | null;
  lastIds: string[];
  /**
   * Before the watermark, every upload id in the read window was kept here, which grew with every upload of any
   * kind. Only read, never written: the run after such a rollup lists the window once more and skips these.
   */
  seenUploadIds?: string[];
}

/** An upload received before this can only hold days the 60-day history has pruned (one day of clock drift allowed). */
const MARKET_READ_DAYS = HISTORY_DAYS + 2;
/** Upload objects read and folded at a time, so a rebuild never holds every payload at once. */
const MARKET_FOLD_BATCH = 64;
/** Uploads one market cron run folds at most; a backlog is folded over several runs, each saving its place. */
const MARKET_UPLOADS_PER_RUN = 1500;
/** Uploads one completion cron run folds; a first run or a rebuild takes several runs and saves after each. */
const COMPLETION_UPLOADS_PER_RUN = 1500;

interface IndexRow {
  id: string;
  object_key: string;
  received_at: string;
}

export interface WaitlistEntry {
  toolSlug: string;
  email: string;
  ts: string;
}

/** Cloud mode requires every variable. Production rejects incomplete configuration. */
export function cloudConfig(env: Record<string, string | undefined> = process.env): CloudConfig | null {
  const v = (k: string) => env[k]?.trim() || undefined;
  const c = {
    r2AccountId: v("R2_ACCOUNT_ID"),
    r2AccessKeyId: v("R2_ACCESS_KEY_ID"),
    r2SecretAccessKey: v("R2_SECRET_ACCESS_KEY"),
    r2Bucket: v("R2_BUCKET"),
    supabaseUrl: v("SUPABASE_URL"),
    supabaseServiceKey: v("SUPABASE_SERVICE_ROLE_KEY"),
  };
  return Object.values(c).every(Boolean) ? (c as CloudConfig) : null;
}

export type R2Config = Pick<CloudConfig, "r2AccountId" | "r2AccessKeyId" | "r2SecretAccessKey" | "r2Bucket">;

/** R2 readers do not need the upload index's Supabase configuration. */
export function r2Config(): R2Config | null {
  const c = {
    r2AccountId: process.env.R2_ACCOUNT_ID?.trim(),
    r2AccessKeyId: process.env.R2_ACCESS_KEY_ID?.trim(),
    r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim(),
    r2Bucket: process.env.R2_BUCKET?.trim(),
  };
  return Object.values(c).every(Boolean) ? c as R2Config : null;
}

export function r2Client(cloud: R2Config): AwsClient {
  return new AwsClient({ accessKeyId: cloud.r2AccessKeyId, secretAccessKey: cloud.r2SecretAccessKey, service: "s3", region: "auto" });
}

const PAGE = 1000; // PostgREST's default row cap on Supabase
const PARALLEL_READS = 16;
// R2 calls are bounded (r2Fetch). The pages' read of the market rollup gives up sooner, since a visitor or crawler waits on it.
const R2_READ_TIMEOUT_MS = 25_000;
const R2_WRITE_TIMEOUT_MS = 45_000;
const MARKET_PAGE_READ_MS = 12_000;
const MARKET_STALE_MS = 60 * 60_000;
const MARKET_RETRY_MS = 30_000;
const SNAPSHOT_KEY = "snapshots/corpus.json";
/**
 * The snapshot's events are stored in parts under this prefix, one folder per write, and SNAPSHOT_KEY lists them
 * (format 2). Read whole, the 31 MB file (2026-11-19) was a 59 MB string beside its 48 MB of parsed events, past the
 * Worker's 128 MB before any work began (#1354). A part holds at most SNAPSHOT_PART_CHARS of JSON.
 */
const SNAPSHOT_PARTS_PREFIX = "snapshots/corpus/";
const SNAPSHOT_PART_CHARS = 2_000_000;
/**
 * Each corpus read's limit: while one request of an instance reads, the others answer from the copy it already holds,
 * or wait for that read, instead of parsing a second one beside it (#1354, #2123). Past this long the read is aborted
 * (a cancelled request's read never settles) and its slot is free for the next.
 */
const CORPUS_REFRESH_HOLD_MS = 60_000;
/** Corpus reads one instance runs at once (#2123): each parsed copy is tens of MB. */
const CORPUS_READ_SLOTS = 1;
const MARKET_KEY = "snapshots/market.json";
/** The scan-count tally (kb/src/market-scan-counts.ts): its own object, so it never takes room from the market rollup. */
const SCAN_TALLY_KEY = "snapshots/market-scan-tally.json";
/** A stored tally larger than this is not read: the next run starts the count again. MAX_TALLY_SCANS keeps it far below. */
const SCAN_TALLY_MAX_BYTES = 8 * 1024 * 1024;
/**
 * The tally's own time budget per storage call (read, body included, or write). Far below the shared storage
 * timeouts: a slow tally gives up early and the market run goes on; the next run reads again from the tally's cursor.
 */
const SCAN_TALLY_TIMEOUT_MS = 10_000;
/**
 * Uploads a run reads again to bring a tally that fell behind the market back level (after a failed tally read or
 * write, or a missing tally). Bounds the extra reads per run; the counts stay off until it is level again.
 */
const SCAN_TALLY_CATCH_UP_UPLOADS = 500;
/**
 * The catch-up's whole time budget per run, from its start: the index listing and every upload read share it, each
 * call bounded by what is left, and no read starts past it. Whatever is left over waits for the next run, which the
 * heartbeat marks pending (`unfinished`). Well inside the cron route's 300 s beside the market fold and the completion
 * rollup's own 150 s.
 */
const SCAN_TALLY_CATCH_UP_MS = 45_000;
/**
 * How far back a tally without a cursor reads: the 14-day count window plus a day for scans dated ahead and a day
 * of margin. An upload received before that holds only scans captured before it, already outside the window.
 */
const SCAN_TALLY_READ_DAYS = 16;

/**
 * A receive time as the database holds it, to the microsecond: a key that sorts and compares like the timestamp.
 * `Date.parse` keeps only milliseconds, so two uploads a few microseconds apart would read as one instant. The key
 * is the UTC second plus all six fraction digits (`2026-10-04T01:00:00.123100`); a value it cannot read is returned
 * as it is, which still matches itself.
 */
export function receivedKey(at: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6})\d*)?(Z|[+-]\d{2}(?::?\d{2})?)?$/i.exec(at.trim());
  if (!m) return at;
  const zone = !m[4] || m[4].toUpperCase() === "Z" ? "Z" : /^[+-]\d{2}$/.test(m[4]) ? `${m[4]}:00` : m[4].replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2");
  const second = Date.parse(`${m[1]}T${m[2]}${zone}`);
  if (!Number.isFinite(second)) return at;
  return `${new Date(second).toISOString().slice(0, 19)}.${(m[3] ?? "").padEnd(6, "0")}`;
}

/** Whether two upload cursors name the same place: the same last receive time and the same ids at it. */
function sameCursor(a: TallyCursor | undefined, b: TallyCursor): boolean {
  const x = a ?? { lastReceivedAt: null, lastIds: [] };
  if (x.lastReceivedAt !== b.lastReceivedAt || x.lastIds.length !== b.lastIds.length) return false;
  const ids = new Set(x.lastIds);
  return b.lastIds.every((id) => ids.has(id));
}

/** A response body as text, or null once it passes `maxBytes` (the read stops there and the rest is not fetched). */
async function readCapped(res: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * The scan-count tally after a market run, for the cron log and alerts: `scans` entries kept (at most
 * MAX_TALLY_SCANS), `pending` scans still missing parts, this run's `completed`, `bad` (mismatched parts) and
 * `dropped` (cap reached, oldest first), the stored size in `bytes`, and `error` when the tally was not read or saved.
 * `catchUp` is set on a run that found the tally behind the market (a failed tally read or write earlier, or no tally
 * yet): `read` uploads read again this run, `remaining` still to read. Counts are reported only while `remaining` is
 * 0 and there is no `error`: a tally that is behind would publish a partial window. `unfinished` says the next run
 * has tally work even with no new upload (a catch-up left over, or a read, write or catch-up that failed and can pass
 * on a retry): the heartbeat marks the run pending for it, so an idle run does not skip it for the rest of the day. A
 * tally over its size limit or without a strong ETag is not retried that way: a retry would fail the same.
 */
export type ScanTallyResult = {
  scans: number; pending: number; completed: number; bad: number; dropped: number; bytes: number;
  catchUp?: { read: number; remaining: number }; error?: string; unfinished?: boolean;
};
const COMPLETION_KEY = "snapshots/completion.json";
const CENSUS_KEY = "snapshots/census.json";
/** A rebuild is folded here over several runs and swapped into COMPLETION_KEY when done, so pages never read a partial one. */
const COMPLETION_REBUILD_KEY = "snapshots/completion-rebuild.json";

/**
 * The snapshot's events as part bodies, each a JSON array of at most `maxChars` (a single larger event gets a part of
 * its own). Strings are built one part at a time, so the whole corpus is never one string.
 */
export function* snapshotParts(events: readonly unknown[], maxChars = SNAPSHOT_PART_CHARS): Generator<string> {
  let chunk: string[] = [];
  let size = 2;
  for (const event of events) {
    const text = JSON.stringify(event);
    if (chunk.length && size + text.length + 1 > maxChars) {
      yield `[${chunk.join(",")}]`;
      chunk = [];
      size = 2;
    }
    chunk.push(text);
    size += text.length + 1;
  }
  if (chunk.length) yield `[${chunk.join(",")}]`;
}

/** The folder one snapshot write puts its parts in: its time and a random suffix, so two racing writes never share one. */
export function snapshotPartsFolder(generatedAt: string): string {
  return `${SNAPSHOT_PARTS_PREFIX}${generatedAt.replace(/[^0-9TZ]/g, "")}-${crypto.randomUUID().slice(0, 8)}/`;
}

function rawRecordsOf(payload: unknown): unknown[] {
  const records = (payload as { records?: unknown })?.records;
  return Array.isArray(records) ? records : [];
}

/**
 * Every read boundary normalizes through the same kind schemas: stored files, R2 objects and
 * snapshot rows may predate a schema change. Unknown kinds and invalid rows are dropped, extra
 * fields stripped. No aggregate cap — 2,000 is a per-request limit, not a corpus size.
 */
export function createUploadStore(opts: {
  cloud: CloudConfig | null;
  localDir: string;
  fetch?: typeof fetch;
  now?: () => Date;
  cacheMs?: number;
  /** Largest market.json the rollup may read or write; defaults to MARKET_MAX_BYTES. Tests lower it. */
  marketMaxBytes?: number;
  /** Largest completion.json the rollup may read; a write trims to stay under it. Tests lower it. */
  completionMaxBytes?: number;
  /** How long a page waits on the market rollup's read, how long a held copy answers when it cannot be read, and the pause before the next try. Tests shorten them. */
  marketReadMs?: number;
  marketStaleMs?: number;
  marketRetryMs?: number;
  /** Each corpus read's limit, which also bounds how long others wait on it; defaults to CORPUS_REFRESH_HOLD_MS. Tests shorten it. */
  corpusWaitMs?: number;
  /** Corpus reads the instance runs at once; defaults to CORPUS_READ_SLOTS. */
  corpusReadSlots?: number;
  /** Uploads one market run folds at most; the next run continues from where it stopped. */
  marketBatch?: number;
  /** Uploads one completion run folds at most; the next run continues from where it stopped. */
  completionBatch?: number;
  /** Time and catalog/owned rows one completion run may spend before it saves and stops (checked between batches). */
  completionBudgetMs?: number;
  completionRowBudget?: number;
  /** Time the scan tally's catch-up may spend per run (SCAN_TALLY_CATCH_UP_MS). Tests set 0. */
  tallyCatchUpMs?: number;
  /** Recheck current publication authority on EVERY read, including cache hits. */
  publication?: (state: CorpusState) => Promise<IntakeRecord[]>;
  /** Everloot's own install ids, public on their own in the market and census (kb/src/trusted-source.ts). Defaults to EVERLOOT_TRUSTED_INSTALLS. */
  trusted?: ReadonlySet<string>;
}) {
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  const cacheMs = opts.cacheMs ?? 5 * 60 * 1000;
  let marketCached: { at: number; market: Market } | null = null;
  let marketRead: { at: number; promise: Promise<Market | null> } | null = null;
  let marketRetryAt = 0;
  let completionCached: { at: number; read: CompletionRead } | null = null;
  let censusCached: { at: number; read: CensusRead } | null = null;
  const marketMaxBytes = opts.marketMaxBytes ?? MARKET_MAX_BYTES;
  const marketReadMs = opts.marketReadMs ?? MARKET_PAGE_READ_MS;
  const marketStaleMs = opts.marketStaleMs ?? MARKET_STALE_MS;
  const marketRetryMs = opts.marketRetryMs ?? MARKET_RETRY_MS;
  const corpusWaitMs = opts.corpusWaitMs ?? CORPUS_REFRESH_HOLD_MS;
  const marketBatch = opts.marketBatch ?? MARKET_UPLOADS_PER_RUN;
  const completionMaxBytes = opts.completionMaxBytes ?? COMPLETION_MAX_BYTES;
  const completionBatch = opts.completionBatch ?? COMPLETION_UPLOADS_PER_RUN;
  const completionBudgetMs = opts.completionBudgetMs ?? 150_000;
  const completionRowBudget = opts.completionRowBudget ?? 500_000;
  const tallyCatchUpMs = opts.tallyCatchUpMs ?? SCAN_TALLY_CATCH_UP_MS;
  const trusted = opts.trusted ?? trustedInstalls(process.env.EVERLOOT_TRUSTED_INSTALLS);

  const cloud = opts.cloud;
  const unavailable = !cloud && process.env.NODE_ENV === "production";
  const r2 = cloud && r2Client(cloud);
  const objectUrl = (key: string) => `https://${cloud!.r2AccountId}.r2.cloudflarestorage.com/${cloud!.r2Bucket}/${key}`;
  const rest = (path: string) => `${cloud!.supabaseUrl.replace(/\/$/, "")}/rest/v1/${path}`;
  const restHeaders = (extra: Record<string, string> = {}) => ({
    apikey: cloud!.supabaseServiceKey,
    authorization: `Bearer ${cloud!.supabaseServiceKey}`,
    "content-type": "application/json",
    ...extra,
  });

  /**
   * One R2 call, always bounded: a read the platform never answers would otherwise hold its request to the Worker's
   * limit (and, for the pages, end as a canceled request instead of an answer). The cron's reads and writes get the
   * longer default; a caller that must give up sooner passes its own limit.
   */
  async function r2Fetch(key: string, init: RequestInit, timeoutMs?: number): Promise<Response> {
    const read = init.method === undefined || init.method === "GET" || init.method === "HEAD";
    const bounded = init.signal ? init : { ...init, signal: AbortSignal.timeout(timeoutMs ?? (read ? R2_READ_TIMEOUT_MS : R2_WRITE_TIMEOUT_MS)) };
    return doFetch(await r2!.sign(objectUrl(key), bounded));
  }

  async function putUpload(uploadId: string, installId: string, payload: StoredUpload, publicationGrants: string[] = []): Promise<boolean> {
    if (unavailable) return false;
    const body = JSON.stringify(publicationGrants.length ? { ...payload, publicationGrants } : payload);
    if (!cloud) {
      try {
        const dir = join(opts.localDir, "uploads");
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, `${uploadId}.json`), body);
        corpusKept.forget(); completionCached = null; censusCached = null;
        return true;
      } catch {
        return false;
      }
    }
    const key = `uploads/${now().toISOString().slice(0, 10)}/${uploadId}.json`;
    let put: Response;
    try {
      put = await r2Fetch(key, { method: "PUT", body, headers: { "content-type": "application/json" } });
    } catch (err) {
      // A rejection means the network, not an answer; name the half that failed like the status log below.
      console.error(`upload ${uploadId}: R2 put failed`, err);
      return false;
    }
    try {
      if (!put.ok) {
        // Both halves answer the same 503, so each names itself in the log.
        const detail = await put.text().catch(() => "");
        console.error(`upload ${uploadId}: R2 put failed (${put.status}): ${detail.slice(0, 500)}`);
        return false;
      }
      const row = JSON.stringify({
        id: uploadId,
        install_id: installId,
        record_count: rawRecordsOf(payload).length,
        bytes: body.length,
        object_key: key,
      });
      if (!(await insertIndex(uploadId, row))) return false;
      corpusKept.forget(); completionCached = null; censusCached = null;
      return true;
    } catch (err) {
      console.error(`upload ${uploadId}: store failed`, err);
      return false;
    }
  }

  /**
   * The index row for an object already in R2. Readers find objects only through this table, so an object without
   * its row is never read. A failure that can pass (the network, a 5xx) is tried once more, and a 409 on that second
   * try means the first one landed. A refused row is not retried: it would be refused again.
   */
  async function insertIndex(uploadId: string, row: string): Promise<boolean> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      let index: Response;
      try {
        index = await doFetch(rest("uploads"), { method: "POST", headers: restHeaders({ prefer: "return=minimal" }), body: row });
      } catch (err) {
        if (attempt === 1) continue;
        console.error(`upload ${uploadId}: R2 object stored but index insert failed`, err);
        return false;
      }
      if (index.ok || (attempt === 2 && index.status === 409)) return true;
      if (attempt === 1 && index.status >= 500) continue;
      // The status alone does not say what went wrong: PostgREST puts the reason (a column, a constraint, a
      // type) in the body. Without it in the log, the 400 behind a 503 cannot be read.
      const detail = await index.text().catch(() => "");
      console.error(`upload ${uploadId}: R2 object stored but index insert failed (${index.status}): ${detail.slice(0, 500)}`);
      return false;
    }
    return false;
  }

  function grantsOf(payload: unknown): string[] {
    const grants = (payload as { publicationGrants?: unknown })?.publicationGrants;
    return Array.isArray(grants) ? grants.filter((g) => typeof g === "string" && /^[a-f0-9]{64}$/.test(g)) : [];
  }

  /** Local upload files; null when the folder exists but cannot be read. */
  async function readLocalPayloads(): Promise<{ files: number; payloads: unknown[] } | null> {
    const dir = join(opts.localDir, "uploads");
    let files: string[] = [];
    try {
      files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === "ENOENT" ? { files: 0, payloads: [] } : null;
    }
    const payloads: unknown[] = [];
    for (const f of files) {
      try {
        payloads.push(JSON.parse(await readFile(join(dir, f), "utf8")));
      } catch {
        continue; // a corrupt file never breaks a rollup
      }
    }
    return { files: files.length, payloads };
  }

  async function readLocal(): Promise<RawCorpus> {
    const local = await readLocalPayloads();
    if (!local) return { uploads: 0, state: mergeCorpus(undefined, []), unreachable: true, dataAsOf: null };
    const state = mergeCorpusBatches(undefined, local.payloads.map((p) => ({ raw: rawRecordsOf(p), grants: grantsOf(p) })));
    return { uploads: local.files, state, dataAsOf: now().toISOString() };
  }

  /** An R2 GET's signal for a read that `cancel` may end: the read's own limit beside the GET's usual one. */
  const cancelable = (cancel: AbortSignal | undefined, ms = R2_READ_TIMEOUT_MS) => cancel ? AbortSignal.any([cancel, AbortSignal.timeout(ms)]) : undefined;

  async function listIndex(since?: string, installId?: string, max = Infinity, cancel?: AbortSignal): Promise<IndexRow[]> {
    const filter = (since ? `&received_at=gte.${encodeURIComponent(since)}` : "") + (installId ? `&install_id=eq.${encodeURIComponent(installId)}` : "");
    const rows: IndexRow[] = [];
    for (let offset = 0; ; offset += PAGE) {
      cancel?.throwIfAborted();
      const res = await doFetch(
        rest(`uploads?select=id,object_key,received_at&order=received_at.asc,id.asc&limit=${PAGE}&offset=${offset}${filter}`),
        { headers: restHeaders(), ...(cancel ? { signal: cancel } : {}) },
      );
      if (!res.ok) throw new Error(`upload index read failed (${res.status})`);
      const page = (await res.json()) as IndexRow[];
      rows.push(...page);
      if (rows.length > max) throw new Error("upload index read is over its limit");
      if (page.length < PAGE) break;
    }
    return rows;
  }

  /**
   * Upload objects by key. A corrupt object reads as null; an unreachable one sets `missed`. With a `deadline`
   * (epoch ms) no read starts past it and each is bounded by the time left; the keys not read set `missed`.
   */
  async function readPayloads(keys: string[], cancel?: AbortSignal, deadline?: number): Promise<{ payloads: unknown[]; missed: boolean }> {
    const payloads: unknown[] = [];
    let missed = false;
    for (let i = 0; i < keys.length; i += PARALLEL_READS) {
      // A canceled read starts no further batch; the batch in flight is aborted through its GETs' signals.
      cancel?.throwIfAborted();
      const left = deadline === undefined ? R2_READ_TIMEOUT_MS : Math.min(R2_READ_TIMEOUT_MS, deadline - Date.now());
      if (left <= 0) return { payloads, missed: true };
      const batch = await Promise.all(keys.slice(i, i + PARALLEL_READS).map(async (key) => {
        try {
          const res = await r2Fetch(key, { method: "GET", signal: cancelable(cancel, left) }, left);
          if (!res.ok) return { payload: null, missed: true };
          try {
            return { payload: JSON.parse(await res.text()) as unknown, missed: false };
          } catch {
            return { payload: null, missed: false };
          }
        } catch {
          return { payload: null, missed: true };
        }
      }));
      cancel?.throwIfAborted();
      for (const row of batch) {
        if (row.missed) missed = true;
        else payloads.push(row.payload);
      }
    }
    return { payloads, missed };
  }

  async function readObjects(keys: string[], previous?: CorpusState, cancel?: AbortSignal): Promise<{ state: CorpusState; missed: boolean }> {
    const { payloads, missed } = await readPayloads(keys, cancel);
    const batches = payloads.map((p) => ({ raw: rawRecordsOf(p), grants: grantsOf(p) }));
    return { state: mergeCorpusBatches(previous ?? mergeCorpus(undefined, []), batches), missed };
  }

  /**
   * The auction parts of each upload, read only through the market's own schema: at most a few realms
   * per upload, each part carrying the upload's reporter (a keyed hash of the upload address, set by
   * the intake route; never the address).
   */
  function marketScans(payloads: unknown[]) {
    return payloads.flatMap((p) => {
      const reporter = (p as { reporter?: unknown } | null)?.reporter;
      const raw = rawRecordsOf(p).filter((r) => (r as { kind?: unknown } | null)?.kind === "auction_snapshot");
      return uploadScans(raw, typeof reporter === "string" ? reporter : undefined);
    });
  }

  /**
   * The stored scan-count tally and its ETag: `tally` is null for one this code cannot read (wrong shape or over the
   * size limit), which the next write replaces. Null when there is none yet. The body is read as a stream and given
   * up past SCAN_TALLY_MAX_BYTES, so a stray large object never sits whole in memory; the request, body included,
   * has its own SCAN_TALLY_TIMEOUT_MS.
   */
  async function readScanTally(): Promise<{ tally: ScanTally | null; etag?: string } | null> {
    const res = await r2Fetch(SCAN_TALLY_KEY, { method: "GET", headers: { "accept-encoding": "identity" } }, SCAN_TALLY_TIMEOUT_MS);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`scan tally read failed (${res.status})`);
    const etag = res.headers.get("etag") ?? undefined;
    const text = await readCapped(res, SCAN_TALLY_MAX_BYTES);
    if (text === null) return { tally: null, etag };
    try { return { tally: parseTally(JSON.parse(text)), etag }; } catch { return { tally: null, etag }; }
  }

  /**
   * The stored rollup and its ETag. `snapshot` is null when the object is unusable (wrong version, a
   * shape the code does not know, or over the size limit): a rebuild may then replace it, a normal
   * run may not.
   */

  async function readMarketSnapshot(timeoutMs?: number): Promise<{ snapshot: MarketSnapshot | null; etag?: string } | null> {
    const res = await r2Fetch(MARKET_KEY, { method: "GET", headers: { "accept-encoding": "identity" } }, timeoutMs);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`market read failed (${res.status})`);
    const etag = res.headers.get("etag") ?? undefined;
    const text = await res.text();
    if (text.length > marketMaxBytes) return { snapshot: null, etag };
    let parsed: Partial<MarketSnapshot>;
    try { parsed = JSON.parse(text) as Partial<MarketSnapshot>; } catch { return { snapshot: null, etag }; }
    const state = parsed.state;
    const watermarked = (typeof parsed.lastReceivedAt === "string" || parsed.lastReceivedAt === null) && Array.isArray(parsed.lastIds);
    if (parsed.version !== 3 || state?.version !== 3 || !state.realms || typeof state.realms !== "object" || (!watermarked && !Array.isArray(parsed.seenUploadIds))) {
      return { snapshot: null, etag };
    }
    return { snapshot: { lastReceivedAt: null, lastIds: [], ...parsed } as MarketSnapshot, etag };
  }

  /**
   * Bring a tally that fell behind the market back level: read again, in arrival order, the uploads after the
   * tally's cursor up to the market's, at most SCAN_TALLY_CATCH_UP_UPLOADS per run, passing their scans to `count`.
   * A tally without a cursor starts SCAN_TALLY_READ_DAYS back. At the target's own time only the target's ids are
   * due: an upload received in that instant but not folded by the market yet is counted when the market folds it.
   * The run is bounded: one index page of at most SCAN_TALLY_CATCH_UP_UPLOADS due rows (plus the ids sharing the
   * cursor), and the listing and every read share `budgetMs`. Returns the tally's new cursor: the target once nothing
   * is left, else the last upload read. `remaining` is exact when the page held everything due, else a lower bound
   * (at least 1), which is all the heartbeat needs.
   */
  async function catchUpTally(from: TallyCursor | undefined, target: TallyCursor, count: (batch: ReturnType<typeof marketScans>) => void, budgetMs: number) {
    if (target.lastReceivedAt === null) return { cursor: target, read: 0, remaining: 0 };
    const deadline = Date.now() + budgetMs;
    const start = new Date(now().getTime() - SCAN_TALLY_READ_DAYS * 86_400_000).toISOString();
    // Receive times are compared to the microsecond (receivedKey), as the database orders them: two uploads in the
    // same millisecond are still two instants, and only the ids at the cursor's own instant are skipped or held back.
    const since = from?.lastReceivedAt && receivedKey(from.lastReceivedAt) > receivedKey(start) ? from.lastReceivedAt : start;
    const end = receivedKey(target.lastReceivedAt);
    const fromAt = from?.lastReceivedAt ? receivedKey(from.lastReceivedAt) : undefined;
    // The ids sharing the tally's cursor are listed again and skipped, so the page leaves room for them.
    const limit = SCAN_TALLY_CATCH_UP_UPLOADS + (from?.lastIds.length ?? 0) + 1;
    const left = deadline - Date.now();
    if (left <= 0) return { cursor: from ?? { lastReceivedAt: null, lastIds: [] }, read: 0, remaining: 1 };
    const res = await doFetch(
      rest(`uploads?select=id,object_key,received_at&order=received_at.asc,id.asc&limit=${limit}` +
        `&received_at=gte.${encodeURIComponent(since)}&received_at=lte.${encodeURIComponent(target.lastReceivedAt)}`),
      { headers: restHeaders(), signal: AbortSignal.timeout(Math.min(R2_READ_TIMEOUT_MS, left)) },
    );
    if (!res.ok) throw new Error(`upload index read failed (${res.status})`);
    const page = (await res.json()) as IndexRow[];
    const more = page.length >= limit;
    const due = page.filter((r) => {
      const at = receivedKey(r.received_at);
      if (at === fromAt && from!.lastIds.includes(r.id)) return false;
      return at < end || (at === end && target.lastIds.includes(r.id));
    });
    const take = due.slice(0, SCAN_TALLY_CATCH_UP_UPLOADS);
    let read = 0;
    for (let i = 0; i < take.length; i += MARKET_FOLD_BATCH) {
      const rows = take.slice(i, i + MARKET_FOLD_BATCH);
      const { payloads, missed } = await readPayloads(rows.map((r) => r.object_key), undefined, deadline);
      count(marketScans(payloads));
      // An unreadable upload, or the budget spent, stops here; the cursor stays before this batch, so the next run
      // reads it again (a scan already held is not counted twice).
      if (missed) break;
      read += rows.length;
    }
    const remaining = due.length - read + (more && read === due.length ? 1 : 0);
    if (remaining === 0) return { cursor: target, read, remaining };
    if (read === 0) return { cursor: from ?? { lastReceivedAt: null, lastIds: [] }, read, remaining };
    const lastAt = take[read - 1].received_at;
    const lastKey = receivedKey(lastAt);
    const ids = take.slice(0, read).filter((r) => receivedKey(r.received_at) === lastKey).map((r) => r.id);
    const lastIds = fromAt === lastKey ? [...new Set([...from!.lastIds, ...ids])] : ids;
    return { cursor: { lastReceivedAt: lastAt, lastIds }, read, remaining };
  }

  /**
   * Fold full scans from uploads not yet seen into the market rollup (cron). The rollup keeps a watermark
   * (`lastReceivedAt` and the ids sharing it), so a run lists only the uploads received since the last one, folds
   * at most `marketBatch` of them in arrival order and saves its place; `remaining` says how many wait for the
   * next run. A rollup from before the watermark carries `seenUploadIds` instead: the run after it lists the whole
   * read window once more and skips those. `rebuild` starts from empty and folds the whole window in one run.
   * A missed object writes nothing, so the next run reads it again.
   */
  async function writeMarket(opts: { rebuild?: boolean; idle?: boolean } = {}): Promise<{ added: number; scans: number; remaining?: number; dropped?: number; released?: number; trimmedDays?: number; scanCounts?: ScanCountRow[]; scanTally?: ScanTallyResult; skipped?: boolean }> {
    if (!cloud) throw new Error("the market rollup needs the cloud store");
    const current = await readMarketSnapshot();
    if (current && (!current.etag || current.etag.startsWith("W/"))) throw new Error("market rollup has no strong ETag: cannot safely update it");
    if (current && !current.snapshot && !opts.rebuild) throw new Error("market rollup is invalid: rebuild it with ?rebuild=1");
    const prev = opts.rebuild ? null : current?.snapshot ?? null;
    if (opts.idle && !opts.rebuild && prev && validTime(prev.generatedAt) &&
        new Date(prev.generatedAt).toISOString().slice(0, 10) === now().toISOString().slice(0, 10)) {
      return { added: 0, scans: 0, skipped: true };
    }
    const windowStart = new Date(now().getTime() - MARKET_READ_DAYS * 86_400_000).toISOString();
    // From the watermark when there is one inside the window; an upload older than the window holds only pruned days.
    const since = prev?.lastReceivedAt && Date.parse(prev.lastReceivedAt) > Date.parse(windowStart) ? prev.lastReceivedAt : windowStart;
    const legacy = new Set(prev?.seenUploadIds ?? []);
    const rows = await listIndex(since);
    const unseen = rows.filter((r) => !legacy.has(r.id) && !(prev?.lastReceivedAt && r.received_at === prev.lastReceivedAt && prev.lastIds.includes(r.id)));
    const fresh = opts.rebuild ? unseen : unseen.slice(0, marketBatch);
    let state = prev?.state ?? emptyMarket();
    let scans = 0;
    const stats: FoldStats = { dropped: 0, released: 0 };
    // The scan count's tally: parts of one scan can arrive in different uploads and runs, so they wait here until the
    // scan is complete. Counting never stops the market rollup: a tally that cannot be read is reported and skipped.
    // The tally keeps its own upload cursor and counts this run's batches as they fold. Level with the market's
    // cursor, that is all. Behind it (an earlier tally read or write failed, or there is no tally yet), the run also
    // reads again, after the market is saved, the uploads between the two cursors, and reports no counts until that
    // gap is closed. The gap never grows: new uploads are counted as they fold, and a gap left over is saved with the
    // tally, so the next run reads only what is still missing.
    let tallyError: string | undefined;
    // Set for a tally failure a later run can pass: the heartbeat then marks the run pending (ScanTallyResult).
    let retry = false;
    let tallyRead: Awaited<ReturnType<typeof readScanTally>> = null;
    try { tallyRead = await readScanTally(); } catch (error) { tallyError = error instanceof Error ? error.message : "scan tally read failed"; retry = true; }
    if (tallyRead && (!tallyRead.etag || tallyRead.etag.startsWith("W/"))) tallyError = "scan tally has no strong ETag";
    let tally: ScanTally = opts.rebuild || !tallyRead?.tally ? emptyTally() : tallyRead.tally;
    const prevCursor: TallyCursor = { lastReceivedAt: prev?.lastReceivedAt ?? null, lastIds: prev?.lastIds ?? [] };
    const level = opts.rebuild || (legacy.size === 0 && !tally.gap && sameCursor(tally.cursor, prevCursor));
    // A gap saved by the last run still holds only if that run's market is the one this run starts from; otherwise
    // the tally missed more than the gap, and it reads again up to this run's start.
    const gapTo = legacy.size === 0 && tally.gap && sameCursor(tally.gap.ahead, prevCursor) ? tally.gap.to : undefined;
    const tallyStats: TallyStats = { completed: 0, bad: 0, dropped: 0 };
    const countScans = (batch: Parameters<typeof tallyScans>[1]) => {
      const step = tallyScans(tally, batch, now());
      tally = step.tally;
      tallyStats.completed += step.stats.completed;
      tallyStats.bad += step.stats.bad;
      tallyStats.dropped += step.stats.dropped;
    };
    for (let i = 0; i < fresh.length; i += MARKET_FOLD_BATCH) {
      const { payloads, missed } = await readPayloads(fresh.slice(i, i + MARKET_FOLD_BATCH).map((r) => r.object_key));
      if (missed) throw new Error("upload object unreadable");
      const batch = marketScans(payloads);
      scans += batch.length;
      if (!tallyError) countScans(batch);
      state = foldMarket(state, batch, now(), {}, stats, trusted);
    }
    const last = fresh.length > 0 ? fresh[fresh.length - 1].received_at : null;
    const sameTime = (ids: string[]) => (last !== null && prev?.lastReceivedAt === last ? [...new Set([...prev.lastIds, ...ids])] : ids);
    const snapshot: MarketSnapshot = {
      version: 3,
      generatedAt: now().toISOString(),
      // With no new scans the fold still closes and prunes days as time passes.
      state: fresh.length ? state : foldMarket(state, [], now(), {}, undefined, trusted),
      lastReceivedAt: last ?? prev?.lastReceivedAt ?? null,
      lastIds: last !== null ? sameTime(fresh.filter((r) => r.received_at === last).map((r) => r.id)) : prev?.lastIds ?? [],
    };
    let body = JSON.stringify(snapshot);
    let trimmedDays = 0;
    // The fold's caps bound the open scans; the closed history is bounded here, oldest days first, so prices
    // keep coming at the cost of history. Only a state that cannot be trimmed enough is refused.
    if (Buffer.byteLength(body) > marketMaxBytes) {
      const overhead = Buffer.byteLength(body) - marketBytes(snapshot.state);
      const trimmed = trimMarket(snapshot.state, marketMaxBytes - overhead);
      snapshot.state = trimmed.state;
      trimmedDays = trimmed.trimmedDays;
      body = JSON.stringify(snapshot);
      if (Buffer.byteLength(body) > marketMaxBytes) throw new Error("market rollup would exceed its size limit; not written");
    }
    const put = await r2Fetch(MARKET_KEY, {
      method: "PUT",
      body,
      headers: { "content-type": "application/json", ...(current ? { "if-match": current.etag! } : { "if-none-match": "*" }) },
    });
    if (!put.ok) throw new Error(`market write failed (${put.status})`);
    marketCached = null;
    // The market is saved. What the counts still need from it is which realms it publishes; the state itself and its
    // body are let go here, so a catch-up never holds upload reads beside the whole rollup.
    const published = marketRealms(snapshot.state, now());
    state = emptyMarket();
    snapshot.state = state;
    if (prev) prev.state = state;
    body = "";
    const result = { added: fresh.length, scans, remaining: unseen.length - fresh.length, dropped: stats.dropped, released: stats.released, trimmedDays };
    // The tally is saved only after the market. A failed tally write keeps the market and reports it; the tally's
    // cursor stays where it was, so the next run finds it behind and reads those uploads again.
    const marketCursor: TallyCursor = { lastReceivedAt: snapshot.lastReceivedAt, lastIds: snapshot.lastIds };
    let catchUp: { read: number; remaining: number } | undefined;
    const place = (cursor: TallyCursor, gap?: ScanTally["gap"]): ScanTally => {
      const { gap: _drop, ...counted } = tally;
      return gap ? { ...counted, cursor, gap } : { ...counted, cursor };
    };
    if (!tallyError && level) tally = place(marketCursor);
    else if (!tallyError) {
      try {
        // The gap ends where the market stood before this run (or where the last run's gap ended); a market from
        // before the watermark gives no such place, so its tally reads up to the new cursor instead.
        const target = legacy.size ? marketCursor : gapTo ?? prevCursor;
        const caught = await catchUpTally(tally.cursor, target, countScans, tallyCatchUpMs);
        // Left over: the uploads up to `target`. Those after it, to the market's new place, are counted already.
        tally = caught.remaining === 0 ? place(marketCursor) : place(caught.cursor, { to: target, ahead: marketCursor });
        catchUp = { read: caught.read, remaining: caught.remaining };
      } catch (error) {
        tallyError = `scan tally catch-up failed${error instanceof Error ? `: ${error.message}` : ""}`;
        retry = true;
      }
    }
    let tallyBytes = 0;
    if (!tallyError) {
      const tallyBody = JSON.stringify(tally);
      tallyBytes = Buffer.byteLength(tallyBody);
      if (tallyBytes > SCAN_TALLY_MAX_BYTES) tallyError = "scan tally would exceed its size limit; not written";
      else {
        try {
          const tallyPut = await r2Fetch(SCAN_TALLY_KEY, {
            method: "PUT",
            body: tallyBody,
            headers: { "content-type": "application/json", ...(tallyRead ? { "if-match": tallyRead.etag! } : { "if-none-match": "*" }) },
          }, SCAN_TALLY_TIMEOUT_MS);
          if (!tallyPut.ok) tallyError = `scan tally write failed (${tallyPut.status})`;
        } catch {
          tallyError = "scan tally write failed";
        }
        if (tallyError) retry = true;
      }
    }
    const unfinished = retry || (catchUp?.remaining ?? 0) > 0;
    const scanTally: ScanTallyResult = {
      scans: Object.keys(tally.scans).length, pending: pendingScans(tally), ...tallyStats, bytes: tallyBytes,
      ...(catchUp ? { catchUp } : {}),
      ...(tallyError ? { error: tallyError } : {}),
      ...(unfinished ? { unfinished } : {}),
    };
    // No counts from a tally that is not saved or not yet level with the market: they would cover only part of the window.
    if (tallyError || (catchUp && catchUp.remaining > 0)) return { ...result, scanTally };
    // Complete full scans per market and capture day, the last 14 days through today. The result is logged by a
    // public job, so a realm the market has not published yet is counted under one hidden row instead of by name.
    const scanCounts = hideRealms(tallyRows(tally, now()), published);
    return { ...result, scanCounts, scanTally };
  }

  /** The rollup as the storage has it now; null when it cannot be read (no rollup yet, unusable, or storage out of reach). */
  async function readMarket(): Promise<Market | null> {
    try {
      if (unavailable) throw new Error("Production storage is not configured");
      if (cloud) {
        // No rollup yet (before the first cron run) is unavailable, not "no scans uploaded".
        const read = await readMarketSnapshot(marketReadMs);
        if (!read?.snapshot) throw new Error("market rollup not built yet or unusable");
        return { state: read.snapshot.state, dataAsOf: validTime(read.snapshot.generatedAt) };
      }
      const local = await readLocalPayloads();
      if (!local) throw new Error("local uploads unreadable");
      return { state: foldMarket(emptyMarket(), marketScans(local.payloads), now(), {}, undefined, trusted), dataAsOf: now().toISOString() };
    } catch {
      return null;
    }
  }

  /**
   * The market rollup the pages and tools read, kept `cacheMs` per isolate. Pages that arrive while it is being read
   * share that one read instead of each downloading and parsing the whole file at once (which is how a burst of
   * crawlers filled the isolate's memory and asked R2 for one object many times over). Each waits at most
   * MARKET_PAGE_READ_MS: a read started by a request that was canceled never finishes, and must not hold the others.
   * When the rollup cannot be read, the copy already held answers for up to MARKET_STALE_MS (figures an hour old, not
   * an unrecorded market) and the read is not tried again for MARKET_RETRY_MS.
   */
  async function loadMarket(): Promise<Market> {
    const at = Date.now();
    if (marketCached && at - marketCached.at < cacheMs) return marketCached.market;
    const stale = marketCached && at - marketCached.at < marketStaleMs ? marketCached.market : null;
    if (stale && at < marketRetryAt) return stale;
    if (!marketRead || at - marketRead.at > marketReadMs) {
      const run = { at, promise: readMarket().then((market) => {
        if (market) marketCached = { at: Date.now(), market };
        return market;
      }) };
      marketRead = run;
      void run.promise.finally(() => { if (marketRead === run) marketRead = null; });
    }
    const run = marketRead;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const market = await Promise.race([
      run.promise,
      // A read that outlasts the wait is dropped, so the next page starts its own instead of waiting on it again.
      new Promise<null>((resolve) => { timer = setTimeout(() => { if (marketRead === run) marketRead = null; resolve(null); }, marketReadMs); }),
    ]).finally(() => clearTimeout(timer));
    if (market) return market;
    if (stale) {
      marketRetryAt = Date.now() + marketRetryMs;
      return stale;
    }
    return { state: null, dataAsOf: null, unreachable: true };
  }

  /** Census rows of some upload payloads, folded into `previous` (the daily caps and last-write rule live in mergeCensusRows). */
  function foldCensus(previous: StoredCensusRecord[], payloads: unknown[]): StoredCensusRecord[] {
    const raw = payloads.flatMap((p) => rawRecordsOf(p).filter((r) => CENSUS_KINDS.includes(String((r as { kind?: unknown } | null)?.kind))));
    return mergeCensusRows(previous, raw);
  }

  /**
   * Every upload's census rows folded from scratch: the census before the cron's first census snapshot, and its rebuild.
   * Reads every upload object, so pages use the snapshot (`loadCensus`) and never this when one exists.
   */
  async function foldAllCensus(): Promise<{ rows: StoredCensusRecord[]; last: IndexRow[] }> {
    const index = await listIndex();
    let rows: StoredCensusRecord[] = [];
    for (let i = 0; i < index.length; i += MARKET_FOLD_BATCH) {
      const read = await readPayloads(index.slice(i, i + MARKET_FOLD_BATCH).map((r) => r.object_key));
      if (read.missed) throw new Error("upload object unreadable");
      rows = foldCensus(rows, read.payloads);
    }
    return { rows, last: index };
  }

  /** The stored census snapshot and its ETag; `snapshot` is null for one this code cannot read (a rebuild replaces it). */
  async function readCensusSnapshot(): Promise<{ snapshot: CensusSnapshot | null; etag?: string } | null> {
    const res = await r2Fetch(CENSUS_KEY, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`census snapshot read failed (${res.status})`);
    const etag = res.headers.get("etag") ?? undefined;
    let parsed: Partial<CensusSnapshot>;
    try { parsed = JSON.parse(await res.text()) as Partial<CensusSnapshot>; } catch { return { snapshot: null, etag }; }
    if (parsed.version !== 1 || typeof parsed.generatedAt !== "string" || !Array.isArray(parsed.rows) || !Array.isArray(parsed.lastIds)
        || !(typeof parsed.lastReceivedAt === "string" || parsed.lastReceivedAt === null)) {
      return { snapshot: null, etag };
    }
    // Through the stored schemas again, as every read boundary does: a row of a shape the code no longer knows is dropped.
    return { snapshot: { ...(parsed as CensusSnapshot), rows: mergeCensusRows([], parsed.rows) }, etag };
  }

  /** The census index and its ETag; `index` is null for one this code cannot read (a rebuild replaces it). */
  async function readCensusIndex(): Promise<{ index: CensusIndex | null; etag?: string } | null> {
    const res = await r2Fetch(CENSUS_INDEX_KEY, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`census index read failed (${res.status})`);
    const etag = res.headers.get("etag") ?? undefined;
    let parsed: Partial<CensusIndex>;
    try { parsed = JSON.parse(await res.text()) as Partial<CensusIndex>; } catch { return { index: null, etag }; }
    const days = parsed.days as unknown;
    const valid = parsed.version === 2 && typeof parsed.generatedAt === "string" && Array.isArray(parsed.lastIds)
      && (typeof parsed.lastReceivedAt === "string" || parsed.lastReceivedAt === null)
      && typeof days === "object" && days !== null && !Array.isArray(days)
      && Object.entries(days).every(([day, n]) => CENSUS_DAY.test(day) && Number.isInteger(n) && (n as number) >= 0);
    return { index: valid ? parsed as CensusIndex : null, etag };
  }

  /**
   * One day's stored rows, through the stored schemas again, and its ETag. A day the index lists must have its file: read
   * as empty, its rows would be missing from a page, and a run would write the day back without them. Only a day the
   * index does not list yet may have none.
   */
  async function readCensusDay(day: string, listed: boolean): Promise<{ rows: StoredCensusRecord[]; etag?: string }> {
    const res = await r2Fetch(`${CENSUS_DAYS}${day}.json`, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (res.status === 404 && !listed) return { rows: [] };
    if (!res.ok) throw new Error(`census day ${day} read failed (${res.status})`);
    const etag = res.headers.get("etag") ?? undefined;
    let parsed: { version?: unknown; day?: unknown; rows?: unknown };
    try { parsed = JSON.parse(await res.text()) as typeof parsed; } catch { parsed = {}; }
    if (parsed.version !== 2 || parsed.day !== day || !Array.isArray(parsed.rows)) throw new Error(`census day ${day} is invalid: rebuild it with ?rebuild=1`);
    return { rows: mergeCensusRows([], parsed.rows), etag };
  }

  /** Write one day's rows: over the ETag it read, as a new file when it read none, or over anything for a move or rebuild. */
  async function writeCensusDay(day: string, rows: StoredCensusRecord[], over: { etag?: string } | "any"): Promise<void> {
    const guard: Record<string, string> = over === "any" ? {} : over.etag ? { "if-match": over.etag } : { "if-none-match": "*" };
    const put = await r2Fetch(`${CENSUS_DAYS}${day}.json`, {
      method: "PUT", body: JSON.stringify({ version: 2, day, rows }), headers: { "content-type": "application/json", ...guard },
    });
    if (!put.ok) throw new Error(`census day ${day} write failed (${put.status})`);
  }

  /** The index, written last: a run that stops before it leaves the watermark, and the next run folds the same uploads again. */
  async function writeCensusIndex(index: CensusIndex, etag: string | undefined): Promise<void> {
    const put = await r2Fetch(CENSUS_INDEX_KEY, {
      method: "PUT", body: JSON.stringify(index), headers: { "content-type": "application/json", ...(etag ? { "if-match": etag } : { "if-none-match": "*" }) },
    });
    if (!put.ok) throw new Error(`census index write failed (${put.status})`);
  }

  /** Every row from scratch, as day files: the first census, a rebuild, and the move from the single file. */
  async function writeCensusDays(rows: StoredCensusRecord[]): Promise<Record<string, number>> {
    const days: Record<string, number> = {};
    for (const [day, list] of byCensusDay(rows)) {
      await writeCensusDay(day, list, "any");
      days[day] = list.length;
    }
    return days;
  }

  /**
   * Fold the census rows of uploads received since the last run into the census day files (cron), like the market
   * rollup: a watermark, at most CENSUS_UPLOADS_PER_RUN uploads a run, `remaining` for the next. Only the days the new
   * rows fall on are read and rewritten. An idle run reads only the index. With no census, or `rebuild`, it folds every
   * upload from empty in one run. The first run after the single file (version 1) moves its rows to day files with its
   * watermark, and leaves that file in place. A missed object writes nothing, so the next run reads it again.
   */
  async function writeCensus(opts: { rebuild?: boolean; idle?: boolean } = {}): Promise<{ added: number; rows: number; remaining: number; skipped?: boolean }> {
    if (!cloud) throw new Error("the census snapshot needs the cloud store");
    let current = await readCensusIndex();
    if (current && (!current.etag || current.etag.startsWith("W/"))) throw new Error("census index has no strong ETag: cannot safely update it");
    if (current && !current.index && !opts.rebuild) throw new Error("census index is invalid: rebuild it with ?rebuild=1");
    if (!current && !opts.rebuild) {
      const single = await readCensusSnapshot();
      if (single && !single.snapshot) throw new Error("census snapshot is invalid: rebuild it with ?rebuild=1");
      if (single?.snapshot) {
        const { rows, lastReceivedAt, lastIds } = single.snapshot;
        await writeCensusIndex({ version: 2, generatedAt: now().toISOString(), days: await writeCensusDays(rows), lastReceivedAt, lastIds }, undefined);
        current = await readCensusIndex();
        if (!current?.index || !current.etag || current.etag.startsWith("W/")) throw new Error("census index unreadable after the move");
      }
    }
    const prev = opts.rebuild ? null : current?.index ?? null;
    if (opts.idle && prev) return { added: 0, rows: censusRowCount(prev), remaining: 0, skipped: true };
    let days: Record<string, number>;
    let fresh: IndexRow[];
    let remaining = 0;
    if (!prev) {
      const all = await foldAllCensus();
      days = await writeCensusDays(all.rows);
      fresh = all.last;
    } else {
      const listed = await listIndex(prev.lastReceivedAt ?? undefined);
      const unseen = listed.filter((r) => !(prev.lastReceivedAt && r.received_at === prev.lastReceivedAt && prev.lastIds.includes(r.id)));
      fresh = unseen.slice(0, CENSUS_UPLOADS_PER_RUN);
      remaining = unseen.length - fresh.length;
      const raw: unknown[] = [];
      for (let i = 0; i < fresh.length; i += MARKET_FOLD_BATCH) {
        const read = await readPayloads(fresh.slice(i, i + MARKET_FOLD_BATCH).map((r) => r.object_key));
        if (read.missed) throw new Error("upload object unreadable");
        for (const payload of read.payloads) for (const record of rawRecordsOf(payload)) {
          if (CENSUS_KINDS.includes(String((record as { kind?: unknown } | null)?.kind))) raw.push(record);
        }
      }
      days = { ...prev.days };
      for (const [day, rows] of byCensusDay(raw)) {
        const stored = await readCensusDay(day, day in prev.days);
        const merged = mergeCensusRows(stored.rows, rows);
        await writeCensusDay(day, merged, { etag: stored.etag });
        days[day] = merged.length;
      }
    }
    const last = fresh.length > 0 ? fresh[fresh.length - 1].received_at : null;
    const atLast = fresh.filter((r) => r.received_at === last).map((r) => r.id);
    const index: CensusIndex = {
      version: 2,
      generatedAt: now().toISOString(),
      days,
      lastReceivedAt: last ?? prev?.lastReceivedAt ?? null,
      lastIds: last === null ? prev?.lastIds ?? [] : prev?.lastReceivedAt === last ? [...new Set([...prev.lastIds, ...atLast])] : atLast,
    };
    await writeCensusIndex(index, current?.etag);
    censusCached = null;
    return { added: fresh.length, rows: censusRowCount(index), remaining };
  }

  /**
   * Every stored census row, folded. This is the reader the census summary uses: census rows are never in the
   * public corpus, so they come from the private upload objects, through the stored schemas only. A row still
   * carrying a GUID and no key is skipped, so no GUID can come out of here. In the cloud it reads the cron's census day
   * files (cached for `cacheMs`), or the single file before the cron has moved it; only before the first census exists
   * does it fold every upload. Dated by the census index, so the census says when its rows were last folded.
   * `storedOnly` (the tools) never folds: before the first census file exists the census is unreachable.
   */
  async function loadCensus({ storedOnly = false }: { storedOnly?: boolean } = {}): Promise<CensusRead> {
    try {
      if (unavailable) throw new Error("Production storage is not configured");
      if (censusCached && Date.now() - censusCached.at < cacheMs) return censusCached.read;
      let rows: StoredCensusRecord[] = [];
      let dataAsOf = now().toISOString();
      if (cloud) {
        const days = await readCensusIndex();
        const stored = days ? null : await readCensusSnapshot();
        if (days?.index) {
          // Every day file at once, in the order one fold gives (install, then event), as the single file held them.
          const read = await Promise.all(Object.keys(days.index.days).map((day) => readCensusDay(day, true)));
          rows = read.flatMap((d) => d.rows).map((r) => [JSON.stringify([r.installId, r.eventId]), r] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, r]) => r);
          dataAsOf = days.index.generatedAt;
        } else if (stored?.snapshot) {
          rows = stored.snapshot.rows;
          dataAsOf = stored.snapshot.generatedAt;
        } else if (storedOnly) {
          throw new Error("no stored census");
        } else {
          rows = (await foldAllCensus()).rows;
        }
      } else {
        const local = await readLocalPayloads();
        if (!local) throw new Error("local uploads unreadable");
        rows = foldCensus([], local.payloads);
      }
      // Everloot's own installs count as trusted reporters (kb/src/trusted-source.ts); their address hash is not needed here.
      if (trusted.size) rows = rows.map((r) => (trusted.has(r.installId) ? { ...r, reporter: TRUSTED_REPORTER } : r));
      const read = { rows, dataAsOf };
      censusCached = { at: Date.now(), read };
      return read;
    } catch {
      return { rows: [], dataAsOf: null, unreachable: true };
    }
  }

  /**
   * The census's own time, from its index alone: the `dataAsOf` a cloud `loadCensus` gives, without reading a row. Null
   * when there is no index to tell it (local uploads, a census the cron has not moved to day files yet) or it cannot be
   * read: the caller then reads the census.
   */
  async function loadCensusTime(): Promise<string | null> {
    if (unavailable || !cloud) return null;
    try { return (await readCensusIndex())?.index?.generatedAt ?? null; } catch { return null; }
  }

  /**
   * What one install has already stored in the days a census row may still be dated, across all its uploads,
   * so the daily cap holds over many uploads and not only within one. Null when it cannot be read: the caller
   * then stores no census rows rather than guessing.
   */
  async function installCensus(installId: string): Promise<StoredCensusRecord[] | null> {
    try {
      if (unavailable) return null;
      if (!cloud) {
        const local = await readLocalPayloads();
        return local ? foldCensus([], local.payloads).filter((r) => r.installId === installId) : null;
      }
      const since = new Date(now().getTime() - CENSUS_READ_DAYS * 86_400_000).toISOString();
      const keys = (await listIndex(since, installId, CENSUS_INSTALL_UPLOADS_MAX)).map((r) => r.object_key);
      let rows: StoredCensusRecord[] = [];
      for (let i = 0; i < keys.length; i += MARKET_FOLD_BATCH) {
        const read = await readPayloads(keys.slice(i, i + MARKET_FOLD_BATCH));
        if (read.missed) return null;
        rows = foldCensus(rows, read.payloads);
      }
      return rows.filter((r) => r.installId === installId);
    } catch {
      return null;
    }
  }

  /** Each upload with its address hash (never published) and, from the index, when it arrived. */
  function completionUploads(payloads: unknown[], receivedAt: (string | undefined)[] = []): CompletionUpload[] {
    return payloads.map((p, i) => {
      const reporter = (p as { reporter?: unknown } | null)?.reporter;
      return {
        records: rawRecordsOf(p), grants: grantsOf(p), receivedAt: receivedAt[i],
        reporter: typeof reporter === "string" && /^[a-f0-9]{16}$/.test(reporter) ? reporter : undefined,
      };
    });
  }

  /** A stored completion rollup and its ETag; `snapshot` is null when the object is unusable. */
  async function readCompletionSnapshot(key = COMPLETION_KEY): Promise<{ snapshot: CompletionSnapshot | null; etag?: string } | null> {
    const res = await r2Fetch(key, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`completion read failed (${res.status})`);
    const etag = res.headers.get("etag") ?? undefined;
    const text = await res.text();
    if (text.length > completionMaxBytes) return { snapshot: null, etag };
    let parsed: Partial<CompletionSnapshot>;
    try { parsed = JSON.parse(text) as Partial<CompletionSnapshot>; } catch { return { snapshot: null, etag }; }
    if (parsed.version !== 2 || !isCompletionState(parsed.state) || !Array.isArray(parsed.lastIds)) return { snapshot: null, etag };
    return { snapshot: { ...(parsed as CompletionSnapshot), state: normalizeCompletion(parsed.state) }, etag };
  }

  const strong = (read: { etag?: string } | null) => {
    if (read && (!read.etag || read.etag.startsWith("W/"))) throw new Error("completion rollup has no strong ETag: cannot safely update it");
  };

  /**
   * One cron run of the completion rollup. It folds uploads newer than the rollup's watermark in arrival order,
   * in batches of 64, and stops between batches once it has folded `completionBatch` uploads or spent its time or
   * row budget; the watermark moves to the last upload fully folded, so every run makes progress and the next
   * one continues there. After each batch the rollup is trimmed to stay under its size limit (never refused);
   * `authority` says which installs still have a live grant, and when it cannot be read no progress is trimmed.
   * `rebuild` starts again from empty in a separate object, which later runs continue and which replaces the
   * served rollup only once it has caught up. A missed upload object saves what was folded before it and fails,
   * so the next run reads it again.
   */
  async function writeCompletion(opts: { rebuild?: boolean; authority?: () => Promise<PublicationState> } = {}): Promise<{ added: number; remaining: number; trimmed: number; rebuilding: boolean }> {
    if (!cloud) throw new Error("the completion rollup needs the cloud store");
    const started = Date.now();
    const served = await readCompletionSnapshot(COMPLETION_KEY);
    const pending = await readCompletionSnapshot(COMPLETION_REBUILD_KEY);
    strong(served); strong(pending);
    const rebuilding = !!opts.rebuild || !!pending?.snapshot;
    if (!rebuilding && served && !served.snapshot) throw new Error("completion rollup is invalid: rebuild it with ?rebuild=1");
    const prev = opts.rebuild ? null : rebuilding ? pending!.snapshot : served?.snapshot ?? null;
    const rows = await listIndex(prev?.lastReceivedAt ?? undefined);
    const unseen = rows.filter((r) => !(prev && r.received_at === prev.lastReceivedAt && prev.lastIds.includes(r.id)));
    let state = prev?.state ?? emptyCompletion();
    let authority: PublicationState | null = null;
    try { authority = opts.authority ? await opts.authority() : null; } catch { authority = null; }
    const liveOwners = () => (authority ? authorizedOwners(state, authority, now()) : null);
    let folded = 0;
    let rowsFolded = 0;
    let trimmed = 0;
    let missed = false;
    while (folded < Math.min(unseen.length, completionBatch)) {
      if (folded > 0 && (Date.now() - started > completionBudgetMs || rowsFolded > completionRowBudget)) break;
      const slice = unseen.slice(folded, Math.min(folded + MARKET_FOLD_BATCH, completionBatch));
      const read = await readPayloads(slice.map((r) => r.object_key));
      if (read.missed) { missed = true; break; }
      const uploads = completionUploads(read.payloads, slice.map((r) => r.received_at));
      rowsFolded += uploads.reduce((n, u) => n + u.records.length, 0);
      state = foldCompletion(state, uploads);
      folded += slice.length;
      // Checked after every batch, so the state never grows far past the limit before it is trimmed.
      const trim = trimCompletion(state, completionMaxBytes, liveOwners());
      trimmed += trim.variants + trim.characters;
    }
    if (missed && folded === 0) throw new Error("upload object unreadable");
    const done = unseen.slice(0, folded);
    const last = done.length > 0 ? done[done.length - 1].received_at : null;
    const sameTime = (ids: string[]) => (last !== null && prev?.lastReceivedAt === last ? [...new Set([...prev.lastIds, ...ids])] : ids);
    const snapshot: CompletionSnapshot = {
      version: 2,
      generatedAt: now().toISOString(),
      state,
      lastReceivedAt: last ?? prev?.lastReceivedAt ?? null,
      lastIds: last !== null ? sameTime(done.filter((r) => r.received_at === last).map((r) => r.id)) : prev?.lastIds ?? [],
    };
    const body = JSON.stringify(snapshot);
    if (Buffer.byteLength(body) > completionMaxBytes) throw new Error("completion rollup would exceed its size limit after trimming; not written");
    const remaining = unseen.length - folded;
    const put = async (key: string, read: { etag?: string } | null) => {
      const res = await r2Fetch(key, {
        method: "PUT", body,
        headers: { "content-type": "application/json", ...(read ? { "if-match": read.etag! } : { "if-none-match": "*" }) },
      });
      if (!res.ok) throw new Error(`completion write failed (${res.status})`);
    };
    let stillRebuilding = false;
    if (rebuilding && (remaining > 0 || missed)) {
      await put(COMPLETION_REBUILD_KEY, pending);
      stillRebuilding = true;
    } else {
      await put(COMPLETION_KEY, served);
      if (pending) {
        // Delete only the rebuild object this run read: a ?rebuild=1 that started a new one since then keeps it.
        const latest = await r2Fetch(COMPLETION_REBUILD_KEY, { method: "HEAD" });
        if (latest.ok && latest.headers.get("etag") === pending.etag) {
          const gone = await r2Fetch(COMPLETION_REBUILD_KEY, { method: "DELETE", headers: { "if-match": pending.etag! } });
          if (!gone.ok && gone.status !== 404 && gone.status !== 412) throw new Error(`completion rebuild cleanup failed (${gone.status})`);
        }
      }
    }
    completionCached = null;
    if (missed) throw new Error("upload object unreadable; the uploads before it were saved");
    return { added: folded, remaining, trimmed, rebuilding: stillRebuilding };
  }

  /** The completion rollup. Cloud reads the cron's object; local folds the local uploads. */
  async function loadCompletion(): Promise<CompletionRead> {
    if (completionCached && Date.now() - completionCached.at < cacheMs) return completionCached.read;
    let read: CompletionRead;
    try {
      if (unavailable) throw new Error("Production storage is not configured");
      if (cloud) {
        const stored = await readCompletionSnapshot(COMPLETION_KEY);
        if (!stored?.snapshot) throw new Error("completion rollup not built yet or unusable");
        read = { state: stored.snapshot.state, dataAsOf: validTime(stored.snapshot.generatedAt) };
      } else {
        const local = await readLocalPayloads();
        if (!local) throw new Error("local uploads unreadable");
        read = { state: foldCompletion(emptyCompletion(), completionUploads(local.payloads)), dataAsOf: now().toISOString() };
      }
    } catch {
      return { state: null, dataAsOf: null, unreachable: true };
    }
    completionCached = { at: Date.now(), read };
    return read;
  }

  async function readSnapshot(): Promise<Snapshot | null> {
    const read = await readSnapshotIfChanged();
    return read === "unchanged" ? null : read;
  }

  /** The snapshot, or "unchanged" when `etag` is given and still the object's: nothing is downloaded or parsed then. */
  async function readSnapshotIfChanged(etag?: string, cancel?: AbortSignal): Promise<Snapshot | null | "unchanged"> {
    // `cancel` ends the whole read (rawCorpus's per-read limit): each GET still keeps its own R2 limit beside it.
    const signal = () => cancelable(cancel);
    // Compression can turn the object's strong ETag into a weak response validator.
    const res = await r2Fetch(SNAPSHOT_KEY, { method: "GET", signal: signal(), headers: { "accept-encoding": "identity", ...(etag ? { "if-none-match": etag } : {}) } });
    if (etag && res.status === 304) return "unchanged";
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`snapshot read failed (${res.status})`);
    let parsed: Partial<Snapshot> & { format?: unknown; state?: Omit<CorpusState, "events"> };
    try {
      parsed = JSON.parse(await res.text()) as typeof parsed;
    } catch {
      throw new Error("snapshot is not JSON");
    }
    if (parsed.format === 2) {
      // The events come from the parts, one at a time, so no string larger than a part is ever held.
      if (!Array.isArray(parsed.parts) || !parsed.parts.every((k) => typeof k === "string" && k.startsWith(SNAPSHOT_PARTS_PREFIX)) ||
          typeof parsed.state !== "object" || parsed.state === null) throw new Error("snapshot part list is invalid");
      const events: CorpusState["events"] = [];
      for (const key of parsed.parts) {
        cancel?.throwIfAborted();
        const part = await r2Fetch(key, { method: "GET", signal: signal(), headers: { "accept-encoding": "identity" } });
        if (!part.ok) throw new Error(`snapshot part read failed (${part.status})`);
        let list: unknown;
        try { list = JSON.parse(await part.text()); } catch { throw new Error("snapshot part is not JSON"); }
        if (!Array.isArray(list)) throw new Error("snapshot part is not a list");
        for (const event of list) events.push(event as CorpusState["events"][number]);
      }
      parsed.corpusState = { ...parsed.state, events } as CorpusState;
    }
    // A snapshot with replay state carries its records there (writeSnapshot stores them once, as events), so the
    // records array is read, and required, only for a snapshot from before the replay state existed.
    const replayable = typeof parsed.corpusState === "object" && parsed.corpusState !== null;
    // A snapshot without a records array is unreadable, never an empty corpus.
    if (!replayable && !Array.isArray(parsed.records)) throw new Error("snapshot has no records array");
    return {
      corpusState: parsed.corpusState,
      conflictTombstones: parsed.conflictTombstones,
      seenUploadIds: parsed.seenUploadIds,
      etag: res.headers.get("etag") ?? undefined,
      parts: parsed.parts,
      retired: Array.isArray(parsed.retired) ? parsed.retired.filter((k) => typeof k === "string" && k.startsWith(SNAPSHOT_PARTS_PREFIX)) : undefined,
      epoch: typeof parsed.epoch === "string" ? parsed.epoch : undefined,
      generatedAt: parsed.generatedAt ?? "",
      uploads: typeof parsed.uploads === "number" ? parsed.uploads : 0,
      records: replayable ? [] : parseRecords(parsed.records ?? []).records,
      lastReceivedAt: parsed.lastReceivedAt ?? null,
      lastIds: Array.isArray(parsed.lastIds) ? parsed.lastIds : [],
    };
  }

  /** When the snapshot was written and its newest upload, from the part list alone: no event is read. */
  async function readSnapshotMark(): Promise<{ generatedAt: string; lastReceivedAt: string | null } | null> {
    const res = await r2Fetch(SNAPSHOT_KEY, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`snapshot read failed (${res.status})`);
    let parsed: Partial<Snapshot>;
    try { parsed = JSON.parse(await res.text()) as Partial<Snapshot>; } catch { throw new Error("snapshot is not JSON"); }
    return { generatedAt: parsed.generatedAt ?? "", lastReceivedAt: parsed.lastReceivedAt ?? null };
  }

  /**
   * When the snapshot was written, from its header alone: no snapshot part is read and no upload is listed.
   * The guild board's unfiltered page only needs this line, so it never pays for the whole corpus.
   */
  async function loadCorpusMark(): Promise<{ dataAsOf: string | null; unreachable: boolean }> {
    if (unavailable) return { dataAsOf: null, unreachable: true };
    // Local reads have no snapshot object; their corpus is read live, so its age is the read time.
    if (!cloud) return { dataAsOf: now().toISOString(), unreachable: false };
    try {
      const mark = await readSnapshotMark();
      return { dataAsOf: mark ? validTime(mark.generatedAt) : null, unreachable: false };
    } catch {
      return { dataAsOf: null, unreachable: true };
    }
  }

  /** One bounded index probe before any corpus replay. A successful run records its corpus generation. */
  async function snapshotWork(): Promise<{ idle: boolean; retryRollups: boolean; dataAsOf: string | null; settledWeek: string | null; heartbeatAt?: string | null }> {
    if (!cloud) throw new Error("snapshots need the cloud store");
    const snapshot = await readSnapshotMark();
    const filter = snapshot?.lastReceivedAt ? `&received_at=gt.${encodeURIComponent(snapshot.lastReceivedAt)}` : "";
    const res = await doFetch(rest(`uploads?select=id&limit=1${filter}`), { headers: restHeaders() });
    if (!res.ok) throw new Error(`upload index probe failed (${res.status})`);
    const rows = await res.json() as unknown[];
    const idle = snapshot !== null && rows.length === 0;
    let retryRollups = false;
    let settledWeek: string | null = null;
    let heartbeatAt: string | null = null;
    try {
      const run = await r2Fetch("cron/last-run.json", { method: "GET" });
      if (run.status === 404) {
        if (idle) retryRollups = true;
      } else if (run.ok) {
        const previous = await run.json() as { generatedAt?: string; dataAsOf?: string; completionPending?: boolean; settledWeek?: string };
        if (typeof previous.settledWeek === "string") settledWeek = previous.settledWeek;
        if (typeof previous.generatedAt === "string") heartbeatAt = previous.generatedAt;
        if (idle) retryRollups = previous.dataAsOf !== snapshot.generatedAt || previous.completionPending === true;
      } else if (idle) {
        throw new Error(`cron heartbeat read failed (${run.status})`);
      }
    } catch (err) {
      // A broken heartbeat must not block pending uploads; only the idle run, which reads it to decide the fold,
      // treats it as fatal (as it did before the settled week was stored there).
      if (idle) throw err;
    }
    // When the last heartbeat was written: with the fold on the stored-views job, a stale one means the job is not
    // folding, and the cron Worker folds itself (app/api/cron/snapshot/route.ts).
    return { idle, retryRollups, dataAsOf: snapshot?.generatedAt ?? null, settledWeek, heartbeatAt };
  }

  async function writeCronRun(completionPending: boolean, dataAsOf: string | null, settledWeek: string | null): Promise<void> {
    const res = await r2Fetch("cron/last-run.json", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ generatedAt: now().toISOString(), dataAsOf, completionPending, settledWeek }),
    });
    if (!res.ok) throw new Error(`cron heartbeat write failed (${res.status})`);
  }

  /** The last heartbeat writeCronRun wrote, or null before the first; the stored-views job reads its snapshot time. */
  async function readCronRun(): Promise<{ generatedAt: string | null; dataAsOf: string | null; completionPending: boolean } | null> {
    if (!cloud) throw new Error("the cron heartbeat needs the cloud store");
    const res = await r2Fetch("cron/last-run.json", { method: "GET" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`cron heartbeat read failed (${res.status})`);
    const beat = await res.json() as { generatedAt?: unknown; dataAsOf?: unknown; completionPending?: unknown };
    return {
      generatedAt: typeof beat.generatedAt === "string" ? beat.generatedAt : null,
      dataAsOf: typeof beat.dataAsOf === "string" ? beat.dataAsOf : null,
      completionPending: beat.completionPending === true,
    };
  }

  function stateOf(snapshot: Snapshot): CorpusState {
    const state = snapshot.corpusState;
    if (!state) {
      // The first recovery deployment used pipe-delimited conflict identities.
      // Migrate unambiguous keys; refuse ambiguous ones instead of resurrecting data.
      const conflicts = (snapshot.conflictTombstones ?? []).map(key => {
        const parts = typeof key === "string" ? key.split("|") : [];
        if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error("Legacy conflicts need a reviewed migration");
        return JSON.stringify(parts);
      });
      return mergeCorpus({ version: 1, events: [], conflicts, legacyRecords: 0 }, snapshot.records);
    }
    if (state.version !== 1 || !Array.isArray(state.events) || !Array.isArray(state.conflicts) ||
        !state.conflicts.every((k) => typeof k === "string") || !Number.isSafeInteger(state.legacyRecords) || state.legacyRecords < 0) {
      throw new Error("snapshot replay state is invalid");
    }
    const start: CorpusState = { version: 1, events: [], conflicts: state.conflicts, legacyRecords: state.legacyRecords };
    const batches = state.events.map((event) => {
      if (!event?.record || !event.record.eventId || !Array.isArray(event.grants)) throw new Error("snapshot event is invalid");
      return { raw: [event.record], grants: grantsOf({ publicationGrants: event.grants }) };
    });
    return mergeCorpusBatches(start, batches);
  }

  async function readCloud(last: RawCorpus | null, cancel?: AbortSignal, snapshotOnly = false): Promise<RawCorpus> {
    const snapshot = await readSnapshotIfChanged(last?.etag, cancel);
    cancel?.throwIfAborted();
    // Unchanged: the same state object, so the public records and every rollup kept for it stay valid.
    if (snapshot === "unchanged") return last!;
    if (snapshot) return { uploads: snapshot.uploads, state: stateOf(snapshot), dataAsOf: validTime(snapshot.generatedAt), etag: snapshot.etag };
    if (snapshotOnly) throw new Error("the snapshot is not there");
    const readAt = now().toISOString();
    const keys = (await listIndex(undefined, undefined, Infinity, cancel)).map((r) => r.object_key);
    const read = await readObjects(keys, undefined, cancel);
    cancel?.throwIfAborted();
    if (read.missed) throw new Error("upload object unreadable");
    return { uploads: keys.length, state: read.state, dataAsOf: readAt };
  }

  /**
   * Extend the snapshot with uploads newer than its last one (cron). `rebuild` starts from empty,
   * which is how a deleted upload leaves the snapshot.
   */
  async function writeSnapshot(opts: { rebuild?: boolean } = {}): Promise<{ uploads: number; added: number; dataAsOf: string }> {
    if (!cloud) throw new Error("snapshots need the cloud store");
    const current = await readSnapshot();
    if (current && !current.etag) throw new Error("snapshot has no ETag: cannot safely update it");
    if (current?.etag?.startsWith("W/")) throw new Error("snapshot has a weak ETag: cannot safely update it");
    const etag = current?.etag;
    const prev = opts.rebuild ? null : current;
    const seen = prev?.seenUploadIds ? new Set(prev.seenUploadIds) : null;
    const rows = await listIndex(seen ? undefined : prev?.lastReceivedAt ?? undefined);
    const fresh = rows.filter((r) => seen ? !seen.has(r.id) : !(prev && r.received_at === prev.lastReceivedAt && prev.lastIds.includes(r.id)));
    // Rebuilds preserve known conflict tombstones, including after a raw file is removed.
    let start: CorpusState | undefined = prev ? stateOf(prev) : current
      ? { ...mergeCorpus(undefined, []), conflicts: stateOf(current).conflicts } : undefined;
    // The parsed snapshot's events were replayed into `start`; nothing reads them again. Releasing them here keeps the
    // old file's objects, the replayed copy and the merged copy from all being in memory while the new uploads are read.
    if (current) { current.corpusState = undefined; current.records = []; }
    const read = await readObjects(fresh.map((r) => r.object_key), start);
    start = undefined;
    if (read.missed) throw new Error("upload object unreadable");
    const lastReceivedAt = rows.length > 0 ? rows[rows.length - 1].received_at : prev?.lastReceivedAt ?? null;
    const lastIds = rows.length > 0 ? rows.filter((r) => r.received_at === lastReceivedAt).map((r) => r.id) : prev?.lastIds ?? [];
    const generatedAt = now().toISOString();
    const uploads = (prev?.uploads ?? 0) + fresh.length;
    // The events go to a new folder of parts first; the part list below is the only object written conditionally,
    // so a reader sees the old list and its parts or the new list and its parts, never a mix.
    const folder = snapshotPartsFolder(generatedAt);
    const parts: string[] = [];
    const dropParts = (keys: readonly string[]) => Promise.all(keys.map((key) =>
      r2Fetch(key, { method: "DELETE" }).then((r) => r.body?.cancel()).catch((err) => console.error("snapshot part cleanup failed", key, err))));
    try {
      for (const part of snapshotParts(read.state.events)) {
        const key = `${folder}${parts.length}.json`;
        const res = await r2Fetch(key, { method: "PUT", body: part, headers: { "content-type": "application/json" } });
        if (!res.ok) throw new Error(`snapshot part write failed (${res.status})`);
        parts.push(key);
      }
    } catch (err) {
      await dropParts(parts);
      throw err;
    }
    const { events: _events, ...state } = read.state;
    const epoch = prev ? prev.epoch : crypto.randomUUID();
    const body = JSON.stringify({
      // Format 2 has no `records` and no `corpusState`, so a reader from before the parts refuses it (no records
      // array) rather than reading an empty corpus.
      format: 2,
      generatedAt,
      uploads,
      state,
      parts,
      // The previous write's parts stay for readers that listed them; the write after this one deletes them.
      retired: current?.parts ?? [],
      epoch,
      // A legacy watermark query covers only a suffix of the index. Stay in that
      // mode until a full rebuild supplies the complete upload inventory.
      seenUploadIds: seen || !prev ? [...new Set([...(prev?.seenUploadIds ?? []), ...rows.map((r) => r.id)])].sort() : undefined,
      lastReceivedAt,
      lastIds,
    });
    const put = await r2Fetch(SNAPSHOT_KEY, {
      method: "PUT",
      body,
      // R2 supports conditional PutObject; a race fails instead of losing tombstones.
      // https://developers.cloudflare.com/r2/api/s3/api/
      headers: { "content-type": "application/json", ...(current ? { "if-match": etag! } : { "if-none-match": "*" }) },
    });
    if (!put.ok) {
      await dropParts(parts);
      throw new Error(`snapshot write failed (${put.status})`);
    }
    if (current?.retired?.length) await dropParts(current.retired);
    // The state just written is what a read of the file would replay, so the corpus the rollups read next is this one,
    // not the file downloaded and parsed again (a second whole copy, and another read of the same R2 object).
    corpusKept.set({ value: { uploads, state: read.state, dataAsOf: validTime(generatedAt), etag: put.headers.get("etag") ?? undefined } });
    completionCached = null; censusCached = null;
    return { uploads, added: fresh.length, dataAsOf: generatedAt };
  }

  /**
   * One corpus per instance, kept `cacheMs`. Each request reads on its own (`share: false`, release.ts says why), but
   * an expired copy is re-read with its ETag, so an unchanged snapshot is neither downloaded nor parsed again.
   */
  const corpusKept = keep<RawCorpus, { cancel: AbortSignal; snapshotOnly: boolean } | undefined>(async (read, last) => {
    const corpus = cloud ? await readCloud(last?.value ?? null, read?.cancel, read?.snapshotOnly) : await readLocal();
    if (corpus.unreachable) throw new Error("corpus unreachable");
    return { value: corpus };
  }, { ttlMs: cacheMs, share: false });

  /**
   * The corpus read gate. Each parsed corpus is tens of MB, so an instance runs at most `corpusReadSlots` reads at once
   * (#2123): requests reading at the same time after a deploy ran it out of memory. Each read has its own limit,
   * corpusWaitMs: then it is aborted (its R2 GETs stop) and its slot is free again, so a read whose request was canceled,
   * which never settles, holds the slot only that long. Requests never start a read past the cap: they join the read
   * for what they need, answer from a held copy, or wait for a slot within their own budget.
   */
  const corpusReadSlots = Math.max(1, opts.corpusReadSlots ?? CORPUS_READ_SLOTS);
  let corpusReadsRunning = 0;
  const signalled = () => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r; }); return { promise, resolve }; };
  let slotFreed = signalled();
  /**
   * Reads other requests join (see rawCorpus): "cold" for an instance that holds no copy yet, and one per stamp for a
   * held copy known to be older than that stamp. An entry leaves when its read settles or reaches its limit.
   */
  const joinable = new Map<string, { since: number; promise: Promise<RawCorpus> }>();

  /** `promise`'s value, or null when it fails or has not settled within `ms` (a read whose request was canceled never does). */
  async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([promise.catch(() => null), new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, ms)); })]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Start one corpus read in a free slot. The promise rejects when the read fails or reaches its limit. */
  function startCorpusRead(key: string | null, reload: boolean, snapshotOnly: boolean): Promise<RawCorpus> {
    corpusReadsRunning++;
    const controller = new AbortController();
    const since = Date.now();
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (key && joinable.get(key) === run) joinable.delete(key);
      corpusReadsRunning--;
      const freed = slotFreed;
      slotFreed = signalled();
      freed.resolve();
    };
    const limit = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true }));
    limit.catch(() => {});
    const timer = setTimeout(() => { controller.abort(new Error("corpus read timed out")); end(); }, corpusWaitMs);
    const how = { cancel: controller.signal, snapshotOnly };
    const read = reload ? corpusKept.reload(how) : corpusKept.get(how);
    const promise = Promise.race([read, limit]);
    const run = { since, promise };
    if (key) joinable.set(key, run);
    read.then(end, end);
    return promise;
  }

  /**
   * `expect`: the snapshot's current strong ETag, when the caller already read it (loadCorpusStamp). A kept copy with
   * another tag is known to be out of date, so it is read again at once (with its ETag), fresh or not, and is never
   * answered while another request refreshes: the caller must not serve an older snapshot than the stamp it read (#1919).
   * Each caller has a fixed budget, 3 x corpusWaitMs, to wait on other requests' reads and for a slot; a read it starts
   * itself is bounded by that read's own limit. Past the budget it fails (an unreachable corpus) rather than read past
   * the cap: a few late answers are cheaper than an instance out of memory, which fails every request on it.
   */
  async function rawCorpus(expect?: string | null, snapshotOnly = false): Promise<RawCorpus> {
    const until = Date.now() + 3 * corpusWaitMs;
    const behind = (kept: { value: RawCorpus } | null) => !!expect && !!kept && strongTag(kept.value.etag) !== expect;
    for (;;) {
      const fresh = corpusKept.fresh();
      if (fresh && !behind(fresh)) return fresh.value;
      const last = corpusKept.last();
      // An expired copy that is not behind this caller's stamp answers while another read runs, instead of a second one.
      if (last && !behind(last) && corpusReadsRunning > 0) return last.value;
      // No copy held yet (a new instance, as after a deploy), or one older than this caller's stamp: the requests that
      // need the same read share it, as pages share the market rollup's read (loadMarket).
      const key = !last ? "cold" : behind(last) ? `stamp:${expect}` : null;
      const current = key ? joinable.get(key) : undefined;
      const left = until - Date.now();
      if (current && Date.now() - current.since < corpusWaitMs) {
        if (left <= 0) break;
        const shared = await within(current.promise, Math.min(left, current.since + corpusWaitMs - Date.now()));
        // A stamp read answers its waiters whatever it found, as a caller's own read would. A cold read older than this
        // caller's stamp is held now, so the next pass joins or starts the stamp read.
        if (shared && (key !== "cold" || !(expect && strongTag(shared.etag) !== expect))) return shared;
        continue;
      }
      if (corpusReadsRunning < corpusReadSlots) return startCorpusRead(key, behind(last), snapshotOnly);
      // Every slot is taken by a read this caller cannot use: wait for one to end, within the budget.
      if (left <= 0) break;
      await within(slotFreed.promise, left);
    }
    throw new Error("corpus reads busy");
  }

  /** The public records of one state, built once for it; the publication hook decides its own reuse. */
  let publicOf: { state: CorpusState; records: IntakeRecord[] } | null = null;

  async function loadCorpus(): Promise<Corpus> {
    return (await loadCorpusTagged()).corpus;
  }

  /**
   * The public corpus and the strong ETag of the snapshot it was read from. `tag` is null for a live read (no
   * snapshot), a local store, a weak ETag or a failed read, so nothing can be filed under a state it was not built from.
   * `expect` (the stamp the caller read) makes a kept copy with another tag be read again first. With `snapshotOnly`, a
   * snapshot that is not there is a failed read: the corpus is never built from the raw uploads instead.
   */
  async function loadCorpusTagged(expect?: string | null, snapshotOnly = false): Promise<{ corpus: Corpus; tag: string | null }> {
    try {
      if (unavailable) throw new Error("Production storage is not configured");
      const corpus = await rawCorpus(expect, snapshotOnly);
      let records: IntakeRecord[];
      if (opts.publication) records = await opts.publication(corpus.state);
      else {
        if (publicOf?.state !== corpus.state) publicOf = { state: corpus.state, records: publicRecords(corpus.state) };
        records = publicOf.records;
      }
      return {
        corpus: {
          uploads: corpus.uploads,
          records,
          ...(corpus.state.legacyRecords ? { legacyRecords: corpus.state.legacyRecords } : {}),
          dataAsOf: corpus.dataAsOf,
        },
        tag: strongTag(corpus.etag),
      };
    } catch {
      return { corpus: { uploads: 0, records: [], unreachable: true }, tag: null };
    }
  }

  /**
   * The snapshot's current strong ETag, from a HEAD request: no part list or event is read. Null with no snapshot,
   * a local store, a weak ETag or a failed request. It names the corpus state without loading it (#1919).
   */
  async function loadCorpusStamp(): Promise<string | null> {
    if (unavailable || !cloud) return null;
    try {
      const res = await r2Fetch(SNAPSHOT_KEY, { method: "HEAD", headers: { "accept-encoding": "identity" } });
      await res.body?.cancel();
      return res.ok ? strongTag(res.headers.get("etag") ?? undefined) : null;
    } catch {
      return null;
    }
  }

  /**
   * The snapshot's rebuild marker (`epoch`, null when it has none) and its strong ETag, from the part list alone: no
   * event is read. Throws when there is no snapshot or it cannot be read, so that never looks like a missing marker.
   */
  async function loadCorpusEpoch(): Promise<{ tag: string | null; epoch: string | null }> {
    if (unavailable || !cloud) throw new Error("the snapshot marker needs the cloud store");
    const res = await r2Fetch(SNAPSHOT_KEY, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (!res.ok) throw new Error(`snapshot marker read failed (${res.status})`);
    let parsed: Partial<Snapshot> | null;
    try { parsed = JSON.parse(await res.text()) as Partial<Snapshot> | null; } catch { throw new Error("snapshot is not JSON"); }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("snapshot is not an object");
    return { tag: strongTag(res.headers.get("etag") ?? undefined), epoch: typeof parsed.epoch === "string" ? parsed.epoch : null };
  }

  async function putWaitlist(entry: WaitlistEntry): Promise<boolean> {
    if (unavailable) return false;
    if (!cloud) {
      try {
        await mkdir(opts.localDir, { recursive: true });
        const file = join(opts.localDir, "waitlist.json");
        let list: WaitlistEntry[] = [];
        try {
          const parsed = JSON.parse(await readFile(file, "utf8"));
          if (Array.isArray(parsed)) list = parsed;
        } catch {
          list = [];
        }
        if (!list.some((e) => e.email === entry.email && e.toolSlug === entry.toolSlug)) {
          list.push(entry);
          await writeFile(file, JSON.stringify(list, null, 2));
        }
        return true;
      } catch {
        return false;
      }
    }
    try {
      const res = await doFetch(rest("waitlist"), {
        method: "POST",
        headers: restHeaders({ prefer: "resolution=ignore-duplicates,return=minimal" }),
        body: JSON.stringify({ email: entry.email, tool_slug: entry.toolSlug, created_at: entry.ts }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function snapshotHealth(): Promise<SnapshotHealth> {
    const unknown = { updatedAt: null, ageSeconds: null };
    if (unavailable) return { status: "unavailable", ...unknown };
    if (!cloud) return { status: "local", ...unknown };
    try {
      // Cron freshness is independent of the last real corpus change.
      const res = await r2Fetch("cron/last-run.json", { method: "GET", signal: AbortSignal.timeout(10_000) });
      if (res.status === 404) return { status: "missing", ...unknown };
      if (!res.ok) return { status: "unavailable", ...unknown };
      const heartbeat = await res.json() as { generatedAt?: string };
      const modified = Date.parse(heartbeat.generatedAt ?? "");
      const age = now().getTime() - modified;
      if (!Number.isFinite(age) || age < -30_000) return { status: "unavailable", ...unknown };
      return { status: age > 30 * 60_000 ? "stale" : "fresh", updatedAt: new Date(modified).toISOString(), ageSeconds: Math.max(0, Math.floor(age / 1000)) };
    } catch { return { status: "unavailable", ...unknown }; }
  }

  /** Every key under `prefix`, through R2's S3 listing, a page of 1000 at a time. */
  async function listKeys(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let token: string | null = null;
    do {
      const query = `?list-type=2&prefix=${encodeURIComponent(prefix)}${token ? `&continuation-token=${encodeURIComponent(token)}` : ""}`;
      const res = await r2Fetch(query, { method: "GET" });
      if (!res.ok) throw new Error(`listing ${prefix} failed (${res.status})`);
      const xml = await res.text();
      for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(m[1].replace(/&amp;/g, "&"));
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null : null;
    } while (token);
    return keys;
  }

  /**
   * Delete the part folders no snapshot names (#1354). A run that wrote its parts and then ran out of memory before
   * writing the part list left them behind, 30 to 40 MB each, four of them by 2026-11-22. The folders the current list
   * names in `parts` or `retired` stay, and so does any folder younger than `minAgeMs`, whose write may be under way, or
   * whose name carries no time. Without a part list nothing is deleted.
   */
  async function sweepSnapshotParts(minAgeMs = 60 * 60_000): Promise<{ folders: number; objects: number }> {
    if (!cloud) throw new Error("snapshots need the cloud store");
    const res = await r2Fetch(SNAPSHOT_KEY, { method: "GET", headers: { "accept-encoding": "identity" } });
    if (!res.ok) throw new Error(`snapshot read failed (${res.status})`);
    const mark = JSON.parse(await res.text()) as { parts?: unknown; retired?: unknown };
    if (!Array.isArray(mark.parts) || mark.parts.length === 0) return { folders: 0, objects: 0 };
    const folderOf = (key: string) => key.slice(0, key.indexOf("/", SNAPSHOT_PARTS_PREFIX.length) + 1);
    const keep = new Set([mark.parts, mark.retired].flatMap((l) => Array.isArray(l) ? l : [])
      .filter((k): k is string => typeof k === "string" && k.startsWith(SNAPSHOT_PARTS_PREFIX)).map(folderOf));
    const cutoff = now().getTime() - minAgeMs;
    const folderTime = (folder: string) => {
      const m = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-[^/]+\/$/.exec(folder);
      return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]) : null;
    };
    const doomed = (await listKeys(SNAPSHOT_PARTS_PREFIX)).filter((key) => {
      const folder = folderOf(key);
      const at = folderTime(folder);
      return folder.length > SNAPSHOT_PARTS_PREFIX.length && !keep.has(folder) && at !== null && at < cutoff;
    });
    for (const key of doomed) {
      const gone = await r2Fetch(key, { method: "DELETE" });
      if (!gone.ok && gone.status !== 404) throw new Error(`snapshot part delete failed (${gone.status})`);
      await gone.body?.cancel();
    }
    return { folders: new Set(doomed.map(folderOf)).size, objects: doomed.length };
  }

  /**
   * Drop every read this instance keeps: the corpus, the market, the completion and census rollups. The snapshot cron
   * calls it between its steps; each kept copy is tens of MB that would otherwise sit beside the next step (#1354).
   */
  function forgetReads(): void {
    corpusKept.forget(); publicOf = null; joinable.clear();
    marketCached = null; marketRead = null;
    completionCached = null; censusCached = null;
  }

  return { putUpload, loadCorpus, loadCorpusTagged, loadCorpusStamp, loadCorpusEpoch, loadCorpusMark, putWaitlist, snapshotWork, writeCronRun, readCronRun, writeSnapshot, sweepSnapshotParts, snapshotHealth, writeMarket, loadMarket, writeCompletion, loadCompletion, writeCensus, loadCensus, loadCensusTime, installCensus, forgetReads };
}

/** The store the routes and pages use. */
const configuredCloud = cloudConfig();
const localDir = join(process.cwd(), "data");
export const sharingStore = createSharingStore({ cloud: configuredCloud, localDir });
export const uploadStore = createUploadStore({ cloud: configuredCloud, localDir, publication: sharingStore.publish });
