# Everloot Profession Leveling Optimizer Implementation Plan

> Use superpowers:executing-plans to implement this plan task by task. Track progress with the checkboxes.

**Goal** — Bring the website's target-skill route into the Everloot add-on, with character-aware training paths, shopping and finished-item sale evidence.

**Architecture** — The existing website catalog builder produces a pinned, attributed catalog for both runtimes. The TypeScript guide remains the reference for skill windows and route construction. Lua 5.1 mirrors the planner rules through shared fixtures. Each platform supplies its own character and quote inputs.

**Tech stack** — TypeScript, Next.js, Lua 5.1, Vitest and the existing Python/Lupa add-on contracts.

**Design** — [Profession leveling and market demand](../specs/2026-11-28-profession-leveling-optimizer-design.md).

## Global constraints

- Reuse the website's recipe windows, rank stops, source attribution, current market controls and URLs. Add Leveling beside Profit under in-game Professions.
- Keep the add-on offline-capable. Run on local character data and existing quote sources. Use player-triggered searches and manual purchases, crafting and training.
- Keep cash spend, uncertain prices and sale evidence distinct. No new upload of personal inventories or sale receipts.
- Keep source build, catalog version, credit and known gaps visible. Respect the existing add-on release and zip rules in [CONTRIBUTING](../../../CONTRIBUTING.md).

## Review focus

- A multi-point craft reaches the trained cap with excess points. Rank training still occurs before further skill gain. Task 2.
- An expensive input appears in several steps. The first use can consume bag stock or the cheapest portion of AH depth only once. Task 2.
- A book or quest behind a higher level or unknown prerequisite cannot appear as an executable next action. Task 2.
- A character changes while a route or Shopping search is pending. No previous-character quantities or queued searches survive. Task 4.
- A profitable listing has no verified paid or estimated sales. Demand remains unknown and the listing still contributes zero to the default leveling recovery. Tasks 2 and 5.

## File structure

| Area | Files and responsibilities |
| --- | --- |
| Source catalog | `web/src/lib/profession-guide-data.ts` is the existing evidence normalizer. New `web/scripts/export-profession-leveling.ts` emits the normalized catalog to `web/src/data/game-data/profession-leveling.json` and `addon/modules/profession_leveling_data.lua`. `THIRD_PARTY.md` and add-on packaging record redistributed facts and licenses. |
| Rules | `kb/src/profession-guide.ts` remains the skill-route primitive. New `kb/src/profession-leveling.ts` adds candidate selection, acquisitions and sequential valuation. New `addon/modules/profession_leveling.lua` implements equivalent Lua behavior. `addon/tests/fixtures/profession-leveling-parity.json` carries shared inputs and expected outputs. |
| Website | `web/src/app/tools/professions/[profession]/page.tsx` and `web/src/app/tools/professions/leveling-guide.tsx` supply the catalog and manual player inputs using the existing layout. `web/src/lib/profession-guide-prices.ts` remains the web quote adapter. |
| In-game | `addon/modules/view_professions.lua` owns navigation. New `addon/modules/view_profession_leveling.lua` owns player input, route display and refresh. `addon/modules/native_crafting.lua` links to the Leveling screen. `professions.lua`, `crafting.lua`, `inventory.lua`, `shopping.lua` and `auctiontab.lua` supply existing runtime behavior. |
| Demand | `addon/modules/gold.lua` and `addon/modules/ledger.lua` retain and query usable receipt identity. Existing `crafting_history.lua` supplies listing observations and `native_crafting.lua` renders them beside Profit. The website keeps its existing AH Ledger adapter and market attribution. |

## Shared contract

`planProfessionLeveling(input: LevelingInput): LevelingPlan` in TypeScript and `Everloot.ProfessionLeveling.Plan(input)` in Lua take the same logical inputs. The pure planner never reads character, time or pricing APIs.

