import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import bossCreatures from "../curated/boss-creatures.json";
import { BOSS_CANDIDATES } from "../src/instances.js";

const clientEncounters = JSON.parse(readFileSync(join(__dirname, "../../web/src/data/game-data/client-encounters.json"), "utf8")) as {
  instances: Record<string, { id: number; name: string }[]>;
};
const inClient = new Set(Object.entries(clientEncounters.instances).flatMap(([map, list]) => list.map((e) => `${map}|${e.id}`)));

test("every encounter in the candidate list is in the game files' encounters, once, with positive creature ids and a source", () => {
  const seen = new Set<string>();
  for (const e of bossCreatures.encounters) {
    const key = `${e.instanceMapId}|${e.encounterId}`;
    expect(inClient.has(key), key).toBe(true);
    expect(seen.has(key), key).toBe(false);
    seen.add(key);
    expect(e.npcIds.length, key).toBeGreaterThan(0);
    for (const id of e.npcIds) expect(Number.isInteger(id) && id > 0, `${key} ${id}`).toBe(true);
    // A source names the file at a fixed commit.
    expect(e.source, key).toMatch(/https:\/\/github\.com\/DeadlyBossMods\/[\w-]+\/blob\/[0-9a-f]{40}\//);
  }
  expect(BOSS_CANDIDATES.size).toBe(bossCreatures.encounters.length);
});

test("the list cannot shrink without this count changing, and keeps the bosses the readback relies on", () => {
  expect(bossCreatures.encounters.length).toBe(235);
  expect(BOSS_CANDIDATES.get("249|1084")).toEqual([10184]); // Onyxia
  expect(BOSS_CANDIDATES.get("389|2732")).toEqual([11517]); // Oggleflint, Ragefire Chasm
  expect(BOSS_CANDIDATES.get("36|2747")).toEqual([639]); // Edwin VanCleef, Deadmines
  expect(BOSS_CANDIDATES.get("43|592")).toEqual([3654]); // Mutanus the Devourer, Wailing Caverns
  // Each classic dungeon and raid in the brief has at least one listed boss.
  for (const map of [36, 43, 33, 389, 48, 34, 90, 47, 189, 129, 70, 209, 349, 109, 230, 229, 289, 329, 429, 409, 469, 309, 509, 531, 533, 249]) {
    expect(bossCreatures.encounters.some((e) => e.instanceMapId === map), String(map)).toBe(true);
  }
});
