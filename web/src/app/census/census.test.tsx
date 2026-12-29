import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// The page reads the store's census rows, so these tests feed stored census rows in and check what reaches the HTML.
// The end-to-end path through the real store is in census-end-to-end.test.tsx.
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

import CensusPage, { metadata } from "./page";
import { Bars, DailyChart, Factions, HeatCell } from "./charts";
import { CLASSES, LAUNCH_AT, RACES } from "@/data/wow-forever";
import { CENSUS_CLASSES, CENSUS_LAUNCH, CENSUS_RACES } from "@kb/census";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const tablesOf = (page: string) => [...new JSDOM(page).window.document.querySelectorAll("table")];

let n = 0;
/** `count` characters of one race and class, reported by three installs in turn. */
const crowd = (count: number, prefix: string, over: Record<string, unknown> = {}) =>
  Array.from({ length: count }, (_, i) => ({
    kind: "census_seen", installId: `install-${"abc"[i % 3]}`, reporter: `${"abc"[i % 3].charCodeAt(0).toString(16)}`.padStart(16, "0"), eventId: `install-x:census:${++n}`,
    capturedAt: "2026-11-15T10:00:00.000Z", characterKey: `${prefix}${i.toString(16).padStart(4, "0")}`, serverId: 4,
    race: "Gnome", class: "PRIEST", level: 20, faction: "Alliance", via: "target", ...over,
  }));
const RECORDS = [
  ...crowd(42, "a1", { race: "Human", class: "HUNTER" }),
  ...crowd(28, "a2", { race: "Human", class: "WARRIOR", level: 60 }),
  ...crowd(16, "a3"),
  ...crowd(22, "a4", { race: "Orc", class: "HUNTER", faction: "Horde" }),
  ...crowd(4, "a5", { race: "Gnome", class: "MAGE" }),
  ...crowd(30, "a6", { kind: "census_self", realm: "Forever", via: undefined, race: "Troll", class: "PRIEST", faction: "Horde", capturedAt: "2026-11-06T10:00:00.000Z" }),
];
// Each read gets its own data time and is a new object, so the page's rollup memo never serves an earlier test's rows.
let version = 0;
const corpus = (rows: unknown[]) => ({
  rows, dataAsOf: new Date(Date.UTC(2026, 10, 16, 12, version++)).toISOString(),
});
const html = async (window?: string) => renderToStaticMarkup(await CensusPage({ searchParams: Promise.resolve(window ? { window } : {}) }));
const text = (page: string) => page.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");

beforeEach(() => store.loadCensus.mockReset());
afterEach(() => vi.unstubAllEnvs());

test("at launch, with nothing reported, the page is collecting: no table, no number, how to take part", async () => {
  store.loadCensus.mockResolvedValue(corpus([]));
  const page = await html();
  expect(page).not.toContain("<table");
  expect(text(page)).toContain("Still collecting");
  expect(text(page)).toContain("at least 10 characters reported by at least 3 installs");
  expect(page).toContain("/everloot census on");
  expect(page).toContain('href="/methodology#population"');
  expect(page).toContain('href="/upload"');
});

test("the overview puts the observed population, window and reporting sample together", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = text(await html());
  expect(page).toContain("Characters observed 110 Nov 10, 2026 to Nov 16, 2026, UTC Rounded counts from 3 reporting installs");
  expect(page).toContain("Coverage reflects where participating players play.");
  expect(page).toContain("How we count");
});

test("factions, classes, races and level bands show rounded counts; a hidden count reads not enough reports, explained", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html();
  const words = text(page);
  expect(words).toMatch(/Hunter 65 /);
  expect(words).toMatch(/Mage not enough reports/);
  expect(words).toMatch(/Alliance 90 /);
  expect(words).toMatch(/20–29 85 /);
  // A lone band at 60 would be the total minus the others: it is hidden along with the hidden ones.
  expect(words).toMatch(/At 60 not enough reports/);
  expect(words).toContain("“not enough reports” means fewer than 10 characters, fewer than 3 installs or fewer than 3 addresses, or hidden so that a small count can't be worked out from the others");
  expect(page).toMatch(/<th scope="col"[^>]*>Class<\/th>/);
  expect(page).toContain("Factions");
  expect(page).toContain("Level bands");
  // Class share bars take the class colour; other tables keep the plain bar.
  const classes = page.slice(page.indexOf('id="classes"'), page.indexOf('id="races"'));
  expect(classes).toContain("bg-class-hunter");
  expect(classes).not.toMatch(/h-1 rounded-full bg-fg-2"/);
  const factions = page.slice(page.indexOf('id="factions"'), page.indexOf('id="classes"'));
  expect(factions).not.toContain("bg-class-");
});

