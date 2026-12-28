import { z } from "zod";
import { GuildCrest as CrestSchema } from "@kb/armory/crest";
import { guildNamePrefix } from "@kb/guild-identity";
import { ARMORY_BOARDS, ARMORY_METRICS, ARMORY_RECHECK_DAYS, armoryNameQuery, namesFromSlug, SEARCH_RULE, type ArmoryMetricKey } from "./armory";
import { authQuery, StorageError } from "./supabase/server";
import { ArmoryDetails, type PlayHistoryRankedKey, type ProfileDetails } from "@kb/armory/details";
import { LEVEL_FROM_FILES } from "@kb/armory/gear";
import type { CharacterRow, ItemTipLines } from "@kb/armory/parse";

/**
 * Where the armory rows live: Supabase in production (the functions of 20261109120000_armory.sql, called with the
 * service key through authQuery), and maps in memory in development, which follow the same rules and forget
 * everything on restart. Pages and dedicated Armory reads keep this data separate from the addon corpus and its exports.
 * Writes: a hide, a character put in the crawler's queue, and the on-demand lookup's hit and misses (armory-lookup.ts). Every answer is checked against the shape the
 * contract gives; one that does not match is an error, as storage out of reach is, never a page of "undefined".
 */

/** `tip`: the tooltip lines Blizzard sent with the item (kb/src/armory/parse.ts), on rows read after they were kept. */
export interface ArmoryItem { slot: string; itemId: number; name: string; level: number | null; quality: string | null; inventoryType: string | null; tip?: ItemTipLines; /** Set when the stored level is the game files' and not one Blizzard sent. */ levelFromFiles?: true }

export interface ArmoryCharacter {
  region: string; slug: string; characterId: number; name: string; surname: string; level: number;
  rulesetId: number; ruleset: string; raceId: number; race: string; classId: number; class: string;
  faction: string; gender: string | null; guildSlug: string | null; guildName: string | null;
  lastLogin: string | null; equippedItemLevel: number | null; averageItemLevel: number | null;
  itemLevel: number | null; gearScore: number | null; honorableKills: number | null; pvpRank: number | null;
  equipment: ArmoryItem[]; fetchedAt: string; checkedAt: string;
  details?: ProfileDetails;
  addonSeen?: string | null;
}

/** Reserved for a server read that already checked the viewer's active character link. */
export interface ArmoryCharacterRead { includeOwnerProgress: true }

function projectArmoryCharacter(character: ArmoryCharacter | null, options?: ArmoryCharacterRead): ArmoryCharacter | null {
  const details = character?.details;
  if (!character || !details || options?.includeOwnerProgress === true || (!details.activeQuests && !details.mounts && !details.ownerProgressChecked)) return character;
  const publicDetails = { ...details };
  delete publicDetails.activeQuests;
  delete publicDetails.mounts;
  delete publicDetails.ownerProgressChecked;
  return { ...character, details: publicDetails };
}

export interface ArmoryGuild {
  crest?: import("@kb/armory/crest").GuildCrest | null;
  region: string; slug: string; guildId: number; name: string; faction: string; rulesetId: number; ruleset: string;
  memberCount: number; createdAt: string | null; fetchedAt: string; checkedAt: string;
}

export interface ArmoryMember {
  characterSlug: string; name: string; surname: string; level: number | null; classId: number | null; raceId: number | null;
  rank: number | null; itemLevel: number | null; gearScore: number | null; stored: boolean;
  /** The character's last login as Blizzard gives it, once read; null before 20261125110000_armory_roster_last_login.sql. */
  lastLogin?: string | null;
  honorableKills?: number | null;
}

export interface ArmoryHit { region: string; slug: string; name: string; surname: string; level: number; class: string; race: string; ruleset: string; guildName: string | null }
export interface ArmoryDirectoryRow extends ArmoryHit {
  faction: string; rulesetId: number; itemLevel: number | null; gearScore: number | null; fetchedAt: string;
  /** From 20261126100000_directory_login_boss_pages.sql; absent before it is applied. The character's last login. */
  lastLogin?: string | null;
  /** The same migration: the guild's armory page, null unless the armory has read the guild and it is neither hidden nor disbanded. */
  guildSlug?: string | null;
}
export interface ArmoryDirectoryFilter {
  prefix: string | null; class: string | null; race: string | null; faction: string | null; region: string | null;
  rulesetId: number | null; minLevel: number | null; maxLevel: number | null; guildPrefix: string | null;
  sort: "gear_score" | "item_level" | "level" | "name" | "fetched_at"; limit: number; offset: number;
}
export interface ArmoryDirectoryPage { rows: ArmoryDirectoryRow[]; total: number }
export interface ArmoryGuildHit { region: string; slug: string; name: string; faction: string; ruleset: string; memberCount: number }
/** A character the addon saw (the players table): no surname, a realm instead of a region. */
export interface SitePlayerHit { name: string; level: number; class: string; ruleset: string; realm: string }
/** The site search's characters and guilds from one read (20261123120000_site_people_search.sql), each kind in name order. */
export interface SitePeople { armory: (Omit<ArmoryHit, "race" | "guildName"> & { faction: string })[]; players: SitePlayerHit[]; guilds: ArmoryGuildHit[] }

/** How the guild directory sorts: characters read, their average item level, or how many of them are level 60. */
export type ArmoryGuildSort = "members" | "item_level" | "level_60";
export interface ArmoryGuildFilter {
  prefix: string | null; region: string | null; rulesetId: number | null; sort: ArmoryGuildSort; limit: number; offset: number;
  /** Leave out guilds with fewer members read (20261126110000_armory_honest_ranks.sql); absent lists every guild. */
  minRead?: number;
}
/** One guild in the directory: its roster size from Blizzard, and what the armory has read of its characters. */
export interface ArmoryGuildRow {
  recruiting?: boolean;
  region: string; slug: string; name: string; faction: string; rulesetId: number; ruleset: string; memberCount: number;
  membersRead: number; averageItemLevel: number | null; level60: number; fetchedAt: string;
}
/** One page of the directory and how many guilds the filters match. */
export interface ArmoryGuildPage {
  rows: ArmoryGuildRow[]; total: number;
  /** The minimum of members read the database applied; absent when none was asked for or the database cannot apply one yet. */
  minRead?: number;
}

