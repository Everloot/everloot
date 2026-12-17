import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createCharacterMcp } from "../src/main/character-mcp";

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
    expect(tools.map(({ name }) => name)).toEqual(["my_item_stock"]);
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
