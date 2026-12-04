import type { RulesetSlug } from "../data/realms";
import { ARMORY_RULESETS, armoryGuildPath, armoryOn, isArmoryRegion, type ArmoryRegion } from "./armory";
import { armoryGuildHidden, guildSlugOf, isDisbandedGuild } from "./armory-guilds";
import { armoryStore, type ArmoryGuild, type ArmoryGuildHit } from "./armory-store";
import { guildPath, guildSearchPrefix, guildSegment, guildsOn, hiddenOnRealm, loadGuildData, loadGuildPage, loadGuildSearch, loadRealmPage, type GuildData, type GuildPageData } from "./guilds";
import type { GuildSummary } from "@kb/guilds";
import { armoryMatch, joinGuilds, nameStartsWith, onlyRealm, type JoinedGuild } from "@kb/guild-identity";
import { linkRealmKey } from "./character-links";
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
 * - the region the realm map gives, else the one "US1"/"EU2" word in the realm's name;
 * - the slug of its name as the armory makes it (guildSlugOf: lower case, spaces as hyphens, accents kept);
 * - the same ruleset, when the realm's map line or name ending says one. A realm that says none matches on region
 *   and slug alone; a ruleset the armory has no id for (Hardcore) matches nothing.
 * A realm the map does not list whose name says two regions ("US1 EU2") or two rulesets ("PvE PvP") matches nothing,
 * and so does an armory guild that addon guilds on two realms both match: their pages stay the addon's, with no
 * redirect, and the armory page shows no addon data.
 * Checked on the live data on 2026-11-25: Fatal, Merthy and Je me Souviens on "CAMWOW US1 Realm 3 PvE" are the US
 * Normal armory guilds of those names, and Glizzy Gang is a different guild on EU and US.
 *
 * Hides (/guilds/hide) apply to the one identity: a hidden name covers the armory guild of that name or slug in its
 * region (armoryGuildHidden), the addon guild of that name or slug on its realm (hiddenOnRealm), and every addon
 * guild that resolves to the same armory key (addonGuildHidden), before any row or page is shown.
 */

/** The armory's ruleset ids (ARMORY_RULESETS) by the realm map's ruleset slug. */
const ARMORY_RULESET_ID: Record<RulesetSlug, number | undefined> = { pvp: 1, normal: 2, rp: 3, "rp-pvp": 15, hardcore: undefined };

const REGION_WORDS = /(?:^|[\s-])(us|eu)\d*(?=[\s-]|$)/gi;
/** A ruleset word left in a realm's name once its ending is taken off: the name says two rulesets. */
const RULESET_WORD = /(?:^|[\s-])(pve|normal|pvp|rp|rppvp|hardcore)(?=[\s-]|$)/i;

export interface ArmoryGuildKey { region: ArmoryRegion; slug: string; rulesetId: number | null }

/**
 * The armory key an addon guild would have, or null when its realm names no armory region or names two, says two
 * rulesets, or its ruleset has no armory id. A realm the map lists is read from the map alone.
 */
export function armoryKeyOf(realm: string, guildName: string): ArmoryGuildKey | null {
  const mapped = realmInfo(realm);
  let region: string | undefined = mapped?.region;
  if (!mapped) {
    const words = new Set([...realm.matchAll(REGION_WORDS)].map((m) => m[1]!.toLowerCase()));
    if (words.size !== 1) return null;
    region = [...words][0];
  }
  if (!isArmoryRegion(region)) return null;
  const slug = guildSlugOf(guildName);
  if (slug === null) return null;
  const parts = realmParts(realm);
  if (!mapped && parts.ruleset !== null && RULESET_WORD.test(parts.base)) return null;
  if (parts.ruleset === null) return { region, slug, rulesetId: null };
  const rulesetId = ARMORY_RULESET_ID[parts.ruleset];
  return rulesetId === undefined ? null : { region, slug, rulesetId };
}

/** Whether an addon guild (realm and name) is this armory guild. */
export function sameGuild(addon: { realm: string; guildName: string }, armory: Pick<ArmoryGuild, "region" | "slug" | "rulesetId">): boolean {
  return armoryMatch(armoryKeyOf(addon.realm, addon.guildName), armory);
}

const sameKey = (a: ArmoryGuildKey, b: ArmoryGuildKey) =>
  a.region === b.region && a.slug === b.slug && (a.rulesetId === null || b.rulesetId === null || a.rulesetId === b.rulesetId);

