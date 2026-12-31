import { createMcpHttpHandler } from "@kb/mcp-http-server";
import type { ExtraTool, ToolName, ToolOptions } from "@kb/mcp-server";
import type { AggregateSet } from "./aggregate-set";
import { loadStoredAggregates } from "./aggregate-store";
import { catalogIndex } from "./catalog-index";
import { loadTimeline } from "./changes";
import { loadCoverageForTool } from "./coverage-answer";
import { loadCompletion } from "./completion-store";
import { attributionHeaders } from "./data-guard";
import { storedAuctionHistory } from "./auction-history-store";
import { loadEcosystem } from "./ecosystem";
import { filesIndex } from "./files-index";
import { itemFilesFromFacts } from "./item-file-facts";
import { guildReader, guildsOn, hiddenGuildsForIntake, hiddenOnRealm, hiddenPlayersOrNull, withoutHiddenPlayers } from "./guilds";
import { loadStoredGuildLadder } from "./guild-ladder-store";
import { loadStoredProfessions } from "./profession-store";
import { accountMcpTools } from "./my-builds-tool";
import { ownerCharacterMcpTools } from "./owner-character-tool";
import { getRelease } from "./release";
import { publicMcpCache } from "./mcp-response-cache";
import { RECHECK_SCOPES } from "./recheck-scopes";
import { loadCensus, loadStoredPopularAddons } from "./rollup-compute";
import { loadSharedFacts } from "./shared-facts-store";
import { readSettledList } from "./settled-store";
import { settledKeys } from "@kb/settled-list";
import { uploadStore } from "./upload-store";
import { mcpLedgerMetrics } from "./question-ledger";
import { mcpToolMetrics, recordUsage } from "./usage-metrics";

/**
 * The MCP server mounted on the site's own deployment (hosting memo option A). Same handler and release
 * checks as kb/src/mcp-http-main.ts: an explicit approved release opened read-only, origin and body
 * limits, gameplay read in process from the store. Any failure is a 503, never an empty knowledge base.
 * `bearer: true` is /mcp (token); `bearer: false` is the public read-only mount.
 */
const APPROVED_CORPUS = "https://everloot.app/api/corpus/public";
const DEFAULT_ORIGINS = ["https://chatgpt.com", "https://chat.openai.com", "https://claude.ai", "https://perplexity.ai"];

