import type { ReactNode } from "react";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { armoryCharacter, armoryGuild } from "@/lib/armory.fixture";
import { createMemoryArmoryStore, createUnavailableArmoryStore, type ArmoryStore } from "@/lib/armory-store";
import { BLIZZARD_CREDIT } from "@/lib/armory";
import { guildPath } from "@/lib/guilds";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import adFree from "@/data/ad-free-paths.json";

// The hub reads the census for its week-by-week rankings; here it has no weeks, so only the leaderboards are under test.
const publicProgression = vi.hoisted(() => vi.fn());
vi.mock("@/lib/progression", () => ({ loadGuildProgressionRanking: publicProgression }));
const warriorIcon = "https://render.worldofwarcraft.com/icons/56/classicon_warrior.jpg";
vi.mock("@/lib/census-media", () => ({ censusIcons: async () => ({ WARRIOR: warriorIcon }) }));
const census = vi.hoisted(() => ({ loadCensus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCensus: census.loadCensus },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className, ...rest }: { href: string; children: ReactNode; className?: string; "aria-current"?: "page" }) => (
    <a href={href} className={className} aria-current={rest["aria-current"]}>{children}</a>
  ),
}));
vi.mock("next/cache", () => ({ unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
const holder = vi.hoisted(() => ({ store: null as ArmoryStore | null, hidden: null as Set<string> | null }));
vi.mock("@/lib/armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/armory-store")>()), armoryStore: () => holder.store }));
vi.mock("@/lib/player-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/player-store")>()),
  playerStore: () => ({ hiddenGuilds: async () => { if (holder.hidden === null) throw new Error("down"); return holder.hidden; } }),
}));
// The progression ladder comes from members' uploads; a test sets its rows and whether raids have opened.
const ladder = vi.hoisted(() => ({ rows: [] as unknown[], open: false, unreachable: false, kind: "raid" as "raid" | "dungeon" }));
vi.mock("@/lib/guilds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/guilds")>()),
  loadGuildData: async () => ({ unreachable: ladder.unreachable }),
  loadLadder: async () => ({ rows: ladder.rows, instance: ladder.rows.length ? { instanceMapId: 409, name: ladder.kind === "raid" ? "Molten Core" : "Deadmines", instanceType: ladder.kind, tier: 1, bosses: [] } : null, instances: [], rulesets: [], realms: [], firsts: [], total: ladder.rows.length, page: 1, pages: 1, query: {} }),
  raidsOpen: () => ladder.open,
  loadGuildRealms: async () => realmList.list,
  loadRealmPage: async (slug: string) => realmList.pages[slug] ?? null,
}));
/** The realm dropdown's list, and the realm pages the players table answers by slug. */
const realmList = vi.hoisted(() => ({ list: null as { realm: string; guilds: number; characters: number }[] | null, pages: {} as Record<string, unknown> }));

import RankingsHub, { generateMetadata } from "./page";

const hub = async (search: Record<string, string> = {}) => renderToStaticMarkup(await RankingsHub({ searchParams: Promise.resolve(search) }));
/** One hub section's markup: the boards are sections too, so it runs to the next top-level section. */
const section = (html: string, id: string) => {
  const start = html.indexOf(`aria-labelledby="${id}"`);
  if (start < 0) return "";
  const ends = ['aria-labelledby="guilds"', 'id="who-plays"'].map((m) => html.indexOf(m, start + 1)).filter((j) => j > start);
  return html.slice(start, Math.min(...ends, html.length));
};
/** One board's card on the hub. */
const boardCard = (html: string, metric: string) => {
  const start = html.indexOf(`aria-labelledby="board-card-${metric}"`);
  if (start < 0) return "";
  const end = html.indexOf('aria-labelledby="board-card-', start + 1);
  return html.slice(start, end < 0 ? html.length : end);
};
const kill = (guildName: string, realm: string, killed: number) => ({
  key: `${realm}/${guildName}`, guildName, realm, faction: "horde", instanceMapId: 409, instanceName: "Molten Core", tier: 1, killed, bosses: 10,
  latestKillAt: "2026-12-10T20:00:00.000Z", list: [], ruleset: "pve", ranks: { world: 1, ruleset: 1, faction: 1 },
});

