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

it("leaves out a Gear Score from a total that counted unknown items as 0", async () => {
  // Issue #2184: a head of 66 and a chest with no level were stored as floor(66 / 17) = 3.
  const item = (slot: string, itemId: number, level: number | null) => ({ slot, itemId, name: slot, level, quality: "RARE", inventoryType: slot });
  reads.character.mockResolvedValue({
    region: "us", slug: "don-mofongo", name: "Don", surname: "Mofongo", itemLevel: 3, gearScore: 5, equippedItemLevel: 44, averageItemLevel: 44,
    equipment: [item("HEAD", 1, 66), item("CHEST", 2, null)], fetchedAt: "2026-12-09",
  });
  const { profile } = await (await GET(request("/armory/us/don-mofongo"))).json();
  expect(profile).toMatchObject({ itemLevel: 44, gearScore: null });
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
