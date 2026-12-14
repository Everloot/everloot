import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  buildCreatureHeat, CREATURE_HEAT_ALERT_BYTES, CREATURE_HEAT_KEY, CREATURE_HEAT_REVISION, forgetStoredCreatureHeat,
  loadStoredCreatureHeat, parseCreatureHeat, writeCreatureHeat, type CreatureHeatFile,
} from "./creature-heat-store";
import { STAMP, stampOf } from "./stored-view-freshness";
import { WORLD_MAP } from "./world-map";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "key", r2SecretAccessKey: "secret", r2Bucket: "bucket" };
const OPEN = WORLD_MAP.zones[0]!.uiMapId;
const sighting = (installId: string, mapId = OPEN) => ({ kind: "npc_sighting", installId, capturedAt: "2026-12-01T00:00:00Z", npcId: 1137, name: "Rockjaw", mapId, x: 40.2, y: 50.9, positionKind: "player" });
const GOOD: CreatureHeatFile = { version: 1, revision: CREATURE_HEAT_REVISION, dataAsOf: "2026-12-01T00:00:00Z", heat: [{ npcId: 1137, mapId: OPEN, installs: 3, cells: [[40, 50, 3]] }] };

beforeEach(() => forgetStoredCreatureHeat());
afterEach(() => vi.restoreAllMocks());

describe("buildCreatureHeat", () => {
  test("keeps only open-world zones the world map draws, and carries no install, time or name", () => {
    const file = buildCreatureHeat({ records: ["a", "b", "c"].flatMap((i) => [sighting(i), sighting(i, 999_999)]), dataAsOf: "2026-12-01T00:00:00Z" });
    expect(file).toEqual(GOOD);
    expect(JSON.stringify(file)).not.toMatch(/installId|capturedAt|Rockjaw|"a"/);
  });
});

describe("parseCreatureHeat", () => {
  test("reads a good file by creature", () => {
    expect(parseCreatureHeat(JSON.stringify(GOOD))?.byNpc.get(1137)).toEqual(GOOD.heat);
  });
  test("refuses text that is not the file, an extra key in a grid, or a cell below the bar", () => {
    expect(parseCreatureHeat("not json")).toBeNull();
    expect(parseCreatureHeat(JSON.stringify({ ...GOOD, version: 2 }))).toBeNull();
    expect(parseCreatureHeat(JSON.stringify({ ...GOOD, heat: [{ ...GOOD.heat[0], installId: "a" }] }))).toBeNull();
    expect(parseCreatureHeat(JSON.stringify({ ...GOOD, heat: [{ ...GOOD.heat[0], cells: [[40, 50, 2]] }] }))).toBeNull();
  });
});

describe("writeCreatureHeat", () => {
  test("skips when no upload was added and the file is current", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 200, headers: { [STAMP]: stampOf("2026-12-01T00:00:00Z", CREATURE_HEAT_REVISION) } }));
    const build = vi.fn(async () => GOOD);
    expect(await writeCreatureHeat({ added: 0, dataAsOf: "2026-12-01T00:00:00Z" }, { cloud, fetch: fetch as typeof globalThis.fetch, build })).toEqual({ written: false });
    expect(build).not.toHaveBeenCalled();
  });

  test("writes the file with its stamp, and reports its size, grids and cells", async () => {
    const puts: Request[] = [];
    const fetch = vi.fn(async (req: Request) => { puts.push(req); return new Response(null, { status: 200 }); });
    const out = await writeCreatureHeat({ added: 2, dataAsOf: "2026-12-01T00:00:00Z" }, { cloud, fetch: fetch as unknown as typeof globalThis.fetch, build: async () => GOOD });
    expect(out).toEqual({ written: true, bytes: JSON.stringify(GOOD).length, grids: 1, cells: 1 });
    expect(puts[0]!.method).toBe("PUT");
    expect(puts[0]!.url).toContain(CREATURE_HEAT_KEY);
    expect(puts[0]!.headers.get(STAMP)).toBe(stampOf("2026-12-01T00:00:00Z", CREATURE_HEAT_REVISION));
  });

  test("a file past the alert size is still written, and logged as an error", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const big: CreatureHeatFile = { ...GOOD, heat: Array.from({ length: 30_000 }, (_, i) => ({ npcId: i + 1, mapId: OPEN, installs: 3, cells: Array.from({ length: 20 }, (_, x) => [x, 50, 3] as [number, number, number]) })) };
    const fetch = vi.fn(async () => new Response(null, { status: 200 }));
    const out = await writeCreatureHeat({ added: 1, dataAsOf: null }, { cloud, fetch: fetch as typeof globalThis.fetch, build: async () => big });
    expect(out.written).toBe(true);
    expect(out.bytes).toBeGreaterThan(CREATURE_HEAT_ALERT_BYTES);
    expect(out.oversize).toBe(true);
    expect(error).toHaveBeenCalledOnce();
  });

  test("a grid that fails the published shape stops the write before anything is sent", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 200 }));
    const leaky = { ...GOOD, heat: [{ ...GOOD.heat[0]!, installId: "a" } as unknown as CreatureHeatFile["heat"][number]] };
    await expect(writeCreatureHeat({ added: 1, dataAsOf: null }, { cloud, fetch: fetch as typeof globalThis.fetch, build: async () => leaky })).rejects.toThrow("not written");
    expect(fetch).not.toHaveBeenCalled();
  });

  test("a failed write throws, so the job records the step as failed", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 500 }));
    await expect(writeCreatureHeat({ added: 1, dataAsOf: null }, { cloud, fetch: fetch as typeof globalThis.fetch, build: async () => GOOD })).rejects.toThrow("500");
  });
});

describe("loadStoredCreatureHeat", () => {
  test("null with no cloud settings, no file, or a file that is not the shape; never throws", async () => {
    expect(await loadStoredCreatureHeat({ cloud: null })).toBeNull();
    forgetStoredCreatureHeat();
    expect(await loadStoredCreatureHeat({ cloud, fetch: (async () => new Response(null, { status: 404 })) as typeof fetch })).toBeNull();
    forgetStoredCreatureHeat();
    expect(await loadStoredCreatureHeat({ cloud, fetch: (async () => new Response('{"version":1,"heat":[{"npcId":1}]}')) as typeof fetch })).toBeNull();
    forgetStoredCreatureHeat();
    expect(await loadStoredCreatureHeat({ cloud, fetch: (async () => { throw new Error("down"); }) as typeof fetch })).toBeNull();
  });

  test("reads the stored file", async () => {
    const view = await loadStoredCreatureHeat({ cloud, fetch: (async () => new Response(JSON.stringify(GOOD))) as typeof fetch });
    expect(view?.byNpc.get(1137)?.[0]?.cells).toEqual([[40, 50, 3]]);
  });
});
