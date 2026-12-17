import { createHash, createHmac } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GET as authorizationMetadata } from "@/app/.well-known/oauth-authorization-server/api/assistant-oauth/route";
import { GET as resourceMetadata } from "@/app/.well-known/oauth-protected-resource/mcp/character/route";
import { GET as authorize } from "@/app/api/assistant-oauth/authorize/route";
import { POST as consent } from "@/app/api/assistant-oauth/consent/route";
import { POST as disconnect } from "@/app/api/assistant-oauth/disconnect/route";
import { POST as register } from "@/app/api/assistant-oauth/register/route";
import { POST as revoke } from "@/app/api/assistant-oauth/revoke/route";
import { POST as token } from "@/app/api/assistant-oauth/token/route";
import { POST as mcp } from "@/app/mcp/character/route";
import AuthorizationScreen from "@/app/account/assistant/authorize/page";
import ConnectionsScreen from "@/app/account/assistant/page";

const fixture = vi.hoisted(() => ({
  user: null as { id: string; name: string } | null,
  cookies: new Map<string, string>(),
  account: { id: "00000000-0000-4000-8000-00000000aa11", name: "Ilyra" },
  other: { id: "00000000-0000-4000-8000-00000000aa12", name: "Sanna" },
}));
vi.mock("./supabase/server", async (original) => ({
  ...await original<typeof import("./supabase/server")>(), getUser: async () => fixture.user,
}));
vi.mock("./intake-quota", () => ({
  intakeQuota: { mcp: async () => ({ allowed: true }), form: async () => ({ allowed: true }) },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => ({ name, value: fixture.cookies.get(name) }) }),
}));

const site = "https://everloot.app";
const issuer = `${site}/api/assistant-oauth`;
const resource = `${site}/mcp/character`;
const link = "30000000-0000-4000-8000-00000000aa11";
const otherLink = "30000000-0000-4000-8000-00000000aa12";
const chatgpt = "https://chatgpt.com/connector_platform_oauth_redirect";
const claude = "https://claude.ai/api/mcp/auth_callback";
const jsonPost = (url: string, body: object, headers: Record<string, string> = {}) => new Request(url, {
  method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
});
const postForm = (action: string, data: Record<string, string>, headers: Record<string, string> = {}) =>
  new Request(`${issuer}/${action}`, { method: "POST", headers, body: new URLSearchParams(data) });
const call = (method: string, params: object = {}, bearer?: string) => mcp(jsonPost(resource, {
  jsonrpc: "2.0", id: 1, method, params,
}, { accept: "application/json, text/event-stream", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }));

