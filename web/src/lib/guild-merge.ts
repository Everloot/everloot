import type { RulesetSlug } from "../data/realms";
import { ARMORY_RULESETS, armoryGuildPath, armoryOn, isArmoryRegion, type ArmoryRegion } from "./armory";
import { armoryGuildHidden, guildSlugOf, isDisbandedGuild } from "./armory-guilds";
import { armoryStore, type ArmoryGuild, type ArmoryGuildHit } from "./armory-store";
import { guildPath, guildSearchPrefix, guildsOn, loadGuildPage, loadGuildSearch, loadRealmPage, type GuildPageData } from "./guilds";
import { guildSlug, type GuildSummary } from "@kb/guilds";
import { armoryMatch, joinGuilds, nameStartsWith, type JoinedGuild } from "@kb/guild-identity";
import { playerStore, realmSlugOf } from "./player-store";
import { realmInfo, realmParts } from "./realms";

/**
 * One page per guild (#1272, docs/design/specs/2026-12-03-guilds-one-home.md): the armory page
 * (/armory/<region>/guilds/<slug>) is the guild's page, and an addon guild page (/guilds/<realm>/<guild>) redirects
 * there for good when the armory has that guild; a guild only the addon knows keeps its own page.
 *
 * The match rule (kb/src/guild-identity.ts joins; this file gives it the realm map). The addon names a guild by realm
 * and name; the armory by region and slug, with the ruleset on the row. Forever's realm names carry both of the
 * others ("CAMWOW US1 Realm 3 PvE": US, Normal), so an addon guild is the armory guild with:
 * - the region the realm map gives, else the "US1"/"EU2" word in the realm's name;
 * - the slug of its name as the armory makes it (guildSlugOf: lower case, spaces as hyphens, accents kept);
 * - the same ruleset, when the realm's map line or name ending says one. A realm that says none matches on region
 *   and slug alone; a ruleset the armory has no id for (Hardcore) matches nothing.
 * Checked on the live data on 2026-11-25: Fatal, Merthy and Je me Souviens on "CAMWOW US1 Realm 3 PvE" are the US
 * Normal armory guilds of those names, and Glizzy Gang is a different guild on EU and US.
 */

/** The armory's ruleset ids (ARMORY_RULESETS) by the realm map's ruleset slug. */
const ARMORY_RULESET_ID: Record<RulesetSlug, number | undefined> = { pvp: 1, normal: 2, rp: 3, "rp-pvp": 15, hardcore: undefined };

const REGION_WORD = /(?:^|[\s-])(us|eu)\d*(?=[\s-]|$)/i;

export interface ArmoryGuildKey { region: ArmoryRegion; slug: string; rulesetId: number | null }

/** The armory key an addon guild would have, or null when its realm names no armory region or its ruleset has no armory id. */
export function armoryKeyOf(realm: string, guildName: string): ArmoryGuildKey | null {
  const mapped = realmInfo(realm)?.region;
  const region = mapped ?? REGION_WORD.exec(realm)?.[1]?.toLowerCase();
  if (!isArmoryRegion(region)) return null;
  const slug = guildSlugOf(guildName);
  if (slug === null) return null;
  const ruleset = realmParts(realm).ruleset;
  if (ruleset === null) return { region, slug, rulesetId: null };
  const rulesetId = ARMORY_RULESET_ID[ruleset];
  return rulesetId === undefined ? null : { region, slug, rulesetId };
}

/** Whether an addon guild (realm and name) is this armory guild. */
export function sameGuild(addon: { realm: string; guildName: string }, armory: Pick<ArmoryGuild, "region" | "slug" | "rulesetId">): boolean {
  return armoryMatch(armoryKeyOf(addon.realm, addon.guildName), armory);
}

/**
 * The armory guild an addon guild is, or null: with the armory off, no such guild stored, the guild hidden through
 * /guilds/hide, or the armory or the hide list out of reach (the addon page then stays, as it was). Never a throw.
 */
export async function armoryGuildOf(realm: string, guildName: string): Promise<ArmoryGuild | null> {
  if (!armoryOn()) return null;
  const key = armoryKeyOf(realm, guildName);
  if (!key) return null;
  try {
    const [guild, hidden] = await Promise.all([armoryStore().guild(key.region, key.slug), playerStore().hiddenGuilds()]);
    if (!guild || !sameGuild({ realm, guildName }, guild)) return null;
    return armoryGuildHidden(hidden, guild.region, guild.name) ? null : guild;
  } catch {
    return null;
  }
}

