import { SITE } from "@everloot/protocol";
import { readFrenchLookup } from "./french.js";
import { allTerms } from "./search.js";
import { worldToZone, zoneAt, zoneTable, zoneToWorld } from "./world-coords.js";
import { WorldMapData } from "./world-map-data.js";

export const FlightMap = WorldMapData.pick({ schema: true, zones: true, heldBackZones: true, flightNodes: true });
export type FlightMap = Pick<WorldMapData, "schema" | "zones" | "heldBackZones" | "flightNodes">;

const FLIGHT = /\bflight (?:paths?|masters?|points?)\b/;
const FACTION = /\b(?:alliance|horde)\b/g;
const LOOKUP_WORDS = new Set("a an any are can closest do does find for have i in is me nearest of on show the there to use what where which".split(" "));
const DESTINATION = /^(?:(how (?:do|can) i fly to)|c[oó]mo (?:vuelo|volar) a) (.+)$/;

const nodeName = (name: string) => name.split(",")[0]!.trim();

function flightMapLink(zones: ReturnType<typeof zoneTable>, mapId: number, node: FlightMap["flightNodes"][number]): string {
  const point = worldToZone(zones, mapId, node);
  const url = `${SITE}/map?zone=${mapId}`;
  return point ? `${url}&x=${Math.round(point.x * 1000) / 10}&y=${Math.round(point.y * 1000) / 10}` : url;
}

/** Look up a named flight master, or a faction's flight points for one released zone. */
export function flightPathClaim(question: string, map: FlightMap): { claim: string; url: string; language?: "es" | "fr" } | undefined {
  const french = readFrenchLookup(question);
  const query = allTerms(french?.intent === "flight" ? french.query : question).replace(/\b(?:world of warcraft|wow) forever$/, "").trim();
  const hidden = map.heldBackZones.map((zone) => zone.name.toLowerCase());
  const hiddenNode = (node: FlightMap["flightNodes"][number]) => hidden.some((name) => node.name.toLowerCase().includes(name));
  const named = DESTINATION.exec(query);
  if (named) {
    const [, english, destinationName] = named;
    const nodes = map.flightNodes.filter((node) => !hiddenNode(node) && allTerms(nodeName(node.name)) === destinationName);
    const [node] = nodes;
    if (!node || nodes.some((n) => n.uiMapId !== node.uiMapId)) return;
    const zones = zoneTable(map);
    const zone = zones.find((z) => z.mapId === node.uiMapId);
    if (!zone) return;
    const sides = ["alliance", "horde"].filter((side) => nodes.some((n) => n.faction === side || n.faction === "both"));
    const url = nodes.length === 1 ? flightMapLink(zones, zone.mapId, node) : `${SITE}/map?zone=${zone.mapId}`;
    if (french?.intent === "flight") {
      const faction = sides.map((side) => side === "horde" ? "la Horde" : "l\u2019Alliance").join(" et ");
      return {
        claim: `${nodeName(node.name)} : point de vol à ${zone.name}${faction ? ` pour ${faction}` : ""}. Tu peux l\u2019utiliser si tu l\u2019as débloqué et s\u2019il figure sur ta carte des vols.`,
        url, language: "fr",
      };
    }
    if (!english) {
      const faction = sides.map((side) => side === "horde" ? "la Horda" : "la Alianza").join(" y ");
      return {
        claim: `${nodeName(node.name)}: punto de vuelo en ${zone.name}${faction ? ` para ${faction}` : ""}. Puedes volar allí si ya desbloqueaste el punto de vuelo y aparece en tu mapa de vuelos.`,
        url, language: "es",
      };
    }
    const faction = sides.map((side) => side === "horde" ? "Horde" : "Alliance").join(" and ");
    return {
      claim: `${nodeName(node.name)}: destination flight master in ${zone.name}${faction ? `, listed for ${faction}` : ""}. Use this flight point if you've unlocked it and your flight map offers it.`,
      url,
    };
  }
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
  const flights = map.flightNodes.flatMap((node) => {
    if (node.continentId !== destination.continentId || hiddenNode(node)) return [];
    const zone = zoneAt(zones, node, node.uiMapId);
    if (!zone || !visible.has(zone.mapId)) return [];
    return [{ ...node, zone, name: nodeName(node.name) }];
  });
  const local = flights.filter((node) => node.zone.mapId === destination.mapId);
  const usable = flights.filter((node) => node.faction === side || node.faction === "both");
  const localUsable = usable.filter((node) => node.zone.mapId === destination.mapId);
  const mapLink = (node: typeof flights[number]) => flightMapLink(zones, node.zone.mapId, node);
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
