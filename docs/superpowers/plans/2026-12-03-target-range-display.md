# Target Range Implementation Plan

**Goal** — Show the distance to the targeted mob and optionally tell the player when a chosen attack is in range, near the center of the screen.

**Architecture** — Add an opt-in, local Lua module. Read learned hostile spells and their range metadata when the spellbook changes. Use successful range checks to narrow a yard band, refresh at 5 Hz while a living attackable NPC is targeted, and update immediately on a target change. Register through the TOC and expose the live switch under Everloot General settings.

**Tech stack** — WoW: Forever addon Lua 5.1, Blizzard APIs documented in Forever 1.60.1.71139, Python/Lupa contract tests.

## Behavior

- Show `20–30 yd`, `≤30 yd`, or `>30 yd` as the usable checks allow. Show `Range unavailable` for inconclusive or contradictory checks. A failed spell check with a positive minimum cannot establish which end of its range the mob is outside.
- Show green `In range` or red `Out of range` from the chosen spell's own range check. Show red `Too close` only when the available upper bound proves it. An unavailable spell check gets a neutral label. The display describes distance and spell range only.
- The readout starts locked and click-through below center. `/everloot range move` toggles a drag handle and saves its position. `/everloot range spell <name, link, or ID>` selects a learned hostile spell for this character, and `/everloot range spell clear` removes it.
- Save the enabled state, chosen spell and position locally. Range samples do not enter SavedVariables or the upload. Stop polling when disabled or without an eligible target.

## Tasks

1. Write the Lua contract using the shared stub world. Verify settings opt-in, movement across range bounds, unsupported or secret values, minimum-range ambiguity, target switches, and drag persistence. Run it against the current checkout and confirm it fails on the missing feature.
2. Implement the display in `addon/modules/target_range.lua`, wire the command in `addon/core.lua`, and load the module ahead of settings in `addon/Everloot.toc`. Run the focused contract and document controls in `addon/README.md`.
3. Run the full addon contracts and build a local ZIP using `scripts/package-addon.py`. Inspect the ZIP for TOC and module consistency. In the Forever client, the acceptance pass is walking across thresholds with a melee and ranged character, switching and clearing targets, and repeating a crossing in combat and in an instance. Compare the selected spell's status with its action button and cover Hunter Auto Shot's minimum range.
