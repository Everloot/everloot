import { it, expect, vi } from "vitest";
import { ApiError } from "./api.js";
import { StoreError } from "./store.js";
import { rowFailureLimit, runCrawl } from "./crawl.js";
import { DETAIL_KEYS, type ProfileDetails } from "./details.js";
import profile from "./fixtures/character.json";
import equipment from "./fixtures/equipment.json";
import noLevel from "./fixtures/equipment-no-level.json";
import pvp from "./fixtures/pvp.json";
import guild from "./fixtures/guild.json";
import roster from "./fixtures/roster.json";
import achievements from "./fixtures/achievements.json";
import reputations from "./fixtures/reputations.json";
import completed from "./fixtures/quests-completed.json";
import playHistory from "./fixtures/play-history.json";
const fullDetailBudget = 3 + DETAIL_KEYS.length;
function bodyFor(path: string): unknown {
  if (path.endsWith("equipment")) return equipment;
  if (path.endsWith("pvp-summary")) return pvp;
  return { ...profile, slug: decodeURIComponent(path.split("/").at(-1)!) };
}
function setup(count = 1) {
  const store = {
    seedFromPlayers: vi.fn().mockResolvedValue(2),
    spiderGuilds: vi.fn().mockResolvedValue(0),
    recordRun: vi.fn().mockResolvedValue(0),
    take: vi.fn(async (_r: string, k: string, _limit?: number) =>
      k === "guild"
        ? []
        : Array.from({ length: count }, (_, i) => ({
            slug: `ember-vale-${i}`,
            tries: 0,
            stored: true,
          })),
    ),
    character: vi.fn().mockResolvedValue([{ last_modified: "date" }]),
    guild: vi.fn().mockResolvedValue([{ last_modified: "roster-date" }]),
    upsertCharacters: vi.fn(async (_r: string, rows: unknown[]) => rows.length),
    upsertGuild: vi.fn().mockResolvedValue(2),
    touch: vi.fn().mockResolvedValue(1),
    missing: vi.fn(),
    retry: vi.fn(),
    purge: vi.fn().mockResolvedValue(3),
  };
  const api = {
    get: vi.fn(async (path: string, ..._args: unknown[]) => ({
      status: 200 as 200 | 304 | 404,
      body: bodyFor(path),
      lastModified: "new" as string | null,
    })),
  };
  return { store, api };
}
it("backfills details without a conditional profile read, counting optional calls", async () => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => ({ status: 200, lastModified: "new", body: path.endsWith("statistics") ? { health: 843 } : path.endsWith("ember-vale-0") ? { ...bodyFor(path) as object, statistics: { href: "https://eu.api.blizzard.com/profile/wow/character/ember-vale-0/statistics" } } : bodyFor(path) }));
  const s = await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toBeUndefined();
  expect(s.calls).toBe(4);
  expect(store.upsertCharacters.mock.calls[0]?.[1][0]).toMatchObject({ details: { revision: 1, statistics: { rows: [{ label: "Health", value: 843 }] } } });
});
it.each([403, 500])("optional endpoint HTTP %i preserves the base character and never deletes it", async (status) => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => {
    if (path.endsWith("statistics")) throw new ApiError(status, "api");
    return { status: 200, lastModified: "new", body: path.endsWith("ember-vale-0") ? { ...bodyFor(path) as object, statistics: { href: "https://eu.api.blizzard.com/profile/wow/character/ember-vale-0/statistics" } } : bodyFor(path) };
  });
  const s = await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(s.characters.fetched).toBe(1);
  expect(store.missing).not.toHaveBeenCalled();
  expect(store.upsertCharacters.mock.calls[0]?.[1][0]).toMatchObject({ details: { revision: 1, ...(status === 500 ? { retry: true } : {}) } });
});
const progressLinks = (slug: string) => Object.fromEntries(["achievements", "reputations", "quests"].map((key) =>
  [key, { href: `https://eu.api.blizzard.com/profile/wow/character/${slug}/${key}?namespace=profile-forever-eu` }]));
