import { AwsClient } from "aws4fetch";
import { censusFromRows, type CensusView } from "@kb/census";
import { STAMP, stampOf, storedViewNeedsWrite } from "./stored-view-freshness";
import type { CensusRead, R2Config } from "./upload-store";

/**
 * The census counts /census and the MCP census answer show (kb/src/census.ts censusFromRows), stored by the
 * stored-views job as one small file, like the ranking weeks (lib/ranking-weeks-store.ts). Today both still read every
 * stored census row to work these counts out; they move to this file in the next change, once the job has written the
 * first one (#2177). The counts are worked out from the same rows with the same function, as of the census's own time.
 * Counts only: no character key, install id, address hash, event id, server id or realm.
 */

export const CENSUS_VIEW_KEY = "snapshots/census-view.json";
/** The file's shape in its stamp. A file of another revision is not read, and the next job run rewrites it. */
export const CENSUS_VIEW_REVISION = "census-1";

export interface CensusViewFile { version: 1; revision: string; dataAsOf: string; view: CensusView }
export type StoredCensusView = Pick<CensusViewFile, "dataAsOf" | "view">;

type Shape = Record<string, unknown>;
const isObject = (v: unknown): v is Shape => typeof v === "object" && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const isWhole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
/** A published count: a whole number, or null while hidden. A missing one is not a hidden one. */
const isCount = (v: unknown) => v === null || isWhole(v);
/** A non-empty list of counts, each named by the given text fields. */
const isCounts = (v: unknown, ...names: string[]) => Array.isArray(v) && v.length > 0
  && v.every((c) => isObject(c) && names.every((n) => typeof c[n] === "string") && isCount(c.count));
const isWindow = (v: unknown, id: string) => isObject(v) && v.id === id && isTime(v.from) && isTime(v.to) && typeof v.collecting === "boolean"
  && isCount(v.characters) && isWhole(v.installs) && isObject(v.bias) && isCount(v.bias.own) && isCount(v.bias.seen)
  && isCounts(v.factions, "faction") && isCounts(v.races, "faction", "race") && isCounts(v.classes, "class")
  && isCounts(v.raceClass, "faction", "race", "class") && isCounts(v.levels, "band");
const isView = (v: unknown) => isObject(v) && isObject(v.scope) && typeof v.scope.id === "string" && typeof v.scope.label === "string"
  && isTime(v.asOf) && isTime(v.launch) && typeof v.launched === "boolean" && typeof v.trusted === "boolean"
  && isObject(v.rule) && ["minCharacters", "minInstalls", "minReporters", "roundTo"].every((n) => isWhole((v.rule as Shape)[n]))
  && isObject(v.windows) && isWindow(v.windows.week, "week") && isWindow(v.windows.launch, "launch")
  // Empty before launch.
  && Array.isArray(v.trend) && (v.trend.length === 0 || isCounts(v.trend, "day"));

/** The file as read, or null for text that is not the file or is of another revision. Never throws. */
export function parseCensusView(text: string): StoredCensusView | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || raw.version !== 1 || raw.revision !== CENSUS_VIEW_REVISION || !isTime(raw.dataAsOf) || !isView(raw.view)) return null;
  return { dataAsOf: raw.dataAsOf, view: raw.view as unknown as CensusView };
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
