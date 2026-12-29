import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { runCrawl } from "./crawl.js";
import { ArmoryStore, StoreError } from "./store.js";
it("uses the exact contract names, arguments and service authentication", async () => {
  const fetchImpl = vi.fn().mockImplementation(async () => Response.json(1));
  const store = new ArmoryStore({
    url: "https://example.test/",
    serviceKey: "test-key",
    fetchImpl,
  });
  await store.seedFromPlayers();
  await store.take("eu", "guild", 8);
  await store.character("eu", "ember-vale");
  await store.guild("eu", "copper-owls");
  await store.upsertCharacters("eu", []);
  await store.touch("eu", "character", ["ember-vale"]);
  await store.missing("eu", "guild", "copper-owls");
  await store.retry("eu", "character", "ember-vale", "1 hour");
  await store.purge();
  const calls = fetchImpl.mock.calls.map(([url, init]) => ({
    name: url.split("/").at(-1),
    args: JSON.parse(init.body),
  }));
  expect(calls).toEqual([
    { name: "armory_seed_from_players", args: {} },
    {
      name: "armory_take",
      args: { p_region: "eu", p_kind: "guild", p_limit: 8 },
    },
    {
      name: "armory_character",
      args: { p_region: "eu", p_slug: "ember-vale" },
    },
    { name: "armory_guild", args: { p_region: "eu", p_slug: "copper-owls" } },
    { name: "armory_upsert_characters", args: { p_region: "eu", p_rows: [] } },
    {
      name: "armory_touch",
      args: { p_region: "eu", p_kind: "character", p_slugs: ["ember-vale"] },
    },
    {
      name: "armory_missing",
      args: { p_region: "eu", p_kind: "guild", p_slug: "copper-owls" },
    },
    {
      name: "armory_retry",
      args: {
        p_region: "eu",
        p_kind: "character",
        p_slug: "ember-vale",
        p_delay: "1 hour",
      },
    },
    { name: "armory_purge", args: {} },
  ]);
  expect(fetchImpl.mock.calls[0][0]).toBe(
    "https://example.test/rest/v1/rpc/armory_seed_from_players",
  );
  expect(fetchImpl.mock.calls[0][1].headers).toEqual({
    apikey: "test-key",
    Authorization: "Bearer test-key",
    "Content-Type": "application/json",
    Prefer: "return=representation",
  });
});
it("does not expose response bodies in RPC errors", async () => {
  const store = new ArmoryStore({
    url: "https://example.test",
    serviceKey: "test-key",
    fetchImpl: vi
      .fn()
      .mockResolvedValue(new Response("private data", { status: 500 })),
  });
  await expect(store.purge()).rejects.toThrow(
    /^Armory RPC armory_purge HTTP 500$/,
  );
});
it("names the function when the network fails", async () => {
  const store = new ArmoryStore({
    url: "https://example.test",
    serviceKey: "test-key",
    fetchImpl: vi.fn().mockRejectedValue(new TypeError("fetch failed")),
  });
  const error = await store.purge().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(StoreError);
  expect((error as StoreError).message).toBe(
    "Armory RPC armory_purge network failure",
  );
  expect((error as StoreError).transient).toBe(true);
});

/** A store on a clock of its own: sleeping and slow answers move it, so a minute of retries takes no real time. */
function clocked(
  answer: (name: string, call: number) => Response | Error,
  answerMs: number | ((call: number) => number) = 0,
  lateMs = 0,
) {
  let clock = 0;
  const waits: number[] = [];
  const sent: string[] = [];
  const store = new ArmoryStore({
    url: "https://example.test",
    serviceKey: "test-key",
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms + lateMs;
      await new Promise((r) => setImmediate(r));
    },
    fetchImpl: (async (url: string) => {
      const name = url.split("/").at(-1)!;
      sent.push(name);
      clock += typeof answerMs === "number" ? answerMs : answerMs(sent.length);
      const result = answer(name, sent.length);
      if (result instanceof Error) throw result;
      return result;
    }) as unknown as typeof fetch,
  });
  return { store, waits, sent, time: () => clock };
}
const down = () => new Response(null, { status: 503 });

it("retries a server error and a network failure with growing waits, and returns the one result", async () => {
  const t = clocked((_, call) =>
    call === 1 ? down() : call === 2 ? new TypeError("fetch failed") : Response.json(7),
  );
  expect(await t.store.upsertCharacters("us", [])).toBe(7);
  expect(t.sent).toEqual(Array(3).fill("armory_upsert_characters"));
  expect(t.waits).toEqual([1_000, 2_000]);
});

