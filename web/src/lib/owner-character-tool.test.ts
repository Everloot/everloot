import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ExtraTool } from "@kb/mcp-server";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  query: vi.fn(), list: vi.fn(), session: vi.fn(), load: vi.fn(), inventory: vi.fn(), history: vi.fn(), on: vi.fn(), admit: vi.fn(),
}));
vi.mock("./supabase/server", () => ({ authQuery: mocks.query }));
vi.mock("./character-links-store", async (load) => ({
  ...(await load<typeof import("./character-links-store")>()), listLinks: mocks.list, linkSession: mocks.session,
}));
vi.mock("./owner-character-details", () => ({ loadOwnerCharacterDetails: mocks.load }));
vi.mock("./character-inventory-store", () => ({ loadOwnerInventory: mocks.inventory }));
vi.mock("./character-combat-history-store", () => ({ loadOwnerCombatHistory: mocks.history }));
vi.mock("./private-sync", async (load) => ({ ...(await load<typeof import("./private-sync")>()), privateSyncOn: mocks.on }));
vi.mock("./data-guard", () => ({ admit: mocks.admit }));

import { ownerCharacterMcpTools, ownerCharacterRoute, readCharacterTool } from "./owner-character-tool";

const id = "10000000-0000-4000-8000-000000000001";
const token = `evl_${"0".repeat(64)}`;
const request = (withKey = true, query = "") =>
  new Request(`https://everloot.app/api/me/characters/details${query}`, withKey ? { headers: { authorization: `Bearer ${token}` } } : undefined);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("EVERLOOT_OWNER_CHARACTER_TOOLS", "1");
  mocks.on.mockReturnValue(true);
  mocks.admit.mockResolvedValue({});
  mocks.query.mockResolvedValue([{ user_id: "owner-a", scopes: ["read:characters"], expires_at: null }]);
  mocks.load.mockResolvedValue({ character: { id }, details: { gold: 42 }, progression: { titles: [] } });
  mocks.inventory.mockResolvedValue(null);
  mocks.history.mockResolvedValue(null);
});

it("returns private combat summaries through the owner's scoped tool", async () => {
  const combatHistory = { enabled: true, revision: 1, acceptAfter: null, entries: [{ kind: "world-pvp-kill", killingBlows: 1 }], next: null };
  mocks.history.mockResolvedValue(combatHistory);
  const response = await ownerCharacterRoute(request(true, `?linkId=${id}&section=combat-history`));
  expect(await response.json()).toEqual({ linkId: id, combatHistory });
  const [tool] = await ownerCharacterMcpTools(request(), JSON.stringify({ method: "tools/call", params: { name: "my_character_details" } }));
  expect(await tool!.handler({ linkId: id, section: "combat-history" })).toMatchObject({ structured: { linkId: id, combatHistory } });
  expect(mocks.history).toHaveBeenCalledWith("owner-a", id);
});

it("returns only the selected section with private cache headers and the authorized account", async () => {
  const response = await ownerCharacterRoute(request(true, `?linkId=${id}&section=progression`));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ character: { id }, progression: { titles: [] } });
  expect(mocks.load).toHaveBeenCalledWith("owner-a", id);
  expect(mocks.inventory).not.toHaveBeenCalled();
});

it("never widens build-read or sync-only keys and refuses expired or denied links", async () => {
  mocks.query.mockResolvedValueOnce([{ user_id: "owner-a", scopes: ["read:own", "sync:own"], expires_at: null }]);
  expect((await ownerCharacterRoute(request())).status).toBe(403);
  mocks.query.mockResolvedValueOnce([{ user_id: "owner-a", scopes: ["read:characters"], expires_at: "2020-01-01T00:00:00Z" }]);
  expect((await ownerCharacterRoute(request())).status).toBe(401);
  expect(mocks.load).not.toHaveBeenCalled();
  mocks.load.mockResolvedValueOnce(null);
  expect((await ownerCharacterRoute(request(true, `?linkId=${id}`))).status).toBe(404);
});

it("omits frozen links from discovery and shows no stock without the owner's storage grant", async () => {
  mocks.list.mockResolvedValue([
    { id, status: "linked", name: "Alena", realm: "Azeroth", class: "Mage", level: 60, privateSource: "internal" },
    { id: "other", status: "frozen" },
  ]);
  expect(await readCharacterTool("owner-a", {})).toEqual({ characters: [{ id, name: "Alena", realm: "Azeroth", class: "Mage", level: 60 }] });
  expect((await ownerCharacterRoute(request(true, `?linkId=${id}&section=inventory`))).status).toBe(404);
  expect(mocks.inventory).toHaveBeenCalledWith("owner-a", id);
});

