import { isCombatLogPlayerGuid, type CombatLogReport } from "../shared/combat-log";

interface Recording {
  guid: string;
  mapId: number;
  difficulty: number;
  name: string;
  startedAt: number;
  endedAt: number;
}

function integer(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value < 2_147_483_648;
}

export function dungeonRecordingsIn(db: Record<string, unknown>): Recording[] {
  if (!Array.isArray(db.dungeonRecordings)) return [];
  return db.dungeonRecordings.slice(-50).flatMap((value: unknown) => {
    if (value === null || typeof value !== "object") return [];
    const { guid, mapId, difficulty, name, startedAt, endedAt } = value as Record<string, unknown>;
    if (!isCombatLogPlayerGuid(guid) || !integer(mapId, 1) || !integer(difficulty, 0) ||
        typeof name !== "string" || !name.trim() || name.length > 100 || /[\u0000-\u001f\u007f|]/.test(name) ||
        !integer(startedAt, 1_100_000_000) || !integer(endedAt, startedAt + 1)) return [];
    return [{ guid: guid.toUpperCase(), mapId, difficulty, name, startedAt, endedAt }];
  });
}

export function attachDungeonRuns(report: CombatLogReport, guid: string, recordings: readonly Recording[]): CombatLogReport {
  if (report.status !== "ready" || !recordings.length) return report;
  const player = guid.toUpperCase();
  const owned = [...new Map(recordings.filter(item => item.guid === player).map(item => [
    `${item.mapId}:${item.difficulty}:${item.startedAt}:${item.endedAt}:${item.name}`, item,
  ])).values()];
  const encounters = report.encounters.map(fight => {
    const start = Date.parse(fight.startedAt ?? "") / 1000;
    const end = Date.parse(fight.endedAt ?? "") / 1000;
    const matches = owned.filter(item => item.mapId === fight.mapId && item.difficulty === fight.difficultyId &&
      item.startedAt <= start && end < item.endedAt + 1);
    if (matches.length !== 1) return fight;
    const { name, startedAt, endedAt } = matches[0];
    return { ...fight, dungeonRun: { name, startedAt, endedAt } };
  });
  return { ...report, encounters };
}