function progressApi(api: ReturnType<typeof setup>["api"], failing?: string) {
  api.get.mockImplementation(async (path) => {
    if (failing && path.endsWith(failing)) throw new ApiError(500, "api");
    const body = path.endsWith("/achievements") ? achievements : path.endsWith("/reputations") ? reputations
      : path.endsWith("/quests/completed") ? completed
      : path.endsWith("/quests") ? { in_progress: [{ id: 46, name: "A quest in progress" }] }
      : path.endsWith("ember-vale-0") ? { ...bodyFor(path) as object, ...progressLinks("ember-vale-0") } : bodyFor(path);
    return { status: 200, lastModified: "new", body };
  });
}
it("reads achievements, reputations, active quests and completed quests from advertised links", async () => {
  const { store, api } = setup();
  progressApi(api);
  const s = await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(s.calls).toBe(8);
  expect(api.get.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining([
    "/profile/wow/character/ember-vale-0/achievements",
    "/profile/wow/character/ember-vale-0/reputations",
    "/profile/wow/character/ember-vale-0/quests",
    "/profile/wow/character/ember-vale-0/quests/completed",
  ]));
  const details = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  expect(details.achievements?.rows.map((r) => r.id)).toEqual([6, 7]);
  expect(details.reputations?.rows[0]).toEqual({ id: 530, name: "Darkspear Trolls", standing: "Friendly", tier: 4 });
  expect(details.quests?.completed).toEqual([788, 789, 804, 805, 817]);
  expect(details.activeQuests?.rows).toEqual([{ id: 46, name: "A quest in progress", status: "in_progress" }]);
});
it("a stored character without progress is read in full, not answered with a 304", async () => {
  const { store, api } = setup();
  const asOf = new Date().toISOString();
  store.character.mockResolvedValue([{ last_modified: "date", details: { revision: 1, statistics: { asOf, rows: [] } } }]);
  progressApi(api);
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toBeUndefined();
  const details = { revision: 1, quests: { asOf, completed: [1] }, playHistory: { asOf, groups: [], ranked: {}, collections: {} } };
  store.character.mockResolvedValue([{ last_modified: "date", details }]);
  api.get.mockClear();
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toBeUndefined();
  store.character.mockResolvedValue([{ last_modified: "date", details: { ...details, ownerProgressChecked: true } }]);
  api.get.mockClear();
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toEqual({ ifModifiedSince: "date" });
});
it("keeps a recent progress section when its endpoint fails, and drops one older than 30 days", async () => {
  for (const [days, kept] of [[2, true], [31, false]] as const) {
    const { store, api } = setup();
    const asOf = new Date(Date.now() - days * 86_400_000).toISOString();
    store.character.mockResolvedValue([{ last_modified: "date", character_id: profile.id, details: { revision: 1, retry: true, quests: { asOf, completed: [42] } } }]);
    progressApi(api, "/quests/completed");
    await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
    const details = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
    expect(details.retry).toBe(true);
    expect(details.achievements?.rows).toHaveLength(2);
    expect(details.quests).toEqual(kept ? { asOf, completed: [42] } : undefined);
  }
});
it("keeps a recent active quest snapshot independently of an updated completed list", async () => {
  const { store, api } = setup();
  const asOf = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const activeQuests = { asOf, rows: [{ id: 11, status: "in_progress" }] };
  store.character.mockResolvedValue([{ last_modified: "date", character_id: profile.id, details: { revision: 1, retry: true, activeQuests } }]);
  progressApi(api, "/quests");
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  const details = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  expect(details.retry).toBe(true);
  expect(details.activeQuests).toEqual(activeQuests);
  expect(details.quests?.completed).toEqual([788, 789, 804, 805, 817]);
});
it("does not attach a former Armory occupant’s active quest history to a replacement", async () => {
  const { store, api } = setup();
  const asOf = new Date().toISOString();
  store.character.mockResolvedValue([{ last_modified: "date", character_id: profile.id + 1,
    details: { revision: 1, retry: true, activeQuests: { asOf, rows: [{ id: 11, status: "in_progress" }] } } }]);
  progressApi(api, "/quests");
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  const written = store.upsertCharacters.mock.calls[0]?.[1][0] as { character_id: number; details: ProfileDetails };
  expect(written.character_id).toBe(profile.id);
  expect(written.details.activeQuests).toBeUndefined();
  expect(written.details.ownerProgressChecked).toBe(true);
});
it("keeps the original Armory details within the database limit when a mount list would push it over", async () => {
  const { store, api } = setup();
  const slug = "ember-vale-0";
  const root = `https://eu.api.blizzard.com/profile/wow/character/${slug}`;
  const apiData: Record<string, unknown> = {
    "/quests": { in_progress: [{ id: 7, name: "A road ahead" }] },
    "/quests/completed": { quests: Array.from({ length: 3_000 }, (_, i) => ({ id: 1_000_000_000 + i })) },
    "/achievements/statistics": { categories: [{ name: "Stats", statistics: Array.from({ length: 75 }, (_, i) => ({
      id: i + 1, name: "a".repeat(120), description: "b".repeat(120), quantity: 1,
    })) }] },
    "/collections/mounts": { mounts: Array.from({ length: 140 }, (_, i) => ({ mount: { id: i + 1, name: "m".repeat(120) } })) },
  };
  api.get.mockImplementation(async (path) => ({ status: 200, lastModified: "new", body: path.endsWith(slug)
    ? { ...bodyFor(path) as object, ...progressLinks(slug), collections: { href: root + "/collections" } }
    : apiData[path.slice(path.indexOf(slug) + slug.length)] ?? bodyFor(path) }));
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  const details = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  expect(details.quests?.completed).toHaveLength(3_000);
  expect(details.playHistory?.collections?.mounts).toBe(140);
  expect(details.activeQuests?.rows).toEqual([{ id: 7, name: "A road ahead", status: "in_progress" }]);
  expect(details.mounts).toBeUndefined();
});
it("detail mode reserves the entire maximum before starting a character", async () => {
  const { store, api } = setup();
  await runCrawl({ region: "eu", budget: fullDetailBudget - 1, store, api, details: true });
  expect(api.get).not.toHaveBeenCalled();
});
it("stops before partial rows at budget", async () => {
  const { store, api } = setup(20);
  const s = await runCrawl({ region: "eu", budget: 7, store, api });
  expect(s.calls).toBe(6);
  expect(api.get).toHaveBeenCalledTimes(6);
  expect(s.characters.fetched).toBe(2);
});
it("touches 304 using stored last_modified", async () => {
  const { store, api } = setup();
  api.get.mockResolvedValue({ status: 304, body: null, lastModified: null });
  const s = await runCrawl({ region: "eu", budget: 3, store, api });
  expect(s.characters.unchanged).toBe(1);
  expect(store.touch).toHaveBeenCalledWith("eu", "character", ["ember-vale-0"]);
  expect(store.upsertCharacters).not.toHaveBeenCalled();
  expect(api.get.mock.calls[0]).toEqual([
    "/profile/wow/character/ember-vale-0",
    "profile",
    { ifModifiedSince: "date" },
  ]);
});
it.each([404, 429, 500])("isolates guild HTTP %i", async (status) => {
  const { store, api } = setup();
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: false }] : [],
  );
  api.get.mockImplementation(async () => {
    if (status !== 404) throw new ApiError(status, "api");
    return { status: 404, body: null, lastModified: null };
  });
  const s = await runCrawl({ region: "eu", budget: 5, store, api });
  if (status === 404) {
    expect(store.missing).toHaveBeenCalledWith("eu", "guild", "copper-owls");
    expect(s.guilds.missing).toBe(1);
  } else {
    expect(store.retry).toHaveBeenCalledWith(
      "eu",
      "guild",
      "copper-owls",
      "1 hour",
    );
    expect(s.guilds.retried).toBe(1);
  }
});
it("guild summary", async () => {
  const { store, api } = setup(0);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: false }] : [],
  );
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("roster") ? roster : guild,
    lastModified: "date",
  }));
  expect(await runCrawl({ region: "eu", budget: 2, store, api })).toEqual({
    region: "eu",
    calls: 2,
    guilds: { fetched: 1, unchanged: 0, missing: 0, retried: 0 },
    characters: { fetched: 0, unchanged: 0, missing: 0, retried: 0 },
    skipped: {
      rows: { no_surname: 0, invalid_slug: 0, slug_mismatch: 0 },
      members: { no_surname: 1, invalid_slug: 0 },
    },
    no_gear: 0,
    invalid: 0,
    rejected: 0,
    failures: {},
    touch_failed: { character: 0, guild: 0 },
    enqueued: 4,
    purged: 3,
    zero_runs: 0,
  });
});
it("batches 100 and caps rate/concurrency", async () => {
  vi.useFakeTimers();
  try {
    const { store, api } = setup(105);
    const starts: number[] = [];
    let active = 0,
      max = 0;
    api.get.mockImplementation(async (path) => {
      starts.push(Date.now());
      max = Math.max(max, ++active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return {
        status: 200,
        body: bodyFor(path),
        lastModified: "date",
      };
    });
    const pending = runCrawl({ region: "eu", budget: 315, store, api });
    await vi.runAllTimersAsync();
    const s = await pending;
    expect(store.upsertCharacters.mock.calls.map((c) => c[1].length)).toEqual([
      100, 5,
    ]);
    expect(s.characters.fetched).toBe(105);
    expect(
      new Set(
        store.upsertCharacters.mock.calls
          .flatMap((c) => c[1])
          .map((r: any) => r.slug),
      ).size,
    ).toBe(105);
    expect(max).toBeLessThanOrEqual(8);
    for (const start of starts)
      expect(
        starts.filter((t) => t >= start && t < start + 1000).length,
      ).toBeLessThanOrEqual(50);
  } finally {
    vi.useRealTimers();
  }
});
it("dry run writes nothing", async () => {
  const { store, api } = setup();
  await runCrawl({ region: "eu", budget: 3, store, api, dryRun: true });
  for (const k of [
    "seedFromPlayers",
    "spiderGuilds",
    "recordRun",
    "upsertCharacters",
    "upsertGuild",
    "touch",
    "missing",
    "retry",
    "purge",
  ] as const)
    expect(store[k]).not.toHaveBeenCalled();
});

it("never sends conditional headers for queued characters", async () => {
  const { store, api } = setup();
  store.take.mockImplementation(async (_r, k) =>
    k === "character" ? [{ slug: "ember-vale", tries: 0, stored: false }] : [],
  );
  await runCrawl({ region: "eu", budget: 3, store, api });
  expect(store.character).not.toHaveBeenCalled();
  expect(api.get.mock.calls[0][2]).toBeUndefined();
});
it("deletes a stored character on equipment 404", async () => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => ({
    status: path.endsWith("equipment") ? 404 : 200,
    body: profile,
    lastModified: null,
  }));
  const s = await runCrawl({ region: "eu", budget: 3, store, api });
  expect(store.missing).toHaveBeenCalledWith("eu", "character", "ember-vale-0");
  expect(s.characters.missing).toBe(1);
  expect(store.upsertCharacters).not.toHaveBeenCalled();
});
it("one failed character does not stop other rows", async () => {
  const { store, api } = setup(2);
  api.get.mockImplementation(async (path) => {
    if (path.includes("vale-0")) throw new ApiError(500, "api");
    return {
      status: 200,
      body: bodyFor(path),
      lastModified: null,
    };
  });
  const s = await runCrawl({ region: "eu", budget: 6, store, api });
  expect(s.characters).toEqual({
    fetched: 1,
    unchanged: 0,
    missing: 0,
    retried: 1,
  });
  expect(store.retry).toHaveBeenCalledWith(
    "eu",
    "character",
    "ember-vale-0",
    "1 hour",
  );
  expect(store.purge).toHaveBeenCalled();
});
it("zero budget does no Blizzard reads", async () => {
  const { store, api } = setup();
  expect((await runCrawl({ region: "eu", budget: 0, store, api })).calls).toBe(
    0,
  );
  expect(api.get).not.toHaveBeenCalled();
});

