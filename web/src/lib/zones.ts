import { placeEntrances, placeFlights, worldToZone, zoneAt, zoneTable, zoneToWorld, type FlightSide, type WorldPoint } from "@kb/world-coords";
import type { WorldMapData } from "@kb/world-map-data";
import { flightSeconds } from "./flight-routes";
import { observedPins } from "@kb/world-map-near";
import { agreedNpcsOf, npcTraits, questPage, questTraits, type NpcRank, type NpcReaction, type NpcSightingRow, type QuestSide, type WorldFacts } from "@kb/world-pages";
import { confirmedEntrances, instanceBosses, type InstanceBoss, type InstanceFacts } from "@kb/instances";
import { objectSpawns, type ObjectSpawnPin, type ObjectSpawnRow } from "@kb/object-spawns";
import { slugify } from "@kb/lore-slug";
import { RECHECK_SCOPES } from "./recheck-scopes";
import { CLIENT_PLACES } from "@/data/game-data/client-places";
import { WORLD_MAP } from "./world-map";
import { unnamed } from "./unnamed";

/** The zone's own address segment: `1411-durotar`. A name with no letters or digits leaves the bare id. */
export function zoneSlug(id: number, name: string): string {
  const words = slugify(name);
  return words ? `${id}-${words}` : String(id);
}

/** Where a zone's page is. The one place a zone link is built, so the address can change in one line. */
export function zoneHref(id: number, name: string): string {
  return `/database/zones/${zoneSlug(id, name)}`;
}

/** The map for a zone. The map keeps its own links; this one is for the "Open on the map" button. */
export const zoneMapHref = (id: number): string => `/map?zone=${id}`;

/** The UiMap id in a `<id>-<slug>` segment, or null when the segment does not start with one. */
export function parseZoneSegment(segment: string): number | null {
  const m = /^([1-9]\d*)(?:-[a-z0-9-]*)?$/.exec(segment);
  return m ? Number(m[1]) : null;
}

/** `faction`: whose territory the game files say the zone is (AreaTable); absent when they give none. */
export interface ZoneSummary { mapId: number; name: string; continentId: number; continentName: string; faction?: ZoneFaction }
export type ZoneFaction = NonNullable<WorldMapData["zones"][number]["faction"]>;

/**
 * The zones the site shows: the released ones only. A zone found only in the game files (UiMap id above
 * 1458, kept in `heldBackZones`) never gets a page or a line in the index, as on the map without spoilers.
 */
export function publicZones(data: Pick<WorldMapData, "zones" | "continents"> = WORLD_MAP): ZoneSummary[] {
  return zoneTable(data).map((z) => {
    const faction = data.zones.find((row) => row.uiMapId === z.mapId)?.faction;
    return {
      mapId: z.mapId, name: z.name, continentId: z.continentId,
      continentName: data.continents.find((c) => c.id === z.continentId)?.name ?? `Continent ${z.continentId}`,
      ...(faction ? { faction } : {}),
    };
  });
}

