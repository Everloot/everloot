# Everloot Character Details and Progression

**December 7, 2026**

Players need one character view whose details and progression can be read in game, in Desktop, on the owner's website, and by an authorized plugin. A linked character is the website identity. A locally selected roster key inside a particular account save is the Desktop and addon identity. A display name by itself never joins data across accounts.

## Source and sharing decisions

- The owner approved core character data and separate opt-in for bag and bank counts. Macro text, precise location, and mail stay local. A new cloud grant cannot be inferred from enabling local inventory capture, signing Desktop in, or turning a public profile on.
- Keep the Blizzard-first decision. Equipment, talents, stats, PvP, professions, reputations, achievements, mounts and quest progress use the associated Armory record on the website where available. The addon can read supported current-character details live and show already-approved local records. The work does not restore retired addon uploads.
- Details shows identity, level and XP where available, gear, talents, stats, professions, and approved bag and bank data. Progression shows active and completed quests where available, attunements, achievements/collections, reputation, PvP, titles, lockouts, and boss history. Keep existing gold and guild presentation. Show unknown or unavailable for unsupported or uncaptured sections, an observed empty value for inspected empty data, and a source and capture time where available.
- Keep a provenance boundary. Blizzard's Armory data remains sourced, dated, and subject to its refresh, hidden status, and deletion rules. Use existing Everloot owner facts for titles, lockouts, gold and, where eligible, boss history. Do not copy Blizzard into saved-variable or sync tables. Community observations, public rankings, cards and bulk exports stay outside this owner-only path.
- Bag and bank store the newest complete count snapshot per location and linked character. An unopened bank has no snapshot. A genuine empty capture replaces a populated one. Revoke removes both locations atomically and an old queued write must not survive a revoke and regrant. Scope inventory to IDs and counts. Never send the complete SavedVariables file or a mail row.
- Plugins read only a named, selected character and section through an account-scoped, revocable authorization. A narrow read scope cannot submit facts or grant access. A Desktop sync key cannot read stock. Existing anonymous and shared operator traffic cannot discover private account data. Hosted clients that require account linking get an authenticated connector flow once client, issuer and end-to-end acceptance are available.

## Approaches

1. **One owner projection over existing sources.** Reuse the signed-in linked-character route, existing private facts, and Armory association. Extend the owner's surface and add an inventory-only write and consent path. The website and authorized plugins consume the same read contract. This uses the least new storage.
2. **Replicate a complete addon snapshot to the cloud.** This makes reads simple, but duplicates Armory, creates multiple competing freshness clocks, and crosses the approved boundary for personal fields. The implementation follows the first approach.
3. **Local integration only.** A local Desktop connector is useful for fields that stay on the player's computer, but cannot meet signed-in website and remote-plugin requirements. Use it for the local surface.

## Done means

The same synthetic player's fact has the correct source and freshness on two real product entry points, and a plugin grant resolves the same selected character. Verify another account, revoked key, frozen link, unlink, unopened bank, observed empty bank, stale write, revoke and regrant, and older addon data. First prove the current assets and staging paths with synthetic data. A logged-in Forever session remains separate native acceptance, and any production migrations, connector changes, or user-data enablement follow the existing release gates.

[WoWState overlap](../../../research/2026-12-07-wowstate-evaluation.md#feature-by-feature-overlap-with-everloot) · [Blizzard API-first decision](../../design/specs/2026-11-17-blizzard-api-first.md) · [Data policy](../../DATA_POLICY.md) · [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) · [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
