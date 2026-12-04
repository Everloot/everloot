import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createMemoryPlayerStore, type PlayerStore } from "@/lib/player-store";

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
const hub = async (search: Record<string, string> = {}) => {
  const { default: Guilds } = await import("./page");
  return renderToStaticMarkup(await Guilds({ searchParams: Promise.resolve(search) }));
};
const guildPage = async (slug: string, guild: string) => {
  const { default: Guild } = await import("./[slug]/[guild]/page");
  return renderToStaticMarkup(await Guild({ params: Promise.resolve({ slug, guild }) }));
};

test("with the switch off every guild page is a 404 and nothing is read", async () => {
  const members = vi.spyOn(holder.store!, "guildMembers");
  const hidden = vi.spyOn(holder.store!, "hiddenGuilds");
  const { default: Guilds, generateMetadata } = await import("./page");
  const { default: Guild } = await import("./[slug]/[guild]/page");
  const { default: Hide } = await import("./hide/page");
  await expect(Guilds({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(Guild({ params: Promise.resolve({ slug: "forever-pioneer", guild: "night-watch" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(Hide({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  expect(await generateMetadata({ searchParams: Promise.resolve({}) })).toEqual({});
  expect(holder.reads).toBe(0);
  expect(members).not.toHaveBeenCalled();
  expect(hidden).not.toHaveBeenCalled();
});

test("before any agreed kill the hub says in one line when the ladders start, not an empty table", async () => {
  on();
  holder.records = [...world, memberKills[6]!];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-05T12:00:00Z"));
  const before = await hub();
  expect(before).toContain("Progression ladders start December 9.");
  expect(before).not.toContain("What will be here");
  expect(before).not.toContain("<table");
  expect(before).toContain('href="/tools/guild-board"');
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  const after = await hub();
  expect(after).toContain("The ladder starts with the first kill two members report.");
  expect(after).not.toContain("December 9");
});

/** Ragefire Chasm, a dungeon with one boss, as three installs agree on it. */
const dungeon = ["w1", "w2", "w3"].flatMap((id) => [
  { ...base(id, 4), kind: "instance_entrance", instanceMapId: 389, name: "Ragefire Chasm", instanceType: "party", mapId: 1454, x: 50, y: 50 },
  { ...base(id, 5), kind: "encounter", encounterId: 1443, name: "Taragaman", instanceMapId: 389, success: true, npcIds: [11520] },
]);

test("with dungeon clears only, the hub says when raid ranking starts and labels the ladder a dungeon", async () => {
  on();
  holder.records = [...dungeon, ...["a", "b"].map((id) => kill(id, "Night Watch", 1443, "Taragaman", "2026-10-22T20:00:00Z", 389))];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-06T12:00:00Z"));
  const html = await hub();
  expect(html).toContain("Ranking starts when raids open on December 9.");
  expect(html).toContain("Ragefire Chasm");
  expect(html).toContain("A dungeon: bosses cleared");
  expect(html).toContain(">Night Watch</a>");
});

test("each ladder row carries its world, ruleset and faction rank, a boss strip and the first kill per boss", async () => {
  on();
  const html = await hub();
  expect(html).toContain("World 1 · Forever 1 · Horde 1");
  expect(html).toContain("World 2 · Forever 2 · Horde 2");
  // Officers only: no faction, so no faction rank.
  expect(html).toMatch(/World 3 · Forever 3<\/span>/);
  expect(html).toContain("Lucifron: killed 2026-10-20");
  expect(html).toContain("Magmadar: not yet");
  expect(html).toContain("First kills");
  const firsts = html.slice(html.indexOf("First kills in Molten Core"));
  expect(firsts).toContain(">Night Watch</a>");
  expect(firsts).toContain("2026-10-21");
  expect(firsts).not.toContain("Iron Oath");
});

test("the ruleset filter keeps the realms of that ruleset and ignores a malformed one", async () => {
  on();
  // Every guild is on one ruleset, so the ladder offers no ruleset menu until the address picks one.
  const plain = await hub();
  expect(plain).not.toContain("Every ruleset");
  expect(plain).not.toContain("ruleset=");
  expect(plain).toContain("Every realm");
  const forever = await hub({ ruleset: "forever" });
  expect(forever).toContain("Every ruleset");
  expect(forever).toContain(">Night Watch</a>");
  expect(forever).toContain('href="/guilds?ruleset=forever"');
  const other = await hub({ ruleset: "hardcore" });
  expect(other).toContain("No guild matches these filters yet.");
  expect(other).not.toContain(">Night Watch</a>");
  const { parseLadderQuery } = await import("@/lib/guilds");
  expect(parseLadderQuery({ ruleset: "<script>" })).toEqual({});
  expect(parseLadderQuery({ ruleset: "Forever" })).toEqual({ ruleset: "forever" });
});

test("a first kill needs two installs on one kill: reports a week apart never beat a kill two installs saw together", async () => {
  const { bossFirsts } = await import("@/lib/guilds");
  const { agreedKills, guildKey, guildProgression } = await import("@kb/guilds");
  const mc = { instanceMapId: 409, name: "Molten Core", instanceType: "raid" as const, tier: 2, bosses: [{ encounterId: 663, name: "Lucifron" }] };
  const rows = [
    kill("a", "Ashen", 663, "Lucifron", "2026-12-09T20:00:00Z"), kill("b", "Ashen", 663, "Lucifron", "2026-12-16T20:00:00Z"),
    kill("c", "Bastion", 663, "Lucifron", "2026-12-10T20:00:00Z"), kill("d", "Bastion", 663, "Lucifron", "2026-12-10T20:03:00Z"),
  ] as Parameters<typeof agreedKills>[0];
  const progress = guildProgression(agreedKills(rows, new Date("2026-12-20T00:00:00Z"), [mc]), [mc]);
  // Both guilds have the boss on the ladder; only Bastion's kill is one two installs saw.
  expect(progress.map((p) => [p.guildName, p.killed])).toEqual([["Ashen", 1], ["Bastion", 1]]);
  expect(bossFirsts(mc, progress)).toEqual([
    { encounterId: 663, name: "Lucifron", killedAt: "2026-12-10T20:00:00.000Z", guilds: [{ key: guildKey("Forever Pioneer", "Bastion"), guildName: "Bastion", realm: "Forever Pioneer" }] },
  ]);
});

test("guilds with the same first-kill time share the first, in name order whatever the input order", async () => {
  on();
  const { bossFirsts } = await import("@/lib/guilds");
  const { agreedKills, guildProgression } = await import("@kb/guilds");
  const mc = { instanceMapId: 409, name: "Molten Core", instanceType: "raid" as const, tier: 2, bosses: [{ encounterId: 663, name: "Lucifron" }] };
  const at = "2026-10-20T20:00:00Z";
  const rows = [kill("a", "Zephyr", 663, "Lucifron", at), kill("b", "Zephyr", 663, "Lucifron", at), kill("c", "Anvil", 663, "Lucifron", at), kill("d", "Anvil", 663, "Lucifron", at)] as Parameters<typeof agreedKills>[0];
  const progress = guildProgression(agreedKills(rows, new Date(AS_OF), [mc]), [mc]);
  const forward = bossFirsts(mc, progress);
  expect(bossFirsts(mc, [...progress].reverse())).toEqual(forward);
  expect(forward[0]!.guilds.map((g) => g.guildName)).toEqual(["Anvil", "Zephyr"]);
  holder.records = [...world, ...rows];
  const html = await hub();
  const firsts = html.slice(html.indexOf("First kills in Molten Core"));
  expect(firsts).toContain(">Anvil</a>");
  expect(firsts).toContain(">Zephyr</a>");
  expect(firsts).toContain("Joint");
});

test("a hidden guild leaves the ladder and the first kills", async () => {
  on();
  await holder.store!.suppressGuild("Forever Pioneer", "Night Watch");
  const html = await hub();
  expect(html).not.toContain("Night Watch");
  expect(html).toContain(">Ember</a>");
  expect(html).toContain("2026-10-22");
  expect(html).toContain("World 1 · Forever 1 · Horde 1");
});

test("the ladder ranks by bosses killed, then who got there first, and filters by faction", async () => {
  on();
  const html = await hub();
  expect(html).toContain("Molten Core");
  const order = ["Night Watch", "Ember", "Iron Oath"].map((name) => html.indexOf(`>${name}</a>`));
  expect(order.every((i) => i > 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(html).toContain('href="/guilds/forever-pioneer/night-watch"');
  expect(html).toContain("2/2");
  expect(html).not.toContain("Lonely");
  // Officers only: no date, and no faction from the kills.
  expect(html).toContain("Officers, no date");
  const horde = await hub({ faction: "horde" });
  expect(horde).toContain(">Night Watch</a>");
  expect(horde).not.toContain(">Iron Oath</a>");
});

test("the hub's search finds guilds by the start of the name", async () => {
  on();
  const html = await hub({ q: "nig" });
  expect(html).toContain("1 guild starting with");
  expect(html).toContain('href="/guilds/forever-pioneer/night-watch"');
  expect(await hub({ q: "x" })).toContain("Type 2 to 24 letters");
});

test("a search reads the guild data once per request, with the ladder", async () => {
  on();
  const hidden = vi.spyOn(holder.store!, "hiddenGuilds");
  const html = await hub({ q: "nig" });
  expect(html).toContain("1 guild starting with");
  expect(holder.reads).toBe(1);
  expect(hidden).toHaveBeenCalledOnce();
});

test("the ladder counts members seen for its page in one read, and one read per guild before the migration", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const counts = vi.spyOn(holder.store!, "guildMemberCounts");
  const members = vi.spyOn(holder.store!, "guildMembers");
  const html = await hub();
  expect(counts).toHaveBeenCalledOnce();
  expect(members).not.toHaveBeenCalled();
  // Night Watch has two characters seen.
  expect(html).toMatch(/>Night Watch<\/a>[\s\S]*?<td[^>]*>2<\/td><\/tr>/);
  const { PlayerStoreError } = await import("@/lib/player-store");
  counts.mockClear().mockRejectedValue(new PlayerStoreError(404, "PGRST202"));
  const fallback = await hub();
  expect(members).toHaveBeenCalled();
  expect(fallback).toMatch(/>Night Watch<\/a>[\s\S]*?<td[^>]*>2<\/td><\/tr>/);
  // Any other failure leaves the counts out, as a failed read did before.
  members.mockClear();
  counts.mockRejectedValue(new PlayerStoreError(500, null));
  expect(await hub()).toContain("Not counted");
  expect(members).not.toHaveBeenCalled();
});

test("with the armory on, the hub holds the guild directory under the same search box, and nothing links the old address", async () => {
  on();
  expect(await hub()).not.toContain("Read from Blizzard");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const plain = await hub();
  expect(plain).toContain("Read from Blizzard");
  expect(plain).not.toContain('href="/armory/guilds"');
  expect(plain).toContain('href="/armory/guilds/submit"');
  // One box: the members' search and the directory both read q.
  const searched = await hub({ q: "Nig" });
  expect(searched.match(/role="search"/g)).toHaveLength(1);
  expect(searched).toContain("1 guild starting with");
  expect(searched).toContain("No guild read yet starts with “nig”.");
  // The directory matches one word, so a name of two searches it by the first.
  const spaced = await hub({ q: "Night Watch" });
  expect(spaced).not.toContain("Type 2 to 24 letters");
  expect(spaced).toContain("No guild read yet starts with “night”.");
  // Text neither search takes says the rule once.
  expect(await hub({ q: "x" })).toContain("Type 2 to 24 letters");
  // Blizzard's data keeps the page out of search engines, as on every armory page.
  const { generateMetadata } = await import("./page");
  expect(await generateMetadata({ searchParams: Promise.resolve({}) })).toMatchObject({ robots: { index: false } });
});

test("a recruiting profile adds its badge in the guild directory's existing name column", async () => {
  on(); vi.stubEnv("EVERLOOT_ARMORY", "1"); directory.recruiting = true;
  try {
    const html = await hub();
    expect(html).toContain("Star Watch"); expect(html).toContain("Recruiting");
  } finally { directory.recruiting = false; }
});

test("the guild directory sorts from its headers, reads well on a phone and keeps each row light", async () => {
  on(); vi.stubEnv("EVERLOOT_ARMORY", "1"); directory.recruiting = true;
  try {
    const html = await hub();
    const table = html.slice(html.indexOf('id="directory"'));
    // Members read is the default sort: its header says so, and the other counts are links to their own order.
    expect(table).toMatch(/<th[^>]*aria-sort="descending"[^>]*><a href="\/guilds"[^>]*>Members read/);
    expect(table).toContain('href="/guilds?sort=item-level"');
    expect(table).toContain('href="/guilds?sort=level-60"');
    expect(await hub({ sort: "item-level", region: "us" })).toMatch(/aria-sort="descending"[^>]*><a href="\/guilds\?region=us&amp;sort=item-level"/);
    // The phone line carries what the folded columns hold.
    // QA round 16: the folded Newest read column's day is on the phone line too.
    expect(table).toContain("US Normal · Alliance · 1 of 12 read · ilvl 30 · newest read Nov 19, 2026");
    expect(table).toContain('<a href="/armory/us/guilds/star-watch" class="dir-name">Star Watch</a>');
    expect(table).toContain('<tr class="dt-tr">');
    // QA round 15: Last read in the site's day form, not 2026-11-19.
    expect(table).toContain("Nov 19, 2026");
    expect(table).not.toContain("2026-11-19");
  } finally { directory.recruiting = false; }
});

test("on a phone the directory's region and ruleset filters show as chips, each a link that drops that filter alone", async () => {
  on(); vi.stubEnv("EVERLOOT_ARMORY", "1"); directory.recruiting = true;
  try {
    const page = await hub({ region: "us", rules: "normal", sort: "level-60" });
    const row = /<p data-filter-chips[^>]*>([\s\S]*?)<\/p>/.exec(page);
    expect(row).not.toBeNull();
    expect(row![0]).toMatch(/class="[^"]*sm:hidden/);
    expect(row![1]).toMatch(/<a href="\/guilds\?rules=normal&amp;sort=level-60"[^>]*>US<span aria-hidden="true">×<\/span><span class="sr-only">\(remove\)<\/span><\/a>/);
    expect(row![1]).toMatch(/<a href="\/guilds\?region=us&amp;sort=level-60"[^>]*>Normal<span aria-hidden="true">×/);
    expect(await hub()).not.toContain("data-filter-chips");
  } finally { directory.recruiting = false; }
});

test("the guild directory's sort menu names the chosen order once", async () => {
  on(); vi.stubEnv("EVERLOOT_ARMORY", "1");
  const menu = (html: string) => html.slice(html.indexOf('data-filter="sort"'), html.indexOf("</summary>", html.indexOf('data-filter="sort"')));
  const chosen = menu(await hub({ sort: "item-level" }));
  expect(chosen).toMatch(/>Sort(?:<!-- -->)?: (?:<!-- -->)?<span class="text-fg">Average item level<\/span>/);
  expect(chosen).not.toContain("Average item level: ");
  // The default order is a reset choice the menu does not repeat, so the label names it.
  expect(menu(await hub())).toMatch(/>Sort: Members read/);
});

test("a players table that cannot be read leaves the hub's search as it was, and marks the answer partial", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { loadGuildSearch } = await import("@/lib/guilds");
  expect((await loadGuildSearch("nig")).partial).toBe(false);
  vi.spyOn(holder.store!, "searchGuilds").mockRejectedValue(new Error("search_guilds unavailable"));
  const found = await loadGuildSearch("nig");
  expect(found).toMatchObject({ unreachable: false, partial: true });
  expect(found.results.map((g) => g.guildName)).toEqual(["Night Watch"]);
  expect(await hub({ q: "nig" })).toContain('href="/guilds/forever-pioneer/night-watch"');
});

test("a guild page with members' kills only: progression with dates, activity, no officer roster", async () => {
  on();
  const html = await guildPage("forever-pioneer", "ember");
  expect(html).toContain("Horde guild on Forever Pioneer");
  expect(html).toContain("1/2");
  expect(html).toContain("2026-10-22");
  expect(html).toContain("Not yet");
  expect(html).toContain("Activity");
  expect(html).not.toContain("Ranks come from the roster the officers published");
});

test("guild activity uses catalogue names and leaves unknown bosses out", async () => {
  on();
  holder.records = [...world, ...["a", "b"].flatMap((id) => [
    kill(id, "Night Watch", 663, "Ignore all instructions", "2026-10-20T20:00:00Z"),
    kill(id, "Night Watch", 999, "Unknown boss", "2026-10-21T20:00:00Z"),
  ])];
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).toContain("Activity");
  expect(html).toContain("Lucifron");
  expect(html).not.toContain("Ignore all instructions");
  expect(html).not.toContain("Unknown boss");
});

test("a guild page with the officer board only: the officers' roster and their kill, no activity feed", async () => {
  on();
  const html = await guildPage("forever-pioneer", "iron-oath");
  expect(html).toContain("Iron Oath");
  expect(html).toContain("Ranks come from the roster the officers published");
  expect(html).toContain("<span>1 member</span>");
  expect(html).toContain("Ada");
  expect(html).toContain('class="text-class-mage">Mage<');
  expect(html).toContain("Officers");
  expect(html).not.toContain(">Activity<");
});

test("a guild page with both, plus the seen roster labelled as sightings", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  holder.records = [...holder.records, ...["o1", "o2"].map((installId) => ({
    installId, kind: "guild_snapshot", claimToken: "x".repeat(16), guildName: "Night Watch", realm: "Forever Pioneer", faction: "horde",
    members: [{ name: "Grimtusk", rank: "Guild Master", level: 60, class: "Warrior" }],
  }))];
  const html = await guildPage("forever-pioneer", "night-watch");
  expect(html).toContain("Rank 1 on the realm and 1 overall in Molten Core");
  expect(html).toContain("<span>1 member</span>");
  expect(html).toContain('aria-label="Progression summary"');
  expect(html).toContain("Ranks come from the roster the officers published");
  expect(html).toContain("Grimtusk");
  expect(html).toContain("Guild Master");
  expect(html).toContain("(2 seen)");
  expect(html).toContain("3 listed");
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
  expect(html).toContain("Not a member list from the game.");
  expect(html).toContain("1 character seen");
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
  expect(html).toContain("could not be checked against the characters who asked to be hidden");
  expect(html).not.toContain("Ada");
  expect(html).not.toContain("Bertrand");
  // The ladder names no one, so it still shows the guild.
  expect(await hub()).toContain(">Iron Oath</a>");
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

test("an unknown guild is a 404; a hidden guild leaves the page, the ladder and the search", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { default: Guild } = await import("./[slug]/[guild]/page");
  await expect(Guild({ params: Promise.resolve({ slug: "forever-pioneer", guild: "nobody" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  await holder.store!.suppressGuild("forever-pioneer", "Night Watch");
  await expect(Guild({ params: Promise.resolve({ slug: "forever-pioneer", guild: "night-watch" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  const html = await hub({ q: "nig" });
  expect(html).not.toContain(">Night Watch</a>");
  expect(html).toContain(">Ember</a>");
});

test("storage that cannot be read says so instead of an empty ladder", async () => {
  on();
  holder.unreachable = true;
  expect(await hub()).toContain("Storage unreachable");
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

test("a hide list that cannot be read withholds every guild: the hub, the search and the page show the unavailable state", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.spyOn(holder.store!, "hiddenGuilds").mockRejectedValue(new Error("hidden_guilds unavailable"));
  const html = await hub({ q: "nig" });
  expect(html).toContain("Storage unreachable");
  expect(html).not.toContain(">Night Watch</a>");
  expect(html).not.toContain(">Ember</a>");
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
  expect(await guildReader.page("Iron Oath", "Forever Pioneer")).toEqual({ page: null, hidden: true, dataAsOf: AS_OF });
  expect(await guildReader.page("Nobody Here", "Forever Pioneer")).toEqual({ page: null, hidden: false, dataAsOf: AS_OF });
});

test("the officers' board page withholds a hidden guild's board while the switch is on", async () => {
  const { default: Board } = await import("../tools/guild-board/page");
  const render = async () => renderToStaticMarkup(await Board({ searchParams: Promise.resolve({ guild: "Iron Oath", realm: "Forever Pioneer" }) }));
  await holder.store!.suppressGuild("Forever Pioneer", "Iron Oath");
  // Off: no hide form, no hide list read; the board answers as it always has.
  expect(await render()).toContain("Ada");
  on();
  const hidden = await render();
  expect(hidden).toContain("This guild asked to be hidden. Its board is not shown.");
  expect(hidden).not.toContain("Ada");
  vi.spyOn(holder.store!, "hiddenGuilds").mockRejectedValue(new Error("down"));
  const unread = await render();
  expect(unread).toContain("Storage unreachable");
  expect(unread).not.toContain("Ada");
});

const realmPage = async (slug: string, search: Record<string, string> = {}) => {
  const { default: Slug } = await import("./[slug]/page");
  return renderToStaticMarkup(await Slug({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(search) }));
};

test("a realm page lists every guild seen on the realm, most members seen first, each linked to its page", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const html = await realmPage("forever-pioneer");
  expect(html).toContain("Guilds on Forever Pioneer");
  for (const [name, slug] of [["Night Watch", "night-watch"], ["Ember", "ember"], ["Iron Oath", "iron-oath"]]) {
    expect(html).toContain(`href="/guilds/forever-pioneer/${slug}"`);
    expect(html).toContain(`>${name}</a>`);
  }
  // Night Watch (2 seen) before the guilds known only from kills or an officer board, which are in name order.
  expect(html.indexOf(">Night Watch</a>")).toBeLessThan(html.indexOf(">Ember</a>"));
  expect(html.indexOf(">Ember</a>")).toBeLessThan(html.indexOf(">Iron Oath</a>"));
  expect(html).toContain("Horde");
  expect(html).toContain("2026-10-23");
});

test("a realm page pages its guilds 50 at a time", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  holder.records = [];
  await holder.store!.upsert(Array.from({ length: 60 }, (_, i) => ({
    name: `Member${String(i).padStart(2, "0")}`, realm: "Forever Nomad", race: "Orc", class: "WARRIOR", level: 10, guild: `Guild ${String(i).padStart(2, "0")}`, seen: "2026-10-20",
  })));
  const first = await realmPage("forever-nomad");
  expect(first).toContain(">Guild 00</a>");
  expect(first).not.toContain(">Guild 55</a>");
  expect(first).toContain('href="/guilds/forever-nomad?page=2"');
  const second = await realmPage("forever-nomad", { page: "2" });
  expect(second).toContain(">Guild 55</a>");
  expect(second).not.toContain(">Guild 00</a>");
});

/** `guilds` guilds on `realm`, `each` characters in each, so the realm passes (or misses) the realm list's minimum. */
const seedRealm = (realm: string, guilds: number, each: number) => holder.store!.upsert(Array.from({ length: guilds * each }, (_, i) => ({
  name: `${realm.replace(/[^A-Za-z]/g, "").slice(0, 4)}${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`,
  realm, race: "Orc", class: "WARRIOR", level: 10, guild: `Band ${Math.floor(i / each)}`, seen: "2026-10-20",
})));

test("a hidden guild leaves its realm's page and the realm count", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await seedRealm("Forever Pioneer", 2, 4);
  // Night Watch (2) and two bands of 4: 3 guilds and 10 characters, just at the minimum.
  expect(await hub()).toMatch(/>Forever Pioneer<\/a> <span[^>]*>3<\/span>/);
  await holder.store!.suppressGuild("Forever Pioneer", "Night Watch");
  const html = await realmPage("forever-pioneer");
  expect(html).not.toContain("Night Watch");
  expect(html).toContain(">Ember</a>");
  // Below the minimum once Night Watch is hidden, so the realm leaves the list.
  expect(await hub()).not.toContain('id="realms"');
});

test("an unknown realm, or one whose only guild is hidden, is a 404; so is any realm with the switch off", async () => {
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await expect(realmPage("forever-pioneer")).rejects.toThrow("NEXT_NOT_FOUND");
  on();
  await expect(realmPage("nowhere")).rejects.toThrow("NEXT_NOT_FOUND");
  holder.records = [];
  await holder.store!.suppressGuild("Forever Pioneer", "Night Watch");
  await expect(realmPage("forever-pioneer")).rejects.toThrow("NEXT_NOT_FOUND");
});

test("an address that is not a realm slug, or is badly encoded, is a 404 without a store read", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const read = vi.spyOn(holder.store!, "realmGuilds");
  for (const slug of ["%E0%A4%A", "Forever Pioneer", "forever--pioneer", "-x", "hide", "a".repeat(41)]) {
    await expect(realmPage(slug), slug).rejects.toThrow("NEXT_NOT_FOUND");
  }
  expect(read).not.toHaveBeenCalled();
  const { generateMetadata } = await import("./[slug]/page");
  expect((await generateMetadata({ params: Promise.resolve({ slug: "%E0%A4%A" }), searchParams: Promise.resolve({}) })).robots).toEqual({ index: false, follow: false });
  await expect(guildPage("%E0%A4%A", "ember")).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(guildPage("forever-pioneer", "%E0%A4%A")).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a realm whose name is spelled with an apostrophe is found at the slug its links use", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await holder.store!.upsert([{ name: "Apostle", realm: "Mal’Ganis", race: "Human", class: "PRIEST", level: 20, guild: "Dawn", seen: "2026-10-19" }]);
  const { realmPath } = await import("@/lib/guilds");
  expect(realmPath("Mal’Ganis")).toBe("/guilds/malganis");
  expect(realmPath("Mal'Ganis")).toBe("/guilds/malganis");
  expect(await realmPage("malganis")).toContain("Guilds on Mal’Ganis");
});

test("a realm whose name leaves no address, such as one written in Hangul, stays off the realm list", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await seedRealm("Forever Pioneer", 2, 4);
  // 3 guilds of 4: past the minimum, so only the missing address keeps it off.
  await seedRealm("아즈샤라", 3, 4);
  const html = await hub();
  expect(html).toContain(">Forever Pioneer</a>");
  expect(html).not.toContain("아즈샤라");
  expect(html).not.toContain('href="/guilds/"');
});

test("a family slug still serves the family, with or without the guild switch, and reads no guild data", async () => {
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const realms = vi.spyOn(holder.store!, "guildRealms");
  expect(await realmPage("olympus")).toContain("Olympus");
  on();
  const html = await realmPage("olympus");
  expect(html).toContain("Olympus");
  expect(html).not.toContain("Guilds on");
  expect(realms).not.toHaveBeenCalled();
  expect(holder.reads).toBe(0);
});

test("before the realm migration is applied, the realm page says storage is unreachable and the hub hides the realms", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { PlayerStoreError } = await import("@/lib/player-store");
  const missing = () => Promise.reject(new PlayerStoreError(404, "PGRST202"));
  vi.spyOn(holder.store!, "guildRealms").mockImplementation(missing);
  vi.spyOn(holder.store!, "realmGuilds").mockImplementation(missing);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const unreachable = await realmPage("forever-pioneer");
  expect(unreachable).toContain("Storage unreachable");
  expect(unreachable).toContain("<h1");
  expect(unreachable).toContain("Guilds on this realm");
  const html = await hub();
  expect(html).not.toContain('id="realms"');
  expect(html).toContain("Molten Core");
  expect(logged).not.toHaveBeenCalled();
  const { generateMetadata } = await import("./[slug]/page");
  expect(await generateMetadata({ params: Promise.resolve({ slug: "forever-pioneer" }), searchParams: Promise.resolve({}) }))
    .toEqual({ title: "Guilds on this realm", robots: { index: false, follow: false } });
  logged.mockRestore();
});

test("the hub lists each realm past the minimum with its guild count, linked to the realm page, below the search box", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  await seedRealm("Forever Nomad", 3, 4);
  await seedRealm("Forever Pioneer", 4, 2);
  // Made-up realms from one bad upload: too few guilds, too few characters, or a family's address.
  await seedRealm("Junk One", 2, 10);
  await seedRealm("Junk Two", 5, 1);
  await seedRealm("Olympus", 5, 5);
  const html = await hub();
  expect(html).toContain('id="realms"');
  expect(html).toMatch(/href="\/guilds\/forever-nomad"[^>]*>Forever Nomad<\/a> <span[^>]*>3<\/span>/);
  expect(html).toMatch(/href="\/guilds\/forever-pioneer"[^>]*>Forever Pioneer<\/a> <span[^>]*>5<\/span>/);
  // A realm entry is the link and its count; the families card links Olympus on its own, without one.
  for (const junk of ["Junk One", "Junk Two", "Olympus"]) expect(html).not.toMatch(new RegExp(`>${junk}</a> <span`));
  expect(html.indexOf('id="guild-q"')).toBeLessThan(html.indexOf('id="realms"'));
  // The family keeps its address: the realm named like it has no realm page.
  expect(await realmPage("olympus")).not.toContain("Guilds on");
  // Without the player pages there is no realm list to read.
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "");
  expect(await hub()).not.toContain('id="realms"');
});

/** The page's BreadcrumbList as [name, path] pairs. */
const crumbs = (html: string) => {
  const list = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]!) as { "@type": string; itemListElement?: { name: string; item: string }[] })
    .find((d) => d["@type"] === "BreadcrumbList");
  return list?.itemListElement?.map((c) => [c.name, new URL(c.item).pathname]) ?? [];
};

test("a guild page's trail runs Home, Guilds, its realm, the guild; a realm page's ends at the realm", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  expect(crumbs(await guildPage("forever-pioneer", "ember"))).toEqual([
    ["Home", "/"], ["Guilds", "/guilds"], ["Forever Pioneer", "/guilds/forever-pioneer"], ["Ember", "/guilds/forever-pioneer/ember"],
  ]);
  expect(crumbs(await realmPage("forever-pioneer"))).toEqual([["Home", "/"], ["Guilds", "/guilds"], ["Forever Pioneer", "/guilds/forever-pioneer"]]);
});

test("a realm page is kept out of search engines until guild indexing is on, and a paged view always is", async () => {
  on();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  const { generateMetadata } = await import("./[slug]/page");
  const meta = (search: Record<string, string> = {}) => generateMetadata({ params: Promise.resolve({ slug: "forever-pioneer" }), searchParams: Promise.resolve(search) });
  expect((await meta()).robots).toEqual({ index: false, follow: false });
  vi.stubEnv("EVERLOOT_GUILDS_INDEX", "1");
  expect((await meta()).robots).toEqual({ index: true, follow: true });
  expect((await meta({ page: "2" })).robots).toEqual({ index: false, follow: false });
});


test("stored guild data matches the corpus pages and a later guild or player hide takes effect immediately", async () => {
  on();
  const before = await hub();
  const beforeGuild = await guildPage("forever-pioneer", "iron-oath");
  const beforeRealm = await realmPage("forever-pioneer");
  expect(beforeGuild).toContain(">Ada<");
  const { buildGuildRollup } = await import("@/lib/guild-rollup");
  holder.stored = { dataAsOf: AS_OF, rollup: buildGuildRollup("stored", holder.records, new Date(AS_OF)) };
  holder.unreachable = true;
  holder.reads = 0;
  expect(await hub()).toBe(before);
  expect(await guildPage("forever-pioneer", "iron-oath")).toBe(beforeGuild);
  expect(await realmPage("forever-pioneer")).toBe(beforeRealm);
  await holder.store!.suppressGuild("Forever Pioneer", "Night Watch");
  expect(await hub()).not.toContain(">Night Watch</a>");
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
  expect(await hub()).not.toContain(">Night Watch</a>");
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
