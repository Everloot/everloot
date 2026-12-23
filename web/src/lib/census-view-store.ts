import { AwsClient } from "aws4fetch";
import { censusFromRows, type CensusView, type CensusWindow } from "@kb/census";
import { keep } from "./kept";
import { STAMP, stampOf, storedViewNeedsWrite } from "./stored-view-freshness";
import type { CensusRead, R2Config } from "./upload-store";

/**
 * The census counts /census and the MCP census answer show (kb/src/census.ts censusFromRows), stored by the
 * stored-views job as one small file, like the ranking weeks (lib/ranking-weeks-store.ts). Both read only this file:
 * they used to read every stored census row to work these counts out (#2177). The counts are worked out from the same
 * rows with the same function, as of the census's own time. Without the file the census is unavailable: unlike the
 * ranking weeks, nothing falls back to the rows.
 * Counts only: no character key, install id, address hash, event id, server id or realm.
 */

export const CENSUS_VIEW_KEY = "snapshots/census-view.json";
/**
 * The file's shape in its stamp. A file of another revision is not read, and the next job run rewrites it. Raise it with
 * any change to the shape or to the factions, races, classes or level bands counted: a test holds the two together.
 */
export const CENSUS_VIEW_REVISION = "census-1";
const KEEP_MS = 5 * 60_000;
const RETRY_MS = 60_000;
/** The longest a page waits for the file, its headers and its body together: it is small, and past this the store is down. */
const READ_MS = 5_000;

export interface CensusViewFile { version: 1; revision: string; dataAsOf: string; view: CensusView }
export type StoredCensusView = Pick<CensusViewFile, "dataAsOf" | "view">;

type Shape = Record<string, unknown>;
const isObject = (v: unknown): v is Shape => typeof v === "object" && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const isWhole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
/** A published count: a whole number, or null while hidden. A missing one is not a hidden one. */
const isCount = (v: unknown) => v === null || isWhole(v);
/** The list `empty` holds, name for name in the same order, each with a count: none missing, none twice, none unknown. */
const isCounts = (v: unknown, empty: readonly object[]) => Array.isArray(v) && v.length === empty.length
  && empty.every((e, i) => isObject(v[i]) && Object.entries(e).every(([name, value]) => name === "count" ? isCount(v[i].count) : v[i][name] === value));
const isWindow = (v: unknown, empty: CensusWindow) => isObject(v) && v.id === empty.id && isTime(v.from) && isTime(v.to) && typeof v.collecting === "boolean"
  && isCount(v.characters) && isWhole(v.installs) && isObject(v.bias) && isCount(v.bias.own) && isCount(v.bias.seen)
  && isCounts(v.factions, empty.factions) && isCounts(v.races, empty.races) && isCounts(v.classes, empty.classes)
  && isCounts(v.raceClass, empty.raceClass) && isCounts(v.levels, empty.levels);
/** `empty` is the census of no rows as of the same time: every name the counts must have, days included. */
const hasAllCounts = (v: Shape, empty: CensusView) => v.launched === empty.launched && isObject(v.windows)
  && isWindow(v.windows.week, empty.windows.week) && isWindow(v.windows.launch, empty.windows.launch) && isCounts(v.trend, empty.trend);
const isView = (v: unknown) => isObject(v) && isObject(v.scope) && typeof v.scope.id === "string" && typeof v.scope.label === "string"
  && isTime(v.asOf) && isTime(v.launch) && typeof v.trusted === "boolean"
  && isObject(v.rule) && ["minCharacters", "minInstalls", "minReporters", "roundTo"].every((n) => isWhole((v.rule as Shape)[n]))
  && hasAllCounts(v, censusFromRows([], v.asOf, v.launch));

/** The file as read, or null for text that is not the file or is of another revision. Never throws. */
export function parseCensusView(text: string): StoredCensusView | null {
  try {
    const raw: unknown = JSON.parse(text);
    if (!isObject(raw) || raw.version !== 1 || raw.revision !== CENSUS_VIEW_REVISION || !isTime(raw.dataAsOf) || !isView(raw.view)) return null;
    return { dataAsOf: raw.dataAsOf, view: raw.view as unknown as CensusView };
  } catch { return null; }
}

