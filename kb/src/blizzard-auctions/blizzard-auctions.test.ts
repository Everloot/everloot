import { expect, it, vi } from "vitest";
import { ApiError, ForeverApi, type ApiResult } from "../armory/api.js";
import { StoreError } from "../armory/store.js";
import { PartialFailure, REPEATED_FAILURE_MS, runAuctions } from "./job.js";
import { AuctionStore, type JobStore } from "./store.js";
import { listings, summarize } from "./summary.js";

// Invented listings in the two shapes Forever serves: items (buyout per auction) and commodities (unit_price).
const items = {
  id: 110,
  name: "Alliance Auction House",
  auctions: [
    { id: 1, item: { id: 9797, bonus_lists: [12743] }, buyout: 2100, quantity: 1, time_left: "SHORT" },
    { id: 2, item: { id: 9797 }, buyout: 1900, quantity: 1, time_left: "LONG" },
    { id: 3, item: { id: 9797 }, buyout: 99_000, quantity: 1, time_left: "LONG" },
    { id: 4, item: { id: 2974 }, bid: 300, quantity: 1, time_left: "LONG" },
    { id: 5, item: { id: 14248, modifiers: [{ type: 28, value: 5245 }] }, buyout: 10_500, quantity: 1, time_left: "SHORT" },
    { id: 6, item: { id: "x" }, buyout: 10, quantity: 1 },
  ],
};
const commodities = {
  auctions: [
    { id: 10, item: { id: 954 }, quantity: 20, unit_price: 172, time_left: "SHORT" },
    { id: 11, item: { id: 954 }, quantity: 1, unit_price: 150, time_left: "SHORT" },
    { id: 12, item: { id: 954 }, quantity: 5, unit_price: 900, time_left: "LONG" },
  ],
};

it("summarizes each item: lowest unit, quantity-weighted median, units and listings; bid-only and malformed left out", () => {
  expect(summarize(items, commodities)).toEqual([
    { item_id: 954, min_unit: 150, typical_unit: 172, quantity: 26, auctions: 3 },
    { item_id: 9797, min_unit: 1900, typical_unit: 2100, quantity: 3, auctions: 3 },
    { item_id: 14248, min_unit: 10_500, typical_unit: 10_500, quantity: 1, auctions: 1 },
  ]);
  // A buyout covers the whole auction: a stack of 4 for 1000 is 250 a unit.
  expect(listings({ auctions: [{ item: { id: 7 }, buyout: 1000, quantity: 4 }] })).toEqual([[7, 250, 4]]);
  // An empty house answers without an `auctions` key.
  expect(summarize({ id: 112, name: "Alliance Auction House" }, null)).toEqual([]);
});

const ok = (body: unknown, lastModified: string | null = "Fri, 13 Nov 2026 12:22:32 GMT"): ApiResult => ({ status: 200, body, lastModified });
const index = { rulesets: [{ id: 15 }, { id: 1 }] };
const houses = (ids: number[]) => ({ auctions: ids.map((id) => ({ id, name: id < 113 ? "Alliance Auction House" : "Horde Auction House" })) });

