import { describe, expect, test } from "vitest";
import { creatureHeat, CreatureHeatSchema, HEAT_CELL_CAP, heatRowsFromRecords, isPublishedHeat, shownHeatCells, type HeatRow } from "../src/creature-heat.js";

const row = (installId: string, x: number, y: number, extra: Partial<HeatRow> = {}): HeatRow => ({ installId, npcId: 1137, mapId: 1426, x, y, ...extra });
const installs = (n: number, prefix = "i") => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe("#1838 grid", () => {
  test("AC-2: 2 installs never publish a cell; 3 do, and a creature with no published cell is left out", () => {
    expect(creatureHeat(installs(2).map((i) => row(i, 40.2, 50.9)))).toEqual([]);
    expect(creatureHeat(installs(3).map((i) => row(i, 40.2, 50.9)))).toEqual([{ npcId: 1137, mapId: 1426, installs: 3, cells: [[40, 50, 3]] }]);
  });

  test("AC-1: cells are 1 unit on the 0..100 scale, per creature and per zone; 100 stays in the last cell", () => {
    const rows = installs(3).flatMap((i) => [row(i, 40.1, 50.1), row(i, 40.9, 50.9), row(i, 41.0, 50.5), row(i, 100, 100), row(i, 40.5, 50.5, { mapId: 1411 }), row(i, 40.5, 50.5, { npcId: 7 })]);
    expect(creatureHeat(rows)).toEqual([
      { npcId: 7, mapId: 1426, installs: 3, cells: [[40, 50, 3]] },
      { npcId: 1137, mapId: 1411, installs: 3, cells: [[40, 50, 3]] },
      { npcId: 1137, mapId: 1426, installs: 3, cells: [[40, 50, 3], [41, 50, 3], [99, 99, 3]] },
    ]);
  });

  test("AC-3: one install with 1,000 rows in a cell counts once, and still cannot publish it with one other", () => {
    const flood = Array.from({ length: 1000 }, () => row("heavy", 12.3, 45.6));
    expect(creatureHeat([...flood, row("b", 12.7, 45.1)])).toEqual([]);
    expect(creatureHeat([...flood, row("b", 12.7, 45.1), row("c", 12.0, 45.9)])[0]!.cells).toEqual([[12, 45, 3]]);
  });

  test("AC-3: an install lights at most the cap's cells of one creature in one zone, its busiest ones", () => {
    // Three installs each send one row in 100 cells along a line, and two rows in 5 of them.
    const spread = (i: string) => [
      ...Array.from({ length: 100 }, (_, x) => row(i, x + 0.5, 10.5)),
      ...[3, 30, 60, 90, 95].map((x) => row(i, x + 0.5, 10.5)),
    ];
    const [heat] = creatureHeat(installs(3).flatMap(spread));
    expect(heat!.cells).toHaveLength(HEAT_CELL_CAP);
    for (const x of [3, 30, 60, 90, 95]) expect(heat!.cells).toContainEqual([x, 10, 3]);
    // The cap is per creature and zone: the same install in another zone lights its own cells there.
    const elsewhere = installs(3).flatMap((i) => spread(i).map((r) => ({ ...r, mapId: 1411 })));
    expect(creatureHeat([...installs(3).flatMap(spread), ...elsewhere]).map((h) => h.cells.length)).toEqual([HEAT_CELL_CAP, HEAT_CELL_CAP]);
  });

  test("the output does not depend on row order", () => {
    const rows = [...installs(4).flatMap((i, n) => [row(i, 20 + n, 30), row(i, 20, 30), row(i, 21, 30)])];
    expect(creatureHeat([...rows].reverse())).toEqual(creatureHeat(rows));
  });

  test("fake reports: 10 fake installs publish their one cell, but cannot remove, lower or outnumber real coverage elsewhere", () => {
    // Real coverage: 3 to 5 installs across 20 cells of a creature's camp.
    const real = installs(5, "real").flatMap((i, n) => Array.from({ length: 20 }, (_, c) => row(i, 30 + (c % 5), 60 + Math.floor(c / 5))).slice(0, 20 - n * 3));
    const before = creatureHeat(real)[0]!;
    // 10 fake installs: each floods one shared cell, then tries to paint the whole zone with 1,000 rows apiece.
    const fakes = installs(10, "fake").flatMap((i) => [
      ...Array.from({ length: 1000 }, () => row(i, 80.5, 10.5)),
      ...Array.from({ length: 1000 }, (_, k) => row(i, k % 100, Math.floor(k / 100) * 10 + 1)),
    ]);
    const after = creatureHeat([...real, ...fakes])[0]!;
    // The fake cell is published, with a count of 10: the limit, documented.
    expect(after.cells).toContainEqual([80, 10, 10]);
    // Every real cell is still there with the same count.
    for (const cell of before.cells) expect(after.cells).toContainEqual(cell);
    // Each fake install reached at most the cap's cells, so all ten together lit at most 10 x the cap.
    const fakeOnly = creatureHeat(fakes)[0]!;
    expect(fakeOnly.cells.length).toBeLessThanOrEqual(HEAT_CELL_CAP);
    expect(fakeOnly.cells.reduce((sum, [, , n]) => sum + n, 0)).toBeLessThanOrEqual(10 * HEAT_CELL_CAP);
  });
});

