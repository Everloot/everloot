import type { AuctionHouse } from "@everloot/protocol";
import { marketHouses, marketPrices, parseHouse, type FullPriceRow } from "@kb/market";
import { houseSlug, realmSlug } from "./auction-house";
import type { FarmQuote } from "./farm-value";
import { loadItemTips, loadSiteAssets, type ItemTip, type SiteAssets } from "./game-assets";
import { realmLabel } from "./realms";
import { uploadStore } from "./upload-store";

export interface FarmMarket { realm: string; slug: string; house: AuctionHouse; key: string; label: string }
type Query = Record<string, string | string[] | undefined>;

export async function loadFarmMarket(search: Query, ids: readonly number[], now = new Date()) {
  const { state } = await uploadStore.loadMarket();
  const quotes = new Map<number, FarmQuote>();
  if (!state) return { markets: [], selected: null, quotes };
  const markets: FarmMarket[] = Object.entries(marketHouses(state, now)).flatMap(([realm, houses]) => {
    const slug = realmSlug(realm);
    return houses.map((house) => ({ realm, slug, house, key: `${slug}:${houseSlug(house)}`, label: `${realmLabel(realm)} · ${house}` }));
  });
  const requested = typeof search.market === "string" ? search.market : null;
  const realm = typeof search.realm === "string" ? realmSlug(search.realm) : null;
  const house = typeof search.house === "string" ? parseHouse(search.house) : null;
  const pilot = markets.find((market) => market.key === "forever-us-pvp:horde");
  const hasRequest = search.market !== undefined || search.realm !== undefined || search.house !== undefined;
  const selected = (hasRequest ? markets.find((market) => requested ? market.key === requested : market.slug === realm && (!search.house || market.house === house)) : pilot ?? markets[0]) ?? null;
  if (selected && ids.length > 0) {
    const prices = marketPrices(state, selected.realm, now, ids.length, selected.house, ids, true).items as FullPriceRow[];
    for (const [id, unit, , , quantity, day, reporters, , ageDays, change1d] of prices) {
      quotes.set(id, { unit, quantity, day, reporters, ageDays, change1d });
    }
  }
  return { markets, selected, quotes };
}

export function farmVendorPrices(tips: ReadonlyMap<number, ItemTip>): Map<number, number> {
  return new Map([...tips].flatMap(([id, tip]) => tip.vendorSellCopper === undefined ? [] : [[id, tip.vendorSellCopper] as const]));
}

export async function loadFarmItemTips(ids: readonly number[], assets?: SiteAssets | null) {
  if (ids.length === 0) return new Map<number, ItemTip>();
  return loadItemTips(assets === undefined ? await loadSiteAssets() : assets, ids);
}
