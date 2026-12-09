import { afterEach, beforeEach, expect, test, vi } from "vitest";

const deps = vi.hoisted(() => ({ query: vi.fn(), character: vi.fn() }));
vi.mock("./supabase/server", async (importOriginal) => ({ ...await importOriginal<typeof import("./supabase/server")>(), authQuery: deps.query }));
vi.mock("./armory-store", () => ({ armoryStore: () => ({ character: deps.character }) }));

import { ownCharacterArmory } from "./character-armory";
import { StorageError } from "./supabase/server";

const account = "11111111-2222-4333-8444-555555555555";
const linkId = "2b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e22";
const association = { link_id: linkId, region: "eu", slug: "velkara-duskmantle", character_id: 123, owner_progress: true };
const options = { includeOwnerProgress: true } as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  deps.query.mockResolvedValue([association]);
  deps.character.mockResolvedValue({ name: "Velkara", characterId: 123 });
});
afterEach(() => vi.unstubAllEnvs());

test("fetches the extended Armory projection only for a live associated character", async () => {
  await expect(ownCharacterArmory(account, linkId, options)).resolves.toMatchObject({ character: { name: "Velkara" } });
  expect(deps.query).toHaveBeenCalledWith("rpc/armory_own_character", {
    method: "POST", body: JSON.stringify({ p_user_id: account, p_link_id: linkId }),
  });
  expect(deps.character).toHaveBeenCalledWith("eu", "velkara-duskmantle", options);
});

test("withholds extended Armory data without an active owned association", async () => {
  deps.query.mockResolvedValue([]);
  await expect(ownCharacterArmory(account, linkId, options)).resolves.toBeNull();
  expect(deps.character).not.toHaveBeenCalled();
});

test("rejects a slug replaced between the association check and the Armory read", async () => {
  deps.character.mockResolvedValue({ name: "Velkara", characterId: 456 });
  await expect(ownCharacterArmory(account, linkId, options)).resolves.toBeNull();
});

test("keeps an association without a pinned Blizzard ID on the standard DTO", async () => {
  deps.query.mockResolvedValue([{ ...association, owner_progress: false }]);
  await expect(ownCharacterArmory(account, linkId, options)).resolves.toMatchObject({ character: { name: "Velkara" } });
  expect(deps.character).toHaveBeenCalledWith("eu", "velkara-duskmantle");
});

test("keeps the standard owner preview before the extended Armory migration", async () => {
  deps.query.mockRejectedValueOnce(new StorageError(404, "PGRST202", "Missing function"));
  await expect(ownCharacterArmory(account, linkId, options)).resolves.toMatchObject({ character: { name: "Velkara" } });
  expect(deps.query).toHaveBeenLastCalledWith("rpc/armory_own_links", {
    method: "POST", body: JSON.stringify({ p_user_id: account }),
  });
  expect(deps.character).toHaveBeenCalledWith("eu", "velkara-duskmantle");
});

test("does not fall back when the extended Armory read is denied", async () => {
  deps.query.mockRejectedValueOnce(new StorageError(403, "42501", "Permission denied"));
  await expect(ownCharacterArmory(account, linkId, options)).resolves.toBeNull();
  expect(deps.query).toHaveBeenCalledTimes(1);
  expect(deps.character).not.toHaveBeenCalled();
});
