import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PUBLIC_RECORD_KINDS as PUBLIC_KINDS } from "@everloot/protocol";
import { bodyWith, buildDigest, headOf, pagesStore, readManifest, readRecords, writeBuild } from "@/lib/corpus-pages";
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
const CACHE = { "Cache-Control": "public, max-age=60", "CDN-Cache-Control": "max-age=300, stale-while-revalidate=3600" };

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
    // The route's own no-store, not just data-guard's: the config marks this path for the shared CDN, and a 400 must
    // never be stored even if a cache ignores the status rule.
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
  const credentialed = req.headers.has("cookie") || req.headers.has("authorization");
  // An anonymous caller may share the answer, whether the guard is off (`open`) or on (`anonymous`): the page is
  // identical for every anonymous caller. A keyed or cookie-bearing request never shares it. The Worker's edge cache
  // (lib/cf-edge-cache.ts) stores a shared 200 for 300 s and answers a repeat without running this handler. That is
  // the documented quota trade: repeat reads of the same page within 300 s no longer spend the caller's hourly
  // allowance. Keyed/cookie callers keep their own answer.
  const shared = (admitted.tier === "open" || admitted.tier === "anonymous") && !credentialed;
  const headers = { "Content-Type": "application/json", ...(shared ? CACHE : NO_STORE), ...attributionHeaders() };
  const extra = kinds ? { kinds } : {};
  const tail = (page: object) => ({ ...page, attribution: attribution("/database") });

  // Pages built once per corpus state (lib/corpus-pages.ts, #1919). The build holds only public bytes that are the
  // same for every caller, so keyed and cookie callers read it too; their response stays no-store. Admission and the
  // page cap above have already run. Any gap (no stamp, no authority, no build, a lost chunk) reads the corpus below.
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
  if (digest) {
    const manifest = await readManifest(store, digest);
    if (manifest) {
      const page = pageMeta(new Request(url), manifest.total, at);
      const end = Math.min(manifest.total, at.offset + page.limit);
      const lines = await readRecords(store, digest, manifest, at.offset, end);
      if (lines) {
        const body = bodyWith({ ok: true, ...manifest.head, ...extra, ...tail(page) }, lines);
        return new Response(body, { headers: { ...headers, "X-Everloot-Corpus-Cache": "HIT" } });
      }
    }
  }

  const { corpus, tag } = await uploadStore.loadCorpusTagged();
  if (corpus.unreachable) return NextResponse.json({ ok: false, error: "Public corpus unavailable." }, { status: 503, headers: NO_STORE });
  const wanted = new Set(kinds ?? PUBLIC_KINDS);
  const records = corpus.records.filter((r) => wanted.has(r.kind));
  const { items, page } = pageOf(new Request(url), records, at);
  const response = NextResponse.json(
    { ok: true, ...corpus, ...extra, records: items.map((r) => published(r, secret)), ...tail(page) },
    { headers },
  );
  // Filed only under the state it was read from: an isolate still holding an older corpus than the stamp builds nothing.
  if (digest && tag === stamp) {
    const build = writeBuild(store, digest, headOf(corpus as unknown as Record<string, unknown>),
      records.map((r) => JSON.stringify(published(r, secret))), authority!.until);
    await background(build);
  }
  return response;
}

/** On a Worker the build finishes after the answer (waitUntil); elsewhere (tests, next dev) it is awaited. */
async function background(work: Promise<unknown>): Promise<void> {
  try {
    getCloudflareContext().ctx.waitUntil(work);
    return;
  } catch { /* not on a Worker */ }
  await work;
}
