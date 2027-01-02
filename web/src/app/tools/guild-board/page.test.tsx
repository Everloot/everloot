// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerender } from "react-dom/static";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn(), loadCorpusMark: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus, loadCorpusMark: store.loadCorpusMark },
}));
const stored = vi.hoisted(() => ({ guildBoardFacts: vi.fn(), isGuildHidden: vi.fn() }));
vi.mock("@/lib/stored-tool-facts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stored-tool-facts")>()),
  ...stored,
}));
const guilds = vi.hoisted(() => ({ loadGuildData: vi.fn(), loadGuildSearch: vi.fn(), loadGuildRealms: vi.fn(), loadRealmPage: vi.fn() }));
vi.mock("@/lib/guilds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/guilds")>()),
  ...guilds,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, usePathname: () => "/tools/guild-board" }));

import GuildBoardPage from "./page";
import { EMPTY_GUILD_FACTS, type GuildBoard } from "@kb/guild-board";

const page = async (search: Record<string, string> = {}) =>
  renderToStaticMarkup(await GuildBoardPage({ searchParams: Promise.resolve(search) }));

/** The page with everything that streams in after it. */
const whole = async (search: Record<string, string> = {}) => {
  const { prelude } = await prerender(await GuildBoardPage({ searchParams: Promise.resolve(search) }));
  return new Response(prelude as ReadableStream).text();
};

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  for (const read of [guilds.loadGuildData, guilds.loadGuildSearch, guilds.loadGuildRealms, guilds.loadRealmPage]) read.mockReset().mockRejectedValue(new Error("not read here"));
  store.loadCorpus.mockReset();
  store.loadCorpusMark.mockReset().mockResolvedValue({ dataAsOf: "2026-10-27T00:00:00.000Z", unreachable: false });
  stored.guildBoardFacts.mockReset().mockResolvedValue({ facts: EMPTY_GUILD_FACTS, dataAsOf: "2026-10-27T00:00:00.000Z" });
  stored.isGuildHidden.mockReset().mockResolvedValue(false);
});

test("with no guild and realm the page shows the stored ladder's date, never the uploads'", async () => {
  const html = await page();
  expect(html).toContain("What a guild board shows");
  expect(html).not.toContain("Name a guild.");
  expect(html).toContain("Data as of");
  // The pending empty-state answers a named guild only.
  expect(html).not.toContain("No guild board yet");
  expect(store.loadCorpusMark).not.toHaveBeenCalled();
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(stored.isGuildHidden).not.toHaveBeenCalled();
});

test("a guild without a realm asks for both names while there is no guild list", async () => {
  const html = await page({ guild: "Olympus" });
  // With the guild pages off there is no guild list to search: the form asks for both names itself.
  expect(html).toContain('value="Olympus"');
  expect(html.match(/ required=""/g)).toHaveLength(2);
  expect(html).not.toContain("No guild board yet");
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(stored.isGuildHidden).not.toHaveBeenCalled();
});

test("an unreadable ladder keeps the short header notice while the form and the guide still show", async () => {
  stored.guildBoardFacts.mockResolvedValue(null);
  const html = await page();
  expect(html).toContain("Data not available right now");
  expect(html).toContain("What a guild board shows");
  expect(html).not.toContain("Name a guild.");
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(stored.isGuildHidden).not.toHaveBeenCalled();
});

test("with both guild and realm set the board reads the stored facts, never the corpus", async () => {
  const html = await page({ guild: "Olympus", realm: "Forever" });
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(stored.guildBoardFacts).toHaveBeenCalledTimes(1);
  expect(stored.isGuildHidden).toHaveBeenCalledTimes(1);
  expect(store.loadCorpusMark).not.toHaveBeenCalled();
  // No officer uploads yet, so the board's pending empty-state is unchanged for the filtered view.
  expect(html).toContain("No guild board yet");
});

const PVE = "Forever US1 PvE";
const PVP = "Forever US1 PvP";
const summary = (guildName: string, realm: string, membersSeen: number | null = 4) =>
  ({ key: `${realm}|${guildName}`, realm, guildName, faction: "horde", membersPublished: null, membersSeen, dungeonKills: null, bestTimeMs: null, url: "" });
