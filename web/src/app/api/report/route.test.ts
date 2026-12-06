import { beforeEach, expect, test, vi } from "vitest";

const deps = vi.hoisted(() => ({ form: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { form: deps.form } }));

import { POST } from "./route";
import { readReport, storePlayerReport, turnstileOk } from "@/lib/player-reports";

const WHAT = "The Profit button is missing on the Alchemy window since the update.";
const body = (extra: Record<string, unknown> = {}) => ({ area: "addon", tool: "everloot-window", what: WHAT, steps: "Open Alchemy", statusBlock: "Everloot 0.3.38\r\n  options: ready", page: "", email: "", ...extra });
const post = (b: unknown) => POST(new Request("https://everloot.app/api/report", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "Test" }, body: JSON.stringify(b) }));

beforeEach(() => {
  vi.unstubAllEnvs();
  deps.form.mockReset().mockResolvedValue({ allowed: true, retryAfter: 0 });
  deps.fetch.mockReset();
});

test("the quota is asked before the body is read, and a denied address is 429", async () => {
  deps.form.mockResolvedValue({ allowed: false, retryAfter: 90 });
  const response = await post(body());
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("90");
});

test("a filled honeypot is answered as stored and keeps nothing", async () => {
  const response = await post(body({ website: "http://spam.example" }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, stored: false });
});

test("a short description, an unknown tool and a bad email are refused with the reason", async () => {
  expect((await post(body({ what: "it broke" }))).status).toBe(422);
  expect((await post(body({ tool: "warp-drive" }))).status).toBe(400);
  expect((await post(body({ area: "phone" }))).status).toBe(400);
  const bad = await post(body({ email: "not an email" }));
  expect(bad.status).toBe(422);
  expect((await bad.json()).error).toMatch(/email/);
});

test("without Supabase outside production the report is accepted as unconfigured", async () => {
  const response = await post(body());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, stored: false });
});

test("readReport trims, lowercases the email, keeps a missing email null and normalises the block's line ends", () => {
  const read = readReport(body({ email: " Player@Example.com ", what: `  ${WHAT}  ` }));
  expect(read.ok).toBe(true);
  if (!read.ok) return;
  expect(read.report).toEqual({ area: "addon", tool: "everloot-window", what: WHAT, steps: "Open Alchemy", statusBlock: "Everloot 0.3.38\n  options: ready", page: "", email: "player@example.com" });
  const none = readReport(body());
  expect(none.ok && none.report.email).toBeNull();
  expect(readReport(body({ area: "data", tool: "something-else", page: "https://everloot.app/database/items/1" })).ok).toBe(true);
});

test("the store calls submit_player_report with the fields, a hashed address and never the raw address", async () => {
  const env = { SUPABASE_URL: "https://db.example/", SUPABASE_SERVICE_ROLE_KEY: "service" };
  deps.fetch.mockResolvedValue(new Response("\"id\"", { status: 200 }));
  const read = readReport(body({ email: "player@example.com" }));
  if (!read.ok) throw new Error(read.error);
  const req = new Request("https://everloot.app/api/report", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "Test UA" } });
  expect(await storePlayerReport(read.report, req, env, deps.fetch)).toBe("stored");
  const [url, init] = deps.fetch.mock.calls[0]!;
  expect(url).toBe("https://db.example/rest/v1/rpc/submit_player_report");
  const sent = JSON.parse((init as RequestInit).body as string);
  expect(sent).toMatchObject({ p_area: "addon", p_tool: "everloot-window", p_what: WHAT, p_steps: "Open Alchemy", p_page: "", p_email: "player@example.com", p_user_agent: "Test UA" });
  expect(sent.p_ip_hash).toMatch(/^[0-9a-f]{32}$/);
  expect(JSON.stringify(sent)).not.toContain("203.0.113.9");
  deps.fetch.mockResolvedValue(new Response("{}", { status: 400 }));
  expect(await storePlayerReport(read.report, req, env, deps.fetch)).toBe("refused");
  deps.fetch.mockRejectedValue(new Error("down"));
  expect(await storePlayerReport(read.report, req, env, deps.fetch)).toBe("failed");
});

test("Turnstile is checked only when the secret is set", async () => {
  expect(await turnstileOk(undefined, {}, deps.fetch)).toBe(true);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(await turnstileOk(undefined, { TURNSTILE_SECRET_KEY: "s" }, deps.fetch)).toBe(false);
  deps.fetch.mockResolvedValue(new Response(JSON.stringify({ success: true })));
  expect(await turnstileOk("token", { TURNSTILE_SECRET_KEY: "s" }, deps.fetch)).toBe(true);
  deps.fetch.mockResolvedValue(new Response(JSON.stringify({ success: false })));
  expect(await turnstileOk("token", { TURNSTILE_SECRET_KEY: "s" }, deps.fetch)).toBe(false);
});