test("the race and class grid is Blizzard's table per faction, with counts in the playable cells", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html();
  const grids = page.match(/<table[^>]*>\s*<caption[^>]*>[^<]*(Horde|Alliance) races and classes[\s\S]*?<\/table>/g)!;
  expect(grids).toHaveLength(2);
  const alliance = grids.find((g) => g.includes("Alliance races"))!;
  expect(text(alliance)).toMatch(/Human .*Not playable 40 /);
  // On a phone the same cells sit under the race, the playable ones only.
  const [human] = [...tablesOf(alliance)[0].querySelectorAll("tbody tr")].filter((tr) => tr.querySelector("td")!.textContent!.includes("Human"));
  const heads = [...tablesOf(alliance)[0].querySelectorAll("thead th")].map((th) => th.textContent);
  const cells = [...human.children].slice(1).flatMap((td, i) => (td.textContent === "Not playable" ? [] : [`${heads[i + 1]} ${td.textContent}`]));
  expect(cells).toContain("Hunter 40");
  expect([...human.querySelectorAll("[data-phone-classes] > div")].map((el) => `${el.children[0].textContent} ${el.children[1].textContent}`)).toEqual(cells);
  expect(alliance).toMatch(/bg-class-hunter[^>]*><\/span>[\s\S]*?Hunter<\/span>/);
  expect(alliance).toMatch(/title="Human, Hunter: 40"[^>]+background-color:rgb\(var\(--class-hunter\)/);
  expect(alliance).toMatch(/title="Human, Warrior: not enough reports">/);
  expect(alliance).toMatch(/title="Gnome, Mage: not enough reports">/);
  expect(alliance).toContain("Not playable");
  expect(alliance).toContain('<span class="sr-only">not enough reports</span>');
});

test("since launch is a second window, linked from the first and marked as the current one", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const week = await html();
  expect(week).toMatch(/<a href="\/census" [^>]*aria-current="page"/);
  const launch = await html("launch");
  expect(launch).toMatch(/<a href="\/census\?window=launch" [^>]*aria-current="page"/);
  expect(text(launch)).toContain("Characters observed 140 Nov 4, 2026 to Nov 16, 2026, UTC");
});

test("the 7-day trend lists each day, and the bias line says how many were seen and how many are uploaders' own", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const words = text(await html("launch"));
  expect(words).toContain("Nov 15, 2026 110");
  expect(words).toMatch(/Nov 10, 2026 not enough reports/);
  expect(words).toContain("79% players seen by uploaders, 21% uploaders' own characters");
});

test("no character key, install id or event id reaches the page", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = (await html()) + (await html("launch"));
  expect(page).not.toContain("install-");
  expect(page).not.toMatch(/a[1-6]00[0-9a-f]{2}/);
  expect(page).not.toContain("census:");
});

test("before launch the page says the game has not launched: no window, no dates, no collecting", async () => {
  store.loadCensus.mockResolvedValue({ rows: crowd(30, "z1", { capturedAt: "2026-10-18T10:00:00.000Z" }), dataAsOf: "2026-10-18T12:00:00.000Z" });
  const page = await html();
  expect(text(page)).toContain("WoW: Forever hasn't launched yet. The census starts counting at launch, Nov 4, 2026, 23:00 UTC");
  expect(text(page)).toContain("Not launched yet");
  expect(page).not.toContain("Still collecting");
  expect(page).not.toContain("<table");
  expect(page).not.toContain('aria-label="Census window"');
  expect(text(page)).not.toMatch(/\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}/);
  expect(page).toContain("/everloot census on");
});

test("an unreadable census says so, never a collecting page or a zero", async () => {
  store.loadCensus.mockResolvedValue({ rows: [], dataAsOf: null, unreachable: true });
  const page = await html();
  expect(page).toContain("Census data is temporarily unavailable. Please try again later.");
  expect(page).not.toMatch(/storage unreachable/i);
  expect(page).not.toContain("Still collecting");
  expect(page).not.toContain("<table");
});

