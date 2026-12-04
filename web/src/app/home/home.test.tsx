import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
const request = vi.hoisted(() => ({ headers: new Headers(), cookies: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({ get: (name: string) => (name in request.cookies ? { value: request.cookies[name] } : undefined) }),
}));
vi.mock("@/lib/auth/device-accounts", () => ({ ADD_FROM_COOKIE: "everloot_add_from" }));
const auth = vi.hoisted(() => ({ getUser: vi.fn(), authQuery: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getUser: auth.getUser, authQuery: auth.authQuery, siteUrl: () => "https://everloot.app" }));
vi.mock("../page", () => ({ default: () => <p>The landing page</p> }));
// Entries a test puts in front of the timeline's eight.
const newer = vi.hoisted(() => ({ entries: [] as object[] }));
vi.mock("@/lib/changes", async (importOriginal) => ({
  TYPE_LABEL: { post: "Blue post", hotfix: "Hotfix", build: "Build" },
  oneRowPerTitleDay: (await importOriginal<typeof import("@/lib/changes")>()).oneRowPerTitleDay,
  loadTimeline: () => [...newer.entries, ...Array.from({ length: 8 }, (_, i) => ({
    id: i === 0 ? "build:e0" : `forum:${i}`, type: i === 0 ? "build" : "post", game: i === 1 ? "classic" : "forever", at: `2026-10-${String(20 - i).padStart(2, "0")}T10:00:00Z`,
    title: `Entry ${i}`, url: i === 0 ? null : `https://us.forums.blizzard.com/t/${i}`,
  }))],
  filterTimeline: (all: Array<{ game: string }>, _f: string, game?: string) => all.filter((e) => !game || e.game === game),
}));

// The account's linked characters (armory rows) and their synced gold; none unless a test sets them.
const linked = vi.hoisted(() => ({ characters: null as object[] | null, gold: null as Map<string, Record<string, number>> | null, goldFor: [] as string[] }));
vi.mock("@/lib/character-armory", () => ({ ownArmoryCharacters: async () => linked.characters }));
vi.mock("@/lib/own-gold", () => ({ ownGold: async (userId: string) => { linked.goldFor.push(userId); return linked.gold; } }));
const art = vi.hoisted(() => ({ assets: null as object | null }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/game-assets")>(), loadSiteAssets: async () => art.assets,
}));

import SignedInHome, { dynamic, metadata } from "./page";

const USER = { id: "11111111-2222-4333-8444-555555555555", name: "Thrall#1234" };
const JAINA = "2b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e22";
const THRALL = "3b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e33";
const MAGE = "EL1-mage-0-1.60.1.70450-MTE6NQ";
const build = (over: object) => ({
  id: "0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11", slug: "AbCd1234", name: "Fire", notes: null, class_slug: "mage", character_id: null, code: MAGE,
  code2: null, game_build: "1.60.1.70450", shared: true, show_name: false, active: false, updated_at: "2026-10-20T12:00:00+00:00", ...over,
});
let profileRow: object | null;

beforeEach(() => {
  vi.stubEnv("EVERLOOT_PROFILES", "1");
  vi.stubEnv("EVERLOOT_SAVED_BUILDS", "1");
  request.headers = new Headers();
  request.cookies = {};
  linked.characters = null;
  linked.gold = null;
  linked.goldFor = [];
  art.assets = null;
  profileRow = { handle: "thrall", display_name: "Go'el", status_emoji: "🔥", status_text: "Raiding", status_clears_at: null, public_profile: false,
    show_characters: true, show_builds: true, show_status: true, main_character_id: THRALL, active_character_id: JAINA };
  auth.getUser.mockReset().mockResolvedValue(USER);
  auth.authQuery.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith("user_profiles")) return profileRow ? [profileRow] : [];
    if (path.startsWith("build_characters")) {
      return [{ id: JAINA, name: "Jaina", class_slug: "mage", realm: "Pioneer", note: null }, { id: THRALL, name: "Thrall", class_slug: "warrior", realm: null, note: null }];
    }
    return [build({ id: "4b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e44", name: "Raid frost", character_id: JAINA, active: true }), build({ name: "Loose fire" })];
  });
});
afterEach(() => { vi.unstubAllEnvs(); newer.entries = []; });

