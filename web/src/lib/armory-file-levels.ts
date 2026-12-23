import { gearNumbers, slots as RANKED_SLOT } from "@kb/armory/gear";
import { SLOT_BUDGET, type RankedSlot } from "@kb/gear-score";
import type { ArmoryCharacter, ArmoryItem } from "./armory-store";

/**
 * Since 2026-11-24/25, Blizzard's Forever equipment answer has no item level for a character who has logged in since
 * the change, so thousands of stored rows have no level on any item, and so no ranked item level and no Gear Score
 * (the crawler keeps a stored level since PR #1641, but cannot read the game files). An armory page can: for each
 * equipped item with no level it shows the game files' level for that item id (ItemSparse), and only where the stored
 * number is null, or cannot be trusted (withFileLevels below), it computes the ranked item level and Gear Score with the
 * crawler's slot weights (kb/src/gear-score.ts) over the slots whose level is known. An empty slot is known and counts 0, as in the crawler; a worn item with no
 * level anywhere is unknown and left out, not counted 0, so a kit the files mostly lack does not read as item level 3.
 * Below MIN_KNOWN_SLOTS known slots no number is shown at all. A level the row holds always wins. Display only: nothing
 * is stored, and Blizzard's own equipped and average item levels are never computed.
 */
export interface FileLevelView {
  /** The character with the files' levels filled in and the computed numbers. */
  character: ArmoryCharacter;
  /** The character as stored, without a ranked item level and Gear Score that cannot be trusted: what a rank or an API may repeat. */
  trusted: ArmoryCharacter;
  /** The slots whose shown level is the game files'. */
  fromFiles: ReadonlySet<string>;
  /**
   * Which shown numbers were computed here, not read from storage; `slots`, how many of the 17 ranked slots have a known
   * level (or are empty); `withheld`, a missing number is not computed because too few slots are known.
   */
  computed: { itemLevel: boolean; gearScore: boolean; slots: number; withheld: boolean };
}

/** The ranked slots, out of 17, that must have a known level before a number is computed. */
export const MIN_KNOWN_SLOTS = 12;
const RANKED = Object.keys(SLOT_BUDGET) as RankedSlot[];

/**
 * The stored numbers of a character whose gear is not fully known are checked before they are shown (#2184). The
 * crawler counted a worn item with no level as an empty slot, so two known items of 60 out of 17 were stored as 7, and
 * a later read without levels kept that 7. With a ranked slot worn and no stored level:
 * - Where enough of the gear worn now is known (stored levels, then the game files'), its own numbers are shown. The
 *   stored ones are trusted, for a rank or an API, only when they are the same; the crawler would store the same ones.
 * - Where too few are known, the stored numbers are kept only when they are not exactly the total that counts those
 *   slots 0, and are at least half of Blizzard's own item level. Otherwise they are not known yet. The row alone cannot
 *   tell a light kit's true 2 from a full kit's wrong 3 once every level is gone, so a number nothing supports is not
 *   shown as fact. Blizzard's number never overrules the gear worn now, as it can be older.
 * A character whose worn items all have a stored level keeps its number, however low.
 */
export function withFileLevels(stored: ArmoryCharacter, fileLevel: (itemId: number) => number | null | undefined): FileLevelView {
  const fromFiles = new Set<string>();
  const equipment = stored.equipment.map((item) => {
    if (item.level != null) return item;
    const level = fileLevel(item.itemId);
    if (level == null || !(level > 0)) return item;
    fromFiles.add(item.slot);
    return { ...item, level };
  });
  const { level, unknown } = rankedLevels(equipment);
  const slots = RANKED.length - unknown.size;
  const known = RANKED.filter((s) => !unknown.has(s));
  const of = (s: RankedSlot) => level.get(s) ?? 0;
  const worn = slots < MIN_KNOWN_SLOTS || level.size === 0 ? null : {
    itemLevel: Math.floor(known.reduce((sum, s) => sum + of(s), 0) / known.length),
    gearScore: Math.floor(known.reduce((sum, s) => sum + SLOT_BUDGET[s] * of(s), 0) / known.reduce((sum, s) => sum + SLOT_BUDGET[s], 0)),
  };
  const setAside = !trustworthy(stored, worn);
  const trusted = setAside ? { ...stored, itemLevel: null, gearScore: null } : stored;
  const filled = fromFiles.size ? { ...trusted, equipment } : trusted;
  const none = { itemLevel: false, gearScore: false, slots: RANKED.length, withheld: false };
  if ((trusted.itemLevel !== null && trusted.gearScore !== null) || equipment.length === 0) return { character: filled, trusted, fromFiles, computed: none };
  if (slots < MIN_KNOWN_SLOTS) return { character: filled, trusted, fromFiles, computed: { ...none, slots, withheld: true } };
  // Computed only where the files filled a level or a wrong total was set aside: a stored null beside stored levels
  // stays not read.
  if (!worn || (fromFiles.size === 0 && !setAside)) return { character: filled, trusted, fromFiles, computed: { ...none, slots, withheld: setAside } };
  const itemLevel = trusted.itemLevel === null, gearScore = trusted.gearScore === null;
  return {
    character: { ...filled, itemLevel: itemLevel ? worn.itemLevel : trusted.itemLevel, gearScore: gearScore ? worn.gearScore : trusted.gearScore },
    trusted,
    fromFiles,
    computed: { itemLevel, gearScore, slots, withheld: false },
  };
}

