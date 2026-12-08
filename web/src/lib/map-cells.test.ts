import { expect, test } from "vitest";
import type { NpcSightingRow } from "@kb/world-pages";
import type { ObjectSpawnRow } from "@kb/object-spawns";
import { buildMapCells, CELL_MIN_INSTALLS, CELL_MIN_SIGHTINGS, CELL_STEP, levelBand, mapCellsEmpty, zoneBandCells } from "./map-cells";
import { ALL_LEVELS, sortBands } from "./map-view";

const mob = (installId: string, npcId: number, x: number, y: number, extra: Partial<NpcSightingRow> = {}): NpcSightingRow => ({
  installId, npcId, name: `Mob ${npcId}`, mapId: 1429, x, y, positionKind: "player", level: 8, reaction: "hostile", ...extra,
});
const gather = (installId: string, objectId: number, x: number, y: number, extra: Partial<ObjectSpawnRow> = {}): ObjectSpawnRow => ({
  installId, objectId, mapId: 1429, x, y, gatherKind: "herb", name: `Node ${objectId}`, ...extra,
});
const noGathers: ObjectSpawnRow[] = [];

test("nothing in gives an empty table with the grid step and every gather layer", () => {
  expect(buildMapCells([], [])).toEqual(mapCellsEmpty());
  expect(mapCellsEmpty()).toEqual({ step: CELL_STEP, mobs: {}, gathers: { herb: [], ore: [], fishing: [] } });
});

test("a cell needs 3 sightings from 2 installs: one install's three stay out, two installs' two stay out", () => {
  const one = [mob("a", 1, 10, 10), mob("a", 1, 10.5, 10.2), mob("a", 2, 11, 11)];
  expect(buildMapCells(one, noGathers).mobs).toEqual({});
  const twoRows = [mob("a", 1, 10, 10), mob("b", 1, 10.5, 10.2)];
  expect(buildMapCells(twoRows, noGathers).mobs).toEqual({});
  const enough = [...twoRows, mob("a", 2, 11, 11)];
  const cells = buildMapCells(enough, noGathers);
  expect(cells.mobs[ALL_LEVELS]).toEqual([{ mapId: 1429, i: 5, j: 5, count: 3, installs: 2, top: [{ id: 1, name: null, count: 2 }, { id: 2, name: null, count: 1 }] }]);
  expect(CELL_MIN_SIGHTINGS).toBe(3);
  expect(CELL_MIN_INSTALLS).toBe(2);
});

test("only hostile sightings with a measured position count: friendly, neutral and legacy rows stay out", () => {
  const base = [mob("a", 1, 10, 10), mob("b", 1, 10, 10)];
  const friendly = [...base, mob("c", 1, 10, 10, { reaction: "friendly" })];
  expect(buildMapCells(friendly, noGathers).mobs).toEqual({});
  const neutral = [...base, mob("c", 1, 10, 10, { reaction: "neutral" })];
  expect(buildMapCells(neutral, noGathers).mobs).toEqual({});
  const legacy = [...base, { ...mob("c", 1, 10, 10), positionKind: undefined }];
  expect(buildMapCells(legacy, noGathers).mobs).toEqual({});
  const noReaction = [...base, { ...mob("c", 1, 10, 10), reaction: undefined }];
  expect(buildMapCells(noReaction, noGathers).mobs).toEqual({});
  // A rare seen on the minimap (its own position) and a window at the NPC count like a targeted mob.
  const own = [...base, mob("c", 1, 10, 10, { positionKind: "vignette" })];
  expect(buildMapCells(own, noGathers).mobs[ALL_LEVELS]).toHaveLength(1);
  // Outside the map, or on an unknown map id, nothing.
  const outside = [...base, mob("c", 1, 101, 10)];
  expect(buildMapCells(outside, noGathers).mobs).toEqual({});
});

test("mobs are grouped five levels at a time, each band holding only the cells that pass the threshold on their own", () => {
  expect(levelBand(1)).toBe("1-5");
  expect(levelBand(5)).toBe("1-5");
  expect(levelBand(6)).toBe("6-10");
  expect(levelBand(60)).toBe("56-60");
  const rows = [mob("a", 1, 10, 10, { level: 7 }), mob("b", 1, 10, 10, { level: 8 }), mob("b", 2, 11, 11, { level: 12 })];
  const cells = buildMapCells(rows, noGathers);
  // Three sightings from two installs in the cell: the whole-level view shows it; no band has three of its own.
  expect(cells.mobs[ALL_LEVELS]).toHaveLength(1);
  expect(Object.keys(cells.mobs)).toEqual([ALL_LEVELS]);
  const banded = [...rows, mob("a", 3, 10, 10, { level: 9 })];
  const withBand = buildMapCells(banded, noGathers);
  expect(withBand.mobs["6-10"]).toEqual([{ mapId: 1429, i: 5, j: 5, count: 3, installs: 2, top: [{ id: 1, name: null, count: 2 }, { id: 3, name: null, count: 1 }] }]);
  expect(withBand.mobs[ALL_LEVELS]![0]!.count).toBe(4);
  // A sighting without a level counts for every level, not for a band.
  const unlevelled = [...banded, { ...mob("c", 4, 10, 10), level: undefined }];
  expect(buildMapCells(unlevelled, noGathers).mobs[ALL_LEVELS]![0]!.count).toBe(5);
  expect(buildMapCells(unlevelled, noGathers).mobs["6-10"]![0]!.count).toBe(3);
  expect(sortBands(["11-15", "all", "6-10", "1-5"])).toEqual(["all", "1-5", "6-10", "11-15"]);
});