test("with player pages on, the census offers the player lookup: a link to /players, which holds the one search box, and the hide link", async () => {
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html();
  expect(page).toContain("Look up a player");
  expect(page).toContain('href="/players"');
  expect(page).not.toMatch(/<form [^>]*action="\/players"/);
  expect(page).toContain('href="/players/opt-out"');
  expect(text(page)).toContain("Race, class, level, guild and the day the addon last saw them. Nothing else.");
  expect(page.indexOf('aria-label="Census overview"')).toBeLessThan(page.indexOf("Look up a player"));
});

test("with player pages off, the census says nothing about looking up players", async () => {
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "");
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html();
  expect(page).not.toContain("Look up a player");
  expect(page).not.toContain('action="/players"');
  expect(page).not.toContain('href="/players/opt-out"');
});

const filtered = async (search: Record<string, string>) => renderToStaticMarkup(await CensusPage({ searchParams: Promise.resolve(search) }));

test("every row of the census tables links to the census filtered to it, in the chosen window", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html("launch");
  expect(page).toContain('href="/census?faction=horde&amp;window=launch"');
  expect(page).toContain('href="/census?race=troll&amp;window=launch"');
  expect(page).toContain('href="/census?class=hunter&amp;window=launch"');
  expect(page).toContain('href="/census?level=60&amp;window=launch"');
  expect(page).toContain('aria-label="Census filters"');
});

test("filtered to a race: its count and share, then by class, and no day-by-day trend", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await filtered({ race: "troll", window: "launch" });
  const words = text(page);
  expect(words).toContain("About 30 characters, 21% of all characters counted.");
  // Every Troll is a Priest, so the Priest cell would be the Troll count minus zeros: the grid hides it, and so does the filter.
  expect(words).toMatch(/Troll: by class .*Priest not enough reports/);
  // Level is not crossed with race, so there is no split by level band.
  expect(words).not.toContain("by level band");
  expect(page).toContain('href="/census?race=troll&amp;class=priest&amp;window=launch"');
  expect(page).not.toContain('aria-labelledby="trend"');
  // The window tabs keep the filter.
  expect(page).toMatch(/<a href="\/census\?race=troll"/);
});

test("a filtered split names its share after the filter, not all characters in the window", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await filtered({ race: "troll", window: "launch" });
  expect(page).toContain("Troll: by class: characters and share of all Troll characters");
  expect(page).toMatch(/<th[^>]*>(?:<[^>]*>)*Share of Troll characters/);
  expect(page).not.toContain("share of all characters in the window");
});

test("a filter with no published total says so and lists the parts without a share; the ruleset says what it means", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const words = text(await filtered({ faction: "alliance", class: "hunter", ruleset: "forever" }));
  expect(words).toContain("The census does not publish one total for this combination");
  expect(words).toMatch(/Alliance Hunter: by race .*Human 40 /);
  expect(words).not.toMatch(/Alliance Hunter: by race .*Share/);
  expect(words).toContain("Ruleset: every realm counts as Forever until realms are mapped to rulesets.");
});

test("the race menu lists Skyborne under either faction filter", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  expect(await filtered({ faction: "horde" })).toContain('href="/census?faction=horde&amp;race=skyborne"');
  expect(await filtered({ faction: "alliance" })).toContain('href="/census?faction=alliance&amp;race=skyborne"');
});

test("a level band with any other filter says it is too fine to publish and shows no number", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const searches: Record<string, string>[] = [{ level: "60", faction: "alliance" }, { level: "60", race: "human" }, { level: "60", class: "warrior" }];
  for (const search of searches) {
    const page = await filtered(search);
    expect(text(page), JSON.stringify(search)).toContain("This is too fine to publish.");
    expect(page, JSON.stringify(search)).not.toContain('aria-labelledby="by-');
    expect(text(page), JSON.stringify(search)).not.toMatch(/About \d+ characters,/);
  }
  // A level band alone is a published cell.
  expect(text(await filtered({ level: "20-29" }))).toMatch(/About \d+ characters, \d+% of all characters counted\./);
});

test("a filtered page shows no number the unfiltered census hides", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  // Gnome Mage is 4 characters: hidden on the census, and still hidden however it is reached.
  const words = text(await filtered({ race: "gnome" }));
  expect(words).toMatch(/Mage not enough reports/);
  expect(text(await filtered({ race: "gnome", class: "mage" }))).toContain("Gnome Mage: not enough reports.");
});

test("the page has its own title, description and canonical", () => {
  expect(metadata.title).toBe("WoW Forever Census: Races, Classes and Levels");
  expect(metadata.description).toContain("10 characters");
  expect(metadata.alternates?.canonical).toBe("/census");
});

