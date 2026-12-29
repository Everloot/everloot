import { AwsClient } from "aws4fetch";
import { objectSpawnRowsFromRecords } from "@kb/object-spawns";
import { buildMapCells, GATHER_LAYERS, mapCellsEmpty, type MapCell, type MapCells } from "./map-cells";
import { keep } from "./kept";
import { loadMapPins } from "./map-pins-store";
import { loadProfessions } from "./profession-store";
import { RECHECK_SCOPES } from "./recheck-scopes";
import { STAMP, stampOf, storedViewNeedsWrite } from "./stored-view-freshness";
import type { R2Config } from "./upload-store";
import { observedFacts } from "./world-map";

/**
 * Where the mobs and the gathering spots are (lib/map-cells.ts), stored by the stored-views job beside the map pins
 * and from the same corpus read. The map's layers and the zone pages read this file, a few hundred KB of counts,
 * instead of the map-pins file that carries every NPC sighting. With no file yet, the map's route works the cells out
 * from the pins and professions files it already reads; the zone pages wait for the next job run.
 */

export const MAP_CELLS_KEY = "snapshots/map-cells.json";
/** The file's shape in its stamp. Change it when the file changes shape, so the next job run rewrites it. */
export const MAP_CELLS_REVISION = "cells-1";
const KEEP_MS = 5 * 60_000;
const RETRY_MS = 60_000;
/** The longest a page waits for this file, on another page's read and its own together. */
const WAIT_MS = 5_000;

export interface MapCellsFile { version: 1; revision: string; dataAsOf: string | null; cells: MapCells }
export type StoredMapCells = Pick<MapCellsFile, "dataAsOf" | "cells">;

/** The table from the corpus as it stands: the hostile sightings and the gathering loot rows. */
export function buildMapCellsFile(corpus: { records: unknown[]; dataAsOf?: string | null }): MapCellsFile {
  const cells = buildMapCells(observedFacts(corpus.records).npcs, objectSpawnRowsFromRecords(corpus.records), RECHECK_SCOPES);
  return { version: 1, revision: MAP_CELLS_REVISION, dataAsOf: corpus.dataAsOf ?? null, cells };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isName = (v: unknown) => isObject(v) && whole(v.id) && (v.name === null || typeof v.name === "string") && whole(v.count);
const isCell = (v: unknown): v is MapCell => isObject(v) && whole(v.mapId) && whole(v.i) && whole(v.j) && whole(v.count) && whole(v.installs) && Array.isArray(v.top) && v.top.every(isName);
const isCellList = (v: unknown) => Array.isArray(v) && v.every(isCell);

/** The file as read, or null for text that is not the file. Never throws. */
export function parseMapCells(text: string): StoredMapCells | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || raw.version !== 1 || (raw.dataAsOf !== null && typeof raw.dataAsOf !== "string") || !isObject(raw.cells)) return null;
  const cells = raw.cells;
  if (typeof cells.step !== "number" || !isObject(cells.mobs) || !isObject(cells.gathers)) return null;
  const gathers = cells.gathers;
  if (!Object.values(cells.mobs).every(isCellList) || !GATHER_LAYERS.every((k) => isCellList(gathers[k]))) return null;
  return { dataAsOf: raw.dataAsOf as string | null, cells: { ...mapCellsEmpty(), ...(cells as unknown as MapCells) } };
}

/** The uploads bucket's settings, read here rather than through upload-store so a page that mocks the store still renders. */
function r2FromEnv(env: Record<string, string | undefined> = process.env): R2Config | null {
  const c = { r2AccountId: env.R2_ACCOUNT_ID?.trim(), r2AccessKeyId: env.R2_ACCESS_KEY_ID?.trim(), r2SecretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim(), r2Bucket: env.R2_BUCKET?.trim() };
  return Object.values(c).every(Boolean) ? (c as R2Config) : null;
}
const r2Url = (cloud: R2Config) => `https://${cloud.r2AccountId}.r2.cloudflarestorage.com/${cloud.r2Bucket}/${MAP_CELLS_KEY}`;
const r2 = (cloud: R2Config) => new AwsClient({ accessKeyId: cloud.r2AccessKeyId, secretAccessKey: cloud.r2SecretAccessKey, service: "s3", region: "auto" });

