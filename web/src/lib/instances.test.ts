import { describe, expect, test, vi } from "vitest";
import type { WorldMapData } from "@kb/world-map-data";
import type { EncounterRow, InstanceEntranceRow } from "@kb/instances";

// The loaders read storage; these tests hand the readers their facts directly.
vi.mock("./rollup-compute", () => ({ loadInstanceFacts: vi.fn(), loadItemFacts: vi.fn(), loadWorldFacts: vi.fn(async () => ({ unreachable: true })), loadLootTables: vi.fn(async () => ({ unreachable: true })) }));
vi.mock("./instance-facts-store", () => ({ loadStoredInstanceFacts: vi.fn() }));

import { bossLine, bossRows, compareInstances, difficultyLabel, difficultyLabelIn, difficultyList, entranceLinks, instanceHref, instanceQuests, instanceRows as rowsWith, levelLabel, loadInstanceSightings, parseInstanceSegment, statisticNames } from "./instances";
import { loadInstanceFacts, loadItemFacts, loadLootTables, loadWorldFacts } from "./rollup-compute";
import { worldFactsFromRecords } from "@kb/world-pages";
import { loadStoredInstanceFacts } from "./instance-facts-store";

// The synthetic world has no encounter list of its own; the one test that merges the files' bosses hands one in.
const instanceRows = (seen?: Parameters<typeof rowsWith>[0], data?: Parameters<typeof rowsWith>[1]) => rowsWith(seen, data, {});
import { continentPinSet, continentTreasureCandidates } from "./world-map";
import { zoneContents, type ZoneSightings } from "./zones";

// SYNTHETIC data in the shape of the generated file; the numbers and names are made up.
const data: WorldMapData = {
  schema: "everloot.world-map/1",
  source: { name: "test", status: "found in game files, unconfirmed", licence: "l", licenceUrl: "u", product: "p", buildId: 1, version: "1.0.0.1", buildConfig: "c", definitions: null, extractedAt: "2026-10-17T00:00:00Z", tables: [] },
  continents: [
    { id: 0, name: "Eastern Kingdoms", bounds: { top: 7000, bottom: -16000, left: 16000, right: -19000 } },
    { id: 1, name: "Kalimdor", bounds: { top: 12000, bottom: -11000, left: 17000, right: -19000 } },
  ],
  zones: [
    { uiMapId: 1429, name: "Synthetic Forest", continentId: 0, bounds: { top: -7940, bottom: -10254, left: 1535, right: -1935 } },
    { uiMapId: 1411, name: "Synthetic Dunes", continentId: 1, bounds: { top: 1800, bottom: -1700, left: -2000, right: -7250 } },
  ],
  heldBackZones: [
    { uiMapId: 2482, name: "Synthetic Peak", continentId: 1, bounds: { top: 6000, bottom: 4000, left: -900, right: -4400 } },
  ],
  difficulties: { 1: { name: "Synthetic Normal", minPlayers: 5, maxPlayers: 5 }, 12: { name: "Synthetic Twist", maxPlayers: 10 } },
  entrances: [
    { mapId: 34, name: "Synthetic Stockade", raid: false, continentId: 0, worldX: -8762.4, worldY: 848, minLevel: 17, maxLevel: 24 },
    { mapId: 389, name: "Synthetic Chasm", raid: false, continentId: 1, worldX: 1500, worldY: -4423.4 },
    { mapId: 99, name: "Synthetic Spire", raid: true, continentId: 1, worldX: 5000, worldY: -2000 },
  ],
  flightNodes: [],
  flightPaths: [],
  warnings: [],
};

const asOf = new Date("2026-10-21T12:00:00Z");
const ids = ["install-a", "install-b", "install-c"];
const entrance = (installId: string, instanceMapId: number, capturedAt: string): InstanceEntranceRow =>
  ({ installId, instanceMapId, name: "Synthetic Stockade", instanceType: "party", mapId: 1429, x: 20, y: 36, capturedAt, difficulty: 1 });
const kill = (installId: string, encounterId: number, name: string, capturedAt: string): EncounterRow =>
  ({ installId, encounterId, name, instanceMapId: 34, success: true, npcIds: [encounterId * 10], capturedAt });

