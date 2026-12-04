import { loadLegacyEffects, loadSiteAssets, loadSpellNames, tipLabel, type PrivateStore, type SpellTip } from "@/lib/game-assets";
import type { LegacyPerkCatalog } from "@kb/legacy-perks/catalog";
import { isPlannable } from "./plan";

export type PerkArt = Partial<Record<number, SpellTip & { ranks?: { text: string; partial: boolean }[] }>>;

export async function loadPerkArt(catalog: LegacyPerkCatalog, store?: PrivateStore | null): Promise<{ catalog: LegacyPerkCatalog; art: PerkArt }> {
  const [assets, names, effects] = await Promise.all([
    loadSiteAssets(),
    loadSpellNames(catalog.build.version, undefined, store),
    loadLegacyEffects(catalog.build, store),
  ]);
  const art: PerkArt = {};
  const trees = catalog.trees.map((tree) => ({
    ...tree,
    nodes: tree.nodes.map((node) => {
      if (!isPlannable(node)) return node;
      const entries = node.entries.map((entry) => {
        if (entry.name === "Unknown") return entry;
        const name = entry.name ?? names?.names.get(entry.spellId) ?? null;
        const definition = assets?.talents.get(entry.definitionId);
        const stored = effects[entry.definitionId];
        const effect = stored?.spellId === entry.spellId ? stored : undefined;
        const icon = assets?.spellIcons.get(entry.spellId) ?? definition?.icon ?? null;
        if (effect?.description.text || icon) {
          art[entry.id] = {
            name: name ?? "Perk effect",
            icon,
            text: effect?.description.text ?? null,
            partial: (effect?.description.unresolved.length ?? 0) > 0,
            ranks: effect?.ranks?.map(({ text, unresolved }) => ({ text, partial: unresolved.length > 0 })),
            label: tipLabel({ label: catalog.label, version: catalog.build.version }),
          };
        }
        return { ...entry, name };
      });
      return { ...node, entries };
    }),
  }));
  return { catalog: { ...catalog, trees }, art };
}
