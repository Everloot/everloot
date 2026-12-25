import { auctionCut } from "@kb/auction-fees";
import type { FullPriceRow } from "@kb/market";
import { needsPatternConfirmation } from "@kb/profession-leveling";
import type { ProfessionGuideRecipe } from "./profession-guide-data";

type Material = { itemId: number; count: number };
type QuoteInputs = {
  reagents: readonly Material[];
  unlockReagents?: readonly Material[];
  output: {
    itemId: number;
    minimum: number | null;
    maximum: number | null;
    vendorSellCopper?: number | null;
  } | null;
};
export type GuideDisenchants = Readonly<Record<number, readonly Material[]>>;
export type VendorPrices = Readonly<Record<number, number>>;

/** Older lowest prices say what a recipe cost, not what it costs. */
export const MAX_LISTING_AGE_DAYS = 2;
export const FEW_LISTED = 2;

/** The lowest listing of a recipe item on one realm and house. */
export type RecipeListing = { itemId: number; copper: number; listed: number; day: string; ageDays: number };
/**
 * `auctionOnly`: the guide knows no other way to learn it that a player can count on. Otherwise `vendorCopper` is the
 * higher price a vendor asks.
 */
export type ListedRecipe = ProfessionGuideRecipe & { auction?: RecipeListing; auctionOnly?: boolean; vendorCopper?: number };

/** Recipe items to look up. Ones that ask for reputation or a specialization are shown with that requirement, never planned. */
export function recipeItemIds(recipes: readonly ProfessionGuideRecipe[]): number[] {
  return [...new Set(recipes.flatMap(recipe => recipe.tradableItems?.map(item => item.itemId) ?? []))].sort((a, b) => a - b);
}

function listingOf(itemId: number, quotes: ReadonlyMap<number, FullPriceRow>): RecipeListing | undefined {
  const row = quotes.get(itemId);
  if (!row) return undefined;
  const [, , copper, , listed, day, , , ageDays] = row;
  return copper > 0 && listed > 0 ? { itemId, copper, listed, day, ageDays } : undefined;
}

export const usableListing = (listing: RecipeListing | undefined): listing is RecipeListing =>
  listing !== undefined && listing.ageDays <= MAX_LISTING_AGE_DAYS;

const cheapest = (rows: (RecipeListing | undefined)[]) => rows.filter(row => row !== undefined).sort((a, b) =>
  Number(!usableListing(a)) - Number(!usableListing(b)) || a.ageDays * Number(!usableListing(a)) - b.ageDays * Number(!usableListing(b))
  || a.copper - b.copper)[0];

type Quotes = ReadonlyMap<number, FullPriceRow>;
type Standings = Readonly<Record<number, number>>;
type RecipeItem = NonNullable<ProfessionGuideRecipe["tradableItems"]>[number];

/** Anyone with the profession can use it, or this character has the reputation it asks for. */
const canUse = (item: RecipeItem, standings?: Standings) => !item.requiredAbility
  && (!item.requiredStanding || (standings?.[item.requiredStanding.factionId] ?? 0) >= item.requiredStanding.standing);

/** The first recipe item the player could learn from, if one can be sold at all. */
export const openRecipeItem = (recipe: ProfessionGuideRecipe, standings?: Standings): number | undefined =>
  recipe.tradableItems?.find(item => canUse(item, standings))?.itemId;

/** The best listing the player could learn from, current ones first. */
export function openListing(recipe: ProfessionGuideRecipe, quotes: Quotes, standings?: Standings): RecipeListing | undefined {
  return cheapest((recipe.tradableItems ?? []).filter(item => canUse(item, standings))
    .map(item => listingOf(item.itemId, quotes)));
}

/** A recipe item that asks for more than skill, with a current listing if there is one. The requirement stands without a price. */
export function restrictedRecipeItem(recipe: ProfessionGuideRecipe, quotes: Quotes, standings?: Standings): { item: RecipeItem; listing?: RecipeListing } | undefined {
  const items = (recipe.tradableItems ?? []).filter(item => !canUse(item, standings));
  const listing = cheapest(items.map(item => listingOf(item.itemId, quotes)));
  const item = items.find(row => row.itemId === listing?.itemId);
  if (item && usableListing(listing)) return { item, listing };
  return items[0] && openRecipeItem(recipe, standings) === undefined ? { item: items[0] } : undefined;
}

