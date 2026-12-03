import { describe, expect, test } from "vitest";
import { BOSS_LOOT_WINDOW_SECONDS, bossTimingTies, instanceBosses, instanceFactsFromRecords } from "../src/instances.js";

// SYNTHETIC records: install ids, creature ids and times are made up. Encounter 2732 in instance 389 stands for a boss
// whose ENCOUNTER_END, like Forever's, lists no creature.
const KILL = "2026-12-01T20:00:00Z";
const after = (seconds: number, from = KILL) => new Date(Date.parse(from) + seconds * 1000).toISOString();
const encounter = (installId: string, extra: object = {}) => ({
  kind: "encounter", installId, capturedAt: KILL, encounterId: 2732, name: "Oggleflint", instanceMapId: 389, success: true, size: 5, ...extra,
});
const loot = (installId: string, sourceNpcId: number, seconds: number, extra: object = {}) => ({
  kind: "loot", installId, capturedAt: after(seconds), sourceNpcId, lootType: "kill", sourceEvidence: "loot-api", items: [{ itemId: 14149, count: 1 }], ...extra,
});
const three = ["install-a", "install-b", "install-c"];
const tiesOf = (records: unknown[]) => instanceFactsFromRecords(records).timingTies ?? [];

describe("bossTimingTies", () => {
  test("three installs each loot the same creature 30 to 90 s after their kill: the boss is tied to it", () => {
    const records = three.flatMap((id, i) => [encounter(id), loot(id, 11517, 30 + i * 30)]);
    expect(tiesOf(records)).toEqual([{ instanceMapId: 389, encounterId: 2732, npcId: 11517, installs: 3 }]);
  });

  test("two installs are not enough", () => {
    expect(tiesOf(three.slice(0, 2).flatMap((id) => [encounter(id), loot(id, 11517, 54)]))).toEqual([]);
  });

  test("a window 10 minutes after the kill is not the boss's", () => {
    expect(tiesOf(three.flatMap((id) => [encounter(id), loot(id, 11517, 600)]))).toEqual([]);
    expect(BOSS_LOOT_WINDOW_SECONDS).toBe(120);
  });

  test("trash one install looted 20 s after the boss does not take the tie from the creature three installs looted", () => {
    const records = [...three.flatMap((id) => [encounter(id), loot(id, 11517, 50)]), loot("install-a", 11518, 20)];
    expect(tiesOf(records).map((t) => t.npcId)).toEqual([11517]);
  });

  test("two creatures every install looted after the kill: neither is tied", () => {
    const records = three.flatMap((id) => [encounter(id), loot(id, 11517, 30), loot(id, 11518, 40)]);
    expect(tiesOf(records)).toEqual([]);
  });

  test("a 40-player raid encounter ties the same way", () => {
    const raid = (id: string) => encounter(id, { encounterId: 663, name: "Lucifron", instanceMapId: 409, size: 40 });
    const records = three.flatMap((id) => [raid(id), loot(id, 12118, 45)]);
    expect(tiesOf(records)).toEqual([{ instanceMapId: 409, encounterId: 663, npcId: 12118, installs: 3 }]);
  });

  test("a wipe, a window before the kill, another install's window and a skinning window count for nothing", () => {
    const records = [
      encounter("install-a", { success: false }), loot("install-a", 11517, 30),
      encounter("install-b"), loot("install-b", 11517, -5),
      encounter("install-c"), loot("install-d", 11517, 30),
      encounter("install-e"), loot("install-e", 11517, 30, { lootType: "skinning" }),
    ];
    expect(tiesOf(records)).toEqual([]);
  });

  test("one install looting after many kills counts once", () => {
    const records = [0, 1, 2].flatMap((n) => [encounter("install-a", { capturedAt: after(n * 3600) }), loot("install-a", 11517, n * 3600 + 30)]);
    expect(tiesOf(records)).toEqual([]);
  });

  test("a creature that would be tied to two encounters is tied to neither", () => {
    const rows = three.flatMap((id) => [
      { installId: id, encounterId: 1, name: "One", instanceMapId: 36, success: true, npcIds: [], capturedAt: KILL },
      { installId: id, encounterId: 2, name: "Two", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(3600) },
    ]);
    const windows = three.flatMap((installId) => [{ installId, npcId: 7, t: Date.parse(after(30)) }, { installId, npcId: 7, t: Date.parse(after(3630)) }]);
    expect(bossTimingTies(rows, windows)).toEqual([]);
  });
});

describe("instanceBosses with timing ties", () => {
  const asOf = new Date("2026-12-02T00:00:00Z");

  test("a boss whose rows list no creature takes its timing tie, marked as such", () => {
    const facts = instanceFactsFromRecords(three.flatMap((id) => [encounter(id), loot(id, 11517, 54)]));
    expect(instanceBosses(facts.encounters, asOf, [], [], facts.timingTies).get(389)).toEqual([
      { encounterId: 2732, name: "Oggleflint", kills: 3, npcIds: [11517], tiedBy: "timing", reporters: 3, lastSeen: "2026-12-01T20:00:00.000Z" },
    ]);
    // Without the ties passed in, nothing changes.
    expect(instanceBosses(facts.encounters, asOf).get(389)![0]!.npcIds).toEqual([]);
  });

  test("a creature 3 installs agree the rows list comes first", () => {
    const facts = instanceFactsFromRecords(three.flatMap((id) => [encounter(id, { npcIds: [99] }), loot(id, 11517, 54)]));
    expect(facts.timingTies?.map((t) => t.npcId)).toEqual([11517]);
    const [boss] = instanceBosses(facts.encounters, asOf, [], [], facts.timingTies).get(389)!;
    expect(boss).toMatchObject({ npcIds: [99] });
    expect(boss!.tiedBy).toBeUndefined();
  });
});
