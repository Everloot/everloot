import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { ChangeEntry } from "@/lib/changes";

const timeline = vi.hoisted((): { entries: ChangeEntry[] } => ({ entries: [] }));
const itemNames = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/shown-item-names", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/shown-item-names")>(),
  loadShownNames: itemNames.load,
}));
itemNames.load.mockResolvedValue({ agreed: new Map(), matched: null });
const spellNames = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/shown-spell-names", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/shown-spell-names")>(),
  loadShownSpellNames: spellNames.load,
}));
// The committed records, plus any a test adds for a build that has no committed record yet.
const published = vi.hoisted((): { list: unknown[] } => ({ list: [] }));
vi.mock("@/lib/talents/freshness-records", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/talents/freshness-records")>();
  published.list = [...real.PUBLISHED_CHANGES];
  return { ...real, PUBLISHED_CHANGES: published.list };
});
vi.mock("@/lib/changes", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/changes")>();
  // The real loadTimeline groups the bundled posts; the fixtures go through the same grouping.
  return { ...real, loadTimeline: () => real.groupAnnouncements(timeline.entries) };
});
vi.mock("next/link", () => ({
  default: ({ href, children, className, ...rest }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className} {...rest}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

import ChangesPage, { generateMetadata } from "./page";
import ChangeList from "./change-list";
import { GET } from "./feed.xml/route";

const entries: ChangeEntry[] = [
  { id: "build:b", type: "build", game: "forever", at: "2026-10-17T06:00:00.000Z", title: "WoW: Forever build 1.60.1.70460", url: null, version: "1.60.1.70460", diffUrl: null },
  {
    id: "forum:1", type: "post", game: "forever", at: "2026-10-16T22:00:00.000Z", title: "Synthetic beta notice <b>", url: "https://us.forums.blizzard.com/en/wow/t/x/1",
    author: "Linxy", role: "Community Manager", category: "WoW: Forever Beta Discussion", source: "forum", region: "us", excerpt: "A short excerpt. Second sentence.",
  },
  { id: "forum:eu:2", type: "hotfix", game: "forever", at: "2026-10-16T18:00:00.000Z", title: "WoW: Forever Hotfixes", url: "https://eu.forums.blizzard.com/en/wow/t/y/2", author: "Kaivax", role: "Community Manager", category: "WoW: Forever", source: "forum", region: "eu", excerpt: "Fixed a thing." },
  { id: "forum:3", type: "post", game: "classic", at: "2026-10-15T18:00:00.000Z", title: "Classic realm move", url: "https://us.forums.blizzard.com/en/wow/t/z/3", author: "Fwoibles", role: "WoW Developer", category: "WoW Classic", source: "forum", region: "us", excerpt: "Moving." },
  { id: "build:c", type: "build", game: "forever", at: "2026-09-01T06:00:00.000Z", title: "WoW: Forever build 1.60.1.70450", url: null, version: "1.60.1.70450", diffUrl: "https://everloot.app/changes/diff/70450" },
];
timeline.entries = entries;

const page = async (params: Record<string, string> = {}) =>
  renderToStaticMarkup(await ChangesPage({ searchParams: Promise.resolve(params) }));
const rows = (html: string) => (html.match(/data-change-row/g) ?? []).length;

const manualRow: ChangeEntry = { id: "manual:fixture", source: "manual", type: "post", game: "retail", at: "2026-10-23T00:00:00.000Z", title: "Retail source fixture", summary: "Everloot summary fixture.", url: "https://us.forums.blizzard.com/en/wow/t/example/123/4" };
test("compact ChangeList manual rows show Everloot summary and clickable original with a plain Post label", () => {
  const html = renderToStaticMarkup(<ChangeList entries={[manualRow]} types />);
  expect(html).toContain("Summary by Everloot");
  expect(html).toContain(manualRow.summary);
  expect(html).toContain(`href="${manualRow.url}"`);
  expect(html).toContain("Original source");
  expect(html).not.toContain("Blue post");
  expect(html).not.toContain("/changes/manual");
  expect(html).toContain('dateTime="2026-10-23"');
});
test("manual retail rows link the original from the title, say Everloot wrote the summary, and keep day precision", async () => {
  timeline.entries = [...entries, manualRow];
  const html = await page({ game: "retail" });
  const original = /<a href="([^"]+)"[^>]*>Retail source fixture<\/a>/.exec(html);
  expect(original?.[1]).toBe(manualRow.url);
  expect(html).toMatch(/data-source-chip[^>]*><span data-badge="neutral"[^>]*>Everloot<\/span>/);
  expect(html).toContain("Summary by Everloot; the title links the original source. Everloot summary fixture.");
  expect(html).toContain('dateTime="2026-10-23"');
  expect(html).toContain('"datePublished":"2026-10-23"');
  expect(html).not.toContain("2026-10-23T00:00");
  expect(html).not.toContain(">Blue post</span>");
  expect(html).not.toContain("/changes/manual");
});
test("retail/all include manual rows while default and Forever RSS stay isolated", async () => {
  timeline.entries = [...entries, manualRow];
  expect(await page()).not.toContain(manualRow.title);
  expect(await page({ game: "all" })).toContain(manualRow.title);
  expect(await page({ game: "retail" })).toContain(manualRow.title);
  expect(await (await GET()).text()).not.toContain(manualRow.title);
});

afterEach(() => {
  timeline.entries = entries;
  itemNames.load.mockReset().mockResolvedValue({ agreed: new Map(), matched: null });
  vi.useRealTimers();
});

test("a compact title and a sidebar with the latest build, recent hotfix count and news links", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T00:00:00.000Z"));
  timeline.entries = [
    ...entries,
    { ...entries[2], id: "forum:old", title: "Older hotfix", at: "2026-10-12T23:59:00.000Z" },
    { ...entries[2], id: "forum:classic", title: "Classic hotfix", game: "classic" },
  ];
  const html = await page();
  expect(html).toMatch(/<h1[^>]*>Changes<\/h1>/);
  expect(html).toContain("Blue posts, hotfixes and new game builds, newest first.");
  expect(html).toContain("Latest build: WoW: Forever 1.60.1.70460, first seen by Everloot on Oct 17, 2026.");
  expect(html).toMatch(/<aside data-change-rail[\s\S]*?Hotfix entries in the last 7 days<\/dt><dd[^>]*><span[^>]*>1<\/span><\/dd>/);
  expect(html.indexOf("data-change-rail")).toBeLessThan(html.indexOf("data-change-feed"));
  expect(html.match(/Latest build: WoW: Forever/g)).toHaveLength(1);
  expect(await page({ show: "hotfixes" })).toMatch(/data-filter-sheet-panel[^>]*>[\s\S]*?<div class="w-full lg:hidden"><div data-active-filters/);
  expect(await page({ show: "posts" })).toMatch(/Hotfix entries in the last 7 days<\/dt><dd[^>]*><span[^>]*>1<\/span><\/dd>/);
  expect(html).toMatch(/<a href="\/database\/recent"[^>]*>New public facts<\/a>/);
  expect(html).toMatch(/<a href="\/changes\/feed.xml"[^>]*>RSS<\/a>/);
  // Everloot's own write-ups are one click away.
  expect(html).toMatch(/<a href="\/news"[^>]*>Everloot news<\/a>/);
  expect(html).toContain('role="search"');
  expect(html).toContain("data-filter-bar");
  const lower = html.toLowerCase();
  for (const gone of ["robots rules", "data policy", "where these come from", "data-page-banner", 'aria-label="breadcrumb"']) expect(lower).not.toContain(gone);
  for (const word of ["sponsor", "advert", "premium", "subscribe", "buy now"]) expect(lower).not.toContain(word);
});

