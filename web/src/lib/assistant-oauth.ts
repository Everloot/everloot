import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { inventoryOn } from "./character-inventory-store";
import { validId } from "./saved-builds";
import { authQuery, siteUrl } from "./supabase/server";

export const ASSISTANT_SCOPE = "read:stock";
export const ASSISTANT_RESOURCE = "/mcp/character";
export const ASSISTANT_ISSUER = "/api/assistant-oauth";
export const ASSISTANT_CONSENT = "/account/assistant/authorize";
export const ASSISTANT_SETTINGS = "/account/assistant";
export const ASSISTANT_RESOURCE_METADATA = `/.well-known/oauth-protected-resource${ASSISTANT_RESOURCE}`;
export const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export const assistantOAuthOn = () => inventoryOn() && process.env.EVERLOOT_ASSISTANT_OAUTH === "1";
export const oauthIssuer = () => `${siteUrl()}${ASSISTANT_ISSUER}`;
export const oauthResource = () => `${siteUrl()}${ASSISTANT_RESOURCE}`;
export const randomToken = () => randomBytes(32).toString("base64url");
export const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
export const TOKEN = /^[\w-]{43}$/;
export const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export function assistantName(callback: string): "ChatGPT" | "Claude" | null {
  if (callback === "https://claude.ai/api/mcp/auth_callback") return "Claude";
  if (callback === "https://chatgpt.com/connector_platform_oauth_redirect" ||
      /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,160}$/.test(callback)) return "ChatGPT";
  return null;
}

export interface AssistantClient {
  id: string;
  redirect_uri: string;
  auth_method: "none" | "client_secret_post" | "client_secret_basic";
  secret_hash: string | null;
}

export async function registeredClient(id: string) {
  if (!validId(id)) return null;
  const [client] = await authQuery<AssistantClient[]>(
    `assistant_oauth_clients?id=eq.${id}&select=id,redirect_uri,auth_method,secret_hash&limit=1`);
  return client && assistantName(client.redirect_uri) ? client : null;
}

export async function registerAssistant(callback: string, method: AssistantClient["auth_method"]) {
  const secret = method === "none" ? null : randomToken();
  const [client] = await authQuery<Array<{ id: string }>>("assistant_oauth_clients?select=id", {
    method: "POST", headers: { prefer: "return=representation" },
    body: JSON.stringify({ redirect_uri: callback, auth_method: method, secret_hash: secret === null ? null : digest(secret) }),
  });
  if (!client?.id) throw new Error("Client registration failed");
  return { id: client.id, secret };
}

export async function authenticatedAssistant(req: Request, params: URLSearchParams) {
  const header = req.headers.get("authorization");
  let id = params.get("client_id") ?? "";
  let secret = params.get("client_secret");
  let method: AssistantClient["auth_method"] = secret === null ? "none" : "client_secret_post";
  if (header !== null) {
    if (header.length > 512 || !/^Basic [A-Za-z0-9+/=]+$/i.test(header) || params.has("client_id") || secret !== null) return null;
    const value = Buffer.from(header.slice(6), "base64").toString("utf8");
    const colon = value.indexOf(":");
    if (colon < 0) return null;
    try {
      id = decodeURIComponent(value.slice(0, colon).replace(/\+/g, " "));
      secret = decodeURIComponent(value.slice(colon + 1).replace(/\+/g, " "));
    } catch { return null; }
    method = "client_secret_basic";
  }
  const client = await registeredClient(id);
  if (!client || client.auth_method !== method) return null;
  if (method === "none") return client;
  return secret && TOKEN.test(secret) && client.secret_hash && /^[a-f0-9]{64}$/.test(client.secret_hash) &&
    timingSafeEqual(Buffer.from(digest(secret), "hex"), Buffer.from(client.secret_hash, "hex")) ? client : null;
}