beforeEach(() => {
  publicProgression.mockReset().mockResolvedValue([]);
  census.loadCensus.mockReset().mockResolvedValue({ rows: [], dataAsOf: "2026-11-18T10:00:00.000Z" });
  const mem = createMemoryArmoryStore(() => new Date("2026-11-18T00:00:00Z"));
  mem.putCharacter(armoryCharacter());
  mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, itemLevel: 60, gearScore: null, honorableKills: 5, fetchedAt: "2026-11-09T11:30:00.000Z" }));
  mem.putGuild(armoryGuild(), [{ characterSlug: armoryCharacter().slug, name: armoryCharacter().name, surname: armoryCharacter().surname, level: 60, classId: 3, raceId: 8, rank: 1 }]);
  holder.store = mem;
  holder.hidden = new Set();
  realmList.list = null;
  realmList.pages = {};
  ladder.rows = [];
  ladder.open = false;
  ladder.unreachable = false;
  ladder.kind = "raid";
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

test("with the armory on, the hub leads with every board as a card: its top 3, each name in its class colour linking its page, and View all", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const me = armoryCharacter();
  const portrait = "https://render.worldofwarcraft.com/forever-eu/character/1/9001-avatar.jpg";
  (holder.store as ReturnType<typeof createMemoryArmoryStore>).putCharacter(armoryCharacter({ details: { revision: 1, avatar: { asOf: me.fetchedAt, url: portrait } } }));
  // The gear board needs five members read; the fixture guild has one, so four more join it.
  for (const n of ["ash", "bry", "cole", "dena"]) (holder.store as ReturnType<typeof createMemoryArmoryStore>).putCharacter(armoryCharacter({ slug: `${n}-wardens`, name: n, surname: "Wardens", itemLevel: 20, gearScore: null, honorableKills: null }));
  const spy = vi.spyOn(holder.store!, "boardFiltered");
  const portraitReads = vi.spyOn(holder.store!, "character");
  const html = await hub();
  const characters = section(html, "characters");
  for (const title of ["Item level", "Gear Score", "Honorable kills", "Quests completed", "Fish caught", "Deaths"]) expect(characters, title).toContain(title);
  const card = boardCard(characters, "item-level");
  expect(card).toContain(`<img src="${portrait}" alt="" width="40" height="40" loading="lazy"`);
  expect(card).toContain(`src="${warriorIcon}"`);
  expect(boardCard(characters, "gear-score")).toContain(portrait);
  expect(portraitReads.mock.calls.filter(([region, slug]) => region === me.region && slug === me.slug)).toHaveLength(1);
  expect(card).toMatch(new RegExp(`<a href="/armory/${me.region}/${me.slug}" class="[^"]*text-class-hunter`));
  expect(card).toContain('data-region="eu"');
  expect(card).toMatch(/href="\/armory\/rankings\/item-level"[^>]*>View all/);
  expect(card).toMatch(/data-comparison-bar="true"[^>]*bg-class-warrior[^>]*style="width:100%"/);
  // Three rows at most, each board read once for both regions together: one read of three rows per board.
  expect(card.match(/<li/g)?.length).toBeLessThanOrEqual(3);
  expect(spy.mock.calls.filter((c) => c[5] === 3).map((c) => [c[0], c[1]])).toEqual([
    ["item_level", null], ["gear_score", null], ["honorable_kills", null], ["quests_completed", null], ["creatures_killed", null],
    ["fish_caught", null], ["flight_paths", null], ["dungeons_entered", null], ["total_deaths", null],
  ]);
  // A board with nobody on it yet says so in its card, and has no full list to link (QA round 8).
  expect(boardCard(characters, "fish-caught")).toContain("No characters with fish caught read yet.");
  expect(boardCard(characters, "fish-caught")).not.toContain("View all");
  expect(boardCard(characters, "fish-caught")).not.toContain("data-comparison-bar");
  const guilds = section(html, "guilds");
  const guild = armoryGuild();
  expect(guilds).toContain(`href="/armory/${guild.region}/guilds/${guild.slug}"`);
  // The full directory page is gone: the guild search finds the rest.
  expect(guilds).not.toContain('href="/guilds?sort=item-level"');
  expect(html).toContain(BLIZZARD_CREDIT);
  // The census rankings stay below, under their own heading.
  expect(html.indexOf('aria-labelledby="characters"')).toBeLessThan(html.indexOf("Who plays"));
});

