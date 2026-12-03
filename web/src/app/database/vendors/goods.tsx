import Coins from "@/components/ui/Coins";
import EntityLink from "@/components/EntityLink";
import ItemTip from "@/components/game/ItemTip";
import { DataTable } from "@/components/ui";
import { qualityNamed } from "@/components/ui/quality";
import { stockLabel, type VendorOffer } from "@kb/world-pages";
import type { ComponentProps, ReactNode } from "react";

/**
 * One row per item. An item 3 installs agree on at two or more prices is shown at the highest, the one a player with
 * no discount pays, and the lower ones ride along as what players also saw: the data says only that both were seen,
 * so the note calls the discount likely, never which reputation gave it.
 */
export type GoodsRow = VendorOffer & { otherPrices: number[] };
export function goodsRows(offers: readonly VendorOffer[]): GoodsRow[] {
  const byItem = new Map<number, VendorOffer[]>();
  for (const o of offers) byItem.set(o.itemId, [...(byItem.get(o.itemId) ?? []), o]);
  return [...byItem.values()].map((list) => {
    const base = list.reduce((a, b) => (b.priceCopper > a.priceCopper ? b : a));
    return { ...base, otherPrices: list.filter((o) => o !== base).map((o) => o.priceCopper).sort((a, b) => b - a) };
  });
}

const otherPrices = (o: GoodsRow): ReactNode => o.otherPrices.length > 0 && (
  <span data-other-prices className="block text-meta text-muted">
    {"players also saw "}
    {o.otherPrices.map((c, i) => <span key={c}>{i > 0 && ", "}<Coins copper={c} /></span>)}
    {" (likely a reputation discount)"}
  </span>
);

const stock = (o: VendorOffer): ReactNode => o.limitedStock !== null ? <>stock <span className="font-mono tabular-nums">{o.limitedStock}</span></> : stockLabel(o);

export function VendorGoods({ title, offers, tips, items, evidence, compact = false }: {
  title: string; offers: VendorOffer[];
  tips: Map<number, NonNullable<ComponentProps<typeof ItemTip>["tip"]>>; items: Map<number, string>;
  evidence?: (offer: VendorOffer) => ReactNode;
  compact?: boolean;
}) {
  const rows = goodsRows(offers);
  const reports = new Map(rows.map((row) => [row.itemId, evidence?.(row)]));
  const repeated = new Map<string, number>();
  if (compact) for (const report of reports.values()) {
    if (typeof report === "string" && report) repeated.set(report, (repeated.get(report) ?? 0) + 1);
  }
  const [commonEvidence, reportCount] = [...repeated].sort((a, b) => b[1] - a[1]).find(([, count]) => count > 1) ?? [null, 0];
  const unlimited = (row: GoodsRow) => row.unlimited && row.limitedStock === null;
  const unlimitedCount = compact ? rows.filter(unlimited).length : 0;
  const commonStock = unlimitedCount > 1;
  const rowStock = (row: GoodsRow) => commonStock && unlimited(row) ? null : stock(row);
  const rowEvidence = (row: GoodsRow) => commonEvidence && reports.get(row.itemId) === commonEvidence ? null : reports.get(row.itemId);
  return (
    <>
    {(commonStock || commonEvidence) && <p className="py-1 text-meta text-muted">
      {commonStock && (unlimitedCount === rows.length ? "All listed stock is unlimited." : "Stock is unlimited unless noted.")}
      {commonStock && commonEvidence && " "}
      {commonEvidence && (reportCount === rows.length ? commonEvidence : `Unless noted: ${commonEvidence}`)}
    </p>}
    <DataTable
      dense
      caption={`What ${title} sells`}
      columns={[
        { key: "item", header: "Item", cell: (o: GoodsRow) => <ItemTip tip={tips.get(o.itemId)}><EntityLink kind="item" id={o.itemId} name={items.get(o.itemId) ?? tips.get(o.itemId)?.name} quality={qualityNamed(tips.get(o.itemId)?.quality)} /></ItemTip> },
        // As the vendor window prints a price: a zero coin is left out ("1s", not "1s 0c").
        { key: "price", header: "Price", numeric: true, cell: (o: GoodsRow) => <><Coins copper={o.priceCopper} />{otherPrices(o)}</> },
        // Words in the text face; only a stock count is a figure.
        ...(!(commonStock && unlimitedCount === rows.length) ? [{ key: "stock", header: "Stock", nowrap: true, cell: rowStock }] : []),
        ...(evidence ? reportCount === rows.length ? [] : [{ key: "reported", header: "Reported", cell: rowEvidence }] : [
          { key: "installs", header: "Installs", numeric: true, cell: (o: GoodsRow) => o.reporters },
        ]),
      ]}
      // On a phone the item carries the row: price, stock and the evidence fold into its second line, so the evidence
      // column never squeezes to one word a line.
      meta={(o) => {
        const stockNote = rowStock(o);
        const report = evidence ? rowEvidence(o) : `${o.reporters} installs`;
        return <><Coins copper={o.priceCopper} />{stockNote && <> · {stockNote}</>}{report && <> · {report}</>}{otherPrices(o)}</>;
      }}
      rows={rows}
      rowKey={(o) => `${o.itemId}-${o.priceCopper}`}
    />
    </>
  );
}
