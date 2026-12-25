import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import type { BlizzardHouseItem } from "@/lib/blizzard-auctions";
import { trailFor } from "@/lib/breadcrumbs";
import { lostOnPhone } from "@/test/phone-facts";
import Page, { dynamic, metadata } from "./page";
import CrossHousePage from "./cross-house/page";
import { BlizzardHistory } from "./[id]/history";

const store = vi.hoisted(() => ({ load: vi.fn(), degraded: false }));
vi.mock("@/lib/blizzard-auctions", () => ({ loadBlizzardHouseItems: store.load }));
vi.mock("@/lib/shown-item-names", () => ({ loadShownNames: async () => ({ agreed: new Map(), matched: null, degraded: store.degraded }) }));
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const render = async (search: Record<string, string | string[]> = {}) => new JSDOM(renderToStaticMarkup(await Page({ searchParams: Promise.resolve(search) }))).window.document;
const row = (itemId: number): BlizzardHouseItem => ({ itemId, kind: "items", snapshotAt: "2026-11-15T10:00:00.000Z", minUnit: itemId, typicalUnit: 1000 - itemId, quantity: itemId * 2, auctions: itemId });
beforeEach(() => {
  store.load.mockReset().mockResolvedValue({ ok: true, rows: Array.from({ length: 55 }, (_, i) => row(i + 1)) });
  store.degraded = false;
});

test("browse has labelled filters, bounded server pages, house labels, publish time and credit", async () => {
  const doc = await render();
  expect(store.load).toHaveBeenCalledWith("us", 110);
  expect(doc.querySelectorAll("tbody tr")).toHaveLength(50);
  expect(lostOnPhone(doc.querySelector("table")!)).toEqual([]);
  expect(doc.querySelector('a[href="/blizzard-auctions/1?region=us&house=110"]')).not.toBeNull();
  expect(doc.querySelectorAll("label")).toHaveLength(5);
  expect(doc.querySelector('select[name="house"]')!.textContent).toContain("Roleplay PvP, Horde");
  expect(doc.querySelector("time")!.getAttribute("datetime")).toBe(row(1).snapshotAt);
  expect(doc.body.textContent).toContain("Data from Blizzard Entertainment");
  expect(doc.querySelector('nav[aria-label="Auction results pages"]')!.textContent).toContain("Page 1 of 2");
  const next = doc.querySelector('nav a')!.getAttribute("href")!;
  const second = await render(Object.fromEntries(new URL(next, "https://example.test").searchParams));
  expect(second.querySelectorAll("tbody tr")).toHaveLength(5);
  expect(second.querySelector('a[href="/blizzard-auctions/51?region=us&house=110"]')).not.toBeNull();
});

