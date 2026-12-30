"use client";

import { useEffect, useMemo, useState } from "react";
import type { FullPriceRow } from "@kb/market";
import GameIcon from "@/components/game/GameIcon";
import { realmSlugOf } from "@/lib/crafting-profit";
import { realmLabel } from "@/lib/realms";
import { REALM_MEMORY_KEY, rememberedChoice, rememberedRealm, rememberRealm } from "../auctions/RealmMemory";
import { STACKED_SELECT_CLASS } from "./controls";

const PER_REQUEST = 100;
/** Where this guide kept its own choice before it shared the market pages' one: still read, and still the place for a
 * faction picked with no realm, which the shared choice cannot hold. */
const MARKET_SLOT = "everloot.profession-guide.market.v1";
const HOUSES = ["alliance", "horde", "neutral"];
type Markets = Record<string, string[]>;
type Selection = { realm: string; house: string };
const NO_HOUSES: readonly string[] = [];
export type GuideMarket = {
  realm: string; house: string; quotes: ReadonlyMap<number, FullPriceRow>; missingBatches: number;
  /** Whether the prices of recipes for sale are in: a failed read never counts as "none listed". */
  recipes: "loading" | "ready" | "incomplete";
};

function marketHouses(markets: Markets | null | undefined, realm: string): readonly string[] {
  const houses = markets?.[realm];
  return Array.isArray(houses) ? houses.filter(house => typeof house === "string") : NO_HOUSES;
}

function selectedHouse(houses: readonly string[], requested: string): string {
  return houses.find(house => house.toLowerCase() === requested.toLowerCase())
    ?? (!requested && houses.length === 1 ? houses[0]! : "");
}

function marketRealms(markets: Markets | null | undefined, faction = ""): string[] {
  return Object.keys(markets ?? {}).filter(realm => {
    const houses = marketHouses(markets, realm);
    return faction ? Boolean(selectedHouse(houses, faction)) : houses.length > 0;
  }).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

function selectedRealm(markets: Markets | null | undefined, requested: string): string {
  if (!markets || !requested || Object.hasOwn(markets, requested)) return requested;
  const slug = realmSlugOf(requested);
  const matches = Object.keys(markets).filter(name => realmSlugOf(name) === slug);
  return matches.length === 1 ? matches[0]! : requested;
}

/** This choice when the catalog still lists its realm and house; anything else is left for the player to choose. */
function listed(markets: Markets, choice: Selection): Selection | undefined {
  const realm = selectedRealm(markets, choice.realm);
  if (!realm) return choice.house ? choice : undefined;
  const houses = marketHouses(markets, realm);
  return houses.length && (!choice.house || selectedHouse(houses, choice.house)) ? { realm, house: choice.house } : undefined;
}

/** The choice this browser remembers, from the market pages' shared one or else the guide's old one. A link that names
 * only a house keeps it: the remembered realm is used where it has that house. */
function remembered(markets: Markets, linkedHouse: string): Selection | undefined {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(REALM_MEMORY_KEY); } catch { /* Browser storage is optional. */ }
  const shared = rememberedChoice(raw, Object.keys(markets).map(realmSlugOf), HOUSES);
  for (const choice of [shared && { realm: shared.realm, house: shared.house ?? "" }, savedSelection()]) {
    const match = choice && listed(markets, { realm: choice.realm, house: linkedHouse || choice.house });
    if (match) return match;
  }
}

function savedSelection(): Selection | undefined {
  try {
    const saved: Partial<Selection> | null = JSON.parse(window.localStorage.getItem(MARKET_SLOT) ?? "null");
    if (saved && typeof saved.realm === "string" && typeof saved.house === "string") {
      return { realm: saved.realm, house: saved.house };
    }
  } catch { /* Browser storage is optional. */ }
}

function saveOld(choice: Selection | null) {
  try {
    if (choice) window.localStorage.setItem(MARKET_SLOT, JSON.stringify(choice));
    else window.localStorage.removeItem(MARKET_SLOT);
  } catch { /* A blocked preference does not prevent price lookup. */ }
}

