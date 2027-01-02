/**
 * The two Armory pages the Worker's edge cache keeps (cf-edge-cache.ts): a guild page, keyed on the roster view it
 * renders and the site's hide revision, and a character page, keyed on the character's stored `checked_at`. Everything else under /armory (the
 * refresh POST, the edit, submit and hide forms, compare, the boards and the index) stays private by route.
 *
 * Kept light on purpose: the Worker entry imports this file, so it reads no React and no game data. The roster view
 * parser lives here and the guild page imports it, so the page and the cache key read a URL the same way.
 */
import { ARMORY_REGIONS, slugFromSegment, validArmorySlug } from "./armory";

/* ---------- The guild roster's view, shared with app/armory/[region]/guilds/[slug]/page.tsx ---------- */

export type RosterDirection = "asc" | "desc";
export const ROSTER_SORTS = ["rank", "name", "level", "class", "item-level", "last-login"] as const;
export type RosterSort = (typeof ROSTER_SORTS)[number];
/** The direction a column sorts in first: names and ranks from the top, numbers and days highest first. */
export const ROSTER_FIRST_DIRECTION: Record<RosterSort, RosterDirection> = {
  rank: "asc", name: "asc", class: "asc", level: "desc", "item-level": "desc", "last-login": "desc",
};
/** The level menu's ids: at 60, below 60, then each census band under 60 (held equal to @kb/census by the tests). */
export const ROSTER_LEVEL_IDS: readonly string[] = ["60", "below-60", "50-59", "40-49", "30-39", "20-29", "10-19", "1-9"];
/** Last-login buckets: within 7 days, 8 to 30 days, longer ago. */
export const ROSTER_ACTIVITY = ["7d", "30d", "older"] as const;
export type RosterActivity = (typeof ROSTER_ACTIVITY)[number];
/**
 * The class filter's values: the class tokens a roster member can carry (classTokenOfId in lib/armory.ts), in lower
 * case. Any other value matches no member, so the page treats it as no filter.
 */
export const ROSTER_CLASSES: readonly string[] = ["warrior", "paladin", "hunter", "rogue", "priest", "shaman", "mage", "warlock", "druid"];

