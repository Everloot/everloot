import Link from "@/components/Link";
import { ChangeEntry as BuildRecord } from "@kb/build-watch/changes";
import { entityChanges, type EntityChangeRow } from "@kb/build-watch/entity-changes";
import type { ChangeEntry } from "@/lib/changes";
import { PUBLISHED_CHANGES } from "@/lib/talents/freshness-records";
import { loadSpellTalents } from "@/lib/talents/spell-talents";

type SpellPreview = EntityChangeRow & { spellId: number; name: string };
export type BuildSpellComparison = { previous: string; rows: SpellPreview[] };

const PREVIEW_LIMIT = 3;
const DISPLAY_EFFECT = /^Effect \d+ (?:base points|period|chain targets|radius \(yards\))$/;

/** Only attach compared client records to the exact visible Forever build, with links for current talents. */
export async function buildSpellChanges(entries: readonly ChangeEntry[]): Promise<Map<string, BuildSpellComparison>> {
  const versions = new Set(entries.flatMap((entry) => entry.type === "build" && entry.game === "forever" && entry.version ? [entry.version] : []));
  const result = new Map<string, BuildSpellComparison>();
  if (!versions.size) return result;

  const records = PUBLISHED_CHANGES.flatMap((raw) => {
    const build = raw as { build?: { version?: string } } | null;
    if (!build?.build?.version || !versions.has(build.build.version)) return [];
    const parsed = BuildRecord.safeParse(raw);
    if (!parsed.success) return [];
    const record = parsed.data;
    if (record.product !== "wowf" || !record.live || record.spoiler || record.initial || !record.previous || !record.talents?.spellValues.length) return [];
    return [{ record, previous: record.previous.version, spells: record.talents.spellValues }];
  });
  if (!records.length) return result;

  const publicTalents = await loadSpellTalents();
  for (const { record, previous, spells } of records) {
    const rows: SpellPreview[] = [];
    const seen = new Set<number>();
    for (const spell of spells) {
      if (spell.spoiler || seen.has(spell.spellId) || !publicTalents.has(spell.spellId)) continue;
      const [change] = entityChanges([record], { kind: "spell", id: spell.spellId });
      // The entity reader formats game units and omits hashes. Keep this feed preview to a few numeric fields.
      const value = change?.rows.find((row) => row.before !== null && row.after !== null && (row.label === "Duration" || DISPLAY_EFFECT.test(row.label)));
      if (!value) continue;
      rows.push({ ...value, spellId: spell.spellId, name: spell.spellName ?? spell.name });
      seen.add(spell.spellId);
      if (rows.length === PREVIEW_LIMIT) break;
    }
    if (rows.length) result.set(record.build.version, { previous, rows });
  }
  return result;
}

export default function BuildSpellChanges({ comparison }: { comparison: BuildSpellComparison }) {
  return (
    <div className="w-full min-w-0 border-t border-line pt-2">
      <p className="text-cell-2 text-muted">From the game files, unconfirmed · Compared with {comparison.previous}</p>
      <ul className="mt-1 space-y-1 text-cell-2">
        {comparison.rows.map((row) => (
          <li key={row.spellId}>
            <Link href={`/database/spells/${row.spellId}`} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">{row.name}</Link>
            {" · "}{row.label}: <span className="tabular-nums">{row.before} → {row.after}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
