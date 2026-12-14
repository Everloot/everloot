import type { ScoreCharacterRef, ScoreContext } from "./everloot-score.js";
import { SCORE_VERSION } from "./everloot-score.js";
import { rankableProgression } from "./ranking-progression-evidence.js";
import { questRankingEvidence, type PublicQuestChecklist } from "./ranking-quest-evidence.js";

type Board = "progression" | "quests" | "encounterTime";

export interface RankingCandidate {
  id: string;
  ruleset: string;
  linkStatus: "linked" | "frozen";
  hidden: boolean;
  publicBoards: readonly Board[];
  character: ScoreCharacterRef;
  progressionEvidence: Parameters<typeof rankableProgression>[2];
  questHistory: Parameters<typeof questRankingEvidence>[1];
}

interface PullCohort {
  mapId: number;
  encounterId: number;
  difficulty: number;
  groupSize: number;
  build: string;
}

/** A replay input from a validation stage. The live intake gate does not currently supply these results. */
export interface TimedPull extends PullCohort {
  id: string;
  ruleset: string;
  evidence: "validated" | "reported";
  result: "kill" | "wipe";
  startedAt: string;
  endedAt: string;
  characters: readonly string[];
}

export interface RankingInput {
  ruleset: string;
  seasonStart: string;
  progression: ScoreContext;
  questChecklist: PublicQuestChecklist;
  pulls: readonly TimedPull[];
}

type Entry = { characterId: string; value: number };

function ranks(rows: Entry[], order: 1 | -1) {
  rows.sort((a, b) => order * (a.value - b.value) || a.characterId.localeCompare(b.characterId));
  let rank = 0;
  return rows.map((row, index) => {
    if (row.value !== rows[index - 1]?.value) rank = index + 1;
    return { ...row, rank };
  });
}

function timedResults(pulls: readonly TimedPull[], ruleset: string, seasonStart: number, asOf: number, eligible: ReadonlySet<string>) {
  if (!Number.isFinite(seasonStart) || !Number.isFinite(asOf)) return [];
  const byId = new Map<string, { pull: TimedPull; fingerprint: string } | null>();
  for (const pull of pulls) {
    if (pull.ruleset !== ruleset || pull.evidence !== "validated" || !pull.id.trim()) continue;
    const { mapId, encounterId, difficulty, groupSize, build } = pull;
    const characters = [...new Set(pull.characters)].sort();
    const dateKey = (value: string) => Number.isFinite(Date.parse(value)) ? Date.parse(value) : value;
    const fingerprint = JSON.stringify([mapId, encounterId, difficulty, groupSize, build, pull.result, dateKey(pull.startedAt), dateKey(pull.endedAt), characters]);
    const previous = byId.get(pull.id);
    if (previous === undefined) byId.set(pull.id, { pull: { ...pull, characters }, fingerprint });
    else if (previous?.fingerprint !== fingerprint) byId.set(pull.id, null);
  }

  const byCohort = new Map<string, { cohort: PullCohort; best: Map<string, number> }>();
  for (const entry of byId.values()) {
    if (entry?.pull.result !== "kill") continue;
    const { mapId, encounterId, difficulty, groupSize, build, characters, startedAt, endedAt } = entry.pull;
    if (![mapId, encounterId, difficulty, groupSize].every(Number.isSafeInteger) || mapId < 1 || encounterId < 1 ||
        difficulty < 0 || groupSize < 1 || groupSize > 40 || !build.trim() || !characters.length || characters.length > groupSize) continue;
    const start = Date.parse(startedAt);
    const end = Date.parse(endedAt);
    const value = (end - start) / 1_000;
    if (!Number.isFinite(value) || value <= 0 || value > 86_400 || start < seasonStart || end > asOf) continue;
    const cohort = { mapId, encounterId, difficulty, groupSize, build };
    const key = JSON.stringify(cohort);
    const group = byCohort.get(key) ?? { cohort, best: new Map<string, number>() };
    for (const id of characters) {
      if (!eligible.has(id)) continue;
      const previous = group.best.get(id);
      if (previous === undefined || value < previous) group.best.set(id, value);
    }
    if (group.best.size) byCohort.set(key, group);
  }
  return [...byCohort.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, { cohort, best }]) => ({
    cohort, entries: ranks([...best].map(([characterId, value]) => ({ characterId, value })), 1),
  }));
}

/** Compute each board from its own evidence and publication permission. Readiness is outside the ranking input. */
export function rankCharacters(input: RankingInput, candidates: readonly RankingCandidate[]) {
  const asOf = input.progression.asOf.getTime();
  const seasonStart = Math.max(Date.parse(input.seasonStart), Date.parse(input.progression.launch));
  const context = { ...input.progression, progress: input.progression.progress && { ...input.progression.progress, seasonStart: input.seasonStart } };
  const progress: Entry[] = [];
  const quests: Entry[] = [];
  const timed = new Set<string>();
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  const scoped = candidates.filter(({ ruleset }) => ruleset === input.ruleset);
  for (const candidate of scoped) {
    if (seen.has(candidate.id)) duplicated.add(candidate.id);
    seen.add(candidate.id);
  }

  for (const candidate of scoped) {
    const { id: characterId, publicBoards, questHistory } = candidate;
    if (!characterId.trim() || duplicated.has(characterId) || candidate.linkStatus !== "linked" || candidate.hidden) continue;
    if (publicBoards.includes("progression")) {
      const evidence = rankableProgression(candidate.character, context, candidate.progressionEvidence);
      if (evidence.value !== null) progress.push({ characterId, value: evidence.value });
    }
    if (publicBoards.includes("quests") && questHistory && Date.parse(questHistory.asOf) <= asOf) {
      const evidence = questRankingEvidence(input.questChecklist, questHistory);
      if (evidence.value !== null) quests.push({ characterId, value: evidence.value });
    }
    if (publicBoards.includes("encounterTime")) timed.add(characterId);
  }

  return {
    scope: { ruleset: input.ruleset, seasonStart: input.seasonStart, progressionVersion: SCORE_VERSION,
      questChecklistId: input.questChecklist.id, questChecklistVersion: input.questChecklist.version, encounterTimeVersion: 1 },
    progression: ranks(progress, -1),
    quests: ranks(quests, -1),
    encounterTime: timedResults(input.pulls, input.ruleset, seasonStart, asOf, timed),
  };
}
