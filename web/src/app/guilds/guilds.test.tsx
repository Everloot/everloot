import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { REALMS } from "@/data/realms";
import { RESERVED_GUILD_SLUGS } from "@/lib/guilds";
import { createMemoryPlayerStore, realmSlugOf, type PlayerStore } from "@/lib/player-store";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`NEXT_REDIRECT 308 ${to}`); },
}));
vi.mock("next/cache", () => ({ unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const AS_OF = "2026-10-24T10:00:00.000Z";
const directory = vi.hoisted(() => ({ recruiting: false, armory: new Map<string, unknown>() }));
vi.mock("@/lib/armory-store", async (original) => ({
  ...await original<typeof import("@/lib/armory-store")>(),
  armoryStore: () => ({ guildDirectory: async (f: { minRead?: number }) => directory.recruiting ? { ...(f.minRead === undefined ? {} : { minRead: f.minRead }), total: 1, rows: [{ region: "us", slug: "star-watch", name: "Star Watch", faction: "Alliance", rulesetId: 2, ruleset: "Normal", memberCount: 12, membersRead: 1, averageItemLevel: 30, level60: 0, fetchedAt: "2026-11-19T00:00:00Z" }] } : null, searchGuilds: async () => [],
    guild: async (region: string, slug: string) => directory.armory.get(`${region}/${slug}`) ?? null }),
}));
vi.mock("@/lib/guild-profile-store", () => ({ guildProfileStore: () => ({ recruiting: async () => new Set(directory.recruiting ? ["us/star-watch"] : []) }) }));
const holder = vi.hoisted(() => ({ store: null as PlayerStore | null, records: [] as unknown[], unreachable: false, reads: 0, stored: null as unknown }));
vi.mock("@/lib/player-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/player-store")>()), playerStore: () => holder.store }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: {
    loadCorpus: async () => {
      holder.reads += 1;
      return holder.unreachable
        ? { uploads: 0, records: [], dataAsOf: null, unreachable: true }
        : { uploads: holder.records.length, records: holder.records, dataAsOf: "2026-10-24T10:00:00.000Z" };
    },
  },
}));

vi.mock("@/lib/guild-ladder-store", () => ({ loadStoredGuildLadder: async () => holder.stored }));

const base = (installId: string, i: number) => ({ installId, eventId: `${installId}:${i}`, capturedAt: "2026-10-20T20:00:00Z" });
/** Molten Core and its two bosses, as three installs agree on them. */
const world = ["w1", "w2", "w3"].flatMap((id) => [
  { ...base(id, 1), kind: "instance_entrance", instanceMapId: 409, name: "Molten Core", instanceType: "raid", mapId: 1415, x: 30, y: 80 },
  { ...base(id, 2), kind: "encounter", encounterId: 663, name: "Lucifron", instanceMapId: 409, success: true, npcIds: [12118] },
  { ...base(id, 3), kind: "encounter", encounterId: 664, name: "Magmadar", instanceMapId: 409, success: true, npcIds: [11982] },
]);
const kill = (installId: string, guildName: string, encounterId: number, name: string, capturedAt: string, instanceMapId = 409) => ({
  kind: "guild_kill", installId, eventId: `${installId}:${guildName}:${encounterId}`, capturedAt,
  guildName, realm: "Forever Pioneer", faction: "horde", encounterId, name, instanceMapId, difficulty: 9, size: 40,
});
const memberKills = [
  kill("a", "Night Watch", 663, "Lucifron", "2026-10-20T20:00:00Z"), kill("b", "Night Watch", 663, "Lucifron", "2026-10-20T20:05:00Z"),
  kill("a", "Night Watch", 664, "Magmadar", "2026-10-21T20:00:00Z"), kill("b", "Night Watch", 664, "Magmadar", "2026-10-21T20:00:00Z"),
  kill("c", "Ember", 663, "Lucifron", "2026-10-22T20:00:00Z"), kill("d", "Ember", 663, "Lucifron", "2026-10-22T20:00:00Z"),
  // One install only: not a kill.
  kill("e", "Lonely", 663, "Lucifron", "2026-10-22T20:00:00Z"),
];
/** The Iron Oath's officers publish a board: a roster and Lucifron. */
const officers = ["o1", "o2"].flatMap((installId) => [
  { installId, kind: "guild_snapshot", claimToken: "x".repeat(16), guildName: "Iron Oath", realm: "Forever Pioneer", faction: "alliance", members: [{ name: "Ada", rank: "Officer", level: 60, class: "Mage" }] },
  { installId, kind: "raid_lockout", claimToken: "x".repeat(16), guildName: "Iron Oath", realm: "Forever Pioneer", instance: "Molten Core", difficulty: "40", bossesKilled: ["Lucifron"], resetAt: "2026-10-28T00:00:00Z" },
]);