export interface ArmoryBoardRow {
  rank: number; region: string; slug: string; name: string; surname: string; level: number; class: string; race: string;
  faction: string; ruleset: string; rulesetId: number; guildName: string | null; guildSlug?: string | null; value: number; fetchedAt: string;
}

/** A character's place on one board, within its own region and ruleset. */
/** `tied`: how many others on the board share the value; absent before 20261126110000_armory_honest_ranks.sql. */
export interface ArmoryRank { metric: ArmoryMetricKey; rank: number; of: number; tied?: number }
export interface ArmoryRankSnapshot { metric: ArmoryMetricKey; position: number; population: number; captured_on: string }
export interface ArmoryCount { region: string; rulesetId: number; ruleset: string; characters: number; guilds: number; newest: string | null }

export interface ArmoryStore {
  /** Characters matching the directory filters; null until its migration is applied. */
  directory(filter: ArmoryDirectoryFilter): Promise<ArmoryDirectoryPage | null>;
  refresh(region: string, slug: string): Promise<"queued" | "queued-already" | "cooldown" | "unavailable">;
  character(region: string, slug: string, options?: ArmoryCharacterRead): Promise<ArmoryCharacter | null>;
  guild(region: string, slug: string): Promise<ArmoryGuild | null>;
  /** The guild's members, with item level and Gear Score for those stored; hidden characters left out. */
  roster(region: string, slug: string): Promise<ArmoryMember[]>;
  /** Characters whose first name, surname or "first surname" starts with `prefix` (2 letters or more), name then surname order. */
  search(prefix: string, limit: number): Promise<ArmoryHit[]>;
  searchGuilds(prefix: string, limit: number): Promise<ArmoryGuildHit[]>;
  /**
   * Armory characters, addon characters and armory guilds starting with `prefix`, at most `limit` of each, hidden ones
   * out, in one read. Null while its migration is not applied, and in development, so the caller keeps its separate reads.
   */
  people(prefix: string, limit: number): Promise<SitePeople | null>;
  /**
   * One page of the guild directory (20261117170000_armory_guild_directory.sql), hidden characters out of every count.
   * Null while that migration is not applied, so the page can say the directory is not ready rather than down.
   */
  guildDirectory(filter: ArmoryGuildFilter): Promise<ArmoryGuildPage | null>;
  /**
   * When Blizzard's guild roster itself was last read, by slug, for at most 200 guilds of one region; the directory's
   * `fetchedAt` is the newer of that and any member's read. Null while 20261203160000_guild_directory_revision.sql is
   * not applied.
   */
  guildRosterReads(region: string, slugs: string[]): Promise<Map<string, string> | null>;
  /** One board, highest first; a null region or ruleset means all of them. */
  board(metric: ArmoryMetricKey, region: string | null, rulesetId: number | null, limit: number): Promise<ArmoryBoardRow[]>;
  boardFiltered(metric: ArmoryMetricKey, region: string | null, rulesetId: number | null, className: string | null, faction: string | null, limit: number): Promise<ArmoryBoardRow[]>;
  topPerClass(metric: ArmoryMetricKey, region: string | null, rulesetId: number | null): Promise<ArmoryBoardRow[]>;
  rank(region: string, slug: string): Promise<ArmoryRank[]>;
  rankHistory?(region: string, slug: string): Promise<ArmoryRankSnapshot[]>;
  counts(): Promise<ArmoryCount[]>;
  /** Delete the character, its roster rows and its queue rows, and never write it again. */
  hide(region: string, slug: string): Promise<void>;
  /** Put a character or guild in the crawler's queue; false when it is queued already, read recently, or hidden. */
  enqueue(region: string, kind: "character" | "guild", slug: string, source: string): Promise<boolean>;
  /** The regions an on-demand lookup may ask Blizzard about, US first: not hidden, not stored; none while a miss is kept. */
  lookupRegions(slug: string): Promise<string[]>;
  /** Keep a slug no region knows for six hours, so it is not asked for again. */
  lookupMiss(slug: string): Promise<void>;
  /** Store a lookup's hit as the crawler does (armory_upsert_characters); false when its hide guard refused it. */
  storeLookup(region: string, row: CharacterRow): Promise<boolean>;
}

type Query = <T>(path: string, init?: RequestInit) => Promise<T>;

// PostgREST sends numeric and bigint as JSON numbers; a numeric string is accepted too, anything else is a mismatch.
const num = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)]);
const numOrNull = num.nullable();
const textOrNull = z.string().nullable();

// An item's tooltip lines; one that does not match is dropped, never failing the character's row.
const strings = z.array(z.string()).optional();
const TipLines = z.object({
  binding: z.string().optional(), slot: z.string().optional(), kind: z.string().optional(), armor: z.number().optional(),
  damage: z.string().optional(), speed: z.string().optional(), dps: z.string().optional(),
  stats: strings, bonus_stats: strings, effects: strings,
  set: z.object({
    name: z.string(),
    pieces: z.array(z.object({ name: z.string(), equipped: z.boolean() })),
    bonuses: z.array(z.object({ text: z.string(), count: z.number(), active: z.boolean() })),
  }).optional(),
}).optional().catch(undefined);

