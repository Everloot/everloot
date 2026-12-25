import { describe, expect, it } from "vitest";
import { nextProfessionTarget, planProfessionLeveling, type LevelingInput } from "../src/profession-leveling";
import fixture from "../../addon/tests/fixtures/profession-leveling-parity.json";

describe("profession leveling planner", () => {
  it("plans to the current cap, then the next known cap once it is reached", () => {
    const ranks = [{ cap: 75, nextCap: 150 }, { cap: 225, nextCap: 300 }];
    expect([nextProfessionTarget(74, 75, ranks), nextProfessionTarget(75, 75, ranks),
      nextProfessionTarget(225, 225, ranks), nextProfessionTarget(300, 300, ranks),
      nextProfessionTarget(150, 150, ranks)]).toEqual([75, 150, 300, 300, 150]);
  });
  for (const { name, input, expected } of fixture) {
    it(name, () => expect(planProfessionLeveling(input as unknown as LevelingInput)).toMatchObject(expected));
  }
});

describe("recipes sold by other players", () => {
  const recipe = (id: number, itemId: number, source: LevelingInput["recipes"][number]["source"], trainingCopper: number | null) => ({
    id, acquisitionSkill: 1, reagents: [{ itemId, count: 1 }], source, trainingCopper,
    windows: [{ fromSkill: 1, toSkill: 21, points: 1, chance: 1, evidence: "observed" as const }],
  });
  const trained = recipe(1, 11, { kind: "trainer", npcIds: [5] }, 0);
  const pattern = recipe(2, 12, { kind: "teaching-item", teachingItemIds: [50], npcIds: [], offers: [], auctionItemId: 50 }, null);
  const priced = (recipePrice: number | undefined): LevelingInput["prices"] =>
    recipePrice === undefined ? { 11: { unit: 100 }, 12: { unit: 10 } } : { 11: { unit: 100 }, 12: { unit: 10 }, 50: { unit: recipePrice } };
  const plan = (recipePrice: number | undefined, other: Partial<LevelingInput> = {}) => planProfessionLeveling({
    fromSkill: 1, targetSkill: 21, trainedCap: 75, characterLevel: 60, learned: { 1: true }, bags: {}, rankStops: [],
    prices: priced(recipePrice),
    recipes: [trained, pattern], ...other,
  });
  const crafted = (result: ReturnType<typeof plan>) => result.steps.flatMap(step => step.kind === "craft" ? [step.id] : []);
  const cash = (result: ReturnType<typeof plan>) => result.knownPurchaseCopper + result.knownTrainingCopper;

  it("buys the recipe once when that lowers the whole plan", () => {
    const result = plan(500);
    expect(crafted(result)).toEqual([2]);
    expect(result.steps[0]).toMatchObject({ kind: "learnRecipe", id: 2, source: { teachingItemIds: [50], usedAuction: true } });
    expect(result.cart.filter(row => row.itemId === 50)).toMatchObject([{ need: 1, auction: 1, knownCopper: 500 }]);
    expect(cash(result)).toBe(20 * 10 + 500);
  });
  it("stays with the route it had when the recipe costs too much or has no price", () => {
    for (const price of [1801, undefined]) {
      expect(crafted(plan(price))).toEqual([1]);
      expect(cash(plan(price))).toBe(20 * 100);
    }
  });
  it("never goes over the total it had, even to cover more skill points", () => {
    const short = { ...trained, windows: [{ ...trained.windows[0]!, toSkill: 11 }] };
    const reach = (price: number | undefined) => plan(price, { recipes: [short, pattern] });
    expect(reach(undefined).reachableSkill).toBe(11);
    expect(reach(5000).reachableSkill).toBe(11);
    expect(cash(reach(5000))).toBe(10 * 100);
    expect(reach(500).reachableSkill).toBe(21);
    expect(cash(reach(500))).toBe(20 * 10 + 500);
  });
  it("buys from the auction house when a vendor asks more, and says so on the step", () => {
    const vendor = { ...pattern, trainingCopper: 800, source: { ...pattern.source, offers: undefined, npcIds: [7] } };
    const cheaper = plan(500, { recipes: [trained, vendor] });
    expect(cheaper.steps[0]).toMatchObject({ kind: "learnRecipe", id: 2, source: { teachingItemIds: [50], usedAuction: true } });
    expect(cash(cheaper)).toBe(20 * 10 + 500);
    const dearer = plan(900, { recipes: [trained, vendor], prices: { ...priced(900), 50: { unit: 900, vendor: 800 } } });
    expect(dearer.steps[0]).toMatchObject({ kind: "learnRecipe", id: 2 });
    expect(dearer.steps[0]).not.toHaveProperty("source.usedAuction");
    expect(cash(dearer)).toBe(20 * 10 + 800);
  });
  it("costs nothing when the character knows the recipe or carries its item", () => {
    expect(cash(plan(500, { learned: { 1: true, 2: true } }))).toBe(200);
    expect(cash(plan(500, { bags: { 50: 1 } }))).toBe(200);
  });
});
