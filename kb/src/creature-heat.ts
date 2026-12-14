/**
 * Where players met each creature, as a grid per creature and zone (#1838). The positions are the ones players already
 * upload: `npc_sighting` rows (`player`: where the player stood while targeting it; `interaction`: with its window
 * open; `vignette`: a rare's own minimap marker) and kill loot windows from the loot API with a known source creature
 * (where the player stood looting the corpse). So the grid shows where a creature is fought, not its exact spawn points.
 *
 * Each zone is 100 x 100 cells of 1 unit on the 0..100 map scale. The rules that keep one install from painting the map:
 * - an install counts once per cell, however many rows it sent there;
 * - an install lights at most `HEAT_CELL_CAP` cells of one creature in one zone (its busiest cells);
 * - a cell is published only when `WORLD_AGREEMENT` (3) distinct installs reported it, the same bar as pins.
 * Cells below the bar are dropped, not blurred, and a creature and zone with no published cell is left out.
 *
 * The output holds only creature id, zone id, cells and counts, plus how many installs reached a published cell:
 * no install id, capture time, per-install trail or name.
 */
import { z } from "zod";
import { WORLD_AGREEMENT } from "./world-pages.js";

/** Cells per side of a zone's grid: 1 unit on the 0..100 map scale. */
export const HEAT_GRID = 100;
/** The most cells one install can light for one creature in one zone. */
export const HEAT_CELL_CAP = 32;
/** The `npc_sighting` positions the grid reads. `npc` is in the protocol, but no addon sends it. */
export const HEAT_POSITION_KINDS = ["player", "interaction", "vignette"] as const;

/** One position: whose upload it came from, which creature, and where on which zone map. */
export interface HeatRow { installId: string; npcId: number; mapId: number; x: number; y: number }

/** A published cell: column, row (0..99, x and y floored) and the distinct installs that reported it. */
export type HeatCell = [x: number, y: number, installs: number];

/** One creature's grid in one zone: only cells at 3 installs or more, and the installs behind them. */
export interface CreatureHeat {
  npcId: number;
  mapId: number;
  /** Distinct installs that reached at least one published cell. */
  installs: number;
  /** Sorted by row, then column. */
  cells: HeatCell[];
}

/**
 * The published shape, strict: any other key (an install id, a time, a name) fails it, and so does a cell below the
 * bar or off the grid. The stored file is checked against it on write and on read.
 */
const cellIndex = z.number().int().min(0).max(HEAT_GRID - 1);
export const CreatureHeatSchema = z.strictObject({
  npcId: z.number().int().positive(),
  mapId: z.number().int().positive(),
  installs: z.number().int().min(WORLD_AGREEMENT),
  cells: z.array(z.tuple([cellIndex, cellIndex, z.number().int().min(WORLD_AGREEMENT)])).min(1),
});

/**
 * The same rules as `CreatureHeatSchema`, written out by hand for a page's read of the stored file: a few times faster
 * on a large file. The job checks every grid against the schema itself before it writes.
 */
export function isPublishedHeat(v: unknown): v is CreatureHeat {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const h = v as Record<string, unknown>;
  const keys = Object.keys(h);
  if (keys.length !== 4 || !["npcId", "mapId", "installs", "cells"].every((k) => k in h)) return false;
  if (!positiveInt(h.npcId) || !positiveInt(h.mapId) || !Number.isInteger(h.installs) || (h.installs as number) < WORLD_AGREEMENT) return false;
  if (!Array.isArray(h.cells) || h.cells.length === 0) return false;
  for (const c of h.cells) {
    if (!Array.isArray(c) || c.length !== 3) return false;
    const [x, y, n] = c as unknown[];
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(n)) return false;
    if ((x as number) < 0 || (x as number) >= HEAT_GRID || (y as number) < 0 || (y as number) >= HEAT_GRID || (n as number) < WORLD_AGREEMENT) return false;
  }
  return true;
}

const positiveInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const onMap = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

