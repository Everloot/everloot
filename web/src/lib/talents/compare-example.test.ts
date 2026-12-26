import { expect, test } from "vitest";
import { TALENT_CLASSES, loadCatalog } from "./catalogs";
import { comparePlans } from "./compare";
import { compareExample } from "./compare-example";
import { fixture } from "./fixture";
import { pointsAtLevel } from "./rules";

test("every class opens on two different legal plans that fill one tree each", async () => {
  for (const slug of TALENT_CLASSES) {
    const catalog = await loadCatalog(slug);
    const example = compareExample(catalog)!;
    expect([example.a.name, example.b.name], slug).toEqual(catalog.trees.slice(0, 2).map((t) => `${t.name} first`));
    const result = comparePlans(catalog, example.a, example.b);
    if (!result.ok) throw new Error(`${slug}: the example does not load`);
    const { a, b, differences, milestones } = result.comparison;
    const points = pointsAtLevel(catalog, catalog.rules.maxLevel);
    for (const [i, side] of [a, b].entries()) {
      expect(side.report.problems, slug).toEqual([]);
      expect(side.summary.spent, slug).toBe(points);
      // Most of the points are in the tree the plan is named for.
      const own = side.summary.trees[i];
      expect(own.points, slug).toBe(Math.max(...side.summary.trees.map((t) => t.points)));
    }
    expect(differences.length, slug).toBeGreaterThan(0);
    // Both plans know their order, so the level by level part has something to show.
    expect(milestones, slug).not.toBeNull();
  }
});

test("a class with one tree has no second plan to show", () => {
  expect(compareExample({ ...fixture, trees: fixture.trees.slice(0, 1) })).toBeNull();
});
