import type { ProfessionRankStop } from "./profession-guide-data";

export const COOKING_PATH = "/tools/professions/cooking";
export const DIRGE_POSITION = { mapId: 1446, x: 52.6, y: 28.1 };
export const COOKING_INGREDIENTS: Readonly<Record<number, string | undefined>> = {
  12207: "Giant Egg", 7974: "Zesty Clam Meat", 8932: "Alterac Swiss",
};

const TRAINING = /^(?:(?:where|how) (?:do i |can i |to )?(?:(?:find|learn|train) )?)?(?:(?:horde|alliance) )?(?:(?:learn|train|find) )?(?:(?:master|artisan) )?cooking(?: (?:trainers?|training|rank|skill|past|cap|from|to|at|225|300))*(?: (?:as |for |on )?(?:horde|alliance))?$/;

export function cookingTrainingQuestion(input: string) {
  const q = input.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^wehere\b/, "where");
  const artisan = /\b(?:master|artisan|225|300)\b/.test(q);
  if (!TRAINING.test(q) || (!artisan && !/\b(?:learn|train|trainers?|training|rank|skill|cap)\b/.test(q))) return null;
  const alliance = /\balliance\b/.test(q);
  const horde = /\bhorde\b/.test(q);
  const faction = alliance === horde ? undefined : alliance ? "Alliance" : "Horde";
  return { artisan, faction, href: `${COOKING_PATH}#training${faction ? `-${faction.toLowerCase()}` : ""}` };
}

export function artisanCooking(rankStops: readonly ProfessionRankStop[]) {
  const stop = rankStops.find((row) => row.nextRank === "Artisan");
  const quest = stop?.source;
  if (!stop?.nextCap || quest?.kind !== "quest" || !quest.questIds.includes(6610)) return null;
  return { cap: stop.cap, nextCap: stop.nextCap, quest };
}

export type CookingTrainingData = NonNullable<ReturnType<typeof artisanCooking>> & { source: string };
