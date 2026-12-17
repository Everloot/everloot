import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import {
  ASSISTANT_RESOURCE_METADATA, ASSISTANT_SCOPE, PRIVATE_HEADERS, assistantGrant, assistantOAuthOn, type AssistantGrant,
} from "@/lib/assistant-oauth";
import { assistantBody, assistantLimit, oauthError } from "@/lib/assistant-oauth-routes";
import { inventoryItemId, itemStock, stockLocation } from "@/lib/character-inventory-contract";
import { loadOwnerInventory } from "@/lib/character-inventory-store";
import { siteUrl } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const CLIENT_ORIGINS = new Set(["https://chatgpt.com", "https://chat.openai.com", "https://claude.ai", "https://claude.com"]);

function challenge(present: boolean) {
  return `Bearer resource_metadata="${siteUrl()}${ASSISTANT_RESOURCE_METADATA}", scope="${ASSISTANT_SCOPE}"` +
    (present ? ', error="invalid_token"' : "");
}

async function authorize(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  const origin = req.headers.get("origin");
  if (origin && origin !== siteUrl() && !CLIENT_ORIGINS.has(origin)) return oauthError("invalid_origin", 403);
  try {
    const limit = await assistantLimit(req, true);
    if (limit) return limit;
    const header = req.headers.get("authorization");
    const token = header && /^Bearer (evla_[\w-]{43})$/i.exec(header)?.[1];
    const grant = token ? await assistantGrant(token) : null;
    return grant ?? oauthError(header ? "invalid_token" : "authorization_required", 401, { "WWW-Authenticate": challenge(Boolean(header)) });
  } catch { return oauthError("temporarily_unavailable", 503); }
}

function stockServer(grant: AssistantGrant) {
  const server = new McpServer({ name: "everloot-character-stock", version: "1.0.0" });
  server.registerTool("my_item_stock", {
    title: "My character’s item count",
    description: "Check dated bag and bank counts for one item ID on the approved WoW: Forever character. An unobserved location is unknown.",
    inputSchema: z.strictObject({ itemId: inventoryItemId }),
    outputSchema: { itemId: inventoryItemId, available: z.boolean(), stock: z.strictObject({ bags: stockLocation, bank: stockLocation }) },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: { securitySchemes: [{ type: "oauth2", scopes: [ASSISTANT_SCOPE] }] },
  }, async ({ itemId }) => {
    const inventory = await loadOwnerInventory(grant.user_id, grant.link_id);
    const result = { itemId, available: Boolean(inventory?.grantedAt), stock: itemStock(inventory?.grantedAt ? inventory.locations : [], itemId) };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });
  return server;
}

export async function POST(req: Request) {
  const grant = await authorize(req);
  if (grant instanceof Response) return grant;
  const body = await assistantBody(req, 16_384).catch(() => null);
  if (body === null) return oauthError("request_too_large", 413);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const server = stockServer(grant);
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(new Request(req.url, { method: "POST", headers: req.headers, body }));
    // JSON mode resolves only after the complete response is available.
    return new Response(response.body, { status: response.status, headers: { ...Object.fromEntries(response.headers), ...PRIVATE_HEADERS } });
  } catch {
    return oauthError("temporarily_unavailable", 503);
  } finally { await server.close(); }
}

export async function GET(req: Request) {
  const grant = await authorize(req);
  return grant instanceof Response ? grant : new Response(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: "POST" } });
}