test("with the switch off /home is a 404 and nothing is read", async () => {
  vi.stubEnv("EVERLOOT_PROFILES", "");
  await expect(SignedInHome({})).rejects.toThrow("NEXT_NOT_FOUND");
  expect(auth.getUser).not.toHaveBeenCalled();
});

test("no session: /home itself goes back to /, and a stale cookie on / gets the landing page", async () => {
  auth.getUser.mockResolvedValue(null);
  await expect(SignedInHome({})).rejects.toThrow("NEXT_REDIRECT /");
  request.headers = new Headers({ "x-everloot-home": "1" });
  expect(renderToStaticMarkup(await SignedInHome({}))).toBe("<p>The landing page</p>");
  // Storage trouble also falls back to the landing page.
  auth.getUser.mockResolvedValue(USER);
  auth.authQuery.mockRejectedValue(new Error("down"));
  expect(renderToStaticMarkup(await SignedInHome({}))).toBe("<p>The landing page</p>");
});

test("the account banner puts Ask and the active character first, with builds and updates below", async () => {
  const html = renderToStaticMarkup(await SignedInHome({})).replace(/&#x27;/g, "'");
  // The account banner and roster keep the name, status, switch and main character.
  expect(html).toContain("Go'el");
  expect(html).toContain("@thrall");
  expect(html).toContain("🔥 Raiding");
  expect(html).toMatch(/Playing<\/span><span class="[^"]*text-class-mage[^"]*">Jaina</);
  expect(html).toContain('aria-label="Switch character"');
  expect(html).toContain('bg-class-warrior');
  expect(html).toMatch(/>Thrall<\/span><span data-badge="neutral"[^>]*>Main</);
  expect(html).toContain('href="/changes"');
  expect(html).toContain("Loose fire");
  // The greeting, tool links and the active character's builds.
  expect(html).toContain("Hello, Go'el!");
  for (const href of ["/tools/talents", "/database/items", "/tools/auctions", "/upload"]) expect(html).toContain(`href="${href}"`);
  expect(html).toContain("Builds for <span");
  expect(html).toContain('aria-label="Builds for Jaina"');
  // The newest Forever entries, no Classic.
  expect(html).toContain("Latest from Forever");
  expect(html).toContain("Entry 0");
  expect(html).toMatch(/<a href="\/changes" class="[^"]*">Entry 0</);
  // A blue post links its page on Everloot, in blue; the build links the list.
  expect(html).toMatch(/<a href="\/changes\/us-2-entry-2" class="[^"]*text-blue-post[^"]*">Entry 2</);
  expect(html).not.toContain("forums.blizzard.com");
  expect(html).not.toContain("Entry 1<");
  expect(html).toContain("Entry 5");
  expect(html).not.toContain("Entry 6");
  // Never the BattleTag.
  expect(html).not.toContain("Thrall#1234");
});

test("account Home uses released art for the banner, roster, raid prep and tool links", async () => {
  const base = "https://assets.everloot.app/test";
  const screen = (name: string, mapId: number, kind: string) => ({ mapId, name, kind, heldBack: false,
    url: `${base}/${name}.webp`, width: 1200, small: { url: `${base}/${name}-small.webp`, width: 600 } });
  art.assets = {
    classes: new Map([["mage", { icon: `${base}/mage.webp` }], ["warrior", { icon: `${base}/warrior.webp` }]]),
    races: new Map([["orc", { male: `${base}/orc.webp` }]]),
    professions: new Map([["cooking", { icon: `${base}/cooking.webp` }]]), poi: new Map(),
    loadingScreens: new Map([[1, screen("kalimdor", 1, "continent")], [249, screen("onyxia", 249, "raid")]]),
  };
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  linked.characters = [armory({})];
  const html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).toContain('data-account-home="true"');
  expect(html).toContain(`${base}/kalimdor.webp`);
  expect(html).toContain(`${base}/onyxia.webp`);
  expect(html).toContain(`${base}/mage.webp`);
  expect(html).toContain(`${base}/orc.webp`);
  expect(html).toContain(`${base}/cooking.webp`);
  expect(html).toContain('href="/database/instances/249-onyxia-s-lair#attunement"');
  expect(html).toContain('href="/tools/gold-ledger"');
  expect(html.indexOf('aria-label="Your account"')).toBeLessThan(html.indexOf('id="your-characters"'));
  expect(html.indexOf('id="home-raid"')).toBeLessThan(html.indexOf('id="start-here"'));
});

