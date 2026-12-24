import { expect, test } from "vitest";
import { WORLD_MAP } from "../world-map";
import { PLACE_NAMES } from "./place-names";

test("lists every zone, continent, dungeon entrance and flight point on the public map", () => {
  const held = new Set((WORLD_MAP.heldBackZones ?? []).map((zone) => zone.name));
  const heldIds = new Set((WORLD_MAP.heldBackZones ?? []).map((zone) => zone.uiMapId));
  const names = [...WORLD_MAP.zones, ...WORLD_MAP.continents, ...WORLD_MAP.entrances].map((place) => place.name)
    .concat(WORLD_MAP.flightNodes.filter((node) => !heldIds.has(node.uiMapId!)).flatMap((node) => node.name.split(",").map((part) => part.trim())));
  const listed = new Set(PLACE_NAMES);
  expect([...new Set(names)].filter((name) => !held.has(name) && !listed.has(name.replace(/^The /, "")))).toEqual([]);
});
