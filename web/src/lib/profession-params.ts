/**
 * The query parameters the profession pages read (app/tools/professions: the hub, `[profession]` and its gathering
 * guide). Anything else in an address is ignored by every one of those pages, so two addresses that differ only in
 * such a parameter are the same page.
 *
 * Two things hold the pages to this table:
 * - the edge cache key (cf-edge-cache.ts) keeps only these names, so a scraper adding `?zz=<random>` gets the key
 *   it would have without it instead of a fresh miss and a fresh 1 to 5 s render;
 * - the pages read `professionSearch(...)` instead of the raw address, so an unknown parameter is never echoed into a
 *   link (the recipe filters, class context and gathering guide copy "the rest of the query" into their hrefs),
 *   and a page cached for one address cannot carry another visitor's stray parameters.
 *
 * Add a name here the moment a page starts to read one; profession-params.test.ts checks the names the page lists.
 */

/** The reference view's own parameters (the planner view drops them when it links back). Order is the page's. */
export const PROFESSION_REFERENCE_PARAMS = [
  "recipe", "crafts", "dest", "strategy", "make", "have", "q", "min", "max", "size", "page", "mobs",
  "market", "sort", "skill_min", "skill_max", "min_sales", "priced", "craft_size", "craft_page",
] as const;

/** Every name a profession page reads: the reference view's, the planner's, the class context's and the gathering guide's. */
export const PROFESSION_PARAMS: ReadonlySet<string> = new Set([
  ...PROFESSION_REFERENCE_PARAMS,
  // The view switch, the linked character (never cached), the skill range and mode of the planner, and its market.
  "view", "character", "from", "to", "mode", "estimate", "realm", "house",
  // The hub's `?profession=` redirect, and the gathering guide's skill.
  "profession", "skill",
  // The class context (lib/class-context.ts).
  "class", "level", "role",
]);

/** The hub, a profession's page, its gathering guide, and the skill-line-id and `<id>-<slug>` forms that redirect to it. */
export const PROFESSION_PATH = /^\/tools\/professions(?:\/|$)/;

type Search = Record<string, string | string[] | undefined>;

/** The search the profession pages work from: only the names they read, each with the value(s) it came with. */
export function professionSearch<T extends Search>(search: T | undefined): Search {
  const kept: Search = {};
  for (const [name, value] of Object.entries(search ?? {})) if (PROFESSION_PARAMS.has(name)) kept[name] = value;
  return kept;
}