const ItemRow = z.object({
  slot: z.string(), item_id: num, name: textOrNull.optional(), level: numOrNull.optional(), quality: textOrNull.optional(), inventory_type: textOrNull.optional(),
  level_source: z.string().nullish().catch(null), tip: TipLines,
}).transform((e): ArmoryItem => ({
  slot: e.slot, itemId: e.item_id, name: e.name ?? `Item ${e.item_id}`, level: e.level ?? null, quality: e.quality ?? null, inventoryType: e.inventory_type ?? null,
  ...(e.level != null && e.level_source === LEVEL_FROM_FILES ? { levelFromFiles: true as const } : {}),
  ...(e.tip ? { tip: e.tip } : {}),
}));

const CharacterRow = z.object({
  region: z.string(), slug: z.string(), character_id: num, name: z.string(), surname: z.string(), level: num,
  ruleset_id: num, ruleset: z.string(), race_id: num, race: z.string(), class_id: num, class: z.string(),
  faction: z.string(), gender: textOrNull, guild_slug: textOrNull, guild_name: textOrNull, last_login: textOrNull,
  equipped_item_level: numOrNull, average_item_level: numOrNull, item_level: numOrNull, gear_score: numOrNull,
  honorable_kills: numOrNull, pvp_rank: numOrNull, equipment: z.array(ItemRow), fetched_at: z.string(), checked_at: z.string(),
  details: ArmoryDetails.optional().catch(undefined),
  addon_seen: textOrNull.optional(),
}).transform((r): ArmoryCharacter => ({
  region: r.region, slug: r.slug, characterId: r.character_id, name: r.name, surname: r.surname, level: r.level,
  rulesetId: r.ruleset_id, ruleset: r.ruleset, raceId: r.race_id, race: r.race, classId: r.class_id, class: r.class,
  faction: r.faction, gender: r.gender, guildSlug: r.guild_slug, guildName: r.guild_name, lastLogin: r.last_login,
  equippedItemLevel: r.equipped_item_level, averageItemLevel: r.average_item_level, itemLevel: r.item_level, gearScore: r.gear_score,
  honorableKills: r.honorable_kills, pvpRank: r.pvp_rank, equipment: r.equipment, fetchedAt: r.fetched_at, checkedAt: r.checked_at,
  details: r.details,
  addonSeen: r.addon_seen ?? null,
}));

const GuildRow = z.object({
  crest: z.unknown().optional(),
  region: z.string(), slug: z.string(), guild_id: num, name: z.string(), faction: z.string(), ruleset_id: num, ruleset: z.string(),
  member_count: num, created_at: textOrNull, fetched_at: z.string(), checked_at: z.string(),
}).transform((r): ArmoryGuild => ({
  region: r.region, slug: r.slug, guildId: r.guild_id, name: r.name, faction: r.faction, rulesetId: r.ruleset_id, ruleset: r.ruleset,
  memberCount: r.member_count, createdAt: r.created_at, fetchedAt: r.fetched_at, checkedAt: r.checked_at,
  ...(r.crest ? { crest: CrestSchema.safeParse(r.crest).data ?? null } : {}),
}));

// armory_members allows null names (and null level, class, race and rank); a member without names reads them off its
// slug rather than taking the whole roster down.
const MemberRow = z.object({
  character_slug: z.string(), name: textOrNull, surname: textOrNull, level: numOrNull, class_id: numOrNull, race_id: numOrNull,
  rank: numOrNull, item_level: numOrNull, gear_score: numOrNull, stored: z.boolean(), last_login: textOrNull.optional(),
  honorable_kills: numOrNull.optional(),
}).transform((r): ArmoryMember => {
  const fallback = namesFromSlug(r.character_slug);
  return {
    characterSlug: r.character_slug, name: r.name ?? fallback.name, surname: r.surname ?? fallback.surname, level: r.level,
    classId: r.class_id, raceId: r.race_id, rank: r.rank, itemLevel: r.item_level, gearScore: r.gear_score, stored: r.stored,
    lastLogin: r.last_login ?? null, honorableKills: r.honorable_kills,
  };
});

const HitRow = z.object({
  region: z.string(), slug: z.string(), name: z.string(), surname: z.string(), level: num, class: z.string(), race: z.string(),
  ruleset: z.string(), guild_name: textOrNull,
}).transform((r): ArmoryHit => ({
  region: r.region, slug: r.slug, name: r.name, surname: r.surname, level: r.level, class: r.class, race: r.race, ruleset: r.ruleset, guildName: r.guild_name,
}));

const GuildHitRow = z.object({
  region: z.string(), slug: z.string(), name: z.string(), faction: z.string(), ruleset: z.string(), member_count: num,
}).transform((r): ArmoryGuildHit => ({ region: r.region, slug: r.slug, name: r.name, faction: r.faction, ruleset: r.ruleset, memberCount: r.member_count }));

const SitePeopleRows = z.array(z.union([
  z.object({ kind: z.literal("character"), source: z.literal("armory"), region: z.string(), slug: z.string(), name: z.string(), surname: z.string(), level: num, class: z.string(), faction: z.string(), ruleset: z.string() }),
  z.object({ kind: z.literal("character"), source: z.literal("players"), name: z.string(), level: num, class: z.string(), ruleset: z.string(), realm: z.string() }),
  z.object({ kind: z.literal("guild"), source: z.literal("armory"), region: z.string(), slug: z.string(), name: z.string(), faction: z.string(), ruleset: z.string(), member_count: num }),
])).transform((rows): SitePeople => {
  const out: SitePeople = { armory: [], players: [], guilds: [] };
  for (const r of rows) {
    if (r.kind === "guild") out.guilds.push({ region: r.region, slug: r.slug, name: r.name, faction: r.faction, ruleset: r.ruleset, memberCount: r.member_count });
    else if (r.source === "armory") out.armory.push({ region: r.region, slug: r.slug, name: r.name, surname: r.surname, level: r.level, class: r.class, faction: r.faction, ruleset: r.ruleset });
    else out.players.push({ name: r.name, level: r.level, class: r.class, ruleset: r.ruleset, realm: r.realm });
  }
  return out;
});

