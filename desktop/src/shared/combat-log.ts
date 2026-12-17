export interface CombatLogSpellSummary {
  spellId: number;
  name: string | null;
  damage: number;
  hits: number;
  healing: number;
  casts: number;
  interrupts: number;
  dispels: number;
  buffs: number;
  debuffs: number;
}

export interface CombatLogParticipant {
  name: string | null;
  selected: boolean;
  side: "group" | "opponent" | "unknown";
  damageDone: number | null;
  healingDone: number | null;
  damageTaken: number | null;
  casts: number;
  interrupts: number;
  dispels: number;
  buffs: number;
  debuffs: number;
  deaths: number;
  killingBlows: number;
  spells: CombatLogSpellSummary[];
}

interface CombatLogFightSummary {
  mapId: number | null;
  startedAt: string | null;
  endedAt: string | null;
  elapsedMs: number | null;
  participants: CombatLogParticipant[];
  detailLimited: boolean;
  /** Observed damage from personally attributed pets and summons, separate from player damage. */
  petDamage?: number | null;
  /** Longest timestamped interval between recorded successful casts by the selected player. */
  ownCastGapMs?: number;
  provenance: {
    formatVersion: 22;
    projectId: 18;
    clientVersion: "1.60.1";
    headerLine: number;
    startLine: number;
    endLine: number;
  };
}

export interface CombatLogEncounterSummary extends CombatLogFightSummary {
  kind: "encounter";
  dungeonRun?: { name: string; startedAt: number; endedAt: number };
  encounterId: number;
  difficultyId: number;
  groupSizeAtStart: number;
  groupSizeAtEnd: number;
  result: "success" | "failure" | "unknown";
  /** Observed damage and healing rows with the selected GUID as source. */
  eventCount: number;
  directDamage: number | null;
  damageBySpell: { spellId: number; damage: number; hits: number }[];
}

export interface CombatLogArenaSummary extends CombatLogFightSummary {
  kind: "arena";
  result: "win" | "loss" | "unknown";
}

/** Direct damage involving the selected logging player within the recorded log interval. */
export interface CombatLogPvpObservation extends CombatLogFightSummary {
  kind: "pvp-observation";
  mapId: null;
}

export type CombatLogSummary = CombatLogEncounterSummary | CombatLogArenaSummary | CombatLogPvpObservation;

export type CombatLogReport = { status: "unsupported" } | { status: "basic" } | { status: "unwritten" } | { status: "empty" } | { status: "choose-character" }
  | { status: "ready"; encounters: CombatLogEncounterSummary[]; totalEncounters: number;
    arenas: CombatLogArenaSummary[]; totalArenas: number;
    pvpObservations: CombatLogPvpObservation[]; totalPvpObservations: number };

export function isCombatLogPlayerGuid(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && /^Player-\d+-[0-9a-f]+$/i.test(value);
}
