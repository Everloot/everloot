import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { agreedDifficulties, bossNameCandidates, confirmedEntrances, GROUP_ENCOUNTERS, instanceBosses, instanceFactsFromRecords, nameTieCandidates, reportedBosses, sharedEncounters, tieBossesByName } from "../src/instances.js";
import { agreedNpcsOf, worldFactsFromRecords } from "../src/world-pages.js";
import { objectSightingRowsFromRecords, objectSpawns } from "../src/object-spawns.js";

// SYNTHETIC records; ids, names and times are made up.
const asOf = new Date("2026-10-21T12:00:00Z");
const entrance = (installId: string, capturedAt: string, extra: object = {}) => ({
  kind: "instance_entrance", installId, capturedAt, instanceMapId: 36, name: "Synthetic Mines", instanceType: "party", mapId: 1436, x: 42, y: 72, ...extra,
});
const encounter = (installId: string, capturedAt: string, success = true, extra: object = {}) => ({
  kind: "encounter", installId, capturedAt, encounterId: 9, name: "Foreman", instanceMapId: 36, success, npcIds: [77], ...extra,
});

describe("when an agreed instance fact was last seen", () => {
  test("an entrance carries its installs and the latest time one zoned in; the place and the count are as before", () => {
    const facts = instanceFactsFromRecords([
      entrance("a", "2026-10-18T10:00:00Z"), entrance("b", "2026-10-20T09:30:00Z"), entrance("c", "2026-10-19T08:00:00Z"),
    ]);
    expect(confirmedEntrances(facts.entrances, asOf)).toEqual([
      { instanceMapId: 36, name: "Synthetic Mines", instanceType: "party", mapId: 1436, x: 42, y: 72, reporters: 3, lastSeen: "2026-10-20T09:30:00.000Z" },
    ]);
  });

  test("a time after the corpus's own is left out, so a clock set ahead cannot move it", () => {
    const facts = instanceFactsFromRecords([
      entrance("a", "2026-10-18T10:00:00Z"), entrance("b", "2026-10-19T09:30:00Z"), entrance("c", "2031-01-01T00:00:00Z"),
    ]);
    const [e] = confirmedEntrances(facts.entrances, asOf);
    expect(e).toMatchObject({ reporters: 3, lastSeen: "2026-10-19T09:30:00.000Z" });
  });

  test("rows without a time still count; the date is then unknown", () => {
    const rows = [entrance("a", "x"), entrance("b", "x"), entrance("c", "x")];
    const [e] = confirmedEntrances(instanceFactsFromRecords(rows).entrances, asOf);
    expect(e).toMatchObject({ reporters: 3, lastSeen: null });
  });

  test("a boss carries its kills, its installs and the latest report, a wipe included", () => {
    const facts = instanceFactsFromRecords([
      encounter("a", "2026-10-18T10:00:00Z"), encounter("a", "2026-10-18T11:00:00Z"), encounter("b", "2026-10-19T10:00:00Z"),
      encounter("c", "2026-10-20T22:00:00Z", false),
    ]);
    expect(instanceBosses(facts.encounters, asOf).get(36)).toEqual([
      { encounterId: 9, name: "Foreman", kills: 3, npcIds: [77], reporters: 3, lastSeen: "2026-10-20T22:00:00.000Z" },
    ]);
  });
});

describe("reportedBosses", () => {
  test("an encounter short of 3 installs is a count of the installs that reported it; one with 3 is left to instanceBosses", () => {
    const facts = instanceFactsFromRecords([
      encounter("a", "2026-10-18T10:00:00Z"), encounter("a", "2026-10-18T11:00:00Z", false), encounter("b", "2026-10-19T10:00:00Z"),
      encounter("a", "2026-10-18T10:00:00Z", true, { encounterId: 10, name: "Other" }),
      ...["a", "b", "c"].map((i) => encounter(i, "2026-10-18T10:00:00Z", true, { encounterId: 11 })),
      encounter("d", "2026-10-18T10:00:00Z", true, { instanceMapId: 409, encounterId: 663 }),
    ]);
    expect([...reportedBosses(facts.encounters)].map(([id, m]) => [id, [...m]])).toEqual([[36, [[9, 2], [10, 1]]], [409, [[663, 1]]]]);
    expect(instanceBosses(facts.encounters, asOf).get(36)!.map((b) => b.encounterId)).toEqual([11]);
  });

  test("a boss agreed before a recheck scope's date counts only the rows after it, as the bar counts them", () => {
    const facts = instanceFactsFromRecords([
      encounter("a", "2026-10-10T10:00:00Z"), encounter("b", "2026-10-11T10:00:00Z"), encounter("c", "2026-10-12T10:00:00Z"),
      encounter("d", "2026-10-20T10:00:00Z"),
    ]);
    const scope = [{ since: "2026-10-15T00:00:00Z", source: "test", ids: [9] }];
    expect(instanceBosses(facts.encounters, asOf, scope).get(36)).toBeUndefined();
    expect(reportedBosses(facts.encounters, scope).get(36)).toEqual(new Map([[9, 1]]));
  });
});

