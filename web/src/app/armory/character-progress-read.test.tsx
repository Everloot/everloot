import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { armoryCharacter } from "@/lib/armory.fixture";
import { createMemoryArmoryStore, type ArmoryStore } from "@/lib/armory-store";
import { createMemoryPlayerStore } from "@/lib/player-store";

/** The character page and its Progress tab over the real loader, with only the kill storage's answer set per test. */
const state = vi.hoisted(() => ({ query: vi.fn(), store: null as unknown }));
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  // React shares cache() within one server request only; outside it, one answer per function and arguments stands in.
  const cache = <A extends unknown[], R>(fn: (...a: A) => R) => {
    const kept = new Map<string, R>();
    return (...a: A) => {
      const key = JSON.stringify(a);
      if (!kept.has(key)) kept.set(key, fn(...a));
      return kept.get(key)!;
    };
  };
  return { ...real, cache };
});
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  usePathname: () => "/armory", useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/supabase/server", () => ({ authQuery: state.query, getUser: async () => null }));
vi.mock("@/lib/armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/armory-store")>()), armoryStore: () => state.store as ArmoryStore }));
vi.mock("@/lib/player-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/player-store")>()), playerStore: () => createMemoryPlayerStore() }));
vi.mock("@/lib/instance-facts-store", () => ({ loadStoredInstanceFacts: async () => null }));

const at = "2026-11-18T01:00:00Z";
const marker = '<meta name="everloot-degraded" content="1"/>';
const UNREAD = "Dungeon and raid kills could not be read right now. Try again in a moment.";
const params = { region: "eu", slug: "velkara-duskmantle" };

beforeEach(() => {
  vi.resetModules();
  const store = createMemoryArmoryStore(() => new Date("2026-11-10T00:00:00Z"));
  store.putCharacter(armoryCharacter());
  state.store = store;
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
});
afterEach(() => vi.unstubAllEnvs());

const kills = (answer: () => unknown) => state.query.mockImplementation(async (path: string) => (path === "rpc/public_boss_kills" ? answer() : []));
const page = async () => {
  const out = renderToStaticMarkup(await (await import("./[region]/[slug]/page")).default({ params: Promise.resolve(params) }));
  const start = out.indexOf("data-armory-progression-summary");
  return { out, summary: out.slice(start, out.indexOf("</section>", start)) };
};
const tab = async () => renderToStaticMarkup(<>{await (await import("./[region]/[slug]/tab-action")).characterTab(params.region, params.slug, "progress")}</>);

test.each([
  ["storage is down", () => { throw new Error("down"); }],
  ["the answer is malformed", () => [{ ...params, kills: [{}] }]],
])("when %s, the page and the Progress tab say the kills could not be read, not that there are none", async (_why, answer) => {
  kills(answer);
  const { out, summary } = await page();
  expect(summary).toContain(UNREAD);
  expect(out).not.toContain("No public kill history");
  expect(out).not.toContain("Desktop App.");
  expect(out).toContain(marker);
  const progress = await tab();
  expect(progress).toContain(UNREAD);
  expect(progress).not.toContain("No boss kills synced yet");
  expect(progress).toMatch(/Every dungeon, raid and world boss \(\d+\)/);
});

test("a read that finds no public history says so, and does not call it a failure", async () => {
  kills(() => []);
  const { summary } = await page();
  expect(summary).toContain("No public kill history.");
  expect(summary).not.toContain(UNREAD);
  const progress = await tab();
  expect(progress).toContain("No boss kills synced yet. Kills come from the Everloot Desktop App.");
  expect(progress).not.toContain(UNREAD);
});

test("a read that brings kills shows them", async () => {
  kills(() => [{ ...params, kills: [{ instanceMapId: 33, encounterId: 2748, lastKillAt: at }] }]);
  const { out, summary } = await page();
  expect(summary).toContain("Dungeons cleared");
  expect(out).not.toContain(UNREAD);
  expect(await tab()).not.toContain(UNREAD);
});
