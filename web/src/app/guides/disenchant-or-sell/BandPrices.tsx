"use client";

import Link from "@/components/Link";
import { CoinText } from "@/components/ui/Coins";
import { DataTable, type Column } from "@/components/ui";
import { formatCopper } from "@kb/market";

export interface GuideBand {
  id: number;
  label: string;
  materials: { id: number; name: string; result: string }[];
  afterCut: number | null;
}

export default function BandPrices({ bands, priced }: { bands: GuideBand[]; priced: boolean }) {
  const materials = (band: GuideBand) => (
    <ul className="space-y-1">
      {band.materials.map(({ id, name, result }) => (
        <li key={id} className="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
          <Link href={`/database/items/${id}`} prefetch={false} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">{name}</Link>
          <span className="text-fg-2">{result}</span>
        </li>
      ))}
    </ul>
  );
  const value = (band: GuideBand) => band.afterCut === null
    ? <span className="text-muted">Some materials have no price</span>
    : <CoinText text={formatCopper(band.afterCut)} />;
  const columns: Column<GuideBand>[] = [
    { key: "band", header: "Green gear band", cell: (band) => band.label },
    { key: "materials", header: "Recorded materials", cell: materials },
  ];
  if (priced) columns.push({ key: "value", header: "Average after cut", numeric: true, cell: value });

  return (
    <DataTable dense stickyHeader={false} caption="Disenchanting yields and values for green gear" columns={columns} rows={bands}
      rowKey={(band) => String(band.id)}
      meta={(band) => <>{materials(band)}{priced && <div>Average after cut: {value(band)}</div>}</>}
    />
  );
}
