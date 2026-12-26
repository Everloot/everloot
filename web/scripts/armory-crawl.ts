/**
 * The hourly armory crawl (kb/src/armory) with the site's game files beside it, so a worn item Blizzard sends no level
 * for gets its level from ItemSparse as the character is read. The crawl itself, its flags and its rules are the kb's.
 *
 * Run from web/: npm run armory-crawl -- --region us|eu [--budget <calls>] [--dry-run]
 */
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type { FileLevels } from "@kb/armory/crawl";
import { loadSiteAssets, privateStoreFromEnv, readItemLevels, type PrivateStore, type SiteAssets } from "@/lib/game-assets";

/**
 * Item levels from the game files for one run. Each file, the manifest included, is asked for at most once: a read that
 * failed is not tried again before the next run. An item the files give no level, or 0, is left out.
 */
export function runFileLevels(
  loadAssets: () => Promise<SiteAssets | null> = loadSiteAssets,
  store: PrivateStore | null = privateStoreFromEnv(),
): (itemIds: readonly number[]) => Promise<FileLevels> {
  let assets: Promise<SiteAssets | null> | undefined;
  const files = new Map<string, Promise<unknown>>();
  const once: PrivateStore | null = store && {
    read(path) {
      let file = files.get(path);
      if (!file) files.set(path, file = store.read(path));
      return file;
    },
  };
  return async (itemIds) => {
    const read = await readItemLevels(await (assets ??= loadAssets()), itemIds, once);
    return { complete: read.complete, levels: new Map([...read.levels].filter(([, l]) => l.level > 0).map(([id, l]) => [id, l.level])) };
  };
}

async function main() {
  const { values } = parseArgs({
    options: { region: { type: "string" }, budget: { type: "string" }, "dry-run": { type: "boolean" } },
  });
  const { armoryCrawl } = await import("@kb/armory/index");
  await armoryCrawl(new Map(Object.entries(values).map(([name, value]) => [name, String(value)])), { fileLevels: runFileLevels() });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0), (err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
