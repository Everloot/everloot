import type { BuffTable } from "@/data/game-data/raid";
import { titleCase } from "./raid";

export interface TalentBuff {
  label: string;
  class: string;
  /** The tree's name, or null when the files match the effect in more than one tree. */
  tree: string | null;
  proof?: string;
}

export interface RaidTalentFacts {
  build: string;
  /** Spells for the effects a raid gets only through a talent, in the file's order. */
  talent: TalentBuff[];
  /** Spells for the effects whose talent matches are in more than one tree. */
  unknownTree: TalentBuff[];
  /** Effects, counted as the planner's coverage counts them: two spells for one buff are one effect. */
  count: { all: number; talent: number; unknownTree: number; baseline: number };
  /** Two spells the coverage counts as one effect, as an example; null when every effect has one spell. */
  shared: [string, string] | null;
}

/**
 * Which raid effects need a talent, from the raid file's `tree` and `treeProof`. Effects only a player
 * can cast on themselves are left out, as in the planner's tables. An effect with one spell that comes with the class
 * needs no talent, whatever its other spells need.
 */
export function raidTalentFacts(table: BuffTable): RaidTalentFacts {
  type Entry = BuffTable["entries"][number];
  const entries = table.entries.filter((e) => e.scope !== "self");
  const named = (e: Entry): TalentBuff => ({
    label: e.label,
    class: titleCase(e.class),
    tree: typeof e.tree === "number" ? table.trees[e.class]?.[e.tree - 1] ?? null : null,
    ...(e.treeProof ? { proof: e.treeProof } : {}),
  });
  const effects = table.families.map((f) => entries.filter((e) => e.family === f.id)).filter((spells) => spells.length > 0);
  const need = (spells: Entry[]) => (spells.some((e) => e.tree === "baseline") ? "baseline" : spells.some((e) => e.tree === "unknown") ? "unknownTree" : "talent");
  const kind = new Map(effects.map((spells) => [spells[0].family, need(spells)]));
  const of = (k: ReturnType<typeof need>) => entries.filter((e) => kind.get(e.family) === k).map(named);
  const count = (k: ReturnType<typeof need>) => effects.filter((spells) => need(spells) === k).length;
  const pair = effects.find((spells) => spells.length > 1);
  return {
    build: table.build,
    talent: of("talent"),
    unknownTree: of("unknownTree"),
    count: { all: effects.length, talent: count("talent"), unknownTree: count("unknownTree"), baseline: count("baseline") },
    shared: pair ? [pair[0].label, pair[1].label] : null,
  };
}
