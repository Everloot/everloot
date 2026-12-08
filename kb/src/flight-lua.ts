/**
 * The addon's flight lengths (addon/modules/flight_data.lua), from the taxi tables: every direct flight between two
 * flight masters on the world map's continents, each way, measured through all of its TaxiPathNode points in three
 * dimensions. The addon sums the hops of a route and divides by its flight speed; yards, not seconds, so the speed
 * can be tuned without regenerating the table.
 */
import { readClientMeta, readClientRows, readClientTables } from "./client-snapshot.js";
import { NOT_A_FLIGHT_MASTER, pathPoints, pathYards } from "./world-map-data.js";

type Rows = Map<number, Record<string, unknown>>;
export type FlightLengths = { nodes: { id: number; name: string }[]; paths: { from: number; to: number; yards: number }[] };

export function flightLengths(nodes: Rows, paths: Rows, pathNodes: Rows, continentIds: Set<number>): FlightLengths {
  const names = new Map<number, { name: string; continentId: number }>();
  for (const n of nodes.values()) {
    const name = typeof n.Name_lang === "string" ? n.Name_lang.trim() : "";
    if (name && !NOT_A_FLIGHT_MASTER.test(name) && continentIds.has(Number(n.ContinentID))) names.set(Number(n.ID), { name, continentId: Number(n.ContinentID) });
  }
  // The same points and lengths the world map's lines carry (world-map-data.ts), so the site and the addon agree.
  const byPath = pathPoints(pathNodes);
  const out: FlightLengths["paths"] = [];
  const seen = new Set<string>();
  for (const p of [...paths.values()].sort((a, b) => Number(a.ID) - Number(b.ID))) {
    const from = Number(p.FromTaxiNode), to = Number(p.ToTaxiNode), a = names.get(from), b = names.get(to);
    const line = byPath.get(Number(p.ID));
    if (!a || !b || a.continentId !== b.continentId || !line || line.length < 2 || seen.has(`${from}-${to}`)) continue;
    seen.add(`${from}-${to}`);
    out.push({ from, to, yards: pathYards(line) });
  }
  const used = new Set(out.flatMap((p) => [p.from, p.to]));
  return {
    nodes: [...names].filter(([id]) => used.has(id)).map(([id, n]) => ({ id, name: n.name })).sort((x, y) => x.id - y.id),
    paths: out.sort((x, y) => x.from - y.from || x.to - y.to),
  };
}

const quote = (s: string) => JSON.stringify(s);

export function flightLua(version: string, data: FlightLengths): string {
  return `-- Forever flight paths from the game files (build ${version}); lengths in yards, found in game files, unconfirmed.\n`
    + "-- Regenerated with the game data on every client build (kb/src/flight-lua.ts).\n"
    + "local E = Everloot\nE.FLIGHT_NODES = {\n"
    + data.nodes.map((n) => `  [${n.id}] = ${quote(n.name)},`).join("\n")
    + "\n}\nE.FLIGHT_YARDS = {\n"
    + data.paths.map((p) => `  [${quote(`${p.from}-${p.to}`)}] = ${p.yards},`).join("\n") + "\n}\n";
}

/** The Lua file for a snapshot; empty tables when the snapshot lacks a taxi table. */
export function snapshotFlightLua(snapshotPath: string, continentIds: Set<number>): string {
  const present = new Set(readClientTables(snapshotPath));
  const get = (t: string): Rows => (present.has(t) ? readClientRows(snapshotPath, t) : new Map());
  return flightLua(readClientMeta(snapshotPath).version, flightLengths(get("TaxiNodes"), get("TaxiPath"), get("TaxiPathNode"), continentIds));
}