async function readJson<T>(params: URLSearchParams, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/api/market/prices${params.size ? `?${params}` : ""}`, { signal });
  if (!response.ok) throw new Error("Price request failed");
  return response.json() as Promise<T>;
}

/** Fetches only relevant item IDs, and publishes prices only for the currently selected house. Prices of `laterIds`
 * follow in a second step, so the guide does not wait for them. */
export function useGuideMarket(ids: readonly number[], initial: Selection, laterIds: readonly number[] = []) {
  const [revision, setRevision] = useState(0);
  const [picked, setPicked] = useState<Selection>();
  const [catalog, setCatalog] = useState<{ revision: number; markets: Markets | null }>();
  const markets = catalog?.revision === revision ? catalog.markets : undefined;
  // The link (or the linked character) first, then what this browser remembers, once the catalog says it is still listed.
  const opening = useMemo(() => {
    const linked = { realm: initial.realm, house: initial.house };
    return linked.realm || !markets ? linked : remembered(markets, linked.house) ?? linked;
  }, [initial.realm, initial.house, markets]);
  const selection = picked ?? opening;
  const realm = selectedRealm(markets, selection.realm);
  const houses = marketHouses(markets, realm);
  const house = selectedHouse(houses, selection.house);
  const itemKey = ids.join(",");
  const laterKey = laterIds.join(",");
  const scope = JSON.stringify([realm, house, itemKey, laterKey, revision]);
  const [loaded, setLoaded] = useState<{ scope: string; market: GuideMarket }>();
  const market = loaded?.scope === scope ? loaded.market : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void readJson<{ houses?: Markets }>(new URLSearchParams(), controller.signal)
      .then(({ houses }) => { if (!controller.signal.aborted) setCatalog({ revision, markets: houses ?? null }); })
      .catch(() => { if (!controller.signal.aborted) setCatalog({ revision, markets: null }); });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (!itemKey || !realm || !house) return;
    const controller = new AbortController();
    void (async () => {
      const quotes = new Map<number, FullPriceRow>();
      let missingBatches = 0;
      await read(itemKey.split(","));
      const later = laterKey ? laterKey.split(",") : [];
      publish(later.length ? "loading" : "ready");
      if (!later.length || controller.signal.aborted) return;
      const missingBefore = missingBatches;
      await read(later);
      publish(missingBatches > missingBefore ? "incomplete" : "ready");

      function publish(recipes: GuideMarket["recipes"]) {
        if (!controller.signal.aborted) setLoaded({ scope, market: { realm, house, quotes: new Map(quotes), missingBatches, recipes } });
      }
      // Request small batches serially to avoid a burst against the public market quota.
      async function read(items: readonly string[]) {
        for (let index = 0; index < items.length && !controller.signal.aborted; index += PER_REQUEST) {
          const params = new URLSearchParams({ realm, house, items: items.slice(index, index + PER_REQUEST).join(","), fields: "full" });
          try {
            const data = await readJson<{ ok: boolean; items: FullPriceRow[] }>(params, controller.signal);
            if (!data.ok || !Array.isArray(data.items)) throw new Error("Prices unavailable");
            for (const row of data.items) if (row[0] > 0 && Number.isFinite(row[2]) && row[2] >= 0) quotes.set(row[0], row);
          } catch {
            missingBatches++;
          }
        }
      }
    })();
    return () => controller.abort();
  }, [realm, house, itemKey, laterKey, scope]);

  /** Which saved choice the realm shown comes from. The guide's old one counts only while the shared one cannot open,
   * as when the page opens; a realm that only a link names comes from neither. */
  function savedAs(): "shared" | "old" | null {
    if (!realm || !markets) return null;
    const slug = realmSlugOf(realm);
    if (rememberedRealm() === slug) return "shared";
    return realmSlugOf(remembered(markets, "")?.realm ?? "") === slug ? "old" : null;
  }

  function saveShared(next: Selection) {
    const house = selectedHouse(marketHouses(markets, next.realm), next.house).toLowerCase() || null;
    rememberRealm({ realm: realmSlugOf(next.realm), name: next.realm, house });
  }

  /** Picking a realm saves it. Taking the choice back forgets it, unless the realm shown was never the saved one. */
  function saveRealm(next: Selection) {
    if (next.realm) {
      saveShared(next);
      saveOld(null);
      return;
    }
    const from = savedAs();
    if (from === "shared") rememberRealm(null);
    if (from) saveOld(null);
  }

  /** A house is saved beside the player's own realm. On a linked realm, or where it leaves no realm, a saved one stays. */
  function saveHouse(next: Selection) {
    const shared = rememberedRealm();
    if (!next.realm) {
      if (!shared && !savedSelection()?.realm) saveOld(next.house ? next : null);
      return;
    }
    const from = savedAs();
    if (from === "old" && shared) saveOld(next);
    else if (from) saveShared(next);
    if (from === "old" && !shared) saveOld(null);
  }

  return {
    realm, house, faction: selection.house, market, markets,
    setRealm(name: string) {
      const next = { realm: name, house: name ? selection.house : "" };
      saveRealm(next);
      setPicked(next);
    },
    setFaction(name: string) {
      // A house never brings a realm with it, even when only one realm has that house: the player picks the realm.
      const next = { realm: marketRealms(markets, name).includes(realm) ? realm : "", house: name };
      saveHouse(next);
      setPicked(next);
    },
    pending: markets === undefined || Boolean(itemKey && realm && house && !market),
    load() { setRevision(value => value + 1); },
  };
}

const FACTION_DOT: Record<string, string> = {
  alliance: "bg-faction-alliance",
  horde: "bg-faction-horde",
  neutral: "bg-muted",
};

export function GuideMarketControls({ state, factionIcons }: {
  state: ReturnType<typeof useGuideMarket>;
  factionIcons?: Readonly<Record<string, string>>;
}) {
  const { markets, market, realm, faction, setRealm, setFaction, pending, load } = state;
  const availableFactions = new Set<string>();
  const factions = new Map<string, string>([["alliance", "Alliance"], ["horde", "Horde"]]);
  for (const houses of Object.values(markets ?? {})) {
    if (!Array.isArray(houses)) continue;
    for (const name of houses) {
      if (typeof name !== "string") continue;
      const key = name.toLowerCase();
      availableFactions.add(key);
      if (!factions.has(key)) factions.set(key, name);
    }
  }
  const availableRealms = marketRealms(markets);
  const realms = faction ? availableRealms.filter(name => selectedHouse(marketHouses(markets, name), faction)) : availableRealms;
  const matchedRealm = realms.includes(realm);
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <fieldset className="w-full min-w-0 min-[480px]:w-auto">
          <legend className="mb-1 text-cell text-fg-2">Auction house</legend>
          <div className="grid grid-cols-3 gap-2 min-[480px]:flex min-[480px]:flex-wrap">
            {[["", "All factions"], ...factions].map(([key, label]) => {
              const active = faction.toLowerCase() === key;
              const unavailable = Boolean(key && markets && !availableFactions.has(key));
              const icon = factionIcons?.[key];
              return <button key={key} type="button" aria-pressed={active} disabled={Boolean(key && (!markets || unavailable))}
                onClick={() => setFaction(key)}
                className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-control border px-1 py-1 text-cell font-medium disabled:cursor-default min-[480px]:flex-row min-[480px]:gap-2 min-[480px]:px-3 ${active ? "border-accent bg-accent/[0.14] text-fg" : "border-edge bg-canvas text-fg-2 enabled:hover:border-accent enabled:hover:text-fg"}`}>
                {icon ? <GameIcon src={icon} size={22} /> : FACTION_DOT[key] && <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${FACTION_DOT[key]}`} />}
                <span className="text-center min-[480px]:text-left">{label}{unavailable && <span className="block text-meta font-normal">No prices</span>}</span>
              </button>;
            })}
          </div>
        </fieldset>
        {availableRealms.length > 0 && <label className="grid min-w-0 flex-1 gap-1 text-cell text-fg-2 sm:flex-none">
          Realm
          <select className={STACKED_SELECT_CLASS} value={matchedRealm ? realm : ""} onChange={event => setRealm(event.target.value)}>
            <option value="">Choose a realm</option>
            {realms.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>}
      </div>
      {pending && <p role="status" className="text-meta text-fg-2">Loading auction prices…</p>}
      {markets === null && <p role="status" className="text-meta text-fg-2">
        Auction prices are unavailable. <button className="underline decoration-edge underline-offset-4 hover:decoration-fg" type="button" onClick={load}>Retry prices</button>
      </p>}
      {markets && !availableRealms.length && <p role="status" className="text-meta text-fg-2">No public auction prices are available.</p>}
      {markets && realm && !matchedRealm && <p role="status" className="text-meta text-fg-2">
        {faction ? "The selected realm has no public prices for this faction." : "The selected realm has no public prices."}
      </p>}
      {markets && matchedRealm && !state.house && <p className="text-meta text-fg-2">Choose a faction to use auction prices.</p>}
      {market && <p role="status" className="text-meta text-fg-2">
        {market.quotes.size ? `${realmLabel(market.realm)} · ${market.house} · Everloot listing estimates` : "No public prices for these items on this house."}
        {market.recipes === "loading" && <> Checking recipes sold at the auction house…</>}
        {market.missingBatches > 0 && <> Some prices could not load. <button className="underline decoration-edge underline-offset-4 hover:decoration-fg" type="button" onClick={load}>Retry prices</button></>}
      </p>}
    </div>
  );
}
