"use client";

import Coins from "@/components/ui/Coins";
import { salesText, type AhledgerHistory as History } from "@/lib/ahledger";
import { AhledgerMarketPicker, AhledgerPanel, useAhledger, useAhledgerMarket } from "./AhledgerPanel";
import { HistoryChart } from "./HistoryChart";

export { HistoryChart };

export default function AhledgerHistory({ itemId, defaultMarket }: { itemId: number; defaultMarket?: string }) {
  const [market, setMarket] = useAhledgerMarket(defaultMarket);
  const read = useAhledger<History>(market && `/api/ahledger/${market}/history?item=${itemId}`, "history");
  // AH Ledger's history endpoint can stop answering while its current prices still do (2026-11-27): say which part is down.
  return <AhledgerPanel title="AH Ledger price history" failed="AH Ledger's price history is unavailable right now." state={read.state} credit={read.state === "ready" ? read.credit : undefined} controls={market && <AhledgerMarketPicker market={market} onChange={setMarket} />}>
    {read.state === "ready" && <>
      <p className="text-meta text-fg-2">AH Ledger scans for this market, separate from player-reported prices. The chart shows up to 30 days of available scans.</p>
      <HistoryChart series={read.data.series} />
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div><dt className="text-fg-2">7-day median</dt><dd><Coins copper={read.data.median7d} /></dd></div>
        <div><dt className="text-fg-2">30-day median</dt><dd><Coins copper={read.data.median30d} /></dd></div>
        <div><dt className="text-fg-2">Estimated sales per day</dt><dd>{salesText(read.data.salesPerDay)}{read.data.windowDays !== null && ` (${read.data.windowDays}-day window)`}</dd></div>
      </dl>
    </>}
  </AhledgerPanel>;
}
