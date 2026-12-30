import { expect, test } from "vitest";
import { bodyWith, buildDigest, CHUNK_RECORDS, claimBuild, headOf, MAX_CHUNKS, readManifest, readRecords, releaseBuild, waitForBuild, writeBuild } from "./corpus-pages";
import type { EdgeCacheStore } from "./cf-edge-cache";

function memory() {
  const entries = new Map<string, Response>();
  const store = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  } as unknown as EdgeCacheStore;
  return { store, entries };
}

const line = (r: unknown) => JSON.stringify(r);
const same = (r: string) => r;

const id = { stamp: '"s"', authority: "a", kinds: ["loot"], commit: "c", secretId: "p" };

test("every input of a build changes its digest", () => {
  const first = buildDigest(id);
  for (const change of [{ stamp: '"t"' }, { authority: "b" }, { kinds: ["loot", "vendor"] }, { commit: "d" }, { secretId: "q" }]) {
    expect(buildDigest({ ...id, ...change })).not.toBe(first);
  }
  expect(buildDigest({ ...id })).toBe(first);
});

test("bodyWith writes what JSON.stringify writes, with records in the head's position", () => {
  const records = [{ a: 1, s: "x\"y\\z\u2028" }, { b: [1, 2], c: null }];
  const corpus = { uploads: 2, records, legacyRecords: 1, dataAsOf: "2026-12-01" };
  const fields = { ok: true, ...headOf(corpus), kinds: ["loot"], offset: 0, limit: 2, total: 2, next: null };
  const expected = JSON.stringify({ ok: true, ...corpus, kinds: ["loot"], records, offset: 0, limit: 2, total: 2, next: null });
  expect(bodyWith(fields, records.map((r) => JSON.stringify(r)))).toBe(expected);
  expect(bodyWith({ ok: true, $: "$&$'" }, [])).toBe(JSON.stringify({ ok: true, $: "$&$'", records: [] }));
});

test("records read back across chunk edges, and a lost chunk reads as null", async () => {
  const { store, entries } = memory();
  const records = Array.from({ length: CHUNK_RECORDS * 2 + 5 }, (_, i) => ({ i }));
  const lines = records.map((r) => JSON.stringify(r));
  expect(await writeBuild(store, "d", { uploads: 1, records: 0 }, records, line, null)).toBe(true);
  const m = (await readManifest(store, "d"))!;
  expect(m).toMatchObject({ total: lines.length, chunks: 3 });
  expect(await readRecords(store, "d", m, CHUNK_RECORDS - 2, CHUNK_RECORDS + 3)).toEqual(lines.slice(CHUNK_RECORDS - 2, CHUNK_RECORDS + 3));
  expect(await readRecords(store, "d", m, 0, lines.length)).toEqual(lines);
  expect(await readRecords(store, "d", m, 7, 7)).toEqual([]);
  entries.delete([...entries.keys()].find((k) => k.endsWith("/1"))!);
  expect(await readRecords(store, "d", m, CHUNK_RECORDS - 2, CHUNK_RECORDS + 3)).toBeNull();
  expect(await readRecords(store, "d", m, 0, 3)).toEqual(lines.slice(0, 3));
});

test("a manifest is not used at or after its authority expiry", async () => {
  const { store } = memory();
  await writeBuild(store, "d", {}, ["{}"], same, 1_000);
  expect(await readManifest(store, "d", 999)).not.toBeNull();
  expect(await readManifest(store, "d", 1_000)).toBeNull();
});

test("an oversized build, a missing store or a failing cache stores and reads nothing", async () => {
  const { store, entries } = memory();
  let serialised = 0;
  const count = (r: string) => { serialised++; return r; };
  expect(await writeBuild(store, "d", {}, Array.from({ length: CHUNK_RECORDS * MAX_CHUNKS + 1 }, () => "1"), count, null)).toBe(false);
  expect(entries.size).toBe(0);
  expect(serialised).toBe(0);
  expect(await writeBuild(null, "d", {}, ["1"], same, null)).toBe(false);
  expect(await readManifest(null, "d")).toBeNull();
  const broken = { match: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); } } as unknown as EdgeCacheStore;
  expect(await writeBuild(broken, "d", {}, ["1"], same, null)).toBe(false);
  expect(await readManifest(broken, "d")).toBeNull();
});

