import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { emptyMarket, foldMarket } from "@kb/market";

const store = vi.hoisted(() => ({ loadMarket: vi.fn(), boards: vi.fn(), live: vi.fn(), reportDates: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadMarket: store.loadMarket },
}));
// The page reads the stored boards alone; the live reader must never be asked, and no board may be built here.
vi.mock("@/lib/market-boards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/market-boards")>()),
  storedMarketBoards: store.boards,
  loadMarketBoards: store.live,
}));
vi.mock("@/lib/auction-house", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auction-house")>();
  return { ...real, realmBoards: vi.fn(real.realmBoards) };
});
vi.mock("@/lib/auction-report-store", () => ({ reportDates: store.reportDates }));
// Names come from the stored boards; the art is the item pages' own stored file, not read here.
vi.mock("../../art", () => ({
  itemArt: async () => ({ assets: null, tips: new Map() }),
  auctionNames: async (ids: number[], _tips: unknown, stored?: ReadonlyMap<number, string | null> | null) =>
    new Map(ids.flatMap((id) => (stored?.get(id) ? [[id, stored.get(id)!] as [number, string]] : []))),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  permanentRedirect: (url: string) => { throw new Error(`PERMANENT ${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/",
}));

import MarketChangesPage, { generateMetadata } from "./page";
import { boardsFromFile, buildMarketBoards, parseBoards } from "@/lib/market-boards";
import * as auctionHouse from "@/lib/auction-house";
import { moneyHtml } from "@/test/money";
import { utcDay } from "@/lib/time";

// A fixed clock: the page's "today" and the expected days must match, even when the run crosses midnight UTC.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
afterAll(() => vi.useRealTimers());
const now = new Date();
const day = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000 - 60_000).toISOString();
/** One full scan per install; `items` are [itemId, unit market value, units]. */
const scans = (realm: string, faction: "Horde" | "Alliance", daysAgo: number, items: [number, number, number?][], installs = ["install-a", "install-b", "install-c"]) =>
  installs.map((installId) => ({
    kind: "auction_snapshot", installId, capturedAt: at(daysAgo), realm, faction,
    items: items.map(([id, value, units]) => [id, 2, units ?? 40, value, value]),
  }));

// Made-up ids. Horde: 101 rises, 102 falls, 103 is new, 104 has no baseline, 105 is thin today. Alliance: 101 is new.
const state = foldMarket(emptyMarket(), [
  ...scans("Forever", "Horde", 7, [[101, 100], [102, 200], [105, 50]]),
  ...scans("Forever", "Horde", 20, [[104, 100]]),
  ...scans("Forever", "Horde", 0, [[101, 125], [102, 150], [103, 10], [104, 130], [105, 900, 3]]),
  ...scans("Forever", "Alliance", 0, [[101, 300]]),
], now);
const NAMES = new Map([[101, "Made-up Cloth"], [102, "Made-up Herb"]]);
const names = async (ids: number[]) => new Map(ids.map((id) => [id, { name: NAMES.get(id) ?? null, quality: NAMES.has(id) ? "common" : null }]));

const props = (realm: string, search: Record<string, string> = {}) => ({ params: Promise.resolve({ realm }), searchParams: Promise.resolve(search) });
const page = async (realm: string, search: Record<string, string> = {}) => renderToStaticMarkup(await MarketChangesPage(props(realm, search)));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

beforeEach(async () => {
  store.loadMarket.mockReset().mockResolvedValue({ state, dataAsOf: at(0) });
  const view = boardsFromFile(parseBoards(JSON.stringify(await buildMarketBoards(state, at(0), now, names)))!);
  vi.mocked(auctionHouse.realmBoards).mockClear();
  store.boards.mockReset().mockResolvedValue(view);
  store.live.mockReset().mockImplementation(async () => { throw new Error("the live boards must not be read"); });
  store.reportDates.mockReset().mockResolvedValue([day(0)]);
});

test("the stored boards path: risers, fallers and the rows without a comparison, each with its days, scope and state", async () => {
  const html = await page("forever");
  const t = text(moneyHtml(html));
  // The house the URL does not name is the busiest; every number names it.
  expect(t).toContain("Horde auction house");
  expect(t).toContain(`End: ${utcDay(day(0))}`);
  expect(t).toContain(`Start: ${utcDay(day(7))}`);
  expect(html).toContain('href="/tools/auctions/forever/101?house=horde"');
  expect(t).toMatch(/Made-up Cloth.*1s .*1s 25c.*\+25%.*rose/);
  expect(t).toMatch(/Made-up Herb.*2s .*1s 50c.*−25%.*fell/);
  expect(t).toContain(`${utcDay(day(7))} → ${utcDay(day(0))}`);
  expect(t).toMatch(/Item 103.*new/);
  expect(t).toMatch(/Item 104.*no baseline/);
  expect(t).toMatch(/Item 105.*3 \(thin\).*thin/);
  expect(t).toContain("new: first public day inside the last 7 days");
  expect(t).toContain("1 riser · Forever, Horde auction house");
  expect(t).toContain("3 items: 1 new, 1 thin, 1 no baseline");
  expect(t).toContain("Units listed are offered inventory on the scan day, not sales");
  // The header names the newest scan day, the same source every Auction House page reads.
  expect(t).toContain("Newest scan Nov 20, 2026");
  expect(t).not.toContain("Scans up to");
  expect(html).toContain(`href="/tools/auctions/report/${day(0)}"`);
  expect(html).toContain('href="/tools/auctions/forever?house=horde"');
  // Only the stored file was read: no live boards, no board built from the rollup.
  expect(store.live).not.toHaveBeenCalled();
  expect(auctionHouse.realmBoards).not.toHaveBeenCalled();

  const alliance = text(await page("forever", { house: "alliance" }));
  expect(alliance).toContain("Alliance auction house");
  // Nothing moved there: one message says so, with no empty Risers and Fallers tables.
  expect(alliance).toContain("No price changes to show for Forever, Alliance auction house");
  expect(alliance).not.toMatch(/Risers|Fallers|0 risers|0 fallers|Days compared/);
  expect(alliance).toMatch(/Made-up Cloth.*new/);
  // No report for the week's end day: no link.
  store.reportDates.mockResolvedValue([]);
  expect(await page("forever")).not.toContain("/tools/auctions/report/");
});

test("with every row stale the explanation names the newest scan day instead of blank dates", async () => {
  // Five days on, no house was scanned since 20 Nov: nothing has a current week end.
  vi.setSystemTime(new Date("2026-11-25T12:00:00Z"));
  try {
    const t = text(await page("forever"));
    expect(t).not.toMatch(/End: ,|Start: ,/);
    expect(t).toContain("No price changes to show for Forever, Horde auction house");
    expect(t).not.toMatch(/Risers|Fallers|0 risers|Days compared/);
    expect(t).toContain("No week comparison: the newest scan in this house is Nov 20, 2026, older than yesterday (UTC), so the week has no current end.");
    expect(t).toContain("Newest scan Nov 20, 2026");
  } finally {
    vi.setSystemTime(now);
  }
});

test("with moves on one side only, the other side is a sentence, not an empty table", async () => {
  const rising = foldMarket(emptyMarket(), [...scans("Forever", "Horde", 7, [[101, 100]]), ...scans("Forever", "Horde", 0, [[101, 125]])], now);
  store.boards.mockResolvedValue(boardsFromFile(parseBoards(JSON.stringify(await buildMarketBoards(rising, at(0), now, names)))!));
  const t = text(await page("forever"));
  expect(t).toContain("1 riser · Forever, Horde auction house");
  expect(t).toContain("No item fell this week on a pair of solid days.");
  expect(t).not.toContain("0 fallers");
});

test("a market where every price held says so once, with no empty comparison table", async () => {
  const show = async (today: [number, number][]) => {
    const held = foldMarket(emptyMarket(), [...scans("Forever", "Horde", 7, [[101, 100], [102, 200]]), ...scans("Forever", "Horde", 0, today)], now);
    store.boards.mockResolvedValue(boardsFromFile(parseBoards(JSON.stringify(await buildMarketBoards(held, at(0), now, names)))!));
    return page("forever");
  };
  const same = await show([[101, 100], [102, 200]]);
  expect(text(same)).toContain("No price changes to show for Forever, Horde auction house");
  expect(text(same)).toContain("2 items had a baseline at the same value, and none rose or fell on a pair of solid days.");
  // They were compared: neither reason for a missing comparison is true here.
  expect(text(same)).not.toMatch(/No week comparison|No comparison yet: |0 items/);
  expect(same).not.toContain("<table");
  expect(same).not.toContain('id="mc-none"');
  // One moved and one held: no empty table either.
  const one = await show([[101, 125], [102, 200]]);
  expect(text(one)).toContain("Every priced item here has a week comparison; 1 item kept the same value.");
  expect(one).not.toContain('id="mc-none"');
});

test("counts in the footer use thousands separators", async () => {
  // One scan part holds at most 500 items: three parts per install, one scan.
  const items = Array.from({ length: 1_200 }, (_, i) => [1_000 + i, 2, 40, 100, 100]);
  const parts = ["install-a", "install-b", "install-c"].flatMap((installId) => [0, 1, 2].map((part) => ({
    kind: "auction_snapshot", installId, capturedAt: at(0), realm: "Forever", faction: "Horde", scanId: `${installId}-scan`, part: part + 1, parts: 3,
    items: items.slice(part * 400, part * 400 + 400),
  })));
  const many = foldMarket(emptyMarket(), parts, now);
  store.boards.mockResolvedValue(boardsFromFile(parseBoards(JSON.stringify(await buildMarketBoards(many, at(0), now, names)))!));
  const t = text(await page("forever"));
  expect(t).toContain("25 of 1,200 items: 1,200 new");
});

test("the metadata names the realm and house; only the plain view with a move is indexed", async () => {
  const plain = await generateMetadata(props("forever"));
  expect(plain.title).toBe("WoW Forever Market Changes This Week");
  expect(String(plain.description)).toContain("the Horde auction house on Forever");
  expect(plain.alternates?.canonical).toBe("/tools/auctions/forever/changes");
  expect(plain.robots).toMatchObject({ index: true });
  expect((await generateMetadata(props("forever", { house: "horde" }))).robots).toMatchObject({ index: false });
  expect((await generateMetadata(props("forever", { house: "alliance" }))).robots).toMatchObject({ index: false });
  expect((await generateMetadata(props("a.b"))).robots).toMatchObject({ index: false });
});

test("spellings the realm page redirects or refuses are treated the same here", async () => {
  await expect(MarketChangesPage(props("Forever", { house: "horde" }))).rejects.toThrow("PERMANENT /tools/auctions/forever/changes?house=horde");
  await expect(MarketChangesPage(props("a.b"))).rejects.toThrow("NOT_FOUND");
  await expect(MarketChangesPage(props("forever", { house: "goblin" }))).rejects.toThrow("NOT_FOUND");
});

test("a realm or house with nothing public says so with the meter, and is not indexed", async () => {
  const t = text(await page("nowhere"));
  expect(t).toContain("No public prices in Nowhere yet");
  expect(t).toContain("Market changes: Nowhere");
  expect((await generateMetadata(props("nowhere"))).robots).toMatchObject({ index: false });
  const neutral = text(await page("forever", { house: "neutral" }));
  expect(neutral).toContain("No public prices in the Neutral auction house on Forever yet");
});

test("without stored boards the page says they are unavailable and never builds them", async () => {
  store.boards.mockResolvedValue(null);
  const html = await page("forever");
  const t = text(html);
  expect(t).toContain("The stored market boards are unavailable right now, so this week's changes are unrecorded, not zero.");
  expect(t).not.toContain("Risers");
  expect(html).not.toContain("data-realm-house-picker");
  expect(store.live).not.toHaveBeenCalled();
  expect(auctionHouse.realmBoards).not.toHaveBeenCalled();
  expect((await generateMetadata(props("forever"))).robots).toMatchObject({ index: false });
});

test("a CAMWOW realm's changes page names the realm as its heading does in the captions, the trail and the metadata", async () => {
  const camwow = foldMarket(emptyMarket(), [
    ...scans("CAMWOW US1 Realm 4 PvP", "Horde", 7, [[101, 100]]),
    ...scans("CAMWOW US1 Realm 4 PvP", "Horde", 0, [[101, 125]]),
  ], now);
  store.boards.mockResolvedValue(boardsFromFile(parseBoards(JSON.stringify(await buildMarketBoards(camwow, at(0), now, names)))!));
  const html = await page("camwow-us1-realm-4-pvp");
  expect(html).toContain("Realm 4 PvP, Horde auction house");
  expect(html).not.toContain("CAMWOW");
  const meta = await generateMetadata(props("camwow-us1-realm-4-pvp"));
  expect(meta.title).toBe("WoW Forever Realm 4 PvP Market Changes This Week");
  expect(String(meta.description)).toContain("the Horde auction house on Realm 4 PvP");
});
