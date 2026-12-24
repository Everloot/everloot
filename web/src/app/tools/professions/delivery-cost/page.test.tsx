import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emptyMarket, foldMarket } from "@kb/market";

const market = vi.hoisted(() => ({ loadMarket: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({ uploadStore: market }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
// Names come from the private names file under the item name rule; these stand in for it.
const names = vi.hoisted(() => ({ loadShownNames: vi.fn() }));
vi.mock("@/lib/shown-item-names", () => names);
const fileNames: [number, string, "files" | "wiki"][] = [
  [248690, "Waylaid Crate: Earthly Expert Herbs", "files"], [248682, "Waylaid Crate: Apprentice Herbs", "files"],
  [3357, "Liferoot", "wiki"], [3818, "Fadeleaf", "wiki"], [3821, "Goldthorn", "wiki"], [3358, "Khadgar's Whisker", "wiki"],
  [2447, "Peacebloom", "wiki"], [2450, "Briarthorn", "wiki"],
];

import { CLIENT_CRATES } from "@/data/game-data/client-crates";
import DeliveryCostPage from "./page";
import { moneyHtml } from "@/test/money";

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
  names.loadShownNames.mockReset().mockResolvedValue({
    agreed: new Map(),
    matched: { names: new Map(fileNames.map(([id, name, source]) => [id, { name, source, color: "", wikiPage: null }])) },
  });
});
afterEach(() => vi.useRealTimers());

const render = async (query: Record<string, string> = {}) =>
  moneyHtml(renderToStaticMarkup(await DeliveryCostPage({ searchParams: Promise.resolve(query) })));
const row = (html: string, label: string) =>
  html.match(new RegExp(`<tr[^>]*>(?:(?!</tr>).)*?${label}(?:(?!</tr>).)*</tr>`, "s"))?.[0] ?? "";

test("two realms with the same short name are two different choices", async () => {
  market.loadMarket.mockResolvedValue({
    state: foldMarket(emptyMarket(), ["CAMWOW US1 Realm 4 PvP", "CAMWOW EU1 Realm 4 PvP", "CAMWOW US1 Realm 7 PvE"]
      .flatMap((realm) => scans("Horde", 3358, 200, 0).map((s) => ({ ...s, realm }))), now),
  });
  const html = await render();
  expect(html).toContain('<option value="camwow-us1-realm-4-pvp">Realm 4 PvP (US1)</option>');
  expect(html).toContain('<option value="camwow-eu1-realm-4-pvp">Realm 4 PvP (EU1)</option>');
  expect(html).toContain('<option value="camwow-us1-realm-7-pve">Realm 7 PvE</option>');
});

test("the empty tool asks for delivery inputs without displaying a guessed cost", async () => {
  const html = await render();
  expect(html).toContain("Delivery cost");
  expect(html).toContain("Calculate costs");
  expect(html).not.toContain("Estimated totals");
});

async function crateExample(selection: Record<string, string> = {}, crate = "Earthly Expert Herbs") {
  const html = await render({ ...selection, payout: "750", favor: "15", entry: "1", unit1: "2" });
  const href = html.match(new RegExp(`href="([^"]+)"[^>]*>${crate}</a>`))?.[1];
  expect(href).toBeDefined();
  const url = new URL(href!.replaceAll("&amp;", "&"), "https://everloot.app");
  expect(url.pathname).toBe("/tools/professions/delivery-cost");
  return Object.fromEntries(url.searchParams);
}

test("the crate list comes from the client build and matches the herb crate read from fill spell 1247434", () => {
  expect(CLIENT_CRATES.build.version).toBe("1.60.1.71619");
  expect(CLIENT_CRATES.crates["248690"]).toEqual({ spell: 1247434, bundles: [[3357, 20], [3818, 10], [3821, 10], [3358, 10]] });
  expect(CLIENT_CRATES.crates["248682"]).toEqual({ spell: 1247426, bundles: [[2447, 20], [765, 20], [2449, 10], [785, 10], [2450, 10]] });
  expect(Object.keys(CLIENT_CRATES.crates)).toHaveLength(29);
});

test("every crate is offered and a crate with five choices fills five bundle rows", async () => {
  const html = await render();
  for (const id of Object.keys(CLIENT_CRATES.crates)) expect(html).toContain(`entryItem=${id}&amp;`);
  const example = await crateExample({ realm: "forever-pvp", house: "horde" }, "Apprentice Herbs");
  expect(example).toEqual({
    realm: "forever-pvp", house: "horde", entryItem: "248682",
    item1: "2447", quantity1: "20", item2: "765", quantity2: "20", item3: "2449", quantity3: "10", item4: "785", quantity4: "10", item5: "2450", quantity5: "10",
  });
  const filled = await render(example);
  expect(filled).toMatch(/name="item5"[^>]*value="2450"/);
  expect(filled).toMatch(/Bundle 5 · <span title="Name from the Warcraft Wiki">Briarthorn<\/span>/);
  expect(filled).toContain("Choose one bundle for Apprentice Herbs");
  const result = await render({ ...example, calculate: "1", entry: "0", unit5: "30" });
  expect(row(result, "Briarthorn")).toContain("3s");
});

test("a crate without a shown name is listed by its item id", async () => {
  names.loadShownNames.mockResolvedValueOnce({ agreed: new Map(), matched: null });
  const html = await render();
  expect(html).toMatch(/entryItem=248683&amp;[^"]*"[^>]*>Item 248683<\/a>/);
  expect(html).not.toContain("Earthly Expert Herbs");
});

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
  expect(cheapest).toContain("1s");
  expect(cheapest).toContain("Your price");
  expect(cheapest).toContain("Lowest complete cost");
  expect(cheapest.match(/Unknown/g)).toHaveLength(2);
  expect(row(html, "Liferoot")).toContain("11s");
});

test("each Unknown says what it needs, and the two reward fields say what they are for", async () => {
  const example = await crateExample({ realm: "forever-pvp", house: "alliance" });
  const blank = await render(example);
  expect(blank).toMatch(/<input(?=[^>]* name="payout")[^>]* aria-describedby="payout-hint"/);
  expect(blank).toContain('id="payout-hint"');
  expect(blank).toMatch(/<input(?=[^>]* name="favor")[^>]* aria-describedby="favor-hint"/);
  // No material price, so nothing after it can be worked out.
  const noPrice = row(await render({ ...example, calculate: "1", entry: "0" }), "Goldthorn");
  expect(noPrice).toContain("Needs the material price");
  expect(noPrice).toContain("Needs the total cost");
  expect(row(await render({ ...example, calculate: "1", unit3: "25" }), "Goldthorn")).toContain("Needs the crate or writ price");
  const priced = { ...example, calculate: "1", entry: "0", unit3: "25" };
  expect(row(await render(priced), "Goldthorn")).toContain("Needs the coin reward");
  expect(row(await render({ ...priced, payout: "750" }), "Goldthorn")).toContain("Needs the Favor earned");
  expect(row(await render({ ...priced, payout: "750", favor: "15" }), "Goldthorn")).not.toContain("Unknown");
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
  expect(row(html, "Bundle 1")).toContain("5s");
  expect(row(html, "Bundle 1")).toContain("-2s 50c");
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
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("39s 70c");
});

test("a price with text far behind it is refused whole, not cut to the part that reads", async () => {
  const html = await render({ calculate: "1", entry: "0", item1: "3358", quantity1: "10", unit1: `1g${" ".repeat(38)}x`, realm: "forever-pvp", house: "horde" });
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("Your price");
  expect(html).not.toContain("39s 70c");
});

test("a price typed as gold, silver and copper counts the same as its plain copper", async () => {
  const query = { calculate: "1", item1: "3357", quantity1: "2", item2: "3358", quantity2: "10" };
  const typed = await render({ ...query, entry: "1g 27s", payout: "1G", unit1: "3s 5c", unit2: "50c" });
  const plain = await render({ ...query, entry: "12700", payout: "10000", unit1: "305", unit2: "50" });
  // 1g 27s and two at 3s 5c.
  expect(row(typed, "Bundle 1")).toContain("1g 33s 10c");
  expect(row(typed, "Bundle 1")).toContain("33s 10c");
  for (const label of ["Bundle 1", "Bundle 2"]) expect(row(typed, label)).toBe(row(plain, label));
  // What was typed stays in the field.
  expect(typed).toMatch(/name="entry"[^>]*value="1g 27s"/);
});

test("a price field has no length limit, which would drop the end of a price without a word", async () => {
  const html = await render({ calculate: "1", entry: `1g${" ".repeat(18)}27s 2c`, quantity1: "1", unit1: "0" });
  for (const name of ["entry", "payout", "unit1"]) expect(html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))![0]).not.toMatch(/maxlength/i);
  expect(row(html, "Bundle 1")).toContain("1g 27s 2c");
});

test("the whole row of the cheapest bundle is marked, and no other", async () => {
  const html = await render({ calculate: "1", entry: "0", quantity1: "1", unit1: "2s", quantity2: "1", unit2: "1s" });
  expect(row(html, "Bundle 2")).toMatch(/^<tr[^>]*bg-accent/);
  expect(row(html, "Bundle 1")).not.toMatch(/^<tr[^>]*bg-accent/);
});
