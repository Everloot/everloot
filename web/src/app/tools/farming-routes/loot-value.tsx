import type { ReactNode } from "react";
import Link from "@/components/Link";
import Coins from "@/components/ui/Coins";
import { DataTable, SectionHeading, type Column } from "@/components/ui";
import { phoneFacts } from "@/components/ui/phone-facts";
import type { FarmMarket } from "@/lib/farm-market";
import { MAX_FARM_PRICE_AGE_DAYS, type farmValue } from "@/lib/farm-value";

export type FarmValue = NonNullable<ReturnType<typeof farmValue>>;
type Item = FarmValue["items"][number];

export function FarmMarketSelect({ markets, selected }: { markets: FarmMarket[]; selected: FarmMarket | null }) {
  return markets.length > 0 && <label className="grid gap-1 text-meta text-fg-2">
    Auction house
    <select name="market" defaultValue={selected?.key ?? ""} className="ctl min-w-0 border border-edge bg-panel px-3 text-fg" required>
      {!selected && <option value="">Choose a market</option>}
      {markets.map((market) => <option key={market.key} value={market.key}>{market.label}</option>)}
    </select>
  </label>;
}

export function LootValueMethod() {
  return <p className="text-meta text-fg-2">
    Values use 100 recorded loot windows. Unobserved kills are outside the sample. Potential value includes looted coin
    and the better of vendor value or quoted auction value after the house cut for each item. Auction sales and deposits can
    change the return. Vendor prices are unconfirmed values from the game files. Quotes over {MAX_FARM_PRICE_AGE_DAYS} calendar days old and thin listings are left out. <Link href="/methodology" className="underline">How we count</Link>
  </p>;
}

export function NpcLootValue({ value, windows, reporters, markets, market, item, filters }: {
  value: FarmValue | null; windows: number; reporters: number; markets: FarmMarket[]; market: FarmMarket | null;
  item: (id: number) => ReactNode; filters: { sort?: string; drops?: string };
}) {
  const columns: Column<Item>[] = [
    { key: "item", header: "Drop", cell: (row) => item(row.itemId) },
    { key: "units", header: "Units per 100 windows", numeric: true, cell: (row) => row.units.toLocaleString("en-US", { maximumFractionDigits: 1 }) },
    { key: "vendor", header: "Vendor value", numeric: true, cell: (row) => <Coins copper={row.vendor} /> },
    { key: "auction", header: "Potential auction value", numeric: true, cell: (row) => <Coins copper={row.auction} /> },
    { key: "quote", header: "Quote date", cell: (row) => row.quote ? <><time dateTime={row.quote.day}>{row.quote.day}</time><span className="block text-muted">{row.quoteStatus || `${row.quote.reporters} price reporters`}</span></> : row.quoteStatus },
  ];
  return <section aria-labelledby="npc-loot-value" className="space-y-3 py-4">
    <SectionHeading id="npc-loot-value">Estimated loot value</SectionHeading>
    {markets.length > 0 && <form action="#drops" className="flex flex-wrap items-end gap-2">
      <FarmMarketSelect markets={markets} selected={market} />
      {Object.entries(filters).map(([name, value]) => value && <input key={name} type="hidden" name={name} value={value} />)}
      <button className="btn btn-sm" type="submit">Update market</button>
    </form>}
    {value && <>
      <p className="text-meta text-fg-2">{windows} recorded loot windows · {reporters} loot reporters{market && ` · ${market.label}`}</p>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-cell">
        <div><dt className="text-muted">Looted coin</dt><dd><Coins copper={value.coin} /></dd></div>
        <div><dt className="text-muted">Coin + known vendor value</dt><dd><Coins copper={value.vendor} /></dd></div>
        <div><dt className="text-muted">Potential value per 100 windows</dt><dd><Coins copper={value.potential} /></dd></div>
      </dl>
      <p className="text-meta text-fg-2">{value.quoted} of {value.items.length} drops have usable quotes. {value.unvalued > 0 && `${value.unvalued} drops have no usable value.`}</p>
      <DataTable dense columns={columns} rows={value.items.slice(0, 5)} rowKey={(row) => String(row.itemId)} meta={phoneFacts(columns)} caption="Highest value drops per 100 recorded loot windows" />
      <LootValueMethod />
    </>}
    {!market && <p className="text-meta text-fg-2">Choose an auction house with public prices to see its potential value.</p>}
  </section>;
}