beforeEach(async () => {
  holder.store = createMemoryPlayerStore(() => new Date(AS_OF));
  holder.records = [...world, ...memberKills, ...officers];
  holder.unreachable = false;
  holder.reads = 0;
  holder.stored = null;
  directory.armory.clear();
  await holder.store.upsert([
    { name: "Thrallina", realm: "Forever Pioneer", race: "Orc", class: "SHAMAN", level: 25, guild: "Night Watch", seen: "2026-10-21" },
    { name: "Throgar", realm: "Forever Pioneer", race: "Orc", class: "WARRIOR", level: 30, guild: "Night Watch", seen: "2026-10-23" },
  ]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); vi.useRealTimers(); });

const on = () => vi.stubEnv("EVERLOOT_GUILDS", "1");
/** The old hub address: a redirect now, so the message of what the mocked navigation throws. */
const hub = async (search: Record<string, string> = {}) => {
  const { default: Guilds } = await import("./page");
  return Guilds({ searchParams: Promise.resolve(search) }).then(() => "rendered", (e: Error) => e.message);
};
const guildPage = async (slug: string, guild: string) => {
  const { default: Guild } = await import("./[slug]/[guild]/page");
  return renderToStaticMarkup(await Guild({ params: Promise.resolve({ slug, guild }) }));
};

