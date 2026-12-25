import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server.edge";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { BlizzardHistoryPrice, BlizzardPrice } from "@/lib/blizzard-auctions";
import { lostOnPhone } from "@/test/phone-facts";

const blizzard = vi.hoisted(() => ({ load: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/blizzard-auctions", () => ({ loadBlizzardPrices: blizzard.load, loadBlizzardHistory: blizzard.history }));
vi.mock("@/lib/shown-item-names", () => ({
  loadShownNames: async () => ({ agreed: new Map([[2589, "Linen Cloth"]]), matched: null }),
}));
vi.mock("@/lib/item-icons", () => ({ shownItemIcons: async () => ({ icons: new Map([[2589, "https://assets.example/linen.webp"]]), unknown: new Set() }) }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
}));

import BlizzardAuctionPage, { dynamic, generateMetadata } from "./page";
import { BlizzardAuctions } from "./blizzard-auctions";
import { utcStamp } from "@/lib/time";

// Invented Blizzard rows. House 110's items and commodities were published at different times.
const rows: BlizzardPrice[] = [
  { region: "us", houseId: 110, houseName: "Alliance Auction House", snapshotAt: "2026-11-13T12:22:37.000Z", minUnit: 31_337, typicalUnit: 42_424, quantity: 1_234, auctions: 17 },
  { region: "eu", houseId: 116, houseName: "Blackwater Auction House", snapshotAt: "2026-11-13T12:20:05.000Z", minUnit: 31_338, typicalUnit: 42_425, quantity: 3, auctions: 2 },
];

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const dom = (html: string) => new JSDOM(html).window.document;
/** The icon is read inside Suspense, which only a streaming render waits for. */
const html = async (node: ReactNode) => new Response(await renderToReadableStream(node)).text();
const render = async (id = "2589", search?: Record<string, string>) => html(await BlizzardAuctionPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(search ?? {}) }));

beforeEach(() => {
  blizzard.load.mockReset().mockResolvedValue({ ok: true, rows });
  blizzard.history.mockReset().mockResolvedValue({ ok: true, rows: [] });
  vi.stubEnv("NEXT_PUBLIC_ADSENSE_CLIENT", "ca-pub-test");
});
afterEach(() => vi.unstubAllEnvs());