it.each([401, 403])(
  "fails closed on HTTP %i without bumping rows",
  async (status) => {
    const { store, api } = setup(30);
    const log = vi.fn();
    api.get.mockRejectedValue(new ApiError(status, "api"));
    await expect(
      runCrawl({ region: "eu", budget: 90, store, api, log }),
    ).rejects.toThrow();
    expect(store.retry).not.toHaveBeenCalled();
    expect(api.get.mock.calls.length).toBeLessThanOrEqual(8);
    expect(log.mock.calls.flat().join(" ")).toContain(`HTTP ${status}`);
    expect(store.purge).toHaveBeenCalled();
  },
);
it("aborts OAuth without retry", async () => {
  const { store, api } = setup(10);
  api.get.mockRejectedValue(new ApiError(500, "oauth"));
  await expect(
    runCrawl({ region: "eu", budget: 30, store, api }),
  ).rejects.toThrow("OAuth");
  expect(store.retry).not.toHaveBeenCalled();
  expect(api.get.mock.calls.length).toBeLessThanOrEqual(8);
});
it("retries a network failure and continues", async () => {
  const { store, api } = setup();
  api.get.mockRejectedValue(new ApiError(null, "api"));
  const s = await runCrawl({ region: "eu", budget: 3, store, api });
  expect(s.characters.retried).toBe(1);
  expect(store.retry).toHaveBeenCalled();
});
it("counts and removes skipped profiles without retry", async () => {
  for (const identity of [
    { surname: null },
    { surname: "" },
    { slug: "invalid--slug" },
  ]) {
    const { store, api } = setup();
    api.get.mockImplementation(async (path) => ({
      status: 200,
      body: path.endsWith("equipment")
        ? equipment
        : path.endsWith("pvp-summary")
          ? pvp
          : { ...profile, ...identity },
      lastModified: null,
    }));
    const s = await runCrawl({ region: "eu", budget: 3, store, api });
    expect(s.skipped.rows.no_surname + s.skipped.rows.invalid_slug).toBe(1);
    expect(store.upsertCharacters).not.toHaveBeenCalled();
    expect(store.retry).not.toHaveBeenCalled();
    expect(store.missing).toHaveBeenCalled();
  }
});
it("isolates a rejected batch and preserves 99 good rows", async () => {
  vi.useFakeTimers();
  try {
    const { store, api } = setup(100);
    store.upsertCharacters.mockImplementation(async (_r, rows: any[]) => {
      if (rows.length > 1 || rows[0].slug === "ember-vale-4")
        throw new StoreError(400);
      return rows.length;
    });
    const log = vi.fn();
    const report = vi.fn();
    const pending = runCrawl({ region: "eu", budget: 300, store, api, log, report });
    const rejection = expect(pending).rejects.toThrow("row failures");
    await vi.runAllTimersAsync();
    await rejection;
    const s = report.mock.calls[0][0];
    expect(s.characters.fetched).toBe(99);
    expect(s.rejected).toBe(1);
    expect(store.upsertCharacters.mock.calls).toHaveLength(101);
    expect(store.retry).toHaveBeenCalledWith(
      "eu",
      "character",
      "ember-vale-4",
      "7 days",
    );
  } finally {
    vi.useRealTimers();
  }
});
it("counts mismatches and ages the original queue identity", async () => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("equipment")
      ? equipment
      : path.endsWith("pvp-summary")
        ? pvp
        : { ...profile, slug: "different-name" },
    lastModified: null,
  }));
  const s = await runCrawl({ region: "eu", budget: 3, store, api });
  expect(s.skipped.rows.slug_mismatch).toBe(1);
  expect(store.missing).toHaveBeenCalledWith("eu", "character", "ember-vale-0");
  expect(store.upsertCharacters).not.toHaveBeenCalled();
});
it("batches unchanged touches", async () => {
  const { store, api } = setup(20);
  api.get.mockResolvedValue({ status: 304, body: null, lastModified: null });
  await runCrawl({ region: "eu", budget: 60, store, api });
  expect(store.touch).toHaveBeenCalledTimes(1);
  expect(store.touch.mock.calls[0][2]).toHaveLength(20);
});