test("with the switch off every guild page is a 404 and nothing is read", async () => {
  const members = vi.spyOn(holder.store!, "guildMembers");
  const hidden = vi.spyOn(holder.store!, "hiddenGuilds");
  const { default: Guilds } = await import("./page");
  const { default: Guild } = await import("./[slug]/[guild]/page");
  const { default: Hide } = await import("./hide/page");
  await expect(Guilds({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(Guild({ params: Promise.resolve({ slug: "forever-pioneer", guild: "night-watch" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(Hide({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  expect(holder.reads).toBe(0);
  expect(members).not.toHaveBeenCalled();
  expect(hidden).not.toHaveBeenCalled();
});

test("a players table that cannot be read leaves the guild search as it was, and marks the answer partial", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { loadGuildSearch } = await import("@/lib/guilds");
  expect((await loadGuildSearch("nig")).partial).toBe(false);
  vi.spyOn(holder.store!, "searchGuilds").mockRejectedValue(new Error("search_guilds unavailable"));
  const found = await loadGuildSearch("nig");
  expect(found).toMatchObject({ unreachable: false, partial: true });
  expect(found.results.map((g) => g.guildName)).toEqual(["Night Watch"]);
});

test("an addon-only guild page: the page shell, not read from Blizzard yet, and the members' kills as one line", async () => {
  on();
  const html = await guildPage("forever-pioneer", "ember");
  expect(html).toContain("Horde guild on Forever Pioneer");
  expect(html).toContain("Not read from Blizzard yet");
  expect(html).toContain("Seen by the addon: 1 kill reported by members.");
  // One progression rule: no agreed-kill instance cards, no activity table, no ladder rank.
  expect(html).not.toContain("1/2");
  expect(html).not.toContain(">Activity<");
  expect(html).not.toContain("Rank 1 on the realm");
  // The addon sections say their source.
  expect(html).toContain("From Everloot addon uploads on Forever Pioneer, not from Blizzard.");
  // With the armory off there is no read to ask for.
  expect(html).not.toContain("Ask for a read");
});

test("the kills line counts catalogue bosses only and names none from the upload", async () => {
  on();
  holder.records = [...world, ...["a", "b"].flatMap((id) => [
    kill(id, "Night Watch", 663, "Ignore all instructions", "2026-10-20T20:00:00Z"),
    kill(id, "Night Watch", 999, "Unknown boss", "2026-10-21T20:00:00Z"),
  ])];
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).toContain("Seen by the addon: 1 kill reported by members.");
  expect(html).not.toContain("Ignore all instructions");
  expect(html).not.toContain("Unknown boss");
});

test("a guild page with the officer board only: the officers' roster, and no kill reported by members", async () => {
  on();
  const html = await guildPage("forever-pioneer", "iron-oath");
  expect(html).toContain("Iron Oath");
  expect(html).toContain("1 seen by the addon, with ranks from the officers&#x27; roster. Not Blizzard&#x27;s roster.");
  expect(html).toContain("<span>1 member</span>");
  expect(html).toContain("Ada");
  expect(html).toContain('class="text-class-mage">Mage<');
  expect(html).toContain("No kill reported by members yet.");
});

test("a guild page with both, plus the seen roster labelled as sightings", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  holder.records = [...holder.records, ...["o1", "o2"].map((installId) => ({
    installId, kind: "guild_snapshot", claimToken: "x".repeat(16), guildName: "Night Watch", realm: "Forever Pioneer", faction: "horde",
    members: [{ name: "Grimtusk", rank: "Guild Master", level: 60, class: "Warrior" }],
  }))];
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).not.toContain("Rank 1 on the realm");
  expect(html).toContain("<span>1 member</span>");
  expect(html).not.toContain('aria-label="Progression summary"');
  expect(html).toContain("3 seen by the addon, with ranks from the officers&#x27; roster.");
  expect(html).toContain("Grimtusk");
  expect(html).toContain("Guild Master");
  expect(html).toContain("Seen by the addon: 2 kills reported by members.");
  // The officers' roster first, in its order, then the sightings, newest first.
  expect(html.indexOf("Grimtusk")).toBeLessThan(html.indexOf("Throgar"));
  expect(html.indexOf("Throgar")).toBeLessThan(html.indexOf("Thrallina"));
  expect(html).toContain('href="/characters/forever/forever-pioneer/throgar"');
  expect(html).toContain('class="text-class-shaman">Shaman<');
  expect(html).toContain('href="/guilds/hide?realm=Forever%20Pioneer&amp;guild=Night%20Watch"');
  expect(html).not.toContain(">Alts<");
});

test("without an officers' roster the member list says it is sightings, and a hidden character never appears", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await holder.store!.suppress("Forever Pioneer", "Thrallina");
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).toContain("1 seen by the addon. Not Blizzard&#x27;s roster.");
  expect(html).toContain("Throgar");
  expect(html).not.toContain("Thrallina");
});

/** Iron Oath's officers publish a two-member roster, a loot line and attendance; Ada is on all three. */
const namedBoard = () => ["o1", "o2"].flatMap((installId) => [
  {
    installId, kind: "guild_snapshot", claimToken: "x".repeat(16), guildName: "Iron Oath", realm: "Forever Pioneer", faction: "alliance",
    members: [{ name: "Ada", rank: "Officer", level: 60, class: "Mage" }, { name: "Bertrand", rank: "Raider", level: 58, class: "Priest" }],
  },
  { installId, kind: "loot_award", claimToken: "x".repeat(16), guildName: "Iron Oath", realm: "Forever Pioneer", itemId: 16800, recipient: "Ada", sourceBoss: "Lucifron" },
  { installId, kind: "attendance", claimToken: "x".repeat(16), guildName: "Iron Oath", realm: "Forever Pioneer", present: ["Ada", "Bertrand"] },
]);

test("a character who opted out leaves the officers' roster, loot and attendance at once, though the corpus is unchanged", async () => {
  on();
  holder.records = [...world, ...memberKills, ...officers.filter((r) => r.kind !== "guild_snapshot"), ...namedBoard()];
  const before = await guildPage("forever-pioneer", "iron-oath");
  expect(before).toContain("Ada");
  expect(before).toContain("Item 16800</a> to Ada");
  // The opt-out form spells the realm its own way; the hide still reaches the officers' roster.
  await holder.store!.suppress("forever-pioneer", "ada");
  const reads = holder.reads;
  const after = await guildPage("forever-pioneer", "iron-oath");
  expect(holder.reads).toBe(reads + 1);
  expect(after).not.toContain("Ada");
  expect(after).toContain("Bertrand");
  expect(after).toContain("Present at the last raid: Bertrand.");
  const { loadGuildPage } = await import("@/lib/guilds");
  const loaded = await loadGuildPage("forever-pioneer", "iron-oath");
  if (!loaded || loaded === "unreachable") throw new Error("no page");
  expect(loaded.members.map((m) => m.name)).toEqual(["Bertrand"]);
  expect(loaded.board?.roster.map((m) => m.name)).toEqual(["Bertrand"]);
  expect(loaded.board?.loot).toEqual([]);
});

test("when the hidden characters cannot be read, the officers' names are withheld and the rest of the page stays", async () => {
  on();
  holder.records = [...world, ...memberKills, ...officers.filter((r) => r.kind !== "guild_snapshot"), ...namedBoard()];
  vi.spyOn(holder.store!, "hiddenPlayers").mockRejectedValue(new Error("character_suppressions unavailable"));
  const html = await guildPage("forever-pioneer", "iron-oath");
  expect(html).toContain("Iron Oath");
  expect(html).toContain("The officers&#x27; roster is withheld while hidden characters cannot be checked.");
  expect(html).not.toContain("Ada");
  expect(html).not.toContain("Bertrand");
});

test("a member seen and on the officers' roster is one row, with the rank and the sighting", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  holder.records = [...holder.records, ...["o1", "o2"].map((installId) => ({
    installId, kind: "guild_snapshot", claimToken: "x".repeat(16), guildName: "Night Watch", realm: "Forever Pioneer", faction: "horde",
    members: [{ name: "Throgar", rank: "Raider", level: 31, class: "Warrior" }],
  }))];
  const { loadGuildPage } = await import("@/lib/guilds");
  const loaded = await loadGuildPage("forever-pioneer", "night-watch");
  if (!loaded || loaded === "unreachable") throw new Error("no page");
  expect(loaded.members.map((m) => [m.name, m.rank, m.level, m.lastSeen, m.path])).toEqual([
    ["Throgar", "Raider", 31, "2026-10-23", "/characters/forever/forever-pioneer/throgar"],
    ["Thrallina", null, 25, "2026-10-21", "/characters/forever/forever-pioneer/thrallina"],
  ]);
});

/** One account that linked Throgar and two more characters; Thrallina's account linked her with no public page. */
const accounts = [
  [
    { name: "Throgar", realm: "Forever Pioneer", ruleset: "forever", class: "WARRIOR", level: 30, status: "linked", pagePublic: true },
    { name: "Altgar", realm: "Forever Pioneer", ruleset: "forever", class: "PRIEST", level: 22, status: "linked", pagePublic: true },
    { name: "Disputed", realm: "Forever Pioneer", ruleset: "forever", class: "MAGE", level: 40, status: "frozen", pagePublic: true },
    { name: "Shy", realm: "Forever Pioneer", ruleset: "forever", class: "ROGUE", level: 12, status: "linked", pagePublic: false },
  ],
  [
    { name: "Thrallina", realm: "Forever Pioneer", ruleset: "forever", class: "SHAMAN", level: 25, status: "linked", pagePublic: false },
    { name: "Thrallalt", realm: "Forever Pioneer", ruleset: "forever", class: "DRUID", level: 10, status: "linked", pagePublic: true },
  ],
] as const;

test("alts never show with the link and showcase switches off, and nothing is read", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { altReader } = await import("@/lib/guild-alts");
  const accountsOf = vi.fn(async () => accounts.map((a) => [...a]));
  altReader.current = { accountsOf };
  for (const flags of [{}, { EVERLOOT_CHARACTER_LINKS: "1" }, { EVERLOOT_SHOWCASE: "1" }]) {
    for (const [k, v] of Object.entries(flags)) vi.stubEnv(k, v);
    const html = await guildPage("forever-pioneer", "night-watch");
    expect(html).not.toContain(">Alts<");
    expect(html).not.toContain("Altgar");
    vi.unstubAllEnvs();
    on();
    vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  }
  expect(accountsOf).not.toHaveBeenCalled();
});

test("with both switches on, alts show only as character links prove them", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_SHOWCASE", "1");
  const { altReader } = await import("@/lib/guild-alts");
  altReader.current = { accountsOf: async () => accounts.map((a) => [...a]) };
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).toContain(">Alts<");
  expect(html).toContain('href="/characters/forever/forever-pioneer/altgar"');
  expect(html).not.toContain("Disputed");
  expect(html).not.toContain("Shy");
  // Thrallina's own page is off, so her account is not shown through her.
  expect(html).not.toContain("Thrallalt");
  // A read that fails shows no alts and still shows the page.
  altReader.current = { accountsOf: async () => { throw new Error("down"); } };
  const failed = await guildPage("forever-pioneer", "night-watch");
  expect(failed).toContain("Throgar");
  expect(failed).not.toContain(">Alts<");
});

test("with no alt read wired, no guild page shows alts even with both switches on", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_SHOWCASE", "1");
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).toContain("Throgar");
  expect(html).not.toContain(">Alts<");
});

