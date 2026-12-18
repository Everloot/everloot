import { expect, test, vi } from "vitest";
import type { AuctionHouse } from "@everloot/protocol";
import { houseKey, type ItemDays, type MarketState } from "@kb/market";
import { CLIENT_PROFESSIONS } from "../src/lib/professions";
import { realmRegion, realmRuleset } from "../src/lib/realms";
import { CALL_SPACING_MS, OUTPUT_KEYS, parseArgs, runCompare, type CompareArgs, type CompareDeps } from "./market-compare";

// Every price here is invented; fetch is a mock and no request leaves the test.
const REALM = "CAMWOW US1 Realm 4 PvP";
const NOW = Date.UTC(2026, 11, 17, 12);

function rollup(prices: Record<number, number>, house: AuctionHouse = "Horde", realm = REALM): MarketState {
  const items = Object.fromEntries(Object.entries(prices).map(([id, market]): [string, ItemDays] => [id, { open: {}, closed: { "2026-12-15": [market, market, 50, 3] } }]));
  return { version: 3, realms: {}, houses: { [houseKey(realm, house)]: { name: realm, items } } };
}

function harness(state: MarketState, answer: (url: string) => unknown, env: Record<string, string | undefined> = { AHLEDGER_API_KEY: "test-key" }) {
  let now = NOW;
  const out: string[] = [];
  const said: string[] = [];
  const urls: string[] = [];
  const starts: number[] = [];
  const fetch = vi.fn(async (url: string | URL | Request) => {
    urls.push(String(url));
    starts.push(now);
    return Response.json(answer(String(url)));
  });
  const deps: CompareDeps = {
    env, fetch: fetch as unknown as typeof globalThis.fetch,
    readFile: async () => JSON.stringify(state),
    write: async (text) => { out.push(text); },
    say: (m) => said.push(m),
    sleep: async (ms) => { now += ms; },
    clock: () => now,
  };
  const lines = () => out.join("").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  return { deps, fetch, urls, starts, said, lines };
}

const args = (over: Partial<CompareArgs> = {}): CompareArgs => ({ rollup: "market.json", realm: REALM, house: "Horde", feature: "prices", ...over });
const tooltip = (url: string, price: (id: number) => number) => ({
  items: new URL(url).searchParams.get("items")!.split(",").map(Number).map((id) => ({ id, median: price(id), minBuyout: 1, quantity: 9 })),
});

test("the test realm maps to a market by its name", () => {
  expect(realmRegion(REALM)).toBe("us");
  expect(realmRuleset(REALM)).toBe("pvp");
});

test("reads the arguments the issue names", () => {
  expect(parseArgs(["m.json", "Some Realm", "horde", "--feature", "crafting", "--profession", "Tailoring", "--out", "o.jsonl"]))
    .toEqual({ rollup: "m.json", realm: "Some Realm", house: "Horde", feature: "crafting", profession: "Tailoring", out: "o.jsonl" });
  expect(parseArgs(["m.json", "Some Realm", "Horde"])).toEqual({ error: "--feature must be prices or crafting" });
  expect(parseArgs(["m.json", "Some Realm", "Goblin", "--feature", "prices"])).toEqual({ error: "house must be Alliance, Horde or Neutral" });
  expect(parseArgs(["m.json", "Some Realm", "Horde", "--feature", "prices", "--profession", "Tailoring"])).toHaveProperty("error");
});

test("without a key it says so and makes no request", async () => {
  const h = harness(rollup({ 2589: 100 }), () => ({}), {});
  expect(await runCompare(args(), h.deps)).toBe(2);
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.said).toEqual(["AHLEDGER_API_KEY is not set, so nothing was compared and no request was made."]);
  expect(h.lines()).toEqual([]);
});

test("the Neutral house is skipped with its reason and no request", async () => {
  const h = harness(rollup({ 2589: 100 }, "Neutral"), () => ({}));
  expect(await runCompare(args({ house: "Neutral" }), h.deps)).toBe(0);
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.lines()).toEqual([{ realm: REALM, market: null, house: "Neutral", feature: "prices", date: "2026-12-17", itemsCompared: 0, reason: "the Neutral house has no AH Ledger market", pass: false }]);
});

