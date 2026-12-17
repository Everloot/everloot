/**
 * The public corpus feed (`/api/corpus/public`), built once per corpus state and kept in the Worker's Cache API, so a
 * client paging through it does not rebuild the whole public corpus for every page (#1919).
 *
 * A build is the published records of one `kinds` set, each already serialised, in chunks of CHUNK_RECORDS lines, plus
 * a manifest with the count and the corpus fields the body repeats. A page reads the manifest and only the chunks its
 * slice falls in, and joins the stored lines: no corpus load, no filter and no JSON parse of a record.
 *
 * Key of a build: a SHA-256 over everything its bytes depend on:
 * - the corpus snapshot's strong ETag (`stamp`): a new snapshot is a new key at once;
 * - the publication authority mark (grants and suppressions): a revoke or an opt-out is a new key at once, and a
 *   manifest is not used past its first live grant's expiry (`until`);
 * - the `kinds` set, the deployed commit and the pseudonym secret's id: a deploy or a new secret is a new key.
 * The host is one no route serves, so a key can never be a page URL (the same rule as game-data-edge-cache.ts).
 *
 * Nothing here throws. A missing manifest or chunk, a bad manifest or a failing cache answers null, and the route reads
 * the corpus as before. Only a 200 built from the same snapshot the stamp names is ever stored.
 */
import { createHash } from "node:crypto";
import type { EdgeCacheStore } from "./cf-edge-cache";

export const PAGES_ORIGIN = "https://corpus-pages.everloot.internal";
/** Records per stored chunk. A keyed page (KEY_PAGE, 5000) spans at most 4 chunks. */
export const CHUNK_RECORDS = 2000;
/** A larger build is not stored (one Cache API write per chunk); the route then reads the corpus per call as before. */
export const MAX_CHUNKS = 400;
/** Seconds a build stays in the cache. A new state is a new key, so this only bounds what an idle key keeps. */
export const BUILD_TTL_SECONDS = 3600;

export interface BuildId {
  stamp: string;
  authority: string;
  kinds: readonly string[];
  commit: string;
  secretId: string;
}

/** The corpus fields of the body, in the order the body has them; `records` stays as a placeholder for its position. */
export type Head = Record<string, unknown>;

interface Manifest { v: 1; total: number; chunk: number; chunks: number; head: Head; until: number | null }

export const buildDigest = (id: BuildId) =>
  createHash("sha256").update(JSON.stringify([id.stamp, id.authority, [...id.kinds], id.commit, id.secretId])).digest("hex");

const keyOf = (digest: string, part: string) => new Request(`${PAGES_ORIGIN}/v1/${digest}/${part}`, { method: "GET" });

/** The Worker's default cache, or null outside a Worker (tests stub `caches`). */
export function pagesStore(): EdgeCacheStore | null {
  return (globalThis as unknown as { caches?: { default?: EdgeCacheStore } }).caches?.default ?? null;
}

/** The manifest of a build, or null when there is none, it is unreadable or its authority has expired. */
export async function readManifest(store: EdgeCacheStore | null, digest: string, now = Date.now()): Promise<Manifest | null> {
  if (!store) return null;
  try {
    const hit = await store.match(keyOf(digest, "manifest"));
    if (!hit) return null;
    const m = JSON.parse(await hit.text()) as Partial<Manifest>;
    const valid = m.v === 1 && Number.isInteger(m.total) && Number.isInteger(m.chunk) && Number.isInteger(m.chunks) &&
      (m.chunk ?? 0) > 0 && typeof m.head === "object" && m.head !== null && (m.until === null || typeof m.until === "number");
    if (!valid) return null;
    if (m.until !== null && (m.until as number) <= now) return null;
    return m as Manifest;
  } catch {
    return null;
  }
}

/** The serialised records `start` to `end` (exclusive) of a build, or null if any chunk is gone. */
export async function readRecords(store: EdgeCacheStore | null, digest: string, m: Manifest, start: number, end: number): Promise<string[] | null> {
  if (!store) return null;
  if (end <= start) return [];
  const first = Math.floor(start / m.chunk);
  const last = Math.floor((end - 1) / m.chunk);
  try {
    const texts = await Promise.all(Array.from({ length: last - first + 1 }, async (_, i) => {
      const hit = await store.match(keyOf(digest, String(first + i)));
      return hit ? hit.text() : null;
    }));
    const out: string[] = [];
    for (let i = 0; i < texts.length; i++) {
      const text = texts[i];
      if (text === null) return null;
      const lines = text.split("\n");
      const base = (first + i) * m.chunk;
      const from = Math.max(start - base, 0);
      const to = Math.min(end - base, lines.length);
      for (let j = from; j < to; j++) out.push(lines[j]);
    }
    return out.length === end - start ? out : null;
  } catch {
    return null;
  }
}

/**
 * Stores a build: the chunks first, the manifest last, so a manifest is only ever found after its chunks were written.
 * `lines` are the published records, one JSON text each (JSON.stringify never writes a raw newline).
 */
export async function writeBuild(store: EdgeCacheStore | null, digest: string, head: Head, lines: readonly string[], until: number | null): Promise<boolean> {
  if (!store) return false;
  const chunks = Math.ceil(lines.length / CHUNK_RECORDS);
  if (chunks > MAX_CHUNKS) return false;
  const headers = { "content-type": "text/plain; charset=utf-8", "cache-control": `public, max-age=${BUILD_TTL_SECONDS}` };
  try {
    for (let i = 0; i < chunks; i++) {
      await store.put(keyOf(digest, String(i)), new Response(lines.slice(i * CHUNK_RECORDS, (i + 1) * CHUNK_RECORDS).join("\n"), { headers }));
    }
    const manifest: Manifest = { v: 1, total: lines.length, chunk: CHUNK_RECORDS, chunks, head, until };
    await store.put(keyOf(digest, "manifest"), new Response(JSON.stringify(manifest), { headers: { ...headers, "content-type": "application/json" } }));
    return true;
  } catch {
    return false;
  }
}

/** The corpus fields of a body with `records` kept as a placeholder, so the stored head keeps the body's key order. */
export function headOf(corpus: Record<string, unknown>): Head {
  return Object.fromEntries(Object.entries(corpus).map(([k, v]) => [k, k === "records" ? 0 : v]));
}

const RECORDS_TOKEN = "\u0000everloot-records\u0000";

/**
 * The body JSON.stringify would write for `fields` with `records` set to the parsed `lines`, without parsing them:
 * `fields` is serialised with a placeholder, and the placeholder is replaced by the stored lines.
 */
export function bodyWith(fields: Record<string, unknown>, lines: readonly string[]): string {
  const shell = JSON.stringify({ ...fields, records: RECORDS_TOKEN });
  return shell.replace(JSON.stringify(RECORDS_TOKEN), () => `[${lines.join(",")}]`);
}
