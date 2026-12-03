/**
 * Dungeons and raids from what players' clients saw: the entrance a player zoned in from (`instance_entrance`, the
 * last position outside) and the boss encounters that ended inside (`encounter`). Each fact is public under the
 * 3-install rule of world-pages.ts. An entrance is placed on an outdoor map when 3 installs zoned in from it there,
 * at the median of their positions, as an NPC pin is. An encounter is listed for an instance when 3 installs
 * report it there; its name, and each boss id, need 3 installs agreeing too. Names come in the client's language,
 * so a name is shown only when they agree. Instance ids are the game's map ids, the ids the game files' entrances
 * carry (`WorldMapData.entrances[].mapId`). Each agreed fact carries when it was last seen: the latest `capturedAt` among
 * its rows, leaving out any time after `asOf`, so one install with a clock set ahead cannot move it. An entrance or a
 * boss under a recheck scope that was agreed before the scope's date counts only the rows captured after it.
 */
import { INSTANCE_TYPES } from "@everloot/protocol";
import type { RecheckScope } from "./coverage.js";
import { recheckRows } from "./fact-states.js";
import { busiestMap, scopeSince } from "./recheck-scopes.js";
import type { LootTables } from "./loot-tables.js";
import { agreedLabelsById, agreedNpcsOf, WORLD_AGREEMENT, type AgreedNpc, type WorldFacts } from "./world-pages.js";

export type InstanceType = (typeof INSTANCE_TYPES)[number];

export interface InstanceEntranceRow {
  installId: string; instanceMapId: number; name: string; instanceType: InstanceType; mapId: number; x: number; y: number;
  /** When the client recorded it; absent on rows that carry none. */
  capturedAt?: string;
  /** The difficulty id `GetInstanceInfo` reports, when the source recorded it. */
  difficulty?: number;
}
export interface EncounterRow {
  installId: string; encounterId: number; name: string; instanceMapId: number; success: boolean; npcIds: number[];
  capturedAt?: string;
  difficulty?: number;
}
export interface InstanceFacts { entrances: InstanceEntranceRow[]; encounters: EncounterRow[] }

/** One instance's agreed entrance on one outdoor map. */
export interface ConfirmedEntrance {
  instanceMapId: number;
  /** The instance's name 3 installs agree on, or null. */
  name: string | null;
  /** Dungeon or raid, when 3 installs agree. */
  instanceType: InstanceType | null;
  mapId: number;
  x: number;
  y: number;
  reporters: number;
  /** The latest time an install zoned in from here, as ISO; null when no row carries a time. */
  lastSeen: string | null;
}

/** A boss encounter 3 installs report in one instance. */
export interface InstanceBoss {
  encounterId: number;
  name: string | null;
  /** Kills reported, every install's together; wipes are not kills. */
  kills: number;
  /** Boss creature ids 3 installs agree the encounter lists, or the one `tieBossesByName` matched by name. */
  npcIds: number[];
  /** "name" when `tieBossesByName` tied the creature by its agreed name; absent when the encounter rows list it. */
  tiedBy?: "name";
  /** Set when some install's rows list a creature for the encounter but none has 3 installs yet; no name tie then. */
  npcIdsPending?: true;
  reporters: number;
  /** The latest time an install reported the encounter, a kill or a wipe, as ISO; null when no row carries a time. */
  lastSeen: string | null;
}

const valid = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const at = (r: { capturedAt?: string }) => (r.capturedAt ? { capturedAt: r.capturedAt } : {});

/** The latest of the rows' times that is not after `asOf`, as ISO, or null. */
export function latest(rows: readonly { capturedAt?: string }[], asOf: Date): string | null {
  let best = -Infinity;
  for (const r of rows) {
    const t = r.capturedAt === undefined ? NaN : Date.parse(r.capturedAt);
    if (Number.isFinite(t) && t <= asOf.getTime() && t > best) best = t;
  }
  return Number.isFinite(best) ? new Date(best).toISOString() : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.round(value * 10) / 10;
}

/** The time and difficulty a row carries, each kept only when it is well formed. */
function extras(r: Record<string, unknown>): { capturedAt?: string; difficulty?: number } {
  return {
    ...(typeof r.capturedAt === "string" && Number.isFinite(Date.parse(r.capturedAt)) ? { capturedAt: r.capturedAt } : {}),
    ...(typeof r.difficulty === "number" && Number.isInteger(r.difficulty) && r.difficulty >= 0 ? { difficulty: r.difficulty } : {}),
  };
}

