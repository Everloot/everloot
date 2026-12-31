import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MCP_TOOL_NAMES, MCP_TOOLS, type IntakeRecord } from "@everloot/protocol";
import type { PublicationState } from "@kb/publication";
import type { PlayerStore } from "./player-store";

/**
 * The public tools against a bucket that holds only the files the stored-views job writes (#2267). Every way to read
 * all the uploads throws here, so a tool that goes back to them during a request fails this file.
 */
const hoisted = vi.hoisted(() => ({
  corpus: vi.fn(), census: vi.fn(), sharing: vi.fn(), aggregates: vi.fn(), players: null as PlayerStore | null,
  gameFiles: null as { names: Map<number, unknown>; tips: Map<number, unknown> } | null,
}));
vi.mock("next/cache", () => ({ unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("./upload-store", async (actual) => ({
  ...(await actual<typeof import("./upload-store")>()),
  uploadStore: {
    loadCorpus: hoisted.corpus, loadCorpusTagged: hoisted.corpus, loadCensus: hoisted.census, forgetReads: () => {},
    loadMarket: async () => ({ state: null, dataAsOf: null, unreachable: true }),
    loadCompletion: async () => ({ state: null, dataAsOf: null, unreachable: true }),
  },
  sharingStore: { loadState: hoisted.sharing, authorityMark: async () => markAt(await hoisted.sharing(), Date.now()) },
}));
vi.mock("./aggregate-store", async (actual) => ({ ...(await actual<typeof import("./aggregate-store")>()), loadStoredAggregates: hoisted.aggregates }));
vi.mock("./player-store", async (actual) => ({ ...(await actual<typeof import("./player-store")>()), playerStore: () => hoisted.players }));
// The game files, only for the tests that set them; the others read as this environment has them.
vi.mock("@/lib/game-assets", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/game-assets")>();
  return {
    ...actual,
    loadItemNames: async (...args: Parameters<typeof actual.loadItemNames>) => hoisted.gameFiles ? { names: hoisted.gameFiles.names } : actual.loadItemNames(...args),
    loadSiteAssets: async (...args: Parameters<typeof actual.loadSiteAssets>) => hoisted.gameFiles ? {} : actual.loadSiteAssets(...args),
    readItemTips: async (...args: Parameters<typeof actual.readItemTips>) => hoisted.gameFiles
      ? { tips: hoisted.gameFiles.tips, icons: new Map(), unreachable: false, degraded: false, indexed: true, malformed: false }
      : actual.readItemTips(...args),
  };
});
vi.mock("./changes", () => ({ loadTimeline: async () => [] }));

import { createToolHandlers, type ToolName } from "@kb/mcp-server";
import { openDb, type DB } from "@kb/db";
import { readItemFiles } from "@kb/item-files";
import { z } from "zod";
import { anonymousAggregates } from "./aggregate-store";
import { TOOL_ARGS } from "./docs/examples";
import { forgetStoredGuildLadder, GUILD_LADDER_KEY, writeGuildLadder } from "./guild-ladder-store";
import { itemFilesFor } from "./item-file-facts";
import { toolLoaders } from "./mcp-mount";
import { createCloudPlayerStore, createMemoryPlayerStore } from "./player-store";
import { forgetStoredProfessions, PROFESSIONS_KEY, writeProfessions } from "./profession-store";
import { markAt } from "./sharing-store";
import { loadShownNames } from "./shown-item-names";
import { forgetSharedFacts, SHARED_FACTS_KEY, writeSharedFacts } from "./shared-facts-store";

const AT = "2026-11-12T00:00:00.000Z";
const REALM = "Forever Pioneer";
const base = (installId: string, n: number) => ({ installId, eventId: `${installId}:${n}`, capturedAt: AT });
const three = <T,>(row: (installId: string) => T) => ["a", "b", "c"].map(row);
const officer = { claimToken: "x".repeat(16), guildName: "Iron Oath", realm: REALM };
const records = [
  ...three((id) => ({ ...base(id, 1), kind: "recipe_seen", profession: "Alchemy", recipe: "Minor Healing Potion", skillMin: 1, skillMax: 60, points: 1, reagents: [{ item: "Peacebloom", count: 1 }] })),
  // Two installs only: stays below the three-install rule on both paths.
  ...["a", "b"].map((id) => ({ ...base(id, 2), kind: "recipe_seen", profession: "Alchemy", recipe: "Weak Troll's Blood Potion", skillMin: 60, skillMax: 90, points: 1, reagents: [{ item: "Mageroyal", count: 1 }] })),
  ...three((id) => ({ ...base(id, 3), kind: "price_seen", item: "Peacebloom", copper: 12 })),
  ...["o1", "o2"].flatMap((id) => [
    { ...base(id, 1), ...officer, kind: "guild_snapshot", faction: "alliance", members: [{ name: "Ada", rank: "Officer", level: 60, class: "Mage" }, { name: "Bram", rank: "Member", level: 58, class: "Druid" }] },
    { ...base(id, 2), ...officer, kind: "raid_lockout", instance: "Molten Core", difficulty: "40", bossesKilled: ["Lucifron"], resetAt: "2026-11-18T00:00:00Z" },
  ]),
  { ...base("mine", 1), kind: "collection_catalog", collection: "mounts", source: "vendor", itemId: 10 },
  { ...base("mine", 2), kind: "collection_catalog", collection: "mounts", source: "drop", itemId: 11 },
  { ...base("mine", 3), kind: "collection_owned", collection: "mounts", itemId: 10 },
  { ...base("other", 1), kind: "collection_owned", collection: "mounts", itemId: 4242 },
  { ...base("mine", 4), kind: "gold_snapshot", character: "Ada", realm: REALM, currentCopper: 123456, peakCopper: 234567 },
  { ...base("mine", 5), kind: "money_event", character: "Ada", realm: REALM, category: "loot", copper: 4040 },
  { ...base("other", 2), kind: "gold_snapshot", character: "Bram", realm: REALM, currentCopper: 777777, peakCopper: 888888 },
] as unknown as IntakeRecord[];
const corpus = { uploads: 8, records, dataAsOf: AT, unreachable: false };
const grant = { tokenHash: "a".repeat(64), installId: "mine", realm: REALM, subject: "Ada", subjectType: "character", categories: ["gold"], createdAt: AT, expiresAt: "2026-11-13T00:00:00.000Z" };
const sharing = { suppressions: [], grants: [grant] } as unknown as PublicationState;

/** The four tools that got a file of their own, each on a subject the fixture fills. world_map_near is in mcp-stored-facts.test.ts. */
const CALLS = {
  profession_path: { profession: "Alchemy", fromSkill: 1, toSkill: 90 },
  guild_board: { guildName: "Iron Oath", realm: REALM },
  collection_gap: { collection: "mounts", ownerInstallId: "mine" },
  gold_ledger: { character: "Ada", realm: REALM },
} satisfies Partial<Record<ToolName, object>>;
type Own = keyof typeof CALLS;
const OWN = Object.keys(CALLS) as Own[];
const FILE_OF: Record<Own, string> = {
  profession_path: PROFESSIONS_KEY, guild_board: GUILD_LADDER_KEY, collection_gap: SHARED_FACTS_KEY, gold_ledger: SHARED_FACTS_KEY,
};
const NOT_NOW = /not available right now/i;

const files = new Map<string, { body: string; headers: Record<string, string> }>();
let db: DB;
type Answer = { text: string; structured?: unknown };
type Handler = (args: unknown) => Promise<Answer>;
const ask = async (tool: (typeof MCP_TOOL_NAMES)[number], args: object, options = toolLoaders()) =>
  (createToolHandlers(db, options)[tool] as unknown as Handler)(z.object(MCP_TOOLS[tool].inputSchema).parse(args));
const forget = () => { forgetStoredProfessions(); forgetStoredGuildLadder(); forgetSharedFacts(); };
/** Reads of all the uploads are for the job. After it they throw again. */
async function runJob() {
  hoisted.corpus.mockResolvedValue(corpus);
  const run = { added: 1, dataAsOf: AT };
  await writeProfessions(run);
  await writeGuildLadder(run);
  await writeSharedFacts(run, { read: async () => ({ authority: markAt(await hoisted.sharing(), Date.now()).key, corpus }) });
  hoisted.corpus.mockReset().mockRejectedValue(new Error("a public tool read every upload"));
}

beforeEach(async () => {
  files.clear(); forget();
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT);
  for (const name of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(name, "synthetic");
  vi.stubEnv("EVERLOOT_GUILDS", "");
  vi.stubGlobal("fetch", async (input: Request) => {
    const url = new URL(input.url);
    if (url.hostname !== "synthetic.r2.cloudflarestorage.com") throw new Error(`unexpected read of ${url.hostname}`);
    const key = url.pathname.replace("/synthetic/", "");
    if (input.method === "PUT") {
      files.set(key, { body: await input.text(), headers: Object.fromEntries([...input.headers].filter(([k]) => k.startsWith("x-amz-meta-"))) });
      return new Response(null);
    }
    const file = files.get(key);
    return file ? new Response(input.method === "HEAD" ? null : file.body, { headers: file.headers }) : new Response(null, { status: 404 });
  });
  hoisted.gameFiles = null;
  hoisted.players = createMemoryPlayerStore(() => new Date(AT));
  hoisted.sharing.mockReset().mockImplementation(async () => structuredClone(sharing));
  hoisted.census.mockReset().mockResolvedValue({ rows: [], dataAsOf: null, unreachable: true });
  hoisted.aggregates.mockReset().mockResolvedValue(anonymousAggregates(corpus));
  db = openDb(":memory:");
  await runJob();
});
afterEach(() => { db.close(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test.each(OWN)("%s answers from its stored file exactly as from the uploads", async (tool) => {
  const read = vi.fn(async () => corpus);
  const fromUploads = await ask(tool, CALLS[tool], { ...toolLoaders(), storedFacts: undefined, storedOnly: undefined, corpus: read });
  expect(read).toHaveBeenCalled();
  const fromFile = await ask(tool, CALLS[tool]);
  expect(fromFile).toEqual(fromUploads);
  expect(fromFile).toMatchObject({ structured: { connected: true, dataAsOf: AT } });
  expect(fromFile.text).not.toMatch(NOT_NOW);
});

test("the fixture reaches each answer, and the three-install rule still holds in the stored one", async () => {
  const path = await ask("profession_path", CALLS.profession_path);
  expect(path.text).toContain("Minor Healing Potion");
  expect(path.text).not.toContain("Weak Troll's Blood Potion");
  expect((await ask("guild_board", CALLS.guild_board)).text).toMatch(/Ada[\s\S]*Lucifron|Lucifron[\s\S]*Ada/);
  expect(JSON.stringify(await ask("collection_gap", CALLS.collection_gap))).toContain("11");
  expect(JSON.stringify(await ask("gold_ledger", CALLS.gold_ledger))).toContain("123456");
});

test.each(["", "1"])("all public tools in a row never read every upload (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  for (const state of ["files present", "files missing"]) {
    if (state === "files missing") { files.clear(); forget(); hoisted.aggregates.mockResolvedValue(null); }
    for (const tool of MCP_TOOL_NAMES) {
      // A refusal in words ("no build with that code") is an answer; reading the uploads is not.
      const said = await ask(tool, TOOL_ARGS[tool]).then((a) => a.text, (err: Error) => err.message);
      expect(said, `${tool}, ${state}`).toBeTruthy();
      expect(said, `${tool}, ${state}`).not.toContain("read every upload");
    }
  }
  expect(hoisted.corpus).not.toHaveBeenCalled();
  for (const [opts] of hoisted.census.mock.calls) expect(opts).toEqual({ storedOnly: true });
});

test.each([["missing", null], ["broken", "<html>not the file</html>"]] as const)("a %s file stops only its own tools", async (_, body) => {
  for (const key of new Set(Object.values(FILE_OF))) {
    const kept = files.get(key)!;
    if (body === null) files.delete(key); else files.set(key, { ...kept, body });
    forget();
    for (const tool of OWN) {
      const answer = await ask(tool, CALLS[tool]);
      if (FILE_OF[tool] === key) {
        expect(answer, `${tool} without ${key}`).toMatchObject({ text: expect.stringMatching(NOT_NOW), structured: { connected: false, dataAsOf: null } });
      } else expect(answer.text, `${tool} without ${key}`).not.toMatch(NOT_NOW);
    }
    files.set(key, kept);
  }
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test("a character hidden after the job ran is gone from the next answer", async () => {
  expect(JSON.stringify(await ask("guild_board", CALLS.guild_board))).toContain("Ada");
  await hoisted.players!.suppress(REALM, "Ada");
  const after = JSON.stringify(await ask("guild_board", CALLS.guild_board));
  expect(after).not.toContain("Ada");
  expect(after).toContain("Bram");
});

test.each(["", "1"])("a guild hidden after the job ran is gone from the next answer (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  expect(JSON.stringify(await ask("guild_board", CALLS.guild_board))).toContain("Ada");
  await hoisted.players!.suppressGuild(REALM, "Iron Oath");
  for (const guildName of ["Iron Oath", " iron  oath ", "Iron-Oath"]) {
    const after = await ask("guild_board", { ...CALLS.guild_board, guildName });
    expect(JSON.stringify(after)).not.toMatch(/Ada|Bram|Lucifron/);
    expect(after.text).toBe("This guild asked to be hidden. Nothing about it is shown.");
  }
});

test.each(["", "1"])("a guild hidden while its board is being read is left out (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  const options = toolLoaders();
  const facts = options.storedFacts!;
  const answer = await ask("guild_board", CALLS.guild_board, { ...options, storedFacts: async (tool) => {
    const read = await facts(tool);
    await hoisted.players!.suppressGuild(REALM, "Iron Oath");
    return read;
  } });
  expect(JSON.stringify(answer)).not.toMatch(/Ada|Bram|Lucifron/);
});

test.each(["", "1"])("hidden guilds that cannot be read give no board (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  vi.spyOn(hoisted.players!, "hiddenGuilds").mockRejectedValue(new Error("down"));
  const answer = await ask("guild_board", CALLS.guild_board);
  expect(answer.text).toMatch(NOT_NOW);
  expect(JSON.stringify(answer)).not.toMatch(/Ada|Bram|Lucifron/);
});

/** The real store against an answer that arrives with status 200 but is not a list of hidden guilds. */
test.each(["", "1"])("a hide list that arrives broken gives no board (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  for (const body of ["", "null", "{}", '{"message":"busy"}', "[null]", "[{}]", '[{"realm_key":"forever pioneer"}]', '[{"realm_key":"forever pioneer","guild_key":null}]']) {
    const cloud = createCloudPlayerStore("https://db.example", "k", async () => new Response(body, { headers: { "content-range": "0-0/1" } }));
    vi.spyOn(hoisted.players!, "hiddenGuilds").mockImplementation(cloud.hiddenGuilds);
    const answer = await ask("guild_board", CALLS.guild_board);
    expect(answer.text, body).toMatch(NOT_NOW);
    expect(JSON.stringify(answer), body).not.toMatch(/Ada|Bram|Lucifron/);
  }
});

