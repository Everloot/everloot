import { afterEach, beforeEach, expect, test, vi } from "vitest";

const deps = vi.hoisted(() => ({ link: vi.fn(), armory: vi.fn(), facts: vi.fn(), bosses: vi.fn(), names: vi.fn() }));
vi.mock("./private-sync-store", () => ({ ownSyncedLink: deps.link, ownCharacterFacts: deps.facts }));
vi.mock("./character-armory", () => ({ ownCharacterArmory: deps.armory }));
vi.mock("./boss-kill-sync-store", () => ({ ownBossKills: deps.bosses }));
vi.mock("./character-facts-names", () => ({ loadFactNames: deps.names }));

import { armoryCharacter } from "./armory.fixture";
import { loadOwnerCharacterDetails } from "./owner-character-details";

const account = "11111111-2222-4333-8444-555555555555";
const linkId = "2b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e22";
const capturedAt = "2026-10-31T08:00:00.000Z";
const identity = {
  name: "Thrallina", realm: "Forever Pioneer", ruleset: "forever", race: "Orc", class: "SHAMAN", faction: "Horde", level: 60,
  lastUploadAt: capturedAt, status: "linked", completion_ref: "hidden-link-reference",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "1");
  deps.link.mockResolvedValue(identity);
  deps.armory.mockResolvedValue(null);
  deps.facts.mockResolvedValue([]);
  deps.bosses.mockResolvedValue(null);
  deps.names.mockResolvedValue({ catalog: null });
  vi.useFakeTimers({ now: new Date("2026-11-01T12:00:00Z"), toFake: ["Date"] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

test.each([null, { ...identity, status: "frozen" }])("requires a live link before reading any character details (%j)", async (link) => {
  deps.link.mockResolvedValue(link);
  await expect(loadOwnerCharacterDetails(account, linkId)).resolves.toBeNull();
  expect(deps.link).toHaveBeenCalledWith(account, linkId);
  expect(deps.armory).not.toHaveBeenCalled();
  expect(deps.facts).not.toHaveBeenCalled();
  expect(deps.bosses).not.toHaveBeenCalled();
});

test("does not read the character when private sync is disabled", async () => {
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "");
  await expect(loadOwnerCharacterDetails(account, linkId)).resolves.toBeNull();
  expect(deps.link).not.toHaveBeenCalled();
});

test("keeps Armory and addon progression separate, with capture times and allowlisted values", async () => {
  deps.armory.mockResolvedValue({ character: armoryCharacter({
    fetchedAt: capturedAt,
    details: { revision: 1, quests: { asOf: capturedAt, completed: [12, 43] },
      activeQuests: { asOf: capturedAt, rows: [{ id: 21, status: "in_progress" }] }, mounts: { asOf: capturedAt, rows: [] } },
  }) });
  deps.facts.mockResolvedValue([{ category: "raids", consented: true, fact: {
    category: "raids", capturedAt, sourceRef: "hidden-sync-source",
    data: { lockouts: [
      { instance: "Molten Core", difficulty: null, killed: 6, total: 10, resetAt: "2026-11-03T15:00:00.000Z" },
      { instance: "Onyxia's Lair", instanceId: 249, difficulty: "40 Player", difficultyId: 9, killed: 0, total: 1,
        resetAt: "2026-11-03T16:00:00.000Z", bosses: [{ name: "Onyxia", killed: false, internal: "unselected" }] },
      { instance: "Expired raid", difficulty: null, killed: 2, total: 10, resetAt: "2026-10-30T15:00:00.000Z" },
    ] },
  } }]);
  const result = await loadOwnerCharacterDetails(account, linkId);
  expect(deps.armory).toHaveBeenCalledWith(account, linkId, { includeOwnerProgress: true });
  expect(result?.character).toMatchObject({ id: linkId, name: "Thrallina" });
  expect(result?.progression.armory).toMatchObject({ source: "blizzard", quests: { asOf: capturedAt, completed: [12, 43] } });
  expect(result?.progression.armory?.activeQuests).toEqual({ asOf: capturedAt, rows: [{ id: 21, status: "in_progress" }] });
  expect(result?.progression.armory?.mounts).toEqual({ asOf: capturedAt, rows: [] });
  expect(result?.progression.lockouts).toMatchObject({ source: "addon", capturedAt, lockouts: [{ instance: "Molten Core" }, { instance: "Onyxia's Lair" }] });
  expect(result?.progression.lockouts?.lockouts[0]?.resetAt).toBe("2026-11-03T15:00:00.000Z");
  expect(result?.progression.lockouts?.lockouts[1]).toMatchObject({ instanceId: 249, difficultyId: 9, bosses: [{ name: "Onyxia", killed: false }] });
  expect(result?.progression.scores).toMatchObject({
    dungeons: null, quests: { reportedCompleted: 2 }, lockouts: { active: 2, encountersRemaining: 5 }, performance: null,
  });
  const serialized = JSON.stringify(result);
  for (const privateValue of ["hidden-link-reference", "hidden-sync-source", "Expired raid", "unselected", account]) {
    expect(serialized).not.toContain(privateValue);
  }
});

test("distinguishes absent progression from a captured empty lockout list", async () => {
  const missing = await loadOwnerCharacterDetails(account, linkId);
  expect(missing?.progression.lockouts).toBeNull();
  deps.facts.mockResolvedValue([{ category: "raids", consented: true, fact: {
    category: "raids", capturedAt, data: { lockouts: [] },
  } }]);
  const empty = await loadOwnerCharacterDetails(account, linkId);
  expect(empty?.progression.lockouts).toEqual({ source: "addon", capturedAt, lockouts: [] });
});

test("projects condition separately from Blizzard equipment with all slots, but only under active consent", async () => {
  const slots = Array.from({ length: 20 }, (_, slot) => slot === 1 ? { slot, itemId: 1234, current: 0, maximum: 35, link: "private hyperlink" } : { slot });
  const fact = { category: "equipment_condition", capturedAt, data: { slots } };
  deps.facts.mockResolvedValue([{ category: "equipment_condition", consented: false, fact }]);
  expect((await loadOwnerCharacterDetails(account, linkId))?.details.equipmentCondition).toBeNull();
  deps.facts.mockResolvedValue([{ category: "equipment_condition", consented: true, fact }]);
  const capture = (await loadOwnerCharacterDetails(account, linkId))?.details.equipmentCondition;
  expect(capture?.slots).toHaveLength(20);
  expect(capture?.slots[0]).toEqual({ slot: 0 });
  expect(capture?.slots[1]).toEqual({ slot: 1, itemId: 1234, current: 0, maximum: 35 });
});

test("leaves attunement completion unknown before a quest capture", async () => {
  deps.armory.mockResolvedValue({ character: armoryCharacter({ fetchedAt: capturedAt }) });
  const result = await loadOwnerCharacterDetails(account, linkId);
  const onyxia = result?.progression.armory?.attunements?.find(({ id }) => id === "onyxia");
  expect(onyxia).toMatchObject({ capturedAt: null, complete: null });
});

test("leaves a missing attunement unknown when the quest capture reaches its storage cap", async () => {
  deps.armory.mockResolvedValue({ character: armoryCharacter({
    fetchedAt: capturedAt,
    details: { revision: 1, quests: { asOf: capturedAt, completed: Array.from({ length: 3_000 }, (_, i) => 10_000 + i) } },
  }) });
  const result = await loadOwnerCharacterDetails(account, linkId);
  const onyxia = result?.progression.armory?.attunements?.find(({ id }) => id === "onyxia");
  expect(onyxia).toMatchObject({ capturedAt, complete: null, maybeTruncated: true });
});
