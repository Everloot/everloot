import { AUCTION_HOUSES, marketPricesResponse, marketRealmsResponse, type AuctionHouse } from "@everloot/protocol";
import type { ChatReply, ChatStep } from "./agent";
import { formatCopper, STALE_DAYS, validRealmName } from "./market-question";

type Market = { realm: string | null; house: AuctionHouse | null };
type Prompt = Market & { options: string[] };

const SELLING = /^(?:what (?:sells (?:best|well|fastest)|should i (?:sell|list)|items sell (?:best|well|fastest))|(?:the )?(?:best (?:items|things) to sell|top sellers|most listed items))\b/i;
const NEW_QUESTION = /^(?:what|which|where|when|how|who|why|can|do|does|is|are|tell me|show me|find|price|loot|quests|bosses)\b/i;
const PICKS = 5;

const houseOf = (text: string) => AUCTION_HOUSES.find((house) => house.toLowerCase() === text.trim().toLowerCase()) ?? null;
const realmOf = (text: string) => {
  const value = text.trim().replace(/^(?:i(?:'m| am) on |my (?:realm|server) is |(?:on|realm|server)\s+)/i, "");
  return validRealmName(value) && !/^(?:my|this|the)(?:\s|$)|^(?:realm|server|auction house|ah)$/i.test(value) ? value : null;
};

function splitHouse(text: string) {
  const suffix = /(?:\s+(?:for|as|on)\s+|\s*,\s*)(alliance|horde|neutral)(?:\s+(?:ah|auction house))?$/i.exec(text);
  return suffix ? { text: text.slice(0, suffix.index), house: houseOf(suffix[1]!) } : { text, house: null };
}

function pending(steps: ChatStep[]): Prompt | null {
  const saved = steps.find((step) => step.tool === "auction_clarify");
  if (!saved) return null;
  try {
    const raw = JSON.parse(saved.input) as Partial<Prompt> | null;
    if (!raw || !Array.isArray(raw.options)) return null;
    const realm = validRealmName(raw.realm) ? raw.realm : null;
    const house = typeof raw.house === "string" ? houseOf(raw.house) : null;
    return { realm, house, options: raw.options.filter(realm ? (option) => typeof option === "string" && houseOf(option) !== null : validRealmName).slice(0, PICKS) };
  } catch { return null; }
}

function choose(question: string, previous: ChatStep[], characterRealm?: string | null): Market | null {
  const text = question.trim().replace(/[?!.]+$/, "").trim();
  const match = SELLING.exec(text);
  if (match) {
    const tail = splitHouse(text.slice(match[0].length));
    const asked = /\s+(?:on|in)\s+(.+)$/i.exec(tail.text)?.[1] ?? "";
    const explicit = realmOf(asked);
    return { realm: explicit ?? (validRealmName(characterRealm) ? characterRealm : null), house: tail.house };
  }

  const prompt = pending(previous);
  if (!prompt || NEW_QUESTION.test(text)) return null;
  const stated = splitHouse(text);
  if (stated.house) return { realm: realmOf(stated.text) ?? prompt.realm, house: stated.house };
  const house = houseOf(text.replace(/^(?:i play |i(?:'m| am) |for )/i, "").replace(/\s+(?:ah|auction house|faction)$/i, ""));
  if (house) return { realm: prompt.realm, house };
  if (prompt.realm) {
    const changed = /^(?:move to |switch to |realm |server )(.+)$/i.exec(text)?.[1];
    return { realm: changed ? realmOf(changed) ?? prompt.realm : prompt.realm, house: null };
  }
  const realm = realmOf(text);
  return realm ? { realm, house: prompt.house } : null;
}

export function auctionFollowUps(steps: ChatStep[]): { label: string; question: string }[] {
  const prompt = pending(steps);
  if (!prompt) return [];
  return prompt.options.map((option) => ({
    label: option,
    question: prompt.realm
      ? `What sells best on ${prompt.realm} for ${option}?`
      : `What sells best on ${option}${prompt.house ? ` for ${prompt.house}` : ""}?`,
  }));
}

const answer = (text: string, pages: string[] = [], steps: ChatStep[] = []): ChatReply => ({ text, pages, steps, model: null, sources: [] });
const clarify = (text: string, prompt: Prompt, pages: string[] = []) => answer(text, pages, [{ tool: "auction_clarify", input: JSON.stringify(prompt), chars: text.length }]);
const clean = (label: string) => label.replace(/[\r\n[\]`*\\]/g, "").trim();
const number = (value: number) => value.toLocaleString("en-US");
const marketPage = (realm: string, house: AuctionHouse) => `https://everloot.app/tools/auctions?${new URLSearchParams({ realm, house: house.toLowerCase() })}`;

async function read(path: string, signal: AbortSignal, send: typeof fetch): Promise<unknown> {
  try {
    const response = await send(path, { signal, credentials: "same-origin" });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

/** A market shortlist always belongs to one auction house on one named realm. */
export async function auctionConversation(question: string, previous: ChatStep[], options: {
  characterRealm?: string | null; signal: AbortSignal; send?: typeof fetch;
}): Promise<ChatReply | null> {
  const selected = choose(question, previous, options.characterRealm);
  if (!selected) return null;
  const send = options.send ?? fetch;
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]);
  if (!selected.realm) {
    const data = marketRealmsResponse.safeParse(await read("/api/market/prices", signal, send));
    options.signal.throwIfAborted();
    const realms = data.success ? data.data.realms.filter(validRealmName).slice(0, PICKS) : [];
    const text = realms.length ? "Which realm do you play on? Pick one below or type its name." : "Which realm do you play on? Type its name.";
    return clarify(text, { ...selected, options: realms });
  }
  const realm = selected.realm;
  if (!selected.house) {
    return clarify(`Which auction house should I check on **${clean(realm)}**?`, { ...selected, options: [...AUCTION_HOUSES] });
  }

  const house = selected.house;
  const page = marketPage(realm, house);
  const path = `/api/market/prices?${new URLSearchParams({ realm, house, fields: "full" })}`;
  const found = marketPricesResponse.safeParse(await read(path, signal, send));
  options.signal.throwIfAborted();
  if (!found.success || found.data.house !== house || found.data.realm?.trim().toLowerCase() !== realm.trim().toLowerCase()) {
    return answer(`I couldn't read the **${house}** auction house on **${clean(realm)}** right now.`, [page]);
  }
  if (!found.data.items.length) {
    return clarify(`Everloot has no published scans for the **${house}** auction house on **${clean(realm)}** yet. Want to check another house?`,
      { realm, house: null, options: AUCTION_HOUSES.filter((other) => other !== house) }, [page]);
  }

  // The market API already orders these by units listed. Use only recent, dated scans for the shortlist.
  const rows = found.data.items.filter((row) => row[4] > 0 && row[8] !== undefined && row[8] <= STALE_DAYS).slice(0, PICKS);
  if (!rows.length) return answer(`The **${house}** auction house on **${clean(realm)}** has no published scans from the last ${STALE_DAYS} days. The Auction House page has the older prices.`, [page]);
  const lines = await Promise.all(rows.map(async ([id, _market, min, _historical, quantity, day], i) => {
    const data = await read(`/card/item/${id}`, signal, send) as { card?: { title?: unknown } } | null;
    const label = typeof data?.card?.title === "string" ? clean(data.card.title).slice(0, 100) : "";
    return `${i + 1}. [${label || `Item ${id}`}](${page}&item=${id}) · ${number(quantity)} units listed · lowest ask ${formatCopper(min)} each · ${day}`;
  }));
  options.signal.throwIfAborted();
  const text = [`**Most listed on ${clean(realm)} · ${house} Auction House**`, "", ...lines, "",
    "Everloot scans capture listed units and asking prices. Sale speed is unrecorded.", "", `[Browse this auction house](${page})`].join("\n");
  return answer(text, [page], [{ tool: "auction_scan", input: `${realm}:${house}`, chars: text.length }]);
}
