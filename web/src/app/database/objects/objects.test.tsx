// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus },
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, useRouter: () => ({ push: () => {} }) }));

import { trailFor } from "@/lib/breadcrumbs";
import ObjectPage, { generateMetadata } from "./[id]/page";
import ObjectsPage from "./page";
import ItemPage from "../items/[id]/page";

let n = 0;
const loot = (installId: string, objectId: number, items: number[]) => ({
  kind: "loot", sourceEvidence: "loot-api", installId, eventId: `e:${n++}`, capturedAt: "2026-10-10T00:00:00.000Z",
  sourceObjectId: objectId, items: items.map((itemId) => ({ itemId, count: 1 })),
});
const corpus = (records: unknown[]) => ({ uploads: 3, records, dataAsOf: `2026-10-10T00:00:${String(n++ % 60).padStart(2, "0")}.000Z` });
const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const props = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => store.loadCorpus.mockReset());

test("an object with loot from 3 installs lists its drops; the list page links it; item pages link back", async () => {
  store.loadCorpus.mockResolvedValue(corpus([loot("install-a", 1731, [2770]), loot("install-b", 1731, [2770]), loot("install-c", 1731, [])]));
  const page = await html(ObjectPage(props("1731")));
  const blocks = [...page.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
  expect(blocks.find((block) => block["@type"] === "BreadcrumbList")?.itemListElement).toEqual(
    [...trailFor("/database/objects")!, { name: "Object 1731", path: "/database/objects/1731" }].map((crumb, i) => ({
      "@type": "ListItem", position: i + 1, name: crumb.name, item: `https://everloot.app${crumb.path === "/" ? "" : crumb.path}`,
    })),
  );
  expect(page).toContain("Object 1731");
  expect(page).toContain('href="/database/items/2770"');
  // Three loots are a count, not a share: no percentage until the object has been looted 50 times.
  expect(page).toContain("2 of 3 loots");
  expect(page).not.toContain("66.7%");
  expect(page).toContain("Percentages show once players have looted it 50 times.");
  expect((await generateMetadata(props("1731"))).robots).toMatchObject({ index: true });
  expect(await html(ObjectsPage({}))).toContain('href="/database/objects/1731"');
  expect(await html(ItemPage({ params: Promise.resolve({ id: "2770" }) }))).toContain('href="/database/objects/1731"');
});

test("an object looted 50 times shows its rates, and an item from fewer loots keeps the count alone", async () => {
  const many = Array.from({ length: 50 }, (_, i) => loot(`install-${"abc"[i % 3]}`, 1731, i % 2 ? [2770] : []));
  store.loadCorpus.mockResolvedValue(corpus(many));
  const page = await html(ObjectPage(props("1731")));
  expect(page).toContain("25 of 50 loots");
  expect(page).toContain("50.0%");
  expect(page).not.toContain("Percentages show once");
});

test("two installs show verified drops; storage down reads unavailable, never zero", async () => {
  store.loadCorpus.mockResolvedValue(corpus([loot("install-a", 1618, [765]), loot("install-b", 1618, [765])]));
  const queued = await html(ObjectPage(props("1618")));
  expect(queued).toContain("verified by 2 players");
  // The partial row is visible while the object list and indexing still require confirmed drops.
  expect(queued).toContain('href="/database/items/765"');
  expect(queued).not.toContain("data-empty-state");
  expect((await generateMetadata(props("1618"))).robots).toMatchObject({ index: false });
  expect(await html(ObjectsPage({}))).toContain("No object has public loot observations yet");
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const down = await html(ObjectPage(props("1731")));
  // Checked in the visible text: class names such as "shrink-0 items-center" are not a count.
  const text = down.replace(/<[^>]+>/g, " ");
  expect(text).not.toMatch(/\b0 items\b/);
  expect(text).toContain("unrecorded, not zero");
  expect(down).not.toContain("data-empty-state");
  await expect(html(ObjectPage(props("chest")))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("an object name 3 installs agree on replaces the id on its page, title and the list; two installs leave it as Object N", async () => {
  const named = (installId: string, objectName: string) => ({ ...loot(installId, 1731, [2770]), sourceObjectName: objectName });
  store.loadCorpus.mockResolvedValue(corpus([named("install-a", "Copper Vein"), named("install-b", "Copper Vein"), named("install-c", "copper vein")]));
  const page = await html(ObjectPage(props("1731")));
  expect(page).toContain("Copper Vein");
  expect(page).not.toContain("Object 1731");
  expect((await generateMetadata(props("1731"))).title).toContain("Copper Vein");
  const list = await html(ObjectsPage({}));
  expect(list).toContain("Copper Vein</a>");
  expect(list).not.toContain("Object 1731");
  store.loadCorpus.mockResolvedValue(corpus([named("install-a", "Copper Vein"), named("install-b", "Copper Vein"), loot("install-c", 1731, [2770])]));
  expect(await html(ObjectPage(props("1731")))).toContain("Object 1731");
  expect(await html(ObjectsPage({}))).toContain("Object 1731</a>");
});

test("the object list filters agreed names case-insensitively and preserves the public gate and numeric lookup", async () => {
  const records = ["a", "b", "c"].flatMap((install) => [
    { ...loot(`install-${install}`, 1731, [2770]), sourceObjectName: "Copper Vein" },
    { ...loot(`install-${install}`, 1732, [2770]), sourceObjectName: "Rich Copper Vein" },
    { ...loot(`install-${install}`, 1733, [2770]), sourceObjectName: "Silver Vein" },
  ]);
  records.push(...["a", "b"].map((install) => ({ ...loot(`install-${install}`, 1734, [2770]), sourceObjectName: "Copper Vein Hidden" })));
  store.loadCorpus.mockResolvedValue(corpus(records));
  const filtered = await html(ObjectsPage({ searchParams: Promise.resolve({ q: "cOpPeR" }) }));
  expect(filtered).toContain('href="/database/objects/1731"');
  expect(filtered).toContain('href="/database/objects/1732"');
  expect(filtered).not.toContain('href="/database/objects/1733"');
  expect(filtered).not.toContain('href="/database/objects/1734"');
  expect(new DOMParser().parseFromString(filtered, "text/html").body.textContent).toContain("2 objects");
  expect(filtered).toContain("q=cOpPeR");
  for (const q of ["1731", "#1731"]) {
    const numeric = await html(ObjectsPage({ searchParams: Promise.resolve({ q }) }));
    expect(numeric).toContain('href="/database/objects/1731"');
    expect(numeric).not.toContain('href="/database/objects/1732"');
  }
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  expect(await html(ObjectsPage({ searchParams: Promise.resolve({ q: "copper" }) }))).toContain("Storage unreachable");
});

test("name-filtered object pagination keeps the encoded query and sort", async () => {
  const records = Array.from({ length: 51 }, (_, i) => ["a", "b", "c"].map((install) => ({
    ...loot(`install-${install}`, 2000 + i, [2770]), sourceObjectName: `Chest & Cache ${i}`,
  }))).flat();
  store.loadCorpus.mockResolvedValue(corpus(records));
  const first = await html(ObjectsPage({ searchParams: Promise.resolve({ q: "Chest & Cache", sort: "id" }) }));
  expect(first).toContain('href="/database/objects?q=Chest+%26+Cache&amp;sort=id&amp;page=2"');
  const second = await html(ObjectsPage({ searchParams: Promise.resolve({ q: "Chest & Cache", sort: "id", page: "2" }) }));
  expect(second).toContain('href="/database/objects/2050"');
  expect(second).not.toContain('href="/database/objects/2000"');
});


test("object-list links preserve numeric name matches as well as the exact id", async () => {
  const records = ["a", "b", "c"].flatMap((install) => [
    { ...loot(`install-${install}`, 55, [2770]), sourceObjectName: "Copper Vein" },
    { ...loot(`install-${install}`, 56, [2770]), sourceObjectName: "Cache 55" },
  ]);
  store.loadCorpus.mockResolvedValue(corpus(records));
  const list = await html(ObjectsPage({ searchParams: Promise.resolve({ q: "55" }) }));
  expect(list).toContain('href="/database/objects/55"');
  expect(list).toContain('href="/database/objects/56"');
});

test("long name queries retain the full search text when filtering and changing sort", async () => {
  const prefix = "A".repeat(60);
  const name = `${prefix} Copper`;
  const records = ["a", "b", "c"].flatMap((install) => [
    { ...loot(`install-${install}`, 55, [2770]), sourceObjectName: name },
    { ...loot(`install-${install}`, 56, [2770]), sourceObjectName: `${prefix} Silver` },
  ]);
  store.loadCorpus.mockResolvedValue(corpus(records));
  const list = await html(ObjectsPage({ searchParams: Promise.resolve({ q: name }) }));
  expect(list).toContain('href="/database/objects/55"');
  expect(list).not.toContain('href="/database/objects/56"');
  expect(list).toContain(`href="/database/objects?q=${prefix}+Copper&amp;sort=-name"`);
});

const fact = (out: string, name: string) => new RegExp(`>${name}</dt><dd[^>]*>(.*?)</dd>`).exec(out)?.[1];
const gathered = (installId: string, objectId: number, kind: string, extra: Record<string, unknown> = {}) => ({
  ...loot(installId, objectId, [2449]), sourceObjectName: "Peacebloom", gatherKind: kind, mapId: 1429, x: 40, y: 60, ...extra,
});

/** Durotar, so that a list of two objects has two zones and keeps its Zone column. */
const ELSEWHERE = { mapId: 1411 };

test("a herb 3 installs agree on shows its type, the skill players had and its zone; the Contains tab links the items", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    gathered("install-a", 1617, "herb", { gatherSkill: 1 }), gathered("install-b", 1617, "herb", { gatherSkill: 15 }), gathered("install-c", 1617, "herb", { gatherSkill: 30 }),
  ]));
  const page = await html(ObjectPage(props("1617")));
  expect(fact(page, "Type")).toBe("Herb");
  expect(fact(page, "Players&#x27; skill")).toMatch(/1 lowest · 15 middle · 3 installs/);
  expect(fact(page, "Zones?")).toContain(`href="/database/zones/1429-elwynn-forest"`);
  // The header says what it is and where, as an NPC page does.
  expect(page).toMatch(/<h1[^>]*>Peacebloom<\/h1>/);
  expect(page).toContain("Herb in Elwynn Forest");
  expect(page).toMatch(/role="tab"[^>]*>Contains<span[^>]*> \(1\)<\/span>/);
  expect(page).toContain('href="/database/items/2449"');
  // Two installs say it is a herb: no type, no skill, no zone.
  store.loadCorpus.mockResolvedValue(corpus([
    gathered("install-a", 1617, "herb", { gatherSkill: 1 }), gathered("install-b", 1617, "herb", { gatherSkill: 15 }), loot("install-c", 1617, [2449]),
  ]));
  const short = await html(ObjectPage(props("1617")));
  expect(fact(short, "Type")).not.toBe("Herb");
  expect(short).not.toContain("Players&#x27; skill");
  expect(short).not.toContain("/database/zones/1429");
});

