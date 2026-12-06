# Auction and Character Tools Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement each slice. Steps use checkboxes. Record tested behavior and open live checks on the Everloot work board.

**Goal** — Give Forever players a complete workflow for researching, buying, posting and verifying results, plus a private character overview they can share deliberately.

**Architecture** — Extend the existing Auction House and Characters windows. Reuse Everloot's market identity, dated asking prices, ledger receipts and share-card rendering. Keep the release order visible in the [Everloot work board](https://github.com/orgs/Everloot/projects/1).

**Tech stack** — Lua 5.1, Forever Interface 16001, SavedVariables, Python addon contracts and the existing TypeScript showcase.

## Global constraints

- Each purchase or posting uses the game's native confirmation. Presets act on the active item and only on an explicit Apply click.
- Preserve distinct realm and auction-house identity, including Neutral. Label ask prices, invoice proceeds and realized profit separately. Leave unknown or ambiguous costs unpriced.
- Keep presets and the roster private. Reuse existing share settings and exclude gold and other characters from a shared card by default.
- Keep Blizzard API auction data on its dedicated web pages. Guild scan sharing and a downloadable price pack remain parked under the December 4 decision.

## Review focus

- Changing to another item variant, closing the Sell tab, or changing houses must invalidate the old selection or preview before it can be used.
- A listed quantity beyond available inventory or a price the house cannot represent must be rejected before any Sell fields change.
- A missing receipt quantity, unmatched acquisition, expired history, or uncertain transfer must never produce a profit or per-unit amount based on guessed units.
- An unavailable death counter stays unknown and percentages are never derived by subtracting PvP deaths from all deaths.
- A quote that is stale, insufficient, from the wrong house or changed since review must never authorize a Buy action.

## 1. Saved posting presets, proposed for 0.3.39

The local UI and records live in `addon/modules/sell_presets.lua`. `sellcheck.lua` attaches to both native Sell frames. `auctionmarket.lua` exposes the same item identity used for depth, and `prices.lua` exposes the existing low price date. `addon/tests/sellcheck_contract.py` exercises the native integration. Load the module through `addon/Everloot.toc`.

- [x] Write the contract for named 20- and 100-unit presets for one item, edit and delete, reload, and click Apply. Assert that the native client receives quantity, fixed unit price and duration only, and requires its own Post. Prove cross-variant isolation, changed item/house, unavailable quantity and unsupported copper pricing.
- [x] Run `python addon/tests/sellcheck_contract.py` and verify the new assertion fails without the feature.
- [x] Attach `Everloot.SellPresets.Attach(frame)`, refresh it from native updates, and keep values in `EverlootDB.sellPresets` grouped by native item key. Preview gross proceeds, the selected house's cut, current deposit, and an observed ask with its source and age. For commodity purchases with recorded history, label the historical average independently.
- [x] Run the focused contracts and all 69 addon contracts on the local source. Record the QA archive with the build receipt.
- [ ] Compare native-only and Auctionator-enabled posting on the exact Forever client. Test cancellation of the form before Post, then check one real paid receipt in the existing QA session.

