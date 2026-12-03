import { readFileSync, writeFileSync } from "node:fs";
import { buildLevelingCatalog, renderLevelingJson, renderLevelingLua } from "../src/lib/profession-leveling-catalog";

const catalog = buildLevelingCatalog();
const attribution = readFileSync(new URL("../../THIRD_PARTY.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const tradebookNotice = attribution.match(/Tradebook notice[^\n]*\n+\x60{3}text\s*([\s\S]+?)\x60{3}/)?.[1];
if (!tradebookNotice) throw new Error("The Tradebook redistribution notice is missing");
const withNotice = `--[[\n${tradebookNotice}]]\n` + renderLevelingLua(catalog);
writeFileSync(new URL("../src/data/game-data/profession-leveling.json", import.meta.url), renderLevelingJson(catalog));
writeFileSync(new URL("../../addon/modules/profession_leveling_data.lua", import.meta.url), withNotice);
for (const { slug, maxSkill, coverage } of catalog.professions) {
  const gaps = coverage.missingSkillBands.map(band => `${band.fromSkill}–${band.toSkill}`).join(", ");
  console.log(`${slug} 1–${maxSkill} | missing skill bands ${gaps || "none"} | unsourced caps ${coverage.unsourcedRankCaps.join(", ") || "none"}`);
}