export interface RosterView { sort: RosterSort; dir: RosterDirection; cls: string | null; level: string | null; active: RosterActivity | null; page: number }

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The roster view a guild page renders for its query (Next's searchParams shape). */
export function rosterView(search: Search): RosterView {
  const sort = ROSTER_SORTS.find((s) => s === one(search.sort)) ?? "rank";
  const rawDir = one(search.dir);
  const dir: RosterDirection = rawDir === "asc" || rawDir === "desc" ? rawDir : ROSTER_FIRST_DIRECTION[sort];
  const cls = one(search.class)?.toLowerCase() ?? null;
  const level = ROSTER_LEVEL_IDS.find((id) => id === one(search.level)) ?? null;
  const active = ROSTER_ACTIVITY.find((a) => a === one(search.active)) ?? null;
  const page = Number(one(search.p));
  return {
    sort, dir, cls: cls !== null && ROSTER_CLASSES.includes(cls) ? cls : null, level, active,
    page: Number.isInteger(page) && page > 1 && page <= 1000 ? page : 1,
  };
}

/** The query of a roster view; the default (every class and level, by rank, page 1) is empty. */
export function rosterQuery(v: RosterView): URLSearchParams {
  const params = new URLSearchParams();
  if (v.cls) params.set("class", v.cls);
  if (v.level) params.set("level", v.level);
  if (v.active) params.set("active", v.active);
  if (v.sort !== "rank" || v.dir !== "asc") { params.set("sort", v.sort); params.set("dir", v.dir); }
  if (v.page > 1) params.set("p", String(v.page));
  return params;
}

/** The address of a roster view; the default view is the bare guild address. */
export function rosterHref(path: string, v: RosterView): string {
  const s = rosterQuery(v).toString();
  return s ? `${path}?${s}` : path;
}

/** URLSearchParams read the way Next hands a page its searchParams: a repeated name is an array. */
export function searchOf(params: URLSearchParams): Search {
  const out: Search = {};
  for (const name of new Set(params.keys())) {
    const all = params.getAll(name);
    out[name] = all.length > 1 ? all : all[0];
  }
  return out;
}

/* ---------- Which Armory pages the edge cache keeps ---------- */

export type ArmoryCachedPage = { kind: "guild" | "character"; region: string; slug: string };

const GUILD_PAGE = /^\/armory\/([a-z]+)\/guilds\/([^/]+)$/;
const CHARACTER_PAGE = /^\/armory\/([a-z]+)\/([^/]+)$/;
const REGIONS: readonly string[] = ARMORY_REGIONS;

/**
 * The guild or character page a path is, matched on the path as sent: `/armory/<region>/guilds/<slug>` or
 * `/armory/<region>/<slug>`, with a region the site serves and a slug the pages accept. Any other path under /armory
 * (refresh, edit, submit, hide, compare, the boards, another spelling) is null and stays private.
 */
export function armoryCachedPage(pathname: string): ArmoryCachedPage | null {
  const m = GUILD_PAGE.exec(pathname);
  const kind = m ? "guild" : "character";
  const match = m ?? CHARACTER_PAGE.exec(pathname);
  if (!match || !REGIONS.includes(match[1]!)) return null;
  const slug = slugFromSegment(match[2]!);
  return slug !== null && validArmorySlug(slug) ? { kind, region: match[1]!, slug } : null;
}

/** The query a guild page's key and render use: the roster view written the one way the page's own links write it. */
export function armoryGuildKeyQuery(params: URLSearchParams): [string, string][] {
  return [...rosterQuery(rosterView(searchOf(params)))];
}

/**
 * The session cookies (src/middleware.ts BETTER_AUTH_COOKIES and LEGACY_COOKIE, held equal by the tests). The guild
 * page shows a signed-in visitor a "Claim or edit this guild" link (components/guild-profile.tsx), so a request
 * carrying one of these keeps its cookies and bypasses the cache. Any other cookie (cf_clearance, consent) is dropped.
 */
export const ARMORY_SESSION_COOKIES: readonly string[] = ["everloot.session_token", "__Secure-everloot.session_token", "everloot_session"];

/** Whether a Cookie header carries a session cookie with a value. */
export function hasSessionCookie(cookie: string | null): boolean {
  if (!cookie) return false;
  return cookie.split(";").some((pair) => {
    const eq = pair.indexOf("=");
    if (eq < 0) return false;
    return ARMORY_SESSION_COOKIES.includes(pair.slice(0, eq).trim()) && pair.slice(eq + 1).trim() !== "";
  });
}

/* ---------- The guild page's freshness token ---------- */

/** Reads the hide revision; null when the row is missing. Throws when storage fails. */
export type HideRevisionLookup = () => Promise<string | null>;

/**
 * The lookup the Worker entry runs before the cache lookup on a guild page: the 'guild-directory' row of
 * public.data_revisions (20261203160000_guild_directory_revision.sql), which armory_hide, suppress_guild and the
 * statement triggers on both hide tables raise, unhides included. It is part of the guild key, so the next guild
 * request after any hide renders without the hidden character, as the hide page promises. Undefined when storage is
 * not configured; a missing row, a failed read or a timeout renders the page as before and never stores it.
 */
export function armoryHideRevisionLookup(
  env: Record<string, unknown>,
  doFetch: typeof fetch = fetch,
): HideRevisionLookup | undefined {
  const url = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";
  const key = typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" ? env.SUPABASE_SERVICE_ROLE_KEY.trim() : "";
  if (!url || !key) return undefined;
  return async () => {
    const response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/data_revisions?select=revision&scope=eq.guild-directory`, {
      cache: "no-store", signal: AbortSignal.timeout(3000), headers: { apikey: key, authorization: `Bearer ${key}` },
    });
    if (!response.ok) throw new Error("Armory storage unavailable");
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid revision response");
    if (rows.length === 0) return null;
    const revision = Number((rows[0] as { revision?: unknown } | undefined)?.revision);
    if (!Number.isSafeInteger(revision)) throw new Error("Invalid revision response");
    return String(revision);
  };
}

/* ---------- The character page's freshness token ---------- */

/** Reads one character's stored `checked_at`; null when there is no visible character. Throws when storage fails. */
export type CheckedAtLookup = (region: string, slug: string) => Promise<string | null>;

/**
 * The lookup the Worker entry runs before the cache lookup on a character page: `armory_character`, the RPC the page
 * reads, which already leaves out a hidden character, asked for its `checked_at` column only. Undefined when storage
 * is not configured (local preview without the secrets), so the page is rendered as before and never stored.
 */
export function armoryCheckedAtLookup(
  env: Record<string, unknown>,
  doFetch: typeof fetch = fetch,
): CheckedAtLookup | undefined {
  const url = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";
  const key = typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" ? env.SUPABASE_SERVICE_ROLE_KEY.trim() : "";
  if (!url || !key) return undefined;
  return async (region, slug) => {
    const response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/armory_character?select=checked_at`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(3000),
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ p_region: region, p_slug: slug }),
    });
    if (!response.ok) throw new Error("Armory storage unavailable");
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid armory response");
    const at = (rows[0] as { checked_at?: unknown } | undefined)?.checked_at;
    if (rows.length === 0) return null;
    if (typeof at !== "string" || at === "") throw new Error("Invalid armory response");
    return at;
  };
}