const PlayerDirectoryRow = z.object({
  region: z.string(), slug: z.string(), name: z.string(), surname: z.string(), level: num, class: z.string(), race: z.string(),
  faction: z.string(), ruleset_id: num, ruleset: z.string(), guild_name: textOrNull, item_level: numOrNull, gear_score: numOrNull, fetched_at: z.string(), total: num,
  last_login: textOrNull.optional(), guild_slug: textOrNull.optional(),
}).transform((r) => ({
  region: r.region, slug: r.slug, name: r.name, surname: r.surname, level: r.level, class: r.class, race: r.race,
  faction: r.faction, rulesetId: r.ruleset_id, ruleset: r.ruleset, guildName: r.guild_name, itemLevel: r.item_level, gearScore: r.gear_score, fetchedAt: r.fetched_at, total: r.total,
  ...(r.last_login !== undefined && { lastLogin: r.last_login }), ...(r.guild_slug !== undefined && { guildSlug: r.guild_slug }),
}));

const DirectoryRow = z.object({
  region: z.string(), slug: z.string(), name: z.string(), faction: z.string(), ruleset_id: num, ruleset: z.string(), member_count: num,
  members_read: num, average_item_level: numOrNull, level_60: num, fetched_at: z.string(), total: num,
});

const BoardRow = z.object({
  rank: num, region: z.string(), slug: z.string(), name: z.string(), surname: z.string(), level: num, class: z.string(), race: z.string(),
  faction: z.string(), ruleset: z.string(), ruleset_id: num, guild_name: textOrNull, guild_slug: textOrNull.optional(), value: num, fetched_at: z.string(),
}).transform((r): ArmoryBoardRow => ({
  rank: r.rank, region: r.region, slug: r.slug, name: r.name, surname: r.surname, level: r.level, class: r.class, race: r.race,
  faction: r.faction, ruleset: r.ruleset, rulesetId: r.ruleset_id, guildName: r.guild_name, guildSlug: r.guild_slug ?? null, value: r.value, fetchedAt: r.fetched_at,
}));

const RankRow = z.object({ metric: z.string(), rank: num, of: num, tied: num.optional() })
  .transform(({ tied, ...r }) => (tied === undefined ? r : { ...r, tied }));
const METRIC_KEYS = new Set<string>(ARMORY_METRICS.map((m) => ARMORY_BOARDS[m].key));
/** Every rank the database gives for a board this site knows; one for a board it does not know is left out, not fatal. */
const RankRows = z.array(RankRow).transform((rows) => rows.filter((r): r is ArmoryRank => METRIC_KEYS.has(r.metric)));
const RankHistoryRows = z.array(z.object({
  metric: z.enum(["item_level", "gear_score", "honorable_kills"]),
  position: z.number().int().positive(),
  population: z.number().int().positive(),
  captured_on: z.iso.date(),
}));

const CountRow = z.object({
  region: z.string(), ruleset_id: num, ruleset: z.string(), characters: num, guilds: num, newest: textOrNull,
}).transform((r): ArmoryCount => ({ region: r.region, rulesetId: r.ruleset_id, ruleset: r.ruleset, characters: r.characters, guilds: r.guilds, newest: r.newest }));

