"use client";

import Coins from "@/components/ui/Coins";
import ProfessionItemLink from "../../tools/professions/item-link";
import { GuideMarketControls, useGuideMarket } from "../../tools/professions/leveling-guide-market";

const NO_SELECTION = { realm: "", house: "" };

/**
 * The herbs from the game files with the selected house's current prices, read from /api/market/prices in the
 * browser. Nothing here is a fixed number: a herb without a public price on that house says so.
 */
export default function HerbPrices({ herbs }: { herbs: readonly { id: number; name: string }[] }) {
  const state = useGuideMarket(herbs.map((h) => h.id), NO_SELECTION);
  const quotes = state.market?.quotes;
  return (
    <div className="space-y-3">
      <GuideMarketControls state={state} />
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Herbs with the selected auction house&apos;s current prices</caption>
          <thead className="border-b border-line">
            <tr>{["Herb", "Market value", "Lowest buyout", "Units listed"].map((h) => <th key={h} scope="col" className="p-3">{h}</th>)}</tr>
          </thead>
          <tbody>{herbs.map((herb) => {
            const row = quotes?.get(herb.id);
            return (
              <tr key={herb.id} data-herb={herb.id} className="border-b border-line">
                <th scope="row" className="p-3 font-medium"><ProfessionItemLink id={herb.id} name={herb.name} /></th>
                {row ? <>
                  <td className="p-3 tabular-nums">{row[1] === null ? <span className="text-muted">Too few listed</span> : <Coins copper={row[1]} />}</td>
                  <td className="p-3 tabular-nums">{<Coins copper={row[2]} />}</td>
                  <td className="p-3 tabular-nums">{row[4].toLocaleString("en-US")}</td>
                </> : <td colSpan={3} className="p-3 text-muted">{state.market ? "No public price on this house" : "Choose a realm and faction"}</td>}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
