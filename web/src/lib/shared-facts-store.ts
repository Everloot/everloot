import { collectionFactsFromRecords, type CollectionFacts } from "@kb/collection-gap";
import type { IntakeRecord } from "@everloot/protocol";
import { namedRecord } from "@kb/corpus";
import { goldFactsFromRecords } from "@kb/gold-ledger";
import { MONEY_CATEGORIES } from "@kb/gold-ledger";
import { AUTHORITY, client, r2FromEnv } from "./guild-ladder-store";
import { sharingStore, type Corpus, type R2Config } from "./upload-store";
import { STAMP, stampOf } from "./stored-view-freshness";
import { keep } from "./kept";

/**
 * What collection_gap and gold_ledger answer from (#2267): the rows of players who chose to share them, worked out by
 * the stored-views job so a page request never replays the uploads. The file sits in the private bucket, no route
 * serves it, and each tool still answers for the one install or character it was asked about.
 *
 * It is only as good as the sharing choices its rows were picked under. The publication mark of those very rows is
 * written into the file and compared with the current mark on every answer, so a revoked, expired or hidden share makes
 * the whole file unusable at once, until the job rebuilds it.
 */
export const SHARED_FACTS_KEY = "snapshots/shared-facts.json";
const KEEP_MS = 5 * 60_000;
const TIMEOUT_MS = 10_000;

/** `authority` is the publication mark the rows were picked under; null when they name nobody, so no choice changes them. */
export interface SharedFacts { dataAsOf: string | null; authority: string | null; collection: CollectionFacts; gold: ReturnType<typeof goldFactsFromRecords> }
type StorageDeps = { cloud?: R2Config | null; fetch?: typeof fetch; timeoutMs?: number };

const url = (c: R2Config) => `https://${c.r2AccountId}.r2.cloudflarestorage.com/${c.r2Bucket}/${SHARED_FACTS_KEY}`;
/** The header of a file whose rows name nobody. */
const NOBODY = "none";
const currentMark = async () => (await sharingStore.authorityMark()).key;

export function buildSharedFacts(corpus: Pick<Corpus, "records" | "dataAsOf">, authority: string | null): SharedFacts {
  return {
    dataAsOf: corpus.dataAsOf ?? null, authority,
    collection: collectionFactsFromRecords(corpus.records), gold: goldFactsFromRecords(corpus.records),
  };
}

/** Every field the tools read, so a row that parses never fails in an answer. */
const rows = (value: unknown, text: readonly string[], numbers: readonly string[]) => Array.isArray(value) && value.every((r) =>
  r !== null && typeof r === "object" && text.every((k) => typeof r[k] === "string") && numbers.every((k) => typeof r[k] === "number"));

/** A file without a mark is served whatever the sharing choices, so it may hold only rows that name nobody. */
const namesNobody = ({ collection, gold }: Pick<SharedFacts, "collection" | "gold">) =>
  !collection.owned.length && !gold.snapshots.length && !gold.events.length && !collection.catalog.some((r) => namedRecord(r as unknown as IntakeRecord));

/** Null for a file this code cannot read: the tools then say "not available right now", never "nothing found". */
export function parseSharedFacts(text: string): SharedFacts | null {
  try {
    const raw = JSON.parse(text) as { version?: unknown; facts?: SharedFacts } | null;
    const f = raw?.facts;
    if (raw?.version !== 1 || !f || !(f.dataAsOf === null || typeof f.dataAsOf === "string") || !(f.authority === null || typeof f.authority === "string")) return null;
    return rows(f.collection?.catalog, ["installId", "collection", "source"], ["itemId"]) && rows(f.collection?.owned, ["installId", "collection"], ["itemId"])
      && rows(f.gold?.snapshots, ["installId", "character", "realm", "seenAt"], ["currentCopper", "peakCopper"])
      && rows(f.gold?.events, ["installId", "character", "realm", "category", "seenAt"], ["copper"])
      && f.gold.events.every((e) => (MONEY_CATEGORIES as readonly string[]).includes(e.category))
      && (f.authority !== null || namesNobody(f)) ? f : null;
  } catch { return null; }
}

/** The sharing choices changed after the uploads were read: the rows may hold one that is no longer shared. */
export class SharingChanged extends Error {}

/**
 * Writes the file when the snapshot or the sharing choices moved on. `read` gives the uploads with the mark they were
 * published under (sharingStore.markOf): null when they name nobody, undefined when it is not known. That mark must be
 * the current one after the build, or nothing is written.
 */
export async function writeSharedFacts(opts: { added: number; rebuild?: boolean; dataAsOf: string | null }, deps: StorageDeps & {
  read: () => Promise<{ corpus: Pick<Corpus, "records" | "dataAsOf">; authority: string | null | undefined }>;
}): Promise<{ written: boolean }> {
  const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
  if (!cloud) throw new Error("the stored shared facts need the cloud store");
  const doFetch = deps.fetch ?? fetch;
  const signal = () => AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS);
  if (opts.added <= 0 && !opts.rebuild) {
    const head = await doFetch(await client(cloud).sign(url(cloud), { method: "HEAD" }), { signal: signal() });
    if (head.ok && head.headers.get(STAMP) === stampOf(opts.dataAsOf)) {
      const mark = head.headers.get(AUTHORITY);
      if (mark === NOBODY || mark === await currentMark()) return { written: false };
    }
    if (!head.ok && head.status !== 404) throw new Error(`shared facts freshness failed (${head.status})`);
  }
  const { corpus, authority } = await deps.read();
  if (authority === undefined) throw new SharingChanged("the sharing choices of the uploads read are not known");
  if (authority === null && corpus.records.some(namedRecord)) throw new SharingChanged("rows that name a player came without their sharing choices");
  const facts = buildSharedFacts(corpus, authority);
  if (authority !== null && await currentMark() !== authority) throw new SharingChanged("sharing choices changed during the build");
  const body = JSON.stringify({ version: 1, facts });
  const put = await doFetch(await client(cloud).sign(url(cloud), {
    method: "PUT", body, headers: { "content-type": "application/json", [STAMP]: stampOf(facts.dataAsOf), [AUTHORITY]: authority ?? NOBODY },
  }), { signal: signal() });
  if (!put.ok) throw new Error(`shared facts write failed (${put.status})`);
  // No size: the job prints this result to a public log.
  return { written: true };
}

/** A missing or unreadable file is kept for no time: the next read asks again. */
const stored = keep<SharedFacts | null, { cloud: R2Config; fetch: typeof fetch; timeoutMs: number }>(async ({ cloud, fetch: doFetch, timeoutMs }) => {
  const res = await doFetch(await client(cloud).sign(url(cloud), { method: "GET", headers: { "accept-encoding": "identity" } }), { signal: AbortSignal.timeout(timeoutMs) });
  const facts = res.ok ? parseSharedFacts(await res.text()) : null;
  return { value: facts, keepMs: facts ? KEEP_MS : 0 };
}, { ttlMs: KEEP_MS, share: false });

/** The facts while the sharing choices they were built under still stand, else null. The choices are read after the file. */
export async function loadSharedFacts(deps: StorageDeps = {}): Promise<SharedFacts | null> {
  try {
    const cloud = deps.cloud === undefined ? r2FromEnv() : deps.cloud;
    if (!cloud) return null;
    const facts = await stored.get({ cloud, fetch: deps.fetch ?? fetch, timeoutMs: deps.timeoutMs ?? TIMEOUT_MS });
    return facts && (facts.authority === null || facts.authority === await currentMark()) ? facts : null;
  } catch { return null; }
}
export const forgetSharedFacts = () => stored.forget();
