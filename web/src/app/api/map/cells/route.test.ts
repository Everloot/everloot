import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({ uploadStore: { loadCorpus: store.loadCorpus } }));

import { GET } from "./route";
import { buildMapCellsFile, forgetStoredMapCells, MAP_CELLS_KEY, MAP_CELLS_REVISION } from "@/lib/map-cells-store";
import { STAMP, stampOf } from "@/lib/stored-view-freshness";

const req = (query: string) => new Request(`https://everloot.app/api/map/cells${query}`);
const installs = ["install-secret-a", "install-secret-b", "install-secret-c"];
const mobs = (npcId: number, mapId: number, x: number, y: number, name: string, level = 12) =>
  installs.map((installId) => ({ kind: "npc_sighting", installId, npcId, name, mapId, x, y, level, reaction: "hostile", positionKind: "player", capturedAt: "2026-12-08T00:00:00Z" }));
const herbs = (objectId: number, mapId: number, x: number, y: number, name: string) =>
  installs.map((installId) => ({
    kind: "loot", installId, sourceObjectId: objectId, sourceObjectName: name, sourceEvidence: "loot-api", lootType: "gather", gatherKind: "herb",
    items: [{ itemId: 2447, count: 1 }], mapId, x, y, capturedAt: "2026-12-08T00:00:00Z",
  }));
// Westfall and Elwynn Forest on Eastern Kingdoms, Durotar on Kalimdor, Mount Hyjal held back on Kalimdor.
const corpus = { uploads: 3, dataAsOf: "2026-12-08T12:00:00.000Z", records: [
  ...mobs(7, 1436, 40, 60, "Defias Trapper"), ...mobs(8, 1429, 30, 30, "Kobold Vermin", 3), ...mobs(9, 1411, 50, 50, "Scorpid Worker"), ...mobs(10, 2482, 50, 50, "Held Warden", 60),
  ...herbs(100, 1436, 20, 20, "Peacebloom"), ...herbs(101, 2482, 10, 10, "Held Herb"),
  // Two installs on a spot: a count the layer never shows.
  ...mobs(11, 1436, 90, 90, "Two Installs").slice(0, 2),
] };

beforeEach(() => {
  forgetStoredMapCells();
  store.loadCorpus.mockReset().mockResolvedValue(corpus);
});

test("a continent's answer holds its squares by band and gathering kind, cached at the CDN and never indexed; no install id leaves the site", async () => {
  const res = await GET(req("?continent=0"));
  expect(res.status).toBe(200);
  expect(res.headers.get("cdn-cache-control")).toBe("public, max-age=300");
  expect(res.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=300");
  expect(res.headers.get("x-robots-tag")).toBe("noindex");
  const text = await res.text();
  const body = JSON.parse(text);
  expect(body).toMatchObject({ ok: true, continent: 0, spoilers: false, dataAsOf: "2026-12-08T12:00:00.000Z", stored: false, unreachable: false, step: 2 });
  expect(Object.keys(body.mobs)).toEqual(["all", "1-5", "11-15"]);
  expect(body.mobs.all.map((c: { mapId: number; count: number }) => [c.mapId, c.count])).toEqual([[1429, 3], [1436, 3]]);
  expect(body.mobs["11-15"]).toEqual([{ mapId: 1436, i: 20, j: 30, count: 3, installs: 3, top: [{ id: 7, name: "Defias Trapper", count: 3 }] }]);
  expect(body.gathers).toEqual({ herb: [{ mapId: 1436, i: 10, j: 10, count: 3, installs: 3, top: [{ id: 100, name: "Peacebloom", count: 3 }] }], ore: [], fishing: [] });
  expect(text).not.toContain("install-secret");
  expect(text).not.toContain("Two Installs");
  expect(text).not.toContain("Scorpid Worker");
});

test("held-back zones' squares come only with spoilers=1", async () => {
  const off = await (await GET(req("?continent=1"))).json();
  expect(off.mobs.all.map((c: { mapId: number }) => c.mapId)).toEqual([1411]);
  expect(off.gathers.herb).toEqual([]);
  expect(JSON.stringify(off)).not.toContain("Held");
  const on = await (await GET(req("?continent=1&spoilers=1"))).json();
  expect(on.mobs.all.map((c: { mapId: number }) => c.mapId)).toEqual([1411, 2482]);
  expect(on.mobs["56-60"][0]).toMatchObject({ mapId: 2482, top: [{ id: 10, name: "Held Warden", count: 3 }] });
  expect(on.gathers.herb.map((c: { mapId: number }) => c.mapId)).toEqual([2482]);
});

test("a bad continent is refused, uncached", async () => {
  for (const q of ["", "?continent=", "?continent=7", "?continent=1.0", "?continent=abc"]) {
    const res = await GET(req(q));
    expect(res.status, q).toBe(400);
    expect(res.headers.get("cache-control"), q).toBe("no-store");
  }
});

test("unreachable storage answers empty, marked so and not cached", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  const res = await GET(req("?continent=0"));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toMatchObject({ unreachable: true, stored: false, dataAsOf: null, mobs: {}, gathers: { herb: [], ore: [], fishing: [] } });
});

test("the stored file gives the same answer with zero corpus reads", async () => {
  const before = await (await GET(req("?continent=0&spoilers=1"))).json();
  const file = buildMapCellsFile(corpus);
  const env = { R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "id", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "uploads" };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.endsWith(MAP_CELLS_KEY)
      ? new Response(JSON.stringify(file), { status: 200, headers: { [STAMP]: stampOf(corpus.dataAsOf, MAP_CELLS_REVISION), etag: '"1"' } })
      : new Response("{}", { status: 404 });
  }));
  store.loadCorpus.mockClear();
  try {
    forgetStoredMapCells();
    const after = await (await GET(req("?continent=0&spoilers=1"))).json();
    expect(after).toEqual({ ...before, stored: true });
    expect(store.loadCorpus).not.toHaveBeenCalled();
  } finally {
    forgetStoredMapCells();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