function fakeApi(over: Record<string, () => Promise<ApiResult>> = {}) {
  const responses: Record<string, ApiResult> = {
    "/data/wow/ruleset/index": ok(index),
    "/data/wow/ruleset/1/auctions/": ok(houses([110, 113])),
    "/data/wow/ruleset/15/auctions/": ok(houses([110, 113, 116])),
    "/data/wow/ruleset/1/auctions/110": ok(items),
    "/data/wow/ruleset/1/auctions/110/commodities": ok(commodities, "Fri, 13 Nov 2026 12:22:40 GMT"),
    "/data/wow/ruleset/1/auctions/113": ok({ id: 113 }),
    "/data/wow/ruleset/1/auctions/113/commodities": ok({}),
    "/data/wow/ruleset/15/auctions/116": ok(items, null),
    "/data/wow/ruleset/15/auctions/116/commodities": ok({}, null),
  };
  // Like Blizzard: a document whose Last-Modified is not after If-Modified-Since answers 304 with no body.
  return {
    get: vi.fn(async (path: string, _kind: "dynamic", opts?: { ifModifiedSince?: string }): Promise<ApiResult> => {
      const doc = over[path] ? await over[path]() : responses[path] ?? { status: 404, body: null, lastModified: null };
      if (doc.status === 200 && doc.lastModified && opts?.ifModifiedSince && Date.parse(doc.lastModified) <= Date.parse(opts.ifModifiedSince))
        return { status: 304, body: null, lastModified: doc.lastModified };
      return doc;
    }),
  };
}
const fakeStore = (put: JobStore["put"] = async (_r, _h, rows) => rows.length, stamps: JobStore["stamps"] = async () => new Map()) =>
  ({ put: vi.fn(put), purge: vi.fn(async () => 7), stamps: vi.fn(stamps) });
const now = () => new Date("2026-11-13T13:41:00Z");
const sleep = async () => {};

it("reads each house once through the first ruleset listing it, stamps each document with its own time, and purges", async () => {
  const api = fakeApi();
  const store = fakeStore();
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now });
  expect(api.get.mock.calls.map(([p]) => p)).toEqual([
    "/data/wow/ruleset/index",
    "/data/wow/ruleset/1/auctions/",
    "/data/wow/ruleset/15/auctions/",
    "/data/wow/ruleset/1/auctions/110",
    "/data/wow/ruleset/1/auctions/110/commodities",
    "/data/wow/ruleset/1/auctions/113",
    "/data/wow/ruleset/1/auctions/113/commodities",
    "/data/wow/ruleset/15/auctions/116",
    "/data/wow/ruleset/15/auctions/116/commodities",
  ]);
  expect(store.put.mock.calls.map(([region, house, rows]) => [region, house, rows.length])).toEqual([
    ["us", { house_id: 110, name: "Alliance Auction House", kind: "items", snapshot_at: "2026-11-13T12:22:32.000Z" }, 2],
    ["us", { house_id: 110, name: "Alliance Auction House", kind: "commodities", snapshot_at: "2026-11-13T12:22:40.000Z" }, 1],
    ["us", { house_id: 113, name: "Horde Auction House", kind: "items", snapshot_at: "2026-11-13T12:22:32.000Z" }, 0],
    ["us", { house_id: 113, name: "Horde Auction House", kind: "commodities", snapshot_at: "2026-11-13T12:22:32.000Z" }, 0],
    ["us", { house_id: 116, name: "Horde Auction House", kind: "items", snapshot_at: "2026-11-13T13:41:00.000Z" }, 2],
    ["us", { house_id: 116, name: "Horde Auction House", kind: "commodities", snapshot_at: "2026-11-13T13:41:00.000Z" }, 0],
  ]);
  expect(store.purge).toHaveBeenCalledTimes(1);
  expect(result).toEqual({ calls: 9, houses: 3, written: 5, unchanged: 0, failed: 0, purged: 7 });
  expect(log.at(-1)).toBe("us: 9 Blizzard API calls of 100; 3 houses, 5 item rows, 0 unchanged, 0 failed; 7 rows past 30 days purged");
});

it("takes a newer commodities document while the items one is unchanged, each with its own time", async () => {
  // A store that, like blizzard_auctions_put, keeps one time per house document and refuses one that is not newer.
  const stored = new Map<string, string>();
  const store = fakeStore(async (_r, h, rows) => {
    const key = `${h.house_id}:${h.kind}`;
    if ((stored.get(key) ?? "") >= h.snapshot_at) return null;
    stored.set(key, h.snapshot_at);
    return rows.length;
  });
  await runAuctions({ region: "us", budget: 100, api: fakeApi(), store, log: () => {}, now });
  const later = fakeApi({
    "/data/wow/ruleset/1/auctions/110/commodities": async () => ok(commodities, "Fri, 13 Nov 2026 13:22:40 GMT"),
  });
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api: later, store, log: (l) => log.push(l), now });
  expect(log).toContain("house 110 (Alliance Auction House) items: unchanged since 2026-11-13T12:22:32.000Z");
  expect(log).toContain("house 110 (Alliance Auction House) commodities: 1 items as of 2026-11-13T13:22:40.000Z");
  expect(stored.get("110:items")).toBe("2026-11-13T12:22:32.000Z");
  expect(stored.get("110:commodities")).toBe("2026-11-13T13:22:40.000Z");
  expect(result).toMatchObject({ written: 1, failed: 0 });
});

