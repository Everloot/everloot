import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { ExtraTool } from "@kb/mcp-server";
import { z } from "zod";
import {
  ASSISTANT_RESOURCE, ASSISTANT_RESOURCE_METADATA, PRIVATE_HEADERS, approvableScopes, assistantGrant, assistantOAuthOn,
  type AssistantGrant,
} from "@/lib/assistant-oauth";
import { assistantBody, assistantLimit, oauthError } from "@/lib/assistant-oauth-routes";
import { intakeQuota } from "@/lib/intake-quota";
import { assistantTools } from "@/lib/assistant-tools";
import { createMount } from "@/lib/mcp-mount";
import { siteUrl } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const CLIENT_ORIGINS = ["https://chatgpt.com", "https://chat.openai.com", "https://claude.ai", "https://claude.com"];
const MAX_BODY = 65_536;

/** Each authorized request's grant, read by the mount's tool hook for that same request object only. */
const grants = new WeakMap<Request, AssistantGrant>();
const toolsFor = (req: Request) => {
  const grant = grants.get(req);
  return grant ? assistantTools(grant) : [];
};

/** The approved character's tools alone, while the knowledge release cannot open. */
async function privateOnly(req: Request) {
  const server = new McpServer({ name: "everloot-character", version: "2.0.0" });
  for (const tool of toolsFor(req)) register(server, tool);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(req);
  } finally { await server.close(); }
}

function register(server: McpServer, { name, def, handler, strict }: ExtraTool) {
  server.registerTool(name, {
    title: def.title, description: def.description, inputSchema: strict ? z.strictObject(def.inputSchema) : def.inputSchema,
    ...(def.outputSchema ? { outputSchema: def.outputSchema } : {}), annotations: { ...def.annotations, title: def.title },
  }, async (args: unknown) => {
    const answer = await handler(args);
    const text = typeof answer === "string" ? answer : answer.text;
    const structuredContent = typeof answer === "string" || !def.outputSchema ? undefined : answer.structured as Record<string, unknown>;
    return { content: [{ type: "text" as const, text }], ...(structuredContent ? { structuredContent } : {}) };
  });
}

const mount = createMount({
  path: ASSISTANT_RESOURCE, bearer: false, privateTools: toolsFor, metrics: "mcp_character", fallback: privateOnly,
  origins: CLIENT_ORIGINS,
});

function challenge(present: boolean) {
  return `Bearer resource_metadata="${siteUrl()}${ASSISTANT_RESOURCE_METADATA}", scope="${approvableScopes().join(" ")}"` +
    (present ? ', error="invalid_token"' : "");
}

async function authorize(req: Request) {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  const origin = req.headers.get("origin");
  if (origin && origin !== siteUrl() && !CLIENT_ORIGINS.includes(origin)) return oauthError("invalid_origin", 403);
  try {
    const header = req.headers.get("authorization");
    const token = header && /^Bearer (evla_[\w-]{43})$/i.exec(header)?.[1];
    const grant = token ? await assistantGrant(token) : null;
    if (!grant) {
      // Requests without a live token spend the address's MCP allowance; a signed-in connection spends its own.
      const limit = await assistantLimit(req, true);
      if (limit) return limit;
      return oauthError(header ? "invalid_token" : "authorization_required", 401, { "WWW-Authenticate": challenge(Boolean(header)) });
    }
    const allowance = await intakeQuota.mcpGrant(grant.id);
    if (!allowance.allowed) return oauthError("temporarily_unavailable", 429, { "Retry-After": String(allowance.retryAfter) });
    return grant;
  } catch { return oauthError("temporarily_unavailable", 503); }
}

function privateResponse(response: Response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(PRIVATE_HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

export async function POST(req: Request) {
  const grant = await authorize(req);
  if (grant instanceof Response) return grant;
  const body = await assistantBody(req, MAX_BODY).catch(() => null);
  if (body === null) return oauthError("request_too_large", 413);
  // The site origin is not one the knowledge handler accepts; it was already checked above.
  const headers = new Headers(req.headers);
  if (headers.get("origin") === siteUrl()) headers.delete("origin");
  const forwarded = new Request(req.url, { method: "POST", headers, body });
  grants.set(forwarded, grant);
  try {
    // The knowledge tools follow the public MCP's switch; with it off, the connector serves the character alone.
    return privateResponse(await (process.env.EVERLOOT_MCP_PUBLIC === "1" ? mount(forwarded) : privateOnly(forwarded)));
  } catch {
    return oauthError("temporarily_unavailable", 503);
  }
}

export async function GET(req: Request) {
  const grant = await authorize(req);
  return grant instanceof Response ? grant : new Response(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: "POST" } });
}
