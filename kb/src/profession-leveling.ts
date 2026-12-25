import { planProfessionGuide, type GuideReagent, type GuideWindow, type GuideStep } from "./profession-guide";
import { costBySkill, rankPaidRecipes } from "./profession-recipe-choice";

export type LevelingOffer = {
  npcId: number;
  copper?: number;
  reputation?: { factionId: number; standing: number };
  items?: readonly GuideReagent[];
  currencies?: readonly { currencyId: number; count: number }[];
};

type Source = {
  kind: "starter" | "observed" | "trainer" | "book" | "quest" | "teaching-item";
  npcIds?: readonly number[];
  itemId?: number;
  teachingItemIds?: readonly number[];
  questIds?: readonly number[];
  minimumSkill?: number;
  minimumLevel?: number;
  requirements?: readonly GuideReagent[];
  /** When present, only these purchase options are verified. An empty list requires finding the pattern separately. */
  offers?: readonly LevelingOffer[];
  requiredStanding?: LevelingOffer["reputation"];
  usedOffer?: LevelingOffer;
  /** A teaching item with a current listing that this player could use. Its price is in `prices`. */
  auctionItemId?: number;
  usedAuction?: boolean;
};

export type LevelingRecipe = {
  id: number;
  name?: string;
  acquisitionSkill: number;
  reagents: readonly GuideReagent[];
  windows: readonly GuideWindow[];
  source: Source;
  trainingCopper?: number | null;
  unlockReagents?: readonly GuideReagent[];
  output?: { itemId: number; minimum: number | null } | null;
};

export type LevelingRank = { cap: number; nextCap?: number; nextSpellId: number; source?: Source; trainingCopper?: number | null };

export function nextProfessionTarget(skill: number, trainedCap: number, rankStops: readonly Pick<LevelingRank, "cap" | "nextCap">[], maxSkill = 300): number {
  const cap = Math.max(skill, trainedCap);
  const target = skill === cap ? rankStops.find(stop => stop.cap === cap)?.nextCap ?? cap : cap;
  return Math.max(skill, Math.min(maxSkill, target));
}

export type LevelingQuote = { vendor?: number; unit?: number; ladder?: readonly (readonly [number, number])[]; truncated?: boolean };
export type LevelingInput = {
  fromSkill: number;
  targetSkill: number;
  trainedCap: number;
  characterLevel?: number;
  allowModeled?: boolean;
  learned?: Readonly<Record<number, boolean>>;
  learnedComplete?: boolean;
  bags?: Readonly<Record<number, number>>;
  standings?: Readonly<Record<number, number>>;
  currencies?: Readonly<Record<number, number>>;
  prices: Readonly<Record<number, LevelingQuote>>;
  recipes: readonly LevelingRecipe[];
  rankStops: readonly LevelingRank[];
  /** False means an acquisition is unreachable, for example on the wrong faction. */
  eligibility?: Readonly<Record<number, boolean>>;
  /** Website estimates may assume prerequisites when the visitor has not supplied character data. */
  assumeRequirements?: boolean;
};

type Blocker = { skill: number; reason: "source" | "level" | "prerequisite" | "skill" | "recipe" | "capture" | "unsupported"; id?: number };
type Step =
  | { kind: "learnRecipe" | "trainRank"; id: number; skill: number; source: Source }
  | { kind: "craft"; id: number; skill: number; toSkill: number; crafts: number; expectedCrafts: number; probabilistic: boolean };
type CartRow = {
  itemId: number; owned: number; produced: number; need: number; vendor: number; auction: number;
  knownCopper: number; unpriced: number; pricing: "covered" | "estimate" | "beyond" | "shortfall" | "unknown";
};
export type LevelingPlan = {
  status: "complete" | "conditional" | "blocked" | "invalid";
  reachableSkill: number;
  firstBlocker?: Blocker;
  inventoryKnown: boolean;
  steps: Step[];
  cart: CartRow[];
  leftovers: GuideReagent[];
  producedLeftovers: GuideReagent[];
  purchaseCopper: number | null;
  knownPurchaseCopper: number;
  trainingCopper: number | null;
  knownTrainingCopper: number;
  unknownTrainingCount: number;
};

