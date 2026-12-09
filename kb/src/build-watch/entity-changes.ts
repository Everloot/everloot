/**
 * One entity's changes across builds, read from the build watch's change entries (changes.ts): the rows a database
 * page shows in its Changes section. The entries already hold id-level rows for what the pages read (spell values by
 * spell id, talent nodes with the spells they hold, map zones by map id, items and spells by id), so this only picks and
 * words them. An item's or spell's parts are compared by hash, so a row only says which part changed, never from what to what.
 *
 * Spoilers stay out: an entry from a build players cannot play yet, and any item marked as a spoiler, gives no row.
 * The pages have no spoiler switch of their own, so this is the default the /changes timeline shows. Tooltip text is
 * compared by hash in the entries and is only ever said to have changed.
 */
import type { ChangeEntry } from "./changes.js";

export type EntityRef = { kind: "spell"; id: number } | { kind: "zone"; id: number } | { kind: "item"; id: number };

/** A row: `label` alone is the whole sentence; with `before`/`after` it names the field that went from one to the other. */
export interface EntityChangeRow { label: string; before: string | null; after: string | null }
/** One build's rows; `id` is the entry id (`<product>-<buildId>`), `build` its version. */
export interface EntityBuildChanges { id: string; build: string; rows: EntityChangeRow[] }

const said = (label: string): EntityChangeRow => ({ label, before: null, after: null });
const num = (v: number) => String(Math.round(v * 100) / 100);
const seconds = (v: number | string | null) => (v === null ? "none" : typeof v === "number" ? `${num(v / 1000)} s` : v);
const plain = (v: number | string | null) => (v === null ? "none" : typeof v === "number" ? num(v) : v);

const EFFECT_FIELDS: Record<string, [string, (v: number | string | null) => string]> = {
  basePoints: ["base points", plain], dieSides: ["die sides", plain], periodMs: ["period", seconds],
  chainTargets: ["chain targets", plain], miscValue: ["misc value", plain], radiusYards: ["radius (yards)", plain],
};

/** A spell value change in words: "Effect 2 base points", "Duration"; the tooltip only as changed. */
function valueRow(c: { field: string; before: number | string | null; after: number | string | null }): EntityChangeRow {
  if (c.field === "text") return said("Tooltip text changed");
  if (c.field === "durationMs") return { label: "Duration", before: seconds(c.before), after: seconds(c.after) };
  const m = /^effect (\d+) (\w+)$/.exec(c.field);
  const f = m ? EFFECT_FIELDS[m[2]!] : undefined;
  if (m && f) return { label: `Effect ${m[1]} ${f[0]}`, before: f[1](c.before), after: f[1](c.after) };
  return { label: c.field, before: plain(c.before), after: plain(c.after) };
}

const at = (p: { tree: string | null; row: number; col: number }) => `${p.tree ? `${p.tree}, ` : ""}row ${p.row + 1}, column ${p.col + 1}`;
const gate = (u: { spentRequired?: { amount: number } }) => (u.spentRequired ? `${u.spentRequired.amount} points` : "none");
const spells = (ids: number[]) => ids.map((id) => `spell ${id}`).join(", ") || "none";

function spellRows(e: ChangeEntry, id: number): EntityChangeRow[] {
  const rows: EntityChangeRow[] = [];
  const t = e.talents;
  if (t) {
    const holds = (x: { spellIds?: number[]; spoiler: boolean }) => !x.spoiler && (x.spellIds?.includes(id) ?? false);
    for (const x of t.added) if (holds(x)) rows.push(said("Talent added"));
    for (const x of t.removed) if (holds(x)) rows.push(said("Talent removed"));
    for (const x of t.moved) if (holds(x)) rows.push({ label: "Talent position", before: at(x.from), after: at(x.to) });
    for (const x of t.ranks) if (holds(x)) rows.push({ label: "Talent ranks", before: String(x.before), after: String(x.after) });
    for (const x of t.gates) if (holds(x)) {
      const [b, a] = [gate(x.before), gate(x.after)];
      rows.push(b === a ? said("Talents needed first changed") : { label: "Points spent first", before: b, after: a });
    }
    for (const x of t.prereqs) if (holds(x)) rows.push(said("Talents needed first changed"));
    // A swap names the spell on both sides, so it shows on the page of either.
    for (const x of t.replaced) if (!x.spoiler && (x.before.includes(id) || x.after.includes(id))) rows.push({ label: "Talent spell", before: spells(x.before), after: spells(x.after) });
    for (const x of t.spellValues) if (!x.spoiler && x.spellId === id) rows.push(...x.changes.map(valueRow));
  }
  for (const x of e.raidBuffs?.spellChanges ?? []) if (!x.spoiler && x.spellId === id) rows.push(said(`Raid buff ${x.label}: ${x.change}`));
  rows.push(...spellPartRows(e, id));
  return rows;
}

