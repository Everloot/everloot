import { writeFileSync } from "node:fs";
import { buildLevelingCatalog, renderLevelingJson, renderLevelingLua } from "../src/lib/profession-leveling-catalog";

const catalog = buildLevelingCatalog();
writeFileSync(new URL("../src/data/game-data/profession-leveling.json", import.meta.url), renderLevelingJson(catalog));
writeFileSync(new URL("../../addon/modules/profession_leveling_data.lua", import.meta.url), renderLevelingLua(catalog));
for (const { slug, maxSkill, coverage } of catalog.professions) {
  const gaps = coverage.missingSkillBands.map(band => `${band.fromSkill}–${band.toSkill}`).join(", ");
  console.log(`${slug} 1–${maxSkill} | missing skill bands ${gaps || "none"} | unsourced caps ${coverage.unsourcedRankCaps.join(", ") || "none"}`);
}
