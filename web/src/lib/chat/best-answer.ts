import { AUCTION_HOUSES, type AuctionHouse } from "@everloot/protocol";
import { answerBest, type BestDeps, type BestPriceRow, type BestPrices, type BestReply } from "@kb/best-intent";
import { lookupRealm, marketPrices, realmLookupText, resolveRealm, type FullPriceRow, type MarketState } from "@kb/market";
import type { Taxonomy } from "@kb/item-taxonomy";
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

/** The deps the pure answer needs, from the stores: names once, levels and prices only when the meaning asks. */
export async function bestDeps(sources: BestSources, realm: string | null): Promise<BestDeps> {
  const name = await sources.names();
  const now = sources.now?.() ?? new Date();
  return {
    build: sources.build,
    taxonomy: sources.taxonomy,
    name,
    realm,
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
          rows: marketPrices(state, found, now, Math.max(ids.length, 1), h, ids, true).items.map((row): BestPriceRow => {
            const [itemId, market, , , , day, reporters, , ageDays] = row as FullPriceRow;
            return { itemId, market, day, reporters, ageDays };
          }),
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

/** The "best" answer for a question, or null when it is not one (no "best" word, no item category, a selling question). */
export async function bestAnswer(question: string, realm: string | null, sources: BestSources): Promise<ChatReply | null> {
  const reply = await answerBest(question, await bestDeps(sources, realm));
  return reply ? bestChatReply(reply, question) : null;
}
