import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

// The pages read the store's census rows, so these tests feed stored census rows in and check what reaches the HTML.
const store = vi.hoisted(() => ({ loadCensus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCensus: store.loadCensus },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className, ...rest }: { href: string; children: ReactNode; className?: string; "aria-current"?: "page" }) => (
    <a href={href} className={className} aria-current={rest["aria-current"]}>{children}</a>
  ),
}));

import RankingsHub, { generateMetadata as hubMetadata } from "./page";
import RankingPage, { generateMetadata as rankingMetadata } from "./[slug]/page";
import { ONE_WEEK_LINE } from "./parts";
import { COLLECTING_LINE, START_LINE } from "@/lib/rankings";
import { cachedResponse } from "@/lib/cf-edge-cache";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";

let n = 0;
const crowd = (count: number, prefix: string, at: string, over: Record<string, unknown> = {}) =>
  Array.from({ length: count }, (_, i) => ({
    kind: "census_seen", installId: `install-${"abc"[i % 3]}`, reporter: `${i % 3}`.padStart(16, "0"), eventId: `census_seen:x:${++n}`,
    capturedAt: at, characterKey: `${prefix}${i.toString(16).padStart(4, "0")}`, serverId: 4,
    race: "Human", class: "HUNTER", level: 20, faction: "Alliance", via: "target", ...over,
  }));
const week = (at: string, p: string, warriors = 28) => [
  ...crowd(42, `${p}1`, at, { class: "HUNTER" }),
  ...crowd(warriors, `${p}2`, at, { class: "WARRIOR" }),
  ...crowd(46, `${p}3`, at, { race: "Gnome", class: "PRIEST" }),
  ...crowd(22, `${p}4`, at, { race: "Orc", class: "HUNTER", faction: "Horde" }),
  ...crowd(6, `${p}5`, at, { race: "Gnome", class: "MAGE" }),
  ...crowd(5, `${p}6`, at, { race: "Gnome", class: "WARLOCK" }),
];
const WEEK1 = "2026-11-11T10:00:00.000Z";
const WEEK2 = "2026-11-18T10:00:00.000Z";

let minute = 0;
/** Each read is a new object with its own data time, so the rankings memo never serves an earlier test's rows. */
const read = (rows: unknown[], asOf: string) => {
  const at = new Date(Date.parse(asOf) + minute++ * 1000).toISOString();
  return { rows, dataAsOf: at };
};
const hub = async () => renderToStaticMarkup(await RankingsHub({}));
const ranking = async (slug: string, search: Record<string, string> = {}) =>
  renderToStaticMarkup(await RankingPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(search) }));
const meta = (slug: string, search: Record<string, string> = {}) => rankingMetadata({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(search) });
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const text = (page: string) => page.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");

beforeEach(() => store.loadCensus.mockReset());

test("before the first full week: the start line, no table, no chart, not indexed", async () => {
  store.loadCensus.mockResolvedValue(read(week("2026-11-06T10:00:00.000Z", "l"), "2026-11-07T00:00:00.000Z"));
  for (const page of [await hub(), await ranking("classes")]) {
    expect(text(page)).toContain(START_LINE);
    expect(text(page)).toContain("What will be here");
    expect(page).not.toContain("<table");
    expect(page).not.toContain("data-weekly-chart");
    expect(page).not.toContain("data-stacked-chart");
    expect(page).not.toContain("data-leaderboard");
  }
  expect(await hubMetadata({})).toMatchObject({ robots: { index: false } });
  expect(await meta("classes")).toMatchObject({ robots: { index: false } });
});

test("with one week of numbers: rows without a change column, and an empty state in place of the chart", async () => {
  store.loadCensus.mockResolvedValue(read(week(WEEK1, "w"), "2026-11-15T12:00:00.000Z"));
  const page = await ranking("classes");
  expect(page).toContain("<table");
  expect(page).not.toMatch(/<th[^>]*>(?:<[^>]+>)*Change</);
  expect(text(page)).toContain(ONE_WEEK_LINE);
  expect(page).not.toContain("data-weekly-chart");
  expect(text(page)).toMatch(/1 Hunter .*65/);
  expect(page).toContain("data-class-mark");
  expect(text(await hub())).toContain(ONE_WEEK_LINE);
});

