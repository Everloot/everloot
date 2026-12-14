import { CLIENT_TAXONOMY } from "./items";
import { agreedGatherKinds, objectSpawns, skillRange, type ObjectSpawnPin, type ObjectSpawnRow, type SkillRange } from "@kb/object-spawns";
import { INDEPENDENT_INSTALLS, type DropRate, type DropSource } from "@kb/drop-rollup";
import type { KillPlace } from "@kb/world-pages";
import { farmLootByNpc } from "./farm-loot";
import type { FarmLoot } from "./farm-value";
import type { NpcRow } from "./world-lists";
import { publicZones, type ZoneSummary } from "./zones";

/**
 * What players farm, in the order the farming page shows it: gold (mobs with public loot in a placed zone) and
 * reputation, which comes from kills and quests; the reputation a kill gives is not recorded, so it stays empty.
 */
export const FARM_CATEGORIES = [
  { slug: "gold", label: "Gold", noun: "gold" },
  { slug: "reputation", label: "Reputation", noun: "reputation" },
] as const;

export type FarmCategory = (typeof FARM_CATEGORIES)[number]["slug"];

/**
 * The farming page's old tabs and where each lives now: gathering on its profession's page, the dungeons in the
 * dungeon and raid index. The page sends an old `?category=` link there. `levels` names the parameter a page
 * filters mob levels by (leather and cloth come from mob areas, which have levels), so the link's `level` goes along.
 */
export const MOVED_CATEGORIES: Record<string, { label: string; path: string; hash?: string; levels?: string }> = {
  herbs: { label: "Herbs", path: "/tools/professions/herbalism", hash: "gather" },
  ore: { label: "Ore", path: "/tools/professions/mining", hash: "gather" },
  leather: { label: "Skins and leather", path: "/tools/professions/skinning", hash: "gather", levels: "mobs" },
  cloth: { label: "Cloth", path: "/tools/professions/tailoring", hash: "gather", levels: "mobs" },
  dungeons: { label: "Dungeons", path: "/database/instances" },
};

/** Trade Goods (item class 7) subclasses that make a mob a cloth or leather farm. */
const TRADE_GOODS = 7;
const SUBCLASS = { cloth: 5, leather: 6 } as const;

export interface Levels { min: number; max: number }

/** One area: a zone with the mobs or the gathering spots that back it. */
export interface FarmArea {
  key: string;
  zone: ZoneSummary;
  /** The lowest and highest level players agree on for the mobs here; null when none is agreed, and for nodes. */
  levels: Levels | null;
  /** Mobs placed here with public loot of the area's kind; 0 for a gathering area. */
  mobs: number;
  /** Gathering spots 3 installs placed here; 0 for a mob area. */
  nodes: number;
  /**
   * A gathering area only, once 3 installs reported it: the Herbalism or Mining rank players had when they gathered
   * the area's spots (`skillRange`). Absent otherwise.
   */
  skill?: SkillRange;
}

const itemSubclass = new Map(CLIENT_TAXONOMY.items.filter((r) => r[1] === TRADE_GOODS).map((r) => [r[0], r[2]]));

/**
 * The released zones each NPC was killed in, by NPC id: a zone counts once 3 installs looted the NPC's kills on its
 * map (`WorldFacts.kills`), the way a gathering spot counts. An NPC killed in two zones is in both.
 */
export function killZones(kills: readonly KillPlace[], zones: readonly ZoneSummary[]): Map<number, ZoneSummary[]> {
  const byMap = new Map(zones.map((z) => [z.mapId, z]));
  const installs = new Map<string, Set<string>>();
  for (const k of kills) {
    if (!byMap.has(k.mapId) || !k.installId.trim()) continue;
    const key = `${k.npcId}|${k.mapId}`;
    installs.set(key, (installs.get(key) ?? new Set()).add(k.installId.trim()));
  }
  const out = new Map<number, ZoneSummary[]>();
  for (const [key, seen] of installs) {
    if (seen.size < INDEPENDENT_INSTALLS) continue;
    const [npcId, mapId] = key.split("|").map(Number) as [number, number];
    out.set(npcId, [...(out.get(npcId) ?? []), byMap.get(mapId)!]);
  }
  return out;
}