/** The Stockade: 3 installs zoned in from one place, and two bosses 3 installs report. The Chasm: nobody yet. */
const seen: ZoneSightings = {
  asOf,
  instances: {
    entrances: ids.map((i, n) => entrance(i, 34, `2026-10-1${7 + n}T10:00:00Z`)),
    encounters: [
      ...ids.map((i) => kill(i, 1, "Warden", "2026-10-18T11:00:00Z")),
      ...ids.map((i, n) => kill(i, 2, "Hogger", `2026-10-2${n}T11:00:00Z`)),
      kill("install-a", 2, "Hogger", "2026-10-20T12:00:00Z"),
    ],
  },
};

describe("instance rows", () => {
  test("an instance with a confirmed entrance and two bosses: installs, kills and the dates, one row", () => {
    const rows = instanceRows(seen, data);
    const stockade = rows.get(34)!;
    expect(stockade).toEqual({
      instanceMapId: 34, name: "Synthetic Stockade", raid: false, difficulty: 1, level: { min: 17, max: 24 }, difficulties: [],
      files: [{ mapId: 1429, zoneName: "Synthetic Forest", x: 19.8, y: 35.5 }],
      confirmed: [{ mapId: 1429, zoneName: "Synthetic Forest", x: 20, y: 36, installs: 3, lastSeen: "2026-10-19T10:00:00.000Z" }],
      reported: 0,
      bosses: [
        { encounterId: 1, name: "Warden", kills: 3, npcIds: [10], reporters: 3, lastSeen: "2026-10-18T11:00:00.000Z" },
        { encounterId: 2, name: "Hogger", kills: 4, npcIds: [20], reporters: 3, lastSeen: "2026-10-21T11:00:00.000Z" },
      ],
      reportedBosses: new Map(),
      encounters: [],
    });
    expect(bossLine(stockade.bosses[1]!)).toBe("Hogger (4 kills) from 3 installs, last seen Oct 21, 2026");
  });

  test("the files' encounters merge in the files' order: a reported boss takes its files place, a nameless one borrows the files' name, the rest stay unconfirmed", () => {
    const files = { "34": [{ id: 3, name: "Synthetic Jailer" }, { id: 1, name: "Files Warden" }, { id: 2, name: "Files Hogger" }] };
    const stockade = rowsWith(seen, data, files).get(34)!;
    expect(stockade.encounters).toEqual(files["34"]);
    const unnamed = { ...stockade, bosses: stockade.bosses.map((b) => (b.encounterId === 2 ? { ...b, name: null } : b)) };
    expect(bossRows(unnamed).map((r) => [r.encounterId, r.name, r.filesName, r.boss !== null])).toEqual([
      [3, "Synthetic Jailer", true, false],
      [1, "Warden", false, true],
      [2, "Files Hogger", true, true],
    ]);
    // An instance the files list bosses for but nobody has entered has no row: the list never adds one.
    expect(rowsWith(seen, data, { "777": [{ id: 9, name: "Nobody's Boss" }] }).has(777)).toBe(false);
    // Without a files list the table is the reports alone, named as reported.
    expect(bossRows({ ...stockade, encounters: [] }).map((r) => [r.name, r.filesName])).toEqual([["Warden", false], ["Hogger", false]]);
  });

  test("an encounter the files list that fewer than 3 installs report carries how many did; a confirmed boss and an unlisted one do not", () => {
    const files = { "34": [{ id: 1, name: "Files Warden" }, { id: 3, name: "Synthetic Jailer" }, { id: 4, name: "Synthetic Cook" }] };
    const short = { ...seen, instances: { ...seen.instances!, encounters: [
      ...seen.instances!.encounters,
      kill("install-a", 3, "Jailer", "2026-10-20T11:00:00Z"), kill("install-a", 3, "Jailer", "2026-10-20T12:00:00Z"), kill("install-b", 3, "Jailer", "2026-10-20T11:00:00Z"),
      // Encounter 5 is in no files list: one install's report never adds a row, not even a count.
      kill("install-c", 5, "Nobody", "2026-10-20T11:00:00Z"),
    ] } };
    const stockade = rowsWith(short, data, files).get(34)!;
    // Hogger (2) is confirmed but in no files list: it follows the files' rows.
    expect(stockade.reportedBosses).toEqual(new Map([[3, 2], [5, 1]]));
    expect(bossRows(stockade).map((r) => [r.encounterId, r.boss !== null, r.reported])).toEqual([
      [1, true, 0], [3, false, 2], [4, false, 0], [2, true, 0],
    ]);
    // Storage down or nothing reported: every files row is at 0.
    expect(bossRows({ bosses: [], encounters: files["34"], reportedBosses: new Map() }).map((r) => r.reported)).toEqual([0, 0, 0]);
  });

  test("an instance with an entrance nobody confirmed lists the files' entrance and no confirmed one", () => {
    const chasm = instanceRows(seen, data).get(389)!;
    expect(chasm).toMatchObject({ name: "Synthetic Chasm", files: [{ mapId: 1411, zoneName: "Synthetic Dunes" }], confirmed: [], reported: 0, bosses: [], difficulty: null });
    // Two installs zoned in: a count, never a place.
    const two = { ...seen, instances: { entrances: ids.slice(0, 2).map((i) => ({ ...entrance(i, 389, "2026-10-18T10:00:00Z"), mapId: 1411 })), encounters: [] } };
    expect(instanceRows(two, data).get(389)).toMatchObject({ confirmed: [], reported: 2 });
  });

  test("an instance entered only from a held-back zone has no row", () => {
    expect(instanceRows(seen, data).has(99)).toBe(false);
  });

  test("the files' zone decides: an entrance inside a released rectangle but on held-back ground has no row", () => {
    const held = { ...data, entrances: data.entrances.map((e) => (e.mapId === 389 ? { ...e, uiMapId: 2482 } : e)) };
    expect(instanceRows(seen, held).has(389)).toBe(false);
    expect(instanceRows(seen, held).has(34)).toBe(true);
  });

  test("the zone page's row and the instance page agree on the entrance and its bosses", () => {
    const row = zoneContents({ npcs: [], quests: [], vendors: [] }, data, seen).get(1429)!.entrances[0]!;
    expect(row).toMatchObject({ names: ["Synthetic Stockade"], instanceMapIds: [34], confirmed: 3, lastSeen: "2026-10-19T10:00:00.000Z" });
    expect(row.bosses).toEqual(instanceRows(seen, data).get(34)!.bosses);
    expect(entranceLinks(row, data)).toEqual([{ name: "Synthetic Stockade", id: 34 }]);
  });

  test("the level comes from the files' range; an instance with no range in the files has none, never a guess", () => {
    const rows = instanceRows(seen, data);
    expect(rows.get(34)!.level).toEqual({ min: 17, max: 24 });
    expect(rows.get(389)!.level).toBeNull();
    expect(levelLabel(rows.get(34)!.level)).toBe("17–24");
    expect(levelLabel({ min: 60, max: 60 })).toBe("60");
    expect(levelLabel(rows.get(389)!.level)).toBeNull();
  });

  test("the list runs from the lowest level up, instances with no level last, then by name", () => {
    const base = instanceRows(seen, data).get(34)!;
    const mk = (id: number, name: string, level: { min: number; max: number } | null) => ({ ...base, instanceMapId: id, name, level });
    const sorted = [mk(1, "Zed", null), mk(2, "Raid", { min: 60, max: 60 }), mk(3, "Beta", { min: 17, max: 24 }), mk(4, "Alpha", null), mk(5, "Early", { min: 13, max: 13 })].sort(compareInstances);
    expect(sorted.map((r) => r.name)).toEqual(["Early", "Beta", "Raid", "Alpha", "Zed"]);
  });

  test("a difficulty id prints by the game's name for it, and an id the list lacks as its number", () => {
    expect([1, 2, 9, 148, 174, 194].map(difficultyLabel)).toEqual(["Normal", "Heroic", "40 Player", "20 Player", "Heroic", "25 Player (Heroic)"]);
    expect(difficultyLabel(9999)).toBe("Difficulty 9999");
  });

  test("a name the build's Difficulty table carries wins; ids it lacks fall back to the wiki names or the number", () => {
    const label = difficultyLabelIn(data);
    expect(label(1)).toBe("Synthetic Normal");
    expect(label(12)).toBe("Synthetic Twist");
    expect(label(194)).toBe("25 Player (Heroic)");
    expect(label(9999)).toBe("Difficulty 9999");
  });

  test("the files' list of difficulties names each one once, in file order", () => {
    expect(difficultyList([1, 12, 1], difficultyLabelIn(data))).toBe("Synthetic Normal, Synthetic Twist");
    // The Deadmines' ids in the build: 1 and 201 are both "Normal".
    // 213 is "Infinite", a name the game never shows a player: it stays out of the list.
    expect(difficultyList([1, 201, 213])).toBe("Normal");
  });

  test("difficulty names the game keeps for itself are left out; a list of only those keeps them, so it is never empty", () => {
    // From the build's Difficulty rows: 202-204 "Difficulty A/B/C", 213 "Infinite", 214 "DNT - Internal only".
    expect(difficultyList([1, 201, 214])).toBe("Normal");
    expect(difficultyList([1, 202, 203, 204])).toBe("Normal");
    expect(difficultyList([148, 185, 197, 226])).toBe("20 Player, 10 Player");
    expect(difficultyList([213])).toBe("Infinite");
  });

  test("the files' difficulty ids for an instance's map reach its row", () => {
    const withIds = { ...data, entrances: data.entrances.map((e) => (e.mapId === 34 ? { ...e, difficultyIds: [1, 12] } : e)) };
    expect(instanceRows(seen, withIds).get(34)!.difficulties).toEqual([1, 12]);
    expect(instanceRows(seen, data).get(389)!.difficulties).toEqual([]);
  });

  test("an instance's address is its id and a slug, and the id is what counts", () => {
    expect(instanceHref(34, "Synthetic Stockade")).toBe("/database/instances/34-synthetic-stockade");
    expect(instanceHref(77, null)).toBe("/database/instances/77");
    expect(parseInstanceSegment("34-synthetic-stockade")).toBe(34);
    expect(parseInstanceSegment("34")).toBe(34);
    expect(parseInstanceSegment("stockade")).toBeNull();
  });
});

