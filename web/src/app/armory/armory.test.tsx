import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ARMORY_METRICS, BLIZZARD_CREDIT } from "@/lib/armory";
import { armoryCharacter, armoryGuild, PROVEN } from "@/lib/armory.fixture";
import { createCloudArmoryStore, createMemoryArmoryStore, type ArmoryStore, type MemoryArmoryStore } from "@/lib/armory-store";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { createMemoryPlayerStore, type PlayerStore } from "@/lib/player-store";
vi.mock("@/components/guild-profile", () => ({ default: () => <section aria-label="Guild profile">Claim or edit this guild</section> }));

vi.mock("@/components/progression/GuildProgression", () => ({ default: () => <section data-guild-progression-hook /> }));

vi.mock("next/link", () => ({
  default: ({ href, children, className, "aria-current": current }: { href: string; children: ReactNode; className?: string; "aria-current"?: "page" }) =>
    <a href={href} className={className} aria-current={current}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`NEXT_REDIRECT 308 ${to}`); },
  usePathname: () => "/armory", useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams(),
}));

const holder = vi.hoisted(() => ({ store: null as ArmoryStore | null }));
vi.mock("@/lib/armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/armory-store")>()), armoryStore: () => holder.store }));

const sightings = vi.hoisted(() => ({ store: null as PlayerStore | null }));
vi.mock("@/lib/player-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/player-store")>()), playerStore: () => sightings.store }));

// Kill storage answers with no public history; a failed read is character-progress-read.test.tsx's subject.
vi.mock("@/lib/progression-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/progression-store")>()),
  progressionStore: () => ({ characters: async () => [], region: async () => [], instance: async () => [] }),
}));

/** The order the guild page's later reads start in. */
const started = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/progression", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/progression")>();
  return { ...real, loadGuildProgression: (...a: Parameters<typeof real.loadGuildProgression>) => { started.push("progression"); return real.loadGuildProgression(...a); } };
});
vi.mock("@/lib/guild-merge", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/guild-merge")>();
  return { ...real, addonGuildOf: (...a: Parameters<typeof real.addonGuildOf>) => { started.push("addon"); return real.addonGuildOf(...a); } };
});
vi.mock("@/lib/guild-profile-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/guild-profile-store")>()),
  guildProfileStore: () => ({ profile: async () => { started.push("profile"); return null; }, access: async () => null }),
}));

let mem: MemoryArmoryStore;
beforeEach(() => {
  started.length = 0;
  sightings.store = createMemoryPlayerStore();
  mem = createMemoryArmoryStore(() => new Date("2026-11-10T00:00:00Z"));
  mem.putCharacter(armoryCharacter());
  mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, itemLevel: 60, gearScore: null, honorableKills: 5, fetchedAt: "2026-11-09T11:30:00.000Z" }));
  mem.putGuild(armoryGuild(), [
    { characterSlug: "velkara-duskmantle", name: "Velkara", surname: "Duskmantle", level: 60, classId: 3, raceId: 8, rank: 1 },
    { characterSlug: "brannoc-tide", name: "Brannoc", surname: "Tide", level: 41, classId: 6, raceId: 10, rank: 0 },
  ]);
  holder.store = mem;
  vi.stubEnv("EVERLOOT_ARMORY", "1");
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

/** A store whose every call fails, as when the migration is not applied or Supabase is down. */
const broken = (): ArmoryStore => new Proxy({} as ArmoryStore, { get: () => async () => { throw new Error("down"); } });

const pages = {
  hub: async (search: Record<string, string> = {}) => (await import("./page")).default({ searchParams: Promise.resolve(search) }),
  character: async (region: string, slug: string, refresh?: string) => (await import("./[region]/[slug]/page")).default({ params: Promise.resolve({ region, slug }), searchParams: Promise.resolve({ refresh }) }),
  guild: async (region: string, slug: string) => (await import("./[region]/guilds/[slug]/page")).default({ params: Promise.resolve({ region, slug }) }),
  board: async (metric: string, search: Record<string, string> = {}) => (await import("./rankings/[metric]/page")).default({ params: Promise.resolve({ metric }), searchParams: Promise.resolve(search) }),
  hide: async (search: Record<string, string> = {}) => (await import("./hide/page")).default({ searchParams: Promise.resolve(search) }),
  submit: async (search: Record<string, string> = {}) => (await import("./submit/page")).default({ searchParams: Promise.resolve(search) }),
};
const html = async (page: Promise<React.ReactElement>) => renderToStaticMarkup(await page);
/** A character-sheet tab as it loads when opened. */
const openTab = async (region: string, slug: string, tab: string) =>
  renderToStaticMarkup(<>{await (await import("./[region]/[slug]/tab-action")).characterTab(region, slug, tab)}</>);
/** The roster section alone: the top five above it names members too. */
const roster = (out: string) => out.slice(out.indexOf('aria-labelledby="armory-roster"'));

test("with the switch off every armory page is a 404, says Page not found, and reads nothing", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "");
  const spy = vi.spyOn(mem, "character");
  for (const run of [() => pages.hub(), () => pages.character("eu", "velkara-duskmantle"), () => pages.guild("eu", "ember-wardens"), () => pages.board("item-level"), () => pages.hide(), () => pages.submit()]) {
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
  }
  expect(spy).not.toHaveBeenCalled();
  const metas = await Promise.all([
    (await import("./page")).generateMetadata(),
    (await import("./[region]/[slug]/page")).generateMetadata({ params: Promise.resolve({ region: "eu", slug: "velkara-duskmantle" }) }),
    (await import("./[region]/guilds/[slug]/page")).generateMetadata({ params: Promise.resolve({ region: "eu", slug: "ember-wardens" }) }),
    (await import("./rankings/[metric]/page")).generateMetadata({ params: Promise.resolve({ metric: "item-level" }) }),
    (await import("./hide/page")).generateMetadata(),
    (await import("./submit/page")).generateMetadata(),
  ]);
  for (const m of metas) expect(m).toMatchObject({ title: "Page not found", robots: { index: false, follow: false } });
});

test("every page stays out of search engines and carries the credit line", async () => {
  const metas = await Promise.all([
    (await import("./page")).generateMetadata(),
    (await import("./[region]/[slug]/page")).generateMetadata({ params: Promise.resolve({ region: "eu", slug: "velkara-duskmantle" }) }),
    (await import("./[region]/guilds/[slug]/page")).generateMetadata({ params: Promise.resolve({ region: "eu", slug: "ember-wardens" }) }),
    (await import("./rankings/[metric]/page")).generateMetadata({ params: Promise.resolve({ metric: "gear-score" }) }),
    (await import("./hide/page")).generateMetadata(),
    (await import("./submit/page")).generateMetadata(),
  ]);
  for (const m of metas) expect(m.robots).toEqual({ index: false, follow: false });
  for (const page of [() => pages.hub(), () => pages.character("eu", "velkara-duskmantle"), () => pages.guild("eu", "ember-wardens"), () => pages.board("item-level"), () => pages.hide(), () => pages.submit()]) {
    const out = await html(page());
    expect(out).toContain(BLIZZARD_CREDIT);
    expect(out).toMatch(/Read Nov 9, 2026, \d\d:\d\d UTC/);
  }
});

