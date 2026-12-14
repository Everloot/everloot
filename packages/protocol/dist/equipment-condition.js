import { z } from "zod";
export const equipmentConditionSlotNames = [
    "Ammo", "Head", "Neck", "Shoulder", "Shirt", "Chest", "Waist", "Legs", "Feet", "Wrist",
    "Hands", "Finger 1", "Finger 2", "Trinket 1", "Trinket 2", "Back", "Main hand", "Off hand", "Ranged", "Tabard",
];
const equipmentConditionSlot = z.object({
    slot: z.number().int().min(0).max(equipmentConditionSlotNames.length - 1),
    itemId: z.number().int().positive().max(2_000_000_000).optional(),
    current: z.number().int().nonnegative().max(2_000_000_000).optional(),
    maximum: z.number().int().positive().max(2_000_000_000).optional(),
}).refine(({ itemId, current, maximum }) => current === undefined && maximum === undefined ||
    itemId !== undefined && current !== undefined && maximum !== undefined && current <= maximum);
/** An addon capture covers each slot exactly once. A missing item ID means observed empty. */
export const equipmentConditionSlots = z.array(equipmentConditionSlot).length(equipmentConditionSlotNames.length)
    .refine((slots) => new Set(slots.map(({ slot }) => slot)).size === equipmentConditionSlotNames.length)
    .transform((slots) => slots.sort((a, b) => a.slot - b.slot));
export const equipmentConditionSnapshot = z.object({
    observedAt: z.number().int().positive().max(4_102_444_800),
    slots: equipmentConditionSlots,
    serverClock: z.literal(true).optional(),
});
