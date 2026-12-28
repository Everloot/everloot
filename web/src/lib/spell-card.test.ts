import { expect, test } from "vitest";
import type { ClientSpells } from "@kb/client-spells";
import { CLIENT_SPELLS } from "@/data/game-data/client-spells";
import { CLIENT_CLASS_SPELLS } from "@/data/game-data/client-class-spells";
import { castText, classRankList, classSpellRanks, costText, effectValue, rangeText, schoolNames, spellRanks, timeText, tooltipRows } from "./spell-card";

const table = (spells: ClientSpells["spells"]): ClientSpells => ({ ...CLIENT_SPELLS, spells });

test("times, costs and ranges read the way the game's tooltip prints them", () => {
  expect([timeText(1500), timeText(180000), timeText(3600000), timeText(7200000)]).toEqual(["1.5 sec", "3 min", "1 hour", "2 hours"]);
  expect(costText([0, 30, 0])).toBe("30 Mana");
  expect(costText([3, 40, 0])).toBe("40 Energy");
  expect(costText([0, 0, 6])).toBe("6% of base mana");
  // A power type the files do not name keeps its number rather than a guessed word.
  expect(costText([99, 5, 0])).toBe("5 power 99");
  expect([rangeText([0, 30]), rangeText([8, 30]), rangeText([0, 5, 1]), rangeText(undefined)]).toEqual(["30 yd range", "8-30 yd range", "Melee Range", null]);
  expect(schoolNames(4 | 16)).toEqual(["Fire", "Frost"]);
  expect(schoolNames(undefined)).toEqual([]);
});

test("a passive spell has no cast line; a channeled one says so; a pair keeps the side it has", () => {
  expect(castText({ passive: 1, castMs: 1500 })).toBeNull();
  expect(castText({ channeled: 1 })).toBe("Channeled");
  expect(tooltipRows({ passive: 1 })).toEqual([{ left: "Passive", right: null }]);
  expect(tooltipRows({ range: [0, 30], cooldownMs: 10000 })).toEqual([{ left: null, right: "30 yd range" }, { left: "Instant", right: "10 sec cooldown" }]);
});

test("effect values: dice, a variance spread and a flat value", () => {
  expect(effectValue([0, 13, 6, 0, 0, 0, 0])).toBe("14 to 19");
  expect(effectValue([0, 18, 0, 0, 0, 0, 0.4444])).toBe("14 to 22");
  expect(effectValue([0, 11, 0, 0, 0, 0, 0])).toBe("11");
  expect(effectValue([0, 4, 1, 0, 0, 0, 0])).toBe("5");
});

test("ranks follow the replaces links both ways, the lower id where one spell has two successors, and stop on a loop", () => {
  const t = table({ "1": {}, "2": { supersedes: 1 }, "3": { supersedes: 2 }, "9": { supersedes: 2 }, "5": {} });
  expect(spellRanks(3, t)).toEqual([1, 2, 3]);
  expect(spellRanks(1, t)).toEqual([1, 2, 3]);
  expect(spellRanks(5, t)).toEqual([]);
  const loop = table({ "1": { supersedes: 2 }, "2": { supersedes: 1 } });
  expect(spellRanks(1, loop).sort()).toEqual([1, 2]);
});

test("a class's unchained spells of one name are its ranks by level; a chained name keeps to the files' chain", () => {
  const mage = { ...CLIENT_CLASS_SPELLS, classes: { mage: { ...Object.values(CLIENT_CLASS_SPELLS.classes)[0]!, spells: [12, 10, 11, 20, 21, 30, 31] } } } as unknown as typeof CLIENT_CLASS_SPELLS;
  const names = new Map([[10, "Bolt"], [11, "Bolt"], [12, "Bolt"], [20, "Ward"], [21, "Ward"], [30, "Twin"], [31, "Twin"]]);
  const spells = table({ "10": { level: 6 }, "11": { level: 1 }, "12": { level: 12 }, "20": { level: 1 }, "21": { level: 8 }, "30": { level: 5 }, "31": { level: 5 } });
  const list = (id: number, from = spells) => classRankList(id, (spell) => names.get(spell), mage, from);
  expect(list(10)).toEqual([11, 10, 12]);
  // The list and the rank beside the name are the same order.
  const ranks = classSpellRanks((spell) => names.get(spell), mage, spells);
  expect(list(12).map((spell) => ranks.get(spell))).toEqual([1, 2, 3]);
  // One level for both is a talent and its effect, not ranks; an unknown spell has none.
  expect(list(30)).toEqual([]);
  expect(list(99)).toEqual([]);
  // 21 supersedes 20: the chain ranks them, so there is no second list.
  expect(list(20)).toEqual([20, 21]);
  const chained = table({ ...spells.spells, "21": { level: 8, supersedes: 20 } });
  expect(list(20, chained)).toEqual([]);
});
