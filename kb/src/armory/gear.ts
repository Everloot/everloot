import { gearNumbers as score, SLOT_BUDGET, type RankedSlot } from "../gear-score.js";

export interface EquipmentItem {
  slot: { type: string };
  item: { id: number };
  name: string;
  level?: { value: number } | null;
  quality: { type: string };
  inventory_type: { type: string };
}
/** Each armory slot's ranked slot; shirt, tabard and ammo are not ranked. */
export const slots: Record<string, RankedSlot | null> = {
  SHIRT: null,
  TABARD: null,
  AMMO: null,
  HEAD: "HeadSlot",
  NECK: "NeckSlot",
  SHOULDER: "ShoulderSlot",
  CHEST: "ChestSlot",
  WAIST: "WaistSlot",
  LEGS: "LegsSlot",
  FEET: "FeetSlot",
  WRIST: "WristSlot",
  HAND: "HandsSlot",
  HANDS: "HandsSlot",
  FINGER_1: "Finger0Slot",
  FINGER_2: "Finger1Slot",
  TRINKET_1: "Trinket0Slot",
  TRINKET_2: "Trinket1Slot",
  BACK: "BackSlot",
  MAIN_HAND: "MainHandSlot",
  OFF_HAND: "SecondaryHandSlot",
  RANGED: "RangedSlot",
};
// The API's slot is authoritative, even for e.g. RELIC in RANGED.
// These representative inventory types let the shared scorer apply its slot budgets.
const slotInventory: Record<RankedSlot, number> = {
  HeadSlot: 1,
  NeckSlot: 2,
  ShoulderSlot: 3,
  ChestSlot: 5,
  WaistSlot: 6,
  LegsSlot: 7,
  FeetSlot: 8,
  WristSlot: 9,
  HandsSlot: 10,
  Finger0Slot: 11,
  Finger1Slot: 11,
  Trinket0Slot: 12,
  Trinket1Slot: 12,
  BackSlot: 16,
  MainHandSlot: 21,
  SecondaryHandSlot: 22,
  RangedSlot: 28,
};
export function gearNumbers(all: EquipmentItem[]): {
  item_level: number | null;
  gear_score: number | null;
} {
  // An item Blizzard gives no level counts as an empty slot in both numbers.
  const equipped = all.filter((e): e is EquipmentItem & { level: { value: number } } => e.level != null);
  const result = score(
    equipped.map((e, index) => ({
      slot: slots[e.slot.type] ?? e.slot.type,
      itemId: index,
      itemLevel: e.level.value,
    })),
    (index) => {
      const e = equipped[index],
        slot = slots[e.slot.type];
      return slot
        ? {
            level: e.level.value,
            inventoryType:
              e.slot.type === "MAIN_HAND" &&
              e.inventory_type.type === "TWOHWEAPON"
                ? 17
                : slotInventory[slot],
          }
        : undefined;
    },
  );
  const levels = new Map(
    equipped
      .filter((e) => slots[e.slot.type])
      .map((e) => [slots[e.slot.type]!, e.level.value]),
  );
  if (
    equipped.some(
      (e) =>
        e.slot.type === "MAIN_HAND" && e.inventory_type.type === "TWOHWEAPON",
    )
  )
    levels.set("SecondaryHandSlot", levels.get("MainHandSlot")!);
  return {
    item_level: levels.size
      ? Math.floor([...levels.values()].reduce((a, b) => a + b, 0) / 17)
      : null,
    gear_score: result.ok ? result.gearScore : null,
  };
}

/** The ranked slots, out of 17, that must have a known level (or be empty) before a number is stored. */
export const MIN_KNOWN_SLOTS = 12;
const RANKED = Object.keys(SLOT_BUDGET) as RankedSlot[];

/** A worn item as far as its level goes: the armory's slot type, its level when known, its inventory type. */
export interface WornLevel { slot: string; level?: number | null; inventory_type?: string | null }
export interface GearNumbers { item_level: number | null; gear_score: number | null }
/** The numbers stored for a character, with the worn items they stand beside and Blizzard's own item levels. */
export interface StoredGear extends GearNumbers { equipped_item_level?: number | null; average_item_level?: number | null; equipment: readonly WornLevel[] }

/** The ranked slots' levels, and the ranked slots worn with no known level; a two-hander fills an empty off hand. */
function rankedLevels(worn: readonly WornLevel[]) {
  const level = new Map<RankedSlot, number>(), unknown = new Set<RankedSlot>();
  for (const i of worn) {
    const slot = slots[i.slot];
    if (!slot) continue;
    const filled = i.slot === "MAIN_HAND" && i.inventory_type === "TWOHWEAPON" && !worn.some((o) => o.slot === "OFF_HAND") ? [slot, "SecondaryHandSlot" as const] : [slot];
    for (const s of filled) if (i.level == null) unknown.add(s); else level.set(s, i.level);
  }
  return { level, unknown };
}

const asItems = (worn: readonly WornLevel[]): EquipmentItem[] => worn.map((i) => ({
  slot: { type: i.slot }, item: { id: 0 }, name: "", level: i.level == null ? null : { value: i.level },
  quality: { type: "" }, inventory_type: { type: i.inventory_type ?? "" },
}));

/** Whether enough ranked slots have a known level (or are empty) to work numbers out from the gear itself. */
export function enoughKnown(worn: readonly WornLevel[]): boolean {
  const { level, unknown } = rankedLevels(worn);
  return level.size > 0 && RANKED.length - unknown.size >= MIN_KNOWN_SLOTS;
}

