import { mkdtemp, open, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSimulationRequest, readSimulationResult, runLocalSimulation, SIMULATION_ENGINE, SIMULATION_SCENARIO,
} from "../src/main/simulation";

const assumptions = { legacyPerks: "none", pet: "none" };
const trees = [
  [[105813, 5], [105812, 2], [105810, 5], [105809, 2], [105806, 1], [105803, 1]],
  [
    [105796, 5], [105795, 5], [105794, 5], [105790, 1], [105797, 2], [105788, 3],
    [105786, 1], [105785, 3], [105784, 3], [105782, 3], [105781, 1],
  ],
  [[105778, 3]],
];

function snapshot(staff = 944) {
  return {
    schemaVersion: 1,
    kind: "characterSnapshot",
    clientBuild: "1.60.1.71309",
    observedAt: 1796716800,
    class: "MAGE",
    race: "Human",
    level: 60,
    equipment: Array.from({ length: 20 }, (_, slot) => ({
      slot, item: slot === 16 ? `item:${staff}::::::::60:1482:::::` : null,
    })),
    talents: {
      group: 1,
      treeId: 1112,
      specId: 1482,
      nodes: trees.flat().map(([nodeId, ranks]) => ({ nodeId, ranks })),
    },
    missingInputs: ["legacyPerks", "pet", "scenario", "engineDataRevision"],
  };
}

function build(profile = snapshot()) {
  return buildSimulationRequest(JSON.stringify(profile), assumptions);
}

describe("local Forever simulation", () => {
  it("maps addon slots and purchased ranks to the pinned reproducible Mage request", () => {
    const { request, profile } = build();
    const mage = request.raid.parties[0].players[0];
    expect(profile).toEqual({
      class: "MAGE", race: "Human", level: 60, observedAt: 1796716800,
      equippedItems: 1, allocatedTalentRanks: 51,
    });
    expect(mage.race).toBe("RaceHuman");
    expect(mage.talentsString).toBe("050205200100100000-55500001230133031-003000000000000000");
    expect(mage.equipment.items).toHaveLength(17);
    expect(mage.equipment.items[14]).toEqual({ id: 944 });
    expect(mage.equipment.items[15]).toEqual({});
    expect(mage.rotation.priorityList).toEqual([{ action: { castSpell: { spellId: { spellId: 10151 } } } }]);
    expect(request.encounter).toMatchObject({ duration: 60, durationVariation: 0, targets: [{ level: 63, tankIndex: -1 }] });
    expect(request.simOptions).toEqual({ iterations: 1000, randomSeed: "15171" });
  });

  it("requires a matching build, complete snapshot and explicit Legacy and pet choices", () => {
    const profile = snapshot();
    expect(() => build({ ...profile, clientBuild: "1.60.1.71139" })).toThrow(/1\.60\.1\.71309/);
    expect(() => build({ ...profile, race: "Gnome" })).toThrow(/Human Mage/);
    expect(() => build({ ...profile, level: 59 })).toThrow(/level 60/);
    expect(() => build({ ...profile, missingInputs: [] })).toThrow(/snapshot/);
    expect(() => buildSimulationRequest(JSON.stringify(profile), { legacyPerks: "none" })).toThrow(/Legacy.*pet/);
    expect(() => buildSimulationRequest(JSON.stringify(profile), { ...assumptions, buffs: "some" })).toThrow(/Legacy.*pet/);
    expect(() => buildSimulationRequest("{", assumptions)).toThrow(/JSON/);
  });

  it("rejects unknown, duplicate, over-ranked and choice nodes", () => {
    const profile = snapshot();
    const nodes = profile.talents.nodes;
    for (const node of [{ nodeId: 1, ranks: 1 }, nodes[0], { nodeId: 105815, ranks: 3 },
      { nodeId: 105815, ranks: 1, choice: 0 }]) {
      expect(() => build({ ...profile, talents: { ...profile.talents, nodes: [...nodes, node] } })).toThrow(/talent/);
    }
  });

  it("rejects missing and duplicate slots, item modifiers and unverified item placement", () => {
    const profile = snapshot();
    expect(() => build({ ...profile, equipment: profile.equipment.slice(1) })).toThrow(/20 equipment slots/);
    profile.equipment[19] = profile.equipment[18];
    expect(() => build(profile)).toThrow(/equipment slot/);
    for (const item of ["item:999999", "item:944:7662", "item:944::::::-5", "item:944::::::::60:1482:::1:286"]) {
      const equipped = snapshot();
      equipped.equipment[16].item = item;
      expect(() => build(equipped)).toThrow(/equipment slot 16/);
    }
    profile.equipment = snapshot().equipment;
    profile.equipment[1].item = "item:944";
    expect(() => build(profile)).toThrow(/equipment slot 1/);
  });

  it("accepts complete finite engine output including zero DPS and rejects failures", () => {
    const output = {
      error: null,
      iterationsDone: SIMULATION_SCENARIO.iterations,
      encounterMetrics: { targets: [{}] },
      raidMetrics: { parties: [{ players: [{ dps: { avg: 0, stdev: 0, min: 0, max: 0 } }] }] },
    };
    expect(readSimulationResult(JSON.stringify(output))).toEqual({
      averageDps: 0, standardDeviationDps: 0, minimumDps: 0, maximumDps: 0, iterations: 1000,
    });
    expect(() => readSimulationResult(JSON.stringify({ ...output, error: { message: "private output" } }))).toThrow(
      "WoWSims could not complete this scenario.",
    );
    expect(() => readSimulationResult(JSON.stringify({ ...output, iterationsDone: 999 }))).toThrow(/incomplete/);
    output.raidMetrics.parties[0].players[0].dps.avg = Infinity;
    expect(() => readSimulationResult(JSON.stringify(output))).toThrow(/DPS/);
  });

  it.skipIf(process.platform !== "win32" || process.arch !== "x64")("rejects an executable with the right name and size but wrong hash", async () => {
    const folder = await mkdtemp(join(tmpdir(), "everloot-sim-fake-"));
    const path = join(folder, "wowsimcli.exe");
    try {
      const file = await open(path, "wx");
      try {
        await file.truncate(34_483_712);
      } finally {
        await file.close();
      }
      await expect(runLocalSimulation(JSON.stringify(snapshot()), path, assumptions)).rejects.toThrow(/official WoWSims/);
    } finally {
      await rm(path, { force: true });
      await rmdir(folder);
    }
  });

  it.skipIf(!process.env.EVERLOOT_SIM_TEST_CLI)("runs two synthetic setups with the verified offline CLI", async () => {
    const executable = process.env.EVERLOOT_SIM_TEST_CLI!;
    const first = await runLocalSimulation(JSON.stringify(snapshot()), executable, assumptions);
    const second = await runLocalSimulation(JSON.stringify(snapshot(13937)), executable, assumptions);
    expect(first.engine).toEqual(SIMULATION_ENGINE);
    expect(first.scenario).toEqual(SIMULATION_SCENARIO);
    expect(first.averageDps).toBeCloseTo(115.46142306458, 8);
    expect(second.averageDps).toBeCloseTo(104.96508370576, 8);
    expect(first.iterations).toBe(1000);
    expect(second.iterations).toBe(1000);
  }, 30_000);
});
