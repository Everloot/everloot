import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EntityIcon } from "@/components/game/EntityIcon";
import { Card, Container } from "@/components/ui";
import { CoinText } from "@/components/ui/Coins";
import { loadBlizzardPrices, loadBlizzardHistory } from "@/lib/blizzard-auctions";
import { blizzardMarket, blizzardMarketQuery } from "@/lib/blizzard-houses";
import { shownItemIcons } from "@/lib/item-icons";
import { shownItemName } from "@/lib/items";
import { loadShownNames } from "@/lib/shown-item-names";
import { formatCopper } from "@kb/market";
import { BlizzardAuctions, isOld } from "./blizzard-auctions";
import { BlizzardHistory, MarketHistory } from "./history";
import { MarketPicker } from "./market-picker";
import { utcStamp } from "@/lib/time";

/**
 * One item's Blizzard API auction prices (issue #1122), on a page of their own. Blizzard's Developer API Terms allow
 * no ads on a page showing their data, and AdSense loads on every other public page, the item page included
 * (app/layout.tsx). So this page is ad-free (data/ad-free-paths.json): it loads no ads or analytics, a move to it
 * from a page with ads loads a fresh document, and the item page only links here, reading nothing from Blizzard.
 *
 * Rendered on every request and kept by no shared cache (next.config.js, lib/cf-edge-cache.ts): a copy would
 * outlive the 30 days the data may be kept, or keep a failed read. Not for search: noindex, disallowed in
 * robots.txt and in no sitemap.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams?: Promise<{ region?: string | string[]; house?: string | string[] }> };

const TITLE = "Blizzard auction house data";
const validId = (id: string) => /^[1-9]\d{0,8}$/.test(id);
/** The item's shown name, as the heading uses it; "Item N" without one. */
const itemName = async (itemId: number) => {
  const { agreed, matched } = await loadShownNames();
  return shownItemName(itemId, agreed, matched?.names)?.name ?? `Item ${itemId}`;
};

/** The tab title names the item like the heading does; an id the page refuses keeps the plain title. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { id } = await props.params;
  return {
    title: validId(id) ? `${await itemName(Number(id))}: ${TITLE}` : TITLE,
    description: "An item's auction house prices from Blizzard's API, with the time Blizzard published them.",
    robots: { index: false, follow: false },
  };
}

/** The item's icon, read apart so slow asset files never hold back the prices. */
async function ItemIcon({ itemId }: { itemId: number }) {
  const { icons } = await shownItemIcons([itemId]);
  return <EntityIcon src={icons.get(itemId)} item />;
}

const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

export default async function BlizzardAuctionPage(props: Props) {
  const { id } = await props.params;
  if (!validId(id)) notFound();
  const itemId = Number(id);
  const [read, history, name, search] = await Promise.all([loadBlizzardPrices(itemId), loadBlizzardHistory(itemId), itemName(itemId), props.searchParams]);
  const market = blizzardMarket(search?.region, search?.house);
  const picked = market && read.ok ? read.rows.find((row) => row.region === market.region && row.houseId === market.house) : undefined;
  const browseHref = market ? `/blizzard-auctions?${blizzardMarketQuery(market)}` : "/blizzard-auctions";
  return (
    <Container>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <Suspense fallback={null}><ItemIcon itemId={itemId} /></Suspense>
            <h1 className="min-w-0 text-title-sm text-fg [overflow-wrap:anywhere] sm:text-title">{name}</h1>
          </div>
          <p className="mt-2 text-meta text-fg-2">Prices from Blizzard&apos;s auction house data.</p>
          <p className="flex flex-wrap gap-x-5 text-meta">
            {/* A plain link: the item page carries ads, so the move back loads its own document. */}
            <a href={`/database/items/${itemId}`} className={`inline-flex min-h-11 items-center sm:min-h-8 ${LINK}`}>See prices from players&apos; scans</a>
            <a href={browseHref} className={`inline-flex min-h-11 items-center sm:min-h-8 ${LINK}`}>Browse every item</a>
          </p>
        </div>
        <MarketPicker key={market ? blizzardMarketQuery(market) : ""} action={`/blizzard-auctions/${id}`} market={market} />
      </div>
      {market && <Card padding="sm" className="mt-5">
        {picked ? <dl data-market-facts className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div><dt className="text-meta text-fg-2">Lowest buyout</dt><dd className="font-mono text-title-sm text-fg"><CoinText text={formatCopper(picked.minUnit)} /></dd></div>
          <div><dt className="text-meta text-fg-2">Typical</dt><dd className="font-mono text-title-sm text-fg"><CoinText text={formatCopper(picked.typicalUnit)} /></dd></div>
          <div><dt className="text-meta text-fg-2">Units listed</dt><dd className="font-mono text-title-sm tabular-nums text-fg">{picked.quantity.toLocaleString("en-US")}</dd></div>
          <div className="max-sm:col-span-2"><dt className="text-meta text-fg-2">Updated</dt><dd className="text-fg"><time dateTime={picked.snapshotAt}>{utcStamp(picked.snapshotAt)}</time>
            {isOld(picked.snapshotAt) && <span className="text-warning"> · Over 3 hours old</span>}</dd></div>
        </dl> : <p role="status">{read.ok ? "No Blizzard quote for this item in the selected market." : "The selected market could not be read."}</p>}
      </Card>}
      {market && <MarketHistory read={history} market={market} />}
      <BlizzardAuctions read={read} itemId={itemId} market={market} />
      {market ? <p className="text-meta"><a href={`/blizzard-auctions/${id}`} className={`inline-flex min-h-11 items-center sm:min-h-8 ${LINK}`}>Compare both regions and every house&apos;s history</a></p> : <BlizzardHistory read={history} />}
      <p className="mt-4 text-meta text-fg-2">Data from Blizzard Entertainment</p>
    </Container>
  );
}