test("with two weeks: the weekly chart, the change column and the current week marked so far", async () => {
  store.loadCensus.mockResolvedValue(read([...week(WEEK1, "w"), ...week(WEEK2, "v", 80)], "2026-11-20T12:00:00.000Z"));
  const page = await ranking("classes");
  expect(page).toContain("data-weekly-chart");
  expect(page).toContain(">so far</text>");
  expect(page).toMatch(/<th[^>]*>(?:<[^>]+>)*Change</);
  // Last week: Hunter 65, Priest 45, Warrior 30. This week Warrior leads with 80.
  // The first cell carries the phone line (change · count · share), then the columns follow.
  expect(text(page)).toContain("1 Warrior ▲2 · 80 characters · 40% ▲2 up 2 80 40% Nov 20, 2026");
  // QA round 13: the data time in the site's timestamp form.
  expect(text(page)).toContain("Data as of Nov 20, 2026, 12:00 UTC");
  expect(text(page)).toContain("2 Hunter ▼1 · 65 characters · 33% ▼1 down 1 65 33%");
  expect(text(page)).not.toContain(ONE_WEEK_LINE);
  // The hub: the stacked class chart with every class named, then each ranking's top rows with their change marks.
  const hubPage = await hub();
  expect(hubPage).toContain("data-stacked-chart");
  expect(hubPage).toContain("fill-class-warrior");
  expect(hubPage).toMatch(/aria-label="Legend"[^]*Warrior[^]*Hunter[^]*Priest/);
  expect(hubPage).toContain("data-leaderboard");
  expect(text(hubPage)).toMatch(/1 Warrior .*▲2 up 2/);
  expect(text(hubPage)).toMatch(/2 Hunter .*▼1 down 1/);
  for (const slug of ["classes", "races", "factions"]) expect(hubPage).toContain(`href="/rankings/${slug}"`);
});

test("the hub's headline tiles, weekly totals and top movers, each row linking to the census filtered to it", async () => {
  store.loadCensus.mockResolvedValue(read([...week(WEEK1, "w"), ...week(WEEK2, "v", 80)], "2026-11-20T12:00:00.000Z"));
  const page = await hub();
  const words = text(page);
  // 149 characters last week round to 150; 201 this week round to 200.
  expect(page).toContain("data-metric-tiles");
  expect(words).toContain("Characters counted 200 This week so far (from Nov 16, 2026)");
  // The week is still running: it is compared with the same days of last week.
  expect(words).toContain("Against the same days last week +50 +33% characters");
  // Mage and Warlock are hidden this week, so the tile names the leader among published classes and says why.
  expect(words).toContain("Leading published class Warrior 40% of characters. Hidden classes are not ranked and could be larger.");
  expect(words).not.toContain("Most played class");
  expect(words).toContain("Reporting installs 3");
  expect(page).toContain("data-weekly-totals");
  expect(words).toMatch(/Week of Nov 9, 2026 150 This week so far \(from Nov 16, 2026\) 200/);
  const movers = page.match(/<ol data-movers[\s\S]*?<\/ol>/)![0];
  expect(text(movers)).toMatch(/▲2 up 2 Warrior Classes by players/);
  expect(movers).toContain('href="/census?class=warrior"');
  // The leaderboards link into the census, and draw each row's share over the weeks.
  expect(page).toContain('href="/census?race=human"');
  expect(page).toContain('href="/census?faction=alliance"');
  expect(page).toContain("data-sparkline");
  // With two populated weeks, a sparkline only shows from xl: at tablet widths (two cards of about 360 px) it would
  // squeeze the names to nothing, so there the share bar shows alone. Every sparkline carries that rule.
  const sparklines = page.match(/<svg[^>]*data-sparkline[^>]*>/g)!;
  expect(sparklines.length).toBeGreaterThanOrEqual(5);
  for (const s of sparklines) {
    expect(s).toMatch(/class="[^"]*\bhidden xl:block\b/);
    expect(s).not.toMatch(/\b(sm|md|lg):block\b/);
  }
  // Every chart has its numbers as a table, closed until asked for, and nothing on the page animates.
  expect(page.match(/data-chart-table/g)!.length).toBe(2);
  expect(words).toContain("Show as a table");
  expect(page).not.toMatch(/animate-/);
});