test("the guild gear board keeps guilds with five members read or more, and says so", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const mem = holder.store as ReturnType<typeof createMemoryArmoryStore>;
  // Ember Wardens (the fixture) has one member read; Reed Few has five.
  const reed = ["tova", "ulma", "vann", "wren", "yoss"].map((n) => armoryCharacter({ slug: `${n}-reed`, name: n, surname: "Reed", itemLevel: 50, guildSlug: "reed-few", guildName: "Reed Few" }));
  for (const c of reed) mem.putCharacter(c);
  mem.putGuild(armoryGuild({ slug: "reed-few", name: "Reed Few" }), []);
  const guilds = section(await hub(), "guilds");
  expect(guilds).toContain('href="/armory/eu/guilds/reed-few"');
  expect(guilds).not.toContain(`href="/armory/eu/guilds/${armoryGuild().slug}"`);
  expect(guilds).toContain("guilds with at least 5 members read");
});

test("before the database takes a minimum, the guild gear board lists what the directory gives and does not claim one", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const mem = holder.store as ReturnType<typeof createMemoryArmoryStore>;
  holder.store = { ...mem, guildDirectory: async (f) => { const page = await mem.guildDirectory({ ...f, minRead: undefined }); return page && { rows: page.rows, total: page.total }; } };
  const guilds = section(await hub(), "guilds");
  expect(guilds).toContain(`href="/armory/eu/guilds/${armoryGuild().slug}"`);
  expect(guilds).not.toContain("at least 5 members read");
});

test("tied characters on a card share their rank and say so; the top three wear a rank badge", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const mem = holder.store as ReturnType<typeof createMemoryArmoryStore>;
  mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, itemLevel: armoryCharacter().itemLevel, gearScore: null, honorableKills: 5 }));
  const card = boardCard(section(await hub(), "characters"), "item-level");
  expect([...card.matchAll(/data-rank="(\d+)"/g)].map((m) => m[1])).toEqual(["1", "1"]);
  expect(card.match(/sr-only">#1 \(tied\)/g)).toHaveLength(2);
  expect(card.match(/data-comparison-bar[^>]*style="width:100%"/g)).toHaveLength(2);
  expect(card).toContain("data-rank-top");
});

test("a region tab narrows the cards and rides on their View all links", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const html = await hub({ region: "us" });
  const tabs = html.match(/<nav aria-label="Region"[\s\S]*?<\/nav>/)?.[0] ?? "";
  expect(tabs).toContain('href="/rankings"');
  expect(tabs).toContain('href="/rankings?region=eu"');
  expect(tabs).toMatch(/href="\/rankings\?region=us"[^>]*aria-current="page"/);
  const characters = section(html, "characters");
  expect(characters).not.toContain(`href="/armory/eu/${armoryCharacter().slug}"`);
  expect(characters).toContain("No characters with item level read on US realms yet.");
  // QA round 8: an empty board offers no full-list link; the guild board below still carries the region.
  expect(characters).not.toContain('href="/armory/rankings/item-level?region=us"');
  expect(section(html, "guilds")).not.toContain("/guilds?region=us");
  // An unknown region reads as every region; any casing is read.
  expect(section(await hub({ region: "kr" }), "characters")).toContain(`href="/armory/eu/${armoryCharacter().slug}"`);
  expect(section(await hub({ region: "EU" }), "characters")).toContain(`href="/armory/eu/${armoryCharacter().slug}"`);
});

test("a card ranks US and EU together, each row wearing its region chip; an old ?metric= address still opens the hub", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  (holder.store as ReturnType<typeof createMemoryArmoryStore>).putCharacter(armoryCharacter({ region: "us", slug: "maren-holt", name: "Maren", surname: "Holt", class: "Mage", classId: 8, itemLevel: 40, gearScore: 45, honorableKills: 9 }));
  const card = boardCard(section(await hub({ metric: "gear-score" }), "characters"), "item-level");
  expect(card).toContain('href="/armory/us/maren-holt"');
  expect(card).toContain(`href="/armory/eu/${armoryCharacter().slug}"`);
  expect(card).toContain('data-region="us"');
  expect(card).toContain('data-region="eu"');
});

