import type { CompletionFacts, OverviewCategory } from "@kb/completion";
import type { SiteAssets } from "@/lib/game-assets";

/**
 * The icon a category's tile shows: the class or profession it is named after, the faction emblem, else the icon of its
 * first achievement (by id) that has one. Null when the game files give it none, or no art is loaded.
 */
export function categoryIcon(facts: CompletionFacts, assets: SiteAssets | null): (cat: OverviewCategory) => string | null {
  if (!assets) return () => null;
  const first = new Map<string, string>();
  for (const a of [...facts.achievements.values()].sort((x, y) => x.achievementId - y.achievementId)) {
    const src = assets.achievementIcons.get(a.achievementId);
    if (src && !first.has(a.category)) first.set(a.category, src);
  }
  return (cat) => {
    const name = (cat.group ?? "").toLowerCase();
    if (cat.kind === "reputation") return assets.factions.get(name) ?? null;
    if (cat.kind !== "achievements") return null;
    return assets.classes.get(name)?.icon ?? assets.professions.get(name)?.icon ?? first.get(cat.group ?? "") ?? null;
  };
}
