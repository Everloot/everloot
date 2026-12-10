/**
 * The query parameters the /database pages actually read, and the values they read them as. The Worker's edge
 * cache (cf-edge-cache.ts) keys a database page on this list alone and rewrites the request to the canonical
 * query before the page renders, so a scraper's junk parameter, a tracking tag or an old filter value cannot
 * mint a new cache entry, and the cached HTML never carries a "No such quality" note or a link echoing one.
 *
 * The rules mirror the pages without importing them: src/lib/items.ts (categoryQuery) loads the item taxonomy
 * and `list-parts.tsx` is React, both too heavy for the Worker entry. The value sets below are held equal to
 * their sources by cf-edge-cache.test.ts.
 */
import { classContextParams, parseClassContext } from "./class-context";
import {
  ACHIEVEMENT_SORT_KEYS, BOSS_SORT_KEYS, COLLECTIBLE_BASE_SORT_KEYS, COVERAGE_SORT_KEYS, CURRENCY_SORT_KEYS,
  DROP_SORT_KEYS, FACTION_SORT_KEYS, INSTANCE_SORT_KEYS, ITEM_SET_SORT_KEYS, MOUNT_SORT_KEYS, NPC_LOOT_SORTS,
  NPC_REACTION_KEYS, NPC_SORT_KEYS, OBJECT_SORT_KEYS, QUEST_CHAIN_SORT_KEYS, QUEST_SIDE_KEYS, QUEST_SORT_KEYS,
  SPELL_SORT_KEYS, TITLE_SORT_KEYS, VENDOR_SORT_KEYS, ZONE_SORT_KEYS,
} from "./database-filters";
import { itemRangeFate } from "./item-level-brackets";

export {
  ACHIEVEMENT_SORT_KEYS, BOSS_SORT_KEYS, COLLECTIBLE_BASE_SORT_KEYS, COVERAGE_SORT_KEYS, CURRENCY_SORT_KEYS,
  DROP_SORT_KEYS, FACTION_SORT_KEYS, INSTANCE_SORT_KEYS, ITEM_SET_SORT_KEYS, MOUNT_SORT_KEYS, NPC_LOOT_SORTS,
  NPC_REACTION_KEYS, NPC_SORT_KEYS, OBJECT_SORT_KEYS, QUEST_CHAIN_SORT_KEYS, QUEST_SIDE_KEYS, QUEST_SORT_KEYS,
  SPELL_SORT_KEYS, TITLE_SORT_KEYS, VENDOR_SORT_KEYS, ZONE_SORT_KEYS,
};

type Pairs = [string, string][];

/** A class or subclass item list, the numeric item page excluded. Mirrors the path rule in cf-edge-cache.ts. */
export const ITEM_LIST_PATH = /^\/database\/items(?:\/[a-z][a-z0-9-]*(?:\/[^/]+)?)?\/?$/;
/** One item's own page. */
export const ITEM_DETAIL_PATH = /^\/database\/items\/[1-9]\d*\/?$/;

/** Every parameter an item list reads. `q` is listed for completeness; a non-empty q is never cached. */
export const ITEM_LIST_PARAMS: ReadonlySet<string> = new Set([
  "q", "slot", "quality", "src", "skill", "crafted", "reagent", "set", "seen", "ilvl", "req", "bind", "dev", "unnamed",
  "sort", "page", "per", "class", "level", "role",
]);
/** One item page reads only the loot table's pager. */
export const ITEM_DETAIL_PARAMS: ReadonlySet<string> = new Set(["drops"]);

/* ---------- Value sets, held equal to the pages' own ---------- */

