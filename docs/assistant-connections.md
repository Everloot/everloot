# Hosted assistant sign-in

The hosted OAuth connector at `/mcp/character` uses the existing Everloot sign-in. It serves every public knowledge
tool, the same as `/mcp/public`, plus private tools for one linked character the player approves. On the consent page
the player picks the character and the parts an assistant may read. Each part is an OAuth scope stored on the grant
(`assistant_oauth_grants.scopes`), and tools are listed only for granted parts:

| Part | Scope | Tools | Needs |
| --- | --- | --- | --- |
| Character sheet | `read:character` | `my_character` (details, progression, sources) | A linked character |
| Bags and bank | `read:inventory` | `my_inventory`, `my_sell_advice`, `my_item_stock` | Bag and bank sync on for that character |
| Combat and PvP history | `read:combat` | `my_combat_history` | `EVERLOOT_COMBAT_HISTORY` on |

`my_sell_advice` ranks the saved bags and bank by public auction value on the character's realm, in the houses that
character can sell in (its faction's and the neutral one). It uses only public full-scan values with their days,
reporters and units listed. It reads no game-file facts such as sell price or binding, which the MCP may not read
(`docs/DATA_POLICY.md`), and it never estimates sales. Items with no public value are counted as unpriced.

Grants made before parts existed keep `read:stock`, which lists `my_item_stock` only. Private tools refuse arguments
they do not name, and every answer names its character. Private answers are never cached. While the knowledge release
cannot open, the connector still serves the private tools alone.

Turning off bag and bank sync removes only that part from each grant for the character; a grant with nothing left is
deleted. Pausing combat history keeps the combat part on the grant, but `my_combat_history` answers that it is paused
and the character sheet leaves out the last combat date until the player resumes it. Deleting combat history removes
the saved entries for every reader. A character frozen because another account claimed it loses every grant. Access
can be revoked in Settings → Integrations → Assistant connections.

## Enable in a test deployment

Apply [the assistant OAuth migration](../supabase/migrations/20261217090000_assistant_oauth.sql) and
[the parts migration](../supabase/migrations/20261218160000_assistant_oauth_scopes.sql). With the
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

Set `KB_SNAPSHOT_PATH` to a knowledge snapshot to also check that the same connection lists and answers the public
tools; without one, the test covers the private-only fallback.

In each hosted provider, add the HTTPS connector and complete one real Everloot sign-in. Approve a linked test
character with the character sheet and bags and bank. Ask for its gear and attunements, for an item with known stock,
and for the contents of an unopened bank. Verify the dates, the unknown bank, and that a game question (an item's drop
sources) answers on the same connection. Turn off bag and bank sync and confirm the sheet still answers while bag
questions stop. Then disconnect in Everloot and confirm the provider needs a new approval. Recheck `/mcp/public`
without an account.
