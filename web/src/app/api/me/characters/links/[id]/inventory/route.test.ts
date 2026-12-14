import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ on: vi.fn(), account: vi.fn(), change: vi.fn() }));
vi.mock("@/lib/character-inventory-store", () => ({
  inventoryOn: mocks.on, changeInventoryConsent: mocks.change,
}));
vi.mock("@/lib/character-links-store", async (load) => ({
  ...(await load<typeof import("@/lib/character-links-store")>()), linkAccount: mocks.account,
}));

import { POST } from "./route";

const id = "10000000-0000-4000-8000-000000000001";
const req = (granted: boolean) => new Request(`https://everloot.app/api/me/characters/links/${id}/inventory`, {
  method: "POST", headers: { origin: "https://everloot.app" }, body: JSON.stringify({ granted }),
});
const params = { params: Promise.resolve({ id }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.on.mockReturnValue(true);
  mocks.account.mockResolvedValue("signed-in-holder");
  mocks.change.mockResolvedValue("done");
});

it("only uses the signed-in account to change the selected link and does not cache the answer", async () => {
  const request = req(false);
  const response = await POST(request, params);
  expect(mocks.account).toHaveBeenCalledWith(request, false);
  expect(mocks.change).toHaveBeenCalledWith("signed-in-holder", id, false);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ granted: false });
});

it("leaves the grant untouched when session or origin is denied and hides a wrong link", async () => {
  mocks.account.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect((await POST(req(true), params)).status).toBe(403);
  expect(mocks.change).not.toHaveBeenCalled();
  mocks.change.mockResolvedValueOnce("not_found");
  expect((await POST(req(true), params)).status).toBe(404);
  mocks.change.mockResolvedValueOnce("frozen");
  expect((await POST(req(true), params)).status).toBe(409);
});
