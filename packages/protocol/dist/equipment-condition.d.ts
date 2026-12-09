import { z } from "zod";
export declare const equipmentConditionSlotNames: readonly ["Ammo", "Head", "Neck", "Shoulder", "Shirt", "Chest", "Waist", "Legs", "Feet", "Wrist", "Hands", "Finger 1", "Finger 2", "Trinket 1", "Trinket 2", "Back", "Main hand", "Off hand", "Ranged", "Tabard"];
/** An addon capture covers each slot exactly once. A missing item ID means observed empty. */
export declare const equipmentConditionSlots: z.ZodPipe<z.ZodArray<z.ZodObject<{
    slot: z.ZodNumber;
    itemId: z.ZodOptional<z.ZodNumber>;
    current: z.ZodOptional<z.ZodNumber>;
    maximum: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>>, z.ZodTransform<{
    slot: number;
    itemId?: number | undefined;
    current?: number | undefined;
    maximum?: number | undefined;
}[], {
    slot: number;
    itemId?: number | undefined;
    current?: number | undefined;
    maximum?: number | undefined;
}[]>>;
export declare const equipmentConditionSnapshot: z.ZodObject<{
    observedAt: z.ZodNumber;
    slots: z.ZodPipe<z.ZodArray<z.ZodObject<{
        slot: z.ZodNumber;
        itemId: z.ZodOptional<z.ZodNumber>;
        current: z.ZodOptional<z.ZodNumber>;
        maximum: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>, z.ZodTransform<{
        slot: number;
        itemId?: number | undefined;
        current?: number | undefined;
        maximum?: number | undefined;
    }[], {
        slot: number;
        itemId?: number | undefined;
        current?: number | undefined;
        maximum?: number | undefined;
    }[]>>;
    serverClock: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
