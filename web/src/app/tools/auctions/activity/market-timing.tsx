"use client";

import { useEffect, useRef, useState } from "react";
import GameIcon from "@/components/game/GameIcon";
import { suggestUrl, type Suggestion } from "@/components/ui/SearchBar";
import { QUALITY_TEXT, qualityOf } from "@/components/ui/quality";
import { itemsParam, type AhledgerTiming } from "@/lib/ahledger";
import { AhledgerMarketPicker, AhledgerPanel, useAhledger, useAhledgerMarket } from "../AhledgerPanel";
import { hourLabel } from "./sale-report";

const windowLabel = (hour: number) => `${hourLabel(hour)}–${hourLabel(hour + 3)} UTC`;
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export default function MarketTiming({ initialItem, initialMarket }: { initialItem: number | null; initialMarket?: string }) {
  const [itemId, setItemId] = useState(initialItem);
  const [market, setMarket] = useAhledgerMarket(initialMarket);
  const read = useAhledger<AhledgerTiming>(market && itemId ? `/api/ahledger/${market}/timing?item=${itemId}` : null, "timing");
  const data = read.state === "ready" ? read.data : null;
  const [text, setText] = useState(initialItem === null ? "" : String(initialItem));
  const [found, setFound] = useState<{ q: string; rows: Suggestion[] } | "loading" | "failed" | null>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const show = (id: number, name?: string) => {
    if (name) setText(name);
    setFound(null);
    setItemId(id);
  };
  // A search still running belongs to the words it was sent with: once they change, neither its answer nor its picks apply.
  const edit = (value: string) => {
    asking.current?.abort();
    setFound(null);
    setText(value);
  };
  async function find(q: string) {
    asking.current?.abort();
    const ids = itemsParam(q);
    if (ids?.length === 1) return show(ids[0]);
    const ctrl = asking.current = new AbortController();
    setFound("loading");
    try {
      const res = await fetch(suggestUrl(q, "item"), { signal: ctrl.signal });
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json() as { results?: Suggestion[] };
      if (ctrl.signal.aborted) return;
      const rows = (body.results ?? []).filter(row => row.type === "item" && row.id !== undefined);
      // Two items can share a name, so only a single exact match is taken without asking.
      const exact = rows.filter(row => row.label.toLowerCase() === q.toLowerCase());
      if (exact.length === 1) show(exact[0].id!, exact[0].label);
      else setFound({ q, rows });
    } catch {
      if (!ctrl.signal.aborted) setFound("failed");
    }
  }
  return <>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      if (text.trim()) void find(text.trim());
    }}>
      <label className="grid min-w-0 flex-1 gap-1 text-sm sm:max-w-sm">Item name
        <input className="min-h-10 w-full min-w-0 rounded-control border border-line bg-canvas px-2" name="item" type="search" autoComplete="off"
          maxLength={100} placeholder="Linen Cloth" value={text} onChange={event => edit(event.target.value)} required aria-describedby="timing-privacy" />
      </label>
      <button className="btn" type="submit">Show timing</button>
    </form>
    <p id="timing-privacy" className="text-sm text-muted">A name you type is sent to Everloot’s item search. Your sales file still stays in this tab.</p>
    <div role="status" className="text-sm text-fg-2">
      {found === "loading" && "Finding the item…"}
      {found === "failed" && "Item names could not be searched right now. An item ID still works here."}
      {found && typeof found === "object" && (found.rows.length ? "Pick the item:" : `No item found for “${found.q}”.`)}
    </div>
    {found && typeof found === "object" && found.rows.length > 0 && <ul className="flex flex-wrap gap-2">
      {found.rows.map(row => <li key={row.id}>
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-control border border-line bg-canvas px-3 text-left text-sm hover:border-edge" onClick={() => show(row.id!, row.label)}>
          {row.icon && <GameIcon src={row.icon} />}
          <span className={typeof row.quality === "number" && row.quality <= 5 ? QUALITY_TEXT[qualityOf(row.quality)] : "text-fg"}>{row.label}</span>
          {found.rows.some(other => other !== row && other.label === row.label) && <span className="text-muted">Item {row.id}</span>}
        </button>
      </li>)}
    </ul>}
    {itemId && <AhledgerPanel title={data?.itemName ?? `Timing for item ${itemId}`} state={read.state} nofollowCredit
    credit={read.state === "ready" ? read.credit : undefined}
    controls={market && <AhledgerMarketPicker market={market} onChange={setMarket} />}>
    {data && <>
      <p className="text-sm text-fg-2">Three-hour windows from 28 days of asking prices. Sales volume and future prices can differ.</p>
      {data.asOf && <p className="text-sm text-fg-2">Latest market scan <time dateTime={data.asOf}>{new Date(data.asOf).toISOString().slice(0, 16).replace("T", " ")} UTC</time>.</p>}
      {data.buy !== null || data.sell !== null ? <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {data.buy !== null && <div><dt className="text-fg-2">Lower-price buying window</dt><dd>{windowLabel(data.buy)}</dd></div>}
        {data.sell !== null && <div><dt className="text-fg-2">Higher-price posting window</dt><dd>{windowLabel(data.sell)}</dd></div>}
        <div><dt className="text-fg-2">Coverage</dt><dd className="capitalize">{data.confidence}</dd></div>
      </dl> : <p className="text-sm text-fg-2">Too few scans for a reliable price window on this market.</p>}
      {data.hours.length > 0 && <details>
        <summary className="cursor-pointer text-sm">Listings by hour (UTC)</summary>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="border-b border-line text-left">
            <th scope="col">Hour</th><th scope="col">Average listings</th><th scope="col">Days scanned</th>
          </tr></thead>
          <tbody>{data.hours.map(row => <tr key={row.hour} className="border-b border-line">
            <th scope="row" className="text-left font-normal">{hourLabel(row.hour)}</th>
            <td>{count.format(row.listings)}</td><td>{row.days}</td>
          </tr>)}</tbody>
        </table>
      </details>}
    </>}
    </AhledgerPanel>}
  </>;
}
