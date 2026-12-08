import { creatureHeat, CreatureHeatSchema, heatRowsFromRecords, isPublishedHeat, type CreatureHeat } from "@kb/creature-heat";
import { AwsClient } from "aws4fetch";
import { keep } from "./kept";
import { STAMP, stampOf, storedViewNeedsWrite } from "./stored-view-freshness";
import type { R2Config } from "./upload-store";
import { WORLD_MAP } from "./world-map";

/**
 * Where players met each creature (#1838, kb/src/creature-heat.ts), stored by the stored-views job from the corpus
 * as a static file beside the other views. Only open-world zones the world map draws are kept: there are no
 * positions inside instances, and no instance map is drawn. The pages only read this file. With no file, or one that
 * cannot be read, a page shows no heat layer; nothing is worked out on a request.
 */

export const CREATURE_HEAT_KEY = "snapshots/creature-heat.json";
/** The file's shape in its stamp. Change it when the file changes shape, so the next job run rewrites it. */
export const CREATURE_HEAT_REVISION = "heat-1";
/**
 * The size past which the job logs an alert. The file holds only published cells; well past this means far more
 * coverage than expected, or reports worth a look.
 */
export const CREATURE_HEAT_ALERT_BYTES = 4 * 1024 * 1024;
const KEEP_MS = 5 * 60_000;
const RETRY_MS = 60_000;

export interface CreatureHeatFile { version: 1; revision: string; dataAsOf: string | null; heat: CreatureHeat[] }
/** The file as the pages read it: each creature's grids, by creature id. */
export interface CreatureHeatView { dataAsOf: string | null; byNpc: Map<number, CreatureHeat[]> }

const OPEN_WORLD = new Set(WORLD_MAP.zones.map((z) => z.uiMapId));

/** The file from the corpus as it stands: anonymous positions only, each grid on an open-world zone. */
export function buildCreatureHeat(corpus: { records: readonly unknown[]; dataAsOf?: string | null }): CreatureHeatFile {
  const heat = creatureHeat(heatRowsFromRecords(corpus.records).filter((r) => OPEN_WORLD.has(r.mapId)));
  return { version: 1, revision: CREATURE_HEAT_REVISION, dataAsOf: corpus.dataAsOf ?? null, heat };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The file as read, or null for text that is not the file. Every grid must pass the strict published shape (the hand-written
 * check, a few times faster than the schema on a large file). Never throws.
 */
export function parseCreatureHeat(text: string): CreatureHeatView | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || raw.version !== 1 || (raw.dataAsOf !== null && typeof raw.dataAsOf !== "string") || !Array.isArray(raw.heat)) return null;
  const byNpc = new Map<number, CreatureHeat[]>();
  for (const item of raw.heat) {
    if (!isPublishedHeat(item)) return null;
    byNpc.set(item.npcId, [...(byNpc.get(item.npcId) ?? []), item]);
  }
  return { dataAsOf: raw.dataAsOf as string | null, byNpc };
}

/** The uploads bucket's settings, read here rather than through upload-store so a page that mocks the store still renders. */
function r2FromEnv(env: Record<string, string | undefined> = process.env): R2Config | null {
  const c = { r2AccountId: env.R2_ACCOUNT_ID?.trim(), r2AccessKeyId: env.R2_ACCESS_KEY_ID?.trim(), r2SecretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim(), r2Bucket: env.R2_BUCKET?.trim() };
  return Object.values(c).every(Boolean) ? (c as R2Config) : null;
}
const r2Url = (cloud: R2Config) => `https://${cloud.r2AccountId}.r2.cloudflarestorage.com/${cloud.r2Bucket}/${CREATURE_HEAT_KEY}`;
const r2 = (cloud: R2Config) => new AwsClient({ accessKeyId: cloud.r2AccessKeyId, secretAccessKey: cloud.r2SecretAccessKey, service: "s3", region: "auto" });

