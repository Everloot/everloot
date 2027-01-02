// @vitest-environment jsdom
import { prerender } from "react-dom/static";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MCP_TOOLS, type IntakeRecord } from "@everloot/protocol";
import type { PublicationState } from "@kb/publication";
import type { PlayerStore } from "@/lib/player-store";

/**
 * The guild board, the collection gap and the gold ledger against a bucket that holds only the files the stored-views
 * job writes (#2399). Reading all the uploads throws here, so a page that goes back to them during a request fails.
 */
const hoisted = vi.hoisted(() => ({ corpus: vi.fn(), mark: vi.fn(), sharing: vi.fn(), players: null as PlayerStore | null }));
vi.mock("next/cache", () => ({ unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, usePathname: () => "/tools" }));
vi.mock("@/lib/upload-store", async (actual) => ({
  ...(await actual<typeof import("@/lib/upload-store")>()),
  uploadStore: {
    loadCorpus: hoisted.corpus, loadCorpusTagged: hoisted.corpus, forgetReads: () => {},
    loadCorpusMark: hoisted.mark,
  },
  sharingStore: { loadState: hoisted.sharing, authorityMark: async () => markAt(await hoisted.sharing(), Date.now()) },
}));
vi.mock("@/lib/player-store", async (actual) => ({ ...(await actual<typeof import("@/lib/player-store")>()), playerStore: () => hoisted.players }));
// The signed-in part of the gold page has its own tests, and coins are drawn as icons: the answer is compared as words.
vi.mock("@/app/tools/gold-ledger/SyncedGold", () => ({ default: () => null, readGoldLedger: async () => ({ state: "disabled" }) }));
vi.mock("@/app/tools/gold-ledger/LocalLedger", () => ({ default: () => null }));
vi.mock("@/components/ui/Coins", async (actual) => ({ ...(await actual<typeof import("@/components/ui/Coins")>()), MoneyText: ({ text }: { text: string }) => text }));

import { createToolHandlers } from "@kb/mcp-server";
import { openDb } from "@kb/db";
import { z } from "zod";
import { forgetStoredGuildLadder, GUILD_LADDER_KEY, writeGuildLadder } from "@/lib/guild-ladder-store";
import { toolLoaders } from "@/lib/mcp-mount";
import { createMemoryPlayerStore } from "@/lib/player-store";
import { forgetSharedFacts, SHARED_FACTS_KEY, writeSharedFacts } from "@/lib/shared-facts-store";
import { markAt } from "@/lib/sharing-store";
import CollectionsPage from "./collections/page";
import GoldLedgerPage from "./gold-ledger/page";
import GuildBoardPage from "./guild-board/page";

const AT = "2026-11-12T00:00:00.000Z";
/** The stored file's date, as the page writes it and as the tool does. */
const PAGE_AGE = "Data as of Nov 12, 2026, 00:00 UTC";
const TOOL_AGE = "Data as of 2026-11-12 00:00 UTC.";
const REALM = "Forever Pioneer";
const base = (installId: string, n: number) => ({ installId, eventId: `${installId}:${n}`, capturedAt: AT });
const officer = { claimToken: "x".repeat(16), guildName: "Iron Oath", realm: REALM };
const records = [
  ...["o1", "o2"].flatMap((id) => [
    { ...base(id, 1), ...officer, kind: "guild_snapshot", faction: "alliance", members: [{ name: "Ada", rank: "Officer", level: 60, class: "Mage" }, { name: "Bram", rank: "Member", level: 58, class: "Druid" }] },
    { ...base(id, 2), ...officer, kind: "raid_lockout", instance: "Molten Core", difficulty: "40", bossesKilled: ["Lucifron"], resetAt: "2026-11-18T00:00:00Z" },
  ]),
  ...["mine", "a", "b"].flatMap((id) => [
    { ...base(id, 1), kind: "collection_catalog", collection: "mounts", source: "vendor", itemId: 10 },
    { ...base(id, 2), kind: "collection_catalog", collection: "mounts", source: "drop", itemId: 11 },
  ]),
  { ...base("mine", 3), kind: "collection_owned", collection: "mounts", itemId: 10 },
  { ...base("other", 1), kind: "collection_owned", collection: "mounts", itemId: 4242 },
  { ...base("mine", 4), kind: "gold_snapshot", character: "Ada", realm: REALM, currentCopper: 123456, peakCopper: 234567 },
  { ...base("other", 2), kind: "gold_snapshot", character: "Bram", realm: REALM, currentCopper: 777777, peakCopper: 888888 },
] as unknown as IntakeRecord[];
const corpus = { uploads: 8, records, dataAsOf: AT, unreachable: false };
const grant = { tokenHash: "a".repeat(64), installId: "mine", realm: REALM, subject: "Ada", subjectType: "character", categories: ["gold"], createdAt: AT, expiresAt: "2026-11-13T00:00:00.000Z" };
const sharing = { suppressions: [], grants: [grant] } as unknown as PublicationState;

