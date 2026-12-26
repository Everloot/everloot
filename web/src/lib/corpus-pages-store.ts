import { AwsClient } from "aws4fetch";
import { PUBLIC_RECORD_KINDS, type IntakeRecord } from "@everloot/protocol";
import type { R2Config } from "./upload-store";

/**
 * The public corpus feed's records, written once per snapshot by the stored-views job (#2237). Nothing reads these
 * files yet: the feed still answers from the corpus.
 *
 * Two data files hold the same records, one JSON record per line: `records` in the feed's order and `by-kind` grouped
 * by kind. Each build writes them to a folder of its own. The index is written last, in one conditional write, and
 * names that folder, so there is always one complete set or none.
 *
 * PRIVATE: the job has no key for the feed's install pseudonyms, so the records carry the addon's own install ids.
 * The files stay in the uploads bucket, and no route, export or log line may hand one out as it is.
 */

export const CORPUS_PAGES_INDEX = "snapshots/corpus-pages.json";
export const CORPUS_PAGES_PREFIX = "snapshots/corpus-pages/";
/**
 * The version of what the feed may publish: which kinds, whose records, which names. RAISE IT when that changes, so
 * the next job run writes a new set and a reader ignores the old one. The rules test in corpus-pages-store.test.ts
 * fails when the outcome changes and this number does not.
 */
export const CORPUS_PAGES_RULES = 1;
/** Records per block. The index says at which byte each block starts, so a reader can ask for a page's blocks only. */
export const CORPUS_PAGES_BLOCK = 500;
/** How long the replaced set stays, for a reader that just read the old index. After a full rebuild it goes at once. */
const KEEP_PREVIOUS_MS = 60 * 60_000;
/** How long one storage call may take: the data files are the job's largest writes. */
const CALL_TIMEOUT_MS = 120_000;

const FILES = { records: "records.ndjson", byKind: "by-kind.ndjson" } as const;
const FOLDER = /^\d{8}T\d{9}Z-[0-9a-f]{8}$/;
/** Exactly the keys this file writes. Clean-up deletes nothing else. */
const OWNED = /^snapshots\/corpus-pages\/(\d{8}T\d{9}Z-[0-9a-f]{8})\/(?:records|by-kind)\.ndjson$/;

/** `blocks[n]` is the byte where record `n * CORPUS_PAGES_BLOCK` starts. */
interface DataFile { bytes: number; blocks: number[] }
export interface CorpusPagesIndex {
  version: 1;
  rules: number;
  /** The snapshot these records came from: its strong ETag. */
  snapshot: string;
  /** The snapshot's rebuild marker (upload-store.ts): it changes with every full rebuild. Null on an older snapshot. */
  epoch: string | null;
  /** The sharing permissions the records were checked against. Null when no record names anyone. */
  authority: string | null;
  /** When the first of those permissions runs out, in milliseconds. Null: none does. */
  expiresAt: number | null;
  dataAsOf: string | null;
  uploads: number;
  legacyRecords?: number;
  /** Records in each data file. */
  total: number;
  blockSize: number;
  folder: string;
  records: DataFile;
  /** One entry per kind that has records, in file order. `start` and `blocks` are bytes from the start of the file. */
  byKind: { bytes: number; kinds: { kind: string; total: number; start: number; bytes: number; blocks: number[] }[] };
  writtenAt: string;
  /** What the build took. Kept here, in private storage, because the job's log is public. */
  build: { ms: number; peakMb: number };
  /** The set this one replaced. Null after a full rebuild: a deleted upload must not stay in an older set. */
  previous: { folder: string; replacedAt: string } | null;
}

const KINDS: ReadonlySet<string> = new Set(PUBLIC_RECORD_KINDS);
/** The records the feed answers with when no kind is asked for, in its order (api/corpus/public/route.ts). */
export const feedRecords = (records: readonly IntakeRecord[]): IntakeRecord[] => records.filter((r) => KINDS.has(r.kind));

