import { expect, test } from "vitest";
import { createToolHandlers } from "../src/mcp-server.js";
import { MCP_TOOLS } from "@everloot/protocol";
import { z } from "zod";
import type { DB } from "../src/db.js";

const date = "2026-11-06T00:00:00.000Z";
const build = "1.60.1.70450";
const rows = (fact: string, value: number, n = 3, prefix = "private") => Array.from({ length: n }, (_, i) => ({
  kind: "item_fact", itemId: 5, fact, value, installId: `${prefix}-${i}`, clientBuild: build, capturedAt: date,
  playerName: "PRIVATE PLAYER",
}));
const call = (records: unknown[], dataAsOf: string | null = date) => createToolHandlers({} as DB, {
  corpus: async () => ({ records, dataAsOf }),
}).item_page({ itemId: 5 });

test("item input stays frozen and output includes agreed numbers with evidence even without drops", async () => {
  expect(Object.keys(MCP_TOOLS.item_page.inputSchema)).toEqual(["itemId"]);
  const answer = await call([...rows("armor", 25), ...rows("stamina", -5), ...rows("damage_per_second", 12.3), ...rows("fire_resistance", 8)]);
  expect(answer).toMatchObject({ structured: { connected: true, page: { reported: { shown: [
    { fact: "armor", value: 25, reporters: 3, build, lastSeen: date },
    { fact: "damage_per_second", value: 12.3 }, { fact: "stamina", value: -5 }, { fact: "fire_resistance", value: 8 },
  ], contested: [] } } } });
  expect(typeof answer === "string" ? answer : answer.text).toContain(`25 Armor: reported by 3 installs, last seen ${date}, build ${build}`);
  const parsed = z.object(MCP_TOOLS.item_page.outputSchema).parse(typeof answer === "string" ? {} : answer.structured);
  expect(parsed.page?.reported?.shown).toHaveLength(4);
  expect(JSON.stringify(answer)).not.toMatch(/PRIVATE PLAYER|private-/);
});

test("competing winners and split votes show no value, thin and missing lines stay unknown", async () => {
  const answer = await call([...rows("armor", 987), ...rows("armor", 654, 3, "other"), ...rows("block", 321, 1), ...rows("block", 432, 2, "other"), ...rows("stamina", 543, 2)]);
  const text = typeof answer === "string" ? answer : answer.text;
  expect(text).toContain("Armor: [?]; contested");
  expect(text).toContain("Block: [?]; contested");
  // Item 5 is not in the game files, so no line is known to apply: the rest is one unknown, not one [?] per stat.
  expect(text).not.toContain("Stamina: [?]");
  expect(text).not.toContain("Mana: [?]");
  expect(text).toContain("Other numbers: [?]; none confirmed by 3 agreeing installs.");
  expect(JSON.stringify(answer)).not.toMatch(/987|654|321|432|543|private-/);
});

test("only the lines the item's class shows are listed as unknown, as on the web item page", async () => {
  const item = async (itemId: number, records: unknown[] = []) => {
    const answer = await createToolHandlers({} as DB, { corpus: async () => ({ records, dataAsOf: date }) }).item_page({ itemId });
    return typeof answer === "string" ? answer : answer.text;
  };
  // 19019 is a weapon in the game files: damage per second, no armour, block, health or mana.
  const weapon = await item(19019);
  expect(weapon).toContain("damage per second: [?]");
  expect(weapon).not.toMatch(/^(Armor|Block|Health|Mana): \[\?\]/m);
  expect(weapon).toContain("Other numbers: [?]");
  // 3242 is plate armour: armour, no damage per second or block.
  const armour = await item(3242);
  expect(armour).toContain("Armor: [?]");
  expect(armour).not.toMatch(/^(damage per second|Block|Health|Mana): \[\?\]/m);
  // A number players agree on is shown whatever the class.
  const reported = await item(19019, rows("armor", 25).map((r) => ({ ...r, itemId: 19019 })));
  expect(reported).toContain("25 Armor: reported by 3 installs");
});

test("latest vote, newest qualifying build, and unknown last seen use the page's reader", async () => {
  const answer = await call([...rows("armor", 25), ...rows("armor", 50).map((r) => ({ ...r, clientBuild: "1.60.2.70500", capturedAt: "2026-11-07T00:00:00Z" })), ...rows("armor", 75, 2).map((r) => ({ ...r, clientBuild: "1.60.3.70600" }))]);
  expect(answer).toMatchObject({ structured: { page: { reported: { shown: [{ value: 50, build: "1.60.2.70500", lastSeen: null }] } } } });
  expect(typeof answer === "string" ? answer : answer.text).toContain("last seen [?]");
});