const cards = (html: string) => [...html.matchAll(/<li [^>]*data-card[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);

test("day groups contain title-first cards with a byline, source and excerpt, newest first", async () => {
  const html = await page();
  expect(html).toContain("data-change-feed");
  expect(html).not.toContain("<table");
  expect(rows(html)).toBe(4);
  expect(html.indexOf("data-build-row")).toBeLessThan(html.indexOf(">Synthetic beta notice"));
  expect(html).toMatch(/<time dateTime="2026-10-16"[^>]*>Oct 16, 2026<\/time>/);
  expect(html).toMatch(/<span data-type="true"><span data-badge="neutral"[^>]*>Blue post<\/span><\/span>/);
  expect(html).toMatch(/<span data-type="true"><span data-badge="neutral"[^>]*>Hotfix<\/span><\/span>/);
  expect(html).toMatch(/<a href="\/changes\/us-1-synthetic-beta-notice-b"[^>]*>Synthetic beta notice &lt;b&gt;<\/a>/);
  expect(html).toContain('href="/changes/eu-2-wow-forever-hotfixes"');
  // The original is one click further, on the post's page.
  expect(html).not.toContain("forums.blizzard.com");
  expect(html).toContain('<p data-excerpt="true" class="text-cell text-fg">A short excerpt. Second sentence.</p>');
  expect(html).toMatch(/data-poster[^>]*>Linxy<\/span>[\s\S]*?>Community Manager<\/span>[\s\S]*?>US forum<\/span>/);
  expect(html).toMatch(/data-poster[^>]*>Kaivax<\/span>[\s\S]*?>Community Manager<\/span>[\s\S]*?>EU forum<\/span>/);
  expect(html).not.toContain("Classic realm move");
  // The title is each card's only link.
  for (const card of cards(html)) expect(card.match(/<a /g)?.length ?? 0).toBeLessThanOrEqual(1);
});
test("adjacent entries on the same day share one date heading", async () => {
  for (const sort of [undefined, "date"]) {
    const html = await page(sort ? { sort } : {});
    expect(html.match(/data-change-day=/g)).toHaveLength(3);
    expect(html.match(/dateTime="2026-10-16"/g)).toHaveLength(1);
  }
  const posts = await page({ show: "posts" });
  expect(posts).toContain("Blue posts</span>");
  expect(posts).not.toContain("data-type");
});
test("sorting by title keeps the requested order when a day recurs", async () => {
  timeline.entries = [
    { ...entries[1], title: "Alpha" },
    { ...entries[2], title: "Charlie" },
    { ...entries[3], title: "Bravo" },
  ];
  const html = await page({ game: "all", sort: "title" });
  expect([...html.matchAll(/data-change-day="([^"]+)"/g)].map((m) => m[1])).toEqual([
    "2026-10-16", "2026-10-15", "2026-10-16",
  ]);
  expect(cards(html).map((card) => /<h3[^>]*><a [^>]*>([^<]+)/.exec(card)?.[1])).toEqual(["Alpha", "Bravo", "Charlie"]);
});
test("pages keep the sort: newest first by default, oldest first on request", async () => {
  const firstTitle = (html: string) => /<h3[^>]*><a href="\/changes\/[^"]+"[^>]*>([^<]+)<\/a>/.exec(html)![1];
  timeline.entries = Array.from({ length: 120 }, (_, i) => ({ ...entries[1], id: `forum:${5000 + i}`, title: `Post ${i}`, at: new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString() }));
  for (const [params, first] of [[{}, "Post 119"], [{ page: "2" }, "Post 69"], [{ sort: "-date", page: "2" }, "Post 69"], [{ sort: "date" }, "Post 0"], [{ sort: "date", page: "2" }, "Post 50"]] as const) {
    expect(firstTitle(await page(params))).toBe(first);
  }
});
test("cards are in the order of the day they show: a reply after midnight UTC sits with the day its title names", async () => {
  const titles = (html: string) => [...html.matchAll(/<h3[^>]*><a href="\/changes\/[^"]+"[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
  const post = (id: number, at: string, title: string): ChangeEntry => ({ ...entries[1], id: `forum:${id}`, at, title, url: `https://us.forums.blizzard.com/en/wow/t/x/${id}` });
  timeline.entries = [
    post(30863849, "2026-11-12T00:48:47.076Z", "WoW: Forever Hotfixes - November 11, 2026"),
    post(30863700, "2026-11-12T00:30:00.000Z", "Share your screenshots"),
    post(30860000, "2026-11-11T20:00:00.000Z", "Realm restarts"),
  ];
  try {
    expect(titles(await page())).toEqual(["Share your screenshots", "WoW: Forever Hotfixes - November 11, 2026", "Realm restarts"]);
    expect(titles(await page({ sort: "date" }))).toEqual(["Realm restarts", "WoW: Forever Hotfixes - November 11, 2026", "Share your screenshots"]);
  } finally {
    timeline.entries = entries;
  }
});
test("markup in a title is escaped, not rendered", async () => {
  const html = await page();
  expect(html).toContain("Synthetic beta notice &lt;b&gt;");
  expect(html).not.toContain("<b>");
});

test("builds say they were first seen by Everloot, link the diff from the title when there is one, and print no empty field when there is not", async () => {
  const html = await page({ show: "builds" });
  expect(rows(html)).toBe(2);
  expect(html).toMatch(/First seen by Everloot <time dateTime="2026-10-17T06:00:00.000Z"[^>]*>06:00 UTC<\/time>/);
  expect(html).not.toContain("not published yet");
  expect(html).toMatch(/<a href="https:\/\/everloot.app\/changes\/diff\/70450"[^>]*>WoW: Forever build <span class="font-mono tabular-nums">1.60.1.70450<\/span>[\s\S]*?View diff<\/span><\/a>/);
  expect(html).not.toContain("Synthetic beta notice");
  expect(html).not.toContain("data-byline");
});
test("the type filter narrows the list, is lit, and unknown values fall back to everything", async () => {
  const hotfixes = await page({ show: "hotfixes" });
  expect(rows(hotfixes)).toBe(1);
  expect(hotfixes).toContain("WoW: Forever Hotfixes");
  expect(hotfixes).toContain("Type: <span");
  expect(hotfixes).toMatch(/data-active-filters[\s\S]*?href="\/changes"[^>]*><span[^>]*>Hotfixes/);
  expect(hotfixes).toContain('href="/changes"');
  const posts = await page({ show: "posts" });
  expect(posts).toContain("Synthetic beta notice");
  expect(posts).not.toContain("WoW: Forever Hotfixes");
  expect(rows(await page({ show: "nonsense" }))).toBe(4);
});

test("Classic is added only when asked for, and every filter link keeps the others", async () => {
  const both = await page({ game: "all", show: "posts" });
  expect(both).toContain("Classic realm move");
  expect(both).toContain('href="/changes?show=posts"');
  expect(rows(await page({ game: "classic" }))).toBe(1);
  expect(await page({ show: "posts" })).toContain('href="/changes?show=posts&amp;game=all"');
  expect(await page({ show: "posts", region: "us" })).toContain('href="/changes?show=posts&amp;region=us&amp;author=Linxy"');
});

test("region and author narrow to forum posts from that forum or that person", async () => {
  const eu = await page({ region: "eu" });
  expect(rows(eu)).toBe(1);
  expect(eu).toContain("WoW: Forever Hotfixes");
  expect(rows(await page({ region: "mars" }))).toBe(4);
  const linxy = await page({ author: "Linxy" });
  expect(rows(linxy)).toBe(1);
  expect(linxy).toContain("Author: <span");
});

test("the date presets count back from today", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T00:00:00.000Z"));
  expect(rows(await page({ days: "7" }))).toBe(3);
  expect(rows(await page({ days: "90" }))).toBe(4);
  expect(rows(await page({ days: "5" }))).toBe(4);
});