it("asks for each document only if it is newer than the stored one, so a held document costs a 304 and no write", async () => {
  const api = fakeApi({
    "/data/wow/ruleset/1/auctions/110/commodities": async () => ok(commodities, "Fri, 13 Nov 2026 13:22:40 GMT"),
  });
  const store = fakeStore(undefined, async () => new Map([
    [110, { items: "2026-11-13T12:22:32.000Z", commodities: "2026-11-13T12:22:40+00:00" }],
    [113, { items: null, commodities: null }],
  ]));
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now });
  expect(store.stamps).toHaveBeenCalledWith("us");
  const sent = Object.fromEntries(api.get.mock.calls.map(([p, , o]) => [p, o?.ifModifiedSince ?? null]));
  expect(sent["/data/wow/ruleset/1/auctions/110"]).toBe("Fri, 13 Nov 2026 12:22:32 GMT");
  expect(sent["/data/wow/ruleset/1/auctions/110/commodities"]).toBe("Fri, 13 Nov 2026 12:22:40 GMT");
  expect(sent["/data/wow/ruleset/1/auctions/113"]).toBeNull();
  expect(sent["/data/wow/ruleset/15/auctions/116"]).toBeNull();
  // House 110: the items document is held (304, nothing written); the newer commodities one is read and written.
  expect(store.put.mock.calls.map(([, h]) => `${h.house_id}:${h.kind}`)).toEqual(["110:commodities", "113:items", "113:commodities", "116:items", "116:commodities"]);
  expect(log).toContain("house 110 (Alliance Auction House) items: unchanged since 2026-11-13T12:22:32.000Z");
  expect(result).toMatchObject({ calls: 9, houses: 3, unchanged: 1, failed: 0 });
});

it("reads every document in full when the stored times cannot be read", async () => {
  const api = fakeApi();
  const store = fakeStore(undefined, async () => { throw new StoreError(404); });
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now });
  expect(api.get.mock.calls.every(([, , o]) => o === undefined)).toBe(true);
  expect(store.put).toHaveBeenCalledTimes(6);
  expect(log.some((l) => l.startsWith("stored document times unavailable (") && l.endsWith("); reading every document in full"))).toBe(true);
  expect(result).toMatchObject({ written: 5, failed: 0 });
});

it("stops at the call budget and still purges", async () => {
  const api = fakeApi();
  const store = fakeStore();
  const log: string[] = [];
  const result = await runAuctions({ region: "eu", budget: 4, api, store, log: (l) => log.push(l), now });
  expect(api.get).toHaveBeenCalledTimes(4);
  expect(result.calls).toBe(4);
  // The fourth call read house 110's items, which are stored; its commodities wait for the next pass.
  expect(store.put.mock.calls.map(([, h]) => [h.house_id, h.kind])).toEqual([[110, "items"]]);
  expect(store.purge).toHaveBeenCalledTimes(1);
  expect(log).toContain("budget of 4 calls spent; the rest waits for the next pass");
});

// The failed house's documents were stored on the last pass, well inside the repeated-failure limit.
const fresh = (...ids: number[]): JobStore["stamps"] => async () =>
  new Map(ids.map((id) => [id, { items: "2026-11-13T12:22:00.000Z", commodities: "2026-11-13T12:22:05.000Z" }]));