/** The Supabase store: one RPC per call, through `query` (authQuery, or a fake in tests); every answer checked. */
export function createCloudArmoryStore(query: Query = authQuery): ArmoryStore {
  const rpc = async <S extends z.ZodTypeAny>(fn: string, args: Record<string, unknown>, shape: S): Promise<z.output<S>> =>
    shape.parse(await query<unknown>(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }));
  return {
    async directory(f) {
      const args = { p_prefix: f.prefix, p_class: f.class, p_race: f.race, p_faction: f.faction, p_region: f.region,
        p_ruleset_id: f.rulesetId, p_min_level: f.minLevel, p_max_level: f.maxLevel, p_guild_prefix: f.guildPrefix,
        p_sort: f.sort, p_limit: f.limit, p_offset: f.offset };
      try {
        const rows = await rpc("armory_directory", args, z.array(PlayerDirectoryRow));
        // A window count has no row to carry it beyond the last page. Keep the real total and Previous link.
        const count = !rows.length && f.offset > 0 ? await rpc("armory_directory", { ...args, p_limit: 1, p_offset: 0 }, z.array(PlayerDirectoryRow)) : rows;
        return { rows, total: count[0]?.total ?? 0 };
      } catch (err) {
        if (err instanceof StorageError && err.status === 404 && (err.code === "PGRST202" || err.code === "42883")) return null;
        throw err;
      }
    },
    async refresh(region, slug) {
      return rpc("armory_refresh", { p_region: region, p_slug: slug }, z.enum(["queued", "queued-already", "cooldown", "unavailable"]));
    },
    async character(region, slug, options) {
      const [character] = await rpc("armory_character", { p_region: region, p_slug: slug }, z.array(CharacterRow));
      return projectArmoryCharacter(character ?? null, options);
    },
    async guild(region, slug) { return (await rpc("armory_guild", { p_region: region, p_slug: slug }, z.array(GuildRow)))[0] ?? null; },
    async roster(region, slug) { return rpc("armory_roster", { p_region: region, p_slug: slug }, z.array(MemberRow)); },
    async search(prefix, limit) { return rpc("armory_search", { p_prefix: prefix, p_limit: limit }, z.array(HitRow)); },
    async searchGuilds(prefix, limit) { return rpc("armory_search_guilds", { p_prefix: prefix, p_limit: limit }, z.array(GuildHitRow)); },
    async people(prefix, limit) {
      try {
        return await rpc("site_people_search", { p_prefix: prefix, p_limit: limit }, SitePeopleRows);
      } catch (err) {
        if (err instanceof StorageError && err.status === 404 && (err.code === "PGRST202" || err.code === "42883")) return null;
        throw err;
      }
    },
    async guildDirectory(f) {
      let rows: z.output<typeof DirectoryRow>[];
      const args = { p_prefix: f.prefix, p_region: f.region, p_ruleset_id: f.rulesetId, p_sort: f.sort, p_limit: f.limit, p_offset: f.offset };
      // PostgREST answers 404 PGRST202 (or 42883) for a function the database does not have yet.
      const missing = (err: unknown) => err instanceof StorageError && err.status === 404 && (err.code === "PGRST202" || err.code === "42883");
      let minRead = f.minRead;
      try {
        try {
          rows = await rpc("armory_guild_directory", minRead === undefined ? args : { ...args, p_min_read: minRead }, z.array(DirectoryRow));
        } catch (err) {
          // The seven-argument form not applied yet: the six-argument one lists every guild, as before.
          if (minRead === undefined || !missing(err)) throw err;
          minRead = undefined;
          rows = await rpc("armory_guild_directory", args, z.array(DirectoryRow));
        }
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
      return {
        ...(minRead === undefined ? {} : { minRead }),
        total: rows[0]?.total ?? 0,
        rows: rows.map((r) => ({
          region: r.region, slug: r.slug, name: r.name, faction: r.faction, rulesetId: r.ruleset_id, ruleset: r.ruleset, memberCount: r.member_count,
          membersRead: r.members_read, averageItemLevel: r.average_item_level, level60: r.level_60, fetchedAt: r.fetched_at,
        })),
      };
    },
    async guildRosterReads(region, slugs) {
      if (!slugs.length) return new Map();
      try {
        const rows = await rpc("armory_guild_roster_reads", { p_region: region, p_slugs: slugs.slice(0, 200) },
          z.array(z.object({ slug: z.string(), fetched_at: z.string() })));
        return new Map(rows.map((r) => [r.slug, r.fetched_at]));
      } catch (err) {
        if (err instanceof StorageError && err.status === 404 && (err.code === "PGRST202" || err.code === "42883")) return null;
        throw err;
      }
    },
    async board(metric, region, rulesetId, limit) {
      return rpc("armory_board", { p_metric: metric, p_region: region, p_ruleset_id: rulesetId, p_limit: limit }, z.array(BoardRow));
    },
    async boardFiltered(metric, region, rulesetId, className, faction, limit) {
      return rpc("armory_board_filtered", { p_metric: metric, p_region: region, p_ruleset_id: rulesetId, p_class: className, p_faction: faction, p_limit: limit }, z.array(BoardRow));
    },
    async topPerClass(metric, region, rulesetId) {
      return rpc("armory_board_top_per_class", { p_metric: metric, p_region: region, p_ruleset_id: rulesetId }, z.array(BoardRow));
    },
    async rank(region, slug) { return rpc("armory_rank", { p_region: region, p_slug: slug }, RankRows); },
    async rankHistory(region, slug) { return rpc("armory_rank_history", { p_region: region, p_slug: slug }, RankHistoryRows); },
    async counts() { return rpc("armory_counts", {}, z.array(CountRow)); },
    async hide(region, slug) { await query("rpc/armory_hide", { method: "POST", body: JSON.stringify({ p_region: region, p_slug: slug }) }); },
    async enqueue(region, kind, slug, source) {
      return rpc("armory_enqueue", { p_region: region, p_kind: kind, p_slug: slug, p_source: source }, z.boolean());
    },
    async lookupRegions(slug) { return rpc("armory_lookup_regions", { p_slug: slug }, z.array(z.enum(["us", "eu"]))); },
    async lookupMiss(slug) { await query("rpc/armory_lookup_miss", { method: "POST", body: JSON.stringify({ p_slug: slug }) }); },
    async storeLookup(region, row) { return (await rpc("armory_upsert_characters", { p_region: region, p_rows: [row] }, num)) > 0; },
  };
}

/** Why each unavailable store has nothing behind it, so the process can say so once. */
const unavailableReason = new WeakMap<ArmoryStore, string>();

/** A store with nothing behind it: every call fails, so each page shows storage as out of reach. */
export function createUnavailableArmoryStore(reason: string): ArmoryStore {
  const fail = async (): Promise<never> => { throw new Error(reason); };
  const store = { directory: fail, character: fail, guild: fail, roster: fail, search: fail, searchGuilds: fail, people: fail, guildDirectory: fail, guildRosterReads: fail, board: fail, boardFiltered: fail, topPerClass: fail, rank: fail, counts: fail, hide: fail, enqueue: fail, refresh: fail, lookupRegions: fail, lookupMiss: fail, storeLookup: fail };
  unavailableReason.set(store, reason);
  return store;
}

/** A development store, with the writes the crawler would make so tests and a local server can fill it. */
export interface MemoryArmoryStore extends ArmoryStore {
  putCharacter(c: ArmoryCharacter): void;
  putGuild(g: ArmoryGuild, members: Omit<ArmoryMember, "itemLevel" | "gearScore" | "stored">[]): void;
  /** What armory_touch does on a 304: the stored rows count as read now, `fetched_at` and `checked_at` both. */
  touch(region: string, kind: "character" | "guild", slugs: string[]): number;
  queued(): { region: string; kind: string; slug: string; source: string }[];
}

/** Blizzard's name for a disbanded guild; the directory and the counts leave it out (armory-guilds.ts isDisbandedGuild). */
const DISBANDED = "DELETED";

