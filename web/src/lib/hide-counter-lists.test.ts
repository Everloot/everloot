import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { armoryCharacter, armoryGuild } from "./armory.fixture";
import { createMemoryArmoryStore, type ArmoryStore } from "./armory-store";

// The lists /rankings keeps for five minutes, against a cache that really keeps them (#1833). Clearing a list after a
// hide is not enough: a request in between could save the old one again. So each carries the hide counter in its key.

const state = vi.hoisted(() => ({
  kept: new Map<string, unknown>(), armory: null as unknown, realms: [] as unknown[], kills: [] as unknown[],
}));
vi.mock("next/cache", () => ({
  // Keyed as Next keys it: the key parts and the arguments.
  unstable_cache: (fn: (...args: unknown[]) => Promise<unknown>, parts: string[]) => async (...args: unknown[]) => {
    const key = JSON.stringify([parts, args]);
    if (!state.kept.has(key)) state.kept.set(key, await fn(...args));
    return state.kept.get(key);
  },
  revalidateTag: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("./armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("./armory-store")>()), armoryStore: () => state.armory as ArmoryStore }));
vi.mock("./player-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./player-store")>()),
  playerStore: () => ({ hiddenGuilds: async () => new Set<string>(), guildRealms: async () => state.realms }),
}));
vi.mock("./supabase/server", () => ({ authQuery: async () => state.kills, getUser: () => { throw new Error("no session here"); } }));
vi.mock("./rollup-compute", () => ({
  loadInstanceFacts: async () => ({ entrances: [{ installId: "invented-observer", instanceMapId: 33, name: "Invented Dungeon", instanceType: "party", mapId: 1, x: 20, y: 30 }], encounters: [], unreachable: false }),
}));
vi.mock("./instance-facts-store", () => ({ loadStoredInstanceFacts: async () => null }));

import { loadGuildRealms } from "./guilds";
import { loadLeaderboards } from "./leaderboards";
import { readGuildProgressionRanking } from "./progression";

const realm = (name: string) => ({ realm: name, guilds: 3, characters: 10 });

/** Everything the site shows before the hide; after it, the same reads come back empty. */
function shown() {
  const mem = createMemoryArmoryStore(() => new Date("2026-11-18T00:00:00Z"));
  mem.putCharacter(armoryCharacter());
  mem.putGuild(armoryGuild(), [{ characterSlug: armoryCharacter().slug, name: armoryCharacter().name, surname: armoryCharacter().surname, level: 60, classId: 3, raceId: 8, rank: 1 }]);
  state.armory = mem;
  state.realms = [realm("Whitemane")];
  state.kills = ["ash", "bry", "cole", "dena", "elm"].map((slug) => ({ region: "us", slug, guild_slug: "star-watch", guild_name: "Star Watch", kills: [{ instanceMapId: 33, encounterId: 2748, lastKillAt: "2026-11-18T01:00:00Z" }] }));
}
function hidden() {
  state.armory = createMemoryArmoryStore(() => new Date("2026-11-18T00:00:00Z"));
  state.realms = [];
  state.kills = [];
}

beforeEach(() => {
  state.kept.clear();
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
  shown();
});
afterEach(() => vi.unstubAllEnvs());

const name = armoryCharacter().name;
const lists: Record<string, (revision: string | null) => Promise<string>> = {
  "the hub's boards": async (revision) => JSON.stringify(await loadLeaderboards(null, revision)),
  "the guild progression board": async (revision) => JSON.stringify(await readGuildProgressionRanking("us", revision)),
  "the realm list": async (revision) => JSON.stringify(await loadGuildRealms(revision)),
};
const mark: Record<string, string> = { "the hub's boards": name, "the guild progression board": "Star Watch", "the realm list": "Whitemane" };

test.each(Object.keys(lists))("%s kept under one counter is never read under the next", async (which) => {
  const read = lists[which]!;
  expect(await read("41")).toContain(mark[which]);
  hidden();
  // The proof that the list really is kept: the same counter still answers the old one.
  expect(await read("41")).toContain(mark[which]);
  expect(await read("42")).not.toContain(mark[which]);
  // Nothing put the old list under the new counter.
  for (const [key, value] of state.kept) if (key.includes('"42"')) expect(JSON.stringify(value), key).not.toContain(mark[which]);
});

test.each(Object.keys(lists))("%s is read afresh and keeps nothing when the counter could not be read", async (which) => {
  const read = lists[which]!;
  await read("41");
  const before = state.kept.size;
  hidden();
  expect(await read(null)).not.toContain(mark[which]);
  expect(state.kept.size).toBe(before);
});

test("the hub's boards say so when the counter or a list could not be read, so the page is never kept", async () => {
  expect((await loadLeaderboards(null, "41")).incomplete).toBeUndefined();
  expect((await loadLeaderboards(null, null)).incomplete).toBe(true);
  vi.spyOn(state.armory as ArmoryStore, "topPerClass").mockRejectedValue(new Error("down"));
  expect((await loadLeaderboards(null, "42")).incomplete).toBe(true);
});