test("each region has its own table, each row keeps its own time, and the house links to its market", () => {
  const doc = dom(renderToStaticMarkup(<BlizzardAuctions read={{ ok: true, rows }} />));
  expect([...doc.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Every US house", "Every EU house"]);
  const trs = [...doc.querySelectorAll("tbody tr")];
  expect(trs.map((tr) => tr.textContent)).toEqual([expect.stringContaining("PvP, Alliance"), expect.stringContaining("PvP, Blackwater")]);
  expect(trs.map((tr) => tr.querySelector("time")!.getAttribute("datetime"))).toEqual(["2026-11-13T12:22:37.000Z", "2026-11-13T12:20:05.000Z"]);
  for (const table of doc.querySelectorAll("table")) expect(lostOnPhone(table)).toEqual([]);
  expect(doc.querySelector("tbody a")).toBeNull();
  const linked = dom(renderToStaticMarkup(<BlizzardAuctions read={{ ok: true, rows }} itemId={2589} />));
  expect(linked.querySelector("tbody a")!.getAttribute("href")).toBe("/blizzard-auctions/2589?region=us&house=110");
  expect(utcStamp("2026-01-02T03:04:59Z")).toBe("Jan 2, 2026, 03:04 UTC");
});

test("rows run US then EU, each by ruleset then faction, and an unknown house keeps Blizzard's name", () => {
  const at = "2026-11-13T12:20:05.000Z";
  const row = (region: "us" | "eu", houseId: number, houseName: string): BlizzardPrice =>
    ({ region, houseId, houseName, snapshotAt: at, minUnit: 1, typicalUnit: 1, quantity: 1, auctions: 1 });
  const read = { ok: true as const, rows: [
    row("eu", 113, "Horde Auction House"), row("us", 999, "Alliance Auction House"), row("us", 124, "Horde Auction House"),
    row("us", 111, "Alliance Auction House"), row("us", 110, "Alliance Auction House"), row("us", 121, "Blackwater Auction House"),
  ] };
  const doc = dom(renderToStaticMarkup(<BlizzardAuctions read={read} />));
  expect([...doc.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")!.querySelector("span > span, span > a")!.textContent)).toEqual([
    "PvP, Alliance", "Normal, Alliance", "Roleplay, Blackwater", "Roleplay PvP, Horde", "Alliance, house 999", "PvP, Horde",
  ]);
});

test("a failed read says it could not be read, apart from an item with no data yet", () => {
  const unread = dom(renderToStaticMarkup(<BlizzardAuctions read={{ ok: false }} />));
  const empty = dom(renderToStaticMarkup(<BlizzardAuctions read={{ ok: true, rows: [] }} />));
  expect(unread.querySelector("[data-blizzard-auctions]")!.getAttribute("data-blizzard-auctions")).toBe("unread");
  expect(unread.querySelector("h2")!.textContent).toBe("Blizzard auction house data could not be read");
  expect(empty.querySelector("[data-blizzard-auctions]")!.getAttribute("data-blizzard-auctions")).toBe("empty");
  expect(empty.querySelector("h2")!.textContent).toBe("No Blizzard auction house data for this item yet");
  for (const doc of [unread, empty]) expect(doc.querySelector("table")).toBeNull();
});

test("the page credits Blizzard, names the item, links back with a plain link and places no ad", async () => {
  const html = await render();
  expect(blizzard.load).toHaveBeenCalledWith(2589);
  const doc = dom(html);
  expect(doc.querySelector("h1")!.textContent).toBe("Linen Cloth");
  expect(doc.querySelector('img[src*="linen.webp"]')).not.toBeNull();
  expect(doc.body.textContent).toContain("Data from Blizzard Entertainment");
  expect(doc.querySelector('[data-blizzard-auctions="rows"]')).not.toBeNull();
  expect(doc.querySelector('a[href="/database/items/2589"]')!.textContent).toBe("See prices from players' scans");
  expect(doc.querySelector('a[href="/blizzard-auctions"]')).not.toBeNull();
  expect(blizzard.history).toHaveBeenCalledWith(2589);
  expect(html).not.toMatch(/adsbygoogle|googlesyndication/);
  expect(doc.querySelector('aside[aria-label="Advertisement"]')).toBeNull();
  // Each state carries the credit and no ad.
  for (const read of [{ ok: false }, { ok: true, rows: [] }]) {
    blizzard.load.mockResolvedValue(read);
    const other = await render();
    expect(other).toContain("Data from Blizzard Entertainment");
    expect(other).not.toMatch(/adsbygoogle|googlesyndication/);
  }
  await expect(render("weapons")).rejects.toThrow("NOT_FOUND");
  await expect(render("0")).rejects.toThrow("NOT_FOUND");
});

test("the page is rendered per request, kept out of search, and its title names the item", async () => {
  expect(dynamic).toBe("force-dynamic");
  const metadata = await generateMetadata({ params: Promise.resolve({ id: "2589" }) });
  expect(metadata.robots).toEqual({ index: false, follow: false });
  expect(metadata.title).toBe("Linen Cloth: Blizzard auction house data");
  expect((await generateMetadata({ params: Promise.resolve({ id: "77" }) })).title).toBe("Item 77: Blizzard auction house data");
  // An id the page refuses gets the plain title, never a read.
  expect((await generateMetadata({ params: Promise.resolve({ id: "0" }) })).title).toBe("Blizzard auction house data");
});

test("nothing in the route's tree can place an ad", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  for (const file of readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))) {
    expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/AdSlot|adsbygoogle|googlesyndication|OptionalScripts|CookieConsent/);
  }
});

const NOW = "2026-11-13T13:00:00.000Z";
const house = (houseId: number, minUnit: number, snapshotAt = "2026-11-13T12:20:00.000Z"): BlizzardPrice =>
  ({ region: "us", houseId, houseName: "Alliance Auction House", snapshotAt, minUnit, typicalUnit: minUnit + 5, quantity: 2, auctions: 1 });
const table = (list: BlizzardPrice[], market = { region: "us" as const, house: 110 }) => dom(renderToStaticMarkup(<BlizzardAuctions read={{ ok: true, rows: list }} itemId={2589} market={market} />));
const tagged = (doc: Document, tag: string) => [...doc.querySelectorAll("tbody tr")].filter((tr) => [...tr.querySelectorAll("td:first-child span")].some((el) => el.textContent === tag));