/** The positions the grid reads, from raw corpus records. Anything malformed or off the 0..100 scale is skipped. */
export function heatRowsFromRecords(records: readonly unknown[]): HeatRow[] {
  const rows: HeatRow[] = [];
  for (const raw of records) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const installId = typeof r.installId === "string" ? r.installId.trim() : "";
    if (!installId || !positiveInt(r.mapId) || !onMap(r.x) || !onMap(r.y)) continue;
    if (r.kind === "npc_sighting" && positiveInt(r.npcId) && (HEAT_POSITION_KINDS as readonly unknown[]).includes(r.positionKind)) {
      rows.push({ installId, npcId: r.npcId, mapId: r.mapId, x: r.x, y: r.y });
    } else if (r.kind === "loot" && r.lootType === "kill" && r.sourceEvidence === "loot-api" && positiveInt(r.sourceNpcId)) {
      // The loot API names the corpse; an empty-window row names its creature by a guess and is left out.
      rows.push({ installId, npcId: r.sourceNpcId, mapId: r.mapId, x: r.x, y: r.y });
    }
  }
  return rows;
}

const cellOf = (v: number) => Math.min(HEAT_GRID - 1, Math.floor(v));

/** The grids with a published cell, by creature then zone. Pure: the same rows in any order give the same output. */
export function creatureHeat(rows: readonly HeatRow[]): CreatureHeat[] {
  // creature|zone -> install -> cell index -> rows there
  const groups = new Map<string, { npcId: number; mapId: number; installs: Map<string, Map<number, number>> }>();
  for (const row of rows) {
    const key = `${row.npcId}|${row.mapId}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { npcId: row.npcId, mapId: row.mapId, installs: new Map() }));
    let cells = g.installs.get(row.installId);
    if (!cells) g.installs.set(row.installId, (cells = new Map()));
    const cell = cellOf(row.y) * HEAT_GRID + cellOf(row.x);
    cells.set(cell, (cells.get(cell) ?? 0) + 1);
  }
  const out: CreatureHeat[] = [];
  for (const g of groups.values()) {
    // cell -> the installs that count there (each once)
    const reached = new Map<number, Set<string>>();
    for (const [installId, cells] of g.installs) {
      // The install's busiest cells, ties by cell order, so the cap does not depend on row order.
      const kept = [...cells].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, HEAT_CELL_CAP);
      for (const [cell] of kept) {
        let here = reached.get(cell);
        if (!here) reached.set(cell, (here = new Set()));
        here.add(installId);
      }
    }
    const published = [...reached].filter(([, here]) => here.size >= WORLD_AGREEMENT).sort((a, b) => a[0] - b[0]);
    if (!published.length) continue;
    const installs = new Set(published.flatMap(([, here]) => [...here]));
    out.push({
      npcId: g.npcId,
      mapId: g.mapId,
      installs: installs.size,
      cells: published.map(([cell, here]) => [cell % HEAT_GRID, Math.floor(cell / HEAT_GRID), here.size]),
    });
  }
  return out.sort((a, b) => a.npcId - b.npcId || a.mapId - b.mapId);
}

/**
 * The cells a page draws: as published, or, when a creature has few cells in a zone, merged into 2 x 2 blocks so a thin
 * grid stays readable. A block takes its busiest cell's count; nothing below the bar is ever added.
 */
export const HEAT_COARSE_BELOW = 12;
export function shownHeatCells(heat: Pick<CreatureHeat, "cells">): { size: 1 | 2; cells: HeatCell[] } {
  if (heat.cells.length >= HEAT_COARSE_BELOW) return { size: 1, cells: heat.cells };
  const blocks = new Map<number, number>();
  for (const [x, y, n] of heat.cells) {
    const key = Math.floor(y / 2) * HEAT_GRID + Math.floor(x / 2);
    blocks.set(key, Math.max(blocks.get(key) ?? 0, n));
  }
  return { size: 2, cells: [...blocks].sort((a, b) => a[0] - b[0]).map(([key, n]) => [(key % HEAT_GRID) * 2, Math.floor(key / HEAT_GRID) * 2, n]) };
}
