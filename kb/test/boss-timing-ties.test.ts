import { describe, expect, test } from "vitest";
import { BOSS_LOOT_WINDOW_SECONDS, bossTimingTies, instanceBosses, instanceFactsFromRecords } from "../src/instances.js";

// SYNTHETIC records: install ids, creature ids and times are made up. Encounter 2732 in instance 389 stands for a boss
// whose ENCOUNTER_END, like Forever's, lists no creature. Night 1 and night 2 are two separate kills (two cohorts).
const NIGHT_1 = "2026-12-01T20:00:00Z";
const NIGHT_2 = "2026-12-02T20:00:00Z";
const after = (seconds: number, from = NIGHT_1) => new Date(Date.parse(from) + seconds * 1000).toISOString();
const encounter = (installId: string, extra: object = {}) => ({
  kind: "encounter", installId, capturedAt: NIGHT_1, encounterId: 2732, name: "Oggleflint", instanceMapId: 389, success: true, size: 5, ...extra,
});
const loot = (installId: string, sourceNpcId: number, seconds: number, extra: object = {}) => ({
  kind: "loot", installId, capturedAt: after(seconds), sourceNpcId, lootType: "kill", sourceEvidence: "loot-api", items: [{ itemId: 14149, count: 1 }], ...extra,
});
const BOSS = 11517, TRASH = 777;
const three = ["install-a", "install-b", "install-c"];
const others = ["install-d", "install-e", "install-f"];
const tiesOf = (records: unknown[], recheck: Parameters<typeof instanceFactsFromRecords>[1] = []) => instanceFactsFromRecords(records, recheck).timingTies ?? [];
/** One group's kill on `night`: each install looting `npcs(i)` in order, 10 s apart from +10 s. */
const kill = (installs: string[], night: string, npcs: (i: number) => number[], extra: object = {}) => {
  const shift = (Date.parse(night) - Date.parse(NIGHT_1)) / 1000;
  return installs.flatMap((id, i) => [
    encounter(id, { capturedAt: night, ...extra }),
    ...npcs(i).map((npcId, n) => loot(id, npcId, shift + 10 + n * 10)),
  ]);
};
const tie = (installs: number) => [{ instanceMapId: 389, encounterId: 2732, npcId: BOSS, installs }];

