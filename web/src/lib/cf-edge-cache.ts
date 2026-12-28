/**
 * The Worker's edge cache (web/scripts/cf-entry.mjs). next.config.js marks the public pages
 * that read no cookies with `CDN-Cache-Control` (Next sends `private, no-store` to browsers on dynamic pages, so
 * the CDN-specific header carries the edge lifetime). A Worker's own responses skip
 * Cloudflare's cache, so the entry keeps them in the Cache API instead, for the same lifetime.
 *
 * Only a GET (or HEAD using its GET copy) without credentials (a Cookie or an Authorization header), answered 200 with
 * `CDN-Cache-Control: max-age=N`, no `Set-Cookie` and no `Vary` on credentials, is kept. The pages that hold a
 * session or the account (data/protected-paths.json) never reach the cache at all. The key carries the content
 * versions the entry is built with, not the deployed commit: a deploy that changes another page, a test or an
 * API route keeps the public pages it did not change. A content change starts those pages on a new key, so an
 * old page is never served after its data changed and never outlives its lifetime. Browsers get the response's
 * own headers either way.
 *
 * The signed-out home page (`/`) and the empty chat page (`/chat`) are shared too, at exactly those two addresses
 * (#2340). A session cookie or an Authorization header skips the cache for both.
 */
import PROTECTED_PATHS from "../data/protected-paths.json";
import AD_FREE_PATHS from "../data/ad-free-paths.json";
import {
  ITEM_BINDING_SLUGS, ITEM_DETAIL_PARAMS, ITEM_DETAIL_PATH, ITEM_LIST_PARAMS, ITEM_LIST_PATH, ITEM_PROFESSION_SLUGS,
  ITEM_QUALITY_SLUGS, ITEM_SLOT_SLUGS, ITEM_SORT_KEYS, ITEM_SOURCE_SLUGS, NPC_RANK_SLUGS, NPC_REACTION_KEYS, NPC_SORT_KEYS,
  NPC_TYPE_SLUGS, databaseKeyQuery, itemListMove,
} from "./database-cache-key";
import { armoryCachedPage, armoryGuildKeyQuery, hasSessionCookie, type ArmoryCachedPage, type CheckedAtLookup, type HideRevisionLookup } from "./armory-cache-key";
import { changesKeyQuery, changesPath } from "./changes-cache-key";
import { loreBrowseKeyQuery, loreBrowsePath } from "./lore-cache-key";
import { playersKeyQuery, playersPath } from "./people-cache-key";
import { rankingsKeyQuery, rankingsPath } from "./rankings-cache-key";
export { ITEM_DETAIL_PARAMS, ITEM_LIST_PARAMS } from "./database-cache-key";

export const ORIGINAL_CACHE_CONTROL = "x-everloot-browser-cache-control";

/**
 * The routes that sign a visitor in, read or change the session, or sit behind a purchase: auth, the signed-in
 * visitor's own data and home page, the chat answers, sign-in, sign-up and password reset, and a cart. Matched by
 * route, before any lookup, so no header a handler sets can put one of them in the shared cache. `/cart` and
 * `/api/cart` have no route today; they are listed so a later one is private from its first deploy.
 */
const SESSION_PATHS: readonly string[] = ["/api/auth", "/api/assistant-oauth", "/mcp/character", "/api/me", "/me", "/home", "/api/chat", "/tools/gold-ledger", "/sign-in", "/sign-up", "/reset-password", "/cart", "/api/cart"];

/**
 * The pages that hold a session or the account, and the ad-free pages (data/ad-free-paths.json): the Blizzard
 * auction page and the armory may show nothing older than 30 days, and a shared copy would outlive that. They are never looked up
 * in, or stored in, the shared cache.
 */
const PRIVATE_PATHS: readonly string[] = [...PROTECTED_PATHS, ...AD_FREE_PATHS, ...SESSION_PATHS];
/** The two pages every signed-out visitor gets alike (#2340), each matched exactly as sent. */
const HOME_PAGE = "/";
const CHAT_PAGE = "/chat";
const signedOutPage = (pathname: string): boolean => pathname === HOME_PAGE || pathname === CHAT_PAGE;

export function isPrivatePath(pathname: string): boolean {
  // The exceptions inside an ad-free tree, each matched exactly as sent. First, an Armory guild or character page
  // (armory-cache-key.ts). Its shared copy lives at most an hour, well inside the 30 days Blizzard data may be kept.
  if (armoryCachedPage(pathname)) return false;
  // Second, the /rankings hub, its three population rankings and the player directory (rankings-cache-key.ts,
  // people-cache-key.ts), kept at most 15 minutes. Every other path in an ad-free tree stays private.
  if (rankingsPath(pathname) || playersPath(pathname)) return false;
  // Third, the empty chat page itself: its HTML holds no chat and no account. Everything under /chat/ stays private.
  if (pathname === CHAT_PAGE) return false;
  // The router reads the decoded path, so `/%6De` is `/me`: match what it will serve. An undecodable path is refused.
  let route: string;
  try {
    route = decodeURIComponent(pathname).replace(/\/{2,}/g, "/").toLowerCase();
  } catch {
    return true;
  }
  return PRIVATE_PATHS.some((p) => route === p || route.startsWith(`${p}/`));
}

/**
 * The site's hover cards (app/card/[type]/[id], and the old /database/card path): JSON that reads no cookie and no header. A signed-in visitor,
 * or one Cloudflare has cleared after a challenge, sends cookies with every same-site fetch, and a cookie bypasses the
 * shared cache, so their cards were rendered on every hover. The entry takes the credentials off these requests before
 * the lookup and before the handler, so the card cannot depend on what it never sees. Matched on the path as sent: a
 * spelling this does not match keeps its credentials and bypasses the cache, as before.
 */
const CREDENTIAL_FREE_PATH = /^\/(?:database\/)?card\/(?:item|npc|quest|object|spell|vendor)\/[1-9]\d{0,9}$/;
/**
 * An approved player screenshot's file (app/screenshots/file/[id]): the route reads no session and serves only what the
 * database calls approved, so it drops credentials like the cards, and every visitor shares the one edge copy.
 */
const SCREENSHOT_FILE_PATH = /^\/screenshots\/file\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The public Auction House pages read only the market rollup, its stored history and item names: no cookie, no
 * header and no install id. The browse page (`/tools/auctions`), a realm's page and an item's price page (on one
 * realm, or `item/<id>` across realms) drop credentials like the hover cards. The realm must already be the
 * lower-case slug the page serves, so a spelling the page redirects keeps its credentials. The daily reports
 * (`report`, its date pages and their cards and feed) are frozen public JSON, so they drop credentials too; every
 * other tool is left out: the collections page shows one install's progress, and the Blizzard auction page is
 * private.
 */
const AUCTION_REPORT_PATH = /^\/tools\/auctions\/report(?:\/(?:\d{4}-\d{2}-\d{2}(?:\/(?:card\.png|opengraph-image))?|feed\.xml|opengraph-image))?$/;
function credentialFreeAuctionPath(pathname: string): boolean {
  if (pathname === "/tools/auctions" || AUCTION_REPORT_PATH.test(pathname)) return true;
  const item = AUCTION_ITEM_PATH.exec(pathname) ?? AUCTION_CHANGES_PATH.exec(pathname);
  if (item) return plainRealm(item[1]);
  const list = AUCTION_LIST_PATH.exec(pathname);
  return list?.[1] !== undefined && plainRealm(list[1]);
}