export interface FarmMob {
  npcId: number;
  name: string | null;
  levels: Levels | null;
  zones: ZoneSummary[];
  loot: FarmLoot;
}

export function farmMobs(npcs: readonly NpcRow[], rates: readonly DropRate[], sources: readonly DropSource[], kills: readonly KillPlace[] = []): FarmMob[] {
  const lootByNpc = farmLootByNpc(rates, sources);
  const zonesByNpc = killZones(kills, publicZones());
  return npcs.flatMap((npc) => {
    const loot = lootByNpc.get(npc.npcId);
    const zones = zonesByNpc.get(npc.npcId);
    if (!loot || !zones?.length || (npc.rank !== null && npc.rank !== "normal")) return [];
    const levels = npc.level === null ? npc.levelRange : { min: npc.level, max: npc.level };
    return [{ npcId: npc.npcId, name: npc.name, levels, zones, loot }];
  });
}

function byZone(npcs: readonly NpcRow[], items: Map<number, Set<number>>, killed: Map<number, ZoneSummary[]>, keep: (items: Set<number>) => boolean): FarmArea[] {
  const zones = new Map<number, { zone: ZoneSummary; levels: number[]; mobs: number }>();
  for (const n of npcs) {
    const dropped = items.get(n.npcId);
    if (!dropped || !keep(dropped)) continue;
    // Where 3 installs looted its kills; without that, the zone of its agreed pin.
    for (const zone of killed.get(n.npcId) ?? (n.zone ? [n.zone] : [])) {
      const here = zones.get(zone.mapId) ?? { zone, levels: [], mobs: 0 };
      here.mobs++;
      if (n.level !== null) here.levels.push(n.level);
      zones.set(zone.mapId, here);
    }
  }
  return [...zones.values()].map((z) => ({
    key: String(z.zone.mapId), zone: z.zone, mobs: z.mobs, nodes: 0,
    levels: z.levels.length ? { min: Math.min(...z.levels), max: Math.max(...z.levels) } : null,
  }));
}

/** By lowest level, unknown levels last, then by zone name. */
const order = (rows: FarmArea[]) => rows.sort((a, b) => (a.levels?.min ?? 999) - (b.levels?.min ?? 999) || a.zone.name.localeCompare(b.zone.name));

export type MobFarm = "gold" | "leather" | "cloth";

/**
 * The zones whose mobs back each mob farm, from the NPC list rows and the public loot rates: any public loot for
 * gold, and Trade Goods of the kind for cloth or leather. A mob is in each zone where 3 installs looted its kills
 * (`killZones`), else in its agreed pin's zone. Both are empty when storage is down.
 */
export function farmingAreas(
  npcs: readonly NpcRow[],
  rates: readonly { sourceNpcId?: number; itemId: number; drops: number; public: boolean }[],
  kills: readonly KillPlace[] = [],
  zones: readonly ZoneSummary[] = publicZones(),
): Record<MobFarm, FarmArea[]> {
  const items = new Map<number, Set<number>>();
  for (const r of rates) if (r.public && r.drops > 0 && r.sourceNpcId !== undefined) items.set(r.sourceNpcId, (items.get(r.sourceNpcId) ?? new Set()).add(r.itemId));
  const holds = (subclass: number) => (dropped: Set<number>) => [...dropped].some((id) => itemSubclass.get(id) === subclass);
  const killed = killZones(kills, zones);
  return {
    gold: order(byZone(npcs, items, killed, () => true)),
    leather: order(byZone(npcs, items, killed, holds(SUBCLASS.leather))),
    cloth: order(byZone(npcs, items, killed, holds(SUBCLASS.cloth))),
  };
}

