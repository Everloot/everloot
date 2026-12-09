import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emptyMarket, foldMarket } from "@kb/market";

const market = vi.hoisted(() => ({ loadMarket: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({ uploadStore: market }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

import DeliveryCostPage from "./page";

const now = new Date("2026-12-09T04:00:00Z");
const scans = (house: string, item: number, copper: number, days: number) => {
  const capturedAt = new Date(now.getTime() - days * 86_400_000).toISOString();
  return ["install-a", "install-b", "install-c"].map((installId) => ({
    kind: "auction_snapshot", realm: "Forever PvP", house, installId,
    capturedAt, eventId: `${installId}-${house}-${days}`, scanId: `${installId}-${house}-${days}`,
    part: 1, parts: 1, items: [[item, 5, 20, copper, copper]],
  }));
};

beforeEach(() => {
  vi.setSystemTime(now);
  market.loadMarket.mockReset().mockResolvedValue({
    state: foldMarket(emptyMarket(), [
      ...scans("Alliance", 3358, 200, 0),
      ...scans("Horde", 3358, 397, 0),
      ...scans("Horde", 3821, 427, 5),
    ], now),
  });
});
afterEach(() => vi.useRealTimers());

const render = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await DeliveryCostPage({ searchParams: Promise.resolve(query) }));
const row = (html: string, label: string) =>
  html.match(new RegExp(`<tr[^>]*>(?:(?!</tr>).)*?${label}(?:(?!</tr>).)*</tr>`, "s"))?.[0] ?? "";

test("the empty tool asks for delivery inputs without displaying a guessed cost", async () => {
  const html = await render();
  expect(html).toContain("Delivery cost");
  expect(html).toContain("Calculate costs");
  expect(html).not.toContain("Estimated totals");
});

test("each bundle is an alternative and the sealed item price is included once", async () => {
  const html = await render({
    calculate: "1", entry: "100", payout: "750", favor: "15",
    item1: "3357", quantity1: "20", unit1: "258", item2: "3358", quantity2: "10", unit2: "397",
  });
  const first = row(html, "Bundle 1");
  const second = row(html, "Bundle 2");
  expect(first).toContain("52s 60c");
  expect(second).toContain("40s 70c");
  expect(second).toContain("33s 20c");
  expect(second).toContain("2s 21c");
  expect(second).toContain("Lowest complete cost");
});

test("a missing input stays unknown and prevents a cheapest claim", async () => {
  const html = await render({ calculate: "1", entry: "0", quantity1: "10", unit1: "0", item2: "3821", quantity2: "10" });
  expect(row(html, "Bundle 1")).toContain("0c");
  expect(row(html, "Bundle 2")).toContain("Unknown");
  expect(html).not.toContain("Lowest complete cost");
});

test("manual prices can estimate a writ without market data or Favor", async () => {
  market.loadMarket.mockRejectedValueOnce(new Error("market unavailable"));
  const html = await render({ calculate: "1", entry: "100", payout: "750", favor: "0", quantity1: "1", unit1: "400" });
  expect(row(html, "Bundle 1")).toContain("5s 0c");
  expect(row(html, "Bundle 1")).toContain("−2s 50c");
});

test("a fresh price uses the chosen house and stale or other-house prices do not complete a bundle", async () => {
  const selection = { calculate: "1", entry: "0", item1: "3358", quantity1: "10", item2: "3821", quantity2: "10", realm: "forever-pvp" };
  const horde = await render({ ...selection, house: "horde" });
  expect(row(horde, "Bundle 1")).toContain("39s 70c");
  expect(row(horde, "Bundle 1")).toContain("Dec 9, 2026");
  expect(row(horde, "Bundle 2")).toContain("Stale market quote");
  expect(row(horde, "Bundle 2")).toContain("Unknown");
  const alliance = await render({ ...selection, house: "alliance" });
  expect(row(alliance, "Bundle 1")).toContain("20s");
  expect(row(alliance, "Bundle 2")).toContain("No market value");
  const noHouse = await render(selection);
  expect(row(noHouse, "Bundle 1")).toContain("Unknown");
});

test("bad copper input never falls back to a market quote", async () => {
  const html = await render({ calculate: "1", entry: "0", item1: "3358", quantity1: "10", unit1: "-12", realm: "forever-pvp", house: "horde" });
  expect(html).toContain("Enter whole copper amounts");
  expect(html).not.toContain("39s 70c");
});
