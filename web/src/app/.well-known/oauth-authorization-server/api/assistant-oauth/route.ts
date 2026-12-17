import { ASSISTANT_SCOPE, PRIVATE_HEADERS, assistantOAuthOn, oauthIssuer } from "@/lib/assistant-oauth";
import { oauthError } from "@/lib/assistant-oauth-routes";

export function GET() {
  if (!assistantOAuthOn()) return oauthError("not_found", 404);
  const issuer = oauthIssuer();
  return Response.json({
    issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`, revocation_endpoint: `${issuer}/revoke`,
    scopes_supported: [ASSISTANT_SCOPE, "offline_access"], response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    authorization_response_iss_parameter_supported: true,
  }, { headers: PRIVATE_HEADERS });
}
