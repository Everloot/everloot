import type { RankingCandidate, RankingInput, TimedPull } from "../../src/character-rankings.js";
import { EXAMPLE_CONTEXT } from "../../src/everloot-score-example.js";
import { MAX_QUESTS } from "../../src/armory/details.js";

export function rankingReplayFixture() {
  const asOf = "2026-11-21T08:00:00Z";
  const base: RankingCandidate = {
    id: "a", ruleset: "forever", linkStatus: "linked", hidden: false,
    publicBoards: ["progression", "quests", "encounterTime"],
    character: { installId: "example-install", characterKey: "0000000a", level: 60 },
    progressionEvidence: "own-kill-events", questHistory: { asOf, completed: [11, 11, 12, 999] },
  };
  const second: RankingCandidate = {
    ...base, id: "b", character: { ...base.character, characterKey: "0000000b" },
    questHistory: { asOf, completed: [] },
  };
  const candidates = [
    { ...base, lockouts: [{ instance: "Example dungeon", killed: 1, total: 4 }] },
    { ...second, lockouts: [] },
    { ...base, id: "capped", character: { ...base.character, characterKey: "0000000c" }, progressionEvidence: "legacy-aggregate" as const,
      questHistory: { asOf, completed: Array.from({ length: MAX_QUESTS }, (_, i) => i + 1) } },
    { ...base, id: "private", publicBoards: [] },
    { ...base, id: "frozen", linkStatus: "frozen" as const },
    { ...base, id: "hidden", hidden: true },
    { ...base, id: "other-ruleset", ruleset: "retail" },
  ];
  const pull: TimedPull = {
    id: "first", mapId: 2, encounterId: 205, difficulty: 1, groupSize: 5, build: "example-build", ruleset: "forever",
    evidence: "validated", result: "kill", startedAt: "2026-11-20T20:00:00Z", endedAt: "2026-11-20T20:01:00Z", characters: ["a"],
  };
  const input: RankingInput = {
    ruleset: "forever", seasonStart: EXAMPLE_CONTEXT.launch, progression: EXAMPLE_CONTEXT,
    questChecklist: { id: "example-quest-checklist", version: "1", questIds: [11, 12, 13] },
    pulls: [
      pull,
      { ...pull, id: "second", endedAt: "2026-11-20T20:00:40Z", characters: ["b"] },
      { ...pull, id: "other-difficulty", difficulty: 2, endedAt: "2026-11-20T20:00:55Z" },
      { ...pull, id: "reported", evidence: "reported", endedAt: "2026-11-20T20:00:10Z", characters: ["b", "capped"] },
      { ...pull, id: "wipe", result: "wipe", endedAt: "2026-11-20T20:00:05Z", characters: ["b", "hidden"] },
      { ...pull, id: "after-cutoff", startedAt: "2026-12-01T00:00:00Z", endedAt: "2026-12-01T00:00:05Z", characters: ["a"] },
      { ...pull, id: "private-results", endedAt: "2026-11-20T20:00:30Z", characters: ["private", "frozen", "hidden", "other-ruleset"] },
    ],
  };
  return { input, candidates, changedLockouts: candidates.map((candidate) => ({
    ...candidate, lockouts: candidate.id === "a" ? [] : [{ instance: "Example dungeon", killed: 4, total: 4 }],
  })) };
}
