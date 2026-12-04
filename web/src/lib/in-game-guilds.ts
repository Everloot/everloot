import { validGuildName } from "@everloot/protocol";
import type { GuildBoard } from "@kb/guild-board";
import { CENSUS_CLASSES, LEVEL_BANDS } from "@kb/census";
import { trackedDungeons } from "@kb/progression";
import { armoryOn, BLIZZARD_CREDIT } from "./armory";
import { armoryGuildHidden, isDisbandedGuild } from "./armory-guilds";
import { armoryStore, type ArmoryGuildRow } from "./armory-store";
import { linkRealmKey } from "./character-links";
import { armoryKeyOf } from "./guild-merge";
import { loadGuildData, loadRealmPage } from "./guilds";
import { checkRevision, type Memo, remembered } from "./in-game-guilds-memo";
import { guildHideKey, realmSlugOf } from "./player-store";

export const IN_GAME_GUILD_LIMIT = 200;
/**
 * The `expiresAt` the feed stamps, for Desktop 0.1.25 and older: their check refuses a stamp more than 35 minutes
 * ahead, so it stays at 30 minutes. Newer Desktop apps read `generatedAt` and write their own day-long stamp.
 */
export const IN_GAME_GUILD_TTL = 1800;
/** Armory guilds read per region and ruleset to find the directory's guilds in, 100 a call, and how long they are kept. */
export const ARMORY_SCAN_CALLS = 5;
const ARMORY_SCAN_BATCH = 100;
export const ARMORY_KEPT_MS = 5 * 60_000;
/** How long one realm's built directory is answered from this isolate: the window its `generatedAt` stands for. */
export const REALM_KEPT_MS = 60_000;
export { forgetInGameGuilds } from "./in-game-guilds-memo";
/** The label and credit every armory figure carries in the feed (docs/DATA_POLICY.md, Armory: API answers). */
export const ARMORY_LABEL = "From Blizzard's API";
const INSTANCE_LIMIT = 40;
const tracked = trackedDungeons();
const trackedById = new Map(tracked.map((dungeon) => [dungeon.id, dungeon]));

export interface InGameGuild {
  name: string;
  faction: "alliance" | "horde" | null;
  membersPublished: number | null;
  membersSeen: number | null;
  gear: { average: number; measured: number; roster: number; source: "officer" } | null;
  dungeons: { cleared: number; total: number; source: "kills" } | null;
  /** What the site's armory has read of the guild's characters from Blizzard; null when it has no such guild. */
  armory: {
    /** `readAt` is the newest read of the guild or any member counted; `rosterReadAt` the guild roster's own, or null. */
    read: number; level60: number; itemLevel: number | null; readAt: string; rosterReadAt: string | null; source: "armory";
    label: typeof ARMORY_LABEL; credit: typeof BLIZZARD_CREDIT;
  } | null;
  roster: { label: string; count: number }[];
  instances: { name: string; kind: "dungeon" | "raid"; killed: number; total: number }[];
}

export interface InGameGuildDirectory {
  asOf: string | null;
  /** When this answer was built, in Unix seconds; a kept answer keeps the stamp of its build. */
  generatedAt: number;
  capped: boolean;
  guilds: InGameGuild[];
}

function rosterBreakdown(board: GuildBoard | undefined): InGameGuild["roster"] {
  if (!board) return [];
  const classes = CENSUS_CLASSES.map(({ token, name: label }) => ({
    label, count: board.roster.filter((member) => member.className.toUpperCase() === token).length,
  })).filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const levels = [...LEVEL_BANDS].reverse().flatMap(({ min, max, label }) => {
    const count = board.roster.filter((member) => member.level >= min && member.level <= max).length;
    return count > 0 ? [{ label: min === max ? `Level ${max}` : `Levels ${label}`, count }] : [];
  });
  return [...classes, ...levels];
}