it("skips a house on a transient Blizzard error, finishes the others and the purge, then warns and succeeds", async () => {
  const api = fakeApi({ "/data/wow/ruleset/1/auctions/113": async () => { throw new ApiError(503, "api"); } });
  const store = fakeStore(async (_r, house) => (house.house_id === 116 ? null : 1), fresh(113));
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now });
  expect(result).toMatchObject({ houses: 2, written: 2, unchanged: 2, failed: 1, purged: 7 });
  expect(store.purge).toHaveBeenCalledTimes(1);
  expect(log).toContain("house 113: Blizzard API HTTP 503, skipped this pass");
  expect(log).toContain("us: 8 Blizzard API calls of 100; 2 houses, 2 item rows, 2 unchanged, 1 failed; 7 rows past 30 days purged");
  expect(log.at(-1)).toBe("::warning::house 113 (Horde Auction House) skipped this pass: Blizzard API HTTP 503");

  const broken = fakeApi({ "/data/wow/ruleset/index": async () => { throw new ApiError(401, "oauth"); } });
  const after = fakeStore();
  await expect(runAuctions({ region: "us", budget: 100, api: broken, store: after, log: () => {}, now })).rejects.toThrow("OAuth");
  expect(after.purge).toHaveBeenCalledTimes(1);
});

it("isolates a house whose storage write fails on a 503 or lock timeout; a missing function stops the pass after the purge", async () => {
  const api = fakeApi();
  const store = fakeStore(async (_r, house, rows) => {
    if (house.house_id === 110) throw new StoreError(503);
    return rows.length;
  }, fresh(110));
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now, sleep });
  // 110 was tried twice; 113 and 116 were still read and stored after it failed.
  expect(store.put.mock.calls.map(([, h]) => h.house_id)).toEqual([110, 110, 113, 113, 116, 116]);
  expect(result).toMatchObject({ houses: 2, written: 2, failed: 1 });
  expect(log.at(-1)).toMatch(/^::warning::house 110 \(Alliance Auction House\) skipped this pass: /);
  expect(store.purge).toHaveBeenCalledTimes(1);

  const missing = fakeStore(async () => { throw new StoreError(404); });
  await expect(runAuctions({ region: "us", budget: 100, api: fakeApi(), store: missing, log: () => {}, now, sleep })).rejects.toThrow("HTTP 404");
  // A missing function is not tried again.
  expect(missing.put).toHaveBeenCalledTimes(1);
  expect(missing.purge).toHaveBeenCalledTimes(1);
});

it("fails the pass when two or more houses fail, however fresh their stored documents", async () => {
  const api = fakeApi({
    "/data/wow/ruleset/1/auctions/110": async () => { throw new ApiError(500, "api"); },
    "/data/wow/ruleset/1/auctions/113": async () => { throw new ApiError(503, "api"); },
  });
  const store = fakeStore(undefined, fresh(110, 113));
  const log: string[] = [];
  const failure = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now }).catch((e: unknown) => e);
  expect(failure).toBeInstanceOf(PartialFailure);
  expect((failure as PartialFailure).result).toMatchObject({ houses: 1, failed: 2, purged: 7 });
  expect(log.at(-1)).toBe("us: 7 Blizzard API calls of 100; 1 houses, 2 item rows, 0 unchanged, 2 failed; 7 rows past 30 days purged");
  expect(log.some((l) => l.startsWith("::warning::"))).toBe(false);
});