it.each(["schema", "href", 400, 410])(
  "ages out row failure %s and still processes later rows",
  async (failure) => {
    const { store, api } = setup(12);
    const log = vi.fn();
    const report = vi.fn();
    api.get.mockImplementation(async (path) => {
      if (path.includes("vale-0")) {
        if (typeof failure === "number") throw new ApiError(failure, "api");
        if (failure === "schema" && path.endsWith("pvp-summary"))
          return { status: 200, body: {}, lastModified: null };
        if (
          failure === "href" &&
          !path.endsWith("equipment") &&
          !path.endsWith("pvp-summary")
        )
          return {
            status: 200,
            body: {
              ...profile,
              guild: {
                ...profile.guild,
                key: { href: "https://example.test/guild/%broken" },
              },
            },
            lastModified: null,
          };
      }
      return { status: 200, body: bodyFor(path), lastModified: "date" };
    });
    // One bad row among twelve is under the alert line: deferred, warned about, and the job succeeds.
    await expect(
      runCrawl({ region: "eu", budget: 36, store, api, log, report }),
    ).resolves.toMatchObject({ invalid: 1 });
    expect(store.retry).toHaveBeenCalledWith(
      "eu",
      "character",
      "ember-vale-0",
      "7 days",
    );
    expect(store.retry).toHaveBeenCalledTimes(1);
    const summary = report.mock.calls[0][0];
    expect(summary.invalid).toBe(1);
    expect(summary.rejected).toBe(0);
    expect(summary.characters.fetched).toBe(11);
    expect(summary.characters.fetched + summary.invalid).toBe(12);
    expect(Object.values(summary.failures)).toEqual([1]);
    const warning = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("::warning::"));
    expect(warning).toContain("some rows could not be read and wait for a later run (row failure: ");
    // The log names the failure, never the character.
    expect(log.mock.calls.map((c) => String(c[0])).join("\n")).not.toContain("ember-vale");
    expect(store.purge).toHaveBeenCalled();
  },
);

it("names the field a schema failure broke, with indices folded, and no value", async () => {
  const { store, api } = setup(1);
  const log = vi.fn();
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("pvp-summary") ? { honorable_kills: "Ember Vale" } : bodyFor(path),
    lastModified: null,
  }));
  const s = await runCrawl({ region: "eu", budget: 3, store, api, log });
  expect(Object.keys(s.failures)).toEqual([
    "row failure: Armory response schema validation failure at honorable_kills (invalid_type, received string)",
  ]);
  expect(log.mock.calls.map((c) => String(c[0])).join("\n")).not.toContain("Ember Vale");
});

it("fails the job at the alert line: three bad rows, or 1% of the rows read", async () => {
  expect(rowFailureLimit(12)).toBe(3);
  expect(rowFailureLimit(1000)).toBe(10);
  const { store, api } = setup(12);
  const log = vi.fn();
  const report = vi.fn();
  api.get.mockImplementation(async (path) => {
    if (/vale-[012]\//.test(path + "/") && path.endsWith("pvp-summary"))
      return { status: 200, body: {}, lastModified: null };
    return { status: 200, body: bodyFor(path), lastModified: null };
  });
  await expect(runCrawl({ region: "eu", budget: 36, store, api, log, report })).rejects.toThrow(
    "Too many armory row failures",
  );
  expect(log.mock.calls.some((c) => String(c[0]).startsWith("::warning::"))).toBe(false);
  expect(report.mock.calls[0][0].invalid).toBe(3);
});
it("reads stored guild rosters conditionally and touches on 304 without guild GET", async () => {
  const { store, api } = setup(0);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: true }] : [],
  );
  api.get.mockResolvedValue({ status: 304, body: null, lastModified: null });
  const summary = await runCrawl({ region: "eu", budget: 2, store, api });
  expect(store.guild).toHaveBeenCalledWith("eu", "copper-owls");
  expect(api.get.mock.calls).toEqual([
    [
      "/data/wow/guild/copper-owls/roster",
      "profile",
      { ifModifiedSince: "roster-date" },
    ],
  ]);
  expect(store.touch).toHaveBeenCalledWith("eu", "guild", ["copper-owls"]);
  expect(store.upsertGuild).not.toHaveBeenCalled();
  expect(summary.guilds.unchanged).toBe(1);
});
it("stores the roster last-modified after a changed roster then guild GET", async () => {
  const { store, api } = setup(0);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: true }] : [],
  );
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("roster") ? roster : guild,
    lastModified: path.endsWith("roster") ? "new-roster" : "guild-date",
  }));
  await runCrawl({ region: "eu", budget: 2, store, api });
  expect(api.get.mock.calls.map((c) => c[0])).toEqual([
    "/data/wow/guild/copper-owls/roster",
    "/data/wow/guild/copper-owls",
  ]);
  expect(store.upsertGuild.mock.calls[0][1].last_modified).toBe("new-roster");
});
it("does not count roster skips when the guild identity is discarded", async () => {
  const { store, api } = setup(0);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "wrong-guess", tries: 0, stored: false }] : [],
  );
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("roster") ? roster : guild,
    lastModified: null,
  }));
  const s = await runCrawl({ region: "eu", budget: 2, store, api });
  expect(s.skipped.rows.slug_mismatch).toBe(1);
  expect(s.skipped.members).toEqual({ no_surname: 0, invalid_slug: 0 });
});
it("stops single-row fallback at the first transient storage error", async () => {
  const { store, api } = setup(10);
  store.upsertCharacters
    .mockRejectedValueOnce(new StoreError(400))
    .mockRejectedValueOnce(new StoreError(503));
  const s = await runCrawl({ region: "eu", budget: 30, store, api });
  expect(store.upsertCharacters).toHaveBeenCalledTimes(2);
  expect(store.retry).toHaveBeenCalledTimes(10);
  expect(s.characters.retried).toBe(10);
  expect(s.characters.fetched).toBe(0);
});
it("does not start fallback writes for a transient batch failure", async () => {
  const { store, api } = setup(10);
  store.upsertCharacters.mockRejectedValue(new StoreError(null));
  const s = await runCrawl({ region: "eu", budget: 30, store, api });
  expect(store.upsertCharacters).toHaveBeenCalledTimes(1);
  expect(store.retry).toHaveBeenCalledTimes(10);
  expect(s.characters.retried).toBe(10);
});

it("reads a queued guild roster without a stored lookup or conditional header", async () => {
  const { store, api } = setup(0);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: false }] : [],
  );
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("roster") ? roster : guild,
    lastModified: "roster-date",
  }));
  const s = await runCrawl({ region: "eu", budget: 2, store, api });
  expect(store.guild).not.toHaveBeenCalled();
  expect(api.get.mock.calls[0]).toEqual([
    "/data/wow/guild/copper-owls/roster",
    "profile",
    undefined,
  ]);
  expect(
    s.guilds.fetched +
      s.guilds.unchanged +
      s.guilds.missing +
      s.guilds.retried +
      s.invalid +
      s.rejected +
      Object.values(s.skipped.rows).reduce((a, b) => a + b, 0),
  ).toBe(1);
  expect(s.skipped.members.no_surname).toBe(1);
});
it("deletes a stored guild on roster 404 without fetching guild details", async () => {
  const { store, api } = setup(0);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: true }] : [],
  );
  api.get.mockResolvedValue({ status: 404, body: null, lastModified: null });
  const s = await runCrawl({ region: "eu", budget: 2, store, api });
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(store.missing).toHaveBeenCalledWith("eu", "guild", "copper-owls");
  expect(s.guilds.missing).toBe(1);
});
it("stops fallback and the run if deferring an outage also fails", async () => {
  const { store, api } = setup(10);
  store.upsertCharacters
    .mockRejectedValueOnce(new StoreError(400))
    .mockRejectedValueOnce(new StoreError(null));
  store.retry.mockRejectedValue(new StoreError(null));
  await expect(
    runCrawl({ region: "eu", budget: 30, store, api }),
  ).rejects.toThrow("network failure");
  expect(store.upsertCharacters).toHaveBeenCalledTimes(2);
  expect(store.retry).toHaveBeenCalledTimes(1);
  expect(store.purge).toHaveBeenCalled();
});

