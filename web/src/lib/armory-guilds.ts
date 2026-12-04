import { ARMORY_RECHECK_DAYS, ARMORY_RULESETS, classTokenOfId, validArmorySlug, type ArmoryRegion } from "./armory";
import { LEVEL_BANDS as CENSUS_LEVEL_BANDS } from "@kb/census";
import { armoryStore, type ArmoryGuildRow, type ArmoryGuildSort, type ArmoryMember } from "./armory-store";
import { guildProfileStore } from "./guild-profile-store";
import { realmInfo } from "./realms";

/**
 * The armory guild directory read (the Gear board on /rankings) and the summary on an armory guild page, from
 * Blizzard's API data.
 *
 * Blizzard's Developer API Terms allow no ad on a page that shows this data, so /rankings and the armory are on the
 * ad-free list (data/ad-free-paths.json).
 *
 * One identity per guild (kb/src/guild-identity.ts, lib/guild-merge.ts): a guild is Blizzard's region + slug when the
 * armory has read it, and the addon's data, keyed by realm + name, joins it when the realm's region and ruleset and
 * the name's slug agree. A guild only the addon knows keeps its realm + name key and its own page until the armory
 * reads it. Known failure mode: a renamed guild. Blizzard's slug follows the new name and the addon's older rows keep
 * the old one, so the old name stays an addon-only guild until the addon reports the new name.
 */

/** The guilds' one home: the guilds section of /rankings, with the guild search. */
export const GUILD_HOME_PATH = "/rankings";
export const GUILD_HOME = `${GUILD_HOME_PATH}#guilds`;
export const GUILD_SUBMIT_PATH = "/armory/guilds/submit";

/**
 * The guild search's address: `guild` the name text as typed, `realm` a realm segment or slug, `page` past the first;
 * empty ones are left out.
 */
export function guildSearchHref(s: { guild?: string | null; realm?: string | null; page?: number | null } = {}): string {
  const params = new URLSearchParams();
  if (s.guild?.trim()) params.set("guild", s.guild.trim());
  if (s.realm?.trim()) params.set("realm", s.realm.trim());
  if (s.page && Number.isInteger(s.page) && s.page > 1) params.set("page", String(s.page));
  const q = params.toString();
  return `${GUILD_HOME_PATH}${q ? `?${q}` : ""}#guilds`;
}

/** The queue and Forever API identify a guild by region and slug, without a realm or ruleset. */
export function guildSlugOf(name: string): string | null {
  const slug = name.normalize("NFC").trim().toLowerCase().replace(/\s+/g, "-");
  return validArmorySlug(slug) ? slug : null;
}

export const guildReadDue = (checkedAt: string, now = Date.now()) =>
  now - Date.parse(checkedAt) >= ARMORY_RECHECK_DAYS * 86_400_000;

export const guildSubmitHref = (g: { region: string; name: string }) =>
  `${GUILD_SUBMIT_PATH}?${new URLSearchParams({ region: g.region, name: g.name })}`;

export const GUILD_DIRECTORY_PAGE = 50;

export const GUILD_SORTS = [
  { slug: "members", key: "members", label: "Members read" },
  { slug: "item-level", key: "item_level", label: "Average item level" },
  { slug: "level-60", key: "level_60", label: "Level 60" },
] as const satisfies readonly { slug: string; key: ArmoryGuildSort; label: string }[];
export type GuildSortSlug = (typeof GUILD_SORTS)[number]["slug"];

export interface GuildDirectoryQuery {
  /** The start of a guild name, already checked by the caller's search rule; null to list every guild. */
  prefix: string | null;
  region: ArmoryRegion | null;
  ruleset: number | null;
  sort: GuildSortSlug;
  page: number;
}

/**
 * Whether a guild hide (/guilds/hide, keyed by realm and name as `guildHideKey` writes it) covers an armory guild. The
 * armory has no realm, so a hide on any realm in the guild's region (the "US1" word in the realm's name, as in
 * "CAMWOW US1 Realm 4 PvP", or the realm map's region) covers it. The hide applies to the guild's one identity
 * (kb/src/guild-identity.ts): a hidden name covers the armory guild of that name and the one of that slug, so hiding
 * the addon's "Ember Watch" hides Blizzard's "Ember-Watch" (slug ember-watch), and the reverse. The SQL directory
 * applies the name rule only; every page applies this one after it.
 */
