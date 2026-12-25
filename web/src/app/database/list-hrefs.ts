/**
 * The /database list pages' own URL builders, in one place so the edge-cache key test can round-trip every
 * parameter they emit, and the pages cannot drift from a second copy.
 */
import { listHref, pageParams, rangeParam, sortParam } from "./list-parts";
import { withClassContext, type ClassContext } from "@/lib/class-context";
import { publicZones, zoneSlug } from "@/lib/zones";
import { ITEM_SETS_PATH } from "@/lib/item-sets";
import { BOSSES_PATH } from "@/lib/bosses";

type Sort = { key: string; desc: boolean };
type Range = { min: number; max: number };
type ListBits = { q?: string; sort?: Sort; page?: number; per?: number };

const zoneParam = (id?: number) => {
  const z = id === undefined ? undefined : publicZones().find((x) => x.mapId === id);
  return z ? zoneSlug(z.mapId, z.name) : undefined;
};

export const npcListHref = (q: ListBits & { zone?: number; level?: Range; react?: string; type?: string; rank?: string; drops?: boolean; named?: boolean }) =>
  listHref("/database/npcs", [
    ["q", q.q], ["zone", zoneParam(q.zone)], ["level", rangeParam(q.level)], ["react", q.react], ["type", q.type], ["rank", q.rank],
    ["drops", q.drops ? "1" : undefined], ["named", q.named ? "1" : undefined], ...pageParams(q),
  ]);

export const questListHref = (q: ListBits & { level?: Range; rewards?: boolean; category?: string; side?: string }) =>
  listHref("/database/quests", [
    ["q", q.q], ["level", rangeParam(q.level)], ["rewards", q.rewards ? "1" : undefined], ["category", q.category], ["side", q.side], ...pageParams(q),
  ]);

export const spellListHref = (q: ListBits & { dev?: boolean }, context: ClassContext | null = null) =>
  withClassContext(listHref("/database/spells", [["q", q.q], ["dev", q.dev ? "1" : undefined], ...pageParams(q)]), context);

export const objectListHref = (q: ListBits) => listHref("/database/objects", [["q", q.q], ...pageParams(q)]);
export const zoneListHref = (q: ListBits) => listHref("/database/zones", [["q", q.q], ...pageParams(q)]);

export const instanceListHref = (q: ListBits & { level?: Range; zone?: string; type?: "dungeon" | "raid"; newOnly?: boolean }) =>
  listHref("/database/instances", [
    ["q", q.q], ["level", rangeParam(q.level)], ["zone", q.zone], ["type", q.type], ["new", q.newOnly ? "1" : undefined], ...pageParams(q),
  ]);

export const achievementListHref = (q: ListBits & { category?: string }) =>
  listHref("/database/achievements", [["q", q.q], ["category", q.category], ...pageParams(q)]);

export const factionListHref = (q: ListBits & { header?: string }) =>
  listHref("/database/factions", [["q", q.q], ["header", q.header], ...pageParams(q)]);

export const titleListHref = (q: ListBits) => listHref("/database/titles", [["q", q.q], ...pageParams(q)]);

export const bossListHref = (q: ListBits) =>
  listHref(BOSSES_PATH, [["q", q.q], ["sort", sortParam(q.sort)], ["page", q.page && q.page > 1 ? String(q.page) : undefined]]);

export const dropListHref = (q: ListBits) =>
  listHref("/database/drops", [["q", q.q], ["sort", sortParam(q.sort)], ["page", q.page && q.page > 1 ? String(q.page) : undefined]]);

export const vendorListHref = (q: ListBits) => listHref("/database/vendors", [["q", q.q], ...pageParams(q)]);
export const itemSetListHref = (q: ListBits) => listHref(ITEM_SETS_PATH, [["q", q.q], ...pageParams(q)]);
export const questChainListHref = (q: ListBits) => listHref("/database/quest-chains", [["q", q.q], ...pageParams(q)]);

export const coverageListHref = (q: { q?: string; sort?: Sort }) =>
  listHref("/database/coverage", [["q", q.q], ["sort", sortParam(q.sort)]]);

export { hrefOf as collectibleListHref } from "./collectible-list";
