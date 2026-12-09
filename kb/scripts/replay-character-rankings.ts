import { deepStrictEqual } from "node:assert";
import { rankCharacters } from "../src/character-rankings.js";
import { rankingReplayFixture } from "../test/fixtures/character-ranking-replay.js";

const { input, candidates, changedLockouts } = rankingReplayFixture();
const result = rankCharacters(input, candidates);
deepStrictEqual(rankCharacters(input, changedLockouts), result, "Lockout changes must leave all rankings identical");
process.stdout.write(`${JSON.stringify({
  synthetic: true,
  lockoutChangesLeaveRankingsIdentical: true,
  encounterTimeUnit: "seconds for the group clear",
  ...result,
}, null, 2)}\n`);