const board = (guildName: string, realm: string, over: Partial<GuildBoard> = {}): GuildBoard => ({
  guildName, realm, memberCount: 42, roster: [{ member: "Ann", rank: "Officer", level: 60, class: "Mage" }], progression: [{ instance: "Deadmines", bosses: ["Rhahk'Zor", "Sneed"] }],
  loot: [], averageItemLevel: null, gearCoverage: { measured: 0, roster: 1 }, present: [], attendanceWaiting: false, ...over,
} as GuildBoard);
const data = (...boards: GuildBoard[]) => ({ unreachable: false, namesWithheld: false, kills: [], progress: [], boards: new Map(boards.map((b) => [`${b.realm}|${b.guildName}`, b])), hidden: new Set(), dataAsOf: null });
const boardLink = (guild: string, realm: string) => `/tools/guild-board?${new URLSearchParams({ guild, realm })}`.replaceAll("&", "&amp;");

test("with the guild pages on it opens on guilds to pick and a published board named as the example", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  guilds.loadGuildData.mockResolvedValue(data(board("Thin Board", PVE, { roster: [], progression: [], memberCount: null }), board("Ash Pact", PVP)));
  guilds.loadGuildRealms.mockResolvedValue([{ realm: PVE, guilds: 3, characters: 10 }, { realm: PVP, guilds: 5, characters: 90 }]);
  guilds.loadRealmPage.mockResolvedValue({ realm: PVP, guilds: Array.from({ length: 12 }, (_, i) => summary(`Guild ${i}`, PVP, 20 - i)), capped: false, dataAsOf: null });
  const html = await whole();
  // The busiest realm's guilds, eight of them, each a link to its board.
  expect(guilds.loadRealmPage.mock.calls[0][0]).toBe("forever-us1-pvp");
  expect(html).toContain(boardLink("Guild 7", PVP));
  expect(html).not.toContain("Guild 8");
  // The example is the board with the most to read, and a part without figures says so instead of showing zero.
  const example = html.slice(html.indexOf("data-example"));
  expect(example).toContain("Example: Ash Pact on");
  expect(example).toContain("2 in Deadmines");
  expect(example).toContain("Not recorded yet");
  expect(example).not.toContain("Thin Board");
  expect(html).toContain("Realm (optional)");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("with no board published it says what one holds and invents no figure", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  guilds.loadGuildData.mockResolvedValue(data());
  guilds.loadGuildRealms.mockResolvedValue([{ realm: PVP, guilds: 5, characters: 90 }]);
  guilds.loadRealmPage.mockResolvedValue("unreachable");
  const html = await whole();
  expect(html).not.toContain("data-example");
  expect(html).not.toContain("Pick a guild on");
  expect(html).toContain("What a guild board shows");
});

test("a name alone finds the guild on every realm; a realm alone lists that realm", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  guilds.loadGuildData.mockResolvedValue(data());
  guilds.loadGuildSearch.mockResolvedValue({ results: [summary("Ash Pact", PVE), summary("Ash Pact", PVP, null)], unreachable: false, partial: false, dataAsOf: null });
  const found = await whole({ guild: "ash" });
  expect(found).toContain(boardLink("Ash Pact", PVE));
  expect(found).toContain(boardLink("Ash Pact", PVP));
  // Only the stored ladder: a name search never falls back to reading every upload.
  expect(guilds.loadGuildData.mock.calls).toEqual([[{ storedOnly: true }]]);
  expect(store.loadCorpus).not.toHaveBeenCalled();

  guilds.loadGuildData.mockResolvedValue(data(board("Elsewhere", PVE)));
  guilds.loadRealmPage.mockResolvedValue({ realm: PVP, guilds: [summary("Quiet Ones", PVP)], capped: false, dataAsOf: null });
  const listed = await whole({ realm: PVP });
  expect(guilds.loadGuildRealms).not.toHaveBeenCalled();
  expect(listed).toContain(boardLink("Quiet Ones", PVP));
  expect(listed).not.toContain("Elsewhere");
});

