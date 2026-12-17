import { isCombatLogPlayerGuid, type CombatLogEncounterSummary, type CombatLogPvpObservation, type CombatLogSummary } from "../shared/combat-log";
import { combatLogParticipants, loggingPlayerGuids } from "./combat-log-participants";

type OpenFight = {
  mapId: number | null;
  startedAt: number | null;
  startLine: number;
  actors: ReturnType<typeof combatLogParticipants>;
} & ({ kind: "encounter"; encounterId: number; difficultyId: number; groupSize: number } |
  { kind: "arena"; team: string });

// https://foreverdungeons.com/help/ and https://wowcoach.gg/docs/combat-log/line-format
const foreverHeader = "22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18";
const basicForeverHeader = "22,ADVANCED_LOG_ENABLED,0,BUILD_VERSION,1.60.1,PROJECT_ID,18";
const logLine = /^\uFEFF?(\d{1,2}\/\d{1,2}(?:\/\d{4})? \d{1,2}:\d{2}:\d{2}\.\d{3}(?:[+-]?\d{1,2})?)(?: {2}|\t)([A-Z][A-Z0-9_]*)(?:,(.*))?\r?$/;
const datedTimestamp = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2})\.(\d{3})([+-]?\d{1,2})$/;
const encounterFields = /^([1-9]\d{0,9}),"(?:[^"\r\n]|"")*",([1-9]\d{0,2}),([1-9]\d?)(?:,([^,]*))?(?:,[^,]*)*$/;
// Explicit arena marker fields. Unknown or unpaired markers cannot establish a result.
// https://warcraft.wiki.gg/wiki/API_COMBAT_LOG_EVENT_UNFILTERED#ARENA_MATCH_START_/_END
const arenaStartFields = /^([1-9]\d{0,9}),\d+,[^,]+,([01])$/;
const arenaEndFields = /^([01]),\d+,\d+,\d+$/;

export function combatLogIdentity() {
  let advanced = false;
  let recognized = false;
  let recognizedBasic = false;
  let guid: string | undefined;
  let ambiguous = false;
  return {
    push(line: string) {
      if (ambiguous) return;
      const row = logLine.exec(line);
      if (!row) return;
      const [, , event, fields = ""] = row;
      if (event === "COMBAT_LOG_VERSION") {
        advanced = fields === foreverHeader;
        if (advanced) recognized = true;
        if (fields === basicForeverHeader) recognizedBasic = true;
      } else if (advanced) {
        for (const candidate of loggingPlayerGuids(fields)) {
          if (guid && guid !== candidate) ambiguous = true;
          guid = candidate;
        }
      }
    },
    result(): { guid: string } | { status: "choose-character" | "basic" | "unsupported" } {
      if (recognized) return !ambiguous && guid ? { guid } : { status: "choose-character" };
      return { status: recognizedBasic ? "basic" : "unsupported" };
    },
  };
}

function eventTime(timestamp: string): number | null {
  const parts = datedTimestamp.exec(timestamp);
  if (!parts) return null;

  const [month, day, year, hour, minute, second, millis, offset] = parts.slice(1).map(Number);
  if (year < 100 || month < 1 || month > 12 || day < 1 || day > 31 ||
      hour > 23 || minute > 59 || second > 59 || offset < -12 || offset > 14) return null;

  const localTime = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  if (new Date(localTime).getUTCDate() !== day) return null;
  return localTime - offset * 3_600_000;
}

function fightDetails(headerLine: number, startLine: number, endLine: number, startedAt: number | null, endedAt: number | null) {
  const timed = startedAt !== null && endedAt !== null && endedAt >= startedAt;
  return {
    startedAt: timed ? new Date(startedAt).toISOString() : null,
    endedAt: timed ? new Date(endedAt).toISOString() : null,
    elapsedMs: timed ? endedAt - startedAt : null,
    provenance: { formatVersion: 22, projectId: 18, clientVersion: "1.60.1", headerLine, startLine, endLine } as const,
  };
}