export function instanceFactsFromRecords(records: unknown[]): InstanceFacts {
  const facts: InstanceFacts = { entrances: [], encounters: [] };
  for (const raw of records) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.installId !== "string" || !r.installId.trim()) continue;
    if (r.kind === "instance_entrance" && valid(r.instanceMapId) && typeof r.name === "string" && INSTANCE_TYPES.includes(r.instanceType as InstanceType)
      && typeof r.mapId === "number" && Number.isInteger(r.mapId) && r.mapId >= 0 && typeof r.x === "number" && typeof r.y === "number"
      && r.x >= 0 && r.x <= 100 && r.y >= 0 && r.y <= 100) {
      facts.entrances.push({ installId: r.installId.trim(), instanceMapId: r.instanceMapId, name: r.name, instanceType: r.instanceType as InstanceType, mapId: r.mapId, x: r.x, y: r.y, ...extras(r) });
    }
    if (r.kind === "encounter" && valid(r.encounterId) && typeof r.name === "string" && valid(r.instanceMapId) && typeof r.success === "boolean") {
      const npcIds = Array.isArray(r.npcIds) ? [...new Set(r.npcIds.filter(valid))] : [];
      facts.encounters.push({ installId: r.installId.trim(), encounterId: r.encounterId, name: r.name, instanceMapId: r.instanceMapId, success: r.success, npcIds, ...extras(r) });
    }
  }
  return facts;
}

/** The outdoor map most installs zoned in from, per instance: where the score counts its entrance and its bosses. */
export function entranceZones(rows: readonly InstanceEntranceRow[]): Map<number, number | null> {
  const maps = new Map<number, Map<number, Set<string>>>();
  for (const r of rows) {
    const byMap = maps.get(r.instanceMapId) ?? new Map<number, Set<string>>();
    byMap.set(r.mapId, (byMap.get(r.mapId) ?? new Set<string>()).add(r.installId));
    maps.set(r.instanceMapId, byMap);
  }
  return new Map([...maps].map(([id, byMap]) => [id, busiestMap(byMap)]));
}

/**
 * Every instance's agreed entrances, one per instance and outdoor map, by instance id then map id. `recheck`: the
 * scopes in `kb/curated/recheck.json`.
 */
export function confirmedEntrances(rows: readonly InstanceEntranceRow[], asOf: Date = new Date(), recheck: readonly RecheckScope[] = []): ConfirmedEntrance[] {
  const zones = recheck.length ? entranceZones(rows) : new Map<number, number | null>();
  const since = (instanceMapId: number, zone: number | null) => (recheck.length ? scopeSince(recheck, { types: ["entrances"], zones: [zone], ids: [instanceMapId] }) : null);
  const sinceOf = (instanceMapId: number) => since(instanceMapId, zones.get(instanceMapId) ?? null);
  const names = agreedLabelsById(rows.map((r) => ({ id: r.instanceMapId, installId: r.installId, label: r.name, ...at(r) })), sinceOf);
  const types = agreedLabelsById(rows.map((r) => ({ id: r.instanceMapId, installId: r.installId, label: r.instanceType, ...at(r) })), sinceOf);
  // A place 3 installs zoned in from before its scope's date counts only the rows after it.
  const places = new Map<string, InstanceEntranceRow[]>();
  for (const r of rows) {
    const key = `${r.instanceMapId}|${r.mapId}`;
    const list = places.get(key);
    if (list) list.push(r); else places.set(key, [r]);
  }
  const counted = [...places.values()].flatMap((list) => recheckRows(list, since(list[0]!.instanceMapId, list[0]!.mapId)).rows);
  // One position per install and place: an install that zoned in many times counts once, at its median.
  const groups = new Map<string, Map<string, { x: number[]; y: number[] }>>();
  const byPlace = new Map<string, InstanceEntranceRow[]>();
  for (const r of counted) {
    const key = `${r.instanceMapId}|${r.mapId}`;
    const installs = groups.get(key) ?? new Map<string, { x: number[]; y: number[] }>();
    const at = installs.get(r.installId) ?? { x: [], y: [] };
    at.x.push(r.x); at.y.push(r.y);
    installs.set(r.installId, at);
    groups.set(key, installs);
    byPlace.set(key, [...(byPlace.get(key) ?? []), r]);
  }
  const out: ConfirmedEntrance[] = [];
  for (const [key, installs] of groups) {
    if (installs.size < WORLD_AGREEMENT) continue;
    const [instanceMapId, mapId] = key.split("|").map(Number) as [number, number];
    const each = [...installs.values()];
    out.push({
      instanceMapId, name: names.get(instanceMapId) ?? null, instanceType: (types.get(instanceMapId) as InstanceType | undefined) ?? null, mapId,
      x: median(each.map((at) => median(at.x))), y: median(each.map((at) => median(at.y))), reporters: installs.size,
      lastSeen: latest(byPlace.get(key) ?? [], asOf),
    });
  }
  return out.sort((a, b) => a.instanceMapId - b.instanceMapId || a.mapId - b.mapId);
}