describe("bossTimingTies", () => {
  test("two groups of three loot the boss first, on two nights: the boss is tied to it", () => {
    expect(tiesOf([...kill(three, NIGHT_1, () => [BOSS, TRASH]), ...kill(others, NIGHT_2, () => [BOSS])])).toEqual(tie(6));
  });

  test("the same three installs on two nights are two kills and tie it", () => {
    expect(tiesOf([...kill(three, NIGHT_1, () => [BOSS]), ...kill(three, NIGHT_2, () => [BOSS])])).toEqual(tie(3));
  });

  test("one group cannot tie a boss by itself, however many installs it has", () => {
    expect(tiesOf(kill([...three, ...others], NIGHT_1, () => [BOSS]))).toEqual([]);
  });

  test("3-to-2 correlated trash: two installs loot the boss at +10 s, all three loot trash at +30 s; nothing is tied", () => {
    const records = [
      encounter("install-a"), loot("install-a", BOSS, 10), loot("install-a", TRASH, 30),
      encounter("install-b"), loot("install-b", BOSS, 10), loot("install-b", TRASH, 30),
      encounter("install-c"), loot("install-c", TRASH, 30),
    ];
    expect(tiesOf(records)).toEqual([]);
    // The same on a second night by other installs: the boss now has 4 of 6 and two cohorts, trash only 2.
    const second = records.map((r) => ({ ...r, installId: r.installId.replace("install-", "night2-"), capturedAt: after((Date.parse(r.capturedAt) - Date.parse(NIGHT_1)) / 1000, NIGHT_2) }));
    expect(tiesOf([...records, ...second])).toEqual(tie(4));
  });

  test("all three loot trash first in one group: trash leads, and one cohort ties nothing", () => {
    expect(tiesOf(kill(three, NIGHT_1, () => [TRASH, BOSS]))).toEqual([]);
  });

  test("one group unanimous on trash, the other on the boss: no majority, no tie", () => {
    expect(tiesOf([...kill(three, NIGHT_1, () => [BOSS]), ...kill(others, NIGHT_2, () => [TRASH, BOSS])])).toEqual([]);
  });

  test("a majority overall with both groups voting for the boss ties it", () => {
    const records = [...kill(three, NIGHT_1, () => [BOSS]), ...kill(others, NIGHT_2, (i) => (i === 0 ? [TRASH] : [BOSS]))];
    expect(tiesOf(records)).toEqual(tie(5));
  });

  test("installs whose kill owned no window count against the majority", () => {
    // 3 of 7 installs that killed it looted the boss: not more than half.
    const records = [...kill(["a", "b"], NIGHT_1, () => [BOSS]), ...kill(["c"], NIGHT_2, () => [BOSS]), ...kill(["d", "e", "f", "g"], NIGHT_2, () => [])];
    expect(tiesOf(records)).toEqual([]);
  });

  test("two installs are not enough", () => {
    expect(tiesOf([...kill(["install-a"], NIGHT_1, () => [BOSS]), ...kill(["install-b"], NIGHT_2, () => [BOSS])])).toEqual([]);
  });

  test("a window more than 2 minutes after the kill is not the boss's", () => {
    const late = (night: string) => three.flatMap((id) => [encounter(id, { capturedAt: night }), { ...loot(id, BOSS, 0), capturedAt: after(BOSS_LOOT_WINDOW_SECONDS + 1, night) }]);
    expect(tiesOf([...late(NIGHT_1), ...late(NIGHT_2)])).toEqual([]);
    expect(BOSS_LOOT_WINDOW_SECONDS).toBe(120);
  });

  test("a loot window with a map or position was opened outdoors and never votes", () => {
    // Three Deadmines kills, then three Stormwind loot windows at +100 s, on two nights.
    const outdoors = (night: string, ids: string[]) => ids.flatMap((id) => [
      encounter(id, { capturedAt: night, instanceMapId: 36, encounterId: 2748, name: "Edwin VanCleef" }),
      { ...loot(id, TRASH, 0, { mapId: 1453, x: 60.1, y: 70.2 }), capturedAt: after(100, night) },
    ]);
    expect(tiesOf([...outdoors(NIGHT_1, three), ...outdoors(NIGHT_2, others)])).toEqual([]);
  });

  test("empty windows never vote; the first window with items does", () => {
    const records = [NIGHT_1, NIGHT_2].flatMap((night, n) => (n ? others : three).flatMap((id) => [
      encounter(id, { capturedAt: night }),
      { ...loot(id, TRASH, 0, { sourceEvidence: "empty-window", items: [] }), capturedAt: after(5, night) },
      { ...loot(id, BOSS, 0), capturedAt: after(15, night) },
    ]));
    expect(tiesOf(records)).toEqual(tie(6));
  });

  test("a window goes to the install's closest kill before it: +90 s after kill A and +10 s after kill B votes for B only", () => {
    const rows = [...three, ...others].flatMap((id, i) => {
      const night = i < 3 ? 0 : 86_400;
      return [
        { installId: id, encounterId: 1, name: "A", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(night) },
        { installId: id, encounterId: 2, name: "B", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(night + 80) },
      ];
    });
    const windows = [...three, ...others].map((installId, i) => ({ installId, npcId: 7, t: Date.parse(after((i < 3 ? 0 : 86_400) + 90)) }));
    expect(bossTimingTies(rows, windows)).toEqual([{ instanceMapId: 36, encounterId: 2, npcId: 7, installs: 6 }]);
  });

  test("a wipe, a window before the kill, another install's window and a skinning window count for nothing", () => {
    const night = (n: number) => (n ? NIGHT_2 : NIGHT_1);
    const records = [0, 1].flatMap((n) => [
      encounter(`a${n}`, { success: false, capturedAt: night(n) }), loot(`a${n}`, BOSS, n * 86_400 + 30),
      encounter(`b${n}`, { capturedAt: night(n) }), loot(`b${n}`, BOSS, n * 86_400 - 5),
      encounter(`c${n}`, { capturedAt: night(n) }), loot(`d${n}`, BOSS, n * 86_400 + 30),
      encounter(`e${n}`, { capturedAt: night(n) }), loot(`e${n}`, BOSS, n * 86_400 + 30, { lootType: "skinning" }),
    ]);
    expect(tiesOf(records)).toEqual([]);
  });

  test("a creature that would be tied to two encounters is tied to neither", () => {
    const rows = [...three, ...others].flatMap((id, i) => {
      const night = i < 3 ? 0 : 86_400;
      return [
        { installId: id, encounterId: 1, name: "One", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(night) },
        { installId: id, encounterId: 2, name: "Two", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(night + 3600) },
      ];
    });
    const windows = [...three, ...others].flatMap((installId, i) => {
      const night = i < 3 ? 0 : 86_400;
      return [{ installId, npcId: 7, t: Date.parse(after(night + 30)) }, { installId, npcId: 7, t: Date.parse(after(night + 3630)) }];
    });
    expect(bossTimingTies(rows, windows)).toEqual([]);
  });

  test("a creature 3 installs list on another encounter cannot be tied by timing", () => {
    const timed = [...kill(three, NIGHT_1, () => [644]), ...kill(others, NIGHT_2, () => [644])];
    expect(tiesOf(timed).map((t) => t.npcId)).toEqual([644]);
    const listed = three.map((id) => encounter(id, { encounterId: 2733, name: "Other", capturedAt: after(7200), npcIds: [644] }));
    expect(tiesOf([...timed, ...listed])).toEqual([]);
  });

  test("an encounter any install's rows list a creature for gets no timing tie, agreed or pending", () => {
    const timed = [...kill(three, NIGHT_1, () => [BOSS]), ...kill(others, NIGHT_2, () => [BOSS])];
    const pending = [encounter("install-g", { capturedAt: after(7200), npcIds: [99] })];
    expect(tiesOf([...timed, ...pending])).toEqual([]);
  });

  test("a recheck scope cuts the votes: three kills with loot before it and three after without loot tie nothing", () => {
    const scope = [{ since: "2026-12-02T00:00:00Z", source: "test", type: "bosses" as const, ids: [2732] }];
    const before = [...kill(three, NIGHT_1, () => [BOSS]), ...kill(others, after(3600), () => [BOSS])];
    const afterCut = kill(["install-g", "install-h", "install-i"], NIGHT_2, () => []);
    expect(tiesOf([...before, ...afterCut])).toEqual(tie(6));
    expect(tiesOf([...before, ...afterCut], scope)).toEqual([]);
    // A scope on the candidate creature cuts the same way.
    expect(tiesOf([...before, ...afterCut], [{ ...scope[0]!, ids: [BOSS] }])).toEqual([]);
  });

  test("a 40-player raid encounter ties the same way", () => {
    const raid = { encounterId: 663, name: "Lucifron", instanceMapId: 409, size: 40 };
    const records = [...kill(three, NIGHT_1, () => [12118], raid), ...kill(others, NIGHT_2, () => [12118], raid)];
    expect(tiesOf(records)).toEqual([{ instanceMapId: 409, encounterId: 663, npcId: 12118, installs: 6 }]);
  });
});

