import { describe, expect, it } from "vitest";
import type { FullPriceRow } from "@kb/market";
import { needsPatternConfirmation } from "@kb/profession-leveling";
import { pathFactsFromRecords } from "@kb/recipe-thresholds";
import { buildProfessionGuideData, type ProfessionGuideRecipe } from "./profession-guide-data";
import { guideBuyPrice, listRecipe, openListing, priceGuideRecipe, recipeItemIds, requestedGuideItems, restrictedRecipeItem, usableListing } from "./profession-guide-prices";
import { findRecipeHints, planGuideWithShopping } from "./profession-guide-shopping";
import { CLIENT_PROFESSIONS, professionBySlug } from "./professions";

const row = (itemId: number, copper: number, listed = 20, ageDays = 0): FullPriceRow =>
  [itemId, copper, copper, copper, listed, "2026-12-25", 3, null, ageDays, null];
const quotesOf = (...rows: FullPriceRow[]) => new Map(rows.map(quote => [quote[0], quote]));
const guideOf = (slug: string) => buildProfessionGuideData(professionBySlug(slug)!, pathFactsFromRecords([]), () => undefined);

const base: ProfessionGuideRecipe = {
  id: 1, name: "Trained", reagents: [{ itemId: 11, count: 1 }],
  windows: [{ fromSkill: 1, toSkill: 21, points: 1, chance: 1, evidence: "observed" }],
  prices: { materials: 100 }, trainingCopper: 0, output: null,
  source: { kind: "trainer", npcIds: [5], provider: "everloot" },
};
const pattern: ProfessionGuideRecipe = {
  ...base, id: 2, name: "Pattern", reagents: [{ itemId: 12, count: 1 }], prices: { materials: 10 }, trainingCopper: null,
  source: { kind: "teaching-item", teachingItemIds: [50], npcIds: [], offers: [] }, tradableItems: [{ itemId: 50 }],
};
const query = { fromSkill: 1, toSkill: 21, mode: "materials" as const };
const buy = (itemId: number) => ({ 11: 100, 12: 10 })[itemId] ?? null;
const plan = (recipes: readonly ProfessionGuideRecipe[], optional: number[] = [2]) =>
  planGuideWithShopping(recipes, query, buy, { optionalRecipeIds: new Set(optional) });
const usedRecipes = (result: ReturnType<typeof plan>) => [...new Set(result.route.steps.map(step => step.recipeId))];

describe("the price of a recipe item", () => {
  it("uses the lowest current listing, and reports how many are listed and how old the price is", () => {
    const twoItems = { ...pattern, tradableItems: [{ itemId: 50 }, { itemId: 51 }] };
    expect(listRecipe(twoItems, quotesOf(row(50, 700), row(51, 400, 2, 1)))).toMatchObject({
      trainingCopper: 400, auctionOnly: true, auction: { itemId: 51, copper: 400, listed: 2, ageDays: 1 },
    });
    // A cheaper listing that is out of date does not win.
    expect(listRecipe(twoItems, quotesOf(row(50, 700), row(51, 400, 9, 3))).trainingCopper).toBe(700);
  });
  it("leaves a recipe alone when nothing is listed or the price is out of date", () => {
    for (const quotes of [quotesOf(), quotesOf(row(50, 400, 9, 3)), quotesOf(row(50, 400, 0))]) expect(listRecipe(pattern, quotes)).toBe(pattern);
  });
  it("never offers a recipe item that cannot be traded", () => {
    expect(listRecipe({ ...pattern, tradableItems: undefined }, quotesOf(row(50, 400)))).not.toHaveProperty("auction");
  });
  it("keeps a lower vendor price, and an unknown one, before the auction house", () => {
    const vendor = { ...pattern, trainingCopper: 300, source: { ...pattern.source, offers: undefined } as ProfessionGuideRecipe["source"] };
    expect(listRecipe(vendor, quotesOf(row(50, 400)))).toBe(vendor);
    expect(listRecipe(vendor, quotesOf(row(50, 200)))).toMatchObject({ trainingCopper: 200, auctionOnly: false, vendorCopper: 300 });
    const trainer = { ...base, trainingCopper: null, tradableItems: [{ itemId: 50 }] };
    expect(listRecipe(trainer, quotesOf(row(50, 200)))).toBe(trainer);
  });
  it("asks for the reputation or the specialization the game files name", () => {
    const quotes = quotesOf(row(50, 400));
    const standing = { ...pattern, tradableItems: [{ itemId: 50, requiredStanding: { factionId: 529, standing: 6 } }] };
    expect(openListing(standing, quotes)).toBeUndefined();
    expect(openListing(standing, quotes, { 529: 5 })).toBeUndefined();
    expect(restrictedRecipeItem(standing, quotes)?.item.requiredStanding).toEqual({ factionId: 529, standing: 6 });
    expect(openListing(standing, quotes, { 529: 6 })?.copper).toBe(400);
    const special = { ...pattern, tradableItems: [{ itemId: 50, requiredAbility: 10656 }] };
    expect(openListing(special, quotes, { 529: 8 })).toBeUndefined();
    expect(restrictedRecipeItem(special, quotes)?.item.requiredAbility).toBe(10656);
    // The requirement stands when nothing is listed, or only an old listing is known.
    for (const none of [quotesOf(), quotesOf(row(50, 400, 9, 3))]) expect(restrictedRecipeItem(special, none)).toEqual({ item: special.tradableItems[0] });
    expect(restrictedRecipeItem({ ...special, tradableItems: [...special.tradableItems, { itemId: 51 }] }, quotesOf())).toBeUndefined();
  });
});

