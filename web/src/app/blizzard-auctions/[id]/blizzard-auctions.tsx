import { Badge, DataTable, type Column } from "@/components/ui";
import type { BlizzardPrice, BlizzardRead } from "@/lib/blizzard-auctions";
import { BLIZZARD_HOUSES, blizzardMarketQuery, houseOrder, type BlizzardMarket } from "@/lib/blizzard-houses";
import { utcStamp } from "@/lib/time";
import { HouseName } from "./house-name";
import { phoneFold, priceColumns } from "./price-columns";

/** Said above a house's prices when the newest read failed and the last complete one is shown instead. */
export function SavedPricesNote({ savedAt, market }: { savedAt: string | undefined; market?: string }) {
  return savedAt ? <p role="status" data-saved-copy className="mb-3 text-meta text-warning">
    The newest {market ? `${market} prices` : "prices"} could not be read. {market ? "The comparison uses the last ones we read" : "These are the last ones we read"}, <time dateTime={savedAt}>{utcStamp(savedAt)}</time>{market ? ", only while they are recent enough" : ""}.
  </p> : null;
}

/** Blizzard publishes each house about hourly: past 3 hours a price is shown as old and compared with nothing. */
export const isOld = (snapshotAt: string) => Date.now() - Date.parse(snapshotAt) > 3 * 3_600_000;

/**
 * The lowest buyout among a region's recent prices, house against house: a house can publish an item twice, as an item
 * and as a commodity, and its own two prices are no comparison. Nobody is cheapest alone, or when every house asks the same.
 */
function cheapest(rows: BlizzardPrice[]): number | null {
  const houses = new Map<number, number>();
  for (const r of rows) if (!isOld(r.snapshotAt)) houses.set(r.houseId, Math.min(r.minUnit, houses.get(r.houseId) ?? Infinity));
  const least = Math.min(...houses.values());
  return [...houses.values()].some((price) => price > least) ? least : null;
}

/** The one quote a market page shows on top: a recent price before an old one, then the lowest buyout. */
export function marketQuote(rows: BlizzardPrice[], market: BlizzardMarket | null): BlizzardPrice | undefined {
  return rows.filter((r) => r.region === market?.region && r.houseId === market.house)
    .sort((a, b) => Number(isOld(a.snapshotAt)) - Number(isOld(b.snapshotAt)) || a.minUnit - b.minUnit)[0];
}

/**
 * The item's prices from Blizzard's API, one table per region (only the chosen house's region when there is one). Each
 * row shows when Blizzard published it: a house's items and commodities are published apart. A failed read says so, and
 * is not shown as "no data yet". The page it sits on is ad-free.
 */
export function BlizzardAuctions({ read, itemId, market = null }: { read: BlizzardRead; itemId?: number; market?: BlizzardMarket | null }) {
  if (!read.ok) {
    return (
      <section aria-labelledby="item-blizzard-auctions" data-blizzard-auctions="unread" className="mt-6 mb-6 max-w-[640px]">
        <h2 id="item-blizzard-auctions" className="mb-1 text-control font-medium text-fg">Blizzard auction house data could not be read</h2>
        <p className="text-meta text-fg-2">The stored prices are out of reach right now. Try again in a few minutes.</p>
      </section>
    );
  }
  if (!read.rows.length) {
    return (
      <section aria-labelledby="item-blizzard-auctions" data-blizzard-auctions="empty" className="mt-6 mb-6 max-w-[640px]">
        <h2 id="item-blizzard-auctions" className="mb-1 text-control font-medium text-fg">No Blizzard auction house data for this item yet</h2>
        <p className="text-meta text-fg-2">No house listed it in the last snapshots Blizzard published, or none has been read yet.</p>
      </section>
    );
  }
  return (
    <div data-blizzard-auctions="rows" className="mb-6 mt-8 space-y-8">
      {(["us", "eu"] as const).filter((region) => !market || market.region === region).map((region) => (
        <RegionHouses key={region} region={region} rows={read.rows.filter((r) => r.region === region)} itemId={itemId} market={market} />
      ))}
    </div>
  );
}

function RegionHouses({ region, rows, itemId, market }: { region: "us" | "eu"; rows: BlizzardPrice[]; itemId?: number; market: BlizzardMarket | null }) {
  const name = region.toUpperCase(), id = `blizzard-houses-${region}`;
  if (!rows.length) return <section aria-labelledby={id}><h2 id={id} className="text-title-sm text-fg">Every {name} house</h2><p className="mt-1 text-meta text-fg-2">No {name} house lists this item in Blizzard&apos;s newest data.</p></section>;
  // By ruleset, then Alliance, Horde, Blackwater.
  const sorted = [...rows].sort((a, b) => houseOrder(a.houseId) - houseOrder(b.houseId));
  const least = cheapest(rows), shown = marketQuote(rows, market);
  const isCheapest = (r: BlizzardPrice) => r.minUnit === least && !isOld(r.snapshotAt);
  const columns: Column<BlizzardPrice>[] = [
    { key: "house", header: "House", cell: (r) => (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {itemId && BLIZZARD_HOUSES.has(r.houseId)
          ? <a className="-my-3 py-3 underline decoration-edge underline-offset-4 hover:decoration-fg" href={`/blizzard-auctions/${itemId}?${blizzardMarketQuery({ region, house: r.houseId })}`}><HouseName id={r.houseId} name={r.houseName} /></a>
          : <span><HouseName id={r.houseId} name={r.houseName} /></span>}
        {r === shown && <Badge tone="neutral">Shown above</Badge>}
        {isCheapest(r) && <Badge tone="neutral">Cheapest</Badge>}
      </span>
    ) },
    ...priceColumns<BlizzardPrice>(),
    { key: "quantity", header: "Listed", numeric: true, cell: (r) => r.quantity.toLocaleString("en-US") },
    { key: "asOf", header: "As of", cell: (r) => <><time dateTime={r.snapshotAt}>{utcStamp(r.snapshotAt)}</time>{isOld(r.snapshotAt) && <span className="text-warning"> · Over 3 hours old</span>}</> },
  ];
  return (
    <section aria-labelledby={id} data-region={region}>
      <h2 id={id} className="text-title-sm text-fg">Every {name} house</h2>
      <p className="mb-3 mt-1 max-w-prose text-meta text-fg-2">
        Unit buyout prices when Blizzard last published each house. Typical is the median unit by quantity. A house that
        lists none is left out. These are kept apart from the prices players&apos; scans report.
      </p>
      <DataTable caption={`Blizzard auction house prices, ${name}`} columns={columns} rows={sorted} rowKey={(r) => `${r.houseId}:${rows.indexOf(r)}`} rowClass={(r) => (isCheapest(r) ? "bg-accent/10" : undefined)} {...phoneFold(columns, sorted)} />
    </section>
  );
}
