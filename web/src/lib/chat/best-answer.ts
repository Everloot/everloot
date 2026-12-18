import { AUCTION_HOUSES, type AuctionHouse } from "@everloot/protocol";
import { AUCTION_AGREEMENT } from "@kb/auction-history";
import { answerBest, readBestQuestion, type BestDeps, type BestPriceRow, type BestPrices, type BestReply } from "@kb/best-intent";
import { itemMarket, lookupRealm, realmLookupText, resolveRealm, solidDays, type MarketState, type PublicDay } from "@kb/market";
import type { Taxonomy } from "@kb/item-taxonomy";
import type { ItemListIndex } from "@/lib/item-view";
import type { ChatReply } from "./agent";

/** What the "best" answer reads on the server, injectable so a test can hand it made-up data. */
export interface BestSources {
  build: string;
  taxonomy: Taxonomy;
  /** The name a list may show for an item (the item name rule), else null. */
  names(): Promise<(id: number) => string | null>;
  /** Item levels from the game files, or null when they cannot be read. */
  levels(ids: readonly number[]): Promise<Map<number, number> | null>;
  /** The market rollup, or null when it cannot be read (unrecorded, not zero). */
  market(): Promise<MarketState | null>;
  now?: () => Date;
}

/**
 * The name an item list shows by default, else null: an item no source names, or a development leftover (test,
 * placeholder or retired item), is never named, as the category list leaves them out (category-page.tsx).
 */
export function listedName(index: Pick<ItemListIndex, "name" | "leftovers" | "unnamed">): (id: number) => string | null {
  return (id) => (index.unnamed.has(id) || index.leftovers.has(id) ? null : index.name(id) ?? null);
}

const DAY_MS = 86_400_000;
const dayAge = (day: string, now: Date) => Math.max(0, Math.floor(now.getTime() / DAY_MS) - Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS));

/**
 * One item's price row for the "best" answer, from days AUCTION_AGREEMENT installs agree on only: the agreement
 * filter runs before any value is read, so a day only Everloot's own installs made public never feeds it (the
 * site's blended market value can). The newest such day that is solid (not thin, not an outlier) gives the
 * value, its date and its support; with only thin such days, no value (null) and the newest one's date. Null
 * without any such day.
 */
export function agreedPriceRow(itemId: number, points: readonly PublicDay[], now: Date): BestPriceRow | null {
  const eligible = points.filter((p) => p.reporters >= AUCTION_AGREEMENT);
  if (!eligible.length) return null;
  const day = solidDays(eligible).at(-1);
  if (day) return { itemId, market: day.market, day: day.day, ageDays: dayAge(day.day, now), reporters: day.reporters };
  const last = eligible.at(-1)!;
  return { itemId, market: null, day: last.day, ageDays: dayAge(last.day, now), reporters: last.reporters };
}

/** The deps the pure answer needs, from the stores: names once, levels and prices only when the meaning asks. */
export async function bestDeps(sources: BestSources, realm: string | null, realmAnswer: string | null = null): Promise<BestDeps> {
  const name = await sources.names();
  const now = sources.now?.() ?? new Date();
  return {
    build: sources.build,
    taxonomy: sources.taxonomy,
    name,
    realm,
    realmAnswer,
    levels: (ids) => sources.levels(ids),
    async prices(asked, house, ids): Promise<BestPrices> {
      const state = await sources.market();
      if (!state) return { status: "unavailable" };
      const lookup = resolveRealm(state, asked, now);
      const found = lookupRealm(lookup);
      if (!found) return { status: "unknown-realm", text: realmLookupText(lookup) ?? `Unknown realm "${asked}".` };
      const houses: readonly AuctionHouse[] = house ? [house] : AUCTION_HOUSES;
      // No listable item: no rows, never the realm's whole list (marketPrices reads no ids as every item).
      if (!ids.length) return { status: "ok", realm: found, note: realmLookupText(lookup), houses: houses.map((h) => ({ house: h, rows: [] })) };
      return {
        status: "ok",
        realm: found,
        note: realmLookupText(lookup),
        houses: houses.map((h) => ({
          house: h,
          rows: ids.flatMap((id) => { const row = agreedPriceRow(id, itemMarket(state, found, id, now, h).points, now); return row ? [row] : []; }),
        })),
      };
    },
  };
}

/** The chat reply: the answer's text, and one step naming its meaning and kind for the follow-up and the eval. */
export function bestChatReply(reply: BestReply, question: string): ChatReply {
  const input = JSON.stringify({ kind: reply.kind, meaning: reply.meaning, q: question.slice(0, 300) });
  return { text: reply.text, model: null, sources: [], pages: [], steps: [{ tool: "best_intent", input, chars: reply.text.length }] };
}

/**
 * The "best" answer for a question, or null when it is not one (no "best" word, no item category, a selling question).
 * The intent is read first, so a question that is not one loads no names, levels or prices. `realmAnswer` is a realm
 * the player typed after "Which realm?" (or after an unknown realm): it replaces the question's own realm.
 */
export async function bestAnswer(question: string, realm: string | null, sources: BestSources, realmAnswer: string | null = null): Promise<ChatReply | null> {
  if (!readBestQuestion(question, sources.taxonomy)?.category) return null;
  const reply = await answerBest(question, await bestDeps(sources, realm, realmAnswer));
  return reply ? bestChatReply(reply, question) : null;
}