/** One record per line, and the byte where each block starts, counted from `base`. */
function linesOf(records: readonly IntakeRecord[], base = 0): { chunks: Buffer[]; bytes: number; blocks: number[] } {
  const chunks: Buffer[] = [];
  const blocks: number[] = [];
  let bytes = 0;
  for (let at = 0; at < records.length; at += CORPUS_PAGES_BLOCK) {
    const chunk = Buffer.from(records.slice(at, at + CORPUS_PAGES_BLOCK).map((r) => `${JSON.stringify(r)}\n`).join(""), "utf8");
    blocks.push(base + bytes);
    chunks.push(chunk);
    bytes += chunk.length;
  }
  return { chunks, bytes, blocks };
}

/** The file in the feed's order. */
export function recordsFile(records: readonly IntakeRecord[]): { body: Buffer; file: DataFile } {
  const { chunks, bytes, blocks } = linesOf(records);
  return { body: Buffer.concat(chunks, bytes), file: { bytes, blocks } };
}

/** The same records grouped by kind, each kind in the feed's order. */
export function byKindFile(records: readonly IntakeRecord[]): { body: Buffer; file: CorpusPagesIndex["byKind"] } {
  const groups = new Map<string, IntakeRecord[]>();
  for (const r of records) {
    const group = groups.get(r.kind);
    if (group) group.push(r); else groups.set(r.kind, [r]);
  }
  const chunks: Buffer[] = [];
  const kinds: CorpusPagesIndex["byKind"]["kinds"] = [];
  let bytes = 0;
  for (const kind of [...groups.keys()].sort()) {
    const group = groups.get(kind)!;
    const lines = linesOf(group, bytes);
    kinds.push({ kind, total: group.length, start: bytes, bytes: lines.bytes, blocks: lines.blocks });
    for (const chunk of lines.chunks) chunks.push(chunk);
    bytes += lines.bytes;
  }
  return { body: Buffer.concat(chunks, bytes), file: { bytes, kinds } };
}

function countLines(body: Buffer): number {
  let lines = 0;
  for (let at = body.indexOf(10); at !== -1; at = body.indexOf(10, at + 1)) lines++;
  return lines;
}

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
const isStarts = (list: unknown): boolean => Array.isArray(list) && list.every(isCount);

/** The index as read, or null for text that is not one: a damaged index is no index. */
export function parseCorpusPagesIndex(text: string): CorpusPagesIndex | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (typeof raw !== "object" || raw === null) return null;
  const i = raw as CorpusPagesIndex;
  const textOrNull = (v: unknown) => v === null || typeof v === "string";
  const good = i.version === 1 && isCount(i.rules) && typeof i.snapshot === "string" && textOrNull(i.epoch) && textOrNull(i.authority) &&
    (i.expiresAt === null || isCount(i.expiresAt)) && textOrNull(i.dataAsOf) && isCount(i.uploads) && isCount(i.total) &&
    isCount(i.blockSize) && typeof i.folder === "string" && FOLDER.test(i.folder) &&
    isCount(i.records?.bytes) && isStarts(i.records.blocks) && isCount(i.byKind?.bytes) && Array.isArray(i.byKind.kinds) &&
    i.byKind.kinds.every((k) => typeof k?.kind === "string" && isCount(k.total) && isCount(k.start) && isCount(k.bytes) && isStarts(k.blocks)) &&
    isCount(i.build?.ms) && isCount(i.build.peakMb) &&
    (i.previous === null || (typeof i.previous?.folder === "string" && FOLDER.test(i.previous.folder) && Number.isFinite(Date.parse(i.previous.replacedAt))));
  return good ? i : null;
}

/** The uploads bucket's settings: the only storage these files may go to. */
function r2FromEnv(env: Record<string, string | undefined> = process.env): R2Config | null {
  const c = { r2AccountId: env.R2_ACCOUNT_ID?.trim(), r2AccessKeyId: env.R2_ACCESS_KEY_ID?.trim(), r2SecretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim(), r2Bucket: env.R2_BUCKET?.trim() };
  return Object.values(c).every(Boolean) ? (c as R2Config) : null;
}

