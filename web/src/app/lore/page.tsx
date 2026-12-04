import type { Metadata } from "next";
import Link from "@/components/Link";
import { unstable_noStore as noStore } from "next/cache";
import LoreSearchForm from "@/components/LoreSearchForm";
import { browseCount, BROWSE_HEADINGS, BROWSE_TYPES, hasTypes, loreByExtId, loreSlug, openingSentence, startHere, UNAVAILABLE, UNAVAILABLE_COPY, zonePages, type BrowseSlug } from "@/lib/lore";
import JsonLd from "@/components/JsonLd";
import LoreSource from "@/components/LoreSource";
import { BANNER_MAP, loadingArt, loadSiteAssets } from "@/lib/game-assets";
import { Card, Container, Explainer, PageHeader, SectionHeading } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { loreCollectionJsonLd } from "@/lib/jsonld";
import { getRelease } from "@/lib/release";
import { pageMetadata } from "@/lib/seo";

// Cached for a day. Without a release the page calls noStore(), so an
// "unavailable" answer is rendered per request and never baked into a build or kept in the cache.
export const revalidate = 86400;

const DESCRIPTION = "Warcraft Wiki pages as of 13 November 2023, searchable and attributed under CC BY-SA 4.0. Lore and history, not collected WoW: Forever data.";
const LEAD = "Lore, history, characters and places. Not collected WoW: Forever data.";
const CREDIT = "Warcraft Wiki contributors, CC BY-SA 4.0";

export const metadata: Metadata = pageMetadata({ title: "Lore archive", description: DESCRIPTION, path: "/lore" });

const formatter = new Intl.NumberFormat("en-US");
const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

// Background to Forever's zones and dungeons, from the existing 2023 archive, not Forever facts. Each opening
// sentence must read as the old world: no later expansion, level or faction-council references (owner pick, 2026-12-04).
const FEATURED_STORIES = [
  "445722-westfall", "52960-searing-gorge", "519874-lordaeron",
] as const satisfies readonly `${number}-${string}`[];

const START_DESCRIPTIONS: Record<string, string> = {
  "481380": "One of Azeroth's two major factions.",
  "360548": "The coalition that grew from the orcish Horde.",
  "353113": "The people of Stormwind and the other human kingdoms.",
  "19317": "The people of Draenor who founded the Horde.",
  "397389": "The continent of Stormwind, Ironforge and Lordaeron.",
  "144560": "The continent of Durotar, Ashenvale and Mount Hyjal.",
  "490354": "The demon army that seeks to destroy Azeroth.",
  "201569": "The undead army of the Lich King.",
};

const CATEGORIES = [
  { name: "Factions", href: "/lore/254870-faction", art: "factions" },
  { name: "Races", href: "/lore/394728-race", art: "races" },
  { name: "Places", href: "/lore/zones", art: "places" },
  { name: "Characters", href: "/lore/npcs", art: "characters" },
  { name: "Events", href: "/lore/10897-timeline", art: "events" },
] as const;

