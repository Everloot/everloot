import { shownHeatCells, type CreatureHeat, type HeatCell } from "@kb/creature-heat";
import { mapHref, zoneHref } from "@/lib/map-view";
import { WORLD_MAP } from "@/lib/world-map";

/**
 * The positions an entity page draws in its map slot, one zone at a time on the zone's own map art. Pages pass only
 * what they already list in their pin tables (3 installs agreeing, or read from the game files), so the map shows
 * nothing the tables do not.
 */

/** What a mark on an entity's map is; each kind has its colour and shape in the legend. */
export type MarkKind = "npc" | "vendor" | "giver" | "turnin" | "object" | "entrance" | "flight" | "place";

/**
 * One position on a zone map, x and y from 0 to 100 as the pin tables print them. `agreed` is true for a position 3
 * installs agree on (or, for an entrance, zoned in from), false for one only the game files give: drawn hollow.
 */
export interface MapMark { kind: MarkKind; mapId: number; x: number; y: number; label: string; agreed: boolean }

/** The fields of the asset upload's map art this reads; the page passes its own `assets.maps`. */
export interface ZoneArt { uiMapId: number; kind: string; heldBack: boolean; url: string }

/**
 * A creature's heat layer on one zone (#1838): the published cells as drawn (`size` 2 when a thin grid is merged into
 * 2 x 2 blocks), the busiest cell's count for the colour scale, and the installs behind it for the label.
 */
export interface ZoneHeat { size: 1 | 2; cells: HeatCell[]; max: number; installs: number }

/** The most heat cells drawn on one zone map: the busiest ones, so a very wide grid stays a light page. */
export const HEAT_DRAWN_MAX = 2_500;
const busiest = (cells: HeatCell[]) => cells.length <= HEAT_DRAWN_MAX ? cells : [...cells].sort((a, b) => b[2] - a[2] || a[1] - b[1] || a[0] - b[0]).slice(0, HEAT_DRAWN_MAX);

/** One zone the map can show: its art, its shape, its marks, its heat layer if any, and the world map's link for it. */
export interface MapZoneView { mapId: number; name: string; art: string; ratio: string; href: string; marks: MapMark[]; heat?: ZoneHeat }

/**
 * The zones to draw, the zone with the most marks first. A zone needs its map art in the asset upload and must be one
 * the world map draws (no held-back zone, by the art's flag or by the map data), so there is never a broken or
 * spoiling picture. Marks outside 0 to 100 are left off. The link opens one mark as its spot, several as the zone.
 */
export function entityMapZones(marks: readonly MapMark[], maps: readonly ZoneArt[] | null | undefined, heat: readonly CreatureHeat[] = []): MapZoneView[] {
  const byZone = new Map<number, MapMark[]>();
  for (const m of marks) {
    if (!(m.x >= 0 && m.x <= 100 && m.y >= 0 && m.y <= 100)) continue;
    byZone.set(m.mapId, [...(byZone.get(m.mapId) ?? []), m]);
  }
  // A zone with a heat layer and no mark is drawn too, after the zones with marks.
  const heatByZone = new Map(heat.map((h) => [h.mapId, h]));
  for (const h of heat) if (!byZone.has(h.mapId)) byZone.set(h.mapId, []);
  const out: MapZoneView[] = [];
  for (const [mapId, here] of byZone) {
    const shape = WORLD_MAP.zones.find((z) => z.uiMapId === mapId);
    const art = maps?.find((a) => a.kind === "zone" && a.uiMapId === mapId && !a.heldBack);
    if (!shape || !art) continue;
    const ratio = `${Math.abs(shape.bounds.left - shape.bounds.right)} / ${Math.abs(shape.bounds.top - shape.bounds.bottom)}`;
    const href = here.length === 1 ? mapHref({ mapId, x: here[0]!.x, y: here[0]!.y }) : zoneHref(mapId);
    const grid = heatByZone.get(mapId);
    const coarse = grid ? shownHeatCells(grid) : null;
    const shown = coarse ? { ...coarse, cells: busiest(coarse.cells) } : null;
    out.push({
      mapId, name: shape.name, art: art.url, ratio, href, marks: here,
      ...(grid && shown ? { heat: { ...shown, max: Math.max(...shown.cells.map(([, , n]) => n)), installs: grid.installs } } : {}),
    });
  }
  // A stable sort: zones with as many marks keep the order the page listed them in; then the most installs of heat.
  return out.sort((a, b) => b.marks.length - a.marks.length || (b.heat?.installs ?? 0) - (a.heat?.installs ?? 0));
}
