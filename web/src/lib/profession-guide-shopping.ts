import { planProfessionGuide, type GuideReagent, type GuideRecipe, type GuideStep } from "@kb/profession-guide";

type ShoppingStep = Pick<GuideStep, "recipeId" | "fromSkill" | "plannedCrafts" | "reagents"> & { toSkill?: number };
type UnitBuyCopper = (itemId: number) => number | null;
type ShoppingOptions = {
  makeIfCheaper?: boolean;
  knownFromSkill?: ReadonlyMap<number, number>;
  rankRequirements?: readonly { beforeSkill: number; reagents: readonly GuideReagent[] }[];
};

export type GuideShoppingRecipe = {
  id: number;
  name: string;
  reagents: readonly GuideReagent[];
  output: { itemId: number; minimum: number | null } | null;
  /** Materials consumed once to acquire a quest recipe. */
  unlockReagents?: readonly GuideReagent[];
  /** True only when evidence supports repeating this craft without a cooldown or special requirement. */
  repeatable?: boolean;
};

export type GuideExtraCraft = {
  recipeId: number;
  recipeName: string;
  itemId: number;
  crafts: number;
  outputCount: number;
  beforeSkill: number;
};

export type GuidePurchase = GuideReagent & { unitCopper: number | null; copper: number | null };
export type GuideShoppingPlan = {
  purchases: GuidePurchase[];
  crafts: GuideExtraCraft[];
  leftovers: GuideReagent[];
  copper: number | null;
  knownCopper: number;
};

type Producer = GuideShoppingRecipe & { output: { itemId: number; minimum: number } };
type State = {
  stock: Map<number, number>;
  purchases: GuideReagent[];
  crafts: GuideExtraCraft[];
  knownCopper: number;
  missingQuote: boolean;
};

function hasGuaranteedOutput(recipe: GuideShoppingRecipe | undefined): recipe is Producer {
  const output = recipe?.output;
  return output != null && Number.isSafeInteger(output.itemId) && output.itemId > 0
    && output.minimum !== null && Number.isSafeInteger(output.minimum) && output.minimum > 0;
}

function counted(rows: Iterable<GuideReagent>): GuideReagent[] {
  const quantities = new Map<number, number>();
  for (const { itemId, count } of rows) quantities.set(itemId, (quantities.get(itemId) ?? 0) + count);
  return Array.from(quantities, ([itemId, count]) => ({ itemId, count })).sort((a, b) => a.itemId - b.itemId);
}

/**
 * Walk ordered route steps. Extra crafts compare whole-batch marginal purchase costs at that step.
 * Produced items can only satisfy later needs. A plan neither assumes inventory nor credits sales.
 */