/** SLOT_SLUGS in src/lib/items.ts: the slots any item in this build uses. */
export const ITEM_SLOT_SLUGS: readonly string[] = [
  "shirt", "main-hand", "two-hand", "legs", "feet", "waist", "chest", "shield", "bag", "hands", "wrist", "one-hand",
  "trinket", "tabard", "finger", "shoulder", "off-hand", "head", "ranged", "neck", "held-in-off-hand", "back", "ammo",
  "thrown", "relic",
];
/** QUALITY_SLUGS in src/lib/items.ts, plus UNRECORDED. */
export const ITEM_QUALITY_SLUGS: readonly string[] = ["poor", "common", "uncommon", "rare", "epic", "legendary", "artifact", "heirloom", "unrecorded"];
/** SOURCES in src/lib/items.ts. */
export const ITEM_SOURCE_SLUGS: readonly string[] = ["drop", "vendor", "crafted", "quest", "object"];
/** BINDINGS in src/lib/items.ts. */
export const ITEM_BINDING_SLUGS: readonly string[] = ["pickup", "equip", "use", "quest", "none"];
/** itemFacets().professions slugs: the professions the item filter accepts. */
export const ITEM_PROFESSION_SLUGS: readonly string[] = [
  "alchemy", "blacksmithing", "cooking", "enchanting", "engineering", "first-aid", "fishing", "herbalism", "leatherworking",
  "mining", "skinning", "tailoring", "test-profession-dnt",
];
/** ITEM_SORTS in src/lib/items.ts. */
export const ITEM_SORT_KEYS: readonly string[] = ["name", "ilvl", "req", "type", "slot", "seen", "id"];

/** NPC_CREATURE_TYPES through npcTypeParam (app/database/npcs/relations.ts). */
export const NPC_TYPE_SLUGS: readonly string[] = [
  "beast", "dragonkin", "demon", "elemental", "giant", "undead", "humanoid", "critter", "mechanical", "not-specified",
  "totem", "non-combat-pet", "gas-cloud",
];
/** NPC_RANKS through the list's underscores-to-hyphens rule. */
export const NPC_RANK_SLUGS: readonly string[] = ["normal", "elite", "rare", "rare-elite", "boss"];
/* ---------- Reading a URL the way the pages do ---------- */

/** A parameter's value when given once; an array (a repeated name) is read as none, as Next's searchParams is. */
const one = (params: URLSearchParams, key: string): string | undefined => {
  const all = params.getAll(key);
  return all.length === 1 ? all[0] : undefined;
};

/** The `q` box: trimmed and cut short, the way listQuery and categoryQuery read it. */
function qValue(params: URLSearchParams, max: number): string | undefined {
  const text = one(params, "q")?.trim().slice(0, max);
  return text ? text : undefined;
}

/** A comma list's known values in the known order; unknown values are left out (categoryQuery's `list`). */
function commaList(raw: string | undefined, known: readonly string[]): string | undefined {
  if (raw === undefined) return undefined;
  const values = raw.split(",").filter(Boolean);
  if (!values.length) return undefined;
  const kept = known.filter((v) => values.includes(v));
  return kept.length ? kept.join(",") : undefined;
}

/** A sort the page accepts; null means the page would answer 404. */
function sortValue(params: URLSearchParams, sorts: readonly string[]): { key: string; desc: boolean } | undefined | null {
  const raw = one(params, "sort");
  if (raw === undefined) return undefined;
  const m = /^(-?)([a-z]+)$/.exec(raw);
  return m && sorts.includes(m[2]) ? { key: m[2], desc: m[1] === "-" } : null;
}

function sortPair(sort: { key: string; desc: boolean }): [string, string] {
  return ["sort", `${sort.desc ? "-" : ""}${sort.key}`];
}

/** `?page=2`; page 1 is the clean URL, and a malformed page is a 404. */
function pageValue(params: URLSearchParams): number | null {
  const raw = one(params, "page");
  if (raw === undefined) return 1;
  return /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : null;
}

/** `?per=25`; the default 50 is the clean URL, and any other size is a 404. */
function perValue(params: URLSearchParams): number | undefined | null {
  const raw = one(params, "per");
  if (raw === undefined) return undefined;
  if (!/^\d{1,3}$/.test(raw)) return null;
  const n = Number(raw);
  return [25, 50, 100].includes(n) ? (n === 50 ? undefined : n) : null;
}

/** A level range the list reads; a malformed one is a 404 (list-parts `range`). */
function levelRange(raw: string | undefined): { min: number; max: number } | undefined | null {
  if (raw === undefined) return undefined;
  const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(raw);
  if (!m) return null;
  const min = Number(m[1]);
  const max = Number(m[2] ?? m[1]);
  return min >= 1 && min <= max ? { min, max } : null;
}

