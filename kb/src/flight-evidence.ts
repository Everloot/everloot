import { SITE } from "@everloot/protocol";
import { allTerms } from "./search.js";
import { worldToZone, zoneAt, zoneTable, zoneToWorld } from "./world-coords.js";
import { WorldMapData } from "./world-map-data.js";

export const FlightMap = WorldMapData.pick({ schema: true, zones: true, heldBackZones: true, flightNodes: true });
export type FlightMap = Pick<WorldMapData, "schema" | "zones" | "heldBackZones" | "flightNodes">;

const FLIGHT = /\bflight (?:paths?|masters?|points?)\b/;
const FACTION = /\b(?:alliance|horde)\b/g;
const LOOKUP_WORDS = new Set("a an any are can closest do does find for have i in is me nearest of on show the there to use what where which".split(" "));

/** Answer a faction flight-point lookup for one named, released Forever zone. */
export function flightPathClaim(question: string, map: FlightMap): { claim: string; url: string } | undefined {
  const query = allTerms(question).replace(/\b(?:world of warcraft|wow) forever$/, "").trim();
  const flight = query.match(FLIGHT);
  const sides = query.match(FACTION);
  if (!flight || sides?.length !== 1 || !map.flightNodes.some((node) => node.faction)) return;
  const side = sides[0]!;
  const faction = side === "horde" ? "Horde" : "Alliance";
  const place = ` ${query.replace(flight[0], " ").replace(FACTION, " ")} `;
  const publicZones = zoneTable(map);
  const destination = publicZones.find((zone) => {
    const name = allTerms(zone.name);
    const phrase = ` ${name} `;
    return name.length > 0 && place.includes(phrase)
      && place.replace(phrase, " ").trim().split(/\s+/).every((word) => !word || LOOKUP_WORDS.has(word));
  });
  if (!destination) return;

  const zones = zoneTable({ zones: [...map.zones, ...map.heldBackZones] });
  const visible = new Set(publicZones.map((zone) => zone.mapId));
  const hidden = map.heldBackZones.map((zone) => zone.name.toLowerCase());
  const flights = map.flightNodes.flatMap((node) => {
    if (node.continentId !== destination.continentId || hidden.some((name) => node.name.toLowerCase().includes(name))) return [];
    const zone = zoneAt(zones, node, node.uiMapId);
    if (!zone || !visible.has(zone.mapId)) return [];
    return [{ ...node, zone, name: node.name.split(",")[0]!.trim() }];
  });
  const local = flights.filter((node) => node.zone.mapId === destination.mapId);
  const usable = flights.filter((node) => node.faction === side || node.faction === "both");
  const localUsable = usable.filter((node) => node.zone.mapId === destination.mapId);
  const mapLink = (node: typeof flights[number]) => {
    const point = worldToZone(zones, node.zone.mapId, node);
    const url = `${SITE}/map?zone=${node.zone.mapId}`;
    return point ? `${url}&x=${Math.round(point.x * 1000) / 10}&y=${Math.round(point.y * 1000) / 10}` : url;
  };
  if (localUsable.length) {
    const names = [...new Set(localUsable.map((node) => node.name))];
    return {
      claim: `${faction}: use ${names.join(" or ")} in ${destination.name} if you've unlocked the flight point.`,
      url: names.length === 1 ? mapLink(localUsable[0]!) : `${SITE}/map?zone=${destination.mapId}`,
    };
  }

  // A node from an older map with no faction flag cannot establish that a side lacks a flight point.
  if (local.some((node) => !node.faction)) return;
  const center = zoneToWorld(zones, destination.mapId, 0.5, 0.5)!;
  const distance = (node: typeof flights[number]) => Math.hypot(node.worldX - center.worldX, node.worldY - center.worldY);
  const nearest = usable.sort((a, b) => distance(a) - distance(b) || a.id - b.id)[0];
  const otherSide = faction === "Horde" ? "Alliance" : "Horde";
  const other = [...new Set(local.map((node) => `${node.name} (${otherSide} only)`))];
  const restriction = `There is no ${faction} flight path in ${destination.name}.${other.length ? ` The map lists ${other.join(", ")}.` : ""}`;
  return {
    claim: nearest
      ? `${restriction} ${nearest.name} in ${nearest.zone.name} is the closest ${faction} flight point to the zone center by straight-line distance. Fly there if you've unlocked it.`
      : restriction,
    url: nearest ? mapLink(nearest) : `${SITE}/map?zone=${destination.mapId}`,
  };
}
