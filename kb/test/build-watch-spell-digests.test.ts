import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ChangeEntry, hasChanges } from "../src/build-watch/changes.js";
import { buildChangeEntry } from "../src/build-watch/diff.js";
import { diffSpellDigests, readSpellDigests, SPELL_PARTS, spellDigestsOf, writeSpellDigests } from "../src/build-watch/spell-digests.js";
import { prBody } from "../src/build-watch/render.js";
import type { Rows } from "../src/talents/build-catalog.js";
import { node, stamp, trimmed } from "./build-watch-fixtures.js";

/** Spell rows in the client's column names. Nothing here comes from game files. */
type Spell = { id: number; name?: string; text?: string; duration?: number; castIndex?: number; cost?: number; base?: number; icon?: number; school?: number; level?: number };
function tables(spells: Spell[], extra: { spellNameOnly?: number[] } = {}): (t: string) => Rows | undefined {
  const misc = (s: Spell) => ({
    ID: 1000 + s.id, SpellID: s.id, DifficultyID: 0, Attributes: [0, 0], CastingTimeIndex: s.castIndex ?? 1, DurationIndex: s.duration ?? 0,
    RangeIndex: 1, SchoolMask: s.school ?? 1, SpellIconFileDataID: s.icon ?? 136000 + s.id, ActiveIconFileDataID: 0,
  });
  const t: Record<string, Rows> = {
    SpellName: new Map([...spells.map((s) => [s.id, { ID: s.id, Name_lang: s.name ?? `Spell ${s.id}` }] as const), ...(extra.spellNameOnly ?? []).map((id) => [id, { ID: id, Name_lang: `Spell ${id}` }] as const)]),
    Spell: new Map(spells.map((s) => [s.id, { ID: s.id, NameSubtext_lang: "", Description_lang: s.text ?? `Text of ${s.id}`, AuraDescription_lang: "" }])),
    SpellMisc: new Map(spells.map((s) => [1000 + s.id, misc(s)])),
    SpellEffect: new Map(spells.map((s) => [2000 + s.id, { ID: 2000 + s.id, SpellID: s.id, DifficultyID: 0, EffectIndex: 0, Effect: 2, EffectBasePoints: s.base ?? 10, EffectRadiusIndex: [0, 0] }])),
    SpellPower: new Map(spells.map((s) => [3000 + s.id, { ID: 3000 + s.id, SpellID: s.id, ManaCost: s.cost ?? 20, PowerType: 0 }])),
    SpellLevels: new Map(spells.map((s) => [4000 + s.id, { ID: 4000 + s.id, SpellID: s.id, DifficultyID: 0, BaseLevel: s.level ?? 1, SpellLevel: s.level ?? 1 }])),
    SpellCastTimes: new Map([[1, { ID: 1, Base: 0 }], [2, { ID: 2, Base: 1500 }], [3, { ID: 3, Base: 1500 }]]),
    SpellDuration: new Map([[5, { ID: 5, Duration: 10000 }], [6, { ID: 6, Duration: 30000 }]]),
    SpellRange: new Map([[1, { ID: 1, RangeMin: [0, 0], RangeMax: [0, 0], Flags: 0 }]]),
  };
  return (name) => t[name];
}

const BLOCKS = { SpellName: 14, Spell: 29 };
const digests = (buildId: number, get: ReturnType<typeof tables>, blocks = BLOCKS) => spellDigestsOf(stamp(buildId), get, blocks);

const base = tables([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }], { spellNameOnly: [5] });

