export const COOKING_PATH = "/tools/professions/cooking";
export const DIRGE = {
  questId: 6610,
  questName: "Clamlette Surprise",
  npcId: 8125,
  name: "Dirge Quikcleave",
  location: "the Gadgetzan inn in Tanaris",
  position: { mapId: 1446, x: 52.6, y: 28.1 },
};
export const COOKING_INGREDIENTS: Readonly<Record<number, string | undefined>> = {
  12207: "Giant Egg", 7974: "Zesty Clam Meat", 8932: "Alterac Swiss",
};

const TRAINING = /^(?:(?:where|how) (?:do i |can i |to )?(?:(?:find|learn|train) )?)?(?:(?:horde|alliance) )?(?:(?:learn|train|find) )?(?:(?:master|artisan) )?cooking(?: (?:trainers?|training|rank|skill|past|cap|from|to|at|225|300))*(?: (?:as |for |on )?(?:horde|alliance))?$/;

export function cookingTrainingQuestion(input: string) {
  const q = input.toLowerCase().replace(/[\u2019']/g, "").replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/^wehere\b/, "where")
    .replace(/\s+(?:im|i am|currently) (?:at )?\d{1,3} cooking$/, "")
    .replace(/\s+in (?:wow|world of warcraft) forever\b/, "");
  const artisan = /\b(?:master|artisan|225|300)\b/.test(q);
  if (!TRAINING.test(q) || (!artisan && !/\b(?:learn|train|trainers?|training|rank|skill|cap)\b/.test(q))) return null;
  const alliance = /\balliance\b/.test(q);
  const horde = /\bhorde\b/.test(q);
  const faction = alliance === horde ? undefined : alliance ? "Alliance" : "Horde";
  return { artisan, faction, href: `${COOKING_PATH}#training${faction ? `-${faction.toLowerCase()}` : ""}` };
}

type CookingQuest = {
  kind: "quest";
  questIds: number[];
  minimumLevel: number;
  requirements: readonly { itemId: number; count: number }[];
  build: string;
  asOf: string;
};

interface RankStop {
  cap: number;
  nextCap?: number;
  nextRank: string;
  source?: CookingQuest | { kind: "trainer" | "book" };
}

export function artisanCooking(rankStops: readonly RankStop[]) {
  const stop = rankStops.find((row) => row.nextRank === "Artisan");
  const quest = stop?.source;
  if (!stop?.nextCap || quest?.kind !== "quest" || !quest.questIds.includes(DIRGE.questId)) return null;
  return { cap: stop.cap, nextCap: stop.nextCap, quest };
}

export type CookingTrainingData = NonNullable<ReturnType<typeof artisanCooking>> & { source: string };

const COOKING_LEVEL = /\b(?:character )?(?:level|lvl) ([1-9]\d?)\b/g;
const COOKING_SKILL = /\b(?:cooking(?: skill)? (?:at )?([1-9]\d{0,2})|([1-9]\d{0,2}) cooking)\b/g;
const PROGRESS_WORDS = new Set("a alliance am an and are artisan as at blocked can cannot cant cap capped cooking do does for get horde how i im in is learn master my now on still stuck the train unlock what when why with".split(" "));

/** Resolve reported progress against the sourced Artisan unlock. Other intents keep their usual lookup. */
export function artisanCookingAnswer(input: string, data: CookingTrainingData) {
  const training = cookingTrainingQuestion(input);
  if (training?.artisan) return { ...training, guidance: "" };
  // Signed or fractional values could be turned into a different stat by punctuation removal.
  if (/[+-]\s*\d|\d[.,]\d/.test(input)) return null;
  const q = input.toLowerCase().replace(/[\u2019']/g, "").replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:wow|world of warcraft) forever\b/g, " ")
    .replace(/\bcooking(?: skill)? (?:level|lvl)(?= \d)/g, "cooking").trim();
  const target = new RegExp(`\\b(?:cooking (?:past|above|beyond) ${data.cap}|(?:past|above|beyond) ${data.cap} cooking)\\b`);
  const wantsPastCap = target.test(q);
  if (!/\bcooking\b/.test(q) || (!wantsPastCap && !/\b(?:stuck|blocked|capped|cap|artisan|master|unlock)\b/.test(q))) return null;
  const progress = q.replace(target, " ");
  const levels = [...progress.matchAll(COOKING_LEVEL)];
  const withoutLevel = progress.replace(COOKING_LEVEL, " ");
  const skills = [...withoutLevel.matchAll(COOKING_SKILL)];
  if (levels.length > 1 || skills.length > 1 || (!levels.length && !skills.length)) return null;

  const level = levels.length ? Number(levels[0]![1]) : undefined;
  const skill = skills.length ? Number(skills[0]![1] ?? skills[0]![2]) : undefined;
  if (level !== undefined && level > 60) return null;
  if (skill !== undefined && skill > data.cap) return null;
  if (!wantsPastCap && skill !== data.cap && !/\b(?:artisan|master) cooking\b/.test(q)) return null;
  const rest = withoutLevel.replace(COOKING_SKILL, " ").trim();
  if (rest && !rest.split(/\s+/).every((word) => PROGRESS_WORDS.has(word))) return null;

  const alliance = /\balliance\b/.test(q);
  const horde = /\bhorde\b/.test(q);
  if (alliance && horde) return null;
  const faction = alliance ? "Alliance" : horde ? "Horde" : undefined;
  const { minimumLevel } = data.quest;
  const guidance = [];
  if (level !== undefined && level < minimumLevel) {
    guidance.push(`At character level ${level}, reach level ${minimumLevel} first.`);
    if (skill === data.cap) guidance.push(`You already meet the ${data.cap} Cooking requirement.`);
  }
  if (skill !== undefined && skill < data.cap) {
    guidance.push(`Raise your Cooking skill from ${skill} to ${data.cap}${guidance.length ? "" : " first"}.`);
  }
  if (skill === data.cap && level === undefined) {
    guidance.push(`You meet the ${data.cap} Cooking requirement. Check that your character is at least level ${minimumLevel}.`);
  } else if (skill === data.cap && level !== undefined && level >= minimumLevel) {
    guidance.push("Your reported level and Cooking skill meet the requirements.");
  }
  return { artisan: true, faction, href: `${COOKING_PATH}#training${faction ? `-${faction.toLowerCase()}` : ""}`, guidance: guidance.join(" ") };
}