/**
 * The public pages that next.config.js already keeps at the CDN (src/lib/cache-policy.js) and whose pages call
 * neither `cookies()` nor `headers()`: the database lists and detail pages, the census, the map, changes, the search
 * page and its suggest box, and the brief tools that price from the market rollup or the corpus. They render the
 * same HTML for every visitor. A signed-in visitor, or one Cloudflare cleared after a challenge (cf_clearance),
 * sends a cookie on every request; without this the edge cache refused all of their requests and rendered each page
 * again. `withoutCredentials` treats such a request as the anonymous one before the lookup and before the handler,
 * so the page cannot depend on what it never sees. Everything else (the account, the chat, the people search, the
 * ad-free trees) keeps its credentials and bypasses the cache. `/search/people` is separate on purpose: it is
 * `private, no-store` and rate-limited.
 */
const PUBLIC_CATALOG_PATH = /^\/(?:database|census|map|changes)(?:\/|$)|^\/tools\/(?:bags|disenchanting|farming-routes|professions)(?:\/|$)/;
const PUBLIC_SEARCH_PATH = /^\/search(?:\/suggest)?\/?$/;

/**
 * The query of a lore browse list, a /rankings page, the player directory or /changes, written one way: the key and the render
 * both use it. The home and chat pages read no query on the server, so theirs is empty. "invalid" is rendered as sent
 * and never stored; null is any other route.
 */
function listKeyQuery(url: URL): [string, string][] | "invalid" | null {
  if (signedOutPage(url.pathname)) return [];
  return loreBrowseKeyQuery(url.pathname, url.searchParams)
    ?? rankingsKeyQuery(url.pathname, url.searchParams)
    ?? playersKeyQuery(url.pathname, url.searchParams)
    ?? changesKeyQuery(url.pathname, url.searchParams);
}

/** The pages that name characters or guilds: their key carries the site's hide counter, so a hide shows at once. */
const namesPlayers = (pathname: string): boolean => pathname === HOME_PAGE || pathname === "/rankings" || playersPath(pathname);

/** The request without its Cookie and Authorization headers on a route that reads neither; any other request as it is. */
export function withoutCredentials(req: Request): Request {
  if (!(req.headers.has("cookie") || req.headers.has("authorization"))) return req;
  const url = new URL(req.url);
  const pathname = url.pathname;
  // A HEAD keeps what it was sent with, except on the home and chat pages: there it finds the copy a GET would.
  if (req.method !== "GET" && !(req.method === "HEAD" && signedOutPage(pathname))) return req;
  // A route the shared cache refuses by route keeps its credentials: the handler may read them.
  if (isPrivatePath(pathname)) return req;
  const armory = armoryCachedPage(pathname);
  // The character page reads no cookie and no header. The guild page reads the session only to show a signed-in
  // visitor the claim/edit link, so a session cookie or an Authorization header keeps its credentials (and bypasses
  // the cache); any other cookie, such as cf_clearance after a challenge, is dropped.
  if (armory?.kind === "guild" && (req.headers.has("authorization") || hasSessionCookie(req.headers.get("cookie")))) return req;
  // A lore list, a population ranking, the rankings hub, the player directory, the signed-out home page or the empty
  // chat page reads neither (a test guards it), but a signed-in visitor still skips the shared copy: a session cookie or
  // an Authorization header stays on the request. A query that is never stored, such as a name search, keeps what it was sent with. /changes is a public catalog page
  // (PUBLIC_CATALOG_PATH): it is the same for everyone, so a signed-in visitor shares its copy, as before.
  const list = listKeyQuery(url);
  if (list === "invalid") return req;
  if (list !== null && !changesPath(pathname) && (req.headers.has("authorization") || hasSessionCookie(req.headers.get("cookie")))) return req;
  if (list === null && !armory && !CREDENTIAL_FREE_PATH.test(pathname) && !SCREENSHOT_FILE_PATH.test(pathname) && !PUBLIC_CATALOG_PATH.test(pathname)
    && !PUBLIC_SEARCH_PATH.test(pathname) && !credentialFreeAuctionPath(pathname)) return req;
  const headers = new Headers(req.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  return new Request(req.url, { method: req.method, headers });
}

/**
 * Headers Next's router sends for a React Server Components payload instead of HTML. The Cache API ignores
 * `Vary`, so a request carrying any of them (or `_rsc`) bypasses the shared cache: an RSC payload can never be
 * stored under the HTML page's key, nor the HTML served to the router.
 */
const RSC_HEADERS = ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url"];

/**
 * Whether a request may be answered from, or stored in, the shared cache. A Cookie or an Authorization header
 * bypasses it outright: the Cache API ignores `Vary`, so a request that could carry a session must never read a
 * copy rendered for someone else, even when the page nominally reads no cookie. The protected pages (the chat
 * keys, the account, the saved builds) bypass it too, before any lookup.
 */
export function edgeCacheable(req: Request): boolean {
  if (req.method !== "GET" || req.headers.has("authorization") || req.headers.has("cookie") || req.headers.get("range")) return false;
  if (RSC_HEADERS.some((h) => req.headers.has(h))) return false;
  const url = new URL(req.url);
  if (isPrivatePath(url.pathname)) return false;
  if (url.pathname === CORPUS_PATH) return false;
  if (url.searchParams.has("_rsc")) return false;
  if (url.pathname.startsWith("/tools/professions/") && url.searchParams.has("character")) return false;
  // Market choices on NPC drops and one-off farming searches must reach the page as entered.
  if (/^\/database\/npcs\/[1-9]\d*\/?$/.test(url.pathname) && ["market", "realm", "house"].some((key) => url.searchParams.has(key))) return false;
  if (url.pathname === "/tools/farming-routes" && ["q", "paceMin", "paceMax"].some((key) => url.searchParams.get(key)?.trim())) return false;
  // A name search on an item list is one-off text: caching it only fills the cache with keys nobody repeats.
  if (ITEM_LIST_PATH.test(url.pathname) && url.searchParams.getAll("q").some((v) => v.trim() !== "")) return false;
  // A query the page would answer 404 must not share a key with the 200 page it is not, and is never stored.
  if (databaseKeyQuery(url.pathname, url.searchParams) === "invalid") return false;
  if (armoryCachedPage(url.pathname) && !armoryPageLoad(req, url)) return false;
  if (listKeyQuery(url) === "invalid") return false;
  if ((rankingsPath(url.pathname) || playersPath(url.pathname) || signedOutPage(url.pathname)) && !documentLoad(req)) return false;
  // Next refreshes a stored page with a request of its own; a shared copy would answer it and the page would never renew.
  if (signedOutPage(url.pathname) && REVALIDATION_HEADERS.some((h) => req.headers.has(h))) return false;
  return true;
}

/**
 * Whether an Armory page request is a plain page load the cache may answer. The status message after "Update
 * character" (`?refresh=`) is one player's answer and is never shared.
 */
function armoryPageLoad(req: Request, url: URL): boolean {
  return !url.searchParams.has("refresh") && documentLoad(req);
}

/**
 * Whether a request for an ad-free page is a plain page load. A fetch from an open page (Sec-Fetch-Dest other
 * than document or iframe) gets middleware's "document of its own" answer, never a page, so it must reach middleware;
 * a browser prefetch (Sec-Purpose or Purpose: prefetch) is not stored either.
 */
function documentLoad(req: Request): boolean {
  const dest = req.headers.get("sec-fetch-dest");
  if (dest !== null && dest !== "document" && dest !== "iframe") return false;
  return ![req.headers.get("sec-purpose"), req.headers.get("purpose"), req.headers.get("x-purpose")].some((v) => v !== null && /prefetch/i.test(v));
}

/**
 * The public corpus feed (app/api/corpus/public/route.ts) is never answered from here: each call must pass admission
 * and be answered under the publication authority of that moment, so a stored answer could skip the quota or outlive
 * a revoke. The route keeps its own per-state build instead (lib/corpus-pages.ts, #1919).
 */
const CORPUS_PATH = "/api/corpus/public";

/**
 * The query parameters the browse page and a realm's page read: `ahQuery` in app/tools/auctions/browse.ts, where
 * `realms=all` asks for every realm in one list, plus `realm` and `item` for the legacy `/tools/auctions?realm=…&item=…` form the page still redirects from. A changes
 * view and a realm's item page read only `house`; the cross-realm item page and a report read none
 * (auctionKeyParams). A parameter no page reads (a scraper's random tag, a campaign's `?ref`) is dropped from every
 * auction key, so one page does not mint an unbounded number of misses. cf-edge-cache.test.ts holds every parameter
 * the pages' own links write to this list.
 */
export const AUCTION_PARAMS: ReadonlySet<string> = new Set([
  "q", "house", "ruleset", "region", "class", "sub", "slot", "quality", "lvl", "moved", "sort", "page", "realm", "realms", "item",
]);
/** A realm's changes view and a realm's item page read only the house; the cross-realm item page and a report read no query. */
const AUCTION_CHANGES_PARAMS: ReadonlySet<string> = new Set(["house"]);
const EMPTY_PARAMS: ReadonlySet<string> = new Set();
const AUCTION_PATH = /^\/tools\/auctions(?:\/|$)/;

/** The market prices answer is the same whatever order `items` comes in and whatever case `house` is asked in. */
const MARKET_PRICES_PATH = "/api/market/prices";

/**
 * Parameters a campaign or bot appends that no page reads, and this cache's own markers (`__edge_*`): a request
 * that carries one, once or repeated, gets the key it would have without it, and cannot choose its own version.
 * They are dropped from every key.
 */
const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  "_", "_ga", "_gl", "cache", "cachebust", "cb", "dclid", "fbclid", "gbraid", "gclid", "igshid", "mc_cid", "mc_eid",
  "msclkid", "nocache", "oly_anon_id", "oly_enc_id", "ref_src", "ref_url", "srsltid", "twclid", "vero_id", "wbraid",
  "yclid", "__edge_build", "__edge_version",
]);
const isTracking = (k: string) => TRACKING_PARAMS.has(k) || k.startsWith("utm_");

