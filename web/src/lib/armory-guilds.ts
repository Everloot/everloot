import { ARMORY_RECHECK_DAYS, ARMORY_RULESETS, classTokenOfId, isArmoryRegion, SEARCH_RULE, validArmorySlug, type ArmoryRegion } from "./armory";
import { LEVEL_BANDS as CENSUS_LEVEL_BANDS } from "@kb/census";
import { armoryStore, type ArmoryGuildRow, type ArmoryGuildSort, type ArmoryMember } from "./armory-store";
import { guildProfileStore } from "./guild-profile-store";

/**
 * The guild directory on /guilds and the summary on an armory guild page, from Blizzard's API data.
 *
 * Blizzard's Developer API Terms allow no ad on a page that shows this data, so /guilds is on the ad-free list
 * (data/ad-free-paths.json) with the armory. The old address, /armory/guilds, redirects there. /guilds also keeps its
 * ladder and its search over members' uploads and the players table. The two lists are not merged row by row: uploads
 * name a guild by realm and name, the armory by region and slug, and nothing joins the two reliably yet, so one table
 * holding both would double a guild or fold two different guilds into one.
 *
 * The filters live in the address: `q`, `region`, `rules`, `sort` and `p`. The ruleset and the page are `rules` and
 * `p`, not `ruleset` and `page`, because the ladder on the same page already reads those two.
 */

export const GUILD_DIRECTORY_PATH = "/guilds";
export const GUILD_SUBMIT_PATH = "/armory/guilds/submit";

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

/** "Roleplay PvP" -> "roleplay-pvp": a ruleset as the address names it. */
export const rulesetSlug = (label: string) => label.toLowerCase().replace(/\s+/g, "-");

export interface GuildDirectoryQuery {
  /** The start of a guild name, already checked by the caller's search rule; null to list every guild. */
  prefix: string | null;
  region: ArmoryRegion | null;
  ruleset: number | null;
  sort: GuildSortSlug;
  page: number;
}

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The start of a guild name the directory searches for, under the rule of the armory's character search: 2 to 24
 * letters, matched from the start of the name. Null for no search; "invalid" for text the rule refuses.
 */
export function directoryPrefix(raw: string | undefined): string | null | "invalid" {
  const text = (raw ?? "").trim().slice(0, 24).normalize("NFC").toLowerCase();
  if (!text) return null;
  return SEARCH_RULE.test(text) ? text : "invalid";
}

/** The directory's filters from the address; anything it does not know is dropped, never an error. */
export function guildDirectoryQuery(search: Search): GuildDirectoryQuery {
  const prefix = directoryPrefix(one(search.q));
  const region = one(search.region)?.toLowerCase();
  const rules = one(search.rules)?.toLowerCase();
  const sort = one(search.sort)?.toLowerCase();
  const page = Number(one(search.p));
  return {
    prefix: prefix === "invalid" ? null : prefix,
    region: isArmoryRegion(region) ? region : null,
    ruleset: ARMORY_RULESETS.find((r) => rulesetSlug(r.label) === rules)?.id ?? null,
    sort: GUILD_SORTS.find((s) => s.slug === sort)?.slug ?? "members",
    page: Number.isInteger(page) && page > 1 && page <= 10_000 ? page : 1,
  };
}

/** The address of a directory view; defaults (every region and ruleset, members read, page 1) are left out. */
export function guildDirectoryHref(d: Partial<GuildDirectoryQuery>): string {
  const params = new URLSearchParams();
  if (d.prefix) params.set("q", d.prefix);
  if (d.region) params.set("region", d.region);
  const rules = ARMORY_RULESETS.find((r) => r.id === d.ruleset);
  if (rules) params.set("rules", rulesetSlug(rules.label));
  if (d.sort && d.sort !== "members") params.set("sort", d.sort);
  if (d.page && d.page > 1) params.set("p", String(d.page));
  const s = params.toString();
  return s ? `${GUILD_DIRECTORY_PATH}?${s}` : GUILD_DIRECTORY_PATH;
}

/** The old /armory/guilds names for the ruleset and the page. */
const MOVED_PARAMS: Record<string, string> = { ruleset: "rules", page: "p" };

/** The directory's address on /guilds for an old /armory/guilds one: every parameter carried over, two renamed. */
export function movedDirectoryHref(search: Search): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(MOVED_PARAMS[key] ?? key, v);
  }
  const s = params.toString();
  return s ? `${GUILD_DIRECTORY_PATH}?${s}` : GUILD_DIRECTORY_PATH;
}

/**
 * Whether a guild hide (/guilds/hide, keyed by realm and name as `guildHideKey` writes it) covers an armory guild. The
 * armory has no realm, so a hide on any realm whose name carries the region ("CAMWOW US1 Realm 4 PvP") hides the
 * guild of that name in that region. The SQL directory applies the same rule.
 */
export function armoryGuildHidden(hidden: ReadonlySet<string>, region: string, name: string): boolean {
  const guild = name.trim().toLowerCase().replace(/\s+/g, " ");
  const inRegion = new RegExp(`(^| )${region.toLowerCase()}[0-9]*( |$)`);
  for (const key of hidden) {
    const [realm, hiddenGuild] = key.split("\u0000");
    if (hiddenGuild === guild && realm !== undefined && inRegion.test(realm)) return true;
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
 * listed, as /guilds lists none). A row it covers is dropped here too, so the development store, which knows no
 * hides, follows the same rule as the SQL. With `scan`, a minimum the database cannot apply yet is applied here over
 * the top of the order (/guilds); without it the rows come as the database gives them (the /rankings board).
 */
export async function loadGuildDirectory(d: GuildDirectoryQuery, hidden: ReadonlySet<string> | null, minRead?: number, scan = false): Promise<GuildDirectory> {
  if (hidden === null) return { state: "unreachable" };
  const shown = (rows: ArmoryGuildRow[]) => rows.filter((r) => !isDisbandedGuild(r.name) && !armoryGuildHidden(hidden, r.region, r.name));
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
