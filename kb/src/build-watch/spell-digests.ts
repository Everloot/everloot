/**
 * Digests of the spells in the client's tables: for every spell id in the SpellName or Spell table, a short hash of
 * each part of the spell (SPELL_PARTS), never the values or the text. `spell-digests.json` is committed and overwritten
 * per build, like item-digests.json, so the build watch can say which spells a new build added, removed or changed, and
 * which parts changed, without keeping a snapshot. Spell names and descriptions stay in private storage
 * (docs/DATA_POLICY.md); only their hashes are here.
 *
 * A spell's digest is a string of 4-hex-digit hashes, one per SPELL_PARTS entry in that order. A part is the spell's
 * rows in the tables it names, every difficulty, without the rows' own ids; a row a spell points at by index (cast
 * time, duration, range, effect radius) is hashed by its values, so a new index to the same values is no change. A hash
 * is the first 4 hex digits of a sha256 over the part's canonical JSON; two different values can share one (1 in
 * 65536), which hides that change, never invents one.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { BuildStamp, LABEL } from "../talents/catalog.js";
import type { TableReader } from "../talents/build-catalog.js";
import type { SpellChanges } from "./changes.js";
import { canonicalJson } from "./client-digests.js";

export const SPELL_DIGEST_SCHEMA = "everloot.spell-digests/1";
export const SPELL_DIGESTS_REL = "web/src/data/game-data/spell-digests.json";

/** The parts of a spell, in digest order, with the tables each reads. */
export const SPELL_PARTS = [
  ["name", "SpellName.Name_lang, Spell.NameSubtext_lang (the rank)"],
  ["description", "Spell.Description_lang, Spell.AuraDescription_lang"],
  ["castTime", "SpellCastTimes by SpellMisc.CastingTimeIndex"],
  ["duration", "SpellDuration by SpellMisc.DurationIndex"],
  ["cooldown", "SpellCooldowns"],
  ["cost", "SpellPower"],
  ["range", "SpellRange by SpellMisc.RangeIndex"],
  ["level", "SpellLevels"],
  ["effects", "SpellEffect, with SpellRadius by EffectRadiusIndex"],
  ["reagents", "SpellReagents, SpellTotems"],
  ["icon", "SpellMisc.SpellIconFileDataID, ActiveIconFileDataID"],
  ["misc", "the rest of SpellMisc (school, attributes, speed), SpellCategories, SpellAuraOptions, SpellClassOptions, SpellInterrupts, SpellTargetRestrictions, SpellEquippedItems, SpellShapeshift, SpellCastingRequirements"],
] as const;
export type SpellPart = (typeof SPELL_PARTS)[number][0];
/** The spell tables whose encrypted blocks decide whether an id seen for the first time is new. */
export const SPELL_TABLES = ["SpellName", "Spell"] as const;

const MISC_TABLES = [
  "SpellCategories", "SpellAuraOptions", "SpellClassOptions", "SpellInterrupts", "SpellTargetRestrictions",
  "SpellEquippedItems", "SpellShapeshift", "SpellCastingRequirements",
] as const;
/** The SpellMisc fields other parts already cover, as the values they point at. */
const MISC_ELSEWHERE = new Set(["ID", "SpellID", "CastingTimeIndex", "DurationIndex", "RangeIndex", "SpellIconFileDataID", "ActiveIconFileDataID"]);

const HEX = 4;

export const SpellDigests = z.object({
  schema: z.literal(SPELL_DIGEST_SCHEMA),
  label: z.literal(LABEL),
  build: BuildStamp,
  /** Encrypted blocks skipped in the spell tables: spells in them are not read, so are not in `spells`. */
  encryptedBlocks: z.object({ SpellName: z.number().int().nonnegative(), Spell: z.number().int().nonnegative() }),
  /** Spell id to its digest: SPELL_PARTS.length hashes. */
  spells: z.record(z.string(), z.string().regex(new RegExp(`^[0-9a-f]{${HEX * SPELL_PARTS.length}}$`))),
});
export type SpellDigests = z.infer<typeof SpellDigests>;

type Row = Record<string, unknown>;
const hash = (v: unknown) => createHash("sha256").update(canonicalJson(v ?? null)).digest("hex").slice(0, HEX);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : 0);
const without = (r: Row, keys: ReadonlySet<string>) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.has(k)));
const OWN_IDS = new Set(["ID", "SpellID"]);
/** A spell's rows in one table, without their own ids, in a fixed order. */
const sorted = (rows: Row[]) => rows.map((r) => without(r, OWN_IDS)).map(canonicalJson).sort();

