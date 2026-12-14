# Everloot Character Details and Progression Implementation Plan

**Goal** — Give Forever players useful Details and Progression for their own character in game, in Desktop, on the website, and in authorized plugins, with explicit bag and bank sync consent.

**Architecture** — Reuse each existing source under a small owner read contract. Add the new stock path independently of anonymous intake and existing public section switches. Use the source-specific view on clients where other sources are unavailable.

**Tech stack** — Existing Lua 5.1 addon, Desktop and companion TypeScript, Next.js owner routes, Supabase Postgres, and Everloot's REST and MCP tools.

[Design and owner scope](../specs/2026-12-07-character-details-and-progression-design.md)

## Global constraints

- WoW: Forever interface 16001. Read live client APIs as guarded and optional. Observable zero and no capture are distinct.
- Macro text, precise location and mail remain local. No new public data exposure, raw save upload, or new implementation of retired Armory categories.
- Site ownership is the live linked-character UUID. Local identity is the character key scoped to its account file. Use the existing named link receipt only after matching the completion key.
- Only the signed-in holder grants inventory sync. Owner read and Desktop write remain independent grants with no cross-purpose scope expansion.
- Changes can be tested in a disposable database and local server. Production deploy, migration, addon release and hosted connector rollout have their own existing acceptance points.

## Review focus

- A wrong account, same name on another realm, absent token, expired token, or frozen link reveals no facts.
- A missing source, a missing capture, and an observed zero/empty capture render differently.
- An older update cannot replace a newer location. An old grant or previously queued write cannot reappear after revocation.
- Mail, macro text, coordinates, GUIDs, install IDs, and transport headers never appear in website/plugin responses, public artefacts, or telemetry.
- Older addon data and a fresh version with no opt-ins retain existing behavior.

## Work packets

| Packet | Owners and files | Acceptance |
| --- | --- | --- |
| Addon details | `addon/modules/view_characters.lua`, narrowly scoped existing guarded readers and addon contracts | Current and alternate character keep separate data. Details and Progression are navigable. Existing roster and native data are reused. Test missing APIs, empty state and no captures to retired kinds. |
| Desktop details and progression | `desktop/src/main/save-facts.ts`, `desktop/src/main/characters.ts`, `desktop/src/main/local-tools.ts`, existing renderer, type and test files | Parse once per write. Read allowed fields from the exact account and character, label missing/dated data, and keep local-only fields out of general model responses. |
| Owner website and read contract | `web/src/app/me/characters/links/[id]`, `web/src/lib/owner-character-details.ts`, settings entry, existing route tests | Private Details and Progression show current Armory and eligible owner facts. Wrong owner and frozen link yield no payload. Use the same projection for a scoped plugin reader. |
| Bag and bank transport | Inventory schema, companion sender, signed-in consent, owner-only read, sync endpoint and migration | Existing saved stock is reused with capture consent on. Preflight the website grant before sending counts. When two locations are present keep their separate clocks and only accept fresh captured values under the current grant. Empty and unknown stay distinct. |
| Plugin access | Scoped key issuance and owner REST/MCP consumers with client docs and route tests | Owner can opt into a revocable read grant and select link/sections. A fixture agrees with the website. Hosted plugins requiring OAuth use a separate authenticated connector and must pass sign-in, owner isolation, read and revocation in the target client. |
| Release verification | Existing addon, companion, desktop, web, protocol and SQL checks, then native/live acceptance | Verify normal entry points from addon capture and reload through the desktop sender to the signed-in website and scoped plugin. Keep public paths and old clients working. Record tested versions and any unverified deployment or live step. |

## Build order

- [x] Implement the addon and signed-in website sections against existing roster, completion and Armory sources.
- [x] Implement Desktop's cached character projection and its selected-character local tool. Run the two-character and no-data contracts.
- [x] Implement typed bag and bank inventory, signed-in approval, Desktop preflight and durable receipts. Verify isolation, empty captures, stale writes and revocation in SQL and route tests.
- [x] Implement the keyed `GET /api/me/characters/details` reader and `my_character_details` MCP tool over the owner projection. Verify scope, expiry, account separation, data minimization and denial on the anonymous path.
- [x] Add the local Live Setup tab for supported spellbook, action bar, currency and pet reads. Require a separate reveal for local macro bodies.
- [ ] Test the new readers in a logged-in Forever client. Capability-check asynchronous playtime, precise local coordinates and transient aura details before adding them to Live Setup. Retain observability of unavailable client APIs.
- [ ] Finish hosted OAuth and client acceptance where the targeted connector requires it. Perform final cross-surface review with the release owner before enabling production writes.

## Activation and release

1. Apply `20261207180000_owner_character_inventory.sql` in staging before enabling `EVERLOOT_CHARACTER_INVENTORY` and `EVERLOOT_OWNER_CHARACTER_TOOLS`. The existing character links and private sync flags must already be enabled there.
2. In staging, link characters from two test accounts. Mint a Desktop key with **Sync my linked characters** and a separate plugin key with **Read my linked characters**. Use the owner's website switch to grant inventory for only one character. Confirm a Desktop save with valid bags and no bank, then open and capture an empty bank. Check the website, scoped REST and authorized MCP for the same values. Revoke consent and the read key in turn, checking both readers after each change.
3. With the native QA client, repeat with two different characters and inspect the local Details, Progression and Live Setup panels. Confirm the intentionally local fields never appear in the synced payload. Verify bank capture, same-account logout and switch, combat safety, and one live addon reload with Desktop watching the save. Use the paired addon/Desktop release process once the supported checks pass.
4. Enable production inventory and tools only after the staged read/write/withdrawal checks and approved migration readback. Keep the anonymous connector unchanged. For hosted clients that cannot present scoped keys, add account authorization with an audience-bound token and test sign-in, discovery, read, and revocation in the actual client before listing private access as supported.

## Verification commands

- Addon: `python -X utf8 addon/tests/run_all.py` plus the standalone talent and raid planner contracts if their interfaces change.
- Desktop and sender: `npm --prefix desktop test -- test/characters.test.ts test/save-facts.test.ts test/local-tools.test.ts test/jobs.test.ts` and `npm --prefix companion test -- test/sync-sender.test.ts` plus added cases.
- Site: `npm --prefix web test -- src/lib/character-facts.test.ts src/lib/armory-profile.test.ts` plus the updated owner page, consent/write/read and MCP tests by path.
- Database: apply the pending migration in a disposable local database and run the SQL owner-isolation, consent, replacement and revocation fixtures under the ordinary and service roles. Apply any changed protocol build and typecheck its consumers through the existing CI commands.
