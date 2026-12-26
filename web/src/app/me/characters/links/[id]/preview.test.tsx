import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), authQuery: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getUser: auth.getUser, authQuery: auth.authQuery, siteUrl: () => "https://everloot.app" }));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); },
}));
const factNames = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/character-facts-names", () => ({ loadFactNames: factNames.load }));
const armory = vi.hoisted(() => ({ character: vi.fn() }));
vi.mock("@/lib/armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/armory-store")>()), armoryStore: () => ({ character: armory.character }) }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/game-assets")>()), loadSiteAssets: async () => null, loadItemTips: async () => new Map() }));
vi.mock("@/components/character/OwnerInventory", () => ({ OwnerInventory: () => <section aria-label="Private bags and bank" /> }));
vi.mock("@/components/character/InventoryConsent", () => ({ InventoryConsent: ({ granted }: { granted: boolean }) =>
  <button>{granted ? "Stop sync and delete website inventory" : "Enable private bag and bank sync"}</button> }));

import { armoryCharacter } from "@/lib/armory.fixture";
import Page, { dynamic, metadata } from "./page";

const USER = { id: "11111111-2222-4333-8444-555555555555", name: "Thrall#1" };
const LINK_ID = "2b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e22";
const props = (id = LINK_ID) => ({ params: Promise.resolve({ id }) });
const render = async (id = LINK_ID) => renderToStaticMarkup(await Page(props(id)));

const LINK = {
  id: LINK_ID, ruleset: "forever", name: "Thrallina", realm: "Forever Pioneer", race: "Orc", class: "SHAMAN", faction: "Horde", level: 60,
  status: "linked", last_upload_at: "2026-10-30T18:00:00+00:00", link_key: "a".repeat(64), completion_ref: "b".repeat(64),
  // Only raids is switched on for the public page.
  character_visibility: { page_public: true, show_gear: true, show_stats: false, show_talents: false, show_pvp: false, show_professions: false, show_reputations: false, show_raids: true, show_collections: false },
};
const OWN = [
  { category: "gear", consented: true, captured_at: "2026-10-31T09:00:00+00:00", data: { equipped: [{ slot: "HeadSlot", itemId: 16842, itemLevel: 66 }] } },
  { category: "stats", consented: true, captured_at: null, data: null },
  { category: "talents", consented: false, captured_at: null, data: null },
  { category: "pvp", consented: false, captured_at: null, data: null },
  { category: "professions", consented: true, captured_at: "2026-10-30T09:00:00+00:00", data: { professions: [{ name: "Mining", skillLine: null, rank: 280, maxRank: 300 }] } },
  { category: "reputations", consented: false, captured_at: null, data: null },
  { category: "raids", consented: true, captured_at: "2026-10-31T09:00:00+00:00", data: { lockouts: [{ instance: "Molten Core", difficulty: "40 Player", killed: 6, total: 10, resetAt: "2026-11-03T15:00:00.000Z" }] } },
  { category: "achievements", consented: false, captured_at: null, data: null },
];
const answer = (link: unknown[], own: unknown[] = OWN, armoryLinks: unknown[] = [], history: unknown = null) => auth.authQuery.mockImplementation(async (path: string) => {
  if (path.startsWith("character_links?")) return link;
  if (path === "rpc/own_character_facts") return own;
  if (path === "rpc/armory_own_character") return armoryLinks;
  if (path === "rpc/own_character_combat_history") return history;
  throw new Error(`unexpected ${path}`);
});

test("shows a linked owner's private history and controls, and hides entries when the link is frozen", async () => {
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  const history = { enabled: true, revision: 1, acceptAfter: null,
    entries: [
      { sourceId: "a".repeat(64), kind: "world-pvp-kill", observedAt: "2026-10-31T09:00:00Z", killingBlows: 1 },
      { sourceId: "b".repeat(64), kind: "boss", observedAt: "2026-10-31T08:00:00Z", encounterId: 14, outcome: "success", elapsedMs: 95_000 },
    ] };
  answer([LINK], OWN, [], history);
  const html = await render();
  expect(html).toMatch(/href="#combat-history"[^>]*>Combat Log<\/a>/);
  expect(html).toContain("1m 35s");
  expect(html).toContain("World PvP killing blow");
  expect(html).toContain("Pause sync");
  expect(html).toContain("Delete website history");
  auth.authQuery.mockClear();
  answer([{ ...LINK, status: "frozen" }], OWN, [], history);
  const frozen = await render();
  expect(frozen).not.toContain("World PvP killing blow");
  expect(frozen).toContain("Delete website history");
  expect(auth.authQuery.mock.calls.some(([path]) => path === "rpc/own_character_combat_history")).toBe(false);
});