type ArmoryFigures = NonNullable<InGameGuild["armory"]>;
const armoryKept = new Map<string, Memo<Map<string, ArmoryGuildRow>>>();
const realmsKept = new Map<string, Memo<InGameGuildDirectory | null>>();

/**
 * The armory guilds of one region and ruleset by slug, most members read first, at most ARMORY_SCAN_CALLS pages,
 * kept for five minutes in this isolate and read once for any number of requests that arrive while it is read. A
 * guild past that depth gets no armory figures. Never a throw: an unreachable armory gives an empty map, which is not
 * kept.
 */
async function armoryGuilds(region: string, rulesetId: number | null): Promise<Map<string, ArmoryGuildRow>> {
  return remembered(armoryKept, `${region}:${rulesetId ?? "*"}`, async () => {
    const bySlug = new Map<string, ArmoryGuildRow>();
    try {
      const store = armoryStore();
      for (let call = 0; call < ARMORY_SCAN_CALLS; call++) {
        const page = await store.guildDirectory({ prefix: null, region, rulesetId, sort: "members", limit: ARMORY_SCAN_BATCH, offset: call * ARMORY_SCAN_BATCH });
        if (!page) return { value: bySlug, keepMs: 0 };
        for (const row of page.rows) if (!bySlug.has(row.slug)) bySlug.set(row.slug, row);
        if (page.rows.length < ARMORY_SCAN_BATCH || (call + 1) * ARMORY_SCAN_BATCH >= page.total) break;
      }
    } catch { return { value: new Map(), keepMs: 0 }; }
    return { value: bySlug, keepMs: ARMORY_KEPT_MS };
  });
}

/** The armory figures for one addon guild by guild-merge.ts's match rule, with hidden and disbanded guilds left out. */
function armoryRow(realm: string, guildName: string, bySlug: Map<string, ArmoryGuildRow>, hidden: ReadonlySet<string>): ArmoryGuildRow | null {
  const key = armoryKeyOf(realm, guildName);
  const row = key && bySlug.get(key.slug);
  if (!key || !row || row.membersRead === 0 || isDisbandedGuild(row.name) || armoryGuildHidden(hidden, row.region, row.name)) return null;
  return row;
}

function armoryFigures(row: ArmoryGuildRow | null, rosterReads: Map<string, string> | null): ArmoryFigures | null {
  if (!row) return null;
  const roster = rosterReads?.get(row.slug);
  return { read: row.membersRead, level60: row.level60, itemLevel: row.averageItemLevel, readAt: row.fetchedAt.slice(0, 10),
    rosterReadAt: roster ? roster.slice(0, 10) : null, source: "armory", label: ARMORY_LABEL, credit: BLIZZARD_CREDIT };
}

/** The roster read dates of the matched guilds, one call; null when unknown (not applied yet, or out of reach). */
async function rosterReadsOf(region: string, rows: (ArmoryGuildRow | null)[]): Promise<Map<string, string> | null> {
  const slugs = [...new Set(rows.flatMap((row) => (row ? [row.slug] : [])))];
  if (!slugs.length) return null;
  try { return await armoryStore().guildRosterReads(region, slugs); } catch { return null; }
}

/**
 * Only aggregates that the existing exact-realm guild pages are allowed to publish. One realm's answer is built once
 * per REALM_KEPT_MS in this isolate, and requests that arrive while it is built wait on that build. An unreachable
 * store (null) is not kept. Both kept reads are dropped first when a guild or Armory hide anywhere moved the shared
 * revision (checkRevision), so another isolate's hide is out of this one's answer within REVISION_KEPT_MS.
 */
export async function loadInGameGuilds(realm: string): Promise<InGameGuildDirectory | null> {
  await checkRevision();
  return remembered(realmsKept, linkRealmKey(realm), async () => {
    const built = await buildInGameGuilds(realm);
    return { value: built, keepMs: built ? REALM_KEPT_MS : 0 };
  });
}

