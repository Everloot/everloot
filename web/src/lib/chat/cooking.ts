import { COOKING_INGREDIENTS, DIRGE_POSITION, cookingTrainingQuestion, type CookingTrainingData } from "../cooking-training";
import { mapHref } from "../map-view";
import type { ChatReply } from "./agent";

export function cookingReply(question: string, data?: CookingTrainingData): ChatReply | null {
  const route = cookingTrainingQuestion(question);
  if (!route) return null;
  let text = `See [Cooking training](${route.href}) for rank requirements, trainer locations and quest steps.`;
  if (route.artisan && data) {
    const { cap, nextCap, quest } = data;
    const ingredients = quest.requirements.map(({ itemId, count }) =>
      `- ${count} × [${COOKING_INGREDIENTS[itemId] ?? `Item ${itemId}`}](/database/items/${itemId})`);
    text = [
      `To raise your Cooking cap from **${cap} to ${nextCap}**, take [Clamlette Surprise](/database/quests/6610) from **Dirge Quikcleave** at the Gadgetzan inn in Tanaris. You need **character level ${quest.minimumLevel}** and **${cap} Cooking**. Both factions turn it in to Dirge.`,
      `[Open the Gadgetzan map pin · ${DIRGE_POSITION.x}, ${DIRGE_POSITION.y}](${mapHref(DIRGE_POSITION)})`,
      "", "**Bring to Dirge**", "", ...ingredients,
      "", `[Open ${route.faction ? `${route.faction} ` : ""}Cooking training](${route.href})`,
    ].join("\n");
  }
  return { text, model: null, pages: [`https://everloot.app${route.href}`], sources: route.artisan && data ? [data.source] : [],
    steps: [{ tool: "cooking_training", input: route.faction ?? (route.artisan ? "artisan" : "training"), chars: text.length }] };
}
