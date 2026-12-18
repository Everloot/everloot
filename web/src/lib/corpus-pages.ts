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
 * - the publication authority mark (grants, suppressions and the grants live at that moment): a revoke, an opt-out or
 *   an expiry is a new key at once, and a manifest is not used past its first live grant's expiry (`until`);
 * - the `kinds` set, the deployed commit and the pseudonym secret's id: a deploy or a new secret is a new key.
 * The host is one no route serves, so a key can never be a page URL (the same rule as game-data-edge-cache.ts).
 *
 * Each write is its own generation: its chunks sit under a random `gen` the manifest names, so a manifest only ever
 * reads the chunks written with it, never those of a slower or later write under the same key.
 *
 * Nothing here throws. A missing manifest or chunk, a bad manifest or a failing cache answers null, and the route reads
 * the corpus as before. Only a 200 built from the same snapshot the stamp names, under the authority mark the request
 * read, is ever stored.
 */
import { createHash, randomBytes } from "node:crypto";
import type { EdgeCacheStore } from "./cf-edge-cache";

export const PAGES_ORIGIN = "https://corpus-pages.everloot.internal";
/** Records per stored chunk. A keyed page (KEY_PAGE, 5000) spans at most 4 chunks. */
export const CHUNK_RECORDS = 2000;
/** A larger build is not stored (one Cache API write per chunk); the route then reads the corpus per call as before. */
export const MAX_CHUNKS = 400;
/** Seconds a build stays in the cache. A new state is a new key, so this only bounds what an idle key keeps. */
export const BUILD_TTL_SECONDS = 3600;
/** Seconds a build lease holds: it only has to outlast one build, and a builder that dies frees it by itself. */
export const LEASE_SECONDS = 30;
/**
 * The longest a request waits for another request's build. A build that is still running holds its lease, so the wait
 * follows the lease: a slow but healthy build is waited for, not read again per page. Past this, the build is answered
 * as busy (see waitForBuild), never with a second full read.
 */
export const WAIT_MS = LEASE_SECONDS * 1000;
const POLL_MS = 150;

/** Whether `records` records fit in one stored build; checked before any record is serialised. */
export const fitsBuild = (records: number) => Math.ceil(records / CHUNK_RECORDS) <= MAX_CHUNKS;

export interface BuildId {
  stamp: string;
  authority: string;
  kinds: readonly string[];
  commit: string;
  secretId: string;
}

/** The corpus fields of the body, in the order the body has them; `records` stays as a placeholder for its position. */
export type Head = Record<string, unknown>;

interface Manifest { v: 2; gen: string; total: number; chunk: number; chunks: number; head: Head; until: number | null }

export const buildDigest = (id: BuildId) =>
  createHash("sha256").update(JSON.stringify([id.stamp, id.authority, [...id.kinds], id.commit, id.secretId])).digest("hex");

const keyOf = (digest: string, part: string) => new Request(`${PAGES_ORIGIN}/v2/${digest}/${part}`, { method: "GET" });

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
    const valid = m.v === 2 && typeof m.gen === "string" && /^[a-f0-9]{16}$/.test(m.gen) && Number.isInteger(m.total) && Number.isInteger(m.chunk) && Number.isInteger(m.chunks) &&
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
      const hit = await store.match(keyOf(digest, `${m.gen}/${first + i}`));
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
 * Stores a build as a new generation: its chunks first, under a fresh `gen`, and the manifest naming that `gen` last,
 * so a manifest is only ever found after its own chunks were written. Each record is serialised by `line` (one JSON
 * text, which never holds a raw newline) only when its chunk is written; a build too large to store serialises nothing.
 */
export async function writeBuild<T>(store: EdgeCacheStore | null, digest: string, head: Head, records: readonly T[],
  line: (record: T) => string, until: number | null): Promise<boolean> {
  if (!store || !fitsBuild(records.length)) return false;
  const chunks = Math.ceil(records.length / CHUNK_RECORDS);
  const gen = randomBytes(8).toString("hex");
  const headers = { "content-type": "text/plain; charset=utf-8", "cache-control": `public, max-age=${BUILD_TTL_SECONDS}` };
  try {
    for (let i = 0; i < chunks; i++) {
      const text = records.slice(i * CHUNK_RECORDS, (i + 1) * CHUNK_RECORDS).map(line).join("\n");
      await store.put(keyOf(digest, `${gen}/${i}`), new Response(text, { headers }));
    }
    const manifest: Manifest = { v: 2, gen, total: records.length, chunk: CHUNK_RECORDS, chunks, head, until };
    await store.put(keyOf(digest, "manifest"), new Response(JSON.stringify(manifest), { headers: { ...headers, "content-type": "application/json" } }));
    return true;
  } catch {
    return false;
  }
}

/*
 * One build per key at a time. Within one isolate a plain set holds the keys being built: a second request never awaits
 * the first one's promise (a Worker cancels I/O one request awaits for another), it polls the Cache API instead. Across
 * isolates of one data center a lease entry does the same, but a Cache API put is not atomic: two isolates that look at
 * once can both build, and each data center has its own cache, so each builds once. What can repeat is a whole build
 * (one corpus read, one publication pass, one set of writes) per isolate that misses the lease, never per page.
 */
const building = new Set<string>();
const leaseHeaders = { "content-type": "text/plain", "cache-control": `public, max-age=${LEASE_SECONDS}` };

/** Claims the build of `digest` for this request; false when one is already running here or, as far as the lease shows, elsewhere. */
export async function claimBuild(store: EdgeCacheStore | null, digest: string): Promise<boolean> {
  if (!store || building.has(digest)) return false;
  building.add(digest);
  try {
    const lease = await store.match(keyOf(digest, "lease"));
    if (lease && (await lease.text()) === "1") {
      building.delete(digest);
      return false;
    }
    await store.put(keyOf(digest, "lease"), new Response("1", { headers: leaseHeaders }));
  } catch { /* a failing cache only loses the lease; the build itself will not be stored either */ }
  return true;
}

/** Frees a claim, whether its build was stored or not, so waiting requests stop waiting. */
export async function releaseBuild(store: EdgeCacheStore | null, digest: string): Promise<void> {
  building.delete(digest);
  if (!store) return;
  try {
    await store.put(keyOf(digest, "lease"), new Response("0", { headers: leaseHeaders }));
  } catch { /* the lease then frees itself after LEASE_SECONDS */ }
}

/**
 * Waits for a build another request is writing, for as long as a claim holds it (at most `waitMs`):
 * - its manifest once it is there;
 * - null as soon as no claim holds it and no build was stored (the builder failed or stored nothing, or its lease
 *   expired): the caller then reads the corpus itself;
 * - "busy" when a claim still holds it after `waitMs`: the caller answers 503 with Retry-After instead of reading.
 */
export async function waitForBuild(store: EdgeCacheStore | null, digest: string, waitMs = WAIT_MS): Promise<Manifest | null | "busy"> {
  if (!store) return null;
  const end = Date.now() + waitMs;
  while (Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const m = await readManifest(store, digest);
    if (m) return m;
    if (!building.has(digest) && !(await leaseHeld(store, digest))) return readManifest(store, digest);
  }
  return (await readManifest(store, digest)) ?? "busy";
}

async function leaseHeld(store: EdgeCacheStore, digest: string): Promise<boolean> {
  try {
    const lease = await store.match(keyOf(digest, "lease"));
    return !!lease && (await lease.text()) === "1";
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