test("two posts under one title on one day are one line in Latest from Forever and Since you last played", async () => {
  const av = (id: number, at: string) => ({
    id: `forum:${id}`, type: "post", game: "forever", at, title: "Alterac Valley Adjustments - November 25", url: `https://us.forums.blizzard.com/t/${id}`,
  });
  newer.entries = [av(91, "2026-10-25T23:04:00Z"), av(90, "2026-10-25T18:00:00Z")];
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  linked.characters = [armory({})];
  const html = renderToStaticMarkup(await SignedInHome({}));
  const latest = html.slice(html.indexOf('id="latest"'));
  expect(latest.match(/>Alterac Valley Adjustments - November 25</g)).toHaveLength(1);
  expect(latest).toContain("Entry 4");
  const at = html.indexOf('aria-labelledby="since-last-played"');
  const since = html.slice(at, html.indexOf("</section>", at));
  expect(since.match(/>Alterac Valley Adjustments - November 25</g)).toHaveLength(1);
});

test("disabled saved builds keeps Home useful without character or build navigation", async () => {
  vi.stubEnv("EVERLOOT_SAVED_BUILDS", "0");
  const html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).toContain("Hello, Go&#x27;el!");
  expect(html).toContain('aria-label="Ask anything"');
  expect(html).toContain("Latest from Forever");
  expect(html).not.toMatch(/href="\/me(?:"|\/)/);
  expect(html).not.toContain("Recent builds");
  expect(html).not.toContain('id="active-builds"');
  expect(html).not.toContain('name="character"');
  expect(auth.authQuery.mock.calls.some(([path]) => path.startsWith("saved_builds"))).toBe(false);
});

test("every PROFILES and SAVED_BUILDS combination: the profiles switch decides /home, saved builds only its build sections", async () => {
  for (const [profiles, savedBuilds] of [["0", "0"], ["0", "1"], ["1", "0"], ["1", "1"]]) {
    vi.stubEnv("EVERLOOT_PROFILES", profiles);
    vi.stubEnv("EVERLOOT_SAVED_BUILDS", savedBuilds);
    auth.getUser.mockClear();
    auth.authQuery.mockClear();
    if (profiles === "0") {
      await expect(SignedInHome({})).rejects.toThrow("NEXT_NOT_FOUND");
      expect(auth.getUser).not.toHaveBeenCalled();
      continue;
    }
    const html = renderToStaticMarkup(await SignedInHome({})).replace(/&#x27;/g, "'");
    expect(html).toContain("Hello, Go'el!");
    expect(html).toContain("@thrall");
    expect(html).toContain("🔥 Raiding");
    expect(html.includes("Recent builds"), `${profiles}/${savedBuilds}`).toBe(savedBuilds === "1");
    expect(/href="\/me(?:"|\/)/.test(html)).toBe(savedBuilds === "1");
    expect(auth.authQuery.mock.calls.some(([path]) => path.startsWith("saved_builds"))).toBe(savedBuilds === "1");
  }
});

test("the home behind a rewritten / is per user: rendered on every request, never indexed, no BattleTag or account id", async () => {
  expect(dynamic).toBe("force-dynamic");
  expect(metadata.robots).toEqual({ index: false, follow: false });
  // A legacy Battle.net session: the account name is the BattleTag.
  request.headers = new Headers({ "x-everloot-home": "1" });
  const html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).not.toContain(USER.id);
  expect(html).not.toContain("Thrall#1234");
});