export default async function LoreLanding() {
  const release = await getRelease();
  if (!release) noStore();
  // The wiki count only: curated Forever rows are not part of the 2023 wiki.
  const pages = release ? release.manifest.counts["warcraft-wiki-2023"] ?? null : null;
  const typed = release ? (await hasTypes()) === true : false;
  const start = release ? await startHere() : [];
  const zones = typed ? await zonePages() : [];
  const zoneTotal = zones !== UNAVAILABLE && zones.length > 0 ? await browseCount(BROWSE_TYPES.zones) : UNAVAILABLE;
  const stories = release ? (await Promise.all(FEATURED_STORIES.map(async (slug) => {
    const page = await loreByExtId(slug.split("-")[0]!);
    return page && page !== UNAVAILABLE && !page.body.includes("REDIRECT") ? page : null;
  }))).filter((page) => page !== null) : [];

  const assets = release ? await loadSiteAssets() : null;
  const banner = loadingArt(assets, BANNER_MAP.lore);
  const header = (
    <PageHeader
      trail={trailFor("/lore")!}
      title="Lore archive"
      lede={<>The Warcraft Wiki as it stood on 13 November 2023{pages !== null ? <>, {formatter.format(pages)} pages</> : null}. {LEAD}</>}
    />
  );

  return (
    <article>
      <JsonLd data={loreCollectionJsonLd({ name: "Lore archive", description: LEAD, path: "/lore", creditText: CREDIT })} />
      {!release && header}
      <Container width="wide">
        {release ? (
          <div className="space-y-8 lg:space-y-12">
            <Card padding="none" className={banner ? "grid lg:grid-cols-[3fr_2fr]" : ""}>
              <div className="min-w-0 content-center p-6 lg:p-8">
                {header}
                <LoreSearchForm />
              </div>
              {banner && (
                <div className="relative h-36 lg:h-auto lg:min-h-48">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={banner.url} srcSet={banner.small ? `${banner.small.url} ${banner.small.width}w, ${banner.url} ${banner.width}w` : undefined}
                    sizes="(min-width: 1200px) 460px, (min-width: 1024px) 40vw, 100vw"
                    alt="" aria-hidden="true" loading="eager" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
                </div>
              )}
            </Card>
            <nav aria-labelledby="browse-categories">
              <SectionHeading id="browse-categories">Browse by category</SectionHeading>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {CATEGORIES.filter((category) => typed || (category.art !== "places" && category.art !== "characters")).map((category) => (
                  <li key={category.name}>
                    <Card href={category.href} padding="sm" className="h-full text-control font-medium text-fg">
                      <span className="flex items-center gap-3">
                        {/* One mark for every tile: the initial. The emblem set has no art for Places or Events. */}
                        <span aria-hidden="true" className="grid size-8 shrink-0 sm:size-12 place-items-center rounded-control bg-canvas text-xl text-fg-2">
                          {category.name[0]}
                        </span>
                        <span>{category.name}</span>
                      </span>
                    </Card>
                  </li>
                ))}
              </ul>
            </nav>
            {stories.length > 0 && (
              <section aria-labelledby="featured-story">
                <SectionHeading id="featured-story" note="Background to the places you explore in Forever, from the 2023 archive.">
                  Stories behind Forever&apos;s world
                </SectionHeading>
                <ul className="grid gap-3 sm:grid-cols-3">
                  {stories.map((page) => {
                    const sentence = openingSentence(page.body);
                    return (
                      <li key={page.extId}>
                        <Card href={`/lore/${loreSlug(page)}`} className="h-full">
                          <h3 className="text-h2-sm font-semibold text-fg sm:text-h2">{page.name}</h3>
                          {sentence && <p className="mt-2 text-cell text-fg-2">{sentence}</p>}
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {start !== UNAVAILABLE && start.length > 0 && (
              <section aria-labelledby="start-here">
                <SectionHeading id="start-here">Start here</SectionHeading>
                <Card padding="none">
                  <ul className="grid grid-cols-1 gap-x-4 px-4 sm:grid-cols-2">
                    {start.map((page) => (
                      <li key={page.extId} className="min-w-0 border-b border-line py-3 sm:[&:nth-last-child(2):nth-child(odd)]:border-0 last:border-0">
                        <Link href={`/lore/${loreSlug(page)}`} className={`text-cell font-medium ${link}`}>{page.name}</Link>
                        <p className="mt-1 text-meta text-fg-2">{START_DESCRIPTIONS[page.extId]}</p>
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            )}
            {typed && (
              <nav aria-labelledby="browse">
                <SectionHeading id="browse">Browse by type</SectionHeading>
                <ul className="flex flex-wrap gap-2">
                  {(Object.keys(BROWSE_TYPES) as BrowseSlug[]).map((slug) => (
                    <li key={slug}>
                      <Card href={`/lore/${slug}`} padding="custom" className="px-3 py-2 text-control font-medium text-fg">{BROWSE_HEADINGS[slug]}</Card>
                    </li>
                  ))}
                  <li>
                    <Card href="/lore/coverage" padding="custom" className="px-3 py-2 text-control font-medium text-fg">What the archive covers</Card>
                  </li>
                </ul>
              </nav>
            )}
            {zones !== UNAVAILABLE && zones.length > 0 && (
              <p id="zones" className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-line pt-4 text-cell text-fg-2">
                <span><span className="font-mono">{formatter.format(zones.length)}</span> {zones.length === 1 ? "zone" : "zones"}</span>
                <span aria-hidden="true">&middot;</span>
                <Link href="/lore/zones" className={link}>
                  All {zoneTotal !== UNAVAILABLE && <><span className="font-mono">{formatter.format(zoneTotal)}</span>{" "}</>}zones and locations
                </Link>
              </p>
            )}
            <p className="text-sm text-muted">
              This archive predates WoW: Forever. For collected gameplay facts see the{" "}
              <Link href="/database" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Forever database</Link>.
              Everloot&apos;s own <Link href="/wiki" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">wiki</Link> is
              written around that data; anyone can{" "}
              <Link href="/docs/guides/wiki" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">propose a page</Link>.
            </p>
          </div>
        ) : (
          <Card as="section" aria-labelledby="unavailable">
            <SectionHeading id="unavailable">Lore archive unavailable</SectionHeading>
            <p className="text-sm text-fg-2">{UNAVAILABLE_COPY}</p>
          </Card>
        )}

        {release && (
          <Explainer summary="Licence and attribution">
            <p>Published under CC BY-SA 4.0 with a source link on every page.</p>
            <p>{release.manifest.notice}</p>
          </Explainer>
        )}
        <LoreSource />
      </Container>
    </article>
  );
}