describe("tieBossesByName", () => {
  // SYNTHETIC rows named after real bosses. Forever's ENCOUNTER_END names no creature, so live rows carry no npcIds key
  // at all; NPCs are seen on the outdoor zone maps (UiMap ids) where Forever gives a position, never inside an instance.
  const killed = (instanceMapId: number, encounterId: number, name: string, extra: object = {}, installs = ["a", "b", "c"]) =>
    installs.map((i) => {
      const { npcIds: _omit, ...row } = encounter(i, "2026-10-18T10:00:00Z", true, { instanceMapId, encounterId, name, ...extra });
      return "npcIds" in extra ? { ...row, npcIds: (extra as { npcIds: number[] }).npcIds } : row;
    });
  const seen = (npcId: number, name: string, mapId: number, rank?: string, installs = ["a", "b", "c"]) =>
    installs.map((installId) => ({ kind: "npc_sighting", installId, npcId, name, mapId, x: 40, y: 60, ...(rank ? { rank } : {}) }));
  const DUSTWALLOW = 1445, WESTFALL = 1436, ORGRIMMAR = 1454;
  /** The bosses by instance, tied against the candidates from these sightings; `looted`: npc id -> installs whose windows held items. */
  const bossesOf = (encounters: object[], npcs: object[], looted: Record<number, number> = {}, shared: ReadonlySet<string> = new Set()) => {
    const bosses = instanceBosses(instanceFactsFromRecords(encounters).encounters, asOf);
    const candidates = nameTieCandidates(agreedNpcsOf(worldFactsFromRecords(npcs)), (npcId) => looted[npcId] ?? 0);
    return new Map([...bosses].map(([id, list]) => [id, tieBossesByName(id, list, candidates, shared)]));
  };
  const untied = (boss: object | undefined) => {
    expect(boss).toMatchObject({ npcIds: [] });
    expect(boss).not.toHaveProperty("tiedBy");
  };

  test("live rows with no npcIds key: a raid boss of agreed rank boss, looted with items by 3 installs, ties to the one NPC of its name", () => {
    const rows = killed(249, 1084, "Onyxia");
    expect(rows.every((r) => !("npcIds" in r))).toBe(true);
    const bosses = bossesOf(rows, seen(10184, "Onyxia", DUSTWALLOW, "boss"), { 10184: 3 });
    expect(bosses.get(249)).toEqual([expect.objectContaining({ encounterId: 1084, npcIds: [10184], tiedBy: "name" })]);
    expect(bosses.get(249)![0]).not.toHaveProperty("npcIdsPending");
  });

  test("an elite dungeon boss does not tie: rank boss is required while nothing places an NPC in an instance", () => {
    untied(bossesOf(killed(36, 2741, "Rhahk'Zor"), seen(644, "Rhahk'Zor", WESTFALL, "elite"), { 644: 3 }).get(36)![0]);
  });

  test("a same-name NPC seen only near another instance, looted by one install, does not tie, even with the right NPC two votes short", () => {
    const npcs = [...seen(90001, "Rhahk'Zor", ORGRIMMAR, "normal"), ...seen(644, "Rhahk'Zor", WESTFALL, "elite", ["a", "b"])];
    untied(bossesOf(killed(36, 2741, "Rhahk'Zor"), npcs, { 90001: 1 }).get(36)![0]);
    untied(bossesOf(killed(36, 2741, "Rhahk'Zor"), npcs, { 90001: 3 }).get(36)![0]);
  });

  test("an NPC looted with items by only one install does not tie", () => {
    untied(bossesOf(killed(249, 1084, "Onyxia"), seen(10184, "Onyxia", DUSTWALLOW, "boss"), { 10184: 1 }).get(249)![0]);
  });

  test("a creature 2 installs list for the encounter keeps the 3-install bar: no name tie to another creature meanwhile", () => {
    const rows = [...killed(36, 2741, "Rhahk'Zor", { npcIds: [644] }, ["a", "b"]), ...killed(36, 2741, "Rhahk'Zor", {}, ["c"])];
    const [boss] = bossesOf(rows, seen(645, "Rhahk'Zor", WESTFALL, "boss"), { 645: 3 }).get(36)!;
    expect(boss).toMatchObject({ npcIds: [], npcIdsPending: true });
    expect(boss).not.toHaveProperty("tiedBy");
  });

  test("a group fight stays untied even when an NPC carries the encounter's name", () => {
    const npcs = [...seen(15276, "Emperor Vek'lor", DUSTWALLOW, "boss"), ...seen(15275, "Emperor Vek'nilash", DUSTWALLOW, "boss"), ...seen(99715, "Twin Emperors", DUSTWALLOW, "boss")];
    const bosses = bossesOf(killed(531, 715, "Twin Emperors"), npcs, { 15276: 3, 15275: 3, 99715: 3 });
    untied(bosses.get(531)![0]);
    expect(GROUP_ENCOUNTERS.has(715)).toBe(true);
  });

  test("Thaddius is a group fight: a qualifying NPC of his name does not tie", () => {
    expect(GROUP_ENCOUNTERS.has(1120)).toBe(true);
    untied(bossesOf(killed(533, 1120, "Thaddius"), seen(15928, "Thaddius", DUSTWALLOW, "boss"), { 15928: 3 }).get(533)![0]);
  });

  test("every group encounter is in the bundled client encounters under its name", () => {
    const file = JSON.parse(readFileSync(join(__dirname, "../../web/src/data/game-data/client-encounters.json"), "utf8")) as { instances: Record<string, { id: number; name: string }[]> };
    const names = new Map(Object.values(file.instances).flat().map((e) => [e.id, e.name]));
    for (const [id, name] of GROUP_ENCOUNTERS) expect(names.get(id), `encounter ${id}`).toBe(name);
  });

  test("an encounter name the files list in two instances does not tie", () => {
    const shared = sharedEncounters({ 329: [{ id: 478, name: "Balnazzar" }], 2856: [{ id: 3185, name: "Balnazzar" }], 249: [{ id: 1084, name: "Onyxia" }] });
    expect([...shared].sort()).toEqual(["2856:3185", "329:478"]);
    untied(bossesOf(killed(329, 478, "Balnazzar"), seen(10813, "Balnazzar", ORGRIMMAR, "boss"), { 10813: 3 }, shared).get(329)![0]);
  });

  test("the shared-name guard holds whatever spelling the reports use: Balnazar still does not tie 329/478", () => {
    const file = JSON.parse(readFileSync(join(__dirname, "../../web/src/data/game-data/client-encounters.json"), "utf8")) as { instances: Record<string, { id: number; name: string }[]> };
    const shared = sharedEncounters(file.instances);
    expect(shared.has("329:478") && shared.has("2856:3185")).toBe(true);
    untied(bossesOf(killed(329, 478, "Balnazar"), seen(10813, "Balnazar", ORGRIMMAR, "boss"), { 10813: 3 }, shared).get(329)![0]);
  });

  test("name and rank from disjoint installs do not tie: 3 name it, 3 others rank it boss", () => {
    // a, b, c agree the name with no rank; d, e, f report rank boss under names no 3 installs share.
    const npcs = [...seen(10184, "Onyxia", DUSTWALLOW), ...seen(10184, "Onixia", DUSTWALLOW, "boss", ["d"]),
      ...seen(10184, "Onyxïa", DUSTWALLOW, "boss", ["e"]), ...seen(10184, "Ониксия", DUSTWALLOW, "boss", ["f"])];
    const world = worldFactsFromRecords(npcs);
    expect(agreedNpcsOf(world).get(10184)).toMatchObject({ name: "Onyxia", rank: "boss" });
    const looted = (installs: string[]) => ({ sources: new Map([["npc:10184", { windows: 3, installs: new Set(installs), first: null, last: null, items: new Map([[17966, { windows: 3, installs: new Set(installs) }]]) }]]) });
    expect(bossNameCandidates(world, looted(["a", "b", "c"]))).toEqual([]);
    // The same installs naming it and ranking it boss do tie.
    expect(bossNameCandidates(worldFactsFromRecords(seen(10184, "Onyxia", DUSTWALLOW, "boss")), looted(["a", "b", "c"]))).toEqual([{ npcId: 10184, name: "Onyxia" }]);
  });

  test("a name two agreed NPCs share ties neither", () => {
    const npcs = [...seen(10184, "Onyxia", DUSTWALLOW, "boss"), ...seen(99184, "Onyxia", WESTFALL, "normal")];
    untied(bossesOf(killed(249, 1084, "Onyxia"), npcs, { 10184: 3 }).get(249)![0]);
  });

  test("a name short of 3 installs does not tie", () => {
    untied(bossesOf(killed(249, 1084, "Onyxia"), seen(10184, "Onyxia", DUSTWALLOW, "boss", ["a", "b"]), { 10184: 3 }).get(249)![0]);
  });

  test("an encounter whose rows list creatures keeps them", () => {
    const [boss] = bossesOf(killed(249, 1084, "Onyxia", { npcIds: [10184] }), seen(99184, "Onyxia", DUSTWALLOW, "boss"), { 99184: 3 }).get(249)!;
    expect(boss).toMatchObject({ npcIds: [10184] });
    expect(boss).not.toHaveProperty("tiedBy");
  });

  test("case and outer spaces are ignored; a curly apostrophe is not a straight one", () => {
    expect(bossesOf(killed(249, 1084, " onyxia "), seen(10184, "Onyxia", DUSTWALLOW, "boss"), { 10184: 3 }).get(249)![0]).toMatchObject({ npcIds: [10184] });
    untied(bossesOf(killed(531, 3011, "C'Thun"), seen(15727, "C’Thun", DUSTWALLOW, "boss"), { 15727: 3 }).get(531)![0]);
  });
});