/**
 * Each encounter's rows in one instance, with its recheck cut-off, the rows that cut-off leaves and how many installs
 * those rows come from: the count the 3-install bar reads.
 */
function encounterTallies(rows: readonly EncounterRow[], recheck: readonly RecheckScope[], entrances: readonly InstanceEntranceRow[]) {
  const byEncounter = new Map<string, EncounterRow[]>();
  for (const r of rows) {
    const key = `${r.instanceMapId}|${r.encounterId}`;
    byEncounter.set(key, [...(byEncounter.get(key) ?? []), r]);
  }
  const zones = recheck.length ? entranceZones(entrances) : new Map<number, number | null>();
  return [...byEncounter].map(([key, all]) => {
    const [instanceMapId, encounterId] = key.split("|").map(Number) as [number, number];
    const s = recheck.length
      ? scopeSince(recheck, { types: ["bosses"], zones: [zones.get(instanceMapId) ?? null], ids: [instanceMapId, encounterId, ...new Set(all.flatMap((r) => r.npcIds))] })
      : null;
    // Listed, kills and last seen read the rows the cut-off leaves; the name and each boss id are cut on their own.
    const list = recheckRows(all, s).rows;
    return { instanceMapId, encounterId, all, s, list, reporters: new Set(list.map((r) => r.installId)).size };
  });
}

/**
 * The encounters fewer than 3 installs report in each instance: instance id -> encounter id -> how many installs
 * reported it, counted as `instanceBosses` counts them. A count only: no name, kill or date is agreed yet.
 */
export function reportedBosses(rows: readonly EncounterRow[], recheck: readonly RecheckScope[] = [], entrances: readonly InstanceEntranceRow[] = []): Map<number, Map<number, number>> {
  const short = encounterTallies(rows, recheck, entrances)
    .filter((t) => t.reporters > 0 && t.reporters < WORLD_AGREEMENT)
    .sort((a, b) => a.instanceMapId - b.instanceMapId || a.encounterId - b.encounterId);
  const out = new Map<number, Map<number, number>>();
  for (const t of short) out.set(t.instanceMapId, (out.get(t.instanceMapId) ?? new Map<number, number>()).set(t.encounterId, t.reporters));
  return out;
}

/**
 * The bosses 3 installs report in each instance, by instance id, each instance's in encounter id order. `recheck`: the
 * scopes in `kb/curated/recheck.json`; `entrances` place an instance for a scope that names zones.
 */
export function instanceBosses(rows: readonly EncounterRow[], asOf: Date = new Date(), recheck: readonly RecheckScope[] = [], entrances: readonly InstanceEntranceRow[] = []): Map<number, InstanceBoss[]> {
  const out = new Map<number, InstanceBoss[]>();
  for (const { instanceMapId, encounterId, all, s, list, reporters } of encounterTallies(rows, recheck, entrances)) {
    if (reporters < WORLD_AGREEMENT) continue;
    const name = agreedLabelsById(all.map((r) => ({ id: encounterId, installId: r.installId, label: r.name, ...at(r) })), () => s).get(encounterId) ?? null;
    const npcRows = new Map<number, EncounterRow[]>();
    for (const r of all) for (const npcId of r.npcIds) {
      const voters = npcRows.get(npcId);
      if (voters) voters.push(r); else npcRows.set(npcId, [r]);
    }
    const npcIds = [...npcRows].filter(([, voters]) => new Set(recheckRows(voters, s).rows.map((r) => r.installId)).size >= WORLD_AGREEMENT).map(([npcId]) => npcId).sort((a, b) => a - b);
    const pending = npcIds.length === 0 && npcRows.size > 0;
    const boss: InstanceBoss = { encounterId, name, kills: list.filter((r) => r.success).length, npcIds, reporters, lastSeen: latest(list, asOf), ...(pending ? { npcIdsPending: true as const } : {}) };
    out.set(instanceMapId, [...(out.get(instanceMapId) ?? []), boss].sort((a, b) => a.encounterId - b.encounterId));
  }
  return out;
}