test("one progression rule: no raid board from agreed kills, and the ladders' start said once before December 9", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  const before = section(await hub(), "guilds");
  expect(before.split("Progression ladders start December 9.")).toHaveLength(2);
  ladder.open = true;
  ladder.rows = [kill("Danish Vanguard", "Nightslayer", 3)];
  const guilds = section(await hub(), "guilds");
  expect(guilds).not.toContain("Progression ladders start December 9.");
  // The two-install ladder is no board of its own any more.
  expect(guilds).not.toContain(`href="${guildPath("Nightslayer", "Danish Vanguard")}"`);
  expect(guilds).not.toContain("board-raids");
  expect(guilds).not.toContain("Raid progress");
  // The section keeps the search, the cards and the hide link.
  expect(guilds).toContain('action="/rankings#guilds"');
  expect(guilds).toContain("Publish your guild");
  expect(guilds).not.toContain("/guilds/olympus");
  expect(guilds).not.toContain("Guild families");
  expect(guilds).toContain('href="/guilds/hide"');
  // Without the armory there is no character section and no Blizzard credit.
  expect(section(await hub(), "characters")).toBe("");
  expect(await hub()).not.toContain(BLIZZARD_CREDIT);
});

test("a realm address the dropdown does not list still filters the guild search, page by page", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  realmList.list = [{ realm: "CAMWOW US1 Realm 3 PvE", guilds: 4, characters: 20 }];
  const guild = (i: number) => ({ key: `camwow us1 realm 7\u0000guild ${i}`, guildName: `Guild ${String(i).padStart(2, "0")}`, realm: "CAMWOW US1 Realm 7", faction: null, membersSeen: 2, membersPublished: null, kills: 0, latestKillAt: null, lastSeen: null, sources: ["seen"] });
  realmList.pages = { "camwow-us1-realm-7": { realm: "CAMWOW US1 Realm 7", guilds: Array.from({ length: 51 }, (_, i) => guild(i)), capped: false, dataAsOf: null } };
  // /guilds/camwow-us1-realm-7?page=2 redirects here: the realm is found though the list does not show it.
  const first = section(await hub({ realm: "camwow-us1-realm-7" }), "guilds");
  expect(first).toContain("51 guilds on Realm 7, page 1 of 2.");
  expect(first).toMatch(/<option value="camwow-us1-realm-7"[^>]*>Realm 7<\/option>/);
  expect(first).toContain('href="/rankings?realm=camwow-us1-realm-7&amp;page=2#guilds"');
  const second = section(await hub({ realm: "camwow-us1-realm-7", page: "2" }), "guilds");
  expect(second).toContain("Guild 50");
  expect(second).not.toContain("Guild 49");
  // A realm address that names no realm searches nothing.
  expect(section(await hub({ realm: "nowhere" }), "guilds")).not.toContain("data-guild-results");
});

test("unreachable armory storage says so in the boards while the rest of the hub still renders", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  holder.store = createUnavailableArmoryStore("down");
  const html = await hub();
  expect(section(html, "characters")).toContain(STORAGE_UNREACHABLE);
  expect(section(html, "guilds")).toContain(STORAGE_UNREACHABLE);
  expect(html).toContain("Who plays");
});

test("the hub is kept out of search engines while it shows Blizzard's boards, as every armory page is, and the ladder follows the guild pages' switch", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  expect((await generateMetadata({})).robots).toMatchObject({ index: false });
  vi.unstubAllEnvs();
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  expect((await generateMetadata({})).robots).toMatchObject({ index: false });
  // A guild search is a view of the hub, never indexed.
  expect((await generateMetadata({ searchParams: Promise.resolve({ guild: "fat" }) })).robots).toMatchObject({ index: false });
  // The ad script never loads where Blizzard's rows are shown: the hub is an ad-free path like the armory.
  expect(adFree).toContain("/rankings");
});

test("a card row keeps the rank beside the name, so a narrow card still names who it ranks", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const card = boardCard(section(await hub(), "characters"), "gear-score");
  const me = armoryCharacter();
  const firstRow = /<li\b[^>]*>([\s\S]*?)<\/li>/.exec(card)?.[1] ?? "";
  expect(firstRow).toContain('data-rank="1"');
  expect(firstRow).toContain(`href="/armory/${me.region}/${me.slug}"`);
  expect(firstRow).toContain(`data-region="${me.region}"`);
  expect(firstRow).toContain('data-comparison-bar="true"');
  expect(card).not.toContain(">#<");
});