test("the search box matches title, excerpt and author, and keeps the other filters as hidden fields", async () => {
  expect(rows(await page({ q: "excerpt" }))).toBe(1);
  expect(rows(await page({ q: "kaivax" }))).toBe(1);
  const html = await page({ q: "1.60.1", show: "builds" });
  expect(rows(html)).toBe(2);
  expect(html).toContain('<input type="hidden" name="show" value="builds"/>');
  expect(html).toContain('value="1.60.1"');
});

test("sorting is a menu of links above the feed, and a malformed sort or page is a 404", async () => {
  const plain = await page();
  expect(plain).toContain('data-filter="sort"');
  expect(plain).toContain('href="/changes?sort=title"');
  expect(plain).toContain('href="/changes?sort=date"');
  const html = await page({ sort: "title" });
  expect(html).toContain("Sort: <span");
  expect(html.indexOf(">Synthetic beta notice")).toBeLessThan(html.indexOf("data-build-row"));
  // Newest first is the reset choice: the plain address.
  expect(html).toContain('href="/changes"');
  await expect(page({ sort: "nope" })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page({ page: "0" })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page({ page: "2" })).rejects.toThrow("NEXT_NOT_FOUND");
  for (const params of [{ sort: "bogus" }, { page: "0" }, { page: "2" }]) {
    expect(await generateMetadata({ searchParams: Promise.resolve(params) })).toMatchObject({ title: "Page not found" });
  }
  expect(await generateMetadata({ searchParams: Promise.resolve({}) })).toMatchObject({ title: "WoW Forever Patch Notes and Blizzard Posts" });
});
test("more than a page of entries pages at 50 with a numbered pager", async () => {
  timeline.entries = Array.from({ length: 120 }, (_, i) => ({ ...entries[1], id: `forum:p${i}`, title: `Post ${i}`, at: new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString() }));
  const first = await page();
  expect(rows(first)).toBe(50);
  expect(first).toContain("1–50");
  expect(first).toContain('href="/changes?page=2"');
  expect(rows(await page({ page: "3" }))).toBe(20);
});