/**
 * Encounters fought as a group of creatures, not one: a council, a gauntlet, an event, or a boss with adds or a mount
 * the loot may come from. A name tie never applies to them, even when a creature carries the encounter's name. Kept by
 * hand from `web/src/data/game-data/client-encounters.json` (checked against build 71139): add each encounter whose
 * loot creature differs from, or is more than, the one the encounter's name names. A test checks every id here still
 * carries its name in that file.
 */
export const GROUP_ENCOUNTERS: ReadonlyMap<number, string> = new Map([
  [548, "The Lost Dwarves"], [2935, "Mechanical Menagerie"], [2954, "Atal'ai Defenders"], [2955, "Dreamscythe and Weaver"],
  [2957, "Jammal'an and Ogom"], [2958, "Morphaz and Hazzas"], [230, "Ring of Law"], [2791, "The Vault"], [243, "The Seven"],
  [788, "Edge of Madness"], [3018, "The Molten Core"], [710, "Silithid Royalty"], [715, "Twin Emperors"],
  [1121, "The Four Horsemen"], [3188, "Reborn Council"], [3144, "Three Little Wolves"], [3168, "Hans and Greta"],
  // Bosses fought with adds or a mount: Sneed in his shredder, Whitemane with Mograine, Rend on Gyth, Thekal with his
  // zealots, Majordomo with his guards, Thaddius after Stalagg and Feugen, and Nekrum with Sezz'ziz (one fight in practice).
  [2742, "Sneed"], [450, "High Inquisitor Whitemane"], [3063, "Warchief Rend Blackhand"], [789, "High Priest Thekal"],
  [671, "Majordomo Executus"], [1120, "Thaddius"], [598, "Nekrum Gutchewer"], [599, "Shadowpriest Sezz'ziz"],
]);

/** The key a name tie compares: case and outer spaces ignored. A straight and a curly apostrophe stay different. */
export const nameKey = (name: string) => name.trim().toLowerCase();

/** An NPC a boss may be tied to by its name; see `nameTieCandidates`. */
export interface NameTieCandidate { npcId: number; name: string }

/**
 * The NPCs a boss with no listed creature may be tied to by name. Nothing in players' reports places an NPC in an
 * instance: Forever gives no map position inside one, so neither a sighting nor a kill window there carries a map. The
 * rule is strict instead. An NPC qualifies only when 3 installs agree on its name and on the rank boss (elite is not
 * enough), no other agreed NPC has that name, and `lootInstalls` (the installs whose loot windows of it held items) is
 * at least 3. With `nameRankInstalls` (the installs that reported both the agreed name and rank boss), that count must
 * be at least 3 too, so the name and the rank cannot pass on two disjoint sets of installs.
 */
export function nameTieCandidates(npcs: ReadonlyMap<number, Pick<AgreedNpc, "npcId" | "name" | "rank">>, lootInstalls: (npcId: number) => number, nameRankInstalls?: (npcId: number, name: string) => number): NameTieCandidate[] {
  const named = new Map<string, number>();
  for (const n of npcs.values()) if (n.name?.trim()) named.set(nameKey(n.name), (named.get(nameKey(n.name)) ?? 0) + 1);
  const out: NameTieCandidate[] = [];
  for (const n of npcs.values()) {
    if (!n.name?.trim() || named.get(nameKey(n.name)) !== 1 || n.rank !== "boss" || lootInstalls(n.npcId) < WORLD_AGREEMENT) continue;
    if (nameRankInstalls && nameRankInstalls(n.npcId, n.name) < WORLD_AGREEMENT) continue;
    out.push({ npcId: n.npcId, name: n.name });
  }
  return out.sort((a, b) => a.npcId - b.npcId);
}

/**
 * `nameTieCandidates` over the agreed NPCs of `world`, counting the installs whose loot windows of each held items.
 * With the sightings at hand (the stored-views job), the name and rank are also counted from the same installs. The
 * stored agreed table (`agreedNpcs`, `npcs` empty) keeps no installs, so a read from it checks name and rank apart.
 */