test("the Ask box hands the question and the active character to Chat", async () => {
  const html = renderToStaticMarkup(await SignedInHome({}));
  const form = html.match(/<form[^>]*>.*?<\/form>/)![0];
  expect(form).toContain('action="/chat"');
  expect(form).toContain('method="get"');
  expect(form).toContain('name="q"');
  expect(form).toContain(`<input type="hidden" name="character" value="${JAINA}"/>`);
  // So the browser goes to /chat?q=<question>&character=<id>.
  const fields = new URLSearchParams({ q: "Best spec?", character: JAINA });
  expect(`/chat?${fields}`).toBe(`/chat?q=Best+spec%3F&character=${JAINA}`);
});

test("back from adding a Battle.net account that was already here: says so, once and only then", async () => {
  const added = (value: string) => ({ searchParams: Promise.resolve({ added: value }) });
  const notice = "You're already signed in as Go'el. To add a different Battle.net account, sign out at battle.net first, then try again.";
  const text = async (props?: object) => renderToStaticMarkup(await SignedInHome((props ?? {}) as never)).replace(/&#x27;/g, "'");
  request.cookies = { everloot_add_from: `99999999-0000-4000-8000-000000000000,${USER.id}` };
  expect(await text(added("bnet"))).toContain(notice);
  // Not after an email sign-in, not without the marker, not when a new account came back.
  expect(await text(added("email"))).not.toContain("already signed in");
  expect(await text()).not.toContain("already signed in");
  request.cookies = { everloot_add_from: "99999999-0000-4000-8000-000000000000" };
  expect(await text(added("bnet"))).not.toContain("already signed in");
  request.cookies = {};
  expect(await text(added("bnet"))).not.toContain("already signed in");
});

test("a new player: no handle, no character, the active character follows the main", async () => {
  profileRow = null;
  const html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).toContain("Hello, Thrall!");
  expect(html).toContain("Choose a handle");
  expect(html).not.toContain('name="character"');
  expect(html).toContain("bg-accent");
  profileRow = { handle: null, display_name: null, status_emoji: null, status_text: null, status_clears_at: null, public_profile: false,
    show_characters: true, show_builds: true, show_status: true, main_character_id: THRALL, active_character_id: null };
  expect(renderToStaticMarkup(await SignedInHome({}))).toContain(`name="character" value="${THRALL}"`);
});

test("characters first: the main character's card, then the alts, then builds; Latest from Forever after them", async () => {
  const html = renderToStaticMarkup(await SignedInHome({}));
  const centre = html.slice(html.indexOf('aria-label="Start"'), html.indexOf('aria-label="Latest from Forever"'));
  const section = centre.slice(centre.indexOf('aria-labelledby="your-characters"'), centre.indexOf('aria-label="Builds for Jaina"'));
  // The main character leads, as a card that opens its page, with its class, realm and saved-build count.
  expect(section.indexOf(`href="/me/characters/${THRALL}"`)).toBeLessThan(section.indexOf(`href="/me/characters/${JAINA}"`));
  expect(section).toContain("Warrior");
  expect(section).toContain("No saved builds");
  // Jaina is the alt, with her realm.
  const alts = section.slice(section.indexOf('aria-label="Alts"'));
  expect(alts).toContain("Jaina");
  expect(alts).toContain("Mage · Pioneer");
  expect(alts).not.toContain("Thrall");
  // The characters sit above the builds, and the left rail no longer repeats them.
  expect(centre.indexOf('id="your-characters"')).toBeLessThan(centre.indexOf('id="active-builds"'));
  expect(html.indexOf('id="your-characters"')).toBe(html.lastIndexOf('id="your-characters"'));
  expect(html).not.toContain("None yet");
});

test("with no main character the first character leads, unmarked", async () => {
  profileRow = { ...profileRow!, main_character_id: null, active_character_id: null };
  const html = renderToStaticMarkup(await SignedInHome({}));
  const section = html.slice(html.indexOf('aria-labelledby="your-characters"'));
  expect(section.indexOf(`href="/me/characters/${JAINA}"`)).toBeLessThan(section.indexOf(`href="/me/characters/${THRALL}"`));
  expect(html).not.toContain('data-badge="neutral"');
});

