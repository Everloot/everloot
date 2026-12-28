import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeEach, expect, test, vi } from "vitest";
import { agreedCollectionItems, collectionFactsFromRecords } from "@kb/collection-gap";
import { AGREED_MOUNTS_KEY, AGREED_MOUNTS_REVISION, buildAgreedMounts, forgetStoredAgreedMounts, loadStoredAgreedMounts, parseAgreedMounts, writeAgreedMounts } from "./agreed-mounts-store";
import { STAMP, stampOf } from "./stored-view-freshness";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "synthetic-id", r2SecretAccessKey: "synthetic-secret", r2Bucket: "bucket" };
const at = "2026-12-20T10:00:00Z";
const row = (installId: string, itemId: number, collection = "Mounts", source = "Vendor") =>
  ({ installId, eventId: `${installId}:${collection}:${source}:${itemId}`, capturedAt: at, kind: "collection_catalog", collection, source, itemId });
const three = (itemId: number, collection?: string) => ["a", "b", "c"].map((i) => row(i, itemId, collection));
// 700: three installs. 458: three installs naming three sources, in another case. 800: two installs. 900: one install
// three times. 39: three installs in another collection. 501: three installs own it, and none lists it.
const records = [
  ...three(700), row("a", 458, " mounts "), row("b", 458, "MOUNTS", "Quest"), row("c", 458, "Mounts", "Drop"),
  row("a", 800), row("b", 800), row("a", 900), row("a", 900, "Mounts", "Quest"), row("a", 900, "Mounts", "Drop"), ...three(39, "Pets"),
  ...["a", "b", "c"].map((installId) => ({ ...row(installId, 501), kind: "collection_owned" })),
];
const file = { version: 1, revision: AGREED_MOUNTS_REVISION, dataAsOf: at, spellIds: [458, 700] };

/** One stored file, served with its stamp; a PUT replaces it. `down` answers 503. */
function bucket(body?: string) {
  const state = { body, stamp: "", down: false };
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const req = input as Request;
    expect(new URL(req.url).pathname).toBe(`/bucket/${AGREED_MOUNTS_KEY}`);
    if (state.down) return new Response("down", { status: 503 });
    if (req.method === "PUT") { state.body = await req.text(); state.stamp = req.headers.get(STAMP) ?? ""; return new Response(null); }
    if (state.body === undefined) return new Response("missing", { status: 404 });
    return new Response(req.method === "HEAD" ? null : state.body, { headers: { [STAMP]: state.stamp } });
  });
  return { fetch, state };
}

beforeEach(() => forgetStoredAgreedMounts());

test("the stored answer is the one the pages worked out from every upload", async () => {
  const before = agreedCollectionItems("Mounts", collectionFactsFromRecords(records));
  const { fetch, state } = bucket();
  expect(await writeAgreedMounts({ added: 1, dataAsOf: at }, { cloud, fetch, build: async () => buildAgreedMounts({ records: records as never, dataAsOf: at }) })).toMatchObject({ written: true });
  expect(JSON.parse(state.body!)).toEqual(file);
  expect(state.stamp).toBe(stampOf(at, AGREED_MOUNTS_REVISION));
  expect(await loadStoredAgreedMounts({ cloud, fetch })).toEqual({ dataAsOf: at, spellIds: before });
  expect([...before].sort((a, b) => a - b)).toEqual([458, 700]);
});

test("the file names no install and nobody's owned mounts", () => {
  const text = JSON.stringify(buildAgreedMounts({ records: records as never, dataAsOf: at }));
  expect(Object.keys(JSON.parse(text)).sort()).toEqual(["dataAsOf", "revision", "spellIds", "version"]);
  expect(JSON.parse(text).spellIds).not.toContain(501);
});

