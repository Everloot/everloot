/**
 * The level ranges an item list accepts (#1923): only the brackets its own menus link, so a scraper walking free-form
 * `?ilvl=` and `?req=` ranges cannot mint one cache key, and one full render, per range. Any other well-formed range
 * moves for good (301) to the bracket holding its lower end, or is a 404 when no bracket does. Plain data and no
 * imports, so the Worker entry (database-cache-key.ts) and the page (items.ts, category-page.tsx) share one rule.
 */
export interface LevelRange { min: number; max: number }

const brackets = (pairs: number[][]): readonly LevelRange[] => pairs.map(([min, max]) => ({ min, max }));

/** The Item level menu's brackets; the top one is open ("81+"). */
export const ITEM_LEVEL_BRACKETS: readonly LevelRange[] = brackets([[1, 10], [11, 20], [21, 30], [31, 40], [41, 50], [51, 60], [61, 70], [71, 80], [81, 999]]);
/** The Req. level menu's brackets: LEVEL_BRACKETS of app/database/list-parts.tsx (held equal by item-level-brackets.test.ts). */
export const REQ_LEVEL_BRACKETS: readonly LevelRange[] = brackets([[1, 10], [11, 20], [21, 30], [31, 40], [41, 50], [51, 60]]);

/**
 * What a list does with a well-formed range: "keep" a bracket its menu links (or, for `req`, the class context's
 * "required level N or lower" link, 1 to the context's level); move to the bracket holding its lower end; or "none"
 * when no bracket holds it (a 404).
 */
export function itemRangeFate(key: "ilvl" | "req", range: LevelRange, contextLevel?: number): "keep" | "none" | LevelRange {
  const menu = key === "ilvl" ? ITEM_LEVEL_BRACKETS : REQ_LEVEL_BRACKETS;
  if (menu.some((b) => b.min === range.min && b.max === range.max)) return "keep";
  if (key === "req" && contextLevel !== undefined && range.min === 1 && range.max === contextLevel) return "keep";
  return menu.find((b) => b.min <= range.min && range.min <= b.max) ?? "none";
}