describe("a route that may buy a recipe", () => {
  it("joins when it lowers the whole plan, and its price is counted once", () => {
    const result = plan([base, listRecipe(pattern, quotesOf(row(50, 500)))]);
    expect(usedRecipes(result)).toEqual([2]);
    expect(result.cost).toBe(20 * 10 + 500);
  });
  it("stays out when it costs more than it saves", () => {
    const before = plan([base], []);
    const result = plan([base, listRecipe(pattern, quotesOf(row(50, 1801)))]);
    expect(usedRecipes(result)).toEqual([1]);
    expect(result.cost).toBe(before.cost);
  });
  it("stays out when it would close a gap for a higher total, and is named instead", () => {
    const short = { ...base, windows: [{ ...base.windows[0]!, toSkill: 20 }] };
    const dear = listRecipe({ ...pattern, windows: base.windows }, quotesOf(row(50, 5000)));
    const result = plan([short, dear]);
    expect(usedRecipes(result)).toEqual([1]);
    expect([result.cost, result.gaps]).toEqual([1900, 1]);
    expect(findRecipeHints([short, dear], [dear], query, buy, {}, result)).toEqual([{ recipeId: 2, savedCopper: null, closedSkills: 1 }]);
    // Within the total it had, the gap is closed.
    const fair = plan([short, listRecipe(pattern, quotesOf(row(50, 1700)))]);
    expect([usedRecipes(fair), fair.cost, fair.gaps]).toEqual([[2], 1900, 0]);
  });
  it("joins only for the skills where it pays", () => {
    const late = { ...pattern, windows: [{ ...pattern.windows[0]!, fromSkill: 11 }] };
    const result = plan([base, listRecipe(late, quotesOf(row(50, 500)))]);
    expect(result.route.steps.map(step => [step.recipeId, step.fromSkill, step.toSkill])).toEqual([[1, 1, 11], [2, 11, 21]]);
    expect(result.cost).toBe(10 * 100 + 10 * 10 + 500);
  });
  it("does not buy two recipes for the same skills", () => {
    const other = { ...pattern, id: 3, prices: { materials: 10 }, tradableItems: [{ itemId: 51 }] };
    const quotes = quotesOf(row(50, 500), row(51, 450));
    const result = plan([base, listRecipe(pattern, quotes), listRecipe(other, quotes)], [2, 3]);
    expect(usedRecipes(result)).toEqual([3]);
    expect(result.cost).toBe(200 + 450);
  });
  it("is left out of the modes that count sales", () => {
    const result = planGuideWithShopping([base, listRecipe(pattern, quotesOf(row(50, 1)))], { ...query, mode: "auction" }, buy, { optionalRecipeIds: new Set([2]) });
    expect(result.route.steps.map(step => step.recipeId)).not.toContain(2);
  });
  it("names a recipe with no price that would help, with the saving on materials and no price for the recipe", () => {
    const result = plan([base], []);
    expect(findRecipeHints([base], [pattern], query, buy, {}, result)).toEqual([{ recipeId: 2, savedCopper: 1800, closedSkills: 0 }]);
    expect(findRecipeHints([base], [{ ...pattern, prices: { materials: 100 }, reagents: base.reagents }], query, buy, {}, result)).toEqual([]);
    // A saving that also counts a training fee is not called materials alone.
    const taught = { ...base, trainingCopper: 400 };
    expect(findRecipeHints([taught], [pattern], query, buy, {}, plan([taught], [])))
      .toEqual([{ recipeId: 2, savedCopper: 2200, closedSkills: 0, feesDiffer: true }]);
    const short = { ...base, windows: [{ ...base.windows[0]!, toSkill: 11 }] };
    expect(findRecipeHints([short], [pattern], query, buy, {}, plan([short], []))).toEqual([{ recipeId: 2, savedCopper: null, closedSkills: 10 }]);
  });
});

