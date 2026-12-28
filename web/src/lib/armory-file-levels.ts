import { gearNumbers, slots as RANKED_SLOT } from "@kb/armory/gear";
import { SLOT_BUDGET, type RankedSlot } from "@kb/gear-score";
import type { ArmoryCharacter, ArmoryItem } from "./armory-store";

/**
 * Since 2026-11-24/25, Blizzard's Forever equipment answer has no item level for a character who has logged in since
 * the change, so thousands of stored rows have no level on any item, and so no ranked item level and no Gear Score
 * (the crawler keeps a stored level since PR #1641, but cannot read the game files). An armory page can: for each
 * equipped item with no level it shows the game files' level for that item id (ItemSparse), and only where the stored
 * number is null, or the gear worn now proves it wrong (withFileLevels below), it computes the ranked item level and
 * Gear Score with the crawler's slot weights (kb/src/gear-score.ts) over the slots whose level is known. An empty slot
 * is known and counts 0, as in the crawler; a worn item with no level anywhere is unknown and left out, not counted 0,
 * so a kit the files mostly lack does not read as item level 3. Below MIN_KNOWN_SLOTS known slots no number is computed.
 * A level the row holds always wins; one a refresh took from the game files is marked in the row (`levelFromFiles`) and is
 * shown as theirs too, never as Blizzard's. Display only: nothing is stored, and Blizzard's own equipped and average item
 * levels are never computed.
 */
export interface FileLevelView {
  /** The character with the files' levels filled in and the computed numbers. */
  character: ArmoryCharacter;
  /** The character as stored, without a ranked item level or Gear Score its gear proves wrong: what a rank or an API may repeat. */
  trusted: ArmoryCharacter;
  /** The slots whose shown level is the game files', filled in here or stored by a refresh. */
  fromFiles: ReadonlySet<string>;
  /**
   * Which shown numbers were computed here, not read from storage; `slots`, how many of the 17 ranked slots have a known
   * level (or are empty); `withheld`, a missing number is not computed because too few slots are known; `unchecked`, a
   * stored number is shown that the worn gear could not confirm, as some worn items have no known level; `stored`, how
   * many ranked items have a level a refresh took from the game files, so a stored number may count them (left out: none).
   */
  computed: { itemLevel: boolean; gearScore: boolean; slots: number; withheld: boolean; unchecked: boolean; stored?: number };
}

/** The ranked slots, out of 17, that must have a known level before a number is computed. */
export const MIN_KNOWN_SLOTS = 12;
const RANKED = Object.keys(SLOT_BUDGET) as RankedSlot[];

const METRICS = [
  { key: "itemLevel", of: "item_level", weight: () => 1 },
  { key: "gearScore", of: "gear_score", weight: (s: RankedSlot) => SLOT_BUDGET[s] },
] as const;

/**
 * A stored number is set aside only when the gear worn now proves it wrong (#2184), each number on its own. The crawler
 * counted a worn item with no level as an empty slot, so two known items of 60 out of 17 were stored as 7, and a later
 * read without levels kept that 7.
 * - Every worn ranked level known (stored, then the game files'): the number must be the one they give.
 * - Some unknown: the number is wrong only when it is below the least the gear can give, each unknown item at level 1.
 *   Any other number stays, with its rank: a light kit's true 2 and a full kit's wrong 3 look alike once the levels are
 *   gone, so nothing here guesses. `unchecked` lets the page say so.
 * Blizzard's own item level is never used, as it can be from older gear. A number set aside is computed from the known
 * slots, or withheld when they are too few.
 */
export function withFileLevels(stored: ArmoryCharacter, fileLevel: (itemId: number) => number | null | undefined): FileLevelView {
  const fromFiles = new Set<string>();
  const equipment = stored.equipment.map((item) => {
    if (item.level != null) {
      if (item.levelFromFiles) fromFiles.add(item.slot);
      return item;
    }
    const level = fileLevel(item.itemId);
    if (level == null || !(level > 0)) return item;
    fromFiles.add(item.slot);
    return { ...item, level };
  });
  const filled = equipment.some((item, i) => item !== stored.equipment[i]);
  const counted = stored.equipment.filter((i) => i.levelFromFiles && RANKED_SLOT[i.slot]).length;
  const { level, unknown } = rankedLevels(equipment);
  const slots = RANKED.length - unknown.size, exact = unknown.size === 0;
  const least = crawlerNumbers(equipment.map((i) => ({ ...i, level: i.level ?? 1 })));
  const average = (weight: (s: RankedSlot) => number, atLeast: number | null): number | null => {
    if (level.size === 0 || slots < MIN_KNOWN_SLOTS) return null;
    const known = RANKED.filter((s) => !unknown.has(s));
    const total = known.reduce((sum, s) => sum + weight(s) * (level.get(s) ?? 0), 0);
    return Math.max(atLeast ?? 0, Math.floor(total / known.reduce((sum, s) => sum + weight(s), 0)));
  };
  const trusted = { ...stored }, character = { ...stored, equipment };
  const computed: FileLevelView["computed"] = { itemLevel: false, gearScore: false, slots, withheld: false, unchecked: false, ...(counted > 0 ? { stored: counted } : {}) };
  for (const { key, of, weight } of METRICS) {
    const n = stored[key], low = least[of];
    const wrong = n !== null && low !== null && (exact ? Math.floor(n) !== low : Math.floor(n) < low);
    if (n !== null && !wrong) {
      if (!exact) computed.unchecked = true;
      continue;
    }
    if (wrong) trusted[key] = null;
    // A stored null beside stored levels stays not read: computed only where the files filled a level.
    const value = wrong || filled ? average(weight, low) : null;
    character[key] = value;
    computed[key] = value !== null;
    if (value === null && slots < MIN_KNOWN_SLOTS) computed.withheld = true;
  }
  const setAside = METRICS.some(({ key }) => trusted[key] !== stored[key]);
  return { character: filled || setAside ? character : stored, trusted: setAside ? trusted : stored, fromFiles, computed };
}