/** What one build reads: the snapshot as the feed reads it, and the sharing permissions of this moment. */
export interface CorpusPagesSource {
  /** The snapshot's strong ETag, from a HEAD request. */
  stamp: () => Promise<string | null>;
  /** The snapshot's rebuild marker, null when it has none, and its ETag, read before any data. Throws when it cannot be read. */
  marker: () => Promise<{ tag: string | null; epoch: string | null }>;
  /** The corpus from that snapshot and nothing else: `unreachable` when it is not there or a part of it cannot be read. */
  load: (stamp: string) => Promise<{
    corpus: { uploads: number; records: IntakeRecord[]; legacyRecords?: number; dataAsOf?: string | null; unreachable?: boolean };
    tag: string | null;
  }>;
  authority: () => Promise<{ key: string; until: number | null }>;
  /** What the loaded records were checked against: null when they name nobody, undefined when that is not known. */
  markOf: (records: readonly IntakeRecord[]) => string | null | undefined;
}

/** The job prints this in a public log: no counts of records, sizes or memory. Those are in the index. */
export interface CorpusPagesResult {
  written: boolean;
  /** Files of older or unfinished sets deleted by this run. */
  removed: number;
}

/**
 * The job's write. A set that already matches the snapshot, the rules and the permissions is left as it is. A build
 * that stops anywhere before its last write leaves the old index and its files alone; the next run deletes what the
 * stopped one left. The exception is a full rebuild: the set from before it may hold a deleted upload, so its data
 * files go as soon as the new marker is read, before the new build. The old index then names files that are gone, which
 * counts as no set. Two runs never overlap: the workflow runs one job at a time (.github/workflows/stored-views.yml).
 */