/** Sound rows that are only part of the list: the asked guild may be on the part that did not arrive. */
test.each(["", "1"])("a hide list that arrives in part gives no board (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  const other = JSON.stringify([{ realm_key: "forever pioneer", guild_key: "someone else" }]);
  for (const range of [null, "0-0/*", "0-0/2"]) {
    let calls = 0;
    const cloud = createCloudPlayerStore("https://db.example", "k", async () => (calls++ === 0
      ? new Response(other, { status: 206, headers: range ? { "content-range": range } : {} })
      : new Response("[]", { status: 206, headers: { "content-range": "*/2" } })));
    vi.spyOn(hoisted.players!, "hiddenGuilds").mockImplementation(cloud.hiddenGuilds);
    const answer = await ask("guild_board", CALLS.guild_board);
    expect(answer.text, String(range)).toMatch(NOT_NOW);
    expect(JSON.stringify(answer), String(range)).not.toMatch(/Ada|Bram|Lucifron/);
  }
  // The same list, whole: the board is back, so the answers above come from the missing part.
  const whole = createCloudPlayerStore("https://db.example", "k", async () => new Response(other, { headers: { "content-range": "0-0/1" } }));
  vi.spyOn(hoisted.players!, "hiddenGuilds").mockImplementation(whole.hiddenGuilds);
  expect((await ask("guild_board", CALLS.guild_board)).text).not.toMatch(NOT_NOW);
});