it("fails the pass when the one failed house's newest stored document is past the repeated-failure limit", async () => {
  const api = fakeApi({ "/data/wow/ruleset/1/auctions/113": async () => { throw new ApiError(500, "api"); } });
  const at = (minutesAgo: number) => new Date(now().getTime() - minutesAgo * 60_000).toISOString();
  const run = async (items: string | null, commodities: string | null) => {
    const store = fakeStore(undefined, async () => new Map([[113, { items, commodities }]]));
    const log: string[] = [];
    const outcome = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now }).catch((e: unknown) => e);
    return { outcome, log };
  };
  expect(REPEATED_FAILURE_MS).toBe(195 * 60_000);
  // The newer of the two documents counts: an old items document beside a recent commodities one is still recent.
  const inside = await run(at(400), at(194));
  expect(inside.outcome).toMatchObject({ failed: 1 });
  expect(inside.log.at(-1)).toBe("::warning::house 113 (Horde Auction House) skipped this pass: Blizzard API HTTP 500");
  const past = await run(at(196), at(200));
  expect(past.outcome).toBeInstanceOf(PartialFailure);
  expect(past.log).toContain("house 113 (Horde Auction House) newest stored document is 196 minutes old, past the repeated-failure limit of 195");
  // Either document's time can be missing on its own: the one that is there decides, both ways.
  for (const [items, commodities] of [[at(60), null], [null, at(60)]] as const) {
    const one = await run(items, commodities);
    expect(one.outcome).toMatchObject({ failed: 1 });
    expect(one.log.at(-1)).toBe("::warning::house 113 (Horde Auction House) skipped this pass: Blizzard API HTTP 500");
  }
  for (const [items, commodities] of [[at(196), null], [null, at(196)]] as const)
    expect((await run(items, commodities)).outcome).toBeInstanceOf(PartialFailure);
  // Nothing stored in the 30 days kept: the house has no prices at all, which is past any limit.
  const never = await run(null, null);
  expect(never.outcome).toBeInstanceOf(PartialFailure);
  expect(never.log).toContain("house 113 (Horde Auction House) has no stored document in the last 30 days");
});

it("only warns about a lone failed house when the stored times cannot be read, and says why", async () => {
  const api = fakeApi({ "/data/wow/ruleset/1/auctions/113": async () => { throw new ApiError(500, "api"); } });
  const store = fakeStore(undefined, async () => { throw new StoreError(500); });
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store, log: (l) => log.push(l), now });
  expect(result).toMatchObject({ failed: 1 });
  expect(log.at(-1)).toBe("::warning::house 113 (Horde Auction House) skipped this pass: Blizzard API HTTP 500. Stored document times were unavailable, so repeated failures cannot be checked; warning only");
  // Two failures still fail without the stored times.
  const two = fakeApi({
    "/data/wow/ruleset/1/auctions/110": async () => { throw new ApiError(500, "api"); },
    "/data/wow/ruleset/1/auctions/113": async () => { throw new ApiError(500, "api"); },
  });
  await expect(runAuctions({ region: "us", budget: 100, api: two, store, log: () => {}, now })).rejects.toBeInstanceOf(PartialFailure);
});

it("does not count a house that answers with no listings as a failure", async () => {
  const empty = { auctions: [] };
  const api = fakeApi({
    "/data/wow/ruleset/1/auctions/113": async () => ok(empty),
    "/data/wow/ruleset/1/auctions/113/commodities": async () => ok(empty),
  });
  const log: string[] = [];
  const result = await runAuctions({ region: "us", budget: 100, api, store: fakeStore(), log: (l) => log.push(l), now });
  expect(result).toMatchObject({ houses: 3, failed: 0 });
  expect(log).toContain("house 113 (Horde Auction House) items: 0 items as of 2026-11-13T12:22:32.000Z");
  expect(log.some((l) => l.startsWith("::warning::"))).toBe(false);
});

it("tries a storage write once more after a pause when it fails on a 500, and keeps the house when the second one lands", async () => {
  let failures = 1;
  const store = fakeStore(async (_r, house, rows) => {
    if (house.house_id === 110 && house.kind === "items" && failures-- > 0) throw new StoreError(500, "blizzard_auctions_put");
    return rows.length;
  });
  const waits: number[] = [];
  const log: string[] = [];
  const result = await runAuctions({
    region: "us", budget: 100, api: fakeApi(), store, log: (l) => log.push(l), now,
    sleep: async (ms) => { waits.push(ms); },
  });
  expect(store.put.mock.calls.map(([, h]) => `${h.house_id}:${h.kind}`).slice(0, 3)).toEqual(["110:items", "110:items", "110:commodities"]);
  expect(waits).toEqual([5_000]);
  expect(log).toContain("house 110 (Alliance Auction House) items: Armory RPC blizzard_auctions_put HTTP 500, trying once more");
  expect(result).toMatchObject({ houses: 3, written: 5, failed: 0 });
});

