import { loadSiteAssets, loadSpellNames, tipLabel, type SpellTip } from "@/lib/game-assets";
import type { LegacyPerkCatalog } from "@kb/legacy-perks/catalog";
import { isPlannable } from "./plan";

export type PerkArt = Partial<Record<number, SpellTip>>;

export async function loadPerkArt(catalog: LegacyPerkCatalog): Promise<{ catalog: LegacyPerkCatalog; art: PerkArt }> {
  const [assets, names] = await Promise.all([loadSiteAssets(), loadSpellNames(catalog.build.version)]);
  const art: PerkArt = {};
  const trees = catalog.trees.map((tree) => ({
    ...tree,
    nodes: tree.nodes.map((node) => {
      if (!isPlannable(node)) return node;
      const entries = node.entries.map((entry) => {
        if (entry.name === "Unknown") return entry;
        const name = entry.name ?? names?.names.get(entry.spellId) ?? null;
        const spell = assets?.spellTips.get(entry.spellId);
        const definition = assets?.talents.get(entry.definitionId);
        const effect = spell?.text ? spell : definition;
        const icon = assets?.spellIcons.get(entry.spellId) ?? definition?.icon ?? null;
        if (assets && (effect?.text || icon)) {
          art[entry.id] = {
            name: name ?? "Perk effect",
            icon,
            text: effect?.text ?? null,
            partial: effect?.partial ?? false,
            label: tipLabel(assets),
          };
        }
        return { ...entry, name };
      });
      return { ...node, entries };
    }),
  }));
  return { catalog: { ...catalog, trees }, art };
}
