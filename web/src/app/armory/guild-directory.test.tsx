import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("@/components/guild-profile", () => ({ default: () => <section aria-label="Guild profile">Claim or edit this guild</section> }));
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { BLIZZARD_CREDIT } from "@/lib/armory";
import { armoryCharacter, armoryGuild } from "@/lib/armory.fixture";
import { createCloudArmoryStore, createMemoryArmoryStore, type ArmoryStore, type MemoryArmoryStore } from "@/lib/armory-store";
import { playerStore } from "@/lib/player-store";
import { StorageError } from "@/lib/supabase/server";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";

vi.mock("@/components/progression/GuildProgression", () => ({ default: () => <section data-guild-progression-hook /> }));

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`NEXT_REDIRECT 308 ${to}`); },
  usePathname: () => "/guilds", useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams(),
}));

const holder = vi.hoisted(() => ({ store: null as ArmoryStore | null }));
vi.mock("@/lib/armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/armory-store")>()), armoryStore: () => holder.store }));

/** Class and race icons as the census reads them; empty unless a test sets them. */
const icons = vi.hoisted(() => ({ map: {} as Record<string, string> }));
vi.mock("@/lib/census-media", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/census-media")>()), censusIcons: async () => icons.map }));

/** What the addon knows of the guild; undefined reads the real store. */
const addon = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("@/lib/guild-merge", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/guild-merge")>();
  return { ...real, addonGuildOf: (g: Parameters<typeof real.addonGuildOf>[0]) => (addon.data === undefined ? real.addonGuildOf(g) : Promise.resolve(addon.data as never)) };
});

const held = globalThis as typeof globalThis & { __everlootPlayers?: unknown };
let mem: MemoryArmoryStore;
beforeEach(() => {
  held.__everlootPlayers = undefined;
  mem = createMemoryArmoryStore(() => new Date("2026-11-10T00:00:00Z"));
  mem.putCharacter(armoryCharacter());
  mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, level: 44, itemLevel: 50, fetchedAt: "2026-11-09T11:30:00.000Z" }));
  mem.putGuild(armoryGuild(), [
    { characterSlug: "velkara-duskmantle", name: "Velkara", surname: "Duskmantle", level: 60, classId: 3, raceId: 8, rank: 1 },
    { characterSlug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", level: 44, classId: 1, raceId: 2, rank: 2 },
    { characterSlug: "brannoc-tide", name: "Brannoc", surname: "Tide", level: 41, classId: 3, raceId: 10, rank: 0 },
  ]);
  mem.putGuild(armoryGuild({ region: "us", slug: "ash-pact", name: "Ash Pact", faction: "Alliance", rulesetId: 1, ruleset: "PvP", memberCount: 9 }), []);
  holder.store = mem;
  vi.stubEnv("EVERLOOT_ARMORY", "1");
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); held.__everlootPlayers = undefined; icons.map = {}; addon.data = undefined; });

const pages = {
  directory: async (search: Record<string, string> = {}) => (await import("../guilds/page")).default({ searchParams: Promise.resolve(search) }),
  moved: async (search: Record<string, string | string[]> = {}) => (await import("./guilds/page")).default({ searchParams: Promise.resolve(search) }),
  guild: async (region: string, slug: string, search: Record<string, string> = {}) => (await import("./[region]/guilds/[slug]/page")).default({ params: Promise.resolve({ region, slug }), searchParams: Promise.resolve(search) }),
  board: async (metric: string, search: Record<string, string> = {}) => (await import("./rankings/[metric]/page")).default({ params: Promise.resolve({ metric }), searchParams: Promise.resolve(search) }),
};
const html = async (page: Promise<React.ReactElement>) => renderToStaticMarkup(await page);
/** The roster section alone: the top five above it names members too. */
const roster = (out: string) => out.slice(out.indexOf('aria-labelledby="armory-roster"'));
/** The roster table alone, without the addon's table below it. */
const rosterTable = (out: string) => { const r = roster(out); return r.slice(0, r.indexOf("</table>")); };