/** Each page with its question, the public tool that answers the same one, and the stored file both read. */
const PAGES = {
  guild: { page: GuildBoardPage, search: { guild: "Iron Oath", realm: REALM }, tool: "guild_board", args: { guildName: "Iron Oath", realm: REALM }, file: GUILD_LADDER_KEY },
  gap: { page: CollectionsPage, search: { view: "gap", collection: "mounts", install: "mine" }, tool: "collection_gap", args: { collection: "mounts", ownerInstallId: "mine" }, file: SHARED_FACTS_KEY },
  gold: { page: GoldLedgerPage, search: { character: "Ada", realm: REALM }, tool: "gold_ledger", args: { character: "Ada", realm: REALM }, file: SHARED_FACTS_KEY },
} as const;
type Name = keyof typeof PAGES;
const NAMES = Object.keys(PAGES) as Name[];
const SHARED: Name[] = ["gap", "gold"];

const files = new Map<string, { body: string; headers: Record<string, string> }>();
const forget = () => { forgetStoredGuildLadder(); forgetSharedFacts(); };

/** The whole page as a visitor gets it, with everything that streams in: its words, and the answer's own block. */
async function open(name: Name, search: Record<string, string> = {}) {
  const Page = PAGES[name].page as (props: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
  const { prelude } = await prerender(await Page({ searchParams: Promise.resolve({ ...PAGES[name].search, ...search }) }));
  const doc = new DOMParser().parseFromString(await new Response(prelude as ReadableStream).text(), "text/html");
  doc.querySelectorAll("script, style").forEach((el) => el.remove());
  return { text: doc.body.textContent ?? "", answer: doc.querySelector("pre")?.textContent ?? null };
}
/** The public tool's own answer, and the lines it adds after it: the page's address and the date, which the page shows itself. */
async function askTool(name: Name): Promise<{ answer: string; footer: string }> {
  const db = openDb(":memory:");
  try {
    const { tool, args } = PAGES[name];
    const handler = createToolHandlers(db, toolLoaders())[tool] as unknown as (args: unknown) => Promise<{ text: string }>;
    const { text } = await handler(z.object(MCP_TOOLS[tool].inputSchema).parse(args));
    const end = text.indexOf("\nMore: ");
    return { answer: text.slice(0, end), footer: text.slice(end) };
  } finally { db.close(); }
}
/** The page opened, and said it cannot answer now: no figure, no name, no "nothing found". */
function expectNotNow(shown: { text: string; answer: string | null }, why: string) {
  expect(shown.text, why).toContain("Not available right now.");
  expect(shown.text, why).not.toMatch(/Lucifron|Bram|12g 34s|23g 45s|No agreed|No guild board yet|No collection list yet|No gold|Missing/);
  expect(hoisted.corpus, why).not.toHaveBeenCalled();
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
  hoisted.players = createMemoryPlayerStore(() => new Date(AT));
  // Uploads newer than the stored files: their time must never be given as the date of what a stored file says.
  hoisted.mark.mockReset().mockResolvedValue({ dataAsOf: "2026-11-12T20:00:00.000Z", unreachable: false });
  hoisted.sharing.mockReset().mockImplementation(async () => structuredClone(sharing));
  // The job may read the uploads; from then on nothing may.
  hoisted.corpus.mockReset().mockResolvedValue(corpus);
  await writeGuildLadder({ added: 1, dataAsOf: AT });
  await writeSharedFacts({ added: 1, dataAsOf: AT }, { read: async () => ({ authority: markAt(await hoisted.sharing(), Date.now()).key, corpus }) });
  hoisted.corpus.mockReset().mockRejectedValue(new Error("a page read every upload"));
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test.each(NAMES)("the %s page gives its public tool's answer and the stored file's date, without reading the uploads", async (name) => {
  // The clock has moved on since the job ran: the date shown is the file's, not today's.
  vi.setSystemTime("2026-11-12T20:00:00.000Z");
  const shown = await open(name);
  expect(shown.answer).toBeTruthy();
  const tool = await askTool(name);
  expect(shown.answer).toBe(tool.answer);
  expect(tool.footer).toContain(TOOL_AGE);
  expect(shown.text).toContain(PAGE_AGE);
  expect(shown.text).not.toContain("Not available right now.");
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test("the made-up records reach each answer", async () => {
  expect((await open("guild")).answer).toMatch(/Ada[\s\S]*Lucifron/);
  expect((await open("gap")).answer).toContain("11");
  expect((await open("gold")).answer).toContain("12g 34s 56c");
});

test("with the guild pages on, the board, its search and its picks never read the uploads, with the file or without", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  const shown = await open("guild");
  // The tool adds the guild's page after the same board.
  expect((await askTool("guild")).answer.startsWith(shown.answer!)).toBe(true);
  for (const state of ["with", "without"]) {
    if (state === "without") { files.delete(GUILD_LADDER_KEY); forget(); }
    await open("guild");
    const search = await open("guild", { realm: "" });
    expect(search.text).toContain(state === "with" ? "Pick the guild" : "Guilds cannot be searched right now.");
    await open("guild", { guild: "", realm: "" });
    expect(hoisted.corpus, state).not.toHaveBeenCalled();
  }
});

test.each([["missing", null], ["broken", "<html>not the file</html>"]] as const)("with its stored file %s a page opens and says it cannot answer now", async (why, body) => {
  for (const name of NAMES) {
    const kept = files.get(PAGES[name].file)!;
    if (body === null) files.delete(PAGES[name].file); else files.set(PAGES[name].file, { ...kept, body });
    forget();
    expectNotNow(await open(name), `${name}, ${why}`);
    files.set(PAGES[name].file, kept);
  }
});

test.each(["", "1"])("a guild hidden after the job ran is not shown, with or without its file (guild switch %j)", async (on) => {
  vi.stubEnv("EVERLOOT_GUILDS", on);
  expect((await open("guild")).answer).toContain("Ada");
  await hoisted.players!.suppressGuild(REALM, "Iron Oath");
  for (const state of ["with", "without"]) {
    if (state === "without") { files.delete(GUILD_LADDER_KEY); forget(); }
    for (const guild of ["Iron Oath", " iron  oath ", "Iron-Oath"]) {
      const shown = await open("guild", { guild });
      expect(shown.answer, `${guild}, ${state}`).toBe("This guild asked to be hidden. Its board is not shown.");
      expect(shown.text).not.toMatch(/Ada|Bram|Lucifron/);
    }
  }
});

test("the hide lists are read after the stored file, so a guild or character hidden meanwhile is left out", async () => {
  for (const hide of ["guild", "character"]) {
    forget();
    hoisted.players = createMemoryPlayerStore(() => new Date(AT));
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: Request) => {
      const answer = await inner(input);
      if (input.url.includes("guild-ladder")) await (hide === "guild" ? hoisted.players!.suppressGuild(REALM, "Iron Oath") : hoisted.players!.suppress(REALM, "Ada"));
      return answer;
    });
    const { answer } = await open("guild");
    expect(answer, hide).not.toContain("Ada");
    if (hide === "guild") expect(answer).toContain("asked to be hidden"); else expect(answer).toContain("Bram");
    vi.stubGlobal("fetch", inner);
  }
});

test.each(["hiddenGuilds", "hiddenPlayers"] as const)("with %s unreadable no board is shown", async (list) => {
  for (const on of ["", "1"]) {
    vi.stubEnv("EVERLOOT_GUILDS", on);
    vi.spyOn(hoisted.players!, list).mockRejectedValue(new Error("down"));
    const shown = await open("guild");
    expectNotNow(shown, `${list}, switch ${on}`);
    expect(shown.text).not.toContain("Ada");
  }
});

/** The guild board page before a board is chosen: the picks, a realm's picks, and a search by name. */
const PICKING = { picks: { guild: "", realm: "" }, realm: { guild: "", realm: REALM }, search: { guild: "Iron", realm: "" } };
const OFFERED = /Iron Oath|Ada|Bram|Lucifron|Molten Core/;
/** What each view says when there is nothing it may list, and when it cannot tell. */
const GUIDE = "What a guild board shows";
const CANNOT = { picks: "Not available right now.", realm: "Not available right now.", search: "Guilds cannot be searched right now." };
type Picking = keyof typeof PICKING;
const PICKING_VIEWS = Object.keys(PICKING) as Picking[];
/** Members seen in guilds, as the players table lists them: a second source for the picks beside the ladder. */
function seenInGuilds(...names: string[]) {
  const hits = names.map((guild) => ({ guild, realm: REALM, members: 5, lastSeen: AT }));
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.spyOn(hoisted.players!, "searchGuilds").mockResolvedValue(hits);
  vi.spyOn(hoisted.players!, "realmGuilds").mockResolvedValue(hits);
  vi.spyOn(hoisted.players!, "guildRealms").mockResolvedValue([{ realm: REALM, guilds: 5, characters: 50 }]);
}

test("the picks and the example come from the stored ladder and carry its date, not the newer uploads'", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  for (const view of PICKING_VIEWS) {
    const { text } = await open("guild", PICKING[view]);
    expect(text, view).toContain("Iron Oath");
    if (view !== "search") expect(text, view).toContain("Example: Iron Oath");
    expect(text, view).toContain(PAGE_AGE);
    expect(text, view).not.toContain("20:00");
  }
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test.each(["Iron Oath", "Iron-Oath", " iron  oath "])("a guild hidden as %j is in none of the picks, whichever source lists it", async (spelling) => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  seenInGuilds("Iron Oath", "Iron Lantern");
  expect((await open("guild", PICKING.picks)).text).toContain("Example: Iron Oath");
  await hoisted.players!.suppressGuild(REALM, spelling);
  for (const view of PICKING_VIEWS) {
    const { text } = await open("guild", PICKING[view]);
    expect(text, view).not.toMatch(OFFERED);
    // The guild nobody hid is still offered.
    expect(text, view).toContain("Iron Lantern");
    expect(text, view).toContain(PAGE_AGE);
  }
});

test("a character hidden after the job ran is not counted in the example", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  expect((await open("guild", PICKING.picks)).text).toContain("2 members listed");
  await hoisted.players!.suppress(REALM, "Ada");
  const { text } = await open("guild", PICKING.picks);
  expect(text).toContain("Example: Iron Oath");
  expect(text).toContain("1 member listed");
});

