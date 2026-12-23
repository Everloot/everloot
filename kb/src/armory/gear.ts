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

/**
 * Whether stored numbers are provably a partial total (#2184). gearNumbers counts a worn item with no level as an empty
 * slot, so two known items of 60 in a full kit were stored as 7. True only when a ranked slot is worn with no level and
 * the stored item level is exactly that total. A number that only looks low beside Blizzard's own is not proven wrong:
 * Blizzard's can be older than the gear.
 */
export function isPartialTotal(stored: StoredGear): boolean {
  if (stored.item_level == null) return false;
  const { unknown } = rankedLevels(stored.equipment);
  if (unknown.size === 0) return false;
  return stored.item_level === gearNumbers(asItems(stored.equipment)).item_level;
}

/**
 * Whether Blizzard's own item level supports stored numbers whose gear is mostly unknown: they are at least half of it.
 * For the repair only, which has already tried the game files' levels. The crawler does not clear on this.
 */
export function blizzardSupports(stored: StoredGear): boolean {
  const blizzard = stored.equipped_item_level ?? stored.average_item_level ?? null;
  return stored.item_level != null && blizzard !== null && stored.item_level >= blizzard / 2;
}

/**
 * The item level and Gear Score to store for the worn items. Every ranked item's level known: gearNumbers, as before.
 * Some unknown but at least MIN_KNOWN_SLOTS slots known: the same weights over the known slots only, as the armory
 * pages compute it. An empty slot is known and counts 0; an unknown one is left out, never counted 0. Too few known:
 * the last stored numbers unless they are provably such a partial total themselves, else none, which leaves the character
 * out of the ranks and the guild averages.
 */
export function storedGearNumbers(worn: readonly WornLevel[], last?: StoredGear | null): GearNumbers {
  const { level, unknown } = rankedLevels(worn);
  if (unknown.size === 0) return gearNumbers(asItems(worn));
  if (level.size > 0 && RANKED.length - unknown.size >= MIN_KNOWN_SLOTS) {
    const known = RANKED.filter((s) => !unknown.has(s));
    const over = (weight: (s: RankedSlot) => number) =>
      Math.floor(known.reduce((sum, s) => sum + weight(s) * (level.get(s) ?? 0), 0) / known.reduce((sum, s) => sum + weight(s), 0));
    return { item_level: over(() => 1), gear_score: over((s) => SLOT_BUDGET[s]) };
  }
  return last && !isPartialTotal(last) ? { item_level: last.item_level, gear_score: last.gear_score } : { item_level: null, gear_score: null };
}