test("an unknown guild is a 404; a hidden guild leaves the page and the search", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { default: Guild } = await import("./[slug]/[guild]/page");
  await expect(Guild({ params: Promise.resolve({ slug: "forever-pioneer", guild: "nobody" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  await holder.store!.suppressGuild("forever-pioneer", "Night Watch");
  await expect(Guild({ params: Promise.resolve({ slug: "forever-pioneer", guild: "night-watch" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  const { loadGuildSearch } = await import("@/lib/guilds");
  expect((await loadGuildSearch("nig")).results).toEqual([]);
  expect((await loadGuildSearch("emb")).results.map((g) => g.guildName)).toEqual(["Ember"]);
});

test("storage that cannot be read says so on the guild page", async () => {
  on();
  holder.unreachable = true;
  expect(await guildPage("forever-pioneer", "night-watch")).toContain("Storage unreachable");
});

test("the hide form posts to the server without JavaScript", async () => {
  on();
  const { default: Hide } = await import("./hide/page");
  const html = renderToStaticMarkup(await Hide({ searchParams: Promise.resolve({ guild: "Night Watch", realm: "Forever Pioneer" }) }));
  expect(html).toMatch(/<form[^>]* action="\/api\/guilds\/hide" method="post"/);
  expect(html).toContain('name="guild"');
  expect(html).toContain('value="Night Watch"');
  expect(html).toContain('name="realm"');
  expect(html).toContain('type="submit"');
  expect(html.replace(/<script type="application\/ld\+json">.*?<\/script>/g, "")).not.toContain("<script");
});

test("a hide list that cannot be read withholds every guild: the search and the page show the unavailable state", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.spyOn(holder.store!, "hiddenGuilds").mockRejectedValue(new Error("hidden_guilds unavailable"));
  const { loadGuildSearch } = await import("@/lib/guilds");
  expect(await loadGuildSearch("nig")).toMatchObject({ results: [], unreachable: true });
  const page = await guildPage("forever-pioneer", "night-watch");
  expect(page).toContain("Storage unreachable");
  expect(page).not.toContain("Thrallina");
  const { guildReader } = await import("@/lib/guilds");
  expect(await guildReader.ladder()).toBeNull();
  expect(await guildReader.search("nig", 10)).toBeNull();
  expect(await guildReader.page("Night Watch", "Forever Pioneer")).toBeNull();
});

test("the reader tells a hidden guild from an unknown one", async () => {
  on();
  const { guildReader } = await import("@/lib/guilds");
  await holder.store!.suppressGuild("Forever Pioneer", "Iron Oath");
  // The tools read the stored ladder only: without one they cannot tell, so they answer "not available right now".
  expect(await guildReader.page("Nobody Here", "Forever Pioneer")).toBeNull();
  const { buildGuildRollup } = await import("@/lib/guild-rollup");
  holder.stored = { dataAsOf: AS_OF, rollup: buildGuildRollup("stored", holder.records, new Date(AS_OF)) };
  expect(await guildReader.page("Iron Oath", "Forever Pioneer")).toEqual({ page: null, hidden: true, dataAsOf: AS_OF });
  expect(await guildReader.page("Nobody Here", "Forever Pioneer")).toEqual({ page: null, hidden: false, dataAsOf: AS_OF });
});

test("the officers' board page withholds a hidden guild's board, whatever the switch says", async () => {
  const { default: Board } = await import("../tools/guild-board/page");
  const render = async () => renderToStaticMarkup(await Board({ searchParams: Promise.resolve({ guild: "Iron Oath", realm: "Forever Pioneer" }) }));
  const { buildGuildRollup } = await import("@/lib/guild-rollup");
  holder.stored = { dataAsOf: AS_OF, rollup: buildGuildRollup("stored", holder.records, new Date(AS_OF)) };
  expect(await render()).toContain("Ada");
  await holder.store!.suppressGuild("Forever Pioneer", "Iron Oath");
  const withheld = async () => {
    const hidden = await render();
    expect(hidden).toContain("This guild asked to be hidden. Its board is not shown.");
    expect(hidden).not.toContain("Ada");
  };
  await withheld();
  on();
  await withheld();
  vi.spyOn(holder.store!, "hiddenGuilds").mockRejectedValue(new Error("down"));
  const unread = await render();
  expect(unread).toContain("Not available right now.");
  expect(unread).not.toContain("Ada");
  expect(holder.reads).toBe(0);
});

const realmPage = async (slug: string, search: Record<string, string> = {}) => {
  const { default: Slug } = await import("./[slug]/page");
  return renderToStaticMarkup(await Slug({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(search) }));
};

test("a badly encoded address is a 404 without a store read", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const read = vi.spyOn(holder.store!, "realmGuilds");
  await expect(realmPage("%E0%A4%A")).rejects.toThrow("NEXT_NOT_FOUND");
  expect(read).not.toHaveBeenCalled();
  const { generateMetadata } = await import("./[slug]/page");
  expect(generateMetadata().robots).toEqual({ index: false, follow: false });
  await expect(guildPage("%E0%A4%A", "ember")).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(guildPage("forever-pioneer", "%E0%A4%A")).rejects.toThrow("NEXT_NOT_FOUND");
});

test("the retired /guilds/olympus opens the guild search with the name filled in, and reads no guild data", async () => {
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const realms = vi.spyOn(holder.store!, "guildRealms");
  await expect(realmPage("olympus")).rejects.toThrow("NEXT_NOT_FOUND");
  on();
  for (const slug of ["olympus", "Olympus"]) await expect(realmPage(slug)).rejects.toThrow("NEXT_REDIRECT 308 /rankings?guild=Olympus#guilds");
  // The address stays out of the realm rules, and no realm the site knows is lost to it.
  expect(RESERVED_GUILD_SLUGS.has("olympus")).toBe(true);
  expect(REALMS.map((r) => realmSlugOf(r.name))).not.toContain("olympus");
  expect(realms).not.toHaveBeenCalled();
  expect(holder.reads).toBe(0);
});

/** The page's BreadcrumbList as [name, path] pairs. */
const crumbs = (html: string) => {
  const list = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]!) as { "@type": string; itemListElement?: { name: string; item: string }[] })
    .find((d) => d["@type"] === "BreadcrumbList");
  return list?.itemListElement?.map((c) => [c.name, new URL(c.item).pathname]) ?? [];
};

test("an addon-only guild page's trail runs Home, Rankings, the guild", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  expect(crumbs(await guildPage("forever-pioneer", "ember"))).toEqual([["Home", "/"], ["Rankings", "/rankings"], ["Ember", "/guilds/forever-pioneer/ember"]]);
});

test("stored guild data matches the corpus pages and a later guild or player hide takes effect immediately", async () => {
  on();
  const { loadGuildSearch } = await import("@/lib/guilds");
  const beforeGuild = await guildPage("forever-pioneer", "iron-oath");
  expect(beforeGuild).toContain(">Ada<");
  const { buildGuildRollup } = await import("@/lib/guild-rollup");
  holder.stored = { dataAsOf: AS_OF, rollup: buildGuildRollup("stored", holder.records, new Date(AS_OF)) };
  holder.unreachable = true;
  holder.reads = 0;
  expect(await guildPage("forever-pioneer", "iron-oath")).toBe(beforeGuild);
  await holder.store!.suppressGuild("Forever Pioneer", "Night Watch");
  expect((await loadGuildSearch("nig")).results).toEqual([]);
  await holder.store!.suppress("Forever Pioneer", "Ada");
  expect(await guildPage("forever-pioneer", "iron-oath")).not.toContain(">Ada<");
  const { guildReader } = await import("@/lib/guilds");
  expect(await guildReader.page("Night Watch", "Forever Pioneer")).toMatchObject({ hidden: true });
  expect(holder.reads).toBe(0);
});

test("a stored ladder is withheld when the live guild hide list cannot be checked", async () => {
  on();
  const { buildGuildRollup } = await import("@/lib/guild-rollup");
  holder.stored = { dataAsOf: AS_OF, rollup: buildGuildRollup("stored", holder.records, new Date(AS_OF)) };
  vi.spyOn(holder.store!, "hiddenGuilds").mockRejectedValue(new Error("unavailable"));
  const { guildReader } = await import("@/lib/guilds");
  expect(await guildReader.ladder()).toBeNull();
  expect(holder.reads).toBe(0);
});

test("without a stored ladder the live rollup is kept while the store hands out the same records, and rebuilt for a new array", async () => {
  const { loadGuildData } = await import("@/lib/guilds");
  const first = await loadGuildData();
  expect(first.unreachable).toBe(false);
  expect((await loadGuildData()).instances).toBe(first.instances);
  // A publication change (an opt-out inside a roster) comes as a new array, even with the same rows.
  holder.records = [...holder.records];
  expect((await loadGuildData()).instances).not.toBe(first.instances);
});

test("a guild the armory has redirects for good to its armory page; addon-only guilds keep their page", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await holder.store!.upsert([
    { name: "Korgash", realm: "CAMWOW US1 Realm 3 PvE", race: "Orc", class: "WARRIOR", level: 60, guild: "Fatal", seen: "2026-10-23" },
    { name: "Mirel", realm: "CAMWOW US1 Realm 3 PvE", race: "Human", class: "MAGE", level: 40, guild: "Glizzy Gang", seen: "2026-10-23" },
  ]);
  directory.armory.set("us/fatal", { region: "us", slug: "fatal", name: "Fatal", faction: "Horde", rulesetId: 2, ruleset: "Normal" });
  // The EU Glizzy Gang is another guild: the US addon page stays.
  directory.armory.set("eu/glizzy-gang", { region: "eu", slug: "glizzy-gang", name: "Glizzy Gang", faction: "Horde", rulesetId: 2, ruleset: "Normal" });
  // With the armory off, every addon page stays.
  expect(await guildPage("camwow-us1-realm-3-pve", "fatal")).toContain("Korgash");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  await expect(guildPage("camwow-us1-realm-3-pve", "fatal")).rejects.toThrow("NEXT_REDIRECT 308 /armory/us/guilds/fatal");
  expect(await guildPage("camwow-us1-realm-3-pve", "glizzy-gang")).toContain("Mirel");
  expect(await guildPage("forever-pioneer", "night-watch")).toContain("Night Watch");
  // A hidden guild is a 404 on the addon address too, never a redirect to a page that is hidden.
  await holder.store!.suppressGuild("CAMWOW US1 Realm 3 PvE", "Fatal");
  await expect(guildPage("camwow-us1-realm-3-pve", "fatal")).rejects.toThrow("NEXT_NOT_FOUND");
});

test("the old hub redirects for good to the guilds section of /rankings, carrying a name search", async () => {
  on();
  expect(await hub()).toBe("NEXT_REDIRECT 308 /rankings#guilds");
  expect(await hub({ q: "Night Watch", instance: "409", realm: "x" })).toBe("NEXT_REDIRECT 308 /rankings?guild=Night+Watch#guilds");
  vi.unstubAllEnvs();
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  expect(await hub({ q: "fat" })).toBe("NEXT_REDIRECT 308 /rankings?guild=fat#guilds");
  expect(holder.reads).toBe(0);
});

test("a realm address redirects to the realm filter on the guild search, without a read", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const read = vi.spyOn(holder.store!, "realmGuilds");
  await expect(realmPage("forever-pioneer")).rejects.toThrow("NEXT_REDIRECT 308 /rankings?realm=forever-pioneer#guilds");
  // The realm list's page carries over, so the 51st guild of a realm is still one link away.
  await expect(realmPage("Forever-Pioneer", { page: "2" })).rejects.toThrow("NEXT_REDIRECT 308 /rankings?realm=forever-pioneer&page=2#guilds");
  expect(read).not.toHaveBeenCalled();
  const { generateMetadata } = await import("./[slug]/page");
  expect(generateMetadata().robots).toEqual({ index: false, follow: false });
  // With the switch off a realm address is a 404, as before.
  vi.unstubAllEnvs();
  await expect(realmPage("forever-pioneer")).rejects.toThrow("NEXT_NOT_FOUND");
});

test("with the armory on, an addon-only guild page links a read of the guild in the region its realm names", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  await holder.store!.upsert([{ name: "Mirel", realm: "CAMWOW US1 Realm 3 PvE", race: "Human", class: "MAGE", level: 40, guild: "Glizzy Gang", seen: "2026-10-23" }]);
  const html = await guildPage("camwow-us1-realm-3-pve", "glizzy-gang");
  expect(html).toContain("Not read from Blizzard yet");
  expect(html).toContain('href="/armory/guilds/submit?region=us&amp;name=Glizzy+Gang"');
  expect(html).toContain('href="/rankings#guilds"');
});