/** The same rules as the SQL, for development without a database. */
export function createMemoryArmoryStore(now: () => Date = () => new Date()): MemoryArmoryStore {
  const characters = new Map<string, ArmoryCharacter>();
  const guilds = new Map<string, ArmoryGuild>();
  const members = new Map<string, Omit<ArmoryMember, "itemLevel" | "gearScore" | "stored">[]>();
  const hides = new Set<string>();
  const queue = new Map<string, { region: string; kind: string; slug: string; source: string }>();
  const misses = new Map<string, number>();
  const key = (region: string, slug: string) => `${region}/${slug}`;
  // The play history columns are generated from details.playHistory.ranked; this reads the same counts.
  const HISTORY: Partial<Record<ArmoryMetricKey, PlayHistoryRankedKey>> = {
    quests_completed: "quests", creatures_killed: "creatures", fish_caught: "fish", flight_paths: "flights", dungeons_entered: "dungeons", total_deaths: "deaths",
  };
  const valueOf = (c: ArmoryCharacter, metric: ArmoryMetricKey): number | null => {
    const h = HISTORY[metric];
    if (h) return c.details?.playHistory?.ranked[h] ?? null;
    return metric === "item_level" ? c.itemLevel : metric === "gear_score" ? c.gearScore : c.honorableKills;
  };
  const login = (c: ArmoryCharacter) => (c.lastLogin ? Date.parse(c.lastLogin) : -Infinity);
  const ranked = (metric: ArmoryMetricKey, keep: (c: ArmoryCharacter) => boolean) =>
    [...characters.values()].filter((c) => valueOf(c, metric) !== null && keep(c))
      .sort((a, b) => valueOf(b, metric)! - valueOf(a, metric)! || login(b) - login(a) || a.region.localeCompare(b.region) || a.slug.localeCompare(b.slug));
  // A guild-name prefix as armory_search_guilds and armory_guild_directory take it: a literal of 2 characters or more,
  // spaces included ("a team"), never a LIKE wildcard.
  const prefixOf = (prefix: string) => {
    const p = prefix.trim().normalize("NFC").toLowerCase();
    return (SEARCH_RULE.test(p) || guildNamePrefix(p) === p) && !/[%_\\]/.test(p) ? p : null;
  };
  return {
    putCharacter(c) { if (!hides.has(key(c.region, c.slug))) characters.set(key(c.region, c.slug), c); },
    putGuild(g, list) { guilds.set(key(g.region, g.slug), g); members.set(key(g.region, g.slug), list); },
    touch(region, kind, slugs) {
      const at = now().toISOString();
      const rows: Map<string, ArmoryCharacter | ArmoryGuild> = kind === "character" ? characters : guilds;
      let n = 0;
      for (const slug of slugs) {
        const row = rows.get(key(region, slug));
        if (row) { row.fetchedAt = at; row.checkedAt = at; n += 1; }
      }
      return n;
    },
    queued() { return [...queue.values()]; },
    async character(region, slug, options) { return projectArmoryCharacter(characters.get(key(region, slug)) ?? null, options); },
    async guild(region, slug) { return guilds.get(key(region, slug)) ?? null; },
    async roster(region, slug) {
      return (members.get(key(region, slug)) ?? []).filter((m) => !hides.has(key(region, m.characterSlug))).map((m) => {
        const c = characters.get(key(region, m.characterSlug));
        return { ...m, itemLevel: c?.itemLevel ?? null, gearScore: c?.gearScore ?? null, stored: Boolean(c), lastLogin: c?.lastLogin ?? null,
          honorableKills: c?.guildSlug === slug ? c.honorableKills : null };
      });
    },
    async search(prefix, limit) {
      const p = armoryNameQuery(prefix);
      if (!p) return [];
      const starts = (c: ArmoryCharacter) => [c.name, c.surname, `${c.name} ${c.surname}`].some((s) => s.toLowerCase().startsWith(p));
      return [...characters.values()].filter(starts)
        .sort((a, b) => a.name.localeCompare(b.name) || a.surname.localeCompare(b.surname)).slice(0, limit)
        .map((c) => ({ region: c.region, slug: c.slug, name: c.name, surname: c.surname, level: c.level, class: c.class, race: c.race, ruleset: c.ruleset, guildName: c.guildName }));
    },
    async searchGuilds(prefix, limit) {
      const p = prefixOf(prefix);
      if (!p) return [];
      return [...guilds.values()].filter((g) => g.name.toLowerCase().startsWith(p)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit)
        .map((g) => ({ region: g.region, slug: g.slug, name: g.name, faction: g.faction, ruleset: g.ruleset, memberCount: g.memberCount }));
    },
    // No players table here to read with the armory, so the site keeps its separate reads in development.
    async people() { return null; },
    async directory(f) {
      const prefix = f.prefix?.normalize("NFC").toLowerCase() ?? null;
      if (prefix !== null && !/^\p{L}{1,24}( \p{L}{1,24})?$/u.test(prefix)) return { rows: [], total: 0 };
      if (f.guildPrefix !== null && (!f.guildPrefix.length || f.guildPrefix.length > 80 || /[%_\\]/.test(f.guildPrefix))) return { rows: [], total: 0 };
      const same = (a: string, b: string | null) => b === null || a.toLowerCase() === b.toLowerCase();
      const rows = [...characters.values()].filter((c) =>
        (prefix === null || [c.name, c.surname, `${c.name} ${c.surname}`].some((s) => s.toLowerCase().startsWith(prefix))) &&
        same(c.class, f.class) && same(c.race, f.race) && same(c.faction, f.faction) && same(c.region, f.region) &&
        (f.rulesetId === null || c.rulesetId === f.rulesetId) && (f.minLevel === null || c.level >= f.minLevel) &&
        (f.maxLevel === null || c.level <= f.maxLevel) && (f.guildPrefix === null || c.guildName?.toLowerCase().startsWith(f.guildPrefix.toLowerCase())));
      const value = (c: ArmoryCharacter) => f.sort === "item_level" ? c.itemLevel : f.sort === "level" ? c.level : f.sort === "fetched_at" ? Date.parse(c.fetchedAt) : c.gearScore;
      rows.sort((a, b) => (f.sort === "name" ? 0 : (value(b) ?? -Infinity) - (value(a) ?? -Infinity)) ||
        a.name.localeCompare(b.name) || a.surname.localeCompare(b.surname) || a.region.localeCompare(b.region) || a.slug.localeCompare(b.slug));
      const offset = Math.max(f.offset, 0);
      // The function's columns; a guild page only for a guild read and not disbanded (no /guilds/hide list here).
      const page = rows.slice(offset, offset + Math.min(Math.max(f.limit, 0), 100)).map((c): ArmoryDirectoryRow => {
        const guild = c.guildSlug ? guilds.get(key(c.region, c.guildSlug)) : undefined;
        return { region: c.region, slug: c.slug, name: c.name, surname: c.surname, level: c.level, class: c.class, race: c.race, ruleset: c.ruleset,
          guildName: c.guildName, faction: c.faction, rulesetId: c.rulesetId, itemLevel: c.itemLevel, gearScore: c.gearScore, fetchedAt: c.fetchedAt,
          lastLogin: c.lastLogin, guildSlug: guild && guild.name !== DISBANDED ? guild.slug : null };
      });
      return { rows: page, total: rows.length };
    },
    async guildDirectory(f) {
      const p = f.prefix === null ? null : prefixOf(f.prefix);
      if (f.prefix !== null && !p) return { rows: [], total: 0 };
      const rows: ArmoryGuildRow[] = [...guilds.values()]
        .filter((g) => g.name !== DISBANDED && (f.region === null || g.region === f.region) && (f.rulesetId === null || g.rulesetId === f.rulesetId) && (p === null || g.name.toLowerCase().startsWith(p)))
        .map((g) => {
          const read = [...characters.values()].filter((c) => c.region === g.region && c.guildSlug === g.slug);
          const levels = read.map((c) => c.itemLevel).filter((v): v is number => v !== null);
          const newest = [g.fetchedAt, ...read.map((c) => c.fetchedAt)].reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
          return {
            region: g.region, slug: g.slug, name: g.name, faction: g.faction, rulesetId: g.rulesetId, ruleset: g.ruleset, memberCount: g.memberCount,
            membersRead: read.length, averageItemLevel: levels.length ? Math.round((levels.reduce((a, b) => a + b, 0) / levels.length) * 10) / 10 : null,
            level60: read.filter((c) => c.level === 60).length, fetchedAt: newest,
          };
        });
      const value = (r: ArmoryGuildRow) => (f.sort === "item_level" ? r.averageItemLevel : f.sort === "level_60" ? r.level60 : r.membersRead);
      rows.sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity) || b.membersRead - a.membersRead || a.name.localeCompare(b.name) || a.region.localeCompare(b.region));
      const kept = f.minRead === undefined ? rows : rows.filter((r) => r.membersRead >= f.minRead!);
      return { rows: kept.slice(f.offset, f.offset + Math.min(f.limit, 100)), total: kept.length, ...(f.minRead === undefined ? {} : { minRead: f.minRead }) };
    },
    async guildRosterReads(region, slugs) {
      return new Map(slugs.slice(0, 200).flatMap((slug) => {
        const g = guilds.get(key(region, slug));
        return g ? [[slug, g.fetchedAt] as const] : [];
      }));
    },
    async board(metric, region, rulesetId, limit) {
      return ranked(metric, (c) => (region === null || c.region === region) && (rulesetId === null || c.rulesetId === rulesetId)).slice(0, limit).map((c, i) => ({
        rank: i + 1, region: c.region, slug: c.slug, name: c.name, surname: c.surname, level: c.level, class: c.class, race: c.race,
        faction: c.faction, ruleset: c.ruleset, rulesetId: c.rulesetId, guildName: c.guildName, guildSlug: c.guildSlug, value: valueOf(c, metric)!, fetchedAt: c.fetchedAt,
      }));
    },
    async boardFiltered(metric, region, rulesetId, className, faction, limit) {
      return ranked(metric, (c) => (region === null || c.region === region) && (rulesetId === null || c.rulesetId === rulesetId)
        && (className === null || c.class === className) && (faction === null || c.faction === faction))
        .slice(0, Math.min(Math.max(limit, 0), 100)).map((c, i) => ({
          rank: i + 1, region: c.region, slug: c.slug, name: c.name, surname: c.surname, level: c.level, class: c.class, race: c.race,
          faction: c.faction, ruleset: c.ruleset, rulesetId: c.rulesetId, guildName: c.guildName, guildSlug: c.guildSlug, value: valueOf(c, metric)!, fetchedAt: c.fetchedAt,
        }));
    },
    async topPerClass(metric, region, rulesetId) {
      const classes = [...new Set([...characters.values()].map((c) => c.class))].sort();
      return (await Promise.all(classes.map((c) => this.boardFiltered(metric, region, rulesetId, c, null, 1)))).flat();
    },
    async rank(region, slug) {
      const me = characters.get(key(region, slug));
      if (!me) return [];
      return ARMORY_METRICS.map((m) => ARMORY_BOARDS[m].key).flatMap((metric) => {
        const list = ranked(metric, (c) => c.region === me.region && c.rulesetId === me.rulesetId);
        if (!list.includes(me)) return [];
        // As the SQL: one more than those strictly above, and the others on the same value.
        const mine = valueOf(me, metric);
        return [{ metric, rank: 1 + list.filter((c) => valueOf(c, metric)! > mine!).length, of: list.length, tied: list.filter((c) => c !== me && valueOf(c, metric) === mine).length }];
      });
    },
    async counts() {
      const out = new Map<string, ArmoryCount>();
      const cell = (region: string, rulesetId: number, ruleset: string) => {
        const k = `${region}/${rulesetId}`;
        let c = out.get(k);
        if (!c) out.set(k, (c = { region, rulesetId, ruleset, characters: 0, guilds: 0, newest: null }));
        return c;
      };
      const newer = (a: string | null, b: string) => (a === null || Date.parse(b) > Date.parse(a) ? b : a);
      for (const c of characters.values()) { const x = cell(c.region, c.rulesetId, c.ruleset); x.characters += 1; x.newest = newer(x.newest, c.fetchedAt); }
      for (const g of guilds.values()) if (g.name !== DISBANDED) { const x = cell(g.region, g.rulesetId, g.ruleset); x.guilds += 1; x.newest = newer(x.newest, g.fetchedAt); }
      return [...out.values()].sort((a, b) => a.region.localeCompare(b.region) || a.rulesetId - b.rulesetId);
    },
    async hide(region, slug) {
      hides.add(key(region, slug));
      characters.delete(key(region, slug));
      for (const [k, list] of members) if (k.startsWith(`${region}/`)) members.set(k, list.filter((m) => m.characterSlug !== slug));
      for (const [k, q] of queue) if (q.region === region && q.slug === slug && q.kind === "character") queue.delete(k);
    },
    async enqueue(region, kind, slug, source) {
      const qk = `${region}/${kind}/${slug}`;
      if (kind === "character" && hides.has(key(region, slug))) return false;
      // Fresh is checked_at, as the SQL has it: a 304 counts as a read.
      const stored = kind === "character" ? characters.get(key(region, slug)) : guilds.get(key(region, slug));
      if (stored && now().getTime() - Date.parse(stored.checkedAt) < ARMORY_RECHECK_DAYS * 86_400_000) return false;
      const queued = queue.get(qk);
      if (queued && (source !== "website" || queued.source === "website" || queued.source === "refresh")) return false;
      queue.set(qk, { region, kind, slug, source });
      return true;
    },
    async lookupRegions(slug) {
      if ((misses.get(slug) ?? 0) > now().getTime()) return [];
      return ["us", "eu"].filter((r) => !hides.has(key(r, slug)) && !characters.has(key(r, slug)));
    },
    async lookupMiss(slug) { misses.set(slug, now().getTime() + 6 * 3_600_000); },
    async storeLookup(region, row) {
      if (hides.has(key(region, row.slug))) return false;
      const at = now().toISOString();
      characters.set(key(region, row.slug), {
        region, slug: row.slug, characterId: row.character_id, name: row.name, surname: row.surname, level: row.level,
        rulesetId: row.ruleset_id, ruleset: row.ruleset, raceId: row.race_id, race: row.race, classId: row.class_id, class: row.class,
        faction: row.faction, gender: row.gender, guildSlug: row.guild_slug, guildName: row.guild_name, lastLogin: row.last_login,
        equippedItemLevel: row.equipped_item_level, averageItemLevel: row.average_item_level, itemLevel: row.item_level, gearScore: row.gear_score,
        honorableKills: row.honorable_kills, pvpRank: row.pvp_rank,
        equipment: row.equipment.map((e) => ({ slot: e.slot, itemId: e.item_id, name: e.name, level: e.level, quality: e.quality, inventoryType: e.inventory_type, ...(e.level_source === LEVEL_FROM_FILES ? { levelFromFiles: true as const } : {}), ...(e.tip ? { tip: e.tip } : {}) })),
        fetchedAt: at, checkedAt: at,
      });
      // armory_upsert_characters puts the character's guild in the crawler's queue; so does this.
      if (row.guild_slug && !guilds.has(key(region, row.guild_slug))) {
        const guildQueueKey = `${region}/guild/${row.guild_slug}`;
        if (!queue.has(guildQueueKey)) queue.set(guildQueueKey, { region, kind: "guild", slug: row.guild_slug, source: "character" });
      }
      return true;
    },
    async refresh(region, slug) {
      const stored = characters.get(key(region, slug));
      if (!stored || hides.has(key(region, slug))) return "unavailable";
      const qk = `${region}/character/${slug}`;
      const queued = queue.get(qk);
      if (queued) {
        if (queued.source !== "website" && queued.source !== "refresh") queued.source = "refresh";
        return "queued-already";
      }
      if (now().getTime() - Date.parse(stored.checkedAt) < 3_600_000) return "cooldown";
      queue.set(qk, { region, kind: "character", slug, source: "refresh" });
      return "queued";
    },
  };
}