/**
 * The content versions the Worker has this deploy, from scripts/cache-versions.mjs. `template` is the committed
 * rendering source, so a markup change is its own version instead of a number raised by hand; `data` is the game
 * files, `knowledge` the kb tree plus the D1 release, `addon` the public zips plus the owner-approved source list.
 */
export interface EdgeCacheVersions {
  template: string;
  data: string;
  knowledge: string;
  addon: string;
}

/** Every version must be present: a missing one would make unrelated deploys share a key ("dev"). */
export function versionsComplete(versions: EdgeCacheVersions): boolean {
  return [versions.template, versions.data, versions.knowledge, versions.addon].every((v) => typeof v === "string" && v.length > 0);
}

const HOME_PATH = /^\/(?:home\/?)?$/;
const DATA_PATH = /^\/(?:database(?:\/|$)|map(?:\/|$)|tools\/(?:talents|professions|legacy)(?:\/|$))/;
const ADDON_PATH = /^\/(?:addon(?:\/|$)|addons(?:\/|$))/;
const KNOWLEDGE_PATH = /^\/(?:changes(?:\/|$)|guides(?:\/|$)|lore(?:\/|$)|news(?:\/|$)|search(?:\/|$)|wiki(?:\/|$))/;

/**
 * The version a route's cached copy belongs to. The home page reads the game files, the knowledge timeline and
 * the addon release, the chat page the game files' icons and the knowledge files, and the sitemap lists data, knowledge and addon pages, so both follow all three. Data pages
 * follow the game files and the knowledge files they join; changes, guides, lore, news, search and wiki follow
 * the knowledge release; addon pages follow the zips and the ecosystem snapshot they join. Every page follows the
 * template version, so a markup change refreshes all of them. A route outside these groups keeps only the template
 * version: a change to an account, API or test file does not empty the public cache.
 */
export function cacheVersionFor(pathname: string, versions: EdgeCacheVersions): string {
  const t = versions.template;
  if (HOME_PATH.test(pathname)) return `h.${versions.data}.${versions.knowledge}.${versions.addon}.${t}`;
  if (pathname === CHAT_PAGE) return `c.${versions.data}.${versions.knowledge}.${t}`;
  if (pathname === "/sitemap.xml") return `s.${versions.data}.${versions.knowledge}.${versions.addon}.${t}`;
  if (ADDON_PATH.test(pathname)) return `a.${versions.addon}.${versions.knowledge}.${t}`;
  if (DATA_PATH.test(pathname)) return `d.${versions.data}.${versions.knowledge}.${t}`;
  if (KNOWLEDGE_PATH.test(pathname)) return `k.${versions.knowledge}.${t}`;
  return `t.${t}`;
}

/** Routes that match their text in lower case: one key for every case and outer spacing of `q`. */
const CASELESS_Q: ReadonlySet<string> = new Set(["/api/suggest", "/search", "/search/suggest"]);

/**
 * The cache key: the URL plus the route's content version, so a deploy only starts an empty cache for the pages
 * whose content changed. Parameters the page never reads (tracking tags, cache busters bots add, this cache's own
 * markers) are dropped and the rest ordered by name on every route, so they cannot mint an unbounded number of
 * misses; the /database pages keep only the parameters and values they read (a query the page would answer 404 is
 * never stored), and the Auction House pages keep only the parameters they read. Meaningful values stay,
 * and different ones are different keys. The market prices answer does not change with the order of `items` or the
 * case of `house`, so those two are normalised. The values of one repeated name keep the order they came in: a page
 * reads the first of them, so `?realm=a&realm=b` and `?realm=b&realm=a` are different pages and must not share a key.
 */
