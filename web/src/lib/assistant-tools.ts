import type { McpToolDef } from "@everloot/protocol";
import type { ExtraTool } from "@kb/mcp-server";
import { z } from "zod";
import {
  ASSISTANT_SCOPE, CHARACTER_SCOPE, COMBAT_SCOPE, INVENTORY_SCOPE, hasScope, type AssistantGrant,
} from "./assistant-oauth";
import { decodeCombatHistoryCursor } from "./character-combat-history-contract";
import { combatHistoryOn, loadOwnerCombatHistory } from "./character-combat-history-store";
import { inventoryItemId, itemStock, stockLocation } from "./character-inventory-contract";
import { loadOwnerInventory } from "./character-inventory-store";
import { readCharacterTool } from "./owner-character-tool";
import { SELL_ADVICE_LIMIT, sellAdvice } from "./assistant-sell-advice";
import { uploadStore } from "./upload-store";

/**
 * The approved character's tools on the signed-in assistant connector (/mcp/character), one per part the player
 * approved. Each reads only the grant's own account and character; the public knowledge tools sit beside them.
 */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const UNLINKED = "This character is no longer linked to the Everloot account. Reconnect the assistant in Everloot.";
const SYNC_OFF = "Bag and bank sync is off for this character. The player can turn it on in Everloot settings.";
const COMBAT_OFF = "The player paused combat history for this character. Saved entries stay private until they turn it back on in Everloot.";

const characterArgs = {
  section: z.enum(["details", "progression", "sources"]).optional()
    .describe("details (default): gear, talents, professions, stats, PvP and saved gold. progression: quests, attunements, reputations, achievements, mounts, lockouts, boss kills and scores. sources: when each part was last captured."),
};
const inventoryArgs = { itemId: inventoryItemId.optional().describe("Count only this item ID in bags and bank. Omit for the full saved contents.") };
const stockArgs = { itemId: inventoryItemId };
const sellArgs = {
  place: z.enum(["bags", "bank", "both"]).optional().describe("Which saved location to value. Defaults to both."),
  limit: z.number().int().min(1).max(SELL_ADVICE_LIMIT).optional().describe(`How many items to list, highest value first. Defaults to 20, at most ${SELL_ADVICE_LIMIT}.`),
  realm: z.string().trim().min(2).max(60).optional().describe("A different Forever realm to value on. Omit for the character's own realm."),
};
const combatArgs = { before: z.string().max(200).optional().describe("The next value from a previous page, for older entries.") };

// Output schemas name every top-level key an answer can carry: MCP clients reject structured content with an unlisted
// key, and without a schema the structured content is not sent at all. Nested parts follow the documented contracts.
const part = () => z.unknown().optional();
const named = { character: z.unknown() };
const unavailable = { available: z.boolean(), reason: z.string().optional() };

const characterDef: McpToolDef = {
  title: "My character",
  description: "Read the approved WoW: Forever character's saved sheet from Everloot: gear, talents, professions, stats, PvP and gold (details), quests, attunements, reputations, achievements, mounts, lockouts and boss kills (progression), or capture dates (sources). Every part carries its source and capture time; a missing part was never captured, not zero. Resolve item, quest or zone names with the knowledge tools such as item_page.",
  inputSchema: characterArgs,
  outputSchema: { ...named, details: part(), progression: part(), sources: part(), blizzardCredit: z.string().optional() },
  annotations: READ_ONLY,
};
const inventoryDef: McpToolDef = {
  title: "My bags and bank",
  description: "Read the approved character's saved bag and bank contents as item IDs and counts, each location with its capture time, or count one item. A location never captured is unknown, not empty; an item absent from a captured location has a count of 0. Resolve names with item_page.",
  inputSchema: inventoryArgs,
  outputSchema: { ...named, ...unavailable, itemId: inventoryItemId.optional(), stock: part(), locations: part(), notCaptured: part() },
  annotations: READ_ONLY,
};
const stockDef: McpToolDef = {
  title: "My character’s item count",
  description: "Check dated bag and bank counts for one item ID on the approved WoW: Forever character. An unobserved location is unknown.",
  inputSchema: stockArgs,
  outputSchema: {
    character: z.strictObject({ name: z.string(), realm: z.string() }).nullable(),
    itemId: inventoryItemId, available: z.boolean(), stock: z.strictObject({ bags: stockLocation, bank: stockLocation }),
  },
  annotations: READ_ONLY,
};
const sellDef: McpToolDef = {
  title: "What should I sell",
  description: "Rank the approved character's saved bags and bank by what they are worth on its realm's auction houses: for each item, the count, the best house this character can sell in (its faction's or the neutral one) with the per-unit market value in copper, and each house's public scan day, reporters and units listed. Values are medians of public scan days before the auction house cut, not a promise of a sale, and units listed are not sales. Items with no public value are counted under unpriced, never valued as zero. Resolve names with item_page and history with auction_history.",
  inputSchema: sellArgs,
  outputSchema: {
    ...named, ...unavailable, connected: z.boolean().optional(), market: part(), capturedAt: part(), items: part(), totals: part(),
    unpriced: part(), notes: z.array(z.string()).optional(),
  },
  annotations: READ_ONLY,
};
const combatDef: McpToolDef = {
  title: "My combat and PvP history",
  description: "Read the approved character's recent private combat and PvP entries Everloot saved, newest first, a page at a time. Pass next as before for older entries. Group members' names are not included.",
  inputSchema: combatArgs,
  outputSchema: {
    ...named, available: z.boolean().optional(), reason: z.string().optional(), enabled: z.boolean().optional(), revision: part(),
    acceptAfter: part(), entries: part(), next: part(),
  },
  annotations: READ_ONLY,
};