test("a chest has a type and no skill row; the list shows type and zone columns and sorts by type", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...["a", "b", "c"].map((i) => gathered(`install-${i}`, 2843, "chest", { sourceObjectName: "Battered Chest" })),
    ...["a", "b", "c"].map((i) => gathered(`install-${i}`, 1617, "herb", { gatherSkill: 5, ...ELSEWHERE })),
  ]));
  const page = await html(ObjectPage(props("2843")));
  expect(fact(page, "Type")).toBe("Chest");
  expect(page).not.toContain("Players&#x27; skill");
  const list = await html(ObjectsPage({}));
  expect(list).toMatch(/>Type</);
  expect(list).toMatch(/>Zone</);
  expect(list).toContain(">Chest<");
  expect(list).toContain(">Herb<");
  expect(list).toContain("Elwynn Forest");
  expect(list).toContain('href="/database/objects?sort=type"');
  const byType = await html(ObjectsPage({ searchParams: Promise.resolve({ sort: "type" }) }));
  expect(byType.indexOf('href="/database/objects/2843"')).toBeLessThan(byType.indexOf('href="/database/objects/1617"'));
});

test("the list counts read in the singular for one: 1 item, not 1 items", async () => {
  store.loadCorpus.mockResolvedValue(corpus([loot("install-a", 1731, [2770]), loot("install-b", 1731, [2770]), loot("install-c", 1731, [])]));
  const list = await html(ObjectsPage({}));
  expect(list).toContain("3 loot windows · 1 item · 3 install IDs");
  expect(list).not.toContain("1 items");
});