export function edgeCacheKey(req: Request, version: string): Request {
  const url = new URL(req.url);
  const db = databaseKeyQuery(url.pathname, url.searchParams);
  const armory = armoryCachedPage(url.pathname);
  const list = listKeyQuery(url);
  const kept = armory
    ? armoryKeyParams(armory, url.searchParams)
    : list !== null && list !== "invalid"
    ? list
    : db !== null
    // An invalid query is not stored; the uncacheable raw key is only used if a caller asked for one.
    ? (db === "invalid" ? [...url.searchParams].filter(([k]) => !isTracking(k)) : db)
    : AUCTION_PATH.test(url.pathname)
      ? [...url.searchParams].filter(([k]) => auctionKeyParams(url.pathname).has(k))
      : [...url.searchParams].filter(([k]) => !isTracking(k));
  // Array.prototype.sort is stable: equal names stay in request order.
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  // Search and the suggest boxes answer `Thunder` and `thunder ` alike (they match in lower case), so they share a key.
  if (CASELESS_Q.has(url.pathname)) for (const pair of kept) if (pair[0] === "q") pair[1] = pair[1].trim().toLowerCase();
  // The market prices endpoint returns its rows most units first whatever order the ids were asked in, and a house
  // in any case is the same house, so those two spellings must not split the entry.
  if (url.pathname === MARKET_PRICES_PATH) {
    for (const pair of kept) {
      if (pair[0] === "house") pair[1] = pair[1].toLowerCase();
      if (pair[0] === "items") pair[1] = [...new Set(pair[1].split(","))].sort((a, b) => Number(a) - Number(b)).join(",");
    }
  }
  url.search = new URLSearchParams(kept).toString();
  url.searchParams.set("__edge_version", version || "unknown");
  return new Request(url.toString(), { method: "GET" });
}

/**
 * Seconds the shared cache may keep this response, from `CDN-Cache-Control: max-age`; null when it must not.
 * The Cache API ignores `Vary`, so a response that varies on a credential (or on everything) is refused, as is a
 * private or no-store CDN lifetime even if it also names a max-age.
 */
export function edgeTtl(res: Response): number | null {
  if (res.status !== 200 || res.headers.has("set-cookie")) return null;
  const cdn = res.headers.get("cdn-cache-control") ?? "";
  if (/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(cdn)) return null;
  const vary = res.headers.get("vary")?.toLowerCase() ?? "";
  if (vary.split(",").some((v) => ["*", "cookie", "authorization"].includes(v.trim()))) return null;
  const m = cdn.match(/(?:^|,)\s*max-age=(\d+)/i);
  const ttl = m ? Number(m[1]) : 0;
  return ttl > 0 ? ttl : null;
}

/**
 * A page that rendered without data it could not read (upload storage or the private game files out of reach)
 * says so with this element (components/EdgeDegraded.tsx). The first render after a deploy is the one the cache
 * keeps, so a read that failed then would otherwise show for the page's whole lifetime.
 */
export const DEGRADED_META = "everloot-degraded";
/** Seconds the shared cache keeps a degraded page: long enough to spare storage during an outage, short enough to heal. */
export const DEGRADED_TTL = 60;
const DEGRADED_TAG = `<meta name="${DEGRADED_META}"`;

/** Whether the HTML carries the marker element. Page text is escaped and the router payload is JSON, so only the element matches. */
export const edgeDegraded = (html: string): boolean => html.includes(DEGRADED_TAG);

/**
 * The home page names the hide counter its guild list was read under with this element (app/page.tsx). Next keeps that
 * page for minutes, so the page it hands out can be older than the counter in the key (#2340).
 */
export const HIDE_REVISION_META = "everloot-hide-revision";
/** The element's value on a page without a guild list: no hide can change it. */
export const HIDE_REVISION_NONE = "none";
/** Its value on a page whose guild list could not be read, so it shows none: served and never stored. */
export const HIDE_REVISION_UNREAD = "unread";
/** Its value on a page with a guild list but no counter: only a render made for this request is served, and never stored. */
export const HIDE_REVISION_UNKNOWN = "unknown";
const HIDE_REVISION_TAG = new RegExp(`<meta name="${HIDE_REVISION_META}" content="([^"]{1,32})"`);

/**
 * How a home page's guild list stands to the counter read before it was asked for: "safe" cannot hold a guild hidden
 * by then (no list, or a newer one) but is not this counter's page; "unknown" does not say.
 */
function hideStamp(html: string, token: string): "current" | "safe" | "older" | "unknown" {
  const stamp = HIDE_REVISION_TAG.exec(html)?.[1];
  if (stamp === HIDE_REVISION_NONE || stamp === token) return "current";
  if (stamp === HIDE_REVISION_UNREAD) return "safe";
  if (stamp === undefined || !/^\d+$/.test(stamp) || !/^\d+$/.test(token)) return "unknown";
  return BigInt(stamp) < BigInt(token) ? "older" : "safe";
}

/** What a browser sends to be told "your copy is still good" (304) instead of getting the page. */
const VALIDATORS = ["if-none-match", "if-modified-since"];

function withoutValidators(req: Request): Request {
  if (!VALIDATORS.some((name) => req.headers.has(name))) return req;
  const headers = new Headers(req.headers);
  for (const name of VALIDATORS) headers.delete(name);
  return new Request(req, { headers });
}

/** Headers that describe the page they came with, not the short one sent in its place. */
const PAGE_HEADERS = ["content-length", "content-encoding", "etag", "last-modified", "link"];

/** The answer when every home page at hand may still show a guild that is now hidden: no list, and kept nowhere. */
function homeUnavailable(from: Response): Response {
  const headers = new Headers(from.headers);
  for (const name of PAGE_HEADERS) headers.delete(name);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "private, no-store");
  headers.set("cdn-cache-control", "private, no-store");
  headers.set("retry-after", "10");
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width"/><title>Everloot</title></head>`
    + `<body><h1>Everloot</h1><p>The home page is being updated. <a href="/">Try again</a> in a moment.</p>`
    + `<p>The rest of the site is open: <a href="/database">Database</a>, <a href="/guides">Guides</a>, <a href="/addon">Addon</a>.</p></body></html>`,
    { status: 503, headers },
  );
}

/**
 * The home page to answer with, and whether it may be stored under `token`. A page older than the counter, or one
 * that does not say, is rendered again once. When that fails or is still older, the visitor gets homeUnavailable, never
 * the older list. A page that is not the counter's own is served and not stored.
 */
async function homeUnder(token: string, res: Response, refresh: () => Promise<Response | null>): Promise<{ res: Response; keep: boolean }> {
  const read = async (from: Response) => {
    const html = await from.text();
    return { res: new Response(html, { status: from.status, statusText: from.statusText, headers: from.headers }), stamp: hideStamp(html, token) };
  };
  let page = await read(res);
  if (page.stamp === "older" || page.stamp === "unknown") {
    const again = await refresh().catch(() => null);
    // A render made for this request read its list after the counter, so it is served even when it names no number.
    const fresh = again && edgeTtl(again) ? await read(again).catch(() => null) : null;
    if (!fresh || fresh.stamp === "older") return { res: homeUnavailable(page.res), keep: false };
    page = fresh;
  }
  return { res: page.res, keep: page.stamp === "current" };
}

/**
 * The copy to store: an HTML page is read in full and kept DEGRADED_TTL seconds at most when degraded, else `ttl`.
 * Anything else (the /map social card is a PNG under a cached path) is stored as it is: reading it as text would
 * corrupt it.
 */
export async function cacheCopy(res: Response, ttl: number): Promise<Response> {
  return (await copyToStore(res, ttl, DEGRADED_TTL))!;
}

/** As cacheCopy, with the degraded lifetime given; 0 means a degraded page is not stored at all (null). */
async function copyToStore(res: Response, ttl: number, degradedTtl: number): Promise<Response | null> {
  if (!/^text\/html\b/i.test(res.headers.get("content-type") ?? "")) return forCache(res, ttl);
  const html = await res.text();
  const degraded = edgeDegraded(html);
  if (degraded && degradedTtl <= 0) return null;
  const kept = new Response(html, { status: res.status, statusText: res.statusText, headers: res.headers });
  return forCache(kept, degraded ? Math.min(ttl, degradedTtl) : ttl);
}

