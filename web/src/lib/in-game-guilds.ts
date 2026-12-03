import { validGuildName } from "@everloot/protocol";
import type { GuildBoard } from "@kb/guild-board";
import { CENSUS_CLASSES, LEVEL_BANDS } from "@kb/census";
import { trackedDungeons } from "@kb/progression";
import { linkRealmKey } from "./character-links";
import { loadGuildData, loadRealmPage } from "./guilds";
import { guildHideKey, realmSlugOf } from "./player-store";

export const IN_GAME_GUILD_LIMIT = 200;
export const IN_GAME_GUILD_TTL = 1800;
const INSTANCE_LIMIT = 40;
const tracked = trackedDungeons();
const trackedById = new Map(tracked.map((dungeon) => [dungeon.id, dungeon]));

export interface InGameGuild {
  name: string;
  faction: "alliance" | "horde" | null;
  membersPublished: number | null;
  membersSeen: number | null;
  gear: { average: number; measured: number; roster: number } | null;
  dungeons: { cleared: number; total: number } | null;
  roster: { label: string; count: number }[];
  instances: { name: string; kind: "dungeon" | "raid"; killed: number; total: number }[];
}

export interface InGameGuildDirectory {
  asOf: string | null;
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

/** Only aggregates that the existing exact-realm guild pages are allowed to publish. */
export async function loadInGameGuilds(realm: string): Promise<InGameGuildDirectory | null> {
  const data = await loadGuildData();
  if (data.unreachable) return null;
  const page = await loadRealmPage(realmSlugOf(realm), data);
  if (page === "unreachable") return null;
  if (!page) return { asOf: data.dataAsOf, capped: false, guilds: [] };

  const realmKey = linkRealmKey(realm);
  const summaries = page.guilds.filter((guild) => linkRealmKey(guild.realm) === realmKey &&
    validGuildName(guild.guildName) && !data.hidden.has(guildHideKey(guild.realm, guild.guildName)));
  const keys = new Set(summaries.slice(0, IN_GAME_GUILD_LIMIT).map((guild) => guild.key));
  const instanceTypes = new Map(data.instances.map((instance) => [instance.instanceMapId, instance.instanceType]));
  const progress = new Map<string, typeof data.progress>();
  for (const row of data.progress) {
    if (!keys.has(row.key)) continue;
    const rows = progress.get(row.key);
    if (rows) rows.push(row);
    else progress.set(row.key, [row]);
  }

  const guilds = summaries.slice(0, IN_GAME_GUILD_LIMIT).map((guild): InGameGuild => {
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
        ? { average: board.averageItemLevel, measured: sample.measured, roster: sample.roster } : null,
      dungeons: hasDungeonHistory ? { cleared, total: tracked.length } : null,
      roster: rosterBreakdown(board), instances,
    };
  });
  return { asOf: data.dataAsOf, capped: page.capped || summaries.length > IN_GAME_GUILD_LIMIT, guilds };
}
