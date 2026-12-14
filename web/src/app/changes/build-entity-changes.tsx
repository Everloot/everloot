import Link from "@/components/Link";
import { ChangeEntry as BuildRecord } from "@kb/build-watch/changes";
import { entityChanges, type EntityChangeRow } from "@kb/build-watch/entity-changes";
import { Disclosure } from "@/components/ui";
import type { ChangeEntry } from "@/lib/changes";
import { shownItemName } from "@/lib/items";
import { loadShownNames } from "@/lib/shown-item-names";
import { loadShownSpellNames } from "@/lib/shown-spell-names";
import { PUBLISHED_CHANGES } from "@/lib/talents/freshness-records";
import { loadSpellTalents } from "@/lib/talents/spell-talents";

type SpellRef = { spellId: number; name: string };
type SpellPreview = EntityChangeRow & SpellRef;
type SpellDetails = SpellRef & { values: EntityChangeRow[] };
type ClassSpellDetails = { className: string; spells: Map<number, SpellDetails> };
type ItemChange = { itemId: number; name: string; fields: string[] };
type SpellChange = SpellRef & { fields: string[] };
export type BuildEntityComparison = { previous: string; rows: SpellPreview[]; classes: ClassSpellDetails[]; items: ItemChange[]; spells: SpellChange[] };

const PREVIEW_LIMIT = 3;
const ITEM_LIMIT = 12;
const SPELL_LIMIT = 12;
const DISPLAY_EFFECT = /^Effect \d+ (?:base points|period|chain targets|radius \(yards\))$/;
const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

/** Attach comparisons to the exact visible Forever build, with links for current talents and public item names. */
export async function buildEntityChanges(entries: readonly ChangeEntry[]): Promise<Map<string, BuildEntityComparison>> {
  const versions = new Set(entries.flatMap((entry) => entry.type === "build" && entry.game === "forever" && entry.version ? [entry.version] : []));
  const result = new Map<string, BuildEntityComparison>();
  if (!versions.size) return result;

  const records = PUBLISHED_CHANGES.flatMap((raw) => {
    const build = raw as { build?: { version?: string } } | null;
    if (!build?.build?.version || !versions.has(build.build.version)) return [];
    const parsed = BuildRecord.safeParse(raw);
    if (!parsed.success) return [];
    const record = parsed.data;
    if (record.product !== "wowf" || !record.live || record.spoiler || record.initial || !record.previous) return [];
    const spells = record.talents?.spellValues ?? [];
    const changedItems = record.items && !record.items.spoiler ? record.items.changed : [];
    const changedSpells = record.spells && !record.spells.spoiler ? record.spells.changed : [];
    return spells.length || changedItems.length || changedSpells.length ? [{ record, previous: record.previous.version, spells, changedItems, changedSpells }] : [];
  });
  if (!records.length) return result;

  const [publicTalents, shownNames, spellName] = await Promise.all([
    records.some(({ spells }) => spells.length) ? loadSpellTalents() : null,
    records.some(({ changedItems }) => changedItems.length) ? loadShownNames() : null,
    records.some(({ changedSpells }) => changedSpells.length) ? loadShownSpellNames() : null,
  ]);
  for (const { record, previous, spells, changedItems, changedSpells } of records) {
    const rows: SpellPreview[] = [];
    const classes = new Map<string, ClassSpellDetails>();
    for (const spell of spells) {
      const talents = publicTalents?.get(spell.spellId);
      if (spell.spoiler || !talents?.length) continue;
      const [change] = entityChanges([record], { kind: "spell", id: spell.spellId });
      // The entity reader formats game units and omits hashes. Display the same numeric fields in both views.
      const values = change?.rows.filter((row) => row.before !== null && row.after !== null && (row.label === "Duration" || DISPLAY_EFFECT.test(row.label))) ?? [];
      const [value] = values;
      if (!value) continue;
      const ref = { spellId: spell.spellId, name: spell.spellName ?? spell.name };
      if (rows.length < PREVIEW_LIMIT && !rows.some((row) => row.spellId === spell.spellId)) rows.push({ ...value, ...ref });

      const talent = talents.find((t) => t.className === spell.className);
      if (!talent) continue;
      let group = classes.get(talent.classSlug);
      if (!group) {
        group = { className: talent.className, spells: new Map() };
        classes.set(talent.classSlug, group);
      }
      if (!group.spells.has(spell.spellId)) {
        const distinct = new Map(values.map((row) => [JSON.stringify([row.label, row.before, row.after]), row]));
        group.spells.set(spell.spellId, { ...ref, values: [...distinct.values()] });
      }
    }
    const items = shownNames ? changedItems.flatMap(({ id }) => {
      const name = shownItemName(id, shownNames.agreed, shownNames.matched?.names);
      if (!name) return [];
      const [change] = entityChanges([record], { kind: "item", id });
      return change ? [{ itemId: id, name: name.name, fields: change.rows.map(({ label }) => label) }] : [];
    }) : [];
    // Talent spells shown in the preview or the class section above are not listed again.
    const inTalents = new Set([...rows.map((row) => row.spellId), ...[...classes.values()].flatMap((group) => [...group.spells.keys()])]);
    const changed = spellName ? changedSpells.flatMap(({ id }) => {
      const name = inTalents.has(id) ? undefined : spellName(id);
      if (!name) return [];
      const [change] = entityChanges([record], { kind: "spell", id });
      return change ? [{ spellId: id, name, fields: change.rows.map(({ label }) => label) }] : [];
    }) : [];
    if (rows.length || items.length || changed.length) result.set(record.build.version, { previous, rows, classes: [...classes.values()], items, spells: changed });
  }
  return result;
}

