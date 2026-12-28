import { ROSTER_CLASSES, searchOf } from "./armory-cache-key";

// Which /rankings addresses the Worker's shared cache keeps, and the query each one renders (cf-edge-cache.ts).
// The hub names characters and guilds, so its key also carries the site's hide counter; the three population rankings
// are group numbers and name nobody. Held equal to parseRankingQuery and RANKINGS (lib/rankings.ts) by the tests.
// The Worker loads this file on every request: import nothing here that brings React or game data with it.

/** The filters each population ranking offers besides the week. */
const RANKING_FILTERS: Readonly<Record<string, readonly ("faction" | "class")[]>> = {
  classes: [], races: ["faction", "class"], factions: [],
};
const RANKING_PATH = /^\/rankings\/(classes|races|factions)$/;
const RANKING_FACTIONS: readonly string[] = ["alliance", "horde"];

/** Whether a path is the hub or a population ranking, matched on the path as sent. */
export const rankingsPath = (pathname: string): boolean => pathname === "/rankings" || RANKING_PATH.test(pathname);

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * A calendar day written YYYY-MM-DD, the way a census week's start is. Which weeks are stored is not known here: for a
 * day that is none, the page marks its answer and the Worker does not store it (app/rankings/[slug]/page.tsx).
 */
function isDay(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(v);
}

/**
 * The query a /rankings page renders, written one way. "invalid" for the hub's guild and realm search: that is typed
 * text (or one realm of many) nobody repeats, so it is rendered as sent and never stored. Null for any other path.
 */
export function rankingsKeyQuery(pathname: string, params: URLSearchParams): [string, string][] | "invalid" | null {
  if (!rankingsPath(pathname)) return null;
  const search = searchOf(params);
  const pairs: [string, string][] = [];
  if (pathname === "/rankings") {
    if ([...params.getAll("guild"), ...params.getAll("realm")].some((v) => v.trim() !== "")) return "invalid";
    const region = first(search.region)?.toLowerCase();
    if (region === "us" || region === "eu") pairs.push(["region", region]);
    return pairs;
  }
  const filters = RANKING_FILTERS[RANKING_PATH.exec(pathname)![1]!]!;
  const faction = first(search.faction)?.toLowerCase();
  const cls = first(search.class)?.toLowerCase();
  const week = first(search.week);
  if (filters.includes("faction") && faction && RANKING_FACTIONS.includes(faction)) pairs.push(["faction", faction]);
  if (filters.includes("class") && cls && ROSTER_CLASSES.includes(cls)) pairs.push(["class", cls]);
  if (week && isDay(week)) pairs.push(["week", week]);
  return pairs;
}
