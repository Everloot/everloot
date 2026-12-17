import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { ACCOUNT_KEY_FILE, writeKeyOrigin } from "../src/main/account";
import { answer } from "../src/main/agent";
import { createChat } from "../src/main/chat";
import { defaultSettings } from "../src/main/settings";
import { readLiveGold } from "../src/main/live-gold";
import { characterActivityFromFiles, characterRecipeFromFiles, charactersFromFiles } from "../src/main/save-facts";
import type { Settings } from "../src/shared/types";

vi.mock("../src/main/agent", async (importOriginal) => ({ ...(await importOriginal<object>()), answer: vi.fn() }));
const mockAnswer = vi.mocked(answer);

const dirs: string[] = [];
const dir = () => { const d = mkdtempSync(join(tmpdir(), "everloot-desktop-")); dirs.push(d); return d; };
afterEach(() => { mockAnswer.mockReset(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const reply = (text: string) => ({ text, model: null, sources: [], steps: [] });
const settings = (patch: Partial<Settings> = {}): Settings => ({ ...defaultSettings(), endpoint: "https://example.test", ...patch });

test.each(["https://other.test", "http://everloot.app", "https://everloot.app:444"])("Chat withholds the account key from a changed site %s", async (endpoint) => {
  const d = dir();
  writeFileSync(join(d, ACCOUNT_KEY_FILE), `evl_${"ab".repeat(32)}`);
  mockAnswer.mockResolvedValueOnce(reply("ok"));
  await createChat(d, () => settings({ endpoint })).send("q");
  expect(mockAnswer.mock.calls[0][0].mcp.token).toBeNull();
  expect(createChat(d, () => settings({ endpoint })).info().withAccountKey).toBe(false);
});

test("Chat sends the account key to the site it was checked against", async () => {
  const d = dir();
  const key = `evl_${"ab".repeat(32)}`;
  writeFileSync(join(d, ACCOUNT_KEY_FILE), key);
  writeKeyOrigin(d, "https://example.test");
  mockAnswer.mockResolvedValueOnce(reply("ok"));
  await createChat(d, () => settings()).send("q");
  expect(mockAnswer.mock.calls[0][0].mcp.token).toBe(key);
  expect(createChat(d, () => settings()).info().withAccountKey).toBe(true);
});

test("Chat gives the agent the site for item names and the followed realms to suggest, nothing it could choose from", async () => {
  mockAnswer.mockResolvedValueOnce(reply("ok"));
  await createChat(dir(), () => settings({ market: { realms: ["Forever", "Nightslayer"], dismissed: [] } })).send("price 2589");
  expect(mockAnswer.mock.calls[0][0]).toMatchObject({ site: "https://example.test", realms: ["Forever", "Nightslayer"] });
});

test("a question and its answer land in chat.json and come back on the next start", async () => {
  const d = dir();
  mockAnswer.mockResolvedValueOnce(reply("Thunderfury drops in Molten Core."));
  const chat = createChat(d, () => settings());
  const info = await chat.send("  where does Thunderfury drop?  ");
  expect(info.messages.map((m) => [m.role, m.text])).toEqual([["user", "where does Thunderfury drop?"], ["assistant", "Thunderfury drops in Molten Core."]]);
  expect(info.error).toBeNull();
  expect(JSON.parse(readFileSync(join(d, "chat.json"), "utf8"))).toHaveLength(2);
  expect(createChat(d, () => settings()).info().messages).toHaveLength(2);
  // The agent saw the history before this question and the question itself.
  expect(mockAnswer.mock.calls[0][0]).toMatchObject({ question: "where does Thunderfury drop?", history: [] });
});

test("Desktop Chat answers Onyxia for the chosen save character and keeps the exchange out of later model requests", async () => {
  const d = dir();
  const file = join(d, "Everloot.lua");
  const now = new Date("2026-12-09T20:00:00Z");
  const at = now.getTime() / 1000;
  writeFileSync(file, `EverlootDB = { version = "0.3.43", installId = "test", records = {}, roster = {
    ["11111111"] = { name = "Aly", realm = "Forever", level = 60, lastSeen = ${at}, fireResistance = { value = 0, observedAt = ${at} }, onyxia = { entry = "carried", faction = "Alliance", observedAt = ${at} } },
    ["22222222"] = { name = "Thrallina", realm = "Forever", level = 60, onyxia = { entry = "missing", faction = "Horde", observedAt = ${at}, questId = 98325 } },
    ["33333333"] = { name = "Old", realm = "Forever", level = 60, onyxia = { entry = "carried", faction = "Alliance", observedAt = ${at - 1860} } },
  } }`);
  const chat = createChat(d, () => settings(), [], { characters: () => charactersFromFiles([file]), now: () => now });
  const prompt = "Am I ready for Onyxia?";

  const ally = (await chat.send(prompt, undefined, "key:11111111")).messages.at(-1)!;
  expect(ally.text).toContain("Aly of Forever");
  expect(ally.text).toContain("was in your bags");
  expect(ally.text).toContain("Fire resistance: 0");
  expect(ally.sources).toContain("https://everloot.app/database/instances/249-onyxia-s-lair#attunement-alliance");
  const horde = (await chat.send(prompt, undefined, "key:22222222")).messages.at(-1)!;
  expect(horde.text).toContain("was missing");
  expect(horde.text).toContain("Blood and Thunder");
  expect(horde.text).toContain("No recent fire-resistance capture");
  expect(horde.sources).toContain("https://everloot.app/database/quests/98325");
  const stale = (await chat.send(prompt, undefined, "key:33333333")).messages.at(-1)!;
  expect(stale.text).toContain("/reload");
  expect(stale.text).not.toContain("was in your bags");
  const unknown = (await chat.send(prompt, undefined, "key:missing")).messages.at(-1)!;
  expect(unknown.text).toContain("Choose a character");
  const raids = (await chat.send("Am I ready for all three raids?", undefined, "key:11111111")).messages.at(-1)!;
  expect(raids.text).toContain("The Barrow Deeps · Level 60 · 10 players");
  expect(raids.text).toContain("Hyjal Summit · Level 60 · 20 players");
  expect(raids.text).toContain("Saved level 60 meets the stated level requirement");
  expect(raids.text).toContain("No attunement named by Blizzard (unverified until players enter)");
  expect(raids.text).toContain("was in your bags");
  expect(mockAnswer).not.toHaveBeenCalled();

  mockAnswer.mockResolvedValueOnce(reply("Public loot answer"));
  await createChat(d, () => settings()).send("What drops from Onyxia?");
  expect(mockAnswer.mock.calls[0][0].history).toEqual([]);
});

test("Desktop Chat uses saved quest counters and hands off a worn-item comparison", async () => {
  const d = dir();
  const file = join(d, "Everloot.lua");
  const now = new Date("2026-12-09T20:00:00Z");
  const at = now.getTime() / 1000;
  const gear = Array.from({ length: 20 }, (_, slot) => `{ slot = ${slot}${slot === 1 ? ", itemId = 123, current = 0, maximum = 40" : ""} }`).join(", ");
  writeFileSync(file, `EverlootDB = { version = "0.3.43", installId = "test", records = {}, roster = {
    ["11111111"] = { name = "Aly", realm = "Forever", level = 60, className = "Mage", faction = "Alliance",
      zone = "Westfall", bind = "Stormwind",
      equipmentCondition = { observedAt = ${at}, slots = { ${gear} } },
      questLog = { observedAt = ${at}, complete = true, quests = {
        { id = 34, title = "Welcome", ready = true, objectives = {} },
        { id = 35, title = "Records", ready = false, objectives = {{ text = "Recover field notes", have = 2, need = 5, finished = false }} },
        { id = 4183, title = "The True Masters", ready = false, objectives = {} },
      } },
    },
  } }`);
  const chat = createChat(d, () => settings(), [], {
    characters: () => charactersFromFiles([file]), activity: (id) => characterActivityFromFiles([file], id), now: () => now,
  });
  const ask = async (q: string) => (await chat.send(q, undefined, "key:11111111")).messages.at(-1)!;
  expect(await ask("Which quests can I turn in?")).toMatchObject({ text: expect.stringContaining("Welcome · Ready to turn in"), sources: ["https://everloot.app/database/quests/34"] });
  expect((await ask("Show my quest progress for Records")).text).toContain("Recover field notes (2/5)");
  expect((await ask("What's next for quest 4183?")).text).toContain("Take Helendis’s message to Magistrate Solomon in Lakeshire");
  expect((await ask("What's next for quest 4184?")).text).toContain("No saved quest matches");
  expect((await ask("Where is my hearthstone bound?")).text).toContain("Last recorded hearthstone bind: Stormwind");
  expect((await ask("Where was my character last seen?")).text).toContain("Last recorded zone: Westfall");
  expect((await ask("Does my gear need repairs?")).text).toContain("Head: 0/40 · Broken");
  expect((await ask("Compare my head with item 2589")).sources).toContain("https://everloot.app/tools/item-compare?a=123&b=2589");
  expect((await ask("Find a head upgrade for me")).sources).toContain("https://everloot.app/tools/item-compare?a=123&mode=mage-head&realm=Forever");
  expect(mockAnswer).not.toHaveBeenCalled();
});

test("Desktop craft planning scopes learned recipes and stock to the selected account and house", async () => {
  const d = dir(), first = join(d, "Everloot.lua"), second = join(d, "Everloot-copy.lua");
  const now = new Date("2026-12-09T20:00:00Z"), at = now.getTime() / 1000;
  const save = (stock: number) => `EverlootDB = { version = "0.3.43", installId = "test", clientBuild = "71309", records = {}, inventoryCapture = true,
    roster = { ["11111111"] = { name = "Aly", realm = "Forever", faction = "Alliance" } },
    craftingKnown = { ["11111111"] = { [171] = { updatedAt = ${at}, recipes = {
      [12044] = { recipeId = 12044, learned = true, name = "Simple Linen Pants", itemId = 10045, minimum = 1, maximum = 2,
        reagents = { { itemId = 2589, count = 2 }, { itemId = 2589, count = 1 } } },
    } } } },
    inventory = { ["11111111"] = { bags = { complete = true, observedAt = ${at}, items = { [2589] = ${stock} } },
      bank = { complete = true, observedAt = ${at}, items = { [2589] = 2 } } } },
    vendorUnitPrices = { ["11111111"] = { [2589] = { copper = 2200, at = ${at}, build = "71309" } } },
    ledger = { sales = { { key = "11111111", itemId = 10045, status = "paid", count = 2, total = 17000, at = ${at} },
      { key = "22222222", itemId = 10045, status = "paid", count = 100, total = 200000, at = ${at} } } },
  }`;
  writeFileSync(first, save(1));
  writeFileSync(second, save(15));
  const files = [first, second];
  const chat = createChat(d, () => settings(), [], {
    characters: () => charactersFromFiles(files), now: () => now,
    recipe: (id, recipeId) => characterRecipeFromFiles(files, id, recipeId),
    prices: () => ({
      realms: ["Alliance", "Horde", "Neutral"].map((house) => ({ realm: "forever", house, dataAsOf: "2026-12-09", items: 1 })),
      rows: new Map([
        ["forever|alliance", ";2589,5000,4000,5100,8,2026-12-09,3;"],
        ["forever|horde", ";2589,20,10,45,500,2026-12-09,3;"],
        ["forever|neutral", ";2589,200,150,200,3,2026-12-03,3;"],
      ]),
    }),
  });
  const [one, other] = charactersFromFiles(files).characters;
  const ask = async (id: string) => (await chat.send("Can I craft 2 batches of recipe 12044?", undefined, id)).messages.at(-1)!;
  const result = await ask(one.id);
  expect(result.text).toContain("2 crafts yield 2–4");
  expect(result.text).toContain("Item 2589 ×6 · 1 in bags · withdraw 2 · still need 3");
  expect(result.text).toContain("Alliance AH from 2026-12-09: 40s 0c");
  expect(result.text).toContain("Your vendor quote from 2026-12-09: 22s 0c per unit");
  expect(result.text).toContain("2 sold, 1g 70s in net sale proceeds");
  expect(result.text).not.toMatch(/Horde AH|Neutral AH/);
  expect((await ask(other.id)).text).toContain("15 in bags · still need 0");
  expect((await chat.send("Can I craft Simple Linen Pants?", undefined, one.id)).messages.at(-1)?.text).toContain("Simple Linen Pants was recorded as learned");
  expect(mockAnswer).not.toHaveBeenCalled();
});

test("Desktop Chat answers stock, sales and farming from the chosen account without sending them to the model", async () => {
  const folder = dir(), first = join(folder, "Everloot.lua"), copy = join(folder, "Everloot-copy.lua");
  const now = new Date("2026-12-15T20:00:00Z"), at = now.getTime() / 1000;
  const save = (stock: number, inventoryCapture: boolean) => `EverlootDB = { version = "0.3.46", installId = "test", records = {},
    roster = { ["11111111"] = { name = "Aly", realm = "Forever", faction = "Alliance" } },
    inventoryCapture = ${inventoryCapture}, inventory = { ["11111111"] = {
      bags = { complete = true, observedAt = ${at}, items = { [2589] = ${stock} } },
      bank = { complete = true, observedAt = ${at - 3600}, items = {} },
      mail = { complete = true, observedAt = ${at}, items = { [2589] = 99 } } } },
    craftingKnown = { ["11111111"] = { [1] = { updatedAt = ${at}, recipes = {
      [123] = { recipeId = 123, name = "Test linen craft", learned = true, itemId = 2589, minimum = 1, maximum = 2,
        reagents = {{ itemId = 2672, count = 2 }} },
      [321] = { recipeId = 321, name = "Cooldown-only craft", learned = true, cooldownLimited = true, itemId = 2589, minimum = 1, maximum = 1,
        reagents = {{ itemId = 2672, count = 1 }} },
    } } } },
    ownedListings = { ["11111111"] = { observedAt = ${at - 120}, visitedHouse = "Neutral", items = ${inventoryCapture
      ? '{{ itemId = 2589, name = "Linen Cloth", quantity = 5, buyout = 1000, seconds = 60 }}' : '{}'} } },
    ledger = { sales = { { key = "11111111", itemId = 2589, itemName = "Linen Cloth", status = "paid", count = 2, total = 1200, at = ${at} },
      { key = "22222222", itemName = "Other character’s sale", status = "paid", count = 20, total = 80000, at = ${at} },
      { key = "11111111", itemName = "Pending sale", status = "pending", count = 1, total = 3, at = ${at} } } },
    gph = { sessions = { { v = 1, characterKey = "11111111", character = "Aly", realm = "Forever", zone = "Westfall", zones = { "Westfall" },
      startedAt = "2026-12-15T18:30:00Z", endedAt = "2026-12-15T19:00:00Z", seconds = 1800,
      money = { loot = 3000, quest = 0, vendor = 500 }, itemValue = 7000, total = 10000 },
      { v = 1, character = "Aly", realm = "Forever", zone = "Unverified old session",
        startedAt = "2026-12-15T18:30:00Z", endedAt = "2026-12-15T19:00:00Z", seconds = 1800,
        money = { loot = 99999, quest = 0, vendor = 0 }, itemValue = 0, total = 99999 } } }
  }`;
  writeFileSync(first, save(5, true));
  writeFileSync(copy, save(29, false));
  const files = [first, copy];
  const characters = () => charactersFromFiles(files);
  const [one, other] = characters().characters;
  const resolveItem = vi.fn(async (name: string) => name === "Linen Cloth" ? { id: 2589 } : { query: name });
  const chat = createChat(folder, () => settings(), [], {
    characters, now: () => now, activity: (id) => characterActivityFromFiles(files, id),
    resolveItem,
    prices: () => ({ realms: ["Alliance", "Horde", "Neutral"].map((house) => ({ realm: "forever", house, dataAsOf: "2026-12-15", items: 1 })),
      rows: new Map([["forever|alliance", ";2589,5000,4000,5100,8,2026-12-15,3;2672,100,90,120,8,2026-12-15,3;"], ["forever|horde", ";2589,30,20,50,7,2026-12-15,3;"],
        ["forever|neutral", ";2589,9000,8000,10000,5,2026-12-15,3;"]]) }),
  });
  const ask = async (question: string, id = one.id) => (await chat.send(question, undefined, id)).messages.at(-1)!;
  const stock = await ask("How many of item 2589 do I have?");
  expect(stock).toMatchObject({ localOnly: true });
  expect(stock.text).toContain("Bags: 5");
  expect(stock.text).toContain("Bank: 0");
  expect(stock.text).toContain("last saved count");
  expect(stock.text).toContain("Alliance AH from 2026-12-15");
  expect(stock.text).toContain("Neutral AH from 2026-12-15");
  expect(stock.text).not.toMatch(/Horde AH|99|29/);
  expect((await ask("How many of item 2589 do I have?", other.id)).text).toContain("Bags: unknown");
  expect((await ask("How many Linen Cloth do I have in my bags?")).text).toContain("Bags: 5");
  expect(resolveItem.mock.calls).toEqual([["Linen Cloth"]]);
  expect((await ask("Show my stock for Cloth")).text).toContain("couldn’t resolve a single item");
  const listings = await ask("What auctions do I have listed?");
  expect(listings).toMatchObject({ localOnly: true });
  expect(listings.text).toContain("Visited the Neutral auction house");
  expect(listings.text).toContain("Linen Cloth ×5 · 10s 0c buyout for the lot");
  expect(listings.text).toContain("Estimated end passed");
  expect((await ask("Show my active auctions", other.id)).text).toContain("reported zero active listings at that check");
  const sales = await ask("What did I sell this week?");
  expect(sales.text).toContain("Linen Cloth ×2");
  expect(sales.text).not.toMatch(/Other character’s sale|Pending sale/);
  const suggestions = await ask("What should I craft to sell?");
  expect(suggestions.text).toContain("Test linen craft · 4s 0c estimated margin per craft · 2 units sold");
  expect(suggestions.text).not.toContain("Cooldown-only craft");
  const farm = await ask("How did my last farming session go?");
  expect(farm.text).toContain("Westfall");
  expect(farm.text).toContain("2g 0s per hour estimated");
  expect(farm.text).not.toContain("Unverified old session");
  expect((await ask("Where did I make the most gold per hour?")).text).toContain("Westfall · 2g 0s per hour estimated · 1 session, 30 min");
  expect((await ask("What character data is saved?")).text).toContain("Bags · 2026-12-15T20:00:00.000Z");
  expect(mockAnswer).not.toHaveBeenCalled();
  mockAnswer.mockResolvedValueOnce(reply("Public search result"));
  await chat.send("Where is Stormwind?");
  expect(mockAnswer.mock.calls[0][0].history).toEqual([]);
});

test("Desktop Chat falls back to the saved balance for a stale, stopped, partial or different character's log", async () => {
  const folder = dir();
  mkdirSync(join(folder, "Logs"));
  const log = join(folder, "Logs", "General.log");
  const now = new Date("2026-12-15T20:00:00Z"), at = now.getTime() / 1000;
  const chat = createChat(folder, () => settings(), [], {
    now: () => now, liveGold: () => readLiveGold(folder, now.getTime()),
    characters: () => ({ characters: [{ id: "key:11111111", character: "Aly", realm: "Forever",
      history: [{ at: "2026-12-15T19:59:00Z", copper: 10000 }] } as ReturnType<typeof charactersFromFiles>["characters"][number]], progress: [] }),
  });
  const ask = async () => (await chat.send("How much gold do I have?", undefined, "key:11111111")).messages.at(-1)!;
  const marker = `[N][Lua] EVL-FEED/1 11111111 ${at - 1} 42000\r\n`;
  writeFileSync(log, marker);
  expect((await ask()).text).toContain("4g 20s");
  for (const next of [
    `[N][Lua] EVL-FEED/1 11111111 ${at - 26} 99\n`,
    `[N][Lua] EVL-FEED/1 11111111 ${at + 1} 99\n`,
    marker + `EVL-FEED/1 22222222 ${at} 99000\n`,
    marker + `EVL-FEED/1 11111111 ${at} -\n`,
    marker + `EVL-FEED/1 11111111 ${at}`,
  ]) {
    writeFileSync(log, next);
    expect((await ask()).text).toContain("last saved gold observation");
  }
  expect(mockAnswer).not.toHaveBeenCalled();
});

test("an empty question and a question while busy do nothing", async () => {
  const chat = createChat(dir(), () => settings());
  expect((await chat.send("   ")).messages).toEqual([]);
  let release!: (r: ReturnType<typeof reply>) => void;
  mockAnswer.mockReturnValueOnce(new Promise((res) => { release = res; }));
  const first = chat.send("one");
  expect(chat.info().busy).toBe(true);
  expect((await chat.send("two")).messages.map((m) => m.text)).toEqual(["one"]);
  release(reply("answer"));
  expect((await first).messages.map((m) => m.text)).toEqual(["one", "answer"]);
  expect(mockAnswer).toHaveBeenCalledTimes(1);
});

test("a failed answer keeps the question, reports the error and clears it on the next send", async () => {
  const chat = createChat(dir(), () => settings());
  mockAnswer.mockRejectedValueOnce(new Error("MCP unreachable"));
  const failed = await chat.send("hello");
  expect(failed.error).toBe("MCP unreachable");
  expect(failed.busy).toBe(false);
  expect(failed.messages.map((m) => m.role)).toEqual(["user"]);
  mockAnswer.mockResolvedValueOnce(reply("hi"));
  expect((await chat.send("again")).error).toBeNull();
});

test("the transcript keeps the newest hundred messages", async () => {
  const d = dir();
  writeFileSync(join(d, "chat.json"), JSON.stringify(Array.from({ length: 120 }, (_, i) => ({ role: "user", text: `m${i}`, at: "", model: null, sources: [], steps: [] }))));
  const chat = createChat(d, () => settings());
  expect(chat.info().messages).toHaveLength(100);
  expect(chat.info().messages[0].text).toBe("m20");
  mockAnswer.mockResolvedValueOnce(reply("a"));
  const after = await chat.send("q");
  expect(after.messages).toHaveLength(100);
  expect(after.messages.at(-1)?.text).toBe("a");
});

test("the target is the public mount without a token and the token endpoint with one", async () => {
  const d = dir();
  expect(createChat(d, () => settings()).info()).toMatchObject({ mcpUrl: "https://example.test/mcp/public", withToken: false });
  const tokenFile = join(d, "token.txt");
  writeFileSync(tokenFile, "tok-123\n");
  const withToken = createChat(d, () => settings({ ask: { enabled: true, mcpUrl: "https://example.test/mcp", tokenFile } }));
  expect(withToken.info()).toMatchObject({ mcpUrl: "https://example.test/mcp", withToken: true });
  mockAnswer.mockResolvedValueOnce(reply("ok"));
  await withToken.send("q");
  expect(mockAnswer.mock.calls[0][0].mcp).toEqual({ url: "https://example.test/mcp", token: "tok-123" });
  // An empty or missing token file falls back to the public mount.
  writeFileSync(tokenFile, "");
  expect(withToken.info()).toMatchObject({ mcpUrl: "https://example.test/mcp/public", withToken: false });
});

test("signed in, the public mount gets the account key; a token file still wins", async () => {
  const d = dir();
  const key = `evl_${"0f".repeat(32)}`;
  writeFileSync(join(d, ACCOUNT_KEY_FILE), key + "\n");
  writeKeyOrigin(d, "https://example.test");
  const chat = createChat(d, () => settings());
  expect(chat.info()).toMatchObject({ mcpUrl: "https://example.test/mcp/public", withToken: false });
  mockAnswer.mockResolvedValueOnce(reply("ok"));
  await chat.send("q");
  expect(mockAnswer.mock.calls[0][0].mcp).toEqual({ url: "https://example.test/mcp/public", token: key });
  const tokenFile = join(d, "token.txt");
  writeFileSync(tokenFile, "tok-123\n");
  mockAnswer.mockResolvedValueOnce(reply("ok"));
  await createChat(d, () => settings({ ask: { enabled: true, mcpUrl: "https://example.test/mcp", tokenFile } })).send("q");
  expect(mockAnswer.mock.calls[1][0].mcp).toEqual({ url: "https://example.test/mcp", token: "tok-123" });
});

test("the mode names the first provider with its model, and the picker's entry goes in front of hand-written ones", () => {
  const d = dir();
  const chat = createChat(d, () => settings());
  expect(chat.info()).toMatchObject({ mode: "plain search", provider: null });
  writeFileSync(join(d, "config.json"), JSON.stringify({ providers: [{ type: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKeyFile: "k.txt" }] }));
  expect(chat.info()).toMatchObject({ mode: "api.deepseek.com:deepseek-chat with tools", provider: null });
  chat.setProvider({ kind: "anthropic", key: `sk-ant-${"a".repeat(30)}`, model: "claude-haiku-5-5" });
  expect(chat.info()).toMatchObject({ mode: "anthropic:claude-haiku-5-5 with tools", provider: { kind: "anthropic", model: "claude-haiku-5-5", baseUrl: null } });
  // The hand-written provider stays behind the picked one rather than being dropped.
  expect(JSON.parse(readFileSync(join(d, "config.json"), "utf8")).providers.map((p: { type: string }) => p.type)).toEqual(["anthropic", "openai-compatible"]);
  chat.removeProvider();
  expect(chat.info()).toMatchObject({ mode: "api.deepseek.com:deepseek-chat with tools", provider: null });
  // Saved by hand with a byte order mark: still read.
  writeFileSync(join(d, "config.json"), "\uFEFF" + JSON.stringify({ providers: [{ type: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "qwen3" }] }));
  expect(chat.info().mode).toBe("localhost:qwen3 with tools");
  writeFileSync(join(d, "config.json"), JSON.stringify({ providers: [{ type: "openai", apiKey: "inline" }] }));
  expect(chat.info().mode).toMatch(/^config.json: providers\[0\]/);
});

test("clear empties the transcript on disk too", async () => {
  const d = dir();
  mockAnswer.mockResolvedValueOnce(reply("a"));
  const chat = createChat(d, () => settings());
  await chat.send("q");
  expect(chat.clear().messages).toEqual([]);
  expect(existsSync(join(d, "chat.json"))).toBe(true);
  expect(JSON.parse(readFileSync(join(d, "chat.json"), "utf8"))).toEqual([]);
});

test("clear waits while an answer is being written, so the question stays with its answer", async () => {
  const chat = createChat(dir(), () => settings());
  let release!: (r: ReturnType<typeof reply>) => void;
  mockAnswer.mockReturnValueOnce(new Promise((res) => { release = res; }));
  const pending = chat.send("q");
  expect(chat.clear().messages.map((m) => m.text)).toEqual(["q"]);
  release(reply("a"));
  expect((await pending).messages.map((m) => [m.role, m.text])).toEqual([["user", "q"], ["assistant", "a"]]);
  expect(chat.clear().messages).toEqual([]);
});

test("Stop keeps the question and the text so far, marked stopped, saved, with no error; the next question works", async () => {
  const d = dir();
  const chat = createChat(d, () => settings());
  // The agent returns what had arrived when its signal aborts, as both provider loops do.
  mockAnswer.mockImplementationOnce((o) => new Promise((res) => { o.signal!.addEventListener("abort", () => res({ ...reply("Baron Ged"), model: "qwen3", stopped: true })); }));
  const pending = chat.send("bindings?");
  expect(chat.info().busy).toBe(true);
  chat.stop();
  const stopped = await pending;
  expect(stopped).toMatchObject({ busy: false, error: null });
  expect(stopped.messages.map((m) => [m.role, m.text, m.stopped])).toEqual([["user", "bindings?", undefined], ["assistant", "Baron Ged", true]]);
  expect(JSON.parse(readFileSync(join(d, "chat.json"), "utf8"))[1]).toMatchObject({ text: "Baron Ged", model: "qwen3", stopped: true });
  mockAnswer.mockResolvedValueOnce(reply("Molten Core."));
  const next = await chat.send("where?");
  expect(next.messages.map((m) => m.text)).toEqual(["bindings?", "Baron Ged", "where?", "Molten Core."]);
  expect(next.messages[3].stopped).toBeUndefined();
  expect(chat.clear().messages).toEqual([]);
});

test("Stop before anything was written is not an error either", async () => {
  const chat = createChat(dir(), () => settings());
  mockAnswer.mockImplementationOnce((o) => new Promise((_res, rej) => { o.signal!.addEventListener("abort", () => rej(new Error("This operation was aborted"))); }));
  const pending = chat.send("q");
  chat.stop();
  const r = await pending;
  expect(r).toMatchObject({ busy: false, error: null });
  expect(r.messages.map((m) => [m.role, m.text, m.stopped])).toEqual([["user", "q", undefined], ["assistant", "", true]]);
});
