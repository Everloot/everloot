import { safePortrait } from "@kb/armory/details";
import { characterParts } from "@/app/characters/[ruleset]/[realm]/[name]/character-view";
import { className, raceName } from "@/app/players/player-view";
import { BLIZZARD_CREDIT, armoryOn, isArmoryRegion, regionLabel, slugFromSegment, validArmorySlug } from "@/lib/armory";
import { gearNumbersNote, trustedNumbers } from "@/lib/armory-file-levels";
import { armoryStore } from "@/lib/armory-store";
import { bossKillSyncOn } from "@/lib/boss-kill-sync";
import { admit } from "@/lib/data-guard";
import { loadCharacterProgression } from "@/lib/progression";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const reply = (body: object, status = 200) => Response.json(body, { status, headers: HEADERS });
const absent = () => reply({ error: "Public character not found." }, 404);
const unavailable = () => reply({ error: "Character data is temporarily unavailable." }, 503);

/** A bounded projection of the same public reads as the web character pages. Never serves owner-only rows. */
export async function GET(request: Request) {
  const path = new URL(request.url).searchParams.get("path") ?? "";
  const armory = /^\/armory\/(us|eu)\/([^/?#]+)$/.exec(path);
  const addon = /^\/characters\/([a-z0-9-]{1,32})\/([^/?#]+)\/([^/?#]+)$/.exec(path);
  if (path.length > 300 || (!armory && !addon)) return reply({ error: "Invalid character profile." }, 400);
  const admission = await admit(request, "mcp");
  if (admission instanceof Response) return admission;

  try {
    if (armory) {
      const region = armory[1]!;
      const slug = slugFromSegment(armory[2]!);
      if (!armoryOn() || !isArmoryRegion(region) || !slug || !validArmorySlug(slug)) return absent();
      const character = await armoryStore().character(region, slug);
      if (!character) return absent();
      const c = trustedNumbers(character);
      const gearNote = gearNumbersNote(character, ["gearScore"]);
      const avatar = c.details?.avatar;
      const progression = bossKillSyncOn() ? await loadCharacterProgression(region, slug).catch(() => null) : null;
      return reply({ path, profile: {
        source: "armory", credit: BLIZZARD_CREDIT, name: `${c.name} ${c.surname}`, level: c.level, race: c.race, className: c.class,
        faction: c.faction, realm: `${regionLabel(region)} ${c.ruleset}`, guild: c.guildName, asOf: c.fetchedAt,
        portrait: avatar && safePortrait(avatar.url) ? { url: avatar.url, asOf: avatar.asOf } : undefined,
        itemLevel: c.equippedItemLevel, gearScore: c.gearScore, ...(gearNote ? { gearNote } : {}), honorableKills: c.honorableKills,
        equipment: c.equipment.map(({ slot, itemId, name, level }) => ({ slot, itemId, name, level })),
        professions: c.details?.professions,
        progression: progression?.dungeons,
      } });
    }
    if (!addon) return absent();
    const { seen, showcase } = await characterParts({ ruleset: addon[1]!, realm: addon[2]!, name: addon[3]! });
    if (showcase && showcase !== "unavailable") {
      const c = showcase.character;
      return reply({ path, profile: {
        source: "showcase", credit: "Published by this character’s owner", name: c.name, level: c.level,
        race: c.race, className: c.class, faction: c.faction, realm: c.realm, asOf: c.lastUploadAt,
      } });
    }
    if (seen && seen !== "unavailable") {
      return reply({ path, profile: {
        source: "sighting", credit: "Last seen by the Everloot add-on", name: seen.name, level: seen.level,
        race: raceName(seen.race), className: className(seen.class), realm: seen.realm, guild: seen.guild, asOf: seen.lastSeen,
      } });
    }
    return seen === "unavailable" || showcase === "unavailable" ? unavailable() : absent();
  } catch {
    return unavailable();
  }
}