The [Forever UI source for build 1.60.1](https://github.com/Gethe/wow-ui-source/tree/e52e9b10ac9a55e7e3a7956f407da0872bf8a922/Interface/AddOns/Blizzard_AuctionHouseUI/Shared) defines `QuantityInput:SetQuantity`, `PriceInput:SetAmount`, `Duration:SetDuration`, `GetMaxQuantity` and the commodity and item deposit APIs. Where the runtime shape is unsupported, keep the native form available and omit Apply.

## 2. Verify receipts and calculate realized profit, proposed for 0.3.40

Files: `addon/modules/gold.lua`, `addon/modules/ledger.lua`, `addon/modules/view_gold.lua`, `addon/tests/gold_contract.py`, `addon/tests/ledger_contract.py` and `addon/tests/view_gold_contract.py`.

- [ ] Collect a commodity and a non-commodity invoice in game and compare against the native counters and the resulting net proceeds. Include a separate vendor sale, a partial sale, and both mailbox collection paths when possible.
- [x] Open a paid sale from Gold and show its own gross, cut, net, returned deposit and observed mail credit. Keep legacy unknowns visible and show earlier purchases as context. Exercise distinct partial sale invoices, returned deposits and duplicate money notifications with fixtures.
- [ ] Use a verified cancellation or expiry fixture to cover [lost deposits](https://github.com/Everloot/everloot/issues/6). Assert a reload or repeated mail read cannot record a deposit twice. Keep refunded deposits out of costs.
- [ ] Add a paid-sale drill-down using existing receipt identifiers. Match only known quantities and stable item/character identity. A recorded buy of 20 followed by two paid sales of 10 must consume that quantity once. Leave ambiguous legacy rows visible with unknown costs and no inferred profit.
- [x] Add same-character purchase context when hovering a paid sale. The prior receipts are filtered by name and time. They provide context while the cost of the sold units remains unknown.
- [ ] Compare derived results to invoice copper values and verify that remaining inventory is separate from realized profit. Run the gold, ledger and Gold view contracts before full addon verification.

## 3. Share an own-character overview

Files: `addon/modules/view_characters.lua`, `addon/modules/wealth.lua`, `addon/tests/roster_contract.py`, `web/src/lib/character-showcase.ts` and its existing showcase contracts.

- [x] Add a manually opened card for the selected roster character with a copyable text summary. The preview covers the roster. Give the player controls for professions, progression and gold. Verify gold starts off, hidden fields are removed from the summary, and a second character never inherits the first character's data or choices.
- [x] Add an on-demand Wealth tab to Characters. Use the existing private game-statistics snapshots and display how many recorded characters contributed to each account total. Peak gold stays per character.
- [ ] Verify native quest, kill and death counters before adding them. Preserve the game's exact scopes for total and PvP deaths. Show which logged-in characters contribute to private account totals and sum only compatible counters.
- [ ] Extend the existing share-card preview to let the player choose which milestones are shown. Verify rendering for hidden gold, hidden alts, and a withdrawn share. Reuse the current private character and public showcase settings.
- [ ] Record signed-in and offline in-game acceptance independently, including ordinary Inspect with the local preview closed. Keep lifetime gold distinct from recorded auction sales and realized profit.

## 4. Market discovery and capped buying, proposed for 0.3.41+

Files: `addon/modules/auctionmarket.lua`, `addon/modules/auctiontab.lua`, `addon/modules/crafting_history.lua` and `addon/tests/auction_tab_contract.py`.

- [x] Add a searchable, sortable table next to the Market treemap. Keep the snapshot date and missing change visible. A row opens existing item history and depth.
- [x] Extend the active shopping list's watches with complete scans of the same house. Show the matching ask with its scan time in Sniper. Notify when a watched price first qualifies or qualifies again after a full scan puts it above the cap. Skip stale scans and incomplete reads. Verify repeated scans do not duplicate an alert.
- [x] Show the wanted quantity covered under the saved cap and its estimated cost from complete current-house commodity results. Show it both in Sniper and in the native Buy price details. Price the cheapest available units first and exclude the player's own listings.
- [ ] Verify a full and a partial fill in the live client, including a quote that expires while Buy stays open. Keep Blizzard's purchase confirmation. Evaluate whole-stack estimates separately for non-commodities.
- [ ] Measure first-session coverage, browse-to-post clicks and whether a player needed another addon to finish a trial. Use the existing Blackwater comparison on the web until both in-game markets have usable timestamps and coverage.

## 5. Accessibility and first-use follow-through

- [ ] Reconcile [window accessibility](https://github.com/Everloot/everloot/issues/930) against the shipped resize grip and test only remaining gaps through the existing window contracts.
- [ ] Reconcile [the bare command](https://github.com/Everloot/everloot/issues/1230) with the existing planner entry. Preserve explicit planner and window commands and verify documented first-run behavior.

The [Forever IRS comments](https://www.curseforge.com/wow/addons/forever-irs/comments) support the receipt, first-use and character acceptance cases. The [Goonberg release history](https://github.com/gusnino123/goonberg/releases) supports the trading comparisons. [TSM Shopping Operations](https://support.tradeskillmaster.com/en_US/tsm-addon-documentation/tsm-addon-shopping-operations) and [TSM Ledger](https://support.tradeskillmaster.com/en_US/tsm-addon-documentation/tsm-addon-ledger) provide examples of saved price caps and receipt drill-down.
