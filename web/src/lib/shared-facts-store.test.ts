import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { IntakeRecord } from "@everloot/protocol";
import type { PublicationState } from "@kb/publication";
const stores = vi.hoisted(() => ({ loadState: vi.fn() }));
vi.mock("./upload-store", async () => {
  const { markAt } = await import("./sharing-store");
  return { uploadStore: {}, sharingStore: { authorityMark: async () => markAt(await stores.loadState(), Date.now()) } };
});
import { collectionFactsFromRecords } from "@kb/collection-gap";
import { goldFactsFromRecords } from "@kb/gold-ledger";
import { markAt } from "./sharing-store";
import { forgetSharedFacts, loadSharedFacts, parseSharedFacts, SharingChanged, writeSharedFacts } from "./shared-facts-store";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "id", r2SecretAccessKey: "secret", r2Bucket: "uploads" };
const at = "2026-11-12T00:00:00.000Z";
const records = [
  { kind: "collection_catalog", installId: "install-1", collection: "mount", source: "vendor", itemId: 10, capturedAt: at },
  { kind: "collection_catalog", installId: "install-1", collection: "mount", source: "drop", itemId: 11, capturedAt: at },
  { kind: "collection_owned", installId: "install-1", collection: "mount", itemId: 10, capturedAt: at },
  { kind: "gold_snapshot", installId: "install-1", character: "Ada", realm: "Forever Pioneer", currentCopper: 500, peakCopper: 900, capturedAt: at },
  { kind: "money_event", installId: "install-1", character: "Ada", realm: "Forever Pioneer", category: "loot", copper: 40, capturedAt: at },
] as unknown as IntakeRecord[];
const corpus = { records, dataAsOf: at };
const sharing: PublicationState = { suppressions: [], grants: [{ tokenHash: "a".repeat(64), installId: "install-1", realm: "Forever Pioneer", subject: "Ada",
  subjectType: "character", categories: ["gold"], expiresAt: "2026-11-13T00:00:00.000Z", createdAt: at }] } as unknown as PublicationState;

let file: { body: string; headers: Record<string, string> } | null;
let refuse: number | null;
const storage = vi.fn(async (input: RequestInfo | URL) => {
  const req = input as Request;
  if (refuse) return new Response(null, { status: refuse });
  if (req.method === "PUT") {
    file = { body: await req.text(), headers: Object.fromEntries(["x-amz-meta-data-as-of", "x-amz-meta-authority"].map((k) => [k, req.headers.get(k)!])) };
    return new Response(null);
  }
  return file ? new Response(req.method === "HEAD" ? null : file.body, { headers: file.headers }) : new Response(null, { status: 404 });
});
const mark = async () => markAt(await stores.loadState(), Date.now()).key;
type Read = Parameters<typeof writeSharedFacts>[1]["read"];
const build = vi.fn<Read>(async () => ({ authority: await mark(), corpus }));
const write = (added = 1, read = build) => writeSharedFacts({ added, dataAsOf: at }, { cloud, fetch: storage, read });
const load = () => loadSharedFacts({ cloud, fetch: storage });

beforeEach(() => {
  file = null; refuse = null;
  forgetSharedFacts(); storage.mockClear(); build.mockClear();
  stores.loadState.mockReset().mockImplementation(async () => structuredClone(sharing));
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(at);
});
afterEach(() => { vi.useRealTimers(); });

test("the stored facts are the ones the tools built from the uploads", async () => {
  // Exactly this: the job prints it to a public log, so it carries no size.
  expect(await write()).toEqual({ written: true });
  expect(await load()).toMatchObject({ dataAsOf: at, collection: collectionFactsFromRecords(records), gold: goldFactsFromRecords(records) });
});

test.each(["revoke", "expire", "suppress", "unreadable"])("a share that changed after the file was written withholds it at once: %s", async (change) => {
  await write();
  expect(await load()).not.toBeNull();
  const state = structuredClone(sharing);
  if (change === "revoke") state.grants[0]!.revokedAt = at;
  if (change === "expire") vi.setSystemTime("2026-11-14T00:00:00Z");
  if (change === "suppress") state.suppressions.push({ realm: "Forever Pioneer", character: "Ada" });
  if (change === "unreadable") stores.loadState.mockRejectedValue(new Error("sharing choices down"));
  else stores.loadState.mockResolvedValue(state);
  expect(await load()).toBeNull();
});

test("the choices are read after the file, so a share revoked while the file is on its way is not served", async () => {
  await write(); stores.loadState.mockClear();
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  const slow = vi.fn(async (input: RequestInfo | URL) => { await held; return storage(input); });
  const reading = loadSharedFacts({ cloud, fetch: slow });
  await vi.waitFor(() => expect(slow).toHaveBeenCalledOnce());
  expect(stores.loadState).not.toHaveBeenCalled();
  stores.loadState.mockResolvedValue({ grants: [], suppressions: [] });
  release();
  expect(await reading).toBeNull();
});

test("an idle run builds nothing until the uploads or the sharing choices move on", async () => {
  await write(); build.mockClear();
  expect(await write(0)).toEqual({ written: false });
  expect(build).not.toHaveBeenCalled();
  stores.loadState.mockResolvedValue({ grants: [], suppressions: [] });
  expect(await write(0)).toMatchObject({ written: true });
  expect(await load()).not.toBeNull();
});

