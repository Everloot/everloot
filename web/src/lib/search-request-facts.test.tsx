import { beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const reads = vi.hoisted(() => ({ items: vi.fn(), world: vi.fn(), tips: vi.fn() }));
vi.mock("./rollup-compute", () => ({ loadItemFacts: reads.items, loadWorldFacts: reads.world, computeRollups: async () => ({ rates: [], measuredZeros: [], rejected: [], stats: { uploads: 0, lootWindows: 0, records: 0, unreachable: false, dataAsOf: null } }) }));
vi.mock("./objects", () => ({ loadObjectFacts: async () => ({ rates: [], measuredZeros: [], names: [], unreachable: false }) }));
vi.mock("./game-assets", () => ({
  // No spell or item set names file here: the search has no spell or item set group.
  loadSpellNames: async () => null, loadItemSetNames: async () => null,
  loadItemNames: async () => null,
  PRIVATE_UNREACHABLE: Symbol("private bucket unreachable"),
  loadQuestNames: async () => null,
  loadSiteAssets: async () => ({ base: "https://assets.everloot.app/b" }),
  unknownItemIcon: (base: string) => `${base}/icons/134400.webp`,
  loadItemTips: reads.tips,
  readItemTips: async (assets: unknown, ids: number[]) => {
    const tips = (await reads.tips(assets, ids)) as Map<number, { icon: string }>;
    return { tips, icons: new Map([...tips].map(([id, t]) => [id, t.icon])), unreachable: false, degraded: false };
  },
}));
vi.mock("./completion-lists", async (original) => ({ ...await original<object>(), loadCatalog: async () => null }));
vi.mock("./lore", async (original) => ({ ...await original<object>(), searchLore: () => "unavailable" }));
import { GET } from "../app/search/suggest/route";
import SearchPage from "../app/search/page";

const facts = (published = true) => ({
  rates: [], npcs: [], unreachable: false,
  names: published ? ["a", "b", "c"].map((installId) => ({ installId, itemId: 2589, name: "Linen Cloth" })) : [],
});
beforeEach(() => {
  vi.clearAllMocks();
  reads.items.mockResolvedValue(facts());
  reads.world.mockResolvedValue({ npcs: [], quests: [], vendors: [], unreachable: false });
  reads.tips.mockImplementation(async (_assets, ids: number[]) => new Map(ids.map((id) => [id, { icon: `https://assets.everloot.app/b/icons/${id}.webp` }])));
});

test("a search page shares one item fact read between names and allowed icons", async () => {
  const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "Linen Cloth" }) }));
  expect(html).toContain("/database/items/2589");
  expect(html).toContain("icons/2589.webp");
  expect(reads.items).toHaveBeenCalledTimes(1);
  expect(reads.world).toHaveBeenCalledTimes(1);
});

test("a search scoped to one type is that type's list: it redirects before any fact read", async () => {
  await expect(SearchPage({ searchParams: Promise.resolve({ q: "Linen Cloth", in: "item" }) })).rejects.toThrow("NEXT_REDIRECT");
  expect(reads.items).not.toHaveBeenCalled();
  expect(reads.world).not.toHaveBeenCalled();
});

test("type-ahead shares facts within a request but rechecks publication on the next request", async () => {
  const before = await (await GET(new Request("https://everloot.app/search/suggest?q=2589&in=item"))).json();
  expect(before.results[0]).toMatchObject({ label: "Linen Cloth", icon: "https://assets.everloot.app/b/icons/2589.webp" });
  expect(reads.items).toHaveBeenCalledTimes(1);
  reads.items.mockResolvedValue(facts(false));
  reads.tips.mockClear();
  const after = await (await GET(new Request("https://everloot.app/search/suggest?q=2589&in=item"))).json();
  expect(after.results[0]?.label).not.toBe("Linen Cloth");
  expect(after.results.every((r: { icon?: string }) => !r.icon)).toBe(true);
  expect(reads.tips).not.toHaveBeenCalled();
  expect(reads.items).toHaveBeenCalledTimes(2);
});

test("blank and rejected searches do not start item fact reads", async () => {
  await SearchPage({ searchParams: Promise.resolve({}) });
  for (const query of ["", "?q=x&in=wrong", `?q=${"a".repeat(201)}`]) await GET(new Request(`https://everloot.app/search/suggest${query}`));
  expect(reads.items).not.toHaveBeenCalled();
});


test("a failed fact read rejects both searches, and tells an item box so, without an unhandled promise or stale icon", async () => {
  reads.items.mockRejectedValue(new Error("facts unavailable"));
  await expect(GET(new Request("https://everloot.app/search/suggest?q=Linen"))).rejects.toThrow("facts unavailable");
  const item = await GET(new Request("https://everloot.app/search/suggest?q=Linen&in=item"));
  expect(await item.json()).toMatchObject({ results: [], unread: true });
  expect(item.headers.get("Cache-Control")).toBe("no-store");
  await expect(SearchPage({ searchParams: Promise.resolve({ q: "Linen Cloth" }) })).rejects.toThrow("facts unavailable");
  expect(reads.tips).not.toHaveBeenCalled();
});