describe("the guild directory", () => {
  test("is a 404 on /guilds with the armory and guild switches off", async () => {
    vi.stubEnv("EVERLOOT_ARMORY", "");
    await expect(pages.directory()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("its old address redirects to /guilds for good, the filters carried over under their new names", async () => {
    await expect(pages.moved()).rejects.toThrow("NEXT_REDIRECT 308 /guilds");
    await expect(pages.moved({ q: "ash", region: "us", ruleset: "roleplay-pvp", sort: "level-60", page: "2" }))
      .rejects.toThrow("NEXT_REDIRECT 308 /guilds?q=ash&region=us&rules=roleplay-pvp&sort=level-60&p=2");
    // The switch does not matter: the address moved either way.
    vi.stubEnv("EVERLOOT_ARMORY", "");
    await expect(pages.moved({ q: "émber" })).rejects.toThrow("NEXT_REDIRECT 308 /guilds?q=%C3%A9mber");
  });

  test("lists guilds by members read with region chips, counts, the credit and sort and filter links in the address", async () => {
    const out = await html(pages.directory());
    expect(out.indexOf("Ember Wardens")).toBeLessThan(out.indexOf("Ash Pact"));
    expect(out).toContain('href="/armory/eu/guilds/ember-wardens"');
    expect(out).toContain('data-region="us"');
    expect(out).toContain("text-region-eu");
    expect(out).toContain(">53.7<");
    expect(out).toContain(BLIZZARD_CREDIT);
    expect(out).toContain('href="/guilds?sort=item-level"');
    expect(out).toContain('href="/guilds?sort=level-60"');
    expect(out).toContain('href="/guilds?region=us"');
    expect(out).toContain('href="/guilds?rules=roleplay-pvp"');
  });

  test("leaves out a disbanded guild (Blizzard's DELETED record) from the rows and the counts, and says so", async () => {
    mem.putGuild(armoryGuild({ region: "us", slug: "old-oath", guildId: 78, name: "DELETED", memberCount: 0 }), []);
    const out = await html(pages.directory());
    expect(out).not.toContain(">DELETED<");
    expect(out).not.toContain("old-oath");
    expect(out).toContain("Ash Pact");
    expect(out).toContain("Disbanded guilds are left out of this list and its counts.");
    expect((await mem.guildDirectory({ prefix: null, region: null, rulesetId: null, sort: "members", limit: 50, offset: 0 }))!.total).toBe(2);
    expect((await mem.counts()).reduce((n, c) => n + c.guilds, 0)).toBe(2);
    // A cloud answer that still carries the row (the migration not yet applied) is filtered on the page too.
    const { loadGuildDirectory, guildDirectoryQuery, isDisbandedGuild } = await import("@/lib/armory-guilds");
    expect(isDisbandedGuild("DELETED")).toBe(true);
    expect(isDisbandedGuild("Deleted Dreams")).toBe(false);
    const row = { region: "us", slug: "old-oath", name: "DELETED", faction: "Alliance", ruleset_id: 1, ruleset: "PvP", member_count: 0, members_read: 0, average_item_level: null, level_60: 0, fetched_at: "2026-11-09T09:00:00.000Z", total: 1 };
    holder.store = createCloudArmoryStore((async () => [row]) as never);
    const dir = await loadGuildDirectory(guildDirectoryQuery({}), new Set());
    expect(dir.state === "ready" && dir.rows).toEqual([]);
  });

  test("searches by name prefix, keeps filters in the form, and says when nothing matches", async () => {
    const found = await html(pages.directory({ q: "ash", region: "us" }));
    expect(found).toContain("Ash Pact");
    expect(found).not.toContain("Ember Wardens");
    expect(found).toContain('name="region" value="us"');
    expect(await html(pages.directory({ q: "zz" }))).toContain("No guild read yet starts with “zz”.");
    expect(await html(pages.directory({ q: "zz" }))).toContain('href="/armory/guilds/submit"');
    expect(await html(pages.directory({ q: "a1" }))).toContain("Type 2 to 24 letters");
  });

  test("pages through the list with page in the address", async () => {
    for (let i = 0; i < 55; i++) mem.putGuild(armoryGuild({ slug: `hall-${i}`, name: `Hall ${String(i).padStart(2, "0")}` }), []);
    const first = await html(pages.directory());
    expect(first).toContain('href="/guilds?p=2"');
    const second = await html(pages.directory({ p: "2" }));
    expect(second).toContain("Hall 54");
    expect(second).not.toContain("Ember Wardens");
  });

  test("a guild hidden through /guilds/hide is left out, as is a hidden character's count", async () => {
    await playerStore().suppressGuild("CAMWOW US1 Realm 4 PvP", "Ash Pact");
    await mem.hide("eu", "torvin-ashbrook");
    const out = await html(pages.directory());
    expect(out).not.toContain("Ash Pact");
    expect(out).toContain(">57.4<");
  });

  test("before the migration it says the directory is not ready, and a search still finds guilds by name", async () => {
    const guild = { region: "eu", slug: "ember-wardens", name: "Ember Wardens", faction: "Horde", ruleset: "Normal", member_count: 3 };
    holder.store = createCloudArmoryStore((async (path: string) => {
      if (path === "rpc/armory_guild_directory") throw new StorageError(404, "PGRST202", "missing");
      return path === "rpc/armory_search_guilds" ? [guild] : [];
    }) as never);
    const bare = await html(pages.directory());
    expect(bare).toContain("Counts and sorting start once the directory&#x27;s database update is applied.");
    expect(bare).not.toContain(STORAGE_UNREACHABLE);
    const found = await html(pages.directory({ q: "emb" }));
    expect(found).toContain('href="/armory/eu/guilds/ember-wardens"');
    expect(found).not.toContain("Members read</th>");
  });

  test("storage out of reach says so", async () => {
    holder.store = createCloudArmoryStore((async () => { throw new StorageError(500, null, "down"); }) as never);
    const out = await html(pages.directory());
    expect(out).toContain(STORAGE_UNREACHABLE);
    expect(out).toContain(BLIZZARD_CREDIT);
  });
});

describe("the guild page summary", () => {
  test("population tiles and labelled bars count only shown members", async () => {
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toContain("On the roster");
    expect(out).toContain("Roster members read");
    expect(out).toContain("Level 60");
    expect(out).toMatch(/On the roster<\/dt><dd[^>]*>3<\/dd>/);
    expect(out).toMatch(/Roster members read<\/dt><dd[^>]*>2<\/dd>/);
    expect(out).toMatch(/Level 60 when the roster was read<\/dt><dd[^>]*>1<\/dd>/);
    expect(out).toContain('data-population="classes"');
    expect(out).toContain("2 (66.7%)");
    expect(out).toContain("1 (33.3%)");
    expect(out).toContain("bg-class-hunter");
    expect(out).toContain('data-population="item-levels"');
    expect(out).toContain("50–59");
    expect(out).toContain("2 (100%)");
    // The guild search belongs on the directory, not above the guild's name.
    expect(out).not.toContain('action="/guilds"');
    expect(out).toContain('href="/armory/guilds/submit?region=eu&amp;name=Ember+Wardens"');
    await mem.hide("eu", "torvin-ashbrook");
    const hidden = await html(pages.guild("eu", "ember-wardens"));
    expect(hidden).not.toContain("bg-class-warrior");
    expect(hidden).not.toContain("Torvin");
    expect(hidden).toContain("2 (100%)");
    expect(hidden).toMatch(/On the roster<\/dt><dd[^>]*>2<\/dd>/);
    expect(hidden).toMatch(/Roster members read<\/dt><dd[^>]*>1<\/dd>/);
  });

  test("sort parameters order roster rows and keep unread item levels last", async () => {
    for (const [sort, first, last] of [["rank", "Brannoc", "Torvin"], ["level", "Velkara", "Brannoc"], ["item-level", "Velkara", "Brannoc"], ["name", "Brannoc", "Velkara"], ["invalid", "Brannoc", "Torvin"]]) {
      const out = roster(await html(pages.guild("eu", "ember-wardens", { sort: sort! })));
      expect(out.indexOf(first!)).toBeLessThan(out.indexOf(last!));
      expect(out).toContain(`?sort=item-level`);
    }
  });

  test("refresh link is available only after the recheck window using checkedAt", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-29T09:00:00Z"));
      mem.putGuild(armoryGuild({ checkedAt: "2026-11-09T09:00:00.001Z" }), []);
      expect(await html(pages.guild("eu", "ember-wardens"))).not.toContain(">Refresh this guild<");
      mem.putGuild(armoryGuild({ checkedAt: "2026-11-09T09:00:00Z" }), []);
      expect(await html(pages.guild("eu", "ember-wardens"))).toContain(">Refresh this guild<");
    } finally { vi.useRealTimers(); }
  });

  test("shows the class mix, the level spread, the average item level of members read and the roster read time", async () => {
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toContain('aria-label="Guild profile"');
    expect(out).toContain("Class mix");
    expect(out).toContain("bg-class-hunter");
    expect(out).toContain("bg-class-warrior");
    expect(out).toContain("2 (66.7%)");
    expect(out).toContain("1 (33.3%)");
    expect(out).toContain('53.7 <span class="whitespace-nowrap">(2 read)</span>');
    expect(out).toContain("2026-11-09");
    expect(out).toContain('"name":"Guilds","item":"https://everloot.app/guilds"'); // the trail runs Home › Guilds › the guild
    expect(out).toContain('href="/armory/eu/torvin-ashbrook"');
  });

  test("a hidden member leaves the roster and the summary; a hidden guild is a 404", async () => {
    await mem.hide("eu", "torvin-ashbrook");
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).not.toContain("Torvin");
    expect(out).not.toContain("Warrior");
    expect(out).toContain('57.4 <span class="whitespace-nowrap">(1 read)</span>');
    await playerStore().suppressGuild("EU1 Realm 2 Normal", "Ember Wardens");
    await expect(pages.guild("eu", "ember-wardens")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

test("ranking rows carry the region chip, and each side-by-side column its region's", async () => {
  expect(await html(pages.board("item-level", { region: "eu" }))).toMatch(/data-region="eu"[^>]*>EU<\/span>Normal/);
  expect(await html(pages.board("item-level"))).toMatch(/id="board-us"[^>]*><span data-region="us"[^>]*>US<\/span>Item level/);
});

test("the compact summary and featured players lead into the roster, with dated charts and tables below", async () => {
  const result = await html(pages.guild("eu", "ember-wardens"));
  const at = (s: string) => { expect(result).toContain(s); return result.indexOf(s); };
  expect(at("data-guild-header")).toBeLessThan(at("data-guild-summary"));
  expect(at("data-guild-summary")).toBeLessThan(at('aria-labelledby="guild-top"'));
  expect(at('aria-labelledby="guild-top"')).toBeLessThan(at('aria-labelledby="armory-roster"'));
  expect(at('aria-labelledby="armory-roster"')).toBeLessThan(at("data-guild-progression-hook"));
  expect(at("data-guild-progression-hook")).toBeLessThan(at('aria-labelledby="armory-summary"'));
  expect(at('aria-labelledby="armory-summary"')).toBeLessThan(at('data-population="classes"'));
  expect(result).toContain("View as table");
  expect(result).toContain("Roster read Nov 9, 2026");
});

test("a 991-member roster paginates and keeps the full roster in its stats", async () => {
  const rosterRows = Array.from({ length: 991 }, (_, i) => ({
    characterSlug: `roster-member-${i}`, name: `Roster ${String(i).padStart(3, "0")}`, surname: "Member",
    level: i < 17 ? 60 : 25, classId: i === 990 ? null : 3, raceId: 1, rank: 3,
  }));
  mem.putGuild(armoryGuild({ memberCount: rosterRows.length }), rosterRows);
  const out = await html(pages.guild("eu", "ember-wardens"));
  expect(rosterTable(out)).toContain("Roster 000 Member");
  expect(rosterTable(out)).not.toContain("Roster 990 Member");
  expect(out).toContain("991 roster characters");
  expect(out).toMatch(/Level 60 when the roster was read<\/dt><dd[^>]*>17<\/dd>/);
  expect(out).toContain("1 (0.1%)");
  expect(out).not.toContain('aria-labelledby="guild-top"');
});

test("the summary strip drops the region the header already gives; the class bar names each class with its count", async () => {
  const out = await html(pages.guild("eu", "ember-wardens"));
  const strip = out.slice(out.indexOf("data-guild-summary"), out.indexOf('aria-labelledby="guild-top"'));
  expect(strip).not.toContain(">Region<");
  expect(strip).toMatch(/On the roster<\/dt><dd[^>]*>3<\/dd>/);
  expect(strip).toContain('53.7 <span class="whitespace-nowrap">(2 read)</span>');
  expect(strip).not.toContain("data-class-bar");
  const bar = out.slice(out.indexOf("data-class-bar"));
  expect(bar).toContain('aria-label="Class mix: Hunter 2, Warrior 1"');
  expect(bar).toContain("bg-class-hunter");
  expect(bar).toMatch(/width:66\.7%/);
});

test("featured gear links to the three highest members and leaves out hidden members", async () => {
  mem.putCharacter(armoryCharacter({ slug: "brannoc-tide", name: "Brannoc", surname: "Tide", class: "Hunter", classId: 3, level: 41, itemLevel: 61, fetchedAt: "2026-11-09T11:30:00.000Z" }));
  const out = await html(pages.guild("eu", "ember-wardens"));
  const top = out.slice(out.indexOf('aria-labelledby="guild-top"'), out.indexOf('aria-labelledby="armory-roster"'));
  expect(top).toContain("Featured members");
  expect(top).toContain("Lifetime honorable kills");
  expect(top).toContain("#1 tied");
  const order = ["/armory/eu/brannoc-tide", "/armory/eu/velkara-duskmantle", "/armory/eu/torvin-ashbrook"].map((h) => top.indexOf(`href="${h}"`));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await mem.hide("eu", "brannoc-tide");
  const hidden = await html(pages.guild("eu", "ember-wardens"));
  expect(hidden.slice(hidden.indexOf('aria-labelledby="guild-top"'), hidden.indexOf('aria-labelledby="armory-roster"'))).not.toContain("brannoc-tide");
});

test("each class in the class bar links to the roster filtered to that class", async () => {
  const out = await html(pages.guild("eu", "ember-wardens"));
  const bar = out.slice(out.indexOf("data-class-bar"));
  // QA round 16: the link lands on the roster, so the filtered rows are in view.
  expect(bar).toMatch(/<a href="\/armory\/eu\/guilds\/ember-wardens\?class=hunter#armory-roster"[^>]*>(?:<[^>]*>)*Hunter(?:<[^>]*>)*\s*(?:<!-- -->)?(?:<[^>]*>)*2</);
  expect(bar).toContain('href="/armory/eu/guilds/ember-wardens?class=warrior#armory-roster"');
  expect(out).toContain('id="armory-roster"');
  // The filtered roster keeps only that class.
  const table = rosterTable(await html(pages.guild("eu", "ember-wardens", { class: "warrior" })));
  expect(table).toContain("Torvin Ashbrook");
  expect(table).not.toContain("Velkara Duskmantle");
});

test("the top item levels say the spread of the item levels read, lowest to highest", async () => {
  const out = await html(pages.guild("eu", "ember-wardens"));
  const top = out.slice(out.indexOf('aria-labelledby="guild-top"'), out.indexOf('aria-labelledby="armory-roster"'));
  expect(top).toMatch(/data-item-level-spread[^>]*>\s*Spread among the 2 read: (?:<!-- -->)?<span[^>]*>50<\/span>(?:<!-- -->)? to (?:<!-- -->)?<span[^>]*>57\.41<\/span>/);
});

test("featured members stays hidden when no member has an eligible score", async () => {
  mem.putGuild(armoryGuild({ slug: "wardens", name: "Wardens" }), [{ characterSlug: "nobody-read", name: "Nobody", surname: "Read", level: 20, classId: 1, raceId: 1, rank: 0 }]);
  const out = await html(pages.guild("eu", "wardens"));
  expect(out).not.toContain('aria-labelledby="guild-top"');
  expect(out).toContain("data-guild-summary");
});

test("the roster names rank 0 Guild Master and the others Rank n", async () => {
  const out = await html(pages.guild("eu", "ember-wardens"));
  const roster = out.slice(out.indexOf('aria-labelledby="armory-roster"'));
  expect(roster).toContain(">Guild Master<");
  expect(roster).toContain(">Rank 1<");
  expect(roster).toContain(">Rank 2<");
});

describe("the guild activity strip", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-12T11:00:00Z") }); });
  afterEach(() => { vi.useRealTimers(); });
  const strip = (out: string) => out.slice(out.indexOf("data-guild-activity"));

  test("counts members by last login (7 days, 30 days, longer, unknown), each count a link to the filtered roster", async () => {
    mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, level: 44, itemLevel: 50, lastLogin: "2026-10-25T10:00:00.000Z" }));
    const out = await html(pages.guild("eu", "ember-wardens"));
    const s = strip(out);
    expect(s).toContain('role="img"');
    expect(s).toMatch(/href="\/armory\/eu\/guilds\/ember-wardens\?active=7d"[^>]*>(?:\s*<[^>]*>)*\s*1(?:\s*<[^>]*>)*\s*Last 7 days/);
    expect(s).toMatch(/href="\/armory\/eu\/guilds\/ember-wardens\?active=30d"[^>]*>(?:\s*<[^>]*>)*\s*1(?:\s*<[^>]*>)*\s*8 to 30 days/);
    expect(s).toMatch(/href="\/armory\/eu\/guilds\/ember-wardens\?active=older"[^>]*>(?:\s*<[^>]*>)*\s*0(?:\s*<[^>]*>)*\s*Longer/);
    expect(s).toMatch(/>1<\/span>\s*(?:\s*<[^>]*>)*\s*Not known/);
    expect(s).not.toMatch(/opacity|gradient/);
  });

  test("buckets count back from the roster read, not from today, and say so", async () => {
    // The roster was read 2026-11-09; weeks later the same logins still read as they did on the day of the read.
    vi.setSystemTime(new Date("2026-12-20T11:00:00Z"));
    mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, level: 44, itemLevel: 50, lastLogin: "2026-10-25T10:00:00.000Z" }));
    const s = strip(await html(pages.guild("eu", "ember-wardens")));
    expect(s).toMatch(/>1<\/span>\s*(?:\s*<[^>]*>)*\s*Last 7 days/);
    expect(s).toMatch(/>1<\/span>\s*(?:\s*<[^>]*>)*\s*8 to 30 days/);
    expect(s).toMatch(/>0<\/span>\s*(?:\s*<[^>]*>)*\s*Longer/);
    // QA round 11: a login comes from the character's own read, which can be later than the roster read.
    // QA round 14: the label stays short; the note under it says where a login comes from.
    expect(s).toContain("Last login, counted back from the Nov 9, 2026 roster read");
    expect(s).toContain("Last login is each member&#x27;s newest read, which can be after the roster read.");
    expect(s).not.toContain("a login after that read counts");
    expect(s).not.toContain("as of the 2026-11-09 roster read");
    const recent = roster(await html(pages.guild("eu", "ember-wardens", { active: "7d" })));
    expect(recent).toContain("Velkara Duskmantle</a>");
  });

  test("?active filters the roster server-side and keeps the rest of the view; hidden members stay out", async () => {
    mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, level: 44, itemLevel: 50, lastLogin: "2026-08-01T10:00:00.000Z" }));
    const recent = roster(await html(pages.guild("eu", "ember-wardens", { active: "7d" })));
    expect(recent).toContain("Velkara Duskmantle</a>");
    expect(recent).not.toContain("Torvin Ashbrook");
    expect(recent).not.toContain("Brannoc Tide");
    expect(recent).toContain('href="/armory/eu/guilds/ember-wardens?active=7d&amp;sort=name&amp;dir=asc"');
    const older = roster(await html(pages.guild("eu", "ember-wardens", { active: "older" })));
    expect(older).toContain("Torvin Ashbrook");
    expect(older).not.toContain("Velkara Duskmantle</a>");
    await mem.hide("eu", "torvin-ashbrook");
    const hidden = await html(pages.guild("eu", "ember-wardens", { active: "older" }));
    expect(hidden).not.toContain("Torvin");
    expect(strip(hidden)).toMatch(/\?active=older"[^>]*>(?:\s*<[^>]*>)*\s*0/);
    // An unknown value is ignored.
    expect(roster(await html(pages.guild("eu", "ember-wardens", { active: "1y" })))).toContain("Brannoc Tide");
  });

  test("the folded phone row names the rank", async () => {
    const out = roster(await html(pages.guild("eu", "ember-wardens")));
    expect(out).toMatch(/class="dt-meta">[^<]*Guild Master/);
    expect(out).toMatch(/class="dt-meta">[^<]*Rank 1/);
  });
});

