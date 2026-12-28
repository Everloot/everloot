import { beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The real icon reader over a store with no stored aggregate: the case where the item facts would fall back to the corpus.
const loadCorpus = vi.hoisted(() => vi.fn());
const tips = vi.hoisted(() => vi.fn());
vi.mock("@/lib/upload-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/upload-store")>()), uploadStore: { loadCorpus } }));
vi.mock("@/lib/database-activity-store", () => ({ loadDatabaseActivity: async () => ({ generatedAt: "2026-11-27T11:01:42.276Z", entries: [{ kind: "item", id: 5, name: "Linen Cloth", path: "/database/items/5", installs: 3, publicAt: "2026-11-27T00:00:00Z" }] }) }));
vi.mock("@/lib/home-live", () => ({ withPageNames: async (entries: unknown[]) => entries }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/game-assets")>()), loadSiteAssets: async () => ({ base: "https://assets.example" }), readItemTips: tips }));
import Page from "./page";

beforeEach(() => { loadCorpus.mockReset().mockRejectedValue(new Error("the corpus was read")); });

test("the page draws its facts and icons without ever reading the corpus", async () => {
  tips.mockResolvedValue({ tips: new Map(), icons: new Map([[5, "https://assets.example/linen.webp"]]) });
  const html = renderToStaticMarkup(await Page());
  expect(html).toContain("Linen Cloth");
  expect(html).toContain("https://assets.example/linen.webp");
  expect(loadCorpus).not.toHaveBeenCalled();
});