it("stops after ten non-transient row failures without deferring in-flight rows", async () => {
  const { store, api } = setup(40);
  const log = vi.fn();
  const report = vi.fn();
  api.get.mockRejectedValue(new ApiError(400, "api"));
  await expect(
    runCrawl({ region: "eu", budget: 120, store, api, log, report }),
  ).rejects.toThrow("repeated non-transient row failures");
  expect(store.retry).toHaveBeenCalledTimes(10);
  expect(store.retry.mock.calls.every((c) => c[3] === "7 days")).toBe(true);
  expect(api.get.mock.calls.length).toBeLessThanOrEqual(17);
  expect(store.purge).toHaveBeenCalled();
  expect(log.mock.calls.flat().join(" ")).toContain(
    "repeated non-transient row failures",
  );
  const s = report.mock.calls[0][0];
  expect(s.invalid).toBe(10);
});
it("stops a rejected-batch fallback after ten failures, leaving the rest untouched", async () => {
  vi.useFakeTimers();
  try {
    const { store, api } = setup(100);
    const log = vi.fn();
    const report = vi.fn();
    store.upsertCharacters.mockRejectedValue(new StoreError(400));
    const pending = runCrawl({ region: "eu", budget: 300, store, api, log, report });
    const rejection = expect(pending).rejects.toThrow(
      "repeated non-transient row failures",
    );
    await vi.runAllTimersAsync();
    await rejection;
    expect(store.upsertCharacters).toHaveBeenCalledTimes(11);
    expect(store.retry).toHaveBeenCalledTimes(10);
    const s = report.mock.calls[0][0];
    expect(s.rejected).toBe(10);
    expect(store.purge).toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
it.each(["character", "guild"] as const)(
  "fails at the end for a rejected %s touch batch without deferring or deleting rows",
  async (kind) => {
    const { store, api } = setup(kind === "character" ? 20 : 0);
    if (kind === "guild")
      store.take.mockImplementation(async (_r, k) =>
        k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: true }] : [],
      );
    const log = vi.fn();
    const report = vi.fn();
    api.get.mockResolvedValue({ status: 304, body: null, lastModified: null });
    store.touch.mockRejectedValue(new StoreError(400));
    await expect(
      runCrawl({ region: "eu", budget: 60, store, api, log, report }),
    ).rejects.toThrow("touch updates failed");
    const s = report.mock.calls[0][0];
    expect(store.retry).not.toHaveBeenCalled();
    expect(store.missing).not.toHaveBeenCalled();
    expect(s[kind === "guild" ? "guilds" : "characters"].unchanged).toBe(0);
    expect(s.invalid + s.rejected).toBe(0);
    expect(s.touch_failed[kind]).toBe(kind === "guild" ? 1 : 20);
    expect(log.mock.calls.flat().join(" ")).toContain("touch batch skipped");
    expect(store.purge).toHaveBeenCalled();
  },
);

it("reserves each bad-row count before awaiting slow retry storage", async () => {
  vi.useFakeTimers();
  try {
    const { store, api } = setup(40);
    const log = vi.fn();
    const report = vi.fn();
    let completed = 0;
    api.get.mockRejectedValue(new ApiError(400, "api"));
    store.retry.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      completed++;
    });
    const pending = runCrawl({ region: "eu", budget: 120, store, api, log, report });
    const rejection = expect(pending).rejects.toThrow(
      "repeated non-transient row failures",
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(store.retry).toHaveBeenCalledTimes(8);
    expect(completed).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(store.retry).toHaveBeenCalledTimes(10);
    expect(completed).toBe(8);
    expect(log.mock.calls.flat().join(" ")).toContain(
      "repeated non-transient row failures",
    );
    await vi.runAllTimersAsync();
    await rejection;
    expect(store.retry).toHaveBeenCalledTimes(10);
    expect(completed).toBe(10);
    expect(store.retry.mock.calls.every((c) => c[3] === "7 days")).toBe(true);
    expect(report.mock.calls[0][0].invalid).toBe(10);
    expect(store.purge).toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("spiders guilds, then reads each roster and queues its members", async () => {
  const { store, api } = setup(0);
  store.spiderGuilds.mockResolvedValue(3);
  store.take.mockImplementation(async (_r, k) =>
    k === "guild" ? [{ slug: "copper-owls", tries: 0, stored: false }] : [],
  );
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("roster") ? roster : guild,
    lastModified: "date",
  }));
  const s = await runCrawl({ region: "eu", budget: 80, store, api });
  expect(store.spiderGuilds).toHaveBeenCalledWith("eu", 10);
  expect(store.take).toHaveBeenCalledWith("eu", "guild", 10);
  const [, , members] = store.upsertGuild.mock.calls[0]!;
  expect(members.map((m: { character_slug: string }) => m.character_slug)).toEqual(["ember-vale", "willow-stone"]);
  // 2 from the players table, 3 spidered guilds, 2 roster members.
  expect(s.enqueued).toBe(7);
});
it("guild rosters get at most a quarter of the budget, characters the rest", async () => {
  const { store, api } = setup(100);
  store.take.mockImplementation(async (_r, k, limit = 0) =>
    k === "guild"
      ? Array.from({ length: limit }, (_, i) => ({ slug: `guild-${i}`, tries: 0, stored: false }))
      : Array.from({ length: limit }, (_, i) => ({ slug: `ember-vale-${i}`, tries: 0, stored: false })),
  );
  api.get.mockImplementation(async (path) => ({
    status: 200,
    body: path.endsWith("roster") ? roster : path.includes("/data/wow/guild/") ? { ...guild, name: decodeURIComponent(path.split("/").at(-1)!) } : bodyFor(path),
    lastModified: "date",
  }));
  const s = await runCrawl({ region: "eu", budget: 40, store, api });
  const guildCalls = api.get.mock.calls.filter((c) => c[0].startsWith("/data/wow/guild/")).length;
  expect(store.take).toHaveBeenCalledWith("eu", "guild", 5);
  expect(guildCalls).toBe(10);
  expect(store.take).toHaveBeenCalledWith("eu", "character", 30);
  expect(s.calls).toBeLessThanOrEqual(40);
  expect(s.characters.fetched).toBe(10);
});
it("counts zero-call runs and fails on the sixth in a row", async () => {
  for (const [streak, fails] of [[5, false], [6, true]] as const) {
    const { store, api } = setup(0);
    store.recordRun.mockResolvedValue(streak);
    const run = runCrawl({ region: "us", budget: 12_000, store, api });
    if (fails) await expect(run).rejects.toThrow(/no Blizzard calls for several runs in a row/);
    else expect((await run).zero_runs).toBe(5);
    expect(store.recordRun).toHaveBeenCalledWith("us", 0);
  }
});
it("records the call count of a run that read something", async () => {
  const { store, api } = setup(1);
  const s = await runCrawl({ region: "eu", budget: 3, store, api });
  expect(store.recordRun).toHaveBeenCalledWith("eu", 3);
  expect(s.zero_runs).toBe(0);
});
it("still crawls without the discovery migration, then fails naming it", async () => {
  const { store, api } = setup(1);
  store.spiderGuilds.mockRejectedValue(new StoreError(404));
  await expect(runCrawl({ region: "eu", budget: 3, store, api })).rejects.toThrow(/20261117160000_armory_discovery\.sql/);
  expect(store.upsertCharacters).toHaveBeenCalledTimes(1);
  expect(store.recordRun).not.toHaveBeenCalled();
});
const fresh = () => new Date().toISOString();
const storedHistory = (asOf: string) => ({ asOf, groups: [], ranked: { quests: 1 }, collections: {} });
function historyApi(api: ReturnType<typeof setup>["api"], failing?: number) {
  api.get.mockImplementation(async (path) => {
    if (failing && path.endsWith("/achievements/statistics")) throw new ApiError(failing, "api");
    const body = path.endsWith("/achievements/statistics") ? playHistory : path.endsWith("/achievements") ? achievements
      : path.endsWith("ember-vale-0") ? { ...bodyFor(path) as object, ...progressLinks("ember-vale-0") } : bodyFor(path);
    return { status: 200, lastModified: "new", body };
  });
}
it("reads play history from the achievements link and stores its ranked counts", async () => {
  const { store, api } = setup();
  historyApi(api);
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls.map((c) => c[0])).toContain("/profile/wow/character/ember-vale-0/achievements/statistics");
  const details = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  expect(details.playHistory?.ranked.quests).toBe(791);
});
it("a stored character without play history is read in full; one with recent play history may get a 304", async () => {
  const { store, api } = setup();
  const asOf = fresh();
  store.character.mockResolvedValue([{ last_modified: "date", details: { revision: 1, quests: { asOf, completed: [1] } } }]);
  historyApi(api);
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toBeUndefined();
  const fiveDays = new Date(Date.now() - 5 * 86_400_000).toISOString();
  store.character.mockResolvedValue([{ last_modified: "date", details: { revision: 1, ownerProgressChecked: true, quests: { asOf, completed: [1] }, playHistory: storedHistory(fiveDays) } }]);
  api.get.mockClear();
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toEqual({ ifModifiedSince: "date" });
});
it("a failed play history read keeps a recent copy and asks for a retry; a 403 stores none and does not", async () => {
  const { store, api } = setup();
  const asOf = new Date(Date.now() - 2 * 86_400_000).toISOString();
  store.character.mockResolvedValue([{ last_modified: "date", character_id: profile.id, details: { revision: 1, retry: true, playHistory: storedHistory(asOf) } }]);
  historyApi(api, 500);
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  const kept = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  expect(kept.playHistory).toEqual(storedHistory(asOf));
  expect(kept.retry).toBe(true);
  const denied = setup();
  historyApi(denied.api, 403);
  await runCrawl({ region: "eu", budget: fullDetailBudget, store: denied.store, api: denied.api, details: true });
  const none = (denied.store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  // A 403 is an answer: an empty play history is stored, so the row is not read in full on every turn.
  expect(none.playHistory).toEqual({ asOf: expect.any(String), groups: [], ranked: {}, collections: {} });
  expect(none.retry).toBeUndefined();
});
it("a statistics 404 or a profile with no achievements link stores an empty play history, and the next turn may get a 304", async () => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => path.endsWith("/achievements/statistics")
    ? { status: 404, lastModified: null, body: null }
    : { status: 200, lastModified: "new", body: path.endsWith("/achievements") ? achievements : path.endsWith("ember-vale-0") ? { ...bodyFor(path) as object, ...progressLinks("ember-vale-0") } : bodyFor(path) });
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  const stored = (store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details;
  expect(stored.playHistory).toEqual({ asOf: expect.any(String), groups: [], ranked: {}, collections: {} });
  store.character.mockResolvedValue([{ last_modified: "date", details: stored }]);
  api.get.mockClear();
  await runCrawl({ region: "eu", budget: fullDetailBudget, store, api, details: true });
  expect(api.get.mock.calls[0]?.[2]).toEqual({ ifModifiedSince: "date" });
  const unlinked = setup();
  await runCrawl({ region: "eu", budget: fullDetailBudget, store: unlinked.store, api: unlinked.api, details: true });
  expect((unlinked.store.upsertCharacters.mock.calls[0]?.[1][0] as { details: ProfileDetails }).details.playHistory).toEqual({ asOf: expect.any(String), groups: [], ranked: {}, collections: {} });
});

