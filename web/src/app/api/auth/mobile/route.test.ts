import { createHash, createHmac } from "node:crypto";
import { memoryAdapter } from "better-auth/adapters/memory";
import { beforeEach, expect, it, vi } from "vitest";
import { createAuth } from "@/lib/auth/auth";
import { GET, POST } from "./route";

const useAuth = vi.hoisted(() => ({ current: null as ReturnType<typeof createAuth> | null }));
vi.mock("@/lib/auth/auth", async (actual) => ({
  ...await actual<typeof import("@/lib/auth/auth")>(),
  authV2Enabled: () => true,
  withAuth: <T>(run: (auth: NonNullable<typeof useAuth.current>) => Promise<T>) => run(useAuth.current!),
}));
vi.mock("@/lib/data-guard", () => ({ admit: async () => undefined }));

const SITE = "https://everloot.app";
const base = `${SITE}/api/auth/mobile`;
const user = {
  id: "5f0c1f0e-6b7a-4c53-9a1e-0d4f4b2f9a11", email: "fixture@example.com", name: "Thrall",
  email_verified: true, created_at: new Date("2025-01-01"), updated_at: new Date("2025-01-01"),
};
const verifier = "a".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const cookieOf = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");

beforeEach(() => {
  useAuth.current = createAuth({
    database: memoryAdapter({ users: [user], auth_session: [], auth_account: [], auth_verification: [] }),
    rateLimitStore: { consume: async () => ({ allowed: true, retryAfter: null }) },
    env: { BETTER_AUTH_SECRET: "fixture-mobile-secret-at-least-32-bytes", BETTER_AUTH_URL: SITE, NODE_ENV: "production" },
  });
});

const exchange = (code: string, verifier: string, origin = SITE) => POST(new Request(base, {
  method: "POST", headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({ code, verifier }),
}));

it("requires browser state and exchanges a proof-bound code once for a separate authenticated session", async () => {
  const context = await useAuth.current!.$context;
  const browserSession = await context.internalAdapter.createSession(user.id);
  const signature = createHmac("sha256", context.secret).update(browserSession.token).digest("base64");
  const browserCookie = `${context.authCookies.sessionToken.name}=${encodeURIComponent(`${browserSession.token}.${signature}`)}`;

  const start = await GET(new Request(`${base}?challenge=${challenge}`));
  expect(start.status).toBe(307);
  expect(start.headers.get("referrer-policy")).toBe("no-referrer");
  const bridge = new URL(start.headers.get("location")!);
  expect(bridge.pathname).toBe("/api/auth/bnet");
  const complete = new URL(bridge.searchParams.get("returnTo")!, SITE);
  expect((await GET(new Request(complete, { headers: { cookie: browserCookie } }))).status).toBe(400);

  const callback = await GET(new Request(complete, { headers: { cookie: `${browserCookie}; ${cookieOf(start)}` } }));
  const redirect = new URL(callback.headers.get("location")!);
  expect(redirect.protocol).toBe("app.everloot.ios.auth:");
  expect([...redirect.searchParams.keys()]).toEqual(["code"]);
  const code = redirect.searchParams.get("code")!;
  expect((await exchange(code, verifier, "https://not-everloot.example")).status).toBe(403);
  expect((await exchange(code, "b".repeat(43))).status).toBe(401);

  const response = await exchange(code, verifier);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.getSetCookie()[0]).toContain("HttpOnly");
  const session = await useAuth.current!.api.getSession({ headers: new Headers({ cookie: cookieOf(response) }) });
  expect(session?.user.id).toBe(user.id);
  expect(session?.session.token).not.toBe(browserSession.token);
  expect((await exchange(code, verifier)).status).toBe(401);
});
