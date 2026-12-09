import { z } from "zod";
import { completionRef, linkRealmKey } from "./character-links";
import { inventoryRequest, ownerInventory, type InventoryRequest, type OwnerInventory } from "./character-inventory-contract";
import { rulesetOf } from "./player-pages";
import { privateSyncOn } from "./private-sync";
import { authQuery } from "./supabase/server";

export { inventoryRequest };

export const inventoryOn = () => privateSyncOn() && process.env.EVERLOOT_CHARACTER_INVENTORY === "1";

const outcome = z.enum(["stored", "duplicate", "older"]);
const exchangeAnswer = z.strictObject({
  grantedAt: z.string().datetime({ offset: true }).nullable(),
  outcomes: z.strictObject({ bags: outcome.optional(), bank: outcome.optional() }).optional(),
});

export async function exchangeCharacterInventory(userId: string, request: InventoryRequest, secret: string) {
  const capture = "locations" in request ? request : null;
  const result = await authQuery<unknown>("rpc/exchange_character_inventory", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: userId,
      p_ruleset: rulesetOf(linkRealmKey(request.realm)),
      p_realm: request.realm,
      p_name: request.name,
      p_completion_ref: completionRef(request.installId, request.characterKey, secret),
      p_granted_at: capture?.grantedAt ?? null,
      p_locations: capture?.locations ?? null,
    }),
  });
  return exchangeAnswer.parse(result);
}

export async function loadOwnerInventory(userId: string, linkId: string): Promise<OwnerInventory | null> {
  if (!inventoryOn()) return null;
  const result = await authQuery<unknown>("rpc/own_character_inventory", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId, p_link_id: linkId }),
  });
  return result === null ? null : ownerInventory.parse(result);
}

export async function changeInventoryConsent(userId: string, linkId: string, granted: boolean) {
  const result = await authQuery<unknown>("rpc/set_character_inventory_consent", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId, p_link_id: linkId, p_granted: granted }),
  });
  return z.enum(["done", "not_found", "frozen"]).parse(result);
}