/**
 * Whether a hide covers an addon guild's identity: its own name or a spelling of the same slug on its realm, or any
 * hidden guild that resolves to the same armory key ("Ember-Watch" hidden on one US PvE realm covers "Ember Watch" on
 * another, as both are Blizzard's US Normal ember-watch).
 */
export function addonGuildHidden(hidden: ReadonlySet<string>, realm: string, guildName: string): boolean {
  if (hiddenOnRealm(hidden, realm, guildName)) return true;
  const key = armoryKeyOf(realm, guildName);
  if (!key) return false;
  for (const entry of hidden) {
    const [hiddenRealm, hiddenGuild] = entry.split("\u0000");
    if (hiddenRealm === undefined || hiddenGuild === undefined) continue;
    const other = armoryKeyOf(hiddenRealm, hiddenGuild);
    if (other && sameKey(key, other)) return true;
  }
  return false;
}

/** The addon guilds that match an armory guild, hidden ones already out; null when the addon's data cannot be read. */
async function addonMatches(guild: Pick<ArmoryGuild, "name" | "region" | "slug" | "rulesetId">, loaded?: GuildData): Promise<GuildSummary[] | null> {
  const prefix = guildSearchPrefix(guild.name);
  if (!prefix) return [];
  const found = await loadGuildSearch(prefix.toLowerCase(), loaded);
  return found.unreachable ? null : found.results.filter((g) => sameGuild(g, guild));
}

/**
 * What an addon guild's page is: `hidden` when a hide covers its identity (the addon's name, the armory guild it
 * joins, or a hide list that cannot be read), else `armory`, the armory guild it is, or null. The armory guild is
 * given only when no addon guild on another realm matches it too. Never a throw.
 */
export async function resolveAddonGuild(realm: string, guildName: string): Promise<{ hidden: boolean; armory: ArmoryGuild | null }> {
  let hidden: Set<string>;
  try { hidden = await playerStore().hiddenGuilds(); } catch { return { hidden: true, armory: null }; }
  if (addonGuildHidden(hidden, realm, guildName)) return { hidden: true, armory: null };
  if (!armoryOn()) return { hidden: false, armory: null };
  const key = armoryKeyOf(realm, guildName);
  if (!key) return { hidden: false, armory: null };
  try {
    const guild = await armoryStore().guild(key.region, key.slug);
    if (!guild || !sameGuild({ realm, guildName }, guild)) return { hidden: false, armory: null };
    if (armoryGuildHidden(hidden, guild.region, guild.name, guild.slug)) return { hidden: true, armory: null };
    if (!guildsOn()) return { hidden: false, armory: guild };
    const matches = await addonMatches(guild);
    return { hidden: false, armory: matches !== null && onlyRealm([...matches, { realm, guildName }]) !== null ? guild : null };
  } catch {
    return { hidden: false, armory: null };
  }
}

/** The armory guild an addon guild is (resolveAddonGuild), or null, hidden included. Never a throw. */
export async function armoryGuildOf(realm: string, guildName: string): Promise<ArmoryGuild | null> {
  return (await resolveAddonGuild(realm, guildName)).armory;
}

/**
 * What the addon knows of an armory guild: the addon guild page's data (members seen, agreed kills, the officers'
 * board) when addon guilds on one realm match it, or null with the guild pages off, none matching, matches on two
 * realms or the data out of reach. Hidden guilds and characters are already out of what loadGuildPage returns. Never
 * a throw.
 */
export async function addonGuildOf(guild: ArmoryGuild): Promise<GuildPageData | null> {
  if (!guildsOn()) return null;
  try {
    // One read of the ladder and hide lists for both steps.
    const data = await loadGuildData();
    const matches = await addonMatches(guild, data);
    if (!matches?.length || onlyRealm(matches) === null) return null;
    const match = matches[0]!;
    const loaded = await loadGuildPage(guildSegment(match.realm), guildSegment(match.guildName), data);
    return loaded === "unreachable" ? null : loaded;
  } catch {
    return null;
  }
}

/** An armory guild as the search lists it. */
type FoundArmory = ArmoryGuildHit & { rulesetId: number };
/** One row of the guild search: an armory guild with the addon guilds that joined it, or an addon-only guild. */
export type FoundGuild = JoinedGuild<FoundArmory, GuildSummary>;

export interface GuildFind {
  /** The rows of this page. */
  rows: FoundGuild[];
  /** Rows across every page. */
  total: number;
  page: number;
  /** Whether the armory was searched, so an addon-only row is known not to be read from Blizzard yet. */
  armorySearched: boolean;
  /** A source could not be read, so the list may lack its guilds. */
  partial: boolean;
}