/** A level range the item lists read; a malformed one is an unknown filter value, not a 404. */
function optionalRange(raw: string | undefined): { min: number; max: number } | undefined {
  const range = levelRange(raw);
  return range === null ? undefined : range;
}

function rangePair(key: string, range: { min: number; max: number }): [string, string] {
  return [key, range.min === range.max ? String(range.min) : `${range.min}-${range.max}`];
}

/** `?drops=1` on the lists: true, absent: undefined, anything else: null (404). */
function strictFlag(params: URLSearchParams, key: string): true | undefined | null {
  const raw = one(params, key);
  return raw === undefined ? undefined : raw === "1" ? true : null;
}

/** The item list's flags: only "1" is on; any other spelling is an unknown value, left out rather than 404. */
const looseFlag = (params: URLSearchParams, key: string): boolean => one(params, key) === "1";

/** The zone segment's map id (`1429-elwynn-forest` → 1429), or null (src/lib/zones.ts). */
function zoneMapId(raw: string): number | null {
  const m = /^([1-9]\d*)(?:-[a-z0-9-]*)?$/.exec(raw);
  return m ? Number(m[1]) : null;
}

/** The pages share the sort, page size and page; appends them to `pairs`. */
function baseList(params: URLSearchParams, sorts: readonly string[], qMax = 60): Pairs | "invalid" {
  const pairs: Pairs = [];
  const q = qValue(params, qMax);
  if (q) pairs.push(["q", q]);
  const sort = sortValue(params, sorts);
  if (sort === null) return "invalid";
  if (sort) pairs.push(sortPair(sort));
  const page = pageValue(params);
  if (page === null) return "invalid";
  if (page !== 1) pairs.push(["page", String(page)]);
  const per = perValue(params);
  if (per === null) return "invalid";
  if (per !== undefined) pairs.push(["per", String(per)]);
  return pairs;
}

/** A single text filter a list reads (category, header): trimmed and cut short; a repeated name is none. */
function textPair(params: URLSearchParams, key: string): [string, string] | undefined {
  const text = one(params, key)?.trim().slice(0, 60);
  return text ? [key, text] : undefined;
}

/* ---------- The item lists ---------- */

function itemList(params: URLSearchParams): Pairs | "invalid" {
  const pairs: Pairs = [];
  const q = qValue(params, 60);
  if (q) pairs.push(["q", q]);

  const slot = commaList(one(params, "slot"), ITEM_SLOT_SLUGS);
  if (slot) pairs.push(["slot", slot]);
  const quality = commaList(one(params, "quality"), ITEM_QUALITY_SLUGS);
  if (quality) pairs.push(["quality", quality]);
  const src = commaList(one(params, "src"), ITEM_SOURCE_SLUGS);
  if (src) pairs.push(["src", src]);

  const skill = one(params, "skill");
  if (skill !== undefined && ITEM_PROFESSION_SLUGS.includes(skill)) pairs.push(["skill", skill]);
  for (const key of ["crafted", "reagent", "set", "seen"] as const) if (looseFlag(params, key)) pairs.push([key, "1"]);
  const bind = one(params, "bind");
  if (bind !== undefined && ITEM_BINDING_SLUGS.includes(bind)) pairs.push(["bind", bind]);

  // Only the brackets the menus link get a key (#1923); any other well-formed range is moved or refused by
  // itemListMove before a lookup, so it is never stored.
  const context = parseClassContext(params);
  const contextLevel = context.ok ? context.context?.level : undefined;
  for (const key of ["ilvl", "req"] as const) {
    const range = optionalRange(one(params, key));
    if (!range) continue;
    if (itemRangeFate(key, range, contextLevel) !== "keep") return "invalid";
    pairs.push(rangePair(key, range));
  }

  const dev = one(params, "dev");
  if (dev === "1") pairs.push(["dev", "1"]);
  else if (dev !== undefined) return "invalid";
  const unnamed = one(params, "unnamed");
  if (unnamed === "1") pairs.push(["unnamed", "1"]);
  else if (unnamed !== undefined) return "invalid";

  const sort = sortValue(params, ITEM_SORT_KEYS);
  if (sort === null) return "invalid";
  if (sort) pairs.push(sortPair(sort));
  const page = pageValue(params);
  if (page === null) return "invalid";
  if (page !== 1) pairs.push(["page", String(page)]);
  const per = perValue(params);
  if (per === null) return "invalid";
  if (per !== undefined) pairs.push(["per", String(per)]);

  // The class context is read whole or ignored whole (parseClassContext): an unreadable one narrows nothing.
  if (context.ok && context.context) for (const pair of classContextParams(context.context)) pairs.push(pair);
  return pairs;
}

