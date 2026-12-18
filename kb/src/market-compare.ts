/**
 * How closely Everloot's market figures agree with a second source's, as scores only. Pure: no network, no storage,
 * and nothing here reads, keeps or names the other source. The caller passes both sides in; what comes back is an
 * aggregate (a median and a share), never an item's or a recipe's own figure.
 *
 * Only the items or recipes both sides price are compared; one-sided entries are left out. With no overlap there is
 * no score, and the result says why.
 */

export type CompareFeature = "prices" | "crafting";

/** Prices pass when the median gap on shared items is at most this share of the other source's price. */
export const PRICE_GAP_BAR = 0.1;
/** Crafting passes when the profit, break-even or loss call agrees on at least this share of shared recipes ... */
export const CRAFT_SIGN_BAR = 0.85;
/** ... and the median profit gap is at most this share of the other source's result value. */
export const CRAFT_GAP_BAR = 0.15;

export type NoScore = { itemsCompared: 0; reason: string };
export type PriceScore = { itemsCompared: number; medianGap: number } | NoScore;
export type MarginScore = { itemsCompared: number; signAgreement: number; medianGap: number } | NoScore;

/** One recipe's profit per craft (copper, after the house cut) on one side. */
export interface MarginSide { profit: number }
/** The other side's recipe: its profit per craft and the result value the gap is measured against. */
export interface MarginReference { profit: number; price: number }

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** The middle value; the mean of the middle two for an even count. */
export function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Per item both price: |ours - theirs| / theirs. An item counts only when both prices are finite, ours is not
 * negative and theirs is above zero (a share of nothing is no measure).
 */
export function priceAgreement(ours: ReadonlyMap<number, number>, theirs: ReadonlyMap<number, number>): PriceScore {
  const gaps: number[] = [];
  for (const [id, mine] of ours) {
    const other = theirs.get(id);
    if (!finite(mine) || mine < 0 || !finite(other) || other <= 0) continue;
    gaps.push(Math.abs(mine - other) / other);
  }
  if (!gaps.length) return { itemsCompared: 0, reason: ours.size && theirs.size ? "no item is priced on both sides" : "one side prices no items" };
  return { itemsCompared: gaps.length, medianGap: median(gaps) };
}

/** A recipe's call: 1 a profit, 0 break-even, -1 a loss. Three calls, so break-even never matches a loss. */
export const marginCall = (profit: number): -1 | 0 | 1 => (profit > 0 ? 1 : profit < 0 ? -1 : 0);

/**
 * Per recipe both price: whether both make the same call (profit, break-even or loss), and |ours - theirs| / their
 * result value. A recipe counts only when both profits are finite and their result value is above zero.
 */
export function marginAgreement(ours: ReadonlyMap<number, MarginSide>, theirs: ReadonlyMap<number, MarginReference>): MarginScore {
  let agree = 0;
  const gaps: number[] = [];
  for (const [id, mine] of ours) {
    const other = theirs.get(id);
    if (!other || !finite(mine.profit) || !finite(other.profit) || !finite(other.price) || other.price <= 0) continue;
    if (marginCall(mine.profit) === marginCall(other.profit)) agree += 1;
    gaps.push(Math.abs(mine.profit - other.profit) / other.price);
  }
  if (!gaps.length) return { itemsCompared: 0, reason: ours.size && theirs.size ? "no recipe is priced on both sides" : "one side prices no recipes" };
  return { itemsCompared: gaps.length, signAgreement: agree / gaps.length, medianGap: median(gaps) };
}

/** Whether a score clears its feature's bars. No score never passes. */
export function passes(feature: CompareFeature, score: PriceScore | MarginScore): boolean {
  if ("reason" in score) return false;
  if (feature === "prices") return score.medianGap <= PRICE_GAP_BAR;
  return "signAgreement" in score && score.signAgreement >= CRAFT_SIGN_BAR && score.medianGap <= CRAFT_GAP_BAR;
}