beforeEach(() => {
  fixture.user = null;
  fixture.cookies.clear();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "1");
  vi.stubEnv("EVERLOOT_CHARACTER_INVENTORY", "1");
  vi.stubEnv("EVERLOOT_ASSISTANT_OAUTH", "1");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("the private endpoint challenges with resource-specific discovery and stays off without its flag", async () => {
  const denied = await call("tools/list");
  expect(denied.status).toBe(401);
  expect(denied.headers.get("WWW-Authenticate")).toBe(
    `Bearer resource_metadata="${site}/.well-known/oauth-protected-resource/mcp/character", scope="read:stock"`);
  expect(await resourceMetadata().json()).toMatchObject({ resource, authorization_servers: [issuer] });
  expect(await authorizationMetadata().json()).toMatchObject({
    issuer, authorization_endpoint: `${issuer}/authorize`, registration_endpoint: `${issuer}/register`,
    code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true,
  });
  expect((await call("tools/list", {}, "evl_" + "a".repeat(64))).status).toBe(401);
  vi.stubEnv("EVERLOOT_ASSISTANT_OAUTH", "");
  expect((await call("tools/list")).status).toBe(404);
  expect(resourceMetadata().status).toBe(404);
});

test("registration refuses untrusted callbacks and approvals require the Everloot origin", async () => {
  for (const callback of [`${chatgpt}?return=https://example.test`, "https://claude.ai.example.test/api/mcp/auth_callback"]) {
    const result = await register(jsonPost(`${issuer}/register`, { redirect_uris: [callback] }));
    expect(result.status).toBe(400);
    expect(await result.json()).toEqual({ error: "invalid_redirect_uri" });
  }
  expect((await consent(postForm("consent", { decision: "allow" }, { origin: "https://example.test" }))).status).toBe(403);
});

// Optional real PostgREST test on a disposable local DB seeded with the two identities above.
// See docs/assistant-connections.md for the fixture and service requirements.
const testRest = process.env.ASSISTANT_OAUTH_TEST_REST;
describe.skipIf(!testRest)("assistant clients through PostgREST", () => {
  beforeEach(() => {
    const base = new URL(testRest!);
    if (base.protocol !== "http:" || base.hostname !== "127.0.0.1") throw new Error("Use a disposable local PostgREST instance");
    const secret = "everloot-test-only-postgrest-signing-key";
    const head = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const claim = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
    const signed = `${head}.${claim}`;
    vi.stubEnv("SUPABASE_URL", base.origin);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", `${signed}.${createHmac("sha256", secret).update(signed).digest("base64url")}`);
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      const request = new URL(url);
      if (request.origin !== base.origin || !request.pathname.startsWith("/rest/v1/")) throw new Error("Only the local PostgREST fixture may be fetched");
      request.pathname = request.pathname.slice("/rest/v1".length);
      return send(request, init);
    });
  });

  test.each([
    { name: "ChatGPT", callback: chatgpt, auth: "client_secret_post" },
    { name: "Claude", callback: claude, auth: "none" },
    { name: "ChatGPT with HTTP Basic", callback: chatgpt, auth: "client_secret_basic" },
  ])("$name can approve, read one item, refresh, and disconnect", async ({ callback, auth }) => {
    const registered = await register(jsonPost(`${issuer}/register`, { redirect_uris: [callback], token_endpoint_auth_method: auth }));
    expect(registered.status).toBe(201);
    const { client_id, client_secret } = await registered.json();
    const credentials = auth === "client_secret_basic" ? {} : { client_id, ...(client_secret ? { client_secret } : {}) };
    const tokenHeaders = auth === "client_secret_basic"
      ? { Authorization: `Basic ${Buffer.from(`${client_id}:${client_secret}`).toString("base64")}` } : undefined;
    const verifier = "v".repeat(43), challenge = createHash("sha256").update(verifier).digest("base64url");
    const query = new URLSearchParams({
      client_id, redirect_uri: callback, response_type: "code", code_challenge: challenge, code_challenge_method: "S256",
      resource, scope: "read:stock offline_access", state: "platform-state/1",
    });
    const start = await authorize(new Request(`${issuer}/authorize?${query}`));
    expect(start.status).toBe(303);
    const screen = new URL(start.headers.get("Location")!);
    expect(screen.origin + screen.pathname).toBe(`${site}/account/assistant/authorize`);
    expect([...screen.searchParams.keys()]).toEqual(["flow"]);
    const setCookie = start.headers.get("Set-Cookie")!;
    expect(setCookie).toMatch(/^__Host-everloot_assistant_.*; HttpOnly; SameSite=Lax; .*; Secure$/);
    const cookie = setCookie.split(";")[0];
    const separator = cookie.indexOf("=");
    fixture.cookies.set(cookie.slice(0, separator), cookie.slice(separator + 1));
    const headers = { origin: site, cookie };
    const fields = { ...Object.fromEntries(screen.searchParams), account: fixture.account.id, decision: "allow", link };
    expect((await consent(postForm("consent", fields, { origin: site }))).status).toBe(400);
    expect((await consent(postForm("consent", fields, headers))).status).toBe(401);
    fixture.user = fixture.other;
    expect((await consent(postForm("consent", fields, headers))).status).toBe(401);
    fixture.user = fixture.account;
    const approvalScreen = renderToStaticMarkup(await AuthorizationScreen({ searchParams: Promise.resolve(Object.fromEntries(screen.searchParams)) }));
    expect(approvalScreen).toContain(`value="${link}"`);
    expect(approvalScreen).not.toContain(otherLink);
    const denied = await consent(postForm("consent", { ...fields, link: otherLink }, headers));
    expect(new URL(denied.headers.get("Location")!).searchParams.get("error")).toBe("access_denied");
    const approved = await consent(postForm("consent", fields, headers));
    expect(approved.status).toBe(303);
    const returned = new URL(approved.headers.get("Location")!);
    expect(returned.origin + returned.pathname).toBe(callback);
    expect(returned.searchParams.get("iss")).toBe(issuer);
    expect(returned.searchParams.get("state")).toBe("platform-state/1");
    const trade = { ...credentials, code: returned.searchParams.get("code")!, code_verifier: verifier,
      grant_type: "authorization_code", resource, redirect_uri: callback };
    expect(await (await token(postForm("token", { ...trade, resource: `${site}/mcp/public` }, tokenHeaders))).json()).toEqual({ error: "invalid_target" });
    expect(await (await token(postForm("token", { ...trade, code_verifier: "x".repeat(43) }, tokenHeaders))).json()).toEqual({ error: "invalid_grant" });
    const exchanged = await token(postForm("token", trade, tokenHeaders));
    expect(exchanged.status).toBe(200);
    const first = await exchanged.json();
    expect(first.expires_in).toBe(3600);
    expect((await token(postForm("token", trade, tokenHeaders))).status).toBe(400);
    expect(await (await call("initialize", {
      protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "everloot-local-test", version: "1.0" },
    }, first.access_token)).json()).toMatchObject({ result: { serverInfo: { name: "everloot-character-stock" } } });
    const list = await (await call("tools/list", {}, first.access_token)).json();
    expect(list.result.tools.map(({ name }: { name: string }) => name)).toEqual(["my_item_stock"]);
    const counted = await (await call("tools/call", { name: "my_item_stock", arguments: { itemId: 2589 } }, first.access_token)).json();
    expect(counted.result.structuredContent).toMatchObject({ itemId: 2589, available: true, stock: { bags: { count: 5 }, bank: null } });
    const tampered = await (await call("tools/call", { name: "my_item_stock", arguments: { itemId: 2589, linkId: otherLink } }, first.access_token)).json();
    expect(tampered.result.isError).toBe(true);
    const renew = { ...credentials, grant_type: "refresh_token", refresh_token: first.refresh_token, resource };
    const refreshed = await token(postForm("token", renew, tokenHeaders));
    expect(refreshed.status).toBe(200);
    const second = await refreshed.json();
    expect(second.access_token).not.toBe(first.access_token);
    expect((await call("tools/list", {}, first.access_token)).status).toBe(401);
    const grant = second.refresh_token.slice(5).split(".")[0];
    const connections = renderToStaticMarkup(await ConnectionsScreen());
    expect(connections).toContain(`value="${grant}"`);
    expect(connections).not.toContain(second.access_token);
    fixture.user = fixture.other;
    expect(renderToStaticMarkup(await ConnectionsScreen())).not.toContain(grant);
    expect((await disconnect(postForm("disconnect", { grant }, { origin: site }))).status).toBe(303);
    expect((await call("tools/list", {}, second.access_token)).status).toBe(200);
    if (auth === "none") {
      expect((await revoke(postForm("revoke", { ...credentials, token: second.refresh_token }, tokenHeaders))).status).toBe(200);
    } else {
      fixture.user = fixture.account;
      expect((await disconnect(postForm("disconnect", { grant }, { origin: site }))).status).toBe(303);
    }
    expect((await call("tools/list", {}, second.access_token)).status).toBe(401);
  });
});
