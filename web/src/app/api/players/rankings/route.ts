import { ARMORY_BOARDS, BLIZZARD_CREDIT, GEAR_VALUES_NOTE, armoryCharacterPath, armoryGuildPath, armoryOn, boardRanks, isArmoryMetric, isArmoryRegion, rankable, regionLabel } from "@/lib/armory";
import { armoryStore } from "@/lib/armory-store";
import { loadGuildDirectory } from "@/lib/armory-guilds";
import { GUILD_GEAR_MIN_READ } from "@/lib/leaderboards";
import { playerStore } from "@/lib/player-store";
import { loadGuildProgressionRanking } from "@/lib/progression";
import { admit } from "@/lib/data-guard";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const LIMIT = 50;
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: HEADERS });

/** One public regional Armory board for the iPhone app. The Armory store applies its existing hide and freshness rules. */
export async function GET(request: Request) {
  if (!armoryOn()) return fail(404, "Armory rankings are unavailable.");
  const params = new URL(request.url).searchParams;
  const metric = params.get("metric") ?? "";
  const region = params.get("region") ?? "";
  if ((!isArmoryMetric(metric) && metric !== "guild-gear" && metric !== "guild-progression") || !isArmoryRegion(region)) return fail(400, "Choose a ranking metric and a US or EU region.");
  const admission = await admit(request, "mcp");
  if (admission instanceof Response) return admission;

  try {
    if (metric === "guild-progression") {
      const guilds = (await loadGuildProgressionRanking(region)).slice(0, LIMIT);
      const ranks = boardRanks(guilds, (guild) => guild.score);
      return Response.json({ metric, region, armory: { credit: "Everloot linked-character boss reports", rows: guilds.map((g, index) => ({
        rank: ranks[index]!.rank, href: armoryGuildPath(g.region, g.slug), name: g.name, value: g.score,
        meta: "Progression score", fetchedAt: null,
      })) } }, { headers: HEADERS });
    }
    if (metric === "guild-gear") {
      const directory = await loadGuildDirectory({ prefix: null, region, ruleset: null, sort: "item-level", page: 1 },
        await playerStore().hiddenGuilds(), GUILD_GEAR_MIN_READ);
      if (directory.state !== "ready") return fail(503, "Guild gear rankings are temporarily unavailable.");
      const guilds = directory.rows.filter((g) => g.region === region && g.membersRead >= GUILD_GEAR_MIN_READ && rankable(g.averageItemLevel));
      const ranks = boardRanks(guilds, (g) => g.averageItemLevel);
      return Response.json({ metric, region, armory: { credit: BLIZZARD_CREDIT, note: GEAR_VALUES_NOTE, rows: guilds.map((g, index) => ({
        rank: ranks[index]!.rank, href: armoryGuildPath(g.region, g.slug), name: g.name, value: g.averageItemLevel,
        meta: `${g.ruleset} · ${g.membersRead} members read`, fetchedAt: g.fetchedAt,
      })) } }, { headers: HEADERS });
    }
    const rows = (await armoryStore().board(ARMORY_BOARDS[metric].key, region, null, LIMIT)).filter((row) => rankable(row.value));
    const ranks = boardRanks(rows, (row) => row.value, (row) => row.rank);
    return Response.json({ metric, region, armory: { credit: BLIZZARD_CREDIT, ...(metric === "item-level" || metric === "gear-score" ? { note: GEAR_VALUES_NOTE } : {}), rows: rows.map((row, index) => ({
      rank: ranks[index]!.rank,
      name: `${row.name} ${row.surname}`,
      href: armoryCharacterPath(row.region, row.slug),
      value: row.value,
      meta: `Level ${row.level} ${row.class} · ${regionLabel(row.region)} ${row.ruleset}`,
      fetchedAt: row.fetchedAt,
    })) } }, { headers: HEADERS });
  } catch {
    return fail(503, "Armory rankings are temporarily unavailable.");
  }
}