test("empty states: nothing recorded at all, or no match with the filters as removable chips", async () => {
  timeline.entries = [];
  const none = await page();
  expect(none).toContain("Nothing recorded yet.");
  expect(none).not.toContain("data-result-strip");
  timeline.entries = entries;
  const nomatch = await page({ show: "hotfixes", region: "us" });
  expect(nomatch).toContain("No entries match these filters.");
  expect(nomatch).toContain('href="/changes?region=us"');
  expect(nomatch).toContain('href="/changes?show=hotfixes"');
  expect(nomatch).toContain("Clear 2 filters");
});

test("the RSS feed is Forever only, is RSS, and links each post's page on Everloot with the original kept in the item", async () => {
  const response = await GET();
  expect(response.headers.get("content-type")).toContain("application/rss+xml");
  const xml = await response.text();
  expect(xml).toContain("<rss version=\"2.0\"");
  expect(xml).toContain("<link>https://everloot.app/changes/us-1-synthetic-beta-notice-b</link>");
  expect(xml).toContain("Original: https://us.forums.blizzard.com/en/wow/t/x/1</description>");
  expect(xml).toContain("<link>https://everloot.app/changes/eu-2-wow-forever-hotfixes</link>");
  expect(xml).not.toContain("Classic realm move");
  expect((xml.match(/<item>/g) ?? []).length).toBe(4);
});