/** The rule above; `worn` has the numbers of the gear worn now, null when too few of its levels are known. */
function trustworthy(c: ArmoryCharacter, worn: { itemLevel: number; gearScore: number } | null): boolean {
  if (c.itemLevel === null || rankedLevels(c.equipment).unknown.size === 0) return true;
  if (worn) return Math.floor(c.itemLevel) === worn.itemLevel && (c.gearScore === null || Math.floor(c.gearScore) === worn.gearScore);
  const counted0 = gearNumbers(c.equipment.map((i) => ({
    slot: { type: i.slot }, item: { id: i.itemId }, name: "", level: i.level == null ? null : { value: i.level },
    quality: { type: "" }, inventory_type: { type: i.inventoryType ?? "" },
  }))).item_level;
  const blizzard = c.equippedItemLevel ?? c.averageItemLevel;
  return c.itemLevel !== counted0 && blizzard !== null && c.itemLevel >= blizzard / 2;
}

/**
 * The same rule without the game files, for the APIs, which never read them (docs/DATA_POLICY.md): a number neither the
 * stored levels nor Blizzard's own supports is left out.
 */
export const trustedNumbers = (c: ArmoryCharacter): ArmoryCharacter => withFileLevels(c, () => null).trusted;

/** What a page says beside numbers it computed, and in place of numbers it withheld; null where there is nothing to say. */
export function numberNotes(c: ArmoryCharacter, computed: FileLevelView["computed"] | undefined): { made: string | null; withheld: string | null } {
  const made = [computed?.itemLevel && "Ranked item level", computed?.gearScore && "Gear Score"].filter(Boolean);
  return {
    made: made.length > 0 ? `${made.join(" and ")} ${made.length > 1 ? "are" : "is"} computed on this page from the game files' item levels, as Blizzard's armory no longer sends them: computed from ${computed!.slots} of 17 slots, leaving out items with no known level; not ranked until a read stores them.` : null,
    withheld: !computed?.withheld || c.itemLevel !== null ? null
      : computed.slots >= MIN_KNOWN_SLOTS ? "No worn item has a known level yet, so there is no Ranked item level or Gear Score: Blizzard's armory no longer sends item levels and the game files lack some items."
        : `Item levels are known for ${computed.slots} of 17 slots: Ranked item level and Gear Score need at least ${MIN_KNOWN_SLOTS}, as Blizzard's armory no longer sends item levels and the game files lack some items.`,
  };
}

/** The ranked slots' levels, and the ranked slots worn with no level; a two-hander fills the off hand, as in the crawler. */
function rankedLevels(equipment: readonly ArmoryItem[]) {
  const level = new Map<RankedSlot, number>(), unknown = new Set<RankedSlot>();
  for (const item of equipment) {
    const slot = RANKED_SLOT[item.slot];
    if (!slot) continue;
    const twoHand = item.slot === "MAIN_HAND" && item.inventoryType === "TWOHWEAPON";
    if (item.level == null) {
      unknown.add(slot);
      if (twoHand) unknown.add("SecondaryHandSlot");
    } else {
      level.set(slot, item.level);
      if (twoHand && !equipment.some((i) => i.slot === "OFF_HAND")) level.set("SecondaryHandSlot", item.level);
    }
  }
  return { level, unknown };
}
