/**
 * The sort keys and small filter enumerations the /database list pages and the Worker's edge cache both read.
 * The pages import these instead of keeping a second copy; database-cache-key.ts builds the cache key from the
 * same values, so a new sort or a new reaction letter cannot drift silently.
 */
export const NPC_SORT_KEYS = ["name", "level", "type", "rank", "react", "zone", "drops", "id"] as const;
/** The NPC list's reaction letters (REACTIONS in app/database/npcs/page.tsx). */
export const NPC_REACTION_KEYS = ["f", "n", "h"] as const;
/** The drops table on an NPC page (NPC_LOOT_SORTS in app/database/loot-tables.tsx). */
export const NPC_LOOT_SORTS = ["item", "with", "rate"] as const;

export const QUEST_SORT_KEYS = ["name", "level", "category", "side", "group", "giver", "turnin", "rewards", "id"] as const;
/** The quest list's sides (SIDES). */
export const QUEST_SIDE_KEYS = ["alliance", "horde", "both"] as const;
export const SPELL_SORT_KEYS = ["name", "id"] as const;

export const OBJECT_SORT_KEYS = ["name", "id", "type", "zone", "skill", "windows", "items", "installs"] as const;
export const ZONE_SORT_KEYS = ["name", "continent", "levels", "npcs", "vendors", "quests", "instances"] as const;
export const INSTANCE_SORT_KEYS = ["name", "type", "level", "bosses", "zone"] as const;
export const ACHIEVEMENT_SORT_KEYS = ["name", "category", "points", "criteria", "id"] as const;
export const FACTION_SORT_KEYS = ["name", "header", "group", "id"] as const;
export const TITLE_SORT_KEYS = ["name", "id"] as const;
export const BOSS_SORT_KEYS = ["name", "instance", "kills", "id"] as const;
export const DROP_SORT_KEYS = ["item", "source", "windows", "drops", "rate", "installs"] as const;
export const VENDOR_SORT_KEYS = ["name", "zone", "reaction", "items", "id"] as const;
export const ITEM_SET_SORT_KEYS = ["name", "pieces", "bonuses", "id"] as const;
export const QUEST_CHAIN_SORT_KEYS = ["name", "quests", "id"] as const;

/** The collectible lists' base sorts, before a list's own sortable columns. */
export const COLLECTIBLE_BASE_SORT_KEYS = ["name", "id"] as const;
/** Extra sortable columns on the mounts list (mounts/page.tsx). */
export const MOUNT_EXTRA_SORT_KEYS = ["riding"] as const;
export const MOUNT_SORT_KEYS = [...COLLECTIBLE_BASE_SORT_KEYS, ...MOUNT_EXTRA_SORT_KEYS] as const;
/** Extra sortable columns on the currencies list (currencies/page.tsx). */
export const CURRENCY_EXTRA_SORT_KEYS = ["category", "max"] as const;
export const CURRENCY_SORT_KEYS = [...COLLECTIBLE_BASE_SORT_KEYS, ...CURRENCY_EXTRA_SORT_KEYS] as const;

/** Held equal to COVERAGE_SORTS in src/lib/coverage-view.ts (that file pulls in the coverage report). */
export const COVERAGE_SORT_KEYS = [
  "quests", "npcs", "pins", "vendors", "drops", "rares", "entrances", "bosses", "treasures", "zone",
  "needs", "confirmed", "installs",
] as const;