export function combatLogReader(playerGuid: string) {
  let lineNumber = 0;
  let headerLine: number | null = null;
  let fight: OpenFight | null = null;
  let recognized = false;
  let recognizedBasic = false;
  let markedCombat: OpenFight["kind"] | null = null;
  let pvpActors = combatLogParticipants(playerGuid, true);
  let observed: { startLine: number; endLine: number; startedAt: number | null; endedAt: number | null } | null = null;

  function finish(): CombatLogPvpObservation | undefined {
    if (!observed || headerLine === null) return;
    const { startLine, endLine, startedAt, endedAt } = observed;
    const recorded = pvpActors.summary();
    observed = null;
    pvpActors = combatLogParticipants(playerGuid, true);
    if (!recorded) return;
    return { kind: "pvp-observation", mapId: null, participants: recorded.participants, detailLimited: recorded.detailLimited,
      ...fightDetails(headerLine, startLine, endLine, startedAt, endedAt) };
  }

  function push(line: string): CombatLogSummary | undefined {
    lineNumber++;
    const record = logLine.exec(line);
    if (!record) return;
    const [, timestamp, event, fields = ""] = record;

    if (event === "COMBAT_LOG_VERSION") {
      const completed = finish();
      headerLine = fields === foreverHeader ? lineNumber : null;
      if (headerLine !== null) recognized = true;
      if (fields === basicForeverHeader) recognizedBasic = true;
      fight = null;
      markedCombat = null;
      return completed;
    }
    if (headerLine === null) return;

    if (event === "ZONE_CHANGE") {
      fight = null;
      markedCombat = null;
      return finish();
    }
    if (event === "MAP_CHANGE") return finish();
    if (event === "ENCOUNTER_START") {
      markedCombat = "encounter";
      const marker = encounterFields.exec(fields);
      fight = marker ? {
        kind: "encounter", encounterId: Number(marker[1]), difficultyId: Number(marker[2]), groupSize: Number(marker[3]),
        mapId: /^[1-9]\d{0,9}$/.test(marker[4] ?? "") ? Number(marker[4]) : null,
        startedAt: eventTime(timestamp), startLine: lineNumber, actors: combatLogParticipants(playerGuid, false),
      } : null;
      return finish();
    }
    if (event === "ARENA_MATCH_START") {
      markedCombat = "arena";
      const marker = arenaStartFields.exec(fields);
      fight = marker ? { kind: "arena", mapId: Number(marker[1]), team: marker[2], startedAt: eventTime(timestamp),
        startLine: lineNumber, actors: combatLogParticipants(playerGuid, true) } : null;
      return finish();
    }

    if (event !== "ENCOUNTER_END" && event !== "ARENA_MATCH_END") {
      if (fight) fight.actors.push(event, fields, event === "SPELL_CAST_SUCCESS" ? eventTime(timestamp) : undefined);
      else if (!markedCombat && pvpActors.pushObservedPlayerDamage(event, fields)) {
        const time = eventTime(timestamp);
        observed ??= { startLine: lineNumber, endLine: lineNumber, startedAt: time, endedAt: time };
        observed.endLine = lineNumber;
        observed.endedAt = time;
      }
      return;
    }

    if (markedCombat === (event === "ENCOUNTER_END" ? "encounter" : "arena")) markedCombat = null;
    if (!fight) return finish();
    const previous = fight;
    fight = null;
    const marker = previous.kind === "encounter" && event === "ENCOUNTER_END" ? encounterFields.exec(fields) : null;
    if (previous.kind === "encounter" && (!marker || previous.encounterId !== Number(marker[1]) ||
        previous.difficultyId !== Number(marker[2]))) return;
    if (previous.kind === "arena" && (event !== "ARENA_MATCH_END" || !fields)) return;

    const recorded = previous.actors.summary();
    if (!recorded) return;
    const { participants, detailLimited, selected, petDamage, ownCastGapMs } = recorded;
    const timing = fightDetails(headerLine, previous.startLine, lineNumber, previous.startedAt, eventTime(timestamp));
    const summary = {
      mapId: previous.mapId, participants, detailLimited,
      ...(petDamage === undefined ? {} : { petDamage }),
      ...(ownCastGapMs !== undefined && timing.elapsedMs !== null && ownCastGapMs <= timing.elapsedMs ? { ownCastGapMs } : {}),
      ...timing,
    };
    if (previous.kind === "arena") {
      const end = arenaEndFields.exec(fields);
      return { ...summary, kind: "arena", result: !end ? "unknown" : end[1] === previous.team ? "win" : "loss" };
    }
    return {
      ...summary, kind: "encounter", encounterId: previous.encounterId, difficultyId: previous.difficultyId,
      groupSizeAtStart: previous.groupSize, groupSizeAtEnd: Number(marker![3]),
      result: marker![4] === "1" ? "success" : marker![4] === "0" ? "failure" : "unknown",
      eventCount: selected.eventCount, directDamage: selected.damageDone,
      damageBySpell: selected.damageDone === null ? [] : [...selected.spells.values()].filter(spell => spell.hits > 0)
        .sort((a, b) => b.damage - a.damage || a.spellId - b.spellId).map(({ spellId, damage, hits }) => ({ spellId, damage, hits })),
    };
  }

  return { push, finish, get recognized() { return recognized; }, get recognizedBasic() { return recognizedBasic; } };
}

/** Summarizes completed boss encounters from caller-supplied Forever log lines. */
export function summarizeCombatLog(lines: Iterable<string>, playerGuid: string): CombatLogEncounterSummary[] {
  const summaries: CombatLogEncounterSummary[] = [];
  if (!isCombatLogPlayerGuid(playerGuid)) return summaries;
  const reader = combatLogReader(playerGuid);
  for (const line of lines) {
    const summary = reader.push(line);
    if (summary?.kind === "encounter") summaries.push(summary);
  }
  return summaries;
}
