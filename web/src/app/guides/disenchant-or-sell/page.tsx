import type { Metadata } from "next";
import Link from "@/components/Link";
import { Card, Container, Disclosure, PageHeader, SectionHeading } from "@/components/ui";
import { CoinText } from "@/components/ui/Coins";
import { busiestHouse, findBoard } from "@/lib/auction-house";
import { trailFor } from "@/lib/breadcrumbs";
import { bandValues, chanceText, loadDisenchant } from "@/lib/disenchant";
import { loadListNames } from "@/lib/item-view";
import { shownItemName } from "@/lib/items";
import { loadMarketBoards } from "@/lib/market-boards";
import { pageMetadata } from "@/lib/seo";
import { uploadStore } from "@/lib/upload-store";
import { auctionCut } from "@kb/auction-fees";
import { bandLabel, unitsRange } from "@kb/disenchant";
import { formatCopper } from "@kb/market";
import { RealmHousePicker, realmHouseHref, realmHouseParams } from "../../tools/auctions/RealmHousePicker";
import { realmDisplayName } from "../../tools/auctions/RealmName";
import BandPrices from "./BandPrices";
import { DISENCHANT_OR_SELL_HREF as PATH, DISENCHANT_OR_SELL_REVIEW as REVIEW, DISENCHANT_OR_SELL_TITLE as TITLE } from "./review";
import { unnamed } from "@/lib/unnamed";

export const dynamic = "force-dynamic";

const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const TOOL = "/tools/disenchanting";
const percent = (cut: number) => `${Math.round(cut * 100)}%`;
type Search = Record<string, string | string[] | undefined>;

export function generateMetadata(): Metadata {
  return {
    ...pageMetadata({
      title: TITLE,
      description: "Compare what green gear sells for with the value of its disenchanting materials on your WoW: Forever auction house.",
      path: PATH,
    }),
    robots: { index: REVIEW !== null, follow: true },
  };
}