it("reports one selected inventory item and distinguishes a captured zero from an unopened bank", async () => {
  const capturedAt = "2026-12-15T19:00:00Z";
  mocks.inventory.mockResolvedValue({ grantedAt: capturedAt, locations: [
    { location: "bags", capturedAt, items: [{ itemId: 777, count: 8 }] },
  ] });
  const req = request(true, `?linkId=${id}&section=inventory&itemId=2589`);
  const expected = {
    linkId: id, source: "addon", itemId: 2589,
    stock: { bags: { count: 0, capturedAt }, bank: null },
  };
  const response = await ownerCharacterRoute(req);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual(expected);
  const [tool] = await ownerCharacterMcpTools(req, JSON.stringify({ method: "tools/list" }));
  const args = { linkId: id, section: "inventory", itemId: 2589 };
  expect(await tool!.handler(args)).toMatchObject({ structured: expected });
  expect(await tool!.handler({ linkId: id, section: "inventory" })).toMatchObject({
    structured: { inventory: { locations: [{ items: [{ itemId: 777, count: 8 }] }] } },
  });
  mocks.inventory.mockResolvedValue({ grantedAt: null, locations: [] });
  expect((await ownerCharacterRoute(req)).status).toBe(404);
  expect((await ownerCharacterRoute(request(true, `?linkId=${id}&section=sources&itemId=2589`))).status).toBe(400);
  expect((await ownerCharacterRoute(request(true, `?linkId=${id}&section=inventory&itemId=2e6`))).status).toBe(400);
});

it("does not register the private tool for anonymous or unscoped clients", async () => {
  const list = JSON.stringify({ method: "tools/list" });
  expect(await ownerCharacterMcpTools(request(false), list)).toEqual([]);
  expect(mocks.query).not.toHaveBeenCalled();
  mocks.query.mockResolvedValueOnce([{ user_id: "owner-a", scopes: ["read:own"], expires_at: null }]);
  expect(await ownerCharacterMcpTools(request(), list)).toEqual([]);
  const tools = await ownerCharacterMcpTools(request(), list);
  expect(tools.map(({ name }) => name)).toEqual(["my_character_details"]);
  expect(await tools[0]!.handler({ linkId: id, section: "details" })).toMatchObject({ structured: { details: { gold: 42 } } });
});

it("reports owner source dates without returning any stock, equipment, or combat payload", async () => {
  const at = "2026-12-09T19:42:00Z";
  mocks.load.mockResolvedValue({ character: { id }, details: { armory: { capturedAt: at }, equipmentCondition: { capturedAt: at, slots: [{ itemId: 123 }] } }, progression: { lockouts: null } });
  mocks.inventory.mockResolvedValue({ grantedAt: at, locations: [{ location: "bags", capturedAt: at, items: [{ itemId: 456, count: 2 }] }] });
  mocks.history.mockResolvedValue({ entries: [{ observedAt: at, damage: 7654 }] });
  const req = request(true, `?linkId=${id}&section=sources`);
  const response = await ownerCharacterRoute(req);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ character: { id }, sources: {
    armoryFetchedAt: at, equipmentCheckedAt: at, lockoutsCheckedAt: null, bagsCheckedAt: at, bankCheckedAt: null, latestCombatAt: at,
  } });
  mocks.load.mockResolvedValueOnce(null);
  expect((await ownerCharacterRoute(req)).status).toBe(404);
  expect(mocks.inventory).toHaveBeenCalledTimes(1);
  mocks.inventory.mockResolvedValueOnce({ grantedAt: null, locations: [{ location: "bags", capturedAt: at }] });
  const [tool] = await ownerCharacterMcpTools(req, JSON.stringify({ method: "tools/list" }));
  expect(await tool!.handler({ linkId: id, section: "sources" })).toMatchObject({ structured: { sources: { bagsCheckedAt: null } } });
});

/** Calls the tool through a real MCP client, which rejects structured content its output schema does not allow. */
async function throughClient(tool: ExtraTool, args: Record<string, unknown>) {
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
    return (await client.callTool({ name: tool.name, arguments: args })).structuredContent;
  } finally { await client.close(); }
}

it("declares its answer, so MCP clients receive structured content for every section", async () => {
  const at = "2026-12-09T19:42:00Z";
  mocks.list.mockResolvedValue([{ id, status: "linked", name: "Alena", realm: "Azeroth", class: "Mage", level: 60 }]);
  mocks.load.mockResolvedValue({ character: { id }, details: { armory: { capturedAt: at } }, progression: { armory: {}, lockouts: null } });
  mocks.inventory.mockResolvedValue({ grantedAt: at, locations: [{ location: "bags", capturedAt: at, items: [{ itemId: 456, count: 2 }] }] });
  mocks.history.mockResolvedValue({ enabled: true, revision: 1, acceptAfter: null, entries: [], next: null });
  const [tool] = await ownerCharacterMcpTools(request(), JSON.stringify({ method: "tools/list" }));
  expect(tool!.def.outputSchema).toBeDefined();
  expect(await throughClient(tool!, {})).toMatchObject({ characters: [{ id, name: "Alena" }] });
  expect(await throughClient(tool!, { linkId: id })).toMatchObject({ details: { armory: { capturedAt: at } }, blizzardCredit: expect.any(String) });
  expect(await throughClient(tool!, { linkId: id, section: "progression" })).toMatchObject({ progression: { lockouts: null } });
  expect(await throughClient(tool!, { linkId: id, section: "sources" })).toMatchObject({ sources: { bagsCheckedAt: at } });
  expect(await throughClient(tool!, { linkId: id, section: "inventory" })).toMatchObject({ source: "addon", inventory: { grantedAt: at } });
  expect(await throughClient(tool!, { linkId: id, section: "inventory", itemId: 456 })).toMatchObject({ itemId: 456, stock: { bags: { count: 2 } } });
  expect(await throughClient(tool!, { linkId: id, section: "combat-history" })).toMatchObject({ combatHistory: { enabled: true } });
});
