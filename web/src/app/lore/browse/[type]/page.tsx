import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import BrowseFilters from "./BrowseFilters";
import { Card, Container, Field, PageHeader, Pager } from "@/components/ui";
import EdgeDegraded from "@/components/EdgeDegraded";
import LoreSource from "@/components/LoreSource";
import { trailFor } from "@/lib/breadcrumbs";
import {
  browse, BROWSE_HEADINGS, BROWSE_TYPES, facetValues, hasTypes, LETTERS, lettersWithRows, loreSlug,
  PRE_CLASSIFICATION_COPY, UNAVAILABLE, UNAVAILABLE_COPY, type BrowseSlug,
} from "@/lib/lore";
import { filtersOf, firstValues, letterOf, pageNumber, type BrowseRawQuery } from "@/lib/lore-cache-key";

export const dynamic = "force-dynamic";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

/** The page's one source line: everything here is the 2023 wiki. */
const SOURCE = <LoreSource />;

type Props = { params: Promise<{ type: string }>; searchParams: Promise<BrowseRawQuery> };

function slugOf(type: string): BrowseSlug | null {
  return Object.hasOwn(BROWSE_TYPES, type) ? (type as BrowseSlug) : null;
}

/** A heading inside a sentence: "zones and locations", but still "NPCs and characters". */
const inSentence = (heading: string) => heading.replace(/^[A-Z](?=[a-z])/, (first) => first.toLowerCase());

/** `/lore/<type>` for letter a, else `/lore/<type>?letter=<l>`: the only indexed form. */
function letterUrl(slug: BrowseSlug, letter: string): string {
  return letter === "a" ? `/lore/${slug}` : `/lore/${slug}?letter=${encodeURIComponent(letter)}`;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { type } = await props.params;
  const query = firstValues(await props.searchParams);
  const slug = slugOf(type);
  const letter = letterOf(query);
  if (!slug || letter === undefined) return { robots: { index: false, follow: true } };
  const typed = await hasTypes();
  const clean = Object.keys(filtersOf(query)).length === 0 && !query.page;
  const letters = typed === true && letter !== null ? await lettersWithRows(BROWSE_TYPES[slug]) : null;
  const emptyLetter = letter !== null && letters !== null && letters !== UNAVAILABLE && !letters.includes(letter);
  return {
    ...pageMetadata({
      title: `${BROWSE_HEADINGS[slug]}${letter ? ` starting with ${letter.toUpperCase()}` : ""} · Lore archive`,
      description: `${BROWSE_HEADINGS[slug]} from the Warcraft Wiki as of November 2023, CC BY-SA 4.0, by name. Not WoW: Forever data.`,
      path: letterUrl(slug, letter ?? "a"),
    }),
    robots: { index: typed === true && clean && !emptyLetter, follow: true },
  };
}

export default async function BrowsePage(props: Props) {
  const { type } = await props.params;
  const query = firstValues(await props.searchParams);
  const slug = slugOf(type);
  if (!slug) notFound();
  const letter = letterOf(query);
  if (letter === undefined) notFound();
  const heading = BROWSE_HEADINGS[slug];
  const trail = trailFor(`/lore/${slug}`)!;
  const typed = await hasTypes();

  if (typed === UNAVAILABLE) {
    return (
      <Container width="data">
        <article>
          <EdgeDegraded when />
          <PageHeader trail={trail} title="Lore archive unavailable" />
          <Card><p className="text-fg-2">{UNAVAILABLE_COPY}</p></Card>
        </article>
      </Container>
    );
  }
  if (!typed) {
    return (
      <Container width="data">
        <article>
          <PageHeader trail={trail} title={heading} />
          <Card>
            <p className="text-fg-2">
              {PRE_CLASSIFICATION_COPY} Browsing by type arrives with the next knowledge release. Until then,{" "}
              <Link href="/search" className={link}>search the archive</Link>.
            </p>
          </Card>
          {SOURCE}
        </article>
      </Container>
    );
  }

  const storedType = BROWSE_TYPES[slug];
  const filters = filtersOf(query);
  const page = pageNumber(query.page);
  const result = await browse(storedType, letter, filters, page);
  const values = await facetValues(storedType);
  if (result === UNAVAILABLE || values === UNAVAILABLE) {
    return (
      <Container width="data">
        <article>
          <EdgeDegraded when />
          <PageHeader trail={trail} title="Lore archive unavailable" />
          <Card><p className="text-fg-2">{UNAVAILABLE_COPY}</p></Card>
        </article>
      </Container>
    );
  }
  const filterQuery = Object.entries(filters).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join("");
  const letterQuery = letter ? `letter=${encodeURIComponent(letter)}` : "all=1";
  const pageUrl = (n: number) => `/lore/${slug}?${letterQuery}${filterQuery}${n > 1 ? `&page=${n}` : ""}`;
  const backUrl = letter ? letterUrl(slug, letter) : `/lore/${slug}`;

  return (
    <Container width="data">
      <article>
        <PageHeader
          trail={trail}
          title={heading}
          lede={<>Pages the wiki&apos;s own categories and infoboxes mark as {inSentence(heading)}, by name. This archive predates WoW: Forever.</>}
        />

        <div className="space-y-6">
          {/* The search page's own lore list, already narrowed to this type. */}
          <form action="/search" method="get" role="search" className="flex max-w-reading items-end gap-3">
            <div className="min-w-0 flex-1"><Field label={`Search ${inSentence(heading)}`} type="search" name="q" required autoComplete="off" /></div>
            <input type="hidden" name="in" value="lore" />
            <input type="hidden" name="type" value={BROWSE_TYPES[slug]} />
            <button type="submit" className="btn btn-primary min-h-11">Search</button>
          </form>

          <nav aria-label="First letter">
            <ul className="flex flex-wrap gap-1 text-sm">
              {LETTERS.map((l) => (
                <li key={l}>
                  <Link href={letterUrl(slug, l)} aria-current={l === letter ? "page" : undefined}
                    className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-control border font-mono ${l === letter ? "border-accent text-accent" : "border-edge text-fg-2 hover:text-accent"}`}>
                    {l.toUpperCase()}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <BrowseFilters action={`/lore/${slug}`} letter={letter ?? ""} values={values} selected={filters} />

          {result.rows.length === 0 && page > 1 ? (
            <Card>
              <p className="text-fg-2">No more results. <Link href={backUrl} className={link}>Back to the first page</Link></p>
            </Card>
          ) : result.rows.length === 0 ? (
            <Card>
              <p className="text-fg-2">No pages match these filters. <Link href="/search" className={link}>Search the archive</Link></p>
            </Card>
          ) : (
            <section aria-label={`${heading}, by name`}>
              <Card>
                <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
                  {result.rows.map((row) => (
                    <li key={row.extId} className="min-w-0">
                      <Link href={`/lore/${loreSlug(row)}`} className={`inline-flex min-h-9 items-center [overflow-wrap:anywhere] ${link}`}>{row.name}</Link>
                    </li>
                  ))}
                </ul>
              </Card>
              <Pager label="Pages" page={page} prevHref={page > 1 ? pageUrl(page - 1) : null} nextHref={result.hasNext ? pageUrl(page + 1) : null} />
            </section>
          )}

          <p className="text-sm text-muted">
            <Link href="/lore" className={link}>About the lore archive</Link>
            {" "}· <Link href="/search" className={link}>Search</Link>
          </p>
        </div>
        {SOURCE}
      </article>
    </Container>
  );
}