- `LevelingInput` has `professionId`, `fromSkill`, `targetSkill`, `trainedCap`, `characterLevel`, faction, observed prerequisite states, and learned spell IDs plus a known-complete or partial capture flag. Unknown facts are distinct from a known false value. It also carries `allowModeled`, the versioned catalog, a bag count map, and quantity pricing inputs indexed by item ID. An unavailable bag snapshot is represented as unknown. The no-inventory web scenario may explicitly use an empty bag.
- `LevelingPlan` has `status` (`complete`, `conditional`, `blocked`, or `invalid`), `reachableSkill`, `firstBlocker`, ordered `steps` (`trainRank`, `learnRecipe`, or `craft`), a per-item cart, guaranteed leftovers, `purchaseCopper`, `trainingCopper`, and known subtotals. Every blocked or conditional result specifies the reason and skill. Any executable step must be supported by the player's observed state plus earlier executable steps. A valid target equal to the current skill returns a complete empty route.
- Purchasing is a pure marginal lookup against prior cumulative need per item. With a full price ladder it subtracts the cost already reserved for that item. Where multiple procurement sources exist, pick the least-priced covered supply including repeatable vendor supply. Label fallback quotes as estimates. Reuse guaranteed outputs from earlier route actions. Keep the existing optional make-if-cheaper paths available through their current interfaces. A fully unpriced bill is unknown, and a partially quoted bill keeps its known subtotal.
- Catalog v1 defines entries by numeric profession, spell and item IDs. A craft carries verified or modeled windows and guaranteed yield where available. A rank or recipe unlock carries its award ID, source kind, minimum skill and level when sourced, faction or prerequisite where required, one-time fee or required items, and source references. Serialize optional fields as absent and represent deliberately unknown price/eligibility with an explicit state.

### Task 1 — Export the guide catalog and measure coverage

- [ ] Add `web/src/lib/profession-leveling-catalog.test.ts`. Assert that a rank-stop fixture retains its priority, award spell, prerequisite and credit, and that known recipes and caps with missing sources surface as coverage gaps. Export the same pinned input twice and assert identical JSON and Lua. Keep accepted observations out unless they have a pinned, allowed public input.
- [ ] Run `npm --prefix web test -- src/lib/profession-leveling-catalog.test.ts` and confirm the new export contract fails.
- [ ] Build the export script around `buildProfessionGuideData` and the existing client/server-free data helpers. Use pinned game and public facts, apply the repository's source notices to both outputs, and expose the catalog build and version. Derive cap coverage from each profession's source data. Produce a coverage matrix for Alchemy 1–125, 1–250 and all nine site crafting guides through their sourced caps. Flag observed-only acquisition, conflicting client builds, missing source/trainer scope and unknown constraints as gaps or conditional.
- [ ] Run the focused test again and generate twice with `npm exec -- tsx scripts/export-profession-leveling.ts` from `web/`. Compare byte output and verify the generator loads without credentials. Review the JSON/Lua size and confirm the zip's allowlist will carry the generated file and required notices.
- [ ] Commit with signoff after the catalog and source notices agree.

### Task 2 — Add acquisitions, stock-aware route choice and TypeScript parity fixtures

- [ ] Write `kb/test/profession-leveling.test.ts` against the shared JSON fixture and cover each behavior below.
  - A +3 craft at 124 with trained cap 125 earns only the remaining point. The sourced trainer action follows at 125 before any craft advances beyond it. Target 125 does not charge the next rank.
  - Rank training costs 40 copper and is paid once; the same 20-copper recipe is used twice across the plan and its fee is paid once. An owned teaching item is consumed only once.
  - At skill 125 with level 14 and a verified level-15 book requirement, the first blocked step names the book and level requirement, and any preview beyond 125 is conditional.
  - An unavailable faction recipe with a 1-copper craft loses to a usable 4-copper craft at the same skill. A partial recipe capture does not assert that an absent spell is unlearned.
  - Start with two of item 1. Two later steps each need two. The cart needs two units total. With one listed at 5 copper and one at 9, the known total is 14; a truncated ladder with only the first unit reports 5 known and an unknown full total. Fully owned material can win route selection without a unit quote.
  - A craft with 50% modeled chance takes two attempts in expectation for one point. A 9% chance is excluded and a 10% chance is eligible. Guaranteed-only can produce an explicit gap. Unknown yield contributes zero guaranteed reusable stock. A 10,000-copper output ask does not change default route cost.
  - Missing prices, unavailable bags, a stale catalog, and incompatible character/build scope each preserve their own status. An unpriced complete route can appear with a partial subtotal. An unsupported cap does not appear reachable.
