import { Suspense } from "react";
import { CoinText } from "@/components/ui/Coins";
import { DataTable, type Column } from "@/components/ui";
import { crossRealmHref, money, percent } from "@/lib/auction-house";
import { reportRegion, reportRuleset, type AuctionReport, type ReportGood } from "@/lib/auction-report";
import { realmChoice, realmLabel } from "@/lib/realms";
import type { ItemTip } from "../art";
import { ItemLink } from "../parts";

/** The icons and tooltips of a report's goods. */
export type ReportArt = { tips: Map<number, ItemTip>; icons: Map<number, string> };
const NO_ART: ReportArt = { tips: new Map(), icons: new Map() };
const n = (v: number) => v.toLocaleString("en-US");

/** Every item a report names, each once: what its icons are read for. */
export const reportItemIds = (r: AuctionReport) => [...new Set([...r.risers, ...r.fallers, ...r.mostListed, ...r.spreads].map((g) => g.itemId))];

const listed = (r: AuctionReport) => [...r.risers, ...r.fallers, ...r.mostListed];

/** The recorded names of the realms a report's lists cover: what a short label is told apart from. */
export const reportRealms = (r: AuctionReport) => [...new Set(listed(r).map((g) => g.realm))];

/**
 * Where a good was listed, each fact once: "Forever US PvP · Horde", as that realm's name already says US and PvP.
 * Two of the report's `realms` with one short label are told apart: "US · Realm 4 PvP (US1) · Horde".
 */
export function reportPlace(g: Pick<ReportGood, "region" | "ruleset" | "realm" | "house">, realms: readonly string[]): string {
  const said = new Set(realmLabel(g.realm).split(" "));
  return [...[reportRegion(g.region), reportRuleset(g.ruleset)].filter((part) => !said.has(part)), realmChoice(g.realm, realms), g.house].join(" · ");
}

/** The one place every listed good shares, or null when the report covers more than one: its lists do, or it compares two houses. */
export function sharedPlace(r: AuctionReport): string | null {
  if (r.spreads.length) return null;
  const goods = listed(r);
  // Compared as recorded, not as shown: two realms can share a short label.
  return new Set(goods.map((g) => `${g.realm}|${g.house}`)).size === 1 ? reportPlace(goods[0]!, reportRealms(r)) : null;
}

/**
 * The previous day's price a move was worked out from. The report keeps the new price and the change, not the old price.
 * `exact` only when that whole number of copper, and neither one beside it, gives the stored change: after a drop to
 * almost nothing the change is too coarse to tell neighbouring prices apart.
 */
export function oldPrice({ copper, change }: Pick<ReportGood, "copper" | "change">): { copper: number; exact: boolean } | null {
  if (change === null || change <= -1) return null;
  const old = Math.round(copper / (1 + change));
  const gives = (from: number) => from > 0 && copper / from - 1 === change;
  return { copper: old, exact: gives(old) && !gives(old - 1) && !gives(old + 1) };
}

function OldPrice({ good }: { good: ReportGood }) {
  const old = oldPrice(good);
  return <>{old && !old.exact && "about "}<CoinText text={money(old?.copper ?? null)} /></>;
}

/** Days the movers leave out can still be in the most-listed goods: their price says why it is weak. */
const weak = (g: ReportGood) => (g.thin ? " (thin)" : g.outlier ? " (outlier)" : "");

/** A name from the game files; a good stored as "Item 123" has none, so it gets no icon beside it. */
const namesOf = (rows: readonly { itemId: number; name: string }[]) => new Map(rows.filter((g) => g.name !== `Item ${g.itemId}`).map((g) => [g.itemId, g.name]));

export function ReportItem({ good, art = NO_ART }: { good: { itemId: number; name: string }; art?: ReportArt }) {
  return <ItemLink id={good.itemId} href={crossRealmHref(good.itemId)} tip={art.tips.get(good.itemId)} icon={art.icons.get(good.itemId)} names={namesOf([good])} />;
}

/** `realms`: the report's realms when each row names its own, or null when they all share one place. */
type ListProps = { title: string; rows: ReportGood[]; moves: boolean; realms: readonly string[] | null; art?: ReportArt };

function Table({ title, rows, moves, realms, art }: ListProps) {
  const item: Column<ReportGood> = { key: "item", header: "Item", cell: (g) => <ReportItem good={g} art={art} /> };
  const where: Column<ReportGood>[] = realms ? [{ key: "place", header: "Realm and house", cell: (g) => reportPlace(g, realms) }] : [];
  const columns: Column<ReportGood>[] = moves ? [
    item, ...where,
    { key: "old", header: "Old price", numeric: true, cell: (g) => <OldPrice good={g} /> },
    { key: "new", header: "New price", numeric: true, cell: (g) => <CoinText text={money(g.copper)} /> },
    { key: "change", header: "Change", numeric: true, cell: (g) => percent(g.change!) },
  ] : [
    item, ...where,
    { key: "listings", header: "Listed auctions", numeric: true, cell: (g) => (g.listings === null ? "unrecorded" : n(g.listings)) },
    { key: "price", header: "Price", numeric: true, cell: (g) => <><CoinText text={money(g.copper)} />{weak(g)}</> },
  ];
  return (
    <DataTable
      dense
      stickyHeader={false}
      caption={title}
      columns={columns}
      rows={rows}
      rowKey={(g) => `${g.realm}|${g.house}|${g.itemId}`}
      meta={(g) => <>
        {moves
          ? <><OldPrice good={g} /> → <CoinText text={money(g.copper)} /> · {percent(g.change!)}</>
          : <>{g.listings === null ? "Listings unrecorded" : `${n(g.listings)} listed auctions`} · <CoinText text={money(g.copper)} />{weak(g)}</>}
        {realms && <> · {reportPlace(g, realms)}</>}
      </>}
    />
  );
}

async function WithArt({ art, children }: { art: Promise<ReportArt>; children: (art: ReportArt) => React.ReactNode }) {
  return children(await art);
}

/** Draws at once without icons, then again with them once they are read: a slow icon store never holds up the prices. */
export function Illustrated({ art, children }: { art?: Promise<ReportArt>; children: (art?: ReportArt) => React.ReactNode }) {
  return art ? <Suspense fallback={children()}><WithArt art={art}>{children}</WithArt></Suspense> : children();
}

/** One of the report's lists as a table, split by ruleset only when it covers more than one. */
export function ReportGoods({ title, rows, moves, realms, art }: ListProps) {
  const rulesets = [...new Set(rows.map((g) => g.ruleset))];
  return rulesets.map((ruleset) => (
    <div key={ruleset}>
      {rulesets.length > 1 && <h3 className="mb-1 text-lg font-semibold">{reportRuleset(ruleset)}</h3>}
      <Table title={rulesets.length > 1 ? `${title}, ${reportRuleset(ruleset)}` : title} rows={rows.filter((g) => g.ruleset === ruleset)} moves={moves} realms={realms} art={art} />
    </div>
  ));
}