describe("markers on the map", () => {
  const chest = (installId: string, x: number, capturedAt = "2026-10-19T09:00:00Z") => ({ installId, objectId: 500, mapId: 1429, x, y: 34, name: "Old Chest", capturedAt });
  const objectNames = new Map([[500, "Old Chest"]]);

  test("a treasure pin three installs agree on is drawn where the zone page lists it", () => {
    const sightings = { ...seen, sightings: ids.map((i) => chest(i, 12)), objectNames };
    const set = continentPinSet(0, { npcs: [], quests: [], vendors: [] }, false, data, sightings);
    expect(set.treasures).toEqual([expect.objectContaining({ objectId: 500, name: "Old Chest", mapId: 1429, zoneName: "Synthetic Forest", zoneX: 12, zoneY: 34, reporters: 3, lastSeen: "2026-10-19T09:00:00.000Z" })]);
    const listed = zoneContents({ npcs: [], quests: [], vendors: [] }, data, sightings).get(1429)!.treasures;
    expect(listed).toEqual([{ objectId: 500, name: "Old Chest", x: set.treasures[0]!.zoneX, y: set.treasures[0]!.zoneY, reporters: 3, lastSeen: "2026-10-19T09:00:00.000Z" }]);
    expect(continentPinSet(1, { npcs: [], quests: [], vendors: [] }, false, data, sightings).treasures).toEqual([]);
  });

  test("a treasure's last seen leaves out a clock set ahead of the corpus", () => {
    const sightings = { ...seen, sightings: [...ids.slice(0, 2).map((i) => chest(i, 12)), chest("install-c", 12, "2031-01-01T00:00:00Z")], objectNames };
    expect(continentPinSet(0, { npcs: [], quests: [], vendors: [] }, false, data, sightings).treasures[0]).toMatchObject({ reporters: 3, lastSeen: "2026-10-19T09:00:00.000Z" });
  });

  test("a treasure two installs report is not drawn, only counted", () => {
    const sightings = { ...seen, sightings: ids.slice(0, 2).map((i) => chest(i, 12)), objectNames };
    expect(continentPinSet(0, { npcs: [], quests: [], vendors: [] }, false, data, sightings).treasures).toEqual([]);
    expect(continentTreasureCandidates(0, sightings, data)).toEqual([{ category: "chest", mapId: 1429, count: 1 }]);
  });

  test("an entrance the files place carries what players confirmed; nobody's confirmation changes nothing", () => {
    const confirmed = continentPinSet(0, { npcs: [], quests: [], vendors: [] }, false, data, seen).entrances;
    expect(confirmed).toEqual([expect.objectContaining({ names: ["Synthetic Stockade"], instanceMapIds: [34], confirmed: 3, lastSeen: "2026-10-19T10:00:00.000Z" })]);
    const plain = continentPinSet(0, { npcs: [], quests: [], vendors: [] }, false, data).entrances;
    expect(plain).toEqual([{ id: "-8762.4-848", names: ["Synthetic Stockade"], raid: false, x: -848, y: 8762.4, worldX: -8762.4, worldY: 848, instanceMapIds: [34] }]);
  });

  test("an entrance only players place is drawn once 3 agree, in its released zone", () => {
    const vault = { ...seen, instances: { entrances: ids.map((i) => ({ ...entrance(i, 35, "2026-10-18T10:00:00Z"), name: "Synthetic Vault", x: 60, y: 40 })), encounters: [] } };
    const entrances = continentPinSet(0, { npcs: [], quests: [], vendors: [] }, false, data, vault).entrances;
    expect(entrances.find((e) => e.files === false)).toMatchObject({ id: "p35-1429", names: ["Synthetic Vault"], confirmed: 3 });
  });
});