test("the rollup's race and class table and launch time are the ones /wow-forever shows", () => {
  expect(CENSUS_LAUNCH).toBe(new Date(LAUNCH_AT).toISOString());
  expect(CENSUS_CLASSES.map((c) => c.name)).toEqual([...CLASSES]);
  const fromRollup = CENSUS_RACES.map((r) => [r.faction, r.name, r.classes.map((c) => CENSUS_CLASSES.find((x) => x.token === c)!.name)]);
  const fromPage = Object.entries(RACES.factions).flatMap(([faction, rows]) => Object.entries(rows).map(([race, classes]) => [faction, race, [...classes]]));
  expect(fromRollup).toEqual(fromPage);
});

test("the visual census starts with the overview, faction split and daily trend and keeps its count tables", async () => {
  vi.stubEnv("BNET_CLIENT_ID", "");
  vi.stubEnv("BNET_CLIENT_SECRET", "");
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html();
  expect(page).toContain('aria-label="Census overview"');
  expect(text(page)).toContain("Characters observed 110");
  expect(text(page)).toContain("Top class shown Hunter 65");
  expect(text(page)).toContain("Top race shown Human (Alliance) 70");
  expect(page.indexOf('id="trend"')).toBeLessThan(page.indexOf('id="classes"'));
  expect(page).toContain("View class counts");
  expect(page).toContain('aria-label="Faction legend"');
  expect(page).toContain('aria-label="Classes bar chart"');
  expect(page).toContain('data-bar="Hunter"');
  expect(page).not.toContain('data-bar="Mage"');
  expect(page).toContain('aria-label="Races bar chart"');
  expect(page).toContain('aria-label="Level bands bar chart"');
  expect(page).toContain('aria-label="Daily characters line chart"');
  expect(page).toContain('data-point="2026-11-15"');
  expect(page).not.toContain('data-point="2026-11-10"');
  expect(page.match(/<table/g)).toHaveLength(7);
  expect(page).not.toContain('<img');
  const classes = page.slice(page.indexOf('aria-label="Classes bar chart"'), page.indexOf('aria-label="Races bar chart"'));
  expect(classes).toMatch(/data-bar="Hunter"[^>]*bg-class-hunter[^>]*width:100%/);
  expect(classes).toMatch(/data-bar="Warrior"[^>]*bg-class-warrior/);
  expect(classes.indexOf('data-bar="Hunter"')).toBeLessThan(classes.indexOf('data-bar="Warrior"'));
  expect(page).toContain('title="Human, Hunter: 40"');
  expect(page).toContain('title="Alliance: 90');
  const races = page.slice(page.indexOf('aria-label="Races bar chart"'), page.indexOf('aria-labelledby="grid"'));
  expect(text(races)).toContain("Human (Alliance) 70");
  const levels = page.slice(page.indexOf('aria-label="Level bands bar chart"'), page.indexOf('aria-labelledby="grid"'));
  expect(text(levels)).toContain("20–29 85");
  expect(levels).not.toContain('data-bar="At 60"');
});

test("class colour follows each class when other classes are removed; hidden counts have no mark", () => {
  const rows = [{ key: "MAGE", label: "Mage", count: null }, { key: "HUNTER", label: "Hunter", count: 65 }, { key: "WARRIOR", label: "Warrior", count: 30 }];
  const all = renderToStaticMarkup(<Bars title="Classes" rows={rows} byClass />);
  const some = renderToStaticMarkup(<Bars title="Classes" rows={rows.slice(1)} byClass />);
  for (const page of [all, some]) {
    expect(page).toMatch(/data-bar="Hunter"[^>]*bg-class-hunter/);
    expect(page).toMatch(/data-bar="Warrior"[^>]*bg-class-warrior/);
    expect(page).not.toContain('data-bar="Mage"');
    expect(text(page)).toContain("Hunter 65");
    expect(text(page)).toContain("Warrior 30");
  }
  expect(text(all)).toContain("Mage not enough reports");
});

test("a hidden faction never becomes a segment or an inferred share", () => {
  const page = renderToStaticMarkup(<Factions total={110} rows={[{ key: "Alliance", label: "Alliance", count: 90 }, { key: "Horde", label: "Horde", count: null }]} />);
  expect(page).not.toContain('aria-label="Faction split"');
  expect(text(page)).toContain("Horde: not enough reports");
  expect(text(page)).not.toContain("0%");
});

