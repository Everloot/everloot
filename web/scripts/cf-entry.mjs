// The Worker's entry point, copied to .open-next/cf-entry.mjs by scripts/cf-bundle-files.mjs (`main` in
// wrangler.jsonc and wrangler.cron.jsonc). It serves requests through OpenNext's worker, keeps the pages
// next.config.js marks for the CDN in the Cache API (src/lib/cf-edge-cache.ts), and runs the scheduled jobs
// (src/lib/cf-crons.ts), which call the cron routes. OpenNext's Durable Object classes are re-exported.
//
// OpenNext's worker (./worker.js, the whole Next server) is imported on the first request that needs it, not at the
// top (#1923): an edge cache HIT on a new isolate then never evaluates the bundle. The Durable Object classes come
// from their own small modules, the ones ./worker.js itself re-exports, so they do not pull the bundle in either.
// The edge cache's content versions for this build, written next to this file by scripts/cf-bundle-files.mjs from the
// build's own inputs and output. They ship inside the bundle, so they cannot describe another build.
import cacheVersions from "./cache-versions.json";
import { runCrons } from "../src/lib/cf-crons.ts";
import { cachedResponse, logEdgeOutcome, logEdgeStore } from "../src/lib/cf-edge-cache.ts";
import { crawlerLimited } from "../src/lib/crawler-limit.ts";
import { armoryCheckedAtLookup, armoryHideRevisionLookup } from "../src/lib/armory-cache-key.ts";

export { DOQueueHandler } from "./.build/durable-objects/queue.js";
export { DOShardedTagCache } from "./.build/durable-objects/sharded-tag-cache.js";
export { BucketCachePurge } from "./.build/durable-objects/bucket-cache-purge.js";

/** OpenNext's worker, imported once per isolate on the first miss or bypass. */
let worker;
// A failed load is not kept, so the next request tries again instead of failing for the life of the isolate.
const openNext = () =>
  (worker ??= import("./worker.js").then(
    (m) => m.default,
    (error) => {
      worker = undefined;
      throw error;
    },
  ));

/**
 * The home page rendered anew, past Next's saved page and lists: the request Next's own on-demand refresh makes. Its id
 * is the build's, which the server sets when it loads; without it there is no refresh. Never logged or sent out.
 */
async function refreshPage(request, env, ctx) {
  const next = await openNext();
  const id = process.env.NEXT_PREVIEW_MODE_ID;
  if (!id) return null;
  const headers = new Headers(request.headers);
  headers.set("x-prerender-revalidate", id);
  return next.fetch(new Request(request, { headers }), env, ctx);
}

export default {
  async fetch(request, env, ctx) {
    // First, so a request over PerplexityBot's limit reads no cached page and loads no bundle (src/lib/crawler-limit.ts).
    const limited = await crawlerLimited(request, env);
    if (limited) return limited;
    if (typeof caches === "undefined") return (await openNext()).fetch(request, env, ctx);
    // The route's content versions, not the commit: another page's deploy keeps this cache. src/lib/cf-edge-cache.ts
    // also refuses a request that carries a cookie, the account's and session's paths, and a missing version.
    // The copy is read to the end before it is stored, after the response has gone: a page that marks itself
    // degraded is kept a minute, not its full lifetime.
    // An Armory character page is keyed on the character's stored checked_at, and a guild page on the site's hide
    // revision, each read with one small row lookup (src/lib/armory-cache-key.ts); a lookup is only made for a page
    // of its kind that may be cached.
    // The home page carries the hide revision too, and is rendered again when Next's saved page is from before it.
    // Each request logs one line with its cache outcome (HIT, MISS, MOVED or BYPASS:<reason>), so a
    // `wrangler tail` sample puts the outcome next to its CPU time. The line carries the request's shape (query length,
    // known parameter names, header facts, data center) and, on a lookup, the cache key's hash and its redacted query;
    // each MISS also logs its write attempt (PUT-RESOLVED, PUT-SKIP or PUT-FAIL). Only allowlisted names and values
    // are written, never free text, a path or an address.
    return cachedResponse(request, cacheVersions, async (r) => (await openNext()).fetch(r, env, ctx), caches.default, ctx, {
      characterCheckedAt: armoryCheckedAtLookup(env),
      hideRevision: armoryHideRevisionLookup(env),
      refresh: (r) => refreshPage(r, env, ctx),
      onOutcome: logEdgeOutcome,
      onStore: logEdgeStore,
    });
  },

  // Each job runs as its own request through the Worker's self-binding (src/lib/cf-crons.ts). EVERLOOT_CRON_WORKER
  // says which jobs this Worker runs: the cron Worker runs them, and the site keeps only SITE_JOBS once it is "1".
  async scheduled(controller, env) {
    await runCrons(controller.cron, env);
  },
};
