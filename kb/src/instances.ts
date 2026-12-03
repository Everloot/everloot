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
import { busiestMap, laterSince, scopeSince } from "./recheck-scopes.js";
import { agreedLabelsById, WORLD_AGREEMENT } from "./world-pages.js";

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
/** A boss's creature, tied by loot timing (`bossTimingTies`). */
export interface TimingTie { instanceMapId: number; encounterId: number; npcId: number; installs: number }
export interface InstanceFacts {
  entrances: InstanceEntranceRow[]; encounters: EncounterRow[];
  /** The bosses' creatures tied by loot timing (`bossTimingTies`); absent when there are none. */
  timingTies?: TimingTie[];
}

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
  /** Boss creature ids 3 installs agree the encounter lists, or the one a timing tie gives (`bossTimingTies`). */
  npcIds: number[];
  /** How the creature was tied when the encounter rows list none: "timing" (`bossTimingTies`) or "name"; absent when they list it. */
  tiedBy?: "timing" | "name";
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

/** Seconds after a boss kill in which a loot window still counts toward the boss's creature (`bossTimingTies`). */
export const BOSS_LOOT_WINDOW_SECONDS = 120;
/** Kills of one encounter within this many minutes of a cohort's first kill are one cohort: one group's raid night. */
export const BOSS_COHORT_MINUTES = 10;

/** One install's kill loot window on a creature, at a time in ms: inside an instance and with items in it. */
export interface TimedLoot { installId: string; npcId: number; t: number }

/** One install's kill of an encounter and the creature its first loot window after the kill was on, or null. */
interface KillVote { installId: string; key: string; t: number; capturedAt: string; npcId: number | null }

/**
 * Creature ids 3 installs agree an encounter's rows list, each id's voters cut at `s` (`recheckRows`): the creatures
 * `instanceBosses` shows for the encounter.
 */
function listedNpcIds(all: readonly EncounterRow[], s: string | null): number[] {
  const npcRows = new Map<number, EncounterRow[]>();
  for (const r of all) for (const npcId of r.npcIds) {
    const voters = npcRows.get(npcId);
    if (voters) voters.push(r); else npcRows.set(npcId, [r]);
  }
  return [...npcRows].filter(([, voters]) => new Set(recheckRows(voters, s).rows.map((r) => r.installId)).size >= WORLD_AGREEMENT).map(([npcId]) => npcId).sort((a, b) => a - b);
}

/**
 * The creature each boss encounter drops its loot from, by timing. Forever's `ENCOUNTER_END` lists no creature, so the
 * encounter rows carry no `npcIds`, but each install's boss kill (an `encounter` row with `success`) and its kill loot
 * windows carry the same install's clock. `loot` holds only windows with items opened inside an instance (an instance
 * window carries no map or position); empty windows and outdoor windows never vote.
 *
 * - Each loot window belongs to at most one kill: the install's closest kill before it, of any encounter, at most
 *   `BOSS_LOOT_WINDOW_SECONDS` earlier. Each kill votes once, for the creature of the first window it owns (the boss
 *   corpse is looted first); later windows vote for nothing.
 * - A kill's cohort: the kills of the encounter within `BOSS_COHORT_MINUTES` of the cohort's first kill, one group's
 *   night. A creature needs votes from at least two cohorts, so a single group cannot tie a boss by itself.
 * - A creature is tied when at least 3 installs vote for it, more than vote for any other creature, and more than half
 *   of the installs that reported a kill of the encounter, counting those whose kill owned no window.
 * - Recheck scopes (`kb/curated/recheck.json`) cut the votes as they cut the encounter's rows, at the latest date that
 *   covers the encounter or any creature voted for it.
 * - Rows that list creatures come first: an encounter any of whose rows lists one gets no timing tie (3 agreeing
 *   installs show it; fewer leave it pending), and a creature 3 installs agree any encounter lists cannot be tied by
 *   timing. A creature that would be tied to two encounters is tied to neither.
 *
 * Wipes and rows without a time count for nothing. An install's alts share its id, so two characters on one install
 * are one voter; the majority and cohort rules keep one group from deciding alone.
 */
