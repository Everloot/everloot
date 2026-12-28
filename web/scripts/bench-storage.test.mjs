import { afterEach, beforeEach, expect, test, vi } from "vitest";

const held = vi.hoisted(() => ({ store: null }));
vi.mock("@/lib/upload-store", () => ({
  uploadStore: new Proxy({}, { get: (_, name) => (...args) => held.store[name](...args) }),
  sharingStore: { loadState: async () => ({ grants: [], suppressions: [] }) },
}));
vi.mock("@/lib/stored-views-run", () => ({ releaseKept: () => {} }));
import { runSnapshotPass } from "../src/lib/snapshot-pass";
import { retainedMarket } from "./bench-market-fixture.mjs";
import { STEPS, syntheticStorage, unwritten } from "./bench-storage.mjs";
const { createUploadStore } = await vi.importActual("../src/lib/upload-store");

const NOW = Date.parse("2026-10-20T12:00:00Z");
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

/** The real pass over the benchmark's storage. */
async function pass(fail) {
  const market = retainedMarket({ now: NOW, bytes: 100_000, houses: 3, openEntries: 100, lastReceivedAt: new Date(NOW - 3_600_000).toISOString(), lastIds: ["before"] }).body;
  const storage = syntheticStorage({ now: NOW, market, uploads: 3, houses: 3, fail });
  const cloud = { r2AccountId: "bench", r2AccessKeyId: "key", r2SecretAccessKey: "secret", r2Bucket: "bench", supabaseUrl: "https://index.invalid", supabaseServiceKey: "svc" };
  held.store = createUploadStore({ cloud, localDir: "unused", fetch: (input, init) => storage.handler(new Request(input, init)), now: () => new Date(NOW) });
  const answer = await runSnapshotPass(false, { idle: false, retryRollups: false, dataAsOf: null, settledWeek: null }).catch((err) => ({ ok: false, error: String(err) }));
  return { answer, missing: unwritten(storage.objects) };
}

test("a pass that wrote every step has nothing missing", async () => {
  const { answer, missing } = await pass(null);
  expect(answer).toMatchObject({ ok: true, market: { added: 3 } });
  expect(missing).toEqual([]);
});

test("a failed census is missing, although the pass answers ok", async () => {
  const { answer, missing } = await pass("census");
  expect(answer).toMatchObject({ ok: true, census: null });
  expect(missing).toEqual(["census"]);
});

test.each(Object.keys(STEPS))("a refused %s write is reported", async (step) => {
  expect((await pass(step)).missing).toContain(step);
});
