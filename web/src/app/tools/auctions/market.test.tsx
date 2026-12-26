import { createRequire } from "node:module";
import { lostOnPhone } from "@/test/phone-facts";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { emptyMarket, foldMarket } from "@kb/market";

const store = vi.hoisted(() => ({ loadMarket: vi.fn(), loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadMarket: store.loadMarket, loadCorpus: store.loadCorpus },
}));
// The item pages read their one item; these spies say whether anything built a realm's whole board instead.
vi.mock("@/lib/auction-house", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auction-house")>();
  return { ...real, realmBoards: vi.fn(real.realmBoards), itemAcrossRealms: vi.fn(real.itemAcrossRealms), itemByHouse: vi.fn(real.itemByHouse), findBoard: vi.fn(real.findBoard) };
});
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
  permanentRedirect: (url: string) => { throw new Error(`PERMANENT ${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/",
}));

import AuctionHousePage from "./page";
import RealmPage, { generateMetadata as realmMetadata } from "./[realm]/page";
import RealmItemPage, { generateMetadata as itemMetadata } from "./[realm]/[itemId]/page";
import CrossRealmItemPage, { generateMetadata as crossMetadata } from "./item/[itemId]/page";
import { MarketBox, loadMarketBox } from "./MarketBox";
import { PriceChart, UNNAMED_REASON } from "./parts";
import { TabCount } from "@/components/ui/tab-style";
import type { PublicDay } from "@kb/market";
import DatabaseItemPage from "../../database/items/[id]/page";
import { GET as sitemapIndex } from "../../auctions-sitemap.xml/route";
import { GET as sitemapChunk } from "../../auctions-sitemap/[n]/route";
import * as auctionHouse from "@/lib/auction-house";

const today = new Date();
const dayAgo = (n: number) => new Date(today.getTime() - n * 86_400_000).toISOString();
// Scans read the Horde auction house unless a test names another.
const scans = (capturedAt: string, items: number[][], realm = "Forever", installs = ["install-a", "install-b", "install-c"], extra: Record<string, unknown> = { house: "Horde" }) => installs.map((installId, i) => ({
  kind: "auction_snapshot", installId, eventId: `${installId}:${capturedAt}`, capturedAt, realm,
  scanId: `${installId}-${capturedAt}`, part: 1, parts: 1, items: items.map(([id, min, market]) => [id, 2, 40 + i, min, market]), ...extra,
}));
const market = foldMarket(emptyMarket(), [
  ...scans(dayAgo(0), [[2589, 200, 205], [765, 30, 33]]),
  ...scans(dayAgo(1), [[765, 28, 30]]),
  ...scans(dayAgo(3), [[2589, 180, 190]]),
  ...scans(dayAgo(7), [[765, 25, 27]]),
  ...scans(dayAgo(30), [[4306, 900, 950]]),
  ...scans(dayAgo(0), [[2589, 260, 300]], "Mal'Ganis"),
  ...scans(dayAgo(0), [[2589, 900, 999]], "Nightfall", ["install-x", "install-y"]),
], today);
// Three installs saw item 2589 named Linen Cloth: the name the item pages show.
const named = ["install-a", "install-b", "install-c"].map((installId, i) => ({ kind: "item_seen", installId, eventId: `seen-${i}`, itemId: 2589, name: "Linen Cloth", capturedAt: dayAgo(1) }));

// The rendered text of the markup: tags out, then any stray angle bracket (React escapes real ones as &lt;).
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const text = (html: string) => {
  const document = new JSDOM(html).window.document;
  document.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
  // The desktop table: the phone's copy of the folded columns has its own test.
  document.querySelectorAll("[data-phone-facts]").forEach((el) => el.closest(".dt-meta")!.remove());
  return (document.body.textContent ?? "").replace(/[<>]/g, "").replace(/ gold/g, "g").replace(/ silver/g, "s").replace(/ copper/g, "c");
};
// The text a reader sees: the markup's text without its scripts (the Dataset JSON-LD keeps ISO days).
const shownText = (html: string) => {
  const document = new JSDOM(html).window.document;
  document.querySelectorAll("script").forEach((el) => el.remove());
  return document.body.textContent ?? "";
};
// The newest scan day as every Auction House page writes it: "27 Nov".
const todayText = today.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const hub = async (searchParams: Record<string, string>) =>
  renderToStaticMarkup(await AuctionHousePage({ searchParams: Promise.resolve(searchParams) }));
const realm = (slug: string, search: Record<string, string> = {}) => ({ params: Promise.resolve({ realm: slug }), searchParams: Promise.resolve(search) });
const realmHtml = async (slug: string, search: Record<string, string> = {}) => renderToStaticMarkup(await RealmPage(realm(slug, search)));
const item = (slug: string, id: string) => ({ params: Promise.resolve({ realm: slug, itemId: id }) });

beforeEach(() => {
  store.loadMarket.mockReset().mockResolvedValue({ state: market, dataAsOf: new Date(today.getTime() - 4 * 60_000).toISOString() });
  store.loadCorpus.mockReset().mockResolvedValue({ uploads: 3, records: named, dataAsOf: "2026-10-20T06:30:00.000Z" });
});

test("same base name keeps ruleset and region in distinct page URLs and house prices", async () => {
  const names = ["CAMWOW US1 Realm 4 PVE", "CAMWOW US1 Realm 4 PVP", "CAMWOW US1 Realm 4 RP",
    "CAMWOW US1 Realm 4 RPPVP", "CAMWOW US1 Realm 4 Hardcore", "CAMWOW EU1 Realm 4 PVP"];
  const rows = names.flatMap((name, i) => [
    ...scans(dayAgo(0), [[2589, 101 + i, 101 + i]], name, undefined, { house: "Alliance" }),
    ...scans(dayAgo(0), [[2589, 901 + i, 901 + i]], name, undefined, { house: "Horde" }),
  ]);
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), rows, today), dataAsOf: today.toISOString() });
  const html = await hub({ house: "alliance" });
  for (const [i, name] of names.entries()) {
    const slug = name.toLowerCase().replaceAll(" ", "-");
    expect(html).toContain(`/tools/auctions/${slug}`);
    const page = text(await realmHtml(slug, { house: "alliance" }));
    expect(page).toContain(`1s ${1 + i}c`);
    expect(page).not.toContain(`9s ${1 + i}c`);
  }
});

test("opening a filtered item keeps its house and never substitutes another house for a missing price", async () => {
  const records = [
    ...scans(dayAgo(0), [[2589, 901, 901], [765, 150, 150]], "Forever", undefined, { house: "Horde" }),
    ...scans(dayAgo(0), [[2589, 101, 101]], "Forever", ["install-d", "install-e", "install-f"], { house: "Alliance" }),
  ];
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), records, today), dataAsOf: today.toISOString() });
  const browse = new JSDOM(await realmHtml("forever", { house: "alliance" })).window.document;
  expect(browse.querySelector('a[href="/tools/auctions/forever/2589?house=alliance"]')).not.toBeNull();
  const scoped = (id: string) => RealmItemPage({ ...item("forever", id), searchParams: Promise.resolve({ house: "alliance" }) });
  const linen = new JSDOM(renderToStaticMarkup(await scoped("2589"))).window.document;
  expect(linen.querySelector("main")?.textContent ?? linen.body.textContent).toContain("Last 60 days, Alliance auction house");
  expect(linen.querySelector('a[href="/tools/auctions/forever?house=alliance"]')).not.toBeNull();
  const herb = text(renderToStaticMarkup(await scoped("765")));
  expect(herb).toContain("No public price in the Alliance auction house");
  expect(herb).not.toContain("Last 60 days, Horde auction house");
  await expect(realmHtml("forever", { q: "2589", house: "alliance" })).rejects.toThrow("REDIRECT /tools/auctions/forever/2589?house=alliance");
});

test("the hub is the browse view across realms: names, realms, house switch, category tree and the way to add a realm", async () => {
  const html = await hub({ realms: "all" });
  const words = text(html);
  expect(html).toContain("Auction House");
  expect(html).toContain('href="/methodology#auctions"');
  // The time is when the file was rebuilt; the scan day is the newest public day, read like every other AH page.
  expect(words).toContain(`Rebuilt 4 min ago · newest scan ${todayText}`);
  expect(words).not.toContain("Updated");
  // The facts under the title are separated by a dot with a space each side.
  expect(html).toContain('<span aria-hidden="true"> · </span>');
  expect(html).toContain('href="/tools/auctions/forever"');
  expect(html).toContain('href="/tools/auctions/malganis"');
  // Two reporters are not enough: Nightfall is not listed.
  expect(html).not.toContain("Nightfall");
  expect(html).toContain('href="/tools/auctions/forever/2589?house=horde"');
  expect(words).toContain("Linen Cloth");
  expect(words).toContain("Item 765");
  expect(html).not.toContain("Item 2589");
  // The house switch, the game's categories, the week's change and its trend line.
  expect(html).toContain('href="/tools/auctions?house=horde&amp;realms=all"');
  expect(words).toMatch(/All houses \(3\)/);
  expect(words).toMatch(/Horde \(3\)/);
  expect(words).toMatch(/Alliance \(0\)/);
  expect(html).toContain('href="/tools/auctions?realms=all&amp;class=trade-goods"');
  expect(words).toContain("+22%");
  expect(html).toContain("data-sparkline");
  expect(html).toContain('href="/docs/guides/addon#auction-house"');
  expect(html).toContain('href="/addon#desktop"');
});

test("with no realm asked for, the Auction House opens on the realm scanned last and says so; a search looks on every realm", async () => {
  const rows = [
    ...scans(dayAgo(0), [[2589, 200, 205], [765, 30, 33]]),
    ...scans(dayAgo(20), [[2589, 7000, 7000], [4306, 900, 950], [2592, 80, 90]], "CAMWOW US1 Realm 4 PvP"),
  ];
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), rows, today), dataAsOf: today.toISOString() });
  const html = await hub({});
  const words = text(html);
  expect(words).toContain(`Showing Forever, the realm with the newest scan (${todayText}). Show all realms`);
  expect(words).toContain("Auction House, Forever, each auction house apart: 2 prices");
  // Only that realm's prices, so none is old and no row repeats the realm.
  expect(html).not.toContain("/tools/auctions/camwow-us1-realm-4-pvp/");
  expect(html).not.toContain("data-old-price");
  // The counts are the shown realm's, and the other realm stays one choice away.
  expect(words).toMatch(/All houses \(2\)/);
  expect(html).toContain('href="/tools/auctions/camwow-us1-realm-4-pvp"');
  expect(html).toContain('href="/tools/auctions?realms=all"');

  // Every realm in one list: the old realm's prices are there, marked, with the mark explained once.
  const all = await hub({ realms: "all" });
  expect(all).not.toContain("data-realm-focus");
  expect(all).toContain('href="/tools/auctions/camwow-us1-realm-4-pvp/4306?house=horde"');
  expect(text(all)).toContain("Old price: the last scan is more than 7 days old");
  expect(all.indexOf("/tools/auctions/forever/765")).toBeLessThan(all.indexOf("/tools/auctions/camwow-us1-realm-4-pvp/2589"));
  const found = await hub({ q: "linen" });
  expect(found).not.toContain("data-realm-focus");
  expect(found).toContain('href="/tools/auctions/forever/2589?house=horde"');
  expect(found).toContain('href="/tools/auctions/camwow-us1-realm-4-pvp/2589?house=horde"');
});

test("a later page of the realm the hub opened on stays that realm's after another one is scanned, and all realms keep their own pages", async () => {
  const first = scans(dayAgo(1), Array.from({ length: 51 }, (_, i) => [2000 + i, 200, 205]), "CAMWOW US1 Realm 4 PvP");
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), first.concat(scans(dayAgo(2), [[765, 30, 33]])), today), dataAsOf: today.toISOString() });
  const next = (html: string) => [...html.matchAll(/href="([^"]*[?&;]page=2[^"]*)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));
  const links = next(await hub({ house: "horde" }));
  expect(links.length).toBeGreaterThan(0);
  expect(new Set(links)).toEqual(new Set(["/tools/auctions/camwow-us1-realm-4-pvp?house=horde&page=2"]));
  expect(new Set(next(await hub({ realms: "all" })))).toEqual(new Set(["/tools/auctions?realms=all&page=2"]));

  // Forever is scanned between the page and the click: the hub now opens there, the link still shows the 51st price.
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), first.concat(scans(dayAgo(0), [[765, 30, 33]])), today), dataAsOf: today.toISOString() });
  expect(text(await hub({}))).toContain("Showing Forever");
  const second = await realmHtml("camwow-us1-realm-4-pvp", { house: "horde", page: "2" });
  expect(new Set(second.match(/\/tools\/auctions\/camwow-us1-realm-4-pvp\/\d+/g))).toHaveLength(1);
});

test("an item's prices by realm and its daily values write out what the mark on a short reporter count means", async () => {
  const own = foldMarket(emptyMarket(), [...scans(dayAgo(0), [[2589, 200, 205]], "Forever", ["install-a"]), ...scans(dayAgo(0), [[2589, 200, 205]], "Mal'Ganis", ["install-a"])], today, {}, undefined, new Set(["install-a"]));
  store.loadMarket.mockResolvedValue({ state: own, dataAsOf: today.toISOString() });
  const note = "Fewer than 3 reporters: the count includes Everloot's own scans.";
  const across = renderToStaticMarkup(await CrossRealmItemPage({ params: Promise.resolve({ itemId: "2589" }) } as never));
  expect(text(across).split(note)).toHaveLength(2);
  // The daily values and the other realms are two tabs, so each carries its own.
  const here = renderToStaticMarkup(await RealmItemPage({ params: Promise.resolve({ realm: "forever", itemId: "2589" }), searchParams: Promise.resolve({ house: "horde" }) } as never));
  expect(text(here).split(note)).toHaveLength(3);
});

test("the realm menu tells two realms with the same short name apart", async () => {
  const state = foldMarket(emptyMarket(), ["CAMWOW US1 Realm 4 PvP", "CAMWOW EU1 Realm 4 PvP", "Forever"].flatMap((r) => scans(dayAgo(0), [[2589, 200, 205]], r)), today);
  store.loadMarket.mockResolvedValue({ state, dataAsOf: today.toISOString() });
  const words = text(await hub({}));
  expect(words).toContain("Realm 4 PvP (US1)");
  expect(words).toContain("Realm 4 PvP (EU1)");
});

test("a day public under 3 reporters says so in one short line, with the whole reason read out and written once under the list", async () => {
  const own = foldMarket(emptyMarket(), scans(dayAgo(0), [[2589, 200, 205]], "Forever", ["install-a"]), today, {}, undefined, new Set(["install-a"]));
  store.loadMarket.mockResolvedValue({ state: own, dataAsOf: today.toISOString() });
  const html = await hub({});
  expect(html).toContain('title="1 reporter (includes Everloot&#x27;s own scans)"');
  expect(html).toMatch(/whitespace-nowrap">1 reporter<span class="sr-only"> \(includes Everloot&#x27;s own scans\)<\/span>/);
  expect(html.match(/data-reporters-note/g)).toHaveLength(1);
  expect(text(html)).toContain("Fewer than 3 reporters: the count includes Everloot's own scans.");
  // Three reporters need no reason, so no note.
  store.loadMarket.mockResolvedValue({ state: market, dataAsOf: today.toISOString() });
  expect(await hub({})).not.toContain("data-reporters-note");
});

test("on a phone the tree is one closed Category control and the house tabs drop their counts from view", async () => {
  const html = await realmHtml("forever", { class: "armor", sub: "leather" });
  // The phone control: closed, naming the current category; the rail is drawn from lg up only.
  const control = /<details data-category-control="[^"]*" class="lg:hidden">([\s\S]*?)<\/details>/.exec(html);
  expect(control).not.toBeNull();
  expect(control![0]).not.toContain(" open");
  expect(text(control![1]!)).toContain("Category: Armor › Leather");
  expect(html).toContain('<div class="hidden lg:block"><nav aria-label="Categories">');
  expect(text(await realmHtml("forever"))).toContain("Category: All");
  // Short tab labels; the counts and "houses" are read out on a phone but drawn only from sm up.
  const tabs = /data-link-tabs[\s\S]*?<\/nav>/.exec(html)![0];
  expect(tabs.match(/data-house-count="[^"]*" class="sr-only[^"]*sm:not-sr-only/g)).toHaveLength(4);
  expect(tabs).toContain('<span class="sr-only sm:not-sr-only sm:ml-1"> houses</span>');
  // A link's text is a flex row, so a leading space in a span drawn from sm up collapses ("Allhouses (0)").
  // Every span that turns visible carries its own gap.
  const shown = tabs.match(/<span[^>]*class="[^"]*sm:not-sr-only[^"]*"/g)!;
  expect(shown.length).toBeGreaterThan(0);
  for (const span of shown) expect(span).toMatch(/\bsm:ml-1\b/);
});

test("the old page's links and an item id land on the item pages; a word filters by name", async () => {
  await expect(hub({ realm: "Forever" })).rejects.toThrow("REDIRECT /tools/auctions/forever");
  await expect(hub({ realm: "Mal'Ganis", q: "2589" })).rejects.toThrow("REDIRECT /tools/auctions/malganis/2589");
  await expect(hub({ realm: "Forever", item: "2589" })).rejects.toThrow("REDIRECT /tools/auctions/forever/2589");
  await expect(hub({ q: "2589" })).rejects.toThrow("REDIRECT /tools/auctions/item/2589");
  await expect(realmHtml("forever", { q: "765" })).rejects.toThrow("REDIRECT /tools/auctions/forever/765");
  const words = text(await hub({ q: "linen" }));
  expect(words).toContain("Linen Cloth");
  expect(words).not.toContain("Item 765");
  expect(text(await hub({ q: "copper ore" }))).toContain("No items match these filters.");
});

test("a realm page sorts, filters and switches house in the URL; only its plain list is indexed", async () => {
  const html = await realmHtml("forever");
  expect(html).toContain('href="/tools/auctions/forever/2589?house=horde"');
  expect(text(html)).toContain("1s 98c"); // weighted market: (205*15 + 190*12) / 27 = 198
  expect(text(html)).toMatch(/(?<!\d)2s(?! \d+c)/);
  // Only historical days: the market value is unrecorded, never zero.
  expect(text(html)).toMatch(/Item 4306[\s\S]*unrecorded/);
  // Sortable headers are links; a number column sorts high to low first, and a sort keeps the other filters.
  expect(html).toContain('href="/tools/auctions/forever?sort=-market"');
  expect(await realmHtml("forever", { quality: "common" })).toContain('href="/tools/auctions/forever?quality=common&amp;sort=-market"');
  expect((await realmMetadata(realm("forever"))).robots).toMatchObject({ index: true });
  expect((await realmMetadata(realm("forever", { sort: "market" }))).robots).toMatchObject({ index: false });
  expect((await realmMetadata(realm("forever", { house: "horde" }))).robots).toMatchObject({ index: false });

  // The realm page links its Market changes view, keeping the house.
  expect(html).toContain('href="/tools/auctions/forever/changes"');
  const hordeHtml = await realmHtml("forever", { house: "horde" });
  expect(hordeHtml).toContain('href="/tools/auctions/forever/changes?house=horde"');
  const horde = text(hordeHtml);
  expect(horde).toContain("Linen Cloth");
  expect(horde).toContain("Forever, Horde auction house: 3 items");
  const cloth = text(await realmHtml("forever", { class: "trade-goods", sub: "cloth" }));
  expect(cloth).toContain("Linen Cloth");
  expect(cloth).not.toContain("Item 765");

  await expect(RealmPage(realm("Forever", { house: "horde" }))).rejects.toThrow("PERMANENT /tools/auctions/forever?house=horde");
  await expect(RealmPage(realm("a.b"))).rejects.toThrow("NOT_FOUND");
  await expect(RealmPage(realm("forever", { house: "goblin" }))).rejects.toThrow("NOT_FOUND");
  await expect(RealmPage(realm("forever", { page: "9" }))).rejects.toThrow("NOT_FOUND");
});

test("a realm filtered to a region it is not in says so in its header, links to its prices and offers no addon", async () => {
  const us = scans(dayAgo(0), [[2589, 200, 205]], "CAMWOW US1 Realm 4 PvP");
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), us, today), dataAsOf: today.toISOString() });
  const html = await realmHtml("camwow-us1-realm-4-pvp", { region: "eu" });
  const words = text(html);
  expect(words).not.toContain("No public scan yet");
  expect(words).toContain("This realm isn't in EU");
  expect(words).toContain("Realm 4 PvP is not in EU, so this region filter hides its prices.");
  expect(html).toMatch(/<a href="\/tools\/auctions\/camwow-us1-realm-4-pvp">Show its prices<\/a>/);
  expect(html).not.toContain('href="/addon"');
  expect(html).not.toContain("data-empty-state");
  // The same realm with no filter keeps its newest scan in the header.
  expect(text(await realmHtml("camwow-us1-realm-4-pvp"))).toContain(`Newest scan ${todayText}`);
});

test("an empty realm or house shows the meter at its count, says why, and is not indexed", async () => {
  const html = await realmHtml("nightfall");
  expect(text(html)).toContain("No public prices in Nightfall yet: a price shows once 3 players scan the same item there.");
  expect(html).toContain('data-agreement="2"');
  expect(html).toContain('href="/addon"');
  expect((await realmMetadata(realm("nightfall"))).robots).toMatchObject({ index: false });
  const alliance = await realmHtml("forever", { house: "alliance" });
  expect(text(alliance)).toContain("No public prices in the Alliance auction house on Forever yet");
  expect(alliance).toContain('data-agreement="0"');
});

test("with no realm public yet, the hub says when it last checked, not that it was updated", async () => {
  store.loadMarket.mockResolvedValue({ state: emptyMarket(), dataAsOf: new Date(today.getTime() - 4 * 60_000).toISOString() });
  const words = text(await hub({}));
  expect(words).toContain("No realm has public prices yet");
  expect(words).toContain("Checked 4 min ago");
  expect(words).not.toContain("Updated");
  expect(words).not.toContain("newest scan");
});

test("with no realm public yet, the hub lists each realm with scans and how many of the 3 players have scanned", async () => {
  const pending = foldMarket(emptyMarket(), [
    ...scans(dayAgo(0), [[2589, 900, 999]], "CAMWOW US1 Realm 4 PvP", ["install-x"]),
    ...scans(dayAgo(0), [[2589, 900, 999]], "CAMWOW US1 Realm 9 RP", ["install-y", "install-z"]),
  ], today);
  store.loadMarket.mockResolvedValue({ state: pending, dataAsOf: new Date(today.getTime() - 4 * 60_000).toISOString() });
  const html = await hub({});
  const words = text(html);
  expect(words).toContain("No realm has public prices yet");
  expect(words).toContain("Realm 9 RP2 of 3 players have scanned; prices go public at 3");
  expect(words).toContain("Realm 4 PvP1 of 3 players have scanned; prices go public at 3");
  expect(words).toContain("A player is counted when they scanned the same item there on one day in the last 7 days; installs behind one upload address count once.");
  expect(html).toContain('href="/tools/auctions/camwow-us1-realm-9-rp"');
  expect(html).toContain('data-agreement="2"');
  expect(words).not.toMatch(/9s 99c|(?<!\d)9s(?! \d+c)/);
});

test("an item page shows its value, a 60-day chart, each house, the other realms, its age and a Dataset", async () => {
  const html = renderToStaticMarkup(await RealmItemPage(item("forever", "2589")));
  const words = text(html);
  expect(words).toContain("Market value1s 98c");
  expect(html).toContain('href="/methodology#auctions"');
  expect(words).toContain(`Newest scan ${todayText}`);
  expect(words).toMatch(new RegExp(`Newest scan[\\s\\S]*Horde1s 98c2s[\\d,]+${todayText}`));
  expect(html).toContain("<svg");
  expect(html).toContain('href="/tools/auctions/malganis/2589?house=horde"');
  expect(html).toContain('href="/tools/auctions/item/2589"');
  // The page names the house its price is for; the Houses tab lists each house.
  expect(words).toContain("Horde auction house price on Forever");
  expect(words).not.toContain("blended");
  expect(words).toMatch(/Houses \(1\)/);
  expect(words).toMatch(/Horde1s 98c2s/);
  expect(html).toContain("/api/market/prices?realm=Forever&house=horde");
  // The day list: three days ago the value was 1s 90c.
  expect(text(html)).toContain("1s 90c");
  // Days read in the site's day form everywhere on the page: tiles, the chart range, the day list.
  expect(words).toContain(`On ${todayText}`);
  expect(shownText(html)).not.toMatch(/20\d\d-\d\d-\d\d/);
  expect(html).toContain('"@type":"Dataset"');
  expect(html).not.toMatch(/"@type":"(Product|Offer|AggregateRating|Review)"/);
  const meta = await itemMetadata(item("forever", "2589"));
  expect(meta.title).toBe("WoW Forever Linen Cloth Price on Forever");
  expect(meta.alternates?.canonical).toBe("/tools/auctions/forever/2589");
  expect(meta.robots).toMatchObject({ index: true });
});

test("an item with no market value in 14 days, or none at all, is not indexed, and says what it needs", async () => {
  expect((await itemMetadata(item("forever", "4306"))).robots).toMatchObject({ index: false });
  const html = renderToStaticMarkup(await RealmItemPage(item("forever", "9999")));
  expect(text(html)).toContain("No price for Item 9999 on Forever yet: it needs scans from 3 players in one auction house.");
  expect(html).toContain('data-agreement="0"');
  expect(html).not.toContain('"@type":"Dataset"');
  expect((await itemMetadata(item("forever", "9999"))).robots).toMatchObject({ index: false });
  await expect(RealmItemPage(item("forever", "02589"))).rejects.toThrow("NOT_FOUND");
});

test("the item pages read only their item: no realm board is built for them", async () => {
  const spies = [auctionHouse.realmBoards, auctionHouse.itemAcrossRealms, auctionHouse.itemByHouse, auctionHouse.findBoard].map((f) => vi.mocked(f));
  for (const spy of spies) spy.mockClear();
  const realmPage = text(renderToStaticMarkup(await RealmItemPage(item("forever", "2589"))));
  await itemMetadata(item("forever", "2589"));
  const crossPage = text(renderToStaticMarkup(await CrossRealmItemPage({ params: Promise.resolve({ itemId: "2589" }) })));
  await crossMetadata({ params: Promise.resolve({ itemId: "2589" }) });
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  // The same answer as the boards give: Forever's Horde price leads, Mal'Ganis is the other realm.
  expect(realmPage).toContain("Market value1s 98c");
  expect(realmPage).toMatch(/Houses \(1\)/);
  expect(realmPage).toMatch(/Other realms \(1\)/);
  expect(crossPage).toContain("Lowest market value1s 98cForever, Horde");
  // A realm whose scans are all below the gate is named from its slug, not from an upload.
  expect(text(renderToStaticMarkup(await RealmItemPage(item("nightfall", "2589"))))).toContain(" on Nightfall yet: it needs scans from 3 players in one auction house.");
});

test("the cross-realm page compares every realm with a price", async () => {
  const props = { params: Promise.resolve({ itemId: "2589" }) };
  const html = text(renderToStaticMarkup(await CrossRealmItemPage(props)));
  expect(html).toContain("Linen Cloth");
  expect(html).toContain("Lowest market value1s 98cForever, Horde");
  expect(html).toContain("Highest market value3sMal'Ganis, Horde");
  expect(html).toContain("Mal'Ganis");
  // The all-realms table's day is in the site's day form.
  expect(html).toContain(todayText);
  expect(shownText(renderToStaticMarkup(await CrossRealmItemPage(props)))).not.toMatch(/20\d\d-\d\d-\d\d/);
  expect((await crossMetadata(props)).robots).toMatchObject({ index: true });
  expect((await crossMetadata({ params: Promise.resolve({ itemId: "9999" }) })).robots).toMatchObject({ index: false });
});

test("an unnamed item's price pages say why the name is missing and still link to the item page; a named one says nothing", async () => {
  // Item 4306 has prices but no agreed, matched or tooltip name in the fixture: it reads "Item 4306" on both pages.
  const cross = renderToStaticMarkup(await CrossRealmItemPage({ params: Promise.resolve({ itemId: "4306" }) }));
  expect(text(cross)).toContain("Item 4306");
  expect(text(cross)).toContain(UNNAMED_REASON);
  expect(cross).toContain('href="/database/items/4306"');
  const realmPage = renderToStaticMarkup(await RealmItemPage(item("forever", "4306")));
  expect(text(realmPage)).toContain(UNNAMED_REASON);
  expect(realmPage).toContain('href="/database/items/4306"');
  // Three installs named 2589 Linen Cloth: no reason line on either page.
  const namedCross = renderToStaticMarkup(await CrossRealmItemPage({ params: Promise.resolve({ itemId: "2589" }) }));
  expect(text(namedCross)).toContain("Linen Cloth");
  expect(namedCross).not.toContain("data-unnamed-reason");
  expect(renderToStaticMarkup(await RealmItemPage(item("forever", "2589")))).not.toContain("data-unnamed-reason");
});

test("the item database page gets a small Auction House box only when a price is public", async () => {
  const { rows } = await loadMarketBox(2589, today);
  expect(rows.map((r) => [r.realm.name, r.house, r.value.market])).toEqual([["Forever", "Horde", 198], ["Mal'Ganis", "Horde", 300]]);
  const box = renderToStaticMarkup(<MarketBox itemId={2589} rows={rows} paused={false} />);
  expect(text(box)).toContain("Auction House");
  // Each price says the day it was scanned.
  expect(box).toMatch(/<th[^>]*>(?:<[^>]*>)*Scanned</);
  expect(text(box)).toContain(todayText);
  expect(box).toContain('href="/tools/auctions/item/2589"');
  expect(box).toContain('href="/tools/auctions/forever/2589?house=horde"');
  expect((await loadMarketBox(9999, today)).rows).toEqual([]);
  expect(renderToStaticMarkup(<MarketBox itemId={9999} rows={[]} paused={false} />)).toBe("");
  expect(renderToStaticMarkup(await DatabaseItemPage({ params: Promise.resolve({ id: "2589" }) }))).toContain("data-market-box");
  expect(renderToStaticMarkup(await DatabaseItemPage({ params: Promise.resolve({ id: "765" }) }))).toContain("data-market-box");
  expect(renderToStaticMarkup(await DatabaseItemPage({ params: Promise.resolve({ id: "4306" }) }))).toContain("data-market-box");
  expect(renderToStaticMarkup(await DatabaseItemPage({ params: Promise.resolve({ id: "2592" }) }))).not.toContain("data-market-box");
  store.loadMarket.mockRejectedValue(new Error("down"));
  expect(await loadMarketBox(2589, today)).toEqual({ rows: [], paused: false });
});

test("the browse page's realm and house picker: realms keep the filters, houses keep the realm, and ?realm= still lands on the realm", async () => {
  // The old form's parameter on the all-realms page still goes to the realm's page, keeping the house.
  await expect(hub({ realm: "forever", house: "horde" })).rejects.toThrow("REDIRECT /tools/auctions/forever?house=horde");
  await expect(hub({ realm: "forever", house: "nowhere" })).rejects.toThrow(/REDIRECT \/tools\/auctions\/forever$/);
  const all = await hub({ realms: "all", house: "horde", moved: "1" });
  expect(all).toContain("data-realm-house-picker");
  expect(all).toContain('href="/tools/auctions/forever?house=horde&amp;moved=1"');
  expect(all).toContain('href="/tools/auctions/malganis?house=horde&amp;moved=1"');
  expect(all).toContain('href="/tools/auctions?realms=all&amp;moved=1"');
  const page = await realmHtml("forever", { house: "horde" });
  expect(page).toContain('href="/tools/auctions?house=horde&amp;realms=all"');
  expect(page).toContain('href="/tools/auctions/forever?house=alliance"');
  expect(page).toContain('href="/tools/auctions/forever"');
  // The realm menu sits in the picker, not in the filter bar.
  expect(page.match(/data-filter="realm"/g)).toHaveLength(1);
});

test("the item database page reads its one item for the Auction House box: no realm board is built", async () => {
  const spies = [auctionHouse.realmBoards, auctionHouse.itemAcrossRealms].map((f) => vi.mocked(f));
  for (const spy of spies) spy.mockClear();
  const html = renderToStaticMarkup(await DatabaseItemPage({ params: Promise.resolve({ id: "2589" }) }));
  expect(html).toContain("data-market-box");
  expect(html).toContain('href="/tools/auctions/forever/2589?house=horde"');
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test("every price names its house: All houses lists each house's price apart, and nothing blends them", async () => {
  const rows = [
    ...scans(dayAgo(0), [[2589, 100, 100]], "Forever", undefined, { house: "Alliance" }),
    ...scans(dayAgo(0), [[2589, 900, 900]], "Forever", ["install-d", "install-e", "install-f"], { faction: "Horde" }),
    // Older scans that recorded neither a house nor a faction: their values could be any house's, so no page shows them.
    ...scans(dayAgo(0), [[2589, 5000, 5000], [765, 70, 70]], "Forever", ["install-g", "install-h", "install-i"], {}),
  ];
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), rows, today), dataAsOf: today.toISOString() });
  const page = await realmHtml("forever");
  const words = text(page);
  expect(words).toContain("Forever, each auction house apart: 2 prices");
  expect(page).toMatch(/>House</);
  expect(words).toMatch(/Alliance[\s\S]*(?<!\d)1s(?! \d+c)/);
  expect(words).toMatch(/Horde[\s\S]*(?<!\d)9s(?! \d+c)/);
  // The average of the two houses, and the house-unknown scans, are nowhere.
  expect(words).not.toMatch(/(?<!\d)50?s(?! \d+c)|Item 765/);
  expect(text(await realmHtml("forever", { house: "alliance" }))).not.toMatch(/(?<!\d)9s(?! \d+c)/);
  const item = text(renderToStaticMarkup(await RealmItemPage({ params: Promise.resolve({ realm: "forever", itemId: "2589" }) })));
  expect(item).toMatch(/Houses \(2\)/);
  expect(item).toMatch(/Alliance1s1s[\s\S]*Horde9s9s/);
  expect(item).not.toMatch(/(?<!\d)50?s(?! \d+c)/);
  const { rows: box } = await loadMarketBox(2589, today);
  expect(box.map((r) => [r.house, r.value.market])).toEqual([["Alliance", 100], ["Horde", 900]]);
});

test("the Auction House sitemap lists only the indexable pages", async () => {
  expect(await (await sitemapIndex()).text()).toContain("/auctions-sitemap/0.xml");
  const xml = await (await sitemapChunk(new Request("https://everloot.app/auctions-sitemap/0.xml"), { params: Promise.resolve({ n: "0.xml" }) })).text();
  expect(xml).toContain("/tools/auctions/forever/2589</loc>");
  expect(xml).toContain("/tools/auctions/item/2589</loc>");
  expect(xml).not.toContain("4306");
  expect(xml).not.toContain("nightfall");
  store.loadMarket.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect((await sitemapIndex()).status).toBe(503);
});

test("an unreadable rollup is unavailable, not zero", async () => {
  store.loadMarket.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  for (const html of [await hub({}), await realmHtml("forever"), renderToStaticMarkup(await RealmItemPage(item("forever", "2589")))]) {
    expect(html).toContain("unavailable");
    expect(html).not.toContain("0c");
  }
});

test("an item page says what its values rest on: the public days counted, never a 60-day history", async () => {
  // Forever's Horde house holds 2589 on two days, today and three days ago, both solid.
  const html = text(renderToStaticMarkup(await RealmItemPage(item("forever", "2589"))));
  expect(html).toContain("Historical is the median of 2 public days in the last 60; market value from 2 solid days in the last 14.");
  expect(html).not.toContain("Everloot's own scans only");
  // An item whose only day is past the market window: a historical with no solid day in 14.
  const old = text(renderToStaticMarkup(await RealmItemPage(item("forever", "4306"))));
  expect(old).toContain("Historical is the median of 1 public day in the last 60; market value unrecorded (no solid public day in the last 14).");
});

test("item prices show one-day and seven-day moves from solid days", async () => {
  const html = text(renderToStaticMarkup(await RealmItemPage(item("forever", "765"))));
  expect(html).toContain("1-day change+10%");
  expect(html).toContain("7-day change+22%");
});

test.each(["missing", "thin"])("item prices omit the one-day move when yesterday is %s", async (kind) => {
  const rows = [
    ...scans(dayAgo(0), [[765, 30, 33]]),
    ...scans(dayAgo(7), [[765, 25, 27]]),
    ...(kind === "thin" ? scans(dayAgo(1), [[765, 28, 30]]).map((r) => ({ ...r, items: r.items.map((v) => [v[0], 1, 1, v[3], v[4]]) })) : []),
  ];
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), rows, today), dataAsOf: today.toISOString() });
  const html = text(renderToStaticMarkup(await RealmItemPage(item("forever", "765"))));
  expect(html).not.toContain("1-day change");
  expect(html).toContain("7-day change+22%");
});

test("a realm page names its newest scan day, and its Region filter stays on the realm", async () => {
  const html = await realmHtml("forever");
  const words = text(html);
  expect(words).toContain(`Newest scan ${todayText}`);
  expect(words).not.toContain("Update time unrecorded");
  // Quality and Req. level stay on the realm; so does Region.
  expect(html).toContain('href="/tools/auctions/forever?region=eu"');
  expect(html).not.toMatch(/href="\/tools\/auctions\?region=/);
});

test("on a phone each folded price table keeps every column's fact under the row's name", async () => {
  const tables = (html: string) => [...new JSDOM(html).window.document.querySelectorAll("table")].filter((table) => table.querySelector("[data-phone-facts]"));
  const item1 = tables(renderToStaticMarkup(await RealmItemPage(item("forever", "2589"))));
  expect(item1.map((table) => table.querySelector("caption")!.textContent)).toEqual([
    "Linen Cloth in each auction house on Forever", "Linen Cloth on other realms", "Public days for Linen Cloth on Forever, Horde auction house",
  ]);
  const hubTables = tables(await hub({}));
  expect(hubTables).toHaveLength(1);
  for (const table of [...item1, ...hubTables]) expect(lostOnPhone(table, ["House"].filter(() => table.querySelector("thead th")!.textContent === "Realm"))).toEqual([]);
});

test("the ruleset table names the newest scan day and says its counts are totals across every house", async () => {
  const words = text(await hub({}));
  expect(words).toMatch(new RegExp(`Realms not mapped yet\\d+\\d+${todayText}`));
  expect(words).not.toContain("Over a week ago");
  expect(words).toContain("Ruleset counts cover all auction houses in the selected region.");
});

test("tab counts use thousands separators", () => {
  expect(renderToStaticMarkup(<TabCount count={7150} />)).toContain("(7,150)");
});

const chartPoint = (day: string, market: number) => ({ day, market, min: market, quantity: 40, thin: false, reporters: 3 }) as PublicDay;

test("the 60-day chart fits its axis to the public days, so the line runs end to end under its dates", () => {
  const html = renderToStaticMarkup(<PriceChart points={[chartPoint("2026-11-05", 100), chartPoint("2026-11-12", 120), chartPoint("2026-11-20", 110)]} />);
  const xs = [...html.matchAll(/<circle data-point="[^"]+" cx="([\d.]+)"/g)].map((m) => Number(m[1]));
  const grid = /<line data-gridline="0" x1="([\d.]+)" x2="([\d.]+)"/.exec(html)!;
  expect(xs[0]).toBe(Number(grid[1]));
  expect(xs.at(-1)).toBe(Number(grid[2]));
  expect(text(html)).toContain("Nov 5, 2026 to Nov 20, 2026");
});

test("the 60-day chart scales to the days the market value keeps, labels a round y-axis, and gives each day's value on hover", () => {
  // Five solid days near 1s, and one day at 48s that the trim takes out as an outlier.
  const days = [100, 110, 105, 4800, 115, 120].map((v, i) => chartPoint(`2026-11-0${i + 1}`, v));
  const html = renderToStaticMarkup(<PriceChart points={days} />);
  // 0 / 60c / 1s 20c: round steps over the kept days (lib/chart-axis.ts), not a scale up to 48s.
  const labels = [...html.matchAll(/<text data-axis-label[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]);
  expect(labels).toEqual(["0", "60c", "1s 20c"]);
  // Each day is a hover and focus target carrying its value; the outlier says it was trimmed and is drawn at the top.
  expect(html).toMatch(/<rect[^>]*aria-label="Nov 1, 2026: 1s 0c"/);
  expect(html).toMatch(/<rect[^>]*aria-label="Nov 4, 2026: 48s 0c, trimmed as an outlier"/);
  expect(html).toMatch(/<circle data-point="2026-11-04" data-outlier/);
});

test("a realm item page names the realm as the site shows it, not the raw CAMWOW label", async () => {
  const name = "CAMWOW US1 Realm 4 PvP";
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), scans(dayAgo(0), [[2589, 900, 900]], name), today), dataAsOf: today.toISOString() });
  const params = item("camwow-us1-realm-4-pvp", "2589");
  const words = text(renderToStaticMarkup(await RealmItemPage(params)));
  expect(words).toContain("Horde auction house price on Realm 4 PvP in WoW: Forever");
  // QA round 15: the tables' captions (and their scroll regions' names) too.
  const page = renderToStaticMarkup(await RealmItemPage(params));
  const captions = [...page.matchAll(/<caption[^>]*>([^<]*)<\/caption>/g)].map((m) => m[1]);
  expect(captions.length).toBeGreaterThan(0);
  for (const c of captions) expect(c).not.toContain("CAMWOW");
  expect(captions.some((c) => c.includes("on Realm 4 PvP"))).toBe(true);
  const meta = await itemMetadata(params);
  expect(String(meta.title)).toContain("on Realm 4 PvP");
  expect(String(meta.title)).not.toContain("CAMWOW");
});

test("a realm item page's AH Ledger panels open on the page's own ruleset, region and house", async () => {
  const name = "CAMWOW US1 Realm 4 PVP";
  const rows = [...scans(dayAgo(0), [[2589, 900, 900]], name, undefined, { house: "Horde" })];
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), rows, today), dataAsOf: today.toISOString() });
  const html = renderToStaticMarkup(await RealmItemPage(item("camwow-us1-realm-4-pvp", "2589")));
  // The history's market picker starts on Horde, the house the page shows, not on the first market.
  expect(html).toMatch(/<option value="horde" selected="">Horde<\/option>/);
  expect(html).not.toMatch(/<option value="alliance" selected="">/);
  // The ruleset and region are named once.
  expect(text(html)).toContain("AH Ledger prices, PvP US");
  expect(html).not.toContain("PvP US, US");
});

test("with no scan for 3 days, every page that names the newest scan says scans are paused and links Blizzard's prices", async () => {
  const notice = /<p[^>]*role="status"[^>]*>Community scans are paused: the game stopped reporting realm names, so the addon holds scans back\. Current Blizzard prices are on <a href="\/blizzard-auctions"[^>]*>Blizzard auctions<\/a>\.<\/p>/;
  const pages = async () => [
    await hub({}),
    await realmHtml("forever"),
    renderToStaticMarkup(await RealmItemPage(item("forever", "2589"))),
    renderToStaticMarkup(await CrossRealmItemPage({ params: Promise.resolve({ itemId: "2589" }) })),
    // The database item page's Auction House box too.
    renderToStaticMarkup(<MarketBox itemId={2589} {...await loadMarketBox(2589, today)} />),
  ];
  // Today's scans: nothing to say.
  for (const html of await pages()) expect(html).not.toContain("Community scans are paused");
  // The newest scan anywhere is 3 days old.
  const stale = foldMarket(emptyMarket(), [...scans(dayAgo(3), [[2589, 200, 205]]), ...scans(dayAgo(5), [[2589, 180, 190]])], today);
  store.loadMarket.mockResolvedValue({ state: stale, dataAsOf: today.toISOString() });
  for (const html of await pages()) expect(html).toMatch(notice);
  // 2 days old is still current.
  const recent = foldMarket(emptyMarket(), scans(dayAgo(2), [[2589, 200, 205]]), today);
  store.loadMarket.mockResolvedValue({ state: recent, dataAsOf: today.toISOString() });
  for (const html of await pages()) expect(html).not.toContain("Community scans are paused");
});