test("a malformed manifest is ignored", async () => {
  const { store, entries } = memory();
  await writeBuild(store, "d", {}, ["1"], same, null);
  const key = [...entries.keys()].find((k) => k.endsWith("/manifest"))!;
  const good = JSON.parse(await entries.get(key)!.clone().text());
  for (const bad of [{ v: 1 }, { gen: "../x" }, { gen: 7 }, { total: "1" }, { chunk: 0 }, { head: null }, { until: "soon" }]) {
    entries.set(key, new Response(JSON.stringify({ ...good, ...bad })));
    expect(await readManifest(store, "d")).toBeNull();
  }
  entries.set(key, new Response(JSON.stringify(good)));
  expect(await readManifest(store, "d")).not.toBeNull();
});

test("each write is its own generation: a manifest reads only the chunks written with it", async () => {
  const { store, entries } = memory();
  const first = Array.from({ length: CHUNK_RECORDS + 1 }, (_, i) => ({ i, w: 1 }));
  const second = Array.from({ length: CHUNK_RECORDS + 1 }, (_, i) => ({ i, w: 2 }));
  await writeBuild(store, "d", {}, first, line, null);
  const m1 = (await readManifest(store, "d"))!;
  await writeBuild(store, "d", {}, second, line, null);
  const m2 = (await readManifest(store, "d"))!;
  expect(m2.gen).not.toBe(m1.gen);
  expect(await readRecords(store, "d", m1, CHUNK_RECORDS - 1, CHUNK_RECORDS + 1)).toEqual(first.slice(CHUNK_RECORDS - 1).map(line));
  expect(await readRecords(store, "d", m2, CHUNK_RECORDS - 1, CHUNK_RECORDS + 1)).toEqual(second.slice(CHUNK_RECORDS - 1).map(line));
  expect([...entries.keys()].filter((k) => /\/[a-f0-9]{16}\/\d+$/.test(k))).toHaveLength(4);
});

test("one claim per key: a second claim waits, and a released claim with no build ends the wait at once", async () => {
  const { store } = memory();
  expect(await claimBuild(store, "k")).toBe(true);
  expect(await claimBuild(store, "k")).toBe(false);
  const waited = waitForBuild(store, "k", 2_000);
  await writeBuild(store, "k", {}, ["1"], same, null);
  await releaseBuild(store, "k");
  expect(await waited).not.toBeNull();
  expect(await claimBuild(store, "k")).toBe(true);
  await releaseBuild(store, "k");
  const started = Date.now();
  expect(await waitForBuild(store, "nothing", 2_000)).toBeNull();
  expect(Date.now() - started).toBeLessThan(1_000);
  expect(await claimBuild(null, "k")).toBe(false);
});

test("a wait follows a held claim past the old 3-second bound, and a claim still held at its end is busy, not a read", async () => {
  const { store } = memory();
  expect(await claimBuild(store, "slow")).toBe(true);
  const started = Date.now();
  const waited = waitForBuild(store, "slow", 5_000);
  await new Promise((resolve) => setTimeout(resolve, 3_500));
  await writeBuild(store, "slow", {}, ["1"], same, null);
  await releaseBuild(store, "slow");
  expect(await waited).toMatchObject({ total: 1 });
  expect(Date.now() - started).toBeGreaterThanOrEqual(3_500);
  // A claim that is never released: the wait ends busy, so the caller does not read the corpus itself.
  expect(await claimBuild(store, "stuck")).toBe(true);
  expect(await waitForBuild(store, "stuck", 400)).toBe("busy");
  await releaseBuild(store, "stuck");
}, 10_000);
