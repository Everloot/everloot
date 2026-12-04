# One gameplay answer across Everloot

Draft for product review · December 4, 2026

## The gap

The Cooking worktree puts the Artisan unlock in site search and the Cooking guide. The guide reads rank stops from the profession catalog. Search repeats a compact version of the answer in its own query routing. The live agent reads a different path. Each surface can be individually useful while giving a player a different next step. [Site search guidance](../../../web/src/lib/search-guides.ts) · [Cooking guide](../../../web/src/app/tools/professions/cooking-training.tsx) · [Profession guide data](../../../web/src/lib/profession-guide-data.ts)

On December 4, the live `answer_sources` call for “Where do I train Master Cooking in WoW Forever as Horde? I'm at 225 Cooking.” returned a launch-date fact and historical Cooking articles, and marked location evidence unavailable. The live `profession_path` call from Cooking 225 to 235 returned two recipe steps and no gaps at the December 4 09:01 UTC snapshot. It had no character cap input, so it answered a skill-range question. Neither response told the player how to unlock a cap of 300. [Public MCP documentation](https://everloot.app/docs) · [Profession tool implementation](../../../kb/src/mcp-server.ts) · [Evidence selection](../../../kb/src/answer-sources.ts)

## What Everloot owns

Everloot should turn a player goal into a sourced next action. One gameplay evaluator resolves the subject, applies the relevant game rules to the requested context, and returns the steps the player can take with the evidence attached. The website can display this directly. A language model can interpret a sentence or explain the result. The evaluator owns which prerequisites apply, which steps are available, and which parts of the answer are unknown.

| Question | What Everloot decides | What the player can do |
| --- | --- | --- |
| “Master Cooking, Horde, skill 225” | Resolve the Artisan rank. If the player reports a trained cap of 225, put the shared quest unlock before crafts that need a higher cap. With faction known, show the Horde lead and preserve that it is a lead. With cap unknown, present the unlock conditionally. | Open Dirge on the map, see the quest items, jump to the leveling plan after the cap is unlocked. |
| “How do I enter Onyxia as Alliance?” | Resolve current Forever attunement, show the Alliance route, and distinguish published steps from completion the player has confirmed or explicitly shared. | Open the next quest or dungeon and the current entrance requirements. |
| “I need 20 more cloth for this recipe” | Compute remaining quantities from the recipe and inventory the player provided. Keep a market, source, and date on any estimate. Preserve missing quotes as unknown. | Open the shopping list, see a vendor or drop source, or check the chosen house. |

## First interface

Implement one operation for **profession training**. It receives a verified profession ID, a desired rank or cap, and optional character level, current skill, trained cap, faction, and relevant quest state. The resolver maps phrases such as “Master Cooking” to the documented Forever rank before calling it. The same operation accepts the guide's known ID directly. Public requests can be anonymous throughout.

Return the rank being unlocked, the next applicable step or conditional instruction, alternatives when faction is unknown, required items keyed by game ID, and evidence for each actionable claim. An action is a named destination with its relevant context, such as a quest, NPC, map point, or profession plan. Keep these distinct outcomes:

- **Known next step.** The supplied context and evidence support the instruction. A player who already has a 300 cap gets the appropriate leveling path.
- **Conditional step.** The answer depends on a missing cap, level, faction, or quest state. Show both paths when they are short. Ask only when the missing input materially changes the next step and the interface cannot show both.
- **Insufficient evidence.** State what is unknown and give the nearest supported route. A missing observation is not a zero, a failed prerequisite, or a reason to reuse historical lore as gameplay.

Each actionable claim carries a source, date or build, and the applicable evidence status. Observed NPC location, licensed quest reference, and current-client data can support different parts of one result. Preserve the corresponding publication rules and credit for each part. The decision to use an optional breadcrumb versus a mandatory predecessor must have its own evidence. [Data policy](../../DATA_POLICY.md) · [Source ledger](../../sources/LEDGER.md)

## Build order

1. **Share the Cooking decision across the guide and site search.** Reuse the existing profession rank stops and the rank-gate evaluation in the profession leveling engine. Extract the approved Cooking facts now embedded in the page and search copy into the smallest shared input. Keep source loading at its existing boundary. Both surfaces should render the same requirements, quest IDs and destination. No new service is required. [Current rank engine](../../../kb/src/profession-leveling.ts) · [Catalog boundary](../../../web/src/lib/profession-leveling-catalog.ts)
2. **Use that result in MCP and Chat.** Start with the existing `answer_sources` evidence path for recognized training questions. Consider a separate typed tool only if clients need the action structure or context that the existing tool cannot carry compatibly. `profession_path` still answers the recipe-range job. Pair it with a training check when a requested plan crosses an explicitly supplied cap. Chat and `/ask` can use the shared answer through the existing tool transport. [MCP handler](../../../kb/src/mcp-server.ts) · [Chat caller](../../../web/src/lib/chat/agent.ts)
3. **Try the same action pattern on one different task.** Use Onyxia attunement to check whether evidence, sequenced steps and missing-context behavior work for quests. Keep profession-specific rank rules in the profession module. A materials workflow is a later case with different inventory and price inputs. Avoid a shared workflow engine until several real callers need one.

## Evidence that it works

- Run one fixed set of questions through search, the guide's input, and the agent path. Include Master and Artisan, Horde and Alliance, unknown faction, capped and uncapped characters, under-level characters, and missing data. A question about a recipe named “Cooking” or historical Outland Master training should preserve its own intent.
- For the same context and source snapshot, compare stable IDs, condition, next action and evidence status. Compare those fields instead of the prose. The first supported action must remain available with the model disabled.
- Add the Cooking cases to the existing question bank. Score **correct next step with evidence**, **honest missing context**, and **wrong action** separately. A matching title, a keyword hit and an archive citation earn no next-step credit. Use existing aggregate counters where they answer the question. Any new retained query, identity, or character context requires its own decision. [Existing answerability evaluation](../../evals/question-eval-2026-11-10-answerability.md) · [Question ledger policy](../../DATA_POLICY.md#the-question-ledger)
- Keep the release criterion practical. A Horde player asking about Master Cooking at 225 can see the unlock, click the NPC or map, and reach the right profession plan from search, guide, or agent. Verify that a published path cannot present a post-cap recipe as the immediate action when the caller explicitly reported a lower cap.
