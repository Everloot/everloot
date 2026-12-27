import { expect, test } from "vitest";
import { CURRENT_BUILD, TABLES, type BuffTable } from "@/data/game-data/raid";
import { coverage } from "./raid";
import { raidTalentFacts } from "./raid-facts";

const spell = (label: string, family: string, tree: BuffTable["entries"][number]["tree"], scope = "raid") =>
  ({ id: label, label, family, class: "druid", scope, tree, ...(tree === "baseline" ? {} : { treeProof: "talent name" }) }) as BuffTable["entries"][number];
const table = (entries: BuffTable["entries"]) =>
  ({ ...TABLES[CURRENT_BUILD], families: [...new Set(entries.map((e) => e.family))].map((id) => ({ id, label: id, kind: "buff" })), entries }) as BuffTable;

test("the talent facts count the same effects as the planner's coverage, in every build", () => {
  for (const t of Object.values(TABLES)) {
    const cov = coverage(Array(40).fill(null), t);
    const { count } = raidTalentFacts(t);
    expect(count.all, t.build).toBe(cov.buffs.length + cov.debuffs.length);
    expect(count.talent + count.unknownTree + count.baseline, t.build).toBe(count.all);
  }
});

test("two spells for one buff are one effect, and name the example", () => {
  const facts = raidTalentFacts(table([spell("Single", "mark", "baseline"), spell("Group", "mark", "baseline"), spell("Aura", "aura", 2)]));
  expect(facts.count).toEqual({ all: 2, talent: 1, unknownTree: 0, baseline: 1 });
  expect(facts.shared).toEqual(["Single", "Group"]);
  expect(facts.talent.map((b) => b.label)).toEqual(["Aura"]);
});

test("an effect with a spell every member of the class has does not need the talent", () => {
  const facts = raidTalentFacts(table([spell("Talented", "mark", 1), spell("Trained", "mark", "baseline")]));
  expect(facts.count).toEqual({ all: 1, talent: 0, unknownTree: 0, baseline: 1 });
  expect(facts.talent).toEqual([]);
});

test("self-only effects are left out, and one spell each needs no example", () => {
  const facts = raidTalentFacts(table([spell("Aura", "aura", "unknown"), spell("Mine", "mine", "baseline", "self")]));
  expect(facts.count).toEqual({ all: 1, talent: 0, unknownTree: 1, baseline: 0 });
  expect(facts.shared).toBeNull();
});