/** The flight masters the game files put in a zone (TaxiNodes, placed by the ground under them), by name. */
export function zoneFlightMasters(mapId: number, data: Pick<WorldMapData, "flightNodes"> = WORLD_MAP): WorldMapData["flightNodes"] {
  return data.flightNodes.filter((n) => n.uiMapId === mapId).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

/** The zone's flight masters with their spot on the zone map (0 to 100, as the pin tables print it); null where the files' point falls outside it. */
export function zoneFlightPins(mapId: number, data: Pick<WorldMapData, "flightNodes" | "zones"> = WORLD_MAP) {
  const zones = zoneTable(data);
  return zoneFlightMasters(mapId, data).map((n) => {
    const at = worldToZone(zones, mapId, { continentId: n.continentId, worldX: n.worldX, worldY: n.worldY });
    return { ...n, at: at ? { x: Math.round(at.x * 1000) / 10, y: Math.round(at.y * 1000) / 10 } : null };
  });
}

/** A flight the game sells from one of a zone's flight masters: where it goes, how long it takes and what it costs (copper). */
export interface ZoneFlight {
  from: { id: number; name: string; faction?: FlightSide };
  to: { id: number; name: string; continentId: number; faction?: FlightSide };
  seconds: number;
  cost: number;
}

/**
 * Flights from here: every direct flight the game files sell from the zone's flight masters, with the time at the addon's
 * speed (lib/flight-routes.ts) and the cost. A flight from or to a held-back flight master stays out, as it does on the
 * map. By master, then the shortest first. Empty for a file made before the flights carried a cost and a length.
 */
export function zoneFlightsFrom(mapId: number, data: Pick<WorldMapData, "flightNodes" | "flightPaths" | "zones" | "heldBackZones"> = WORLD_MAP): ZoneFlight[] {
  const masters = new Map(placeFlights(data).masters.map((m) => [m.id, m]));
  const here = new Set(zoneFlightMasters(mapId, data).map((n) => n.id));
  const out: ZoneFlight[] = [];
  for (const p of data.flightPaths) {
    if (p.cost === undefined || p.yards === undefined) continue;
    const legs: [number, number, number, number][] = [[p.from, p.to, p.cost, p.yards], ...(p.back ? [[p.to, p.from, p.back.cost, p.back.yards] as [number, number, number, number]] : [])];
    for (const [fromId, toId, cost, yards] of legs) {
      const from = masters.get(fromId), to = masters.get(toId);
      if (!here.has(fromId) || !from || from.heldBack || !to || to.heldBack) continue;
      out.push({
        from: { id: from.id, name: from.name, ...(from.faction ? { faction: from.faction } : {}) },
        to: { id: to.id, name: to.name, continentId: to.world.continentId, ...(to.faction ? { faction: to.faction } : {}) },
        seconds: flightSeconds(yards), cost,
      });
    }
  }
  return out.sort((a, b) => a.from.name.localeCompare(b.from.name) || a.from.id - b.from.id || a.seconds - b.seconds || a.to.name.localeCompare(b.to.name));
}

export function zoneByMapId(mapId: number, data: Pick<WorldMapData, "zones" | "continents"> = WORLD_MAP): ZoneSummary | undefined {
  return publicZones(data).find((z) => z.mapId === mapId);
}

/** `level`, `rank` and `reaction`: what 3 installs agree on for the NPC, else null. */
export interface ZoneNpc { npcId: number; name: string | null; x: number; y: number; reporters: number; vendor: boolean; level: number | null; rank: NpcRank | null; reaction: NpcReaction | null }
/** `side`: the side 3 installs agree the quest is offered to, else null. */
export interface ZoneQuest { questId: number; title: string | null; level: number | null; giverNpcId: number | null; turnInNpcId: number | null; side: QuestSide | null }
/**
 * A dungeon or raid entrance. `files` is true for one the game files place; `confirmed` is the installs that zoned
 * in there, once 3 agree, else null, and `lastSeen` the latest time one did; `bosses` are the encounters 3 installs
 * report inside. `instanceMapIds` are the instances entered here, each with its own page.
 */
export interface ZoneEntrance {
  names: string[]; instanceMapIds: number[]; raid: boolean; x: number; y: number;
  files: boolean; confirmed: number | null; lastSeen: string | null; bosses: InstanceBoss[];
}
/** An object players saw on the minimap here, at its own position, once 3 installs agree on the spot. */
export interface ZoneTreasure { objectId: number; name: string | null; x: number; y: number; reporters: number; lastSeen: string | null }
export interface ZoneContents { npcs: ZoneNpc[]; quests: ZoneQuest[]; entrances: ZoneEntrance[]; treasures: ZoneTreasure[] }

/**
 * What players' clients saw of dungeons and objects, for `zoneContents`. Names are the agreed object names. `asOf` is
 * when the corpus was current: a report dated after it does not set "last seen".
 */
export interface ZoneSightings { instances?: InstanceFacts; sightings?: ObjectSpawnRow[]; objectNames?: ReadonlyMap<number, string>; asOf?: Date }

/**
 * A dungeon or raid entrance in the world, with what players confirmed of it: the one list the zone pages, the
 * instance pages and the map read, so a marker and a row never disagree. `zone` is the released zone it lies in and
 * where, or null outside every released zone; `world` is null for a player entrance on a map we cannot place.
 */
export interface PlacedEntrance extends Omit<ZoneEntrance, "x" | "y"> {
  world: WorldPoint | null;
  zone: { mapId: number; x: number; y: number } | null;
}

/**
 * Every entrance the game files place, then one per place players confirmed for an instance the files place
 * nowhere, so no entrance has two pins. A files entrance is confirmed when 3 installs zoned into one of its
 * instances; it carries the most installs and the latest time among them.
 */
export function placedEntrances(data: Pick<WorldMapData, "zones" | "entrances">, seen: ZoneSightings = {}): PlacedEntrance[] {
  const zones = zoneTable(data);
  const asOf = seen.asOf ?? new Date();
  const confirmed = confirmedEntrances(seen.instances?.entrances ?? [], asOf, RECHECK_SCOPES);
  const bosses = instanceBosses(seen.instances?.encounters ?? [], asOf, RECHECK_SCOPES, seen.instances?.entrances ?? [], seen.instances?.timingTies);
  const out: PlacedEntrance[] = [];
  const placed = new Set<number>();
  for (const pin of placeEntrances(data)) {
    for (const id of pin.mapIds) placed.add(id);
    const zone = zoneAt(zones, pin.world, pin.uiMapId);
    const at = zone && worldToZone(zones, zone.mapId, pin.world);
    const mine = confirmed.filter((e) => pin.mapIds.includes(e.instanceMapId));
    const players = Math.max(0, ...mine.map((e) => e.reporters));
    const seenAt = mine.map((e) => e.lastSeen).filter((t): t is string => t !== null).sort().at(-1) ?? null;
    out.push({
      names: pin.names, instanceMapIds: pin.mapIds, raid: pin.raid, world: pin.world,
      zone: zone && at ? { mapId: zone.mapId, x: Math.round(at.x * 1000) / 10, y: Math.round(at.y * 1000) / 10 } : null,
      files: true, confirmed: players || null, lastSeen: players ? seenAt : null, bosses: pin.mapIds.flatMap((id) => bosses.get(id) ?? []),
    });
  }
  for (const e of confirmed) {
    if (placed.has(e.instanceMapId)) continue;
    const released = zones.some((z) => z.mapId === e.mapId);
    out.push({
      names: [e.name ?? unnamed("instance", e.instanceMapId)], instanceMapIds: [e.instanceMapId], raid: e.instanceType === "raid",
      world: released ? zoneToWorld(zones, e.mapId, e.x / 100, e.y / 100) : null,
      zone: released ? { mapId: e.mapId, x: e.x, y: e.y } : null,
      files: false, confirmed: e.reporters, lastSeen: e.lastSeen, bosses: bosses.get(e.instanceMapId) ?? [],
    });
  }
  return out;
}

/** Treasure pins: objects seen on the minimap where 3 installs agree on the spot, with their agreed names and last seen. */
export function treasurePins(seen: ZoneSightings): (ObjectSpawnPin & { name: string | null; lastSeen: string | null })[] {
  return objectSpawns(seen.sightings ?? [], [], seen.asOf ?? new Date(), RECHECK_SCOPES)
    .pins.map((pin) => ({ ...pin, name: seen.objectNames?.get(pin.objectId) ?? null, lastSeen: pin.lastSeen ?? null }));
}

/**
 * What is known to be in each released zone. NPC and vendor positions come through `observedPins`, so the
 * 3-install rule holds as everywhere else. A quest is in the zone where its agreed giver or turn-in NPC
 * stands. Dungeon and raid entrances are read from the game files and go to the zone the files put them in (world-map-data.ts); one is
 * confirmed when 3 installs zoned into its instance, and an instance the files place nowhere gets the players'
 * entrance instead, so no entrance has two pins. Treasures are objects seen on the minimap, pinned at 3 installs.
 */
export function zoneContents(
  facts: Pick<WorldFacts, "npcs" | "quests" | "vendors" | "recheck" | "agreedNpcs">, data: Pick<WorldMapData, "zones" | "heldBackZones" | "continents" | "entrances"> = WORLD_MAP,
  seen: ZoneSightings = {},
): Map<number, ZoneContents> {
  const zones = zoneTable(data);
  const out = new Map<number, ZoneContents>(zones.map((z) => [z.mapId, { npcs: [], quests: [], entrances: [], treasures: [] }]));

  const npcsHere = new Map<number, Set<number>>();
  // The site stores the agreed table (agreedNpcs); without it, the raw sightings give the same answer.
  const rowsOf = new Map<number, NpcSightingRow[]>();
  if (!facts.agreedNpcs) for (const r of facts.npcs) rowsOf.set(r.npcId, [...(rowsOf.get(r.npcId) ?? []), r]);
  const traitsOf = (npcId: number) => facts.agreedNpcs?.get(npcId) ?? npcTraits(rowsOf.get(npcId) ?? [], facts.recheck);
  for (const pin of observedPins(facts, data)) {
    const here = out.get(pin.mapId);
    if (!here) continue;
    const { level, rank, reaction } = traitsOf(pin.npcId);
    here.npcs.push({ npcId: pin.npcId, name: pin.name, x: pin.x, y: pin.y, reporters: pin.reporters, vendor: pin.kind === "vendor", level, rank, reaction });
    npcsHere.set(pin.mapId, (npcsHere.get(pin.mapId) ?? new Set()).add(pin.npcId));
  }

  // The quest log files a quest under a zone or one of its subzones (Valley of Trials is Durotar's): those names, to the zone.
  const zoneOfCategory = new Map<string, number>();
  for (const s of CLIENT_PLACES.subzones) if (zones.some((z) => z.mapId === s.uiMapId)) zoneOfCategory.set(s.name, s.uiMapId);
  for (const z of zones) zoneOfCategory.set(z.name, z.mapId);
  const byQuest = new Map<number, WorldFacts["quests"]>();
  for (const q of facts.quests) byQuest.set(q.questId, [...(byQuest.get(q.questId) ?? []), q]);
  for (const [questId, rows] of byQuest) {
    const q = questPage(questId, { npcs: facts.npcs, quests: rows, vendors: [], recheck: facts.recheck, ...(facts.agreedNpcs ? { agreedNpcs: facts.agreedNpcs } : {}) });
    const traits = rows.some((r) => r.category !== undefined) ? questTraits(rows, facts) : null;
    const filed = traits?.category ? zoneOfCategory.get(traits.category) : undefined;
    let side: QuestSide | null | undefined = traits?.side;
    const add = (mapId: number) => {
      side ??= questTraits(rows, facts).side;
      out.get(mapId)!.quests.push({ questId, title: q.title, level: q.level, giverNpcId: q.giverNpcId, turnInNpcId: q.turnInNpcId, side });
    };
    for (const [mapId, npcs] of npcsHere) {
      if ((q.giverNpcId !== null && npcs.has(q.giverNpcId)) || (q.turnInNpcId !== null && npcs.has(q.turnInNpcId))) add(mapId);
      else if (mapId === filed) add(mapId);
    }
    // A zone with no placed NPC still lists the quests filed under it.
    if (filed !== undefined && !npcsHere.has(filed)) add(filed);
  }

  for (const e of placedEntrances(data, seen)) {
    const here = e.zone && out.get(e.zone.mapId);
    if (!here || !e.zone) continue;
    here.entrances.push({
      names: e.names, instanceMapIds: e.instanceMapIds, raid: e.raid, x: e.zone.x, y: e.zone.y,
      files: e.files, confirmed: e.confirmed, lastSeen: e.lastSeen, bosses: e.bosses,
    });
  }

  for (const pin of treasurePins(seen)) {
    out.get(pin.mapId)?.treasures.push({ objectId: pin.objectId, name: pin.name, x: pin.x, y: pin.y, reporters: pin.reporters, lastSeen: pin.lastSeen });
  }

  for (const here of out.values()) {
    here.npcs.sort((a, b) => (a.name ?? "￿").localeCompare(b.name ?? "￿") || a.npcId - b.npcId);
    here.quests.sort((a, b) => (a.level ?? 999) - (b.level ?? 999) || a.questId - b.questId);
    here.treasures.sort((a, b) => a.objectId - b.objectId || a.x - b.x || a.y - b.y);
  }
  return out;
}

/**
 * The lowest and highest level 3 installs agree on among the zone's NPCs that are not friendly (the creatures players
 * fight there, not its guards and townsfolk), with how many it rests on, or null when none has one. Player data, not
 * the game files' range.
 */
export function creatureLevels(npcs: readonly Pick<ZoneNpc, "level" | "reaction">[]): ZoneLevels | null {
  const levels = npcs.filter((n) => n.level !== null && n.reaction !== null && n.reaction !== "friendly").map((n) => n.level!);
  return levels.length ? { min: Math.min(...levels), max: Math.max(...levels), count: levels.length } : null;
}

export interface ZoneLevels { min: number; max: number; count: number }

/**
 * Each zone's creature level range (`creatureLevels`) from every agreed NPC whose sightings place it in the zone,
 * pinned or not: a mob seen only while fighting still has an agreed level. The game files give Forever's zones no
 * level range (every UiMap has ContentTuningID 0), so this is the only range the site has.
 */
export function zoneLevelRanges(facts: Parameters<typeof agreedNpcsOf>[0]): Map<number, ZoneLevels> {
  const byZone = new Map<number, Pick<ZoneNpc, "level" | "reaction">[]>();
  for (const n of agreedNpcsOf(facts).values()) {
    if (n.zone === null) continue;
    byZone.set(n.zone, [...(byZone.get(n.zone) ?? []), n]);
  }
  const out = new Map<number, ZoneLevels>();
  for (const [mapId, npcs] of byZone) {
    const levels = creatureLevels(npcs);
    if (levels) out.set(mapId, levels);
  }
  return out;
}

// The words for the range live in zone-levels-text.ts, which a client component can import; the server pages keep
// reading them from here.
export { zoneLevelsText, ZONE_LEVELS_NOTE } from "./zone-levels-text";

/** Players' reports or the game files put something on the page beyond the zone's name. */
export const hasContent = (c: ZoneContents | undefined): boolean => Boolean(c && (c.npcs.length || c.quests.length || c.entrances.length || c.treasures.length));

/** Players put something on it: an entrance read only from the game files has no player behind it. */
export const hasConfirmed = (c: ZoneContents | undefined): boolean =>
  Boolean(c && (c.npcs.length || c.quests.length || c.treasures.length || c.entrances.some((e) => e.confirmed !== null)));
