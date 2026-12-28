import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import type { HomeFact, HomeLadder, HomeWeek } from "@/lib/home-live";
import type { CoverageSummary } from "@/lib/coverage-summary";
import type { ChangeEntry } from "@/lib/changes";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
// Each call of a kept read is recorded with its lifetime: Next lowers the page's own lifetime to the shortest it sees.
const kept = vi.hoisted(() => ({ calls: [] as { key: string; revalidate: unknown }[] }));
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T, key?: string[], opts?: { revalidate?: unknown }) =>
    ((...args: Parameters<T>) => { kept.calls.push({ key: (key ?? []).join(","), revalidate: opts?.revalidate }); return fn(...args); }) as T,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

const live = vi.hoisted(() => ({
  newest: null as HomeFact[] | null,
  ladder: null as HomeLadder | null | undefined,
  week: null as HomeWeek | null,
  coverage: null as CoverageSummary | null,
  timeline: undefined as ChangeEntry[] | undefined,
  timelineDown: false,
}));
vi.mock("@/lib/coverage-summary", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coverage-summary")>()),
  loadCoverageSummary: async () => live.coverage,
}));
vi.mock("@/lib/changes", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/changes")>();
  return { ...real, loadTimeline: async () => live.timeline ?? real.loadTimeline(), timelineDegraded: async () => live.timelineDown };
});
vi.mock("@/lib/home-live", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/home-live")>()),
  loadHomeNewest: async () => live.newest,
  loadHomeLadder: async () => live.ladder,
  loadHomeWeek: async () => live.week,
}));

import Home from "./page";
import { COLLECTING_LINE, RANKINGS } from "@/lib/rankings";

const NEWEST: HomeFact[] = [
  { kind: "item", id: 12587, name: "Eye of Rend", path: "/database/items/12587", publicAt: "2026-11-25T18:00:00.000Z", icon: "https://assets.test/icons/133146.webp", quality: "rare" },
  { kind: "npc", id: 448, name: "Hogger", path: "/database/npcs/448", publicAt: "2026-11-24T10:00:00.000Z" },
  { kind: "item", id: 2589, name: "Linen Cloth", path: "/database/items/2589", publicAt: "2026-11-23T10:00:00.000Z", estimated: true },
];
const LADDER: HomeLadder = {
  instance: { name: "The Deadmines", raid: false },
  rows: [
    { key: "a", rank: 1, guildName: "Merthy", realm: "Nightslayer", faction: "horde", killed: 8, bosses: 8 },
    { key: "b", rank: 2, guildName: "Second Wind", realm: "Doomhowl", faction: "alliance", killed: 6, bosses: 8 },
  ],
  total: 14,
  raidsOpen: false,
};
const WEEK: HomeWeek = {
  week: { start: "2026-11-23", current: true },
  classes: [
    { key: "WARRIOR", label: "Warrior", classToken: "WARRIOR", share: 0.25 },
    { key: "MAGE", label: "Mage", classToken: "MAGE", share: 0.15 },
  ],
  classHidden: true,
  movers: [{ def: RANKINGS[0], row: { key: "MAGE", label: "Mage", classToken: "MAGE", count: 30, share: 0.15, rank: 2, change: { dir: "up", by: 3 } }, href: "/census?class=MAGE" }],
};

const COVERAGE: CoverageSummary = { installs: 40, confirmed: 1200, waiting: 300, dataAsOf: "2026-11-27T10:00:00.000Z", build: "71139" };

beforeEach(() => {
  live.newest = NEWEST;
  live.ladder = LADDER;
  live.week = WEEK;
  live.coverage = COVERAGE;
  live.timeline = undefined;
  live.timelineDown = false;
  kept.calls = [];
});

const render = async () => renderToStaticMarkup(await Home());
const panel = (html: string, id: string) => {
  const start = html.indexOf(`aria-labelledby="${id}"`);
  return start < 0 ? "" : html.slice(start, html.indexOf("</section>", start));
};

test("the live panels come right after the hero, before Start here", async () => {
  const html = await render();
  for (const id of ["live-newest", "live-ladder", "live-week"]) {
    expect(html.indexOf(`aria-labelledby="${id}"`), id).toBeGreaterThan(html.indexOf('id="hero-title"'));
    expect(html.indexOf(`aria-labelledby="${id}"`), id).toBeLessThan(html.indexOf('aria-labelledby="start-here"'));
  }
});

test("newly confirmed lists the newest facts with their link, date, and an item's icon and quality colour", async () => {
  const block = panel(await render(), "live-newest");
  expect(block).toContain("Newly confirmed");
  expect(block).toMatch(/<a href="\/database\/items\/12587" class="[^"]*text-q-rare[^"]*">Eye of Rend<\/a>/);
  expect(block).toMatch(/<img src="https:\/\/assets\.test\/icons\/133146\.webp"[^>]*border-q-rare/);
  expect(block).toContain('href="/database/npcs/448"');
  expect(block).toContain("NPC");
  expect(block).toContain('dateTime="2026-11-25T18:00:00.000Z"');
  // QA round 15: the site's day form, with the ISO time kept in dateTime.
  expect(block).toMatch(/dateTime="2026-11-25T18:00:00.000Z"[^>]*>Nov 25, 2026</);
  // An item without an icon from the files keeps its name, as a plain link.
  expect(block).toContain(">Linen Cloth</a>");
  expect(block).toContain('href="/database/recent"');
});