export function planGuideShopping(
  steps: readonly ShoppingStep[],
  recipes: readonly GuideShoppingRecipe[],
  unitBuyCopper: UnitBuyCopper,
  options: ShoppingOptions = {},
): GuideShoppingPlan {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const byOutput = new Map<number, Producer[]>();
  if (options.makeIfCheaper) {
    for (const recipe of [...recipes].sort((a, b) => a.id - b.id)) {
      if (!recipe.repeatable || !hasGuaranteedOutput(recipe)) continue;
      const makers = byOutput.get(recipe.output.itemId) ?? [];
      makers.push(recipe);
      byOutput.set(recipe.output.itemId, makers);
    }
  }
  const known = new Set<number>();
  const isKnown = (recipeId: number, skill: number) => known.has(recipeId)
    || (options.knownFromSkill?.get(recipeId) ?? Number.POSITIVE_INFINITY) <= skill;
  const quotes = new Map<number, number | null>();
  function quote(itemId: number): number | null {
    if (!quotes.has(itemId)) {
      const price = unitBuyCopper(itemId);
      quotes.set(itemId, price !== null && Number.isFinite(price) && price >= 0 ? price : null);
    }
    return quotes.get(itemId) ?? null;
  }

  function provide(state: State, need: GuideReagent, skill: number, visiting: ReadonlySet<number>): boolean {
    const { itemId, count } = need;
    if (visiting.has(itemId)) return false;
    const stock = state.stock.get(itemId) ?? 0;
    const shortfall = Math.max(0, count - stock);
    if (stock) state.stock.set(itemId, Math.max(0, stock - count));
    if (!shortfall) return true;

    const price = quote(itemId);
    const buyCost = price === null ? Number.POSITIVE_INFINITY : price * shortfall;
    let best: State | undefined;
    for (const recipe of byOutput.get(itemId) ?? []) {
      if (!isKnown(recipe.id, skill)) continue;
      const crafts = Math.ceil(shortfall / recipe.output.minimum);
      const candidate: State = { stock: new Map(state.stock), purchases: [], crafts: [], knownCopper: 0, missingQuote: false };
      const chain = new Set(visiting).add(itemId);
      const inputs = counted(recipe.reagents);
      const possible = inputs.every(({ itemId: reagent, count: perCraft }) =>
        provide(candidate, { itemId: reagent, count: perCraft * crafts }, skill, chain));
      if (!possible || candidate.missingQuote || candidate.knownCopper >= (best?.knownCopper ?? buyCost)) continue;
      const outputCount = crafts * recipe.output.minimum;
      candidate.stock.set(itemId, outputCount - shortfall);
      candidate.crafts.push({ recipeId: recipe.id, recipeName: recipe.name, itemId, crafts, outputCount, beforeSkill: skill });
      best = candidate;
    }

    if (best) {
      state.stock = best.stock;
      state.purchases.push(...best.purchases);
      state.crafts.push(...best.crafts);
      state.knownCopper += best.knownCopper;
    } else {
      state.purchases.push({ itemId, count: shortfall });
      state.knownCopper += price === null ? 0 : buyCost;
      state.missingQuote ||= price === null;
    }
    return true;
  }

  const state: State = { stock: new Map(), purchases: [], crafts: [], knownCopper: 0, missingQuote: false };
  const start = new Set<number>();
  const rankRequirements = [...(options.rankRequirements ?? [])].sort((a, b) => a.beforeSkill - b.beforeSkill);
  let rankIndex = 0;
  function collectRanks(until: number, skill: number) {
    while (rankIndex < rankRequirements.length && rankRequirements[rankIndex]!.beforeSkill < until) {
      for (const reagent of counted(rankRequirements[rankIndex++]!.reagents)) provide(state, reagent, skill, start);
    }
  }
  for (const step of steps) {
    collectRanks(step.toSkill ?? step.fromSkill + 1, step.fromSkill);
    const recipe = byId.get(step.recipeId);
    const unlock = isKnown(step.recipeId, step.fromSkill) ? [] : recipe?.unlockReagents ?? [];
    for (const reagent of counted([...unlock, ...step.reagents])) provide(state, reagent, step.fromSkill, start);
    if (hasGuaranteedOutput(recipe)) {
      const { itemId, minimum } = recipe.output;
      state.stock.set(itemId, (state.stock.get(itemId) ?? 0) + step.plannedCrafts * minimum);
    }
    known.add(step.recipeId);
  }
  if (steps.length > 0) collectRanks(Number.POSITIVE_INFINITY, steps.at(-1)!.fromSkill);

  return {
    purchases: counted(state.purchases).map((line) => {
      const unitCopper = quote(line.itemId);
      return { ...line, unitCopper, copper: unitCopper === null ? null : unitCopper * line.count };
    }),
    crafts: state.crafts,
    leftovers: Array.from(state.stock, ([itemId, count]) => ({ itemId, count }))
      .filter((line) => line.count > 0).sort((a, b) => a.itemId - b.itemId),
    copper: state.missingQuote ? null : state.knownCopper,
    knownCopper: state.knownCopper,
  };
}

type SearchRecipe = GuideRecipe & GuideShoppingRecipe;
type SearchOptions = ShoppingOptions & {
  /** Recipes with a one-time price of their own. They join a route only when the whole plan gets better. */
  optionalRecipeIds?: ReadonlySet<number>;
};

// Only for ranking what to try. A missing skill outweighs any price, and an unpriced one comes next.
const GAP_COPPER = 1e11;
const UNPRICED_COPPER = 1e9;
const MAX_FULL_PLANS = 14;

/** Expected copper to pass each skill with one recipe, before anything it consumes from earlier steps. */
function costBySkill(recipe: GuideRecipe, fromSkill: number, toSkill: number): Map<number, number> {
  const costs = new Map<number, number>();
  const copper = recipe.prices.materials;
  for (const window of recipe.windows) {
    const slope = ((window.chanceAtEnd ?? window.chance) - window.chance) / (window.toSkill - window.fromSkill);
    for (let skill = Math.max(fromSkill, window.fromSkill); skill < Math.min(toSkill, window.toSkill); skill++) {
      const chance = window.chance + slope * (skill - window.fromSkill);
      if (chance > 0) costs.set(skill, (copper ?? UNPRICED_COPPER) / (chance * window.points));
    }
  }
  return costs;
}