const money = (value: number | undefined): value is number => value !== undefined && Number.isSafeInteger(value) && value >= 0;
const count = (row: Readonly<Record<number, number>> | undefined, id: number) => Math.max(0, Math.floor(row?.[id] ?? 0));

export function needsPatternConfirmation(recipe: Pick<LevelingRecipe, "source" | "trainingCopper">): boolean {
  return recipe.source.kind === "teaching-item" && (recipe.source.offers !== undefined || recipe.trainingCopper == null);
}

function meetsStanding(requirement: LevelingOffer["reputation"], standings: LevelingInput["standings"]): boolean {
  return !requirement || count(standings, requirement.factionId) >= requirement.standing;
}

function affordableOffer(
  offers: readonly LevelingOffer[], standings: LevelingInput["standings"],
  bags: LevelingInput["bags"], currencies: LevelingInput["currencies"],
): LevelingOffer | undefined {
  return offers.find(offer =>
    meetsStanding(offer.reputation, standings)
    && (offer.items ?? []).every(row => count(bags, row.itemId) >= row.count)
    && (offer.currencies ?? []).every(row => count(currencies, row.currencyId) >= row.count));
}

/** The listing to learn from when the player has neither the recipe item nor a vendor offer that costs less. */
function auctionPurchase(source: Source, prices: LevelingInput["prices"], offer?: LevelingOffer): number | undefined {
  if (source.auctionItemId === undefined) return undefined;
  const { unpriced, knownCopper } = quote(prices[source.auctionItemId], 1);
  if (unpriced > 0 || (offer && (offer.items?.length || offer.currencies?.length || (offer.copper ?? 0) <= knownCopper))) return undefined;
  return source.auctionItemId;
}

function quote(q: LevelingQuote | undefined, need: number) {
  const vendor = q?.vendor;
  let remaining = need, knownCopper = 0, auction = 0;
  if (need === 0) return { vendor: 0, auction: 0, knownCopper: 0, unpriced: 0, pricing: "covered" } as const;
  for (const [unit, available] of q?.ladder ?? []) {
    if (money(vendor) && vendor <= unit) break;
    const bought = Math.min(remaining, available);
    auction += bought;
    knownCopper += bought * unit;
    remaining -= bought;
    if (remaining === 0) break;
  }
  if (remaining === 0) return { vendor: 0, auction, knownCopper, unpriced: 0, pricing: "covered" } as const;
  if (!q?.ladder && money(q?.unit) && (!money(vendor) || q.unit < vendor)) {
    return { vendor: 0, auction: need, knownCopper: need * q.unit, unpriced: 0, pricing: "estimate" } as const;
  }
  if (money(vendor)) return { vendor: remaining, auction, knownCopper: knownCopper + remaining * vendor, unpriced: 0, pricing: "covered" } as const;
  return { vendor: 0, auction: need, knownCopper, unpriced: remaining, pricing: q?.ladder ? q.truncated ? "beyond" : "shortfall" : "unknown" } as const;
}

function blocked(input: LevelingInput, source: Source | undefined, id: number, skill: number, rank = false): Blocker | undefined {
  if (!source || source.kind === "observed" || (rank && source.kind === "trainer" && !source.npcIds?.length)) return { skill, id, reason: "source" };
  if ((source.minimumSkill ?? 0) > skill) return { skill, id, reason: "skill" };
  if (source.minimumLevel && (input.characterLevel ?? (input.assumeRequirements ? Infinity : 0)) < source.minimumLevel) {
    return { skill, id, reason: "level" };
  }
  if (!meetsStanding(source.requiredStanding, input.standings)) return { skill, id, reason: "prerequisite" };
  if (input.eligibility?.[id] === false || (source.questIds?.length && input.eligibility?.[id] !== true && !input.assumeRequirements)) {
    return { skill, id, reason: "prerequisite" };
  }
}

function segments(input: LevelingInput) {
  const segments: { from: number; to: number; rank?: LevelingRank }[] = [];
  let from = input.fromSkill, cap = input.trainedCap;
  let rank: LevelingRank | undefined;
  while (from < input.targetSkill) {
    const to = Math.min(cap, input.targetSkill);
    if (to > from) segments.push({ from, to, rank });
    if (to === input.targetSkill) return { segments };
    from = to;
    rank = input.rankStops.find(stop => stop.cap === cap);
    const issue = blocked(input, rank?.source, rank?.nextSpellId ?? 0, from, true);
    if (issue || !rank?.nextCap || rank.nextCap <= from) {
      return { segments, issue: issue ?? { skill: from, id: rank?.nextSpellId, reason: "source" as const } };
    }
    cap = rank.nextCap;
  }
  return { segments };
}