test("search and all numeric sorts run before pagination, with URL state retained", async () => {
  for (const sort of ["minUnit", "quantity", "auctions"]) {
    const doc = await render({ region: "eu", house: "124", sort, dir: "desc" });
    expect(doc.querySelector("tbody a")!.getAttribute("href")).toBe("/blizzard-auctions/55?region=eu&house=124");
    expect(doc.querySelector("nav a")!.getAttribute("href")).toContain(`sort=${sort}`);
    expect(store.load).toHaveBeenLastCalledWith("eu", 124);
  }
  const typical = await render({ sort: "typicalUnit" });
  expect(typical.querySelector("tbody a")!.getAttribute("href")).toBe("/blizzard-auctions/55?region=us&house=110");
  const filtered = await render({ q: "iTeM 55", page: "999" });
  expect(filtered.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(filtered.querySelector("tbody a")!.textContent).toBe("Item 55");
  expect(filtered.querySelector("nav")!.textContent).toContain("Page 1 of 1");
  await render({ region: "kr", house: "-1", page: "bad", sort: "toString", dir: "bad", q: ["55", "1"] });
  expect(store.load).toHaveBeenLastCalledWith("us", 110);
});

test("an official item opens on the region and house the player selected", async () => {
  const doc = await render({ region: "eu", house: "124", q: "55" });
  expect(doc.querySelector("tbody a")?.getAttribute("href")).toBe("/blizzard-auctions/55?region=eu&house=124");
});

test("a linked set of loot items is bounded and remains selected when changing market", async () => {
  const doc = await render({ items: "51,55,990,55", region: "eu", house: "124" });
  expect([...doc.querySelectorAll("tbody a")].map((link) => link.textContent)).toEqual(["Item 51", "Item 55"]);
  expect(doc.querySelector('input[name="items"]')?.getAttribute("value")).toBe("51,55,990");
  expect(doc.body.textContent).toContain("1 selected item has no quote in this market");
  const excessive = await render({ items: Array.from({ length: 51 }, (_, i) => i + 1).join(",") });
  expect(excessive.querySelector('input[name="items"]')).toBeNull();
});

test("missing migration and failed reads never become empty prices; names can degrade separately", async () => {
  for (const reason of ["unavailable", "failed"]) {
    store.load.mockResolvedValue({ ok: false, reason });
    const doc = await render();
    expect(doc.querySelector("[role=status]")!.textContent).toContain(reason === "unavailable" ? "not available yet" : "could not be read");
    expect(doc.querySelector("table")).toBeNull();
    expect(doc.body.textContent).not.toContain("No current");
  }
  store.load.mockResolvedValue({ ok: true, rows: [] });
  expect((await render()).body.textContent).toContain("No current Blizzard");
  expect((await render({ q: "999" })).body.textContent).toContain("No items match");
  store.degraded = true;
  expect((await render()).body.textContent).toContain("Name search may be incomplete");
});

test("prices from the last complete read say so, with that time; the filters still work on them", async () => {
  expect((await render()).querySelector("[data-saved-copy]")).toBeNull();
  const rows = Array.from({ length: 55 }, (_, i) => row(i + 1));
  store.load.mockResolvedValue({ ok: true, rows, savedAt: "2026-11-15T11:30:00.000Z" });
  const doc = await render({ q: "Item 55" });
  const note = doc.querySelector("[data-saved-copy]")!;
  expect(note.textContent).toContain("The newest prices could not be read. These are the last ones we read");
  expect(note.querySelector("time")!.getAttribute("datetime")).toBe("2026-11-15T11:30:00.000Z");
  expect(doc.querySelectorAll("tbody tr")).toHaveLength(1);
});

test("the Blackwater page reads its two houses apart and names the one whose prices are the last read", async () => {
  const at = new Date(Date.now() - 1_800_000).toISOString();
  const quote = (minUnit: number, typicalUnit: number) => ({ ...row(5), snapshotAt: at, minUnit, typicalUnit });
  store.load.mockImplementation(async (_region: string, house: number) =>
    house === 110 ? { ok: true, rows: [quote(100, 110)] } : { ok: true, rows: [quote(400, 500)], savedAt: at });
  const show = async () => new JSDOM(renderToStaticMarkup(await CrossHousePage({ searchParams: Promise.resolve({}) }))).window.document;
  const doc = await show();
  // The calculation is the one column that does not join the phone's facts: it opens under them.
  expect(lostOnPhone(doc.querySelector("table")!).map((lost) => lost.slice(0, 11))).toEqual(["Calculation"]);
  expect(doc.querySelector(".dt-meta details")!.textContent).toBe(doc.querySelector("tbody td:last-child details")!.textContent);
  expect(store.load.mock.calls).toEqual([["us", 110], ["us", 116]]);
  expect(doc.querySelectorAll("tbody tr")).toHaveLength(1);
  const notes = [...doc.querySelectorAll("[data-saved-copy]")];
  expect(notes).toHaveLength(1);
  expect(notes[0].textContent).toMatch(/The newest .*Blackwater.* prices could not be read\. The comparison uses the last ones we read, .*only while they are recent enough/);
  // One market missing: nothing is compared, so no note says which prices are used.
  store.load.mockImplementation(async (_region: string, house: number) => house === 110 ? { ok: true, rows: [quote(100, 110)], savedAt: at } : { ok: false, reason: "failed" });
  const missing = await show();
  expect(missing.querySelectorAll("[data-saved-copy]")).toHaveLength(0);
  expect(missing.body.textContent).toContain("Both markets are needed");
  store.load.mockImplementation(async (_region: string, house: number) => house === 110 ? { ok: true, rows: [] } : { ok: false, reason: "failed" });
  expect((await show()).body.textContent).toContain("Both markets are needed");
});

test("history shows daily min and typical per house and kind, without filling missing days", () => {
  const price = { region: "us" as const, houseId: 110, houseName: "Alliance Auction House", kind: "items" as const, day: "2026-11-15", snapshotAt: row(1).snapshotAt, minUnit: 10, typicalUnit: 20, quantity: 4, auctions: 2 };
  const doc = new JSDOM(renderToStaticMarkup(<BlizzardHistory read={{ ok: true, rows: [price, { ...price, region: "eu", day: "2026-11-14", kind: "commodities" }] }} />)).window.document;
  expect(doc.querySelectorAll("table")).toHaveLength(2);
  for (const table of doc.querySelectorAll("table")) expect(lostOnPhone(table)).toEqual([]);
  expect(doc.querySelectorAll("tbody tr")).toHaveLength(2);
  expect([...doc.querySelectorAll("table")[0].querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Day", "Lowest buyout", "Typical", "As of"]);
  expect([...doc.querySelectorAll("details > summary")].map((s) => s.querySelector("h3")!.textContent)).toEqual(["US · PvP, Alliance", "EU · PvP, Alliance"]);
  expect(doc.querySelectorAll("details[open]")).toHaveLength(0);
  expect(doc.body.textContent).toContain("Each day is a UTC day");
  for (const reason of ["unavailable", "failed"] as const) {
    const html = renderToStaticMarkup(<BlizzardHistory read={{ ok: false, reason }} />);
    expect(html).toContain(reason === "unavailable" ? "not available yet" : "could not be read");
    expect(html).not.toContain("No Blizzard");
  }
});

test("browse is dynamic, noindex, has one layout-owned breadcrumb and only page readers", async () => {
  expect(dynamic).toBe("force-dynamic");
  expect(metadata.robots).toEqual({ index: false, follow: false });
  expect(trailFor("/blizzard-auctions")!.map((c) => c.path)).toEqual(["/", "/blizzard-auctions"]);
  const html = (await render()).documentElement.outerHTML;
  expect(html).not.toMatch(/BreadcrumbList|adsbygoogle|googlesyndication|posthog/);
  // The link sits in the all-realms page's links row, under the title (browse-view.tsx).
  const tools = readFileSync(new URL("../tools/auctions/browse-view.tsx", import.meta.url), "utf8");
  expect(tools).toContain('href="/blizzard-auctions"');
  expect(tools).not.toMatch(/loadBlizzard|from ["'].*blizzard-auctions/);
});