- [ ] Run `npm --prefix kb test -- test/profession-leveling.test.ts` and observe the missing planner contract.
- [ ] Implement gates and candidates in `kb/src/profession-leveling.ts`. Keep existing guide callers valid. Use two seeds from the existing route solver, one with direct purchase prices and one with bag discounts for each recipe's first attempt. Exclude a currently unreachable recipe from executable candidates when its blocker is already known. Generate up to six additional candidates by excluding, one at a time, the first six distinct spell IDs used by the two seed routes in route order. Deduplicate identical routes. Split skill edges at trained and future sourced caps. Replay each candidate in route order with cumulative quantities and one-time acquisitions before its first use. If required inputs for acquisition are impossible or unverified, stop the executable prefix at that gate. Compare furthest executable skill, then supported conditional coverage, fewer unpriced units, lower known cash, fewer modeled attempts, and stable spell order. Preserve age/scope at the price boundary. Declare estimates and bounded candidates in both surfaces.
- [ ] Run the focused test plus `npm --prefix kb test -- test/profession-guide.test.ts test/profession-path.test.ts` and `npm --prefix kb run typecheck`. Commit with signoff.

### Task 3 — Bring the planner to Lua and reuse the website guide

- [ ] Add `addon/tests/profession_leveling_contract.py` with the same fixture. Assert exact step kinds and IDs, integer quantities/copper, blockers and status, and expected crafts within 1e-8. Register the contract in `addon/tests/run_all.py`.
- [ ] Add website tests in `web/src/app/tools/professions/leveling-guide.test.tsx`. Enter owned materials, cross a verified rank cap and assert that the ordered training row, cash subtotal, and reduced cart render. Check real site data in the Alchemy page test and retain the existing controls, share URLs, optional modeled skill-ups, and existing guide modes. Users can skip manual state or supply current cap and learned recipes.
- [ ] Run the focused contracts to see both new paths fail. Implement `Everloot.ProfessionLeveling.Plan`, load its data and rules in `addon/Everloot.toc`, and wire the existing website guide's materials route to the shared solver. Keep alternative return models available with their current labels and semantics. Website market data uses the existing provider, market and price selector.
- [ ] Run `python addon/tests/profession_leveling_contract.py`, `npm --prefix web test -- leveling-guide profession-guide profession-guide-shopping`, and `npm --prefix web run typecheck`. Check that the website's cart and displayed actions come from the selected route together. Commit with signoff and package under the repository's version rules when TOC changes.

### Task 4 — Wire in-game Leveling, live updates and Shopping

- [ ] Extend `addon/tests/view_professions_contract.py`, `addon/tests/native_crafting_contract.py` and `addon/tests/shopping_contract.py`. Verify Leveling opens for the correct profession, a skill gain and bag loss replace the active plan, a completed scan refreshes prices, learning confirms a pending trainer step, wrong-character state is discarded, and a pending Shopping search invalidates on plan or scope change. Confirm a trainer-only supply is not sent as an AH purchase.
- [ ] Confirm tests fail by running the three focused Python contracts. Implement `Everloot.OpenProfessionLeveling(professionId)` and the new view with the current and target skill, typed training and craft rows, and the cart. Read current skill and cap through the profession book or own profession window, learned spells from `CraftingPlan.Known` and live capture, owned stock from `Inventory.CurrentBags`, and prices from `Crafting.Context` and `CraftingHistory.Quote`. Recalculate on the existing own-profession refresh, skill/learn, bag and completed-price events while relevant. Coalesce notifications, key snapshots by character, profession, realm and house, and drop stale work before publishing.
- [ ] Add a `leveling` Shopping source using current read-only cart rows and the existing `Shopping.Search` and invalidation token. A player action opens the source or searches a missing AH line. The cart already accounts for stock, so Shopping does no second bag deduction. Never write it into a manual list or saved recipe plan. Keep the selection valid after a bag change or replan. Persist only the target per character and profession if a default alone fails the acceptance flow.
- [ ] Run the three focused contracts and `python addon/tests/run_all.py`. Verify load order, the small window, unavailable client APIs, and no extra scan or search initiated on a refresh. Commit with signoff.