test("a cell names its three most seen mobs, by the name 3 installs agree on, else nothing", () => {
  const rows: NpcSightingRow[] = [];
  // Mob 1, named by three installs; mob 2 by two (its name stays out); mobs 3 and 4 by one each.
  for (const i of ["a", "b", "c"]) rows.push(mob(i, 1, 10, 10, { name: "Defias Trapper" }));
  for (const i of ["a", "b"]) rows.push(mob(i, 2, 10, 10, { name: "Defias Smuggler" }));
  rows.push(mob("a", 3, 10, 10), mob("b", 4, 10, 10), mob("a", 4, 10.4, 10.4));
  const [cell] = buildMapCells(rows, noGathers).mobs[ALL_LEVELS]!;
  expect(cell).toMatchObject({ count: 8, installs: 3 });
  expect(cell!.top).toEqual([{ id: 1, name: "Defias Trapper", count: 3 }, { id: 2, name: null, count: 2 }, { id: 4, name: null, count: 2 }]);
});

test("gathering cells come from loot rows on herbs, veins and fishing spots, each kind its own layer, named when 3 installs agree", () => {
  const rows = [
    ...["a", "b", "c"].map((i) => gather(i, 100, 30, 40, { name: "Peacebloom" })),
    ...["a", "b"].map((i) => gather(i, 200, 50, 50, { gatherKind: "ore", name: "Copper Vein" })), gather("a", 200, 50.5, 50.5, { gatherKind: "ore", name: "Copper Vein" }),
    ...["a", "b", "c"].map((i) => gather(i, 300, 70, 70, { gatherKind: "fishing", name: undefined })),
    // A chest, an unknown spell, and a row without a position: none of these is a gathering layer.
    ...["a", "b", "c"].map((i) => gather(i, 400, 80, 80, { gatherKind: "chest" })),
    ...["a", "b", "c"].map((i) => gather(i, 500, 85, 85, { gatherKind: "other" })),
    ...["a", "b", "c"].map((i) => ({ ...gather(i, 600, 90, 90), mapId: undefined, x: undefined, y: undefined })),
  ];
  const { gathers, mobs } = buildMapCells([], rows);
  expect(mobs).toEqual({});
  expect(gathers.herb).toEqual([{ mapId: 1429, i: 15, j: 20, count: 3, installs: 3, top: [{ id: 100, name: "Peacebloom", count: 3 }] }]);
  expect(gathers.ore).toEqual([{ mapId: 1429, i: 25, j: 25, count: 3, installs: 2, top: [{ id: 200, name: null, count: 3 }] }]);
  expect(gathers.fishing).toEqual([{ mapId: 1429, i: 35, j: 35, count: 3, installs: 3, top: [{ id: 300, name: null, count: 3 }] }]);
});

test("the grid is 2 percent a side: the far edge falls in the last cell, and cells list in map, row, column order", () => {
  const rows = [
    ...["a", "b", "c"].map((i) => mob(i, 1, 100, 100)),
    ...["a", "b", "c"].map((i) => mob(i, 1, 3.9, 0)),
    ...["a", "b", "c"].map((i) => ({ ...mob(i, 1, 0, 0), mapId: 1411 })),
  ];
  expect(buildMapCells(rows, noGathers).mobs[ALL_LEVELS]!.map((c) => [c.mapId, c.i, c.j])).toEqual([[1411, 0, 0], [1429, 1, 0], [1429, 49, 49]]);
});

test("no install id reaches the table", () => {
  const rows = ["install-secret-a", "install-secret-b", "install-secret-c"].map((i) => mob(i, 1, 10, 10));
  const gathers = ["install-secret-a", "install-secret-b", "install-secret-c"].map((i) => gather(i, 100, 10, 10));
  expect(JSON.stringify(buildMapCells(rows, gathers))).not.toContain("install-secret");
});

test("a zone page lists each band's three fullest cells in its zone, and the whole-level table only when no band has any", () => {
  const cell = (mapId: number, i: number, count: number) => ({ mapId, i, j: 0, count, installs: 2, top: [] });
  const cells = {
    step: 2,
    mobs: { all: [cell(1429, 1, 9), cell(1411, 2, 50)], "6-10": [cell(1429, 1, 3), cell(1429, 2, 7), cell(1429, 3, 5), cell(1429, 4, 4), cell(1411, 9, 50)], "11-15": [cell(1411, 5, 3)] },
    gathers: { herb: [], ore: [], fishing: [] },
  };
  expect(zoneBandCells(cells, 1429)).toEqual([{ band: "6-10", cells: [cell(1429, 2, 7), cell(1429, 3, 5), cell(1429, 4, 4)] }]);
  expect(zoneBandCells(cells, 1411).map((b) => b.band)).toEqual(["6-10", "11-15"]);
  expect(zoneBandCells({ ...cells, mobs: { all: cells.mobs.all } }, 1429)).toEqual([{ band: "all", cells: [cell(1429, 1, 9)] }]);
  expect(zoneBandCells(cells, 1436)).toEqual([]);
});
