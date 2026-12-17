import gameBuild from "@/data/game-data/build-version.json";
import { admit } from "@/lib/data-guard";
import { bestAnswer, type BestSources } from "@/lib/chat/best-answer";
import { loadItemLevels, loadSiteAssets } from "@/lib/game-assets";
import { itemListIndex, loadListNames, loadListSeen } from "@/lib/item-view";
import { CLIENT_TAXONOMY } from "@/lib/items";
import { uploadStore } from "@/lib/upload-store";

export const dynamic = "force-dynamic";

/** The site's stores, read only: the names a list may show, item levels from the game files, the market rollup. */
const SOURCES: BestSources = {
  build: gameBuild.version,
  taxonomy: CLIENT_TAXONOMY,
  async names() {
    const listNames = await loadListNames();
    const index = itemListIndex(listNames, await loadListSeen());
    return (id) => (listNames.showsTip(id) ? index.name(id) ?? null : null);
  },
  async levels(ids) {
    if (!ids.length) return new Map();
    const read = await loadItemLevels(await loadSiteAssets(), ids);
    // No level read for any listed item means the files were out of reach, not that the items have none.
    if (!read.size) return null;
    return new Map([...read].map(([id, tip]) => [id, tip.level]));
  },
  async market() {
    return (await uploadStore.loadMarket()).state;
  },
};

/**
 * GET /chat/best?q=<question>[&realm=<realm>]: the chat's "best" answer (#2060), or 404 when it is not one.
 * Part of the chat page, not the API: its answer can name items from the game files and print their item level, which
 * stay out of the API, the MCP server and the bulk download (docs/DATA_POLICY.md), the way /search/suggest serves the
 * site's own search boxes. Left out of the API docs and of search engines.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim();
  const realm = params.get("realm")?.trim() || null;
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  if (!q || q.length > 500 || (realm && realm.length > 60)) return Response.json({ error: "Invalid best question." }, { status: 400, headers });
  const access = await admit(request, "drops", { anonymousAs: "mcp" });
  if (access instanceof Response) return access;
  const reply = await bestAnswer(q, realm, SOURCES);
  return reply ? Response.json(reply, { headers }) : Response.json({ error: "Not a best question." }, { status: 404, headers });
}