test("the connector search says when players' names could not be searched, in both blocks", async () => {
  const whole = await ask("search", { query: "zzqx" });
  expect(whole.structured).toEqual({ results: [] });
  hoisted.aggregates.mockResolvedValue(null);
  const short = await ask("search", { query: "zzqx" });
  expect(short.structured).toEqual({ results: [], note: expect.stringMatching(NOT_NOW) });
  expect(JSON.parse(short.text)).toEqual(short.structured);
  expect(z.object(MCP_TOOLS.search.outputSchema).strict().parse(short.structured)).toEqual(short.structured);
});

test.each(["", "1"])("a hide list that cannot be read is not an empty board (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  vi.spyOn(hoisted.players!, "hiddenPlayers").mockRejectedValue(new Error("down"));
  const answer = await ask("guild_board", CALLS.guild_board);
  expect(answer.text).toMatch(NOT_NOW);
  expect(JSON.stringify(answer)).not.toMatch(/Ada|Bram/);
});

test.each(["revoked", "expired", "hidden", "unreadable"])("shared facts stop at once when a share is %s after the job ran", async (change) => {
  const now = structuredClone(sharing);
  if (change === "revoked") now.grants[0]!.revokedAt = AT;
  if (change === "expired") vi.setSystemTime("2026-11-14T00:00:00Z");
  if (change === "hidden") now.suppressions.push({ realm: REALM, character: "Ada" });
  if (change === "unreadable") hoisted.sharing.mockRejectedValue(new Error("down"));
  else hoisted.sharing.mockResolvedValue(now);
  for (const tool of ["guild_board", "collection_gap", "gold_ledger"] as const) {
    expect((await ask(tool, CALLS[tool])).text, tool).toMatch(NOT_NOW);
  }
  // Agreed recipes belong to no player, so they still answer.
  expect((await ask("profession_path", CALLS.profession_path)).text).toContain("Minor Healing Potion");
});

