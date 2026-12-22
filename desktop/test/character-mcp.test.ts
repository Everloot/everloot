import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createCharacterMcp, type ConnectorParts } from "../src/main/character-mcp";

const capture = (install = "test-install", enabled = true, sameName = false) => `EverlootDB = {
  version = "0.3.46", installId = "${install}", records = {}, inventoryCapture = ${enabled},
  roster = { ["11111111"] = { name = "Aly", realm = "Forever" },
    ["22222222"] = { name = "${sameName ? "Aly" : "Alt"}", realm = "Forever" } },
  inventory = {
    ["11111111"] = { bags = { complete = true, observedAt = 1797364800, items = { [2589] = 5, [2672] = 14 } },
      mail = { complete = true, observedAt = 1797364800, items = { [2589] = 99 } } },
    ["22222222"] = { bags = { complete = true, observedAt = 1797364800, items = { [2589] = 57 } } },
  },
}`;

test("the local stdio connector scopes each answer to one approved roster row and one item", async () => {
  const dir = await mkdtemp(join(tmpdir(), "everloot-mcp-"));
  const save = join(dir, "Everloot.lua");
  const client = new Client({ name: "contract-test", version: "1.0.0" });
  try {
    await writeFile(save, capture("test-install", true, true));
    await expect(createCharacterMcp(save, "Aly", "Forever")).rejects.toThrow("exactly once");
    await writeFile(save, capture());
    const server = await createCharacterMcp(save, "Aly", "Forever");
    const [caller, reader] = InMemoryTransport.createLinkedPair();
    await server.connect(reader);
    await client.connect(caller);
    const { tools } = await client.listTools();
    // Without --allow-character only the bag and bank tools exist, as before plus the full list and sell advice.
    expect(tools.map(({ name }) => name)).toEqual(["my_item_stock", "my_inventory", "my_sell_advice"]);
    const ask = (itemId: number, extra?: object) => client.callTool({ name: "my_item_stock", arguments: { itemId, ...extra } });
    const stock = await ask(2589);
    expect(stock.structuredContent).toEqual({
      itemId: 2589, source: "addon", available: true,
      stock: { bags: { count: 5, capturedAt: new Date(1797364800000).toISOString() }, bank: null },
    });
    expect((await ask(765)).structuredContent).toMatchObject({ stock: { bags: { count: 0 } } });
    expect(await ask(2_000_000_001)).toMatchObject({ isError: true });
    expect(await ask(2589, { character: "Alt" })).toMatchObject({ isError: true });
    await writeFile(save, capture("test-install", false));
    expect((await ask(2589)).structuredContent).toMatchObject({ available: false, stock: { bags: null, bank: null } });
    await writeFile(save, capture("other-install"));
    expect((await ask(2589)).structuredContent).toMatchObject({ available: false });
    await writeFile(save, `${capture()} EverlootDB = {}`);
    expect((await ask(2589)).structuredContent).toMatchObject({ available: false });
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

// Capture times as the addon saves them (seconds): a day before NOW, and a day before that.
const NOW = new Date("2026-12-22T12:00:00Z");
const AT = Date.parse("2026-12-21T12:00:00Z") / 1000, YESTERDAY = AT - 86_400;

const fullSave = (faction = "Alliance") => `EverlootDB = {
  version = "0.3.50", installId = "full-install", clientBuild = "1.60.1.71542", inventoryCapture = true,
  records = {
    ["gold_snapshot"] = { { ["character"] = "Aly", ["realm"] = "Forever", ["capturedAt"] = "2026-12-21T10:00:00Z", ["currentCopper"] = 1234567, ["peakCopper"] = 2000000 } },
  },
  roster = {
    ["11111111"] = { name = "Aly", realm = "Forever", className = "Warrior", race = "Human", faction = "${faction}", level = 60,
      lastSeen = ${AT}, statsSeen = ${AT}, stats = { strength = 210, stamina = 180 }, zone = "Stormwind City", bind = "Ironforge",
      professions = { { name = "First Aid", rank = 150, maxRank = 225 } } },
    ["22222222"] = { name = "Alt", realm = "Forever", className = "Mage", faction = "Alliance", level = 20 },
  },
  inventory = {
    ["11111111"] = { bags = { complete = true, observedAt = ${AT}, items = { [2589] = 5, [2672] = 14 } } },
    ["22222222"] = { bags = { complete = true, observedAt = ${AT}, items = { [2589] = 57, [4306] = 40 } } },
  },
  craftingKnown = {
    ["11111111"] = { [129] = { updatedAt = ${AT}, recipes = {
      [3275] = { recipeId = 3275, name = "Linen Bandage", learned = true, itemId = 1251, minimum = 1, maximum = 1, reagents = { { itemId = 2589, count = 1 } } },
      [3276] = { recipeId = 3276, name = "Heavy Linen Bandage", learned = true, itemId = 2581, minimum = 1, maximum = 1, reagents = { { itemId = 2589, count = 2 } } },
      [7928] = { recipeId = 7928, name = "Silk Bandage", learned = true, itemId = 6450, minimum = 1, maximum = 1, reagents = { { itemId = 4306, count = 1 } } },
    } } },
    ["22222222"] = { [185] = { updatedAt = ${AT}, recipes = {
      [2540] = { recipeId = 2540, name = "Roasted Boar Meat", learned = true, itemId = 2681, minimum = 1, maximum = 1, reagents = { { itemId = 769, count = 1 } } },
    } } },
  },
  vendorUnitPrices = { ["11111111"] = { [2589] = { build = "1.60.1.71542", copper = 50, at = ${AT} } } },
  ledger = { sales = {
    { key = "11111111", itemId = 1251, status = "paid", count = 2, total = 900, at = ${YESTERDAY} },
    { key = "22222222", itemId = 2681, status = "paid", count = 9, total = 9000, at = ${YESTERDAY} },
  } },
}`;
// itemId,market,min,historical,quantity,day,reporters
const pricesFile = `EverlootPricesDB = {
  ["forever|alliance"] = { ["dataAsOf"] = "2026-12-21T09:00:00Z", ["data"] = "2589,100,90,100,400,2026-12-21,4;1251,500,480,500,30,2026-12-21,3;2581,150,140,150,20,2026-12-21,3;6450,900,850,900,10,2026-12-21,3" },
  ["forever|neutral"] = { ["dataAsOf"] = "2026-12-21T09:00:00Z", ["data"] = "2589,120,110,120,50,2026-12-21,2" },
  ["forever|horde"] = { ["dataAsOf"] = "2026-12-21T09:00:00Z", ["data"] = "2589,300,290,300,80,2026-12-21,2;2672,999,990,999,9,2026-12-21,2" },
}`;

/** A product folder laid out as the game does, so the connector finds the prices file from the save path. */
async function gameFolder(save = fullSave(), prices: string | null = pricesFile) {
  const root = await mkdtemp(join(tmpdir(), "everloot-mcp-game-"));
  const saved = join(root, "WTF", "Account", "ACCOUNT", "SavedVariables");
  await mkdir(saved, { recursive: true });
  await writeFile(join(saved, "Everloot.lua"), save);
  if (prices !== null) {
    await mkdir(join(root, "Interface", "AddOns", "EverlootPrices"), { recursive: true });
    await writeFile(join(root, "Interface", "AddOns", "EverlootPrices", "EverlootPrices.lua"), prices);
  }
  return { root, save: join(saved, "Everloot.lua") };
}

/** A connected client; it has listed the tools, so every structured answer is checked against its output schema. */
async function connect(save: string, parts: ConnectorParts) {
  const server = await createCharacterMcp(save, "Aly", "Forever", { parts, now: () => NOW });
  const [caller, reader] = InMemoryTransport.createLinkedPair();
  await server.connect(reader);
  const client = new Client({ name: "contract-test", version: "1.0.0" });
  await client.connect(caller);
  const names = (await client.listTools()).tools.map(({ name }) => name);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new Error(JSON.stringify(result.content));
    return result.structuredContent as Record<string, any>;
  };
  return { client, names, call };
}

test("each part is approved on its own flag, and none at all is refused", async () => {
  const { root, save } = await gameFolder();
  try {
    await expect(createCharacterMcp(save, "Aly", "Forever", { parts: { character: false, inventory: false } })).rejects.toThrow("at least one part");
    const sheet = await connect(save, { character: true, inventory: false });
    expect(sheet.names).toEqual(["my_character", "my_craft_or_sell"]);
    await sheet.client.close();
    const both = await connect(save, { character: true, inventory: true });
    expect(both.names).toEqual(["my_item_stock", "my_inventory", "my_sell_advice", "my_character", "my_craft_or_sell"]);
    await both.client.close();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("the character sheet reads only the approved character, and bag and bank facts only with that part", async () => {
  const { root, save } = await gameFolder();
  const { client, call } = await connect(save, { character: true, inventory: false });
  try {
    const details = await call("my_character");
    expect(details).toMatchObject({ character: { name: "Aly", realm: "Forever" }, section: "details", available: true, details: {
      className: "Warrior", race: "Human", faction: "Alliance", level: 60, stats: { strength: 210 }, goldCopper: 1234567,
      professions: [{ name: "First Aid", rank: 150, maxRank: 225 }], travel: { zone: "Stormwind City", hearth: "Ironforge" },
    } });
    expect(details.details).not.toHaveProperty("inventory");
    expect(JSON.stringify(details)).not.toMatch(/Alt|Mage/);
    expect((await call("my_character", { section: "gold" })).gold).toMatchObject({
      copper: 1234567, peakCopper: 2000000, auctionSales: [{ itemId: 1251, count: 2, total: 900 }],
    });
    const sources = (await call("my_character", { section: "sources" })).sources;
    expect(sources).toMatchObject({ seenAt: new Date(AT * 1000).toISOString() });
    expect(sources).not.toHaveProperty("bagsCheckedAt");
    expect(await call("my_character", { section: "progression" })).toMatchObject({ available: true, progression: { questLog: null } });
    await expect(call("my_character", { section: "details", linkId: "x" })).rejects.toThrow();
  } finally { await client.close(); await rm(root, { recursive: true, force: true }); }
});

test("craft or sell compares the product with selling the materials, at the character's own house after its cut", async () => {
  const { root, save } = await gameFolder();
  const { client, call } = await connect(save, { character: true, inventory: true });
  try {
    const answer = await call("my_craft_or_sell");
    expect(answer).toMatchObject({ connected: true, market: { realm: "Forever", house: "Alliance", cutPercent: 5 },
      totals: { learned: 3, craft: 1, sellMaterials: 1, unknown: 1 } });
    const [linen, heavy, silk] = answer.recipes;
    // 500 after a 5% cut is 475; one Linen Cloth sold instead nets 95. Buying it costs 50 from the merchant this character saw.
    expect(linen).toMatchObject({ recipeId: 3275, verdict: "craft", productAfterCut: 475, materialsAfterCut: 95, craftVersusMaterials: 380,
      buyAndCraftProfit: 425, materialsCost: 50, craftsFromStock: 5, yourSales: { units: 2, netPerUnit: 450, days: 30 },
      materials: [{ itemId: 2589, count: 1, unit: 50, source: "vendor", have: 5 }] });
    // 150 after the cut is 142; two Linen Cloth sold instead net 190.
    expect(heavy).toMatchObject({ recipeId: 3276, verdict: "sell-materials", craftVersusMaterials: -48, craftsFromStock: 2 });
    expect(silk).toMatchObject({ recipeId: 7928, verdict: "unknown", craftVersusMaterials: null, reason: expect.any(String), craftsFromStock: 0 });
    // The other character's recipe and sales never appear.
    expect(JSON.stringify(answer)).not.toMatch(/Roasted Boar|2681/);
    expect((await call("my_craft_or_sell", { limit: 1 })).recipes).toHaveLength(1);
  } finally { await client.close(); await rm(root, { recursive: true, force: true }); }
});

test("without the bag and bank part, craft or sell leaves out stock", async () => {
  const { root, save } = await gameFolder();
  const { client, call } = await connect(save, { character: true, inventory: false });
  try {
    const [linen] = (await call("my_craft_or_sell")).recipes;
    expect(linen).not.toHaveProperty("craftsFromStock");
    expect(linen.materials[0]).not.toHaveProperty("have");
  } finally { await client.close(); await rm(root, { recursive: true, force: true }); }
});

test("sell advice ranks saved stock in the houses the character can use and counts the rest as unpriced", async () => {
  const { root, save } = await gameFolder();
  const { client, call } = await connect(save, { character: false, inventory: true });
  try {
    const answer = await call("my_sell_advice");
    expect(answer).toMatchObject({ character: { name: "Aly" }, available: true, connected: true,
      market: { realm: "Forever", houses: ["Alliance", "Neutral"], faction: "Alliance" },
      totals: { pricedItems: 1, estimateCopper: 600 }, unpriced: { items: 1, itemIds: [2672] } });
    // The Horde house's higher value is out of this Alliance character's reach.
    expect(answer.items).toEqual([expect.objectContaining({ itemId: 2589, count: 5, best: { house: "Neutral", unit: 120, total: 600 } })]);
    expect((await call("my_inventory")).locations).toEqual([expect.objectContaining({ location: "bags" })]);
    expect(await call("my_inventory", { itemId: 4306 })).toMatchObject({ stock: { bags: { count: 0 } } });
  } finally { await client.close(); await rm(root, { recursive: true, force: true }); }
});

test("missing prices, capture off and a faction-less character are explained, not valued as zero", async () => {
  const { root, save } = await gameFolder(fullSave(""), null);
  const { client, call } = await connect(save, { character: true, inventory: true });
  try {
    expect(await call("my_sell_advice")).toMatchObject({ available: true, connected: false, reason: expect.stringMatching(/prices file/) });
    expect(await call("my_craft_or_sell")).toMatchObject({ connected: false, reason: expect.stringMatching(/faction/) });
    await writeFile(save, fullSave().replace("inventoryCapture = true", "inventoryCapture = false"));
    expect(await call("my_sell_advice")).toMatchObject({ available: false, reason: expect.stringMatching(/snapshots are off/) });
    expect(await call("my_inventory")).toMatchObject({ available: false });
    expect(await call("my_craft_or_sell")).toMatchObject({ connected: false, reason: expect.stringMatching(/prices file/) });
    await writeFile(save, fullSave().replace('name = "Aly"', 'name = "Someone"'));
    await expect(call("my_character")).rejects.toThrow(/no longer holds/);
  } finally { await client.close(); await rm(root, { recursive: true, force: true }); }
});
