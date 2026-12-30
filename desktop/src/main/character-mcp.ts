import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { existsSync } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { z } from "zod";
import { savedInventory } from "../../../companion/src/inventory-sender";
import { inventoryItemId, itemStock, stockLocation } from "../../../web/src/lib/character-inventory-contract";
import { parseEverlootLua, parseEverlootTable } from "../../../web/src/lib/sv-parse";
import { characterActivityIn } from "./character-activity";
import { learnedCraftsIn, vendorQuoteIn } from "./character-crafting";
import { charactersAt, collectCharacters } from "./characters";
import { ADVICE_LIMIT, craftOrSell, localSellAdvice } from "./local-market-advice";
import { readPricesFile } from "./market";

/**
 * The local stdio MCP connector: one approved character from one account's Everloot.lua, and only the parts the player
 * turned on with its flags. Every call rereads the save, so a part the player stops capturing stops being answered.
 * Nothing leaves this computer except what the MCP client asks for and relays under its own settings.
 */
const MAX_SAVE_BYTES = 32 * 1024 * 1024;
const record = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const normalized = (value: unknown) => typeof value === "string" ? value.trim().normalize("NFC").toLowerCase() : "";
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const UNMATCHED = "The approved save no longer holds this character. Check the Everloot.lua path, the name and the realm.";
const CAPTURE_OFF = "Local inventory snapshots are off in game, so bags and bank are unknown. Turn them on, open the bank, then /reload.";

/** Which parts the player approved on the command line. */
export interface ConnectorParts { character: boolean; inventory: boolean }
export interface ConnectorOptions {
  parts?: ConnectorParts;
  /** The game's Interface/AddOns folder, for the prices file; found from the save path when omitted. */
  addonsDir?: string | null;
  now?: () => Date;
}

async function loadSave(path: string) {
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > MAX_SAVE_BYTES) throw new Error("Unreadable Everloot save.");
    const buffer = Buffer.alloc(stat.size + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const read = await file.read(buffer, bytes, buffer.length - bytes, bytes);
      if (!read.bytesRead) break;
      bytes += read.bytesRead;
    }
    const after = await file.stat();
    if (bytes !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw new Error("The save is being written.");
    const checked = { extra: null as string | null };
    const text = buffer.toString("utf8", 0, bytes);
    const db = parseEverlootTable(text, checked);
    if (checked.extra || typeof db.installId !== "string" || !db.installId || typeof db.version !== "string") throw new Error("Unreadable Everloot save.");
    return { db, text };
  } finally { await file.close(); }
}

/** <product>/WTF/Account/<account>/SavedVariables/Everloot.lua sits four folders below the product folder. */
export function addonsDirFor(save: string): string | null {
  const dir = join(dirname(save), "..", "..", "..", "..", "Interface", "AddOns");
  return existsSync(dir) ? dir : null;
}

/**
 * Opens the save for one character found exactly once in its roster. The reader returns the parsed save and that
 * character's roster key, or null when the save is unreadable, belongs to another install or no longer names it.
 */
export async function openCharacterSave(save: string, name: string, realm: string) {
  if (!isAbsolute(save) || basename(save).toLowerCase() !== "everloot.lua" || !normalized(name) || !normalized(realm)) {
    throw new Error("Use an absolute Everloot.lua path and the exact character name and realm.");
  }
  const path = await realpath(save);
  const { db } = await loadSave(path);
  const { installId } = db;
  const matches = (value: unknown) => {
    const row = record(value);
    return normalized(row?.name) === normalized(name) && normalized(row?.realm) === normalized(realm);
  };
  const owners = Object.entries(record(db.roster) ?? {}).filter(([key, row]) => /^[0-9a-f]{8}$/.test(key) && matches(row));
  if (owners.length !== 1) throw new Error("Choose one character found exactly once in the selected Everloot save.");
  const [key] = owners[0];
  return {
    path,
    read: async () => {
      try {
        const next = await loadSave(path);
        const row = record(record(next.db.roster)?.[key]);
        if (next.db.installId !== installId || !matches(row)) return null;
        return { ...next, key, name: String(row!.name).trim(), realm: String(row!.realm).trim() };
      } catch { return null; }
    },
  };
}

/** The approved character's saved bags and bank, or null while capture is off or the save no longer matches. */
export async function openCharacterInventory(save: string, name: string, realm: string) {
  const { read } = await openCharacterSave(save, name, realm);
  return async () => {
    const saved = await read();
    return saved && saved.db.inventoryCapture === true ? savedInventory(record(saved.db.inventory)?.[saved.key]) : null;
  };
}

const part = () => z.unknown().optional();
const named = { character: z.strictObject({ name: z.string(), realm: z.string() }) };
const answerOf = (structured: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: JSON.stringify(structured) }], structuredContent: structured });

