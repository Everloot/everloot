// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { cacheCopy, DEGRADED_META } from "@/lib/cf-edge-cache";
import { itemIndex, memoryStore, shard0, siteManifest } from "@/lib/game-assets.fixture";

const { BASE, FOLDER } = vi.hoisted(() => ({ BASE: "https://assets.example.test/wow_classic_beta-70450-84bea423", FOLDER: "wow_classic_beta-70450-84bea423" }));

// The real name reader over a private store whose files the tests break and mend.
const store = vi.hoisted(() => ({ loadCorpus: vi.fn(), files: {} as Record<string, unknown>, assets: true }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/upload-store")>()), uploadStore: { loadCorpus: store.loadCorpus } }));
vi.mock("@/lib/game-assets", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/game-assets")>();
  const read = () => memoryStore(store.files);
  return {
    ...real,
    loadSiteAssets: async () => (store.assets ? real.parseSiteManifest(siteManifest, BASE) : null),
    readItemLevels: (a: never, ids: number[]) => real.readItemLevels(a, ids, read()),
    loadItemTips: (a: never, ids: number[]) => real.loadItemTips(a, ids, read()),
  };
});
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
import { forgetItemLevels, loadItemTips, parseSiteManifest, PRIVATE_UNREACHABLE } from "@/lib/game-assets";
import DropsPage from "./page";

const at = "2026-10-09T00:00:00.000Z";
const SHARD = `${FOLDER}/items/0.json`;
const privateFiles = { [`${FOLDER}/items.json`]: itemIndex, [SHARD]: shard0 };
/** What the shared cache keeps of the page, for a page that asks for five minutes. */
const keptFor = async (html: string) => (await cacheCopy(new Response(html, { headers: { "content-type": "text/html" } }), 300)).headers.get("cache-control");
const PARTIAL = "Some item names could not be read just now";
const render = async (q: Record<string, string>) => renderToStaticMarkup(await DropsPage({ searchParams: Promise.resolve(q) }));

let name = "";
beforeEach(async () => {
  forgetItemLevels();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", BASE);
  store.assets = true;
  store.files = { ...privateFiles };
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: at, records: ["install-aaa", "install-bbb", "install-ccc"].map((installId) => ({
    kind: "loot", eventId: `${installId}:1`, installId, capturedAt: at, sourceNpcId: 100, sourceEvidence: "loot-api", items: [{ itemId: 9, count: 1 }],
  })) });
  name = (await loadItemTips(parseSiteManifest(siteManifest, BASE), [9])).get(9)!.name;
});

test("a name search while the names cannot be read says so and is kept a minute only; once read, it finds the item", async () => {
  store.files[SHARD] = PRIVATE_UNREACHABLE;
  const broken = await render({ q: name });
  expect(broken).toContain(PARTIAL);
  expect(broken).toContain(`name="${DEGRADED_META}"`);
  expect(await keptFor(broken)).toContain("max-age=60");
  expect(broken).not.toContain("No sources match");
  store.files[SHARD] = shard0;
  const mended = await render({ q: name });
  expect(mended).toContain(`>${name}</a>`);
  expect(mended).not.toContain(PARTIAL);
  expect(mended).not.toContain(DEGRADED_META);
  expect(await keptFor(mended)).toContain("max-age=300");
});

test("one broken item record says so as well, and the item is found once the record is repaired", async () => {
  store.files[SHARD] = { ...shard0, "9": { ...shard0["9"], n: 7 } };
  const broken = await render({ q: name });
  expect(broken).toContain(PARTIAL);
  expect(await keptFor(broken)).toContain("max-age=60");
  store.files[SHARD] = shard0;
  const mended = await render({ q: name });
  expect(mended).toContain(`>${name}</a>`);
  expect(mended).not.toContain(PARTIAL);
});

test("a later page of a name search shows the notice, not a 404, while the names cannot be read", async () => {
  store.files[SHARD] = PRIVATE_UNREACHABLE;
  expect(await render({ q: name, page: "2" })).toContain(PARTIAL);
  store.files[SHARD] = shard0;
  await expect(render({ q: name, page: "2" })).rejects.toThrow();
});

test("the item sort says so too; a search by id or another sort needs no names and does not", async () => {
  store.files[SHARD] = PRIVATE_UNREACHABLE;
  expect(await render({ sort: "item" })).toContain("order may be off");
  for (const q of [{ q: "9" }, { sort: "drops" }] as Record<string, string>[]) expect(await render(q)).not.toContain(PARTIAL);
});

test("a failed manifest is a failed read; an unset asset URL and a name nobody has are plain no-matches", async () => {
  store.assets = false;
  expect(await render({ q: name })).toContain(PARTIAL);
  vi.stubEnv("NEXT_PUBLIC_GAME_ASSETS_URL", "");
  const unset = await render({ q: name });
  expect(unset).toContain("No sources match");
  expect(unset).not.toContain(DEGRADED_META);
  store.assets = true;
  const absent = await render({ q: "nothing like this" });
  expect(absent).toContain("No sources match");
  expect(absent).not.toContain(PARTIAL);
});
