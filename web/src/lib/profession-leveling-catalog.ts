import guideSource from "@/data/game-data/client-profession-guide.json";
import { GAME_DATA_CREDIT } from "@everloot/protocol";
import { pathFactsFromRecords } from "@kb/recipe-thresholds";
import { buildProfessionGuideData, type ProfessionGuideRecipe } from "./profession-guide-data";
import { CLIENT_PROFESSIONS, RECIPES_BUILD } from "./professions";

const credits = [
  GAME_DATA_CREDIT.trim(),
  `${guideSource.credit} ${guideSource.source} · ${guideSource.license}`,
  "Selected trainer observation from Tradebook, copyright 2026 Decoupled Lane Studio (MIT). See THIRD_PARTY.md.",
  "Selected requirements adapted from Warcraft Wiki contributors, CC BY-SA 4.0. Source articles are linked in the recipe data. https://creativecommons.org/licenses/by-sa/4.0/",
];

function missingBands(recipes: readonly ProfessionGuideRecipe[], target: number) {
  const covered = new Set<number>();
  for (const recipe of recipes) {
    for (const window of recipe.windows) {
      const end = window.chanceAtEnd ?? window.chance;
      for (let skill = window.fromSkill; skill < window.toSkill; skill++) {
        const chance = window.chance + (end - window.chance) * (skill - window.fromSkill) / (window.toSkill - window.fromSkill);
        if (window.evidence !== "modeled" || chance >= 0.1 - Number.EPSILON) covered.add(skill);
      }
    }
  }
  const gaps: { fromSkill: number; toSkill: number }[] = [];
  for (let skill = 1; skill < target; skill++) {
    if (covered.has(skill)) continue;
    const last = gaps.at(-1);
    if (last?.toSkill === skill) last.toSkill++;
    else gaps.push({ fromSkill: skill, toSkill: skill + 1 });
  }
  return gaps;
}

export function buildLevelingCatalog() {
  if (guideSource.version !== RECIPES_BUILD) throw new Error("Profession guide and recipe client builds differ");
  const facts = pathFactsFromRecords([]);
  const professions = CLIENT_PROFESSIONS.filter(p => !["herbalism", "mining", "skinning", "fishing"].includes(p.slug))
    .flatMap(profession => {
      const guide = buildProfessionGuideData(profession, facts, () => undefined);
      const rankStops = [...guide.rankStops].sort((a, b) => a.cap - b.cap);
      if (rankStops.length === 0) return [];
      const maxSkill = Math.max(...rankStops.map(stop => stop.nextCap ?? stop.cap));
      const recipes = [...guide.recipes].sort((a, b) => a.id - b.id).map(({ name: _name, prices: _prices, tradableItems: _tradable, ...recipe }) => ({
        ...recipe,
        acquisitionSkill: Math.min(...recipe.windows.map(window => window.fromSkill)),
      }));
      // Recipes that need a live auction listing stay on the site, and so do the materials only they use.
      const materials = new Set(guide.recipes.flatMap(recipe => [...recipe.reagents, ...(recipe.unlockReagents ?? [])].map(row => row.itemId)));
      const used = <T>(rows: Record<number, T>) => Object.fromEntries(Object.entries(rows).filter(([itemId]) => materials.has(Number(itemId)))) as Record<number, T>;
      return [{
        id: profession.id, slug: profession.slug, maxSkill, recipes, rankStops,
        vendorBuyCopper: used(guide.vendorBuyCopper),
        vendorNpcIds: used(guide.vendorNpcIds),
        coverage: {
          ...guide.coverage,
          missingSkillBands: missingBands(guide.recipes, maxSkill),
          unsourcedRankCaps: rankStops.filter(stop => !stop.source).map(stop => stop.cap),
        },
      }];
    }).sort((a, b) => a.id - b.id);
  return { version: 1, build: RECIPES_BUILD, credits, professions };
}

type Catalog = ReturnType<typeof buildLevelingCatalog>;

export function renderLevelingJson(catalog: Catalog): string {
  const { professions, ...meta } = catalog;
  return `{${JSON.stringify(meta).slice(1, -1)},\n"professions":[\n` + professions.map(({ recipes, ...profession }) =>
    `{${JSON.stringify(profession).slice(1, -1)},\n"recipes":[\n${recipes.map(recipe => JSON.stringify(recipe)).join(",\n")}\n]}`,
  ).join(",\n") + "\n]}\n";
}

function luaString(value: string): string {
  return '"' + value.replace(/[\u0000-\u001f"\\]/g, char =>
    char === '"' || char === "\\" ? "\\" + char : "\\" + String(char.charCodeAt(0)).padStart(3, "0")) + '"';
}

function luaValue(value: unknown, depth = 0): string {
  if (value === null) return "nil";
  if (typeof value === "string") return luaString(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (!value || typeof value !== "object") throw new Error("Unsupported catalog value");
  const entry = (item: unknown) => luaValue(item, depth + 1);
  const fields = Array.isArray(value) ? value.map(entry) : Object.entries(value).flatMap(([key, field]) =>
    field == null ? [] : [`[${/^\d+$/.test(key) ? key : luaString(key)}]=${entry(field)}`]);
  // Keep profession and recipe records on separate lines for review.
  const separator = fields.length > 1 && (depth < 4 || fields.length > 64) ? ",\n" + "  ".repeat(depth + 1) : ",";
  return "{" + fields.join(separator) + "}";
}

export function renderLevelingLua(catalog: Catalog): string {
  return "-- Generated by web/scripts/export-profession-leveling.ts.\nEverloot.ProfessionLevelingData = " + luaValue(catalog) + "\n";
}
