import { guildProgression, guildProgressionScore } from "@kb/guild-progression";
import { unstable_cache } from "next/cache";
import { characterProgression, dungeonProgress, progressionCatalogue, rosterProgression } from "@kb/progression";
import { armoryOn, isArmoryRegion, validArmorySlug } from "./armory";
import type { ArmoryMember } from "./armory-store";
import { armoryGuildHidden } from "./armory-guilds";
import { playerStore } from "./player-store";
import { progressionByLink, progressionStore, type PublicHistory } from "./progression-store";
import { bossKillSyncOn, instanceClearsOn } from "./boss-kill-sync";
import { dungeonsAndRaids, instanceClears } from "./dungeon-clears";
import { instanceHref, instanceRows, loadInstanceFactsStoredFirst } from "./instances";
import type { InstanceFacts } from "@kb/instances";

/** The instance facts from their small stored file (instance-facts-store.ts); without it, from the whole aggregate set. */
async function instanceFacts(): Promise<InstanceFacts | null> {
  return (await loadInstanceFactsStoredFirst())?.instances ?? null;
}

async function catalogueData() {
  const available = await instanceFacts();
  const catalogue = progressionCatalogue(available);
  const pages = instanceRows(available ? { instances: available } : {});
  const links = Object.fromEntries([...pages].map(([id, r]) => [id, instanceHref(id, r.name)]));
  return { catalogue, links };
}

export type ProgressionMember = ArmoryMember & { region: string };
const key = (r: { region: string; slug: string }) => `${r.region}/${r.slug}`;

/**
 * Public linked histories only. The RPC checks suppression and hides; no viewer identity is read. Null when storage did
 * not answer or its answer could not be read: unlike a character missing from the map, that says nothing about anyone.
 */
async function readHistories(characters: readonly { region: string; slug: string }[]) {
  const unique = [...new Map(characters.filter((c) => isArmoryRegion(c.region) && validArmorySlug(c.slug)).map((c) => [key(c), c])).values()]
    .sort((a, b) => key(a).localeCompare(key(b)));
  const rows: PublicHistory[] = [];
  try {
    // Bound each request, including exceptionally large armory rosters.
    for (let i = 0; i < unique.length; i += 1000) rows.push(...await progressionStore().characters(unique.slice(i, i + 1000)));
  } catch { return null; }
  return new Map(rows.map((r) => [key(r), r.kills]));
}

const histories = async (characters: Parameters<typeof readHistories>[0]) => await readHistories(characters) ?? new Map<string, PublicHistory["kills"]>();

export async function loadCharacterProgression(region: string, slug: string) {
  const [{ catalogue, links }, kills] = await Promise.all([catalogueData(), readHistories([{ region, slug }])]);
  const history = kills?.get(`${region}/${slug}`) ?? null;
  const instances = characterProgression(catalogue, history);
  const dungeons = dungeonsAndRaids(instances, history, links);
  return { instances, links, summary: dungeonProgress(history), dungeons: kills ? dungeons : { ...dungeons, unavailable: true as const } };
}

/** Public clears of one instance: null while the switch is off or for an instance with no boss to clear, and `unreachable` when storage does not answer. */
export async function readInstanceClears(mapId: number) {
  if (!armoryOn() || !instanceClearsOn() || instanceClears(mapId, []) === null) return null;
  try { return instanceClears(mapId, await progressionStore().instance(mapId)); } catch { return "unreachable" as const; }
}

/** The same clears for a caller that treats a failed read as none: null then too. */
export async function loadInstanceClears(mapId: number) {
  const read = await readInstanceClears(mapId);
  return read === "unreachable" ? null : read;
}

export async function loadLinkedDungeonProgress(ruleset: string, realm: string, name: string) {
  if (!armoryOn() || !bossKillSyncOn()) return null;
  const history = await progressionByLink({ ruleset, realm, name });
  return history ? { ...history, summary: dungeonProgress(history.kills) } : null;
}