/**
 * The zones where players gathered herbs or ore: the loot windows they opened on game objects (`loot` rows with an
 * object source, `objectSpawnRowsFromRecords`), grouped into spots the way the object pins are, a spot counting once
 * 3 installs placed it. An object counts as an herb or ore node when 3 installs agree it was opened that way. The
 * place is where the player stood, a few yards from the node, so an area is a zone and a count, never a pin here.
 * An area also says what skill players had there (`skill`), from the rows on that map of the objects it counts, opened
 * as that kind, once 3 installs reported a rank.
 */
export function gatherAreas(rows: readonly ObjectSpawnRow[], kind: "herb" | "ore", zones: readonly ZoneSummary[]): FarmArea[] {
  const kinds = agreedGatherKinds([...rows]);
  const pins = objectSpawns([...rows]).pins.filter((pin) => kinds.get(pin.objectId) === kind);
  return areasFromGatherPins(rows, kind, zones, pins);
}

function areasFromGatherPins(rows: readonly ObjectSpawnRow[], kind: "herb" | "ore", zones: readonly ZoneSummary[], pins: ObjectSpawnPin[]): FarmArea[] {
  const byMap = new Map(zones.map((z) => [z.mapId, z]));
  const count = new Map<number, number>();
  const counted = new Set<string>();
  for (const pin of pins) {
    if (!byMap.has(pin.mapId)) continue;
    count.set(pin.mapId, (count.get(pin.mapId) ?? 0) + 1);
    counted.add(`${pin.objectId}|${pin.mapId}`);
  }
  const skillRows = new Map<number, ObjectSpawnRow[]>();
  for (const r of rows) {
    if (r.gatherSkill === undefined || r.gatherKind !== kind || r.mapId === undefined || !counted.has(`${r.objectId}|${r.mapId}`)) continue;
    const list = skillRows.get(r.mapId) ?? [];
    list.push(r);
    skillRows.set(r.mapId, list);
  }
  return order([...count].map(([mapId, nodes]) => {
    const skill = skillRange(skillRows.get(mapId) ?? []);
    return { key: String(mapId), zone: byMap.get(mapId)!, levels: null, mobs: 0, nodes, ...(skill ? { skill } : {}) };
  }))
    .sort((a, b) => b.nodes - a.nodes || a.zone.name.localeCompare(b.zone.name));
}

/** The objects players opened in a zone, from the loot-derived rows: only those with a spot 3 installs placed there. Fishing is never a spot. */
export function gatheredObjects(mapId: number, sightings: readonly ObjectSpawnRow[]): number[] {
  const opened = new Set(sightings.filter((r) => r.mapId === mapId).map((r) => r.objectId));
  const mine = sightings.filter((r) => opened.has(r.objectId));
  return [...new Set(objectSpawns(mine).pins.filter((p) => p.mapId === mapId).map((p) => p.objectId))].sort((a, b) => a - b);
}

/** A link from a zone page to where that zone is farmed or gathered. */
export interface FarmLink { label: string; href: string }

/**
 * Where a zone is farmed or gathered, as links: the farming page when public loot comes from NPCs placed in the zone, and
 * each profession's "where to gather" section that lists the zone, by the same rules as `farmingAreas` and
 * `gatherAreas`. A zone with nothing agreed has none, so no link points at a list the zone is not on. `npcIds` are the
 * NPCs pinned in the zone; a mob `killZones` places counts where it was killed instead. `sightings` are the
 * loot-derived object rows the professions pages read; only the objects opened in this zone are worked out.
 */
