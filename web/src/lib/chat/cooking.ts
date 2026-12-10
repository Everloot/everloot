import { artisanCookingAnswer, COOKING_INGREDIENTS, DIRGE, cookingTrainingQuestion, type CookingTrainingData } from "@kb/cooking-training";
import { mapHref } from "../map-view";
import type { ChatReply } from "./agent";

export function cookingReply(question: string, data?: CookingTrainingData): ChatReply | null {
  const artisan = data && artisanCookingAnswer(question, data);
  const route = artisan || cookingTrainingQuestion(question);
  if (!route) return null;
  let text = `See [Cooking training](${route.href}) for rank requirements, trainer locations and quest steps.`;
  if (artisan && data) {
    const { cap, nextCap, quest } = data;
    const ingredients = quest.requirements.map(({ itemId, count }) =>
      `- ${count} × [${COOKING_INGREDIENTS[itemId] ?? `Item ${itemId}`}](/database/items/${itemId})`);
    text = [
      ...(artisan.guidance ? [artisan.guidance, ""] : []),
      `To raise your Cooking cap from **${cap} to ${nextCap}**, take [${DIRGE.questName}](/database/quests/${DIRGE.questId}) from **${DIRGE.name}** at ${DIRGE.location}. You need **character level ${quest.minimumLevel}** and **${cap} Cooking**. Both factions turn it in to Dirge.`,
      `[Open the Gadgetzan map pin · ${DIRGE.position.x}, ${DIRGE.position.y}](${mapHref(DIRGE.position)})`,
      "", "**Bring to Dirge**", "", ...ingredients,
      "", `[Open ${route.faction ? `${route.faction} ` : ""}Cooking training](${route.href})`,
      `Requirements recorded for WoW: Forever build ${quest.build}.`,
    ].join("\n");
  }
  return { text, model: null, pages: [`https://everloot.app${route.href}`], sources: route.artisan && data ? [data.source] : [],
    steps: [{ tool: "cooking_training", input: route.faction ?? (route.artisan ? "artisan" : "training"), chars: text.length }] };
}