describe("the guild home", () => {
  test("its header names the guild with its emblem, faction, region and ruleset, members and the day it was made", async () => {
    const out = await html(pages.guild("eu", "ember-wardens"));
    const header = out.slice(out.indexOf("data-guild-header"), out.indexOf('aria-labelledby="armory-roster"'));
    expect(header).toMatch(/<h1[^>]*>Ember Wardens<\/h1>/);
    // No crest stored: the faction's emblem, never a broken image.
    expect(header).toContain('data-faction-emblem="Horde"');
    expect(header).not.toContain("<img");
    expect(header).toContain(">Horde<");
    expect(header).toMatch(/data-region="eu"[^>]*>EU<\/span>/);
    expect(header).toContain("Normal");
    expect(header).toContain("3 members");
    expect(header).toContain("Oct 1, 2026");
  });

  test("roster rows carry the name in its class colour, linked when read, level, race and class, item level and last login", async () => {
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toMatch(/<a href="\/armory\/eu\/velkara-duskmantle" class="[^"]*text-class-hunter[^"]*">Velkara Duskmantle<\/a>/);
    expect(out).toMatch(/<span class="[^"]*text-class-hunter[^"]*">Brannoc Tide<\/span>/);
    expect(out).toContain("Troll Hunter");
    expect(out).toContain("Nov 8, 2026");
    expect(out).toContain('aria-sort="ascending"');
  });

  test("sorts both ways by any column and filters by class and level, all in the address", async () => {
    const byLevelUp = roster(await html(pages.guild("eu", "ember-wardens", { sort: "level", dir: "asc" })));
    expect(byLevelUp.indexOf("Brannoc")).toBeLessThan(byLevelUp.indexOf("Velkara"));
    const byLevelDown = roster(await html(pages.guild("eu", "ember-wardens", { sort: "level" })));
    expect(byLevelDown.indexOf("Velkara")).toBeLessThan(byLevelDown.indexOf("Brannoc"));
    expect(byLevelDown).toContain('href="/armory/eu/guilds/ember-wardens?sort=level&amp;dir=asc"');
    const byLogin = roster(await html(pages.guild("eu", "ember-wardens", { sort: "last-login" })));
    expect(byLogin.indexOf("Torvin")).toBeLessThan(byLogin.indexOf("Brannoc"));
    const warriors = roster(await html(pages.guild("eu", "ember-wardens", { class: "warrior" })));
    expect(warriors).toContain("Torvin Ashbrook");
    expect(warriors).not.toContain("Velkara Duskmantle</a>");
    expect(warriors).toContain('href="/armory/eu/guilds/ember-wardens?class=warrior&amp;sort=name&amp;dir=asc"');
    const sixty = await html(pages.guild("eu", "ember-wardens", { level: "60" }));
    expect(sixty).toContain("Velkara Duskmantle</a>");
    expect(sixty).not.toContain("Brannoc Tide");
    // The summary still counts the whole roster.
    expect(sixty).toMatch(/On the roster<\/dt><dd[^>]*>3<\/dd>/);
    expect(await html(pages.guild("eu", "ember-wardens", { class: "druid" }))).toContain("No member matches these filters.");
  });

  test("pages a big roster 50 at a time", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ characterSlug: `m-${i}`, name: `Member${String(i).padStart(2, "0")}`, surname: "Hold", level: 20, classId: 1, raceId: 2, rank: 5 }));
    mem.putGuild(armoryGuild({ memberCount: 60 }), many);
    const first = await html(pages.guild("eu", "ember-wardens", { sort: "name", dir: "asc" }));
    expect(first).toContain("Member49 Hold");
    expect(first).not.toContain("Member50 Hold");
    expect(first).toContain('href="/armory/eu/guilds/ember-wardens?sort=name&amp;dir=asc&amp;p=2"');
    const second = await html(pages.guild("eu", "ember-wardens", { sort: "name", dir: "asc", p: "2" }));
    expect(second).toContain("Member50 Hold");
    expect(second).not.toContain("Member49 Hold");
  });

  test("the roster columns run name, level, race and class, rank, item level, last login", async () => {
    const out = roster(await html(pages.guild("eu", "ember-wardens")));
    const heads = [...out.slice(0, out.indexOf("</thead>")).matchAll(/<th[^>]*>(?:\s*<[^>]*>)*\s*([A-Z][a-z ]+)/g)].map((m) => m[1].trim());
    expect(heads).toEqual(["Character", "Level", "Race and class", "Guild rank", "Item level", "Last login"]);
  });

  test("with no rank name published the rank column says the names are not public; with one it is plain Rank", async () => {
    const head = (out: string) => roster(out).slice(0, roster(out).indexOf("</thead>"));
    expect(head(await html(pages.guild("eu", "ember-wardens")))).toContain("Guild rank (names not public)");
    const member = (name: string, rank: string | null) => ({ name, realm: "EU1 Realm 2 Normal", class: "HUNTER", level: 60, rank, lastSeen: null, path: null, alts: [] });
    addon.data = { page: { progression: [], summary: { realm: "EU1 Realm 2 Normal" } }, board: null, namesWithheld: false, dataAsOf: null, members: [member("Velkara", "Raider")] };
    const named = head(await html(pages.guild("eu", "ember-wardens")));
    expect(named).not.toContain("names not public");
    expect(named).toMatch(/>Rank</);
  });

  test("rank names come from the officers' roster where it agrees, else Guild Master or Rank n", async () => {
    const member = (name: string, rank: string | null) => ({ name, realm: "EU1 Realm 2 Normal", class: "HUNTER", level: 60, rank, lastSeen: null, path: null, alts: [] });
    addon.data = {
      page: { progression: [], summary: { realm: "EU1 Realm 2 Normal" } }, board: null, namesWithheld: false, dataAsOf: null,
      members: [member("Velkara", "Raider"), member("Brannoc", "Chieftain")],
    };
    const out = rosterTable(await html(pages.guild("eu", "ember-wardens")));
    expect(out).toContain(">Raider<");
    expect(out).toContain(">Chieftain<");
    expect(out).not.toContain(">Guild Master<");
    // Torvin's rank (2) has no name in the officers' roster.
    expect(out).toContain(">Rank 2<");
  });

  test("two different names for one rank leave it by number", async () => {
    mem.putGuild(armoryGuild(), [
      { characterSlug: "velkara-duskmantle", name: "Velkara", surname: "Duskmantle", level: 60, classId: 3, raceId: 8, rank: 1 },
      { characterSlug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", level: 44, classId: 1, raceId: 2, rank: 1 },
    ]);
    const member = (name: string, rank: string) => ({ name, realm: "EU1 Realm 2 Normal", class: "HUNTER", level: 60, rank, lastSeen: null, path: null, alts: [] });
    addon.data = { page: { progression: [], summary: { realm: "x" } }, board: null, namesWithheld: false, dataAsOf: null, members: [member("Velkara", "Raider"), member("Torvin", "Officer")] };
    const out = rosterTable(await html(pages.guild("eu", "ember-wardens")));
    expect(out).not.toContain(">Raider<");
    expect(out).toContain(">Rank 1<");
  });

  test("race and class carry their icons when the media is read, and the names alone when not", async () => {
    icons.map = { HUNTER: "https://render.worldofwarcraft.com/us/icons/56/hunter.jpg", Troll: "https://render.worldofwarcraft.com/us/icons/56/troll.jpg" };
    const out = roster(await html(pages.guild("eu", "ember-wardens")));
    expect(out).toMatch(/<img[^>]*src="https:\/\/render\.worldofwarcraft\.com\/us\/icons\/56\/troll\.jpg"[^>]*>(?:\s*<[^>]*>)*\s*Troll Hunter/);
    expect(out).toContain('src="https://render.worldofwarcraft.com/us/icons/56/hunter.jpg"');
    icons.map = {};
    expect(roster(await html(pages.guild("eu", "ember-wardens")))).not.toContain("<img");
  });

  test("the level menu offers At 60 and Below 60; below 60 keeps the rest of the view", async () => {
    const out = roster(await html(pages.guild("eu", "ember-wardens")));
    expect(out).toContain('href="/armory/eu/guilds/ember-wardens?level=below-60"');
    const below = roster(await html(pages.guild("eu", "ember-wardens", { level: "below-60", sort: "level", dir: "desc" })));
    expect(below).toContain("Torvin Ashbrook");
    expect(below).toContain("Brannoc Tide");
    expect(below).not.toContain("Velkara Duskmantle</a>");
    expect(below.indexOf("Torvin")).toBeLessThan(below.indexOf("Brannoc"));
  });

  test("a sort menu reaches every sort on a phone, where only the name column shows", async () => {
    const full = roster(await html(pages.guild("eu", "ember-wardens", { class: "hunter" })));
    const out = full.slice(full.indexOf('data-filter="sort"'), full.indexOf("</details>", full.indexOf('data-filter="sort"')));
    expect(out).toContain("Sort");
    for (const sort of ["level", "item-level", "last-login"]) expect(out).toContain(`href="/armory/eu/guilds/ember-wardens?class=hunter&amp;sort=${sort}&amp;dir=desc"`);
  });

  test("a level spread strip sits in stats below the roster, each band linking to the roster filtered to it", async () => {
    const out = await html(pages.guild("eu", "ember-wardens"));
    const strip = out.slice(out.indexOf("data-guild-levels"), out.indexOf('data-tab-panel="guild-class-mix"'));
    expect(out.indexOf("data-guild-levels")).toBeGreaterThan(out.indexOf("data-guild-summary"));
    expect(out.indexOf("data-guild-levels")).toBeGreaterThan(out.indexOf('aria-labelledby="armory-roster"'));
    expect(strip).toContain('aria-label="Level spread: at 60 1, 40–49 2"');
    expect(strip).toMatch(/href="\/armory\/eu\/guilds\/ember-wardens\?level=60"[^>]*>(?:\s*<[^>]*>)*\s*1(?:\s*<[^>]*>)*\s*At 60/);
    expect(strip).toMatch(/href="\/armory\/eu\/guilds\/ember-wardens\?level=40-49"[^>]*>(?:\s*<[^>]*>)*\s*2(?:\s*<[^>]*>)*\s*40–49/);
    // Empty bands are left out of the strip.
    expect(strip).not.toContain("level=1-9");
    expect(strip).not.toMatch(/opacity|gradient/);
  });

  test("shows what the addon saw of the guild: its members seen and their last sighting", async () => {
    vi.stubEnv("EVERLOOT_GUILDS", "1");
    vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
    await playerStore().upsert([
      { name: "Brannoc", realm: "CAMWOW EU1 Realm 2 PvE", race: "Tauren", class: "HUNTER", level: 41, guild: "Ember Wardens", seen: "2026-11-07" },
      { name: "Ashka", realm: "CAMWOW EU1 Realm 2 PvE", race: "Orc", class: "MAGE", level: 33, guild: "Ember Wardens", seen: "2026-11-06" },
      // The same name on a US realm is another guild.
      { name: "Usmir", realm: "CAMWOW US1 Realm 2 PvE", race: "Orc", class: "MAGE", level: 33, guild: "Ember Wardens", seen: "2026-11-06" },
    ]);
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toContain('aria-labelledby="addon-members"');
    expect(out).toContain("Ashka");
    expect(out).not.toContain("Usmir");
    // A roster member the armory has not read shows the day the addon saw them ("seen" in the sans face).
    expect(out).toMatch(/Nov 7, 2026[^<]*<span[^>]*><span class="font-sans">seen<\/span><\/span>/);
    vi.stubEnv("EVERLOOT_GUILDS", "");
    expect(await html(pages.guild("eu", "ember-wardens"))).not.toContain("Ashka");
  });
});

