import { beforeEach, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({
  character: vi.fn(), admit: vi.fn(), characterParts: vi.fn(), progression: vi.fn(),
}));
vi.mock("@/lib/data-guard", () => ({ admit: reads.admit }));
vi.mock("@/lib/armory-store", () => ({ armoryStore: () => ({ character: reads.character }) }));
vi.mock("@/lib/progression", () => ({ loadCharacterProgression: reads.progression }));
vi.mock("@/app/characters/[ruleset]/[realm]/[name]/character-view", () => ({ characterParts: reads.characterParts }));
vi.mock("@/lib/boss-kill-sync", () => ({ bossKillSyncOn: () => true }));
vi.mock("@/lib/armory", async (actual) => ({ ...await actual<typeof import("@/lib/armory")>(), armoryOn: () => true }));

import { GET } from "./route";

const request = (path: string) => new Request(`https://everloot.app/api/players/profile?${new URLSearchParams({ path })}`);

beforeEach(() => {
  vi.resetAllMocks();
  reads.admit.mockResolvedValue(undefined);
  reads.progression.mockResolvedValue({ dungeons: { synced: false, summary: null, instances: [] } });
});

it("uses the visible public Armory record and exposes only selected fields", async () => {
  reads.character.mockResolvedValue({
    region: "us", slug: "don-mofongo", name: "Don", surname: "Mofongo", level: 48, race: "Orc", class: "Warrior",
    ruleset: "PvP", faction: "Horde", equippedItemLevel: 44, equipment: [], fetchedAt: "2026-12-09", characterId: 42,
    details: { professions: { asOf: "2026-12-09", rows: [{ name: "Mining", rank: 210, max: 300 }] } },
  });
  const response = await GET(request("/armory/us/don-mofongo"));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const { profile } = await response.json();
  expect(profile).toMatchObject({ name: "Don Mofongo", source: "armory", professions: { rows: [{ name: "Mining", rank: 210 }] } });
  expect(profile).not.toHaveProperty("characterId");
  expect(profile).not.toHaveProperty("details");
});

it("leaves out a Gear Score the worn items prove wrong, and keeps one they cannot", async () => {
  // Issue #2184: a head and chest of 66 beside a Gear Score kept from a read that knew the head alone.
  const item = (slot: string, itemId: number, level: number | null) => ({ slot, itemId, name: slot, level, quality: "RARE", inventoryType: slot });
  reads.character.mockResolvedValue({
    region: "us", slug: "don-mofongo", name: "Don", surname: "Mofongo", itemLevel: 7, gearScore: 8, equippedItemLevel: 44, averageItemLevel: 44,
    equipment: [item("HEAD", 1, 66), item("CHEST", 2, 66)], fetchedAt: "2026-12-09",
  });
  const { profile } = await (await GET(request("/armory/us/don-mofongo"))).json();
  expect(profile).toMatchObject({ itemLevel: 44, gearScore: null });
  // With the chest's level unknown the same number may be right for a chest of level 28 or so: it stays.
  reads.character.mockResolvedValue({
    region: "us", slug: "don-mofongo", name: "Don", surname: "Mofongo", itemLevel: 7, gearScore: 8, equippedItemLevel: 44, averageItemLevel: 44,
    equipment: [item("HEAD", 1, 66), item("CHEST", 2, null)], fetchedAt: "2026-12-09",
  });
  expect((await (await GET(request("/armory/us/don-mofongo"))).json()).profile).toMatchObject({ itemLevel: 44, gearScore: 8 });
});

it("leaves out an item level that came from the game files, and says what the Gear Score counts", async () => {
  const item = (slot: string, itemId: number, over = {}) => ({ slot, itemId, name: slot, level: 64, quality: "RARE", inventoryType: slot, ...over });
  reads.character.mockResolvedValue({
    region: "us", slug: "don-mofongo", name: "Don", surname: "Mofongo", itemLevel: 7, gearScore: 11, equippedItemLevel: 44, averageItemLevel: 44,
    equipment: [item("HEAD", 1, { levelFromFiles: true }), item("CHEST", 2)], fetchedAt: "2026-12-09",
  });
  const { profile } = await (await GET(request("/armory/us/don-mofongo"))).json();
  expect(profile.equipment).toEqual([{ slot: "HEAD", itemId: 1, name: "HEAD", level: null }, { slot: "CHEST", itemId: 2, name: "CHEST", level: 64 }]);
  expect(profile.gearNote ?? null).toBe(profile.gearScore === null ? null : "gearScore is worked out by Everloot, not sent by Blizzard. It counts item levels from the game files, which are left out here.");
  expect(profile.gearScore).toBe(11);
});

it("leaves missing or hidden records out without reading progression", async () => {
  reads.character.mockResolvedValue(null);
  expect((await GET(request("/armory/eu/don-mofongo"))).status).toBe(404);
  expect(reads.progression).not.toHaveBeenCalled();
});

it("uses the public addon sighting and rejects arbitrary URLs", async () => {
  reads.characterParts.mockResolvedValue({ showcase: null, seen: { name: "Don", realm: "Forever Realm", race: "Orc", class: "Warrior", level: 48, lastSeen: "2026-12-09" } });
  expect((await (await GET(request("/characters/forever/forever-realm/don"))).json()).profile)
    .toMatchObject({ name: "Don", source: "sighting", asOf: "2026-12-09" });
  expect((await GET(request("https://example.com/armory/us/don-mofongo"))).status).toBe(400);
  expect(reads.characterParts).toHaveBeenCalledTimes(1);
});