/** The copy to store: the cache keeps it `ttl` seconds; the browser's own header rides along to be restored. */
export function forCache(res: Response, ttl: number): Response {
  const headers = new Headers(res.headers);
  headers.set(ORIGINAL_CACHE_CONTROL, res.headers.get("cache-control") ?? "");
  headers.set("cache-control", `public, max-age=${ttl}`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** A cached copy as the browser should see it: its original Cache-Control back, marked as a hit. */
export function fromCache(res: Response): Response {
  const headers = new Headers(res.headers);
  const original = headers.get(ORIGINAL_CACHE_CONTROL);
  headers.delete(ORIGINAL_CACHE_CONTROL);
  if (original) headers.set("cache-control", original); else headers.delete("cache-control");
  headers.set("x-everloot-edge-cache", "HIT");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The slice of the Workers Cache API the entry uses; a fake fills it in tests without a network. */
export interface EdgeCacheStore {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, value: Response): Promise<void>;
}
/** The slice of the Workers ExecutionContext the entry uses. */
export interface EdgeCacheContext {
  waitUntil(promise: Promise<unknown>): void;
}
/**
 * Reads the entry makes before a lookup. Without `characterCheckedAt` an Armory character page is never cached; without
 * `hideRevision` the home page, an Armory guild page, the /rankings hub and the player directory are never cached.
 */
export interface EdgeCacheLookups {
  characterCheckedAt?: CheckedAtLookup;
  hideRevision?: HideRevisionLookup;
  /** Renders the home page anew, past every saved copy; null when it cannot. Without it an older page is served, not stored. */
  refresh?: (request: Request) => Promise<Response | null>;
  /** Told once per request what the cache did with it (#1923): the entry logs it for `wrangler tail`. */
  onOutcome?: (outcome: EdgeOutcome) => void;
  /** Told once per MISS whether the copy was stored (#1923): a failed or skipped write is otherwise invisible. */
  onStore?: (store: EdgeStoreOutcome) => void;
}

/**
 * What the cache did with one request: served a stored copy (HIT), rendered and stored one (MISS), moved or refused an
 * item list range from the URL alone (MOVED), or let it through without a lookup or a copy (BYPASS, with the reason).
 */
export type EdgeOutcomeKind = "HIT" | "MISS" | "MOVED"
  | "BYPASS:credential" | "BYPASS:not-cacheable" | "BYPASS:missing-version" | "BYPASS:no-token" | "BYPASS:light-head" | "BYPASS:ttl-0";
/**
 * One request's outcome with its path class (a coarse route group, never the path itself) and whether the URL had a
 * query string. No query value, header or address is kept.
 */
export interface EdgeOutcome {
  kind: EdgeOutcomeKind;
  pathClass: string;
  bare: boolean;
  /**
   * What reached the cache, for one tail sample to show why requests do not share a key (#1923). Never a query value
   * the page does not bound, a header value or an address.
   */
  shape?: EdgeRequestShape;
}

/** The request's shape: lengths, known names and flags only, plus the cache key when there is one. */
export interface EdgeRequestShape {
  /** Length of the raw query string, "?" included (0 when bare). */
  searchLength: number;
  /**
   * The raw query's parameter names the site knows (LOGGED_NAMES), sorted and deduplicated; `utm_*` for any
   * campaign tag, `?N` for N names it does not know, `+` when the scan or the list was cut short; ["oversize"] when
   * the query is too long to read for a log line.
   */
  rawNames: string[];
  /** Header facts from the request as it came in: a cookie, a React Server Components request, a no-cache ask, a range. */
  facts: string[];
  /** The Cloudflare data center (three letters) that answered: each one has its own cache. */
  colo?: string;
  /** The cache key's query, redacted (see edgeKeyForLog), on a lookup only. The path class stands in for the path. */
  key?: string;
  /** A short hash of the whole key URL, on a lookup only: equal hashes are the same entry ("oversize" for a key too long to hash). */
  keyHash?: string;
}

/** What happened to the copy a MISS stores, with the key's hash so a tail pairs it with its MISS line. */
export interface EdgeStoreOutcome {
  /**
   * PUT-RESOLVED means `cache.put()` fulfilled, which the Cache API also does when it drops the copy: it is an
   * attempt that did not fail, not proof of storage. The check is a lookup with the same hash in the same colo that
   * comes AFTER this line: a HIT there shows the copy was kept, a MISS that it was not. Misses logged before this
   * line prove nothing, since concurrent requests can miss before the write lands.
   */
  result: "PUT-RESOLVED" | "PUT-SKIP:degraded" | `PUT-FAIL:${string}`;
  pathClass: string;
  keyHash: string;
}

/** At most this many query entries are read for a log line, and at most this many names or pairs are written. */
const MAX_SCANNED_PARAMS = 32;
const MAX_LOGGED_NAMES = 12;

/**
 * Every query parameter name a cached page reads, plus the cache busters and tracking tags the key drops: the only
 * names a log line writes out. Any other name is counted, never written, since a name is request text too.
 */
const LOGGED_NAMES: ReadonlySet<string> = new Set([
  ...ITEM_LIST_PARAMS, ...ITEM_DETAIL_PARAMS, ...AUCTION_PARAMS, ...TRACKING_PARAMS,
  "_rsc", "refresh", "character", "items", "active", "dir", "p", "boss", "zone", "react", "type", "rank", "rewards",
  "category", "header", "side", "new",
  "letter", "expansion", "profession", "class", "race", "faction", "week", "min", "max", "guild", "per",
]);

/**
 * Longer than this, a raw query or a key URL is not parsed or hashed for a log line: the line says "oversize"
 * instead, so a junk-heavy request costs the diagnostics a length check and nothing more. Cache behavior is unchanged.
 */
const MAX_LOGGED_QUERY_LENGTH = 1024;
const MAX_LOGGED_KEY_LENGTH = 2048;
const OVERSIZE = "oversize";

/** One field's value rule: the value is written only when it passes; otherwise the line writes "*". */
type ValueRule = (value: string) => boolean;
const oneOf = (values: readonly string[]): ValueRule => {
  const set = new Set(values);
  return (v) => set.has(v);
};
const listOf = (values: readonly string[]): ValueRule => {
  const set = new Set(values);
  return (v) => {
    const parts = v.split(",");
    return parts.length <= 8 && parts.every((p) => set.has(p));
  };
};
const sortOf = (keys: readonly string[]): ValueRule => {
  const set = new Set(keys);
  return (v) => set.has(v.startsWith("-") ? v.slice(1) : v);
};
const FLAG: ValueRule = (v) => v === "1";
const PAGE: ValueRule = (v) => /^[1-9]\d{0,4}$/.test(v);
const PER: ValueRule = (v) => v === "25" || v === "100";
const LEVEL_RANGE: ValueRule = (v) => /^\d{1,3}(?:-\d{1,3})?$/.test(v);

/**
 * The routes whose key values may be written, each with an explicit rule per field: the same sets and shapes the
 * route's own key builder accepts (database-cache-key.ts). A value is written only on a route listed here AND for a
 * field with a rule AND when the value passes that rule. Free text (`q`, a quest `category`, a faction `header`) has
 * no rule anywhere, so it is "*" whatever its shape, digits included; so is every field on any other route.
 */
const KEY_VALUE_RULES: readonly { path: RegExp; fields: Readonly<Record<string, ValueRule>> }[] = [
  { path: ITEM_DETAIL_PATH, fields: { drops: (v) => v === "all" || PAGE(v) } },
  {
    path: ITEM_LIST_PATH,
    fields: {
      slot: listOf(ITEM_SLOT_SLUGS), quality: listOf(ITEM_QUALITY_SLUGS), src: listOf(ITEM_SOURCE_SLUGS),
      skill: oneOf(ITEM_PROFESSION_SLUGS), bind: oneOf(ITEM_BINDING_SLUGS),
      crafted: FLAG, reagent: FLAG, set: FLAG, seen: FLAG, dev: FLAG, unnamed: FLAG,
      ilvl: LEVEL_RANGE, req: LEVEL_RANGE, level: LEVEL_RANGE, sort: sortOf(ITEM_SORT_KEYS), page: PAGE, per: PER,
    },
  },
  {
    path: /^\/database\/npcs\/?$/,
    fields: {
      type: oneOf(NPC_TYPE_SLUGS), rank: oneOf(NPC_RANK_SLUGS), react: oneOf(NPC_REACTION_KEYS as readonly string[]),
      drops: FLAG, named: FLAG, level: LEVEL_RANGE, zone: (v) => /^[1-9]\d{0,5}$/.test(v),
      sort: sortOf(NPC_SORT_KEYS as readonly string[]), page: PAGE, per: PER,
    },
  },
];

/** The value rules for a key's path, or null when the route has none (every value is then "*"). */
function keyValueRules(pathname: string): Readonly<Record<string, ValueRule>> | null {
  for (const route of KEY_VALUE_RULES) if (route.path.test(pathname)) return route.fields;
  return null;
}

/** The name a log line writes: a known name, `utm_*` for a campaign tag, or null for a name it must not write. */
function loggedName(name: string): string | null {
  if (LOGGED_NAMES.has(name)) return name;
  return name.startsWith("utm_") ? "utm_*" : null;
}

/** A value its route's rule for this field accepts, or "*". */
function loggedValue(rules: Readonly<Record<string, ValueRule>> | null, name: string, value: string): string {
  const rule = rules && Object.hasOwn(rules, name) ? rules[name] : undefined;
  return rule && value.length <= 64 && rule(value) ? value : "*";
}

/** The raw query's known parameter names, never a value or an unknown name: deduplicated, sorted and bounded. */
function rawQueryNames(params: URLSearchParams): string[] {
  const known = new Set<string>();
  let unknown = 0;
  let scanned = 0;
  let cut = false;
  for (const raw of params.keys()) {
    if (scanned++ === MAX_SCANNED_PARAMS) { cut = true; break; }
    const name = loggedName(raw);
    if (name === null) unknown++;
    else if (known.size < MAX_LOGGED_NAMES || known.has(name)) known.add(name);
    else cut = true;
  }
  const names = [...known].sort();
  if (unknown) names.push(`?${unknown}`);
  if (cut) names.push("+");
  return names;
}

/** The header facts the outcome line names; each is a fixed word, never a header value. */
function requestFacts(req: Request): string[] {
  const facts: string[] = [];
  if (req.headers.has("cookie")) facts.push("cookie");
  if (req.headers.has("authorization")) facts.push("auth");
  if (RSC_HEADERS.some((h) => req.headers.has(h))) facts.push("rsc");
  const cc = `${req.headers.get("cache-control") ?? ""},${req.headers.get("pragma") ?? ""}`;
  if (/\bno-cache\b|\bmax-age=0\b/i.test(cc)) facts.push("no-cache");
  if (req.headers.has("range")) facts.push("range");
  if (req.method === "HEAD") facts.push("head");
  return facts;
}

function requestColo(req: Request): string | undefined {
  const colo = (req as Request & { cf?: { colo?: unknown } }).cf?.colo;
  return typeof colo === "string" && /^[A-Z]{3}$/.test(colo) ? colo : undefined;
}

/** 32-bit FNV-1a as 8 hex digits: enough to tell keys apart in one tail, and no value can be read back from it. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * The cache key's query for the log, never its path (the line's path class names the route; the key hash tells two
 * paths apart). A known name is written with its value only when the key's route has a rule for that field and the
 * value passes it (KEY_VALUE_RULES), else as `name=*`; an unknown name is `?=*`. The content version is not written:
 * the hash already differs when it does. At most MAX_LOGGED_NAMES pairs, then `+`. "-" when the key has no query
 * besides the version; "oversize" when the key URL is too long to parse for a log line.
 */
export function edgeKeyForLog(key: Request): string {
  if (key.url.length > MAX_LOGGED_KEY_LENGTH) return OVERSIZE;
  const url = new URL(key.url);
  const rules = keyValueRules(url.pathname);
  const pairs: string[] = [];
  let scanned = 0;
  for (const [raw, value] of url.searchParams) {
    if (raw === "__edge_version") continue;
    if (scanned++ === MAX_SCANNED_PARAMS || pairs.length === MAX_LOGGED_NAMES) { pairs.push("+"); break; }
    const name = loggedName(raw);
    pairs.push(name === null ? "?=*" : `${name}=${name === "utm_*" ? "*" : loggedValue(rules, name, value)}`);
  }
  return pairs.length ? pairs.join("&") : "-";
}

/** The key's short hash for the log lines, or "oversize" when the key URL is too long to hash for a log line. */
function keyHashForLog(key: Request): string {
  return key.url.length > MAX_LOGGED_KEY_LENGTH ? OVERSIZE : shortHash(key.url);
}

/** The route group a path belongs to, for the outcome log: a fixed, small set of names. */
export function edgePathClass(pathname: string): string {
  if (HOME_PATH.test(pathname)) return "home";
  if (pathname === CHAT_PAGE) return "chat";
  if (isPrivatePath(pathname)) return "private";
  if (ITEM_LIST_PATH.test(pathname)) return "item-list";
  if (/^\/database(?:\/|$)/.test(pathname)) return "database";
  if (armoryCachedPage(pathname)) return "armory";
  if (rankingsPath(pathname)) return "rankings";
  if (playersPath(pathname)) return "players";
  if (loreBrowsePath(pathname)) return "lore-browse";
  if (/^\/tools\/auctions(?:\/|$)/.test(pathname)) return "auctions";
  if (DATA_PATH.test(pathname)) return "data";
  if (ADDON_PATH.test(pathname)) return "addon";
  if (KNOWLEDGE_PATH.test(pathname)) return "knowledge";
  return "other";
}

/** The one log line per request `wrangler tail` pairs with the request's CPU time (#1923, AC-0a). */
export function edgeOutcomeLine(outcome: EdgeOutcome): string {
  const head = `edge-cache ${outcome.kind} ${outcome.pathClass}${outcome.bare ? " bare" : ""}`;
  const s = outcome.shape;
  if (!s) return head;
  const parts = [head, `qlen=${s.searchLength}`, `names=${s.rawNames.join(",") || "-"}`, `hdr=${s.facts.join(",") || "-"}`];
  if (s.colo) parts.push(`colo=${s.colo}`);
  if (s.keyHash) parts.push(`#${s.keyHash}`);
  if (s.key) parts.push(`key=${s.key}`);
  return parts.join(" ");
}

export function logEdgeOutcome(outcome: EdgeOutcome): void {
  console.log(edgeOutcomeLine(outcome));
}

/** The line a MISS's write attempt logs: `edge-cache PUT-RESOLVED item-list #1a2b3c4d`. */
export function edgeStoreLine(store: EdgeStoreOutcome): string {
  return `edge-cache ${store.result} ${store.pathClass} #${store.keyHash}`;
}

export function logEdgeStore(store: EdgeStoreOutcome): void {
  console.log(edgeStoreLine(store));
}


/**
 * The query an Armory page reads: a guild page its roster view (`class`, `level`, `active`, `sort`, `dir`, `p`) written
 * the one way its own links write it, so order, case, the default view written out, an unknown value and any other
 * parameter share one key; a character page none (its only parameter, `refresh`, is never cached).
 */
function armoryKeyParams(page: ArmoryCachedPage, params: URLSearchParams): [string, string][] {
  return page.kind === "guild" ? armoryGuildKeyQuery(params) : [];
}

/**
 * The request an Armory guild or character page should render: its query rewritten to the one the key holds, so the
 * cached HTML never echoes a scraper's junk parameter. Any other route is left as it is.
 */
export function canonicalArmoryRequest(req: Request): Request {
  const url = new URL(req.url);
  const page = armoryCachedPage(url.pathname);
  if (!page) return req;
  url.search = new URLSearchParams(armoryKeyParams(page, url.searchParams)).toString();
  return url.href === req.url ? req : new Request(url, req);
}

/** The same for the home and chat pages, a lore browse list, a /rankings page, the player directory and /changes. A query never stored is left as it is. */
export function canonicalListRequest(req: Request): Request {
  const url = new URL(req.url);
  const list = listKeyQuery(url);
  if (list === null || list === "invalid") return req;
  url.search = new URLSearchParams(list).toString();
  return url.href === req.url ? req : new Request(url, req);
}

/** How long a browser may keep a level-range move or refusal: it depends on the URL alone. */
const MOVE_CACHE_CONTROL = "public, max-age=3600";

/**
 * The answer to an item list URL whose level range no menu links (#1923), from the URL alone: a 301 to the bracket
 * holding its lower end, or a 404 when no bracket does. Null for any other request. A GET or HEAD only, never a React
 * Server Components request (the page moves those itself), and never stored: it costs no lookup and no render.
 */
export function itemListMoveResponse(req: Request): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  if (RSC_HEADERS.some((h) => req.headers.has(h))) return null;
  const url = new URL(req.url);
  if (url.searchParams.has("_rsc")) return null;
  const move = itemListMove(url.pathname, url.searchParams);
  if (move === null) return null;
  if (move === "none") {
    return new Response(req.method === "HEAD" ? null : "Not found\n", {
      status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": MOVE_CACHE_CONTROL },
    });
  }
  return new Response(null, { status: 301, headers: { location: new URL(move, url).href, "cache-control": MOVE_CACHE_CONTROL } });
}

/**
 * The request a /database page should render: the original URL with its query rewritten to the canonical pairs,
 * so a scraper's junk parameter or an unknown filter value is never written into the cached HTML (a "No such
 * quality" note, a link echoing the junk). A path outside /database, or a query the page would answer 404, is left
 * as it is (those are not stored).
 */
export function canonicalDatabaseRequest(req: Request): Request {
  const url = new URL(req.url);
  const db = databaseKeyQuery(url.pathname, url.searchParams);
  if (db === null || db === "invalid") return req;
  url.search = new URLSearchParams(db).toString();
  return url.href === req.url ? req : new Request(url, req);
}

/**
 * Answer a request from the shared cache, or render and store it. This is the whole lookup path, kept here so a
 * test runs the same entry logic against a deterministic store: the request is refused before any lookup when it
 * carries a credential, a version is missing, or the route is not the kind next.config marks for the CDN; a hit is
 * served without calling the handler; a miss renders once and stores a copy after the response. Routes that change
 * their content version start a new key, so a build that changes canonical data never reads the old copy.
 */
export async function cachedResponse(
  request: Request,
  versions: EdgeCacheVersions,
  handler: (request: Request) => Promise<Response>,
  store: EdgeCacheStore,
  ctx: EdgeCacheContext,
  lookups: EdgeCacheLookups = {},
): Promise<Response> {
  const first = new URL(request.url);
  const pathClass = edgePathClass(first.pathname);
  const incoming = request;
  // The key and its hash, set once at the lookup: both log lines reuse the one hash.
  let logKey: Request | null = null;
  let keyHash = "";
  const report = (kind: EdgeOutcomeKind) => {
    if (!lookups.onOutcome) return;
    try {
      const shape: EdgeRequestShape = {
        searchLength: first.search.length,
        // An oversize query is not walked for names: its length alone is logged.
        rawNames: first.search.length > MAX_LOGGED_QUERY_LENGTH ? [OVERSIZE] : rawQueryNames(first.searchParams),
        facts: requestFacts(incoming),
      };
      const colo = requestColo(incoming);
      if (colo) shape.colo = colo;
      if (logKey) {
        shape.keyHash = keyHash;
        shape.key = edgeKeyForLog(logKey);
      }
      lookups.onOutcome({ kind, pathClass, bare: first.search === "", shape });
    } catch { /* a log never fails a request */ }
  };
  const reportStore = (result: EdgeStoreOutcome["result"], keyHash: string) => {
    try { lookups.onStore?.({ result, pathClass, keyHash }); } catch { /* a log never fails a request */ }
  };
  // An item list range no menu links is moved or refused from the URL alone, before any lookup or render (#1923).
  const moved = itemListMoveResponse(request);
  if (moved) {
    report("MOVED");
    return moved;
  }
  request = withoutCredentials(request);
  const head = request.method === "HEAD";
  const get = head ? new Request(request, { method: "GET" }) : request;
  // Refuse credentials and private routes before changing what reaches the handler. HEAD keeps its
  // credentials even on hover-card routes: withoutCredentials opts it in on the home and chat pages only.
  if (!edgeCacheable(get)) {
    report(get.headers.has("cookie") || get.headers.has("authorization") ? "BYPASS:credential" : "BYPASS:not-cacheable");
    return notShared(first.pathname, await handler(request));
  }
  if (!versionsComplete(versions)) {
    report("BYPASS:missing-version");
    return handler(request);
  }
  request = get;
  // Rewrite a /database, Armory, lore browse, /rankings or /players URL to the query the page actually reads, so stored HTML never echoes a scraper's junk.
  request = canonicalListRequest(canonicalArmoryRequest(canonicalDatabaseRequest(request)));
  const pathname = new URL(request.url).pathname;
  const armory = armoryCachedPage(pathname);
  let version = cacheVersionFor(pathname, versions);
  let hideToken = "";
  const named = namesPlayers(pathname);
  if (armory || named) {
    // Each Armory page carries a freshness token in its key. A character page: its stored checked_at, so a crawl that
    // saves the character starts a new key. A guild page: the site's hide revision, so the next request after any hide
    // renders without the hidden character ("as soon as you send it", app/armory/hide). No visible character, no
    // revision row, a failed read or a timeout renders as before and is never stored, so a stale roster, a "not found"
    // or an "unavailable" page is never kept. The /rankings hub and the player directory carry the hide revision too:
    // it is read here, before the page renders, so a hide during the render can only leave its old list under a number
    // no later request asks for. The home page is saved by Next as well, so it also says which number it was read under.
    const token = armory?.kind === "character"
      ? (lookups.characterCheckedAt ? await lookups.characterCheckedAt(armory.region, armory.slug).catch(() => null) : null)
      : (lookups.hideRevision ? await lookups.hideRevision().catch(() => null) : null);
    if (!token) {
      report("BYPASS:no-token");
      const res = await handler(request);
      return head ? new Response(null, res) : res;
    }
    if (!armory) hideToken = token;
    version = `${version}.${armory?.kind === "character" ? "c" : "h"}${token}`;
  }
  const key = edgeCacheKey(request, version);
  logKey = key;
  // Hashed once, and only when a line will be written.
  if (lookups.onOutcome || lookups.onStore) keyHash = keyHashForLog(key);
  const hit = await store.match(key);
  if (hit) {
    report("HIT");
    const res = fromCache(hit);
    return head ? new Response(null, res) : res;
  }
  // A HEAD that finds no copy would render the whole page to answer with no body. For the pages that cost seconds of CPU
  // to render, a crawler's HEAD is answered from the URL alone (see lightHead).
  if (head) {
    const light = lightHead(request);
    if (light) {
      report("BYPASS:light-head");
      return light;
    }
  }
  // A 304 would keep the browser's own copy of an older list without homeUnder ever reading it.
  if (pathname === HOME_PAGE) request = withoutValidators(request);
  let res = await handler(request);
  const ttl = edgeTtl(res);
  report(ttl ? "MISS" : "BYPASS:ttl-0");
  // A home page read under another counter, or under none it names, never goes under this key.
  let keep = true;
  if (ttl && pathname === HOME_PAGE) {
    const again = request;
    ({ res, keep } = await homeUnder(hideToken, res, async () => (lookups.refresh ? lookups.refresh(again) : null)));
  }
  // An Armory page, or one of the lists above, that could not read storage is never kept, not even for the degraded minute.
  // /changes without its live posts still shows the bundled ones, so it keeps that minute, and so do the home and chat pages.
  // The write runs after the response; its result is logged, and a failure never rejects the waitUntil chain (#1923).
  // PUT-RESOLVED only says put() fulfilled: the Cache API may still drop the copy (see EdgeStoreOutcome).
  if (ttl && keep) {
    const sent = new URL(request.url);
    const keepsDegraded = !armory && (listKeyQuery(sent) === null || changesPath(sent.pathname) || signedOutPage(sent.pathname));
    ctx.waitUntil(
      copyToStore(res.clone(), ttl, keepsDegraded ? DEGRADED_TTL : 0)
        .then(async (copy) => {
          if (!copy) return reportStore("PUT-SKIP:degraded", keyHash);
          await store.put(key, copy);
          reportStore("PUT-RESOLVED", keyHash);
        })
        .catch((err: unknown) => {
          const name = err instanceof Error && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : "Error";
          reportStore(`PUT-FAIL:${name}`, keyHash);
        }),
    );
  }
  return head ? new Response(null, res) : res;
}

/**
 * A home page answer the shared cache refused may be the signed-in one, and next.config.js marks both alike by address:
 * no cache in front of the Worker may keep it.
 */
function notShared(pathname: string, res: Response): Response {
  if (pathname !== HOME_PAGE || !res.headers.has("cdn-cache-control")) return res;
  const headers = new Headers(res.headers);
  headers.set("cdn-cache-control", "private, no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * The Auction House pages (app/tools/auctions) each render from the market rollup, 5 s of wall time and up to 10 s of
 * CPU on a cold isolate, and crawlers ask HEAD of thousands of realm and item URLs only to learn that the page exists.
 * A HEAD for one of them with no stored copy is answered here, from the URL alone, without rendering: 200 when the page
 * would answer 200, which the pages decide from the URL before they read any data (an unknown realm or an item
 * nobody priced is still a 200 page). A URL a page would redirect or answer 404 (an upper-case or malformed realm, an
 * item id that is not a plain number, a trailing slash, filters in the query string on the list pages) is not
 * matched and goes to the page as before. Next's own revalidation of a stored page is a HEAD too, with these
 * headers, and must render: it is the request that refreshes the page.
 */
const AUCTION_LIST_PATH = /^\/tools\/auctions(?:\/([^/]+))?$/;
const AUCTION_ITEM_PATH = /^\/tools\/auctions\/([^/]+)\/[1-9]\d{0,9}$/;
// A realm's Market changes view reads the stored boards only, like the realm page; its house is a query parameter.
const AUCTION_CHANGES_PATH = /^\/tools\/auctions\/([^/]+)\/changes$/;

/**
 * The query parameters one Auction House page reads: the browse page takes the filters and the legacy `realm`/`item`
 * redirect, a realm's page takes the filters, a changes view and a realm's item page only the house, the cross-realm
 * item page (`/tools/auctions/item/<id>`) and a report none, and a path the site does not serve none. A filter the
 * page ignores never mints a second entry.
 */
function auctionKeyParams(pathname: string): ReadonlySet<string> {
  if (AUCTION_REPORT_PATH.test(pathname)) return EMPTY_PARAMS;
  const item = AUCTION_ITEM_PATH.exec(pathname);
  // `item` is the cross-realm page's static folder, not a realm (auction-house.ts gives a realm called Item "item-realm").
  if (item) return item[1] === "item" ? EMPTY_PARAMS : AUCTION_CHANGES_PARAMS;
  if (AUCTION_CHANGES_PATH.test(pathname)) return AUCTION_CHANGES_PARAMS;
  return AUCTION_LIST_PATH.test(pathname) ? AUCTION_PARAMS : EMPTY_PARAMS;
}
const AUCTION_REALM_SLUG = /^[\p{L}\p{N}][\p{L}\p{N}-]*$/u;
const REVALIDATION_HEADERS = ["x-prerender-revalidate", "x-isr"];
// Static folders beside [realm] in app/tools/auctions: not realms, and the market reports answer 404 with no report stored.
const AUCTION_NOT_REALMS = new Set(["report"]);

function plainRealm(raw: string): boolean {
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { return false; }
  // The page redirects to the lower-case slug, so only a slug already in that form is a page.
  return decoded === decoded.toLowerCase() && decoded.length <= 40 && AUCTION_REALM_SLUG.test(decoded) && !AUCTION_NOT_REALMS.has(decoded);
}

/** The body-less 200 a HEAD for an Auction House page gets without a render; null when the page must answer it. */
export function lightHead(request: Request): Response | null {
  if (REVALIDATION_HEADERS.some((h) => request.headers.has(h))) return null;
  const url = new URL(request.url);
  const item = AUCTION_ITEM_PATH.exec(url.pathname);
  const list = item ? null : AUCTION_LIST_PATH.exec(url.pathname);
  // The item page reads no query string; the list and realm pages read their filters from it (a tracking tag aside).
  const filtered = [...url.searchParams.keys()].some((k) => !isTracking(k));
  if (item ? !plainRealm(item[1]) : !list || (list[1] !== undefined && !plainRealm(list[1])) || filtered) return null;
  return new Response(null, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-everloot-head": "light" } });
}
