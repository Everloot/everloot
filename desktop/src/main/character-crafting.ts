import { savedInventory, type InventoryLocation } from "../../../companion/src/inventory-sender";
import { parseEverlootTable } from "../../../web/src/lib/sv-parse";

interface CraftingIdentity { key: string; name: string; realm: string }

export interface RecipeEvidence {
  recipeId: number;
  name: string | null;
  recordedAt: string | null;
  itemId: number | null;
  minimum: number | null;
  maximum: number | null;
  reagents: { itemId: number; count: number }[] | null;
  stock: InventoryLocation[];
  vendors: { itemId: number; copper: number; observedAt: number }[];
  receipts: { count: number; total: number; observedAt: number }[];
}

const record = (value: unknown) => value && typeof value === "object" ? value as Record<string, unknown> : undefined;
const whole = (value: unknown, max: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= max;

function recipeObservations(db: Record<string, unknown>, key: string, query?: number | string) {
  const professions = Object.values(record(record(db.craftingKnown)?.[key]) ?? {});
  return professions.flatMap((value) => {
    const profession = record(value), recipes = record(profession?.recipes);
    const candidates = typeof query === "number" ? [[String(query), recipes?.[query]] as const] : Object.entries(recipes ?? {});
    return candidates.flatMap(([id, candidate]) => {
      const recipe = record(candidate), recipeId = recipe?.recipeId, name = recipe?.name;
      if (recipe?.learned !== true || !whole(recipeId, 2_000_000_000) || String(recipeId) !== id) return [];
      const title = typeof name === "string" && name.length <= 120 && !/[\p{Cc}|]/u.test(name) ? name.trim() || null : null;
      if (typeof query === "string" && title?.toLowerCase() !== query.toLowerCase()) return [];
      return [{ recipe, recipeId, title, at: profession?.updatedAt }];
    });
  });
}

function recipeMaterials({ recipe, recipeId, title, at }: ReturnType<typeof recipeObservations>[number]) {
  const itemId = whole(recipe.itemId, 2_000_000_000) ? recipe.itemId : null;
  const yieldKnown = whole(recipe.minimum, 10_000) && whole(recipe.maximum, 10_000) && recipe.minimum <= recipe.maximum;
  const raw = Array.isArray(recipe.reagents) && recipe.reagents.length <= 20 ? recipe.reagents : null;
  const reagents = raw && reagentCounts(raw);
  return { recipeId, name: title, itemId, minimum: yieldKnown ? Number(recipe.minimum) : null, maximum: yieldKnown ? Number(recipe.maximum) : null,
    reagents, recordedAt: whole(at, 4_102_444_800) ? new Date(at * 1000).toISOString() : null };
}

/** Only learned recipes that produced an item with a paid receipt in this account's local ledger. */
export function soldCraftsIn(db: Record<string, unknown>, key: string, sold: Set<number>) {
  if (!sold.size) return [];
  return recipeObservations(db, key).flatMap((observation) => {
    const { recipe } = observation;
    if (recipe.cooldownLimited === true || recipe.available === false || !whole(recipe.itemId, 2_000_000_000) || !sold.has(recipe.itemId)) return [];
    return [recipeMaterials(observation)];
  });
}

/** Every learned recipe of one character that makes an item, with its saved materials and whether the game limits it. */
export function learnedCraftsIn(db: Record<string, unknown>, key: string) {
  return recipeObservations(db, key).flatMap((observation) => {
    const { recipe } = observation;
    if (!whole(recipe.itemId, 2_000_000_000)) return [];
    return [{ ...recipeMaterials(observation), cooldown: recipe.cooldownLimited === true, unavailable: recipe.available === false }];
  });
}

/** A merchant price this character saw for one unit, kept only when the save's client build matches the quote's. */
export function vendorQuoteIn(db: Record<string, unknown>, key: string, itemId: number) {
  const quote = record(record(record(db.vendorUnitPrices)?.[key])?.[itemId]);
  return typeof db.clientBuild === "string" && quote?.build === db.clientBuild && whole(quote.copper, 2_147_483_647)
    && whole(quote.at, 4_102_444_800) ? { itemId, copper: quote.copper, observedAt: quote.at } : null;
}

/** Only one character's one recipe and the matching opted-in bag and bank counts leave the save reader. */
export function recipeEvidence(text: string, who: CraftingIdentity, query: number | string): RecipeEvidence | null {
  const db = parseEverlootTable(text);
  const roster = record(record(db.roster)?.[who.key]);
  if (roster?.name !== who.name || roster?.realm !== who.realm) return null;
  const observations = recipeObservations(db, who.key, query);
  if (observations.length !== 1) return null;
  const material = recipeMaterials(observations[0]);
  const { itemId, reagents } = material;
  const stock = db.inventoryCapture === true ? savedInventory(record(db.inventory)?.[who.key]) : [];
  const relevant = reagents ? new Set(reagents.map(({ itemId }) => itemId)) : new Set<number>();
  const vendors = [...relevant].flatMap((itemId) => vendorQuoteIn(db, who.key, itemId) ?? []);
  const sales = record(db.ledger)?.sales;
  const receipts = itemId && Array.isArray(sales) ? sales.slice(-2000).flatMap((value) => {
    const sale = record(value);
    return sale?.key === who.key && sale.itemId === itemId && sale.status === "paid" && whole(sale.count, 100_000)
      && whole(sale.total, 2_147_483_647) && whole(sale.at, 4_102_444_800)
      ? [{ count: sale.count, total: sale.total, observedAt: sale.at }] : [];
  }) : [];
  return {
    ...material, vendors, receipts, stock: stock.map((location) => ({ ...location, items: location.items.filter(({ itemId }) => relevant.has(itemId)) })),
  };
}

function reagentCounts(raw: unknown[]): RecipeEvidence["reagents"] {
  const counts = new Map<number, number>();
  for (const value of raw) {
    const row = record(value);
    if (!whole(row?.itemId, 2_000_000_000) || !whole(row?.count, 10_000)) return null;
    counts.set(row.itemId, (counts.get(row.itemId) ?? 0) + row.count);
  }
  return [...counts].map(([itemId, count]) => ({ itemId, count }));
}
