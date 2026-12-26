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

## G1. One assistant connector for everything (live since 2026-12-19; awaiting Carlos's sign-in check)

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
- [x] Production: `20261218160000_assistant_oauth_scopes.sql` applied 2026-12-19 with Carlos's go and checked by
      readback, then PR #2100 merged and deployed. Live discovery offers `read:character` and `read:inventory`.
- [ ] Live acceptance in ChatGPT and Claude (G6).
- [x] Paused combat history: the combat part stays on the grant, but assistants see that it is paused and the character
      sheet leaves out the last combat date until the player resumes it (needs no SQL). Removing the part for good, as
      bags and bank do, stays open for Carlos if he prefers it. Combat history is off in production.

## G2. Selling advice for assistants (live since 2026-12-19)

Done when an assistant can ask what to sell, where, and at what price from Everloot's market history across houses,
combining the player's saved stock with dated quotes. Answers state their dates and sample sizes, and never invent volume.

- [x] `my_sell_advice` (bags and bank part): saved stock ranked by the best public value in the houses the character can
      sell in, with each house's scan day, reporters and units listed; unpriced items counted, never zero.
- [x] Public auction values only. Vendor sell price and binding are game-file facts the MCP may not read, so the tool
      points to `item_page` for those.
- [x] Craft-or-sell for learned recipes in the Desktop local connector (`my_craft_or_sell`, PR #2153): product
      against materials after the house cut, the buy-and-craft margin and the character's own paid sales over 30 days.
      Ships with the next Desktop release.
- [ ] Later: the same answer on the hosted connector once the owner projection carries recipes, and realized sale
      prices once owned-auction outcomes are validated in game (G3/G4).

## G3. Character fields ForeverLink reads and Everloot does not

Key bindings, pet and demon spells, battleground results and rank progress, party status, unfinished achievement criteria
and zone exploration. Each field first needs the Forever API checked from the client's own UI files, then an in-game probe
by Carlos, then capture, the owner projection and a connector section.

API check, 2026-12-19, from the Forever CDN build 71542 (generated API docs plus Blizzard's own UI code for the camelot
game type; no game login):

| Field | Forever evidence | Everloot today | Capture rule |
| --- | --- | --- | --- |
| Key bindings | `Blizzard_Settings_Shared/Blizzard_Keybindings.lua` (all game types) calls `GetBinding`, `GetBindingKey`, `GetBindingAction`; `C_KeyBindings` documented | Not read | Bound keys per action only. Keep local to Desktop unless the player shares a part. |
| Pet and demon spells | `C_SpellBook.HasPetSpells() -> numPetSpells, petNameToken`, `GetSpellBookItemInfo(slot, Enum.SpellBookSpellBank.Pet)` | Not read | Spell ids and ranks of the player's own pet. |
| Pet training and loyalty | `C_PetInfo.GetPetTrainingPoints() -> total, used`, `GetPetLoyalty() -> name`, `GetPetHappiness() -> happiness, damage %, loyalty rate` | Not read | Own pet only. |
| Battleground results | `Blizzard_PVPMatch` loads `Camelot/PVPMatchResults.lua`, which calls `C_PvP.GetActiveMatchWinner`, `IsMatchComplete`, `GetTeamInfo`; `C_PvP.GetScoreInfoByPlayerGuid(guid)` documented; `PVP_MATCH_COMPLETE` event | Lifetime honorable kills only | The player's own score row (`UnitGUID("player")`) and the winner. Never other players' names. |
| Rank progress | `PVPRankFrame` loads for camelot (rank = `C_MajorFactions` faction 2800 renown, read 2026-11-06) | Armory rank and kills | Already partly covered through the Armory. |
| Party status | `GetNumGroupMembers`, `IsInRaid`, `C_PartyInfo` documented | Read for census, raid and guild | Counts and the player's own role only, no names. |
| Achievement criteria | Camelot shows achievements as Legacy Challenges (gated on the legacy renown track); the mainline window calls `GetAchievementCriteriaInfo` | `completion.lua` reads criteria for catalog achievements | Extend to unfinished Legacy Challenge criteria. |
| Zone exploration | `C_MapExplorationInfo.GetExploredMapTextures(uiMapID)`, `GetExploredAreaIDsAtPosition`; `MAP_EXPLORATION_UPDATED` event | Not read | Explored overlay counts per map. |

In-game probe for Carlos (each line is read-only; paste one at a time into chat and send a screenshot of the output):

1. `/run for _,a in ipairs({"MOVEFORWARD","JUMP","ACTIONBUTTON1","ACTIONBUTTON12","MULTIACTIONBAR1BUTTON1"}) do print(a, GetBindingKey(a)) end`
2. With a pet out: `/run local n,t=C_SpellBook.HasPetSpells() print("pet spells",n,t) for i=1,math.min(n or 0,6) do local s=C_SpellBook.GetSpellBookItemInfo(i,Enum.SpellBookSpellBank.Pet) print(i,s and s.name,s and s.spellID) end`
3. With a hunter pet out: `/run print("training",C_PetInfo.GetPetTrainingPoints()) print("loyalty",C_PetInfo.GetPetLoyalty()) print("happiness",C_PetInfo.GetPetHappiness())`
4. `/run local m=C_Map.GetBestMapForUnit("player") local t=C_MapExplorationInfo.GetExploredMapTextures(m) print("map",m,"explored overlays",t and #t)`
5. At the end of a battleground, before leaving: `/run local s=C_PvP.GetScoreInfoByPlayerGuid(UnitGUID("player")) print(C_PvP.IsMatchComplete(),C_PvP.GetActiveMatchWinner(),s and s.killingBlows,s and s.honorableKills,s and s.deaths,s and s.honorGained)`
6. In a group: `/run print(IsInGroup(),IsInRaid(),GetNumGroupMembers(),UnitIsGroupLeader("player"),UnitGroupRolesAssigned("player"))`
7. `/run print("legacy renown",C_MajorFactions.GetCurrentRenownLevel(Constants.LegacyConsts.LEGACY_REWARD_TRACK_FACTION_ID))`

Next after the probe: build each confirmed field as its own addon PR (capture plus contract test, off until the player
turns it on), then Desktop and the owner projection, then a connector section.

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
- 2026-12-18: G2 built on `t3/assistant-sell-advice`, stacked on G1. Draft PR #2101, checks green.
- 2026-12-19: G3 API check done from the CDN (build 71542); the in-game probe list is waiting on Carlos.
- 2026-12-19: with Carlos's go, the parts migration was applied to production and checked by readback. PR #2100 merged
  as 426f8a701 and PR #2101 as 96937a7; both deployed. Before merging, main with #2101 passed the full web and kb suites,
  6 SQL tests on 81 fresh migrations and the PostgREST flow with and without a snapshot. Live: discovery offers
  `read:character read:inventory` (and the old `read:stock`), the 401 challenge asks for both, and `/mcp/public` lists 32 tools.
- 2026-12-21: assistants respect a paused combat history (closeout PR). Open: Carlos's ChatGPT and Claude sign-in (G6),
  the G3 in-game probe, the G4 measurement, and the G5 scope.
- 2026-12-22: PR #2153 merged as 66bb26e and deployed. The Desktop local connector takes `--allow-character` and
  `--allow-inventory` and adds `my_inventory`, `my_sell_advice`, `my_character` and `my_craft_or_sell`; the bundled
  script was run over stdio before merging. The hosted private tools now declare output schemas, so MCP clients receive
  structured content. Live: the 401 challenge asks for `read:character read:inventory` and `/mcp/public` lists 32 tools,
  all with output schemas. Open as before: G6 sign-in, the G3 probe, the G4 measurement, the G5 scope and a Desktop release.
