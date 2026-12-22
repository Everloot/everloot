import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ExtraTool } from "@kb/mcp-server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { approvableScopes, grantedParts, hasScope, requestedScopes, supportedScopes } from "./assistant-oauth";
import { chosenParts, consentParams } from "./assistant-oauth-routes";
import { assistantTools } from "./assistant-tools";

const reads = vi.hoisted(() => ({
  character: vi.fn(),
  inventory: vi.fn(),
  combat: vi.fn(),
  market: vi.fn(),
}));
vi.mock("./upload-store", () => ({ uploadStore: { loadMarket: reads.market } }));
vi.mock("./owner-character-tool", () => ({ readCharacterTool: reads.character }));
vi.mock("./character-inventory-store", async (original) => ({
  ...await original<typeof import("./character-inventory-store")>(), loadOwnerInventory: reads.inventory,
}));
vi.mock("./character-combat-history-store", async (original) => ({
  ...await original<typeof import("./character-combat-history-store")>(), loadOwnerCombatHistory: reads.combat,
}));

const user = "00000000-0000-4000-8000-00000000aa11";
const link = "30000000-0000-4000-8000-00000000aa11";
const ilyra = { name: "Ilyra", realm: "Forever" };
const grant = (scopes: string[]) => ({
  id: "40000000-0000-4000-8000-00000000aa11", user_id: user, link_id: link, scopes, character_links: { ...ilyra, faction: "Alliance" },
});
const names = (scopes: string[]) => assistantTools(grant(scopes)).map(({ name }) => name);
const run = async (scopes: string[], name: string, args: unknown = {}) => {
  const tool = assistantTools(grant(scopes)).find((entry) => entry.name === name)!;
  const answer = await tool.handler(args);
  return typeof answer === "string" ? JSON.parse(answer) : answer.structured;
};
const bags = { location: "bags" as const, capturedAt: "2026-12-18T10:00:00.000Z", items: [{ itemId: 2589, count: 5 }] };

/** Calls a tool through a real MCP client, which rejects structured content its output schema does not allow. */
async function throughClient(tool: ExtraTool, args: Record<string, unknown> = {}) {
  const server = new McpServer({ name: "test", version: "1.0.0" });
  server.registerTool(tool.name, { description: tool.def.description, inputSchema: tool.def.inputSchema, outputSchema: tool.def.outputSchema },
    async (input: unknown) => {
      const answer = await tool.handler(input);
      return typeof answer === "string" ? { content: [{ type: "text" as const, text: answer }] }
        : { content: [{ type: "text" as const, text: answer.text }], structuredContent: answer.structured as Record<string, unknown> };
    });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
  try {
    await client.listTools(); // the client checks structured content only against output schemas it has listed
    const result = await client.callTool({ name: tool.name, arguments: args });
    return result.structuredContent;
  } finally { await client.close(); }
}
const viaClient = (scopes: string[], name: string, args: Record<string, unknown> = {}) =>
  throughClient(assistantTools(grant(scopes)).find((entry) => entry.name === name)!, args);

