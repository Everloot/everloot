// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
const files = vi.hoisted(() => ({ tips: new Map<number, string>() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus },
}));
// The tooltip files, for the ids asked for only: what a row prints for an item players have not agreed a name for.
vi.mock("@/lib/game-assets", async (importOriginal) => {
  const facts = async (_assets: unknown, ids: number[]) => new Map(ids.filter((id) => files.tips.has(id)).map((id) => [id, { name: files.tips.get(id), level: 1, required: 0, binding: 0, lines: [], why: [], color: "#fff", icon: null, label: "" }]));
  return { ...(await importOriginal<typeof import("@/lib/game-assets")>()), readItemLevels: async (a: unknown, ids: number[]) => ({ levels: await facts(a, ids), failed: false }), loadItemTips: facts };
});
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

import DropsPage, { generateMetadata } from "./page";

const INSTALLS = ["install-aaa", "install-bbb", "install-ccc"];
const at = "2026-10-09T00:00:00.000Z";
/** One looting per install from a creature or object, holding `items`. */
const looted = (source: { sourceNpcId: number } | { sourceObjectId: number }, items: number[], n = 0) => INSTALLS.map((installId) => ({
  kind: "loot", eventId: `${installId}:${JSON.stringify(source)}:${n}`, installId, capturedAt: at, ...source, sourceEvidence: "loot-api",
  items: items.map((itemId) => ({ itemId, count: 1 })),
}));
const named = (npcId: number, name: string) => INSTALLS.map((installId) => ({
  kind: "npc_sighting", installId, eventId: `s:${installId}:${npcId}`, capturedAt: at, npcId, name, mapId: 1436, x: 40, y: 50, positionKind: "interaction", role: "vendor",
}));
const page = async (q: Record<string, string> = {}) => {
  const html = renderToStaticMarkup(await DropsPage({ searchParams: Promise.resolve(q) }));
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows = [...doc.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("a")].map((a) => a.getAttribute("href")));
  return { html, doc, rows, sources: rows.map((links) => links[0]) };
};

beforeEach(() => {
  files.tips = new Map();
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: at, records: [
    // An object nobody has named, looted most often; a named creature; a creature seen empty.
    ...[0, 1, 2].flatMap((n) => looted({ sourceObjectId: 35591 }, [1, 2, 3, 4, 5], n)),
    ...looted({ sourceNpcId: 100 }, [2]), ...named(100, "Guard Orin"),
    ...looted({ sourceNpcId: 200 }, []),
  ] });
});

test("one row per source, named ones first, then the ones with items", async () => {
  const { sources, html } = await page();
  expect(sources.map((s) => s!.replace(/-.*/, ""))).toEqual(["/database/npcs/100", "/database/objects/35591", "/database/npcs/200"]);
  expect(html).toContain("No items observed");
  expect(html).toContain("Guard Orin");
});

test("a source with more than three items shows three and links to its own page for the rest", async () => {
  const { doc } = await page();
  const row = [...doc.querySelectorAll("tbody tr")].find((r) => r.querySelector('a[href^="/database/objects/35591"]'))!;
  const link = [...row.querySelectorAll("a")].find((a) => a.textContent === "2 more items")!;
  expect(link.getAttribute("href")).toMatch(/^\/database\/objects\/35591/);
});

test("the search finds a source by name, and an item by id or by the name its page shows, with that item first", async () => {
  expect((await page({ q: "orin" })).sources).toHaveLength(1);
  const byId = await page({ q: "5" });
  expect(byId.sources).toHaveLength(1);
  // Item 5 would be past the third line; asked for, it leads.
  expect(byId.rows[0]![1]).toMatch(/^\/database\/items\/5/);
  expect((await page({ q: "35591" })).sources).toHaveLength(1);
  files.tips = new Map([[2, "Linen Cloth"], [5, "Copper Spindle"]]);
  expect((await page({ q: "linen" })).sources).toHaveLength(2);
  const none = await page({ q: "nothing like this" });
  expect(none.html).not.toMatch(/href="\/database\/(npcs|objects)\//);
  expect(none.html).toContain("nothing like this");
});

test("an item no one has agreed a name for is found by the very name its row prints", async () => {
  files.tips = new Map([[5, "Copper Spindle"]]);
  const { rows, doc } = await page({ q: "Copper Spindle" });
  expect(rows).toHaveLength(1);
  expect(rows[0]![1]).toMatch(/^\/database\/items\/5/);
  expect(doc.querySelector('tbody a[href^="/database/items/5"]')!.textContent).toBe("Copper Spindle");
});

test("the item sort goes by the printed name", async () => {
  // Object 35591 leads with item 1, the guard with item 2: by id the object is first, by name the guard.
  files.tips = new Map([[1, "Zinc Bar"], [2, "Amber Shard"], [3, "Zinc Bar"], [4, "Zinc Bar"], [5, "Zinc Bar"]]);
  const at = (s: (string | null)[], part: string) => s.findIndex((href) => href!.includes(part));
  const { sources } = await page({ sort: "item" });
  expect(at(sources, "/npcs/100")).toBeLessThan(at(sources, "/objects/35591"));
});

test("a sort link keeps the search, a searched list is not the page to index, and a page past the end is a 404", async () => {
  const { doc } = await page({ q: "orin" });
  const sorts = [...doc.querySelectorAll("thead a")].map((a) => a.getAttribute("href"));
  expect(sorts.length).toBeGreaterThan(0);
  for (const s of sorts) expect(s).toMatch(/^\/database\/drops\?q=orin&sort=/);
  const meta = (q: Record<string, string>) => generateMetadata({ searchParams: Promise.resolve(q) });
  expect((await meta({ q: "orin" })).robots).toMatchObject({ index: false });
  await expect(page({ page: "2" })).rejects.toThrow("NEXT_NOT_FOUND");
});

test.each(["item", "-source", "windows", "-drops", "rate", "-installs"])("the older sort %s still lists every source", async (sort) => {
  expect((await page({ sort })).sources).toHaveLength(3);
});