describe("statisticNames", () => {
  // SYNTHETIC statistics and encounter lists in the shape of the generated files.
  const stat = (title: string, statistic = true) => ({ title, points: 0, description: title, criteria: [{ text: title }], ...(statistic ? { statistic: true as const } : {}) });
  const achievements = { achievements: {
    "1": stat("Grim Boss Kills (Synthetic Ruins)"),
    "2": stat("Odd Boss Kills (Synthetic Ruins)"),
    "3": stat("Split Boss Kills (Hall A)"),
    "4": stat("Other Split Kills (Hall B)"),
    "5": stat("Earned Boss Kills (Not A Statistic)", false),
  } } as unknown as Parameters<typeof statisticNames>[1];

  test("names an instance when its bosses' kill statistics give one name, and none when they give two or none", () => {
    const names = statisticNames({
      "10": [{ id: 1, name: "Grim Boss" }, { id: 2, name: "Odd Boss" }, { id: 3, name: "Quiet Boss" }],
      "11": [{ id: 4, name: "Split Boss" }, { id: 5, name: "Other Split" }],
      "12": [{ id: 6, name: "Earned Boss" }],
      "13": [{ id: 7, name: "Quiet Boss" }],
    }, achievements);
    expect(names.get(10)).toEqual({ name: "Synthetic Ruins", boss: "Grim Boss" });
    expect(names.has(11)).toBe(false);
    expect(names.has(12)).toBe(false);
    expect(names.has(13)).toBe(false);
  });

  test("the name joins only a row with none of its own", () => {
    const seen = { instances: { entrances: [], encounters: ["a", "b", "c"].map((installId) => ({ installId, encounterId: 1, name: "Grim Boss", instanceMapId: 10, success: true, npcIds: [] })) } };
    const row = rowsWith(seen, data, {}, new Map([[10, { name: "Synthetic Ruins", boss: "Grim Boss" }], [34, { name: "Other", boss: "x" }]]));
    expect(row.get(10)).toMatchObject({ name: "Synthetic Ruins", statisticBoss: "Grim Boss" });
    expect(row.get(34)?.name).toBe("Synthetic Stockade");
    expect(row.get(34)?.statisticBoss).toBeUndefined();
  });
});

