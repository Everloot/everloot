import type { Column } from "@/components/ui";
import { CoinText } from "@/components/ui/Coins";
import { phoneFacts } from "@/components/ui/phone-facts";
import { formatCopper } from "@kb/market";

type Priced = { minUnit: number; typicalUnit: number };

/** The two price columns every table here has. A phone reads "Lowest" on screen and the whole words aloud. */
export function priceColumns<Row extends Priced>(): Column<Row>[] {
  return [
    { key: "min", header: <>Lowest<span className="max-sm:sr-only"> buyout</span></>, numeric: true, cell: (r) => <CoinText text={formatCopper(r.minUnit)} /> },
    { key: "typical", header: "Typical", numeric: true, cell: (r) => <CoinText text={formatCopper(r.typicalUnit)} /> },
  ];
}

/** A phone keeps both prices as columns while none reaches a gold; longer ones go under the name with the other facts. */
export function phoneFold<Row extends Priced>(columns: Column<Row>[], rows: readonly Row[]) {
  const narrow = rows.every((r) => r.minUnit < 10_000 && r.typicalUnit < 10_000);
  return narrow ? { foldFrom: 3, meta: columns.length > 3 ? phoneFacts(columns, ["min", "typical"]) : undefined } : { meta: phoneFacts(columns) };
}
