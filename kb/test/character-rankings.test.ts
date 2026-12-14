import { expect, test } from "vitest";
import { rankCharacters, type RankingCandidate, type TimedPull } from "../src/character-rankings.js";
import { rankingReplayFixture } from "./fixtures/character-ranking-replay.js";

test("replays separate boards with witnessed progression, known zero quests and matched pull times", () => {
  const { input, candidates } = rankingReplayFixture();
  const replay = rankCharacters(input, candidates);
  expect(replay.progression).toEqual([
    { characterId: "a", rank: 1, value: 58 }, { characterId: "b", rank: 2, value: 0 },
  ]);
  expect(replay.quests).toEqual([
    { characterId: "a", rank: 1, value: 2 }, { characterId: "b", rank: 2, value: 0 },
  ]);
  expect(replay.encounterTime).toMatchObject([
    { cohort: { difficulty: 1, groupSize: 5 }, entries: [{ characterId: "b", rank: 1, value: 40 }, { characterId: "a", rank: 2, value: 60 }] },
    { cohort: { difficulty: 2, groupSize: 5 }, entries: [{ characterId: "a", rank: 1, value: 55 }] },
  ]);
  expect(JSON.stringify(replay)).not.toMatch(/capped|private|frozen|hidden|example-install|address/);
});

test("public opt-in is per board and defeated or reset lockouts do not change any rank", () => {
  const { input, candidates, changedLockouts } = rankingReplayFixture();
  const privateQuests: RankingCandidate[] = candidates.map((candidate) => candidate.id === "a"
    ? { ...candidate, publicBoards: ["progression", "encounterTime"] } : candidate);
  const replay = rankCharacters(input, privateQuests);
  expect(replay.quests).toEqual([{ characterId: "b", rank: 1, value: 0 }]);
  expect(replay.progression[0]?.characterId).toBe("a");
  expect(replay.encounterTime).toHaveLength(2);
  expect(rankCharacters(input, changedLockouts)).toEqual(rankCharacters(input, candidates));
});

test("conflicting duplicate pulls cannot supply a fastest time and equal times share a rank", () => {
  const { input, candidates } = rankingReplayFixture();
  const [first, second] = input.pulls;
  const conflicting: TimedPull = { ...first!, endedAt: "2026-11-20T20:00:15Z" };
  const tied: TimedPull = { ...second!, id: "tie", characters: ["a", "b"] };
  const replay = rankCharacters({ ...input, pulls: [first!, conflicting, tied, tied] }, candidates);
  expect(replay.encounterTime[0]?.entries).toEqual([
    { characterId: "a", rank: 1, value: 40 }, { characterId: "b", rank: 1, value: 40 },
  ]);
});

test("a validated contradiction invalidates a pull even when one record is a wipe or falls outside the season", () => {
  const { input, candidates } = rankingReplayFixture();
  const first = input.pulls[0]!;
  const collisions: TimedPull[] = [
    { ...first, result: "wipe" },
    { ...first, startedAt: "2026-11-01T20:00:00Z", endedAt: "2026-11-01T20:00:30Z" },
  ];
  for (const collision of collisions) {
    expect(rankCharacters({ ...input, pulls: [first, collision] }, candidates).encounterTime).toEqual([]);
  }
  expect(rankCharacters({ ...input, pulls: [first, { ...collisions[0]!, evidence: "reported" }] }, candidates).encounterTime).toHaveLength(1);
});

test("the quest and timing boards still run when progression evidence is unavailable", () => {
  const { input, candidates } = rankingReplayFixture();
  const expected = rankCharacters(input, candidates);
  const replay = rankCharacters({ ...input, progression: { ...input.progression, progress: null } }, candidates);
  expect(replay).toEqual({ ...expected, progression: [] });
});

test("same-ID conflicts fail closed within one ruleset and leave other rulesets alone", () => {
  const { input, candidates } = rankingReplayFixture();
  const first = candidates[0]!;
  const expected = rankCharacters(input, candidates);
  expect(rankCharacters(input, [...candidates, { ...first, ruleset: "retail" }])).toEqual(expected);
  const conflicted = rankCharacters(input, [...candidates, { ...first, linkStatus: "frozen" }]);
  expect(conflicted).toEqual(rankCharacters(input, candidates.filter(({ id }) => id !== first.id)));
});

test("timing never compares different maps, encounters, group sizes, builds or difficulties", () => {
  const { input, candidates } = rankingReplayFixture();
  const first = input.pulls[0]!;
  const variations = [{ mapId: 3 }, { encounterId: 1 }, { groupSize: 40 }, { build: "new-build" }, { difficulty: 2 }];
  for (const change of variations) {
    const pulls = [first, { ...first, ...change, id: "second", characters: ["b"] }];
    expect(rankCharacters({ ...input, pulls }, candidates).encounterTime.map(({ entries }) => entries.map(({ rank }) => rank))).toEqual([[1], [1]]);
  }
});