describe("instanceQuests", () => {
  // SYNTHETIC quest reports.
  const q = (installId: string, questId: number, category: string, capturedAt = "2026-11-04T10:00:00Z") =>
    ({ installId, questId, title: `Quest title ${questId}`, level: 20, rewardItemIds: [], category, capturedAt });
  const facts = { npcs: [], quests: [
    q("a", 1, "Synthetic Keep"), q("b", 1, " synthetic keep "), q("c", 1, "Synthetic Keep", "2026-11-06T10:00:00Z"),
    q("a", 2, "Synthetic Keep"), q("b", 2, "Synthetic Keep"), q("c", 2, "Elsewhere"),
    q("a", 3, "Synthetic Keep"), q("b", 3, "Synthetic Keep"),
    q("d", 1, "Elsewhere"),
  ] };

  test("lists a quest 3 installs file under the name, with its installs and last time, and none for no name", () => {
    const list = instanceQuests(facts, "Synthetic Keep", new Date("2026-11-05T00:00:00Z"));
    expect(list.map((r) => r.questId)).toEqual([1]);
    // The report dated after the corpus's own date does not count as last seen.
    expect(list[0]).toMatchObject({ title: "Quest title 1", installs: 3, lastSeen: "2026-11-04T10:00:00.000Z" });
    // A fourth install that filed it under another header is not one of the installs that agreed.
    expect(list[0]!.installs).toBe(3);
    expect(instanceQuests(facts, null)).toEqual([]);
  });
});