describe("the crafting guides", () => {
  it("keeps recipes that are only sold by other players apart from the guide's own list", () => {
    const guide = guideOf("alchemy");
    expect(guide.auctionRecipes.length).toBeGreaterThan(0);
    const own = new Set(guide.recipes.map(recipe => recipe.id));
    for (const recipe of guide.auctionRecipes) {
      expect(own.has(recipe.id)).toBe(false);
      expect(recipe).toMatchObject({ trainingCopper: null, source: { kind: "teaching-item", offers: [] } });
      expect(recipe.tradableItems?.length).toBeGreaterThan(0);
    }
    expect(guide.recipes.find(recipe => recipe.id === 17554)?.tradableItems).toEqual([{ itemId: 13478 }]);
  });
  it("uses Elixir of Greater Defense when the recipe pays for itself, and not when it is very expensive", () => {
    const guide = guideOf("alchemy");
    const result = (recipeCopper: number) => compare(guide, itemId => itemId === 13478 ? recipeCopper
      : guide.recipes.find(recipe => recipe.id === 17554)!.reagents.some(reagent => reagent.itemId === itemId) ? 50 : 2000).after;
    const cheap = result(13_044);
    expect(cheap.route.steps.some(step => step.recipeId === 17554)).toBe(true);
    expect(cheap.cost).toBe(cheap.shopping.knownCopper + cheap.route.knownTrainingCopper);
    expect(result(50_000_000).route.steps.some(step => step.recipeId === 17554)).toBe(false);
  });
  it.each(CLIENT_PROFESSIONS.map(profession => profession.slug))("%s never costs more or covers less than without auction recipes", slug => {
    const guide = guideOf(slug);
    for (const seed of [3, 7, 11]) {
      // Fixed made-up prices, spread from a few copper to a few gold.
      const { before, after } = compare(guide, itemId => 5 + ((itemId * 7919 * seed) % 9973) * (itemId % 4 === 0 ? 5 : 1));
      expect(after.gaps).toBeLessThanOrEqual(before.gaps);
      expect(after.unpriced).toBeLessThanOrEqual(before.unpriced);
      expect(after.cost).toBeLessThanOrEqual(before.cost);
    }
  });
});

function compare(guide: ReturnType<typeof guideOf>, copper: (itemId: number) => number) {
  const all = [...guide.recipes, ...guide.auctionRecipes];
  const quotes = quotesOf(...[...new Set([...requestedGuideItems(all, {}), ...recipeItemIds(all)])].map(id => row(id, copper(id))));
  const values = new Map([...quotes].map(([id, quote]) => [id, quote[2]]));
  const buyItem = (id: number) => guideBuyPrice(id, values, guide.vendorBuyCopper);
  const price = <T extends ProfessionGuideRecipe>(recipe: T) =>
    ({ ...recipe, prices: priceGuideRecipe(recipe, { buy: values, resale: new Map() }, guide.vendorBuyCopper, "Horde") });
  const listed = all.map(recipe => price(listRecipe(recipe, quotes))).filter(recipe => recipe.auction || !needsPatternConfirmation(recipe));
  expect(listed.every(recipe => !recipe.auction || usableListing(recipe.auction))).toBe(true);
  const range = { fromSkill: 1, toSkill: 300, mode: "materials" as const, rankCaps: guide.rankStops.map(stop => stop.cap) };
  const rankRequirements = guide.rankStops.flatMap(stop => stop.source?.kind === "quest" ? [{ beforeSkill: stop.cap, reagents: stop.source.requirements }] : []);
  return {
    before: planGuideWithShopping(guide.recipes.map(price).filter(recipe => !needsPatternConfirmation(recipe)), range, buyItem, { rankRequirements }),
    after: planGuideWithShopping(listed, range, buyItem, { rankRequirements, optionalRecipeIds: new Set(listed.filter(recipe => recipe.auctionOnly).map(recipe => recipe.id)) }),
  };
}