test("no characters and no builds: one card with the ways in, no empty rails and never None yet", async () => {
  auth.authQuery.mockImplementation(async (path: string) => (path.startsWith("user_profiles") ? [profileRow] : []));
  const html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).not.toContain("None yet");
  expect(html).not.toContain("Recent builds");
  expect(html).not.toContain('id="active-builds"');
  expect(html).not.toContain('aria-label="Alts"');
  const card = html.slice(html.indexOf('aria-labelledby="your-characters"'), html.indexOf("</section>", html.indexOf('aria-labelledby="your-characters"')));
  expect(card).toContain("Bring in your characters");
  // One action: install the addon, then connect the Desktop App on its existing page; adding by name stays a link.
  expect(card).toMatch(/<a href="\/addon" class="btn btn-primary[^"]*">Install addon \+ Connect</);
  expect(card).toContain('href="/desktop/connect"');
  expect(card).toContain('href="/me"');
  expect(card).not.toContain("Connect Battle.net");
  expect(card.match(/class="btn/g)).toHaveLength(1);
  // Latest from Forever still shows.
  expect(html).toContain("Latest from Forever");
  expect(html).toContain("Entry 0");
});

test("characters but no builds for the one being played: one link to plan a build, no empty builds section", async () => {
  auth.authQuery.mockImplementation(async (path: string) => {
    if (path.startsWith("user_profiles")) return [profileRow];
    if (path.startsWith("build_characters")) return [{ id: JAINA, name: "Jaina", class_slug: "mage", realm: null, note: null }];
    return [];
  });
  const html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).not.toContain("None yet");
  expect(html).not.toContain('id="active-builds"');
  expect(html).not.toContain("Recent builds");
  expect(html).toMatch(/<a href="\/tools\/talents\/mage" class="btn [^"]*">Plan a build for Jaina</);
  expect(html).not.toContain("Bring in your characters");
  expect(html).not.toContain('aria-label="Alts"');
});

const armory = (over: object) => ({
  region: "us", slug: "thrall-doomhammer", characterId: 1, name: "Thrall", surname: "Doomhammer", level: 60, rulesetId: 2, ruleset: "Normal",
  raceId: 2, race: "Orc", classId: 1, class: "Warrior", faction: "Horde", gender: null, guildSlug: null, guildName: null,
  lastLogin: "2026-10-17T08:00:00Z", equippedItemLevel: null, averageItemLevel: null, itemLevel: 62, gearScore: null, honorableKills: null,
  pvpRank: null, equipment: [], fetchedAt: "2026-10-20T00:00:00Z", checkedAt: "2026-10-20T00:00:00Z", addonSeen: null, ...over,
});
const GARROSH = armory({ slug: "garrosh-hellscream", characterId: 2, name: "Garrosh", surname: "Hellscream", level: 42, lastLogin: "2026-10-19T08:00:00Z", itemLevel: null });
const charactersSection = (html: string) => {
  const at = html.indexOf('aria-labelledby="your-characters"');
  return html.slice(at, html.indexOf("</section>", html.indexOf('aria-label="Alts"', at)));
};

test("linked characters lead: the main's sheet summary as the hero, then the other characters as alts", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  linked.characters = [GARROSH, armory({})];
  const html = renderToStaticMarkup(await SignedInHome({}));
  const section = charactersSection(html);
  const hero = section.slice(0, section.indexOf('aria-label="Alts"'));
  // Thrall is the main by name, so he leads over Garrosh, who played more recently.
  expect(hero).toContain('href="/armory/us/thrall-doomhammer"');
  expect(hero).toContain("Thrall Doomhammer");
  expect(hero).toContain("Level 60 Orc Warrior");
  expect(hero).toContain("Horde · US Normal");
  expect(hero).toMatch(/>Item level<\/dt><dd[^>]*>62</);
  expect(hero).toMatch(/data-badge="neutral"[^>]*>Main</);
  // The alts: the other linked character, and the added character no link covers. Thrall is not repeated.
  const alts = section.slice(section.indexOf('aria-label="Alts"'));
  expect(alts).toContain('href="/armory/us/garrosh-hellscream"');
  expect(alts).toContain("Level 42 Warrior");
  expect(alts).toContain(`href="/me/characters/${JAINA}"`);
  expect(section).not.toContain(`href="/me/characters/${THRALL}"`);
  // No gold without the owner's synced statistics.
  expect(section).not.toContain("gold");
});

