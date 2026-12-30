"use client";

import Link from "@/components/Link";
import Coins from "@/components/ui/Coins";
import { Badge, DataTable, SectionHeading, type Column } from "@/components/ui";
import { phoneFacts } from "@/components/ui/phone-facts";
import { salesText, type AhledgerPrice } from "@/lib/ahledger";
import { useAhledger } from "../auctions/AhledgerPanel";

export interface FarmItem {
  id: number;
  name: string;
  nameFromFiles: boolean;
  source: string;
  href: string;
  auction: number;
  stock: number;
  unit: number | null;
  day: string;
  change: number | null;
}

const MAX_DEMAND_AGE = 2 * 86400_000;
const LINK = "underline decoration-edge underline-offset-4 hover:decoration-fg";

export default function FarmItems({ items, market }: { items: FarmItem[]; market: string | null }) {
  const ids = items.map((item) => item.id).sort((a, b) => a - b).join(",");
  const read = useAhledger<AhledgerPrice[]>(market && ids ? `/api/ahledger/${market}?items=${ids}` : null, "prices");
  const now = Date.now();
  const rows = read.state === "ready" && Array.isArray(read.data) ? read.data : [];
  const byItem = new Map(rows.flatMap((row) => {
    const age = now - Date.parse(row.observedAt ?? "");
    return row.salesPerDay !== null && Number.isFinite(row.salesPerDay) && row.salesPerDay >= 0 && age >= 0 && age <= MAX_DEMAND_AGE
      ? [[row.itemId, row] as const] : [];
  }));
  const columns: Column<FarmItem>[] = [
    { key: "item", header: "Item", cell: (item) => <><Link href={`/database/items/${item.id}`} className={LINK}>{item.name}</Link>{item.nameFromFiles && <> <Badge tone="files" /></>}</> },
    { key: "source", header: "Best source shown", cell: (item) => <Link href={item.href} className={LINK}>{item.source}</Link> },
    { key: "value", header: "Potential auction / 100 windows", numeric: true, cell: (item) => <Coins copper={item.auction} /> },
    { key: "price", header: "Price per unit", numeric: true, cell: (item) => <><Coins copper={item.unit} /><time className="block text-meta text-muted" dateTime={item.day}>{item.day}</time></> },
    { key: "stock", header: "Listed units", numeric: true, cell: (item) => item.stock.toLocaleString("en-US") },
    { key: "trend", header: "1-day price change", numeric: true, cell: (item) => item.change === null ? "Unrecorded" : item.change.toLocaleString("en-US", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" }) },
    { key: "demand", header: "Estimated sold/day", numeric: true, cell: (item) => {
      const demand = byItem.get(item.id);
      return demand ? <>{salesText(demand.salesPerDay)}<time className="block text-meta text-muted" dateTime={demand.observedAt!}>{demand.observedAt!.slice(0, 10)}</time></> : "Demand unknown";
    } },
    { key: "days", header: "Days of stock", numeric: true, cell: (item) => {
      const row = byItem.get(item.id);
      return row && row.quantity != null && row.quantity >= 0 && row.salesPerDay! > 0
        ? (row.quantity / row.salesPerDay!).toLocaleString("en-US", { maximumFractionDigits: 1 }) : "Unrecorded";
    } },
  ];
  return <section aria-labelledby="farm-items" className="space-y-2 pt-3">
    <SectionHeading id="farm-items">Items to farm</SectionHeading>
    <p className="text-meta text-fg-2">Drops from the ranked mobs, sorted by potential auction value. Prices and listed units come from Everloot scans.</p>
    {market && read.state === "loading" && <p className="text-meta text-fg-2" role="status">Loading market demand…</p>}
    <DataTable dense columns={columns} rows={items} rowKey={(item) => String(item.id)} fromFiles={(item) => item.nameFromFiles} meta={phoneFacts(columns)} caption="Farming drops and auction demand" />
    {read.state === "ready" && <p className="text-meta text-fg-2">Sales estimates and days of stock use AH Ledger&apos;s US PvP Horde scans. <a className={LINK} href={read.credit.url} rel="noopener">Data from AH Ledger</a>.</p>}
    {market && read.state === "failed" && <p className="text-meta text-fg-2" role="status">Sales estimates are temporarily unavailable.</p>}
  </section>;
}