describe("QA round 1: rosters and the directory", () => {
  test("a Skyborne member's race reads by name, not Unknown", async () => {
    mem.putGuild(armoryGuild(), [
      { characterSlug: "gang-jubaster", name: "Gang", surname: "Jubaster", level: 51, classId: 4, raceId: 96, rank: 3 },
      { characterSlug: "sora-vel", name: "Sora", surname: "Vel", level: 60, classId: 8, raceId: 95, rank: 3 },
    ]);
    const out = rosterTable(await html(pages.guild("eu", "ember-wardens")));
    expect(out).toContain("Windshaper Skyborne");
    expect(out).toContain("High Order Skyborne");
    expect(out).not.toContain("Unknown");
  });

  test("the phone line adds race, class and item level to level and rank", async () => {
    const out = roster(await html(pages.guild("eu", "ember-wardens")));
    expect(out).toMatch(/class="dt-meta">Level 60 · Troll Hunter · Rank 1 · ilvl 57.41</);
    expect(out).toMatch(/class="dt-meta">Level 41 · Unknown Hunter · Guild Master</);
  });

  test("each Level 60 count says what it counts: characters read on /guilds, the Blizzard roster on the guild page", async () => {
    const dir = await html(pages.directory());
    expect(dir).toContain("Level 60 read");
    // Said in the visible note, not only on hover: phones never hover.
    expect(dir).toContain("Level 60 read: characters we read at level 60. It can be higher than the guild page&#x27;s count, because each character is counted as of its own read.");
    const guild = await html(pages.guild("eu", "ember-wardens"));
    expect(guild).toMatch(/Level 60 when the roster was read<\/dt><dd[^>]*>1<\/dd>/);
  });

  test("QA round 15: the directory's date is the newest read of the roster or a member, and says so beside the guild page's Roster read", async () => {
    const dir = await html(pages.directory());
    expect(dir).not.toContain("Last read");
    expect(dir).toMatch(/<th[^>]*>(?:<[^>]*>)*Newest read(?:<[^>]*>)*<\/th>/);
    const fold = /<details[^>]*data-disclosure[^>]*>([\s\S]*?)<\/details>/.exec(dir.slice(dir.indexOf('id="directory"')))?.[1] ?? "";
    expect(fold).toContain("Newest read is the latest day the armory read the guild&#x27;s roster or any of its members; the guild page&#x27;s Roster read is the roster&#x27;s own day, so it can be older.");
    const guild = await html(pages.guild("eu", "ember-wardens"));
    expect(guild).toMatch(/Roster read<\/dt>/);
  });

  test("QA round 11: the directory note is one line; how each count works sits behind a closed disclosure", async () => {
    const dir = await html(pages.directory());
    const heading = /^[^>]*>[^<]*<\/h2>(?:<\/div>)?<p[^>]*>([^<]*)<\/p>/.exec(dir.slice(dir.indexOf('id="directory"')));
    expect(heading?.[1]).toBe("Counts come from the characters the armory has read; a hidden character is not counted.");
    const fold = /<details[^>]*data-disclosure[^>]*>([\s\S]*?)<\/details>/.exec(dir.slice(dir.indexOf('id="directory"')))?.[1] ?? "";
    expect(fold).toContain("How this is counted");
    expect(fold).toContain("Members read counts the characters the armory has read whose guild this is");
    expect(fold).toContain("Level 60 read: characters we read at level 60.");
  });

  test("the average item level order ranks guilds with at least 10 members read, and says so", async () => {
    const spy = vi.spyOn(mem, "guildDirectory");
    const out = await html(pages.directory({ sort: "item-level" }));
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ sort: "item_level", minRead: 10 }));
    expect(out).toContain("Ranked by average item level: guilds with at least 10 members read.");
    spy.mockClear();
    await html(pages.directory());
    expect(spy).toHaveBeenCalledWith(expect.not.objectContaining({ minRead: expect.anything() }));
  });
});