/** The uploads bucket's settings, read here rather than through upload-store so a page that mocks the store still renders. */
function r2FromEnv(env: Record<string, string | undefined> = process.env): R2Config | null {
  const c = { r2AccountId: env.R2_ACCOUNT_ID?.trim(), r2AccessKeyId: env.R2_ACCESS_KEY_ID?.trim(), r2SecretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim(), r2Bucket: env.R2_BUCKET?.trim() };
  return Object.values(c).every(Boolean) ? (c as R2Config) : null;
}
const r2Url = (cloud: R2Config) => `https://${cloud.r2AccountId}.r2.cloudflarestorage.com/${cloud.r2Bucket}/${CENSUS_VIEW_KEY}`;
const r2 = (cloud: R2Config) => new AwsClient({ accessKeyId: cloud.r2AccessKeyId, secretAccessKey: cloud.r2SecretAccessKey, service: "s3", region: "auto" });

/**
 * The job's write: the counts as of the census's own time, rewritten whenever the census has moved on. `time` answers
 * that time without the rows, so a file that is current costs no row read; null (not known) reads them. A census it
 * cannot read, counts the reader would refuse, and a failed write all throw and leave the last file in place.
 */
export async function writeCensusView(deps: {
  census: () => Promise<CensusRead>; time?: () => Promise<string | null>; cloud?: R2Config | null; fetch?: typeof fetch;
}): Promise<{ written: boolean; bytes?: number }> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) throw new Error("the stored census counts need the cloud store");
  const doFetch = deps.fetch ?? fetch;
  const needsWrite = (at: string) => storedViewNeedsWrite(r2(cloud), r2Url(cloud), at, doFetch, CENSUS_VIEW_REVISION);
  const at = await deps.time?.() ?? null;
  if (at !== null && !await needsWrite(at)) return { written: false };
  const { rows, dataAsOf, unreachable } = await deps.census();
  if (unreachable || dataAsOf === null) throw new Error("census unreachable");
  if (dataAsOf !== at && !await needsWrite(dataAsOf)) return { written: false };
  const body = JSON.stringify({ version: 1, revision: CENSUS_VIEW_REVISION, dataAsOf, view: censusFromRows(rows, dataAsOf) } satisfies CensusViewFile);
  if (!parseCensusView(body)) throw new Error("census counts are not in the stored shape");
  const put = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "PUT", body, headers: { "content-type": "application/json", [STAMP]: stampOf(dataAsOf, CENSUS_VIEW_REVISION) } }));
  if (!put.ok) throw new Error(`census counts write failed (${put.status})`);
  return { written: true, bytes: new TextEncoder().encode(body).length };
}

type Read = { file: StoredCensusView | null; etag?: string };

/**
 * The file, kept KEEP_MS per server instance; a re-read sends its ETag. While the store is down, or slower than READ_MS,
 * the last file read stands. A file that is missing or not whole is no file, even after a good one. Each of these is read again after a minute.
 */
const stored = keep<Read, { cloud: R2Config; fetch: typeof fetch }>(async ({ cloud, fetch: doFetch }, kept) => {
  const last = kept?.value.file ? kept.value : null;
  const down = { value: last ?? { file: null }, keepMs: RETRY_MS };
  try {
    const signed = await r2(cloud).sign(r2Url(cloud), { method: "GET", headers: { "accept-encoding": "identity", ...(last?.etag ? { "if-none-match": last.etag } : {}) } });
    // One signal for the whole read: it also stops a body that stalls after its headers came.
    const res = await doFetch(signed, { signal: AbortSignal.timeout(READ_MS) });
    if (res.status === 304 && last) return { value: last };
    if (!res.ok && res.status !== 404) return down;
    const file = res.ok ? parseCensusView(await res.text()) : null;
    return file ? { value: { file, etag: res.headers.get("etag") ?? undefined } } : { value: { file: null }, keepMs: RETRY_MS };
  } catch { return down; }
}, { ttlMs: KEEP_MS });

/**
 * The stored counts. `file` is null when they cannot be read: the census is then unavailable. Null instead of an answer
 * means there are no cloud settings, so there is no stored file to look for (local development). Never throws.
 */
export async function loadStoredCensusView(deps: { cloud?: R2Config | null; fetch?: typeof fetch; now?: () => number } = {}): Promise<{ file: StoredCensusView | null } | null> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) return null;
  const { file } = await stored.get({ cloud, fetch: deps.fetch ?? fetch }, (deps.now ?? Date.now)());
  return { file };
}

/** For tests: forget the kept file. */
export const forgetStoredCensusView = () => stored.forget();
