import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadStoredAggregates } from "./aggregate-store";
import { loadStoredFarmAreas } from "./farm-areas-store";
import { INSTANCE_FACTS_REVISION, loadStoredInstanceFacts } from "./instance-facts-store";
import { forgetAllKept } from "./kept";
import { loadStoredMapCells } from "./map-cells-store";
import { loadStoredNpcFacts } from "./npc-facts-store";
import { loadStoredRankingWeeks } from "./ranking-weeks-store";
import { loadStoredSearchNames } from "./search-names-store";

// Signing a request is real work outside the test's clock, so it is left out here.
vi.mock("aws4fetch", () => ({ AwsClient: class { async sign(url: string, init: RequestInit) { return new Request(url, init); } } }));

// Every stored file whose read is shared between requests (kept.ts). On Workers a read whose request has ended never
// answers the requests that joined it, so none of these may wait on one without an end (#2354).
const cloud = { r2AccountId: "acct", r2AccessKeyId: "synthetic-id", r2SecretAccessKey: "synthetic-secret", r2Bucket: "bucket" };
const stores = {
  "the aggregates": loadStoredAggregates, "the farm areas": loadStoredFarmAreas, "the instance facts": loadStoredInstanceFacts, "the map cells": loadStoredMapCells,
  "the NPC facts": loadStoredNpcFacts, "the ranking weeks": loadStoredRankingWeeks, "the search names": loadStoredSearchNames,
};
const LONGEST_WAIT_MS = 20_000;

beforeEach(() => { forgetAllKept(); vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); });
afterEach(() => { vi.useRealTimers(); });

test.each(Object.entries(stores))("%s: pages that joined a dead read answer in a fixed time, from one new read", async (_, load) => {
  const never = vi.fn(() => new Promise<Response>(() => {}));
  void load({ cloud, fetch: never });
  await vi.advanceTimersByTimeAsync(10);
  expect(never).toHaveBeenCalledOnce();
  const missing = vi.fn(async () => new Response(null, { status: 404 }));
  const answers = vi.fn();
  for (let page = 0; page < 5; page++) void load({ cloud, fetch: missing }).then(answers);
  await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
  expect(answers.mock.calls).toEqual(Array(5).fill([null]));
  expect(missing).toHaveBeenCalledOnce();
});

test.each(Object.entries(stores))("%s: a store that never answers costs a page a fixed time, and the next page asks again", async (_, load) => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const never = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => { signals.push(init?.signal); return new Promise<Response>(() => {}); });
  const answer = vi.fn();
  void load({ cloud, fetch: never }).then(answer);
  await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
  expect(answer).toHaveBeenCalledExactlyOnceWith(null);
  expect(signals[0]?.aborted).toBe(true);
  void load({ cloud, fetch: never });
  await vi.advanceTimersByTimeAsync(10);
  expect(never).toHaveBeenCalledTimes(2);
});

const instances = { entrances: [{ installId: "invented-observer", instanceMapId: 33, name: "Invented Dungeon", instanceType: "party", mapId: 1, x: 20, y: 30 }], encounters: [] };
const facts = { version: 1, revision: INSTANCE_FACTS_REVISION, dataAsOf: "2026-11-27T14:10:12Z", instances };

test("pages that joined a dead read of the instance facts get the facts, and the next page reuses them", async () => {
  void loadStoredInstanceFacts({ cloud, fetch: () => new Promise<Response>(() => {}) });
  await vi.advanceTimersByTimeAsync(10);
  const fetch = vi.fn(async () => new Response(JSON.stringify(facts)));
  const answers = vi.fn();
  for (let page = 0; page < 3; page++) void loadStoredInstanceFacts({ cloud, fetch }).then(answers);
  await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
  expect(answers.mock.calls).toEqual(Array(3).fill([{ dataAsOf: facts.dataAsOf, instances }]));
  expect(await loadStoredInstanceFacts({ cloud, fetch })).toEqual({ dataAsOf: facts.dataAsOf, instances });
  expect(fetch).toHaveBeenCalledOnce();
});

test("pages that joined a read of the instance facts that then fails still answer", async () => {
  let fail!: (err: Error) => void;
  const failing = () => new Promise<Response>((_, reject) => { fail = reject; });
  const pages = [1, 2].map(() => loadStoredInstanceFacts({ cloud, fetch: failing }));
  await vi.advanceTimersByTimeAsync(10);
  fail(new Error("the connection was lost"));
  expect(await Promise.all(pages)).toEqual([null, null]);
});

// The second page's read starts at 2.5 s, half of the wait.
test.each([["before", 3_000, 200], ["after", 2_600, 1_000]])("a slow read of the instance facts is kept when its replacement gets an error %s it answers", async (_, slowAfter, errorAfter) => {
  const later = (ms: number, response: () => Response) => new Promise<Response>((r) => { setTimeout(() => r(response()), ms); });
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
  fetch.mockImplementationOnce(() => later(slowAfter, () => new Response(JSON.stringify(facts))));
  fetch.mockImplementationOnce(() => later(errorAfter, () => new Response(null, { status: 503 })));
  void loadStoredInstanceFacts({ cloud, fetch });
  void loadStoredInstanceFacts({ cloud, fetch });
  await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
  expect(await loadStoredInstanceFacts({ cloud, fetch })).toEqual({ dataAsOf: facts.dataAsOf, instances });
  expect(fetch).toHaveBeenCalledTimes(2);
});