beforeEach(() => {
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "1");
  auth.getUser.mockReset().mockResolvedValue(USER);
  auth.authQuery.mockReset();
  factNames.load.mockReset().mockResolvedValue({ catalog: null });
  armory.character.mockReset();
  vi.useFakeTimers({ now: new Date("2026-11-01T12:00:00Z"), toFake: ["Date"] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

test("never cached and never indexed", () => {
  expect(dynamic).toBe("force-dynamic");
  expect(metadata.robots).toEqual({ index: false, follow: false });
});

test("with the switch off it is a 404 and nothing is read", async () => {
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "");
  await expect(Page(props())).rejects.toThrow("NEXT_NOT_FOUND");
  expect(auth.getUser).not.toHaveBeenCalled();
  expect(auth.authQuery).not.toHaveBeenCalled();
});

test("signed out goes to sign in and back here; nothing is read", async () => {
  auth.getUser.mockResolvedValue(null);
  await expect(Page(props())).rejects.toThrow(/NEXT_REDIRECT .*%2Fme%2Fcharacters%2Flinks%2F/);
  expect(auth.authQuery).not.toHaveBeenCalled();
});

test("another account's link is a 404, exactly as an unknown id, and its facts are never asked for", async () => {
  answer([]);
  await expect(Page(props())).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(Page(props("not-an-id"))).rejects.toThrow("NEXT_NOT_FOUND");
  expect(auth.authQuery.mock.calls[0][0]).toContain(`user_id=eq.${USER.id}`);
  expect(auth.authQuery.mock.calls.some(([path]) => path === "rpc/own_character_facts")).toBe(false);
});

test("the owner sees every synced section, switched on or not, each kept category's sync and public state, and nothing secret", async () => {
  answer([LINK]);
  const html = await render();
  expect(html).toContain("Thrallina");
  expect(html).toContain("Only you see this preview");
  expect(html).toContain('href="#details"');
  expect(html).toContain('href="#progression"');
  expect(html).toContain("Private bags and bank");
  expect(html).toContain('data-section="raids"');
  expect(html).toContain("Molten Core");
  expect(html).toContain("6/10 encounters defeated");
  expect(html).toContain("Nov 3, 2026, 15:00 UTC");
  // Nothing synced yet: said so, never a zero.
  expect(html).toContain("Nothing synced for this yet.");
  // The settings list: sync, public and capture per kept category. Retired categories, stored until the migration, never show.
  expect(html).toContain('data-category="raids" data-sync="on" data-public="on"');
  expect(html).toContain('data-category="achievements" data-sync="off" data-public="off"');
  for (const retired of ["gear", "stats", "talents", "pvp", "professions", "reputations"]) {
    expect(html).not.toContain(`data-category="${retired}"`);
    expect(html).not.toContain(`data-section="${retired}"`);
  }
  expect(html).not.toContain("280 / 300");
  expect(html).not.toContain('data-part="armory"');
  expect(html).toContain('href="/characters/forever/forever-pioneer/thrallina"');
  expect(html).not.toMatch(/verified|owner|proven|✓/i);
  for (const secret of [USER.id, "a".repeat(64), "b".repeat(64), "Thrall#1"]) expect(html).not.toContain(secret);
});

test("shows individual saved encounters and a measured empty capture in the linked profile", async () => {
  const onyxia = { instance: "Onyxia's Lair", difficulty: "40 Player", killed: 0, total: 1, resetAt: "2026-11-03T15:00:00.000Z", bosses: [{ name: "Onyxia", killed: false }] };
  const capture = (lockouts: unknown[]) => OWN.map((row) => row.category === "raids" ? { ...row, data: { lockouts } } : row);
  answer([LINK], capture([onyxia]));
  expect(await render()).toContain("Onyxia · Remaining");
  answer([LINK], capture([]));
  expect(await render()).toContain("No active saved instances.");
});

test("shows each private equipment slot and keeps measured zero durability", async () => {
  const slots = Array.from({ length: 20 }, (_, slot) => slot === 1 ? { slot, itemId: 1234, current: 0, maximum: 35 } : { slot });
  const capture = { category: "equipment_condition", consented: true, captured_at: "2026-10-31T09:00:00Z", data: { slots } };
  answer([LINK], [...OWN, capture]);
  const html = await render();
  expect(html).toContain("0/35 durability");
  expect(html).toContain("Ammo");
  expect(html).toContain("Tabard");
  expect(html).toContain('data-category="equipment_condition" data-sync="on" data-public="off"');
});

test("the owner sees the Gold section from the addon whether show_gold is on or off", async () => {
  const gold = { category: "gold", consented: true, captured_at: "2026-10-31T09:00:00+00:00", data: { stats: { "328": 1_150_905, "329": 1077 } } };
  for (const showGold of [false, true]) {
    answer([{ ...LINK, character_visibility: { ...LINK.character_visibility, show_gold: showGold } }], [...OWN, gold]);
    const html = await render();
    expect(html).toContain(`data-category="gold" data-sync="on" data-public="${showGold ? "on" : "off"}"`);
    expect(html).toContain('data-section="gold" data-state="shown"');
    const at = html.indexOf('data-section="gold"');
    const section = html.slice(at, html.indexOf("</section>", at));
    expect(section).toContain("From your addon");
    expect(section).toContain("Total gold acquired");
    expect(section).toContain("115 gold 9 silver 5 copper");
    expect(section).toContain("1,077");
    expect(section).toContain("Not reported");
    expect(html).not.toMatch(/consistent|misconduct/i);
  }
});

test("with no gold synced the owner's preview says so, never a zero", async () => {
  answer([LINK]);
  const html = await render();
  const at = html.indexOf('data-section="gold"');
  expect(at).toBeGreaterThan(-1);
  const section = html.slice(at, html.indexOf("</section>", at));
  expect(section).toContain("Nothing synced for this yet.");
  expect(section).not.toContain("Total gold acquired");
});

test("a frozen link shows no synced section and says why", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_INVENTORY", "1");
  answer([{ ...LINK, status: "frozen" }], OWN.map((r) => ({ ...r, captured_at: null, data: null })));
  const html = await render();
  expect(html).toContain("frozen");
  expect(html).not.toContain('href="#details"');
  expect(html).not.toContain("Private bags and bank");
  expect(html).toContain("Stop sync and delete website inventory");
  expect(html).not.toContain('data-section="raids"');
  expect(html).not.toContain("Molten Core");
  expect(auth.authQuery.mock.calls.some(([path]) => path === "rpc/own_character_facts")).toBe(false);
});

test("with the armory on, a connected character shows every part of Blizzard's data, labelled and credited", async () => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const at = "2026-10-31T08:00:00.000Z";
  armory.character.mockResolvedValue(armoryCharacter({
    fetchedAt: at,
    details: { revision: 1, statistics: { asOf: at, rows: [{ label: "Intellect", value: 69, percent: false }] }, quests: { asOf: at, completed: [1, 2, 3] },
      activeQuests: { asOf: at, rows: [{ id: 17, name: "A Quest in Progress", status: "in_progress" }] }, mounts: { asOf: at, rows: [] },
      professions: { asOf: at, rows: [{ name: "Leatherworking", rank: 201, max: 225 }, { name: "Mining", rank: 150, max: 225 }] } },
  }));
  answer([LINK], OWN, [{ region: "eu", slug: "thrallina-vale", character_id: 9001, owner_progress: true }]);
  const html = await render();
  expect(armory.character).toHaveBeenCalledWith("eu", "thrallina-vale", { includeOwnerProgress: true });
  expect(html).toContain('data-part="armory"');
  expect(html).toContain("From Blizzard&#x27;s API, Oct 31, 2026");
  expect(html).toContain("Data from Blizzard Entertainment");
  expect(html).toContain(`href="/tools/professions/leatherworking?character=${LINK_ID}"`);
  expect(html).not.toContain(`href="/tools/professions/mining?character=${LINK_ID}"`);
  // Switched off publicly, still in the owner's preview.
  expect(html).toContain("Intellect");
  expect(html).toContain("Giantstalker");
  const progression = html.slice(html.indexOf('id="progression"'));
  expect(progression).toContain('aria-label="Progression read times from Blizzard"');
  expect(progression).toContain("Achievements unavailable");
  expect(progression).toContain("completed quests");
  expect(progression).toContain("Onyxia");
  expect(progression).toContain("A Quest in Progress");
  expect(progression).toContain("Collected mounts (0)");
  expect(progression).toContain("None reported in this capture.");

  answer([LINK], OWN);
  armory.character.mockClear();
  expect(await render()).not.toContain('data-part="armory"');
  expect(armory.character).not.toHaveBeenCalled();
});

test("storage failing says so on the page", async () => {
  auth.authQuery.mockRejectedValue(new Error("down"));
  const html = await render();
  expect(html).toContain("unavailable right now");
});