test("a first run with nothing new writes the missing file; a storage error does not count as missing", async () => {
  expect(await write(0)).toMatchObject({ written: true });
  refuse = 503;
  await expect(write(0)).rejects.toThrow("shared facts freshness failed (503)");
});

test("choices that change while the facts are built write nothing and leave the old file", async () => {
  await write();
  const before = file;
  await expect(write(1, vi.fn<Read>(async () => {
    const read = { authority: await mark(), corpus };
    stores.loadState.mockResolvedValue({ grants: [], suppressions: [] });
    return read;
  }))).rejects.toBeInstanceOf(SharingChanged);
  expect(file).toBe(before);
});

test("rows picked under other choices are not written, though the choices before and after the read are the same", async () => {
  const during = markAt({ grants: [], suppressions: [] }, Date.now()).key;
  await expect(write(1, vi.fn<Read>(async () => ({ authority: during, corpus })))).rejects.toBeInstanceOf(SharingChanged);
  await expect(write(1, vi.fn<Read>(async () => ({ authority: undefined, corpus })))).rejects.toBeInstanceOf(SharingChanged);
  expect(file).toBeNull();
});

test("rows that name nobody are served whatever the choices, and an idle run leaves their file alone", async () => {
  const nobody = vi.fn<Read>(async () => ({ authority: null, corpus: { records: [], dataAsOf: at } }));
  await write(1, nobody);
  stores.loadState.mockResolvedValue({ grants: [], suppressions: [] });
  expect(await load()).toMatchObject({ authority: null, collection: { catalog: [], owned: [] } });
  expect(await write(0, nobody)).toEqual({ written: false });
});

test("rows that name someone are never written without a mark", async () => {
  for (const row of records.filter((r) => r.kind !== "collection_catalog")) {
    const read = vi.fn<Read>(async () => ({ authority: null, corpus: { records: [records[0]!, row], dataAsOf: at } }));
    await expect(write(1, read), row.kind).rejects.toBeInstanceOf(SharingChanged);
  }
  expect(file).toBeNull();
});

test.each([["collection", "owned"], ["gold", "snapshots"], ["gold", "events"]] as const)("a file without a mark that holds %s.%s gives no facts, even when the choices cannot be read", async (part, table) => {
  await write();
  const raw = JSON.parse(file!.body);
  const kept = raw.facts[part][table];
  raw.facts.authority = null;
  raw.facts.collection.owned = []; raw.facts.gold = { snapshots: [], events: [] };
  expect(parseSharedFacts(JSON.stringify(raw))).not.toBeNull();
  raw.facts[part][table] = kept;
  file = { body: JSON.stringify(raw), headers: {} };
  expect(await load()).toBeNull();
  stores.loadState.mockRejectedValue(new Error("sharing choices down"));
  forgetSharedFacts();
  expect(await load()).toBeNull();
});

test.each([{ character: "Ada" }, { guildName: "Iron Oath" }])("a file without a mark whose catalog row names someone gives no facts", async (name) => {
  await write(1, vi.fn<Read>(async () => ({ authority: null, corpus: { records: [records[0]!], dataAsOf: at } })));
  const raw = JSON.parse(file!.body);
  expect(parseSharedFacts(JSON.stringify(raw))).not.toBeNull();
  Object.assign(raw.facts.collection.catalog[0], name);
  expect(parseSharedFacts(JSON.stringify(raw))).toBeNull();
});

test("a missing file is asked for again on the next answer, not remembered as missing", async () => {
  expect(await load()).toBeNull();
  await write();
  expect(await load()).not.toBeNull();
});

test.each([
  ["not JSON", "<html>"], ["null", "null"], ["another version", JSON.stringify({ version: 2, facts: {} })], ["no facts", JSON.stringify({ version: 1 })],
  ["a table missing", JSON.stringify({ version: 1, facts: { dataAsOf: at, authority: "a", collection: { catalog: [], owned: [] }, gold: { snapshots: [] } } })],
  ["a broken row", JSON.stringify({ version: 1, facts: { dataAsOf: at, authority: "a", collection: { catalog: [{ itemId: 1 }], owned: [] }, gold: { snapshots: [], events: [] } } })],
])("a file this code cannot read gives no facts: %s", async (_, text) => {
  expect(parseSharedFacts(text)).toBeNull();
  file = { body: text, headers: {} };
  expect(await load()).toBeNull();
});

/** Each field a tool reads: one row of one table without it, or with a wrong type, and the file is not used. */
test.each([
  ["collection", "catalog", ["installId", "collection", "source", "itemId"]], ["collection", "owned", ["installId", "collection", "itemId"]],
  ["gold", "snapshots", ["installId", "character", "realm", "currentCopper", "peakCopper", "seenAt"]],
  ["gold", "events", ["installId", "character", "realm", "category", "copper", "seenAt"]],
] as const)("a row of %s.%s with a field missing or wrong gives no facts", async (part, table, fields) => {
  await write();
  expect(parseSharedFacts(file!.body)).not.toBeNull();
  for (const field of fields) for (const value of [undefined, null, {}]) {
    const raw = JSON.parse(file!.body);
    raw.facts[part][table][0][field] = value;
    expect(parseSharedFacts(JSON.stringify(raw)), `${table}.${field} ${JSON.stringify(value)}`).toBeNull();
  }
});

test("without the cloud store there are no facts to answer from", async () => {
  expect(await loadSharedFacts({ cloud: null, fetch: storage })).toBeNull();
  expect(storage).not.toHaveBeenCalled();
});