test("prices: batches of at most 100 items, one call at a time, at most 60 a minute, and only score keys out", async () => {
  const prices = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [1000 + i, 100]));
  // The other side is 5% lower on every item: a gap of 100 - 95 = 5 on 95.
  const h = harness(rollup(prices), (url) => tooltip(url, () => 95));
  expect(await runCompare(args(), h.deps)).toBe(0);

  expect(h.urls).toHaveLength(3);
  for (const url of h.urls) {
    const u = new URL(url);
    expect(u.pathname).toBe("/v1/tooltip/forever.pvp.horde.us");
    expect(u.searchParams.get("items")!.split(",").length).toBeLessThanOrEqual(100);
  }
  expect(new Set(h.urls.flatMap((u) => new URL(u).searchParams.get("items")!.split(","))).size).toBe(250);
  for (let i = 1; i < h.starts.length; i++) expect(h.starts[i] - h.starts[i - 1]).toBeGreaterThanOrEqual(CALL_SPACING_MS);

  const [out] = h.lines();
  expect(out).toEqual({ realm: REALM, market: "forever.pvp.horde.us", house: "Horde", feature: "prices", date: "2026-12-17", itemsCompared: 250, medianGap: 0.0526, pass: true });
  for (const l of h.lines()) for (const k of Object.keys(l)) expect(OUTPUT_KEYS).toContain(k);
  // No price from either side is in the output.
  expect(JSON.stringify(h.lines())).not.toMatch(/\b95\b|\b100\b/);
});

test("two of our realms sharing one provider market keep their own lines, scored and skipped", async () => {
  const OTHER = "CAMWOW US1 Realm 7 PvP";
  const a = rollup({ 2589: 100 });
  const b = rollup({ 2589: 95 }, "Horde", OTHER);
  const state: MarketState = { ...a, houses: { ...a.houses, ...b.houses } };
  // The same answer serves both: the provider has one market for both realms.
  const h = harness(state, (url) => tooltip(url, () => 95));
  expect(await runCompare(args(), h.deps)).toBe(0);
  expect(await runCompare(args({ realm: OTHER }), h.deps)).toBe(0);
  expect(await runCompare(args({ realm: OTHER, house: "Neutral" }), h.deps)).toBe(0);

  const lines = h.lines();
  expect(lines.map((l) => [l.realm, l.market, l.medianGap ?? null, l.pass])).toEqual([
    [REALM, "forever.pvp.horde.us", 0.0526, true],
    [OTHER, "forever.pvp.horde.us", 0, true],
    [OTHER, null, null, false],
  ]);
  expect(lines[2]).toMatchObject({ house: "Neutral", reason: "the Neutral house has no AH Ledger market" });
});

test("prices: no overlap gives no score and says why", async () => {
  const h = harness(rollup({ 2589: 100 }), () => ({ items: [] }));
  expect(await runCompare(args(), h.deps)).toBe(0);
  expect(h.lines()).toEqual([{ realm: REALM, market: "forever.pvp.horde.us", house: "Horde", feature: "prices", date: "2026-12-17", itemsCompared: 0, reason: "one side prices no items", pass: false }]);
});

test("an error answer stops the run with its status only", async () => {
  const h = harness(rollup({ 2589: 100 }), () => ({}));
  h.fetch.mockImplementationOnce(async () => new Response("secret body", { status: 429 }));
  expect(await runCompare(args(), h.deps)).toBe(1);
  expect(h.said).toEqual(["AH Ledger answered 429 (busy); try again later"]);
  expect(h.lines()).toEqual([]);
});

test("crafting: our margins from the site's own ranking against the other side's, one call per profession", async () => {
  const p = CLIENT_PROFESSIONS.find((x) => x.name === "Tailoring")!;
  const recipe = p.recipes.find((r) => r.itemId && r.reagents.length && r.output?.minimum === 1 && r.output?.maximum === 1)!;
  const product = recipe.output!.itemId;
  // Reagents 10 each; the product sells at 1000, so after the 5% cut our profit is 950 less the material cost.
  const prices: Record<number, number> = { [product]: 1000 };
  for (const g of recipe.reagents) prices[g.itemId] = 10;
  const cost = recipe.reagents.reduce((s, g) => s + 10 * g.count, 0);
  const ours = 950 - cost;
  const h = harness(rollup(prices), () => ({ recipes: [{ recipe: { spellId: recipe.spellId, name: "x" }, cost, netValue: 950, margin: ours }] }));
  expect(await runCompare(args({ feature: "crafting", profession: "tailoring" }), h.deps)).toBe(0);
  expect(h.urls).toEqual(["https://api.ahledger.com/v1/crafting/forever.pvp.horde.us?profession=Tailoring"]);
  const [out] = h.lines();
  expect(out).toEqual({ realm: REALM, market: "forever.pvp.horde.us", house: "Horde", feature: "crafting", date: "2026-12-17", itemsCompared: 1, signAgreement: 1, medianGap: 0, pass: true });
  for (const k of Object.keys(out)) expect(OUTPUT_KEYS).toContain(k);
});

test("crafting: an unknown profession is refused before any request", async () => {
  const h = harness(rollup({ 2589: 100 }), () => ({}));
  expect(await runCompare(args({ feature: "crafting", profession: "Fishing" }), h.deps)).toBe(1);
  expect(h.fetch).not.toHaveBeenCalled();
});
