import { describe, expect, it } from "vitest";
import { planProfessionLeveling, type LevelingInput } from "../src/profession-leveling";
import fixture from "../../addon/tests/fixtures/profession-leveling-parity.json";

describe("profession leveling planner", () => {
  for (const { name, input, expected } of fixture) {
    it(name, () => expect(planProfessionLeveling(input as unknown as LevelingInput)).toMatchObject(expected));
  }
});
