import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ admit: vi.fn(), board: vi.fn() }));
vi.mock("@/lib/data-guard", () => ({ admit: mocks.admit }));
vi.mock("@/lib/armory-store", () => ({ armoryStore: () => ({ board: mocks.board }) }));

import { GET } from "./route";

const request = (params: string) => new Request(`https://everloot.app/api/players/rankings?${params}`);
const baseRow = { rank: 1, region: "eu", slug: "luma-oak", name: "Luma", surname: "Oak", level: 60, class: "Mage",
  ruleset: "PvP", value: 70, fetchedAt: "2026-12-08T12:00:00Z", lastLogin: "private lookup fixture" };

beforeEach(() => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  mocks.admit.mockReset().mockResolvedValue({ tier: "anonymous" });
  mocks.board.mockReset();
});

test("ships bounded, region-scoped standings with shared ranks and separate Blizzard credit", async () => {
  mocks.board.mockResolvedValue([baseRow, { ...baseRow, rank: 2, slug: "rio-pine" }, { ...baseRow, rank: 3, slug: "flora-pine", value: 65 }]);
  const response = await GET(request("metric=item-level&region=eu"));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("x-robots-tag")).toBe("noindex");
  expect(mocks.board).toHaveBeenCalledWith("item_level", "eu", null, 50);
  const body = await response.json();
  expect(body).toMatchObject({ metric: "item-level", region: "eu", armory: { credit: "Data from Blizzard Entertainment", note: expect.stringContaining("worked out by Everloot from the worn items, not sent by Blizzard") } });
  expect(body.armory.rows.map((row: { rank: number }) => row.rank)).toEqual([1, 1, 3]);
  expect(body.armory.rows[0]).toEqual({ rank: 1, name: "Luma Oak", href: "/armory/eu/luma-oak", value: 70,
    meta: "Level 60 Mage · EU PvP", fetchedAt: "2026-12-08T12:00:00Z" });
});

test("rejects invalid filters and never reads the board for a rate-limited request", async () => {
  expect((await GET(request("metric=bogus&region=eu"))).status).toBe(400);
  expect((await GET(request("metric=gear-score&region=all"))).status).toBe(400);
  mocks.admit.mockResolvedValue(new Response(null, { status: 429 }));
  expect((await GET(request("metric=gear-score&region=us"))).status).toBe(429);
  expect(mocks.board).not.toHaveBeenCalled();
});

test("distinguishes an unavailable or disabled Armory from an empty board", async () => {
  mocks.board.mockRejectedValueOnce(new Error("storage down"));
  expect((await GET(request("metric=gear-score&region=us"))).status).toBe(503);
  mocks.board.mockResolvedValueOnce([]);
  expect(await (await GET(request("metric=gear-score&region=us"))).json()).toMatchObject({ armory: { rows: [] } });
  vi.stubEnv("EVERLOOT_ARMORY", "0");
  expect((await GET(request("metric=gear-score&region=us"))).status).toBe(404);
});