export default async function DisenchantOrSell({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const { realm: slug, house: asked } = realmHouseParams(search);
  const [view, market, names] = await Promise.all([loadDisenchant(), uploadStore.loadMarket(), loadListNames()]);
  const stored = await loadMarketBoards(market, new Date());
  const realms = stored?.boards(null) ?? [];
  const realm = slug ? findBoard(realms, slug) : null;
  const house = asked ?? (realm ? busiestHouse(realm.rows)?.house ?? null : null);
  const board = stored && slug && house ? findBoard(stored.boards(house), slug) : null;

  const green = view.yields.filter((y) => y.band.quality === 2);
  const rated = green.filter((y) => y.state === "rated");
  const values = bandValues(rated, board, house);
  const name = (id: number) => shownItemName(id, names.agreed, names.matched?.names)?.name ?? unnamed("item", id);
  const bands = rated.map((y) => {
    const value = values.get(y.band.id);
    return {
      id: y.band.id,
      label: bandLabel(y.band),
      materials: y.rows.map((r) => ({
        id: r.materialId,
        name: name(r.materialId),
        result: `${chanceText(r.chance)} chance of ${unitsRange(r)}, ${r.perDisenchant.toFixed(2)} on average`,
      })),
      afterCut: value?.complete ? value.afterCut : null,
    };
  });
  const cut = auctionCut(house);
  const example = board?.rows.find((row) => {
    const placement = view.placer.place(row.value.itemId);
    return placement.kind === "band" && values.get(placement.band.id)?.complete;
  });
  const placed = example ? view.placer.place(example.value.itemId) : null;
  const exampleBand = placed?.kind === "band" ? values.get(placed.band.id) : undefined;
  const gearPrice = example ? example.value.market ?? example.value.min : null;
  const gearAfterCut = gearPrice === null ? null : Math.round(gearPrice * (1 - cut));

  return (
    <Container width="data">
      <PageHeader trail={trailFor(PATH)!} title={TITLE}
        lede="Check what the gear and its materials are worth on your auction house, then compare what you would keep."
        meta={<span data-review-state>{REVIEW ? `Reviewed by ${REVIEW.by} on ${REVIEW.on}.` : "Draft: not reviewed yet."}</span>}
      />

      <section className="mt-8 space-y-3" aria-labelledby="compare">
        <SectionHeading id="compare">Compare what you take home</SectionHeading>
        <ol className="max-w-prose list-decimal space-y-2 pl-5 text-cell">
          <li>Look up the green&apos;s auction price on the realm and house where you would sell it. Take off the house&apos;s cut to estimate what you would keep.</li>
          <li>Open the green&apos;s item page and its Disenchant tab to see its band, or find the band in the table below. Multiply each material&apos;s average by its unit price on that same house, add them up, then take off the cut.</li>
          <li>Pick the higher amount. Vendor the green if its merchant sell price is higher than both estimates, or if a guaranteed sale now is worth more to you than waiting for an auction. Check the item page for its sell price. The auction deposit is not counted here; you lose it if the auction does not sell. Disenchanting needs the Enchanting profession, so ask an enchanter if you do not have it.</li>
        </ol>
        <p className="text-cell">Faction houses keep {percent(auctionCut("Horde"))} of a sale. The neutral house keeps {percent(auctionCut("Neutral"))}.</p>
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="example">
        <SectionHeading id="example">A worked example on your auction house</SectionHeading>
        {realms.length > 0 && <RealmHousePicker realms={realms.map((r) => r.realm)} realm={slug} house={house}
          href={(r, h) => realmHouseHref(PATH, search, r, h, "#example")} remember="redirect" />}
        <Card>
          {example && exampleBand && gearPrice !== null && gearAfterCut !== null && board ? (
            <div className="space-y-2 text-cell">
              <p>{house} auction house on {realmDisplayName(board.realm.name)}. Open <Link href={`/database/items/${example.value.itemId}#disenchant`} className={LINK}>{name(example.value.itemId)}</Link> and its Disenchant tab to see its recorded yields.</p>
              <p>It disenchants as {bandLabel(exampleBand.yield.band)}.</p>
              <p>Sell the green for <CoinText text={formatCopper(gearPrice)} /> and keep <CoinText text={formatCopper(gearAfterCut)} /> after the {percent(cut)} cut.</p>
              <p>The band&apos;s materials average <CoinText text={formatCopper(exampleBand.value)} /> per disenchant, or <CoinText text={formatCopper(exampleBand.afterCut)} /> after the same cut.</p>
              <p>{exampleBand.afterCut > gearAfterCut ? "Disenchanting comes out ahead" : exampleBand.afterCut < gearAfterCut ? "Selling the green comes out ahead" : "Both come out the same"} at these prices. Check its vendor price before you choose.</p>
            </div>
          ) : (
            <p className="text-cell text-fg-2">
              {board ? "No listed green in a rated band has prices for all its materials on this house yet."
                : slug && house ? "This realm and house have no public prices available."
                : realms.length ? "Choose a realm and house to see a comparison from current listings."
                : "Public auction prices are unavailable right now."}
            </p>
          )}
        </Card>
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="yields">
        <SectionHeading id="yields">What green gear gives</SectionHeading>
        <p className="max-w-prose text-cell">Disenchanting destroys the gear. The game groups greens by armor or weapon and item level, and the table lists what players got from each band.</p>
        {bands.length > 0 && <BandPrices bands={bands} priced={!!board} />}
        {view.unreachable ? <p className="text-cell text-muted">Recorded yields are unavailable right now.</p>
          : rated.length < green.length && <p className="text-cell text-muted">There are not enough recorded disenchants yet to show results for {rated.length ? "the other green bands" : "any green band"}.</p>}
        <Disclosure summary="How are the values worked out?">
          <p>The average units of each material count every recorded disenchant in the band, including those that gave none of that material. One green can give more or less than the average.</p>
          <p>Prices come from players&apos; auction scans. The comparison uses market value where available and the newest public minimum buyout otherwise. Prices move, so check the listings before selling.</p>
        </Disclosure>
        <p className="max-w-prose text-cell">Open a green&apos;s Disenchant tab for its band. For more bands and prices, see the <Link href={realmHouseHref(TOOL, {}, slug, house)} className={LINK}>Disenchanting tool</Link>. For recipes and trainers, see the <Link href="/tools/professions/enchanting?view=reference" className={LINK}>Enchanting reference</Link>.</p>
      </section>
    </Container>
  );
}
