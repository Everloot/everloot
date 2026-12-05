import { describe, expect, it } from "vitest";
import { MAX_QUESTS } from "@kb/armory/details";
import { evaluateAttunement, type AttunementChain } from "./attunements";

const chain: AttunementChain = {
  id: "test-raid", name: "Test raid", kind: "raid", instanceId: 1, opensAt: 200,
  routes: [
    { faction: "Alliance", finish: [4], steps: [
      { id: 1, name: "First starting quest", phase: "before" },
      { id: 2, name: "Alternate starting quest", phase: "before" },
      { id: 3, name: "Separate objective", phase: "inside" },
      { id: 4, name: "Final quest", phase: "after", allOf: [3], anyOf: [1, 2] },
    ] },
    { faction: "Horde", steps: [{ id: 5, name: "Horde starting quest", phase: "before" }] },
  ],
};

const asOf = "2026-12-01T12:00:00.000Z";
const snapshot = (completed: number[]) => ({ asOf, completed });
const statuses = (progress: ReturnType<typeof evaluateAttunement>) => progress.steps.map(({ state }) => state);

describe("Armory attunement progress", () => {
  it("shows parallel starters and resolves both prerequisite groups on the applicable faction route", () => {
    expect(statuses(evaluateAttunement(chain, "Alliance", snapshot([]), 199))).toEqual(["next", "next", "next", "blocked"]);
    expect(statuses(evaluateAttunement(chain, "Alliance", snapshot([2]), 199))).toEqual(["next", "complete", "next", "blocked"]);
    expect(statuses(evaluateAttunement(chain, "Alliance", snapshot([2, 3]), 199))).toEqual(["next", "complete", "complete", "next"]);
    expect(evaluateAttunement(chain, "Horde", snapshot([1]), 199).steps.map(({ step }) => step.id)).toEqual([5]);
  });

  it("records the final quest without inferring which route the player followed", () => {
    const progress = evaluateAttunement(chain, "Alliance", snapshot([2, 3, 4]), 200);
    expect(progress.complete).toBe(true);
    expect(progress.steps.filter(({ state }) => state === "complete").map(({ step }) => step.id)).toEqual([2, 3, 4]);
  });

  it("leaves an unverified quest dependency unknown unless the quest was recorded as complete", () => {
    const unverified: AttunementChain = { ...chain, routes: [
      { faction: "Both", steps: [{ id: 6, name: "Unverified pickup", phase: "before", prerequisitesUnverified: true }] },
    ] };
    expect(statuses(evaluateAttunement(unverified, "Horde", snapshot([]), 200))).toEqual(["unknown"]);
    expect(statuses(evaluateAttunement(unverified, "Horde", snapshot([6]), 200))).toEqual(["complete"]);
  });

  it("uses the verified minimum level independently of quest history and favors recorded completion", () => {
    const levelGate: AttunementChain = { ...chain, routes: [
      { faction: "Both", steps: [{ id: 6, name: "Level-gated quest", phase: "before", minLevel: 55 }] },
    ] };
    expect(statuses(evaluateAttunement(levelGate, "Horde", undefined, 200, 54))).toEqual(["blocked"]);
    expect(statuses(evaluateAttunement(levelGate, "Horde", snapshot([]), 200))).toEqual(["unknown"]);
    expect(statuses(evaluateAttunement(levelGate, "Horde", snapshot([]), 200, 55))).toEqual(["next"]);
    expect(statuses(evaluateAttunement(levelGate, "Horde", snapshot([6]), 200, 54))).toEqual(["complete"]);
  });

  it("distinguishes a missing or potentially capped read from an empty completed-quest list", () => {
    expect(statuses(evaluateAttunement(chain, "Alliance", undefined, 200))).toEqual(["unknown", "unknown", "unknown", "unknown"]);
    const capped = evaluateAttunement(chain, "Alliance", snapshot([2, ...Array.from({ length: MAX_QUESTS - 1 }, (_, i) => i + 10)]), 200);
    expect(statuses(capped)).toEqual(["unknown", "complete", "unknown", "unknown"]);
    expect(capped.asOf).toBe(asOf);
    expect(capped.maybeTruncated).toBe(true);
    expect(statuses(evaluateAttunement(chain, "Horde", snapshot([]), 200))).toEqual(["next"]);
  });

  it("keeps an announced opening separate from progress and leaves unverified requirements unknown", () => {
    const announced = { ...chain, instanceId: undefined, routes: [] };
    const before = evaluateAttunement(announced, "Alliance", snapshot([]), 199);
    expect(before).toMatchObject({ upcoming: true, route: undefined, complete: false, steps: [] });
    expect(evaluateAttunement(announced, "Alliance", snapshot([]), 200).upcoming).toBe(false);
  });
});
