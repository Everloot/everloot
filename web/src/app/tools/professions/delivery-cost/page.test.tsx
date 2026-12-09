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

async function crateExample(selection: Record<string, string> = {}) {
  const html = await render({ ...selection, payout: "750", favor: "15", entry: "1", unit1: "2" });
  const href = html.match(/href="([^"]+)"[^>]*>Load Earthly Expert Herbs crate example<\/a>/)?.[1];
  expect(href).toBeDefined();
  const url = new URL(href!.replaceAll("&amp;", "&"), "https://everloot.app");
  expect(url.pathname).toBe("/tools/professions/delivery-cost");
  return Object.fromEntries(url.searchParams);
}

test("the crate example keeps the selected market and opens four editable alternatives with blank prices and rewards", async () => {
  const selection = { realm: "forever-pvp", house: "horde" };
  const example = await crateExample(selection);
  expect(example).toEqual({ ...selection, entryItem: "248690", item1: "3357", quantity1: "20", item2: "3818", quantity2: "10", item3: "3821", quantity3: "10", item4: "3358", quantity4: "10" });
  const html = await render(example);
  expect(html).toMatch(/name="entryItem"[^>]*value="248690"/);
  expect(html).toMatch(/name="quantity1"[^>]*value="20"/);
  for (const material of ["Liferoot", "Fadeleaf", "Goldthorn", "Khadgar&#x27;s Whisker"]) expect(html).toContain(material);
  for (const field of ["entry", "payout", "favor", "unit1", "unit2", "unit3", "unit4"]) {
    expect(html).toMatch(new RegExp(`name="${field}"[^>]*value=""`));
  }
  expect(html).not.toContain("Estimated totals");
});

test("one crate bundle and one entry cost are charged while rewards stay unknown", async () => {
  const example = await crateExample({ realm: "forever-pvp", house: "horde" });
  const html = await render({ ...example, calculate: "1", entry: "100", unit1: "50", unit2: "0", unit3: "25", unit4: "20" });
  const cheapest = row(html, "Fadeleaf");
  expect(cheapest).toContain("1s 0c");
  expect(cheapest).toContain("Your price");
  expect(cheapest).toContain("Lowest complete cost");
  expect(cheapest.match(/Unknown/g)).toHaveLength(2);
  expect(row(html, "Liferoot")).toContain("11s 0c");
});

test("the crate example keeps unavailable bundles unknown in the selected house", async () => {
  const example = await crateExample({ realm: "forever-pvp", house: "alliance" });
  const html = await render({ ...example, calculate: "1", entry: "0" });
  expect(row(html, "Whisker")).toContain("20s");
  expect(row(html, "Goldthorn")).toContain("No market value");
  expect(row(html, "Goldthorn")).toContain("Unknown");
  expect(html).not.toContain("Lowest complete cost");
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
