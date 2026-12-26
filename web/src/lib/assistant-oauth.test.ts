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
import { authQuery } from "./supabase/server";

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
  intakeQuota: { mcp: async () => ({ allowed: true }), mcpGrant: async () => ({ allowed: true }), form: async () => ({ allowed: true }) },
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
/** A consent checkbox that renders ticked, in whatever attribute order React writes. */
const ticked = (screen: string, field: string) =>
  [...screen.matchAll(/<input [^>]*>/g)].some(([tag]) => tag.includes(`name="${field}"`) && tag.includes('checked=""'));
const toolNames = async (bearer: string) =>
  ((await (await call("tools/list", {}, bearer)).json()).result.tools as Array<{ name: string }>).map(({ name }) => name);
const privateTools = async (bearer: string) => (await toolNames(bearer)).filter((name) => name.startsWith("my_"));
const toolResult = async (bearer: string, name: string, args: object = {}) =>
  (await (await call("tools/call", { name, arguments: args }, bearer)).json()).result;

beforeEach(() => {
  fixture.user = null;
  fixture.cookies.clear();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "1");
  vi.stubEnv("EVERLOOT_CHARACTER_INVENTORY", "1");
  vi.stubEnv("EVERLOOT_ASSISTANT_OAUTH", "1");
  vi.stubEnv("EVERLOOT_MCP_PUBLIC", "1");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("the private endpoint challenges with resource-specific discovery and stays off without its flag", async () => {
  const denied = await call("tools/list");
  expect(denied.status).toBe(401);
  expect(denied.headers.get("WWW-Authenticate")).toBe(
    `Bearer resource_metadata="${site}/.well-known/oauth-protected-resource/mcp/character", scope="read:character read:inventory"`);
  expect(await resourceMetadata().json()).toMatchObject({
    resource, authorization_servers: [issuer], scopes_supported: ["read:character", "read:inventory", "read:stock"],
  });
  expect(await authorizationMetadata().json()).toMatchObject({
    issuer, authorization_endpoint: `${issuer}/authorize`, registration_endpoint: `${issuer}/register`,
    code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true,
    scopes_supported: ["read:character", "read:inventory", "read:stock", "offline_access"],
  });
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
  expect((await call("tools/list")).headers.get("WWW-Authenticate")).toContain('scope="read:character read:inventory read:combat"');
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
    const fields = { ...Object.fromEntries(screen.searchParams), account: fixture.account.id, decision: "allow", link, inventory: "1" };
    expect((await consent(postForm("consent", fields, { origin: site }))).status).toBe(400);
    expect((await consent(postForm("consent", fields, headers))).status).toBe(401);
    fixture.user = fixture.other;
    expect((await consent(postForm("consent", fields, headers))).status).toBe(401);
    fixture.user = fixture.account;
    const approvalScreen = renderToStaticMarkup(await AuthorizationScreen({ searchParams: Promise.resolve(Object.fromEntries(screen.searchParams)) }));
    expect(approvalScreen).toContain(`value="${link}"`);
    expect(approvalScreen).not.toContain(otherLink);
    // The first connector asked for item counts: Bags and bank is ticked and the sheet is not.
    expect(ticked(approvalScreen, "inventory")).toBe(true);
    expect(ticked(approvalScreen, "character")).toBe(false);
    const denied = await consent(postForm("consent", { ...fields, link: otherLink }, headers));
    // Another account's character goes back to the consent page, never to the assistant with a code.
    const deniedAt = new URL(denied.headers.get("Location")!);
    expect(deniedAt.pathname).toBe("/account/assistant/authorize");
    expect(deniedAt.searchParams.get("problem")).toBe("character");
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
    expect(first.scope).toBe("read:inventory");
    expect((await token(postForm("token", trade, tokenHeaders))).status).toBe(400);
    expect(await (await call("initialize", {
      protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "everloot-local-test", version: "1.0" },
    }, first.access_token)).json()).toMatchObject({ result: { serverInfo: { name: expect.any(String) } } });
    expect(await privateTools(first.access_token)).toEqual(["my_inventory", "my_sell_advice", "my_item_stock"]);
    expect((await toolResult(first.access_token, "my_inventory")).content[0].text).toContain('"notCaptured":["bank"]');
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

  test("the player chooses the parts; turning off bag and bank sync removes only that part", async () => {
    fixture.user = fixture.other;
    const consentOf = (name: string) => authQuery<string>("rpc/set_character_inventory_consent", {
      method: "POST", body: JSON.stringify({ p_user_id: fixture.other.id, p_link_id: otherLink, p_granted: name === "on" }),
    });
    expect(await consentOf("on")).toBe("done");
    const registered = await (await register(jsonPost(`${issuer}/register`, { redirect_uris: [claude], token_endpoint_auth_method: "none" }))).json();
    const verifier = "w".repeat(43), challenge = createHash("sha256").update(verifier).digest("base64url");
    const begin = async () => {
      const start = await authorize(new Request(`${issuer}/authorize?${new URLSearchParams({
        client_id: registered.client_id, redirect_uri: claude, response_type: "code", code_challenge: challenge,
        code_challenge_method: "S256", resource,
      })}`));
      const cookie = start.headers.get("Set-Cookie")!.split(";")[0];
      const separator = cookie.indexOf("=");
      fixture.cookies.set(cookie.slice(0, separator), cookie.slice(separator + 1));
      const flow = new URL(start.headers.get("Location")!).searchParams.get("flow")!;
      const screen = renderToStaticMarkup(await AuthorizationScreen({ searchParams: Promise.resolve({ flow }) }));
      return { flow, screen, approve: (parts: Record<string, string>) => consent(postForm("consent",
        { flow, account: fixture.other.id, decision: "allow", link: otherLink, ...parts }, { origin: site, cookie })) };
    };
    const exchange = async (approved: Response) => {
      const code = new URL(approved.headers.get("Location")!).searchParams.get("code");
      expect(code).toBeTruthy();
      return (await token(postForm("token", { client_id: registered.client_id, code: code!, code_verifier: verifier,
        grant_type: "authorization_code", resource, redirect_uri: claude }))).json();
    };

    const first = await begin();
    // No scope asked for: both parts are ticked.
    expect(ticked(first.screen, "character")).toBe(true);
    expect(ticked(first.screen, "inventory")).toBe(true);
    const nothing = await first.approve({});
    expect(new URL(nothing.headers.get("Location")!).searchParams.get("problem")).toBe("nothing");
    expect((await first.approve({ combat: "1" })).status).toBe(400);
    const both = await exchange(await first.approve({ character: "1", inventory: "1" }));
    expect(both.scope).toBe("read:character read:inventory");
    expect(await privateTools(both.access_token)).toEqual(["my_character", "my_inventory", "my_sell_advice", "my_item_stock"]);
    const advice = JSON.parse((await toolResult(both.access_token, "my_sell_advice")).content[0].text);
    expect(advice).toMatchObject({ character: { name: "Sanna", realm: "Forever" }, available: true });
    expect(advice.market?.houses ?? null).toEqual(advice.connected ? ["Alliance", "Neutral"] : null);
    const sheet = await toolResult(both.access_token, "my_character");
    expect(JSON.parse(sheet.content[0].text)).toMatchObject({ character: { id: otherLink, name: "Sanna" } });
    expect(JSON.parse((await toolResult(both.access_token, "my_inventory")).content[0].text)).toMatchObject({ available: true });
    if (process.env.KB_SNAPSHOT_PATH) {
      // With a knowledge release, the same signed-in connection also answers every public tool.
      const all = await toolNames(both.access_token);
      expect(all).toEqual(expect.arrayContaining(["search_knowledge", "item_page", "my_character"]));
      expect(all.indexOf("my_character")).toBeGreaterThan(all.indexOf("search_knowledge"));
      expect((await toolResult(both.access_token, "search_knowledge", { query: "Thrall" })).isError).toBeFalsy();
    }

    expect(await consentOf("off")).toBe("done");
    expect(await privateTools(both.access_token)).toEqual(["my_character"]);
    const again = await begin();
    expect(again.screen).toContain("bag and bank sync off");
    const refused = await again.approve({ character: "1", inventory: "1" });
    expect(new URL(refused.headers.get("Location")!).searchParams.get("problem")).toBe("inventory");
    const sheetOnly = await exchange(await again.approve({ character: "1" }));
    expect(sheetOnly.scope).toBe("read:character");
    const sources = JSON.parse((await toolResult(sheetOnly.access_token, "my_character", { section: "sources" })).content[0].text);
    expect(sources.sources).not.toHaveProperty("bagsCheckedAt");
    const missing = await (await call("tools/call", { name: "my_inventory", arguments: {} }, sheetOnly.access_token)).json();
    expect(missing.error ?? missing.result?.isError).toBeTruthy();
    // Reconnecting the same assistant to the same character replaced the earlier approval.
    expect((await call("tools/list", {}, both.access_token)).status).toBe(401);
    expect(renderToStaticMarkup(await ConnectionsScreen())).toContain("Character sheet · expires");
    expect(await consentOf("on")).toBe("done");
  });
});