test("an accented addon-only guild links to a lossless address, which opens its page", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await holder.store!.upsert([{ name: "Mirel", realm: "Forever Pioneer", race: "Human", class: "MAGE", level: 40, guild: "Élan", seen: "2026-10-23" }]);
  const { guildPath } = await import("@/lib/guilds");
  // The older slug dropped the accent ("/lan"), which named no guild.
  expect(guildPath("Forever Pioneer", "Élan")).toBe("/guilds/forever-pioneer/%C3%A9lan");
  expect(await guildPage("forever-pioneer", "%C3%A9lan")).toContain("Élan");
  // Hyphens and spaces stay apart: "Ember Watch" and "Ember-Watch" are two addresses.
  expect(guildPath("Forever Pioneer", "Ember Watch")).toBe("/guilds/forever-pioneer/ember-watch");
  expect(guildPath("Forever Pioneer", "Ember-Watch")).toBe("/guilds/forever-pioneer/ember--watch");
});

test("an older guild address redirects to the lossless one while it names one guild; two realms that slug alike name neither", async () => {
  on();
  const pair = (realm: string, guildName: string, encounterId: number) => ["x1", "x2"].map((installId) => ({ ...kill(installId, guildName, encounterId, "Lucifron", "2026-10-22T20:00:00Z"), realm, eventId: `${installId}:${realm}:${guildName}` }));
  holder.records = [...world, ...memberKills, ...pair("Forever Pioneer", "Ash'ka", 663), ...pair("Réve", "Ember", 663), ...pair("Rève", "Ember", 663)];
  // guildSlug dropped the apostrophe: "ashka" still finds Ash'ka, and says where it lives now.
  await expect(guildPage("forever-pioneer", "ashka")).rejects.toThrow("NEXT_REDIRECT 308 /guilds/forever-pioneer/ash'ka");
  expect(await guildPage("forever-pioneer", "ash'ka")).toContain("Ash&#x27;ka");
  // "r-ve" was both realms' slug: it names neither now; each realm has its own address.
  await expect(guildPage("r-ve", "ember")).rejects.toThrow("NEXT_NOT_FOUND");
  expect(await guildPage(encodeURIComponent("réve"), "ember")).toContain("guild on Réve");
  expect(await guildPage(encodeURIComponent("rève"), "ember")).toContain("guild on Rève");
});