test("posts and hotfixes lead with a neutral title, and blue text marks the Blizzard byline", async () => {
  const html = await page();
  const card = (text: string) => cards(html).find((c) => c.includes(text))!;
  for (const text of ["Synthetic beta notice", "WoW: Forever Hotfixes"]) {
    expect(card(text)).toContain('data-blue-post=""');
    expect(card(text)).not.toContain("border-l-blue-post");
    expect(card(text)).toMatch(/<h3[^>]*><a href="\/changes\/[^"]+" class="[^"]*text-fg[^"]*">/);
  }
});
test("a build has no page of its own: without a diff its title is plain text", async () => {
  const html = await page({ show: "builds" });
  expect(html).not.toMatch(/href="\/changes\/build/);
  expect(html).toMatch(/<h3[^>]*>WoW: Forever build <span class="font-mono tabular-nums">1.60.1.70460<\/span><\/h3>/);
});
// One announcement on both forums, and twice on the US forum (two threads), as on 2026-10-20.
const raid = "World of Warcraft: Forever Raid Overview—Locations, Raid Sizes, and Attunement";
const copy = (id: string, region: "us" | "eu", topicId: number, at: string, over: Partial<ChangeEntry> = {}): ChangeEntry => ({
  id, type: "post", game: "forever", at, title: raid, url: `https://${region}.forums.blizzard.com/en/wow/t/raid/${topicId}`, author: "Blizzard Entertainment",
  role: "Blizzard News", category: "WoW: Forever General Discussion", source: "forum", region, excerpt: "Raids unlock on December 9.", topicId, postNumber: 1, startedThread: true, ...over,
});
const announcement = [
  copy("forum:eu:6443510", "eu", 636735, "2026-10-20T19:00:16.744Z", { author: "Euro CM" }),
  copy("forum:30552119", "us", 2387821, "2026-10-20T19:00:16.705Z"),
  copy("forum:30552118", "us", 2387820, "2026-10-20T19:00:15.102Z"),
  copy("forum:eu:6443635", "eu", 636749, "2026-10-20T20:31:37.175Z", { title: "Heads Up -- WoW Forever Stress Test on 21 October", author: "Kaivax" }),
  copy("forum:30553354", "us", 2387920, "2026-10-20T20:30:35.322Z", { title: "Heads Up -- WoW Forever Stress Test on October 21", author: "Kaivax" }),
];

test("an announcement posted on both forums is one row, linking the US copy, with every forum it was posted on", async () => {
  timeline.entries = [...entries, ...announcement];
  const html = await page();
  expect(rows(html)).toBe(4 + 2);
  const tableRows = cards(html);
  expect(tableRows.filter((r) => r.includes("Raid Overview—Locations"))).toHaveLength(1);
  expect(tableRows.filter((r) => /Stress Test on (21 October|October 21)/.test(r)).map((r) => /Stress Test on (21 October|October 21)/.exec(r)![1])).toEqual(["October 21"]);
  expect(html).toContain('href="/changes/us-30552118-world-of-warcraft-forever-raid-overview-locations-raid-sizes-and-attunement"');
  expect(html).not.toContain("us-30552119");
  expect(html).not.toContain("eu-6443510");
  expect(tableRows.find((r) => r.includes("Raid Overview"))).toMatch(/data-source-chip[^>]*><span data-badge="neutral"[^>]*>US · EU forum<\/span>/);
  // A post on one forum still says just that forum.
  expect(tableRows.find((r) => r.includes("Synthetic beta notice"))).toMatch(/data-source-chip[^>]*><span data-badge="neutral"[^>]*>US forum<\/span>/);
});

test("filters and counts count announcements; the region filter finds one posted in that region", async () => {
  timeline.entries = [...entries, ...announcement];
  const eu = await page({ region: "eu" });
  // The EU hotfix and both announcements, each shown by its US copy.
  expect(rows(eu)).toBe(3);
  expect(eu).toContain('href="/changes/us-30552118-');
  expect(eu).toContain("US · EU forum");
  expect(rows(await page({ region: "us" }))).toBe(3);
  const html = await page();
  const count = (label: string) => new RegExp(`>${label}</span><span class="tabular-nums text-muted">(\\d+)<`).exec(html)?.[1];
  expect(count("EU forum")).toBe("3");
  expect(count("US forum")).toBe("3");
  expect(count("Blue posts")).toBe("3");
  expect(html).toContain("Changes, WoW: Forever: 6");
  // The author of the EU copy finds the announcement too, counted once.
  expect(rows(await page({ author: "Euro CM" }))).toBe(1);
  expect(count("Euro CM")).toBe("1");
  expect(count("Kaivax")).toBe("2");
  // The search reads every copy's wording.
  expect(rows(await page({ q: "on 21 October" }))).toBe(1);
});

test("the RSS feed has one item per announcement, linking the US copy's page", async () => {
  timeline.entries = [...entries, ...announcement];
  const xml = await (await GET()).text();
  expect((xml.match(/<item>/g) ?? []).length).toBe(4 + 2);
  expect(xml.match(/<title>Blue post: World of Warcraft: Forever Raid Overview/g)).toHaveLength(1);
  expect(xml).toContain("<link>https://everloot.app/changes/us-30552118-world-of-warcraft-forever-raid-overview-locations-raid-sizes-and-attunement</link>");
  expect(xml).not.toContain("eu-6443635");
});

test("with the game art, a spell a post names gets its icon, its tooltip and a link to where the site shows it", async () => {
  const { siteManifest } = await import("@/lib/game-assets.fixture");
  const base = "https://assets.example.test/wow_classic_beta-70450-84bea423";
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", base);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(siteManifest)));
  timeline.entries = [{ ...entries[1], excerpt: "Battle Shout now reaches the whole raid." }];
  const html = await page();
  expect(html).toMatch(/data-spell-tip[^>]*><img[^>]*icons\/8001\.webp[^>]*alt=""[^>]*\/?><a href="\/tools\/raid"[^>]*aria-describedby="[^"]+"[^>]*>Battle Shout<\/a>/);
  expect(html).toContain("Battle Shout. Raises attack power by 20 for 2 min. found in game files, unconfirmed · build 1.60.1.70450.");
  expect(html).toContain("</span></span> now reaches the whole raid.");
  // The credit is site-wide (footer and /methodology#credits), not a line on the page.
  expect(html).not.toContain("data-game-credit");
  expect(html).not.toContain("data-source-line");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  // Without the asset URL the same excerpt is plain text.
  expect(await page()).toContain(">Battle Shout now reaches the whole raid.</p>");
});

test("news announcements link to Blizzard from the title and name the news source", async () => {
  timeline.entries = [{ id: "news:24315281", source: "news", type: "hotfix", game: "forever",
    at: "2026-11-17T02:17:13.000Z", title: "Synthetic Forever hotfix announcement", author: "Blizzard Entertainment",
    url: "https://news.blizzard.com/en-us/article/24315281/wow-forever-hotfixes-november-16-2026" }];
  const html = await page();
  expect(html).toMatch(/<a href="https:\/\/news.blizzard.com\/en-us\/article\/24315281\/wow-forever-hotfixes-november-16-2026"[^>]*>Synthetic Forever hotfix announcement<\/a>/);
  expect(html).toMatch(/data-poster[^>]*>Blizzard Entertainment<\/span>[\s\S]*?data-source-chip[^>]*><span data-badge="neutral"[^>]*>Blizzard News<\/span>/);
  // No body: no empty excerpt.
  expect(html).not.toContain("data-excerpt");
  expect(await page({ region: "us" })).not.toContain("Synthetic Forever hotfix announcement");
});
test("Blizzard posts have a blue poster, one Blizzard badge, a plain role and one source chip", async () => {
  const bluesky: ChangeEntry = { id: "bluesky:abc", source: "bluesky", type: "post", game: "forever", at: "2026-10-16T20:00:00.000Z",
    title: "Synthetic Bluesky post", url: "https://bsky.app/profile/worldofwarcraft.blizzard.com/post/abc", author: "World of Warcraft", role: "Official account", excerpt: "See you there." };
  timeline.entries = [...entries, bluesky];
  const html = await page();
  const card = (text: string) => cards(html).find((c) => c.includes(text))!;
  for (const [text, author, role, where] of [
    ["Synthetic beta notice", "Linxy", "Community Manager", "US forum"],
    ["WoW: Forever Hotfixes", "Kaivax", "Community Manager", "EU forum"],
    ["Synthetic Bluesky post", "World of Warcraft", "Official account", "Bluesky"],
  ]) {
    const c = card(text);
    expect(c).toMatch(new RegExp(`<span data-poster="true" class="[^"]*text-blue-post[^"]*">${author}</span>`));
    expect(c).toMatch(/<span data-badge="blizzard" class="[^"]*border-blue-post text-blue-post[^"]*">Blizzard<\/span>/);
    expect(c.match(/data-badge="blizzard"/g)).toHaveLength(1);
    expect(c.match(/data-source-chip/g)).toHaveLength(1);
    expect(c).toContain(`<span data-role="true" class="text-fg-2">${role}</span>`);
    expect(c).toMatch(new RegExp(`<span data-source-chip="true"><span data-badge="neutral"[^>]*>${where}</span></span>`));
    // The words are body text: only the title reads as a link.
    expect(c).toMatch(/<p data-excerpt="true" class="text-cell text-fg">/);
    expect(c).not.toMatch(/data-excerpt="true" class="[^"]*text-blue-post/);
    // Still one link per card: the title.
    expect(c.match(/<a /g)).toHaveLength(1);
  }
  // A news card's role is its source, so it is said once, by the chip.
  timeline.entries = [{ id: "news:1", source: "news", type: "hotfix", game: "forever", at: "2026-11-17T02:17:13.000Z", title: "Synthetic news hotfix",
    author: "Blizzard Entertainment", role: "Blizzard News", url: "https://news.blizzard.com/en-us/article/1/wow-forever-hotfixes" }];
  const news = await page();
  expect(news).not.toContain("data-role");
  expect(news.match(/>Blizzard News</g)).toHaveLength(1);
});
test("November 11 and 12: twins on both forums are one card, and two posts under one title that day are one card saying 2 posts", async () => {
  const { buildTimeline } = await import("@/lib/changes");
  const rolling = "WoW: Forever Hotfixes - November 25, 2026";
  const euTitle = "WoW: Forever Hotfixes - November 23, 2026";
  const reply = (id: string, region: "us" | "eu", n: number, postedAt: string, excerpt: string) => ({
    id, source: "forum", region, url: `https://${region}.forums.blizzard.com/en/wow/t/wow-forever-hotfixes/${region === "us" ? 2403040 : 639885}/${n}`,
    title: region === "us" ? rolling : euTitle, author: "Kaivax", role: "Community Manager", postedAt, category: "WoW: Forever", game: "forever", kind: "hotfix",
    excerpt, topicId: region === "us" ? 2403040 : 639885, postNumber: n,
  });
  timeline.entries = buildTimeline([
    reply("forum:eu:6497741", "eu", 8, "2026-11-12T19:10:54.868Z", "Please note: Due to an unexpected delay in deployment, the following changes went live to all regions at 19:45 CET today. Classes Shaman Weapon imbues and Weapon totems can now be used at the same time."),
    reply("forum:30876030", "us", 9, "2026-11-12T19:10:52.697Z", "Please note: Due to an unexpected delay in deployment, the following changes went live to all regions at 10:45 a.m. PST today."),
    reply("forum:eu:6495278", "eu", 7, "2026-11-12T00:50:13.708Z", "November 11, 2026 Classes Druid Feral Rend and Tear now works on Pounce Bleed."),
    reply("forum:eu:6495276", "eu", 6, "2026-11-12T00:49:22.321Z", "We’ve temporarily removed Auction House changes from yesterday’s update, as they will go live with scheduled weekly maintenance on 18 November."),
    reply("forum:30863849", "us", 8, "2026-11-12T00:48:47.076Z", "November 11, 2026 Classes Druid Feral Rend and Tear now works on Pounce Bleed."),
    reply("forum:30863846", "us", 7, "2026-11-12T00:48:41.201Z", "We’ve temporarily removed Auction House changes from yesterday’s update, as they will go live with scheduled weekly maintenance on November 17."),
  ], []);
  const html = await page();
  expect(rows(html)).toBe(2);
  const nov12 = cards(html).find((c) => c.includes("November 12, 2026"))!;
  expect(nov12).toContain("US · EU forum");
  expect(nov12).toContain('href="/changes/us-30876030-wow-forever-hotfixes-november-12-2026"');
  const nov11 = cards(html).find((c) => c.includes("November 11, 2026"))!;
  expect(nov11.match(/>WoW: Forever Hotfixes - November 11, 2026<\/a>/g)).toHaveLength(1);
  expect(nov11).toContain("US · EU forum");
  expect(nov11).toMatch(/<span data-posts="true"[^>]*>2 posts<\/span>/);
  // Both posts' words, and a link to each post's page.
  expect(nov11).toContain("November 11, 2026: Rend and Tear now works on Pounce Bleed.");
  expect(nov11).toContain("Auction House changes");
  expect(nov11).toContain('href="/changes/us-30863849-wow-forever-hotfixes-november-11-2026"');
  expect(nov11).toContain('href="/changes/us-30863846-wow-forever-hotfixes-november-11-2026"');
  expect(nov11).toMatch(/<p data-thread-posts="true"[^>]*>Read <span><a [^>]*>post 7<\/a><\/span><span> · <a [^>]*>post 8<\/a><\/span>/);
  // The later post's words are labelled with its number and time, so they do not read as a repeat; the first post's are not.
  expect(nov11).toMatch(/<p data-excerpt="true"[^>]*><span data-post-label="true"[^>]*>Post 8 · <time[^>]*>00:48 UTC<\/time><\/span>November 11, 2026/);
  expect(nov11.match(/data-post-label/g)).toHaveLength(1);
  // Posted at 00:48 UTC on the 12th, the card is dated the day its title names.
  expect(html).toMatch(/data-change-day="2026-11-11"[\s\S]*?<time dateTime="2026-11-11"[^>]*>Nov 11, 2026<\/time>[\s\S]*?Auction House changes/);
  expect(html).toMatch(/<time dateTime="2026-11-12"[^>]*>Nov 12, 2026<\/time>/);
  expect(html.match(/data-change-row/g)).toHaveLength(2);
  for (const [label, params] of [["Hotfixes", { show: "hotfixes" }], ["EU forum", { region: "eu" }]] as const) {
    expect(html).toMatch(new RegExp(`>${label}</span><span[^>]*>2</span>`));
    expect(rows(await page(params))).toBe(2);
  }
});

