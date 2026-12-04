import { describe, expect, test } from "vitest";
import recheckFile from "../curated/recheck.json";
import { RecheckFile } from "../src/coverage.js";
import { recheckLootRecords } from "../src/drop-rollup.js";
import { BOSS_LOOT_WINDOW_SECONDS, bossTimingTies, instanceBosses, instanceFactsFromRecords } from "../src/instances.js";
import { lootTablesFromRecords, npcLootTable } from "../src/loot-tables.js";

// SYNTHETIC records: install ids and times are made up. Encounter and creature ids are the candidate list's
// (kb/curated/boss-creatures.json): Oggleflint (389/2732) is creature 11517. Like Forever's, the encounter rows list no creature.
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

describe("bossTimingTies: a listed creature is confirmed", () => {
  test("a dungeon boss: three installs on one night loot it first, and it is tied", () => {
    expect(tiesOf(kill(three, NIGHT_1, () => [BOSS, TRASH]))).toEqual(tie(3));
  });

  test("Onyxia: three installs in one 40-player kill loot her, and she is tied", () => {
    const onyxia = { encounterId: 1084, name: "Onyxia", instanceMapId: 249, size: 40 };
    expect(tiesOf(kill(three, NIGHT_1, () => [10184], onyxia))).toEqual([{ instanceMapId: 249, encounterId: 1084, npcId: 10184, installs: 3 }]);
  });

  test("two installs are not enough", () => {
    expect(tiesOf(kill(["install-a", "install-b"], NIGHT_1, () => [BOSS]))).toEqual([]);
  });

  test("an encounter with no candidate list gets no tie, however many installs loot one creature", () => {
    const rahuz = { encounterId: 3078, name: "Rahuz", instanceMapId: 13 };
    expect(tiesOf(kill([...three, ...others], NIGHT_1, () => [TRASH], rahuz))).toEqual([]);
  });

  test("a group fight ties each listed creature 3 installs loot first", () => {
    // Sneed (36/2742) lists Sneed's Shredder 642 and Sneed 643.
    const sneed = { encounterId: 2742, name: "Sneed", instanceMapId: 36 };
    expect(tiesOf([...kill(three, NIGHT_1, () => [642, 643], sneed), ...kill(others, NIGHT_2, () => [643, 642], sneed)])).toEqual([
      { instanceMapId: 36, encounterId: 2742, npcId: 642, installs: 3 },
      { instanceMapId: 36, encounterId: 2742, npcId: 643, installs: 3 },
    ]);
  });
});

