# Everloot player workflows

This work takes the six priorities from the [Kovarel analysis](../../../research/2026-12-08-kovarel-website-analysis.md) into Everloot's existing WoW: Forever pages. A player should be able to act on an item, encounter, patch, or market price without repeating the lookup on a second site.

## Approach

Extend the tools players already use and connect them through existing entity IDs and URLs. This preserves Armory, raid planning, account privacy, and the established design system. A separate all-in-one dashboard would require users to learn a new entry point. Building every calculator before adding the links would delay the workflows we can already support.

Use Everloot's approved evidence, current client build data and explicitly sourced official guidance. Preserve the public item visibility rules, character consent, the distinction between official and community prices, and the meaning of unavailable data. Keep the implementation in review until verified. Full simulated rankings require game validation independent of code completion.

## First implementation cycle

| Work | First player outcome | Verification |
| --- | --- | --- |
| Spec gearing and upgrades | Compare actual item or equipped slot candidates with visible stat differences and acquisition links. A reviewed spec guide can link its recommended and accessible picks into that comparison. | Same-slot candidates render, unsupported or unavailable stats stay unknown, and existing source links resolve. |
| Raid preparation | Use the existing Phase 1 listing as a prep entry point for encounters, access instructions and the Raid Planner. Start with sourced Onyxia access and expose the current state for the other two raids. | The route exposes useful actions before unlock, without claiming unavailable encounters or access requirements. |
| Economy | Carry the selected supported realm and house from one existing market surface into the profession surface so a leveling or reagent calculation starts in the right context. | A selected house survives navigation, invalid or missing prices remain unknown, and existing pricing logic is reused. |
| Quest and item answers | Copy a TomTom command for a confirmed quest giver or turn-in position, even when map art is unavailable. | Quest page tests prove correctly scoped commands and hidden actions for unconfirmed pins. |
| Patch changes | Show a compact selection of before/after entity changes on the matching Forever build entry in the Changes feed, with a link into each known public entity. | A matched build gets its own changes. Other builds and forum posts do not inherit them. The source and link preserve existing publication rules. |
| Simulation and combat | Use the existing simulation-export and engine research to put one verified calculation or repeatable profile handoff in a player-facing location. | An appropriate known fixture reproduces the calculation or export. Any estimate states its assumptions, and public rankings wait on the native-log evidence. |

The worktree is shared. Each implementation owner takes a separate surface and coordinates tests through the registered workspace guard. Record findings and remaining data or native game dependencies in the shared Everloot handoff.

## Next implementation cycle

| Work | Input to verify | Outcome |
| --- | --- | --- |
| Spec gearing and upgrades | Pick one spec and measure which obtainable items have public, same-build stats and acquisition evidence. At review time The Unstoppable Force, Drakefire Amulet and Lionheart Helm returned no confirmed stat amounts in the public item snapshot. | One reviewed pre-raid gear path with an obtainable alternative per supported slot, clear source and availability, and a link to compare the equipped item. |
| Raid preparation | Read current Blizzard guidance and the first observed encounters after unlock. Resolve each raid's entry requirements, lockout and available loot before adding more preparation steps. | A per-raid checklist built from current instance data, the existing Raid Planner, and the confirmed entry steps. |
| Economy | Capture an actual Waylaid Crate and a Craftsman's Writ with required items and counts, resulting rewards, and build. Match them to a price source for one real market. | A price and reward calculation for those two worked examples, with absent prices visible and no cross-house substitution. |
| Quest and item answers | Check newly captured objectives and rewards through real quest accept and turn-in. The sample needs to distinguish all rewards from a choice of one. | The quest and its acquisition sources can show the complete verified sequence without weakening evidence rules. |
| Patch changes | Find the typed before/after payloads already safe to publish for items and spells, and distinguish a build comparison from a server-only hotfix. | A browsable set of linked changes with the source on each row. |
| Simulation and combat | Use the separate Desktop simulation owner's current candidate for one real level-60 Human Mage export and a matching native combat sample. Acquire a direct source or a controlled measurement before encoding a cap. | A reproducible one-spec scenario with a recorded build and explicit assumptions. Rankings follow only after the scenario has been compared with measured gameplay. |

### Fire Mage headgear pilot

The level-60 Mage Armory equipment panel opens the existing comparison with the equipped headpiece selected. The player searches the public item catalog for alternatives with a Mage-compatible head slot and a known required level of 60 or below. The starting list prioritizes items that players have reported obtaining as loot. The URL carries item IDs and search choices so the comparison can be shared.

Selecting a piece shows the existing same-build stat comparison and its acquisition options. Observed drops and waypoint commands follow the same evidence rules as item pages. A price belongs to the chosen realm and house and carries its scan date. Stat coverage in the public sample supports comparison of known facts, with ranking deferred until the relevant stats and model can be verified.

The parallel Onyxia check connects the website's faction-specific access route to the addon, where players can see their own attunement progress and set an available waypoint. The raid entrance remains a live check after the scheduled opening.

### Delivery costs and one-time writs

The [delivery calculator](../../../web/src/app/tools/professions/delivery-cost/page.tsx) compares up to four alternative bundles using the player's item quantities, entry cost and reward. It accepts entered prices or a recent Everloot market value for the chosen realm and house. A missing or stale quote leaves the total unknown. Combined-material bundles can use an entered bundle total. No individual delivery payout is assumed by the calculator.

The addon reads the current character's quest-log flags on hover for Golden Scale Gauntlets writ item 264078, which starts quest 94278. The status stays outside the cached price rows and updates with the quest. A false completion flag means no completion is recorded. The in-game acceptance check needs a character who has turned in that writ since Blizzard made writs one-time.

### Equipped headgear on Armory

The public level-60 Mage profile opens a dedicated, ad-free headgear page. It reads the visible character and their equipped head slot on each request, draws Blizzard's stored tooltip with its credit and read time, and lets the player choose a separately eligible Everloot alternative. The candidate's tooltip, reports and acquisition panel use the item visibility rules. The two cards keep their original sources, and the standalone compare still calculates differences for independently confirmed stats on the same build.