test("the rewritten hotfix opener and its same-day reply show once, on the day of the update", async () => {
  const { buildTimeline } = await import("@/lib/changes");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T01:00:00Z"));
  const title = "WoW: Forever Hotfixes - December 3, 2026";
  const excerpt = "December 3, 2026: Fixed a bug that let a temporary buff persist after death.";
  const topic = { title, source: "forum", region: "us", topicId: 2403040, game: "forever", kind: "hotfix", author: "Kaivax" };
  timeline.entries = buildTimeline([
    { ...topic, id: "forum:30774771", postNumber: 1, postedAt: "2026-11-06T02:34:10.279Z", editedAt: "2026-12-04T00:06:00Z", excerpt },
    { ...topic, id: "forum:31171534", postNumber: 18, postedAt: "2026-12-04T00:06:30.650Z", excerpt },
    { ...topic, id: "forum:older", postNumber: 4, postedAt: "2026-11-06T20:12:28Z", excerpt: "November 6, 2026: Fixed something else." },
    { ...topic, id: "forum:midnight", postNumber: 2, postedAt: "2026-11-04T02:00:00Z", excerpt: "November 3, 2026: An older update." },
  ], []);
  const days = (html: string) => [...html.matchAll(/data-change-day="([^"]+)"/g)].map((match) => match[1]);
  for (const sort of ["date", "-date"]) {
    const html = await page({ show: "hotfixes", sort });
    const expectedDays = ["2026-11-03", "2026-11-06", "2026-12-03"];
    expect(days(html)).toEqual(sort === "date" ? expectedDays : expectedDays.reverse());
    expect(cards(html).filter((card) => card.includes(title))).toHaveLength(1);
    expect(html.match(/a temporary buff persist after death/g)).toHaveLength(1);
    expect(html).toMatch(/data-change-day="2026-12-03"[\s\S]*?<time dateTime="2026-12-03"[^>]*>Dec 3, 2026<\/time>[\s\S]*?us-31171534/);
  }
  expect(days(await page({ show: "hotfixes", days: "30" }))).toEqual(["2026-12-03", "2026-11-06"]);
  // The feed folds the same way: the rewritten opener is not fed beside the reply carrying the same update.
  const xml = await (await GET()).text();
  expect(xml.match(/a temporary buff persist after death/g)).toHaveLength(1);
  // A Classic opener of the same shape keeps its posting day.
  const { postDay } = await import("@/lib/changes");
  const classic = buildTimeline([{ ...topic, id: "forum:classic", game: "classic", postNumber: 1, postedAt: "2026-11-06T02:34:10.279Z", excerpt }], []);
  expect(postDay(classic[0]!)).toBe("2026-11-06");
  timeline.entries = timeline.entries.filter(({ id }) => id === "forum:30774771");
  expect(days(await page({ show: "hotfixes", days: "7" }))).toEqual(["2026-12-03"]);
});