it("retries the rank copy with the day it was given", async () => {
  const bodies: unknown[] = [];
  const store = new ArmoryStore({
    url: "https://example.test",
    serviceKey: "test-key",
    sleep: async () => {},
    fetchImpl: (async (url: string, init: RequestInit) => {
      bodies.push([url.split("/").at(-1), JSON.parse(String(init.body))]);
      return bodies.length < 3 ? down() : Response.json(7);
    }) as unknown as typeof fetch,
  });
  expect(await store.snapshotRanks("us", "2026-12-28")).toBe(7);
  expect(bodies).toEqual(Array(3).fill(["armory_snapshot_ranks", { p_region: "us", p_day: "2026-12-28" }]));
});

it.each([
  ["answers at once", 0],
  ["answers slowly", 9_000],
  ["does not answer before the request limit", 15_000],
])("gives up inside a minute when the database %s", async (_, answerMs) => {
  const t = clocked(down, answerMs);
  await expect(t.store.touch("eu", "character", ["a"])).rejects.toThrow(
    "Armory RPC armory_touch HTTP 503",
  );
  expect(t.sent.length).toBeGreaterThan(2);
  expect(t.waits).toEqual([...t.waits].sort((a, b) => a - b));
  // The last try can start 5 seconds before the limit, where its own request limit ends it (the fake one runs on).
  expect(t.time()).toBeLessThanOrEqual(60_000 + Math.max(0, answerMs - 5_000));
});

it("shortens the last try to the time left", async () => {
  const limits: number[] = [];
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return new AbortController().signal;
  });
  try {
    const t = clocked(down, 15_000);
    await expect(t.store.guild("us", "a")).rejects.toBeInstanceOf(StoreError);
    expect(limits[0]).toBe(15_000);
    expect(limits.at(-1)).toBeLessThan(15_000);
    // First tries and waits, with the last request limit: never past the minute.
    expect(t.time() - 15_000 + limits.at(-1)!).toBeLessThanOrEqual(60_000);
  } finally {
    timeout.mockRestore();
  }
});

/** The request limit of every try of one call, on a database that answers an error after `answerMs`. */
async function requestLimits(
  answerMs: number | ((call: number) => number),
  call: (store: ArmoryStore) => Promise<unknown>,
  lateMs = 0,
) {
  const limits: number[] = [];
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return new AbortController().signal;
  });
  try {
    const t = clocked(down, answerMs, lateMs);
    await expect(call(t.store)).rejects.toBeInstanceOf(StoreError);
    return { limits, time: t.time() };
  } finally {
    timeout.mockRestore();
  }
}

describe("the rank copy's tries", () => {
  const copy = (s: ArmoryStore) => s.snapshotRanks("us", "2026-12-29");
  /** How long the database lets the copy run, from the migration that sets it. */
  const allowed = [
    ...readFileSync(
      new URL("../../../supabase/migrations/20261229120000_armory_rank_copy_time_limit.sql", import.meta.url),
      "utf8",
    ).matchAll(/set statement_timeout = '(\d+)s'/g),
  ].map((m) => Number(m[1]) * 1_000);

  it.each<[string, number | ((call: number) => number), number, number]>([
    ["the database stops the copy at its limit", 45_000, 0, 2],
    // 50 s is the whole wait of the first try: nothing came back.
    ["the first answer is lost", 50_000, 0, 2],
    ["the first answer is lost and the wait ends a little late", 50_000, 1_000, 2],
    ["the wait ends so late that a full retry no longer fits", 50_000, 10_000, 1],
    ["short errors use up most of the time", 5_000, 0, 6],
    ["errors come at once", 0, 0, 7],
  ])("are each longer than the database's limit when %s", async (_, answerMs, lateMs, tries) => {
    expect(allowed).toEqual([45_000, 45_000]);
    const { limits, time } = await requestLimits(answerMs, copy, lateMs);
    expect(limits).toHaveLength(tries);
    expect(Math.min(...limits)).toBeGreaterThan(allowed[0]);
    expect(time).toBeLessThanOrEqual(102_000);
  });

  it("saves the day on the second try after a lost first answer", async () => {
    const t = clocked((_, call) => (call === 1 ? new TypeError("terminated") : Response.json(0)), (call) => (call === 1 ? 50_000 : 45_000));
    expect(await copy(t.store)).toBe(0);
    expect(t.sent).toHaveLength(2);
  });

  it.each([
    ["sends only full retries while the run has time for them", 4, 6],
    ["sends no retry when the run's retry time is nearly used up", 5, 1],
  ])("%s", async (_, outages, tries) => {
    const requests: number[] = [];
    let fails = true;
    const t = clocked(() => (fails ? down() : Response.json(1)));
    // Each outage takes 51 s of the five minutes a run may spend on retries.
    for (let i = 0; i < outages; i++) {
      fails = true;
      await expect(t.store.touch("us", "guild", ["a"])).rejects.toBeInstanceOf(StoreError);
      fails = false;
      await t.store.touch("us", "guild", ["a"]);
    }
    expect(t.time()).toBe(outages * 51_000);
    fails = true;
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      requests.push(ms);
      return new AbortController().signal;
    });
    try {
      await expect(copy(t.store)).rejects.toBeInstanceOf(StoreError);
    } finally {
      timeout.mockRestore();
    }
    expect(requests).toHaveLength(tries);
    expect(Math.min(...requests)).toBeGreaterThan(allowed[0]);
    expect(t.time()).toBeLessThanOrEqual(5 * 60_000);
  });
});