export function bossTimingTies(encounters: readonly EncounterRow[], loot: readonly TimedLoot[], opts: {
  recheck?: readonly RecheckScope[]; entrances?: readonly InstanceEntranceRow[]; windowSeconds?: number;
} = {}): TimingTie[] {
  const { recheck = [], entrances = [], windowSeconds = BOSS_LOOT_WINDOW_SECONDS } = opts;
  const windowMs = windowSeconds * 1000;
  // Each install's kills in time order, one per encounter and time.
  const killsOf = new Map<string, KillVote[]>();
  const seenKill = new Set<string>();
  for (const e of encounters) {
    if (!e.success || !e.capturedAt) continue;
    const t = Date.parse(e.capturedAt);
    const key = `${e.instanceMapId}|${e.encounterId}`;
    if (!Number.isFinite(t) || seenKill.has(`${e.installId}|${key}|${t}`)) continue;
    seenKill.add(`${e.installId}|${key}|${t}`);
    const kill: KillVote = { installId: e.installId, key, t, capturedAt: e.capturedAt, npcId: null };
    const list = killsOf.get(e.installId);
    if (list) list.push(kill); else killsOf.set(e.installId, [kill]);
  }
  for (const list of killsOf.values()) list.sort((a, b) => a.t - b.t);
  // Windows in time order: each goes to its install's closest kill at or before it, in reach; a kill keeps its first.
  for (const w of [...loot].sort((a, b) => a.t - b.t)) {
    const kills = killsOf.get(w.installId);
    if (!kills) continue;
    let lo = 0, hi = kills.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kills[mid]!.t <= w.t) lo = mid + 1; else hi = mid; }
    const kill = kills[lo - 1];
    if (kill && w.t - kill.t <= windowMs && kill.npcId === null) kill.npcId = w.npcId;
  }
  const votesOf = new Map<string, KillVote[]>();
  for (const list of killsOf.values()) for (const k of list) {
    const votes = votesOf.get(k.key);
    if (votes) votes.push(k); else votesOf.set(k.key, [k]);
  }
  const tallies = encounterTallies(encounters, recheck, entrances);
  // Creatures 3 installs agree some encounter lists: none of them can be a timing winner anywhere.
  const reserved = new Set(tallies.flatMap((t) => listedNpcIds(t.all, t.s)));
  const zones = recheck.length ? entranceZones(entrances) : new Map<number, number | null>();
  const ties: TimingTie[] = [];
  for (const { instanceMapId, encounterId, all, s } of tallies) {
    const votes = votesOf.get(`${instanceMapId}|${encounterId}`);
    if (!votes || all.some((r) => r.npcIds.length)) continue;
    const candidates = [...new Set(votes.flatMap((v) => (v.npcId === null ? [] : [v.npcId])))];
    const since = recheck.length ? candidates.reduce<string | null>((at, npcId) => laterSince(at,
      scopeSince(recheck, { types: ["bosses"], zones: [zones.get(instanceMapId) ?? null], ids: [instanceMapId, encounterId, npcId] })), s) : null;
    const counted = recheckRows(votes, since, { value: (v) => String(v.npcId) }).rows.sort((a, b) => a.t - b.t);
    // Cohorts: one per run of kills within BOSS_COHORT_MINUTES of the run's first.
    let cohort = -1, cohortStart = -Infinity;
    const byNpc = new Map<number, { installs: Set<string>; cohorts: Set<number> }>();
    for (const v of counted) {
      if (v.t - cohortStart > BOSS_COHORT_MINUTES * 60_000) { cohort += 1; cohortStart = v.t; }
      if (v.npcId === null) continue;
      const tally = byNpc.get(v.npcId) ?? { installs: new Set<string>(), cohorts: new Set<number>() };
      tally.installs.add(v.installId); tally.cohorts.add(cohort);
      byNpc.set(v.npcId, tally);
    }
    const killers = new Set(counted.map((v) => v.installId)).size;
    const [top, next] = [...byNpc].map(([npcId, t]) => ({ npcId, installs: t.installs.size, cohorts: t.cohorts.size })).sort((a, b) => b.installs - a.installs);
    if (!top || top.installs < WORLD_AGREEMENT || (next && next.installs === top.installs)) continue;
    if (top.installs * 2 <= killers || top.cohorts < 2 || reserved.has(top.npcId)) continue;
    ties.push({ instanceMapId, encounterId, npcId: top.npcId, installs: top.installs });
  }
  const perNpc = new Map<number, number>();
  for (const t of ties) perNpc.set(t.npcId, (perNpc.get(t.npcId) ?? 0) + 1);
  return ties.filter((t) => perNpc.get(t.npcId) === 1).sort((a, b) => a.instanceMapId - b.instanceMapId || a.encounterId - b.encounterId);
}

