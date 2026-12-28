import { gearNumbers as score, SLOT_BUDGET, type RankedSlot } from "../gear-score.js";

export interface EquipmentItem {
  slot: { type: string };
  item: { id: number };
  name: string;
  level?: { value: number } | null;
  quality: { type: string };
  inventory_type: { type: string };
}
/** `level_source` on a stored item whose level is the game files' and not one Blizzard sent; no other item has the key. */
export const LEVEL_FROM_FILES = "files";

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

/** The ranked slots' levels, and the ranked slots worn with no known level; a two-hander fills both hands, as in gearNumbers. */
function rankedLevels(worn: readonly WornLevel[]) {
  const level = new Map<RankedSlot, number>(), unknown = new Set<RankedSlot>();
  const two = worn.some((i) => i.slot === "MAIN_HAND" && i.inventory_type === "TWOHWEAPON");
  for (const i of worn) {
    const slot = slots[i.slot];
    if (!slot || (two && i.slot === "OFF_HAND")) continue;
    for (const s of two && i.slot === "MAIN_HAND" ? [slot, "SecondaryHandSlot" as const] : [slot]) if (i.level == null) unknown.add(s); else level.set(s, i.level);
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
 * What the worn items alone prove about their two numbers (#2184). No earlier gear, no other number and none of
 * Blizzard's own is used, so nothing here is a guess about an item whose level is not known.
 * `exact`: every worn ranked item's level is known, so `lowest` are the numbers. Else `lowest` are the numbers with each
 * unknown item at level 1: gear with these items cannot have less. Null where the gear gives no number at all.
 */
export function provenGear(worn: readonly WornLevel[]): { exact: boolean; lowest: GearNumbers } {
  const exact = rankedLevels(worn).unknown.size === 0;
  return { exact, lowest: gearNumbers(asItems(exact ? worn : worn.map((i) => ({ ...i, level: i.level ?? 1 })))) };
}

/**
 * Whether the worn items prove a stored number wrong: it is not what they give when every level is known, or it is below
 * the least they can give. A number that only looks low is not proven wrong: a right total can round to the same value
 * as one that counted unknown items as 0.
 */
export function provenWrong(n: number, { exact, lowest }: ReturnType<typeof provenGear>, metric: Metric): boolean {
  const least = lowest[metric];
  return least !== null && (exact ? n !== least : n < least);
}

/** One number over the slots with a known level, or null when too few are known (enoughKnown); never below `lowest`. */
function knownAverage(worn: readonly WornLevel[], metric: Metric): number | null {
  const { level, unknown } = rankedLevels(worn), { exact, lowest } = provenGear(worn), least = lowest[metric];
  if (exact || least === null) return least;
  if (!enoughKnown(worn)) return null;
  let total = 0, weight = 0;
  for (const s of RANKED) if (!unknown.has(s)) { weight += WEIGHT[metric](s); total += WEIGHT[metric](s) * (level.get(s) ?? 0); }
  return Math.max(least, Math.floor(total / weight));
}

/**
 * The item level and Gear Score to store for the worn items, each decided on its own. A stored number changes only when
 * the worn items prove it wrong (provenWrong): then it is what they give, or the average over the known slots, or none
 * when too few are known for one (enoughKnown). Any other stored number stays, right or not: a read cannot tell, and the
 * repair lists it (doubts). None leaves the character out of the ranks and the guild averages until a later read gives a
 * good number. An empty slot is known and counts 0. With no ranked item worn there is none either.
 */
export function storedGearNumbers(worn: readonly WornLevel[], last?: GearNumbers | null): GearNumbers {
  const proof = provenGear(worn);
  if (!worn.some((i) => slots[i.slot])) return proof.lowest;
  const of = (m: Metric) => {
    const n = last?.[m] ?? null;
    return n !== null && !provenWrong(n, proof, m) ? n : knownAverage(worn, m);
  };
  return { item_level: of("item_level"), gear_score: of("gear_score") };
}

/** How far the Gear Score can be from the item level: all the gear in the lightest slot, or all in the heaviest. */
const BUDGETS = Object.values(SLOT_BUDGET), MEAN_BUDGET = BUDGETS.reduce((a, b) => a + b, 0) / BUDGETS.length;
const PAIR = { min: Math.min(...BUDGETS) / MEAN_BUDGET, max: Math.max(...BUDGETS) / MEAN_BUDGET };

/** Why a stored number that stays may still be wrong, for a person to decide (doubts). */
export type Doubt = `${Metric}: ${"equals a total that counts unknown items as 0" | "Blizzard's item level is missing or over twice as high" | "cannot stand beside the item level" | "some item levels are unknown, so it could not be checked" | "no ranked item is worn"}`;

/**
 * For the repair only: every stored number it leaves as it is without proof that it is right, with the reason. `filled`
 * is the equipment with the game files' levels. A number the filled gear settles, or that storedGearNumbers replaces or
 * empties as proven wrong, has none; any other has at least one. Blizzard's own item level is a hint for the person here,
 * never a reason to change a number, and it says nothing about the Gear Score. Gear with no ranked item proves nothing
 * about a number, so the repair leaves that one as it is and it is listed.
 */
export function doubts(stored: StoredGear, filled: readonly WornLevel[]): Doubt[] {
  const proof = provenGear(filled), after = storedGearNumbers(filled, stored), out: Doubt[] = [];
  const blizzard = stored.equipped_item_level ?? stored.average_item_level ?? null;
  const zeroed = [stored.equipment, filled].filter((worn) => rankedLevels(worn).unknown.size > 0).map((worn) => gearNumbers(asItems(worn)));
  for (const m of METRICS) {
    const n = stored[m], known = knownAverage(filled, m), had = out.length;
    if (n !== null && after[m] === null && proof.lowest[m] === null) out.push(`${m}: no ranked item is worn`);
    if (n === null || after[m] !== n || (proof.exact && proof.lowest[m] !== null)) continue;
    if ((known === null || n < known) && zeroed.some((z) => z[m] === n)) out.push(`${m}: equals a total that counts unknown items as 0`);
    if (m === "item_level" && (blizzard === null || n < blizzard / 2)) out.push(`${m}: Blizzard's item level is missing or over twice as high`);
    const il = after.item_level;
    if (m === "gear_score" && il !== null && (n + 1 <= il * PAIR.min || n >= (il + 1) * PAIR.max)) out.push(`${m}: cannot stand beside the item level`);
    if (out.length === had) out.push(`${m}: some item levels are unknown, so it could not be checked`);
  }
  return out;
}