export function armoryGuildHidden(hidden: ReadonlySet<string>, region: string, name: string, slug: string | null = guildSlugOf(name)): boolean {
  const guild = name.trim().toLowerCase().replace(/\s+/g, " ");
  const inRegion = new RegExp(`(^| )${region.toLowerCase()}[0-9]*( |$)`);
  for (const key of hidden) {
    const [realm, hiddenGuild] = key.split("\u0000");
    if (realm === undefined || hiddenGuild === undefined) continue;
    if (hiddenGuild !== guild && (slug === null || guildSlugOf(hiddenGuild) !== slug)) continue;
    if (inRegion.test(realm) || realmInfo(realm)?.region === region) return true;
  }
  return false;
}

/**
 * Blizzard answers a disbanded guild with a record named "DELETED", which the crawler stores as it comes. Such a row is
 * left out of the directory and of every guild count, as 20261118120000_armory_disbanded_guilds.sql does in SQL.
 */
export const DISBANDED_GUILD_NAME = "DELETED";
export const isDisbandedGuild = (name: string) => name === DISBANDED_GUILD_NAME;

/** Rows read per call while this page applies the minimum itself (the RPC's own cap), and how many calls at most. */
export const MIN_READ_SCAN_BATCH = 100;
export const MIN_READ_SCAN_CALLS = 5;

export type GuildDirectory =
  /**
   * `minRead`: the minimum of members read the database applied, when one was asked for and it could. `scanned`: the
   * database could not, so this page applied it over the first `rows` guilds of the order; `complete` when that reached
   * the end of the list, so `total` counts every guild that qualifies, not only those found in the rows read.
   */
  | { state: "ready"; rows: ArmoryGuildRow[]; total: number; minRead?: number; scanned?: { rows: number; complete: boolean } }
  /** The migration is not applied: the guilds whose name starts with the search, without counts. */
  | { state: "not-ready"; rows: ArmoryGuildRow[] }
  | { state: "unreachable" };

/**
 * One page of the directory. `hidden` is the guild hide list (null when it could not be read: then no guild is
 * listed). A row it covers is dropped here too, so the development store, which knows no
 * hides, follows the same rule as the SQL. With `scan`, a minimum the database cannot apply yet is applied here over
 * the top of the order; without it the rows come as the database gives them (the /rankings board).
 */