export function unavailable(error: string, status = 503): Response {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** The cron's stored set, only when its tables apply the scopes this build counts: stored rates and names never count rows made under an older ruling. */
async function storedSet(): Promise<AggregateSet | null> {
  const set = await loadStoredAggregates({ strict: true });
  return set && JSON.stringify(set.world.recheck ?? []) === JSON.stringify(RECHECK_SCOPES) ? set : null;
}

/**
 * A page tool's facts as the stored set already holds them: the value its fact builder (kb mcp-server.ts
 * TOOL_FACT_BUILDERS) makes from the corpus, assembled from the set's tables, which the cron built from the same
 * anonymous rows with the same scopes (aggregate-set.ts). Null for a tool whose facts are not in the set
 * (collection_gap, profession_path, recipe_thresholds, auction_history, gold_ledger, guild_board, answer_sources):
 * toolFacts below reads those from their own stored files. mcp-stored-facts.test.ts holds the mappings equal to the corpus build.
 */
export function storedToolFacts(set: AggregateSet, tool: ToolName): unknown {
  switch (tool) {
    case "entity_relations": return set.edges;
    case "item_page": return { ...set.items, numbers: set.itemFacts };
    // npc_page reads the world facts with the pending loot count; the quest and vendor pages read the same facts and never look at it.
    case "npc_page": case "quest_page": case "vendor_page": return set.world;
    case "object_page": return {
      rates: set.drops.rates, measuredZeros: set.drops.measuredZeros, names: set.items.names, objects: set.items.objects,
      sightings: set.sightings, pending: set.items.pending, ...(set.world.recheck?.length ? { recheck: set.world.recheck } : {}),
    };
    // The stored file keeps each NPC as its agreed row, not its sightings (npc-facts-store.ts).
    case "world_map_near": return {
      npcs: set.world.npcs, ...(set.world.agreedNpcs ? { agreedNpcs: set.world.agreedNpcs } : {}), vendors: set.world.vendors, recheck: set.world.recheck ?? [],
      entrances: set.instances.entrances, sightings: set.sightings,
    };
    default: return null;
  }
}

/**
 * One tool's facts from the file the stored-views job wrote for it, or null when that file cannot be read. The uploads
 * themselves are never read here: a page request that replays them all can take the whole instance down (#2267).
 */
async function toolFacts(tool: ToolName): Promise<{ facts: unknown; dataAsOf: string | null } | null> {
  switch (tool) {
    case "profession_path": {
      const view = await loadStoredProfessions();
      return view ? { facts: view.facts, dataAsOf: view.dataAsOf } : null;
    }
    case "guild_board": {
      const stored = await loadStoredGuildLadder();
      if (!stored) return null;
      // Read after the file, on every call, so a character hidden since the job ran is left out. With an unreadable list
      // nothing is shown, and an empty board would read as "nothing found", so the tool says it is not available right now.
      // A hidden guild is refused by guildHidden below, after this file is read (mcp-server.ts guild_board).
      const hidden = await hiddenPlayersOrNull();
      return hidden ? { facts: withoutHiddenPlayers(stored.rollup.facts, hidden), dataAsOf: stored.dataAsOf } : null;
    }
    case "collection_gap": case "gold_ledger": {
      const shared = await loadSharedFacts();
      return shared ? { facts: tool === "gold_ledger" ? shared.gold : shared.collection, dataAsOf: shared.dataAsOf } : null;
    }
    default: {
      const set = await storedSet();
      const facts = set ? storedToolFacts(set, tool) : null;
      return facts === null ? null : { facts, dataAsOf: set!.dataAsOf };
    }
  }
}

/** The site's readers the tools answer from, the same for the MCP mounts and GET /api/tools/{tool}. */
export function toolLoaders(): ToolOptions {
  return {
    // The curated scopes: page tools count only reports after a scope's date, as the coverage score does.
    recheck: RECHECK_SCOPES,
    // The cron stores anonymous facts only. Never replay or republish the corpus for an answer.
    answerSources: async () => {
      const set = await storedSet();
      return set ? { facts: { items: set.items, world: set.world }, dataAsOf: set.dataAsOf } : null;
    },
    // The page tools' facts from the same stored set, so a tool call on a fresh instance reads the file the pages
    // already keep instead of replaying the corpus (#1354). With no file a tool says it is not available right now.
    storedFacts: toolFacts,
    storedOnly: true,
    // The stored report the home page counts; "not measured yet" when it is missing or for another build, never a replay.
    coverage: () => loadCoverageForTool(),
    settledSummary: async (build) => {
      const list = await readSettledList(build);
      return { build: list.build, dataAsOf: list.dataAsOf, facts: settledKeys(list).size };
    },
    // Only official posts and builds fit the published MCP contract. Exclude manual summaries
    // before the tool filters or limits results; regional copies also stay on the site.
    changes: async () => (await loadTimeline()).filter((e) => e.source !== "manual").map(({ copies: _copies, ...e }) => e),
    // The registry and GitHub snapshot bundled with the site, joined with the same install counts as /addons/popular.
    ecosystem: () => loadEcosystem(new Date(), loadStoredPopularAddons),
    // The committed game-data files' facts, for answer_sources: ids and facts only, labelled unconfirmed.
    gameData: () => filesIndex(),
    // The game-file catalogs the knowledge tools search beside the release: achievements, factions, titles and more.
    catalog: () => catalogIndex(),
    // auction_history reads the cron's stored days (auction-history-store.ts).
    auctionHistory: (realm, itemId) => storedAuctionHistory(realm, itemId),
    // The profession view already holds the observations and prices this tool reads.
    recipeThresholds: async () => {
      const view = await loadStoredProfessions();
      return view ? { facts: view.facts, dataAsOf: view.dataAsOf } : null;
    },
    completion: (installId) => loadCompletion(installId),
    market: async () => {
      const loaded = await uploadStore.loadMarket();
      return loaded.state ? { state: loaded.state, dataAsOf: loaded.dataAsOf } : null;
    },
    // The guild ladder, only while its switch is on: off, guild_search and guild_rankings are listed and say they are not available right now.
    ...(guildsOn() ? { guilds: guildReader } : {}),
    // Whether a guild asked to be hidden, whatever the switch says: the officers' board is answered with it off too.
    guildHidden: async (guildName, realm) => {
      const hidden = await hiddenGuildsForIntake();
      return hidden && hiddenOnRealm(hidden, realm, guildName);
    },
    // item_page's quality, item level, sell price and the rest, from the files under the item page's tooltip rule.
    // Its tooltip rule uses the one stored set read here; without one it says unread, never a replay of the uploads.
    itemFiles: async (itemId) => {
      const set = await storedSet();
      if (!set) throw new Error("the stored set cannot be read");
      return itemFilesFromFacts(itemId, set.items);
    },
    // The same census /census shows: counts only, under its thresholds.
    census: async () => {
      const loaded = await loadCensus({ storedOnly: true });
      return loaded.view ? { view: loaded.view, dataAsOf: loaded.dataAsOf } : null;
    },
  };
}

export interface MountOptions {
  path: string;
  bearer: boolean;
  /**
   * A signed-in connector's own tools for this request, in place of the key-based account tools. Its answers are
   * private: they are never cached, so one account's answer can never reach another.
   */
  privateTools?: (req: Request) => readonly ExtraTool[];
  /** Browser origins this mount accepts, instead of ALLOWED_ORIGINS. */
  origins?: string[];
  metrics?: "mcp" | "mcp_public" | "mcp_character";
  /** Answers while the knowledge release cannot open, so private tools keep working without the public ones. */
  fallback?: (req: Request) => Promise<Response>;
}

export function createMount(options: MountOptions) {
  let handler: ((req: Request) => Promise<Response>) | null = null;
  const down = (req: Request, error: string) => options.fallback ? options.fallback(req) : Promise.resolve(unavailable(error));
  return async function mount(req: Request): Promise<Response> {
    const token = process.env.EVERLOOT_MCP_TOKEN?.trim();
    if (options.bearer && !token) return unavailable("MCP is not configured");
    if (process.env.EVERLOOT_UPLOADS) return down(req, "MCP is not configured");
    const corpus = process.env.EVERLOOT_PUBLIC_CORPUS_URL?.trim();
    if (corpus && corpus !== APPROVED_CORPUS) return down(req, "MCP is not configured");
    if (!handler) {
      // Opened once per instance and shared with the lore pages; a failed open is retried on the next request.
      const release = await getRelease();
      if (!release) return down(req, "Knowledge release unavailable");
      try {
        handler = createMcpHttpHandler({
          db: release.db,
          bearerToken: options.bearer ? token! : null,
          path: options.path,
          maxRequestBodyBytes: 1_048_576,
          // The public mount is limited per IP before it gets here; this is a per-instance backstop.
          rateLimitPerMinute: options.bearer ? 60 : 600,
          allowedOrigins: options.origins ?? process.env.ALLOWED_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean) ?? DEFAULT_ORIGINS,
          ...toolLoaders(),
          // my_builds, for a player's own key only; the keyless tool list stays the protocol's. A signed-in connector
          // brings its own tools and never reads an account key from its Authorization header.
          extraTools: options.privateTools
            ? async (request) => options.privateTools!(request)
            : async (request, body) => [
              ...await accountMcpTools(request, body),
              ...(!options.bearer ? await ownerCharacterMcpTools(request, body) : []),
            ],
          ...(!options.bearer && !options.privateTools ? { cacheResponse: publicMcpCache(async () => {
            const commit = process.env.EVERLOOT_COMMIT_SHA;
            const facts = await toolLoaders().answerSources!();
            return commit && facts?.dataAsOf
              ? { release: `${commit}.${release.manifest.sha256}`, dataAsOf: facts.dataAsOf } : null;
          }) } : {}),
        });
      } catch (err) {
        console.error("[mcp] knowledge release unavailable", err);
        return down(req, "Knowledge release unavailable");
      }
    }
    // Counting is opt-in. Only then is a clone of a small, declared-size body read, so the handler still
    // gets the original and nothing changes for the default deployment.
    const length = Number(req.headers.get("content-length"));
    const counting = req.method === "POST" && process.env.EVERLOOT_USAGE_METRICS === "1" &&
      req.headers.has("content-length") && Number.isFinite(length) && length <= 1_048_576;
    let body: string | null = null;
    if (counting) { try { body = await req.clone().text(); } catch {} }
    const response = await handler(req);
    // Only calls the handler accepted count: unauthenticated, invalid or rate-limited ones return non-2xx.
    if (body !== null && response.status >= 200 && response.status < 300) {
      recordUsage(mcpToolMetrics(body, options.metrics ?? (options.bearer ? "mcp" : "mcp_public")));
      // The question ledger also reads the answer, for whether each lookup found anything (a JSON answer only).
      if (response.headers.get("content-type")?.includes("application/json")) {
        try { recordUsage(mcpLedgerMetrics(body, await response.clone().text())); } catch {}
      }
    }
    // The licence and credit line travel with every answer, for clients that log headers.
    for (const [name, value] of Object.entries(attributionHeaders())) response.headers.set(name, value);
    return response;
  };
}