test("the guild ladder shows the newest ladder's top rows, linked to each guild", async () => {
  const block = panel(await render(), "live-ladder");
  expect(block).toContain("Guild ladder");
  expect(block).toContain("The Deadmines");
  expect(block).toContain('href="/guilds/nightslayer/merthy"');
  expect(block).toContain(">8/8<");
  expect(block).toContain('href="/rankings#guilds"');
  // The panel says how it counts, which is not how the Rankings board does.
  expect(block).toContain("A kill counts when two members&#x27; addons report it; the Rankings board counts linked characters instead.");
});

test("while no guild is on the ladder, its panel is left out and the other two keep their place", async () => {
  for (const raidsOpen of [false, true]) {
    live.ladder = { instance: null, rows: [], total: 0, raidsOpen };
    const html = await render();
    expect(html).not.toContain('aria-labelledby="live-ladder"');
    expect(html).toContain('aria-labelledby="live-newest"');
    expect(html).toContain('aria-labelledby="live-week"');
  }
});

test("with the guild pages off, there is no ladder panel at all", async () => {
  live.ladder = undefined;
  const html = await render();
  expect(html).not.toContain('aria-labelledby="live-ladder"');
  expect(html).toContain('aria-labelledby="live-newest"');
  expect(html).toContain('aria-labelledby="live-week"');
});

test("this week draws the class shares as one stacked bar, lists them, and names the top movers", async () => {
  const block = panel(await render(), "live-week");
  expect(block).toContain("This week");
  expect(block).toMatch(/class="[^"]*bg-class-warrior[^"]*" style="width:25%"/);
  expect(block).toMatch(/class="[^"]*bg-class-mage[^"]*" style="width:15%"/);
  expect(block).toContain("Warrior");
  expect(block).toContain("25%");
  expect(block).toContain('href="/census?class=MAGE"');
  expect(block).toContain('href="/rankings"');
});

test("a week still under the census thresholds says so instead of drawing a bar", async () => {
  live.week = { week: { start: "2026-11-23", current: true }, classes: [], classHidden: true, movers: null };
  const block = panel(await render(), "live-week");
  expect(block).toContain(COLLECTING_LINE);
  expect(block).not.toMatch(/bg-class-/);
});

test.each(["newest", "ladder", "week"] as const)("when the %s read fails, only that panel says so; the others still show", async (which) => {
  live[which] = null;
  const html = await render();
  const blocks = { newest: panel(html, "live-newest"), ladder: panel(html, "live-ladder"), week: panel(html, "live-week") };
  expect(blocks[which]).toContain("could not be read just now");
  for (const other of (["newest", "ladder", "week"] as const).filter((k) => k !== which)) {
    expect(blocks[other], other).not.toContain("could not be read just now");
  }
  if (which !== "newest") expect(blocks.newest).toContain("Eye of Rend");
  if (which !== "ladder") expect(blocks.ladder).toContain("Merthy");
  if (which !== "week") expect(blocks.week).toContain("bg-class-warrior");
});