export function assistantTools(grant: AssistantGrant): ExtraTool[] {
  const { user_id: userId, link_id: linkId, scopes } = grant;
  // Every answer names its character, so an assistant never reports one character's data as another's.
  const character = grant.character_links ? { name: grant.character_links.name, realm: grant.character_links.realm } : null;
  const answer = (result: object) => {
    const named = "character" in result ? result : { character, ...result };
    return { text: JSON.stringify(named), structured: named };
  };
  // A paused combat history stays out of assistants' reach until the player turns it back on, including its last date.
  const combatShared = async () => {
    if (!hasScope(scopes, COMBAT_SCOPE) || !combatHistoryOn()) return false;
    try { return (await loadOwnerCombatHistory(userId, linkId))?.enabled === true; } catch { return false; }
  };
  const tools: ExtraTool[] = [];
  if (hasScope(scopes, CHARACTER_SCOPE)) tools.push({
    name: "my_character", def: characterDef, strict: true,
    handler: async (args) => {
      const { section = "details" } = z.strictObject(characterArgs).parse(args ?? {});
      const result = await readCharacterTool(userId, { linkId, section });
      if (!result) throw new Error(UNLINKED);
      if ("sources" in result && result.sources) {
        // Capture dates of parts this grant cannot read stay out, so the sheet does not reveal them.
        const { bagsCheckedAt, bankCheckedAt, latestCombatAt, ...sources } = result.sources;
        return answer({ ...result, sources: {
          ...sources,
          ...(hasScope(scopes, INVENTORY_SCOPE) ? { bagsCheckedAt, bankCheckedAt } : {}),
          ...(await combatShared() ? { latestCombatAt } : {}),
        } });
      }
      return answer(result);
    },
  });
  if (hasScope(scopes, INVENTORY_SCOPE)) tools.push({
    name: "my_inventory", def: inventoryDef, strict: true,
    handler: async (args) => {
      const { itemId } = z.strictObject(inventoryArgs).parse(args ?? {});
      const inventory = await loadOwnerInventory(userId, linkId);
      if (!inventory?.grantedAt) return answer({ available: false, reason: SYNC_OFF });
      if (itemId !== undefined) return answer({ available: true, itemId, stock: itemStock(inventory.locations, itemId) });
      const captured = new Set(inventory.locations.map(({ location }) => location));
      return answer({
        available: true,
        locations: inventory.locations,
        notCaptured: (["bags", "bank"] as const).filter((location) => !captured.has(location)),
      });
    },
  });
  if (hasScope(scopes, INVENTORY_SCOPE)) tools.push({
    name: "my_sell_advice", def: sellDef, strict: true,
    handler: async (args) => {
      const { place = "both", limit = 20, realm } = z.strictObject(sellArgs).parse(args ?? {});
      const inventory = await loadOwnerInventory(userId, linkId);
      if (!inventory?.grantedAt) return answer({ available: false, reason: SYNC_OFF });
      const loaded = await uploadStore.loadMarket().catch(() => null);
      return answer({ available: true, ...sellAdvice({
        locations: inventory.locations, market: loaded?.state ? { state: loaded.state, dataAsOf: loaded.dataAsOf ?? null } : null,
        realm: realm ?? grant.character_links?.realm ?? "", faction: grant.character_links?.faction ?? null,
        place, limit, now: new Date(),
      }) });
    },
  });
  if (hasScope(scopes, ASSISTANT_SCOPE)) tools.push({
    name: "my_item_stock", def: stockDef, strict: true,
    handler: async (args) => {
      const { itemId } = z.strictObject(stockArgs).parse(args ?? {});
      const inventory = await loadOwnerInventory(userId, linkId);
      return answer({ itemId, available: Boolean(inventory?.grantedAt), stock: itemStock(inventory?.grantedAt ? inventory.locations : [], itemId) });
    },
  });
  if (hasScope(scopes, COMBAT_SCOPE) && combatHistoryOn()) tools.push({
    name: "my_combat_history", def: combatDef, strict: true,
    handler: async (args) => {
      const { before } = z.strictObject(combatArgs).parse(args ?? {});
      const cursor = before === undefined ? undefined : decodeCombatHistoryCursor(before);
      if (cursor === null) throw new Error("Pass the next value from the previous page as before.");
      const history = await loadOwnerCombatHistory(userId, linkId, cursor);
      if (!history) throw new Error(UNLINKED);
      if (!history.enabled) return answer({ available: false, reason: COMBAT_OFF });
      return answer(history);
    },
  });
  return tools;
}
