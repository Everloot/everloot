import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { edgeDegraded } from "@/lib/cf-edge-cache";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus, loadCompletion: async () => ({ state: null, dataAsOf: null, unreachable: true }) },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

import DatabasePage from "./(hub)/page";
import DropsPage from "./drops/page";
import { EMPTY } from "./entity";
import VendorListPage from "./vendors/page";

const loot = (install: string, npc: number, items: { itemId: number; count: number }[], n: number) => ({
  kind: "loot", eventId: `${install}:${npc}:${n}`, installId: install, capturedAt: "2026-10-09T00:00:00.000Z",
  sourceNpcId: npc, sourceEvidence: "loot-api", items,
});
const html = async (page: () => Promise<ReactNode>) => renderToStaticMarkup(await page());

beforeEach(() => store.loadCorpus.mockReset());

test.each([
  ["-rate", [77, 42]],
  ["rate", [42, 77]],
] as const)("the drops list sorts %s by the Wilson lower bound and shows observed shares", async (sort, expected) => {
  const installs = ["install-aaa", "install-bbb", "install-ccc"];
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: "2026-10-09T00:00:00.000Z", records: [
    ...installs.map((install) => loot(install, 42, [{ itemId: 9, count: 1 }], 1)),
    ...Array.from({ length: 1000 }, (_, n) => loot(installs[n % 3], 77, n < 600 ? [{ itemId: 9, count: 1 }] : [], n)),
  ] });
  const drops = await html(() => DropsPage({ searchParams: Promise.resolve({ sort }) }));
  const rows = [...drops.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)].map(([row]) => row).filter((row) => row.includes("/database/npcs/"));
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => Number(/\/database\/npcs\/(\d+)/.exec(row)![1]))).toEqual(expected);
  expect(rows.find((row) => row.includes("/database/npcs/42"))).toContain("100.0% (43.9%");
  expect(rows.find((row) => row.includes("/database/npcs/77"))).toContain("60.0% (56.9%");
});

test("unreadable storage reads unrecorded, never zero", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const drops = await html(() => DropsPage({}));
  expect(drops).toContain("Storage unreachable");
  expect(drops).not.toContain("0 windows");
  expect(drops).not.toContain("<table");
  expect(drops).not.toContain("95% Wilson");
  const db = await html(DatabasePage);
  expect(db).toContain("unrecorded");
  expect(db).not.toMatch(/>0<\/div>/);
  // Marked for the edge cache, so this render is kept a minute rather than the page's hour.
  expect(edgeDegraded(db)).toBe(true);
});

test("the database page is search first: the search, its scopes and a text index of every category, no prose", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-09T00:00:00.000Z" });
  const db = await html(DatabasePage);
  expect(db).toMatch(/<form[^>]*action="\/search"[^>]*method="get"/);
  for (const scope of ["", "item", "npc", "quest", "object"]) expect(db).toMatch(new RegExp(`<input type="radio"[^>]*name="in"[^>]*value="${scope}"`));
  expect(db).toContain('href="/database/items/weapons/one-handed-swords"');
  expect(db).toContain('href="/database/npcs"');
  expect(db).not.toContain("data-source-line");
  expect(db).not.toContain('aria-label="Breadcrumb"');
});

test("an empty readable corpus says nothing is public yet, with the empty state and no bare zero", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-09T00:00:00.000Z" });
  const drops = await html(() => DropsPage({}));
  expect(drops).not.toContain("0 windows");
  expect(drops).toContain("data-empty-state");
  expect(drops).toContain("No frequencies yet");
  expect(drops).not.toContain("95% Wilson");
  expect(await html(DatabasePage)).not.toContain(">0<");
});

test("with loot windows recorded, the drops page counts them beside its title", async () => {
  store.loadCorpus.mockResolvedValue({
    uploads: 3,
    records: [loot("install-aaa", 42, [], 1), loot("install-bbb", 42, [], 1), loot("install-ccc", 42, [], 1)],
    dataAsOf: "2026-10-09T00:00:00.000Z",
  });
  const drops = await html(() => DropsPage({}));
  expect(drops).toContain("3 loot windows · ");
  expect(drops).toMatch(/>1<\/span> public frequency/);
});

test("three installs confirm an empty source; two installs show a verified rate", async () => {
  store.loadCorpus.mockResolvedValue({
    uploads: 5,
    records: [
      loot("install-aaa", 42, [], 1), loot("install-bbb", 42, [], 1), loot("install-ccc", 42, [], 1),
      loot("install-aaa", 77, [{ itemId: 9, count: 1 }], 1), loot("install-bbb", 77, [{ itemId: 9, count: 1 }], 1),
    ],
  });
  const drops = await html(() => DropsPage({}));
  expect(drops).toContain("No items observed");
  expect(drops).toContain("Unnamed creature (ID 42)");
  expect(drops).toContain("Unnamed creature (ID 77)");
  expect(drops).toContain("verified by 2 players");
  expect(drops).toContain("confirmed by 3 players");
  expect(drops).toContain('Unnamed item <span class="text-meta font-normal text-muted">ID 9</span>');
});


test("the drops list shows the sample range and few-windows mark for 3 of 4", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: "2026-10-09T00:00:00.000Z", records: [
    loot("install-aaa", 42, [{ itemId: 9, count: 4 }], 1),
    loot("install-bbb", 42, [{ itemId: 9, count: 1 }], 1),
    loot("install-ccc", 42, [{ itemId: 9, count: 1 }], 1),
    loot("install-ccc", 42, [], 2),
  ] });
  const drops = await html(() => DropsPage({}));
  expect(drops).toContain("75.0% (30.1%–95.4%) · few windows");
  expect(drops).toContain("95% Wilson");
});

test("every empty player-data tab on the entity pages names the 3-install rule, from one table", () => {
  // The lines that take an argument are checked below; the game files' own lines (a spell's relations, an achievement's
  // criteria list) say what the files give, not an install rule.
  const apart = new Set(["drops", "entrance", "instanceQuests", "files", "criteria"]);
  const sentences = Object.entries(EMPTY).filter(([key]) => !apart.has(key)).map(([, m]) => m as string);
  expect(EMPTY.drops("this NPC")).toContain("one install");
  for (const sentence of [...sentences, EMPTY.entrance(0), EMPTY.entrance(2), EMPTY.instanceQuests("Ragefire Chasm")]) expect(sentence).toContain("3 installs");
  expect(EMPTY.files("1.60.1.70532")).toBe("The game files list nothing here (build 1.60.1.70532).");
  for (const file of ["npcs/[id]/page.tsx", "vendors/[id]/page.tsx", "quests/[id]/page.tsx", "objects/[id]/page.tsx", "loot-tables.tsx", "spells/[id]/page.tsx", "factions/[id]/page.tsx", "titles/[id]/page.tsx", "achievements/[id]/page.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const messages = [...source.matchAll(/<EmptyTab\b[^>]*?\bmessage=(\{[^}]*\}|"[^"]*")/g)].map(([, m]) => m);
    expect(messages.length, file).toBeGreaterThan(0);
    for (const message of messages) expect(message, file).toMatch(/^\{(page\.queued \? )?EMPTY\./);
  }
});

test("the vendors list says why a vendor is listed, with the addon link", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-09T00:00:00.000Z" });
  const vendors = await html(() => VendorListPage({}));
  expect(vendors).toMatch(/A vendor is listed once 3 installs agree on an item and its price\. <a href="\/addon"[^>]*>Get the addon<\/a>/);
});