/**
 * The store this deployment uses: Supabase when its variables are set, memory in development. In production without
 * them it is a store whose every call fails, so the pages say storage is out of reach; it never throws here.
 */
export function armoryStoreFrom(env: Record<string, string | undefined> = process.env, query?: Query): ArmoryStore {
  if (env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return createCloudArmoryStore(query);
  if (env.NODE_ENV === "production") return createUnavailableArmoryStore("Armory storage is not configured (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set)");
  return createMemoryArmoryStore();
}

/** How long a store with nothing behind it is kept before the next call builds one again. */
export const ARMORY_STORE_RETRY_MS = 60_000;

const held = globalThis as typeof globalThis & {
  __everlootArmory?: { store: ArmoryStore; retryAt: number | null };
  __everlootArmoryLogged?: boolean;
};

/**
 * One store per server process, so the development store keeps its rows between requests. Never throws. When there is
 * no store to build (no Supabase variables in production, or a builder that throws), the pages get one whose calls
 * fail, the process logs it once, and the next call after a minute builds again. The log line names the cause, never
 * a value.
 */
export function armoryStore(build: () => ArmoryStore = armoryStoreFrom, now: () => number = Date.now): ArmoryStore {
  const have = held.__everlootArmory;
  if (have && (have.retryAt === null || now() < have.retryAt)) return have.store;
  let store: ArmoryStore;
  let problem: string | undefined;
  try {
    store = build();
    problem = unavailableReason.get(store);
  } catch (err) {
    problem = `the store could not be built (${err instanceof Error ? err.name : "unknown error"})`;
    store = createUnavailableArmoryStore("Armory storage is unavailable");
  }
  if (problem && !held.__everlootArmoryLogged) {
    held.__everlootArmoryLogged = true;
    console.error(`armory: storage unavailable: ${problem}. Armory pages show it as unreachable; trying again every ${ARMORY_STORE_RETRY_MS / 1000} s.`);
  }
  held.__everlootArmory = { store, retryAt: problem ? now() + ARMORY_STORE_RETRY_MS : null };
  return store;
}
