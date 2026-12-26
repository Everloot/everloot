import { PRIVATE_HEADERS, assistantOAuthOn, oauthIssuer, oauthResource, supportedScopes } from "@/lib/assistant-oauth";
import { oauthError } from "@/lib/assistant-oauth-routes";

export function GET() {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  return Response.json({
    resource: oauthResource(), authorization_servers: [oauthIssuer()],
    scopes_supported: supportedScopes().filter((scope) => scope !== "offline_access"), bearer_methods_supported: ["header"],
    resource_name: "Everloot",
  }, { headers: PRIVATE_HEADERS });
}
