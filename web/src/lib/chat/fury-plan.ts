import { loadCatalog } from "@/lib/talents/catalogs";
import { planHash } from "@/lib/talents/import";
import { addPoint, emptySet, orderSteps } from "@/lib/talents/order";
import { pointsAtLevel } from "@/lib/talents/rules";
import { encodeBuild, encodeOrder } from "@/lib/talents/share";
import type { TalentCatalog } from "@/lib/talents/types";
import { furyReply, weaponLabel, WARRIOR_CALCULATOR as CALCULATOR, type FuryQuestion, type FuryWeapon } from "./build-questions";

// An Everloot leveling suggestion. Try these in priority order as the calculator unlocks them.
const FURY_TALENTS = ["Bloodthirst", "Death Wish", "Reckless Swings", "Flurry", "Cruelty", "Unbridled Wrath",
  "Dual Wield Specialization", "Furious Precision", "Piercing Howl", "Blood Craze", "Gore Drinker", "Enrage",
  "Lingering Rage", "Improved Execute", "Improved Whirlwind", "Improved Berserker Rage", "Booming Voice"];
const ARMS_TALENTS = ["Deflection", "Improved Charge", "Improved Heroic Strike"];
const OFF_HAND_TALENTS = new Set(["Dual Wield Specialization", "Furious Precision"]);

export function furyLevelingPlan(catalog: TalentCatalog, level: number, weapon: FuryWeapon) {
  if (catalog.classSlug !== "warrior" || !Number.isInteger(level) || level < 1 || level > catalog.rules.maxLevel) return null;
  const priorities = [["Fury", FURY_TALENTS], ["Arms", ARMS_TALENTS]] as const;
  const nodes = priorities.flatMap(([tree, names]) => names.flatMap((name) => {
    if (weapon === "two-handed" && OFF_HAND_TALENTS.has(name)) return [];
    const candidates = catalog.nodes.filter((node) => node.kind === "single" && node.entries[0]?.name === name
      && catalog.trees.find((branch) => branch.id === node.treeId)?.name === tree);
    return candidates.length === 1 ? candidates : [];
  }));
  const budget = pointsAtLevel(catalog, level);
  let set = emptySet();
  for (let i = 0; i < budget; i++) {
    let next = set;
    for (const node of nodes) {
      next = addPoint(catalog, set, node.id, budget);
      if (next !== set) break;
    }
    if (next === set) return null;
    set = next;
  }
  return set;
}

export async function furyAnswer(question: FuryQuestion) {
  const { level, weapon, popular } = question;
  const catalog = await loadCatalog("warrior");
  const cite = (text: string) => furyReply(question, text);
  if (level === null || level < 1 || level > catalog.rules.maxLevel) {
    return cite(`What level should I use for the Fury Warrior ${popular ? "build comparison" : "talent plan"}? Choose a level from 1 to ${catalog.rules.maxLevel}.`);
  }
  if (popular) {
    return cite(`Everloot has no published talent pick rates for level ${level} Fury Warriors. [Armory](/armory) shows builds from individual characters. I can give you a suggested leveling route with a full spend order.`);
  }
  const set = furyLevelingPlan(catalog, level, weapon);
  if (!set?.order) return cite(`This route needs review against WoW: Forever build ${catalog.build}. [Open the Warrior talent calculator](${CALCULATOR}).`);
  if (!set.order.length) return cite(`A level ${level} Warrior has no talent points. This route starts at level ${catalog.rules.firstPointLevel}. [Open the Warrior talent calculator](${CALCULATOR}).`);

  const code = encodeBuild({ classSlug: catalog.classSlug, specId: catalog.specId, build: catalog.build, ranks: set.ranks });
  const order = encodeOrder(set.ranks, set.order, "provisional");
  const groups: { name: string; first: number; last: number; rank: number }[] = [];
  for (const step of orderSteps(catalog, set) ?? []) {
    const name = catalog.nodes.find((node) => node.id === step.id)!.entries[0].name;
    const preceding = groups.at(-1);
    if (preceding && preceding.name === name) {
      preceding.last = step.level;
      preceding.rank = step.rank;
    } else groups.push({ name, first: step.level, last: step.level, rank: step.rank });
  }
  return cite([
    `**Level ${level} Fury Warrior · ${weaponLabel(weapon)}**`,
    `Suggested leveling route with **${set.order.length} ${set.order.length === 1 ? "point" : "points"}**. Validated against Everloot’s WoW: Forever talent tree for build ${catalog.build}.`,
    `[Open this build and spend order in the talent calculator](${CALCULATOR}${planHash(code, null, order)})`,
    "",
    ...groups.map(({ name, first, last, rank }) => `- **${first === last ? `Level ${first}` : `Levels ${first}–${last}`}** · ${name} to rank ${rank}`),
  ].join("\n"));
}