/**
 * Where an item list URL with a level range no menu links goes (#1923): the same list with each such range replaced by
 * the bracket holding its lower end, as a path and canonical query; "none" when a range has no bracket (a 404); null
 * when there is nothing to move (not an item list, no off-bracket range, or a query the page itself answers 404).
 * Decided from the URL alone, so the Worker answers it before any lookup or game-data read.
 */
export function itemListMove(pathname: string, params: URLSearchParams): string | "none" | null {
  if (!ITEM_LIST_PATH.test(pathname)) return null;
  const context = parseClassContext(params);
  const contextLevel = context.ok ? context.context?.level : undefined;
  const snapped = new URLSearchParams(params);
  let moved = false;
  for (const key of ["ilvl", "req"] as const) {
    const range = optionalRange(one(params, key));
    if (!range) continue;
    const fate = itemRangeFate(key, range, contextLevel);
    if (fate === "keep") continue;
    if (fate === "none") return "none";
    snapped.set(key, rangePair(key, fate)[1]);
    moved = true;
  }
  if (!moved) return null;
  const pairs = itemList(snapped);
  if (pairs === "invalid") return null;
  const query = new URLSearchParams(pairs).toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** The loot table's `drops` pager: `all` or a page above 1; every other spelling shows page 1 (lootPage). */
function dropsPairs(params: URLSearchParams): Pairs {
  const drops = params.getAll("drops");
  if (drops.length !== 1) return [];
  const raw = drops[0];
  if (raw === "all") return [["drops", "all"]];
  return /^[1-9]\d{0,3}$/.test(raw) && Number(raw) > 1 ? [["drops", String(Number(raw))]] : [];
}

/** One item page reads only `drops`. */
const itemDetail = dropsPairs;

/**
 * A non-empty query value, or a repeated name. Next's searchParams is then a string or an array, and
 * `search?.sort || search?.drops` on the NPC page is truthy in either case, which opens the Drops tab.
 */
function present(params: URLSearchParams, key: string): boolean {
  const all = params.getAll(key);
  return all.length > 1 || (all.length === 1 && all[0] !== "");
}

/**
 * An NPC page's drops table sorts by NPC_LOOT_SORTS; any other sort is the default (not a 404). The page opens the
 * Drops tab when `sort` or `drops` is present (npcs/[id]/page.tsx). A URL that would have opened that tab keeps a
 * canonical signal: a recognised loot sort, a real `drops` page (`all` or a page above 1), or `drops=1` for loot
 * page 1 (including `drops=1` itself, an unknown sort, or a malformed `drops` value).
 */
function npcDetail(params: URLSearchParams): Pairs {
  const pairs: Pairs = [];
  const raw = one(params, "sort");
  if (raw !== undefined) {
    const m = /^(-?)([a-z]+)$/.exec(raw);
    if (m && (NPC_LOOT_SORTS as readonly string[]).includes(m[2])) pairs.push(["sort", `${m[1]}${m[2]}`]);
  }
  pairs.push(...dropsPairs(params));
  if (present(params, "sort") || present(params, "drops")) {
    if (!pairs.some(([k]) => k === "sort" || k === "drops")) pairs.push(["drops", "1"]);
  }
  return pairs;
}

/** An instance page's loot view reads `drops` and the selected `boss` (a plain encounter id). */
function instanceDetail(params: URLSearchParams): Pairs {
  const pairs: Pairs = [];
  const boss = one(params, "boss");
  if (boss !== undefined && /^[1-9]\d*$/.test(boss)) pairs.push(["boss", boss]);
  pairs.push(...dropsPairs(params));
  return pairs;
}

/** A zone page pages its Items tab and reads nothing else (app/database/zones/[zone]/page.tsx). */
function zoneDetail(params: URLSearchParams): Pairs | "invalid" {
  const page = pageValue(params);
  if (page === null) return "invalid";
  return page === 1 ? [] : [["page", String(page)]];
}

/* ---------- The list routes ---------- */

function npcList(params: URLSearchParams): Pairs | "invalid" {
  const base = baseList(params, NPC_SORT_KEYS);
  if (base === "invalid") return "invalid";
  const pairs = [...base];

  for (const key of ["drops", "named"] as const) {
    const flag = strictFlag(params, key);
    if (flag === null) return "invalid";
    if (flag) pairs.push([key, "1"]);
  }
  const level = levelRange(one(params, "level"));
  if (level === null) return "invalid";
  if (level) pairs.push(rangePair("level", level));

  const zone = one(params, "zone");
  if (zone !== undefined) {
    const id = zoneMapId(zone);
    if (id === null) return "invalid";
    pairs.push(["zone", String(id)]);
  }
  const react = one(params, "react");
  const reactOk = react !== undefined;
  if (reactOk) {
    if (!(NPC_REACTION_KEYS as readonly string[]).includes(react)) return "invalid";
    pairs.push(["react", react]);
  }
  const type = one(params, "type");
  if (type !== undefined) {
    if (!NPC_TYPE_SLUGS.includes(type)) return "invalid";
    pairs.push(["type", type]);
  }
  const rank = one(params, "rank");
  if (rank !== undefined) {
    if (!NPC_RANK_SLUGS.includes(rank)) return "invalid";
    pairs.push(["rank", rank]);
  }
  return pairs;
}

function questList(params: URLSearchParams): Pairs | "invalid" {
  const base = baseList(params, QUEST_SORT_KEYS);
  if (base === "invalid") return "invalid";
  const pairs = [...base];

  const level = levelRange(one(params, "level"));
  if (level === null) return "invalid";
  if (level) pairs.push(rangePair("level", level));
  const rewards = strictFlag(params, "rewards");
  if (rewards === null) return "invalid";
  if (rewards) pairs.push(["rewards", "1"]);
  const category = textPair(params, "category");
  if (category) pairs.push(category);
  const side = one(params, "side");
  if (side !== undefined) {
    if (!(QUEST_SIDE_KEYS as readonly string[]).includes(side)) return "invalid";
    pairs.push(["side", side]);
  }
  return pairs;
}

function spellList(params: URLSearchParams): Pairs | "invalid" {
  const base = baseList(params, SPELL_SORT_KEYS);
  if (base === "invalid") return "invalid";
  const pairs = [...base];
  // devView reads only "1"; any other spelling is ignored (not a 404).
  if (one(params, "dev") === "1") pairs.push(["dev", "1"]);
  const read = parseClassContext(params);
  if (read.ok && read.context) for (const pair of classContextParams(read.context)) pairs.push(pair);
  return pairs;
}

function instanceList(params: URLSearchParams): Pairs | "invalid" {
  const base = baseList(params, INSTANCE_SORT_KEYS);
  if (base === "invalid") return "invalid";
  const pairs = [...base];

  const level = levelRange(one(params, "level"));
  if (level === null) return "invalid";
  if (level) pairs.push(rangePair("level", level));
  const newOnly = strictFlag(params, "new");
  if (newOnly === null) return "invalid";
  if (newOnly) pairs.push(["new", "1"]);

  const zone = one(params, "zone");
  if (zone !== undefined) {
    if (zone === "riverglades") pairs.push(["zone", "riverglades"]);
    else {
      const id = zoneMapId(zone);
      if (id === null) return "invalid";
      pairs.push(["zone", String(id)]);
    }
  }
  const type = one(params, "type");
  if (type !== undefined) {
    if (type !== "dungeon" && type !== "raid") return "invalid";
    pairs.push(["type", type]);
  }
  return pairs;
}

/** Coverage reads q and sort, accepts a page size but never pages, and answers 404 for any page above 1. */
function coverageList(params: URLSearchParams): Pairs | "invalid" {
  const pairs: Pairs = [];
  const q = qValue(params, 60);
  if (q) pairs.push(["q", q]);
  const sort = sortValue(params, COVERAGE_SORT_KEYS);
  if (sort === null) return "invalid";
  if (sort) pairs.push(sortPair(sort));
  const page = pageValue(params);
  if (page === null || page !== 1) return "invalid";
  // A page size is validated but changes nothing on a one-page list, so it is not part of the key.
  if (perValue(params) === null) return "invalid";
  return pairs;
}

/** The simple lists: q, sort, page and per, plus one optional text filter. */
function simpleList(params: URLSearchParams, sorts: readonly string[], extra?: string, qMax = 60): Pairs | "invalid" {
  const base = baseList(params, sorts, qMax);
  if (base === "invalid") return "invalid";
  const pairs = [...base];
  if (extra) {
    const pair = textPair(params, extra);
    if (pair) pairs.push(pair);
  }
  return pairs;
}

/* ---------- Dispatch ---------- */

const GENERIC_LISTS: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ["/database/titles", TITLE_SORT_KEYS],
  ["/database/bosses", BOSS_SORT_KEYS],
  ["/database/drops", DROP_SORT_KEYS],
  ["/database/vendors", VENDOR_SORT_KEYS],
  ["/database/item-sets", ITEM_SET_SORT_KEYS],
  ["/database/quest-chains", QUEST_CHAIN_SORT_KEYS],
  ["/database/zones", ZONE_SORT_KEYS],
  ["/database/currencies", CURRENCY_SORT_KEYS],
  ["/database/mounts", MOUNT_SORT_KEYS],
  ["/database/pets", COLLECTIBLE_BASE_SORT_KEYS],
  ["/database/toys", COLLECTIBLE_BASE_SORT_KEYS],
]);