test("the live panels link no armory page: the landing page carries an ad slot", async () => {
  const html = await render();
  const live = ["live-newest", "live-ladder", "live-week"].map((id) => panel(html, id)).join("");
  expect(live).not.toMatch(/href="\/(armory|characters|players|blizzard-auctions)/);
});

// The build renders "/" with no storage settings, and that render is the page served until it goes stale; a failed
// read on a fresh instance is the same. Either must go stale within seconds, not the page's five minutes.
const DEGRADED_TAG = /<meta name="everloot-degraded" content="1"\/>/;
const shortened = () => kept.calls.filter((c) => typeof c.revalidate === "number" && c.revalidate < 60);

test("a render with every read healthy keeps the page's five minutes and carries no degraded marker", async () => {
  const html = await render();
  expect(html).not.toMatch(DEGRADED_TAG);
  expect(shortened()).toEqual([]);
});

test.each(["newest", "ladder", "week", "coverage"] as const)("when the %s read fails, the render is marked degraded and kept only seconds", async (which) => {
  live[which] = null;
  const html = await render();
  expect(html).toMatch(DEGRADED_TAG);
  expect(shortened()).toHaveLength(1);
  expect(shortened()[0].revalidate).toBeLessThanOrEqual(15);
});

test("drawn from the bundled posts (no blue store, as on the build), the render is marked degraded and kept only seconds", async () => {
  live.timelineDown = true;
  expect(await render()).toMatch(DEGRADED_TAG);
  expect(shortened()).toHaveLength(1);
});

test("with the guild pages off, the missing ladder is not a failure", async () => {
  live.ladder = undefined;
  const html = await render();
  expect(html).not.toMatch(DEGRADED_TAG);
  expect(shortened()).toEqual([]);
});

const post = (id: string, at: string, title: string, extra: Partial<ChangeEntry> = {}): ChangeEntry =>
  ({ id, type: "post", game: "forever", at, title, url: `https://us.forums.blizzard.com/en/wow/t/x/${id}`, source: "forum", region: "us", topicId: Number(id.replace(/\D/g, "")), ...extra }) as ChangeEntry;

test("what's new shows two posts with the same title on the same day as one row, linked to the newer, saying 2 posts", async () => {
  live.timeline = [
    post("forum:31066214", "2026-11-25T21:00:00.000Z", "Alterac Valley Adjustments - November 25"),
    post("forum:31062986", "2026-11-25T18:00:00.000Z", "Alterac Valley Adjustments - November 25"),
    post("forum:31000001", "2026-11-24T18:00:00.000Z", "Hotfixes - November 24"),
  ];
  const html = await render();
  const start = html.indexOf('id="whats-new"');
  const block = html.slice(start, html.indexOf("</section>", start));
  expect(block.match(/Alterac Valley Adjustments - November 25/g)).toHaveLength(1);
  expect(block).toContain('href="/changes/us-31066214');
  expect(block).not.toContain("us-31062986");
  expect(block).toMatch(/Alterac Valley Adjustments - November 25<\/a>(?:<[^>]*>)*\s*·\s*2 posts/);
  // A title on its own day keeps its own row, with no count.
  expect(block).toContain("Hotfixes - November 24");
  expect(block).not.toMatch(/1 posts?/);
});

test("what's new counts posts the way /changes folds them: a twin on the other forum is no extra post", async () => {
  const { buildTimeline, groupAnnouncements } = await import("@/lib/changes");
  const reply = (id: string, region: "us" | "eu", n: number, postedAt: string, excerpt: string) => ({
    id, source: "forum", region, url: `https://${region}.forums.blizzard.com/en/wow/t/h/${n}`, title: "WoW: Forever Hotfixes - November 25, 2026",
    author: "Kaivax", postedAt, category: "WoW: Forever", game: "forever", kind: "hotfix", excerpt, topicId: region === "us" ? 2403040 : 639885, postNumber: n,
  });
  live.timeline = groupAnnouncements(buildTimeline([
    reply("forum:30863849", "us", 8, "2026-11-12T00:48:47.000Z", "November 11, 2026 Classes Druid Feral Rend and Tear now works on Pounce Bleed."),
    reply("forum:eu:6495278", "eu", 7, "2026-11-12T00:50:13.000Z", "November 11, 2026 Classes Druid Feral Rend and Tear now works on Pounce Bleed."),
    reply("forum:30863846", "us", 7, "2026-11-12T00:48:41.000Z", "We’ve temporarily removed Auction House changes from yesterday’s update, as they will go live with scheduled weekly maintenance on November 17."),
    reply("forum:eu:6495276", "eu", 6, "2026-11-12T00:49:22.000Z", "We’ve temporarily removed Auction House changes from yesterday’s update, as they will go live with scheduled weekly maintenance on 18 November."),
  ], []));
  const html = await render();
  const start = html.indexOf('id="whats-new"');
  const block = html.slice(start, html.indexOf("</section>", start));
  expect(block.match(/Hotfixes - November 11, 2026/g)).toHaveLength(1);
  expect(block).toMatch(/Hotfixes - November 11, 2026<\/a>(?:<[^>]*>)*\s*·\s*2 posts/);
});

test("round 5 copy: the panel notes say what each counts, the week names its window against /census, and no pending line", async () => {
  const html = await render();
  expect(panel(html, "live-ladder")).toContain("A kill counts when two members&#x27; addons report it; the Rankings board counts linked characters instead.");
  expect(panel(html, "live-ladder")).not.toContain("From kills two members");
  expect(panel(html, "live-newest")).toContain("Just confirmed by three installs.");
  const week = panel(html, "live-week");
  expect(week).toContain("So far this week, from Nov 23, 2026.");
  expect(week).toContain("The census page counts the last 7 days, so its shares can differ.");
  expect(html).not.toContain("Live-client verification is pending.");
});

test("#2340 AC-5: the page names the hide counter its guild ladder was read under", async () => {
  const stamp = async () => /<meta name="everloot-hide-revision" content="([^"]*)"/.exec(await render())?.[1];
  live.ladder = { ...live.ladder!, hideRevision: "41" } as typeof live.ladder;
  expect(await stamp()).toBe("41");
  live.ladder = { ...live.ladder!, hideRevision: null } as typeof live.ladder;
  expect(await stamp()).toBe("unknown");
  live.ladder = null;
  expect(await stamp()).toBe("unknown");
  live.ladder = undefined;
  expect(await stamp()).toBe("none");
});
