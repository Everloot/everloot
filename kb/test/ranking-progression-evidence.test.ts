import { describe, expect, test } from "vitest";
import { characterId, type OwnKill, type ProgressFacts, type PullWitness, type ScoreContext } from "../src/everloot-score.js";
import { rankableProgression } from "../src/ranking-progression-evidence.js";

const ref = { installId: "fixture-subject", characterKey: "a0b1c2d3", level: 60 };
const subject = characterId(ref.installId, ref.characterKey);
const capturedAt = "2026-12-11T16:00:00.000Z";
const receivedAt = "2026-12-11T17:00:00.000Z";
const kill: OwnKill = {
  ...ref, addressHash: "fixture-subject-address", encounterId: 1, instanceMapId: 10, difficulty: 1, success: true, capturedAt, receivedAt,
};
const witness: PullWitness = {
  installId: "fixture-witness", addressHash: "fixture-witness-address", instanceMapId: 10, encounterId: 1, difficulty: 1,
  success: true, capturedAt, receivedAt, members: [subject],
};

function context(overrides: Partial<ProgressFacts> = {}): ScoreContext {
  return {
    asOf: new Date("2026-12-12T00:00:00.000Z"), launch: "2026-11-04T00:00:00.000Z",
    progress: {
      seasonStart: "2026-12-09T00:00:00.000Z",
      instances: [
        { instanceMapId: 10, kind: "dungeon", bosses: [1, 2], difficulties: [1, 2], minLevel: 20 },
        { instanceMapId: 20, kind: "raid", bosses: [3], difficulties: [1], minLevel: 60 },
      ],
      kills: [kill], pullSummaries: [witness], finalBosses: new Set([1]), raidTiers: new Map([[20, 2]]),
      recorders: new Set([subject]), reports: { encounters: [], guildKills: [] }, guilds: new Map(), ...overrides,
    },
    completion: { achievements: new Map(), factions: new Map(), titles: new Map(), chains: new Map(), owned: [] },
    completionCoverage: new Map(), agreedQuests: null, contested: new Set(),
  };
}

const score = (overrides: Partial<ProgressFacts> = {}) => rankableProgression(ref, context(overrides), "own-kill-events");
const unranked = (reason: string) => ({ status: "unranked", value: null, reason });

describe("rankable progression evidence", () => {
  test("keeps v1 points and counts each witnessed boss and difficulty once", () => {
    const second = { ...kill, difficulty: 2 };
    const raid = { ...kill, encounterId: 3, instanceMapId: 20 };
    expect(score({
      kills: [kill, { ...kill }, second, raid],
      pullSummaries: [witness, { ...witness, difficulty: 2 }, { ...witness, encounterId: 3, instanceMapId: 20 }],
    })).toEqual({ status: "rankable", value: 26 });
  });

  test("unwitnessed kills add no points alongside a confirmed kill", () => {
    expect(score({ kills: [kill, { ...kill, encounterId: 2 }, { ...kill, difficulty: 2, addressHash: " " }],
      pullSummaries: [witness, { ...witness, difficulty: 2 }] })).toEqual({ status: "rankable", value: 3 });
  });

  test("requires independent address proof on both sides", () => {
    expect(score({ kills: [{ ...kill, addressHash: " " }] })).toEqual(unranked("unconfirmed"));
    for (const reportedAddress of ["", " ", kill.addressHash]) {
      expect(score({ pullSummaries: [{ ...witness, addressHash: reportedAddress }] })).toEqual(unranked("unconfirmed"));
    }
    expect(score({ pullSummaries: [{ ...witness, installId: ref.installId }] })).toEqual(unranked("unconfirmed"));
  });

  test("neither public reports nor a late witness can rank a kill", () => {
    expect(score({
      pullSummaries: [{ ...witness, capturedAt: "2026-12-11T16:10:01.000Z" }],
      reports: { encounters: [{ ...kill, installId: witness.installId }], guildKills: [] },
    })).toEqual(unranked("unconfirmed"));
  });

  test("legacy aggregates and readiness cannot establish recording coverage", () => {
    const lockouts = [{ instanceMapId: 10, killed: 2, total: 2 }];
    const ctx = { ...context(), lockouts };
    expect(rankableProgression(ref, ctx, "legacy-aggregate")).toEqual(unranked("legacy-aggregate"));
    expect(rankableProgression(ref, ctx, "unavailable")).toEqual(unranked("unavailable"));
    expect(rankableProgression(ref, ctx, "own-kill-events")).toEqual(score());
    const withoutRecorder = { ...context({ recorders: new Set() }), lockouts };
    expect(rankableProgression(ref, withoutRecorder, "own-kill-events")).toEqual(unranked("unavailable"));
  });

  test("an observed zero remains measurable after a seasonal reset", () => {
    expect(score({ kills: [], pullSummaries: [] })).toEqual({ status: "rankable", value: 0 });
    expect(score({ seasonStart: "2026-12-11T18:00:00.000Z" })).toEqual({ status: "rankable", value: 0 });
    expect(score({ seasonStart: "2026-12-11T18:00:00.000Z", kills: [{ ...kill, addressHash: " " }] })).toEqual({ status: "rankable", value: 0 });
    expect(score({ seasonStart: "unknown" })).toEqual(unranked("unavailable"));
  });
});