/**
 * The job's write, whenever the run added uploads, rebuilt, or finds the file missing or stamped for another snapshot
 * or revision. Returns the file's size and how many grids and cells it holds, for the run's log; a file past
 * CREATURE_HEAT_ALERT_BYTES is still written, and logged as an error so the job's log shows it.
 */
export async function writeCreatureHeat(opts: { added: number; rebuild?: boolean; dataAsOf: string | null }, deps: {
  cloud?: R2Config | null; fetch?: typeof fetch; build: () => Promise<CreatureHeatFile>;
}): Promise<{ written: boolean; bytes?: number; grids?: number; cells?: number; oversize?: boolean }> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) throw new Error("the stored creature heat needs the cloud store");
  const doFetch = deps.fetch ?? fetch;
  if (opts.added <= 0 && !opts.rebuild && !await storedViewNeedsWrite(r2(cloud), r2Url(cloud), opts.dataAsOf, doFetch, CREATURE_HEAT_REVISION)) return { written: false };
  const file = await deps.build();
  // The privacy gate before anything is published: every grid passes the strict schema, or nothing is written.
  const bad = file.heat.findIndex((h) => !CreatureHeatSchema.safeParse(h).success);
  if (bad >= 0) throw new Error(`creature heat grid ${bad} fails the published shape; not written`);
  const body = JSON.stringify(file);
  const bytes = new TextEncoder().encode(body).length;
  const put = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "PUT", body, headers: { "content-type": "application/json", [STAMP]: stampOf(opts.dataAsOf, CREATURE_HEAT_REVISION) } }));
  if (!put.ok) throw new Error(`creature heat write failed (${put.status})`);
  const cells = file.heat.reduce((sum, h) => sum + h.cells.length, 0);
  const oversize = bytes > CREATURE_HEAT_ALERT_BYTES;
  if (oversize) console.error(`creature heat file is ${bytes} bytes, past the ${CREATURE_HEAT_ALERT_BYTES}-byte alert (${file.heat.length} grids, ${cells} cells)`);
  return { written: true, bytes, grids: file.heat.length, cells, ...(oversize ? { oversize } : {}) };
}

type Read = { file: CreatureHeatView | null; etag?: string };

/**
 * The file, kept KEEP_MS per server instance; a re-read sends its ETag. A missing or unreadable file retries after a minute.
 * One read per caller, like map-pins-store.ts: a Worker cancels work one request awaits for another, so no read is shared.
 */
const stored = keep<Read, { cloud: R2Config; fetch: typeof fetch }>(async ({ cloud, fetch: doFetch }, kept) => {
  const retry = { keepMs: RETRY_MS };
  try {
    const etag = kept?.value.file ? kept.value.etag : undefined;
    const res = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "GET", headers: { "accept-encoding": "identity", ...(etag ? { "if-none-match": etag } : {}) } }));
    if (res.status === 304 && kept?.value.file) return { value: kept.value };
    if (res.ok) {
      const file = parseCreatureHeat(await res.text());
      return file ? { value: { file, etag: res.headers.get("etag") ?? undefined } } : { value: { file: null }, ...retry };
    }
    return kept?.value.file && res.status !== 404 ? { value: kept.value, ...retry } : { value: { file: null }, ...retry };
  } catch {
    return kept?.value.file ? { value: kept.value, ...retry } : { value: { file: null }, ...retry };
  }
}, { ttlMs: KEEP_MS, share: false });

/** The stored heat, or null when there is no file, no cloud settings, or it cannot be read. Never throws. */
export async function loadStoredCreatureHeat(deps: { cloud?: R2Config | null; fetch?: typeof fetch; now?: () => number } = {}): Promise<CreatureHeatView | null> {
  const now = (deps.now ?? Date.now)();
  const hit = stored.fresh(now);
  if (hit) return hit.value.file;
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) return null;
  return (await stored.get({ cloud, fetch: deps.fetch ?? fetch }, now)).file;
}

/** For tests: forget the kept file. */
export const forgetStoredCreatureHeat = () => stored.forget();