describe("bossTimingTies: the reviewers' inputs", () => {
  test("3-to-2 correlated trash: trash cannot vote, so two boss votes tie nothing and a third ties the boss", () => {
    const records = [
      encounter("install-a"), loot("install-a", BOSS, 10), loot("install-a", TRASH, 30),
      encounter("install-b"), loot("install-b", BOSS, 10), loot("install-b", TRASH, 30),
      encounter("install-c"), loot("install-c", TRASH, 30),
    ];
    expect(tiesOf(records)).toEqual([]);
    // install-c loots the boss after the trash: its kill's first candidate window is the boss.
    expect(tiesOf([...records, loot("install-c", BOSS, 40)])).toEqual(tie(3));
  });

  test("6 of 6 loot trash first: trash is ignored and the boss each looted next is tied; trash alone ties nothing", () => {
    expect(tiesOf([...kill(three, NIGHT_1, () => [TRASH, BOSS]), ...kill(others, NIGHT_2, () => [TRASH, BOSS])])).toEqual(tie(6));
    expect(tiesOf([...kill(three, NIGHT_1, () => [TRASH]), ...kill(others, NIGHT_2, () => [TRASH])])).toEqual([]);
  });

  test("repeated installs across nights: two installs are two voters however many kills they report", () => {
    const nights = [0, 1, 2, 3].map((d) => after(d * 86_400));
    expect(tiesOf(nights.flatMap((night) => kill(["install-a", "install-b"], night, () => [BOSS])))).toEqual([]);
    expect(tiesOf(nights.flatMap((night) => kill(["install-a", "install-b"], night, () => [TRASH])))).toEqual([]);
  });

  test("mapless outdoor loot: a window with no map or position on a creature the encounter does not list never votes", () => {
    const vanCleef = { encounterId: 2747, name: "Edwin VanCleef", instanceMapId: 36 };
    // Legacy outdoor rows had no map or position; a failed position drops the map too.
    const records = three.flatMap((id) => [encounter(id, vanCleef), loot(id, TRASH, 100)]);
    expect(tiesOf(records)).toEqual([]);
    // Nor does a window on another encounter's boss: 11517 is Oggleflint's, not VanCleef's.
    expect(tiesOf(three.flatMap((id) => [encounter(id, vanCleef), loot(id, BOSS, 100)]))).toEqual([]);
    // Without a map or position, the listed boss counts.
    expect(tiesOf(three.flatMap((id) => [encounter(id, vanCleef), loot(id, 639, 30)])))
      .toEqual([{ instanceMapId: 36, encounterId: 2747, npcId: 639, installs: 3 }]);
  });

  test("outdoor windows never vote, even on a listed creature: a map or position means the addon was outdoors", () => {
    const onyxia = { encounterId: 1084, name: "Onyxia", instanceMapId: 249, size: 40 };
    const at = (extra: object) => three.flatMap((id) => [encounter(id, onyxia), loot(id, 10184, 10, extra)]);
    expect(tiesOf(at({ mapId: 1414, x: 52.1, y: 76.3 }))).toEqual([]);
    expect(tiesOf(at({ mapId: 1414 }))).toEqual([]);
    expect(tiesOf(at({ x: 52.1 }))).toEqual([]);
    expect(tiesOf(at({ y: 76.3 }))).toEqual([]);
    expect(tiesOf(at({}))).toEqual([{ instanceMapId: 249, encounterId: 1084, npcId: 10184, installs: 3 }]);
  });

  test("one fight under two encounter ids at the same second: the window abstains, whatever the input order", () => {
    // Ghamoo-ra 4887 is listed for 48/2761 and 48/2916 (the classic and Forever ids of one fight).
    const classic = { encounterId: 2761, name: "Ghamoo-ra", instanceMapId: 48 };
    const forever = { encounterId: 2916, name: "Ghamoo-ra", instanceMapId: 48 };
    const records = three.flatMap((id) => [encounter(id, classic), encounter(id, forever), loot(id, 4887, 10)]);
    expect(tiesOf(records)).toEqual([]);
    const reversed = three.flatMap((id) => [encounter(id, forever), encounter(id, classic), loot(id, 4887, 10)]);
    expect(tiesOf(reversed)).toEqual([]);
    // With only the Forever id reported, the window has one kill and votes.
    expect(tiesOf(three.flatMap((id) => [encounter(id, forever), loot(id, 4887, 10)])))
      .toEqual([{ instanceMapId: 48, encounterId: 2916, npcId: 4887, installs: 3 }]);
  });

  test("same second: a trash window beside the boss's no longer matters; two listed creatures in the first second abstain", () => {
    expect(tiesOf(three.flatMap((id) => [encounter(id), loot(id, TRASH, 10), loot(id, BOSS, 10)]))).toEqual(tie(3));
    const sneed = { encounterId: 2742, name: "Sneed", instanceMapId: 36 };
    const split = [...three, ...others].flatMap((id) => [encounter(id, sneed), loot(id, 643, 10), loot(id, 642, 10)]);
    expect(tiesOf(split)).toEqual([]);
    // A second apart, the first is the kill's vote.
    expect(tiesOf(three.flatMap((id) => [encounter(id, sneed), loot(id, 643, 10), loot(id, 642, 11)])))
      .toEqual([{ instanceMapId: 36, encounterId: 2742, npcId: 643, installs: 3 }]);
  });

  test("recheck with mixed dates: only kills strictly after the latest matching date count", () => {
    const scopes = [
      { since: "2026-11-20T00:00:00Z", source: "older", type: "bosses" as const, ids: [2732] },
      { since: "2026-12-02T00:00:00Z", source: "newer", type: "bosses" as const, ids: [2732] },
      { since: "2026-12-05T00:00:00Z", source: "another boss", type: "bosses" as const, ids: [9999] },
    ];
    const before = kill(three, NIGHT_1, () => [BOSS]); // 12/01, before the newer date
    const afterTwo = kill(["install-g", "install-h"], NIGHT_2, () => [BOSS]); // 12/02, after it
    expect(tiesOf([...before, ...afterTwo])).toEqual(tie(5));
    // Pre-cutoff votes are dropped before counting, even though the older votes alone reached three.
    expect(tiesOf([...before, ...afterTwo], scopes)).toEqual([]);
    expect(tiesOf([...before, ...afterTwo, ...kill(["install-i"], NIGHT_2, () => [BOSS])], scopes)).toEqual(tie(3));
    // A kill at the cut-off itself does not count.
    expect(tiesOf(kill(three, "2026-12-02T00:00:00Z", () => [BOSS]), scopes)).toEqual([]);
    // A scope on the listed creature cuts the same way.
    expect(tiesOf([...before, ...afterTwo], [{ ...scopes[1]!, ids: [BOSS] }])).toEqual([]);
  });

  test("explicit reservation on another map: a creature 3 installs list for another encounter cannot be tied by timing", () => {
    const listed = three.map((id) => encounter(id, { instanceMapId: 36, encounterId: 2741, name: "Rhahk'Zor", capturedAt: after(7200), npcIds: [BOSS] }));
    expect(tiesOf(kill(three, NIGHT_1, () => [BOSS]))).toEqual(tie(3));
    expect(tiesOf([...kill(three, NIGHT_1, () => [BOSS]), ...listed])).toEqual([]);
  });

  test("pending id: an encounter any install's rows list a creature for gets no timing tie", () => {
    const pending = [encounter("install-g", { capturedAt: after(7200), npcIds: [99] })];
    expect(tiesOf([...kill(three, NIGHT_1, () => [BOSS]), ...pending])).toEqual([]);
  });

  test("wipes, a window before the kill, another install's window, a skinning window and a late window count for nothing", () => {
    const records = [
      encounter("a", { success: false }), loot("a", BOSS, 30),
      encounter("b"), loot("b", BOSS, -5),
      encounter("c"), loot("d", BOSS, 30),
      encounter("e"), loot("e", BOSS, 30, { lootType: "skinning" }),
      encounter("f"), loot("f", BOSS, BOSS_LOOT_WINDOW_SECONDS + 1),
      encounter("g"), loot("g", BOSS, 30, { sourceEvidence: "empty-window", items: [] }),
    ];
    expect(tiesOf(records)).toEqual([]);
    expect(BOSS_LOOT_WINDOW_SECONDS).toBe(120);
  });
});