test("November 10: the PvP update titled 'November 10' in the US and '11 November' in the EU is one card", async () => {
  const { buildTimeline } = await import("@/lib/changes");
  const text = "It’s vitally important that the PvP rulesets in WoW: Forever have balanced factions where both factions vie for supremacy.";
  const pvp = (id: string, region: "us" | "eu", topicId: number, n: number, postedAt: string, title: string, excerpt = text) => ({
    id, source: "forum", region, url: `https://${region}.forums.blizzard.com/en/wow/t/pvp-faction-balance-updates/${topicId}/${n}`, title,
    author: "Kaivax", role: "Community Manager", postedAt, category: "WoW: Forever", game: "forever", kind: "post", excerpt, topicId, postNumber: n,
  });
  timeline.entries = buildTimeline([
    pvp("forum:30830227", "us", 2408781, 1, "2026-11-10T02:05:13.558Z", "PvP Faction Balance Updates - November 10"),
    pvp("forum:eu:6488007", "eu", 641169, 1, "2026-11-10T02:06:08.484Z", "PvP Faction Balance Updates - 11 November"),
    pvp("forum:30830868", "us", 2408781, 158, "2026-11-10T03:04:13.020Z", "PvP Faction Balance Updates - November 10", "We did significant investigation into that."),
  ], []);
  const html = await page();
  expect(rows(html)).toBe(1);
  expect(html).not.toContain("11 November");
  const [card] = cards(html);
  expect(card).toContain("US · EU forum");
  expect(card).toMatch(/<span data-posts="true"[^>]*>2 posts<\/span>/);
  expect(html).toMatch(/<time dateTime="2026-11-10"[^>]*>Nov 10, 2026<\/time>/);
});

test("builds are compact rows without bylines or badges", async () => {
  timeline.entries = [entries[0]];
  const html = await page();
  expect(rows(html)).toBe(1);
  expect(html).toContain("data-build-row");
  expect(html).toContain("First seen by Everloot");
  expect(cards(html)).toHaveLength(0);
  for (const mark of ["data-blue-post", "data-badge=\"blizzard\"", "data-poster", "data-source-chip"]) expect(html).not.toContain(mark);
});

test("a Forever build shows linked spell value differences from its own public client comparison", async () => {
  const build: ChangeEntry = { id: "build:71309", type: "build", game: "forever", at: "2026-12-05T06:00:00.000Z", title: "WoW: Forever build 1.60.1.71309", url: null, version: "1.60.1.71309", diffUrl: null };
  timeline.entries = [...entries, build, { ...build, id: "build:classic:71309", game: "classic", title: "Classic build 1.60.1.71309" }];

  const html = await page({ show: "builds", q: "71309" });
  expect(html).toContain("From the game files, unconfirmed");
  expect(html).toContain("Compared with 1.60.1.71139");
  expect(html).toMatch(/<a href="\/database\/spells\/1328548"[^>]*>Oath of Light<\/a>/);
  expect(html).toMatch(/Duration[^<]*<[^>]+>300 s → 3600 s/);
  expect(html).not.toContain("6bb837d99d76");
  expect(html).toContain("Talent spell values by class");
  const classDetails = [...html.matchAll(/<details\b[^>]*>[\s\S]*?<\/details>/g)].map(([details]) => details);
  const paladin = classDetails.find((details) => details.includes(">Paladin</h3>"));
  const druid = classDetails.find((details) => details.includes(">Druid</h3>"));
  expect(paladin).toContain("Oath of Light");
  expect(paladin).not.toContain("Eclipse");
  expect(druid).toContain("Moon and Stars");
  expect(druid).toContain("Eclipse");
  expect(druid).toContain("Effect 5 base points");
  expect(druid).not.toContain("Oath of Light");
  expect(druid).not.toContain("Tooltip text changed");

  const mixed = await page({ game: "all", show: "builds", q: "71309" });
  expect(mixed).toContain("Classic build");
  expect(mixed.match(/From the game files, unconfirmed/g)).toHaveLength(1);
  expect(mixed.match(/Talent spell values by class/g)).toHaveLength(1);

  const unrelatedQueries: Record<string, string>[] = [{ show: "builds", q: "70460" }, { game: "classic", q: "71309" }, { show: "hotfixes" }];
  for (const query of unrelatedQueries) {
    const unrelated = await page(query);
    expect(unrelated).not.toContain("Oath of Light");
    expect(unrelated).not.toContain("From the game files, unconfirmed");
    expect(unrelated).not.toContain("Talent spell values by class");
  }
});