/** What changed about a spell's parts, in words; the spell tables give hashes only, so a part is only said to have changed. */
const SPELL_PART_WORDS: Record<string, string> = {
  name: "Name or rank changed", description: "Tooltip text changed", castTime: "Cast time changed", duration: "Duration changed",
  cooldown: "Cooldown changed", cost: "Cost changed", range: "Range changed", level: "Level changed", effects: "Effect values changed",
  reagents: "Reagents or tools changed", icon: "Icon changed", misc: "Other spell data changed",
};

/**
 * The spell section's rows for one spell. A part the talent section already gives with its numbers (duration, effects,
 * tooltip text) is left out, so a talent spell's page says each change once.
 */
export function spellPartRows(e: ChangeEntry, id: number): EntityChangeRow[] {
  const sp = e.spells;
  if (!sp || sp.spoiler) return [];
  if (sp.removed.includes(id)) return [said("Removed from the game files")];
  const fields = sp.changed.find((c) => c.id === id)?.fields ?? [];
  const values = (e.talents?.spellValues ?? []).filter((x) => !x.spoiler && x.spellId === id).flatMap((x) => x.changes.map((c) => c.field));
  const covered = new Set([
    ...(values.includes("text") ? ["description"] : []),
    ...(values.includes("durationMs") ? ["duration"] : []),
    ...(values.some((f) => f.startsWith("effect ")) ? ["effects"] : []),
  ]);
  return fields.filter((f) => !covered.has(f)).map((f) => said(SPELL_PART_WORDS[f] ?? `${f} changed`));
}

function zoneRows(e: ChangeEntry, id: number): EntityChangeRow[] {
  return (e.mapChanges ?? []).filter((x) => x.kind === "zone" && x.id === id && !x.spoiler).map((x) => {
    if (x.change === "added") return said("Zone added to the map");
    if (x.change === "removed") return said("Zone removed from the map");
    const m = /^bounds (\S+) -> (\S+)$/.exec(x.change);
    return m ? { label: "Map bounds", before: m[1]!, after: m[2]! } : said(x.change);
  });
}

/** What changed about an item, in words; the item tables give hashes only, so a part is only said to have changed. */
const ITEM_PART_WORDS: Record<string, string> = {
  "tooltip-added": "Tooltip added to the game files", "tooltip-removed": "Tooltip removed from the game files",
  name: "Name changed", quality: "Quality changed", itemLevel: "Item level changed", requiredLevel: "Required level changed",
  binding: "Binding changed", category: "Class, subclass or slot changed", stats: "Stat kinds changed",
  weapon: "Weapon speed or damage changed", sellPrice: "Sell price changed", lines: "Other tooltip lines changed", icon: "Icon changed",
};

function itemRows(e: ChangeEntry, id: number): EntityChangeRow[] {
  const it = e.items;
  if (!it || it.spoiler) return [];
  if (it.removed.includes(id)) return [said("Removed from the game files")];
  return (it.changed.find((c) => c.id === id)?.fields ?? []).map((f) => said(ITEM_PART_WORDS[f] ?? `${f} changed`));
}

const shown = (entries: readonly ChangeEntry[]) => entries.filter((e) => e.live && !e.spoiler);

/**
 * The build an item first appeared in: the oldest build players can play whose entry lists it as added. Null when no
 * compared build added it, which includes every item already in the first build the item digests were taken from:
 * when those were added is not known.
 */
export function itemAddedIn(entries: readonly ChangeEntry[], id: number): { id: string; build: string } | null {
  const hit = shown(entries).filter((e) => e.items && !e.items.spoiler && e.items.added.includes(id)).sort((a, b) => a.build.buildId - b.build.buildId)[0];
  return hit ? { id: hit.id, build: hit.build.version } : null;
}

/** The entity's changes, newest build first; empty when it never changed in a build players can play. */
export function entityChanges(entries: readonly ChangeEntry[], ref: EntityRef): EntityBuildChanges[] {
  const rows = ref.kind === "spell" ? spellRows : ref.kind === "zone" ? zoneRows : itemRows;
  return shown(entries)
    .map((e) => ({ id: e.id, build: e.build.version, buildId: e.build.buildId, rows: rows(e, ref.id) }))
    .filter((b) => b.rows.length)
    .sort((a, b) => b.buildId - a.buildId)
    .map(({ id, build, rows }) => ({ id, build, rows }));
}
