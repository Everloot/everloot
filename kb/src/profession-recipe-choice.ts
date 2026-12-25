import type { GuideRecipe } from "./profession-guide";

// Only for ranking what to try. A missing skill outweighs any price, and an unpriced one comes next.
export const GAP_COPPER = 1e11;
export const UNPRICED_COPPER = 1e9;

export type PaidRecipe = { id: number; fee: number | null | undefined; costs: ReadonlyMap<number, number> };

/** Expected copper to pass each skill with one recipe, before anything it consumes from earlier steps. */
export function costBySkill(recipe: Pick<GuideRecipe, "windows" | "prices">, fromSkill: number, toSkill: number): Map<number, number> {
  const costs = new Map<number, number>();
  const copper = recipe.prices.materials;
  for (const window of recipe.windows) {
    const slope = ((window.chanceAtEnd ?? window.chance) - window.chance) / (window.toSkill - window.fromSkill);
    for (let skill = Math.max(fromSkill, window.fromSkill); skill < Math.min(toSkill, window.toSkill); skill++) {
      const chance = window.chance + slope * (skill - window.fromSkill);
      if (chance > 0) costs.set(skill, (copper ?? UNPRICED_COPPER) / (chance * window.points));
    }
  }
  return costs;
}

/** Ranks which one-time purchases look worth it. Callers still compare whole routes before they use an answer. */
export function rankPaidRecipes(paid: readonly PaidRecipe[], free: readonly ReadonlyMap<number, number>[]) {
  const floor = new Map<number, number>();
  for (const costs of free) for (const [skill, copper] of costs) floor.set(skill, Math.min(floor.get(skill) ?? GAP_COPPER, copper));

  /** What choosing one more paid recipe saves across the skills it covers, after its price. */
  function gain(row: PaidRecipe, chosen: ReadonlySet<number>): number {
    let saved = -(row.fee ?? 0);
    for (const [skill, copper] of row.costs) {
      let now = floor.get(skill) ?? GAP_COPPER;
      for (const other of paid) if (other !== row && chosen.has(other.id)) now = Math.min(now, other.costs.get(skill) ?? GAP_COPPER);
      saved += Math.max(0, now - copper);
    }
    return saved;
  }
  function settle(from: ReadonlySet<number>): Set<number> {
    const chosen = new Set(from);
    for (let round = 0; round < 40; round++) {
      const drop = paid.find(row => chosen.has(row.id) && gain(row, chosen) <= 0);
      if (drop) { chosen.delete(drop.id); continue; }
      let best: { id: number; saved: number } | undefined;
      for (const row of paid) {
        if (chosen.has(row.id)) continue;
        const saved = gain(row, chosen);
        if (saved > (best?.saved ?? 0)) best = { id: row.id, saved };
      }
      if (!best) break;
      chosen.add(best.id);
    }
    return chosen;
  }
  /** The single changes to a choice that look best, most promising first. */
  function changes(chosen: ReadonlySet<number>, limit: number): Set<number>[] {
    return paid.map(row => ({ id: row.id, rank: chosen.has(row.id) ? -gain(row, chosen) : gain(row, chosen) }))
      .sort((a, b) => b.rank - a.rank).slice(0, limit).map(({ id }) => {
        const next = new Set(chosen);
        if (!next.delete(id)) next.add(id);
        return next;
      });
  }
  return { settle, changes };
}
