import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: async () => ({ unreachable: false, records: [], dataAsOf: null }), loadCompletion: async () => ({ state: null, dataAsOf: null }) },
}));
// The manifest has the wolf's family icon and Bite's spell icon; the spell names file names Bite only.
const art = vi.hoisted(() => ({ assets: null as unknown, spells: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => art.assets,
  loadSpellNames: async () => art.spells,
}));
vi.mock("next/link", () => ({ default: ({ href, children, "aria-label": label }: { href: string; children: ReactNode; "aria-label"?: string }) => <a href={href} aria-label={label}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
vi.mock("@/components/ui/OpenData", () => ({ default: ({ text }: { text: string }) => <pre data-open-data>{text}</pre> }));

import HolidayPage, { generateMetadata as holidayMeta } from "./holidays/[id]/page";
import HolidayListPage from "./holidays/page";
import PetFamilyPage from "./pet-families/[id]/page";
import PetFamilyListPage from "./pet-families/page";
import { siteSearch } from "@/lib/site-search";
import { HOLIDAY_PLACES, NO_DATES, holidayEntries, holidayStatus, holidayTitle, lastsLabel, startLabel, statusLabel } from "@/lib/world-events";

const page = async (el: Promise<ReactNode> | ReactNode) => renderToStaticMarkup(await el);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const factOf = (out: string, label: string) => new RegExp(`>${label}</dt><dd[^>]*>(.*?)</dd>`).exec(out)?.[1] ?? "";

beforeEach(() => {
  art.assets = { familyIcons: new Map([[1, "https://a.test/icons/132203.webp"]]), spellIcons: new Map([[17253, "https://a.test/icons/132278.webp"]]) };
  art.spells = { version: "1.60.1.71091", names: new Map([[17253, "Bite"], [17255, "Bite"]]) };
});

test("starts and durations read as the game would say them, in server time", () => {
  expect(startLabel({ month: 12, day: 15, hour: 6, minute: 0 })).toBe("Every year on 15 December at 06:00");
  expect(startLabel({ weekday: 0, hour: 14, minute: 0 })).toBe("Every Sunday at 14:00");
  expect(startLabel({ year: 2025, month: 1, day: 6, hour: 4, minute: 0 })).toBe("6 January 2025 at 04:00");
  expect([lastsLabel(432), lastsLabel(2), lastsLabel(24), lastsLabel(undefined)]).toEqual(["18 days", "2 hours", "1 day", null]);
});

test("a holiday page: the files' text in the box, when it starts and how long it lasts, labelled unconfirmed", async () => {
  const out = await page(HolidayPage(params("141-feast-of-winter-veil")));
  expect(out).toMatch(/<h1[^>]*>Feast of Winter Veil<\/h1>/);
  expect(out).toContain("Greatfather Winter is visiting");
  expect(factOf(out, "Repeats")).toContain("Every year on 15 December at 06:00");
  expect(factOf(out, "Lasts")).toBe("18 days");
  expect(out).toContain("found in game files, unconfirmed");
  expect((await holidayMeta(params("141-feast-of-winter-veil"))).description).toContain("Found in game files, unconfirmed");
});

test("a Darkmoon Faire page lists the files' single dates as just that, says the next one is not confirmed, and links the site's Faire guide", async () => {
  const out = await page(HolidayPage(params("263-darkmoon-faire")));
  expect(factOf(out, "Next start")).toBe("Dates not confirmed");
  expect(factOf(out, "Dates in the files")).toContain("6 January 2025 at 04:00");
  expect(out).toContain("no rule for when it repeats");
  // Failed before: "starting 6 January 2025", as if that were its next date.
  expect(out).not.toMatch(/starting \d/);
  expect(out).toMatch(/<h1[^>]*>Darkmoon Faire \(Elwynn Forest\)<\/h1>/);
  expect(factOf(out, "Guide")).toContain('href="/guides/darkmoon-faire"');
});

test("a holiday or family id the files do not list is a 404, and a wrong slug redirects", async () => {
  await expect(page(HolidayPage(params("1")))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page(HolidayPage(params("141")))).rejects.toThrow("REDIRECT /database/holidays/141-feast-of-winter-veil");
  await expect(page(PetFamilyPage(params("16-voidwalker")))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a pet family page: its icon, hunters and abilities, with each rank a link and the scaling spell left out", async () => {
  const out = await page(PetFamilyPage(params("1-wolf")));
  expect(out).toMatch(/<h1[^>]*>Wolf<\/h1>/);
  expect(out).toContain('src="https://a.test/icons/132203.webp"');
  expect(factOf(out, "Tamed by")).toContain('href="/classes/hunter"');
  expect(out).toContain('<a href="/database/spells/17253">Bite</a>');
  // Bite's ranks link their own pages, first rank first; no raw id list.
  expect(out).toContain('<a href="/database/spells/17253" aria-label="Bite rank 1"');
  expect(out).toContain('<a href="/database/spells/17255" aria-label="Bite rank 2"');
  expect(out).not.toContain("17253, 17255");
  // The passive every family carries is the game's own pet scaling, not an ability.
  expect(out).not.toContain("/database/spells/415429");
  expect(out).not.toContain("Skill line");
  // An ability the names file names no rank of goes by its first rank's id, its ranks still together.
  expect(out).toContain('<a href="/database/spells/24604">Spell 24604</a>');
  expect(out).toContain('<a href="/database/spells/24597" aria-label="Spell 24604 rank 4"');
});

test("a pet ability's ranks follow the files' rank chain, not their ids", async () => {
  art.spells = { version: "1.60.1.71091", names: new Map([24604, 24605, 24603, 24597].map((spell) => [spell, "Furious Howl"])) };
  const out = await page(PetFamilyPage(params("1-wolf")));
  const howl = [...out.matchAll(/href="\/database\/spells\/(\d+)" aria-label="Furious Howl rank (\d)"/g)].map((m) => [Number(m[2]), Number(m[1])]);
  // Rank 4 has the lowest id.
  expect(howl.slice(0, 4)).toEqual([[1, 24604], [2, 24605], [3, 24603], [4, 24597]]);
});

test("a pet ability with names for only some ranks keeps one row and the ranks' real numbers", async () => {
  art.spells = { version: "1.60.1.71091", names: new Map([[17255, "Bite"], [17256, "Bite"]]) };
  const out = await page(PetFamilyPage(params("1-wolf")));
  expect(out).toContain('<a href="/database/spells/17253">Bite</a>');
  expect(out).toContain('<a href="/database/spells/17253" aria-label="Bite rank 1"');
  expect(out).toContain('<a href="/database/spells/17255" aria-label="Bite rank 2"');
  expect(out).toContain('<a href="/database/spells/17256" aria-label="Bite rank 3"');
  expect(out).not.toContain(">Spell 17253<");
});

test("the lists: holidays with their repeat rule, families with their icon, demons left out", async () => {
  const holidays = await page(HolidayListPage());
  expect(holidays).toContain('href="/database/holidays/301-stranglethorn-fishing-extravaganza"');
  expect(holidays).toContain("Every Sunday at 14:00");
  const families = await page(PetFamilyListPage());
  expect(families).toContain("Hunter pet families in the game files: 19");
  expect(families).toContain('src="https://a.test/icons/132203.webp"');
  expect(families).not.toContain("Voidwalker");
});

test("search finds holidays and pet families by name or id", async () => {
  expect((await siteSearch("winter veil", { only: "holiday" }))[0]).toMatchObject({ type: "holiday", heading: "Holidays and world events" });
  expect((await siteSearch("winter veil", { only: "holiday" }))[0].results[0].href).toBe("/database/holidays/141-feast-of-winter-veil");
  expect((await siteSearch("wolf", { only: "family" }))[0].results[0]).toMatchObject({ label: "Wolf", href: "/database/pet-families/1-wolf", exact: true });
});

afterEach(() => vi.useRealTimers());

const event = (id: number) => holidayEntries()!.find((h) => h.id === id)!;
const said = (id: number, iso: string) => statusLabel(holidayStatus(event(id), new Date(iso)));

test("a holiday is running only between its start and its end in server time, in every region", () => {
  // Winter Veil: 15 December 06:00, 18 days. Paris is UTC+1 in winter, Los Angeles UTC-8.
  expect(said(141, "2026-12-15T04:59:59Z")).toBe("15 December 2026 at 06:00");
  expect(said(141, "2026-12-15T05:00:00Z")).toBe("Running in some regions, 15 December 2026 at 06:00 to 2 January 2027 at 06:00");
  expect(said(141, "2026-12-15T14:00:00Z")).toBe("Running now, until 2 January 2027 at 06:00");
  expect(said(141, "2026-12-23T12:00:00Z")).toBe("Running now, until 2 January 2027 at 06:00");
  // It crosses New Year: still the one that started last December, on both sides of midnight.
  expect(said(141, "2027-01-01T12:00:00Z")).toBe("Running now, until 2 January 2027 at 06:00");
  expect(said(141, "2027-01-02T04:59:59Z")).toBe("Running now, until 2 January 2027 at 06:00");
  expect(said(141, "2027-01-02T05:00:00Z")).toMatch(/^Running in some regions/);
  expect(said(141, "2027-01-02T14:00:00Z")).toBe("15 December 2027 at 06:00");
});

test("a weekly event names its next day, and runs for its own two hours", () => {
  // Sunday 27 December 2026, 14:00: Paris 13:00Z, Los Angeles 22:00Z. The two hours never overlap.
  expect(said(301, "2026-12-23T12:00:00Z")).toBe("27 December 2026 at 14:00");
  expect(said(301, "2026-12-27T13:30:00Z")).toBe("Running in some regions, 27 December 2026 at 14:00 to 27 December 2026 at 16:00");
  // Over in Paris, not begun in Los Angeles: the next one is still today's, not next Sunday's.
  expect(said(301, "2026-12-27T15:00:00Z")).toBe("27 December 2026 at 14:00");
  expect(said(301, "2026-12-27T18:00:00Z")).toBe("27 December 2026 at 14:00");
  expect(said(301, "2026-12-27T21:59:59Z")).toBe("27 December 2026 at 14:00");
  expect(said(301, "2026-12-27T22:00:00Z")).toMatch(/^Running in some regions, 27 December 2026 at 14:00/);
  expect(said(301, "2026-12-28T00:00:00Z")).toBe("3 January 2027 at 14:00");
  expect(said(301, "2026-12-28T12:00:00Z")).toBe("3 January 2027 at 14:00");
});

test("no event the files give single dates for is told a next date; one inside its own dates is running", () => {
  const dated = holidayEntries()!.filter((h) => h.starts.every((s) => s.year !== undefined));
  expect(dated.length).toBeGreaterThan(5);
  const now = new Date("2026-12-23T12:00:00Z");
  for (const h of dated) expect(["unknown", "running", "changing"], h.name).toContain(holidayStatus(h, now).state);
  expect(said(181, "2026-12-23T12:00:00Z")).toBe(NO_DATES);
  const once = { id: 1, name: "Once", hours: 24, starts: [{ year: 2026, month: 12, day: 22, hour: 20, minute: 0 }] } as unknown as Parameters<typeof holidayStatus>[0];
  expect(statusLabel(holidayStatus(once, now))).toBe("Running now, until 23 December 2026 at 20:00");
  expect(statusLabel(holidayStatus(once, new Date("2026-12-25T12:00:00Z")))).toBe(NO_DATES);
});

test("events that share a name are told apart by what the files say, and only those", () => {
  const all = holidayEntries()!;
  const titles = all.map((h) => holidayTitle(h, all));
  expect(new Set(titles).size).toBe(titles.length);
  expect(titles).toEqual(expect.arrayContaining(["Darkmoon Faire (Elwynn Forest)", "Darkmoon Faire (Thunder Bluff)", "Call to Arms: Arathi Basin (100 hours)", "Call to Arms: Arathi Basin (7 days)", "Feast of Winter Veil"]));
  for (const [id, place] of Object.entries(HOLIDAY_PLACES)) expect(event(Number(id)).description, id).toContain(place);
});

test("the holiday list on 23 December: Winter Veil is running, and no past date reads as a start", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
  const out = await page(HolidayListPage());
  expect(out).toContain("Running now, until 2 January 2027 at 06:00");
  expect(out).toContain(NO_DATES);
  expect(out).toContain("Darkmoon Faire (Elwynn Forest)");
  // The phone's line under the name carries the same dates, and the name still opens the page with all of them.
  expect(out).toMatch(/class="dt-meta">[^<]*Running now, until 2 January 2027 at 06:00[^<]*ID 141</);
  expect(out).toContain('href="/database/holidays/141-feast-of-winter-veil"');
  // Failed before: "16 April 2006", "27 January 2006", "1 May 2023", "9 September 2019".
  expect(out).not.toMatch(/\b20(?:0\d|1\d|2[0-5])\b/);
});