/** Compare whole routes after consuming their outputs. Limit replans so live skill edits stay responsive. */
export function planGuideWithShopping(
  recipes: readonly SearchRecipe[],
  query: Parameters<typeof planProfessionGuide>[1],
  buy: UnitBuyCopper,
  options: SearchOptions,
) {
  const optional = new Set([...(options.optionalRecipeIds ?? [])].filter(id => !query.excludedRecipeIds?.includes(id)));
  const withoutOptional = [...(query.excludedRecipeIds ?? []), ...optional];
  type Limits = { excluded: readonly number[]; unrouted?: readonly number[] };
  function plan({ excluded, unrouted }: Limits, omitAlternatives = false) {
    return planProfessionGuide(recipes, { ...query, excludedRecipeIds: excluded, unroutedRecipeIds: unrouted, omitAlternatives });
  }
  function evaluate(route: ReturnType<typeof plan>, limits: Limits) {
    const shopping = planGuideShopping(route.steps, recipes, buy, options);
    const gaps = route.gaps.reduce((sum, gap) => sum + gap.toSkill - gap.fromSkill, 0);
    const unpriced = shopping.purchases.filter(row => row.unitCopper === null).length;
    const cost = shopping.knownCopper + route.knownTrainingCopper;
    return { route, shopping, gaps, unpriced, cost, limits };
  }
  const base = plan({ excluded: withoutOptional });
  let winner = evaluate(base, { excluded: withoutOptional });
  if (query.mode !== "materials") return winner;

  if (winner.shopping.copper !== null) {
    const ids = [...new Set(base.steps.filter(step => step.alternatives.length > 0).map(step => step.recipeId))].slice(0, 8);
    for (const id of ids) {
      const limits = { excluded: [...withoutOptional, id] };
      const candidate = evaluate(plan(limits, true), limits);
      if ((candidate.gaps - winner.gaps || candidate.unpriced - winner.unpriced || candidate.cost - winner.cost) < 0) winner = candidate;
    }
  }
  if (optional.size > 0) winner = addOptional(winner);
  if (winner.route !== base) winner.route = plan(winner.limits);
  return winner;

  /** Starts from the route without them, so the answer is never worse than that route. */
  function addOptional(start: typeof winner): typeof winner {
    const barred = new Set(query.excludedRecipeIds);
    const pool = recipes.filter(recipe => !barred.has(recipe.id)).map(recipe => ({
      id: recipe.id, fee: recipe.trainingCopper, costs: costBySkill(recipe, query.fromSkill, query.toSkill),
    }));
    const learned = new Set(start.route.steps.map(step => step.recipeId));
    const free = (row: typeof pool[number]) => !optional.has(row.id) && !row.fee && row.fee !== null;
    const paid = pool.filter(row => !free(row) && (typeof row.fee === "number" || learned.has(row.id)));
    const floor = new Map<number, number>();
    for (const row of pool) if (free(row)) for (const [skill, copper] of row.costs) floor.set(skill, Math.min(floor.get(skill) ?? GAP_COPPER, copper));

    /** What choosing one more paid recipe saves across the skills it covers, after its price. */
    function gain(row: typeof pool[number], chosen: ReadonlySet<number>): number {
      let saved = -(row.fee ?? 0);
      for (const [skill, copper] of row.costs) {
        let now = floor.get(skill) ?? GAP_COPPER;
        for (const other of paid) if (other !== row && chosen.has(other.id)) now = Math.min(now, other.costs.get(skill) ?? GAP_COPPER);
        saved += Math.max(0, now - copper);
      }
      return saved;
    }
    function settle(from: ReadonlySet<number>): Set<number> {
      const chosen = new Set(from);
      for (let round = 0; round < 40; round++) {
        const drop = paid.find(row => chosen.has(row.id) && gain(row, chosen) <= 0);
        if (drop) { chosen.delete(drop.id); continue; }
        let best: { id: number; saved: number } | undefined;
        for (const row of paid) {
          if (chosen.has(row.id)) continue;
          const saved = gain(row, chosen);
          if (saved > (best?.saved ?? 0)) best = { id: row.id, saved };
        }
        if (!best) break;
        chosen.add(best.id);
      }
      return chosen;
    }

    let plans = 0;
    let result = start;
    const seen = new Set<string>();
    function attempt(chosen: ReadonlySet<number>): boolean {
      const key = [...chosen].sort((a, b) => a - b).join();
      if (plans >= MAX_FULL_PLANS || seen.has(key)) return false;
      seen.add(key);
      plans++;
      const limits = {
        excluded: [...(query.excludedRecipeIds ?? []), ...[...optional].filter(id => !chosen.has(id))],
        unrouted: pool.filter(row => !optional.has(row.id) && !free(row) && !chosen.has(row.id)).map(row => row.id),
      };
      const candidate = evaluate(plan(limits, true), limits);
      const better = candidate.gaps - result.gaps || candidate.unpriced - result.unpriced
        || candidate.route.unknownTrainingCount - result.route.unknownTrainingCount || candidate.cost - result.cost;
      if (better < 0) result = candidate;
      return better < 0;
    }
    const paidIds = new Set(paid.map(row => row.id));
    const current = () => new Set(result.route.steps.map(step => step.recipeId).filter(id => paidIds.has(id)));

    attempt(settle(new Set()));
    attempt(settle(current()));
    // Crafted materials carry over between steps, which the ranking cannot see. Check single changes on whole routes.
    for (let improved = true; improved && plans < MAX_FULL_PLANS;) {
      improved = false;
      const chosen = current();
      const changes = paid.map(row => ({ id: row.id, rank: chosen.has(row.id) ? -gain(row, chosen) : gain(row, chosen) }))
        .sort((a, b) => b.rank - a.rank).slice(0, 6);
      for (const { id } of changes) {
        const next = new Set(chosen);
        if (!next.delete(id)) next.add(id);
        if (attempt(next)) { improved = true; break; }
      }
    }
    return result;
  }
}