/**
 * What the addon knows of an armory guild: the addon guild page's data (members seen, agreed kills, the officers'
 * board) for the first addon guild that matches, or null with the guild pages off, none matching or the data out of
 * reach. Hidden guilds and characters are already out of what loadGuildPage returns. Never a throw.
 */
export async function addonGuildOf(guild: ArmoryGuild): Promise<GuildPageData | null> {
  if (!guildsOn()) return null;
  const prefix = guildSearchPrefix(guild.name);
  if (!prefix) return null;
  try {
    const found = await loadGuildSearch(prefix.toLowerCase());
    const match = found.results.find((g) => sameGuild(g, guild));
    if (!match) return null;
    const loaded = await loadGuildPage(guildSlug(match.realm), guildSlug(match.guildName));
    return loaded === "unreachable" ? null : loaded;
  } catch {
    return null;
  }
}

/** One row of the guild search: an armory guild with the addon guilds that joined it, or an addon-only guild. */
export type FoundGuild = JoinedGuild<ArmoryGuildHit & { rulesetId: number }, GuildSummary>;

export interface GuildFind {
  rows: FoundGuild[];
  /** Whether the armory was searched, so an addon-only row is known not to be read from Blizzard yet. */
  armorySearched: boolean;
  /** A source could not be read, so the list may lack its guilds. */
  partial: boolean;
}

/** Rows the search shows at most. */
export const GUILD_FIND_LIMIT = 50;
/** Armory hits read for the first word before the full prefix filters them. */
const ARMORY_FIRST_WORD_HITS = 100;

/** The one page of a search row: the armory page, or the addon guild's own. */
export const foundGuildPath = (g: FoundGuild): string =>
  g.armory ? armoryGuildPath(g.armory.region, g.armory.slug) : guildPath(g.addon[0].realm, g.addon[0].guildName);

/**
 * The guild search on /rankings: one list from the armory and the addon, joined by kb/src/guild-identity.ts. `prefix`
 * is guildNamePrefix's answer (2 to 24 letters, the whole start of the name, lower case); `realm` the realm's name from
 * the realm list. The armory has no realm, so a realm narrows its guilds to the realm's region and ruleset. With a
 * realm and no prefix the list is the guilds the addon saw on that realm (the armory is not searched then). Hidden and
 * disbanded guilds are left out. Never a throw.
 */
export async function findGuilds(prefix: string | null, realm: string | null): Promise<GuildFind> {
  if (prefix === null && realm === null) return { rows: [], armorySearched: false, partial: false };
  const realmKey = realm === null ? null : armoryKeyOf(realm, "x");
  const onRealm = (r: string) => realm === null || realmSlugOf(r) === realmSlugOf(realm);
  let partial = false;

  const armorySearched = armoryOn() && prefix !== null && (realm === null || realmKey !== null);
  const armoryRows = armorySearched ? await (async () => {
    // The armory's search takes one word of letters; the whole prefix filters what it finds.
    const word = prefix!.split(" ")[0]!;
    if (word.length < 2) return [];
    try {
      const [hits, hidden] = await Promise.all([armoryStore().searchGuilds(word, ARMORY_FIRST_WORD_HITS), playerStore().hiddenGuilds()]);
      return hits
        .map((h) => ({ ...h, rulesetId: ARMORY_RULESETS.find((r) => r.label === h.ruleset)?.id ?? 0 }))
        .filter((h) => !isDisbandedGuild(h.name) && !armoryGuildHidden(hidden, h.region, h.name) && nameStartsWith(h.name, prefix!))
        .filter((h) => realmKey === null || (h.region === realmKey.region && (realmKey.rulesetId === null || h.rulesetId === realmKey.rulesetId)));
    } catch { partial = true; return []; }
  })() : [];

  let addonRows: GuildSummary[] = [];
  if (guildsOn()) {
    try {
      if (prefix !== null) {
        const found = await loadGuildSearch(prefix);
        partial ||= found.unreachable || found.partial;
        addonRows = found.results.filter((g) => nameStartsWith(g.guildName, prefix) && onRealm(g.realm));
      } else {
        const page = await loadRealmPage(realmSlugOf(realm!));
        if (page === "unreachable") partial = true;
        else if (page) addonRows = page.guilds;
      }
    } catch { partial = true; }
  }

  return { rows: joinGuilds(armoryRows, addonRows, armoryKeyOf).slice(0, GUILD_FIND_LIMIT), armorySearched, partial };
}