export function zoneFarmLinks(
  zone: ZoneSummary,
  npcIds: readonly number[],
  rates: readonly { sourceNpcId?: number; itemId: number; drops: number; public: boolean }[],
  sightings: readonly ObjectSpawnRow[],
  kills: readonly KillPlace[] = [],
  zones: readonly ZoneSummary[] = publicZones(),
): FarmLink[] {
  const killed = killZones(kills, zones);
  const here = new Set(npcIds.filter((id) => !killed.has(id)));
  for (const [npcId, placed] of killed) if (placed.some((z) => z.mapId === zone.mapId)) here.add(npcId);
  const dropped = new Set(rates.filter((r) => r.public && r.drops > 0 && r.sourceNpcId !== undefined && here.has(r.sourceNpcId)).map((r) => r.itemId));
  const holds = (subclass: number) => [...dropped].some((id) => itemSubclass.get(id) === subclass);
  const opened = new Set(sightings.filter((r) => r.mapId === zone.mapId).map((r) => r.objectId));
  const mine = sightings.filter((r) => opened.has(r.objectId));
  const gathers = (kind: "herb" | "ore") => gatherAreas(mine, kind, [zone]).length > 0;
  const out: FarmLink[] = [];
  if (dropped.size) out.push({ label: "Farming routes", href: "/tools/farming-routes" });
  if (gathers("herb")) out.push({ label: "Herbalism", href: "/tools/professions/herbalism#gather" });
  if (gathers("ore")) out.push({ label: "Mining", href: "/tools/professions/mining#gather" });
  if (holds(SUBCLASS.leather)) out.push({ label: "Skinning", href: "/tools/professions/skinning#gather" });
  if (holds(SUBCLASS.cloth)) out.push({ label: "Tailoring", href: "/tools/professions/tailoring#gather" }, { label: "First Aid", href: "/tools/professions/first-aid#gather" });
  return out;
}

/** An area is in a level range when its levels overlap it; an area with no agreed level never is. */
export const inLevels = (area: Pick<FarmArea, "levels">, range: Levels) => area.levels !== null && area.levels.min <= range.max && area.levels.max >= range.min;

/**
 * The professions whose page has a "where to gather" section, and what backs it: herb or ore spots from gather loot
 * windows, or the zones whose mobs dropped leather or cloth.
 */
export const GATHERING: Record<string, { source: "herb" | "ore" | "leather" | "cloth"; noun: string; how: string }> = {
  herbalism: { source: "herb", noun: "herb", how: "Zones where 3 installs placed the same herb spot, from the loot windows they opened on it. The spot is where the player stood, a few yards from the herb." },
  mining: { source: "ore", noun: "ore", how: "Zones where 3 installs placed the same ore spot, from the loot windows they opened on it. The spot is where the player stood, a few yards from the vein." },
  skinning: { source: "leather", noun: "leather", how: "Zones whose mobs dropped leather or hides in players' loot, once 3 installs agree on the drop." },
  tailoring: { source: "cloth", noun: "cloth", how: "Zones whose mobs dropped cloth in players' loot, once 3 installs agree on the drop." },
  "first-aid": { source: "cloth", noun: "cloth", how: "Zones whose mobs dropped cloth in players' loot, once 3 installs agree on the drop." },
};

/** Herbs: Trade Goods (class 7), subclass 9, as the committed taxonomy lists them. Ids only; names come at runtime. */
export const HERB_IDS: readonly number[] = CLIENT_TAXONOMY.items.filter((r) => r[1] === TRADE_GOODS && r[2] === 9).map((r) => r[0]).sort((a, b) => a - b);

/** The Herbalism skill line, as the addon's `trainer_seen` rows send it. */
export const HERBALISM_SKILL_LINE = 182;

/** One herb zone of the gathering guide: the `gatherAreas` row, the installs behind its spots, and the herbs looted from them. */
export interface HerbZone extends FarmArea {
  /** Distinct installs that opened an agreed herb object at one of this zone's spots. */
  installs: number;
  /** Herb item ids with a public loot frequency from the herb objects placed here, ascending. */
  herbs: number[];
}

export interface NodeGatheringZone extends FarmArea {
  installs: number;
  itemIds: number[];
  objectIds: number[];
}

/**
 * The herb zones of `gatherAreas`, each with the herbs players looted there: the items with a public loot frequency
 * (3 installs, the drop rollup's rule) from the herb objects that have a spot in the zone, kept to `HERB_IDS`. A
 * node's loot is the object's, not the zone's, so an object gathered in two zones gives both its herbs.
 */