describe("QA round 2: guild counts and the item level order", () => {
  test("without the database's minimum the item level order says the plain rule, with no promise of an update", async () => {
    const real = mem.guildDirectory.bind(mem);
    vi.spyOn(mem, "guildDirectory").mockImplementation(async (f) => {
      const page = await real({ ...f, minRead: undefined });
      return page && { rows: page.rows, total: page.total };
    });
    const out = await html(pages.directory({ sort: "item-level" }));
    expect(out).not.toContain("until the database update is applied");
    expect(out).not.toContain("next database update");
    // The fixture's guilds have 1 and 0 members read: neither ranks, and no count of every guild is shown.
    expect(out).not.toContain(">Ember Wardens<");
    expect(out).toContain("No guild has 10 members read or more yet.");
    expect(out).not.toContain("data-result-strip");
  });

  test("the guild page labels its read count as roster members read and shows the level 60 average", async () => {
    mem.putCharacter(armoryCharacter({ slug: "brannoc-tide", name: "Brannoc", surname: "Tide", level: 41, itemLevel: 30, fetchedAt: "2026-11-09T11:30:00.000Z" }));
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toMatch(/Roster members read<\/dt>/);
    expect(out).not.toMatch(/>Members read<\/dt>/);
    // Velkara (60, 57.41) is the one member at 60 with an item level read.
    expect(out).toMatch(/Average item level at 60<\/dt><dd[^>]*>57\.4 <span class="whitespace-nowrap">\(1 read\)<\/span><\/dd>/);
    const dir = await html(pages.directory());
    expect(dir).toMatch(/It can be higher than the guild page&#x27;s count, because each character is counted as of its own read/);
    // QA round 10: 928 here, 931 on the guild page: the two count members differently, and the note says how.
    expect(dir).toMatch(/the guild page counts the members of its last roster read instead, so the two can differ by a few/);
  });
});


describe("QA round 4: the item level order without the database's minimum", () => {
  /** `n` guilds in average item level order, every `every`th with 12 members read and the rest with 3. */
  function unfiltered(n: number, every: number) {
    const all = Array.from({ length: n }, (_, i) => ({
      region: "eu", slug: `g-${i}`, name: `Guild ${i}`, faction: "Horde", rulesetId: 2, ruleset: "Normal", memberCount: 20,
      membersRead: i % every === every - 1 ? 12 : 3, averageItemLevel: 60 - i / 100, level60: 1, fetchedAt: "2026-11-09T09:00:00.000Z",
    }));
    return vi.spyOn(mem, "guildDirectory").mockImplementation(async (f) => ({ rows: all.slice(f.offset, f.offset + Math.min(f.limit, 100)), total: all.length }));
  }

  test("reads further pages of the order until a full page qualifies, and counts what qualifies", async () => {
    const spy = unfiltered(240, 4);
    const out = await html(pages.directory({ sort: "item-level" }));
    // 60 of the 240 qualify; every one of them is found, so the strip counts 60, not 240.
    expect(out).toMatch(/data-result-strip[^>]*><span[^>]*><span[^>]*>60<\/span> guilds<\/span>/);
    expect(out).toContain(">Guild 3<");
    expect(out).toContain(">Guild 199<");
    expect(out).not.toContain(">Guild 0<");
    expect((out.match(/class="dir-name"/g) ?? []).length).toBe(50);
    expect(out).toContain("Ranked by average item level: guilds with at least 10 members read.");
    expect(out).not.toContain("Counted among");
    expect(spy.mock.calls.length).toBeLessThanOrEqual(6);
    // Page 2 holds the last 10.
    const two = await html(pages.directory({ sort: "item-level", p: "2" }));
    expect((two.match(/class="dir-name"/g) ?? []).length).toBe(10);
    expect(two).toContain(">Guild 239<");
  });

  test("stops after five reads and says how far it looked", async () => {
    const spy = unfiltered(5000, 20);
    const out = await html(pages.directory({ sort: "item-level" }));
    // 500 rows read hold 25 that qualify.
    expect(spy.mock.calls.length).toBe(6);
    expect((out.match(/class="dir-name"/g) ?? []).length).toBe(25);
    expect(out).toContain("guilds found");
    expect(out).not.toMatch(/5,000<\/span> guilds/);
    expect(out).toContain("Counted among the 500 guilds with the highest average item level.");
  });

  test("reads the first batch alone, and the rest together when it is not enough: two round trips at most", async () => {
    // 240 guilds, every fourth qualifying: the page's own read and three batches, none past the end of the list.
    const short = unfiltered(240, 4);
    await html(pages.directory({ sort: "item-level" }));
    expect(short.mock.calls.length).toBe(4);
    expect(short.mock.calls.slice(1).map(([f]) => f.offset)).toEqual([0, 100, 200]);
    short.mockRestore();
    const enough = unfiltered(240, 1);
    await html(pages.directory({ sort: "item-level" }));
    // The page's own read and one batch: every guild in the first 100 qualifies.
    expect(enough.mock.calls.length).toBe(2);
    enough.mockRestore();
    const all = Array.from({ length: 5000 }, (_, i) => ({
      region: "eu", slug: `g-${i}`, name: `Guild ${i}`, faction: "Horde", rulesetId: 2, ruleset: "Normal", memberCount: 20,
      membersRead: i % 20 === 19 ? 12 : 3, averageItemLevel: 60 - i / 1000, level60: 1, fetchedAt: "2026-11-09T09:00:00.000Z",
    }));
    let inFlight = 0;
    let most = 0;
    vi.spyOn(mem, "guildDirectory").mockImplementation(async (f) => {
      most = Math.max(most, ++inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return { rows: all.slice(f.offset, f.offset + Math.min(f.limit, 100)), total: all.length };
    });
    const out = await html(pages.directory({ sort: "item-level" }));
    expect(most).toBe(4);
    expect(out).toContain("Counted among the 500 guilds with the highest average item level.");
  });

  test("a guild with no read time shows a dash, and the read time names what it is the newest of", async () => {
    const spy = vi.spyOn(mem, "guildDirectory").mockResolvedValue({ rows: [{
      region: "eu", slug: "spite", name: "spite", faction: "Alliance", rulesetId: 2, ruleset: "Normal", memberCount: 48,
      membersRead: 41, averageItemLevel: 41.8, level60: 18, fetchedAt: "",
    }], total: 1 });
    const out = await html(pages.directory());
    expect(out).toMatch(/<td[^>]*><span class="text-muted">—<\/span><\/td>/);
    spy.mockRestore();
    const listed = await html(pages.directory());
    expect(listed).toMatch(/Newest read among the guilds listed: Nov 9, 2026,/);
  });
});
