// The gear finder's slots and class key, with no game data, so the Armory profile can offer the finder cheaply.
import { CLASSES } from "@/design/tokens";
import type { ClassSlug } from "@/lib/class-context";

/**
 * The slots the finder covers, by the item taxonomy's slot slug, with the Armory slot it reads and the word for what
 * goes there (`title` starts the heading of a list of them). Armor slots only: each takes one kind of item, and the class proficiencies decide cloth, leather, mail and
 * plate. Neck, rings and trinkets have no armor type, so the game files cannot say which classes wear them (rings and
 * trinkets also fill two slots). Weapons and off-hands are left out: a main hand takes one- or two-handed weapons, and
 * the class data does not say who can hold two.
 */
export const GEAR_SLOTS = {
  head: { armory: "HEAD", noun: "headgear", title: "Head items" },
  shoulder: { armory: "SHOULDER", noun: "shoulder armor", title: "Shoulder items" },
  back: { armory: "BACK", noun: "cloaks", title: "Cloaks" },
  chest: { armory: "CHEST", noun: "chest armor", title: "Chest items" },
  wrist: { armory: "WRIST", noun: "bracers", title: "Bracers" },
  hands: { armory: "HANDS", noun: "gloves", title: "Gloves" },
  waist: { armory: "WAIST", noun: "belts", title: "Belts" },
  legs: { armory: "LEGS", noun: "leg armor", title: "Leg items" },
  feet: { armory: "FEET", noun: "boots", title: "Boots" },
} as const;
export type GearSlot = keyof typeof GEAR_SLOTS;
export const isGearSlot = (slot: string): slot is GearSlot => Object.prototype.hasOwnProperty.call(GEAR_SLOTS, slot);

/** The class key for an Armory class name ("Mage" → "mage"); null for a class the gear data does not list. */
export function classSlugOfName(name: string): ClassSlug | null {
  const slug = name.trim().toLowerCase();
  return (CLASSES as readonly string[]).includes(slug) ? slug as ClassSlug : null;
}

/** The covered slots a character has something equipped in, in GEAR_SLOTS order. */
export function wornGearSlots<T extends { slot: string }>(equipment: readonly T[]): [GearSlot, T][] {
  return (Object.keys(GEAR_SLOTS) as GearSlot[]).flatMap((slot) => {
    const item = equipment.find((e) => e.slot === GEAR_SLOTS[slot].armory);
    return item ? [[slot, item] as [GearSlot, T]] : [];
  });
}