describe("instanceBosses with timing ties", () => {
  const asOf = new Date("2026-12-03T00:00:00Z");

  test("a boss whose rows list no creature takes its timing tie, marked as such", () => {
    const facts = instanceFactsFromRecords([...kill(three, NIGHT_1, () => [BOSS]), ...kill(three, NIGHT_2, () => [BOSS])]);
    expect(instanceBosses(facts.encounters, asOf, [], [], facts.timingTies).get(389)).toEqual([
      { encounterId: 2732, name: "Oggleflint", kills: 6, npcIds: [BOSS], tiedBy: "timing", reporters: 3, lastSeen: "2026-12-02T20:00:00.000Z" },
    ]);
    // Without the ties passed in, nothing changes.
    expect(instanceBosses(facts.encounters, asOf).get(389)![0]!.npcIds).toEqual([]);
  });

  test("a creature 3 installs agree the rows list is shown and no timing tie is made", () => {
    const facts = instanceFactsFromRecords([...kill(three, NIGHT_1, () => [BOSS], { npcIds: [99] }), ...kill(three, NIGHT_2, () => [BOSS], { npcIds: [99] })]);
    expect(facts.timingTies).toBeUndefined();
    const [boss] = instanceBosses(facts.encounters, asOf, [], [], facts.timingTies).get(389)!;
    expect(boss).toMatchObject({ npcIds: [99] });
    expect(boss!.tiedBy).toBeUndefined();
  });
});
