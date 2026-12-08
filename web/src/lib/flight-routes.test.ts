import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { MapFlightLine } from "./map-view";
import { aboutTime, findRoute, flightHops, FLIGHT_SPEED, flightSeconds, routeBox } from "./flight-routes";

// SYNTHETIC lines on the stitched map; the numbers are made up. a-b-c in a row, d off to the side, e reached one way only.
const line = (from: string, to: string, seconds: number, cost: number, points: [number, number][], back?: { seconds: number; cost: number; points: [number, number][] }): MapFlightLine =>
  ({ id: `l${from}-${to}`, from, to, points, heldBack: false, seconds, cost, ...(back ? { back } : {}) });
const lines: MapFlightLine[] = [
  line("a", "b", 60, 110, [[0, 0], [100, 0]], { seconds: 70, cost: 110, points: [[100, 0], [50, 20], [0, 0]] }),
  line("b", "c", 60, 110, [[100, 0], [200, 0]], { seconds: 60, cost: 110, points: [[200, 0], [100, 0]] }),
  // The direct flight is slower than the two hops through b, and dearer.
  line("a", "c", 130, 330, [[0, 0], [100, 80], [200, 0]], { seconds: 130, cost: 330, points: [[200, 0], [100, 80], [0, 0]] }),
  line("c", "d", 30, 50, [[200, 0], [200, 50]], { seconds: 30, cost: 50, points: [[200, 50], [200, 0]] }),
  line("d", "e", 10, 0, [[200, 50], [250, 50]]),
];
const hops = flightHops(lines);

describe("flight times", () => {
  test("the speed is the addon's: the same number the flight clock divides by", () => {
    const lua = readFileSync(resolve(process.cwd(), "..", "addon", "modules", "flight.lua"), "utf8");
    expect(lua).toMatch(new RegExp(`^F\\.SPEED = ${FLIGHT_SPEED}$`, "m"));
    expect(flightSeconds(6310)).toBe(210);
    expect(flightSeconds(0)).toBe(0);
  });

  test("a time reads as minutes and seconds, whichever it has", () => {
    expect(aboutTime(260)).toBe("about 4 min 20 s");
    expect(aboutTime(240)).toBe("about 4 min");
    expect(aboutTime(45)).toBe("about 45 s");
    expect(aboutTime(59.6)).toBe("about 1 min");
    expect(aboutTime(-3)).toBe("about 0 s");
  });
});

describe("hops", () => {
  test("a line gives a hop each way it is flown, the flight back with its own time, cost and points", () => {
    expect(hops.filter((h) => h.from === "b" && h.to === "a")).toEqual([{ from: "b", to: "a", seconds: 70, cost: 110, points: [[100, 0], [50, 20], [0, 0]] }]);
    expect(hops.filter((h) => h.from === "e")).toEqual([]);
    expect(hops).toHaveLength(9);
  });

  test("a line from an answer cached before the times gives no hop", () => {
    expect(flightHops([{ id: "l", from: "a", to: "b", points: [[0, 0], [1, 1]], heldBack: false }])).toEqual([]);
  });
});

describe("the route between two flight masters", () => {
  test("is the least total time, hops added up, not the fewest hops", () => {
    const route = findRoute(hops, "a", "c")!;
    expect(route.hops.map((h) => [h.from, h.to])).toEqual([["a", "b"], ["b", "c"]]);
    expect([route.seconds, route.cost]).toEqual([120, 220]);
  });

  test("the way back is its own route, with the flight back's time", () => {
    const route = findRoute(hops, "c", "a")!;
    expect(route.hops.map((h) => [h.from, h.to])).toEqual([["c", "b"], ["b", "a"]]);
    expect(route.seconds).toBe(130);
    expect(route.hops[1]!.points).toEqual([[100, 0], [50, 20], [0, 0]]);
  });

  test("a one-way flight is flown one way only; an unreachable pair, and a master and itself, give nothing", () => {
    expect(findRoute(hops, "a", "e")!.hops.map((h) => h.to)).toEqual(["b", "c", "d", "e"]);
    expect(findRoute(hops, "e", "a")).toBeNull();
    expect(findRoute(hops, "a", "zz")).toBeNull();
    expect(findRoute(hops, "a", "a")).toBeNull();
    expect(findRoute([], "a", "b")).toBeNull();
  });

  test("between equal times the cheaper way wins", () => {
    const tie = flightHops([
      line("a", "b", 60, 500, [[0, 0], [1, 0]]),
      line("a", "x", 30, 100, [[0, 0], [0, 1]]),
      line("x", "b", 30, 100, [[0, 1], [1, 0]]),
    ]);
    expect(findRoute(tie, "a", "b")!.hops.map((h) => h.to)).toEqual(["x", "b"]);
  });

  test("the box around a route holds every point of every hop", () => {
    expect(routeBox(findRoute(hops, "a", "d")!)).toEqual({ x: 0, y: 0, width: 200, height: 50 });
  });
});