export function planProfessionLeveling(input: LevelingInput): LevelingPlan {
  const { fromSkill, targetSkill, trainedCap } = input;
  const result = (): LevelingPlan => ({
    status: "complete", reachableSkill: fromSkill, inventoryKnown: input.bags !== undefined,
    steps: [], cart: [], leftovers: [], producedLeftovers: [], purchaseCopper: 0, knownPurchaseCopper: 0,
    trainingCopper: 0, knownTrainingCopper: 0, unknownTrainingCount: 0,
  });
  if (![fromSkill, targetSkill, trainedCap].every(Number.isInteger) || fromSkill < 1 || fromSkill > trainedCap
      || targetSkill < fromSkill || targetSkill > 500) return { ...result(), status: "invalid" };
  if (fromSkill === targetSkill) return result();

  const path = segments(input);
  const byId = new Map(input.recipes.map(recipe => [recipe.id, recipe]));
  // Recipes that only an auction makes available. They join when the whole plan gets better, never by default.
  const auctionOnly = new Set<number>();
  const recipes = (discountBags: boolean) => input.recipes.flatMap(recipe => {
    const learned = input.learned?.[recipe.id];
    const hasPattern = recipe.source.teachingItemIds?.some(id => count(input.bags, id) > 0);
    const needsPattern = !learned && needsPatternConfirmation(recipe) && !hasPattern && (recipe.source.offers
      ? !affordableOffer(recipe.source.offers, input.standings, input.bags, input.currencies)
      : input.eligibility?.[recipe.id] !== true);
    const buyable = needsPattern && auctionPurchase(recipe.source, input.prices) !== undefined;
    if (!learned && (recipe.source.kind === "observed" || input.eligibility?.[recipe.id] === false
      || !meetsStanding(recipe.source.requiredStanding, input.standings)
      || (recipe.source.questIds?.length && input.eligibility?.[recipe.id] !== true && !input.assumeRequirements)
      || (needsPattern && !buyable)
      || (recipe.source.kind === "starter" && (learned === false || input.learnedComplete) && !input.assumeRequirements)
      || (recipe.source.minimumLevel && input.characterLevel !== undefined && input.characterLevel < recipe.source.minimumLevel))) return [];
    if (buyable) auctionOnly.add(recipe.id);
    const windows = recipe.windows.filter(window => input.allowModeled || window.evidence !== "modeled");
    const prices = recipe.reagents.map(row => quote(input.prices[row.itemId],
      Math.max(0, row.count - (discountBags ? count(input.bags, row.itemId) : 0))));
    return [{
      ...recipe, name: recipe.name ?? String(recipe.id), windows,
      prices: { materials: prices.some(price => price.unpriced) ? null : prices.reduce((sum, row) => sum + row.knownCopper, 0) },
    }];
  });
  const direct = recipes(false), discounted = recipes(true);
  const build = (rows: typeof direct, excluded: readonly number[] = [...auctionOnly]) => path.segments.map(segment => ({
    ...segment,
    route: planProfessionGuide(rows, {
      fromSkill: segment.from, toSkill: segment.to, mode: "materials", minimumModeledChance: 0.1, omitAlternatives: true,
      excludedRecipeIds: excluded,
    }),
  }));
  const seeds = [build(direct), build(discounted)];
  const excludes = [...new Set(seeds.flatMap(seed => seed.flatMap(segment => segment.route.steps.map(step => step.recipeId))))].slice(0, 6);
  const unique = new Set<string>();

  function replay(candidate: ReturnType<typeof build>): LevelingPlan {
    const plan = result();
    const bags = { ...input.bags };
    const currencies = { ...input.currencies };
    const made: Record<number, number> = {};
    const learned = { ...input.learned };
    const cart = new Map<number, { owned: number; produced: number; need: number; vendor?: number }>();
    const take = ({ itemId, count: needed }: GuideReagent, vendor?: number) => {
      const used = Math.min(count(bags, itemId), needed);
      const produced = Math.min(made[itemId] ?? 0, needed - used);
      bags[itemId] = count(bags, itemId) - used;
      made[itemId] = (made[itemId] ?? 0) - produced;
      const row = cart.get(itemId) ?? { owned: 0, produced: 0, need: 0 };
      row.owned += used;
      row.produced += produced;
      row.need += needed - used - produced;
      if (money(vendor) && (!money(row.vendor) || vendor < row.vendor)) row.vendor = vendor;
      cart.set(itemId, row);
    };
    const fee = (copper: number | null | undefined) => {
      if (copper == null) plan.unknownTrainingCount++;
      else plan.knownTrainingCopper += copper;
    };
    const unlock = (source: Source, copper: number | null | undefined, reagents?: readonly GuideReagent[]) => {
      const itemId = source.itemId ?? (source.kind === "teaching-item" ? source.teachingItemIds?.[0] : undefined);
      if (itemId !== undefined) take({ itemId, count: 1 }, copper ?? undefined);
      if (source.kind === "trainer") fee(copper);
      for (const row of reagents ?? source.requirements ?? []) take(row);
    };
    function craft(step: GuideStep): Blocker | undefined {
      const recipe = byId.get(step.recipeId)!;
      if (!learned[recipe.id]) {
        const { source: { offers, teachingItemIds } } = recipe;
        const held = teachingItemIds?.find(id => count(bags, id) > 0);
        const affordable = offers && held === undefined ? affordableOffer(offers, input.standings, bags, currencies) : undefined;
        const vendorPrice = affordable ?? (!offers && recipe.trainingCopper != null ? { npcId: 0, copper: recipe.trainingCopper } : undefined);
        const listed = held === undefined ? auctionPurchase(recipe.source, input.prices, vendorPrice) : undefined;
        if (needsPatternConfirmation(recipe) && listed === undefined && !offers && input.eligibility?.[recipe.id] !== true
          && held === undefined) {
          return { skill: step.fromSkill, id: recipe.id, reason: "prerequisite" };
        }
        if (recipe.source.kind === "starter" && !input.assumeRequirements) return { skill: step.fromSkill, id: recipe.id, reason: "capture" };
        const issue = blocked(input, recipe.source, recipe.id, step.fromSkill);
        if (issue) return issue;
        if (recipe.source.kind !== "starter") {
          let source = recipe.source;
          if (listed !== undefined) {
            take({ itemId: listed, count: 1 });
            source = { ...source, teachingItemIds: [listed], npcIds: [], usedAuction: true };
          } else if (offers) {
            if (held !== undefined) {
              take({ itemId: held, count: 1 });
              source = { ...source, teachingItemIds: [held], npcIds: [] };
            } else if (affordable) {
              for (const row of affordable.items ?? []) take(row);
              for (const row of affordable.currencies ?? []) currencies[row.currencyId] = count(currencies, row.currencyId) - row.count;
              if (affordable.copper !== undefined) fee(affordable.copper);
              source = { ...source, npcIds: [affordable.npcId], usedOffer: affordable };
            } else return { skill: step.fromSkill, id: recipe.id, reason: "prerequisite" };
          } else unlock(source, recipe.trainingCopper, recipe.unlockReagents);
          plan.steps.push({ kind: "learnRecipe", id: recipe.id, skill: step.fromSkill, source });
        }
        learned[recipe.id] = true;
      }
      for (const reagent of step.reagents) take(reagent);
      if (recipe.output?.minimum) {
        const { itemId, minimum } = recipe.output;
        made[itemId] = (made[itemId] ?? 0) + minimum * step.plannedCrafts;
      }
      plan.steps.push({
        kind: "craft", id: recipe.id, skill: step.fromSkill, toSkill: step.toSkill,
        crafts: step.plannedCrafts, expectedCrafts: step.expectedCrafts, probabilistic: step.probabilistic,
      });
      plan.reachableSkill = step.toSkill;
    }
    for (const segment of candidate) {
      if (segment.rank?.source) {
        const { nextSpellId, source, trainingCopper } = segment.rank;
        unlock(source, trainingCopper);
        plan.steps.push({ kind: "trainRank", id: nextSpellId, skill: segment.from, source });
      }
      for (const step of segment.route.steps) {
        if (step.fromSkill !== plan.reachableSkill) break;
        plan.firstBlocker = craft(step);
        if (plan.firstBlocker) break;
      }
      if (plan.reachableSkill < segment.to) {
        plan.firstBlocker ??= { skill: plan.reachableSkill, reason: "recipe" };
        break;
      }
    }
    plan.firstBlocker ??= path.issue;
    if (plan.firstBlocker) plan.status = plan.reachableSkill === fromSkill ? "blocked" : "conditional";
    plan.cart = [...cart.entries()].sort(([a], [b]) => a - b).map(([itemId, { vendor, ...row }]) => {
      const q = input.prices[itemId];
      return { itemId, ...row, ...quote(money(vendor) && (!money(q?.vendor) || vendor < q.vendor) ? { ...q, vendor } : q, row.need) };
    });
    plan.knownPurchaseCopper = plan.cart.reduce((sum, row) => sum + row.knownCopper, 0);
    plan.purchaseCopper = plan.cart.some(row => row.unpriced > 0) ? null : plan.knownPurchaseCopper;
    plan.trainingCopper = plan.unknownTrainingCount > 0 ? null : plan.knownTrainingCopper;
    plan.leftovers = [...new Set([...Object.keys(bags), ...Object.keys(made)].map(Number))].sort((a, b) => a - b).flatMap(itemId => {
      const left = count(bags, itemId) + (made[itemId] ?? 0);
      return left > 0 ? [{ itemId, count: left }] : [];
    });
    plan.producedLeftovers = Object.keys(made).map(Number).sort((a, b) => a - b).flatMap(itemId =>
      made[itemId]! > 0 ? [{ itemId, count: made[itemId]! }] : []);
    return plan;
  }
  const score = (candidates: ReturnType<typeof build>[]) => candidates.flatMap(candidate => {
    const signature = candidate.map(segment => segment.route.steps.map(step => `${step.fromSkill}:${step.recipeId}`).join(",")).join("|");
    if (unique.has(signature)) return [];
    unique.add(signature);
    const plan = replay(candidate);
    const unpriced = plan.cart.reduce((sum, row) => sum + row.unpriced, plan.unknownTrainingCount);
    const cash = plan.knownPurchaseCopper + plan.knownTrainingCopper;
    const modeled = plan.steps.reduce((sum, step) => sum + (step.kind === "craft" && step.probabilistic ? step.expectedCrafts : 0), 0);
    return [{ plan, unpriced, cash, modeled }];
  });
  type Scored = ReturnType<typeof score>[number];
  const better = (a: Scored, b: Scored) => b.plan.reachableSkill - a.plan.reachableSkill || a.unpriced - b.unpriced || a.cash - b.cash || a.modeled - b.modeled;
  const without = [...auctionOnly];
  let best = score([...seeds, ...excludes.map(id => build(direct, [...without, id]))]).sort(better)[0]!;
  if (auctionOnly.size === 0) return best.plan;

  // The plan above needs no auction recipe. An answer from here on never costs more than it, whatever else gets better.
  const ceiling = best;
  const pool = direct.map(recipe => ({ id: recipe.id, costs: costBySkill(recipe, fromSkill, targetSkill),
    fee: auctionOnly.has(recipe.id) ? quote(input.prices[recipe.source.auctionItemId!], 1).knownCopper : 0 }));
  const { settle, changes } = rankPaidRecipes(pool.filter(row => auctionOnly.has(row.id)),
    pool.filter(row => !auctionOnly.has(row.id)).map(row => row.costs));
  let chosen: ReadonlySet<number> = new Set();
  const attempt = (next: ReadonlySet<number>) => {
    const excluded = without.filter(id => !next.has(id));
    const candidate = score([build(direct, excluded), build(discounted, excluded)])
      .filter(row => row.cash <= ceiling.cash && row.unpriced <= ceiling.unpriced).sort(better)[0];
    if (!candidate || better(candidate, best) >= 0) return false;
    best = candidate;
    chosen = new Set(candidate.plan.steps.flatMap(step => step.kind === "craft" && next.has(step.id) ? [step.id] : []));
    return true;
  };
  attempt(settle(chosen));
  for (let round = 0; round < 2; round++) if (!changes(chosen, 4).some(attempt)) break;
  return best.plan;
}