test("a matching client build links named changed items to their history without exposing held items", async () => {
  const build: ChangeEntry = { ...entries[0], id: "build:71139", title: "WoW: Forever build 1.60.1.71139", version: "1.60.1.71139" };
  timeline.entries = [build, { ...build, id: "build:classic:71139", game: "classic" }, { ...entries[2], version: build.version }];
  itemNames.load.mockResolvedValue({ agreed: new Map([[2892, "Deadly Poison"]]), matched: null });

  const html = await page({ game: "all", show: "builds", q: "71139" });
  expect(html.match(/Changed items/g)).toHaveLength(1);
  expect(html).toContain("Compared with 1.60.1.71091");
  expect(html).toContain('href="/database/items/2892#entity-changes"');
  expect(html).toContain("Deadly Poison");
  expect(html).toContain("Binding changed");
  expect(html).toContain("Sell price changed");
  expect(html).not.toContain("/database/items/2893");
  expect(html).not.toContain("Talent spell values by class");
  expect(itemNames.load).toHaveBeenCalledTimes(1);
  expect(await page({ show: "hotfixes" })).not.toContain("Changed items");
  expect(itemNames.load).toHaveBeenCalledTimes(1);
  // The committed records carry no spell section, so no build lists changed spells and the names are never read.
  expect(html).not.toContain("Changed spells");
  expect(spellNames.load).not.toHaveBeenCalled();
});

test("a build record with a spell section links the named changed spells to their history, skipping talent spells shown above", async () => {
  const committed = published.list.find((r) => (r as { id: string }).id === "wowf-71309") as { build: { version: string; buildId: number } };
  const version = "1.60.1.71400";
  const ids = [133, ...Array.from({ length: 13 }, (_, i) => 2000 + i)];
  const record = {
    ...committed, id: "wowf-71400", build: { ...committed.build, version, buildId: 71400 },
    spells: { spoiler: false, comparedTo: 71309, added: [], removed: [], changed: [
      { id: 133, fields: ["cooldown", "misc"] }, { id: 1328548, fields: ["cost"] }, { id: 999999, fields: ["icon"] },
      ...ids.slice(1).map((id) => ({ id, fields: ["range"] })),
    ] },
  };
  published.list.push(record);
  spellNames.load.mockResolvedValue((id: number) => (id === 133 ? "Fireball" : id === 1328548 ? "Oath of Light" : ids.includes(id) ? `Spell ${id}` : undefined));
  try {
    const build: ChangeEntry = { id: "build:71400", type: "build", game: "forever", at: "2026-12-09T06:00:00.000Z", title: `WoW: Forever build ${version}`, url: null, version, diffUrl: null };
    timeline.entries = [build, { ...build, id: "build:classic:71400", game: "classic" }, { ...entries[2], version }];

    const html = await page({ game: "all", show: "builds", q: "71400" });
    expect(html.match(/Changed spells/g)).toHaveLength(1);
    expect(html).toMatch(/<a href="\/database\/spells\/133#entity-changes"[^>]*>Fireball<\/a> · Cooldown changed · Other spell data changed/);
    // Oath of Light is in the talent section with its numbers; the spell list does not repeat it.
    expect(html).toContain("Talent spell values by class");
    expect(html).not.toContain("/database/spells/1328548#entity-changes");
    expect(html).not.toContain("999999");
    expect(html).toContain("Showing 12 of 14 named spells.");
    expect(spellNames.load).toHaveBeenCalledTimes(1);
    expect(await page({ show: "hotfixes" })).not.toContain("Changed spells");
  } finally {
    published.list.splice(published.list.indexOf(record), 1);
  }
});

test("a visible feed row with a spoiler build's version does not expose its class changes", async () => {
  timeline.entries = [{
    id: "build:70532", type: "build", game: "forever", at: "2026-11-01T06:00:00.000Z",
    title: "WoW: Forever build 1.60.1.70532", url: null, version: "1.60.1.70532", diffUrl: null,
  }];
  const html = await page({ show: "builds" });
  expect(html).toContain("1.60.1.70532");
  expect(html).not.toContain("Talent spell values by class");
  expect(html).not.toContain("From the game files, unconfirmed");
});

test("the rolling hotfix thread: each reply titled for its own day, one card per day, the Blizzard News twin folded in", async () => {
  const { buildTimeline } = await import("@/lib/changes");
  const rolling = "WoW: Forever Hotfixes - November 25, 2026";
  const reply = (id: string, region: "us" | "eu", n: number, postedAt: string, title: string, excerpt: string) => ({
    id, source: "forum", region, url: `https://${region}.forums.blizzard.com/en/wow/t/wow-forever-hotfixes/${region === "us" ? 2403040 : 639885}/${n}`, title,
    author: "Kaivax", role: "Community Manager", postedAt, category: "WoW: Forever", game: "forever", kind: "hotfix", excerpt, topicId: region === "us" ? 2403040 : 639885, postNumber: n,
  });
  timeline.entries = buildTimeline([
    reply("forum:30941234", "us", 11, "2026-11-17T02:17:43.000Z", rolling, "November 16, 2026 Camping The Fishing Rack now provides lures for everyone."),
    reply("forum:eu:6511114", "eu", 10, "2026-11-17T02:18:53.000Z", "WoW: Forever Hotfixes - November 23, 2026", "November 16, 2026 Camping The Fishing Rack now provides lures for everyone."),
    reply("forum:31066529", "us", 16, "2026-11-25T23:25:08.000Z", rolling, "November 25, 2026 Classes Druid Hurricane now correctly lands its final hit."),
    { id: "news:24315281", source: "news", url: "https://news.blizzard.com/en-us/article/24315281/wow-forever-hotfixes-november-25-2026", title: rolling,
      author: "Blizzard Entertainment", role: "Blizzard News", category: "Blizzard News", game: "forever", kind: "hotfix", postedAt: "2026-11-25T23:19:16.000Z", excerpt: "" },
  ], []);
  const html = await page();
  expect(rows(html)).toBe(2);
  expect(html.match(/>WoW: Forever Hotfixes - November 25, 2026<\/a>/g)).toHaveLength(1);
  expect(html.match(/>WoW: Forever Hotfixes - November 16, 2026<\/a>/g)).toHaveLength(1);
  expect(html).toContain("US · EU forum");
  expect(html).not.toContain("news.blizzard.com");
});