describe("the cheapest house", () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });
  test("is the lowest recent buyout, the whole row tinted and named in words, with ties all named", () => {
    const doc = table([house(110, 30), house(111, 20), house(113, 20)]);
    expect(tagged(doc, "Cheapest")).toHaveLength(2);
    expect(doc.querySelectorAll('tbody tr[class~="bg-accent/10"]')).toHaveLength(2);
    expect(tagged(doc, "Shown above").map((tr) => tr.textContent)).toEqual([expect.stringContaining("PvP, Alliance")]);
  });
  test("is nobody alone, nobody when every house asks the same, and never a price over 3 hours old", () => {
    expect(tagged(table([house(110, 30)]), "Cheapest")).toHaveLength(0);
    expect(tagged(table([house(110, 30), house(111, 30)]), "Cheapest")).toHaveLength(0);
    const doc = table([house(110, 30), house(111, 20), house(113, 1, "2026-11-13T09:00:00.000Z")]);
    expect(tagged(doc, "Cheapest").map((tr) => tr.textContent)).toEqual([expect.stringContaining("Normal, Alliance")]);
    expect(doc.body.textContent!.match(/Over 3 hours old/g)!.length).toBeGreaterThan(0);
    expect(tagged(table([house(110, 30), house(113, 1, "2026-11-13T09:00:00.000Z")]), "Cheapest")).toHaveLength(0);
  });
});

test("a house publishing an item twice is not compared with itself, and only the quote on top is marked", async () => {
  on("2026-11-13");
  const at = "2026-11-13T17:30:00.000Z", two = [house(110, 90, at), house(110, 50, at)];
  const doc = table(two);
  expect(tagged(doc, "Cheapest")).toHaveLength(0);
  expect(tagged(doc, "Shown above").map((tr) => tr.textContent)).toEqual([expect.stringContaining("50")]);
  blizzard.load.mockResolvedValue({ ok: true, rows: two });
  expect(dom(await render("2589", MARKET)).querySelector("[data-market-facts] dd")!.textContent).toContain("50");
  // Against another house, only its cheaper listing is named.
  expect(tagged(table([...two, house(111, 70, at)]), "Cheapest").map((tr) => tr.textContent)).toEqual([expect.stringContaining("50")]);
  // A recent quote is shown before a cheaper old one.
  expect(tagged(table([house(110, 10, "2026-11-13T09:00:00.000Z"), house(110, 60, at)]), "Shown above").map((tr) => tr.textContent)).toEqual([expect.stringContaining("60")]);
});