export function bossNameCandidates(world: Pick<WorldFacts, "npcs"> & Pick<Partial<WorldFacts>, "recheck" | "agreedNpcs">, loot: Pick<LootTables, "sources">): NameTieCandidate[] {
  const lootInstalls = (npcId: number) => {
    const installs = new Set<string>();
    for (const item of loot.sources.get(`npc:${npcId}`)?.items.values() ?? []) for (const i of item.installs) installs.add(i);
    return installs.size;
  };
  if (!world.npcs.length) return nameTieCandidates(agreedNpcsOf(world), lootInstalls);
  // Per NPC, per install: the names it reported and whether it reported rank boss.
  const reports = new Map<number, Map<string, { names: Set<string>; boss: boolean }>>();
  for (const r of world.npcs) {
    const install = r.installId.trim();
    if (!install) continue;
    const byInstall = reports.get(r.npcId) ?? new Map<string, { names: Set<string>; boss: boolean }>();
    const own = byInstall.get(install) ?? { names: new Set<string>(), boss: false };
    own.names.add(r.name);
    if (r.rank === "boss") own.boss = true;
    byInstall.set(install, own);
    reports.set(r.npcId, byInstall);
  }
  return nameTieCandidates(agreedNpcsOf(world), lootInstalls, (npcId, name) =>
    [...(reports.get(npcId)?.values() ?? [])].filter((own) => own.boss && own.names.has(name)).length);
}

/** The `sharedEncounters` key of one encounter in one instance. */
export const encounterKey = (instanceMapId: number, encounterId: number) => `${instanceMapId}:${encounterId}`;

/**
 * The encounters, as `encounterKey`s, whose name the game files list in more than one instance (Balnazzar on maps 329
 * and 2856): a name cannot say which instance an NPC is in. Keyed by the files' own ids, so a report that spells the
 * name another way is still excluded.
 */
export function sharedEncounters(instances: Readonly<Record<string, readonly { id: number; name: string }[]>>): Set<string> {
  const seen = new Map<string, { maps: Set<string>; keys: string[] }>();
  for (const [mapId, list] of Object.entries(instances)) for (const e of list) {
    const entry = seen.get(nameKey(e.name)) ?? { maps: new Set<string>(), keys: [] };
    entry.maps.add(mapId);
    entry.keys.push(encounterKey(Number(mapId), e.id));
    seen.set(nameKey(e.name), entry);
  }
  return new Set([...seen.values()].filter((e) => e.maps.size > 1).flatMap((e) => e.keys));
}

/**
 * The bosses with no creature 3 installs agree the encounter lists, each tied to the one `nameTieCandidates` NPC
 * whose name is the encounter's agreed name. Forever's ENCOUNTER_END carries no boss units, so the encounter rows list
 * none. No tie when the rows list a creature, agreed or not yet (`npcIdsPending`), the encounter is a group fight
 * (`GROUP_ENCOUNTERS`), or it is one of `shared` (`sharedEncounters`). A tied boss is marked `tiedBy: "name"`.
 */
export function tieBossesByName(instanceMapId: number, bosses: readonly InstanceBoss[], candidates: readonly NameTieCandidate[], shared: ReadonlySet<string> = new Set()): InstanceBoss[] {
  if (!candidates.length) return [...bosses];
  const byName = new Map<string, number[]>();
  for (const c of candidates) byName.set(nameKey(c.name), [...(byName.get(nameKey(c.name)) ?? []), c.npcId]);
  return bosses.map((b) => {
    if (b.npcIds.length || b.npcIdsPending || !b.name?.trim() || GROUP_ENCOUNTERS.has(b.encounterId) || shared.has(encounterKey(instanceMapId, b.encounterId))) return b;
    const ids = byName.get(nameKey(b.name)) ?? [];
    return ids.length === 1 ? { ...b, npcIds: [ids[0]!], tiedBy: "name" as const } : b;
  });
}

/**
 * The difficulty id 3 installs agree on for each instance, from its entrance and encounter rows together, by the same
 * tally as names (`agreedLabelsById`). Rows without one do not count.
 */
export function agreedDifficulties(facts: InstanceFacts): Map<number, number> {
  const rows = [...facts.entrances, ...facts.encounters].filter((r) => r.difficulty !== undefined);
  const agreed = agreedLabelsById(rows.map((r) => ({ id: r.instanceMapId, installId: r.installId, label: String(r.difficulty) })));
  return new Map([...agreed].map(([id, label]) => [id, Number(label)]));
}

/** "Edwin VanCleef (12 kills)": a boss as a line, by its agreed name or its encounter id. */
export function bossLabel(boss: InstanceBoss): string {
  return `${boss.name ?? `Encounter ${boss.encounterId}`} (${boss.kills.toLocaleString("en-US")} ${boss.kills === 1 ? "kill" : "kills"})`;
}
