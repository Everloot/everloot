import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEGRADED_META } from "@/lib/cf-edge-cache";
import { forgetPrivateReads, forgetSiteAssets } from "@/lib/game-assets";
import { itemIndex, shard0, siteManifest } from "@/lib/game-assets.fixture";

/** A dungeon page is complete without its item names and icons, so their files never hold it up or drop its records. */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/lib/wiki-names", async (original) => ({
  ...await original<typeof import("@/lib/wiki-names")>(),
  readTokens: async () => ({ degraded: false, tokens: new Map() }),
}));
vi.mock("@/lib/wiki-dungeon-records", () => ({
  loadDungeonRecords: async () => ({
    unavailable: false, dataAsOf: null,
    quests: [{ questId: 300, title: "Synthetic quest", side: null, giverNpcId: null, giverName: null, rewards: [25], rewardNames: [null] }],
    loot: [["Agreed drop", 9], [null, 25]].map(([itemName, itemId]) => ({ encounterId: 1, boss: "Synthetic boss", itemId, itemName, sourceNpcId: 50, kills: 10, drops: 2, rate: 0.2, reporters: 3, public: true })),
  }),
}));
vi.mock("@/lib/rollup-compute", () => ({
  loadInstanceFacts: async () => ({ entrances: [], encounters: [], sightings: [], unreachable: false }),
  loadItemFacts: async () => ({ rates: [], names: [], npcs: [], unreachable: false }),
}));
vi.mock("@/lib/item-view-store", () => ({ loadItemView: async () => ({ agreed: new Map(), dropped: new Set([9, 25]) }) }));

beforeEach(() => {
  vi.stubEnv("WIKI_DIR", fileURLToPath(new URL("../../../test/wiki", import.meta.url)));
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", "https://assets.example.test/build/70450");
  vi.stubEnv("GAME_DATA_S3_ENDPOINT", "https://files.example.test");
  vi.stubEnv("GAME_DATA_BUCKET", "fixture");
  vi.stubEnv("GAME_DATA_ACCESS_KEY_ID", "fixture-id");
  vi.stubEnv("GAME_DATA_SECRET_ACCESS_KEY", "fixture-secret");
  forgetPrivateReads();
  forgetSiteAssets();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** The page, with `answers` by the end of the file's path; any other file is not there. */
async function draw(answers: Record<string, () => Response | Promise<Response>>) {
  vi.stubGlobal("fetch", async (input: Request | string) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    const key = Object.keys(answers).find((end) => path.endsWith(end));
    return key ? answers[key]!() : new Response(null, { status: 404 });
  });
  const { default: WikiArticle } = await import("./page");
  const start = performance.now();
  const html = renderToStaticMarkup(await WikiArticle({ params: Promise.resolve({ slug: "test-dungeon" }) }));
  return { html, ms: performance.now() - start };
}
const healthy = {
  "/manifest.json": () => Response.json(siteManifest),
  "/items.json": () => Response.json(itemIndex),
  "/items/0.json": () => Response.json(shard0),
};
const recorded = (html: string) => {
  expect(html).toContain("Synthetic boss");
  expect(html).toContain("Synthetic quest");
  expect(html).toContain(">Agreed drop</a>");
};

test("healthy files name the items, and the page keeps its usual lifetime", async () => {
  const { html } = await draw(healthy);
  recorded(html);
  expect(html).toContain(">Worn Shortsword</a>");
  expect(html).not.toContain(DEGRADED_META);
});

test("a failed item file keeps the loot and quests, and the page is kept only briefly", async () => {
  const { html } = await draw({ ...healthy, "/items/0.json": () => new Response(null, { status: 503 }) });
  recorded(html);
  expect(html).toContain(">Item 25</a>");
  expect(html).toContain(DEGRADED_META);
});

test.each([
  ["/item-names.json", "of another shape", { schema: "wrong" }],
  ["/items.json", "of another shape", { schema: "wrong" }],
  ["/items/0.json", "of another shape", []],
  ["/item-names.json", "holding only null", null],
  ["/items.json", "holding only null", null],
  ["/items/0.json", "holding only null", null],
  ["/items/0.json", "with a broken record", { ...shard0, 25: { n: 5 } }],
])("a %s %s is asked for again soon, and the corrected file is used", async (file, _what, bad) => {
  const { html } = await draw({ ...healthy, [file]: () => Response.json(bad) });
  recorded(html);
  expect(html).toContain(DEGRADED_META);
  vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
  const fixed = await draw(healthy);
  expect(fixed.html).toContain(">Worn Shortsword</a>");
  expect(fixed.html).not.toContain(DEGRADED_META);
});

test("files that are not there are no failure: the page keeps its usual lifetime", async () => {
  const { html } = await draw({ "/manifest.json": healthy["/manifest.json"] });
  recorded(html);
  expect(html).not.toContain(DEGRADED_META);
});

test.each(["/item-names.json", "/items.json", "/items/0.json"])("a stalled %s holds the page for under two seconds, then the guide shows without it", async (file) => {
  let release!: (answer: Response) => void;
  const stalled = new Promise<Response>((resolve) => { release = resolve; });
  try {
    const { html, ms } = await draw({ ...healthy, [file]: () => stalled });
    recorded(html);
    expect(html).toContain(DEGRADED_META);
    expect(ms).toBeLessThan(2000);
  } finally {
    release(new Response(null, { status: 404 }));
  }
});
