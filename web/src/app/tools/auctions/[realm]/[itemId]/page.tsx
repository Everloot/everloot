import { CoinText } from "@/components/ui/Coins";
import type { Metadata } from "next";
import Link from "@/components/Link";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { pageMetadata } from "@/lib/seo";
import { coverageText, formatCopper, MARKET_RULE, marketCoverage, reportersText } from "@kb/market";
import { handleStoredAuctionHistory } from "@kb/auction-history";
import { STORAGE_UNREACHABLE, uploadStore } from "@/lib/upload-store";
import { keepBrieflyIf } from "@/lib/degraded-render";
import EdgeDegraded from "@/components/EdgeDegraded";
import { storedAuctionHistory } from "@/lib/auction-history-store";
import { marketDatasetJsonLd } from "@/lib/jsonld";
import JsonLd from "@/components/JsonLd";
import GameIcon from "@/components/game/GameIcon";
import { trailFor } from "@/lib/breadcrumbs";
import { auctionActivityHref } from "@/lib/auction-activity-link";
import { Card, Container, Disclosure, EmptyState, PageHeader, SectionHeading, Tabs } from "@/components/ui";
import {
  AH_PATH, HOUSES, agreementSoFar, busiestHouse, crossRealmHref, houseParam, houseSlug, indexable, itemHref, itemIdParam,
  itemLabel, itemRows, money, percent, priceMove, realmForSlug, realmHref, scanDayText, slugParam, slugWords,
} from "@/lib/auction-house";
import { auctionNames, itemArt } from "../../art";
import { Contribute, DayTable, Facts, HousePrices, PriceChart, PriceFacts, RealmPrices, ScansPaused, UnnamedReason, itemQuality } from "../../parts";
import AhledgerPrices from "../../AhledgerPrices";
import AhledgerHistory from "../../AhledgerHistory";
import { ahledgerMarkets } from "@/lib/ahledger";
import { REGION_LABEL, RULESET_LABEL, realmInTitle, realmRegion, realmRuleset } from "@/lib/realms";
import { craftingLinks } from "@/lib/professions";
import { realmDisplayName } from "../../RealmName";

type Props = { params: Promise<{ realm: string; itemId: string }>; searchParams?: Promise<{ house?: string | string[] }> };

// No static params list: the page reads `?house=`, and a page rendered once and kept (ISR) that reads the query
// string answers 500 in production (static-params-guard.test.ts).
export const revalidate = 300;

// generateMetadata and the page both load this; one request reads the rollup and the item's art and names once, not twice.
// Keyed by the two path strings (the params promises are not the same object in both calls).
const load = async (params: Props["params"]) => {
  const { realm, itemId } = await params;
  return loadFor(realm, itemId);
};

const loadFor = cache(async (rawRealm: string, rawItemId: string) => {
  const raw = { realm: rawRealm, itemId: rawItemId };
  const slug = slugParam(raw.realm);
  const itemId = itemIdParam(raw.itemId);
  if (!slug || !itemId || String(itemId) !== raw.itemId) notFound();
  const now = new Date();
  const market = await uploadStore.loadMarket();
  // This item's rows alone, read from the rollup: no realm's whole board is built for one item's page.
  const place = market.state ? realmForSlug(market.state, now, slug) : null;
  const rows = market.state ? itemRows(market.state, now, itemId) : [];
  const houses = place ? rows.filter((r) => r.realm.key === place.key) : [];
  // The page leads with one house's price, the house with the most units listed; the Houses tab lists every house.
  const row = busiestHouse(houses);
  const others = rows.filter((r) => r.realm.key !== place?.key);
  // Art only for an item with a public price somewhere: an id typed into the URL may be unreleased.
  const { tips } = await itemArt(row || others.length ? [itemId] : []);
  const names = await auctionNames([itemId], tips);
  return { raw, slug, itemId, now, market, row, others, houses, tip: tips.get(itemId), names, realm: place?.name ?? slugWords(slug), label: itemLabel(itemId, names) };
});

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug, itemId, row, realm: recorded, label } = await load(props.params);
  // The realm as the site shows it ("US1 · Realm 4 PvP"), not the recorded CAMWOW label.
  const realm = realmDisplayName(recorded);
  const description = row
    ? `${label} on ${realm} in WoW: Forever, ${row.house} auction house: market value ${money(row.value.market)}, minimum buyout ${formatCopper(row.value.min)}, and 60 days of prices from player scans.`
    : `No public auction price for ${label} on ${realm} in WoW: Forever yet. A price shows once 3 reporters scan the item in one auction house on this realm.`;
  return {
    ...pageMetadata({ title: `WoW Forever ${label} Price on ${realmInTitle(realm)}`, description, path: itemHref({ slug }, itemId) }),
    robots: { index: indexable(row?.value), follow: true },
  };
}

