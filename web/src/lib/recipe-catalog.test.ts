import { expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { buildRecipeCatalog, taughtItemId, teachingItemIds } from "./recipe-catalog";
import { CLIENT_PROFESSIONS } from "./professions";
import { filterRecipes } from "./profession-planner";

test("search receives only the viewed profession and the names its page supplies", () => {
 const p = CLIENT_PROFESSIONS[0];
 const id = p.recipes.find(r => r.reagents.length)!.reagents[0].itemId;
 const rows = buildRecipeCatalog(p, n => n === id ? "Test material" : `Item ${n}`, () => undefined, n => n === id);
 expect(rows.flatMap(r => r.reagents).filter(x => x.itemId === id).every(x => x.unconfirmed)).toBe(true);
 expect(rows).toHaveLength(p.recipes.length);
 expect(rows.every(r => r.slug === p.slug && /^Unnamed spell \(ID \d+\)$/.test(r.name))).toBe(true);
 expect(filterRecipes(rows, "Test material", null).length).toBeGreaterThan(0);
 expect(rows.flatMap(r => r.recipeItems).every(x => x.sources.length === 0)).toBe(true);
 expect(teachingItemIds(p.recipes.map(r => r.spellId)).length).toBeGreaterThan(0);
});

test("committed teaching data contains no names and no public name catalogs remain", () => {
 const data = JSON.parse(readFileSync("src/data/game-data/client-recipe-items.json", "utf8"));
 expect(data).not.toHaveProperty("names");
 for (const file of ["src/data/profession-search-names.json", "src/data/profession-recipe-sources.json", "src/app/tools/professions/recipe-catalog.json/route.ts", "src/app/tools/professions/[profession]/recipe-catalog.json/route.ts"]) expect(existsSync(file)).toBe(false);
});

test("a recipe item's taught item is the item its one recipe creates, from the committed files only", () => {
 // Pattern: Blue Linen Vest teaches spell 7630, which creates item 6240 (client-recipe-items.json, client-recipes.json).
 expect(taughtItemId(6270)).toBe(6240);
 // An item that teaches nothing, and a recipe item whose recipe creates no item (an enchant), have none.
 expect(taughtItemId(6240)).toBeNull();
 const p = CLIENT_PROFESSIONS.flatMap(x => x.recipes).find(r => r.itemId === null && teachingItemIds([r.spellId]).length);
 if (p) expect(taughtItemId(teachingItemIds([p.spellId])[0])).toBeNull();
});

test("a catalog recipe carries its game-file output item and quantity, unavailable where the files do not give one", () => {
 const engineering = CLIENT_PROFESSIONS.find(p => p.slug === "engineering")!;
 const rows = buildRecipeCatalog(engineering, n => `Item ${n}`, () => undefined);
 // Crafted Light Shot makes 200; Coarse Dynamite's yield varies, so its range is unavailable rather than one.
 expect(rows.find(r => r.spellId === 3920)?.output).toEqual({ itemId: 8067, minimum: 200, maximum: 200 });
 expect(rows.find(r => r.spellId === 3931)?.output).toEqual({ itemId: 4365, minimum: null, maximum: null });
 const enchant = CLIENT_PROFESSIONS.find(p => p.slug === "enchanting")!;
 const made = buildRecipeCatalog(enchant, n => `Item ${n}`, () => undefined);
 expect(made.filter(r => r.itemName === null).every(r => r.output === undefined)).toBe(true);
});
