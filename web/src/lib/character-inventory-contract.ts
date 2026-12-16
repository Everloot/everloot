import { validPlayerName } from "@everloot/protocol";
import { z } from "zod";

const timestamp = z.string().datetime({ offset: true });
const location = z.enum(["bags", "bank"]);
const item = z.strictObject({
  itemId: z.number().int().positive().max(2_000_000_000),
  count: z.number().int().positive().max(2_147_483_647),
});

export const locationCapture = z.strictObject({
  location,
  capturedAt: timestamp,
  items: z.array(item).max(1000).refine((items) => new Set(items.map(({ itemId }) => itemId)).size === items.length),
});
export type LocationCapture = z.infer<typeof locationCapture>;
export const inventoryItemId = item.shape.itemId;

export const stockLocation = z.strictObject({ count: z.number().int().nonnegative().max(2_147_483_647), capturedAt: timestamp }).nullable();

/** A valid location capture proves zero for an item absent from that complete list. */
export function itemStock(locations: readonly LocationCapture[], itemId: number) {
  const countAt = (location: LocationCapture["location"]) => {
    const capture = locations.find((entry) => entry.location === location);
    return capture ? { count: capture.items.find((item) => item.itemId === itemId)?.count ?? 0, capturedAt: capture.capturedAt } : null;
  };
  return { bags: countAt("bags"), bank: countAt("bank") };
}

const identity = z.strictObject({
  name: z.string().refine(validPlayerName),
  realm: z.string().trim().min(2).max(40),
  installId: z.string().min(8).max(64),
  characterKey: z.string().regex(/^[0-9a-f]{8}$/),
});
const grant = identity.extend({
  grantedAt: timestamp,
  locations: z.array(locationCapture).min(1).max(2),
}).refine(({ grantedAt, locations }) =>
  new Set(locations.map((capture) => capture.location)).size === locations.length
  && locations.every((capture) => Date.parse(capture.capturedAt) >= Date.parse(grantedAt)),
);
export const inventoryRequest = z.union([identity, grant]);
export type InventoryRequest = z.infer<typeof inventoryRequest>;

export const ownerInventory = z.strictObject({
  grantedAt: timestamp.nullable(),
  locations: z.array(locationCapture).max(2),
});
export type OwnerInventory = z.infer<typeof ownerInventory>;
