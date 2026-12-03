import { describe, expect, it } from "vitest";
import {
  buildLevelingCatalog, renderLevelingLua, renderLevelingJson,
} from "./profession-leveling-catalog";

describe("portable profession catalog", () => {
  it("preserves Alchemy rank gates, source evidence, and skill coverage", () => {
    const catalog = buildLevelingCatalog();
    const alchemy = catalog.professions.find(row => row.slug === "alchemy")!;
    expect(catalog.version).toBe(1);
    expect(catalog.credits.join("\n")).toContain("CC BY 4.0");
    expect(alchemy.rankStops.find(row => row.cap === 150)).toMatchObject({
      nextRank: "Expert", nextSpellId: 3464, nextCap: 225, source: { kind: "trainer" },
    });
    expect(alchemy.recipes.some(row => row.windows.some(window => window.evidence === "verified"))).toBe(true);
    expect(alchemy.coverage.modeledSkills).toBeGreaterThan(100);
    expect(alchemy.coverage.missingSkillBands).toBeInstanceOf(Array);
    expect(alchemy.recipes.every(row => row.acquisitionSkill >= 1)).toBe(true);
    expect(catalog.professions).toHaveLength(8);
    const engineering = catalog.professions.find(row => row.slug === "engineering")!;
    expect(engineering.coverage.unsourcedRankCaps).toEqual([]);
    expect(engineering.rankStops.find(row => row.cap === 225)).toMatchObject({
      nextCap: 300, nextSpellId: 12656, source: { npcIds: [249235], minimumSkill: 200, minimumLevel: 35 },
    });
    expect(catalog.professions.find(row => row.slug === "enchanting")?.coverage.unsourcedRankCaps).toEqual([150, 225]);
  });

  it("renders a deterministic build in both runtimes", () => {
    const first = buildLevelingCatalog();
    const second = buildLevelingCatalog();
    expect(renderLevelingJson(first)).toBe(renderLevelingJson(second));
    expect(renderLevelingLua(first)).toBe(renderLevelingLua(second));
    expect(JSON.parse(renderLevelingJson(first))).toEqual(first);
    expect(renderLevelingLua(first)).toContain("Everloot.ProfessionLevelingData = ");
  });
});