it.each<[string, (store: ArmoryStore) => Promise<unknown>]>([
  ["a write", (s) => s.touch("us", "character", ["a"])],
  ["a read", (s) => s.guild("us", "a")],
  ["a call that is sent once", (s) => s.purge()],
])("keeps the normal wait for %s", async (_, call) => {
  const { limits, time } = await requestLimits(15_000, call);
  expect(Math.max(...limits)).toBe(15_000);
  expect(time).toBeLessThanOrEqual(70_000);
});

it.each([400, 401, 403, 404, 409, 429])("tries an HTTP %i once", async (status) => {
  const t = clocked(() => new Response(null, { status }));
  await expect(t.store.upsertCharacters("us", [])).rejects.toMatchObject({ status });
  expect(t.sent).toHaveLength(1);
  expect(t.waits).toEqual([]);
});

it.each<[string, (store: ArmoryStore) => Promise<unknown>]>([
  ["armory_record_run", (s) => s.recordRun("us", 0)],
  ["armory_retry", (s) => s.retry("us", "character", "a", "1 hour")],
  ["armory_missing", (s) => s.missing("us", "character", "a")],
  ["armory_spider_guilds", (s) => s.spiderGuilds("us", 5)],
  ["armory_purge", (s) => s.purge()],
])("sends %s once, because a second run is not the same as one", async (name, call) => {
  const t = clocked(down);
  await expect(call(t.store)).rejects.toThrow(`Armory RPC ${name} HTTP 503`);
  expect(t.sent).toEqual([name]);
  expect(t.waits).toEqual([]);
});

it("lets one call retry while the others wait, and then all of them finish", async () => {
  let up = false;
  const t = clocked((_, call) => {
    if (call > 10) up = true;
    return up ? Response.json([]) : down();
  });
  await Promise.all(Array.from({ length: 8 }, (_, i) => t.store.character("us", `c-${i}`)));
  // Eight first tries fail together. One call retries until the database is back, and only then do the rest.
  expect(t.sent).toHaveLength(8 + 3 + 7);
  expect(t.waits.slice(0, 3)).toEqual([1_000, 2_000, 4_000]);
});

it("does not multiply a long outage by the number of workers", async () => {
  const t = clocked(down);
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, (_, i) => t.store.character("us", `c-${i}`)),
  );
  expect(results.every((r) => r.status === "rejected")).toBe(true);
  expect(t.sent).toHaveLength(8 + t.waits.length);
  expect(t.time()).toBeLessThanOrEqual(60_000);
  // Nothing has worked since, so the next call asks once, and one good answer brings the retries back.
  const before = t.sent.length;
  await expect(t.store.touch("us", "guild", ["a"])).rejects.toBeInstanceOf(StoreError);
  expect(t.sent).toHaveLength(before + 1);
});

it("retries again after a good answer", async () => {
  let phase = "down";
  let blips = 0;
  const t = clocked(() => (phase === "down" || (phase === "blip" && blips++ === 0) ? down() : Response.json(1)));
  await expect(t.store.touch("us", "guild", ["a"])).rejects.toBeInstanceOf(StoreError);
  phase = "up";
  await t.store.touch("us", "guild", ["a"]);
  phase = "blip";
  expect(await t.store.touch("us", "guild", ["a"])).toBe(1);
});