export async function loadGuildDirectory(d: GuildDirectoryQuery, hidden: ReadonlySet<string> | null, minRead?: number, scan = false): Promise<GuildDirectory> {
  if (hidden === null) return { state: "unreachable" };
  const shown = (rows: ArmoryGuildRow[]) => rows.filter((r) => !isDisbandedGuild(r.name) && !armoryGuildHidden(hidden, r.region, r.name, r.slug));
  const store = armoryStore();
  try {
    const sort = GUILD_SORTS.find((s) => s.slug === d.sort)!.key;
    const filter = { prefix: d.prefix, region: d.region, rulesetId: d.ruleset, sort };
    const offset = (d.page - 1) * GUILD_DIRECTORY_PAGE;
    const page = await store.guildDirectory({ ...filter, limit: GUILD_DIRECTORY_PAGE, offset, ...(minRead === undefined ? {} : { minRead }) });
    if (page) {
      let rows = shown(page.rows);
      let total = page.total;
      let extra: { minRead?: number; scanned?: { rows: number; complete: boolean } } = page.minRead === undefined ? {} : { minRead: page.minRead };
      if (scan && minRead !== undefined && page.minRead === undefined) {
        // The database cannot apply the minimum yet: read the order from the top in batches and keep the guilds that
        // qualify, until this page and one guild past it are found or the list ends. The first batch is read alone
        // (often enough); when it is not, the batches its total says exist are asked for together, so at most two
        // round trips, not five in a row, and no read past the end of the list. They are still taken in order.
        const ask = (call: number) => store.guildDirectory({ ...filter, limit: MIN_READ_SCAN_BATCH, offset: call * MIN_READ_SCAN_BATCH });
        const batches: ReturnType<typeof ask>[] = [ask(0)];
        const kept: ArmoryGuildRow[] = [];
        let read = 0;
        let complete = false;
        let firstTotal = 0;
        for (let call = 0; call < MIN_READ_SCAN_CALLS && kept.length <= offset + GUILD_DIRECTORY_PAGE; call++) {
          if (call === 1) {
            const calls = Math.min(MIN_READ_SCAN_CALLS, Math.ceil(firstTotal / MIN_READ_SCAN_BATCH));
            for (let more = 1; more < calls; more++) batches.push(ask(more));
            // A batch past where the loop stops is never awaited; its failure must not surface as an unhandled rejection.
            for (const b of batches) b.catch(() => {});
          }
          const batch = await batches[call];
          if (!batch) break;
          if (call === 0) firstTotal = batch.total;
          read += batch.rows.length;
          kept.push(...shown(batch.rows).filter((r) => r.membersRead >= minRead));
          if (batch.rows.length < MIN_READ_SCAN_BATCH || read >= batch.total) { complete = true; break; }
        }
        rows = kept.slice(offset, offset + GUILD_DIRECTORY_PAGE);
        total = kept.length;
        extra = { scanned: { rows: read, complete } };
      }
      // A profile migration still awaiting application must not take the directory down.
      try {
        const recruiting = await guildProfileStore().recruiting(rows);
        return { state: "ready", rows: rows.map((r) => ({ ...r, recruiting: recruiting.has(`${r.region}/${r.slug}`) })), total, ...extra };
      } catch { return { state: "ready", rows, total, ...extra }; }
    }
    if (!d.prefix) return { state: "not-ready", rows: [] };
    // Before the migration: the name search the armory already has, filtered here, with no counts to sort by.
    const hits = await store.searchGuilds(d.prefix, GUILD_DIRECTORY_PAGE);
    const rows = hits
      .filter((h) => (d.region === null || h.region === d.region) && (d.ruleset === null || ARMORY_RULESETS.find((r) => r.id === d.ruleset)?.label === h.ruleset))
      .map((h): ArmoryGuildRow => ({
        region: h.region, slug: h.slug, name: h.name, faction: h.faction, ruleset: h.ruleset,
        rulesetId: ARMORY_RULESETS.find((r) => r.label === h.ruleset)?.id ?? 0, memberCount: h.memberCount,
        membersRead: 0, averageItemLevel: null, level60: 0, fetchedAt: "",
      }));
    return { state: "not-ready", rows: shown(rows) };
  } catch {
    return { state: "unreachable" };
  }
}

/** Level bands on a guild page, highest first. */
export const LEVEL_BANDS = [...CENSUS_LEVEL_BANDS].reverse();

export interface RosterSummary {
  /** Class token ("MAGE") and count, most first; members whose class Blizzard did not give are left out. */
  classes: { token: string; count: number }[];
  levels: { label: string; count: number }[];
  /** Members whose level the roster does not give. */
  levelUnknown: number;
  /** The average over members whose character has been read; null when none has. */
  averageItemLevel: number | null;
  itemLevelsRead: number;
  itemLevels: { label: string; count: number }[];
}

/** The class mix, level spread and average item level of the roster as shown (hidden members are already out). */
export function rosterSummary(members: readonly ArmoryMember[]): RosterSummary {
  const classes = new Map<string, number>();
  for (const m of members) {
    const token = classTokenOfId(m.classId);
    if (token) classes.set(token, (classes.get(token) ?? 0) + 1);
  }
  const levels = LEVEL_BANDS.map((b) => ({ label: b.label, count: members.filter((m) => m.level !== null && m.level >= b.min && m.level <= b.max).length }));
  const read = members.map((m) => m.itemLevel).filter((v): v is number => v !== null);
  const itemBands = new Map<number, number>();
  for (const value of read) {
    const band = Math.floor(value / 10) * 10;
    itemBands.set(band, (itemBands.get(band) ?? 0) + 1);
  }
  return {
    classes: [...classes].map(([token, count]) => ({ token, count })).sort((a, b) => b.count - a.count || a.token.localeCompare(b.token)),
    levels,
    levelUnknown: members.filter((m) => m.level === null || m.level < 1 || m.level > 60).length,
    averageItemLevel: read.length ? Math.round((read.reduce((a, b) => a + b, 0) / read.length) * 10) / 10 : null,
    itemLevelsRead: read.length,
    itemLevels: [...itemBands].sort(([a], [b]) => a - b).map(([band, count]) => ({ label: `${band}–${band + 9}`, count })),
  };
}