/** The rank drawn under one of the head's numbers, up to the end of its element. */
const headRank = (out: string, board: string) => {
  const from = out.indexOf(`data-head-rank="${board}"`);
  expect(from).toBeGreaterThan(-1);
  return out.slice(out.lastIndexOf("<", from), out.indexOf("</dd>", from));
};

describe("the character page", () => {
  test("a public level-60 profile of any class links its equipment to the ad-free gear view", async () => {
    const character = armoryCharacter({ class: "Mage", classId: 8, level: 60, equipment: [
      { itemId: 22267, name: "Spellweaver's Turban", slot: "HEAD", level: null, quality: "RARE", inventoryType: "HEAD" },
    ] });
    mem.putCharacter(character);
    const out = await html(pages.character(character.region, character.slug));
    expect(out).toContain('href="/armory/eu/velkara-duskmantle/gear"');
    expect(out).toContain("Find gear alternatives");
    mem.putCharacter({ ...character, class: "Hunter", classId: 3 });
    expect(await html(pages.character(character.region, character.slug))).toContain("Find gear alternatives");
  });

  test("puts progression, completion and visual board ranks in the compact profile", async () => {
    const at = "2026-12-03T08:53:05.000Z";
    const render = "https://render.worldofwarcraft.com/forever-eu/character/6934/36/4747300-main-raw.png";
    mem.putCharacter(armoryCharacter({ details: { revision: 1,
      avatar: { asOf: at, url: render.replace("main-raw.png", "avatar.jpg"), render },
      quests: { asOf: at, completed: [788, 789, 804] },
      achievements: { asOf: at, rows: [{ id: 6, name: "Level 10", completedAt: at }] },
    } }));
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    // The head keeps to the small portrait; the full render is one link away.
    expect(out).not.toContain(`srcSet="${render}"`);
    expect(out).toContain(`href="${render}"`);
    // The gear comes straight after the head, its slots before the buttons that work on them, then the progression.
    const order = ['data-character-head', 'id="armory-gear"', 'data-paper-doll', 'Compare equipped item', 'data-armory-progression-summary'].map((s) => out.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // No shared kills: one line and the link to the full list, not a card per dungeon.
    const progression = out.slice(out.lastIndexOf('<', order[4]));
    expect(progression.slice(0, progression.indexOf('</section>'))).toContain('No public kill history');
    expect(out).not.toContain('Tracked dungeons');
    expect(out).toMatch(/href="#progress"[^>]*>Every dungeon &amp; raid/);
    expect(out).toContain('data-armory-completion');
    expect(out).toContain('data-head-rank="honorable-kills"');
  });

  test("a refresh confirmation directs the player to the profile timestamp", async () => {
    for (const refresh of ["queued", "queued-already"]) {
      const out = await html(pages.character("eu", "velkara-duskmantle", refresh));
      expect(out).toMatch(/role="status"[^>]*>[^<]*Check Last read/);
    }
  });

  test("shows who it is, the numbers, the ranks, the gear and the hide link", async () => {
    mem.putCharacter(armoryCharacter(PROVEN));
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    expect(out).toContain("Velkara Duskmantle");
    expect(out).toContain("text-class-hunter");
    expect(out).toContain("Level 60 Troll Hunter");
    expect(out).toContain('href="/armory/eu/guilds/ember-wardens"');
    expect(out).toContain("Last login");
    expect(out).toMatch(/Last read <time dateTime="2026-11-09T10:00:00.000Z" title="Read Nov 9, 2026, 10:00 UTC"/);
    expect(out).toContain('role="tablist"');
    // One row that slides inside itself on a phone (issue #2269).
    expect(out).not.toMatch(/<div[^>]*class="[^"]*\bflex-wrap\b[^"]*"[^>]*role="tablist"/);
    expect(out).toContain('data-tab-panel="pvp"');
    expect(out).toMatch(/Item level<\/dt><dd[^>]*>7</);
    expect(out).toMatch(/Gear Score<\/dt><dd[^>]*>8</);
    expect(out).toContain("1,234");
    expect(out).toContain('href="/armory/rankings/item-level?ruleset=2&amp;region=eu"');
    expect(out).toContain("#2 of 2");
    expect(out).toContain('href="/database/items/16846"');
    expect(out).toContain("text-q-epic");
    expect(out).toContain("Main hand");
    expect(out).toContain('href="/armory/hide?region=eu&amp;name=Velkara&amp;surname=Duskmantle"');
    expect(out).toContain("Read Nov 9, 2026, 10:00 UTC");
  });

  test("a rank shared with others says how many, and a rank read without a tie count reads as before", async () => {
    // Torvin (the store's other EU Normal character) on Velkara's item level: both are #1, each tied with the other.
    mem.putCharacter(armoryCharacter(PROVEN));
    mem.putCharacter(armoryCharacter({ slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", itemLevel: PROVEN.itemLevel }));
    const tied = await html(pages.character("eu", "velkara-duskmantle"));
    expect(tied).toContain("#1 (tied with 1) of 2");
    // The rank under the number, above the gear, uses the same words.
    expect(headRank(tied, "item-level")).toContain("#1 (tied with 1) of 2");
    expect(headRank(tied, "item-level")).toContain("EU Normal");
    // Before the database counts ties, the store gives no tied field and the rank reads "#n of N".
    vi.spyOn(mem, "rank").mockResolvedValueOnce([{ metric: "item_level", rank: 1, of: 2 }]);
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    expect(out).toContain("#1 of 2");
    expect(out).not.toContain("tied with");
  });

  test("the gear is the first tab, its columns with the summary, and the old section addresses still open", async () => {
    mem.putCharacter(armoryCharacter({ ...PROVEN, details: { revision: 1, statistics: { asOf: "2026-11-09T10:00:00.000Z", rows: [
      { label: "Health", value: 4512, percent: false }, { label: "Agility", value: 412, percent: false }, { label: "Fire resistance", value: 15, percent: false },
    ] } } }));
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    const at = (s: string) => out.indexOf(s);
    // One row of tabs under the head, no second row of jump links; the gear is right under the tabs.
    expect(out).not.toContain('aria-label="Character sections"');
    expect(at('data-character-facts')).toBeLessThan(at('id="character-details"'));
    expect(at('id="character-details"')).toBeLessThan(at('data-tab-panel="gear"'));
    expect(at('data-tab-panel="gear"')).toBeLessThan(at('id="armory-gear"'));
    expect(at('id="armory-gear"')).toBeLessThan(at('data-tab-panel="talents"'));
    expect(out).toMatch(/<section id="character-details"[^>]*aria-label="Character details"[^>]*tabindex="-1"/);
    const detailStart = at('id="character-details"');
    const detailAnchors = out.slice(detailStart, out.indexOf('role="tablist"', detailStart));
    for (const tab of ["gear", "talents", "stats", "pvp", "achievements", "reputations", "quests", "history", "progress"]) {
      expect(detailAnchors).toContain(`id="${tab}"`);
    }
    // Every slot in reading order. The summary is in the middle on a wide screen and after the weapons below that.
    expect(at('data-equipment-slot="WRIST"')).toBeLessThan(at('data-equipment-slot="HANDS"'));
    expect(at('data-equipment-slot="WRIST"')).toBeLessThan(at('data-model-space="wide"'));
    expect(at('data-model-space="wide"')).toBeLessThan(at('data-equipment-slot="HANDS"'));
    expect(at('data-equipment-slot="MAIN_HAND"')).toBeLessThan(at('data-model-space="narrow"'));
    const summary = out.slice(at('data-model-space="narrow"'), at("data-armory-progression-summary"));
    // The item level, Gear Score and ranks are in the head; the summary keeps the rest.
    for (const text of ["Blizzard&#x27;s average item level", "58", "4,512", "412"]) expect(summary).toContain(text);
    for (const text of ["computed here", "Gear Score", "#2 of 2"]) expect(summary).not.toContain(text);
    // A stat beyond the key ones stays in the Stats tab only.
    expect(summary).not.toContain("Fire resistance");
    expect(out).toContain('data-tab-panel="stats"');
    // The header: faction, region and ruleset, guild.
    const header = out.slice(0, at("data-paper-doll"));
    expect(header).toContain("Horde");
    expect(header).toContain('data-region="eu"');
    expect(header).toContain('href="/armory/eu/guilds/ember-wardens"');
  });

  test("with nothing synced the page has no dungeons and raids line above the tabs; the Progress tab says it", async () => {
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    expect(out).not.toContain('data-slot="dungeon-raid-progress"');
    expect(out).not.toContain("no boss kills synced through the Everloot Desktop App for this character");
    // The Progress tab loads when opened, so the page itself says it at most once.
    expect((out.match(/No boss kills synced/g) ?? []).length).toBeLessThanOrEqual(1);
  });

  describe("the first screen", () => {
    const at = "2026-11-09T10:00:00.000Z";
    const detailed = () => armoryCharacter({ ...PROVEN, details: {
      revision: 1,
      talents: { asOf: at, trees: [
        { name: "Beast Mastery", points: 20, talents: [] }, { name: "Marksmanship", points: 31, talents: [] }, { name: "Survival", points: 0, talents: [] },
      ] },
      professions: { asOf: at, rows: [{ name: "Leatherworking", rank: 265, max: 300 }, { name: "Skinning", rank: 300, max: 300 }] },
      achievements: { asOf: at, rows: [
        { id: 6, name: "Level 10", completedAt: "2026-10-01T12:00:00.000Z" }, { id: 7, name: "Level 20", completedAt: "2026-10-05T12:00:00.000Z" },
        { id: 8, name: "Level 30", completedAt: "2026-10-09T12:00:00.000Z" },
      ] },
      quests: { asOf: at, completed: [788, 789, 804, 805] },
    } });
    beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-12T11:00:00Z") }); });
    afterEach(() => { vi.useRealTimers(); });

    test("the page uses the data width, so the sheet fills a wide screen", async () => {
      expect(await html(pages.character("eu", "velkara-duskmantle"))).toContain('data-container="data"');
    });

    test("two button shapes in the header: a small pill to update and a text link to Blizzard, no box chip", async () => {
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      expect(out).toMatch(/<button type="submit" class="btn btn-sm tap-44"><span>Update<span[^>]*> character<\/span><\/span><\/button>/);
      expect(out).toMatch(/<a href="https:\/\/worldofwarcraft\.blizzard\.com\/forever\/eu\/armory\/character\/velkara-duskmantle" class="[^"]*underline[^"]*">Blizzard armory<\/a>/);
      expect(out).not.toContain("Blizzard profile");
      expect(out).not.toContain("btn-secondary");
    });

    test("key facts stay by the header and quest and achievement totals appear in Completionist", async () => {
      mem.putCharacter(detailed());
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const strip = out.slice(out.indexOf("data-character-facts"), out.indexOf("</dl>", out.indexOf("data-character-facts")));
      expect(out.indexOf("data-character-facts")).toBeGreaterThan(-1);
      // The text between the tags of each <dd>, read rather than stripped.
      const textOf = (markup: string) => [...`>${markup}<`.matchAll(/>([^<]*)</g)].map((t) => t[1]).join("");
      const pairs = [...strip.matchAll(/<dt[^>]*>([^<]+)<\/dt><dd[^>]*>(.*?)<\/dd>/g)].map((m) => [m[1], textOf(m[2])]);
      expect(pairs).toEqual([
        ["Item level", "7"], ["Gear Score", "8"], ["Honorable kills", "1,234"],
      ]);
      expect(out).toMatch(/Quests completed<\/span><span[^>]*>4</);
      expect(out).toMatch(/Achievements earned<\/span><span[^>]*>3</);
      // The exact read time stays one hover away.
      const line = out.slice(out.indexOf("data-how-we-count"), out.indexOf("data-paper-doll"));
      expect(line).toMatch(/title="Read Nov 9, 2026, 10:00 UTC"[^>]*>[\s\S]*?3 days ago/);
    });

    test("How we count, closed under the numbers, explains the item levels and Gear Score without hover", async () => {
      mem.putCharacter(armoryCharacter({ averageItemLevel: 58 }));
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const note = out.match(/<details[^>]*>(?:(?!<details)[\s\S])*?How we count[\s\S]*?<\/details>/)?.[0];
      expect(out.indexOf("data-facts-note")).toBeGreaterThan(out.indexOf("data-character-facts"));
      expect(note).toBeDefined();
      expect(note?.slice(0, note.indexOf(">"))).not.toMatch(/\sopen(?:\s|=|$)/);
      expect(note).toContain("Ranked item level uses Everloot&#x27;s 17-slot formula; Blizzard&#x27;s average item level counts what Blizzard counts.");
      expect(note).toContain("Not the GearScore addon&#x27;s number.");
      mem.putCharacter(armoryCharacter({ gearScore: null, averageItemLevel: null }));
      const bare = await html(pages.character("eu", "velkara-duskmantle"));
      const line = bare.slice(bare.indexOf("data-facts-note"), bare.indexOf("data-paper-doll"));
      expect(line).not.toContain("Blizzard&#x27;s average");
    });

    test("a number the read did not bring says so in the head, never as 0", async () => {
      mem.putCharacter(armoryCharacter({ ...PROVEN, gearScore: null, honorableKills: null }));
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const strip = out.slice(out.indexOf("data-character-facts"), out.indexOf("data-paper-doll"));
      expect(strip).toMatch(/Gear Score<\/dt><dd[^>]*>Not read yet</);
      expect(strip).toMatch(/Honorable kills<\/dt><dd[^>]*>Not read yet</);
      expect(strip).toMatch(/Item level<\/dt><dd[^>]*>7</);
    });

    test("ranks sit under their numbers with their scope, each linking its board, above the gear", async () => {
      mem.putCharacter(armoryCharacter(PROVEN));
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      expect(out.indexOf('data-head-rank="item-level"')).toBeLessThan(out.indexOf("data-paper-doll"));
      const rank = headRank(out, "item-level");
      expect(rank).toContain('href="/armory/rankings/item-level?ruleset=2&amp;region=eu"');
      expect(rank).toContain("EU Normal");
      expect(rank).toContain("#2 of 2");
    });

    test("gear comes before the spec cards and profession bars", async () => {
      mem.putCharacter(detailed());
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      expect(out.indexOf("data-paper-doll")).toBeLessThan(out.indexOf("data-character-overview"));
      const overview = out.slice(out.indexOf("data-character-overview"), out.indexOf('data-slot="dungeon-raid-progress"'));
      expect(out.indexOf("data-character-overview")).toBeGreaterThan(-1);
      const cards = [...overview.matchAll(/data-spec-card="([^"]+)"[^>]*><p class="([^"]*)"/g)].map((m) => [m[1], m[2].includes("text-fg-2") ? "fg-2" : "fg"]);
      expect(cards).toEqual([["Marksmanship", "fg"], ["Beast Mastery", "fg-2"], ["Survival", "fg-2"]]);
      expect(overview).toMatch(/>31<\/span> points</);
      expect(overview).toContain('href="#talents"');
      expect(out).toContain('id="armory-overview-professions"');
      expect(overview).toContain("265 / 300");
      expect(overview).toMatch(/<progress[^>]*value="265" max="300"/);
      // Gear is the tab that opens.
      expect(out).toMatch(/aria-selected="true"[^>]*>Gear</);
    });

    test("the head names the source, and the full credit line closes the page", async () => {
      mem.putCharacter(detailed());
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const credit = out.indexOf("data-armory-credit");
      expect(credit).toBeGreaterThan(out.indexOf("data-character-overview"));
      expect(out.slice(out.indexOf("data-how-we-count"), out.indexOf("data-paper-doll"))).toContain("Blizzard&#x27;s API");
      expect(out).toContain(BLIZZARD_CREDIT);
    });

    test("with both reads the overview puts the spec cards beside the professions on a wide screen, professions in two columns", async () => {
      mem.putCharacter(detailed());
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const overview = out.slice(out.indexOf("data-character-overview"), out.indexOf('data-slot="dungeon-raid-progress"'));
      expect(overview).toMatch(/data-character-overview="side-by-side" class="[^"]*lg:grid-cols-\[/);
      expect(overview).toMatch(/<ul data-profession-grid="" class="[^"]*sm:grid-cols-2/);
      // One read alone fills the width: no empty column beside it.
      mem.putCharacter(armoryCharacter({ details: { revision: 1, talents: detailed().details!.talents } }));
      const alone = await html(pages.character("eu", "velkara-duskmantle"));
      expect(alone).toMatch(/data-character-overview="single">/);
    });

    test("numbers in mono, words in sans: spec points and the read age", async () => {
      mem.putCharacter(detailed());
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const overview = out.slice(out.indexOf("data-character-overview"), out.indexOf('data-slot="dungeon-raid-progress"'));
      // "31 points": the number is mono with tabular figures, the word is not.
      expect(overview).toMatch(/<span class="font-mono text-lg tabular-nums">31<\/span> points/);
      expect(overview).not.toMatch(/class="[^"]*font-mono[^"]*">\d+ points/);
      // The head's numbers are mono; the line that dates them is words.
      expect(out).toMatch(/Item level<\/dt><dd class="[^"]*font-mono[^"]*tabular-nums/);
      const line = out.slice(out.indexOf("data-how-we-count"), out.indexOf("data-paper-doll"));
      expect(line.slice(0, line.indexOf("</time>"))).not.toContain("font-mono");
    });

    test("the facts strip follows the header in one block, with no empty row between them", async () => {
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const head = out.slice(out.indexOf("data-character-head"), out.indexOf("data-character-facts"));
      expect(out.indexOf("data-character-head")).toBeGreaterThan(-1);
      expect(head).toContain("data-page-header");
      // Neither a linked character nor an addon sighting: the row they share is not drawn at all.
      expect(head).not.toMatch(/<div[^>]*><\/div>/);
      expect(out).not.toContain("data-character-links");
    });

    test("the linked-character row shows when the addon saw the character lately", async () => {
      vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
      mem.putCharacter(armoryCharacter({ addonSeen: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) }));
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      expect(out).toMatch(/data-character-links[^>]*>(?:<[^>]*>)*Seen in addon uploads/);
    });

    test("synced kills still get the full dungeons and raids list", async () => {
      const { DungeonRaidSlot } = await import("./[region]/[slug]/sheet");
      const data = { synced: true, summary: { cleared: 1, total: 20 }, instances: [{
        id: 36, name: "The Deadmines", group: "Dungeons" as const, killed: 2, total: 8, cleared: false, lastKillDay: "2026-11-01", firstClearDay: null,
        bosses: [{ id: 1, name: "Rhahk'Zor", killed: true, kills: 1, firstKillDay: "2026-11-01", lastKillDay: "2026-11-01" }],
      }] } as unknown as Parameters<typeof DungeonRaidSlot>[0]["data"];
      const out = renderToStaticMarkup(<DungeonRaidSlot data={data} href="#progress" />);
      expect(out).toContain("data-dungeons-raids");
      expect(out).toContain("The Deadmines");
      expect(renderToStaticMarkup(<DungeonRaidSlot data={{ synced: true, summary: null, instances: [] }} href="#progress" />)).not.toContain("data-dungeons-raids");
    });

    test("a character without talent or profession reads has no overview row", async () => {
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      expect(out).not.toContain("data-character-overview");
    });
  });

  test("the addon's sighting fills in when the old address would redirect here: the day it was last seen and the guild it saw", async () => {
    vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
    vi.stubEnv("EVERLOOT_GUILDS", "1");
    expect(await html(pages.character("eu", "velkara-duskmantle"))).not.toContain('data-part="addon-sighting"');
    await sightings.store!.upsert([{ name: "Velkara", realm: "EU1 Realm 2 Normal", race: "Troll", class: "HUNTER", level: 58, guild: "Ember Wardens", seen: "2026-11-08" }]);
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    const part = out.slice(out.indexOf('data-part="addon-sighting"'));
    expect(part).toContain("Last seen by the addon");
    expect(part).toContain("2026-11-08");
    expect(part).toContain("EU1 Realm 2 Normal");
    expect(part).toContain('href="/guilds/eu1-realm-2-normal/ember-wardens"');
    expect(part).toContain('href="/players/opt-out?realm=EU1%20Realm%202%20Normal&amp;name=Velkara"');
    // The player pages off, or the sighting hidden: nothing from it.
    vi.stubEnv("EVERLOOT_PLAYER_PAGES", "0");
    expect(await html(pages.character("eu", "velkara-duskmantle"))).not.toContain('data-part="addon-sighting"');
    vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
    await sightings.store!.suppress("EU1 Realm 2 Normal", "Velkara");
    expect(await html(pages.character("eu", "velkara-duskmantle"))).not.toContain('data-part="addon-sighting"');
  });

  test("play history ranks sit in the Play history tab, not with the gear numbers", async () => {
    mem.putCharacter(armoryCharacter({ details: { revision: 1, playHistory: { asOf: "2026-11-09T10:00:00.000Z", groups: [{ name: "Skills", rows: [{ id: 1518, name: "Fish caught", value: 9 }] }], ranked: { fish: 9 } } } }));
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    const numbers = out.slice(0, out.indexOf('role="tablist"'));
    expect(numbers).not.toContain("Fish caught");
    expect(out).toContain('data-tab-panel="history"');
    const tab = await openTab("eu", "velkara-duskmantle", "history");
    expect(tab).toContain("Fish caught");
    expect(tab).toContain('href="/armory/rankings/fish-caught?ruleset=2&amp;region=eu"');
  });

  describe("tabs other than Talents load when opened", () => {
    const at = "2026-11-09T10:00:00.000Z";
    beforeEach(() => {
      mem.putCharacter(armoryCharacter({ details: {
        revision: 1,
        talents: { asOf: at, trees: [{ name: "Marksmanship", points: 31, talents: [{ name: "Trueshot Aura", rank: 1 }] }] },
        achievements: { asOf: at, rows: [{ id: 6, name: "Level 10", completedAt: "2026-10-01T12:00:00.000Z" }] },
        reputations: { asOf: at, rows: [{ id: 530, name: "Darkspear Trolls", standing: "Exalted", tier: 7 }] },
      } }));
    });

    test("the page draws the Talents panel and a loading line in every other, never their content", async () => {
      const out = await html(pages.character("eu", "velkara-duskmantle"));
      const panel = (id: string) => out.slice(out.indexOf(`data-tab-panel="${id}"`)).split('role="tabpanel"')[0];
      expect(panel("talents")).toContain("Trueshot Aura");
      expect(panel("talents")).not.toContain("data-tab-loading");
      for (const id of ["stats", "pvp", "achievements", "reputations", "quests", "attunements", "history", "progress"]) {
        expect(panel(id)).toContain(`data-tab-loading="${id}"`);
      }
      expect(out).not.toContain("Darkspear Trolls");
      expect(out).not.toContain('href="/database/achievements/6"');
      expect(out).not.toContain("data-progression-instance");
    });

    test("an opened tab holds what the page used to draw in it", async () => {
      expect(await openTab("eu", "velkara-duskmantle", "reputations")).toContain("Darkspear Trolls");
      expect(await openTab("eu", "velkara-duskmantle", "achievements")).toContain('href="/database/achievements/6"');
      expect(await openTab("eu", "velkara-duskmantle", "attunements")).toContain("Quest progress unavailable");
      expect(await openTab("eu", "velkara-duskmantle", "progress")).toContain("data-progression-instance");
      const pvp = await openTab("eu", "velkara-duskmantle", "pvp");
      expect(pvp).toContain("1,234");
      expect(pvp).toContain('href="/armory/rankings/honorable-kills?ruleset=2&amp;region=eu"');
      expect(await openTab("eu", "velkara-duskmantle", "quests")).toContain('data-empty-tab="quests"');
    });

    test("a tab reads the character again, so one hidden after the page loaded shows nothing of it", async () => {
      await html(pages.character("eu", "velkara-duskmantle"));
      await mem.hide("eu", "velkara-duskmantle");
      const tab = await openTab("eu", "velkara-duskmantle", "reputations");
      expect(tab).toContain("no longer on Everloot");
      expect(tab).not.toContain("Darkspear Trolls");
    });

    test("an unknown tab, the switch off, or storage out of reach gives no content", async () => {
      expect(await openTab("eu", "velkara-duskmantle", "gold")).toBe("");
      holder.store = broken();
      expect(await openTab("eu", "velkara-duskmantle", "reputations")).toContain("did not answer");
      vi.stubEnv("EVERLOOT_ARMORY", "0");
      expect(await openTab("eu", "velkara-duskmantle", "reputations")).toBe("");
    });

    test("the page asks the store for the character and its ranks once each", async () => {
      const character = vi.spyOn(mem, "character");
      const rank = vi.spyOn(mem, "rank");
      await html(pages.character("eu", "velkara-duskmantle"));
      expect(character).toHaveBeenCalledTimes(1);
      expect(rank).toHaveBeenCalledTimes(1);
    });

    test("a character stored with no item levels shows the game files' levels and the numbers computed from them, each labelled", async () => {
      const bare = armoryCharacter();
      mem.putCharacter(armoryCharacter({ itemLevel: null, gearScore: null, averageItemLevel: null, equippedItemLevel: null, equipment: bare.equipment.map((i) => ({ ...i, level: null })) }));
      vi.doMock("@/lib/equipped-item-tips", () => ({ loadEquippedItems: async () => ({ tips: new Map(), unknown: new Set(), levels: new Map([[16846, 66], [17069, 69]]) }) }));
      try {
        const out = await html(pages.character("eu", "velkara-duskmantle"));
        expect(out).toContain('aria-label="Item level 66, from the game files"');
        expect(out).toContain('aria-label="Item level 69, from the game files"');
        // (66 + 69) / 17 slots, floored, as the crawler counts it.
        const summary = out.slice(out.indexOf('data-model-space="narrow"'), out.indexOf("data-armory-progression-summary"));
        expect(summary).toMatch(/Item level, computed here<\/dt><dd[^>]*>7</);
        expect(summary).toMatch(/Gear Score, computed here<\/dt><dd[^>]*>\d/);
        expect(summary).toContain("Not ranked.");
        // The boards leave this character out, so the head gives no number and no rank for either.
        for (const label of ["Item level", "Gear Score"]) expect(out).toMatch(new RegExp(`>${label}</dt><dd[^>]*>Not read yet<`));
        for (const metric of ["item-level", "gear-score"]) expect(out).not.toContain(`data-head-rank="${metric}"`);
        expect(out).toContain("computed on this page from the game files&#x27; item levels");
      } finally {
        vi.doUnmock("@/lib/equipped-item-tips");
      }
    });

    test("the ranks read starts with the character read, not after it", async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      const read = mem.character.bind(mem);
      const character = vi.spyOn(mem, "character").mockImplementation(async (region, slug) => { await gate; return read(region, slug); });
      const rank = vi.spyOn(mem, "rank");
      const search = vi.spyOn(mem, "search");
      vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
      const page = html(pages.character("eu", "velkara-duskmantle"));
      await vi.waitFor(() => expect(character).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(rank).toHaveBeenCalledTimes(1);
      // The addon-sighting search asks by the first name, which the address carries in lower case.
      expect(search).toHaveBeenCalledTimes(1);
      expect(search.mock.calls[0]![0].toLowerCase()).toBe("velkara");
      release();
      expect(await page).toContain("Velkara");
      expect(rank).toHaveBeenCalledTimes(1);
      expect(search).toHaveBeenCalledTimes(1);
    });

    test("a character whose address does not start with its name is still searched for by its name", async () => {
      mem.putCharacter(armoryCharacter({ slug: "odd-address", name: "Mirela", surname: "Vane" }));
      vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
      const search = vi.spyOn(mem, "search");
      await html(pages.character("eu", "odd-address"));
      expect(search.mock.calls.map((c) => c[0].toLowerCase())).toContain("mirela");
    });
  });

  test("a refused Gear Score says it was not read", async () => {
    const out = await html(pages.character("eu", "torvin-ashbrook"));
    expect(out).toMatch(/Gear Score<\/dt><dd[^>]*>Not read yet</);
    expect(out).not.toContain('data-head-rank="gear-score"');
  });

  test("an unknown, hidden or badly spelled character is a 404", async () => {
    await mem.hide("eu", "velkara-duskmantle");
    for (const [region, slug] of [["eu", "velkara-duskmantle"], ["eu", "nobody-here"], ["kr", "torvin-ashbrook"], ["eu", "Torvin-Ashbrook"], ["eu", "torvin"]]) {
      await expect(pages.character(region!, slug!)).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });

  test("storage out of reach says so instead of throwing, still crediting Blizzard", async () => {
    holder.store = broken();
    const out = await html(pages.character("eu", "velkara-duskmantle"));
    expect(out).toContain(STORAGE_UNREACHABLE);
    expect(out).toContain(BLIZZARD_CREDIT);
    expect(out).toContain("Read time unrecorded");
  });

  test("an accented name has a page, by its encoded address or its plain one", async () => {
    mem.putCharacter(armoryCharacter({ slug: "élodie-brún", name: "Élodie", surname: "Brún", itemLevel: 50 }));
    for (const segment of ["%C3%A9lodie-br%C3%BAn", "élodie-brún"]) {
      const out = await html(pages.character("eu", segment));
      expect(out).toContain("Élodie Brún");
      expect(out).toContain('href="/armory/hide?region=eu&amp;name=%C3%89lodie&amp;surname=Br%C3%BAn"');
    }
    expect(await html(pages.board("item-level"))).toContain('href="/armory/eu/%C3%A9lodie-br%C3%BAn"');
  });
});

describe("the guild page", () => {
  test("the profile read starts with the guild read, and progression beside the addon guild search", async () => {
    const read = mem.guild.bind(mem);
    vi.spyOn(mem, "guild").mockImplementation(async (region, slug) => { started.push("guild"); return read(region, slug); });
    await html(pages.guild("eu", "ember-wardens"));
    expect(started.indexOf("profile")).toBeLessThan(started.indexOf("guild"));
    expect(started).toContain("addon");
    expect(started.indexOf("progression")).toBeGreaterThan(-1);
    expect(started.indexOf("progression")).toBeLessThan(started.indexOf("addon"));
    expect(started.indexOf("profile")).toBeGreaterThan(-1);
    expect(started.indexOf("profile")).toBeLessThan(started.indexOf("addon"));
  });

  test("lists the roster by rank, links stored members and says Unknown for an id it does not know", async () => {
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toContain("Ember Wardens");
    // The header says the faction, the region and ruleset and the roster size apart (the guild home's header).
    expect(out).toMatch(/>Horde<\/span> guild/);
    expect(out).toMatch(/>EU<\/span>Normal/);
    expect(out).toContain("3 members");
    expect(out).toContain("Oct 1, 2026");
    expect(out).toContain('href="/armory/eu/velkara-duskmantle"');
    expect(out).not.toContain('href="/armory/eu/brannoc-tide"');
    expect(roster(out).indexOf("Brannoc")).toBeLessThan(roster(out).indexOf("Velkara"));
    expect(out).toContain("text-class-hunter");
    expect(out).toContain(">Unknown<");
    expect(out).toContain("57.41");
    expect(out).toContain("Read Nov 9, 2026, 09:00 UTC");
  });

  test("a hidden member leaves the roster; an unknown guild is a 404; storage out of reach says so", async () => {
    await mem.hide("eu", "velkara-duskmantle");
    expect(await html(pages.guild("eu", "ember-wardens"))).not.toContain("Velkara");
    await expect(pages.guild("eu", "no-guild")).rejects.toThrow("NEXT_NOT_FOUND");
    holder.store = broken();
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).toContain(STORAGE_UNREACHABLE);
    expect(out).toContain(BLIZZARD_CREDIT);
    expect(out).toContain("Read time unrecorded");
  });

  test("a member stored without names shows the names its slug gives, and the roster stands", async () => {
    const guild = { region: "eu", slug: "ember-wardens", guild_id: 77, name: "Ember Wardens", faction: "Horde", ruleset_id: 2, ruleset: "Normal",
      member_count: 2, created_at: null, fetched_at: "2026-11-09T09:00:00+00:00", checked_at: "2026-11-09T09:00:00+00:00" };
    const roster = [
      { character_slug: "brannoc-tide", name: null, surname: null, level: 41, class_id: 1, race_id: 2, rank: 2, item_level: null, gear_score: null, stored: false },
      { character_slug: "velkara-duskmantle", name: "Velkara", surname: null, level: 60, class_id: 3, race_id: 8, rank: 1, item_level: 57.41, gear_score: null, stored: true },
    ];
    holder.store = createCloudArmoryStore((async (path: string) => (path === "rpc/armory_guild" ? [guild] : path === "rpc/armory_roster" ? roster : [])) as never);
    const out = await html(pages.guild("eu", "ember-wardens"));
    expect(out).not.toContain(STORAGE_UNREACHABLE);
    expect(out).toContain(">Brannoc Tide<");
    expect(out).toContain('href="/armory/eu/velkara-duskmantle"');
    expect(out).toContain(">Velkara Duskmantle<");
  });

  test("a single-word guild slug has a page", async () => {
    mem.putGuild(armoryGuild({ slug: "wardens", name: "Wardens" }), []);
    expect(await html(pages.guild("eu", "wardens"))).toContain("Wardens");
  });
});

describe("the boards", () => {
  test("rank characters with links, filter by ruleset and region, and refuse an unknown metric or filter", async () => {
    const out = await html(pages.board("item-level"));
    expect(out.indexOf("Torvin")).toBeLessThan(out.indexOf("Velkara"));
    expect(out).toContain('href="/armory/eu/torvin-ashbrook"');
    expect(out).toContain('href="/armory/rankings/item-level?ruleset=15"');
    expect(out).toContain('href="/armory/rankings/honorable-kills"');
    expect(out).toContain("Read Nov 9, 2026, 11:30 UTC");
    expect(await html(pages.board("gear-score"))).not.toContain("Torvin");
    expect(await html(pages.board("item-level", { region: "us" }))).toContain("No characters with item level read on US realms yet.");
    await expect(pages.board("dps")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(pages.board("item-level", { ruleset: "4" })).rejects.toThrow("NEXT_NOT_FOUND");
    // A play history board says who it can rank yet; a gear board does not.
    expect(await html(pages.board("fish-caught"))).toContain("ranked once their play history has been read");
    expect(await html(pages.board("item-level"))).not.toContain("play history");
    holder.store = broken();
    expect(await html(pages.board("item-level"))).toContain(STORAGE_UNREACHABLE);
  });

  test("a phone picks the board from one closed menu that names the open one and keeps the filters", async () => {
    const out = await html(pages.board("honorable-kills", { region: "eu", class: "mage" }));
    const menu = out.match(/<nav aria-label="Armory rankings" data-link-menu[^>]*>[\s\S]*?<\/nav>/)![0];
    expect(menu).toMatch(/^<nav[^>]*class="[^"]*lg:hidden/);
    expect(menu).not.toMatch(/<details[^>]* open/);
    expect(menu.match(/<summary[\s\S]*?<\/summary>/)![0]).toMatch(/Ranking: <span[^>]*>Honorable kills<\/span>/);
    const links = [...menu.matchAll(/<a[^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(ARMORY_METRICS.length);
    for (const a of links) expect(a).toContain("?region=eu&amp;class=mage");
    expect(links.filter((a) => a.includes('aria-current="page"'))).toEqual([expect.stringContaining('href="/armory/rankings/honorable-kills?')]);
  });

  test("with no region chosen US and EU stand side by side, each ranked on its own, so the bigger region never hides the other", async () => {
    mem.putCharacter(armoryCharacter({ region: "us", slug: "maren-holt", name: "Maren", surname: "Holt", class: "Mage", classId: 8, itemLevel: 40, fetchedAt: "2026-11-09T08:00:00.000Z" }));
    const spy = vi.spyOn(mem, "boardFiltered");
    const out = await html(pages.board("item-level", { class: "mage" }));
    expect(spy).toHaveBeenCalledWith("item_level", "us", null, "Mage", null, 100);
    expect(spy).toHaveBeenCalledWith("item_level", "eu", null, "Mage", null, 100);
    const us = out.slice(out.indexOf('aria-labelledby="board-us"'), out.indexOf('aria-labelledby="board-eu"'));
    expect(us).toContain('href="/armory/us/maren-holt"');
    expect(us).toMatch(/data-rank="1"[^>]*>(?:<[^>]*>)*1<\/span><span class="sr-only">#1<\/span><\/span><a href="\/armory\/us\/maren-holt" class="[^"]*text-class-mage/);
    // Each column opens its region's full table, the other filters kept.
    expect(us).toContain('href="/armory/rankings/item-level?region=us&amp;class=mage"');
    expect(out).toContain("No Mages with item level read on EU realms yet.");
    expect(out).toContain("US and EU");
    // One region chosen: the one table with level, race and realm, as before.
    const eu = await html(pages.board("item-level", { region: "eu" }));
    expect(eu).not.toContain('aria-labelledby="board-us"');
    expect(eu).not.toContain("maren-holt");
  });

  test("a zero is listed without a rank, and an empty board names its filters", async () => {
    const druid = (slug: string, name: string, honorableKills: number) =>
      armoryCharacter({ slug, name, surname: "Oak", class: "Druid", classId: 11, rulesetId: 15, ruleset: "Roleplay PvP", honorableKills });
    mem.putCharacter(druid("ash-oak", "Ash", 5));
    mem.putCharacter(druid("bram-oak", "Bram", 0));
    mem.putCharacter(druid("cori-oak", "Cori", 0));
    for (const search of [{ ruleset: "15", class: "druid", region: "eu" }, { ruleset: "15", class: "druid" }] as Record<string, string>[]) {
      const out = await html(pages.board("honorable-kills", search));
      expect(out).toMatch(/aria-hidden="true">1<\/span><span class="sr-only">#1<\/span><\/span><a href="\/armory\/eu\/ash-oak"/);
      // QA round 7: eleven druids on 0 kills all read "#14". A 0 only shares last place, so it gets no rank.
      expect(out).not.toMatch(/>[23]<\/span><span class="sr-only">#[23][^<]*<\/span><\/span><a href="\/armory\/eu\/(bram|cori)-oak"/);
      expect(out).toMatch(/aria-hidden="true">–<\/span><\/span><a href="\/armory\/eu\/bram-oak"/);
      // Each zero says so in its value cell and again in its phone line.
      expect(out.match(/ · not ranked/g)?.length).toBe(4);
    }
    expect(await html(pages.board("honorable-kills", { ruleset: "15", class: "druid", region: "us" })))
      .toContain("No Roleplay PvP Druids with honorable kills read on US realms yet.");
    const split = await html(pages.board("honorable-kills", { ruleset: "15", class: "druid" }));
    expect(split).toContain("No Roleplay PvP Druids with honorable kills read on US realms yet.");
    expect(await html(pages.board("gear-score", { faction: "alliance", region: "us" }))).toContain("No Alliance characters with Gear Score read on US realms yet.");
  });

  test("a board's header says what it ranks, how it counts and when it was read; names wear class colours, ties share a rank, the top three wear a badge", async () => {
    mem.putCharacter(armoryCharacter({ slug: "orla-venn", name: "Orla", surname: "Venn", class: "Warrior", classId: 1, itemLevel: 99, fetchedAt: "2026-11-09T08:00:00.000Z" }));
    mem.putCharacter(armoryCharacter({ slug: "pell-venn", name: "Pell", surname: "Venn", class: "Mage", classId: 8, itemLevel: 99, fetchedAt: "2026-11-09T08:00:00.000Z" }));
    const out = await html(pages.board("item-level", { region: "eu" }));
    expect(out).toMatch(/<a href="\/armory\/eu\/orla-venn" class="[^"]*text-class-warrior/);
    expect(out).toMatch(/<a href="\/armory\/eu\/pell-venn" class="[^"]*text-class-mage/);
    const ranks = [...out.matchAll(/data-rank="(\d+)"/g)].map((m) => m[1]);
    expect(ranks.slice(0, 2)).toEqual(["1", "1"]);
    expect(out.match(/sr-only">#1 \(tied\)/g)).toHaveLength(2);
    expect(out.match(/data-rank-top/g)?.length).toBeGreaterThanOrEqual(3);
    expect(out).toContain("Each region is ranked on its own");
    expect(out).toContain("equal numbers share a rank");
    expect(out).toContain("data-armory-credit");
  });

  test("a board pages its top 100 as the database lists do, the filters kept in the address", async () => {
    for (let i = 0; i < 60; i++) mem.putCharacter(armoryCharacter({ slug: `alt-${i}`, name: `Alt${i}`, surname: "Row", itemLevel: 1 + i / 100 }));
    const one = await html(pages.board("item-level", { region: "eu" }));
    expect(one).toContain("data-result-strip");
    expect(one).toContain('href="/armory/rankings/item-level?region=eu&amp;page=2"');
    expect(one).not.toContain('href="/armory/eu/alt-0"');
    const two = await html(pages.board("item-level", { region: "eu", page: "2" }));
    expect(two).toContain('href="/armory/eu/alt-0"');
    expect(two).not.toContain('href="/armory/eu/alt-59"');
    expect(two).toContain('data-rank="51"');
    // A page past the end, or not a number, is the first page rather than an empty list.
    expect(await html(pages.board("item-level", { region: "eu", page: "9" }))).toContain('href="/armory/eu/alt-59"');
    expect(await html(pages.board("item-level", { region: "eu", page: "x" }))).toContain('href="/armory/eu/alt-59"');
    // With both regions side by side, the two columns page together.
    expect(await html(pages.board("item-level", { page: "2" }))).toContain('href="/armory/eu/alt-0"');
  });
});

describe("the hub", () => {
  test("counts by region and ruleset, links the boards and the forms, and sends searches to Players and Guilds", async () => {
    const out = await html(pages.hub());
    expect(out).toContain('href="/armory/rankings/item-level"');
    expect(out).toContain('href="/armory/rankings/gear-score"');
    expect(out).toContain('href="/armory/rankings/honorable-kills"');
    expect(out).toContain('href="/armory/hide"');
    expect(out).toContain('href="/armory/submit"');
    expect(out).toContain('href="/players"');
    expect(out).toContain('href="/rankings#guilds"');
    expect(out).not.toContain('role="search"');
    expect(out).toContain("Read Nov 9, 2026, 11:30 UTC");
    holder.store = broken();
    expect(await html(pages.hub())).toContain(STORAGE_UNREACHABLE);
  });

  test("an old search address redirects to the one search box: characters to /players, guilds to the guilds section of /rankings", async () => {
    await expect(pages.hub({ q: " Velkara Dusk " })).rejects.toThrow("NEXT_REDIRECT 308 /players?q=Velkara%20Dusk");
    await expect(pages.hub({ guild: "emb" })).rejects.toThrow("NEXT_REDIRECT 308 /rankings?guild=emb#guilds");
    await expect(pages.hub({ q: "Élo" })).rejects.toThrow("NEXT_REDIRECT 308 /players?q=%C3%89lo");
  });
});

test("the forms keep their fields, confirm, and say what went wrong", async () => {
  const hide = await html(pages.hide({ region: "us", name: "Velkara", surname: "Duskmantle" }));
  expect(hide).toContain('action="/armory/hide/send"');
  expect(hide).toContain('value="Velkara"');
  expect(hide).toContain("not read it from Blizzard again");
  expect(hide).toContain('pattern="[\\p{L}\\p{M}]{2,24}"');
  expect(await html(pages.hide({ done: "1" }))).toContain("Done. That character is hidden");
  expect(await html(pages.hide({ error: "storage" }))).toContain("We could not save that");
  const submit = await html(pages.submit({ done: "1" }));
  expect(submit).toContain('action="/armory/submit/send"');
  expect(submit).toContain("The character is queued");
  expect(await html(pages.submit({ done: "0" }))).toContain("Nothing to add");
  // Storage out of reach still draws the forms, with the read time unrecorded.
  holder.store = broken();
  expect(await html(pages.hide())).toContain("Read time unrecorded");
});

test("classification filters reach storage, preserve each other in links and link guilds", async () => {
  const spy = vi.spyOn(mem, "boardFiltered");
  const out = await html(pages.board("gear-score", { region: "eu", ruleset: "2", class: "hunter", faction: "horde" }));
  expect(spy).toHaveBeenCalledWith("gear_score", "eu", 2, "Hunter", "Horde", 100);
  expect(out).toContain('href="/armory/eu/guilds/ember-wardens"');
  expect(out).toContain('class=hunter&amp;faction=horde');
  expect(out).toContain('class=mage&amp;faction=horde');
  expect(out).toContain('aria-label="Gear Score: 61.2.');
  expect(out).toContain('Read Nov 9, 2026');
  expect(out).toContain('aria-describedby=');
  expect(out).toContain('text-class-hunter');
  await expect(pages.board("gear-score", { class: "invented" })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(pages.board("gear-score", { faction: "invented" })).rejects.toThrow("NEXT_NOT_FOUND");
});

