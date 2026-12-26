import { MAX_QUERY } from "@/lib/lore";
import { isScope, suggest, SUGGEST_LIMIT } from "@/lib/site-search";
import { loadSearchShown } from "@/lib/shown-search-names";
import { shownItemIcons } from "@/lib/item-icons";

/**
 * GET /search/suggest?q=<text>[&in=item|npc|quest|object]: the type-ahead under the site's own search boxes
 * (header, database hub, /search). Up to 8 pages (unscoped: zones, dungeons and raids, vendors and spells too), matched on the names those pages show, so a box finds what
 * the lists print, in any word order and past a typo (lib/site-search.ts). Part of the site, not the API:
 * /api/suggest keeps the names players agree on, matched as one phrase, and this route is left out of the API docs and of search engines.
 */
export const dynamic = "force-dynamic";

const HEADERS = { "CDN-Cache-Control": "public, max-age=60", "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300", "X-Robots-Tag": "noindex" };
const ERROR_HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = (params.get("q") ?? "").trim();
  const scope = params.get("in");
  if (q.length > MAX_QUERY) return Response.json({ ok: false, error: `q is at most ${MAX_QUERY} characters.` }, { status: 400, headers: ERROR_HEADERS });
  if (scope !== null && !isScope(scope)) return Response.json({ ok: false, error: "in must be one of item, npc, quest, object." }, { status: 400, headers: ERROR_HEADERS });
  // Names and icons come from one read: the stored names file, or one publication-checked item fact set for this request.
  // A box that picks an item is told when they could not be read (below); every other search fails as a whole.
  const shown = q ? await loadSearchShown().catch((error: unknown) => { if (scope === "item") return null; throw error; }) : undefined;
  const rows = shown ? await suggest(q, scope ?? undefined, shown.names, { tolerant: true, objects: shown.objects, spells: shown.spells, vendors: shown.vendors }) : [];
  // Item rows carry the game icon where the item's page shows one.
  const { icons } = await shownItemIcons(rows.flatMap((r) => (r.type === "item" ? [r.id] : [])), shown ? Promise.resolve(shown) : undefined);
  const results = rows.map((r) => (r.type === "item" && icons.has(r.id) ? { ...r, icon: icons.get(r.id) } : r));
  // No item name at all means the names could not be read: a box that picks an item must not say there is none by that name.
  const unread = scope === "item" && shown !== undefined && !shown?.names.items.size;
  return Response.json({ q, limit: SUGGEST_LIMIT, results, ...(unread ? { unread } : {}) }, { headers: unread ? ERROR_HEADERS : HEADERS });
}
