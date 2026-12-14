import { armoryOn, armoryCharacterPath, BLIZZARD_CREDIT, isArmoryRegion, regionLabel } from "@/lib/armory";
import { playerDirectoryQuery, PLAYER_SORTS } from "@/lib/armory-directory";
import { armoryStore } from "@/lib/armory-store";
import { admit } from "@/lib/data-guard";

export const dynamic = "force-dynamic";
const LIMIT = 25;
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const reply = (body: object, status = 200) => Response.json(body, { status, headers: HEADERS });

export async function GET(request: Request) {
  if (!armoryOn()) return reply({ error: "The Armory is unavailable." }, 404);
  const params = new URL(request.url).searchParams;
  const region = params.get("region") ?? "";
  const sort = params.get("sort") ?? "";
  const page = Number(params.get("page") ?? "1");
  if (!isArmoryRegion(region) || !PLAYER_SORTS.some((entry) => entry.slug === sort)
      || !Number.isSafeInteger(page) || page < 1 || page > 100) return reply({ error: "Invalid directory selection." }, 400);
  const admission = await admit(request, "mcp");
  if (admission instanceof Response) return admission;
  try {
    const directory = await armoryStore().directory({
      ...playerDirectoryQuery({ region, sort }), limit: LIMIT, offset: (page - 1) * LIMIT,
    });
    if (!directory) return reply({ error: "The Armory directory is unavailable." }, 503);
    return reply({ region, sort, page, credit: BLIZZARD_CREDIT, nextPage: page < 100 && page * LIMIT < directory.total ? page + 1 : null,
      players: directory.rows.map((row) => ({ type: "character", label: `${row.name} ${row.surname}`,
        href: armoryCharacterPath(row.region, row.slug), fetchedAt: row.fetchedAt, meta: `Level ${row.level} ${row.class} · ${regionLabel(row.region)} ${row.ruleset}`,
      })),
    });
  } catch {
    return reply({ error: "The Armory directory is temporarily unavailable." }, 503);
  }
}
