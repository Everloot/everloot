/**
 * The private game-data bucket (`everloot-game-data`) read through the Worker's Cache API, shared by every isolate at
 * one Cloudflare location.
 *
 * Reads of the bucket are signed S3 requests, and a signature carries its time, so the fetch cache cannot keep them.
 * Until now only a per-isolate map did (the private-store reader, `kept`): a new isolate, or one at another location, read the
 * bucket again. Item shards (`<build folder>/items/<n>.json`) are most of those reads. They went from about 50k a day
 * on 11/20 to 4.6M on 12/3, driven by scraper bursts on the profession pages and item lists, which each read every
 * shard their recipes or rows fall in, on isolates that keep nothing between bursts.
 *
 * Key of a copy: `https://game-data-cache.everloot.internal/file/<bucket>/<path>?gen=<generation>`.
 * - `<bucket>` and each segment of `<path>` are percent-encoded, so two different files never share a key.
 * - `<generation>` is `floor(now / EDGE_TTL_SECONDS)`. Every location starts a new key at the same moment, on the hour.
 *   A copy can therefore be at most EDGE_TTL_SECONDS old, however the Cache API treats `max-age`: a file rewritten in
 *   place in its build folder (12/4: legacy-perk-effects.json in the live folder) is read again within that hour. That
 *   is the same bound the per-isolate map already had (REVALIDATE_SECONDS). A new build folder is a new path, so a new
 *   key at once.
 * - `max-age=EDGE_TTL_SECONDS` on the stored copy lets the Cache API drop the previous generation's copies.
 * - The host is one no route serves, so a key can never be a page URL. The edge cache in cf-entry.mjs only looks up the
 *   incoming request's own URL, so it never stores or serves these keys.
 *
 * Only a 200 JSON body is kept. A missing file (404) or a failed read is not: the per-isolate map keeps those a minute,
 * and a file uploaded later must not wait on a shared copy of "missing". A copy stored under another generation is not
 * used.
 * Nothing here throws: a cache that fails reads the bucket as before.
 */
import type { EdgeCacheStore } from "./cf-edge-cache";

/** Seconds a copy of a file stays in the shared cache. The same hour the per-isolate map keeps a file. */
export const EDGE_TTL_SECONDS = 3600;
/** A host no route serves, so a cache key can never be a page's URL. */
export const EDGE_KEY_ORIGIN = "https://game-data-cache.everloot.internal";
const GENERATION_HEADER = "x-everloot-game-data-generation";

/** The Worker's default cache, or null outside a Worker (tests, the Node build). */
export function defaultEdgeStore(): EdgeCacheStore | null {
  return (globalThis as unknown as { caches?: { default?: EdgeCacheStore } }).caches?.default ?? null;
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** The key of a file's copy for one generation. */
export function edgeFileKey(bucket: string, path: string, generation: number): Request {
  const url = new URL(`${EDGE_KEY_ORIGIN}/file/${encodeURIComponent(bucket)}/${encodePath(path)}`);
  url.searchParams.set("gen", String(generation));
  return new Request(url.toString(), { method: "GET" });
}

/** The shared copy of a file for `generation` at this location, or null. */
export async function readEdgeFile(store: EdgeCacheStore | null, bucket: string, path: string, generation: number): Promise<string | null> {
  if (!store) return null;
  try {
    const hit = await store.match(edgeFileKey(bucket, path, generation));
    if (!hit) return null;
    if (hit.headers.get(GENERATION_HEADER) !== String(generation)) return null;
    return await hit.text();
  } catch {
    return null;
  }
}

/** Keeps a 200 JSON body of a file in the shared cache under its generation. */
export async function writeEdgeFile(store: EdgeCacheStore | null, bucket: string, path: string, text: string, generation: number): Promise<void> {
  if (!store) return;
  try {
    const headers = new Headers({ "content-type": "application/json", "cache-control": `public, max-age=${EDGE_TTL_SECONDS}` });
    headers.set(GENERATION_HEADER, String(generation));
    await store.put(edgeFileKey(bucket, path, generation), new Response(text, { status: 200, headers }));
  } catch {
    /* A cache that cannot store never changes the answer. */
  }
}

/** The generation a moment falls in: the same at every location. */
export const edgeGeneration = (now: number = Date.now()) => Math.floor(now / (EDGE_TTL_SECONDS * 1000));

/* ---------- Counting reads (#1920 AC-3) ---------- */

/** How a read an isolate could not answer itself ended: from the location's shared copy, or by asking the bucket. */
export type GameDataOutcome = "SHARED" | "BUCKET" | "MISSING" | "FAILED" | "MALFORMED";

/** One read in this many is logged, so counting costs next to nothing on a page that reads a hundred shards. */
export const READ_LOG_SAMPLE = 100;

/** Which reader asked for an item file: a tooltip (with its icon and name) or an item list's level filter and sort. */
export type GameDataCaller = "tooltip" | "level";

/** Every file one reader reads, with its label. The item index and shards have two readers, told apart by the caller. */
const READER_OF_FILE: ReadonlyMap<string, string> = new Map([
  ["item-names.json", "item-names"], ["quest-names.json", "quest-names"], ["item-set-names.json", "item-set-names"],
  ["spell-names.json", "spell-names"], ["wiki-npc-names.json", "wiki-npc-names"], ["wiki-spell-names.json", "wiki-spell-names"],
  ["legacy-perk-effects.json", "legacy-effects"], ["coverage-expected.json", "coverage"],
]);

/** The reader behind a read, from a fixed list: the line never carries a path, a build or a bucket name. */
export function gameDataReader(path: string, caller?: GameDataCaller): string {
  const parts = path.split("/");
  const file = parts.pop() ?? "";
  const items = file === "items.json" ? "item-index" : /^\d+\.json$/.test(file) && parts.pop() === "items" ? "item-shard" : null;
  if (items) return caller ? `${items}:${caller}` : items;
  return READER_OF_FILE.get(file) ?? "other";
}

export const gameDataReadLine = (path: string, outcome: GameDataOutcome, caller?: GameDataCaller): string =>
  `game-data ${outcome} ${gameDataReader(path, caller)} 1/${READ_LOG_SAMPLE}`;

/** Logs a sample of the reads, for a `wrangler tail` count per reader. `roll` is in [0, 1). */
export function logGameDataRead(path: string, outcome: GameDataOutcome, caller?: GameDataCaller, roll: number = Math.random()): void {
  if (roll * READ_LOG_SAMPLE < 1) console.log(gameDataReadLine(path, outcome, caller));
}
