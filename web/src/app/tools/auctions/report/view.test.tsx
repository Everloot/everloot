import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server.edge";
import { expect, test, vi } from "vitest";
import type { AuctionReport } from "@/lib/auction-report";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

import { oldPrice } from "./goods";
import { ReportView } from "./view";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const text = (html: string) => new JSDOM(html).window.document.body.textContent ?? "";

// A made-up frozen report, as an older cron stored it: its headline in the old wording.
const good = { itemId: 765, name: "Silverleaf", realm: "CAMWOW US1 Realm 4 PvP", house: "Horde", region: "us", ruleset: "pvp", copper: 100, change: null, thin: false };
const report: AuctionReport = {
  date: "2026-11-20", publishedAt: "2026-11-21T00:10:28.310Z", headline: "Other: 55 of 81 comparable item-house prices fell from the day before.",
  houses: ["US · CAMWOW US1 Realm 4 PvP · Horde · PvP"], goods: 6748, scannedThrough: "2026-11-20T04:21:05.000Z", includesOwnScans: true,
  risers: [], fallers: [], mostListed: [{ ...good, listings: 1199 }],
  categories: [{ name: "Other", up: 20, down: 55, total: 81 }, { name: "Cooking", up: 20, down: 38, total: 1062 }], spreads: [],
};

test("the report reads plain: the lede, UTC times, thousands separators", () => {
  const t = text(renderToStaticMarkup(<ReportView report={report} />));
  expect(t).toContain("Prices fell for 55 of 81 items compared with the day before.");
  expect(t).not.toContain("comparable item-house prices fell");
  expect(t).toContain("Data time: Nov 20, 2026, 04:21 UTC. Scan coverage as received by Nov 21, 2026, 00:10 UTC.");
  expect(t).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  expect(t).toContain("6,748");
  expect(t).toContain("1,199 listed auctions");
  expect(t).toContain("Cooking: 38 fell, 20 rose, 1,004 unchanged (1,062 compared).");
});

test("the latest report says when no newer one exists because nothing was scanned since", () => {
  const old = text(renderToStaticMarkup(<ReportView report={report} dates={["2026-11-20"]} now={new Date("2026-11-27T09:00:00Z")} />));
  expect(old).toContain("No newer report: no scans since Nov 20, 2026.");
  // Yesterday's report is the newest there can be.
  const current = text(renderToStaticMarkup(<ReportView report={report} dates={["2026-11-20"]} now={new Date("2026-11-21T09:00:00Z")} />));
  expect(current).not.toContain("No newer report");
  // An archive page (no `now`) never says it.
  expect(text(renderToStaticMarkup(<ReportView report={report} />))).not.toContain("No newer report");
});

const pvp = { ...good, realm: "Forever US PvP" };
const riser = { ...pvp, listings: 40, itemId: 2589, name: "Linen Cloth", copper: 150, change: 0.5 };
const faller = { ...pvp, listings: 30, itemId: 2447, name: "Peacebloom", copper: 300, change: -0.25 };
const moves: AuctionReport = { ...report, houses: ["US · Forever US PvP · Horde · PvP"], risers: [riser], fallers: [faller], mostListed: [{ ...pvp, copper: 90, listings: 2064, thin: true }] };
const rowOf = (html: string, name: string) => [...new JSDOM(html).window.document.querySelectorAll("tbody tr")].find((r) => r.textContent!.includes(name))!;
const cells = (html: string, name: string) => [...rowOf(html, name).querySelectorAll("td")].slice(1).map((c) => c.querySelector(".sr-only")?.textContent ?? c.textContent);

test("each mover shows its old price, new price and change, and a most-listed good its listings and price", () => {
  const html = renderToStaticMarkup(<ReportView report={moves} />);
  expect(cells(html, "Linen Cloth")).toEqual(["1 silver", "1 silver 50 copper", "+50%"]);
  expect(cells(html, "Peacebloom")).toEqual(["4 silver", "3 silver", "−25%"]);
  expect(rowOf(html, "Silverleaf").textContent).toContain("2,064");
  expect(rowOf(html, "Silverleaf").textContent).toContain("(thin)");
  expect(html).toContain('href="/tools/auctions/item/2589"');
});

