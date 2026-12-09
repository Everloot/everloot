import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  on: vi.fn(), account: vi.fn(), exchange: vi.fn(), secret: vi.fn(), quota: vi.fn(),
}));
vi.mock("@/lib/character-inventory-store", async () => ({
  ...(await import("@/lib/character-inventory-contract")),
  inventoryOn: mocks.on,
  exchangeCharacterInventory: mocks.exchange,
}));
vi.mock("@/lib/private-sync-store", () => ({
  syncAccount: mocks.account, unavailable: () => new Response(null, { status: 503 }),
}));
vi.mock("@/lib/census-intake", () => ({ characterSecret: mocks.secret }));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { syncKey: mocks.quota } }));

import { POST } from "./route";

const identity = { name: "Alena", realm: "Azeroth", installId: "abcdef123456", characterKey: "1234abcd" };
const now = Date.now();
const grantedAt = new Date(now - 2_000).toISOString();
const bags = { location: "bags", capturedAt: new Date(now - 1_000).toISOString(), items: [] };
const req = (body: unknown) => new Request("https://everloot.app/api/me/characters/inventory", {
  method: "POST", headers: { authorization: `Bearer evl_${"0".repeat(64)}` }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.on.mockReturnValue(true);
  mocks.account.mockResolvedValue("authenticated-owner");
  mocks.secret.mockReturnValue("test-secret");
  mocks.quota.mockResolvedValue({ allowed: true });
});

describe("owner inventory from Desktop", () => {
  it("returns no grant without stock and emits no cacheable authorization response", async () => {
    mocks.exchange.mockResolvedValue({ grantedAt: null });
    const response = await POST(req(identity));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ grantedAt: null });
    expect(mocks.exchange).toHaveBeenCalledWith("authenticated-owner", identity, "test-secret");
  });

  it("accepts only bounded bag or bank counts and returns per-location receipts", async () => {
    mocks.exchange.mockResolvedValue({ grantedAt, outcomes: { bags: "stored" } });
    const response = await POST(req({ ...identity, grantedAt, locations: [bags] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ grantedAt, outcomes: { bags: "stored" } });
  });

  it("fails closed when authorization or the current grant is missing", async () => {
    mocks.account.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await POST(req(identity))).status).toBe(403);
    expect(mocks.exchange).not.toHaveBeenCalled();
    mocks.exchange.mockResolvedValue({ grantedAt: null });
    expect((await POST(req({ ...identity, grantedAt, locations: [bags] }))).status).toBe(409);
  });

  it("refuses mail and future snapshots before the database", async () => {
    expect((await POST(req({ ...identity, grantedAt, locations: [{ ...bags, location: "mail" }] }))).status).toBe(400);
    const future = new Date(now + 10 * 60_000).toISOString();
    expect((await POST(req({ ...identity, grantedAt, locations: [{ ...bags, capturedAt: future }] }))).status).toBe(400);
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
});