test("two objects sharing a name say their zone, or their ID when the zone does not tell them apart", async () => {
  store.loadCorpus.mockResolvedValue(corpus([
    ...["a", "b", "c"].map((i) => gathered(`install-${i}`, 2843, "chest", { sourceObjectName: "Battered Chest" })),
    ...["a", "b", "c"].map((i) => gathered(`install-${i}`, 106318, "chest", { sourceObjectName: "Battered Chest" })),
    ...["a", "b", "c"].map((i) => gathered(`install-${i}`, 1617, "herb", { gatherSkill: 5 })),
  ]));
  const list = await html(ObjectsPage({}));
  const row = (id: number) => list.split("<tr").find((r) => r.includes(`href="/database/objects/${id}"`)) ?? "";
  // Both stand in Elwynn Forest here, so the zone tells them nothing: each says its ID beside the name.
  expect(row(2843)).toMatch(/>Battered Chest<\/a><span[^>]*>ID 2843<\/span>/);
  expect(row(106318)).toMatch(/>Battered Chest<\/a><span[^>]*>ID 106318<\/span>/);
  expect(row(1617)).not.toContain("ID 1617</span>");
});

test("a herb links its profession page, and agreed loot says how many items a loot window held on average", async () => {
  const window = (installId: string, items: { itemId: number; count: number }[]) => ({ ...gathered(installId, 1617, "herb"), items });
  store.loadCorpus.mockResolvedValue(corpus([
    window("install-a", [{ itemId: 2447, count: 2 }]), window("install-b", [{ itemId: 2447, count: 3 }, { itemId: 765, count: 1 }]), window("install-c", [{ itemId: 2447, count: 1 }]),
  ]));
  const page = await html(ObjectPage(props("1617")));
  expect(fact(page, "Profession")).toContain('href="/tools/professions/herbalism"');
  // 7 items over 3 loot windows: stacks counted, so it is not the 2 items seen over 3 windows, and the label says so.
  expect(fact(page, "Items per loot, stacks counted")).toBe("2.3");
  expect(page).not.toContain(">Items per loot</dt>");
  // Short of 3 installs, no average.
  store.loadCorpus.mockResolvedValue(corpus([window("install-a", [{ itemId: 2447, count: 2 }]), window("install-b", [{ itemId: 2447, count: 3 }])]));
  expect(await html(ObjectPage(props("1617")))).not.toContain(">Items per loot");
});

test("a chest has no profession row", async () => {
  store.loadCorpus.mockResolvedValue(corpus(["a", "b", "c"].map((i) => gathered(`install-${i}`, 2843, "chest", { sourceObjectName: "Battered Chest" }))));
  expect(await html(ObjectPage(props("2843")))).not.toContain(">Profession<");
});
