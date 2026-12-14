import { CLIENT_LAYER } from "@kb/client-layer-file";
import { loadSiteAssets, loadSpellNames, type SiteAssets } from "@/lib/game-assets";
import { loadWikiEntityNames, shownEntityName, type WikiEntityNames } from "@/lib/wiki-entity-names";

/**
 * The name a spell page shows: the game files' spell name, else its tooltip's, and a wiki name only when the files
 * give none. The spell page and the /changes build card both name spells by this rule.
 */
export function shownSpellName(id: number, files: { names: Map<number, string> } | null, assets: SiteAssets | null, wiki: WikiEntityNames | null) {
  return shownEntityName(id, files?.names.get(id) || assets?.spellTips.get(id)?.name, wiki);
}

/** Reads the names once and gives the shown name of a spell, or undefined when the spell page would not name it. */
export async function loadShownSpellNames(): Promise<(id: number) => string | undefined> {
  const [files, assets, wiki] = await Promise.all([loadSpellNames(CLIENT_LAYER.build.version), loadSiteAssets(), loadWikiEntityNames("spell")]);
  return (id) => shownSpellName(id, files, assets, wiki).name;
}
