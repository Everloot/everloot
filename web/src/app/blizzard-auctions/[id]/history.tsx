import { Card, DataTable, Disclosure, type Column } from "@/components/ui";
import type { BlizzardBrowseRead, BlizzardHistoryPrice } from "@/lib/blizzard-auctions";
import { houseLabel, houseOrder, type BlizzardMarket } from "@/lib/blizzard-houses";
import { shortDay, utcDay, utcStamp } from "@/lib/time";
import { HistoryChart, type HistoryPoint } from "@/app/tools/auctions/HistoryChart";
import { HouseName } from "./house-name";
import { phoneFold, priceColumns } from "./price-columns";

type Row = BlizzardHistoryPrice;
type Read = BlizzardBrowseRead<Row>;

const RECENT = 9;
const KIND = { items: "Items", commodities: "Commodities" } as const;
const NOTE = "Each day is a UTC day and shows its newest listing. Days without a stored listing are left out.";

const DAY_COLUMN: Column<Row> = { key: "day", header: "Day", nowrap: true, cell: (r) => <time dateTime={r.day}>{utcDay(r.day)}</time> };
/** The year is in the full list and in the time's own value; beside the chart the width goes to the prices. */
const RECENT_COLUMNS: Column<Row>[] = [{ ...DAY_COLUMN, cell: (r) => <time dateTime={r.day}>{shortDay(r.day)}</time> }, ...priceColumns<Row>()];
const ALL_COLUMNS: Column<Row>[] = [DAY_COLUMN, ...priceColumns<Row>(), { key: "asOf", header: "As of", nowrap: true, cell: (r) => <time dateTime={r.snapshotAt}>{utcStamp(r.snapshotAt)}</time> }];

function DayTable({ caption, columns, rows }: { caption: string; columns: Column<Row>[]; rows: Row[] }) {
  return <DataTable caption={caption} columns={columns} rows={rows} rowKey={(r) => r.day} {...phoneFold(columns, rows)} />;
}

/** Newest day first, one list per Blizzard document: an item sold both ways has two prices on one day. */
function byKind(rows: Row[]): { kind: Row["kind"]; rows: Row[] }[] {
  const sorted = [...rows].sort((a, b) => b.day.localeCompare(a.day));
  return (["items", "commodities"] as const).map((kind) => ({ kind, rows: sorted.filter((r) => r.kind === kind) })).filter((group) => group.rows.length);
}

/** Every calendar day from the first to the last, so a day without a listing is a gap in the line. Takes newest first. */
function points(rows: Row[]): HistoryPoint[] {
  const days = new Map(rows.map((r) => [r.day, r]));
  const out: HistoryPoint[] = [];
  for (let at = Date.parse(rows.at(-1)!.day); at <= Date.parse(rows[0].day); at += 86_400_000) {
    const t = new Date(at).toISOString(), row = days.get(t.slice(0, 10));
    out.push({ t, min: row?.minUnit ?? null, median: row?.typicalUnit ?? null, p25: null, p75: null });
  }
  return out;
}

const Message = ({ children }: { children: string }) => <section className="mt-6"><h2 className="text-control font-medium text-fg">Last 30 days</h2><p role="status">{children}</p></section>;
const unread = (read: Extract<Read, { ok: false }>) => read.reason === "unavailable" ? "Blizzard auction house history is not available yet." : "Blizzard auction house history could not be read. Try again in a few minutes.";

/** One house's last 30 days: the chart, its newest days beside it, and every stored day behind "Show all". */
export function MarketHistory({ read, market }: { read: Read; market: BlizzardMarket }) {
  if (!read.ok) return <Message>{unread(read)}</Message>;
  const today = new Date().toISOString().slice(0, 10);
  const label = houseLabel(market.house, ""), scope = `${market.region.toUpperCase()} · ${label}`;
  const groups = byKind(read.rows.filter((r) => r.region === market.region && r.houseId === market.house));
  if (!groups.length) return <Message>{`No Blizzard auction house history for this item in ${scope} yet.`}</Message>;
  return <>{groups.map(({ kind, rows }) => {
    const named = groups.length > 1 ? `, ${KIND[kind]}` : "";
    return <section key={kind} data-market-history={kind} aria-labelledby={`history-${kind}`} className="mt-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(33%,max-content)]">
        <Card padding="sm">
          <HistoryChart series={points(rows)} until={today} heading={<>
            <h2 id={`history-${kind}`} className="text-base font-semibold text-fg">Last 30 days{named}</h2>
            <p className="text-meta text-fg-2">{market.region.toUpperCase()} · <HouseName id={market.house} /></p>
          </>} />
        </Card>
        <DayTable caption={`Newest days, ${scope}${named}`} columns={RECENT_COLUMNS} rows={rows.slice(0, RECENT)} />
      </div>
      <div className="mt-4">
        <Disclosure wide summary={rows.length > RECENT ? `Show all ${rows.length} days` : "Show when each day was read"}>
          <p className="text-meta">{NOTE}</p>
          <DayTable caption={`Every stored day, ${scope}${named}`} columns={ALL_COLUMNS} rows={rows} />
        </Disclosure>
      </div>
    </section>;
  })}</>;
}

/** Without a chosen house: every house's stored days, each list closed until asked for. */
export function BlizzardHistory({ read }: { read: Read }) {
  if (!read.ok) return <Message>{unread(read)}</Message>;
  const houses = new Map<string, Row[]>();
  for (const row of [...read.rows].sort((a, b) => b.region.localeCompare(a.region) || houseOrder(a.houseId) - houseOrder(b.houseId))) {
    const key = `${row.region}:${row.houseId}`;
    houses.set(key, [...(houses.get(key) ?? []), row]);
  }
  if (!houses.size) return <Message>No Blizzard auction house history for this item yet.</Message>;
  return <section className="mt-8">
    <h2 className="text-title-sm text-fg">Last 30 days, house by house</h2>
    <p className="mb-3 mt-1 text-meta text-fg-2">{NOTE}</p>
    {[...houses].map(([key, rows]) => {
      const scope = `${rows[0].region.toUpperCase()} · ${houseLabel(rows[0].houseId, rows[0].houseName)}`;
      const groups = byKind(rows);
      return <Disclosure key={key} wide summary={scope}>
        {groups.map((group) => {
          const named = groups.length > 1 ? `, ${KIND[group.kind]}` : "";
          return <div key={group.kind} className="space-y-2">
            {named && <h4 className="text-control text-fg">{KIND[group.kind]}</h4>}
            <DayTable caption={`Every stored day, ${scope}${named}`} columns={ALL_COLUMNS} rows={group.rows} />
          </div>;
        })}
      </Disclosure>;
    })}
  </section>;
}
