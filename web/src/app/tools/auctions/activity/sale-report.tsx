"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import DocsIcon from "@/components/docs/DocsIcon";
import Coins from "@/components/ui/Coins";
import Segmented from "@/components/ui/Segmented";
import { readSaleLedger, SALE_CYCLES, saleCycles, type SaleCycle, type SaleLedger } from "@/lib/sale-cycles";
import { utcStamp } from "@/lib/time";

const MAX_FILE_BYTES = 20_000_000;
export const hourLabel = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;
/** Rows shown before "Show all". */
const TOP = 10;
const CYCLES = SALE_CYCLES.map(([value, label]) => ({
  value,
  // A phone has no room for the whole label beside the other two; a screen reader still gets it.
  label: value === "week" ? <span>Since <span className="max-sm:sr-only">weekly </span>reset</span> : label,
}));
const CARD = "rounded-card border border-line bg-panel p-4";
const seconds = () => Math.floor(Date.now() / 1000);

/**
 * The player's own sales, read in this tab, beside `children` (Market timing). The page's columns live here because a
 * file that is read moves everything but `children`, which keep their place so nothing typed there is lost.
 */
export default function SaleReport({ initialName, children }: { initialName?: string; children?: ReactNode }) {
  const [ledger, setLedger] = useState<SaleLedger | null>(null);
  const [error, setError] = useState("");
  const [cycle, setCycle] = useState<SaleCycle>("day");
  const [item, setItem] = useState(initialName ?? "");
  const [now, setNow] = useState(seconds);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [all, setAll] = useState(false);
  const sequence = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!ledger) return;
    const timer = window.setInterval(() => setNow(seconds()), 30_000);
    return () => window.clearInterval(timer);
  }, [ledger]);
  const names = useMemo(() => [...new Set([...(initialName ? [initialName] : []), ...(ledger?.sales.map(row => row.itemName) ?? [])])].sort(), [ledger, initialName]);
  const report = useMemo(() => ledger && saleCycles(ledger, now), [ledger, now]);
  const timing = useMemo(() => ledger && saleCycles(ledger, now, item || undefined), [ledger, now, item]);

  async function read(file: File) {
    const reading = ++sequence.current;
    setLedger(null);
    setError("");
    if (file.size > MAX_FILE_BYTES) {
      setLoading(false);
      setError("Choose an Everloot.lua file up to 20 MB.");
      return;
    }
    setLoading(true);
    try {
      const parsed = readSaleLedger((await file.text()).replace(/^\uFEFF/, ""));
      if (reading !== sequence.current) return;
      setNow(seconds());
      setItem(initialName ?? "");
      setAll(false);
      setLedger(parsed);
    } catch {
      if (reading === sequence.current) setError("This file could not be read. Choose Everloot.lua from your account's SavedVariables folder.");
    } finally {
      if (reading === sequence.current) setLoading(false);
    }
  }

  const ranked = report?.rank[cycle] ?? [];
  // The product a recipe or item page sent the player here for is listed wherever it ranks, whatever hours are chosen.
  const rows = all ? ranked : ranked.filter((row, i) => i < TOP || row.itemName === initialName);
  const start = report?.start[cycle];
  const peak = timing?.peak;
  const maxNotices = Math.max(1, ...(timing?.hours.map(row => row.notices) ?? []));
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      {/* The whole card takes a dropped file, before and after one is read. */}
      <section data-drop-zone aria-labelledby="sales-title"
        onDragOver={event => { event.preventDefault(); if (event.dataTransfer.types.includes("Files")) setDragging(true); }}
        onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
        onDrop={event => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file) void read(file); }}
        className={`min-w-0 ${CARD} ${ledger ? `lg:col-span-3 ${dragging ? "outline outline-2 outline-accent" : ""}` : "space-y-4 lg:col-span-2"}`}>
        <h2 id="sales-title" className={ledger ? "sr-only" : "text-lg font-semibold"}>Your auction sales</h2>
        <div className={ledger ? "flex flex-wrap items-center justify-between gap-x-4 gap-y-3" : "space-y-4"}>
          <div aria-busy={loading}
            className={ledger ? "order-last" : `rounded-card border bg-canvas px-4 py-6 text-center sm:py-8 ${dragging ? "border-accent" : "border-dashed border-edge"}`}>
            {!ledger && <>
              <span className="mx-auto inline-flex size-12 items-center justify-center rounded-control border border-line bg-panel text-accent">
                <DocsIcon name="upload" className="size-6" />
              </span>
              <p className="mt-3 text-lg font-semibold text-fg">Drop your Everloot.lua here to see your sales</p>
              <p id="sales-file" className="mx-auto mt-1 max-w-prose text-meta text-fg-2">Log out or type <code>/reload</code> in game first, so the addon saves its newest sales. The file is in your WoW folder, under <code className="[overflow-wrap:anywhere]">WTF/Account/&lt;account&gt;/SavedVariables</code>.</p>
            </>}
            <div className={`flex flex-wrap gap-2 ${ledger ? "" : "mt-4 justify-center"}`}>
              <label className={`btn ${ledger ? "btn-sm max-sm:min-h-11" : "btn-primary"} cursor-pointer focus-within:ring-2 focus-within:ring-accent`}>{ledger ? "Choose another file" : "Choose Everloot.lua"}
                <input ref={picker} aria-label={ledger ? "Choose another file" : "Choose Everloot.lua"} aria-describedby={ledger ? undefined : "sales-file"} className="sr-only" type="file" accept=".lua" onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void read(file);
                }} />
              </label>
              {(ledger || loading) && <button type="button" className={`btn ${ledger ? "btn-sm max-sm:min-h-11" : ""}`} onClick={() => {
                sequence.current += 1;
                setLoading(false);
                setLedger(null);
                // This button goes away with the report; the keyboard stays where the next file is chosen.
                picker.current?.focus();
              }}>Clear report</button>}
            </div>
          </div>
          <p className="flex items-start gap-2 text-meta text-fg-2"><DocsIcon name="shield" className="mt-0.5" />The file is read in this tab and stays on your device.</p>
        </div>
        <p role="status" className={loading ? "" : "sr-only"}>{loading ? "Reading auction sales…" : ledger ? "Your sales are shown below." : ""}</p>
        {error && <p role="alert" className="text-warning">{error}</p>}
      </section>
      {report && <section className={`min-w-0 space-y-3 ${CARD} lg:col-span-2`} aria-labelledby="products-title">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 id="products-title" className="text-lg font-semibold">Your top-selling products</h3>
          <Segmented label="Sales cycle" value={cycle} onChange={value => { setCycle(value); setAll(false); }} options={CYCLES} />
        </div>
        {start == null ? <p className="text-sm text-fg-2">This file has no current weekly reset time. Open Everloot in game and reload before reading a fresh copy.</p> : <>
          <p className="text-sm text-fg-2">Payouts collected since {utcStamp(new Date(start * 1000).toISOString())}.</p>
          {initialName && ranked.length > 0 && !ranked.some(row => row.itemName === initialName) && <p className="text-sm text-fg-2">No confirmed auction payouts for {initialName} collected in this cycle.</p>}
          {rows.length ? <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-th text-muted"><th scope="col" className="py-2">Product</th>
              <th scope="col" className="px-2 text-right">Paid auctions</th><th scope="col" className="text-right">Net proceeds</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.itemName} className="border-b border-line last:border-b-0">
              <th scope="row" className="py-2.5 text-left font-normal [overflow-wrap:anywhere]">{row.itemName}</th>
              <td className="px-2 text-right tabular-nums">{row.sales}</td>
              <td className="whitespace-nowrap text-right"><Coins copper={row.total} /></td>
            </tr>)}</tbody>
          </table> : <p className="text-sm text-fg-2">No confirmed auction payouts collected in this cycle.</p>}
          {ranked.length > TOP && <button type="button" className="btn btn-sm max-sm:min-h-11" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? `Show the top ${TOP}` : `Show all ${ranked.length} products`}
          </button>}
        </>}
      </section>}
      <div className="grid min-w-0 gap-4">
        {timing && <section className={`min-w-0 space-y-3 ${CARD}`} aria-labelledby="peak-title">
          <h3 id="peak-title" className="text-lg font-semibold">Peak sale hours</h3>
          <label className="grid gap-1 text-sm">Product (by item name)
            <select className="ctl w-full" value={item} onChange={e => setItem(e.target.value)}>
              <option value="">All products</option>
              {names.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <p className="text-sm text-fg-2">{peak
            ? `${hourLabel(peak.hour)}–${hourLabel(peak.hour + 1)} UTC · ${peak.notices} sale notices across ${peak.days} days`
            : "A peak needs at least three sale notices in the same UTC hour across two days."}</p>
          {timing.hours.some(row => row.notices > 0) && <>
            <div aria-hidden="true" data-peak-chart>
              <div className="flex h-20 items-end gap-0.5 border-b border-line">
                {timing.hours.map(row => <span key={row.hour} className={`flex-1 rounded-t-sm ${row.hour === peak?.hour ? "bg-accent" : "bg-edge"}`} style={{ height: `${row.notices / maxNotices * 100}%` }} />)}
              </div>
              <div className="relative mt-1 h-4 font-mono text-th text-muted">
                {[0, 6, 12, 18].map(hour => <span key={hour} className="absolute" style={{ left: `${hour / 24 * 100}%` }}>{hourLabel(hour)}</span>)}
              </div>
            </div>
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm sm:min-h-0 [&::-webkit-details-marker]:hidden">Sale notices by hour (UTC)
                <span aria-hidden="true" className="font-mono text-muted transition-transform group-open:rotate-45">+</span>
              </summary>
              <ul className="mt-2 space-y-1 text-sm">
                {timing.hours.map(row => <li key={row.hour} className="flex items-center justify-between gap-3">
                  <span className="tabular-nums">{hourLabel(row.hour)}</span>
                  <span className="tabular-nums">{row.notices} <span className="sr-only">notices</span> · {row.days}d</span>
                </li>)}
              </ul>
            </details>
          </>}
          <p className="text-meta text-fg-2">Counts the sale notices Everloot saw during play over the last 28 days.</p>
        </section>}
        {children}
      </div>
    </div>
  );
}