export async function approveAssistant(clientId: string, userId: string, linkId: string, challenge: string) {
  const code = randomToken();
  const approved = await authQuery<boolean>("rpc/approve_assistant_grant", {
    method: "POST", body: JSON.stringify({
      p_client_id: clientId, p_user_id: userId, p_link_id: linkId, p_resource: oauthResource(),
      p_code_hash: digest(code), p_challenge: challenge,
    }),
  });
  return approved === true ? code : null;
}

export async function exchangeAssistant(clientId: string, proof: { code: string; verifier: string } | { id: string; refresh: string }) {
  const access = randomToken(), refresh = randomToken();
  const issued = await authQuery<{ id: string; expires_in: number } | null>("rpc/exchange_assistant_grant", {
    method: "POST", body: JSON.stringify({
      p_client_id: clientId, p_resource: oauthResource(),
      p_code_hash: "code" in proof ? digest(proof.code) : null,
      p_challenge: "verifier" in proof ? createHash("sha256").update(proof.verifier).digest("base64url") : null,
      p_grant_id: "id" in proof ? proof.id : null,
      p_refresh_hash: "refresh" in proof ? digest(proof.refresh) : null,
      p_next_access: digest(access), p_next_refresh: digest(refresh),
    }),
  });
  return issued ? { access_token: `evla_${access}`, refresh_token: `evlr_${issued.id}.${refresh}`,
    token_type: "Bearer", expires_in: issued.expires_in, scope: ASSISTANT_SCOPE } : null;
}

export interface AssistantGrant { id: string; user_id: string; link_id: string }
export async function assistantGrant(token: string): Promise<AssistantGrant | null> {
  if (!/^evla_[\w-]{43}$/.test(token)) return null;
  const params = new URLSearchParams({
    select: "id,user_id,link_id", access_hash: `eq.${digest(token.slice(5))}`, resource: `eq.${oauthResource()}`,
    access_expires_at: `gt.${new Date().toISOString()}`, expires_at: `gt.${new Date().toISOString()}`, limit: "1",
  });
  const [grant] = await authQuery<AssistantGrant[]>(`assistant_oauth_grants?${params}`);
  return grant ?? null;
}

export function parseRefresh(token: string) {
  if (!token.startsWith("evlr_") || token.length !== 85) return null;
  const [id, refresh] = token.slice(5).split(".");
  return validId(id) && TOKEN.test(refresh ?? "") ? { id, refresh } : null;
}

export async function revokeAssistantToken(clientId: string, token: string) {
  const refresh = parseRefresh(token);
  const credential = refresh ? `id=eq.${refresh.id}&refresh_hash=eq.${digest(refresh.refresh)}`
    : /^evla_[\w-]{43}$/.test(token) ? `access_hash=eq.${digest(token.slice(5))}` : null;
  if (credential) await authQuery(`assistant_oauth_grants?client_id=eq.${clientId}&${credential}`, {
    method: "DELETE", headers: { prefer: "return=minimal" },
  });
}

export interface ListedAssistant { id: string; link_id: string; expires_at: string; assistant_oauth_clients: { redirect_uri: string } }
export function listAssistants(userId: string) {
  const params = new URLSearchParams({
    select: "id,link_id,expires_at,assistant_oauth_clients(redirect_uri)", user_id: `eq.${userId}`,
    expires_at: `gt.${new Date().toISOString()}`, access_hash: "not.is.null", order: "created_at.desc",
  });
  return authQuery<ListedAssistant[]>(`assistant_oauth_grants?${params}`);
}

export async function revokeAssistantGrant(userId: string, grantId: string) {
  const params = new URLSearchParams({ id: `eq.${grantId}`, user_id: `eq.${userId}` });
  await authQuery(`assistant_oauth_grants?${params}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
}

export function stockCharacters(userId: string) {
  return authQuery<Array<{ id: string; name: string; realm: string }>>("rpc/assistant_stock_characters", {
    method: "POST", body: JSON.stringify({ p_user_id: userId }),
  });
}