describe("#1838 rows", () => {
  const sighting = (installId: string, positionKind: unknown, extra: Record<string, unknown> = {}) => ({
    kind: "npc_sighting", installId, capturedAt: "2026-12-01T00:00:00Z", npcId: 1137, name: "Rockjaw", mapId: 1426, x: 40.2, y: 50.9, positionKind, ...extra,
  });
  const kill = (installId: string, extra: Record<string, unknown> = {}) => ({
    kind: "loot", installId, lootType: "kill", sourceEvidence: "loot-api", sourceNpcId: 1137, mapId: 1426, x: 41.5, y: 51.5, items: [], ...extra,
  });

  test("player, interaction and vignette sightings and loot-API kill windows count; npc, unmarked and guessed rows do not", () => {
    const rows = heatRowsFromRecords([
      sighting("a", "player"), sighting("b", "interaction"), sighting("c", "vignette"),
      sighting("d", "npc"), sighting("e", undefined),
      kill("f"), kill("g", { sourceEvidence: "empty-window" }), kill("h", { lootType: "fishing" }), kill("i", { sourceNpcId: 0 }),
    ]);
    expect(rows.map((r) => r.installId)).toEqual(["a", "b", "c", "f"]);
    expect(rows.at(-1)).toEqual({ installId: "f", npcId: 1137, mapId: 1426, x: 41.5, y: 51.5 });
  });

  test("rows with no install, no map or a position off the 0..100 scale are skipped", () => {
    expect(heatRowsFromRecords([
      sighting("  ", "player"), sighting("a", "player", { mapId: 0 }), sighting("a", "player", { x: 100.5 }), sighting("a", "player", { y: -1 }),
      sighting("a", "player", { x: Number.NaN }), kill("a", { x: undefined }), null, "text",
    ])).toEqual([]);
    expect(heatRowsFromRecords([sighting(" a ", "player")])[0]!.installId).toBe("a");
  });
});

describe("#1838 privacy", () => {
  test("AC-4: the output holds only creature id, zone id, cells and counts; the strict schema refuses anything else", () => {
    const records = installs(4).flatMap((i) => [
      { kind: "npc_sighting", installId: i, capturedAt: "2026-12-01T00:00:00Z", npcId: 1137, name: "Rockjaw", mapId: 1426, x: 40.2, y: 50.9, positionKind: "player", characterName: "Someone" },
    ]);
    const heat = creatureHeat(heatRowsFromRecords(records));
    expect(heat).toHaveLength(1);
    for (const h of heat) {
      expect(Object.keys(h).sort()).toEqual(["cells", "installs", "mapId", "npcId"]);
      expect(CreatureHeatSchema.safeParse(h).success).toBe(true);
    }
    const text = JSON.stringify(heat);
    for (const leak of ["i0", "i1", "2026-12-01", "Rockjaw", "Someone", "installId", "capturedAt"]) expect(text).not.toContain(leak);
    const good = heat[0]!;
    expect(CreatureHeatSchema.safeParse({ ...good, installId: "i0" }).success).toBe(false);
    expect(CreatureHeatSchema.safeParse({ ...good, capturedAt: "2026-12-01T00:00:00Z" }).success).toBe(false);
    expect(CreatureHeatSchema.safeParse({ ...good, name: "Rockjaw" }).success).toBe(false);
    expect(CreatureHeatSchema.safeParse({ ...good, cells: [[40, 50, 2]] }).success).toBe(false);
    expect(CreatureHeatSchema.safeParse({ ...good, cells: [[100, 50, 3]] }).success).toBe(false);
    expect(CreatureHeatSchema.safeParse({ ...good, cells: [] }).success).toBe(false);
  });
});

describe("#1838 read check", () => {
  test("the pages' hand-written check agrees with the strict schema", () => {
    const good = { npcId: 1137, mapId: 1426, installs: 3, cells: [[40, 50, 3], [0, 99, 7]] };
    const cases: unknown[] = [
      good, { ...good, installId: "i0" }, { ...good, capturedAt: "x" }, { ...good, name: "Rockjaw" }, { npcId: 1137, mapId: 1426, cells: good.cells },
      { ...good, installs: 2 }, { ...good, installs: 3.5 }, { ...good, npcId: 0 }, { ...good, mapId: "1426" }, { ...good, cells: [] },
      { ...good, cells: [[40, 50, 2]] }, { ...good, cells: [[100, 50, 3]] }, { ...good, cells: [[-1, 50, 3]] }, { ...good, cells: [[40.5, 50, 3]] },
      { ...good, cells: [[40, 50, 3, 1]] }, { ...good, cells: [[40, 50]] }, { ...good, cells: [{ 0: 40, 1: 50, 2: 3 }] }, null, [], "x",
    ];
    for (const c of cases) expect(isPublishedHeat(c), JSON.stringify(c)).toBe(CreatureHeatSchema.safeParse(c).success);
  });
});

describe("#1838 coarse cells", () => {
  test("a thin grid is drawn in 2 x 2 blocks at its busiest cell's count; a full one as published", () => {
    expect(shownHeatCells({ cells: [[40, 50, 3], [41, 51, 5], [43, 50, 4]] })).toEqual({ size: 2, cells: [[40, 50, 5], [42, 50, 4]] });
    const full = Array.from({ length: 12 }, (_, x) => [x, 0, 3] as [number, number, number]);
    expect(shownHeatCells({ cells: full })).toEqual({ size: 1, cells: full });
  });
});
