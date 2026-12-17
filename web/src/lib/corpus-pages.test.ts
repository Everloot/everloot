import { expect, test } from "vitest";
import { bodyWith, buildDigest, CHUNK_RECORDS, headOf, MAX_CHUNKS, readManifest, readRecords, writeBuild } from "./corpus-pages";
import type { EdgeCacheStore } from "./cf-edge-cache";

function memory() {
  const entries = new Map<string, Response>();
  const store = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  } as unknown as EdgeCacheStore;
  return { store, entries };
}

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
  const lines = Array.from({ length: CHUNK_RECORDS * 2 + 5 }, (_, i) => JSON.stringify({ i }));
  expect(await writeBuild(store, "d", { uploads: 1, records: 0 }, lines, null)).toBe(true);
  const m = (await readManifest(store, "d"))!;
  expect(m).toMatchObject({ total: lines.length, chunks: 3 });
  expect(await readRecords(store, "d", m, CHUNK_RECORDS - 2, CHUNK_RECORDS + 3)).toEqual(lines.slice(CHUNK_RECORDS - 2, CHUNK_RECORDS + 3));
  expect(await readRecords(store, "d", m, 0, lines.length)).toEqual(lines);
  expect(await readRecords(store, "d", m, 7, 7)).toEqual([]);
  entries.delete([...entries.keys()].find((k) => k.endsWith("/d/1"))!);
  expect(await readRecords(store, "d", m, CHUNK_RECORDS - 2, CHUNK_RECORDS + 3)).toBeNull();
  expect(await readRecords(store, "d", m, 0, 3)).toEqual(lines.slice(0, 3));
});

test("a manifest is not used at or after its authority expiry", async () => {
  const { store } = memory();
  await writeBuild(store, "d", {}, ["{}"], 1_000);
  expect(await readManifest(store, "d", 999)).not.toBeNull();
  expect(await readManifest(store, "d", 1_000)).toBeNull();
});

test("an oversized build, a missing store or a failing cache stores and reads nothing", async () => {
  const { store, entries } = memory();
  expect(await writeBuild(store, "d", {}, Array.from({ length: CHUNK_RECORDS * MAX_CHUNKS + 1 }, () => "1"), null)).toBe(false);
  expect(entries.size).toBe(0);
  expect(await writeBuild(null, "d", {}, ["1"], null)).toBe(false);
  expect(await readManifest(null, "d")).toBeNull();
  const broken = { match: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); } } as unknown as EdgeCacheStore;
  expect(await writeBuild(broken, "d", {}, ["1"], null)).toBe(false);
  expect(await readManifest(broken, "d")).toBeNull();
});

test("a malformed manifest is ignored", async () => {
  const { store, entries } = memory();
  await writeBuild(store, "d", {}, ["1"], null);
  const key = [...entries.keys()].find((k) => k.endsWith("/manifest"))!;
  entries.set(key, new Response(JSON.stringify({ v: 1, total: "1", chunk: 2000, chunks: 1, head: {}, until: null })));
  expect(await readManifest(store, "d")).toBeNull();
});