test("the guild gear board names each guild's faction and region beside its rank", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const mem = holder.store as ReturnType<typeof createMemoryArmoryStore>;
  for (const n of ["tova", "ulma", "vann", "wren", "yoss"]) mem.putCharacter(armoryCharacter({ slug: `${n}-reed`, name: n, surname: "Reed", itemLevel: 50, guildSlug: "reed-few", guildName: "Reed Few" }));
  mem.putGuild(armoryGuild({ slug: "reed-few", name: "Reed Few", faction: "Horde" }), []);
  const gear = section(await hub(), "guilds");
  expect(gear).toMatch(/data-rank="1"[\s\S]*?href="\/armory\/eu\/guilds\/reed-few"/);
  expect(gear).toMatch(/role="img" aria-label="Horde"/);
  expect(gear).toContain('data-region="eu"');
  expect(gear).toContain(">Members read<");
});

test("the hub has labelled directory searches, class winners, guild links and add tools", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const out = await hub();
  expect(out).toContain('action="/players"');
  // One guild search, in the guilds section.
  expect(out).toContain('action="/rankings#guilds"');
  expect(out).not.toContain('action="/guilds"');
  expect(out.match(/name="q"/g)).toHaveLength(1);
  expect(out.match(/name="guild"/g)).toHaveLength(1);
  expect(out).toContain('Character name');
  expect(out).toContain('Guild name');
  const winners = section(out, "best-of-class");
  expect(winners).toContain("Best of each class");
  expect(winners).toContain('href="/armory/eu/velkara-duskmantle"');
  expect(winners).toContain('href="/armory/eu/guilds/ember-wardens"');
  expect(winners).toContain('text-class-hunter');
  expect(winners).toContain('aria-label="Gear Score:');
  expect(section(out, "characters")).toContain('href="/armory/eu/guilds/ember-wardens"');
  expect(out).toContain('href="/armory/submit"');
  expect(out).toContain('href="/armory/guilds/submit"');
});

test("hub shows public progression while the armory is on even when legacy guild boards are off", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  vi.stubEnv("EVERLOOT_GUILDS", "");
  publicProgression.mockResolvedValue([{ region: "eu", slug: "invented-watch", name: "Invented Watch", score: 60 }]);
  const result = await hub({ region: "eu" });
  expect(publicProgression).toHaveBeenCalledWith("eu");
  expect(result).toContain('aria-labelledby="board-guild-progression"');
  expect(result).toContain("Invented Watch");
  expect(result).toContain("Public guild progression");
  publicProgression.mockResolvedValue([]);
  expect(await hub()).not.toContain('aria-labelledby="board-guild-progression"');
});

test("no board's sticky header sits inside a box that clips by scrolling, so the header never lands on the first row", async () => {
  // overflow-hidden makes the box the header's scroll parent: `top` (the site header's 44 px) then pushed the header
  // 44 px down inside its card, onto row 1, with an empty band above it (QA round 7, "Best of each class" at 1440).
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
  const doc = new JSDOM(await hub({ metric: "gear-score" })).window.document;
  const sticky = [...doc.querySelectorAll("th")].filter((th) => th.classList.contains("lg:sticky"));
  expect(sticky.length).toBeGreaterThan(0);
  for (const th of sticky) {
    for (let el = th.parentElement; el; el = el.parentElement) expect(el.classList.contains("overflow-hidden")).toBe(false);
  }
});

test("the character boards explain the relationship between item level and Gear Score once", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const characters = section(await hub(), "characters");
  expect(characters.match(/weighs the same item levels by slot/g)).toHaveLength(1);
  expect(characters.indexOf("weighs the same item levels by slot")).toBeGreaterThan(characters.indexOf('aria-labelledby="board-card-item-level"'));
});

test("QA round 15: the Guilds by gear item level header's tooltip is one sentence", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const html = section(await hub(), "guilds");
  expect(html).toContain("The average item level of the gear worn by the guild members the armory has read.");
  expect(html).not.toContain("Item level averages the gear a character wears.");
});