describe("bossTimingTies: kills and windows", () => {
  test("a window goes to the closest earlier kill whose encounter lists its creature", () => {
    // Oggleflint (2732, 11517) at 0, Taragaman (2733, 11520) at +80; at +90 each install loots both bosses.
    const rows = three.flatMap((installId) => [
      { installId, encounterId: 2732, name: "Oggleflint", instanceMapId: 389, success: true, npcIds: [], capturedAt: after(0) },
      { installId, encounterId: 2733, name: "Taragaman", instanceMapId: 389, success: true, npcIds: [], capturedAt: after(80) },
    ]);
    const windows = three.flatMap((installId) => [11517, 11520].map((npcId) => ({ installId, npcId, t: Date.parse(after(90)) })));
    expect(bossTimingTies(rows, windows)).toEqual([
      { instanceMapId: 389, encounterId: 2732, npcId: 11517, installs: 3 },
      { instanceMapId: 389, encounterId: 2733, npcId: 11520, installs: 3 },
    ]);
  });

  test("a creature that would be tied to two encounters is tied to neither", () => {
    const candidates = new Map([["36|1", [7]], ["36|2", [7]]]);
    const rows = three.flatMap((installId) => [
      { installId, encounterId: 1, name: "One", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(0) },
      { installId, encounterId: 2, name: "Two", instanceMapId: 36, success: true, npcIds: [], capturedAt: after(3600) },
    ]);
    const windows = three.flatMap((installId) => [30, 3630].map((s) => ({ installId, npcId: 7, t: Date.parse(after(s)) })));
    expect(bossTimingTies(rows, windows, { candidates })).toEqual([]);
  });
});

