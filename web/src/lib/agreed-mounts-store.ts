import { AwsClient } from "aws4fetch";
import { agreedCollectionItems, collectionFactsFromRecords } from "@kb/collection-gap";
import { keep } from "./kept";
import { STAMP, stampOf, storedViewNeedsWrite } from "./stored-view-freshness";
import type { Corpus, R2Config } from "./upload-store";

/**
 * The mount spells 3 installs list in their "Mounts" collection, worked out by the stored-views job from the same
 * uploads and by the same rule as before (kb/src/collection-gap.ts). Before this file, every mount page, its share
 * picture, the mount list and the collections tool's Mounts view replayed the whole upload store to answer that one
 * question, and a mount page could fail to open (#2194). The file holds spell ids only: no install, no owned progress.
 * With no file the pages say player reports could not be read. They never fall back to the upload store.
 */

export const AGREED_MOUNTS_KEY = "snapshots/agreed-mounts.json";
/** The file's shape in its stamp. Change it when the file changes shape, so the next job run rewrites it. */
export const AGREED_MOUNTS_REVISION = "mounts-1";
const KEEP_MS = 5 * 60_000;
const RETRY_MS = 60_000;
/** How long a page waits for the file, headers and body, before it says the reports could not be read. */
const READ_TIMEOUT_MS = 5_000;
/** How long one of the job's storage calls may take, so a stalled one fails this view and the next views still run. */
const JOB_TIMEOUT_MS = 45_000;

/** `fetch` with a deadline on each call. The signal also ends a response body that stops arriving. */
const within = (ms: number, doFetch: typeof fetch): typeof fetch => (input, init) => doFetch(input, { ...init, signal: AbortSignal.timeout(ms) });

export interface AgreedMountsFile { version: 1; revision: string; dataAsOf: string | null; spellIds: number[] }
export interface AgreedMounts { dataAsOf: string | null; spellIds: ReadonlySet<number> }

/** The agreement itself, for the job and for a local store. */
export const agreedMountSpells = (records: readonly unknown[]): Set<number> =>
  agreedCollectionItems("Mounts", collectionFactsFromRecords(records as unknown[]));

export function buildAgreedMounts(corpus: Pick<Corpus, "records" | "dataAsOf">): AgreedMountsFile {
  return {
    version: 1, revision: AGREED_MOUNTS_REVISION, dataAsOf: corpus.dataAsOf ?? null,
    spellIds: [...agreedMountSpells(corpus.records)].sort((a, b) => a - b),
  };
}

/** The file as read, or null for text that is not the file or is of another revision: that is unread, never "nobody reported it". */
export function parseAgreedMounts(text: string): AgreedMounts | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if (file.version !== 1 || file.revision !== AGREED_MOUNTS_REVISION || (file.dataAsOf !== null && typeof file.dataAsOf !== "string") || !Array.isArray(file.spellIds)) return null;
  if (!file.spellIds.every((id) => Number.isSafeInteger(id) && id > 0)) return null;
  return { dataAsOf: file.dataAsOf, spellIds: new Set(file.spellIds as number[]) };
}

/** The uploads bucket's settings, read here rather than through upload-store so a page that mocks the store still renders. */
function r2FromEnv(env: Record<string, string | undefined> = process.env): R2Config | null {
  const c = { r2AccountId: env.R2_ACCOUNT_ID?.trim(), r2AccessKeyId: env.R2_ACCESS_KEY_ID?.trim(), r2SecretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim(), r2Bucket: env.R2_BUCKET?.trim() };
  return Object.values(c).every(Boolean) ? (c as R2Config) : null;
}
/** Whether this server reads a cloud store. Without one (a developer's machine) the local uploads are the source. */
export const hasCloudStore = (): boolean => r2FromEnv() !== null || process.env.NODE_ENV === "production";
const r2Url = (cloud: R2Config) => `https://${cloud.r2AccountId}.r2.cloudflarestorage.com/${cloud.r2Bucket}/${AGREED_MOUNTS_KEY}`;
const r2 = (cloud: R2Config) => new AwsClient({ accessKeyId: cloud.r2AccessKeyId, secretAccessKey: cloud.r2SecretAccessKey, service: "s3", region: "auto" });

/** The job's write, from the corpus it already read (`build`), whenever the file is missing or stamped for another snapshot or revision. */
export async function writeAgreedMounts(opts: { added: number; rebuild?: boolean; dataAsOf: string | null }, deps: {
  cloud?: R2Config | null; fetch?: typeof fetch; timeoutMs?: number; build: () => Promise<AgreedMountsFile>;
}): Promise<{ written: boolean; bytes?: number }> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) throw new Error("the stored mount reports need the cloud store");
  const doFetch = within(deps.timeoutMs ?? JOB_TIMEOUT_MS, deps.fetch ?? fetch);
  if (opts.added <= 0 && !opts.rebuild && !await storedViewNeedsWrite(r2(cloud), r2Url(cloud), opts.dataAsOf, doFetch, AGREED_MOUNTS_REVISION)) return { written: false };
  const body = JSON.stringify(await deps.build());
  const put = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "PUT", body, headers: { "content-type": "application/json", [STAMP]: stampOf(opts.dataAsOf, AGREED_MOUNTS_REVISION) } }));
  if (!put.ok) throw new Error(`mount reports write failed (${put.status})`);
  return { written: true, bytes: new TextEncoder().encode(body).length };
}

type Read = { file: AgreedMounts | null; etag?: string };

/** The file, kept KEEP_MS per server instance; a re-read sends its ETag. A missing or unreadable file retries after
 * a minute. One read per caller (`share: false`): a Worker cancels work one request awaits on another's behalf (release.ts). */
const stored = keep<Read, { cloud: R2Config; fetch: typeof fetch }>(async ({ cloud, fetch: doFetch }, kept) => {
  const retry = { keepMs: RETRY_MS };
  try {
    const etag = kept?.value.file ? kept.value.etag : undefined;
    const res = await doFetch(await r2(cloud).sign(r2Url(cloud), { method: "GET", headers: { "accept-encoding": "identity", ...(etag ? { "if-none-match": etag } : {}) } }));
    if (res.status === 304 && kept?.value.file) return { value: kept.value };
    if (res.ok) {
      const file = parseAgreedMounts(await res.text());
      return file ? { value: { file, etag: res.headers.get("etag") ?? undefined } } : { value: { file: null }, ...retry };
    }
    return kept?.value.file && res.status !== 404 ? { value: kept.value, ...retry } : { value: { file: null }, ...retry };
  } catch {
    return kept?.value.file ? { value: kept.value, ...retry } : { value: { file: null }, ...retry };
  }
}, { ttlMs: KEEP_MS, share: false });

/** The stored reports, or null when there is no file, no cloud settings, or it cannot be read in time. Never throws. */
export async function loadStoredAgreedMounts(deps: { cloud?: R2Config | null; fetch?: typeof fetch; timeoutMs?: number; now?: () => number } = {}): Promise<AgreedMounts | null> {
  const now = (deps.now ?? Date.now)();
  const hit = stored.fresh(now);
  if (hit) return hit.value.file;
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) return null;
  return (await stored.get({ cloud, fetch: within(deps.timeoutMs ?? READ_TIMEOUT_MS, deps.fetch ?? fetch) }, now)).file;
}

/** For tests: forget the kept file. */
export const forgetStoredAgreedMounts = () => stored.forget();