export function herbZones(
  rows: readonly ObjectSpawnRow[],
  rates: readonly { sourceObjectId?: number; itemId: number; drops: number; public: boolean }[],
  zones: readonly ZoneSummary[],
): HerbZone[] {
  const herbSet = new Set(HERB_IDS);
  return nodeGatheringZones(rows, rates, zones, "herb", herbSet).map(({ itemIds, objectIds: _objectIds, ...area }) => ({ ...area, herbs: itemIds }));
}

/** Items are agreed at the source, then joined to each released zone that has a confirmed spot of that source. */
export function nodeGatheringZones(
  rows: readonly ObjectSpawnRow[],
  rates: readonly { sourceObjectId?: number; itemId: number; drops: number; public: boolean }[],
  zones: readonly ZoneSummary[],
  kind: "herb" | "ore",
  allowedItems?: ReadonlySet<number>,
): NodeGatheringZone[] {
  const kinds = agreedGatherKinds([...rows]);
  const pins = objectSpawns([...rows]).pins.filter((pin) => kinds.get(pin.objectId) === kind);
  const loot = new Map<number, Set<number>>();
  for (const r of rates) {
    if (!r.public || r.drops <= 0 || r.sourceObjectId === undefined || (allowedItems && !allowedItems.has(r.itemId))) continue;
    loot.set(r.sourceObjectId, (loot.get(r.sourceObjectId) ?? new Set()).add(r.itemId));
  }
  const objects = new Map<number, Set<number>>();
  for (const pin of pins) objects.set(pin.mapId, (objects.get(pin.mapId) ?? new Set()).add(pin.objectId));
  const installs = new Map<number, Set<string>>();
  for (const row of rows) {
    if (row.mapId === undefined || !row.installId.trim() || !objects.get(row.mapId)?.has(row.objectId)) continue;
    installs.set(row.mapId, (installs.get(row.mapId) ?? new Set()).add(row.installId.trim()));
  }
  return areasFromGatherPins(rows, kind, zones, pins).map((area) => {
    const here = objects.get(area.zone.mapId) ?? new Set<number>();
    const itemIds = [...new Set([...here].flatMap((id) => [...(loot.get(id) ?? [])]))].sort((a, b) => a - b);
    return { ...area, installs: installs.get(area.zone.mapId)?.size ?? 0, itemIds, objectIds: [...here].sort((a, b) => a - b) };
  });
}

/** Each herb of `HERB_IDS` with the herb zones it was looted in, zones in the order `herbZones` gives them. */
export function herbIndex(zones: readonly HerbZone[]): { itemId: number; zones: ZoneSummary[] }[] {
  return HERB_IDS.map((itemId) => ({ itemId, zones: zones.filter((z) => z.herbs.includes(itemId)).map((z) => z.zone) }));
}

/**
 * The trainers players saw teach a profession: `trainer_seen` rows that name their trainer (`trainerNpcId`, newer
 * addons) on the skill line, or under the profession's English name when a row has no skill line. A trainer counts
 * at 3 installs. Most installs first, then by id.
 */
export function professionTrainers(
  rows: readonly { installId: string; profession: string; trainerNpcId?: number; skillLineId?: number }[],
  skillLineId: number,
  profession: string,
): { npcId: number; installs: number }[] {
  const byNpc = new Map<number, Set<string>>();
  for (const r of rows) {
    if (r.trainerNpcId === undefined || !r.installId.trim()) continue;
    const onLine = r.skillLineId !== undefined ? r.skillLineId === skillLineId : r.profession.trim().toLowerCase() === profession.toLowerCase();
    if (onLine) byNpc.set(r.trainerNpcId, (byNpc.get(r.trainerNpcId) ?? new Set()).add(r.installId.trim()));
  }
  return [...byNpc].filter(([, s]) => s.size >= INDEPENDENT_INSTALLS).map(([npcId, s]) => ({ npcId, installs: s.size }))
    .sort((a, b) => b.installs - a.installs || a.npcId - b.npcId);
}