it("a re-read of a character whose equipment answer has no levels keeps the stored levels and item level", async () => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => ({ status: 200, lastModified: "new", body: path.endsWith("equipment") ? noLevel : bodyFor(path) }));
  const levels = noLevel.equipped_items.map((i) => ({ slot: i.slot.type, item_id: i.item.id, name: i.name, level: 60, quality: "RARE", inventory_type: "HEAD" }));
  store.character.mockResolvedValue([{ last_modified: "date", item_level: 56, gear_score: 57, equipment: levels }]);
  await runCrawl({ region: "eu", budget: 11, store, api });
  const row = store.upsertCharacters.mock.calls[0]?.[1][0] as { item_level: number; equipment: { level: number | null }[] };
  expect(row.equipment.every((e) => e.level === 60)).toBe(true);
  expect(row.item_level).toBe(60);
});

it("a failed purge leaves the run successful: warning, purge_failed and the run record", async () => {
  const { store, api } = setup();
  const log = vi.fn();
  const report = vi.fn();
  store.purge.mockRejectedValue(new StoreError(500, "armory_purge"));
  const s = await runCrawl({ region: "eu", budget: 6, store, api, log, report });
  expect(s.purge_failed).toBe("Armory RPC armory_purge HTTP 500");
  expect(s.purged).toBe(0);
  expect(store.recordRun).toHaveBeenCalledWith("eu", s.calls);
  const lines = log.mock.calls.map(([line]) => String(line));
  const warning = lines.indexOf("::warning::armory eu: purge failed (Armory RPC armory_purge HTTP 500)");
  expect(warning).toBeGreaterThan(-1);
  expect(report.mock.calls[0][0]).toMatchObject({ purge_failed: "Armory RPC armory_purge HTTP 500" });
  expect(lines.some((line) => line.startsWith("armory fatal:"))).toBe(false);
});