describe("agreedDifficulties", () => {
  test("3 installs agree on an instance's difficulty across entrances and encounters; 2 do not", () => {
    const facts = instanceFactsFromRecords([
      entrance("a", "2026-10-18T10:00:00Z", { difficulty: 1 }), entrance("b", "2026-10-18T10:00:00Z", { difficulty: 1 }),
      encounter("c", "2026-10-18T10:00:00Z", true, { difficulty: 1 }),
      { ...entrance("a", "2026-10-18T10:00:00Z", { difficulty: 9 }), instanceMapId: 409 }, { ...entrance("b", "2026-10-18T10:00:00Z", { difficulty: 9 }), instanceMapId: 409 },
    ]);
    expect([...agreedDifficulties(facts)]).toEqual([[36, 1]]);
  });
});

describe("when a treasure pin was last seen", () => {
  const sighting = (installId: string, capturedAt: string) =>
    ({ kind: "object_sighting", installId, capturedAt, objectId: 500, name: "Synthetic Chest", mapId: 1436, x: 30, y: 40 });

  test("a pin 3 installs agree on carries the latest time among its sightings, leaving out a clock set ahead", () => {
    const rows = objectSightingRowsFromRecords([
      sighting("a", "2026-10-18T10:00:00Z"), sighting("b", "2026-10-20T09:30:00Z"), sighting("c", "2031-01-01T00:00:00Z"),
    ]);
    expect(objectSpawns(rows, [], asOf).pins).toEqual([
      { key: "obj500-1436-30.0_40.0", objectId: 500, mapId: 1436, x: 30, y: 40, reporters: 3, lastSeen: "2026-10-20T09:30:00.000Z" },
    ]);
  });

  test("without the corpus date a pin is as before, and rows with no time give an unknown date", () => {
    const rows = objectSightingRowsFromRecords(["a", "b", "c"].map((i) => sighting(i, "2026-10-18T10:00:00Z")));
    expect(objectSpawns(rows).pins[0]).not.toHaveProperty("lastSeen");
    const untimed = rows.map(({ capturedAt: _, ...r }) => r);
    expect(objectSpawns(untimed, [], asOf).pins[0]).toMatchObject({ reporters: 3, lastSeen: null });
  });
});