test("a realm and house every good shares is said once; lists over several houses name each row's", () => {
  const one = text(renderToStaticMarkup(<ReportView report={moves} />));
  expect(one).toContain("Every item below: Forever US PvP · Horde.");
  expect(one).not.toContain("Realm and house");
  expect(one).not.toContain("US · PvP · Forever US PvP");
  const two = renderToStaticMarkup(<ReportView report={{ ...moves, fallers: [{ ...faller, house: "Alliance" }] }} />);
  expect(text(two)).not.toContain("Every item below");
  expect(rowOf(two, "Peacebloom").textContent).toContain("Forever US PvP · Alliance");
  expect(rowOf(two, "Linen Cloth").textContent).toContain("Forever US PvP · Horde");
  // A house comparison lower down names two houses, so "every item below" would be wrong there too.
  const spread = { itemId: 2589, name: "Linen Cloth", region: "US", ruleset: "PvP", cheapest: 100, dearest: 200, cheapHouse: "Forever US PvP · Horde", dearHouse: "Forever US PvP · Alliance" };
  const compared = renderToStaticMarkup(<ReportView report={{ ...moves, spreads: [spread] }} />);
  expect(text(compared)).not.toContain("Every item below");
  expect(rowOf(compared, "Linen Cloth").textContent).toContain("Forever US PvP · Horde");
});

test("two realms with one short label are told apart in the rows and the summary cards", () => {
  const us1 = { ...riser, realm: "CAMWOW US1 Realm 4 PvP" };
  const us2 = { ...faller, realm: "CAMWOW US2 Realm 4 PvP" };
  const html = renderToStaticMarkup(<ReportView report={{ ...moves, risers: [us1], fallers: [us2], mostListed: [] }} />);
  expect(text(html)).not.toContain("Every item below");
  expect(rowOf(html, "Linen Cloth").textContent).toContain("US · Realm 4 PvP (US1) · Horde");
  expect(rowOf(html, "Peacebloom").textContent).toContain("US · Realm 4 PvP (US2) · Horde");
  expect([...new JSDOM(html).window.document.querySelectorAll("dd")].map((d) => d.textContent)).toContain("Linen Cloth +50% · US · Realm 4 PvP (US1) · Horde");
  // One realm alone needs nothing to tell it apart.
  expect(text(renderToStaticMarkup(<ReportView report={{ ...moves, risers: [us1], fallers: [], mostListed: [] }} />))).toContain("Every item below: US · Realm 4 PvP · Horde.");
});

test("an old price the stored change cannot give to the copper is marked as about", () => {
  const drop = { ...faller, copper: 1, change: 1 / 1_000_000_000 - 1 };
  const html = renderToStaticMarkup(<ReportView report={{ ...moves, fallers: [drop] }} />);
  expect(rowOf(html, "Peacebloom").querySelectorAll("td")[1]!.textContent).toMatch(/^about /);
  expect(rowOf(html, "Linen Cloth").textContent).not.toContain("about");
  // Ordinary moves come back to the copper, so they are not marked.
  for (const [from, to] of [[1, 3], [3, 1], [333, 777], [123_457, 99_991], [10_000_019, 7], [7, 10_000_019]]) {
    expect(oldPrice({ copper: to!, change: to! / from! - 1 })).toEqual({ copper: from, exact: true });
  }
});

test("the prices show while the icons are still being read, and the icons join them once they are", async () => {
  const waiting = renderToStaticMarkup(<ReportView report={moves} art={new Promise(() => {})} />);
  expect(cells(waiting, "Linen Cloth")).toEqual(["1 silver", "1 silver 50 copper", "+50%"]);
  expect(waiting).not.toContain("data-game-icon");
  const stream = await renderToReadableStream(<ReportView report={moves} art={Promise.resolve({ tips: new Map(), icons: new Map([[2589, "https://assets.example/icons/cloth.webp"]]) })} />);
  await stream.allReady;
  expect(await new Response(stream).text()).toContain("https://assets.example/icons/cloth.webp");
});