it("a store failure outside the purge still fails the run, and skips the run record", async () => {
  const { store, api } = setup();
  store.take.mockRejectedValue(new StoreError(500, "armory_take"));
  await expect(runCrawl({ region: "eu", budget: 6, store, api })).rejects.toThrow("Armory RPC armory_take HTTP 500");
  expect(store.purge).toHaveBeenCalled();
  expect(store.recordRun).not.toHaveBeenCalled();
});

it("a failed purge does not hide another failure in the same run", async () => {
  const { store, api } = setup();
  const log = vi.fn();
  store.seedFromPlayers.mockRejectedValue(new StoreError(500, "armory_seed_from_players"));
  store.purge.mockRejectedValue(new StoreError(500, "armory_purge"));
  await expect(runCrawl({ region: "eu", budget: 6, store, api, log })).rejects.toThrow(
    "Armory RPC armory_seed_from_players HTTP 500",
  );
  expect(store.recordRun).not.toHaveBeenCalled();
  expect(log.mock.calls.flat().join("\n")).toContain("::warning::armory eu: purge failed (Armory RPC armory_purge HTTP 500)");
});

it("a failed run record still fails the run after a failed purge", async () => {
  const { store, api } = setup();
  store.purge.mockRejectedValue(new StoreError(500, "armory_purge"));
  store.recordRun.mockRejectedValue(new StoreError(500, "armory_record_run"));
  await expect(runCrawl({ region: "eu", budget: 6, store, api })).rejects.toThrow("Armory RPC armory_record_run HTTP 500");
});
type StoredGear = { item_level: number | null; gear_score: number | null; equipment: { slot: string; item_id: number; level: number | null; level_source?: string }[] };
/** One refresh of a stored character with no levels on any item, by a Blizzard answer that sends none. */
async function refresh(fileLevels: Parameters<typeof runCrawl>[0]["fileLevels"], over: { equipment?: unknown; stored?: object; count?: number } = {}) {
  const { store, api } = setup(over.count ?? 1);
  const answer = over.equipment ?? noLevel;
  api.get.mockImplementation(async (path) => ({ status: 200, lastModified: "new", body: path.endsWith("equipment") ? answer : bodyFor(path) }));
  const gaps = noLevel.equipped_items.map((i) => ({ slot: i.slot.type, item_id: i.item.id, name: i.name, level: null, quality: i.quality.type, inventory_type: i.inventory_type.type }));
  store.character.mockResolvedValue([{ last_modified: "date", item_level: null, gear_score: null, equipment: gaps, ...over.stored }]);
  const log: string[] = [];
  const summary = await runCrawl({ region: "eu", budget: 40, store, api, fileLevels, log: (line) => log.push(line) });
  const rows = store.upsertCharacters.mock.calls.flatMap((c) => c[1]) as StoredGear[];
  return { summary, rows, row: rows[0], log };
}
const wornIds = noLevel.equipped_items.map((i) => i.item.id);
it("a refresh fills a stored character's missing item levels from the game files, and its numbers follow", async () => {
  const before = await refresh(undefined);
  expect(before.row.equipment.every((e) => e.level === null)).toBe(true);
  expect(before.row).toMatchObject({ item_level: null, gear_score: null });
  const after = await refresh(async (ids) => ({ levels: new Map(ids.map((id) => [id, 60])), complete: true }));
  expect(after.row.equipment.map((e) => e.level)).toEqual(wornIds.map(() => 60));
  expect(after.row.item_level).toBe(60);
  expect(after.row.gear_score).toBeGreaterThan(0);
  expect(after.log.join("\n")).not.toContain("game files");
});
it("asks the game files only for items without a level: a sent or stored one is never replaced", async () => {
  const [sent, kept] = noLevel.equipped_items;
  const stored = noLevel.equipped_items.map((i, n) => ({ slot: i.slot.type, item_id: i.item.id, level: n === 1 ? 58 : null, inventory_type: i.inventory_type.type }));
  const asked = vi.fn(async (ids: readonly number[]) => ({ levels: new Map([...ids, sent.item.id, kept.item.id].map((id) => [id, 40])), complete: true }));
  const { row } = await refresh(asked, {
    equipment: { equipped_items: noLevel.equipped_items.map((i, n) => (n === 0 ? { ...i, level: { value: 66 } } : i)) },
    stored: { equipment: stored },
  });
  expect(asked).toHaveBeenCalledTimes(1);
  expect(asked.mock.calls[0][0]).toEqual([...new Set(wornIds.slice(2))]);
  expect(row.equipment.map((e) => e.level)).toEqual(wornIds.map((_, n) => (n === 0 ? 66 : n === 1 ? 58 : 40)));
  expect(row.equipment.map((e) => e.level_source)).toEqual(wornIds.map((_, n) => (n < 2 ? undefined : "files")));
  // Every level sent: the files are not asked at all.
  asked.mockClear();
  await refresh(asked, { equipment });
  expect(asked).not.toHaveBeenCalled();
});
it("an item the game files do not know stays without a level, and nothing is guessed from the others", async () => {
  const { row, log } = await refresh(async (ids) => ({ levels: new Map(ids.slice(1).map((id) => [id, 60])), complete: true }));
  expect(row.equipment.map((e) => e.level)).toEqual(wornIds.map((_, n) => (n === 0 ? null : 60)));
  expect(log.join("\n")).not.toContain("game files");
});
it.each([
  ["throws", async () => { throw new Error("bucket down at https://private.example/key"); }],
  ["answers in part", async () => ({ levels: new Map<number, number>(), complete: false })],
])("when the game files' reader %s, the refresh finishes, keeps the stored levels and warns once", async (_name, fileLevels) => {
  const stored = noLevel.equipped_items.map((i, n) => ({ slot: i.slot.type, item_id: i.item.id, level: n ? 60 : null, inventory_type: i.inventory_type.type }));
  const { summary, rows, log } = await refresh(fileLevels, { count: 3, stored: { equipment: stored, item_level: 57, gear_score: 900 } });
  expect(summary).toMatchObject({ characters: { fetched: 3 }, invalid: 0 });
  for (const row of rows) {
    expect(row.equipment.map((e) => e.level)).toEqual(wornIds.map((_, n) => (n ? 60 : null)));
    expect(row.item_level).toBe(57);
  }
  expect(log.filter((line) => line.startsWith("::warning::armory eu: the game files could not be read in full"))).toHaveLength(1);
  expect(log.join("\n")).not.toContain("private.example");
});