test("a file nobody agreed in is an empty answer; text that is not the file is no answer", () => {
  expect(parseAgreedMounts(JSON.stringify({ ...file, spellIds: [] }))).toEqual({ dataAsOf: at, spellIds: new Set() });
  for (const bad of ["not json", "null", "[]", JSON.stringify({ ...file, version: 2 }), JSON.stringify({ ...file, revision: "mounts-0", spellIds: [] }), JSON.stringify({ ...file, revision: undefined }), JSON.stringify({ ...file, spellIds: undefined }), JSON.stringify({ ...file, spellIds: ["458"] }), JSON.stringify({ ...file, spellIds: [0] })]) {
    expect(parseAgreedMounts(bad), bad).toBeNull();
  }
});

test("a missing file is null and asked for again after a minute; a held one answers while storage is down", async () => {
  const { fetch, state } = bucket();
  let time = Date.parse(at);
  const now = () => time;
  expect(await loadStoredAgreedMounts({ cloud, fetch, now })).toBeNull();
  state.body = JSON.stringify(file);
  expect(await loadStoredAgreedMounts({ cloud, fetch, now })).toBeNull();
  time += 61_000;
  expect((await loadStoredAgreedMounts({ cloud, fetch, now }))?.spellIds.has(458)).toBe(true);
  state.down = true;
  time += 6 * 60_000;
  expect((await loadStoredAgreedMounts({ cloud, fetch, now }))?.spellIds.has(458)).toBe(true);
  forgetStoredAgreedMounts();
  expect(await loadStoredAgreedMounts({ cloud, fetch, now })).toBeNull();
  forgetStoredAgreedMounts();
  expect(await loadStoredAgreedMounts({ cloud: null })).toBeNull();
});

/** A real server that stalls on `method`, before its headers or half way through its body, and a fetch that reaches it. */
async function stalling(method: string, where: "headers" | "body") {
  const server = createServer((req, res: ServerResponse) => {
    req.resume();
    if (req.method !== method) { res.writeHead(404).end(); return; }
    if (where === "headers") return;
    res.writeHead(200, { "content-type": "application/json", [STAMP]: stampOf(at, AGREED_MOUNTS_REVISION) });
    res.write(JSON.stringify(file).slice(0, 20));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const seen: string[] = [];
  const doFetch = (async (input: Request, init?: RequestInit) => {
    seen.push(input.method);
    return fetch(url, { method: input.method, body: input.method === "PUT" ? await input.text() : undefined, signal: init?.signal });
  }) as typeof fetch;
  return { fetch: doFetch, seen, close: () => { server.closeAllConnections(); server.close(); } };
}

test.each(["headers", "body"] as const)("a read whose %s stall is unread at the deadline, and the next request reads for itself", async (where) => {
  const { fetch, seen, close } = await stalling("GET", where);
  try {
    const reads = [1, 2].map(() => loadStoredAgreedMounts({ cloud, fetch, timeoutMs: 100 }));
    expect(await Promise.all(reads)).toEqual([null, null]);
    expect(seen).toEqual(["GET", "GET"]);
  } finally { close(); }
}, 5_000);

test("a stalled write fails at the deadline instead of holding the job", async () => {
  const { fetch, seen, close } = await stalling("PUT", "headers");
  try {
    await expect(writeAgreedMounts({ added: 1, dataAsOf: at }, { cloud, fetch, timeoutMs: 100, build: async () => file as never })).rejects.toThrow(/timeout|aborted/i);
    expect(seen).toEqual(["PUT"]);
  } finally { close(); }
}, 5_000);

test("a stalled freshness check skips the write at the deadline", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { fetch, close } = await stalling("HEAD", "headers");
  const slow = (async (input: Request, init?: RequestInit) => fetch(input.method === "GET" ? new Request(input, { method: "HEAD" }) : input, init)) as typeof globalThis.fetch;
  try {
    expect(await writeAgreedMounts({ added: 0, dataAsOf: at }, { cloud, fetch: slow, timeoutMs: 100, build: async () => { throw new Error("built"); } })).toEqual({ written: false });
  } finally { close(); warn.mockRestore(); }
}, 5_000);
