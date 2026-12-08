import Coins from "@/components/ui/Coins";
import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { pageMetadata } from "@/lib/seo";
import { MARKET_RULE } from "@kb/market";
import { uploadStore } from "@/lib/upload-store";
import { keepBrieflyIf } from "@/lib/degraded-render";
import EdgeDegraded from "@/components/EdgeDegraded";
import { marketDatasetJsonLd } from "@/lib/jsonld";
import JsonLd from "@/components/JsonLd";
import GameIcon from "@/components/game/GameIcon";
import { trailFor } from "@/lib/breadcrumbs";
import { auctionActivityHref } from "@/lib/auction-activity-link";
import { Card, Container, Disclosure, EmptyState, PageHeader, SectionHeading } from "@/components/ui";
import {
  AH_PATH, crossRealmHref, indexable, itemIdParam, itemLabel, itemRows, scanDayText, type MarketRow,
} from "@/lib/auction-house";
import { auctionNames, itemArt } from "../../art";
import { Contribute, Facts, PriceFacts, RealmPrices, ScansPaused, UnnamedReason, count, itemQuality } from "../../parts";
import AhledgerPrices from "../../AhledgerPrices";
import AhledgerHistory from "../../AhledgerHistory";
import { ahledgerRegionMarkets } from "@/lib/ahledger";
import { realmLabel } from "@/lib/realms";

type Props = { params: Promise<{ itemId: string }> };

export const revalidate = 300;
export async function generateStaticParams() {
  return [];
}

async function load(params: Props["params"]) {
  const raw = (await params).itemId;
  const itemId = itemIdParam(raw);
  if (!itemId || String(itemId) !== raw) notFound();
  const now = new Date();
  const market = await uploadStore.loadMarket();
  const rows = market.state ? itemRows(market.state, now, itemId) : [];
  const { tips } = await itemArt(rows.length ? [itemId] : []);
  const names = await auctionNames([itemId], tips);
  return { itemId, now, market, rows, tip: tips.get(itemId), names, label: itemLabel(itemId, names) };
}

const realmCount = (rows: MarketRow[]) => new Set(rows.map((r) => r.realm.key)).size;
const where = (r: MarketRow | null) => (r ? `${realmLabel(r.realm.name)}, ${r.house}` : undefined);

/** The row with the lowest or highest market value; rows without one are skipped. */
function extreme(rows: MarketRow[], pick: (a: number, b: number) => boolean): MarketRow | null {
  let best: MarketRow | null = null;
  for (const r of rows) if (r.value.market !== null && (!best || pick(r.value.market, best.value.market!))) best = r;
  return best;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { itemId, rows, label } = await load(props.params);
  const description = rows.length
    ? `${label} auction prices on ${count(realmCount(rows), "realm")} in WoW: Forever, each auction house apart: market value, minimum buyout and units listed side by side, from player scans.`
    : `No public auction price for ${label} in WoW: Forever yet. A price shows once 3 reporters scan the item on a realm; scans come from the Everloot addon.`;
  return {
    ...pageMetadata({ title: `WoW Forever ${label} Auction Prices`, description, path: crossRealmHref(itemId) }),
    robots: { index: rows.some((r) => indexable(r.value)), follow: true },
  };
}

export default async function CrossRealmItemPage(props: Props) {
  const { itemId, now, market, rows, tip, names, label } = await load(props.params);
  const state = market.state;
  // A rollup that could not be read is kept seconds, not five minutes.
  const degraded = await keepBrieflyIf(state === null);
  const path = crossRealmHref(itemId);
  const low = extreme(rows, (a, b) => a < b);
  const high = extreme(rows, (a, b) => a > b);
  const days = rows.flatMap((r) => r.points.map((p) => p.day)).sort();

  return (
    <Container>
      <EdgeDegraded when={degraded} />
      {rows.length > 0 && (
        <JsonLd data={marketDatasetJsonLd({
          name: `${label} auction prices across realms`,
          description: `Public auction house prices for ${label} in each auction house of every WoW: Forever realm with a public day (3 reporters, or Everloot's own scans): market value, minimum buyout, historical value and units listed.`,
          path,
          apiPath: "/api/market/prices",
          from: days[0]!,
          to: days.at(-1)!,
          dataAsOf: market.dataAsOf,
        })} />
      )}
      <PageHeader
        trail={[...trailFor(AH_PATH)!, { name: label, path }]}
        icon={tip?.icon ? <GameIcon src={tip.icon} size={40} /> : undefined}
        title={label}
        quality={itemQuality(itemId, tip, names.has(itemId)) ?? undefined}
        lede="Auction House prices on every realm with public scans, each auction house apart."
        meta={rows.length > 0 && <Facts items={[count(realmCount(rows), "realm"), `Newest scan ${scanDayText(days.at(-1)!)}`]} />}
        actions={<Link href={`/database/items/${itemId}`} className="btn">Item details</Link>}
      />

      <div className="space-y-10">
        <UnnamedReason id={itemId} names={names} />
        <ScansPaused state={state} now={now} />

        {!state && (
          <Card><p className="text-fg-2" role="status">Market values are unavailable right now. They are unrecorded, not zero.</p></Card>
        )}

        {state && rows.length === 0 && (
          <EmptyState message={`No price for ${label} yet: it needs scans from 3 players on one realm.`} />
        )}

        {rows.length > 0 && (
          <>
            <PriceFacts facts={[
              { label: "Realms", value: realmCount(rows).toLocaleString("en-US"), note: "With a public price" },
              { label: "Lowest market value", value: low ? <Coins copper={low.value.market} /> : "unrecorded", note: where(low) },
              { label: "Highest market value", value: high ? <Coins copper={high.value.market} /> : "unrecorded", note: where(high) },
              { label: "Units listed", value: rows.reduce((n, r) => n + r.value.quantity, 0).toLocaleString("en-US"), note: "Newest day in each house" },
            ]} />
            <section aria-labelledby="ah-realm-prices">
              <SectionHeading id="ah-realm-prices">By realm</SectionHeading>
              <RealmPrices rows={rows} caption={`${label} by realm and auction house`} empty="No realm has a public price for this item yet." />
            </section>
          </>
        )}

        <AhledgerPrices itemId={itemId} regions={[{ label: "US", markets: ahledgerRegionMarkets("us") }, { label: "EU", markets: ahledgerRegionMarkets("eu") }]} />
        <AhledgerHistory itemId={itemId} />
        <a className="btn" href={auctionActivityHref(itemId, names.get(itemId))}>Auction activity for this item</a>

        <Contribute />

        <Disclosure summary="How are market values made?">
          <p>{MARKET_RULE}</p>
        </Disclosure>
      </div>

    </Container>
  );
}
