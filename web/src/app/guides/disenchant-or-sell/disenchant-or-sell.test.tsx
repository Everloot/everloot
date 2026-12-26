import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { emptyMarket, foldMarket } from "@kb/market";
import { trailFor } from "@/lib/breadcrumbs";

const store = vi.hoisted(() => ({ loadMarket: vi.fn(), loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: store,
}));
vi.mock("@/lib/item-view", () => ({ loadListNames: async () => ({ agreed: new Map(), matched: null }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

import DisenchantOrSell, { generateMetadata } from "./page";
import { DISENCHANT_OR_SELL_HREF } from "./review";

const ITEM = 763;
const DUST = 10940;
const ESSENCE = 10938;
const today = new Date();
const capturedAt = today.toISOString();
const installs = ["install-one", "install-two", "install-three"];
const records = installs.map((installId, i) => ({
  installId, capturedAt, kind: "loot", lootType: "disenchant", sourceEvidence: "loot-api",
  sourceItemId: ITEM, items: [{ itemId: i === 0 ? ESSENCE : DUST, count: i === 0 ? 1 : 2 }],
}));
const scans = (house: string, prices: number[][]) => installs.map((installId) => ({
  installId, eventId: `${installId}:${house}`, capturedAt, kind: "auction_snapshot", realm: "Forever", house,
  scanId: `${installId}-${house}`, part: 1, parts: 1,
  items: prices.map(([id, price]) => [id, 1, 3, price, price]),
}));
const market = foldMarket(emptyMarket(), [
  ...scans("Horde", [[ITEM, 1_200], [DUST, 900], [ESSENCE, 2_400]]),
  ...scans("Alliance", [[ITEM, 1_200], [DUST, 900]]),
], today);
const page = async (search: Record<string, string> = {}) =>
  renderToStaticMarkup(await DisenchantOrSell({ searchParams: Promise.resolve(search) }));

beforeEach(() => {
  store.loadMarket.mockResolvedValue({ state: market, dataAsOf: capturedAt });
  store.loadCorpus.mockResolvedValue({ uploads: 3, records, dataAsOf: capturedAt });
});

test("the reviewed guide is indexed, sits under Guides and links to the two reference tools", async () => {
  expect(generateMetadata().robots).toEqual({ index: true, follow: true });
  expect(trailFor(DISENCHANT_OR_SELL_HREF)?.map((crumb) => crumb.path)).toEqual(["/", "/guides", DISENCHANT_OR_SELL_HREF]);
  const html = await page();
  expect(html).toContain("Reviewed by Everloot on Dec 4, 2026.");
  expect(html).toContain("Choose a realm and house to see a comparison from current listings.");
  expect(html).toContain("1.33 on average");
  expect(html).toContain('href="/tools/disenchanting"');
  expect(html).toContain('href="/tools/professions/enchanting?view=reference"');
  expect(html).toContain("Uncommon armor, item level 5 to 15");
  expect(html).toContain("67% chance");
  expect(html).toContain("not enough recorded disenchants yet");
  expect(html).not.toContain(`/database/items/${ITEM}#disenchant`);
});

test("a complete comparison applies the house cut to both choices and links to the item's band", async () => {
  const html = await page({ realm: "forever", house: "horde" });
  expect(html).toContain(`href="/database/items/${ITEM}#disenchant"`);
  // 4/3 dust at 900 and 1/3 essence at 2,400 give 2,000 copper before the cut.
  expect(html).toContain("19 silver");
  expect(html).toContain("11 silver 40 copper");
  expect(html).toContain("Disenchanting comes out ahead");
});

test("a missing material price leaves the comparison open", async () => {
  const html = await page({ realm: "forever", house: "alliance" });
  expect(html).toContain("Some materials have no price");
  expect(html).not.toContain("Disenchanting comes out ahead");
  expect(html).not.toContain(`/database/items/${ITEM}#disenchant`);
});

test("the neutral house keeps 15% and a dear green makes selling come out ahead", async () => {
  store.loadMarket.mockResolvedValue({ state: foldMarket(emptyMarket(), scans("Neutral", [[ITEM, 5_000], [DUST, 900], [ESSENCE, 2_400]]), today), dataAsOf: capturedAt });
  const html = await page({ realm: "forever", house: "neutral" });
  expect(html).toContain("after the 15% cut");
  // 5,000 copper less 15% is 4,250; the band's 2,000 less 15% is 1,700.
  expect(html).toContain("42 silver 50 copper");
  expect(html).toContain("17 silver");
  expect(html).toContain("Selling the green comes out ahead");
});

test("says when prices or recorded yields cannot be read, and when the realm is unknown", async () => {
  store.loadMarket.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect(await page()).toContain("Public auction prices are unavailable right now.");
  store.loadMarket.mockResolvedValue({ state: market, dataAsOf: capturedAt });
  expect(await page({ realm: "nowhere", house: "horde" })).toContain("This realm and house have no public prices available.");
  store.loadCorpus.mockRejectedValue(new Error("store down"));
  const html = await page({ realm: "forever", house: "horde" });
  expect(html).toContain("Recorded yields are unavailable right now.");
  expect(html).not.toContain("<table");
  expect(html).not.toContain("Disenchanting comes out ahead");
});
