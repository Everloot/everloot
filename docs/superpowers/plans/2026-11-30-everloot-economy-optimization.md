# Everloot Economy Optimization Implementation Plan

**Goal:** Help a player choose a craft or farm, see whether their current prices support the decision, and understand what they earned afterward.

**Architecture:** Extend the existing crafting evaluator, market history, and local gold ledger. Keep auction listing prices, projected returns and confirmed receipts distinct from capture through display. Put each change in the existing screen where the player acts.

**Tech stack:** Lua 5.1 contract tests, TypeScript and Vitest, Everloot SavedVariables, and the existing Desktop App where owner-linked sync already applies.

**Research:** [Addon and asset audit](../../../research/2026-11-29-forever-addon-and-asset-audit.md). This plan covers the economy work first and gives independent follow-ups for farming and player history.

## Baseline on November 30, 2026

- Public `0.3.34` Alpha at `48d8efb69`. All 63 addon contracts passed locally. These exercise mocked client events and Lua behavior. They do not establish live behavior.
- [#1707](https://github.com/Everloot/everloot/pull/1707) is draft at `8ef16a9bb`, with seven hosted checks passing and live QA pending. [#1708](https://github.com/Everloot/everloot/pull/1708) is draft at `a2710a1ce` with one failing `verify` check. The release handoff attributes it to the existing ZIP comparison against the unreleased parent.
- Craft Details already shows **what a chosen quantity would have cost in your last full scan**, including insufficient and truncated depth. The display uses the recipe's material requirement for the selected craft count. Shopping already knows the shortage. The next change links those two existing facts and adds a minimum sale-price calculation. [Current depth display](../../../addon/modules/native_crafting.lua#L141) · [Depth calculator](../../../addon/modules/crafting_history.lua#L229) · [Shopping handoff](../../../addon/modules/shopping.lua)

## Worktree progress

- Break-even sale price and full-scan shortage pricing are implemented locally. Native Craft Details uses the buy-all estimate shown there. The web planner uses the selected route's material value. Auction House Shopping prices this character's remaining bag-adjusted shortage from an eligible full scan of the current house.
- Verification passed 63 addon contracts, 74 targeted web tests, and web typecheck. The integration fixtures cover house changes, a partially priced shortage and inventory changes. Live panel layout and the recipe-to-Auction House handoff still need in-game verification. Settlement tracking is pending.

## 0. Finish the current live acceptance in its owning release

- [ ] Verify the installed #1707 candidate in WoW: Forever `1.60.1`. Record the client build, addon version, archive hash and exact observations. Complete the skill-up and bag refresh, Recipe Plans → AH Shopping, and item-linked paid mail receipt checks. Recheck the merchant tooltip, Bag Check and known Enchanting source limitations in the existing checklist. [Profession profit acceptance](../../2026-11-27-profession-profit-acceptance.md)
- [ ] Apply the existing live-QA hold. Verify the stacked #1708 candidate separately, including a gated recipe with and without the character's required standing or currency. Resume packaging through the owning PR when its current conditions are met.

## 1. Show a batch's minimum viable sale price

**Files:** [Addon evaluator](../../../addon/modules/crafting.lua), [native Craft Details](../../../addon/modules/native_crafting.lua), [web evaluator](../../../web/src/lib/crafting-profit.ts), and the existing [crafting parity tests](../../../web/src/lib/crafting-profit.parity.test.ts) and [native contract](../../../addon/tests/native_crafting_contract.py).

- [ ] Pin the math with the same cases in Lua and TypeScript. At a total material cost of 3,744 copper and one guaranteed output, the minimum at 5% is 3,942 copper per unit. At two outputs it is 1,971 copper per unit. At 15% and one output it is 4,405 copper. In each case, the next lower whole copper fails after the same batch rounding used by the existing evaluator.
- [ ] Add the inverse of the existing batch proceeds calculation beside the Lua and TypeScript evaluators. It consumes total material cost, verified fixed output count for the batch, and the selected house cut. It returns the lowest whole-copper gross unit price that covers material cost after the cut. Missing cost, unknown house, variable or unknown output, and invalid quantities leave the threshold unavailable for this first slice. Zero material cost may be shown as such instead of a zero-price posting suggestion.
- [ ] Show the threshold beside the existing output quote with its source and age. If a usable fresh quote is below threshold, state the difference. For stale or age-unknown quotes, retain the threshold when the cost basis supports it and label the comparison as old or age unknown. Show refundable deposit exposure separately where the existing UI has it. An estimate does not change the entered post price.
- [ ] Verify with `python -X utf8 addon/tests/crafting_contract.py` and `python -X utf8 addon/tests/native_crafting_contract.py`. Run `npm test -- src/lib/crafting-profit.test.ts src/lib/crafting-profit.parity.test.ts` from `web` after installing that package's dependencies. Verify actual display and hover space in-game on a faction house and Blackwater when each is reachable.

## 2. Put shortage cost in the existing shopping handoff

**Files:** [Shopping](../../../addon/modules/shopping.lua), [Auction House tab](../../../addon/modules/auctiontab.lua), [depth calculator](../../../addon/modules/crafting_history.lua), and [crafting integration contract](../../../addon/tests/crafting_integration_contract.py).

- [ ] Price the **remaining purchase quantity** from the existing recipe plan using `CraftingHistory.Quote(realm, house, itemId, quantity, now)`. Render the amount covered, known cost and scan age beside the shopping row. Retain the existing click to search the live Auction House for that item. Label this amount from the latest eligible scan as a scan estimate. Leave pricing blank when no eligible same-house book exists.
- [ ] Verify a 12-unit shortage with 5 at 100c and 4 at 120c. Show 9 of 12 priced at 980c. With a complete price ladder show 3 unfilled. With a truncated ladder say the last 3 are unknown. Also verify that picking up two reagents updates the shortage, and switching houses cannot reuse the previous book. Run `python -X utf8 addon/tests/crafting_history_contract.py` and `python -X utf8 addon/tests/crafting_integration_contract.py`.
- [ ] Re-test the actual recipe → Shopping → native listing path. At the output quote, verify the Magenta Dye case where a newer quote crosses the floor. Capture the price-age label, the quantity shown, and the number of screens the player crosses. Use the existing estimate and proof of price where available before considering live order-book integration or posting queues.

## 3. Show what actually settled

**Files:** [Gold event capture](../../../addon/modules/gold.lua), [local ledger](../../../addon/modules/ledger.lua), [Gold view](../../../addon/modules/view_gold.lua), and [web sale report](../../../web/src/app/tools/auctions/activity/sale-report.tsx).

- [ ] Start with the existing paid receipts. Show paid units, net proceeds and available evidence on an item row without implying all sales came from the displayed craft. Keep pending notices distinct. Exact item identity takes priority. Ambiguous name-only receipts stay unlinked unless the client supplies sufficient proof.
- [ ] Add deposit-loss accounting only where an observed event reliably matches a posting. Keep held deposits, refunds, confirmed loss and unresolved closure visible as distinct states. Replaying a duplicate receipt must leave totals unchanged. An item that disappears from My Auctions without a disposition stays unresolved. Old rows without a posting identifier continue to show the money they actually establish.
- [ ] Use `python -X utf8 addon/tests/gold_contract.py`, `python -X utf8 addon/tests/ledger_contract.py`, and the web `src/lib/sale-cycles.test.ts` target. Exercise a partial commodity sale, a late receipt, duplicate delivery, one cancellation and one expiry. Confirm a 100c refund on a 950c net sale remains 950c proceeds. Show profit only when cost and settlement are attributable. Choose a cost-basis method after real partial-sale and transfer evidence exists.

## Independent follow-ups

| Order | Change | Proof of value and correctness |
| --- | --- | --- |
| 4 | Improve `/everloot gph` before adding a new tracker. Compare vendor and eligible market estimates, improve saved-run browsing, and reuse existing gold and source views. | Replay solo and group runs, pause and logout. A price refresh can change an active estimate while completed run values remain frozen. Run `addon/tests/gph_contract.py`. |
| 5 | Add one sourced farm comparison for a known house and level band. Show what can be estimated per eligible loot window, with quote age and sample. Show hourly value only when pace uses the same denominator or the conversion is measured. | Give the same sample two explicit pace inputs. The rates and eligibility stay stable, while projected hourly value changes. Check sparse samples, no-price rows and unconfirmed sources in `web/src/lib/farming.test.ts`. |
| 6 | Test a private last-dungeon-run card with existing owner-linked encounter summaries. | Verify ownership, link withdrawal and an incomplete run. Connect the card to existing progression. Defer fight timelines and new participant data to a dedicated decision. |

Auctionator and CraftProfit Forever are useful coexistence tests for the first two slices. Cashbringer and DaylightMogul inform the ledger cases. GoldScout and Staniel inform the farming work. A replacement Auction House, broad auto-pricing, full inventory accounting and PvP radar are separate product decisions. Continue with existing owner-linked privacy and separate source policies when using public Blizzard or third-party market data. [Data policy](../../DATA_POLICY.md) · [Source ledger](../../sources/LEDGER.md)
