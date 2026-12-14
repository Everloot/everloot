import { beforeEach, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({ linkSession: vi.fn(), ownSyncedLink: vi.fn(), ownCharacterFacts: vi.fn(), ownCharacterArmory: vi.fn() }));
vi.mock("@/lib/character-links-store", () => ({
  fail: (status: number) => Response.json({}, { status }),
  unavailable: () => Response.json({}, { status: 503 }),
  NO_STORE: { "Cache-Control": "private, no-store" },
  linkSession: reads.linkSession,
}));
vi.mock("@/lib/character-armory", () => ({ ownCharacterArmory: reads.ownCharacterArmory }));
vi.mock("@/lib/private-sync-store", () => ({ ownSyncedLink: reads.ownSyncedLink, ownCharacterFacts: reads.ownCharacterFacts }));
vi.mock("@/lib/private-sync", () => ({ privateSyncOn: () => true }));

import { GET } from "./route";

const id = "00000000-0000-4000-8000-000000000002";
const account = "00000000-0000-4000-8000-000000000001";
const get = () => GET(new Request(`https://everloot.app/api/me/characters/links/${id}/overview`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  reads.linkSession.mockResolvedValue(account);
});

it("does not read captures for an absent session, another account's link, or a frozen link", async () => {
  reads.linkSession.mockResolvedValueOnce(new Response(null, { status: 401 }));
  expect((await get()).status).toBe(401);
  reads.ownSyncedLink.mockResolvedValueOnce(null);
  expect((await get()).status).toBe(404);
  reads.ownSyncedLink.mockResolvedValueOnce({ status: "frozen" });
  expect(await (await get()).json()).toEqual({ id, gold: null, raids: null });
  expect(reads.ownSyncedLink).toHaveBeenCalledWith(account, id);
  expect(reads.ownCharacterFacts).not.toHaveBeenCalled();
  expect(reads.ownCharacterArmory).not.toHaveBeenCalled();
});

it("returns consented known stats, omitting values outside the agreed contract", async () => {
  reads.ownSyncedLink.mockResolvedValue({ status: "linked" });
  reads.ownCharacterFacts.mockResolvedValue([
    { consented: true, fact: { category: "gold", capturedAt: "2026-12-09T01:23:00Z", data: { stats: { "328": 120000, "456": 30000 } } } },
    { consented: false, fact: { category: "raids", capturedAt: "2026-12-09T01:23:00Z", data: { lockouts: [] } } },
  ]);
  const professions = { asOf: "2026-12-09", rows: [{ name: "Mining", rank: 210, max: 300 }] };
  reads.ownCharacterArmory.mockResolvedValue({ character: { details: { professions } } });
  const response = await get();
  expect(reads.ownCharacterArmory).toHaveBeenCalledWith(account, id);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ id, professions, raids: null, gold: {
    asOf: "2026-12-09", rows: [{ id: "328", label: "Total gold acquired", money: true, value: 120000 }],
  } });
});