describe("loadInstanceSightings", () => {
  const entrance: InstanceEntranceRow = { installId: "invented-a", instanceMapId: 33, name: "Invented Keep", instanceType: "party", mapId: 1, x: 10, y: 20 } as InstanceEntranceRow;
  test("with the stored instance facts, the boss and instance pages never read the aggregate set", async () => {
    vi.mocked(loadInstanceFacts).mockClear(); vi.mocked(loadItemFacts).mockClear();
    vi.mocked(loadStoredInstanceFacts).mockResolvedValue({ dataAsOf: "2026-11-20T00:00:00Z", instances: { entrances: [entrance], encounters: [] } });
    const seen = await loadInstanceSightings();
    expect(seen).toEqual({ instances: { entrances: [entrance], encounters: [] }, asOf: new Date("2026-11-20T00:00:00Z"), unreachable: false });
    expect(loadInstanceFacts).not.toHaveBeenCalled();
    expect(loadItemFacts).not.toHaveBeenCalled();
  });
  test("without the file they read the aggregates' instance facts, and never the item facts", async () => {
    vi.mocked(loadInstanceFacts).mockClear(); vi.mocked(loadItemFacts).mockClear();
    vi.mocked(loadStoredInstanceFacts).mockResolvedValue(null);
    vi.mocked(loadInstanceFacts).mockResolvedValue({ entrances: [entrance], encounters: [], sightings: [], unreachable: false, dataAsOf: null });
    expect(await loadInstanceSightings()).toEqual({ instances: { entrances: [entrance], encounters: [] }, bossNames: [], unreachable: false });
    expect(loadItemFacts).not.toHaveBeenCalled();
    vi.mocked(loadInstanceFacts).mockResolvedValue({ entrances: [], encounters: [], sightings: [], unreachable: true, dataAsOf: null });
    expect(await loadInstanceSightings()).toEqual({ unreachable: true });
  });
  test("a page that reads the aggregate set anyway takes the facts from it, not from a second file", async () => {
    vi.mocked(loadStoredInstanceFacts).mockClear(); vi.mocked(loadItemFacts).mockClear();
    vi.mocked(loadStoredInstanceFacts).mockResolvedValue({ dataAsOf: null, instances: { entrances: [], encounters: [] } });
    vi.mocked(loadInstanceFacts).mockResolvedValue({ entrances: [entrance], encounters: [], sightings: [], unreachable: false, dataAsOf: null });
    expect(await loadInstanceSightings({ fromAggregates: true })).toEqual({ instances: { entrances: [entrance], encounters: [] }, bossNames: [], unreachable: false });
    expect(loadStoredInstanceFacts).not.toHaveBeenCalled();
    expect(loadItemFacts).not.toHaveBeenCalled();
  });
  test("from the aggregate set, the boss names come from its world facts and loot tables, and tie a boss in instanceRows", async () => {
    // SYNTHETIC: three installs agree on a boss-rank NPC and looted items from it; Forever's rows name no creature.
    const installs = ["invented-a", "invented-b", "invented-c"];
    const npcs = worldFactsFromRecords(installs.map((installId) => ({ kind: "npc_sighting", installId, npcId: 10184, name: "Onyxia", mapId: 1445, x: 40, y: 60, rank: "boss" }))).npcs;
    const encounters = installs.map((installId) => ({ installId, encounterId: 1084, name: "Onyxia", instanceMapId: 249, success: true, npcIds: [] })) as EncounterRow[];
    vi.mocked(loadInstanceFacts).mockResolvedValue({ entrances: [], encounters, sightings: [], unreachable: false, dataAsOf: null });
    vi.mocked(loadWorldFacts).mockResolvedValueOnce({ npcs, quests: [], vendors: [], unreachable: false });
    vi.mocked(loadLootTables).mockResolvedValueOnce({ tables: { sources: new Map([["npc:10184", { windows: 3, installs: new Set(installs), first: null, last: null, items: new Map([[17966, { windows: 3, installs: new Set(installs) }]]) }]]), leftOut: 0 }, unreachable: false, dataAsOf: null });
    const seen = await loadInstanceSightings({ fromAggregates: true });
    expect(seen).toMatchObject({ bossNames: [{ npcId: 10184, name: "Onyxia" }] });
    expect(rowsWith(seen, data, { 249: [{ id: 1084, name: "Onyxia" }] }).get(249)?.bosses).toEqual([expect.objectContaining({ npcIds: [10184], tiedBy: "name" })]);
    // The same name in two instances' encounter lists: no tie.
    expect(rowsWith(seen, data, { 249: [{ id: 1084, name: "Onyxia" }], 999: [{ id: 9, name: "Onyxia" }] }).get(249)?.bosses).toEqual([expect.objectContaining({ npcIds: [] })]);
  });
});
