import { beforeEach, expect, test, vi } from "vitest";
import { buildMapCellsFile, forgetStoredMapCells, loadStoredMapCells, MAP_CELLS_KEY, MAP_CELLS_REVISION, parseMapCells, writeMapCells } from "./map-cells-store";
import { STAMP, stampOf } from "./stored-view-freshness";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "synthetic-id", r2SecretAccessKey: "synthetic-secret", r2Bucket: "bucket" };
const asOf = "2026-12-08T14:10:12Z";
const corpus = { uploads: 3, dataAsOf: asOf, records: ["install-a", "install-b", "install-c"].flatMap((installId) => [
  { kind: "npc_sighting", installId, npcId: 7, name: "Defias Trapper", mapId: 1436, x: 40, y: 60, positionKind: "player", level: 12, reaction: "hostile", capturedAt: asOf },
  { kind: "npc_sighting", installId, npcId: 8, name: "Guard", mapId: 1436, x: 50, y: 50, positionKind: "npc", level: 30, reaction: "friendly", capturedAt: asOf },
  { kind: "loot", installId, sourceObjectId: 5, sourceObjectName: "Peacebloom", sourceEvidence: "loot-api", lootType: "gather", gatherKind: "herb", items: [{ itemId: 2447, count: 1 }], mapId: 1436, x: 20, y: 30, capturedAt: asOf },
  { kind: "recipe_observed", installId, profession: "Alchemy", recipe: "Potion", rank: 1, difficulty: "optimal", reagents: [], capturedAt: asOf },
]) };

/** One stored file, served with its stamp; a PUT replaces it. */
function bucket(initial?: { body: string; stamp: string }) {
  const state = { ...initial, puts: 0 };
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const req = input as Request;
    expect(new URL(req.url).pathname).toBe(`/bucket/${MAP_CELLS_KEY}`);
    if (req.method === "PUT") { state.body = await req.text(); state.stamp = req.headers.get(STAMP) ?? ""; state.puts++; return new Response(null); }
    if (state.body === undefined) return new Response("missing", { status: 404 });
    return new Response(req.method === "HEAD" ? null : state.body, { headers: { [STAMP]: state.stamp!, etag: '"1"' } });
  });
  return { fetch, state };
}

beforeEach(() => forgetStoredMapCells());

test("the file holds the hostile mob cells by band and the gathering cells, from the corpus, and no install id", () => {
  const file = buildMapCellsFile(corpus);
  expect(file).toMatchObject({ version: 1, revision: MAP_CELLS_REVISION, dataAsOf: asOf });
  expect(file.cells.mobs).toEqual({
    all: [{ mapId: 1436, i: 20, j: 30, count: 3, installs: 3, top: [{ id: 7, name: "Defias Trapper", count: 3 }] }],
    "11-15": [{ mapId: 1436, i: 20, j: 30, count: 3, installs: 3, top: [{ id: 7, name: "Defias Trapper", count: 3 }] }],
  });
  expect(file.cells.gathers).toEqual({ herb: [{ mapId: 1436, i: 10, j: 15, count: 3, installs: 3, top: [{ id: 5, name: "Peacebloom", count: 3 }] }], ore: [], fishing: [] });
  expect(JSON.stringify(file)).not.toContain("install-");
});

test("the file reads back as written, an older file without a layer gets the layer empty, and anything else is not the file", () => {
  const file = buildMapCellsFile(corpus);
  expect(parseMapCells(JSON.stringify(file))).toEqual({ dataAsOf: asOf, cells: file.cells });
  expect(parseMapCells("not json")).toBeNull();
  expect(parseMapCells(JSON.stringify({ ...file, version: 2 }))).toBeNull();
  expect(parseMapCells(JSON.stringify({ ...file, cells: { ...file.cells, gathers: { herb: [] } } }))).toBeNull();
  expect(parseMapCells(JSON.stringify({ ...file, cells: { ...file.cells, mobs: { all: [{ mapId: 1436, i: 1, j: 1, count: "3", installs: 2, top: [] }] } } }))).toBeNull();
  expect(parseMapCells(JSON.stringify({ ...file, cells: { ...file.cells, mobs: { all: [{ mapId: 1436, i: 1, j: 1, count: 3, installs: 2, top: [{ id: 1, name: 2, count: 1 }] }] } } }))).toBeNull();
});

test("the job writes the file stamped with the snapshot and revision, builds nothing while the stamp is current, and rewrites on a new snapshot", async () => {
  const { fetch, state } = bucket();
  const build = vi.fn(async () => buildMapCellsFile(corpus));
  const opts = { added: 0, dataAsOf: asOf };
  expect(await writeMapCells(opts, { cloud, fetch, build })).toMatchObject({ written: true });
  expect(state.stamp).toBe(stampOf(asOf, MAP_CELLS_REVISION));
  expect(parseMapCells(state.body!)).toEqual({ dataAsOf: asOf, cells: buildMapCellsFile(corpus).cells });
  expect(await writeMapCells(opts, { cloud, fetch, build })).toEqual({ written: false });
  expect(build).toHaveBeenCalledOnce();
  expect(await writeMapCells({ ...opts, dataAsOf: "2026-12-08T14:20:12Z" }, { cloud, fetch, build })).toMatchObject({ written: true });
  expect(await writeMapCells({ ...opts, added: 2 }, { cloud, fetch, build })).toMatchObject({ written: true });
  expect(state.puts).toBe(3);
  await expect(writeMapCells(opts, { cloud: null, fetch, build })).rejects.toThrow("cloud store");
});

test("a page reads the stored cells once and keeps them; with no file it gets null", async () => {
  const file = buildMapCellsFile(corpus);
  const { fetch } = bucket({ body: JSON.stringify(file), stamp: stampOf(asOf, MAP_CELLS_REVISION) });
  const now = () => Date.parse("2026-12-08T14:30:00Z");
  expect(await loadStoredMapCells({ cloud, fetch, now })).toEqual({ dataAsOf: asOf, cells: file.cells });
  expect(await loadStoredMapCells({ cloud, fetch, now })).not.toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
  forgetStoredMapCells();
  expect(await loadStoredMapCells({ cloud, fetch: bucket().fetch, now })).toBeNull();
  forgetStoredMapCells();
  expect(await loadStoredMapCells({ cloud: null })).toBeNull();
});