/** Rows per page of the search. */
export const GUILD_FIND_PAGE = 50;
/** Armory guilds read at most for one search, after its whole prefix and realm scope are applied. */
const ARMORY_HITS = 100;

/** The one page of a search row: the armory page, or the addon guild's own. */
export const foundGuildPath = (g: FoundGuild): string =>
  g.armory ? armoryGuildPath(g.armory.region, g.armory.slug) : guildPath(g.addon[0].realm, g.addon[0].guildName);

const rulesetIdOf = (label: string) => ARMORY_RULESETS.find((r) => r.label === label)?.id ?? 0;

/**
 * The armory guilds whose name starts with the whole prefix, inside the realm's region and ruleset when there is a
 * realm. The directory read applies prefix, region and ruleset before its limit; before its migration, the name search
 * (the whole prefix, then the scope).
 */
async function armoryHits(prefix: string, scope: ArmoryGuildKey | null): Promise<FoundArmory[]> {
  const store = armoryStore();
  if (scope) {
    const page = await store.guildDirectory({ prefix, region: scope.region, rulesetId: scope.rulesetId, sort: "members", limit: ARMORY_HITS, offset: 0 });
    if (page) return page.rows.map((r) => ({ region: r.region, slug: r.slug, name: r.name, faction: r.faction, ruleset: r.ruleset, memberCount: r.memberCount, rulesetId: r.rulesetId }));
  }
  const hits = await store.searchGuilds(prefix, ARMORY_HITS);
  return hits.map((h) => ({ ...h, rulesetId: rulesetIdOf(h.ruleset) }))
    .filter((h) => scope === null || (h.region === scope.region && (scope.rulesetId === null || h.rulesetId === scope.rulesetId)));
}

/**
 * The guild search on /rankings: one list from the armory and the addon, joined by kb/src/guild-identity.ts. `prefix`
 * is guildNamePrefix's answer (2 to 24 letters, the whole start of the name, lower case); `realm` the realm's name.
 * Each source is asked with the whole prefix and the realm's scope before any limit: the armory has no realm, so a
 * realm narrows its guilds to the realm's region and ruleset; the addon's guilds are that realm's guilds. With a realm
 * and no prefix the list is every guild the addon saw on that realm, a page at a time (the armory is not searched
 * then). Hides apply to each joined identity before a row is kept; disbanded guilds are left out; without a readable
 * hide list nothing is listed. Never a throw.
 */
export async function findGuilds(prefix: string | null, realm: string | null, page = 1): Promise<GuildFind> {
  const none = (partial: boolean): GuildFind => ({ rows: [], total: 0, page: 1, armorySearched: false, partial });
  if (prefix === null && realm === null) return none(false);
  let hidden: Set<string>;
  try { hidden = await playerStore().hiddenGuilds(); } catch { return none(true); }
  const scope = realm === null ? null : armoryKeyOf(realm, "x");
  let partial = false;

  const armorySearched = armoryOn() && prefix !== null && (realm === null || scope !== null);
  let armoryRows: FoundArmory[] = [];
  if (armorySearched) {
    try {
      armoryRows = (await armoryHits(prefix!, scope)).filter((h) => !isDisbandedGuild(h.name) && nameStartsWith(h.name, prefix!));
    } catch { partial = true; }
  }

  let addonRows: GuildSummary[] = [];
  if (guildsOn()) {
    try {
      if (realm !== null) {
        const listed = await loadRealmPage(realmSlugOf(realm));
        if (listed === "unreachable") partial = true;
        else if (listed) addonRows = listed.guilds.filter((g) => linkRealmKey(g.realm) === linkRealmKey(realm) && (prefix === null || nameStartsWith(g.guildName, prefix)));
      } else {
        const found = await loadGuildSearch(prefix!);
        partial ||= found.unreachable || found.partial;
        addonRows = found.results.filter((g) => nameStartsWith(g.guildName, prefix!));
      }
    } catch { partial = true; }
  }

  const rows = joinGuilds(armoryRows, addonRows.filter((g) => !addonGuildHidden(hidden, g.realm, g.guildName)), armoryKeyOf)
    .filter((g) => !g.armory || !armoryGuildHidden(hidden, g.armory.region, g.armory.name, g.armory.slug));
  const pages = Math.max(1, Math.ceil(rows.length / GUILD_FIND_PAGE));
  const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  return { rows: rows.slice((at - 1) * GUILD_FIND_PAGE, at * GUILD_FIND_PAGE), total: rows.length, page: at, armorySearched, partial };
}
