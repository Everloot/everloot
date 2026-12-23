/**
 * Slows PerplexityBot, and only PerplexityBot, across the site (#2175). It is not blocked: Everloot wants to be in its
 * search results (docs/SEO.md), and it is told when to come back. scripts/cf-entry.mjs asks this before the page cache
 * and before OpenNext's worker is loaded. Off Cloudflare there is no binding, so nothing is limited.
 */

/** The PERPLEXITY_BOT_LIMIT binding in wrangler.jsonc and wrangler.cron.jsonc: requests per minute, all pages together. */
export const PERPLEXITY_BOT_PER_MINUTE = 20;

/** One key for the crawler, whichever address it calls from. */
const KEY = "perplexitybot";
/** The crawler's product token, whole: not `Perplexity-User` (a person asked for the page) and not a longer name. */
const TOKEN = /(?<![\w-])perplexitybot(?![\w-])/i;

interface RateLimit { limit(options: { key: string }): Promise<{ success: boolean }> }
export interface CrawlerLimitEnv { PERPLEXITY_BOT_LIMIT?: RateLimit }

/** The 429 for a PerplexityBot request over the limit; null when the request is served as usual. */
export async function crawlerLimited(request: Request, env: CrawlerLimitEnv | undefined): Promise<Response | null> {
  if (!TOKEN.test(request.headers.get("user-agent") ?? "")) return null;
  // The rules stay readable, so the crawler can always see what it may fetch.
  if (new URL(request.url).pathname === "/robots.txt") return null;
  try {
    const limiter = env?.PERPLEXITY_BOT_LIMIT;
    if (!limiter || (await limiter.limit({ key: KEY })).success) return null;
  } catch {
    return null; // A limiter that fails never costs anyone a page.
  }
  return new Response("Too many requests. Try again in 60 seconds.\n", {
    status: 429,
    headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "60", "cache-control": "no-store" },
  });
}
