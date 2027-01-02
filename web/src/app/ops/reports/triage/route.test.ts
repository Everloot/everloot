import { afterEach, beforeEach, expect, test, vi } from "vitest";

const { authorize } = vi.hoisted(() => ({ authorize: vi.fn() }));
vi.mock("@/lib/ops/access", () => ({ authorizeOps: authorize }));
vi.mock("@/lib/supabase/server", () => ({ siteUrl: () => "https://everloot.app" }));

import { POST } from "./route";

const SITE = "https://everloot.app";
const ID = "0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11";
const post = (body: unknown, origin: string | null = SITE) =>
  POST(new Request(`${SITE}/ops/reports/triage`, { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) }));

let answer: unknown;
const rpc = vi.fn(async (_url: string, _init: RequestInit) => answer instanceof Response ? answer : new Response(JSON.stringify(answer)));

beforeEach(() => {
  authorize.mockReset().mockResolvedValue({ kind: "human", id: "operator" });
  answer = true;
  rpc.mockClear();
  vi.stubGlobal("fetch", rpc);
  vi.stubEnv("SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("another origin, no origin, no operator or an agent: refused before any change", async () => {
  expect((await post({ id: ID, decision: "file" }, "https://example.com")).status).toBe(403);
  expect((await post({ id: ID, decision: "file" }, null)).status).toBe(403);
  authorize.mockResolvedValueOnce(null);
  expect((await post({ id: ID, decision: "file" })).status).toBe(404);
  authorize.mockResolvedValueOnce({ kind: "agent", id: "bot" });
  expect((await post({ id: ID, decision: "file" })).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});

test("a bad id, decision or extra field is refused", async () => {
  for (const body of [{ id: "x", decision: "file" }, { id: ID, decision: "publish" }, { id: ID, decision: "file", triage: "file" }, [ID]]) {
    expect((await post(body)).status).toBe(400);
  }
  expect(rpc).not.toHaveBeenCalled();
});

test("an operator's decision goes to triage_game_report", async () => {
  const response = await post({ id: ID, decision: "dismiss" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ decision: "dismiss" });
  expect(rpc.mock.calls[0]![0]).toBe("https://db.example.test/rest/v1/rpc/triage_game_report");
  expect(JSON.parse(String(rpc.mock.calls[0]![1].body))).toEqual({ p_id: ID, p_decision: "dismiss" });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

test("a report decided before answers 409; a store failure answers 503", async () => {
  answer = false;
  expect((await post({ id: ID, decision: "file" })).status).toBe(409);
  answer = new Response("{}", { status: 500 });
  expect((await post({ id: ID, decision: "file" })).status).toBe(503);
});