/** The two numbers as weighted averages over the 17 ranked slots, rounded down. */
const WEIGHT = { item_level: () => 1, gear_score: (s: RankedSlot) => SLOT_BUDGET[s] } as const;
type Metric = keyof typeof WEIGHT;
const METRICS = Object.keys(WEIGHT) as Metric[];

/**
 * What the known slots say about one number. `at(level)` is the number when each unknown item has that average level;
 * `lowest` is it at level 1, below which no gear can be; `known` is the average over the known slots alone.
 */
function bounds(worn: readonly WornLevel[], metric: Metric) {
  const { level, unknown } = rankedLevels(worn), w = WEIGHT[metric];
  let total = 0, all = 0, open = 0;
  for (const s of RANKED) { all += w(s); if (unknown.has(s)) open += w(s); else total += w(s) * (level.get(s) ?? 0); }
  const at = (l: number) => Math.floor((total + open * l) / all);
  return {
    at, lowest: at(1), known: all > open ? Math.max(at(1), Math.floor(total / (all - open))) : null,
    /** The unknown items' average level that puts this number at `n` (its middle, as `n` is rounded down). */
    levelFor: (n: number) => Math.max(1, ((Math.floor(n) + 0.5) * all - total) / open),
  };
}

/**
 * The item level and Gear Score to store for the worn items. Every ranked item's level known: gearNumbers, as before.
 * Too few known (enoughKnown): the last stored numbers, else none, which leaves the character out of the ranks and the
 * guild averages. In between, each stored number is checked on its own and changes only when the gear proves it wrong:
 * it is below what the known items give with every unknown one at level 1. When one of the two is wrong, the other says
 * what the unknown items' average level is; when both are, or none is stored, the average over the known slots is used.
 * A low number the gear could give stays: a right total can round to the same value as one that counted unknown items as
 * 0 (#2184), and a read cannot tell them apart. An empty slot is known and counts 0. A stored number is never cleared.
 */
export function storedGearNumbers(worn: readonly WornLevel[], last?: GearNumbers | null): GearNumbers {
  if (rankedLevels(worn).unknown.size === 0) return gearNumbers(asItems(worn));
  if (!enoughKnown(worn)) return { item_level: last?.item_level ?? null, gear_score: last?.gear_score ?? null };
  const on = { item_level: bounds(worn, "item_level"), gear_score: bounds(worn, "gear_score") };
  const kept = (m: Metric) => { const n = last?.[m] ?? null; return n !== null && n >= on[m].lowest ? n : null; };
  const of = (m: Metric, other: Metric) => {
    const stays = kept(m), hint = kept(other);
    return stays ?? (hint === null ? on[m].known : on[m].at(on[other].levelFor(hint)));
  };
  return { item_level: of("item_level", "gear_score"), gear_score: of("gear_score", "item_level") };
}

/** How far the Gear Score can be from the item level: all the gear in the lightest slot, or all in the heaviest. */
const BUDGETS = Object.values(SLOT_BUDGET), MEAN_BUDGET = BUDGETS.reduce((a, b) => a + b, 0) / BUDGETS.length;
const PAIR = { min: Math.min(...BUDGETS) / MEAN_BUDGET, max: Math.max(...BUDGETS) / MEAN_BUDGET };

/** Why a stored number that stays may still be wrong, for a person to decide (doubts). */
export type Doubt = `${Metric}: ${"below what the known items give" | "equals a total that counts unknown items as 0" | "Blizzard's item level is missing or over twice as high" | "cannot stand beside the item level"}`;

/**
 * For the repair only: the stored numbers it leaves as they are without proof that they are right. `filled` is the
 * equipment with the game files' levels. A number the filled gear settles, or that storedGearNumbers replaces, has none.
 * Blizzard's own item level speaks for the item level only: it says nothing about the Gear Score.
 */
export function doubts(stored: StoredGear, filled: readonly WornLevel[]): Doubt[] {
  if (rankedLevels(filled).unknown.size === 0) return [];
  const after = storedGearNumbers(filled, stored), out: Doubt[] = [];
  const blizzard = stored.equipped_item_level ?? stored.average_item_level ?? null;
  const zeroed = [stored.equipment, filled].filter((worn) => rankedLevels(worn).unknown.size > 0).map((worn) => gearNumbers(asItems(worn)));
  for (const m of METRICS) {
    const n = stored[m];
    if (n === null || after[m] !== n) continue;
    const { lowest, known } = bounds(filled, m);
    const confirmed = m === "item_level" && blizzard !== null && blizzard <= n;
    if (rankedLevels(filled).level.size > 0 && n < lowest) out.push(`${m}: below what the known items give`);
    else if (!confirmed && known !== null && n < known && zeroed.some((z) => z[m] === n)) out.push(`${m}: equals a total that counts unknown items as 0`);
    if (m === "item_level" && (blizzard === null || n < blizzard / 2)) out.push(`${m}: Blizzard's item level is missing or over twice as high`);
  }
  const { item_level: il, gear_score: gs } = after;
  if (gs !== null && gs === stored.gear_score && il !== null && (gs + 1 <= il * PAIR.min || gs >= (il + 1) * PAIR.max)) out.push("gear_score: cannot stand beside the item level");
  return out;
}
