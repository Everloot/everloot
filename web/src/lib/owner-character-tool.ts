import type { McpToolDef } from "@everloot/protocol";
import type { ExtraTool } from "@kb/mcp-server";
import { z } from "zod";
import { hashKey, KEY_PATTERN, presentedKey } from "./api-keys";
import { loadOwnerCombatHistory } from "./character-combat-history-store";
import { loadOwnerInventory } from "./character-inventory-store";
import { inventoryItemId, itemStock } from "./character-inventory-contract";
import { fail, linkSession, listLinks, NO_STORE } from "./character-links-store";
import { admit } from "./data-guard";
import { loadOwnerCharacterDetails } from "./owner-character-details";
import { privateSyncOn } from "./private-sync";
import { validId } from "./saved-builds";
import { authQuery } from "./supabase/server";

export const OWNER_CHARACTER_SCOPE = "read:characters";
const TOOL = "my_character_details";
const DENIED = "Use a live key with the Read my linked characters permission.";
const sections = z.enum(["details", "progression", "inventory", "combat-history", "sources"]);
const toolArgs = {
  linkId: z.string().refine(validId).optional().describe("UUID from your list of linked characters. Omit to list."),
  section: sections.optional().describe("One section to read for that character. Defaults to details."),
  itemId: inventoryItemId.optional().describe("For a selected character's inventory section, count only this item in each saved location."),
};
const input = z.strictObject(toolArgs).refine(({ linkId, section, itemId }) => itemId === undefined || !!linkId && section === "inventory");

export const ownerCharacterToolsOn = () => privateSyncOn() && process.env.EVERLOOT_OWNER_CHARACTER_TOOLS === "1";

const def: McpToolDef = {
  title: "My linked character details",
  description: "List your linked WoW: Forever characters or read a selected character's details, progression, inventory, recent private combat and PvP history, or source timestamps. Use the sources section to check recency and available data. Requires the Read my linked characters permission.",
  inputSchema: toolArgs,
  // Every top-level key a section can answer with (readCharacterTool), so clients get the structured content.
  outputSchema: Object.fromEntries(["characters", "linkId", "source", "itemId", "stock", "inventory", "combatHistory", "character",
    "sources", "details", "progression", "blizzardCredit"].map((key) => [key, z.unknown().optional()])),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

export async function ownerCharacterKey(token: string | null): Promise<string | Response> {
  if (!token || !KEY_PATTERN.test(token)) return fail(401, DENIED, { "WWW-Authenticate": "Bearer" });
  const [key] = await authQuery<Array<{ user_id: string; scopes: string[]; expires_at: string | null }>>(
    `api_keys?select=user_id,scopes,expires_at&token_hash=eq.${hashKey(token)}&revoked_at=is.null&limit=1`,
  );
  if (!key || (key.expires_at !== null && !(Date.parse(key.expires_at) > Date.now()))) {
    return fail(401, DENIED, { "WWW-Authenticate": 'Bearer error="invalid_token"' });
  }
  return key.scopes.includes(OWNER_CHARACTER_SCOPE) ? key.user_id : fail(403, DENIED);
}

export async function readCharacterTool(userId: string, args: z.infer<typeof input>) {
  if (!args.linkId) {
    const links = await listLinks(userId);
    return { characters: links.filter(({ status }) => status === "linked").map(({ id, name, realm, class: characterClass, level }) =>
      ({ id, name, realm, class: characterClass, level })) };
  }
  if (args.section === "inventory") {
    const inventory = await loadOwnerInventory(userId, args.linkId);
    const itemId = args.itemId;
    if (itemId !== undefined) {
      if (!inventory?.grantedAt) return null;
      return { linkId: args.linkId, source: "addon", itemId, stock: itemStock(inventory.locations, itemId) };
    }
    return inventory ? { linkId: args.linkId, source: "addon", inventory } : null;
  }
  if (args.section === "combat-history") {
    const history = await loadOwnerCombatHistory(userId, args.linkId);
    return history ? { linkId: args.linkId, combatHistory: history } : null;
  }
  const result = await loadOwnerCharacterDetails(userId, args.linkId);
  if (!result) return null;
  if (args.section === "sources") {
    const [inventory, combat] = await Promise.allSettled([loadOwnerInventory(userId, args.linkId), loadOwnerCombatHistory(userId, args.linkId)]);
    const stock = inventory.status === "fulfilled" && inventory.value?.grantedAt ? inventory.value.locations : [];
    const history = combat.status === "fulfilled" ? combat.value : null;
    const { details, progression, character } = result;
    return { character, sources: {
      armoryFetchedAt: details.armory?.capturedAt ?? null,
      equipmentCheckedAt: details.equipmentCondition?.capturedAt ?? null,
      lockoutsCheckedAt: progression.lockouts?.capturedAt ?? null,
      bagsCheckedAt: stock.find(({ location }) => location === "bags")?.capturedAt ?? null,
      bankCheckedAt: stock.find(({ location }) => location === "bank")?.capturedAt ?? null,
      latestCombatAt: history?.entries[0]?.observedAt ?? null,
    } };
  }
  const credit = { blizzardCredit: "Data from Blizzard Entertainment" };
  return args.section === "progression"
    ? { character: result.character, progression: result.progression, ...(result.progression.armory ? credit : {}) }
    : { character: result.character, details: result.details, ...(result.details.armory ? credit : {}) };
}

export async function ownerCharacterRoute(req: Request) {
  if (!ownerCharacterToolsOn()) return fail(404, "Not found");
  try {
    const keyed = req.headers.has("authorization");
    const account = keyed ? await ownerCharacterKey(presentedKey(req)) : await linkSession();
    if (account instanceof Response) return account;
    if (keyed) {
      const admitted = await admit(req, "mcp");
      if (admitted instanceof Response) return admitted;
    }
    const query = Object.fromEntries(new URL(req.url).searchParams);
    const args = input.safeParse(query.itemId === undefined ? query : {
      ...query, itemId: /^[1-9]\d{0,9}$/.test(query.itemId) ? Number(query.itemId) : NaN,
    });
    if (!args.success) return fail(400, "Choose a valid linkId and section. An itemId requires a linked character and the inventory section.");
    const result = await readCharacterTool(account, args.data);
    return result === null ? fail(404, "Not found") : Response.json(result, { headers: NO_STORE });
  } catch {
    return fail(503, "Character details unavailable. Try again later.");
  }
}

export async function ownerCharacterMcpTools(req: Request, body: string): Promise<ExtraTool[]> {
  if (!ownerCharacterToolsOn()) return [];
  let messages: unknown;
  try { messages = JSON.parse(body); } catch { return []; }
  const requests = (Array.isArray(messages) ? messages : [messages]) as Array<{ method?: unknown; params?: { name?: unknown } } | null>;
  const relevant = requests.some((msg) => msg?.method === "tools/list" || (msg?.method === "tools/call" && msg.params?.name === TOOL));
  const token = presentedKey(req);
  if (!relevant || !token) return [];
  const owner = await ownerCharacterKey(token).catch(() => null);
  if (!owner || owner instanceof Response) return [];
  return [{
    name: TOOL, def,
    handler: async (args) => {
      const parsed = input.safeParse(args);
      if (!parsed.success) throw new Error("Choose a valid linkId and section. An itemId requires a linked character and the inventory section.");
      const result = await readCharacterTool(owner, parsed.data);
      if (!result) throw new Error("No matching linked character or section.");
      return { text: JSON.stringify(result), structured: result };
    },
  }];
}