/** Digests of every spell the tables give. */
export function spellDigestsOf(build: BuildStamp, get: TableReader, encryptedBlocks: { SpellName: number; Spell: number }): SpellDigests {
  const bySpell = (table: string) => {
    const out = new Map<number, Row[]>();
    for (const r of get(table)?.values() ?? []) {
      const id = int(r.SpellID);
      if (id > 0) out.set(id, [...(out.get(id) ?? []), r]);
    }
    return out;
  };
  const byIndex = (table: string) => {
    const rows = get(table);
    return (index: unknown) => {
      const r = rows?.get(int(index));
      return r ? without(r, OWN_IDS) : null;
    };
  };
  const names = get("SpellName"), spellRows = get("Spell");
  const misc = bySpell("SpellMisc"), effects = bySpell("SpellEffect"), cooldowns = bySpell("SpellCooldowns");
  const power = bySpell("SpellPower"), levels = bySpell("SpellLevels"), reagents = bySpell("SpellReagents"), totems = bySpell("SpellTotems");
  const others = MISC_TABLES.map(bySpell);
  const castTime = byIndex("SpellCastTimes"), duration = byIndex("SpellDuration"), range = byIndex("SpellRange");
  const radius = byIndex("SpellRadius");
  const effectOf = (e: Row) => ({ ...e, EffectRadiusIndex: (Array.isArray(e.EffectRadiusIndex) ? e.EffectRadiusIndex : [e.EffectRadiusIndex]).map(radius) });

  const spells: Record<string, string> = {};
  const ids = new Set<number>([...(names?.keys() ?? []), ...(spellRows?.keys() ?? [])]);
  for (const id of [...ids].filter((x) => x > 0).sort((a, b) => a - b)) {
    const s = spellRows?.get(id);
    const m = [...(misc.get(id) ?? [])].sort((a, b) => int(a.DifficultyID) - int(b.DifficultyID));
    const part: Record<SpellPart, unknown> = {
      name: [names?.get(id)?.Name_lang ?? null, s?.NameSubtext_lang ?? null],
      description: [s?.Description_lang ?? null, s?.AuraDescription_lang ?? null],
      castTime: m.map((r) => castTime(r.CastingTimeIndex)),
      duration: m.map((r) => duration(r.DurationIndex)),
      cooldown: sorted(cooldowns.get(id) ?? []),
      cost: sorted(power.get(id) ?? []),
      range: m.map((r) => range(r.RangeIndex)),
      level: sorted(levels.get(id) ?? []),
      effects: sorted((effects.get(id) ?? []).map(effectOf)),
      reagents: [sorted(reagents.get(id) ?? []), sorted(totems.get(id) ?? [])],
      icon: m.map((r) => [r.SpellIconFileDataID ?? null, r.ActiveIconFileDataID ?? null]),
      misc: [m.map((r) => without(r, MISC_ELSEWHERE)), ...others.map((t) => sorted(t.get(id) ?? []))],
    };
    spells[String(id)] = SPELL_PARTS.map(([p]) => hash(part[p])).join("");
  }
  return SpellDigests.parse({ schema: SPELL_DIGEST_SCHEMA, label: LABEL, build, encryptedBlocks, spells });
}

/** One spell per line, so a diff between builds reads spell by spell. */
export function writeSpellDigests(root: string, digests: SpellDigests): string {
  const path = join(root, SPELL_DIGESTS_REL);
  mkdirSync(dirname(path), { recursive: true });
  const ids = Object.keys(digests.spells).sort((a, b) => Number(a) - Number(b));
  const lines = ids.map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(digests.spells[id])}`).join(",\n");
  const { spells: _s, ...head } = digests;
  writeFileSync(path, `${JSON.stringify(head).slice(0, -1)},"spells":{\n${lines}\n}}\n`);
  return path;
}

export function readSpellDigests(root: string): SpellDigests | null {
  const path = join(root, SPELL_DIGESTS_REL);
  return existsSync(path) ? SpellDigests.parse(JSON.parse(readFileSync(path, "utf8"))) : null;
}

const parts = (d: string) => Array.from({ length: d.length / HEX }, (_, i) => d.slice(i * HEX, (i + 1) * HEX));

export interface SpellDiff { spells: SpellChanges | null; warnings: string[] }

/**
 * Spells added, removed and changed between two builds. When the spell tables skip a different number of encrypted
 * blocks, an id read for the first time may have been in a block before, so nothing is listed.
 */
export function diffSpellDigests(before: SpellDigests, after: SpellDigests, spoiler: boolean): SpellDiff {
  const moved = SPELL_TABLES.filter((t) => before.encryptedBlocks[t] !== after.encryptedBlocks[t]);
  const warnings: string[] = [];
  if (moved.length) {
    // The site reads every warning the watch writes (web/src/lib/talents/freshness-records.ts); its test finds them by `warnings.push`.
    warnings.push(`the spell tables skip a different number of encrypted blocks than before (${moved.join(", ")}), so new and changed spells are not listed`);
    return { spells: null, warnings };
  }
  const added: number[] = [], removed: number[] = [], changed: SpellChanges["changed"] = [];
  for (const [key, d] of Object.entries(after.spells)) {
    const old = before.spells[key];
    if (old === undefined) added.push(Number(key));
    else if (old !== d) {
      const [x, y] = [parts(old), parts(d)];
      changed.push({ id: Number(key), fields: SPELL_PARTS.flatMap(([part], i) => (x[i] === y[i] ? [] : [part])) });
    }
  }
  for (const key of Object.keys(before.spells)) if (!(key in after.spells)) removed.push(Number(key));
  const byNumber = (a: number, b: number) => a - b;
  return {
    spells: { spoiler, comparedTo: before.build.buildId, added: added.sort(byNumber), removed: removed.sort(byNumber), changed: changed.sort((a, b) => a.id - b.id) },
    warnings,
  };
}