export async function writeCorpusPages(source: CorpusPagesSource, deps: {
  cloud?: R2Config | null; fetch?: typeof fetch; now?: () => number; timeoutMs?: number;
} = {}): Promise<CorpusPagesResult> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) throw new Error("the corpus feed files need the cloud store");
  const now = deps.now ?? Date.now;
  const started = now();
  const client = new AwsClient({ accessKeyId: cloud.r2AccessKeyId, secretAccessKey: cloud.r2SecretAccessKey, service: "s3", region: "auto" });
  const bucket = `https://${cloud.r2AccountId}.r2.cloudflarestorage.com/${cloud.r2Bucket}`;
  const call = async (path: string, init: RequestInit) =>
    (deps.fetch ?? fetch)(await client.sign(`${bucket}${path}`, init), { signal: AbortSignal.timeout(deps.timeoutMs ?? CALL_TIMEOUT_MS) });

  const sizeOf = async (key: string): Promise<number | null> => {
    const res = await call(`/${key}`, { method: "HEAD", headers: { "accept-encoding": "identity" } });
    await res.body?.cancel();
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`corpus feed file check failed (${res.status})`);
    return Number(res.headers.get("content-length") ?? NaN);
  };
  const keyOf = (folder: string, name: keyof typeof FILES) => `${CORPUS_PAGES_PREFIX}${folder}/${FILES[name]}`;
  const remove = async (key: string) => {
    const res = await call(`/${key}`, { method: "DELETE" });
    await res.body?.cancel();
    if (!res.ok && res.status !== 404) throw new Error(`corpus feed clean-up failed (${res.status})`);
  };
  /** Delete every set but the index's own and, for about an hour, the one it replaced. */
  const clean = async (index: CorpusPagesIndex | null): Promise<number> => {
    const keep = new Set<string>();
    if (index) {
      keep.add(index.folder);
      if (index.previous && now() - Date.parse(index.previous.replacedAt) < KEEP_PREVIOUS_MS) keep.add(index.previous.folder);
    }
    let removed = 0;
    let token: string | null = null;
    const doomed: string[] = [];
    do {
      const res = await call(`?list-type=2&prefix=${encodeURIComponent(CORPUS_PAGES_PREFIX)}${token ? `&continuation-token=${encodeURIComponent(token)}` : ""}`, { method: "GET" });
      if (!res.ok) throw new Error(`corpus feed listing failed (${res.status})`);
      const xml = await res.text();
      for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) {
        const folder = OWNED.exec(m[1])?.[1];
        if (folder && !keep.has(folder)) doomed.push(m[1]);
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1]?.replace(/&amp;/g, "&") ?? null : null;
    } while (token);
    // One file that cannot be deleted does not keep the others.
    let refused: { err: unknown } | null = null;
    for (const key of doomed) {
      try { await remove(key); removed++; } catch (err) { refused ??= { err }; }
    }
    if (refused) throw refused.err;
    return removed;
  };

  const stamp = await source.stamp();
  if (!stamp) throw new Error("the snapshot could not be read");
  const read = await call(`/${CORPUS_PAGES_INDEX}`, { method: "GET", headers: { "accept-encoding": "identity" } });
  if (!read.ok && read.status !== 404) throw new Error(`corpus feed index read failed (${read.status})`);
  const etag = read.ok ? read.headers.get("etag") : null;
  if (read.ok && (!etag || etag.startsWith("W/"))) throw new Error("corpus feed index has no strong ETag: cannot safely update it");
  const oldText = await read.text();
  const old = parseCorpusPagesIndex(oldText);

  // Unreadable permissions must not keep a run from finding out about a rebuild below. They are read again before the
  // index is written, and nothing is written without them.
  const allowed = await source.authority().catch(() => null);
  const matches = old !== null && old.snapshot === stamp && old.rules === CORPUS_PAGES_RULES &&
    (old.authority === null || (old.authority === allowed?.key && (old.expiresAt === null || old.expiresAt > now()))) &&
    await sizeOf(keyOf(old.folder, "records")) === old.records.bytes && await sizeOf(keyOf(old.folder, "byKind")) === old.byKind.bytes;
  if (matches) return { written: false, removed: await clean(old) };
  // Read by itself, before any data: a rebuild is noticed also when the data cannot be read. Only another marker is a
  // rebuild. A read that fails ends the run here, and a snapshot without a marker (an older version wrote it) is none.
  const { tag: markerTag, epoch } = await source.marker();
  const rebuilt = old !== null && epoch !== null && old.epoch !== epoch;
  // What an earlier run left behind goes first, so runs that keep failing never pile up files. After a rebuild every
  // older set goes too: a deleted upload may be in one.
  let removed = await clean(rebuilt ? null : old);
  if (markerTag !== stamp) throw new Error("the snapshot changed before the corpus feed files were built");
  const { corpus, tag } = await source.load(stamp);
  if (corpus.unreachable) throw new Error("corpus unreachable");
  if (tag !== stamp) throw new Error("the snapshot changed before the corpus feed files were built");
  const mark = source.markOf(corpus.records);
  if (mark === undefined) throw new Error("the sharing permissions behind these records are not known");
  const records = feedRecords(corpus.records);

  const at = new Date(now()).toISOString();
  const folder = `${at.replace(/[-:.]/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
  const put = async (name: keyof typeof FILES, body: Buffer) => {
    if (countLines(body) !== records.length) throw new Error("a corpus feed file does not hold every record");
    const res = await call(`/${keyOf(folder, name)}`, { method: "PUT", body: body as unknown as BodyInit, headers: { "content-type": "application/x-ndjson" } });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`corpus feed file write failed (${res.status})`);
    if (await sizeOf(keyOf(folder, name)) !== body.length) throw new Error("a corpus feed file was not stored whole");
  };
  /**
   * Throws unless the snapshot and the permissions are still the ones this build is made from. They live in two stores,
   * so the snapshot is looked at before and after the permissions: when it passes, both held at the moment the
   * permissions were read. A later change is the next run's.
   */
  const stillCurrent = async (): Promise<{ until: number | null }> => {
    const sameSnapshot = async () => {
      if (await source.stamp() !== stamp) throw new Error("the snapshot changed while the corpus feed files were built");
    };
    await sameSnapshot();
    const permission = await source.authority();
    await sameSnapshot();
    // Nothing is awaited between this look at the clock and the caller's next step.
    if (mark !== null && (mark !== permission.key || (permission.until !== null && permission.until <= now()))) {
      throw new Error("the sharing permissions changed while the corpus feed files were built");
    }
    return permission;
  };
  const sendIndex = async (body: string, over: string | null) => {
    const res = await call(`/${CORPUS_PAGES_INDEX}`, {
      method: "PUT", body, headers: { "content-type": "application/json", ...(over ? { "if-match": over } : { "if-none-match": "*" }) },
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`corpus feed index write failed (${res.status})`);
    return res.headers.get("etag");
  };
  /** Writes the index and returns its ETag. A failed answer does not say the write failed, so then the index is read back. */
  const putIndex = async (body: string, over: string | null): Promise<string> => {
    let failure: unknown = new Error("corpus feed index write gave no ETag");
    try {
      const tag = await sendIndex(body, over);
      if (tag) return tag;
    } catch (err) { failure = err; }
    const held = await call(`/${CORPUS_PAGES_INDEX}`, { method: "GET", headers: { "accept-encoding": "identity" } }).catch(() => null);
    const tag = held?.ok ? held.headers.get("etag") : null;
    if (held && tag && await held.text().catch(() => null) === body) return tag;
    throw failure;
  };
  const removeBuild = async () => { for (const name of ["records", "byKind"] as const) await remove(keyOf(folder, name)); };
  let index: CorpusPagesIndex;
  try {
    // One file at a time: only one of the two is in memory.
    const first = async () => { const { body, file } = recordsFile(records); await put("records", body); return file; };
    const second = async () => { const { body, file } = byKindFile(records); await put("byKind", body); return file; };
    const recordsAt = await first();
    const byKind = await second();
    if (byKind.kinds.reduce((sum, k) => sum + k.total, 0) !== records.length || byKind.bytes !== recordsAt.bytes) {
      throw new Error("the two corpus feed files do not hold the same records");
    }
    const { until } = await stillCurrent();
    const writtenAt = new Date(now()).toISOString();
    index = {
      version: 1, rules: CORPUS_PAGES_RULES, snapshot: stamp, epoch, authority: mark, expiresAt: mark === null ? null : until,
      dataAsOf: corpus.dataAsOf ?? null, uploads: corpus.uploads, ...(corpus.legacyRecords ? { legacyRecords: corpus.legacyRecords } : {}),
      total: records.length, blockSize: CORPUS_PAGES_BLOCK, folder, records: recordsAt, byKind, writtenAt,
      build: { ms: now() - started, peakMb: Math.round(process.resourceUsage().maxRSS / 1024) },
      previous: old && !rebuilt ? { folder: old.folder, replacedAt: writtenAt } : null,
    };
  } catch (err) {
    // No index names this folder. If it cannot be deleted now, the next run does.
    await removeBuild().catch(() => {});
    throw err;
  }
  // If this throws, the files stay: the write may still land after the read-back. The next run finds out.
  const landed = await putIndex(JSON.stringify(index), etag);
  try {
    // The index write cannot be tied to the snapshot, which is another key. So look once more: still the same after the
    // write means it was the same during it.
    await stillCurrent();
  } catch (err) {
    // Take the index back: the one before it, or none. If this fails too, the next run sees the difference and replaces it.
    await putIndex(old && !rebuilt ? oldText : "{}", landed).then(removeBuild).catch(() => {});
    throw err;
  }
  removed += await clean(index);
  return { written: true, removed };
}