/**
 * The job's write, from the corpus (`build`), whenever this run added uploads or rebuilt, or the file is missing or
 * stamped for another snapshot or revision: the map pins' rule, so a failed write is caught up by the next run.
 */
export async function writeMapCells(opts: { added: number; rebuild?: boolean; dataAsOf: string | null }, deps: {
  cloud?: R2Config | null; fetch?: typeof fetch; build: () => Promise<MapCellsFile>;
}): Promise<{ written: boolean; bytes?: number }> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) throw new Error("the stored map cells need the cloud store");
  const doFetch = deps.fetch ?? fetch;
  if (opts.added <= 0 && !opts.rebuild && !await storedViewNeedsWrite(r2(cloud), r2Url(cloud), opts.dataAsOf, doFetch, MAP_CELLS_REVISION)) return { written: false };
  const body = JSON.stringify(await deps.build());
  const put = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "PUT", body, headers: { "content-type": "application/json", [STAMP]: stampOf(opts.dataAsOf, MAP_CELLS_REVISION) } }));
  if (!put.ok) throw new Error(`map cells write failed (${put.status})`);
  return { written: true, bytes: new TextEncoder().encode(body).length };
}

type Read = { file: StoredMapCells | null; etag?: string };

/** The file, kept KEEP_MS per server instance; a re-read sends its ETag. A missing or unreadable file retries after a minute. */
const stored = keep<Read, { cloud: R2Config; fetch: typeof fetch }>(async ({ cloud, fetch: doFetch }, kept, _now, signal) => {
  const retry = { keepMs: RETRY_MS };
  try {
    const etag = kept?.value.file ? kept.value.etag : undefined;
    const res = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "GET", headers: { "accept-encoding": "identity", ...(etag ? { "if-none-match": etag } : {}) } }), { signal });
    if (res.status === 304 && kept?.value.file) return { value: kept.value };
    if (res.ok) {
      const file = parseMapCells(await res.text());
      return file ? { value: { file, etag: res.headers.get("etag") ?? undefined } } : { value: { file: null }, ...retry };
    }
    return kept?.value.file && res.status !== 404 ? { value: kept.value, ...retry } : { value: { file: null }, ...retry };
  } catch {
    return kept?.value.file ? { value: kept.value, ...retry } : { value: { file: null }, ...retry };
  }
}, { ttlMs: KEEP_MS, wait: { ms: WAIT_MS, late: (last) => (last?.value ?? { file: null }) } });

/** The stored cells, or null when there is no file, no cloud settings, or it cannot be read. Never throws. */
export async function loadStoredMapCells(deps: { cloud?: R2Config | null; fetch?: typeof fetch; now?: () => number } = {}): Promise<StoredMapCells | null> {
  const now = (deps.now ?? Date.now)();
  const hit = stored.fresh(now);
  if (hit) return hit.value.file;
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) return null;
  return (await stored.get({ cloud, fetch: deps.fetch ?? fetch }, now)).file;
}

/** For tests: forget the kept file. */
export const forgetStoredMapCells = () => stored.forget();

/**
 * The cells for the map's route: the stored file, else worked out from the map pins (every sighting) and the
 * professions view (the gathering rows) the map reads anyway, so the layers answer before the job's first run.
 * `stored` says which; `unreachable` when the pins could not be read either, and the cells are empty, not none.
 */
export async function loadMapCells(): Promise<StoredMapCells & { stored: boolean; unreachable: boolean }> {
  const file = await loadStoredMapCells();
  if (file) return { ...file, stored: true, unreachable: false };
  const [pins, professions] = await Promise.all([loadMapPins(), loadProfessions()]);
  if (pins.unreachable) return { dataAsOf: null, cells: mapCellsEmpty(), stored: false, unreachable: true };
  return { dataAsOf: pins.dataAsOf, cells: buildMapCells(pins.facts.npcs, professions.unreachable ? [] : professions.sightings, RECHECK_SCOPES), stored: false, unreachable: false };
}