test("a hidden class larger than every shown one never reads as the most played; a tie names both leaders", async () => {
  // 200 Warlocks from one install: under the install threshold, so hidden, though no shown class comes close.
  const hiddenMajority = [
    ...crowd(42, "h1", WEEK1, { class: "HUNTER" }), ...crowd(28, "h2", WEEK1, { class: "WARRIOR" }), ...crowd(16, "h3", WEEK1, { race: "Gnome", class: "PRIEST" }),
    ...crowd(200, "h4", WEEK1, { race: "Gnome", class: "WARLOCK", installId: "install-a", reporter: "0".padStart(16, "0") }),
  ];
  store.loadCensus.mockResolvedValue(read(hiddenMajority, "2026-11-15T12:00:00.000Z"));
  const words = text(await hub());
  expect(words).toMatch(/Leading published class Hunter \d+% of characters\. Hidden classes are not ranked and could be larger\./);
  expect(words).not.toContain("Most played");
  const tie = [...crowd(40, "t1", WEEK1, { class: "HUNTER" }), ...crowd(40, "t2", WEEK1, { class: "WARRIOR" }), ...crowd(20, "t3", WEEK1, { race: "Gnome", class: "PRIEST" })];
  store.loadCensus.mockResolvedValue(read(tie, "2026-11-15T12:00:00.000Z"));
  expect(text(await hub())).toContain("Leading published classes Hunter and Warrior Tied at 40% of characters each.");
});

test("with one week, the tiles and movers say why they have nothing to compare yet", async () => {
  store.loadCensus.mockResolvedValue(read(week(WEEK1, "w"), "2026-11-15T12:00:00.000Z"));
  const words = text(await hub());
  expect(words).toContain("Against last week — not yet Starts once two weeks have numbers");
  expect(words).toMatch(/Top movers .*Change against last week and the weekly chart start once two weeks have numbers/);
  expect(words).not.toContain("data-movers");
});

test("a ranking's rows link to the census with the ranking's filters", async () => {
  store.loadCensus.mockResolvedValue(read(week(WEEK1, "w"), "2026-11-15T12:00:00.000Z"));
  expect(await ranking("races", { class: "hunter" })).toContain('href="/census?race=human&amp;class=hunter"');
  expect(await ranking("classes")).toContain('href="/census?class=priest"');
  // The census publishes no level band crossed with anything, so no rankings link asks for one.
  store.loadCensus.mockResolvedValue(read([...week(WEEK1, "w"), ...week(WEEK2, "v", 80)], "2026-11-20T12:00:00.000Z"));
  const pages = [await hub(), ...(await Promise.all(["classes", "races", "factions"].map((slug) => ranking(slug)))), await ranking("races", { class: "hunter" })];
  for (const page of pages) {
    const links = page.match(/href="\/census\?[^"]*"/g) ?? [];
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(l).not.toContain("level=");
  }
});

test("a week under the thresholds says it is still collecting, with no number", async () => {
  store.loadCensus.mockResolvedValue(read(crowd(4, "s", WEEK1), "2026-11-15T12:00:00.000Z"));
  const page = await ranking("factions");
  expect(text(page)).toContain(COLLECTING_LINE);
  expect(page).not.toContain("<table");
});

test("unreachable storage says so, never empty rankings", async () => {
  store.loadCensus.mockResolvedValue({ rows: [], dataAsOf: null, unreachable: true });
  expect(text(await hub())).toContain(STORAGE_UNREACHABLE);
  expect(text(await ranking("races"))).toContain(STORAGE_UNREACHABLE);
  // Neither page is kept as a shared copy (#1833).
  expect(await hub()).toContain('name="everloot-degraded"');
  expect(await ranking("races")).toContain('name="everloot-degraded"');
});

test("the rail is plain links beside the ranking; a phone gets every ranking in one closed menu that names the open one", async () => {
  store.loadCensus.mockResolvedValue(read(week(WEEK1, "w"), "2026-11-15T12:00:00.000Z"));
  const page = await ranking("races");
  const { document } = new JSDOM(page).window;
  const [menu, rail] = [...document.querySelectorAll('nav[aria-label="Rankings"]')];
  const links = (nav: Element, which = "a") => [...nav.querySelectorAll(which)].map((a) => a.getAttribute("href"));
  // Only one of the two is ever shown.
  expect([...menu.classList]).toContain("lg:hidden");
  expect([...rail.classList]).toEqual(["hidden", "lg:block"]);
  expect(rail.querySelector("button, script, details")).toBeNull();
  // Neither runs off the screen, and the menu needs no JavaScript, starts closed and leaves nothing out.
  for (const nav of [menu, rail]) expect(nav.outerHTML).not.toContain("overflow-x-auto");
  expect(menu.querySelector("button, script")).toBeNull();
  expect(menu.querySelectorAll("details")).toHaveLength(1);
  expect(menu.querySelector("details")!.hasAttribute("open")).toBe(false);
  expect(menu.querySelector("summary")!.textContent!.trim()).toBe("Ranking: Races");
  expect(links(menu)).toEqual(links(rail));
  expect(links(menu)).toEqual(expect.arrayContaining(["/rankings/classes", "/addons/popular"]));
  for (const nav of [menu, rail]) expect(links(nav, 'a[aria-current="page"]')).toEqual(["/rankings/races"]);
  expect(page).not.toMatch(/aria-label="Breadcrumb"/);
});

