/**
 * Flight times and routes on the world map. The game files give each flight's length (map.json: TaxiPathNode, measured
 * through every point in three dimensions) and its cost; the addon's flight clock reads the same lengths at FLIGHT_SPEED
 * yards a second (addon/modules/flight.lua), so the site and the addon name the same time. A route between two flight
 * masters is the chain of flights with the least total time, which is what the game flies: it picks the shortest way,
 * and the speed is one. Pure, so the page and the zone pages share it and it is tested without a browser.
 */
import type { Box, MapFlightLine } from "./map-view";

/**
 * Yards a second on a flight path, the addon's F.SPEED. Blizzard publishes no figure; InFlight's measured Classic Era
 * and Forever times against the files' lengths give 30.0 (docs/sources/LEDGER.md).
 */
export const FLIGHT_SPEED = 30;

export const flightSeconds = (yards: number): number => Math.round(yards / FLIGHT_SPEED);

/** "about 4 min 20 s", "about 4 min", "about 45 s". */
export function aboutTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds)), m = Math.floor(s / 60), r = s % 60;
  return `about ${m ? `${m} min${r ? ` ${r} s` : ""}` : `${r} s`}`;
}

/** One flight the game sells, one way: a line of the map in its own direction, or its flight back. Points on the stitched map. */
export interface FlightHop { from: string; to: string; seconds: number; cost: number; points: [number, number][] }

/**
 * Every flight one way: each line's own direction, and its flight back when the files have one. A line without a time
 * (a pins answer cached before the times) gives no hop.
 */
export function flightHops(lines: readonly MapFlightLine[]): FlightHop[] {
  const hops: FlightHop[] = [];
  for (const l of lines) {
    if (l.seconds === undefined || l.cost === undefined) continue;
    hops.push({ from: l.from, to: l.to, seconds: l.seconds, cost: l.cost, points: l.points });
    if (l.back) hops.push({ from: l.to, to: l.from, seconds: l.back.seconds, cost: l.back.cost, points: l.back.points });
  }
  return hops;
}

export interface FlightRoute { hops: FlightHop[]; seconds: number; cost: number }

type Reach = { seconds: number; cost: number; via: FlightHop | null };
const sooner = (a: Reach, b: Reach) => a.seconds < b.seconds || (a.seconds === b.seconds && a.cost < b.cost);

/**
 * The quickest chain of flights from one flight master to another: the least total time, the lower cost between equal
 * times. Null when no chain joins them (the other continent, or a one-way flight the wrong way), and for a master and itself.
 */
export function findRoute(hops: readonly FlightHop[], from: string, to: string): FlightRoute | null {
  if (from === to) return null;
  const leaving = new Map<string, FlightHop[]>();
  for (const h of hops) leaving.set(h.from, [...(leaving.get(h.from) ?? []), h]);
  const best = new Map<string, Reach>([[from, { seconds: 0, cost: 0, via: null }]]);
  const open = new Set([from]), settled = new Set<string>();
  // A few dozen masters a continent: the plain search is quick enough.
  while (open.size) {
    let at: string | undefined;
    for (const id of open) if (at === undefined || sooner(best.get(id)!, best.get(at)!)) at = id;
    open.delete(at!);
    settled.add(at!);
    if (at === to) break;
    const here = best.get(at!)!;
    for (const h of leaving.get(at!) ?? []) {
      if (settled.has(h.to)) continue;
      const next = { seconds: here.seconds + h.seconds, cost: here.cost + h.cost, via: h };
      const known = best.get(h.to);
      if (!known || sooner(next, known)) {
        best.set(h.to, next);
        open.add(h.to);
      }
    }
  }
  const end = best.get(to);
  if (!end?.via) return null;
  const route: FlightHop[] = [];
  for (let step: Reach | undefined = end; step?.via; step = best.get(step.via.from)) route.unshift(step.via);
  return { hops: route, seconds: end.seconds, cost: end.cost };
}

/** The box around a route's every point, in yards, for fitting it to the view. */
export function routeBox(route: FlightRoute): Box {
  const xs = route.hops.flatMap((h) => h.points.map((p) => p[0])), ys = route.hops.flatMap((h) => h.points.map((p) => p[1]));
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