async function buildInGameGuilds(realm: string): Promise<InGameGuildDirectory | null> {
  const generatedAt = Math.floor(Date.now() / 1000);
  const data = await loadGuildData();
  if (data.unreachable) return null;
  const page = await loadRealmPage(realmSlugOf(realm), data);
  if (page === "unreachable") return null;
  if (!page) return { asOf: data.dataAsOf, generatedAt, capped: false, guilds: [] };

  const realmKey = linkRealmKey(realm);
  const summaries = page.guilds.filter((guild) => linkRealmKey(guild.realm) === realmKey &&
    validGuildName(guild.guildName) && !data.hidden.has(guildHideKey(guild.realm, guild.guildName)));
  const keys = new Set(summaries.slice(0, IN_GAME_GUILD_LIMIT).map((guild) => guild.key));
  const realmArmory = armoryOn() ? armoryKeyOf(realm, "Guild") : null;
  const armory = realmArmory ? await armoryGuilds(realmArmory.region, realmArmory.rulesetId) : new Map<string, ArmoryGuildRow>();
  const instanceTypes = new Map(data.instances.map((instance) => [instance.instanceMapId, instance.instanceType]));
  const progress = new Map<string, typeof data.progress>();
  for (const row of data.progress) {
    if (!keys.has(row.key)) continue;
    const rows = progress.get(row.key);
    if (rows) rows.push(row);
    else progress.set(row.key, [row]);
  }

  const shown = summaries.slice(0, IN_GAME_GUILD_LIMIT);
  const matched = shown.map((guild) => armoryRow(guild.realm, guild.guildName, armory, data.hidden));
  const rosterReads = realmArmory ? await rosterReadsOf(realmArmory.region, matched) : null;
  const guilds = shown.map((guild, index): InGameGuild => {
    const board = data.namesWithheld ? undefined : data.boards.get(guild.key);
    const sample = board?.gearCoverage;
    const rows = progress.get(guild.key) ?? [];
    const byMap = new Map(rows.map((row) => [row.instanceMapId, new Set(row.list.filter((boss) => boss.killed).map((boss) => boss.encounterId))]));
    let cleared = 0;
    let hasDungeonHistory = false;
    for (const dungeon of tracked) {
      const kills = byMap.get(dungeon.id);
      if (!kills) continue;
      if (dungeon.bosses.some(({ id }) => kills.has(id))) hasDungeonHistory = true;
      if (dungeon.bosses.every(({ id }) => kills.has(id))) cleared++;
    }
    const instances = rows.flatMap<InGameGuild["instances"][number]>((row) => {
      const checklist = trackedById.get(row.instanceMapId);
      if (checklist) {
        const killed = checklist.bosses.filter(({ id }) => byMap.get(checklist.id)?.has(id)).length;
        return killed > 0 ? [{ name: checklist.name, kind: "dungeon", killed, total: checklist.bosses.length }] : [];
      }
      return instanceTypes.get(row.instanceMapId) === "raid" && row.killed > 0 && row.killed <= row.bosses
        ? [{ name: row.instanceName, kind: "raid", killed: row.killed, total: row.bosses }] : [];
    }).slice(0, INSTANCE_LIMIT);
    return {
      name: guild.guildName, faction: guild.faction,
      membersPublished: guild.membersPublished, membersSeen: guild.membersSeen,
      gear: board?.averageItemLevel != null && sample && sample.measured > 0
        ? { average: board.averageItemLevel, measured: sample.measured, roster: sample.roster, source: "officer" } : null,
      dungeons: hasDungeonHistory ? { cleared, total: tracked.length, source: "kills" } : null,
      armory: armoryFigures(matched[index] ?? null, rosterReads),
      roster: rosterBreakdown(board), instances,
    };
  });
  return { asOf: data.dataAsOf, generatedAt, capped: page.capped || summaries.length > IN_GAME_GUILD_LIMIT, guilds };
}