beforeEach(() => {
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "1");
  vi.stubEnv("EVERLOOT_CHARACTER_INVENTORY", "1");
  reads.character.mockReset();
  reads.inventory.mockReset();
  reads.combat.mockReset();
  reads.market.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

test("a client may ask for the offered parts; unknown scopes are refused and no scope asks for every part", () => {
  expect(approvableScopes()).toEqual(["read:character", "read:inventory"]);
  expect(supportedScopes()).toEqual(["read:character", "read:inventory", "read:stock", "offline_access"]);
  expect(requestedScopes(null)).toEqual(["read:character", "read:inventory"]);
  expect(requestedScopes("offline_access")).toEqual(["read:character", "read:inventory"]);
  expect(requestedScopes("read:character offline_access")).toEqual(["read:character"]);
  expect(requestedScopes("read:stock")).toEqual(["read:inventory"]);
  // Combat history is a known part that is off now: left out, so a client that saved it still connects.
  expect(requestedScopes("read:combat read:character")).toEqual(["read:character"]);
  expect(requestedScopes("read:combat")).toEqual(["read:character", "read:inventory"]);
  expect(requestedScopes("read:character write:everything")).toBeNull();
  expect(requestedScopes(Array(9).fill("read:character").join(" "))).toBeNull();
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  expect(requestedScopes("read:combat")).toEqual(["read:combat"]);
});

test("the consent form's ticks become parts; a part not offered now is refused", () => {
  expect(chosenParts(new URLSearchParams({ character: "1", inventory: "1" }))).toEqual(["read:character", "read:inventory"]);
  expect(chosenParts(new URLSearchParams({}))).toEqual([]);
  expect(chosenParts(new URLSearchParams({ character: "on" }))).toBeNull();
  expect(chosenParts(new URLSearchParams({ combat: "1" }))).toBeNull();
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  expect(chosenParts(new URLSearchParams({ combat: "1" }))).toEqual(["read:combat"]);
});

test("a consent started before parts existed asks for bags and bank; a cookie never adds a part the server does not offer", () => {
  const base = { client_id: "10000000-0000-4000-8000-00000000aa11", code_challenge: "c".repeat(43) };
  expect(consentParams(base)?.scopes).toEqual(["read:inventory"]);
  expect(consentParams({ ...base, scopes: ["read:character"] })?.scopes).toEqual(["read:character"]);
  expect(consentParams({ ...base, scopes: ["read:combat"] })?.scopes).toEqual(["read:character", "read:inventory"]);
});

test("bags and bank include item counts; the settings page names each part", () => {
  expect(hasScope(["read:inventory"], "read:stock")).toBe(true);
  expect(hasScope(["read:stock"], "read:inventory")).toBe(false);
  expect(grantedParts(["read:inventory", "read:character"])).toBe("Character sheet · Bags and bank");
  expect(grantedParts(["read:stock"])).toBe("Item counts");
});

test("private tools refuse arguments they do not name", () => {
  expect(assistantTools(grant(["read:character", "read:inventory", "read:combat"])).every(({ strict }) => strict)).toBe(true);
});

test("only the approved parts become tools, and an old item-count grant keeps its one tool", () => {
  expect(names(["read:stock"])).toEqual(["my_item_stock"]);
  expect(names(["read:character"])).toEqual(["my_character"]);
  expect(names(["read:character", "read:inventory"])).toEqual(["my_character", "my_inventory", "my_sell_advice", "my_item_stock"]);
  expect(names(["read:combat"])).toEqual([]);
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  expect(names(["read:combat"])).toEqual(["my_combat_history"]);
});

test("the character sheet reads the grant's own account and character, and hides dates of parts it cannot read", async () => {
  reads.character.mockResolvedValue({ character: { id: link }, sources: {
    armoryFetchedAt: "a", equipmentCheckedAt: "b", lockoutsCheckedAt: "c", bagsCheckedAt: "d", bankCheckedAt: null, latestCombatAt: "f",
  } });
  const sheet = await run(["read:character"], "my_character", { section: "sources" });
  expect(reads.character).toHaveBeenCalledWith(user, { linkId: link, section: "sources" });
  expect(sheet.sources).toEqual({ armoryFetchedAt: "a", equipmentCheckedAt: "b", lockoutsCheckedAt: "c" });
  const both = await run(["read:character", "read:inventory"], "my_character", { section: "sources" });
  expect(both.sources).toMatchObject({ bagsCheckedAt: "d", bankCheckedAt: null });
  expect(both.sources).not.toHaveProperty("latestCombatAt");
  await expect(run(["read:character"], "my_character", { section: "sources", linkId: "x" })).rejects.toThrow();
  reads.character.mockResolvedValue(null);
  await expect(run(["read:character"], "my_character")).rejects.toThrow(/no longer linked/);
});

test("bags and bank show saved contents, name the uncaptured location, and say when sync is off", async () => {
  reads.inventory.mockResolvedValue({ grantedAt: "2026-12-18T09:00:00.000Z", locations: [bags] });
  expect(await run(["read:inventory"], "my_inventory")).toEqual({ character: ilyra, available: true, locations: [bags], notCaptured: ["bank"] });
  expect(await run(["read:inventory"], "my_inventory", { itemId: 2589 })).toEqual({
    character: ilyra, available: true, itemId: 2589, stock: { bags: { count: 5, capturedAt: bags.capturedAt }, bank: null },
  });
  expect(await run(["read:inventory"], "my_inventory", { itemId: 1 })).toMatchObject({ stock: { bags: { count: 0 } } });
  expect(reads.inventory).toHaveBeenCalledWith(user, link);
  reads.inventory.mockResolvedValue({ grantedAt: null, locations: [] });
  expect(await run(["read:inventory"], "my_inventory")).toMatchObject({ available: false });
  expect(await run(["read:stock"], "my_item_stock", { itemId: 2589 })).toEqual({
    character: ilyra, itemId: 2589, available: false, stock: { bags: null, bank: null },
  });
});

test("sell advice values the saved stock on the character's own realm and faction, or says why it cannot", async () => {
  reads.inventory.mockResolvedValue({ grantedAt: "2026-12-18T09:00:00.000Z", locations: [bags] });
  reads.market.mockResolvedValue({ state: null, dataAsOf: null });
  expect(await run(["read:inventory"], "my_sell_advice")).toMatchObject({ character: ilyra, available: true, connected: false });
  const { emptyMarket } = await import("@kb/market");
  reads.market.mockResolvedValue({ state: emptyMarket(), dataAsOf: "2026-12-18T11:00:00.000Z" });
  const advice = await run(["read:inventory"], "my_sell_advice", { place: "bags", limit: 5 });
  expect(advice).toMatchObject({
    available: true, connected: true, capturedAt: { bags: bags.capturedAt },
    market: { realm: "Forever", realmStatus: "unknown", houses: ["Alliance", "Neutral"], faction: "Alliance" },
  });
  await expect(run(["read:inventory"], "my_sell_advice", { limit: 51 })).rejects.toThrow();
  reads.inventory.mockResolvedValue({ grantedAt: null, locations: [] });
  expect(await run(["read:inventory"], "my_sell_advice")).toMatchObject({ available: false });
});

test("combat history pages with the cursor it returned and refuses a made-up one", async () => {
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  reads.combat.mockResolvedValue({ enabled: true, entries: [], next: null });
  expect(await run(["read:combat"], "my_combat_history")).toEqual({ character: ilyra, enabled: true, entries: [], next: null });
  expect(reads.combat).toHaveBeenCalledWith(user, link, undefined);
  await expect(run(["read:combat"], "my_combat_history", { before: "not-a-cursor" })).rejects.toThrow(/next value/);
});

test("every private tool declares its answer, and each answer shape passes an MCP client's output check", async () => {
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  for (const tool of assistantTools(grant(["read:character", "read:inventory", "read:combat"]))) expect(tool.def.outputSchema).toBeDefined();
  reads.character.mockResolvedValueOnce({ character: { id: link }, details: { gold: 1 }, blizzardCredit: "Data from Blizzard Entertainment" })
    .mockResolvedValueOnce({ character: { id: link }, progression: { titles: [] } })
    .mockResolvedValueOnce({ character: { id: link }, sources: { armoryFetchedAt: null, latestCombatAt: null } });
  expect(await viaClient(["read:character"], "my_character")).toMatchObject({ details: { gold: 1 } });
  expect(await viaClient(["read:character"], "my_character", { section: "progression" })).toMatchObject({ progression: { titles: [] } });
  expect(await viaClient(["read:character"], "my_character", { section: "sources" })).toMatchObject({ sources: { armoryFetchedAt: null } });

  reads.inventory.mockResolvedValue({ grantedAt: "2026-12-18T09:00:00.000Z", locations: [bags] });
  expect(await viaClient(["read:inventory"], "my_inventory")).toMatchObject({ available: true, notCaptured: ["bank"] });
  expect(await viaClient(["read:inventory"], "my_inventory", { itemId: 2589 })).toMatchObject({ itemId: 2589 });
  expect(await viaClient(["read:stock"], "my_item_stock", { itemId: 2589 })).toMatchObject({ available: true });
  reads.market.mockResolvedValue({ state: null, dataAsOf: null });
  expect(await viaClient(["read:inventory"], "my_sell_advice")).toMatchObject({ available: true, connected: false });
  const { emptyMarket } = await import("@kb/market");
  reads.market.mockResolvedValue({ state: emptyMarket(), dataAsOf: "2026-12-18T11:00:00.000Z" });
  expect(await viaClient(["read:inventory"], "my_sell_advice")).toMatchObject({ connected: true, notes: expect.any(Array) });
  reads.inventory.mockResolvedValue({ grantedAt: null, locations: [] });
  expect(await viaClient(["read:inventory"], "my_inventory")).toMatchObject({ available: false, reason: expect.any(String) });
  expect(await viaClient(["read:inventory"], "my_sell_advice")).toMatchObject({ available: false });

  reads.combat.mockResolvedValue({ enabled: true, revision: 1, acceptAfter: null, entries: [], next: null });
  expect(await viaClient(["read:combat"], "my_combat_history")).toMatchObject({ enabled: true, entries: [] });
  reads.combat.mockResolvedValue({ enabled: false, revision: 2, acceptAfter: null, entries: [], next: null });
  expect(await viaClient(["read:combat"], "my_combat_history")).toMatchObject({ available: false });
});

test("a paused combat history is hidden from assistants, entries and last date alike, until the player resumes it", async () => {
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  const entry = { sourceId: "s1", observedAt: "2026-12-18T12:00:00.000Z" };
  reads.combat.mockResolvedValue({ enabled: false, revision: 2, acceptAfter: null, entries: [entry], next: null });
  const paused = await run(["read:combat"], "my_combat_history");
  expect(paused).toEqual({ character: ilyra, available: false, reason: expect.stringMatching(/paused combat history/) });
  expect(JSON.stringify(paused)).not.toContain("s1");
  reads.character.mockResolvedValue({ character: { id: link }, sources: {
    armoryFetchedAt: "a", equipmentCheckedAt: "b", lockoutsCheckedAt: "c", bagsCheckedAt: "d", bankCheckedAt: null, latestCombatAt: entry.observedAt,
  } });
  expect((await run(["read:character", "read:combat"], "my_character", { section: "sources" })).sources).not.toHaveProperty("latestCombatAt");
  reads.combat.mockRejectedValue(new Error("down"));
  expect((await run(["read:character", "read:combat"], "my_character", { section: "sources" })).sources).not.toHaveProperty("latestCombatAt");
  reads.combat.mockResolvedValue({ enabled: true, revision: 3, acceptAfter: null, entries: [entry], next: null });
  expect((await run(["read:character", "read:combat"], "my_character", { section: "sources" })).sources)
    .toMatchObject({ latestCombatAt: entry.observedAt });
  expect(await run(["read:combat"], "my_combat_history")).toMatchObject({ enabled: true, entries: [entry] });
});
