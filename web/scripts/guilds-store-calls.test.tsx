// Store calls per /guilds request, with each call delayed 40 ms: a model of remote reads, not production timing.
// Skipped in the suite; run it with
//   EVERLOOT_GUILDS_HARNESS=1 npx vitest run scripts/guilds-store-calls.test.tsx
// What it counts: the publication authority read (one call here; the real loadState makes two paginated Supabase reads),
// every player store call (hide lists, guild search, members seen), every armory directory read and the recruiting read.
// What it leaves out: the stored ladder file is warm in memory (a cold R2 read adds one call per isolate per 5 minutes),
// and the live corpus is never read because the stored ladder is current.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { buildGuildRollup } from "@/lib/guild-rollup";
import { createMemoryPlayerStore, type PlayerStore } from "@/lib/player-store";

const DELAY_MS = 40;
const h = vi.hoisted(() => ({ calls: [] as string[], minReadApplied: true, stored: null as unknown, players: null as unknown }));
const counted = async <T,>(name: string, answer: () => T | Promise<T>): Promise<T> => {
  h.calls.push(name);
  await new Promise((r) => setTimeout(r, DELAY_MS));
  return answer();
};
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, permanentRedirect: () => { throw new Error("NEXT_REDIRECT"); } }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/guild-ladder-store", () => ({ loadStoredGuildLadder: () => counted("authority", () => h.stored) }));
vi.mock("@/lib/upload-store", async (original) => ({
  ...await original<typeof import("@/lib/upload-store")>(),
  uploadStore: { loadCorpus: () => counted("corpus", () => ({ uploads: 0, records: [], dataAsOf: null })) },
}));
vi.mock("@/lib/player-store", async (original) => ({ ...await original<typeof import("@/lib/player-store")>(), playerStore: () => h.players }));
// 240 guilds in item level order, every fourth with 12 members read (the QA round 4 fixture).
const all = Array.from({ length: 240 }, (_, i) => ({
  region: "eu", slug: `g-${i}`, name: `Guild ${i}`, faction: "Horde", rulesetId: 2, ruleset: "Normal", memberCount: 20,
  membersRead: i % 4 === 3 ? 12 : 3, averageItemLevel: 60 - i / 100, level60: 1, fetchedAt: "2026-11-09T09:00:00.000Z",
}));
vi.mock("@/lib/armory-store", async (original) => ({
  ...await original<typeof import("@/lib/armory-store")>(),
  armoryStore: () => ({
    guildDirectory: (f: { prefix: string | null; limit: number; offset: number; minRead?: number }) => counted("directory", () => {
      const min = h.minReadApplied ? f.minRead : undefined;
      const rows = all.filter((g) => (!f.prefix || g.name.toLowerCase().startsWith(f.prefix.toLowerCase())) && (min === undefined || g.membersRead >= min));
      return { rows: rows.slice(f.offset, f.offset + Math.min(f.limit, 100)), total: rows.length, ...(min === undefined ? {} : { minRead: min }) };
    }),
    searchGuilds: () => counted("directory", () => []),
  }),
}));
vi.mock("@/lib/guild-profile-store", () => ({ guildProfileStore: () => ({ recruiting: () => counted("recruiting", () => new Set()) }) }));

/** 30 guilds, each with one Lucifron kill three installs agree on, and two characters seen. */
async function world() {
  const at = "2026-10-20T20:00:00Z";
  const installs = ["w1", "w2", "w3"];
  const records = [
    ...installs.flatMap((installId) => [
      { kind: "instance_entrance", installId, eventId: `${installId}:e`, capturedAt: at, instanceMapId: 409, name: "Molten Core", instanceType: "raid", mapId: 1415, x: 30, y: 80 },
      { kind: "encounter", installId, eventId: `${installId}:l`, capturedAt: at, encounterId: 663, name: "Lucifron", instanceMapId: 409, success: true, npcIds: [12118] },
    ]),
    ...Array.from({ length: 30 }, (_, g) => installs.map((installId) => ({
      kind: "guild_kill", installId, eventId: `${installId}:${g}`, capturedAt: at, guildName: `Guild ${g}`, realm: "Forever Pioneer",
      faction: "horde", encounterId: 663, name: "Lucifron", instanceMapId: 409, difficulty: 9, size: 40,
    }))).flat(),
  ];
  h.stored = { dataAsOf: "2026-10-24T10:00:00.000Z", authority: "x", rollup: buildGuildRollup("harness", records as never, new Date("2026-10-24T10:00:00.000Z")) };
  const players = createMemoryPlayerStore(() => new Date("2026-10-24T10:00:00.000Z"));
  await players.upsert(Array.from({ length: 60 }, (_, i) => ({ name: `P${i}`, realm: "Forever Pioneer", race: "Orc", class: "SHAMAN", level: 30, guild: `Guild ${i % 30}`, seen: "2026-10-21" })));
  // Every player store method is a counted remote call.
  h.players = new Proxy(players, { get: (t, k) => typeof t[k as keyof PlayerStore] === "function"
    ? (...args: unknown[]) => counted(`players.${String(k)}`, () => (t[k as keyof PlayerStore] as (...a: unknown[]) => unknown)(...args)) : t[k as keyof PlayerStore] });
}

describe.runIf(process.env.EVERLOOT_GUILDS_HARNESS === "1")("store calls per /guilds request", () => {
  test.each([
    ["/guilds", {}, true],
    ["/guilds?q=Guild", { q: "Guild" }, true],
    ["/guilds?sort=item-level, seven-argument form missing", { sort: "item-level" }, false],
    ["/guilds?sort=item-level, form applied", { sort: "item-level" }, true],
  ] as const)("%s", async (label, search, applied) => {
    vi.stubEnv("EVERLOOT_GUILDS", "1"); vi.stubEnv("EVERLOOT_ARMORY", "1"); vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
    await world();
    h.minReadApplied = applied;
    const { default: Guilds } = await import("@/app/guilds/page");
    const runs: { calls: string[]; ms: number }[] = [];
    for (let i = 0; i < 3; i++) {
      h.calls = [];
      const t = performance.now();
      expect(renderToStaticMarkup(await Guilds({ searchParams: Promise.resolve(search) }))).toContain("<");
      runs.push({ calls: h.calls, ms: performance.now() - t });
    }
    // The first run warms imports; the mean is of the two after it.
    const warm = runs.slice(1);
    const byName = Object.entries(warm[1]!.calls.reduce<Record<string, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {}));
    console.log(`${label}: ${warm[1]!.calls.length} calls, ~${Math.round(warm.reduce((s, r) => s + r.ms, 0) / warm.length)} ms | ${byName.map(([k, n]) => `${k} ${n}`).join(", ")}`);
  }, 60_000);
});