describe("spell digests", () => {
  it("holds one digest per spell the SpellName or Spell table lists, a hash per part and never a name or text", () => {
    const d = digests(100, base);
    expect(Object.keys(d.spells)).toEqual(["1", "2", "3", "4", "5"]);
    expect(d.spells["1"]).toMatch(new RegExp(`^[0-9a-f]{${4 * SPELL_PARTS.length}}$`));
    expect(JSON.stringify(d)).not.toContain("Spell 1");
    expect(JSON.stringify(d)).not.toContain("Text of");
  });

  it("writes one spell per line and reads back the same", () => {
    const root = mkdtempSync(join(tmpdir(), "spell-digests-"));
    try {
      const d = digests(100, base);
      writeSpellDigests(root, d);
      expect(readSpellDigests(root)).toEqual(d);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("lists spells added and removed, and the parts of a spell that changed", () => {
    const next = tables([
      { id: 1, name: "Renamed", cost: 25 },
      { id: 2, text: "New text", duration: 6, base: 12 },
      { id: 3, icon: 9, school: 4 },
      { id: 4, castIndex: 2 },
      { id: 6 },
    ], { spellNameOnly: [5] });
    const { spells, warnings } = diffSpellDigests(digests(100, base), digests(101, next), false);
    expect(warnings).toEqual([]);
    expect(spells).toEqual({
      spoiler: false, comparedTo: 100, added: [6], removed: [],
      changed: [
        { id: 1, fields: ["name", "cost"] },
        { id: 2, fields: ["description", "duration", "effects"] },
        { id: 3, fields: ["icon", "misc"] },
        { id: 4, fields: ["castTime"] },
      ],
    });
  });

  it("does not count a new index to the same values as a change", () => {
    const moved = tables([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4, castIndex: 3 }], { spellNameOnly: [5] });
    const before = digests(100, tables([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4, castIndex: 2 }], { spellNameOnly: [5] }));
    expect(diffSpellDigests(before, digests(101, moved), false).spells?.changed).toEqual([]);
  });

  it("lists a spell gone from both tables as removed and is quiet when nothing changed", () => {
    expect(diffSpellDigests(digests(100, base), digests(101, base), false).spells).toMatchObject({ added: [], removed: [], changed: [] });
    const fewer = tables([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    expect(diffSpellDigests(digests(100, base), digests(101, fewer), false).spells).toMatchObject({ added: [], removed: [5], changed: [] });
  });

  it("lists nothing when the spell tables skip a different number of encrypted blocks: an old spell could read as new", () => {
    const { spells, warnings } = diffSpellDigests(digests(100, base), digests(101, base, { SpellName: 14, Spell: 30 }), false);
    expect(spells).toBeNull();
    expect(warnings).toEqual(["the spell tables skip a different number of encrypted blocks than before (Spell), so new and changed spells are not listed"]);
  });
});

describe("the change entry's spell section", () => {
  const site = (id: number) => ({ talents: [trimmed(id, [node(1, "Mutilate")])], raid: null, map: null, spellValues: null });
  const input = { product: "wowf", detectedAt: "2026-12-09T00:00:00.000Z", encryptedTables: [], source: { definitions: "abc123abc123", library: "test", extractedAt: "x" }, warnings: [] };
  const later = tables([{ id: 1 }, { id: 2, level: 20 }, { id: 3 }, { id: 4 }, { id: 7 }], { spellNameOnly: [5] });

  it("records the new and changed spells, marked as spoilers in a build that is not live, and counts them as changes", () => {
    const e = ChangeEntry.parse(buildChangeEntry({ ...input, live: false, before: site(100), after: site(101), beforeSpells: digests(100, base), afterSpells: digests(101, later) }));
    expect(e.spells).toEqual({ spoiler: true, comparedTo: 100, added: [7], removed: [], changed: [{ id: 2, fields: ["level"] }] });
    expect(hasChanges({ ...e, talents: null, readSet: null })).toBe(true);
    const body = prBody(e, { supersedes: [] });
    expect(body).toContain("### Spells added (1)\n\n- [spoiler] spell 7");
    expect(body).toContain("### Spells changed (1)\n\n- [spoiler] spell 2: level");
  });

  it("is null with a warning when no spell digests are committed, and absent when the extraction gave none", () => {
    const e = buildChangeEntry({ ...input, live: true, before: site(100), after: site(101), afterSpells: digests(101, later) });
    expect(e.spells).toBeNull();
    expect(e.warnings).toContain("no committed spell digests to compare with, so new and changed spells are not listed");
    expect("spells" in buildChangeEntry({ ...input, live: true, before: site(100), after: site(101) })).toBe(false);
  });

  it("still parses an entry written before the spell section", () => {
    const e = buildChangeEntry({ ...input, live: true, before: site(100), after: site(101) });
    expect(ChangeEntry.safeParse(e).success).toBe(true);
  });
});
