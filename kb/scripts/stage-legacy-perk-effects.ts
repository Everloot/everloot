import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClientAssets } from "../src/client-assets.js";
import { readClientMeta } from "../src/client-snapshot.js";
import { LegacyPerkCatalog } from "../src/legacy-perks/catalog.js";
import { LEGACY_EFFECTS_FILE, legacyEffectsFolder } from "../src/legacy-perks/effects-file.js";

const [snapshotPath, catalogPath, stagingRoot] = process.argv.slice(2);
if (!snapshotPath || !catalogPath || !stagingRoot) {
  throw new Error("Usage: npx tsx scripts/stage-legacy-perk-effects.ts <snapshot.sqlite> <legacy-perks.json> <staging folder>");
}
const catalog = LegacyPerkCatalog.parse(JSON.parse(readFileSync(catalogPath, "utf8")));
if (readClientMeta(snapshotPath).buildConfig !== catalog.build.buildConfig) {
  throw new Error("Use a snapshot from the same build config as the Legacy perk catalog.");
}
const legacyEntries = catalog.trees.flatMap((tree) => tree.nodes.flatMap((node) =>
  node.kind !== null && node.ranks.value !== null ? node.entries.filter((entry) => entry.name !== "Unknown") : []));
const scratch = mkdtempSync(join(tmpdir(), "everloot-legacy-effects-"));
try {
  const { legacyEffects } = await buildClientAssets({
    snapshotPath, outDir: scratch, legacyEntries, items: new Set(),
    source: { async read() { return null; }, fileStatus: () => "absent", async readFile() { return null; } },
    convert: async () => [],
  });
  if (!legacyEffects) throw new Error("No Legacy perk effects were generated.");
  const folder = join(stagingRoot, `${legacyEffectsFolder(catalog.build)}-private`);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, LEGACY_EFFECTS_FILE);
  writeFileSync(file, `${JSON.stringify(legacyEffects)}\n`);
  const spells = Object.values(legacyEffects.spells);
  console.log(`Staged ${spells.length}/${legacyEntries.length} Legacy entries (${new Set(spells.map((spell) => spell.spellId)).size} distinct spells) in ${file}.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
