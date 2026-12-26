import type { PlanRef } from "./compare";
import { addPoint, emptySet } from "./order";
import { pointsAtLevel, pointsSpent } from "./rules";
import { encodeBuild, encodeOrder } from "./share";
import type { PlanSet, TalentCatalog } from "./types";

// The comparison page opens on two made-up plans, so a first visit shows what comparing gives. Each fills one tree from
// the top, then the others in turn, in the order the tree is read. They are an example of the page, never a build to play:
// nothing about them comes from players, guides or damage, and the page says so.

export interface ExamplePlan extends PlanRef {
  /** "Fire first": what tells the two apart, for the heading. */
  name: string;
}

export interface CompareExample { a: ExamplePlan; b: ExamplePlan }

/** Every point the levels give, spent down `first`'s tree and then down the rest, as the rules allow. */
function fill(catalog: TalentCatalog, first: number): PlanSet {
  const points = pointsAtLevel(catalog, catalog.rules.maxLevel);
  const at = (treeId: number) => (treeId === first ? -1 : catalog.trees.findIndex((t) => t.id === treeId));
  const nodes = [...catalog.nodes].sort((a, b) => at(a.treeId) - at(b.treeId) || a.row - b.row || a.col - b.col);
  let set: PlanSet = { ...emptySet(), order: [], orderOrigin: "provisional" };
  for (let spent = 0; spent < points; spent++) {
    let next = set;
    for (const node of nodes) {
      // A choice node that already holds its point has nothing more to take.
      if (set.ranks[node.id]?.rank === node.maxRanks) continue;
      next = addPoint(catalog, set, node.id, points);
      if (next !== set) break;
    }
    if (next === set) break;
    set = next;
  }
  return set;
}

/** The two example plans of a class, or null for a class with fewer than two trees to tell apart. */
export function compareExample(catalog: TalentCatalog): CompareExample | null {
  const plan = (index: number): ExamplePlan | null => {
    const tree = catalog.trees[index];
    if (!tree) return null;
    const { ranks, order } = fill(catalog, tree.id);
    if (pointsSpent(ranks) === 0) return null;
    return {
      name: `${tree.name} first`,
      code: encodeBuild({ classSlug: catalog.classSlug, specId: catalog.specId, build: catalog.build, ranks }),
      order: order && encodeOrder(ranks, order, "provisional"),
    };
  };
  const [a, b] = [plan(0), plan(1)];
  return a && b ? { a, b } : null;
}
