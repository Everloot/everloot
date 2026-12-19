# ForeverLink parity and lead: goals

Started 2026-12-18 from the gap check against ForeverLink v0.4.44 (`research/2026-12-16-foreverlink-capability-crosscheck.md`
has the earlier capability map). Each goal has a definition of done and the checks that prove it. Work runs as a loop:
take the next open step, implement it on its own branch, verify it, record the result here, and continue. Merging, production
SQL and anything players see need Carlos's go for that change.

## Loop rules

- One goal step per pull request. Draft until its checks and acceptance pass.
- Every step runs the full web suite from `web/`, the guards, and the focused tests it touches. SQL changes run every
  migration on a fresh Postgres plus `supabase/tests`. Restore files the suite rewrites before committing.
- Record the state here after each step: done, evidence, and what is next.
- Follow `docs/DATA_POLICY.md`, `docs/sources/LEDGER.md` and `AGENTS.md` (the addon never plays the character).

## G1. One assistant connector for everything (built; draft PR, awaiting acceptance)

ChatGPT and Claude sign in once at `/mcp/character` and get the public knowledge tools plus the approved character's
private data, each part chosen by the player.

Done when:
- [x] The player chooses a character and any of: character sheet (gear, talents, professions, stats, gold, quests,
      reputations, achievements, mounts, attunements, lockouts, boss kills, scores), bags and bank (full contents and item
      counts), and combat and PvP history (only while that feature is on).
- [x] Each choice is an OAuth scope stored on the grant. Tools appear only for granted scopes. Token responses report the
      granted scopes. Existing item-count grants keep working unchanged.
- [x] The same endpoint serves every public knowledge tool. Private answers are never cached or shared between accounts.
- [x] Turning off bag and bank sync removes only the bag and bank part of a grant; a grant with nothing left is deleted.
- [x] The settings page shows each connection's character and parts.
- [x] SQL tests and the REST-backed OAuth test cover every scope, revocation and isolation.
- [x] Docs: `docs/assistant-connections.md`, the MCP clients page and CHANGELOG.
- [ ] Production: apply `20261218160000_assistant_oauth_scopes.sql` before the deploy (Carlos's go), then merge.
- [ ] Live acceptance in ChatGPT and Claude (G6).
- [ ] Decision for Carlos: should turning off combat history also remove `read:combat` from grants, like bags and bank?
      Today it stops new entries only, the same as the key-based owner tool. Combat history is off in production.

## G2. Selling advice for assistants (built; stacked draft PR on G1)

Done when an assistant can ask what to sell, where, and at what price from Everloot's market history across houses,
combining the player's saved stock with dated quotes. Answers state their dates and sample sizes, and never invent volume.

- [x] `my_sell_advice` (bags and bank part): saved stock ranked by the best public value in the houses the character can
      sell in, with each house's scan day, reporters and units listed; unpriced items counted, never zero.
- [x] Public auction values only. Vendor sell price and binding are game-file facts the MCP may not read, so the tool
      points to `item_page` for those.
- [ ] Later: craft-or-sell for learned recipes when the owner projection carries recipes, and realized sale prices once
      owned-auction outcomes are validated in game (G3/G4).

## G3. Character fields ForeverLink reads and Everloot does not

Key bindings, pet and demon spells, battleground results and rank progress, party status, unfinished achievement criteria
and zone exploration. Each field first needs the Forever API checked from the client's own UI files, then an in-game probe
by Carlos, then capture, the owner projection and a connector section.

## G4. Fresher data while playing

Measure the live-gold pilot in game (freshness, log growth, CPU, character switches). Extend the same local path to
other fields only after that measurement passes.

## G5. Reach

Tested setup guides for Gemini, Perplexity, Le Chat and Grok. Chinese onboarding for the addon, Desktop and connector.
Publish a support claim only after its setup has been tested.

## G6. Carlos-owned acceptance

- [ ] Real ChatGPT and Claude sign-in through Battle.net on everloot.app (switches live since 2026-12-18).
- [ ] In-game check of owned-auction snapshots and the live-gold log, then the paired addon and Desktop release.

## Progress log

- 2026-12-18: goals written. G1 started on branch `t3/assistant-connector-widen`.
- 2026-12-18: G1 built. The connector serves the public knowledge tools plus `my_character`, `my_inventory`,
  `my_item_stock` and `my_combat_history`, each behind its part. Private tools refuse unknown arguments and every answer
  names its character. A signed-in connection has its own quota, so shared provider addresses do not block each other.
  Verified: 81 migrations and 6 SQL tests on a fresh Postgres 17, the OAuth flow tests against PostgREST with and without
  a knowledge snapshot, the full web and kb suites, guards, and an independent security review (no critical or important
  findings; its four minor findings were fixed). Draft PR #2100, all 9 checks green.
- 2026-12-18: G2 built on `t3/assistant-sell-advice`, stacked on G1.