export default async function RealmItemPage(props: Props) {
  const [{ raw, slug, itemId, now, market, row: defaultRow, others, houses, tip, names, realm, label }, search] =
    await Promise.all([load(props.params), props.searchParams]);
  const requested = houseParam(typeof search?.house === "string" ? search.house : undefined);
  const row = requested ? houses.find((price) => price.house === requested) ?? null : defaultRow;
  if (decodeURIComponent(raw.realm) !== slug) permanentRedirect(itemHref({ slug }, itemId, requested));
  const state = market.state;
  const quality = itemQuality(itemId, tip, names.has(itemId)) ?? undefined;
  // The legacy single-listing file has a realm and item but no retained house dimension.
  const hasRealmHistory = row !== null && !requested;
  const stored = hasRealmHistory ? await storedAuctionHistory(realm, itemId) : null;
  const browse = stored ? handleStoredAuctionHistory({ realm, itemId }, stored.points) : hasRealmHistory ? STORAGE_UNREACHABLE : null;
  // A rollup or stored history that could not be read is kept seconds, not five minutes.
  const degraded = await keepBrieflyIf(market.state === null || (hasRealmHistory && stored === null));
  const path = itemHref({ slug }, itemId);
  const trail = [...trailFor(AH_PATH)!, { name: realm, path: realmHref({ slug }) }, { name: label, path }];
  const v = row?.value;
  // Sentences name the realm as the site shows it; the store, the API link and AH Ledger read the recorded name.
  const shown = realmDisplayName(realm);
  // AH Ledger's markets for this realm's ruleset and region, both factions; none for a realm the map cannot place.
  const ruleset = realmRuleset(realm);
  const region = realmRegion(realm);
  const ahledger = region ? ahledgerMarkets(ruleset, region) : [];
  // The history opens on the page's own house when AH Ledger has a market for it (none for Neutral).
  const activeHouse = requested ?? row?.house;
  const recipes = names.has(itemId) || houses.length > 0 || others.length > 0
    ? craftingLinks(itemId, activeHouse ? { realm: slug, house: houseSlug(activeHouse) } : undefined) : [];
  const houseMarket = activeHouse ? ahledger.find((m) => m.split(".")[2] === houseSlug(activeHouse)) : ahledger[0];
  const moves = row ? ([1, 7] as const).flatMap((span) => {
    const move = priceMove(row, span, now);
    return move ? [{ label: `${span}-day change`, value: percent(move.change), note: `${scanDayText(move.from.day)} to ${scanDayText(move.to.day)}` }] : [];
  }) : [];

  return (
    <Container>
      <EdgeDegraded when={degraded} />
      {row && v && (
        <JsonLd data={marketDatasetJsonLd({
          name: `${label} auction prices on ${realm}, ${row.house} auction house`,
          description: `Public auction house prices for ${label} in the ${row.house} auction house on ${realm} in WoW: Forever: one row per public day (3 reporters, or Everloot's own scans), with market value, minimum buyout and units listed.`,
          path,
          apiPath: `/api/market/prices?realm=${encodeURIComponent(realm)}&house=${houseSlug(row.house)}`,
          from: row.points[0]!.day,
          to: row.points.at(-1)!.day,
          dataAsOf: market.dataAsOf,
        })} />
      )}
      <PageHeader
        trail={trail}
        icon={tip?.icon ? <GameIcon src={tip.icon} size={40} /> : undefined}
        title={label}
        quality={quality}
        lede={row
          ? `${row.house} auction house price on ${shown} in WoW: Forever. Each house is its own market${houses.length > 1 ? "; the Houses tab lists the others" : ""}.`
          : `Auction House price on ${shown} in WoW: Forever, one auction house at a time.`}
        meta={v && (
          <Facts items={[
            `${row.house} auction house`,
            `Newest scan ${scanDayText(v.day)}`,
            reportersText(v.reporters),
          ]} />
        )}
        actions={<>
          <Link href={crossRealmHref(itemId)} className="btn">All realms</Link>
          {requested && <Link href={`${realmHref({ slug })}?house=${houseSlug(requested)}`} className="btn">Back to {requested} prices</Link>}
          <Link href={`/database/items/${itemId}`} className="btn">Item details</Link>
          {recipes.slice(0, 3).map((recipe) => <Link key={recipe.key} href={recipe.href} className="btn">Price {recipe.profession} reagents</Link>)}
        </>}
      />

      <div className="space-y-10">
        {(requested || houses.length > 1) && <nav aria-label="Item auction house" className="flex flex-wrap gap-2">
          {HOUSES.map((house) => <Link key={house} href={itemHref({ slug }, itemId, house)} className="btn"
            aria-current={activeHouse === house ? "page" : undefined}>{house}</Link>)}
        </nav>}
        <UnnamedReason id={itemId} names={names} />
        <ScansPaused state={state} now={now} />

        {!state && (
          <Card><p className="text-fg-2" role="status">Market values are unavailable right now. They are unrecorded, not zero.</p></Card>
        )}

        {state && !v && (
          <EmptyState
            count={agreementSoFar(state, slug, itemId, requested)}
            message={requested
              ? `No public price in the ${requested} auction house on ${shown}. Choose another house to see its own prices.`
              : `No price for ${label} on ${shown} yet: it needs scans from 3 players in one auction house.`}
          />
        )}

        {row && v && (
          <>
            <PriceFacts facts={[
              { label: "Market value", value: v.market === null ? "unrecorded" : <CoinText text={money(v.market)} />, note: v.market === null ? "No solid day in the last 14" : "Weighted over 14 days" },
              { label: "Min buyout", value: <CoinText text={formatCopper(v.min)} />, note: `On ${scanDayText(v.day)}` },
              { label: "Historical", value: <CoinText text={formatCopper(v.historical)} />, note: "60-day median" },
              { label: "Units listed", value: v.quantity.toLocaleString("en-US"), note: v.thin ? "Thin: left out of the market value" : `On ${scanDayText(v.day)}` },
              ...moves,
            ]} note={coverageText(marketCoverage(row.points, now))} />
            <section aria-labelledby="ah-chart">
              <SectionHeading id="ah-chart">Last 60 days, {row.house} auction house</SectionHeading>
              <Card><PriceChart points={row.points} /></Card>
            </section>
          </>
        )}

        {state && (houses.length > 0 || others.length > 0) && (
          <Tabs
            label="Prices"
            tabs={[
              ...(houses.length > 0 ? [{
                id: "houses", label: "Houses", count: houses.length,
                panel: <div className="pt-4"><HousePrices rows={houses} caption={`${label} in each auction house on ${shown}`} /></div>,
              }] : []),
              {
                id: "other-realms", label: "Other realms", count: others.length,
                panel: <div className="pt-4"><RealmPrices rows={others} caption={`${label} on other realms`} empty="No other realm has a public price for this item yet." /></div>,
              },
              ...(row ? [{
                id: "daily", label: "Daily values", count: row.points.length,
                panel: <div className="pt-4"><DayTable points={row.points} caption={`Public days for ${label} on ${shown}, ${row.house} auction house`} /></div>,
              }] : []),
            ]}
          />
        )}

        {ahledger.length > 0 && region && (
          <AhledgerPrices
            itemId={itemId}
            title={`AH Ledger prices, ${RULESET_LABEL[ruleset as keyof typeof RULESET_LABEL]} ${REGION_LABEL[region]}`}
            caption={`AH Ledger prices for ${label}, ${RULESET_LABEL[ruleset as keyof typeof RULESET_LABEL]} ${REGION_LABEL[region]}, each faction's house`}
            regions={[{ label: REGION_LABEL[region], markets: ahledger }]}
          />
        )}
        {houseMarket && <AhledgerHistory key={houseMarket} itemId={itemId} defaultMarket={houseMarket} />}
        <a className="btn" href={auctionActivityHref(itemId, names.get(itemId), houseMarket)}>Auction activity for this item</a>

        <Contribute />

        <div>
          <Disclosure summary="How are market values made?">
            <p>{MARKET_RULE}</p>
            <p><Link href="/methodology#auctions" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">How auction prices are made</Link>, step by step.</p>
          </Disclosure>
          {browse && (
            <Disclosure summary="Single listings seen while browsing">
              <pre className="whitespace-pre-wrap text-sm text-fg">{browse}</pre>
            </Disclosure>
          )}
        </div>
      </div>

    </Container>
  );
}
