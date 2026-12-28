import { CoinText } from "@/components/ui/Coins";
import { DataTable, type Column } from "@/components/ui";
import { phoneFacts } from "@/components/ui/phone-facts";
import type { BlizzardPrice, BlizzardRead } from "@/lib/blizzard-auctions";
import { BLIZZARD_HOUSES, blizzardMarketQuery, houseLabel, houseOrder } from "@/lib/blizzard-houses";
import { formatCopper } from "@kb/market";

const UTC = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });

/** "13 Nov 2026, 12:22 UTC". */
export function blizzardTime(iso: string): string {
  return `${UTC.format(new Date(iso))} UTC`;
}

/** Said above a house's prices when the newest read failed and the last complete one is shown instead. */
export function SavedPricesNote({ savedAt, market }: { savedAt: string | undefined; market?: string }) {
  return savedAt ? <p role="status" data-saved-copy className="mb-3 text-meta text-warning">
    The newest {market ? `${market} prices` : "prices"} could not be read. {market ? "The comparison uses the last ones we read" : "These are the last ones we read"}, <time dateTime={savedAt}>{blizzardTime(savedAt)}</time>{market ? ", only while they are recent enough" : ""}.
  </p> : null;
}

/**
 * The item's prices from Blizzard's API, with the time Blizzard published them. The heading names the oldest
 * snapshot shown, so "as of" holds for every row, and each row shows its own (a house's items and commodities are
 * published apart). A failed read says so, and is not shown as "no data yet". The page it sits on is ad-free.
 */
export function BlizzardAuctions({ read, itemId }: { read: BlizzardRead; itemId?: number }) {
  if (!read.ok) {
    return (
      <section aria-labelledby="item-blizzard-auctions" data-blizzard-auctions="unread" className="mt-6 mb-6 max-w-[640px]">
        <h2 id="item-blizzard-auctions" className="mb-1 text-control font-medium text-fg">Blizzard auction house data could not be read</h2>
        <p className="text-meta text-fg-2">The stored prices are out of reach right now. Try again in a few minutes.</p>
      </section>
    );
  }
  // US first, then EU; within a region by ruleset, then Alliance, Horde, Blackwater.
  const rows = [...read.rows].sort((a, b) => (a.region === b.region ? houseOrder(a.houseId) - houseOrder(b.houseId) : a.region === "us" ? -1 : 1));
  if (!rows.length) {
    return (
      <section aria-labelledby="item-blizzard-auctions" data-blizzard-auctions="empty" className="mt-6 mb-6 max-w-[640px]">
        <h2 id="item-blizzard-auctions" className="mb-1 text-control font-medium text-fg">No Blizzard auction house data for this item yet</h2>
        <p className="text-meta text-fg-2">No house listed it in the last snapshots Blizzard published, or none has been read yet.</p>
      </section>
    );
  }
  const asOf = rows.reduce((oldest, r) => (r.snapshotAt < oldest ? r.snapshotAt : oldest), rows[0].snapshotAt);
  const house = (r: BlizzardPrice) => itemId && BLIZZARD_HOUSES.has(r.houseId)
    ? <a className="underline underline-offset-4" href={`/blizzard-auctions/${itemId}?${blizzardMarketQuery({ region: r.region, house: r.houseId })}`}>{houseLabel(r.houseId, r.houseName)}</a>
    : houseLabel(r.houseId, r.houseName);
  const columns: Column<BlizzardPrice>[] = [
    // On a phone the region alone names no row, so the house joins it there.
    { key: "region", header: "Region", cell: (r) => <>{r.region.toUpperCase()}<span className="sm:hidden"> · {house(r)}</span></> },
    { key: "house", header: "Auction house", nowrap: true, cell: house },
    { key: "min", header: "Lowest buyout", numeric: true, cell: (r) => <CoinText text={formatCopper(r.minUnit)} /> },
    { key: "typical", header: "Typical", numeric: true, cell: (r) => <CoinText text={formatCopper(r.typicalUnit)} /> },
    { key: "quantity", header: "Listed", numeric: true, cell: (r) => r.quantity.toLocaleString("en-US") },
    { key: "asOf", header: "As of", nowrap: true, cell: (r) => <time dateTime={r.snapshotAt}>{blizzardTime(r.snapshotAt)}</time> },
  ];
  return (
    <section aria-labelledby="item-blizzard-auctions" data-blizzard-auctions="rows" className="mt-6 mb-6 max-w-[760px]">
      <h2 id="item-blizzard-auctions" className="mb-1 text-control font-medium text-fg">
        Blizzard auction house data, as of <time dateTime={asOf}>{blizzardTime(asOf)}</time>
      </h2>
      <p className="mb-2 text-meta text-fg-2">
        Unit buyout prices on each house when Blizzard last published it: the lowest, and the typical (the median unit
        by quantity). Kept apart from the prices players&apos; scans report.
      </p>
      <DataTable dense caption="Blizzard auction house prices" columns={columns} rows={rows} rowKey={(r) => `${r.region}:${r.houseId}:${r.snapshotAt}`} meta={phoneFacts(columns, ["house"])} />
    </section>
  );
}
