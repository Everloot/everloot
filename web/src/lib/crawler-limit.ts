/**
 * Slows PerplexityBot, and only PerplexityBot, across the site (#2175). It is not blocked: Everloot wants to be in its
 * search results (docs/SEO.md), and it is told when to come back. scripts/cf-entry.mjs asks this before the page cache
 * and before OpenNext's worker is loaded. Off Cloudflare there is no binding, so nothing is limited.
 */

/** The PERPLEXITY_BOT_LIMIT binding in wrangler.jsonc and wrangler.cron.jsonc: requests per minute, all pages together. */
export const PERPLEXITY_BOT_PER_MINUTE = 20;

/** One key for the crawler, whichever address it calls from. */
const KEY = "perplexitybot";
/** The crawler's whole product, with or without a version. The other characters are the ones RFC 9110 allows in a token. */
const PRODUCT = /^perplexitybot(?:\/[\w!#$%&'*+.^`|~-]+)?$/i;

/**
 * Whether a user agent names PerplexityBot as a product of its own. Perplexity publishes it as an entry in the comment,
 * `Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)`, so an entry there counts, and so
 * does a product outside it. The name inside a longer name, a version, a web address or a sentence does not.
 */
export function isPerplexityBot(agent: string): boolean {
  let depth = 0;
  for (const [piece] of agent.matchAll(/[()]|[^()]+/g)) {
    if (piece === "(") depth++;
    else if (piece === ")") depth = Math.max(0, depth - 1);
    else if (depth < 2 && piece.split(depth ? /;(?:\s+|$)/ : /\s+/).some((entry) => PRODUCT.test(entry.trim()))) return true;
  }
  return false;
}

interface RateLimit { limit(options: { key: string }): Promise<{ success: boolean }> }
export interface CrawlerLimitEnv { PERPLEXITY_BOT_LIMIT?: RateLimit }

/** The 429 for a PerplexityBot request over the limit; null when the request is served as usual. */
export async function crawlerLimited(request: Request, env: CrawlerLimitEnv | undefined): Promise<Response | null> {
  if (!isPerplexityBot(request.headers.get("user-agent") ?? "")) return null;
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