### Task 5 — Add finished-item sales evidence beside Profit

- [ ] Extend `addon/tests/ledger_contract.py`, `addon/tests/native_crafting_contract.py` and the website profit tests. Cover a paid realm receipt for six units and 120 net copper, a pending receipt, a wrong realm, a legacy ambiguous name, a receipt outside the time window, and the same item listed with no usable demand data. Expect 6 units, 1 receipt and 20 net copper per unit only in its eligible window. Test sourced zero and missing sales/day as distinct web states.
- [ ] Add `Ledger.PaidItemSummary(realm, itemId, fromTs, toTs)` and reuse it in Profit and Leveling. Use an authoritative invoice ID if the client provides it. Otherwise test whether the existing sold notice carries an item link and carry its ID forward only when the paid letter can be matched to that notice unambiguously. Legacy name-only rows stay usable in existing ledger views and do not feed item-ID demand. If verified identity is unavailable, keep personal demand unknown. House display requires explicit evidence. Do not use the current AH visit to infer the house of a paid letter.
- [ ] Use existing loaded ledger data to show last 24h and 7d units, count and average net. Show completed scan listings separately, with age. On the existing web AH Ledger views, check that provider-estimated sales/day retain market and attribution and that unavailable rates render unknown. No personal upload, provider export or new service.
- [ ] Run the two addon contracts, `npm --prefix web test -- ahledger crafting-profit`, and `python addon/tests/run_all.py`. Commit with signoff.

### Task 6 — Validate and roll out through full supported caps

- [ ] Exercise Alchemy end to end against the released client build: start below a trainer gate, plan to 125, revise to 250, buy a real shortfall or use existing stock, observe a skill gain and a modeled miss where practicable, learn a recipe and train the next cap. Check the estimate, actual cart change and live evidence labels at each point.
- [ ] Run the coverage matrix for every crafting guide and an in-game acceptance slice for each distinct acquisition type. Include First Aid and Cooking, a book, a quest or specialization blocker, and known trainer fee versus unknown fee. Keep unverified bands explicit and enable each profession only after the matrix covers its supported caps.
- [ ] Run both existing planner contracts, all addon contracts, affected web/KB suites and typechecks. Package under `scripts/package-addon.py` and verify the catalog and third-party notices in the archive. Record exact build, realm/house, examples, limits and remaining gaps in the add-on acceptance notes. Ship via the normal release workflow after acceptance.

## Preview verification

The versioned catalog includes all eight crafting professions. A catalog-only Lua run with prerequisites assumed reached 300 for Alchemy, Blacksmithing, Cooking, First Aid, Leatherworking, and Tailoring. A later check recovered Engineering Expert and Artisan training from the pinned trainer exports and verified the Engineering route through 300. Enchanting has all caps in the client tier but stops at 150 when the player needs an unsourced rank upgrade. Actual character eligibility can stop any route earlier.

The Alchemy contract uses the bundled 1.60.1.71139 data and verifies 1–125 and 1–250, including the exact order of rank spells. The client API harness verifies opening the Leveling view, updating the target, changing bag quantities, and refreshing an AH plan across house changes. The website adds an opt-in character route to the public guide.

Live acceptance remains open for a real character's bag, skill gain and trainer flow, the client-provided sale notice shape, and layout in the Forever client. The preview is a separate test archive and the released ZIP stays at its original bytes.
## Character links and acquisition eligibility follow-up

- Preserve the existing route and shopping interface for generic guides. Test that public plans omit offers with unmet requirements and choose the lower total shopping cost when intermediate crafts can be reused.
- Extend the existing character planner and portable catalog with offer-specific standing and costs. Verify the same locked, eligible, learned and spent-currency cases in the TypeScript and Lua parity suite.
- Reuse the owner-verified Armory link and show its saved rank, cap, faction standings and completed quests. Verify that changing characters refreshes the planner and that inaccessible links cannot supply its inputs.
- Rebuild the generated catalogs and run web, KB and addon contracts. Keep the existing addon installed until the separate live acceptance and release process.