test("one caller's question never returns another player's rows", async () => {
  const gap = JSON.stringify(await ask("collection_gap", CALLS.collection_gap));
  expect(gap).not.toMatch(/4242|other/);
  const gold = JSON.stringify(await ask("gold_ledger", CALLS.gold_ledger));
  expect(gold).not.toMatch(/777777|888888|Bram/);
});

/** One item for each way the item page's tooltip rule can go, with a tooltip in the files for all of them. */
const ITEMS = { agreedName: 101, publicDrop: 102, nameRuleOnly: 103, twoInstallsOnly: 104, unknown: 105 };
function itemSet() {
  hoisted.gameFiles = {
    names: new Map([[ITEMS.nameRuleOnly, { name: "Worn Shortsword" }]]),
    tips: new Map(Object.values(ITEMS).map((id) => [id, { label: "found in game files", level: 5, required: 0, lines: [] }])),
  };
  const set = anonymousAggregates(corpus);
  const named = (itemId: number, installs: string[]) => installs.map((installId) => ({ itemId, installId, name: `Item ${itemId}` }));
  const rate = (itemId: number, isPublic: boolean) => ({ itemId, public: isPublic });
  return { ...set, items: {
    ...set.items,
    names: [...named(ITEMS.agreedName, ["a", "b", "c"]), ...named(ITEMS.twoInstallsOnly, ["a", "b"])],
    rates: [rate(ITEMS.publicDrop, true), rate(ITEMS.twoInstallsOnly, false)],
  } } as unknown as typeof set;
}