/** The recipe itself asks for a reputation this character does not have. */
export function needsStanding(recipe: ProfessionGuideRecipe, standings?: Standings): boolean {
  const required = recipe.source.kind === "teaching-item" ? recipe.source.requiredStanding : undefined;
  return required !== undefined && (standings?.[required.factionId] ?? 0) < required.standing;
}

/** Give a recipe its auction price when that is the only usable way to learn it, or the cheaper one. */
export function listRecipe(recipe: ProfessionGuideRecipe, quotes: Quotes, standings?: Standings): ListedRecipe {
  const listing = openListing(recipe, quotes, standings);
  if (!usableListing(listing)) return recipe;
  if (needsPatternConfirmation(recipe)) return { ...recipe, trainingCopper: listing.copper, auction: listing, auctionOnly: true };
  // A vendor sells it at a price we do not know. Keep that route as it is.
  if (typeof recipe.trainingCopper !== "number" || recipe.trainingCopper <= listing.copper) return recipe;
  return { ...recipe, trainingCopper: listing.copper, auction: listing, auctionOnly: false, vendorCopper: recipe.trainingCopper };
}

/** The items we actually need, including priced results and the materials they can disenchant into. */
export function requestedGuideItems(recipes: readonly QuoteInputs[], disenchants: GuideDisenchants): number[] {
  const ids = new Set<number>();
  for (const { reagents, unlockReagents, output } of recipes) {
    for (const reagent of reagents) ids.add(reagent.itemId);
    for (const reagent of unlockReagents ?? []) ids.add(reagent.itemId);
    if (!output) continue;
    ids.add(output.itemId);
    for (const material of disenchants[output.itemId] ?? []) ids.add(material.itemId);
  }
  return [...ids].sort((a, b) => a - b);
}

export function guideBuyPrice(itemId: number, market: ReadonlyMap<number, number>, vendor: VendorPrices): number | null {
  const auction = market.get(itemId);
  const buy = vendor[itemId];
  if (auction === undefined) return buy ?? null;
  return buy === undefined ? auction : Math.min(auction, buy);
}

function total(rows: readonly Material[], unit: (item: number) => number | null): number | null {
  let copper = 0;
  for (const { itemId, count } of rows) {
    const price = unit(itemId);
    if (price === null) return null;
    copper += price * count;
  }
  return copper;
}

/** Missing input prices, yields and return quotes stay unknown. A no-item enchant has no resale credit. */
export function priceGuideRecipe(
  recipe: QuoteInputs,
  quotes: { buy: ReadonlyMap<number, number>; resale: ReadonlyMap<number, number> },
  vendor: VendorPrices,
  house: string | null,
  disenchants?: readonly Material[],
) {
  const materials = total(recipe.reagents, (id) => guideBuyPrice(id, quotes.buy, vendor));
  if (materials === null) return { materials, vendor: null, auction: null, disenchant: null };
  if (!recipe.output) return { materials, vendor: materials, auction: materials, disenchant: materials };
  const { itemId, minimum, maximum, vendorSellCopper } = recipe.output;
  if (minimum === null || maximum === null) return { materials, vendor: null, auction: null, disenchant: null };
  const averageYield = (minimum + maximum) / 2;
  const net = (price: number | null, cut = 0) => price === null ? null : materials - Math.round(price * averageYield * (1 - cut));
  const vendorNet = net(vendorSellCopper ?? null);
  const shards = disenchants ? total(disenchants, (id) => quotes.resale.get(id) ?? null) : null;
  return {
    materials,
    vendor: vendorNet,
    auction: net(quotes.resale.get(itemId) ?? null, auctionCut(house)),
    disenchant: shards === 0 ? vendorNet : net(shards, auctionCut(house)),
  };
}