test("realms that share a short name are told apart, in the search, the lists and the headings", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  guilds.loadGuildData.mockResolvedValue(data());
  const [us1, us2] = ["CAMWOW US1 Realm 4 PvP", "CAMWOW US2 Realm 4 PvP"];
  const links = (html: string) => [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("a")]
    .filter((a) => a.getAttribute("href")!.startsWith("/tools/guild-board?guild=")).map((a) => a.textContent);
  guilds.loadGuildSearch.mockResolvedValue({ results: [summary("Ash Pact", us1), summary("Ash Pact", us2)], unreachable: false, partial: false, dataAsOf: null });
  expect(links(await whole({ guild: "ash pact" }))).toEqual(["Ash PactRealm 4 PvP (US1)4 members seen", "Ash PactRealm 4 PvP (US2)4 members seen"]);

  guilds.loadGuildData.mockResolvedValue(data(board("Ash Pact", us1)));
  guilds.loadGuildRealms.mockResolvedValue([{ realm: us1, guilds: 1, characters: 10 }, { realm: us2, guilds: 1, characters: 90 }]);
  guilds.loadRealmPage.mockResolvedValue({ realm: us2, guilds: [summary("Ash Pact", us2)], capped: false, dataAsOf: null });
  const html = await whole();
  expect(html).toContain("Pick a guild on Realm 4 PvP (US2)");
  expect(html).toContain("Example: Ash Pact on Realm 4 PvP (US1)");
  expect(links(html)[0]).toBe("Ash PactRealm 4 PvP (US1)");
});

test("a search that finds nothing, cannot run or is no guild name says which", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  guilds.loadGuildData.mockResolvedValue(data());
  guilds.loadGuildSearch.mockResolvedValue({ results: [], unreachable: false, partial: true, dataAsOf: null });
  const none = await whole({ guild: "Nobody" });
  expect(none).toContain("No guild found for");
  expect(none).toContain("may be missing some");
  guilds.loadGuildSearch.mockResolvedValue({ results: [], unreachable: true, partial: false, dataAsOf: null });
  expect(await whole({ guild: "Nobody" })).toContain("Guilds cannot be searched right now.");
  expect(await whole({ guild: "x" })).toContain("A guild name has 2 to 24 letters.");
});

test("a chosen guild links its own page, only when known and never when hidden; the board does not wait for it", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  guilds.loadGuildData.mockResolvedValue(data());
  guilds.loadGuildSearch.mockResolvedValue({ results: [summary("Ash Pact", PVP)], unreachable: false, partial: false, dataAsOf: null });
  expect(await whole({ guild: "ash pact", realm: PVP })).toContain('href="/guilds/forever-us1-pvp/ash-pact"');
  expect(await whole({ guild: "Ash Pact", realm: PVE })).not.toContain("guild page");
  // A search that never answers leaves the board itself in the first HTML.
  guilds.loadGuildSearch.mockReturnValue(new Promise(() => {}));
  expect(await page({ guild: "Ash Pact", realm: PVP })).toContain("No guild board yet");
  // Let the search of that abandoned render start, so only the hidden page's own reads are counted below.
  await vi.waitFor(() => expect(guilds.loadGuildSearch).toHaveBeenCalledTimes(3));
  stored.isGuildHidden.mockResolvedValue(true);
  guilds.loadGuildSearch.mockClear();
  const hidden = await whole({ guild: "Ash Pact", realm: PVP });
  expect(hidden).toContain("asked to be hidden");
  expect(guilds.loadGuildSearch).not.toHaveBeenCalled();
});

test("the page's button opens the guild search, and is left out while the rankings show no guild section", async () => {
  try {
    for (const name of ["EVERLOOT_GUILDS", "EVERLOOT_ARMORY"]) {
      vi.stubEnv("EVERLOOT_GUILDS", "");
      vi.stubEnv("EVERLOOT_ARMORY", "");
      expect(await page()).not.toContain("Find a guild");
      vi.stubEnv(name, "1");
      const html = await page();
      expect(html, name).toContain('<a href="/rankings#guilds" class="btn">Find a guild</a>');
      expect(html).not.toContain("olympus");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