export async function createCharacterMcp(save: string, name: string, realm: string, options: ConnectorOptions = {}) {
  const parts = options.parts ?? { character: false, inventory: true };
  if (!parts.character && !parts.inventory) throw new Error("Approve at least one part: --allow-character or --allow-inventory.");
  const now = options.now ?? (() => new Date());
  const opened = await openCharacterSave(save, name, realm);
  const addonsDir = options.addonsDir === undefined ? addonsDirFor(opened.path) : options.addonsDir;
  const prices = () => (addonsDir ? readPricesFile(addonsDir) : null);
  const server = new McpServer({ name: "everloot-character", version: "1.1.0" });

  // Each answer starts by naming the character, so a client never reports one character's data as another's.
  const withSave = async <T extends Record<string, unknown>>(build: (saved: NonNullable<Awaited<ReturnType<typeof opened.read>>>) => T | Promise<T>) => {
    const saved = await opened.read();
    if (!saved) throw new Error(UNMATCHED);
    return answerOf({ character: { name: saved.name, realm: saved.realm }, ...await build(saved) });
  };
  const stockOf = (saved: { db: Record<string, unknown>; key: string }) =>
    saved.db.inventoryCapture === true ? savedInventory(record(saved.db.inventory)?.[saved.key]) : null;
  const characterRow = (saved: { db: Record<string, unknown>; text: string; key: string }) => {
    const { ledger, roster, inventory, inventoryCapture } = saved.db;
    const info = charactersAt(collectCharacters(parseEverlootLua(saved.text).records, { ledger, roster, inventory, inventoryCapture }), now().getTime());
    return info.characters.find(({ id }) => id === `key:${saved.key}`) ?? null;
  };
  const factionOf = (saved: Parameters<typeof characterRow>[0]) => characterRow(saved)?.details?.faction ?? null;

  if (parts.inventory) {
    server.registerTool("my_item_stock", {
      title: "Saved item count",
      description: "Check one item ID against the approved character's last saved bag and bank captures. A missing location is unknown. Use the dates before assuming current stock.",
      inputSchema: z.strictObject({ itemId: inventoryItemId }),
      outputSchema: { itemId: inventoryItemId, source: z.literal("addon"), available: z.boolean(),
        stock: z.strictObject({ bags: stockLocation, bank: stockLocation }) },
      annotations: READ_ONLY,
    }, async ({ itemId }) => {
      const saved = await opened.read();
      const locations = saved ? stockOf(saved) : null;
      return answerOf({ itemId, source: "addon" as const, available: locations !== null, stock: itemStock(locations ?? [], itemId) });
    });

    server.registerTool("my_inventory", {
      title: "My bags and bank",
      description: "Read the approved character's saved bag and bank contents as item IDs and counts, each location with its capture time, or count one item. A location never captured is unknown, not empty; an item absent from a captured location has a count of 0.",
      inputSchema: z.strictObject({ itemId: inventoryItemId.optional().describe("Count only this item ID. Omit for the full saved contents.") }),
      outputSchema: { ...named, available: z.boolean(), reason: z.string().optional(), itemId: inventoryItemId.optional(),
        stock: part(), locations: part(), notCaptured: part() },
      annotations: READ_ONLY,
    }, async ({ itemId }) => withSave((saved) => {
      const locations = stockOf(saved);
      if (!locations) return { available: false, reason: CAPTURE_OFF };
      if (itemId !== undefined) return { available: true, itemId, stock: itemStock(locations, itemId) };
      const captured = new Set(locations.map(({ location }) => location));
      return { available: true, locations, notCaptured: (["bags", "bank"] as const).filter((location) => !captured.has(location)) };
    }));

    server.registerTool("my_sell_advice", {
      title: "What should I sell",
      description: "Rank the approved character's saved bags and bank by market value on its realm, in the auction houses it can sell in (its faction's and the neutral one), from the Everloot prices file on this computer: count, best house and per-unit value in copper, and each house's scan day, reporters and units listed. Values are before the auction house cut and are not a promise of a sale. Items with no value are counted under unpriced, never valued as zero.",
      inputSchema: z.strictObject({
        place: z.enum(["bags", "bank", "both"]).optional().describe("Which saved location to value. Defaults to both."),
        limit: z.number().int().min(1).max(ADVICE_LIMIT).optional().describe(`How many items to list, highest value first. Defaults to 20, at most ${ADVICE_LIMIT}.`),
      }),
      outputSchema: { ...named, available: z.boolean(), reason: z.string().optional(), connected: z.boolean().optional(), market: part(),
        capturedAt: part(), items: part(), totals: part(), unpriced: part(), notes: z.array(z.string()).optional() },
      annotations: READ_ONLY,
    }, async ({ place = "both", limit = 20 }) => withSave((saved) => {
      const locations = stockOf(saved);
      if (!locations) return { available: false, reason: CAPTURE_OFF };
      return { available: true, ...localSellAdvice({ locations, prices: prices(), realm: saved.realm, faction: factionOf(saved), place, limit, now: now() }) };
    }));
  }

  if (parts.character) {
    server.registerTool("my_character", {
      title: "My character",
      description: "Read the approved character's sheet from its Everloot save on this computer: level, class, race, faction, experience, stats, item level, professions, gear condition and saved gold (details); titles, raid lockouts, active quests and Onyxia readiness (progression); gold over 30 days, paid auction receipts and active listings (gold); or when each part was captured (sources). A missing part was never captured, not zero.",
      inputSchema: z.strictObject({ section: z.enum(["details", "progression", "gold", "sources"]).optional().describe("Defaults to details.") }),
      outputSchema: { ...named, section: z.string(), available: z.boolean(), reason: z.string().optional(), details: part(), progression: part(),
        gold: part(), sources: part() },
      annotations: READ_ONLY,
    }, async ({ section = "details" }) => withSave((saved) => {
      const row = characterRow(saved);
      if (!row) return { section, available: false, reason: "No local details recorded for this character yet. Log in with the addon enabled, then /reload." };
      const activity = characterActivityIn(saved.db).get(saved.key);
      const details = row.details;
      if (section === "progression") {
        return { section, available: true, progression: { ...row.progression, questLog: details?.questLog ?? null, onyxia: details?.onyxia ?? null } };
      }
      if (section === "gold") {
        const since = Math.floor(now().getTime() / 1000) - 7 * 86_400;
        return { section, available: true, gold: {
          copper: row.gold, peakCopper: row.peakGold, week: row.week, days: row.days, moneyEvents: row.receipts,
          auctionSales: (activity?.sales ?? []).filter(({ at }) => at >= since).sort((a, b) => b.at - a.at).slice(0, 50),
          listings: activity?.listings ?? null,
        } };
      }
      if (section === "sources") {
        const stock = parts.inventory ? stockOf(saved) ?? [] : [];
        return { section, available: true, sources: {
          seenAt: details?.seenAt ?? null, statsAt: details?.statsAt ?? null,
          equipmentCheckedAt: details?.equipmentCondition?.capturedAt ?? null, questLogCheckedAt: details?.questLog?.capturedAt ?? null,
          lockoutsCheckedAt: row.progression?.lockoutsCapturedAt ?? null,
          ...(parts.inventory ? {
            bagsCheckedAt: stock.find(({ location }) => location === "bags")?.capturedAt ?? null,
            bankCheckedAt: stock.find(({ location }) => location === "bank")?.capturedAt ?? null,
          } : {}),
        } };
      }
      if (!details) return { section, available: false, reason: "No local details recorded for this character yet. Log in with the addon enabled, then /reload." };
      // Bag and bank summaries belong to the inventory part; quests and Onyxia readiness to progression.
      const { inventory: _inventory, questLog: _questLog, onyxia: _onyxia, ...sheet } = details;
      return { section, available: true, details: {
        ...sheet, ...(parts.inventory ? { inventory: details.inventory } : {}),
        goldCopper: row.gold, peakGoldCopper: row.peakGold, travel: activity?.travel ?? null,
      } };
    }));

    server.registerTool("my_craft_or_sell", {
      title: "Craft or sell",
      description: "For each recipe the approved character has learned, compare crafting and selling the product with selling the materials, at its own faction's auction house after the cut, from the Everloot prices file on this computer. Also gives the profit of buying every material to craft, the player's own paid sales of the product over 30 days, and, when bags and bank are shared, how many crafts the saved stock covers. Unknown values stay unknown, never zero.",
      inputSchema: z.strictObject({
        limit: z.number().int().min(1).max(ADVICE_LIMIT).optional().describe(`How many recipes to list, best first. Defaults to 20, at most ${ADVICE_LIMIT}.`),
      }),
      outputSchema: { ...named, connected: z.boolean(), reason: z.string().optional(), market: part(), recipes: part(), totals: part(),
        notes: z.array(z.string()).optional() },
      annotations: READ_ONLY,
    }, async ({ limit = 20 }) => withSave((saved) => craftOrSell({
      crafts: learnedCraftsIn(saved.db, saved.key),
      stock: parts.inventory ? stockOf(saved) : null,
      sales: characterActivityIn(saved.db).get(saved.key)?.sales ?? [],
      vendor: (itemId) => vendorQuoteIn(saved.db, saved.key, itemId)?.copper ?? null,
      prices: prices(), realm: saved.realm, faction: factionOf(saved), limit, now: now(),
    })));
  }
  return server;
}