test("a hide on one spelling covers the guild's other spelling: the addon page is a 404", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await holder.store!.upsert([{ name: "Mirel", realm: "Forever Pioneer", race: "Human", class: "MAGE", level: 40, guild: "Ember Watch", seen: "2026-10-23" }]);
  expect(await guildPage("forever-pioneer", "ember-watch")).toContain("Ember Watch");
  // Blizzard's spelling of the guild hidden: the addon's spelling of it goes too.
  await holder.store!.suppressGuild("Forever Pioneer", "Ember-Watch");
  await expect(guildPage("forever-pioneer", "ember-watch")).rejects.toThrow("NEXT_NOT_FOUND");
});

test("an addon guild page redirects to the armory guild only when no addon guild on another realm matches it too", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const { armoryGuild } = await import("@/lib/armory.fixture");
  directory.armory.set("us/ember", armoryGuild({ region: "us", slug: "ember", name: "Ember", rulesetId: 2, ruleset: "Normal" }));
  await holder.store!.upsert([{ name: "Mirel", realm: "CAMWOW US1 Realm 3 PvE", race: "Human", class: "MAGE", level: 40, guild: "Ember", seen: "2026-10-23" }]);
  await expect(guildPage("camwow-us1-realm-3-pve", "ember")).rejects.toThrow("NEXT_REDIRECT 308 /armory/us/guilds/ember");
  // A second US PvE realm with an "Ember": which one Blizzard's guild is cannot be told, so neither page redirects.
  await holder.store!.upsert([{ name: "Arden", realm: "CAMWOW US1 Realm 5 PvE", race: "Human", class: "MAGE", level: 40, guild: "Ember", seen: "2026-10-23" }]);
  expect(await guildPage("camwow-us1-realm-3-pve", "ember")).toContain("Not read from Blizzard yet");
  expect(await guildPage("camwow-us1-realm-5-pve", "ember")).toContain("Not read from Blizzard yet");
});