test("filters live in the URL; filtered and past-week pages are noindex with the unfiltered canonical", async () => {
  store.loadCensus.mockResolvedValue(read(week(WEEK1, "w"), "2026-11-15T12:00:00.000Z"));
  const page = await ranking("races", { faction: "horde" });
  expect(page).toContain('href="/rankings/races?faction=alliance"');
  expect(text(page)).toContain("Orc");
  expect(text(page)).not.toContain("Human");
  for (const search of [{ faction: "horde" }, { class: "hunter" }, { week: "2026-11-09" }] as Record<string, string>[]) {
    const m = await meta("races", search);
    expect(m.robots, JSON.stringify(search)).toMatchObject({ index: false });
    expect(m.alternates?.canonical).toBe("/rankings/races");
  }
  // Under 10 ranked rows the unfiltered page is not indexed either.
  expect(await meta("classes")).toMatchObject({ robots: { index: false } });
});

test("an unfiltered ranking with 10 ranked rows is indexable and carries an ItemList", async () => {
  const races = [["Orc", "Horde"], ["Tauren", "Horde"], ["Troll", "Horde"], ["Scourge", "Horde"], ["Skyborne", "Horde"], ["Dwarf", "Alliance"], ["Gnome", "Alliance"], ["Human", "Alliance"], ["NightElf", "Alliance"], ["Skyborne", "Alliance"]];
  store.loadCensus.mockResolvedValue(read(races.flatMap(([race, faction], i) => crowd(12, `r${i}`, WEEK1, { race, faction, class: "WARRIOR" })), "2026-11-15T12:00:00.000Z"));
  const m = await meta("races");
  expect(m.robots).toBeUndefined();
  expect(m.alternates?.canonical).toBe("/rankings/races");
  expect(await ranking("races")).toContain('"@type":"ItemList"');
  expect((await hubMetadata({})).robots).toBeUndefined();
});

test("an unknown ranking is a 404", async () => {
  store.loadCensus.mockResolvedValue(read([], "2026-11-15T12:00:00.000Z"));
  await expect(ranking("gold")).rejects.toThrow();
  expect(await meta("gold")).toEqual({});
});

// QA round 13: the hub's census lists and each full ranking are rounded counts too, so they carry /census's footnote.
test("QA round 13: each census ranking says counts are rounded, as /census does", async () => {
  store.loadCensus.mockResolvedValue(read([...week(WEEK1, "w"), ...week(WEEK2, "v", 80)], "2026-11-20T12:00:00.000Z"));
  const footnote = "Counts are rounded to the nearest 5, so parts may not add up exactly.";
  const page = await hub();
  for (const slug of ["classes", "races", "factions"]) {
    const card = page.slice(page.indexOf(`id="${slug}"`));
    expect(card.slice(0, card.indexOf("</section>"))).toContain(footnote);
    expect(await ranking(slug)).toContain(footnote);
  }
});

// #1833 AC-2: the Worker cannot know which weeks are stored, so the page says when it ignored the date it was sent.
test("a date that is no stored week leaves no shared copy of the default view; a stored week keeps its own", async () => {
  store.loadCensus.mockResolvedValue(read([...week(WEEK1, "w"), ...week(WEEK2, "x", 60)], "2026-11-25T12:00:00.000Z"));
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  };
  const versions = { template: "t1", data: "d1", knowledge: "k1", addon: "a1" };
  const get = async (query: string) => {
    const waits: Promise<unknown>[] = [];
    const res = await cachedResponse(new Request(`https://everloot.app/rankings/classes${query}`), versions, async (req) =>
      new Response(await ranking("classes", Object.fromEntries(new URL(req.url).searchParams)), { headers: { "content-type": "text/html", "cdn-cache-control": "max-age=3600" } }),
    cache, { waitUntil: (p: Promise<unknown>) => { waits.push(p); } });
    await Promise.all(waits);
    return { hit: res.headers.get("x-everloot-edge-cache") === "HIT", body: text(await res.text()) };
  };
  const plain = await get("");
  expect(entries.size).toBe(1);
  for (const day of ["2026-11-10", "2026-11-12", "2025-01-01"]) {
    const ignored = await get(`?week=${day}`);
    expect(ignored.body, day).toBe(plain.body);
    expect(entries.size, day).toBe(1);
  }
  expect((await get("?week=2026-11-09")).body).not.toBe(plain.body);
  expect(entries.size).toBe(2);
  expect((await get("?week=2026-11-09")).hit).toBe(true);
  expect((await get("")).hit).toBe(true);
});