test("item_page's file facts come from one read of the stored set, so one that disappears during the call is not replayed", async () => {
  hoisted.aggregates.mockReset().mockResolvedValueOnce(itemSet()).mockResolvedValue(null);
  expect(await toolLoaders().itemFiles!(ITEMS.agreedName)).toMatchObject({ status: "shown", itemLevel: 5 });
  expect(hoisted.aggregates).toHaveBeenCalledTimes(1);
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test.each([0, 1, 2, 3])("item_page never reads every upload when the stored set is gone after %i reads", async (reads) => {
  const set = itemSet();
  hoisted.aggregates.mockReset().mockResolvedValue(null);
  for (let i = 0; i < reads; i++) hoisted.aggregates.mockResolvedValueOnce(set);
  expect((await ask("item_page", { itemId: ITEMS.agreedName })).text).toBeTruthy();
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test("with no stored set from the start, item_page's file facts are unread", async () => {
  itemSet();
  hoisted.aggregates.mockReset().mockResolvedValue(null);
  expect(await readItemFiles(toolLoaders().itemFiles!, ITEMS.agreedName, { classes: [], subclasses: [], items: [] })).toMatchObject({ status: "unread" });
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test.each([
  ["agreedName", "shown"], ["publicDrop", "shown"], ["nameRuleOnly", "shown"], ["twoInstallsOnly", "withheld"], ["unknown", "withheld"],
] as const)("item_page and the website decide the same for %s: %s", async (kind, status) => {
  hoisted.aggregates.mockReset().mockResolvedValue(itemSet());
  const fromTool = await toolLoaders().itemFiles!(ITEMS[kind]);
  expect(fromTool).toMatchObject({ status });
  expect(fromTool).toEqual(await itemFilesFor(ITEMS[kind]));
  expect((await loadShownNames()).showsTip(ITEMS[kind])).toBe(status === "shown");
  expect(hoisted.corpus).not.toHaveBeenCalled();
});