it("spends at most five minutes of a run on retries", async () => {
  let fails = true;
  const t = clocked(() => (fails ? down() : Response.json(1)));
  for (let i = 0; i < 20; i++) {
    fails = true;
    await expect(t.store.touch("us", "guild", ["a"])).rejects.toBeInstanceOf(StoreError);
    fails = false;
    await t.store.touch("us", "guild", ["a"]);
  }
  expect(t.time()).toBeLessThanOrEqual(5 * 60_000);
  expect(t.time()).toBeGreaterThan(3 * 60_000);
});

it("waits out an outage before a call it can send only once", async () => {
  const t = clocked((name, call) => (call < 4 ? down() : Response.json(name === "armory_guild" ? [] : null)));
  await expect(t.store.missing("us", "character", "a")).rejects.toBeInstanceOf(StoreError);
  await t.store.retry("us", "character", "a", "1 hour");
  expect(t.sent).toEqual(["armory_missing", "armory_guild", "armory_guild", "armory_guild", "armory_retry"]);
});

it("does not send a once-only call into an outage that goes on, and names that call", async () => {
  const t = clocked(down);
  await expect(t.store.missing("us", "character", "a")).rejects.toBeInstanceOf(StoreError);
  await expect(t.store.retry("us", "character", "a", "1 hour")).rejects.toThrow("Armory RPC armory_retry HTTP 503");
  expect(t.sent.filter((name) => name === "armory_retry")).toEqual([]);
});

/** Forty queued guilds Blizzard no longer has, so every row ends in a write that is sent once. */
const guildsGone = (name: string, args: { p_kind?: string }) =>
  Response.json(
    name === "armory_take" && args.p_kind === "guild"
      ? Array.from({ length: 40 }, (_, i) => ({ slug: `g-${i}`, tries: 0, stored: true }))
      : name === "armory_take" || name === "armory_guild" ? [] : 0,
  );
function crawl(isDown: (sent: number, clock: number, name: string) => boolean) {
  let clock = 0;
  const sent: { name: string; slug?: string }[] = [];
  const store = new ArmoryStore({
    url: "https://example.test",
    serviceKey: "test-key",
    now: () => clock,
    sleep: async (ms) => { clock += ms; await new Promise((r) => setImmediate(r)); },
    fetchImpl: (async (url: string, init: RequestInit) => {
      const name = url.split("/").at(-1)!;
      const args = JSON.parse(String(init.body));
      sent.push({ name, slug: args.p_slug });
      return isDown(sent.length, clock, name) ? down() : guildsGone(name, args);
    }) as unknown as typeof fetch,
  });
  const run = runCrawl({
    region: "us", budget: 400, store,
    api: { get: async () => ({ status: 404, body: null, lastModified: null }) } as unknown as Parameters<typeof runCrawl>[0]["api"],
  });
  return { run, sent, time: () => clock };
}

it("finishes a crawl through a short outage, with no counting write sent twice", async () => {
  const c = crawl((sent, clock) => sent > 20 && clock < 12_000);
  const summary = await c.run;
  expect(c.time()).toBeGreaterThanOrEqual(12_000);
  expect(summary.guilds.missing + summary.guilds.retried).toBe(40);
  const missing = c.sent.filter((s) => s.name === "armory_missing").map((s) => s.slug);
  expect(new Set(missing).size).toBe(missing.length);
  expect(c.sent.filter((s) => s.name === "armory_record_run")).toHaveLength(1);
});

it("ends a crawl with a clear error when the outage goes on", async () => {
  const c = crawl((sent) => sent > 20);
  await expect(c.run).rejects.toThrow(/^Armory RPC armory_\w+ HTTP 503$/);
  expect(c.time()).toBeLessThanOrEqual(2 * 60_000);
  expect(c.sent.length).toBeLessThan(60);
});

it("adds no second try to a row whose first count lost its answer", async () => {
  let lost = 0;
  const c = crawl((_sent, _clock, name) => name === "armory_missing" && lost++ === 0);
  await c.run;
  expect(c.sent.filter((s) => s.name === "armory_missing")).toHaveLength(40);
  expect(c.sent.filter((s) => s.name === "armory_retry")).toEqual([]);
  expect(c.sent.filter((s) => s.name === "armory_record_run")).toHaveLength(1);
});
