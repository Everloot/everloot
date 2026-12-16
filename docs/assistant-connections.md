# Hosted assistant sign-in

The hosted OAuth connector at `/mcp/character` uses the existing Everloot sign-in. The player approves one
linked character with private inventory sync enabled. The connector offers `my_item_stock`, which reads one
item's dated bag and bank counts. Access can be revoked in Settings → Integrations → Assistant connections.

## Enable in a test deployment

Apply [the assistant OAuth migration](../supabase/migrations/20261216090000_assistant_oauth.sql). With the
existing character links, private sync and character inventory features enabled, set
`EVERLOOT_ASSISTANT_OAUTH=1`. Set `NEXT_PUBLIC_SITE_URL` to the canonical HTTPS origin for the deployment.
The same origin serves authorization and MCP metadata, consent, token exchange and the MCP endpoint.
Use standard HTTPS on port 443 for the public test URL because Claude's hosted connectors require it.
The existing public connector remains at `/mcp/public`.

Use the OAuth option when adding a custom MCP plugin in ChatGPT. In Claude select OAuth with Automatic
registration (DCR). Everloot only registers the ChatGPT and Claude callback URLs. It supports the stable
ChatGPT callback and callback-ID-specific URLs. Provider workspace permissions still apply.
[OpenAI authentication docs](https://developers.openai.com/plugins/build/auth) ·
[Claude custom connectors docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

## Verify before turning it on for players

Run [the SQL behavior test](../supabase/tests/assistant_oauth.sql) on an isolated PostgreSQL database with migrations
applied. To exercise the HTTP handlers against PostgREST, seed the same disposable database with
[the two-character fixture](../web/scripts/assistant-oauth-fixture.sql). Use PostgREST on a loopback-only HTTP port,
with the `anon` and `service_role` roles and the test-only JWT secret `everloot-test-only-postgrest-signing-key`.
Run `ASSISTANT_OAUTH_TEST_REST=http://127.0.0.1:55483 npm exec -- vitest run src/lib/assistant-oauth.test.ts`
from `web/`. Port 55483 is an example. The test does its own test-token signing and uses synthetic Everloot sessions.

In each hosted provider, add the HTTPS connector and complete one real Everloot sign-in. Approve a linked test
character and ask for an item with known stock and an unopened bank. Verify the dated count and unknown bank, then
disconnect in Everloot and confirm the provider needs a new approval. Recheck `/mcp/public` without an account.
