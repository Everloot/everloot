import { describe, expect, it } from "vitest";
import { nextProfessionTarget, planProfessionLeveling, type LevelingInput } from "../src/profession-leveling";
import fixture from "../../addon/tests/fixtures/profession-leveling-parity.json";

describe("profession leveling planner", () => {
  it("plans to the current cap, then the next known cap once it is reached", () => {
    const ranks = [{ cap: 75, nextCap: 150 }, { cap: 225, nextCap: 300 }];
    expect([nextProfessionTarget(74, 75, ranks), nextProfessionTarget(75, 75, ranks),
      nextProfessionTarget(225, 225, ranks), nextProfessionTarget(300, 300, ranks),
      nextProfessionTarget(150, 150, ranks)]).toEqual([75, 150, 300, 300, 150]);
  });
  for (const { name, input, expected } of fixture) {
    it(name, () => expect(planProfessionLeveling(input as unknown as LevelingInput)).toMatchObject(expected));
  }
});
