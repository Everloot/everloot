import type { CompletionFacts, OverviewCategory } from "@kb/completion";
import { expect, test } from "vitest";
import type { SiteAssets } from "@/lib/game-assets";
import { categoryIcon } from "./category-icon";

const facts = {
  achievements: new Map([[9, "Raids"], [4, "Raids"], [2, "Raids"], [5, "Mage"], [6, "Ranks"]].map(([achievementId, category]) => [achievementId, { achievementId, category }])),
} as unknown as CompletionFacts;
const assets = {
  classes: new Map([["mage", { name: "Mage", icon: "mage.webp", trees: [] }], ["druid", { name: "Druid", icon: null, trees: [] }]]),
  professions: new Map([["alchemy", { name: "Alchemy", icon: "alchemy.webp" }]]),
  factions: new Map([["horde", "horde.webp"]]),
  achievementIcons: new Map([[9, "nine.webp"], [4, "four.webp"], [5, "five.webp"]]),
} as unknown as SiteAssets;
const cat = (kind: OverviewCategory["kind"], group?: string): OverviewCategory => ({ id: "x", label: group ?? kind, kind, group, done: 0, total: 1 });

test("a category shows its class, profession or faction icon, else its first achievement that has one", () => {
  const icon = categoryIcon(facts, assets);
  expect(icon(cat("achievements", "Mage"))).toBe("mage.webp");
  expect(icon(cat("achievements", "Alchemy"))).toBe("alchemy.webp");
  expect(icon(cat("reputation", "Horde"))).toBe("horde.webp");
  // Achievement 2 has no icon, and 4 comes before 9.
  expect(icon(cat("achievements", "Raids"))).toBe("four.webp");
});

test("a category the game files give no icon has none, and so has every category without art", () => {
  const icon = categoryIcon(facts, assets);
  for (const c of [cat("achievements", "Ranks"), cat("achievements", "Druid"), cat("reputation"), cat("reputation", "Mage"), cat("titles"), cat("quests")]) expect(icon(c)).toBeNull();
  expect(categoryIcon(facts, null)(cat("achievements", "Mage"))).toBeNull();
});