export type GuideRecipeHint = { recipeId: number; savedCopper: number | null; closedSkills: number };

/**
 * Recipes without a usable price that would still improve this route. Savings cover materials only: the price of the
 * recipe is unknown and stays out of the number.
 */
export function findRecipeHints(
  recipes: readonly SearchRecipe[],
  hidden: readonly SearchRecipe[],
  query: Parameters<typeof planProfessionGuide>[1],
  buy: UnitBuyCopper,
  options: ShoppingOptions,
  current: ReturnType<typeof planGuideWithShopping>,
): GuideRecipeHint[] {
  if (query.mode !== "materials") return [];
  const now = new Map<number, number>();
  for (const step of current.route.steps) for (let skill = step.fromSkill; skill < step.toSkill; skill++) {
    now.set(skill, step.expectedCopper === null ? UNPRICED_COPPER : step.expectedCopper / (step.toSkill - step.fromSkill));
  }
  const barred = new Set(query.excludedRecipeIds);
  const likely = hidden.filter(recipe => !barred.has(recipe.id) && recipe.prices.materials !== null).map(recipe => {
    let saved = 0;
    for (const [skill, copper] of costBySkill(recipe, query.fromSkill, query.toSkill)) saved += Math.max(0, (now.get(skill) ?? GAP_COPPER) - copper);
    return { recipe, saved };
  }).filter(row => row.saved > 0).sort((a, b) => b.saved - a.saved || a.recipe.id - b.recipe.id).slice(0, 8);
  return likely.flatMap(({ recipe }): GuideRecipeHint[] => {
    const all = [...recipes, { ...recipe, trainingCopper: undefined }];
    const route = planProfessionGuide(all, {
      ...query, excludedRecipeIds: current.limits.excluded, unroutedRecipeIds: current.limits.unrouted, omitAlternatives: true,
    });
    const shopping = planGuideShopping(route.steps, all, buy, options);
    const closedSkills = current.gaps - route.gaps.reduce((sum, gap) => sum + gap.toSkill - gap.fromSkill, 0);
    if (closedSkills > 0) return [{ recipeId: recipe.id, savedCopper: null, closedSkills }];
    if (current.shopping.copper === null || shopping.copper === null) return [];
    const savedCopper = current.cost - shopping.copper - route.knownTrainingCopper;
    return savedCopper > 0 ? [{ recipeId: recipe.id, savedCopper, closedSkills: 0 }] : [];
  }).sort((a, b) => b.closedSkills - a.closedSkills || (b.savedCopper ?? 0) - (a.savedCopper ?? 0)).slice(0, 5);
}