test.each(["hiddenGuilds", "hiddenPlayers", "missing file", "broken file"] as const)("with %s unreadable no guild is offered and the page says so", async (down) => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  seenInGuilds("Iron Oath", "Iron Lantern");
  if (down === "missing file") files.delete(GUILD_LADDER_KEY);
  else if (down === "broken file") files.set(GUILD_LADDER_KEY, { ...files.get(GUILD_LADDER_KEY)!, body: "<html>not the file</html>" });
  else vi.spyOn(hoisted.players!, down).mockRejectedValue(new Error("down"));
  forget();
  for (const view of PICKING_VIEWS) {
    const { text } = await open("guild", PICKING[view]);
    expect(text, view).toContain(CANNOT[view]);
    expect(text, view).toContain("Data not available right now");
    expect(text, view).not.toMatch(OFFERED);
    expect(text, view).not.toMatch(/Iron Lantern|Data as of|No guild found/);
    expect(text, view).not.toContain(GUIDE);
  }
  expect(hoisted.corpus).not.toHaveBeenCalled();
});

test("a ladder with no guild in it yet is an answer: the guide shows, with the ladder's date", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  hoisted.corpus.mockResolvedValue({ ...corpus, records: [] });
  await writeGuildLadder({ added: 1, dataAsOf: AT });
  hoisted.corpus.mockReset().mockRejectedValue(new Error("a page read every upload"));
  forget();
  const { text } = await open("guild", PICKING.picks);
  expect(text).toContain(GUIDE);
  expect(text).toContain(PAGE_AGE);
  expect(text).not.toMatch(/ot available right now/);
  expect((await open("guild", PICKING.search)).text).toContain("No guild found for");
});

test.each(["revoked", "expired", "hidden", "unreadable"])("the gap and the ledger stop at once when a share is %s after the job ran", async (change) => {
  for (const name of SHARED) expect((await open(name)).text).not.toContain("Not available right now.");
  const now = structuredClone(sharing);
  if (change === "revoked") now.grants[0]!.revokedAt = AT;
  if (change === "expired") vi.setSystemTime("2026-11-14T00:00:00Z");
  if (change === "hidden") now.suppressions.push({ realm: REALM, character: "Ada" });
  if (change === "unreadable") hoisted.sharing.mockRejectedValue(new Error("down"));
  else hoisted.sharing.mockResolvedValue(now);
  for (const name of SHARED) expectNotNow(await open(name), `${name}, ${change}`);
});

test("one install's answer never holds another's facts", async () => {
  expect((await open("gap")).text).not.toMatch(/4242|other/);
  expect((await open("gold")).text).not.toMatch(/77g 77s|88g 88s|Bram|Install other/);
});
