import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PUBLIC_RECORD_KINDS as PUBLIC_KINDS } from "@everloot/protocol";
import {
  bodyWith, buildDigest, claimBuild, fitsBuild, headOf, pagesStore, readManifest, readRecords, releaseBuild, waitForBuild, writeBuild,
} from "@/lib/corpus-pages";
import { admit, attribution, attributionHeaders, badPage, pageMeta, pageOf, pageRequest } from "@/lib/data-guard";
import { published, publicInstallId, publicInstallSecret } from "@/lib/public-install";
import { sharingStore, uploadStore } from "@/lib/upload-store";
import { recordUsage } from "@/lib/usage-metrics";
export const dynamic = "force-dynamic";

/*
 * Records leave the site with a per-install pseudonym in place of the addon's install id (lib/public-install.ts),
 * so anyone can count installs without learning the id. The site's own pages and MCP endpoints read the corpus in process.
 */

const NO_STORE = { "Cache-Control": "no-store", "CDN-Cache-Control": "private, no-store" };
/** Seconds a caller is asked to wait when another request's build still holds its claim after the full wait. */
const BUSY_RETRY_SECONDS = 5;

/**
 * `?kinds=a,b` returns only those record kinds, so an MCP tool fetches what it reads, not the whole corpus.
 * `?offset=` and `?limit=` page through it; with the data guard on, a page is capped (see lib/data-guard.ts)
 * and `next` links the following page.
 */
export async function GET(req: Request) {
  recordUsage("api.corpus_public");
  const param = new URL(req.url).searchParams.get("kinds");
  const kinds = param === null ? null : [...new Set(param.split(",").map((k) => k.trim()).filter(Boolean))].sort();
  if (kinds && (kinds.length === 0 || kinds.some((k) => !PUBLIC_KINDS.includes(k)))) {
    return NextResponse.json({ ok: false, error: "Unknown record kind." }, { status: 400, headers: NO_STORE });
  }
  const admitted = await admit(req, "corpus");
  if (admitted instanceof Response) return admitted;
  const at = pageRequest(req, admitted.pageMax);
  if (!at) {
    // The route's own no-store, not just data-guard's: no answer from this path is ever stored (see below).
    const bad = badPage();
    return new Response(bad.body, { status: bad.status, headers: { "Content-Type": "application/json", ...NO_STORE } });
  }
  const secret = publicInstallSecret();
  // Canonical pagination links and the kinds echo must agree across equivalent cache keys.
  const url = new URL(req.url);
  url.search = "";
  if (kinds) url.searchParams.set("kinds", kinds.join(","));
  url.searchParams.set("offset", String(at.offset));
  if (at.limit !== null) url.searchParams.set("limit", String(at.limit));
  url.searchParams.sort();
  // No answer is kept above this handler, for any caller: the Worker's edge cache (lib/cf-edge-cache.ts) bypasses this
  // path and the CDN header says no-store. Every call is admitted (and counted) above, and is answered under the
  // corpus state and publication authority of that moment, so a revoke, an opt-out or an expiry applies to the next
  // call (#1919). What makes a repeat cheap is the stored build below, not a stored response.
  const headers = { "Content-Type": "application/json", ...NO_STORE, ...attributionHeaders() };
  const extra = kinds ? { kinds } : {};
  const tail = (page: object) => ({ ...page, attribution: attribution("/database") });

  // Pages built once per corpus state (lib/corpus-pages.ts, #1919). The build holds only public bytes that are the
  // same for every caller, so keyed and cookie callers read it too. Admission and the page cap above have already
  // run. Any gap (no stamp, no authority, no build, a lost chunk) reads the corpus below.
  const store = pagesStore();
  const [stamp, authority] = store
    ? await Promise.all([uploadStore.loadCorpusStamp(), sharingStore.authorityMark().catch(() => null)])
    : [null, null];
  const digest = stamp && authority ? buildDigest({
    stamp,
    authority: authority.key,
    kinds: kinds ?? ["*"],
    commit: process.env.EVERLOOT_COMMIT_SHA || "local",
    secretId: secret ? publicInstallId("corpus-cache", secret) : "no-pseudonyms",
  }) : null;
  const fromBuild = async (manifest: Awaited<ReturnType<typeof readManifest>>) => {
    if (!manifest || !digest) return null;
    const page = pageMeta(new Request(url), manifest.total, at);
    const end = Math.min(manifest.total, at.offset + page.limit);
    const lines = await readRecords(store, digest, manifest, at.offset, end);
    if (!lines) return null;
    const body = bodyWith({ ok: true, ...manifest.head, ...extra, ...tail(page) }, lines);
    return new Response(body, { headers: { ...headers, "X-Everloot-Corpus-Cache": "HIT" } });
  };
  const hit = digest ? await fromBuild(await readManifest(store, digest)) : null;
  if (hit) return hit;
  // One request builds a missing key; others that arrive meanwhile wait for its build for as long as its claim holds,
  // however slow, instead of each reading and serialising the whole corpus. A claim freed with no build reads the
  // corpus without storing it; a claim still held at the end of the wait is answered busy, never with a second read.
  let claimed = digest ? await claimBuild(store, digest) : false;
  if (digest && !claimed) {
    const result = await waitForBuild(store, digest);
    if (result === "busy") {
      return NextResponse.json({ ok: false, error: "Public corpus is being prepared. Retry shortly." },
        { status: 503, headers: { ...NO_STORE, "Retry-After": String(BUSY_RETRY_SECONDS) } });
    }
    const waited = await fromBuild(result);
    if (waited) return waited;
  }

  try {
    const { corpus, tag } = await uploadStore.loadCorpusTagged(stamp);
    if (corpus.unreachable) return NextResponse.json({ ok: false, error: "Public corpus unavailable." }, { status: 503, headers: NO_STORE });
    const wanted = new Set(kinds ?? PUBLIC_KINDS);
    const records = corpus.records.filter((r) => wanted.has(r.kind));
    const { items, page } = pageOf(new Request(url), records, at);
    const response = NextResponse.json(
      { ok: true, ...corpus, ...extra, records: items.map((r) => published(r, secret)), ...tail(page) },
      { headers },
    );
    // Filed only under the state and authority it was rendered from: a corpus older than the stamp, or records
    // checked against another authority than the mark this request read (a grant expired or was revoked in
    // between), build nothing. A build too large to store is skipped before any record is serialised.
    const mark = sharingStore.markOf(corpus.records);
    if (claimed && tag === stamp && (mark === null || mark === authority!.key) && fitsBuild(records.length)) {
      const key = digest!;
      claimed = false;
      await background(writeBuild(store, key, headOf(corpus as unknown as Record<string, unknown>), records,
        (r) => JSON.stringify(published(r, secret)), authority!.until).finally(() => releaseBuild(store, key)));
    }
    return response;
  } finally {
    if (claimed) await releaseBuild(store, digest!);
  }
}

/** On a Worker the build finishes after the answer (waitUntil); elsewhere (tests, next dev) it is awaited. */
async function background(work: Promise<unknown>): Promise<void> {
  try {
    getCloudflareContext().ctx.waitUntil(work);
    return;
  } catch { /* not on a Worker */ }
  await work;
}
