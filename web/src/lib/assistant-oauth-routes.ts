import { intakeQuota } from "./intake-quota";
import { validId } from "./saved-builds";
import { getUser, siteUrl } from "./supabase/server";
import {
  ASSISTANT_CONSENT, ASSISTANT_SETTINGS, CHARACTER_SCOPE, COMBAT_SCOPE, INVENTORY_SCOPE, PKCE_VERIFIER, PRIVATE_HEADERS, TOKEN,
  approvableScopes, approveAssistant, assistantCharacters, assistantName, assistantOAuthOn, authenticatedAssistant,
  exchangeAssistant, oauthIssuer, oauthResource, parseRefresh, randomToken, registerAssistant, registeredClient,
  requestedScopes, revokeAssistantGrant, revokeAssistantToken, supportedScopes, type AssistantClient, type AssistantScope,
} from "./assistant-oauth";

export function oauthError(error: string, status = 400, headers?: Record<string, string>) {
  return Response.json({ error }, { status, headers: { ...PRIVATE_HEADERS, Pragma: "no-cache", ...headers } });
}

function redirect(url: URL, cookie?: string) {
  return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: url.href, ...(cookie ? { "Set-Cookie": cookie } : {}) } });
}

export async function assistantBody(req: Request, max = 8192) {
  if (Number(req.headers.get("content-length")) > max) throw new Error("Body too large");
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes).toString("utf8");
      bytes += value.length;
      if (bytes > max) { await reader.cancel(); throw new Error("Body too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
}

function unique(params: URLSearchParams) {
  return new Set(params.keys()).size === [...params.keys()].length;
}

async function form(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/x-www-form-urlencoded") return null;
  const params = new URLSearchParams(await assistantBody(req));
  return unique(params) ? params : null;
}

export async function assistantLimit(req: Request, machine = false) {
  const limit = machine ? await intakeQuota.mcp(req) : await intakeQuota.form(req);
  return limit.allowed ? null : oauthError("temporarily_unavailable", 429, { "Retry-After": String(limit.retryAfter) });
}

const matchingResource = (params: URLSearchParams) => !params.has("resource") || params.get("resource") === oauthResource();

export async function registerRoute(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return oauthError("invalid_client_metadata");
  const input: Record<string, unknown> | null = await assistantBody(req).then((body) => JSON.parse(body)).catch(() => null);
  const callback = Array.isArray(input?.redirect_uris) && input.redirect_uris.length === 1 ? input.redirect_uris[0] : null;
  if (typeof callback !== "string" || !assistantName(callback)) return oauthError("invalid_redirect_uri");
  const method = input?.token_endpoint_auth_method ?? "client_secret_basic";
  if (method !== "none" && method !== "client_secret_post" && method !== "client_secret_basic") return oauthError("invalid_client_metadata");
  try {
    const limited = await assistantLimit(req);
    if (limited) return limited;
    const registered = await registerAssistant(callback, method);
    return Response.json({
      client_id: registered.id, redirect_uris: [callback], token_endpoint_auth_method: method,
      ...(registered.secret ? { client_secret: registered.secret, client_secret_expires_at: 0 } : {}),
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      scope: supportedScopes().join(" "),
    }, { status: 201, headers: PRIVATE_HEADERS });
  } catch { return oauthError("temporarily_unavailable", 503); }
}

export function consentParams(data: { client_id?: unknown; code_challenge?: unknown; state?: unknown; scopes?: unknown }) {
  const { client_id, code_challenge, state, scopes } = data;
  if (typeof client_id !== "string" || !validId(client_id) ||
      typeof code_challenge !== "string" || !TOKEN.test(code_challenge) ||
      (state !== undefined && (typeof state !== "string" || state.length > 320 || /[\p{Cc}\p{Cf}]/u.test(state)))) return null;
  // The parts the client asked for, as offered now. A flow started before parts existed asks for item counts.
  const offered = approvableScopes();
  const asked = Array.isArray(scopes) ? offered.filter((scope) => scopes.includes(scope)) : [INVENTORY_SCOPE];
  return { client_id, code_challenge, scopes: asked.length ? asked : offered, ...(typeof state === "string" ? { state } : {}) };
}

/** How long a sign-in request from an assistant waits on the consent page before the player must start again. */
export const CONSENT_SECONDS = 900;

export function consentCookieName(flow: unknown) {
  return typeof flow === "string" && TOKEN.test(flow)
    ? `${siteUrl().startsWith("https:") ? "__Host-" : ""}everloot_assistant_${flow}` : null;
}

export function readConsentCookie(value: string | undefined) {
  if (!value || value.length > 2400 || !/^[\w-]+$/.test(value)) return null;
  try {
    const data = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    return typeof data.expiresAt === "number" && data.expiresAt > Date.now() ? consentParams(data) : null;
  } catch { return null; }
}

function consentCookie(name: string, value: string, seconds: number) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${name.startsWith("__Host-") ? "; Secure" : ""}`;
}

export async function authorizeRoute(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  const query = new URL(req.url).searchParams;
  const params = consentParams({
    client_id: query.get("client_id"), code_challenge: query.get("code_challenge"), state: query.get("state") ?? undefined,
  });
  if (!unique(query) || !params || query.get("response_type") !== "code" || query.get("code_challenge_method") !== "S256") return oauthError("invalid_request");
  if (!matchingResource(query)) return oauthError("invalid_target");
  try {
    const limited = await assistantLimit(req, true);
    if (limited) return limited;
    const client = await registeredClient(params.client_id);
    if (!client || client.redirect_uri !== query.get("redirect_uri")) return oauthError("invalid_client");
    const scopes = requestedScopes(query.get("scope"));
    if (!scopes) return consentResponse(client, params.state, { error: "invalid_scope" });
    const flow = randomToken();
    const pending = Buffer.from(JSON.stringify({ ...params, scopes, expiresAt: Date.now() + CONSENT_SECONDS * 1000 })).toString("base64url");
    const cookie = consentCookie(consentCookieName(flow)!, pending, CONSENT_SECONDS);
    return redirect(new URL(`${ASSISTANT_CONSENT}?flow=${flow}`, siteUrl()), cookie);
  } catch { return oauthError("temporarily_unavailable", 503); }
}

function consentResponse(client: AssistantClient, state: string | undefined, result: { code: string } | { error: string }, cookieName?: string) {
  const target = new URL(client.redirect_uri);
  for (const [key, value] of Object.entries(result)) target.searchParams.set(key, value);
  target.searchParams.set("iss", oauthIssuer());
  if (state !== undefined) target.searchParams.set("state", state);
  return redirect(target, cookieName ? consentCookie(cookieName, "", 0) : undefined);
}

export async function consentRoute(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  if (req.headers.get("origin") !== siteUrl()) return oauthError("invalid_origin", 403);
  const body = await form(req).catch(() => null);
  const cookieName = consentCookieName(body?.get("flow"));
  const raw = cookieName && req.headers.get("cookie")?.split(/;\s*/).find((part) => part.startsWith(`${cookieName}=`));
  const params = readConsentCookie(raw ? raw.slice(raw.indexOf("=") + 1) : undefined);
  if (!body || !cookieName || !params) return oauthError("invalid_request");
  try {
    const user = await getUser();
    if (!user || body.get("account") !== user.id) return oauthError("sign_in_required", 401);
    const client = await registeredClient(params.client_id);
    if (!client) return oauthError("invalid_client");
    const action = body.get("decision"), linkId = body.get("link");
    if (action === "deny") return consentResponse(client, params.state, { error: "access_denied" }, cookieName);
    if (action !== "allow" || !linkId || !validId(linkId)) return oauthError("invalid_request");
    const parts = chosenParts(body);
    if (!parts) return oauthError("invalid_request");
    const again = (problem: ConsentProblem) =>
      redirect(new URL(`${ASSISTANT_CONSENT}?flow=${body.get("flow")}&problem=${problem}`, siteUrl()));
    if (parts.length === 0) return again("nothing");
    const character = (await assistantCharacters(user.id)).find(({ id }) => id === linkId);
    if (!character) return again("character");
    if (parts.includes(INVENTORY_SCOPE) && !character.inventory) return again("inventory");
    const code = await approveAssistant(client.id, user.id, linkId, params.code_challenge, parts);
    return consentResponse(client, params.state, code ? { code } : { error: "access_denied" }, cookieName);
  } catch { return oauthError("temporarily_unavailable", 503); }
}

/** Why the consent page asks again: no part chosen, a character that is not the signer's, or bags and bank sync off. */
export type ConsentProblem = "nothing" | "character" | "inventory";
const PART_FIELDS: Array<[string, AssistantScope]> = [["character", CHARACTER_SCOPE], ["inventory", INVENTORY_SCOPE], ["combat", COMBAT_SCOPE]];

/** The parts ticked on the consent form, each field "1" when present. Null for a part this server does not offer now. */
export function chosenParts(body: URLSearchParams): AssistantScope[] | null {
  const offered = approvableScopes();
  const parts: AssistantScope[] = [];
  for (const [field, scope] of PART_FIELDS) {
    const value = body.get(field);
    if (value === null) continue;
    if (value !== "1" || !offered.includes(scope)) return null;
    parts.push(scope);
  }
  return parts;
}

export async function tokenRoute(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  const params = await form(req).catch(() => null);
  if (!params) return oauthError("invalid_request");
  if (!matchingResource(params)) return oauthError("invalid_target");
  try {
    const limited = await assistantLimit(req, true);
    if (limited) return limited;
    const client = await authenticatedAssistant(req, params);
    if (!client) return oauthError("invalid_client", 401, { "WWW-Authenticate": 'Basic realm="Everloot OAuth"' });
    let result;
    if (params.get("grant_type") === "authorization_code") {
      const code = params.get("code") ?? "", verifier = params.get("code_verifier") ?? "";
      if (client.redirect_uri !== params.get("redirect_uri") || !TOKEN.test(code) || !PKCE_VERIFIER.test(verifier)) return oauthError("invalid_grant");
      result = await exchangeAssistant(client.id, { code, verifier });
    } else if (params.get("grant_type") === "refresh_token") {
      const refresh = parseRefresh(params.get("refresh_token") ?? "");
      if (!refresh) return oauthError("invalid_grant");
      result = await exchangeAssistant(client.id, refresh);
    } else return oauthError("unsupported_grant_type");
    return result ? Response.json(result, { headers: { ...PRIVATE_HEADERS, Pragma: "no-cache" } }) : oauthError("invalid_grant");
  } catch { return oauthError("temporarily_unavailable", 503); }
}

export async function revokeTokenRoute(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  const params = await form(req).catch(() => null);
  const token = params?.get("token");
  if (!params || !token) return oauthError("invalid_request");
  try {
    const limited = await assistantLimit(req, true);
    if (limited) return limited;
    const client = await authenticatedAssistant(req, params);
    if (!client) return oauthError("invalid_client", 401);
    await revokeAssistantToken(client.id, token);
    return new Response(null, { status: 200, headers: PRIVATE_HEADERS });
  } catch { return oauthError("temporarily_unavailable", 503); }
}

export async function disconnectRoute(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  if (req.headers.get("origin") !== siteUrl()) return oauthError("invalid_origin", 403);
  const id = (await form(req).catch(() => null))?.get("grant");
  if (!id || !validId(id)) return oauthError("invalid_request");
  try {
    const user = await getUser();
    if (!user) return oauthError("sign_in_required", 401);
    await revokeAssistantGrant(user.id, id);
    return redirect(new URL(ASSISTANT_SETTINGS, siteUrl()));
  } catch { return oauthError("temporarily_unavailable", 503); }
}
