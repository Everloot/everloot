import type { Metadata } from "next";
import Link from "@/components/Link";
import { Container, PageHeader, SectionHeading } from "@/components/ui";
import { HERB_IDS } from "@/lib/farming";
import { GATHERING_GUIDE_SLUGS } from "@/lib/gathering-guide";
import { loadListNames } from "@/lib/item-view";
import { shownItemName } from "@/lib/items";
import { professionBySegment, professionHref } from "@/lib/professions";
import { pageMetadata } from "@/lib/seo";
import { auctionCut } from "@kb/auction-fees";
import { GATHERING_GOLD_HREF, GATHERING_GOLD_REVIEW, GATHERING_GOLD_TITLE } from "./review";
import HerbPrices from "./HerbPrices";
import { unnamed } from "@/lib/unnamed";

// A cheat sheet for gathering to sell, from the site's own data: where players gathered (the gathering pages), the
// herbs in the game files, and the selected house's prices read live in the browser. It states no price, rate or
// gold-per-hour figure of its own. While GATHERING_GOLD_REVIEW is null the page says it is a draft, stays out of
// search, and /guides does not link it, as kb/guides/README.md asks of an unreviewed file.

export const dynamic = "force-dynamic";

const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const percent = (cut: number) => `${Math.round(cut * 100)}%`;

export function generateMetadata(): Metadata {
  return {
    ...pageMetadata({
      title: GATHERING_GOLD_TITLE,
      description: "Where WoW: Forever players gathered herbs, ore, leather and fish, current herb prices on your auction house, and what the auction house keeps from a sale.",
      path: GATHERING_GOLD_HREF,
    }),
    robots: { index: GATHERING_GOLD_REVIEW !== null, follow: true },
  };
}

export default async function GatheringForGold() {
  const shown = await loadListNames();
  const herbs = HERB_IDS.map((id) => ({ id, name: shownItemName(id, shown.agreed, shown.matched?.names)?.name ?? unnamed("item", id) }));
  const professions = [...GATHERING_GUIDE_SLUGS].map((slug) => professionBySegment(slug)).filter((p) => p !== undefined && p !== null);
  return (
    <Container width="data">
      <PageHeader title="Gathering for gold" lede="Pick a gathering profession, see where players gathered its materials, and check what they sell for on your auction house before you farm." />
      <p data-review-state className="mt-4 text-sm text-muted">
        {GATHERING_GOLD_REVIEW ? `Reviewed by ${GATHERING_GOLD_REVIEW.by} on ${GATHERING_GOLD_REVIEW.on}.` : "Draft: not reviewed yet."}
      </p>

      <section className="mt-8 space-y-3" aria-labelledby="where">
        <SectionHeading id="where">Where to gather</SectionHeading>
        <p>Each gathering page lists the zones where 3 installs reported gathering, the materials from there, and the trainers whose window 3 installs opened. For Skinning, a zone is where 3 installs killed a creature that players skinned. Herbalism, Mining and Skinning also show the lowest skill seen in a zone: enter your skill on the page to see zones where someone at or below it gathered. Fishing reports carry no skill.</p>
        <ul className="list-disc space-y-1 pl-5">
          {professions.map((p) => <li key={p.slug}><Link href={`${professionHref(p.slug)}/gathering`} className={LINK} prefetch={false}>{p.name} gathering</Link></li>)}
        </ul>
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="prices">
        <SectionHeading id="prices">What herbs sell for on your auction house</SectionHeading>
        <p>Each auction house of a realm is its own market, so choose the faction you sell on. The prices load from Everloot&apos;s current listing estimates when you choose. A herb with no day of more than 5 units listed in the last 14 days shows no market value, only its lowest buyout.</p>
        <HerbPrices herbs={herbs} />
        <p>For ore, leather and fish, open the material from its gathering page: the item page lists its price on each house that has public prices.</p>
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="cut">
        <SectionHeading id="cut">What the auction house keeps</SectionHeading>
        <p>The Alliance and Horde houses keep {percent(auctionCut("Horde"))} of a sale and the neutral house keeps {percent(auctionCut("Neutral"))}. Compare the price after that cut, not the listed price.</p>
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="unknown">
        <SectionHeading id="unknown">What we do not know yet</SectionHeading>
        <ul className="list-disc space-y-2 pl-5">
          <li>Gold per hour. Everloot does not record how long a farming route takes or how many nodes you pass.</li>
          <li>Respawn times for herb and ore spots, and the chance of a skill-up at a given skill. Uploads record neither.</li>
          <li>How fast an item sells. Units listed is what was up for sale on the newest scan day, not what sold.</li>
        </ul>
        <Link href="/guides" className="inline-block underline">Back to Guides</Link>
      </section>
    </Container>
  );
}