/** The two numbers as the crawler works them out: a slot with no level counts 0, a two-hander fills both hands. */
const crawlerNumbers = (equipment: readonly ArmoryItem[]) => gearNumbers(equipment.map((i) => ({
  slot: { type: i.slot }, item: { id: i.itemId }, name: "", level: i.level == null ? null : { value: i.level },
  quality: { type: "" }, inventory_type: { type: i.inventoryType ?? "" },
})));

/**
 * The same rule without the game files, for the APIs: a number the stored levels prove wrong is left out, and so is each
 * item level a refresh took from the game files, which only a page may show (docs/DATA_POLICY.md).
 */
export function trustedNumbers(c: ArmoryCharacter): ArmoryCharacter {
  const { trusted } = withFileLevels(c, () => null);
  if (!trusted.equipment.some((i) => i.levelFromFiles)) return trusted;
  return { ...trusted, equipment: trusted.equipment.map(({ levelFromFiles, ...item }) => (levelFromFiles ? { ...item, level: null } : item)) };
}

/** What an API says beside the numbers of `keys` that count game-file levels it leaves out; null where none does. */
export function gearNumbersNote(stored: ArmoryCharacter, keys: readonly ("itemLevel" | "gearScore")[]): string | null {
  const { trusted, computed } = withFileLevels(stored, () => null);
  const given = keys.filter((k) => trusted[k] !== null);
  if (!computed.stored || given.length === 0) return null;
  const many = given.length > 1;
  return `${given.join(" and ")} ${many ? "are" : "is"} worked out by Everloot, not sent by Blizzard. ${many ? "They" : "It"} ${computed.unchecked ? "may count" : many ? "count" : "counts"} item levels from the game files, which are left out here.`;
}

/** What a page says beside numbers it computed or could not check, and in place of numbers it withheld; null where there is nothing to say. */
export function numberNotes(c: ArmoryCharacter, computed: FileLevelView["computed"] | undefined): { made: string | null; withheld: string | null; unchecked: string | null; files: string | null } {
  const kept = [c.itemLevel !== null && !computed?.itemLevel && "Ranked item level", c.gearScore !== null && !computed?.gearScore && "Gear Score"].filter(Boolean);
  const made = [computed?.itemLevel && "Ranked item level", computed?.gearScore && "Gear Score"].filter(Boolean);
  const missing = [c.itemLevel === null && "Ranked item level", c.gearScore === null && "Gear Score"].filter(Boolean);
  return {
    made: made.length > 0 ? `${made.join(" and ")} ${made.length > 1 ? "are" : "is"} computed on this page from the game files' item levels, as Blizzard's armory no longer sends them: computed from ${computed!.slots} of 17 slots, leaving out items with no known level; not ranked until a read stores them.` : null,
    withheld: !computed?.withheld || missing.length === 0 ? null
      : `Item levels are known for ${computed.slots} of 17 slots: ${missing.join(" and ")} ${missing.length > 1 ? "need" : "needs"} at least ${MIN_KNOWN_SLOTS}, as Blizzard's armory no longer sends item levels and the game files lack some items.`,
    unchecked: !computed?.unchecked || kept.length === 0 ? null
      : `${kept.join(" and ")} ${kept.length > 1 ? "are" : "is"} from an earlier armory read and could not be checked against the gear worn now: item levels are known for ${computed.slots} of 17 slots.`,
    files: !computed?.stored || kept.length === 0 ? null
      : `${kept.join(" and ")} ${computed.unchecked ? "may count" : kept.length > 1 ? "count" : "counts"} the game files' item level for ${computed.stored} worn ${computed.stored > 1 ? "items" : "item"}, as Blizzard's armory no longer sends it.`,
  };
}

/** The ranked slots' levels, and the ranked slots worn with no level; a two-hander fills both hands, as in the crawler. */
function rankedLevels(equipment: readonly ArmoryItem[]) {
  const level = new Map<RankedSlot, number>(), unknown = new Set<RankedSlot>();
  const two = equipment.some((i) => i.slot === "MAIN_HAND" && i.inventoryType === "TWOHWEAPON");
  for (const item of equipment) {
    const slot = RANKED_SLOT[item.slot];
    if (!slot || (two && item.slot === "OFF_HAND")) continue;
    for (const s of two && item.slot === "MAIN_HAND" ? [slot, "SecondaryHandSlot" as const] : [slot]) if (item.level == null) unknown.add(s); else level.set(s, item.level);
  }
  return { level, unknown };
}

/**
 * The level for a card labelled as Blizzard's: only one Blizzard sent, else 0 (none). The game files' level stays off
 * such a card, stored or filled in for display alike; the gear row beside it shows it as the files'.
 */
export const blizzardLevel = (item: { level?: number | null; levelFromFiles?: true }) => (item.levelFromFiles ? 0 : item.level ?? 0);
