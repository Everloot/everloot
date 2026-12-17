import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { open, realpath } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { z } from "zod";
import { savedInventory } from "../../../companion/src/inventory-sender";
import { inventoryItemId, itemStock, stockLocation } from "../../../web/src/lib/character-inventory-contract";
import { parseEverlootTable } from "../../../web/src/lib/sv-parse";

const MAX_SAVE_BYTES = 32 * 1024 * 1024;
const record = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const normalized = (value: unknown) => typeof value === "string" ? value.trim().normalize("NFC").toLowerCase() : "";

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
    const db = parseEverlootTable(buffer.toString("utf8", 0, bytes), checked);
    if (checked.extra || typeof db.installId !== "string" || !db.installId || typeof db.version !== "string") throw new Error("Unreadable Everloot save.");
    return db;
  } finally { await file.close(); }
}

export async function openCharacterInventory(save: string, name: string, realm: string) {
  if (!isAbsolute(save) || basename(save).toLowerCase() !== "everloot.lua" || !normalized(name) || !normalized(realm)) {
    throw new Error("Use an absolute Everloot.lua path and the exact character name and realm.");
  }
  const path = await realpath(save);
  const db = await loadSave(path);
  const { installId } = db;
  const matches = (value: unknown) => {
    const row = record(value);
    return normalized(row?.name) === normalized(name) && normalized(row?.realm) === normalized(realm);
  };
  const owners = Object.entries(record(db.roster) ?? {}).filter(([key, row]) => /^[0-9a-f]{8}$/.test(key) && matches(row));
  if (owners.length !== 1) throw new Error("Choose one character found exactly once in the selected Everloot save.");
  const [key] = owners[0];
  return async () => {
    try {
      const next = await loadSave(path);
      if (next.installId !== installId || !matches(record(next.roster)?.[key]) || next.inventoryCapture !== true) return null;
      return savedInventory(record(next.inventory)?.[key]);
    } catch { return null; }
  };
}

export async function createCharacterMcp(save: string, name: string, realm: string) {
  const inventory = await openCharacterInventory(save, name, realm);
  const server = new McpServer({ name: "everloot-character", version: "1.0.0" });
  server.registerTool("my_item_stock", {
    title: "Saved item count",
    description: "Check one item ID against the approved character's last saved bag and bank captures. A missing location is unknown. Use the dates before assuming current stock.",
    inputSchema: z.strictObject({ itemId: inventoryItemId }),
    outputSchema: { itemId: inventoryItemId, source: z.literal("addon"), available: z.boolean(),
      stock: z.strictObject({ bags: stockLocation, bank: stockLocation }) },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ itemId }) => {
    const locations = await inventory();
    const result = { itemId, source: "addon" as const, available: locations !== null, stock: itemStock(locations ?? [], itemId) };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });
  return server;
}
