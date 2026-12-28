import type { ChangeFilter } from "@everloot/protocol";
import { searchOf } from "./armory-cache-key";
import { listHref, listQuery, one, sortParam, type ListQuery, type Search } from "./list-query";

// What /changes reads from its address and how it writes its links, shared by the page (app/changes/page.tsx) and the
// Worker's cache key (cf-edge-cache.ts), so the two cannot drift apart. The Worker loads this file on every request:
// import nothing here that brings React, the bundled posts or a schema library with it.

/** The `show` values, equal to CHANGE_FILTERS in @everloot/protocol (held by a test: that package brings zod along). */
export const CHANGE_SHOWS: readonly ChangeFilter[] = ["all", "posts", "hotfixes", "builds"];

const SORTS = ["date", "type", "title", "author", "source"] as const;
export type ChangesSort = (typeof SORTS)[number];
export const DEFAULT_CHANGES_SORT: { key: ChangesSort; desc: boolean } = { key: "date", desc: true };

export const CHANGE_GAMES = { forever: "WoW: Forever", classic: "WoW Classic", retail: "WoW (retail)", all: "All games" } as const;
export type ChangesGame = keyof typeof CHANGE_GAMES;
export const CHANGE_REGIONS = { us: "US forum", eu: "EU forum" } as const;
export type ChangesRegion = keyof typeof CHANGE_REGIONS;
export const CHANGE_DAYS = { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days", 365: "Last year" } as const;
export type ChangesDays = keyof typeof CHANGE_DAYS;

export interface ChangesQuery extends Omit<ListQuery<ChangesSort>, "per"> { show: ChangeFilter; game: ChangesGame; region?: ChangesRegion; author?: string; days?: ChangesDays }

/** A fixed option in lower case, so `?show=HOTFIXES` is the hotfixes view and shares its copy. Repeated names stay absent. */
const option = (search: Search, k: string) => one(search, k)?.toLowerCase();

/**
 * The filters from the URL: `q`, `show=posts|hotfixes|builds`, `game=classic|retail|all` (Forever when absent),
 * `region=us|eu`, `author=`, `days=7|30|90|365`, `sort`, `page`. An unknown filter value is ignored, as the old
 * links did; a malformed sort or page is a 404 (null), as on the database lists. The default sort written out is no
 * sort, so each view has one query. The fixed options are read in any letter case; `q` and `author` stay as written.
 */
export function changesQuery(search: Search): ChangesQuery | null {
  const base = listQuery({ ...search, sort: option(search, "sort") }, SORTS);
  if (!base) return null;
  const show = option(search, "show") as ChangeFilter | undefined;
  const game = option(search, "game"), region = option(search, "region"), days = Number(one(search, "days"));
  const author = one(search, "author")?.trim().slice(0, 100);
  const sort = base.sort && (base.sort.key !== DEFAULT_CHANGES_SORT.key || base.sort.desc !== DEFAULT_CHANGES_SORT.desc) ? base.sort : undefined;
  return {
    ...(base.q ? { q: base.q } : {}),
    ...(sort ? { sort } : {}),
    page: base.page,
    show: show && CHANGE_SHOWS.includes(show) ? show : "all",
    game: game === "classic" || game === "retail" || game === "all" ? game : "forever",
    ...(region === "us" || region === "eu" ? { region } : {}),
    ...(author ? { author } : {}),
    ...(days in CHANGE_DAYS ? { days: days as ChangesDays } : {}),
  };
}

/** The parameters of a view, in the one order its links write them; a default is left out. */
function changesPairs(q: Partial<ChangesQuery>): [string, string][] {
  const pairs: [string, string | undefined][] = [
    ["q", q.q], ["show", q.show && q.show !== "all" ? q.show : undefined], ["game", q.game && q.game !== "forever" ? q.game : undefined],
    ["region", q.region], ["author", q.author], ["days", q.days ? String(q.days) : undefined], ["sort", sortParam(q.sort)],
    ["page", q.page && q.page > 1 ? String(q.page) : undefined],
  ];
  return pairs.filter((p): p is [string, string] => Boolean(p[1]));
}

export const changesHref = (q: Partial<ChangesQuery>): string => listHref("/changes", changesPairs(q));

/** The feed itself, matched on the path as sent; a post's own page has no query to normalise. */
export const changesPath = (pathname: string): boolean => pathname === "/changes";

/**
 * The query /changes renders, written one way. "invalid" for a malformed sort, page or page size (the page answers 404)
 * and for a text search (one-off text nobody repeats): both are rendered as sent and never stored. Null for any other path.
 */
export function changesKeyQuery(pathname: string, params: URLSearchParams): [string, string][] | "invalid" | null {
  if (!changesPath(pathname)) return null;
  // The page treats a repeated `q` as none; a request that sent one is still a search, not a view to share.
  if (params.getAll("q").some((v) => v.trim() !== "")) return "invalid";
  const q = changesQuery(searchOf(params));
  return q ? changesPairs(q) : "invalid";
}