describe("bossTimingTies: windows that name their encounter", () => {
  const ghamoo = { classic: { encounterId: 2761, name: "Ghamoo-ra", instanceMapId: 48 }, forever: { encounterId: 2916, name: "Ghamoo-ra", instanceMapId: 48 } };

  test("one fight under two encounter ids: a window naming one of them votes for it instead of abstaining", () => {
    const named = three.flatMap((id) => [encounter(id, ghamoo.classic), encounter(id, ghamoo.forever),
      loot(id, 4887, 10, { instanceMapId: 48, encounterId: 2916 })]);
    expect(tiesOf(named)).toEqual([{ instanceMapId: 48, encounterId: 2916, npcId: 4887, installs: 3 }]);
  });

  test("the closer kill by time loses to the kill the window names", () => {
    // Oggleflint (2732) at 0, Taragaman (2733) at +80; both list 11517 here, and each window names Oggleflint.
    const candidates = new Map([["389|2732", [11517]], ["389|2733", [11517, 11520]]]);
    const rows = three.flatMap((installId) => [
      { installId, encounterId: 2732, name: "Oggleflint", instanceMapId: 389, success: true, npcIds: [], capturedAt: after(0) },
      { installId, encounterId: 2733, name: "Taragaman", instanceMapId: 389, success: true, npcIds: [], capturedAt: after(80) },
    ]);
    const t = Date.parse(after(90));
    const byTime = three.map((installId) => ({ installId, npcId: 11517, t }));
    expect(bossTimingTies(rows, byTime, { candidates })).toEqual([{ instanceMapId: 389, encounterId: 2733, npcId: 11517, installs: 3 }]);
    const named = three.map((installId) => ({ installId, npcId: 11517, t, instanceMapId: 389, encounterId: 2732 }));
    expect(bossTimingTies(rows, named, { candidates })).toEqual([{ instanceMapId: 389, encounterId: 2732, npcId: 11517, installs: 3 }]);
  });

  test("a named window replaces a first vote by time alone, and later windows by time do not displace it", () => {
    const sneed = { encounterId: 2742, name: "Sneed", instanceMapId: 36 };
    const records = three.flatMap((id) => [encounter(id, sneed), loot(id, 642, 10), loot(id, 643, 20, { instanceMapId: 36, encounterId: 2742 }), loot(id, 642, 30)]);
    expect(tiesOf(records)).toEqual([{ instanceMapId: 36, encounterId: 2742, npcId: 643, installs: 3 }]);
  });

  test("a window naming another encounter, another instance, or no kill in the last two minutes votes for nothing", () => {
    expect(tiesOf(three.flatMap((id) => [encounter(id), loot(id, BOSS, 10, { instanceMapId: 389, encounterId: 2733 })]))).toEqual([]);
    expect(tiesOf(three.flatMap((id) => [encounter(id), loot(id, BOSS, 10, { instanceMapId: 36, encounterId: 2732 })]))).toEqual([]);
    expect(tiesOf(three.flatMap((id) => [encounter(id), loot(id, BOSS, BOSS_LOOT_WINDOW_SECONDS + 1, { instanceMapId: 389, encounterId: 2732 })]))).toEqual([]);
    // Naming the kill it follows, it counts as any window would.
    expect(tiesOf(three.flatMap((id) => [encounter(id), loot(id, BOSS, 10, { instanceMapId: 389, encounterId: 2732 })]))).toEqual(tie(3));
  });

  test("older rows without the ids keep the timing path, alongside named ones", () => {
    const mixed = [...kill(["install-a", "install-b"], NIGHT_1, () => [BOSS]),
      encounter("install-c"), loot("install-c", BOSS, 10, { instanceMapId: 389, encounterId: 2732 })];
    expect(tiesOf(mixed)).toEqual(tie(3));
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

  test("a group fight shows each tied creature", () => {
    const sneed = { encounterId: 2742, name: "Sneed", instanceMapId: 36 };
    const facts = instanceFactsFromRecords([...kill(three, NIGHT_1, () => [642], sneed), ...kill(others, NIGHT_2, () => [643], sneed)]);
    expect(instanceBosses(facts.encounters, asOf, [], [], facts.timingTies).get(36)![0]).toMatchObject({ npcIds: [642, 643], tiedBy: "timing" });
  });

  test("a creature 3 installs agree the rows list is shown and no timing tie is made", () => {
    const facts = instanceFactsFromRecords([...kill(three, NIGHT_1, () => [BOSS], { npcIds: [99] }), ...kill(three, NIGHT_2, () => [BOSS], { npcIds: [99] })]);
    expect(facts.timingTies).toBeUndefined();
    const [boss] = instanceBosses(facts.encounters, asOf, [], [], facts.timingTies).get(389)!;
    expect(boss).toMatchObject({ npcIds: [99] });
    expect(boss!.tiedBy).toBeUndefined();
  });
});

describe("a tied boss's loot table", () => {
  // The drops restart in kb/curated/recheck.json (2026-11-17) is global: it names no source.
  const scopes = RecheckFile.parse(recheckFile).scopes;
  const tableOf = (records: unknown[], npcId: number) => npcLootTable(lootTablesFromRecords(recheckLootRecords(records, scopes)), npcId);

  test("holds the windows that tied it, kills from before the drops restart included", () => {
    const before = "2026-11-10T20:00:00Z";
    const records = kill(three, before, () => [BOSS]);
    expect(tiesOf(records, scopes)).toEqual(tie(3));
    const table = tableOf(records, BOSS);
    expect(table).toMatchObject({ state: "rated", span: { windows: 3, installs: 3 } });
    expect(table.rows).toMatchObject([{ sourceNpcId: BOSS, itemId: 14149, withItem: 3, windows: 3, installs: 3 }]);
  });

  test("a creature no encounter lists still restarts at the drops restart", () => {
    const records = kill(three, "2026-11-10T20:00:00Z", () => [TRASH]);
    expect(tableOf(records, TRASH).state).toBe("none");
  });

  test("a drops scope naming the boss still cuts its windows", () => {
    const named = [{ since: "2026-11-20T00:00:00Z", source: "test", type: "drops" as const, ids: [BOSS] }];
    const records = kill(three, "2026-11-10T20:00:00Z", () => [BOSS]);
    expect(npcLootTable(lootTablesFromRecords(recheckLootRecords(records, named)), BOSS).state).toBe("none");
  });
});