it("prints no count, limit or name to the job log, in a run with every kind of failure", async () => {
  const { store, api } = setup(12);
  const log = vi.fn();
  api.get.mockImplementation(async (path) =>
    /vale-[01]\//.test(path + "/") && path.endsWith("pvp-summary")
      ? { status: 200, body: {}, lastModified: null }
      : /vale-[23]$/.test(path)
        ? { status: 404, body: null, lastModified: null }
        : /vale-[4-7]$/.test(path)
          ? { status: 304, body: null, lastModified: null }
          : { status: 200, body: bodyFor(path), lastModified: null },
  );
  store.touch.mockRejectedValue(new StoreError(400, "armory_touch"));
  store.purge.mockRejectedValue(new StoreError(500, "armory_purge"));
  await expect(runCrawl({ region: "eu", budget: 36, store, api, log })).rejects.toThrow(/^Some armory touch updates failed$/);
  const lines = log.mock.calls.map(([line]) => String(line));
  expect(lines.some((line) => line.startsWith("::warning::armory eu: some rows"))).toBe(true);
  // The only numbers are HTTP statuses.
  expect(lines.join("\n").replaceAll(/HTTP \d{3}/g, "HTTP")).not.toMatch(/\d|ember-vale/);
});

/** The equipment answer for the first `bad` characters is `answer`; every other call answers as usual. */
function gearAnswer(api: ReturnType<typeof setup>["api"], bad: number, answer: unknown) {
  api.get.mockImplementation(async (path) => {
    const n = Number(/vale-(\d+)\/equipment$/.exec(path)?.[1] ?? Infinity);
    return { status: 200, body: n < bad ? answer : bodyFor(path), lastModified: "new" };
  });
}
const NO_GEAR_LINE = (n: number) =>
  `::warning::armory eu: Blizzard gave no gear list for ${n} character(s); they stay as stored and are asked again in a day`;

it.each([["missing", {}], ["null", { equipped_items: null }]])(
  "a %s gear list leaves the character as stored and asks again in a day, outside every failure count", async (_, answer) => {
  const { store, api } = setup();
  gearAnswer(api, 1, answer);
  const log = vi.fn();
  const s = await runCrawl({ region: "eu", budget: 3, store, api, log });
  expect(s).toMatchObject({
    no_gear: 1, invalid: 0, rejected: 0, failures: {},
    characters: { fetched: 0, unchanged: 0, missing: 0, retried: 0 },
    skipped: { rows: { no_surname: 0, invalid_slug: 0, slug_mismatch: 0 } },
  });
  expect(store.upsertCharacters.mock.calls.flatMap(([, rows]) => rows)).toEqual([]);
  expect(store.touch.mock.calls.flatMap((call) => call[2] ?? [])).toEqual([]);
  expect(store.missing).not.toHaveBeenCalled();
  expect(store.retry.mock.calls).toEqual([["eu", "character", "ember-vale-0", "1 day"]]);
  expect(log.mock.calls).toEqual([[NO_GEAR_LINE(1)]]);
});

it("a character without a gear list stays stored when its PvP summary would answer 404", async () => {
  const { store, api } = setup();
  api.get.mockImplementation(async (path) => path.endsWith("pvp-summary")
    ? { status: 404, body: null, lastModified: null }
    : { status: 200, body: path.endsWith("equipment") ? {} : bodyFor(path), lastModified: null });
  expect((await runCrawl({ region: "eu", budget: 3, store, api })).no_gear).toBe(1);
  expect(store.missing).not.toHaveBeenCalled();
});

it("a dry run counts a character without a gear list and writes nothing", async () => {
  const { store, api } = setup();
  gearAnswer(api, 1, {});
  expect((await runCrawl({ region: "eu", budget: 3, store, api, dryRun: true })).no_gear).toBe(1);
  expect(store.retry).not.toHaveBeenCalled();
});

it("twelve characters without a gear list among 100 good ones: the run passes and saves all 100", async () => {
  const { store, api } = setup(112);
  gearAnswer(api, 12, {});
  const log = vi.fn();
  vi.useFakeTimers();
  try {
    const run = runCrawl({ region: "eu", budget: 400, store, api, log });
    await vi.runAllTimersAsync();
    const s = await run;
    expect(s).toMatchObject({ no_gear: 12, invalid: 0, characters: { fetched: 100 } });
  } finally {
    vi.useRealTimers();
  }
  expect(store.upsertCharacters.mock.calls.flatMap(([, rows]) => rows)).toHaveLength(100);
  // One line for the region, with the count and no name or slug.
  expect(log.mock.calls).toEqual([[NO_GEAR_LINE(12)]]);
});

it.each([
  [20, 11, true],
  [20, 10, false],
  [19, 19, false],
])("of %i characters read, %i without a gear list: the job fails %s", async (count, bad, fails) => {
  const { store, api } = setup(count);
  gearAnswer(api, bad, { equipped_items: null });
  const report = vi.fn();
  const run = runCrawl({ region: "eu", budget: count * 3, store, api, report });
  if (fails) await expect(run).rejects.toThrow(/^Armory eu: more than half of the characters read had no gear list;/);
  else await run;
  // The good characters are saved and the counts reported either way.
  expect(report.mock.calls[0][0]).toMatchObject({ no_gear: bad, characters: { fetched: count - bad } });
});

it.each([
  ["text", { equipped_items: "Ember Helm" }, "equipped_items", "string"],
  ["a number", { equipped_items: 8128 }, "equipped_items", "number"],
  ["an object", { equipped_items: { HEAD: "Ember Helm" } }, "equipped_items", "object"],
  ["a wrong item field", { equipped_items: [{ ...equipment.equipped_items[0], name: 8128 }] }, "equipped_items.#.name", "number"],
])("a gear list that is %s stays a row failure, and the log names the type and not the value", async (_, answer, path, type) => {
  const { store, api } = setup();
  gearAnswer(api, 1, answer);
  const log = vi.fn();
  const s = await runCrawl({ region: "eu", budget: 3, store, api, log });
  expect(s).toMatchObject({ no_gear: 0, invalid: 1 });
  expect(store.retry.mock.calls).toEqual([["eu", "character", "ember-vale-0", "7 days"]]);
  const lines = log.mock.calls.map(([line]) => String(line)).join("\n");
  expect(lines).toContain(`${path} (invalid_type, received ${type})`);
  expect(lines).not.toMatch(/Ember Helm|8128|ember-vale/);
});

it("an empty gear list is saved as a character wearing nothing", async () => {
  const { store, api } = setup();
  gearAnswer(api, 1, { equipped_items: [] });
  const s = await runCrawl({ region: "eu", budget: 3, store, api });
  expect(s).toMatchObject({ no_gear: 0, invalid: 0, characters: { fetched: 1 } });
  expect(store.upsertCharacters.mock.calls[0]?.[1][0]).toMatchObject({ equipment: [] });
});