// #1756's read-once and batched-count checks, re-homed from the /guilds hub (now a redirect) onto the loaders.
test("a search reads the guild data once per request when the caller passes it", async () => {
  on();
  const hidden = vi.spyOn(holder.store!, "hiddenGuilds");
  const { loadGuildData, loadGuildSearch } = await import("@/lib/guilds");
  const data = await loadGuildData();
  const found = await loadGuildSearch("nig", data);
  expect(found.results.map((g) => g.guildName)).toEqual(["Night Watch"]);
  expect(holder.reads).toBe(1);
  expect(hidden).toHaveBeenCalledOnce();
});

test("the ladder counts members seen for its page in one read, and one read per guild before the migration", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const counts = vi.spyOn(holder.store!, "guildMemberCounts");
  const members = vi.spyOn(holder.store!, "guildMembers");
  const { loadGuildData, loadLadder } = await import("@/lib/guilds");
  const data = await loadGuildData();
  const seen = async () => (await loadLadder(data, {})).rows.find((r) => r.guildName === "Night Watch")?.membersSeen;
  // Night Watch has two characters seen.
  expect(await seen()).toBe(2);
  expect(counts).toHaveBeenCalledOnce();
  expect(members).not.toHaveBeenCalled();
  const { PlayerStoreError } = await import("@/lib/player-store");
  counts.mockClear().mockRejectedValue(new PlayerStoreError(404, "PGRST202"));
  expect(await seen()).toBe(2);
  expect(members).toHaveBeenCalled();
  // Any other failure leaves the counts out, as a failed read did before.
  members.mockClear();
  counts.mockRejectedValue(new PlayerStoreError(500, null));
  expect(await seen()).toBeNull();
  expect(members).not.toHaveBeenCalled();
});