test("repeat rows cannot confirm a value and an install's latest vote replaces its old one", async () => {
  const answer = await call([...rows("armor", 25), ...rows("armor", 90, 1).map((r) => ({ ...r, capturedAt: "2026-11-06T01:00:00Z" })), ...rows("block", 88, 1), ...rows("block", 88, 1)]);
  expect(answer).toMatchObject({ structured: { page: { reported: { shown: [], contested: ["armor"] } } } });
  expect(JSON.stringify(answer)).not.toMatch(/25 Armor|90 Armor|88 Block/);
});

test("unavailable corpus and unknown snapshot date carry explicit unknowns", async () => {
  const failed = await createToolHandlers({} as DB, { corpus: async () => { throw new Error("private error"); } }).item_page({ itemId: 5 });
  expect(failed).toMatchObject({ structured: { connected: false }, text: expect.stringContaining("Item numbers: [?]; no corpus read") });
  expect(JSON.stringify(failed)).not.toContain("private error");
  const undated = await call(rows("armor", 25), null);
  expect(undated).toMatchObject({ structured: { page: { reported: { shown: [{ lastSeen: null }] } } }, text: expect.stringContaining("Item-number data as of [?]") });
});

const shown = { status: "shown", label: "found in game files, unconfirmed · build 71346", itemLevel: 5, requiredLevel: null, binding: null, sellPriceCopper: 13, stackSize: 20 } as const;
const unshown = { label: null, itemLevel: null, requiredLevel: null, binding: null, sellPriceCopper: null, stackSize: null } as const;
const withFiles = (read: () => Promise<unknown>, itemId = 2589) => createToolHandlers({} as DB, {
  corpus: async () => ({ records: [], dataAsOf: date }),
  itemFiles: read as never,
}).item_page({ itemId });

test("game-file facts come with the files' label, the item table's quality and the output schema", async () => {
  const answer = await withFiles(async () => shown);
  const text = typeof answer === "string" ? answer : answer.text;
  expect(text).toContain("Game files (found in game files, unconfirmed · build 71346)");
  expect(text).toContain("Quality: Common.");
  expect(text).toContain("Item level: 5.");
  expect(text).toContain("Vendor sell price: 13c (13 copper) each.");
  expect(text).toContain("Stack size: 20.");
  expect(text).toContain("Required level: none.");
  const parsed = z.object(MCP_TOOLS.item_page.outputSchema).parse(typeof answer === "string" ? {} : answer.structured);
  expect(parsed.page?.files).toEqual({ ...shown, quality: "Common" });
});

test("a withheld, missing or unread item shows no file facts and says why", async () => {
  const withheld = await withFiles(async () => ({ status: "withheld", ...unshown, itemLevel: 99, sellPriceCopper: 777 }));
  expect(withheld).toMatchObject({ structured: { page: { files: { status: "withheld", itemLevel: null, sellPriceCopper: null, quality: "Common" } } } });
  expect(JSON.stringify(withheld)).not.toMatch(/777|Item level: 99/);
  expect(typeof withheld === "string" ? withheld : withheld.text).toContain("Game files: not shown; no player has reported this item");
  const missing = await withFiles(async () => ({ status: "not_in_files", ...unshown }), 5);
  expect(missing).toMatchObject({ structured: { page: { files: { status: "not_in_files", quality: null } } } });
  const failed = await withFiles(async () => { throw new Error("private bucket error"); });
  expect(failed).toMatchObject({ structured: { page: { files: { status: "unread" } } }, text: expect.stringContaining("Game files: [?]; the game files could not be read now.") });
  expect(JSON.stringify(failed)).not.toContain("private bucket error");
});

test("a vendor that will not buy and an item that does not stack say so, and no reader leaves the part out", async () => {
  const answer = await withFiles(async () => ({ ...shown, sellPriceCopper: null, stackSize: null, requiredLevel: 10, binding: "Binds when picked up" }));
  const text = typeof answer === "string" ? answer : answer.text;
  expect(text).toContain("Vendor sell price: none; a vendor will not buy it.");
  expect(text).toContain("Stack size: does not stack.");
  expect(text).toContain("Required level: 10.");
  expect(text).toContain("Binding: Binds when picked up.");
  const plain = await call([]);
  expect(plain).not.toMatchObject({ structured: { page: { files: expect.anything() } } });
  expect(typeof plain === "string" ? plain : plain.text).not.toContain("Game files");
});