test("with no main the most recently seen linked character leads, unmarked; links off shows none of them", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  profileRow = { ...profileRow!, main_character_id: null, active_character_id: null };
  linked.characters = [armory({}), GARROSH];
  let section = charactersSection(renderToStaticMarkup(await SignedInHome({})));
  expect(section.indexOf('href="/armory/us/garrosh-hellscream"')).toBeLessThan(section.indexOf('href="/armory/us/thrall-doomhammer"'));
  expect(section).not.toContain('data-badge="neutral"');
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "0");
  linked.goldFor = [];
  section = charactersSection(renderToStaticMarkup(await SignedInHome({})));
  expect(section).not.toContain("/armory/");
  expect(linked.goldFor).toEqual([]);
});

test("gold shows on the hero only from the owner's own synced statistics", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  linked.characters = [armory({}), GARROSH];
  linked.gold = new Map([["/armory/us/thrall-doomhammer", { 328: 1_234_500, 334: 500_000 }]]);
  const html = renderToStaticMarkup(await SignedInHome({}));
  const section = charactersSection(html);
  const hero = section.slice(0, section.indexOf('aria-label="Alts"'));
  expect(linked.goldFor).toEqual([USER.id]);
  expect(hero).toContain("Total gold acquired");
  expect(hero).toMatch(/123 gold 45 silver(?! \d)/);
  expect(hero).toContain("Most gold ever owned");
  expect(hero).toMatch(/(?<!\d)50 gold(?! \d)/);
  expect(hero).toContain("Only you see your gold.");
  expect(section.slice(section.indexOf('aria-label="Alts"'))).not.toContain("gold");
});

test("since you last played: the Forever blue posts after the hero's last login, and nothing without one", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  linked.characters = [armory({})];
  let html = renderToStaticMarkup(await SignedInHome({}));
  const at = html.indexOf('aria-labelledby="since-last-played"');
  expect(at).toBeGreaterThan(-1);
  const since = html.slice(at, html.indexOf("</section>", at));
  expect(since).toContain("Since you last played");
  expect(since).toContain('<time dateTime="2026-10-17T08:00:00Z">Oct 17, 2026</time>');
  // Entry 2 (10-18) and Entry 3 (10-17 10:00) are Forever blue posts after the login; Entry 0 is a build, Entry 1 Classic.
  expect(since).toMatch(/<a href="\/changes\/us-2-entry-2"[^>]*>Entry 2</);
  expect(since).toContain("Entry 3<");
  for (const other of ["Entry 0<", "Entry 1<", "Entry 4<"]) expect(since).not.toContain(other);
  // It sits after the characters and before the builds.
  expect(html.indexOf('id="your-characters"')).toBeLessThan(at);
  expect(at).toBeLessThan(html.indexOf('id="active-builds"'));
  linked.characters = [armory({ lastLogin: null })];
  html = renderToStaticMarkup(await SignedInHome({}));
  expect(html).not.toContain("since-last-played");
});

test("signed-in home exposes the same start jobs", async () => {
  const html = renderToStaticMarkup(await SignedInHome({}));
  const start = html.indexOf('aria-labelledby="start-here"');
  const block = html.slice(start, html.indexOf("</section>", start));
  expect(block.match(/<li /g)).toHaveLength(9);
  expect(block).toContain('href="/tools/talents"');
  expect(block).toContain('href="/classes"');
  expect(block).not.toContain("/classes/choose");
});
