import { searchOf } from "./armory-cache-key";
import { playerDirectoryHref, playerDirectoryQuery } from "./armory-directory";

// Which /players address the Worker's shared cache keeps, and the query it renders (cf-edge-cache.ts): the directory
// itself, through the page's own parser. A player's page, the opt-out form and every other path stay private.
// The Worker loads this file on every request: import nothing here that brings React or game data with it.

/** Whether a path is the player directory, matched on the path as sent. */
export const playersPath = (pathname: string): boolean => pathname === "/players";

/**
 * The query the player directory renders, written the way its own links write it. "invalid" for a name or guild
 * search: that is typed text nobody repeats, so it is rendered as sent and never stored. Null for any other path.
 */
export function playersKeyQuery(pathname: string, params: URLSearchParams): [string, string][] | "invalid" | null {
  if (!playersPath(pathname)) return null;
  if ([...params.getAll("q"), ...params.getAll("guild")].some((v) => v.trim() !== "")) return "invalid";
  const query = playerDirectoryQuery(searchOf(params));
  return [...new URL(playerDirectoryHref(query, query.page), "https://everloot.app").searchParams];
}
