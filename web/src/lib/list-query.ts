import { parsePer } from "./page-size";

// How a list page reads its query string and writes its links: the database lists (app/database/list-parts.tsx) and
// /changes. Pure, with no React and no game data, so the Worker's cache key can read an address exactly as the page does.

export type Search = Record<string, string | string[] | undefined>;

/** A parameter's value; a repeated name counts as absent. */
export const one = (search: Search, k: string) => (typeof search[k] === "string" ? (search[k] as string) : undefined);

/** A list's sort, page size and page, and its name box; null when a value is malformed (the page answers 404). */
export interface ListQuery<K extends string> { q?: string; sort?: { key: K; desc: boolean }; per?: number; page: number }

export function listQuery<K extends string>(search: Search, sorts: readonly K[]): ListQuery<K> | null {
  const sort = one(search, "sort"), page = one(search, "page"), per = parsePer(one(search, "per"));
  const sorted = sort === undefined ? undefined : /^(-?)([a-z]+)$/.exec(sort);
  if (sort !== undefined && (!sorted || !(sorts as readonly string[]).includes(sorted[2]))) return null;
  if (page !== undefined && !/^[1-9]\d{0,4}$/.test(page)) return null;
  if (per === null) return null;
  const q = one(search, "q")?.trim().slice(0, 60);
  return { ...(q ? { q } : {}), ...(sorted ? { sort: { key: sorted[2] as K, desc: sorted[1] === "-" } } : {}), ...(per ? { per } : {}), page: page === undefined ? 1 : Number(page) };
}

/** A list URL with its parameters in the given order, empty ones left out. */
export function listHref(path: string, params: [string, string | undefined][]): string {
  const s = new URLSearchParams(params.filter((p): p is [string, string] => Boolean(p[1]))).toString().replace(/%2C/g, ",");
  return s ? `${path}?${s}` : path;
}

export const sortParam = <K extends string>(sort?: { key: K; desc: boolean }) => (sort ? `${sort.desc ? "-" : ""}${sort.key}` : undefined);