async function rosterHistories(members: readonly ProgressionMember[]) {
  const unique = [...new Map(members.map((m) => [`${m.region}/${m.characterSlug}`, m])).values()];
  const kills = await histories(unique.map((m) => ({ region: m.region, slug: m.characterSlug })));
  return unique.map((member) => ({ member, kills: kills.get(`${member.region}/${member.characterSlug}`) ?? null }));
}

export async function loadRosterProgression(members: readonly ProgressionMember[]) {
  const [{ catalogue, links }, roster] = await Promise.all([catalogueData(), rosterHistories(members)]);
  return { instances: rosterProgression(catalogue, roster), links };
}

export async function loadGuildProgression(members: readonly ProgressionMember[]) {
  const [{ catalogue, links }, roster] = await Promise.all([catalogueData(), rosterHistories(members)]);
  const eligible = new Set(catalogue.filter((row) => row.typeKnown && !row.unconfirmed && row.availability === "open" && row.group !== "World bosses")
    .flatMap((row) => row.bosses.map((boss) => `${row.id}/${boss.id}`)));
  const memberKills = new Map(roster.map(({ member, kills }) => [member.characterSlug, new Set((kills ?? [])
    .map((kill) => `${kill.instanceMapId}/${kill.encounterId}`).filter((kill) => eligible.has(kill))).size]));
  return { instances: guildProgression(catalogue, roster), score: guildProgressionScore(catalogue, roster), links, memberKills };
}

export interface GuildProgressionRank { region: string; slug: string; name: string; score: number }

async function buildRanking(region: string | null, revision?: string | null): Promise<GuildProgressionRank[]> {
  const [{ catalogue }, rows] = await Promise.all([catalogueData(), progressionStore().region(region, revision)]);
  const guilds = new Map<string, { region: string; slug: string; name: string; members: Map<string, PublicHistory> }>();
  for (const r of rows) {
    const id = `${r.region}/${r.guild_slug}`;
    let guild = guilds.get(id);
    if (!guild) guilds.set(id, guild = { region: r.region, slug: r.guild_slug, name: r.guild_name, members: new Map() });
    guild.members.set(r.slug, r);
  }
  return [...guilds.values()].map((g) => ({ region: g.region, slug: g.slug, name: g.name,
    score: guildProgressionScore(catalogue, [...g.members.values()]) }))
    .filter((g) => g.score > 0)
    .sort((a, b) => b.score - a.score || a.region.localeCompare(b.region) || a.slug.localeCompare(b.slug)).slice(0, 100);
}

/** Cache the bounded board too, so ordinary requests do not regroup the regional histories. The revision is part of its key. */
const cachedRanking = unstable_cache((region: string | null, ...revision: string[]) => buildRanking(region, revision[0]),
  ["public-guild-progression-ranking"], { revalidate: 300, tags: ["players", "guilds"] });

/**
 * The public guild progression board. Guild hides (/guilds/hide) apply to each guild's one identity on every read,
 * outside the five-minute cache, so a hide takes effect at once; without a readable hide list no guild is listed.
 */
export async function loadGuildProgressionRanking(region: string | null): Promise<GuildProgressionRank[]> {
  return await readGuildProgressionRanking(region) ?? [];
}

/**
 * The same board, null when it could not be read. `revision` is the site's hide counter, read before this call: the
 * kept lists carry it in their keys, and a null one (the counter could not be read) skips them.
 */
export async function readGuildProgressionRanking(region: string | null, revision?: string | null): Promise<GuildProgressionRank[] | null> {
  if (region !== null && !isArmoryRegion(region)) return [];
  try {
    const ranking = revision === null ? buildRanking(region, null) : cachedRanking(region, ...(revision === undefined ? [] : [revision]));
    const [ranked, hidden] = await Promise.all([ranking, playerStore().hiddenGuilds()]);
    return ranked.filter((g) => !armoryGuildHidden(hidden, g.region, g.name, g.slug));
  } catch { return null; }
}