function SpellLink({ spellId, name }: SpellRef) {
  return <Link href={`/database/spells/${spellId}`} className={LINK}>{name}</Link>;
}

export default function BuildEntityChanges({ comparison }: { comparison: BuildEntityComparison }) {
  return (
    <div className="w-full min-w-0 border-t border-line pt-2">
      <p className="text-cell-2 text-muted">From the game files, unconfirmed · Compared with {comparison.previous}</p>
      {comparison.rows.length > 0 && <ul className="mt-1 space-y-1 text-cell-2">
        {comparison.rows.map((row) => (
          <li key={row.spellId}>
            <SpellLink spellId={row.spellId} name={row.name} />
            {" · "}{row.label} <span className="tabular-nums">{row.before} → {row.after}</span>
          </li>
        ))}
      </ul>}
      {comparison.classes.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-cell-2 font-semibold text-fg">Talent spell values by class</p>
          {comparison.classes.map(({ className, spells }) => (
            <Disclosure key={className} summary={className}>
              <ul className="space-y-2 text-cell-2">
                {[...spells.values()].map(({ spellId, name, values }) => (
                  <li key={spellId}>
                    <SpellLink spellId={spellId} name={name} />
                    <ul className="mt-1 space-y-1 pl-3">
                      {values.map((row) => (
                        <li key={JSON.stringify([row.label, row.before, row.after])}>
                          {row.label} <span className="tabular-nums">{row.before} → {row.after}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </Disclosure>
          ))}
        </div>
      )}
      {comparison.items.length > 0 && (
        <div className="mt-3">
          <Disclosure summary="Changed items">
            <ul className="space-y-2 text-cell-2">
              {comparison.items.slice(0, ITEM_LIMIT).map(({ itemId, name, fields }) => (
                <li key={itemId}>
                  <Link href={`/database/items/${itemId}#entity-changes`} className={LINK}>{name}</Link>
                  {" · "}{fields.join(" · ")}
                </li>
              ))}
            </ul>
            {comparison.items.length > ITEM_LIMIT && <p className="mt-2 text-cell-2 text-muted">Showing {ITEM_LIMIT} of {comparison.items.length} named items.</p>}
          </Disclosure>
        </div>
      )}
      {comparison.spells.length > 0 && (
        <div className="mt-3">
          <Disclosure summary="Changed spells">
            <ul className="space-y-2 text-cell-2">
              {comparison.spells.slice(0, SPELL_LIMIT).map(({ spellId, name, fields }) => (
                <li key={spellId}>
                  <Link href={`/database/spells/${spellId}#entity-changes`} className={LINK}>{name}</Link>
                  {" · "}{fields.join(" · ")}
                </li>
              ))}
            </ul>
            {comparison.spells.length > SPELL_LIMIT && <p className="mt-2 text-cell-2 text-muted">Showing {SPELL_LIMIT} of {comparison.spells.length} named spells.</p>}
          </Disclosure>
        </div>
      )}
    </div>
  );
}