/**
 * The instance facts in the records. `recheck`: the scopes in `kb/curated/recheck.json`, which cut the timing votes
 * (`bossTimingTies`); the stored set and the activity list pass the same scopes, so both work out the same ties.
 */
export function instanceFactsFromRecords(records: unknown[], recheck: readonly RecheckScope[] = []): InstanceFacts {
  const facts: InstanceFacts = { entrances: [], encounters: [] };
  const loot: TimedLoot[] = [];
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
    // A boss window: a kill window with items, opened inside an instance, where the addon records no map or position.
    if (r.kind === "loot" && (r.lootType === undefined || r.lootType === "kill") && valid(r.sourceNpcId) && typeof r.capturedAt === "string"
      && r.sourceEvidence === "loot-api" && Array.isArray(r.items) && r.items.length > 0 && r.mapId === undefined && r.x === undefined && r.y === undefined) {
      const t = Date.parse(r.capturedAt);
      if (Number.isFinite(t)) loot.push({ installId: r.installId.trim(), npcId: r.sourceNpcId, t });
    }
  }
  const ties = loot.length ? bossTimingTies(facts.encounters, loot, { recheck, entrances: facts.entrances }) : [];
  if (ties.length) facts.timingTies = ties;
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
 * scopes in `kb/curated/recheck.json`; `entrances` place an instance for a scope that names zones. `timingTies`: the
 * facts' `timingTies`, which give a boss with no agreed listed creature its creature.
 */
export function instanceBosses(rows: readonly EncounterRow[], asOf: Date = new Date(), recheck: readonly RecheckScope[] = [], entrances: readonly InstanceEntranceRow[] = [],
  timingTies: readonly TimingTie[] = []): Map<number, InstanceBoss[]> {
  const out = new Map<number, InstanceBoss[]>();
  const tied = new Map(timingTies.map((t) => [`${t.instanceMapId}|${t.encounterId}`, t.npcId]));
  for (const { instanceMapId, encounterId, all, s, list, reporters } of encounterTallies(rows, recheck, entrances)) {
    if (reporters < WORLD_AGREEMENT) continue;
    const name = agreedLabelsById(all.map((r) => ({ id: encounterId, installId: r.installId, label: r.name, ...at(r) })), () => s).get(encounterId) ?? null;
    const npcIds = listedNpcIds(all, s);
    // Creatures 3 installs agree the rows list come first; a timing tie (`bossTimingTies`) fills only a boss with none.
    const timed = npcIds.length ? undefined : tied.get(`${instanceMapId}|${encounterId}`);
    const boss: InstanceBoss = {
      encounterId, name, kills: list.filter((r) => r.success).length, npcIds: timed ? [timed] : npcIds, reporters, lastSeen: latest(list, asOf),
      ...(timed ? { tiedBy: "timing" as const } : {}),
    };
    out.set(instanceMapId, [...(out.get(instanceMapId) ?? []), boss].sort((a, b) => a.encounterId - b.encounterId));
  }
  return out;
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
