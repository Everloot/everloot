import { BLIZZARD_CREDIT, GEAR_VALUES_NOTE, armoryCharacterPath, armoryOn, isArmoryRegion, regionLabel, slugFromSegment, validArmorySlug } from "@/lib/armory";
import { armoryGuildHidden, isDisbandedGuild } from "@/lib/armory-guilds";
import { armoryStore } from "@/lib/armory-store";
import { admit } from "@/lib/data-guard";
import { playerStore } from "@/lib/player-store";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const reply = (body: object, status = 200) => Response.json(body, { status, headers: HEADERS });
const absent = () => reply({ error: "Public guild not found." }, 404);

export async function GET(request: Request) {
  const path = new URL(request.url).searchParams.get("path") ?? "";
  const match = /^\/armory\/(us|eu)\/guilds\/([^/?#]+)$/.exec(path);
  const region = match?.[1];
  const slug = match && slugFromSegment(match[2]!);
  if (path.length > 300 || !isArmoryRegion(region) || !slug || !validArmorySlug(slug)) return reply({ error: "Invalid guild." }, 400);
  if (!armoryOn()) return absent();
  const admission = await admit(request, "mcp");
  if (admission instanceof Response) return admission;
  try {
    const store = armoryStore();
    const [guild, hidden] = await Promise.all([store.guild(region, slug), playerStore().hiddenGuilds()]);
    if (!guild || isDisbandedGuild(guild.name) || armoryGuildHidden(hidden, guild.region, guild.name, guild.slug)) return absent();
    const roster = await store.roster(region, slug);
    return reply({ path, guild: {
      name: guild.name, realm: `${regionLabel(region)} ${guild.ruleset}`, faction: guild.faction,
      memberCount: guild.memberCount, asOf: guild.fetchedAt, credit: BLIZZARD_CREDIT, note: GEAR_VALUES_NOTE,
      members: roster.slice(0, 100).map((m) => ({
        id: m.characterSlug, name: `${m.name} ${m.surname}`, level: m.level, itemLevel: m.itemLevel,
        href: m.stored ? armoryCharacterPath(region, m.characterSlug) : null,
      })),
    } });
  } catch {
    return reply({ error: "Guild data is temporarily unavailable." }, 503);
  }
}
