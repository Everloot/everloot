import { agreedObjectNames, type ObjectSpawnRow } from "@kb/object-spawns";
import type { RecheckScope } from "@kb/coverage";
import { agreedNpcsOf, type NpcSightingRow, type PositionKind } from "@kb/world-pages";
import { ALL_LEVELS, sortBands } from "./map-view";

/**
 * Where the mobs are, and where the herbs, veins and fishing spots are: each zone map cut into a grid, each cell
 * counting the sightings that fell in it. The map draws the cells as squares, the zone pages list the fullest.
 *
 * A cell is a count, never a place a person stood: it is kept only once CELL_MIN_SIGHTINGS sightings from
 * CELL_MIN_INSTALLS installs fell in it, so one install's walk through a zone is never drawn. The names in a cell
 * are the ones 3 installs agree on, as the NPC and object pages print them; the rest stay unnamed.
 *
 * Mobs are the hostile NPC sightings (`npc_sighting`, the player's position while targeting one, or the NPC's own
 * from a window or the minimap); they are grouped five levels at a time, with a whole-level table beside the bands,
 * and every table passes the threshold on its own. Gathers are the loot windows opened on herbs, veins and fishing
 * spots (`loot` rows with an object source, object-spawns.ts).
 */

/** Each cell is this many percent of the zone map, both ways: 50 by 50 cells a zone. */
export const CELL_STEP = 2;
/** A cell is kept once it holds this many sightings from this many installs. */
export const CELL_MIN_SIGHTINGS = 3;
export const CELL_MIN_INSTALLS = 2;
/** Mob levels are grouped five at a time: 1-5, 6-10, ... */
export const BAND_SIZE = 5;
/** How many mobs or objects a cell names. */
const TOP_NAMES = 3;

export const GATHER_LAYERS = ["herb", "ore", "fishing"] as const;
export type GatherLayer = (typeof GATHER_LAYERS)[number];

/** Positions that place a mob within a few dozen yards: the player's own while targeting it, or the NPC's. */
const COUNTED_POSITIONS: readonly PositionKind[] = ["player", "npc", "vignette"];

export interface CellName { id: number; name: string | null; count: number }
export interface MapCell {
  mapId: number;
  /** Column and row on the zone map, from the top-left corner: the cell covers x from i*step to (i+1)*step. */
  i: number;
  j: number;
  count: number;
  installs: number;
  /** The most seen mobs or objects in the cell, most seen first. */
  top: CellName[];
}
export interface MapCells {
  step: number;
  /** By level band ("6-10"), plus ALL_LEVELS. A band with no cell past the threshold is absent. */
  mobs: Record<string, MapCell[]>;
  gathers: Record<GatherLayer, MapCell[]>;
}

export const mapCellsEmpty = (): MapCells => ({ step: CELL_STEP, mobs: {}, gathers: { herb: [], ore: [], fishing: [] } });

/** "6-10" for level 7. */
export function levelBand(level: number): string {
  const lo = Math.floor((level - 1) / BAND_SIZE) * BAND_SIZE + 1;
  return `${lo}-${lo + BAND_SIZE - 1}`;
}

const coordinate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;
const cellIndex = (v: number) => Math.min(Math.floor(v / CELL_STEP), 100 / CELL_STEP - 1);

type Tally = { mapId: number; i: number; j: number; count: number; installs: Set<string>; ids: Map<number, number> };