test("heatmap magnitudes use a stronger class tint for higher counts", () => {
  const low = renderToStaticMarkup(<HeatCell label="Human, Hunter" classToken="HUNTER" count={10} max={100} />);
  const high = renderToStaticMarkup(<HeatCell label="Human, Hunter" classToken="HUNTER" count={100} max={100} />);
  const opacity = (markup: string) => Number(/background-color:rgb\(var\(--class-hunter\) \/ ([\d.]+)\)/.exec(markup)?.[1]);
  expect(opacity(low)).toBeGreaterThan(0);
  expect(opacity(high)).toBeGreaterThan(opacity(low));
  expect(text(low)).toBe(" 10 ");
  expect(text(high)).toBe(" 100 ");
  expect(high).toContain("text-fg");
});

test("the daily line breaks at hidden days and never draws an empty chart as zero", () => {
  const days = [{ day: "2026-11-13", count: 10 }, { day: "2026-11-14", count: null }, { day: "2026-11-15", count: 20 }];
  const page = renderToStaticMarkup(<DailyChart days={days} />);
  const path = /<path d="([^"]*)"/.exec(page)![1];
  expect(path.match(/M/g)).toHaveLength(2);
  expect(path).not.toContain("L");
  const hidden = renderToStaticMarkup(<DailyChart days={[days[1]]} />);
  expect(text(hidden)).toContain("not enough reports");
  expect(hidden).not.toContain("<svg");
});

test("QA round 7: the daily chart's axis reads whole round numbers, never 1,947.5", () => {
  const page = renderToStaticMarkup(<DailyChart days={[{ day: "2026-11-14", count: 3895 }, { day: "2026-11-15", count: 3100 }]} />);
  const ticks = [...page.matchAll(/<text x="56"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  expect(ticks).toEqual(["0", "2,000", "4,000"]);
  const small = renderToStaticMarkup(<DailyChart days={[{ day: "2026-11-15", count: 3 }]} />);
  expect([...small.matchAll(/<text x="56"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1])).toEqual(["0", "2", "4"]);
  // A tighter round step when one fits: 2,595 tops out at 3,000, not 4,000.
  const mid = renderToStaticMarkup(<DailyChart days={[{ day: "2026-11-15", count: 2595 }]} />);
  expect([...mid.matchAll(/<text x="56"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1])).toEqual(["0", "1,500", "3,000"]);
});

test("QA round 7: today's day is drawn and labelled as partial, so it never reads as a drop", () => {
  const days = [{ day: "2026-11-14", count: 300 }, { day: "2026-11-15", count: 120 }];
  const page = renderToStaticMarkup(<DailyChart days={days} partial="2026-11-15" />);
  expect(page).toMatch(/<text[^>]*>11-15 \(so far\)<\/text>/);
  expect(page).toMatch(/<path d="M[^"]*" [^>]*stroke-dasharray="4 4"/);
  expect(page).toContain('aria-label="2026-11-15 so far: 120"');
  expect(renderToStaticMarkup(<DailyChart days={days} />)).not.toContain("so far");
});

test("QA round 7: the page marks today's day as so far in the chart and the table", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await html("launch");
  expect(page).toMatch(/Nov 16, 2026<\/span><span[^>]*> \(so far\)/);
  expect(page).not.toMatch(/2026-11-15<\/span><span[^>]*> \(so far\)/);
});

test("under a filter the page leads with that slice and leaves the overall overview out", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const page = await filtered({ class: "mage", window: "launch" });
  expect(page).toContain('aria-labelledby="filtered"');
  expect(page).not.toContain('aria-label="Census overview"');
  expect(page).not.toMatch(/<dt[^>]*>Top class shown<\/dt>/);
  expect(await html("launch")).toMatch(/<dt[^>]*>Top class shown<\/dt>/);
});

// QA round 12: Alliance 9,065 + Horde 9,865 = 18,930 against a stated 18,925. Each count is rounded on its own
// (CENSUS_ROUND_TO), so every table of counts says why its parts may not add up to the total.
test("QA round 12: each count table says counts are rounded, so parts may not add up exactly", async () => {
  store.loadCensus.mockResolvedValue(corpus(RECORDS));
  const footnote = "Counts are rounded to the nearest 5, so parts may not add up exactly.";
  const page = await html();
  for (const id of ["factions", "classes", "races", "levels"]) {
    const table = page.slice(page.indexOf(`id="${id}"`));
    expect(table.slice(0, table.indexOf("</section>"))).toContain(footnote);
  }
  expect(await filtered({ race: "troll", window: "launch" })).toContain(footnote);
});
