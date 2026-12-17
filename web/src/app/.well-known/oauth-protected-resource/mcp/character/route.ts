import { ASSISTANT_SCOPE, PRIVATE_HEADERS, assistantOAuthOn, oauthIssuer, oauthResource } from "@/lib/assistant-oauth";
import { oauthError } from "@/lib/assistant-oauth-routes";

export function GET() {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  return Response.json({
    resource: oauthResource(), authorization_servers: [oauthIssuer()],
    scopes_supported: [ASSISTANT_SCOPE], bearer_methods_supported: ["header"], resource_name: "Everloot Character Stock",
  }, { headers: PRIVATE_HEADERS });
}
