import { searchOf } from "./armory-cache-key";

// What the lore browse lists (/lore/npcs, items, quests, zones, spells) read from their address, shared by the page
// (app/lore/browse/[type]/page.tsx) and the Worker's cache key (cf-edge-cache.ts), so the two cannot drift apart.
// The Worker loads this file on every request: import nothing here that brings React or game data with it.

/** Browse URL slug -> the corpus type its nodes carry. */
export const BROWSE_TYPES = { npcs: "npc", items: "item", quests: "quest", zones: "zone", spells: "spell" } as const;
export type BrowseSlug = keyof typeof BROWSE_TYPES;

export const FACET_KEYS = ["expansion", "profession", "class", "race", "zone", "faction"] as const;
export type FacetKey = (typeof FACET_KEYS)[number];

/** Pages past this one are never listed, so they are never kept either. */
export const BROWSE_MAX_PAGE = 200;
/** The longest facet value kept as a shared copy. The page's own links are far shorter; anything longer is junk text. */
const MAX_FACET_LENGTH = 80;

/** undefined -> "a"; a-z in any case -> lower case; "#" or "other" -> "#"; anything else -> null (a 404). */
export function parseLetter(raw: string | undefined): string | null {
  if (raw === undefined) return "a";
  const l = raw.toLowerCase();
  if (l === "#" || l === "other") return "#";
  return /^[a-z]$/.test(l) ? l : null;
}

export type BrowseRawQuery = Partial<Record<FacetKey | "letter" | "page", string | string[]>>;
export type BrowseQuery = Partial<Record<FacetKey | "letter" | "page", string>>;

/** The parameters the page reads, the first value of a repeated name. Every other parameter is ignored. */
export function firstValues(raw: BrowseRawQuery): BrowseQuery {
  const query: BrowseQuery = {};
  for (const key of [...FACET_KEYS, "letter", "page"] as const) {
    const v = raw[key];
    const first = Array.isArray(v) ? v[0] : v;
    if (first !== undefined) query[key] = first;
  }
  return query;
}

export function filtersOf(query: BrowseQuery): Partial<Record<FacetKey, string>> {
  const out: Partial<Record<FacetKey, string>> = {};
  for (const key of FACET_KEYS) if (query[key]) out[key] = query[key];
  return out;
}

export function pageNumber(raw: string | undefined): number {
  return raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : 1;
}

/** The letter shown: null is every letter (a facet without a letter), undefined a letter the page answers 404. */
export function letterOf(query: BrowseQuery): string | null | undefined {
  if (query.letter === undefined) return Object.keys(filtersOf(query)).length > 0 ? null : "a";
  return parseLetter(query.letter) ?? undefined;
}

const LORE_BROWSE_PATH = /^\/lore\/(?:npcs|items|quests|zones|spells)$/;

/** Whether a path is a lore browse list, matched on the path as sent. */
export const loreBrowsePath = (pathname: string): boolean => LORE_BROWSE_PATH.test(pathname);

/**
 * The query a lore browse list renders, written one way: facets, then the letter, then the page, each only when it
 * changes the page. "invalid" for a query the page answers 404 and for one no link of the page writes (a page past the
 * last, a facet of junk length): those are rendered as sent and never stored. Null for any other path.
 */
export function loreBrowseKeyQuery(pathname: string, params: URLSearchParams): [string, string][] | "invalid" | null {
  if (!loreBrowsePath(pathname)) return null;
  const query = firstValues(searchOf(params) as BrowseRawQuery);
  const letter = letterOf(query);
  if (letter === undefined) return "invalid";
  const filters = filtersOf(query);
  const pairs: [string, string][] = [];
  for (const key of FACET_KEYS) {
    const value = filters[key];
    if (!value) continue;
    if (value.length > MAX_FACET_LENGTH) return "invalid";
    pairs.push([key, value]);
  }
  // Without a facet the bare address is the letter A; with one it is every letter, so A is written out.
  if (letter !== null && (letter !== "a" || pairs.length > 0)) pairs.push(["letter", letter]);
  const page = pageNumber(query.page);
  if (page > BROWSE_MAX_PAGE) return "invalid";
  if (page > 1) pairs.push(["page", String(page)]);
  return pairs;
}