class Grid {
  private readonly cells = new Map<string, Tally>();
  add(mapId: number, x: number, y: number, installId: string, id: number) {
    const i = cellIndex(x), j = cellIndex(y), key = `${mapId}:${i}:${j}`;
    const t = this.cells.get(key) ?? { mapId, i, j, count: 0, installs: new Set<string>(), ids: new Map<number, number>() };
    t.count += 1;
    t.installs.add(installId);
    t.ids.set(id, (t.ids.get(id) ?? 0) + 1);
    this.cells.set(key, t);
  }
  /** The cells past the threshold, in map, row, column order; install ids go no further than here. */
  list(name: (id: number) => string | null): MapCell[] {
    return [...this.cells.values()]
      .filter((t) => t.count >= CELL_MIN_SIGHTINGS && t.installs.size >= CELL_MIN_INSTALLS)
      .sort((a, b) => a.mapId - b.mapId || a.j - b.j || a.i - b.i)
      .map((t) => ({
        mapId: t.mapId, i: t.i, j: t.j, count: t.count, installs: t.installs.size,
        top: [...t.ids].sort(([ia, ca], [ib, cb]) => cb - ca || ia - ib).slice(0, TOP_NAMES).map(([id, count]) => ({ id, name: name(id), count })),
      }));
  }
}

/**
 * The table from the sightings. `recheck` cuts the names as the NPC and object pages cut them; positions are counts
 * and never cut.
 */
export function buildMapCells(npcs: readonly NpcSightingRow[], gathers: readonly ObjectSpawnRow[], recheck: readonly RecheckScope[] = []): MapCells {
  const mobGrids = new Map<string, Grid>();
  const grid = (band: string) => {
    const g = mobGrids.get(band) ?? new Grid();
    mobGrids.set(band, g);
    return g;
  };
  for (const row of npcs) {
    const install = row.installId.trim();
    if (!install || row.reaction !== "hostile" || !COUNTED_POSITIONS.includes(row.positionKind as PositionKind)) continue;
    if (!Number.isInteger(row.mapId) || row.mapId < 0 || !coordinate(row.x) || !coordinate(row.y)) continue;
    grid(ALL_LEVELS).add(row.mapId, row.x, row.y, install, row.npcId);
    if (typeof row.level === "number" && Number.isInteger(row.level) && row.level >= 1) grid(levelBand(row.level)).add(row.mapId, row.x, row.y, install, row.npcId);
  }
  const agreed = mobGrids.size ? agreedNpcsOf({ npcs: npcs as NpcSightingRow[], recheck }) : null;
  const npcName = (id: number) => agreed?.get(id)?.name ?? null;
  const mobs: Record<string, MapCell[]> = {};
  for (const band of sortBands([...mobGrids.keys()])) {
    const cells = mobGrids.get(band)!.list(npcName);
    if (cells.length) mobs[band] = cells;
  }

  const gatherGrids = { herb: new Grid(), ore: new Grid(), fishing: new Grid() };
  for (const row of gathers) {
    const install = row.installId.trim();
    const kind = row.gatherKind as GatherLayer | undefined;
    if (!install || kind === undefined || !(kind in gatherGrids)) continue;
    if (row.mapId === undefined || !Number.isInteger(row.mapId) || !coordinate(row.x) || !coordinate(row.y)) continue;
    gatherGrids[kind].add(row.mapId, row.x, row.y, install, row.objectId);
  }
  const objectNames = gathers.length ? agreedObjectNames([...gathers], recheck) : new Map<number, string>();
  const objectName = (id: number) => objectNames.get(id) ?? null;
  return {
    step: CELL_STEP,
    mobs,
    gathers: { herb: gatherGrids.herb.list(objectName), ore: gatherGrids.ore.list(objectName), fishing: gatherGrids.fishing.list(objectName) },
  };
}

/** A zone's fullest cells in each level band, fullest first: what its page lists. ALL_LEVELS is left out when a band has cells. */
export function zoneBandCells(cells: MapCells, mapId: number, limit = 3): { band: string; cells: MapCell[] }[] {
  const out = sortBands(Object.keys(cells.mobs))
    .map((band) => ({ band, cells: cells.mobs[band]!.filter((c) => c.mapId === mapId).sort((a, b) => b.count - a.count || a.j - b.j || a.i - b.i).slice(0, limit) }))
    .filter((b) => b.cells.length);
  return out.length > 1 ? out.filter((b) => b.band !== ALL_LEVELS) : out;
}