test("a chosen market shows its region only, and says so when that region has none", () => {
  expect([...table(rows).querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Every US house"]);
  const none = table([rows[1]]);
  expect(none.querySelector("table")).toBeNull();
  expect(none.body.textContent).toContain("No US house lists this item");
});

test("a phone keeps both prices as columns under a gold, and folds them with the other facts above it", () => {
  const cells = (list: BlizzardPrice[]) => [...table(list).querySelectorAll("tbody tr:first-child td")].map((td) => td.classList.contains("dt-fold") || td.classList.contains("hidden"));
  expect(cells([house(110, 30)])).toEqual([false, false, false, true, true]);
  const dear = table([house(110, 30), house(111, 31_337)]);
  expect(lostOnPhone(dear.querySelector("table")!)).toEqual([]);
  expect(cells([house(110, 30), house(111, 31_337)])).toEqual([false, true, true, true, true]);
});

const MARKET = { region: "us", house: "110" };
/** The chart ends today, so its tests set the day. */
const on = (day: string) => vi.useFakeTimers({ now: new Date(`${day}T18:00:00.000Z`), toFake: ["Date"] });
afterEach(() => { vi.useRealTimers(); });
const dayRow = (day: string, minUnit: number, over: Partial<BlizzardHistoryPrice> = {}): BlizzardHistoryPrice =>
  ({ region: "us", houseId: 110, houseName: "Alliance Auction House", kind: "commodities", day, snapshotAt: `${day}T23:10:00.000Z`, minUnit, typicalUnit: minUnit * 2, quantity: 4, auctions: 2, ...over });

test("a market page runs item, picker, facts, chart, recent days, then every house", async () => {
  on("2026-11-13");
  blizzard.history.mockResolvedValue({ ok: true, rows: Array.from({ length: 12 }, (_, i) => dayRow(`2026-11-${String(i + 1).padStart(2, "0")}`, 100 + i)) });
  const doc = dom(await render("2589", MARKET));
  const order = ["h1", "[data-market-picker]", "[data-market-facts]", "figure", "[data-market-history] table", "[data-disclosure]", "[data-blizzard-auctions]"].map((s) => doc.querySelector(s)!);
  for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & 4, String(i)).toBe(4);
  expect([...doc.querySelectorAll("[data-market-facts] dt")].map((d) => d.textContent)).toEqual(["Lowest buyout", "Typical", "Units listed", "Updated"]);
  const [recent, all] = doc.querySelectorAll("[data-market-history] table");
  expect([...recent.querySelectorAll("tbody time")].map((t) => t.getAttribute("datetime")).slice(0, 2)).toEqual(["2026-11-12", "2026-11-11"]);
  expect(recent.querySelectorAll("tbody tr")).toHaveLength(9);
  expect(all.querySelectorAll("tbody tr")).toHaveLength(12);
  expect(doc.querySelector("[data-disclosure] summary h3")!.textContent).toBe("Show all 12 days");
  expect(doc.body.textContent).toContain("Days without a stored listing are left out");
  // The way back to both regions and every house's days.
  expect(doc.querySelector('a[href="/blizzard-auctions/2589"]')).not.toBeNull();
});

test("a missing day is a gap in the line, a stray high day a hollow dot with its price in words", async () => {
  on("2026-11-24");
  const days = Array.from({ length: 24 }, (_, i) => i + 1).filter((d) => d !== 10);
  blizzard.history.mockResolvedValue({ ok: true, rows: days.map((d) => dayRow(`2026-11-${String(d).padStart(2, "0")}`, d === 20 ? 9_000 : 50)) });
  const doc = dom(await render("2589", MARKET));
  expect(doc.querySelectorAll('[data-history-line="min"]')).toHaveLength(2);
  expect(doc.querySelectorAll("[data-history-clipped]").length).toBe(2);
  expect(doc.querySelector("figure ul")!.textContent).toContain("Nov 20: lowest buyout 90s 0c, above the chart");
  expect([...doc.querySelectorAll("[data-history-tick]")].at(-1)!.textContent).toBe("0c");
});

test("the last 30 days end today: days since the last listing are an empty stretch", async () => {
  on("2026-11-29");
  blizzard.history.mockResolvedValue({ ok: true, rows: [dayRow("2026-11-02", 50), dayRow("2026-11-05", 50)] });
  const doc = dom(await render("2589", MARKET));
  expect(doc.querySelector("figure svg title")!.textContent).toContain("Oct 30, 2026 to Nov 29, 2026");
  const dots = [...doc.querySelectorAll<HTMLElement>('[data-history-dot="min"]')].map((dot) => parseFloat(dot.style.left));
  expect(dots).toEqual([expect.closeTo(10, 5), expect.closeTo(20, 5)]);
});

test("one stray day among few leaves the other days their scale", async () => {
  on("2026-11-12");
  blizzard.history.mockResolvedValue({ ok: true, rows: Array.from({ length: 11 }, (_, i) => dayRow(`2026-11-${String(i + 1).padStart(2, "0")}`, i === 6 ? 90_000 : 50, i === 6 ? { typicalUnit: 90_000 } : {})) });
  const doc = dom(await render("2589", MARKET));
  expect(doc.querySelectorAll("[data-history-clipped]")).toHaveLength(2);
  expect(doc.querySelector("[data-history-tick]")!.textContent).toBe("1s");
  expect(doc.querySelector("figure ul")!.textContent).toContain("Nov 7: typical 9g");
});

test("an item sold both ways keeps two charts, each named", async () => {
  on("2026-11-13");
  blizzard.history.mockResolvedValue({ ok: true, rows: [dayRow("2026-11-12", 10), dayRow("2026-11-12", 90, { kind: "items" })] });
  const doc = dom(await render("2589", MARKET));
  expect([...doc.querySelectorAll("figure h2")].map((h) => h.textContent)).toEqual(["Last 30 days, Items", "Last 30 days, Commodities"]);
});

test("an unread history, an unread price and a market without a quote each say so", async () => {
  for (const [reason, words] of [["unavailable", "not available yet"], ["failed", "could not be read. Try again"]] as const) {
    blizzard.history.mockResolvedValue({ ok: false, reason });
    expect(await render("2589", MARKET)).toContain(words);
  }
  blizzard.history.mockResolvedValue({ ok: true, rows: [] });
  expect(await render("2589", MARKET)).toContain("No Blizzard auction house history for this item in US · PvP, Alliance yet.");
  expect(await render("2589", { region: "eu", house: "110" })).toContain("No Blizzard quote for this item in the selected market.");
  blizzard.load.mockResolvedValue({ ok: false });
  expect(await render("2589", MARKET)).toContain("The selected market could not be read.");
});

test("without a market nothing is chosen for the player and both regions show", async () => {
  const doc = dom(await render());
  expect(doc.querySelector("[data-market-facts]")).toBeNull();
  expect(doc.querySelectorAll("input[checked]")).toHaveLength(0);
  expect(doc.querySelector("select option")!.textContent).toBe("Choose a house");
  expect(doc.querySelector("[data-market-submit]")).not.toBeNull();
  expect([...doc.querySelectorAll("[data-region] h2")].map((h) => h.textContent)).toEqual(["Every US house", "Every EU house"]);
});