/**
 * The canonical query pairs a database page reads, `"invalid"` for a query the page would answer 404, or null
 * for a path outside /database. The pairs are in the order the page's own links write them; the cache key sorts
 * them by name afterwards.
 */
export function databaseKeyQuery(pathname: string, params: URLSearchParams): Pairs | "invalid" | null {
  if (pathname !== "/database" && !pathname.startsWith("/database/")) return null;

  // The item pages first: a numeric id is the detail page, a class or subclass slug the list.
  if (ITEM_DETAIL_PATH.test(pathname)) return itemDetail(params);
  if (ITEM_LIST_PATH.test(pathname)) return itemList(params);

  // Detail routes that read a query. A segment the site does not serve falls through to the clean key and 404s.
  if (/^\/database\/npcs\/[1-9]\d*\/?$/.test(pathname)) return npcDetail(params);
  if (/^\/database\/bosses\/[^/]+\/?$/.test(pathname)) return dropsPairs(params);
  if (/^\/database\/instances\/[^/]+\/?$/.test(pathname)) return instanceDetail(params);
  if (/^\/database\/zones\/[^/]+\/?$/.test(pathname)) return zoneDetail(params);

  const path = pathname.replace(/\/+$/, "");
  switch (path) {
    case "/database/npcs": return npcList(params);
    case "/database/quests": return questList(params);
    case "/database/spells": return spellList(params);
    case "/database/instances": return instanceList(params);
    case "/database/coverage": return coverageList(params);
    case "/database/achievements": return simpleList(params, ACHIEVEMENT_SORT_KEYS, "category");
    case "/database/factions": return simpleList(params, FACTION_SORT_KEYS, "header");
    case "/database/objects": return simpleList(params, OBJECT_SORT_KEYS, undefined, 200);
  }
  const sorts = GENERIC_LISTS.get(path);
  if (sorts) return simpleList(params, sorts);

  // The hub, download, recent, terrain, holidays, cards, a zone's coverage page and every other database
  // page read no query at all.
  return [];
}