it("names the auction function and the database error code in a failed write, and never the database message", async () => {
  const answer = (status: number, body: unknown) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
  const timedOut = new AuctionStore({ url: "https://example.test", serviceKey: "k",
    fetchImpl: answer(500, { code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null }) });
  const error = await timedOut.put("us", { house_id: 110, name: "x", kind: "items", snapshot_at: "2026-11-13T12:22:32.000Z" }, []).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(StoreError);
  expect((error as StoreError).transient).toBe(true);
  expect((error as Error).message).toBe("Auction store blizzard_auctions_put HTTP 500 (57014)");
  // Anything that is not a plain error code is left out of the log line.
  const odd = new AuctionStore({ url: "https://example.test", serviceKey: "k", fetchImpl: answer(500, { code: "a secret; drop" }) });
  await expect(odd.purge()).rejects.toThrow(/^Auction store blizzard_auctions_purge HTTP 500$/);
  const network = new AuctionStore({ url: "https://example.test", serviceKey: "k",
    fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
  await expect(network.stamps("eu")).rejects.toThrow("Auction store blizzard_auctions_stamps network failure");
});

it("calls Blizzard in the dynamic Forever namespace", async () => {
  const fetchImpl = vi.fn(async (url: string) =>
    url.includes("oauth") ? Response.json({ access_token: "fake", expires_in: 3600 }) : Response.json({ rulesets: [] }),
  );
  const api = new ForeverApi({ clientId: "id", clientSecret: "secret", region: "eu", fetchImpl: fetchImpl as unknown as typeof fetch });
  const store = fakeStore();
  await runAuctions({ region: "eu", budget: 100, api, store, log: () => {}, now });
  expect(fetchImpl.mock.calls[1][0]).toBe("https://eu.api.blizzard.com/data/wow/ruleset/index?namespace=dynamic-forever-eu&locale=en_US");
});

it("uses the migration's function names, arguments and the service key", async () => {
  const fetchImpl = vi.fn(async () => Response.json(2));
  const store = new AuctionStore({ url: "https://example.test/", serviceKey: "test-key", fetchImpl: fetchImpl as unknown as typeof fetch });
  const house = { house_id: 110, name: "Alliance Auction House", kind: "commodities" as const, snapshot_at: "2026-11-13T12:22:32.000Z" };
  const rows = [{ item_id: 954, min_unit: 150, typical_unit: 172, quantity: 26, auctions: 3 }];
  expect(await store.put("us", house, rows)).toBe(2);
  expect(await store.purge()).toBe(2);
  const stamped = new AuctionStore({ url: "https://example.test", serviceKey: "test-key", fetchImpl: (async () =>
    Response.json([{ house_id: 110, items_at: "2026-11-13T12:22:32+00:00", commodities_at: null }])) as unknown as typeof fetch });
  expect(await stamped.stamps("eu")).toEqual(new Map([[110, { items: "2026-11-13T12:22:32+00:00", commodities: null }]]));
  const calls = fetchImpl.mock.calls.map((call) => {
    const [url, init] = call as unknown as [string, RequestInit];
    return { url, args: JSON.parse(String(init.body)), key: new Headers(init.headers).get("apikey") };
  });
  expect(calls).toEqual([
    { url: "https://example.test/rest/v1/rpc/blizzard_auctions_put", args: { p_region: "us", p_house: house, p_rows: rows }, key: "test-key" },
    { url: "https://example.test/rest/v1/rpc/blizzard_auctions_purge", args: {}, key: "test-key" },
  ]);
  const failing = new AuctionStore({ url: "https://example.test", serviceKey: "k", fetchImpl: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch });
  await expect(failing.purge()).rejects.toThrow("HTTP 503");
});
