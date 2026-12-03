import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import { Card, Prose, RailFacts, ReadingLayout, type TocItem } from "@/components/ui";
import { ReadingToc } from "@/components/ui/ReadingLayout";
import { longDate } from "@/data/wow-forever";
import { trailFor } from "@/lib/breadcrumbs";
import EdgeDegraded from "@/components/EdgeDegraded";
import { couldBeBluePost, loadTimeline, postPathForUrl, timelineDegraded } from "@/lib/changes";
import { keepBrieflyIf } from "@/lib/degraded-render";
import { breadcrumbJsonLd, newsArticleJsonLd } from "@/lib/jsonld";
import { FIGURE_SIZE, postFigure } from "@kb/news/post";
import { bodyForPage, keepUntilNextPost, lastChanged, linkedNewsTools, loadNews, newsHref, postDescription, publishedPost, publishedPosts, readingMinutes, relatedPosts, tagLabel } from "@/lib/news";
import { pageMetadata } from "@/lib/seo";
import { NewsCard } from "../news-card";
import { NewsCta, newsCtaContent } from "../news-cta";
import { loadWiki, publishedPage } from "@/lib/wiki";
import { readTokens, tokenIds } from "@/lib/wiki-names";
import { InlineText, WikiBlock, type TextContext } from "../../wiki/wiki-text";

/**
 * One news post: Everloot's own words about the site or the game. The body is the wiki's syntax, so a post
 * links database entities and wiki pages the same way a wiki page does. Only a published post whose time has come
 * (16:30 UTC on its date) is shown; a draft, a post not yet due or an unknown slug answers 404.
 *
 * The page draws its own byline (author, date, reading time, sources), one Sources list and one related
 * list, combining the body's closing Related destinations with news cards (lib/news bodyForPage).
 */

// A post changes only with a deploy, but its tokens read the database's names, so the page is rebuilt at most once
// an hour; and when a post is queued for a later time, sooner: exactly then (keepUntilNextPost), so a queued post's
// 404 ends at its time and a live post's related cards pick it up. Queued posts are drawn on demand once due.
// Posts with item links are also drawn on demand: the build has no private item store, and its prerender would
// seed the cache with plain links. A post citing a Blizzard forum or Bluesky post also reads the changes timeline: with the blue store
// configured, that fetch revalidates every 10 minutes and on the "blue" tag the cron sets when it adds posts, so
// such a page is rebuilt at most every 10 minutes and after each new Blizzard post. Every other post stays hourly.
export const revalidate = 3600;
export function generateStaticParams() {
  return publishedPosts(loadNews(), new Date()).filter((p) => tokenIds(p).item.size === 0).map((p) => ({ slug: p.slug }));
}

const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const RELATED = 3;
/** Article type: 17 px body at a 1.75 line height. */
const ARTICLE = "text-[17px] leading-[1.75] [&_[data-prose]]:max-w-none [&_[data-prose]]:leading-[1.75] [&_[data-prose]]:text-fg [&_[data-prose]>*+*]:mt-5";
/**
 * The body's measure, on its text only: 48ch of Geist runs about 70 letters a line at 17 px (its "0", which sets
 * the ch, is wider than its average letter). Tables, figures and callout panels span the column.
 */
const MEASURE = "[&_[data-prose]>:is(p,ul,ol)]:max-w-[48ch] [&_[data-prose]>div>p]:max-w-[48ch]";

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await props.params;
  const post = publishedPost(loadNews(), slug, new Date());
  if (!post) return { robots: { index: false, follow: true } };
  const base = pageMetadata({ title: post.title, description: postDescription(post), path: newsHref(post.slug), ...(post.hero ? { image: post.hero.share ?? post.hero.src, alt: post.hero.alt, imageWidth: post.hero.share ? 1200 : 1600, imageHeight: post.hero.share ? 675 : 900 } : {}) });
  return {
    ...base,
    openGraph: { ...base.openGraph, type: "article", publishedTime: post.published, ...(post.updated ? { modifiedTime: post.updated } : {}), authors: [post.author] },
    robots: { index: true, follow: true },
  };
}

const anchor = (i: number, text: string) => `h-${i}-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

export default async function NewsArticle(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params;
  const news = loadNews();
  const now = new Date();
  const post = publishedPost(news, slug, now);
  // Only for a known published post, live or queued: a queued post's 404 must not be kept past its time, and a live
  // post's related cards must pick up the next due post. An unknown slug and a draft (it needs a deploy to go live)
  // 404 with the page's normal hour, so a random /news/<anything> adds no kept entry.
  if (news.get(slug)?.status === "published") await keepUntilNextPost(news, now);
  if (!post) notFound();

  const wiki = loadWiki();
  const read = await readTokens(post);
  const ctx: TextContext = { tokens: read.tokens, pages: (s) => publishedPage(wiki, s), newsTables: true, linkable: (href) => {
    const target = href.match(/^\/(?:beta\/)?news\/([^/?#]+)\/?(?:[?#].*)?$/);
    return !target || (target[1] !== post.slug && publishedPost(news, target[1], now) !== null);
  } };
  const path = newsHref(post.slug);
  const trail = [...trailFor("/news")!, { name: post.title, path }];
  const body = bodyForPage(post);
  const related = relatedPosts(news, post, body.relatedSlugs, now, RELATED);
  const tags = [...new Set(post.tags.map(tagLabel))];
  const tools = linkedNewsTools(post.blocks);
  const facts = [
    { label: "Published", value: <time dateTime={post.published}>{longDate(post.published)}</time> },
    ...(tags.length ? [{ label: "Topics", value: tags.join(", ") }] : []),
    ...(tools.size ? [{
      label: "On Everloot",
      value: <ul className="space-y-1">{[...tools].map(([href, name]) => <li key={href}><Link href={href} className={`${LINK} hover:text-accent`}>{name}</Link></li>)}</ul>,
    }] : []),
  ];
  // A source that is a Blizzard post Everloot keeps a page for links that page too. Only a source on the forums or
  // Bluesky can be one, so a post citing nothing there never loads the timeline (and keeps its hourly rebuild).
  const bluePosts = post.sources.some((s) => couldBeBluePost(s.url));
  const timeline = bluePosts ? await loadTimeline() : [];
  // A token name or the timeline that could not be read (the build's render, or an outage): kept seconds, not the hour.
  const degraded = await keepBrieflyIf(read.degraded || (bluePosts && await timelineDegraded()));
  const minutes = readingMinutes(post.blocks);
  // Contents from the body's own headings; a post with fewer than two needs none. Sources and Related appear once each.
  const headings = body.blocks.flatMap((b, i) => (b.type === "heading" && b.level <= 2 ? [{ id: anchor(i, b.text), label: b.text }] : []));
  const toc: TocItem[] = headings.length > 1
    ? [...headings, ...(post.sources.length > 0 ? [{ id: "sources", label: "Sources" }] : []), ...((related.length > 0 || body.relatedBlocks.length > 0) ? [{ id: "related", label: "Related" }] : [])]
    : [];

  const byline = (
    <div data-byline className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-fg-2">
      <span>By <span data-author className="font-semibold text-fg">{post.author}</span></span>
      <span className="inline-flex items-center gap-2"><span aria-hidden className="text-muted">·</span><time dateTime={post.published}>{longDate(post.published)}</time></span>
      {post.updated && post.updated !== post.published && <span className="inline-flex items-center gap-2"><span aria-hidden className="text-muted">·</span><span>Updated <time dateTime={post.updated}>{longDate(post.updated)}</time></span></span>}
      <span className="inline-flex items-center gap-2"><span aria-hidden className="text-muted">·</span><span data-reading-time>{minutes} min read</span></span>
      {post.sources.length > 0 && (
        <a href="#sources" data-source-badge className="rounded-control border border-line px-2 py-0.5 text-xs text-fg-2 hover:border-edge hover:text-fg">
          Sources
        </a>
      )}
    </div>
  );

  return (
    <div data-news-article className={`mx-auto w-full max-w-[66rem] ${ARTICLE}`}>
      <ReadingLayout items={toc} meta={<RailFacts items={facts} />} inlineMobileToc>
        <EdgeDegraded when={degraded} />
        <JsonLd data={breadcrumbJsonLd(trail)} />
        <JsonLd data={newsArticleJsonLd({ title: post.title, description: postDescription(post), path, published: post.published, modified: lastChanged(post), author: post.author, ...(post.hero ? { image: post.hero.share ?? post.hero.src } : {}) })} />
        <article data-news-post>
          <header className="pt-2 sm:pt-4">
            <h1 className="text-balance text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.1] tracking-tight text-fg [overflow-wrap:anywhere]">{post.title}</h1>
            <p className="mt-4 max-w-[58ch] text-pretty text-lg leading-snug text-fg-2">{post.summary}</p>
            {byline}
            {tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 text-meta text-muted lg:hidden">
                {tags.map((label) => <span key={label} data-news-tag className="rounded-control border border-line px-2">{label}</span>)}
              </div>
            )}
          </header>

          {post.hero && (
            <figure className="mt-7">
              {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 16:9 frame; the file is pre-sized for it. */}
              <img data-news-hero src={post.hero.src} alt={post.hero.alt} width={1600} height={900} sizes="(min-width: 1024px) 760px, 100vw" decoding="async" className="aspect-video w-full rounded-card border border-line object-cover" fetchPriority="high" />
            </figure>
          )}

          <ReadingToc items={toc} className="mt-6 lg:hidden" />

          <div data-news-body className={`mt-8 ${MEASURE}`}>
            <Prose>
              {body.blocks.map((b, i) => {
                const first = b.type === "paragraph" ? b.inline[0] : undefined;
                if (i === 0 && b.type === "paragraph" && first?.kind === "text" && first.text.startsWith("**TL;DR:**")) {
                  return (
                    <div key={i} data-news-tldr className="rounded-card border border-line border-l-4 border-l-accent bg-panel px-4 py-3 sm:px-5 sm:py-4">
                      <p className="[&>strong:first-child]:!text-accent"><InlineText inline={b.inline} ctx={ctx} /></p>
                    </div>
                  );
                }
                if (b.type === "heading") {
                  const id = anchor(i, b.text);
                  if (b.level > 2) return <h3 key={i} id={id} className="scroll-mt-24 !mt-7 text-lg font-semibold leading-snug text-fg">{b.text}</h3>;
                  return <h2 key={i} id={id} className="scroll-mt-24 !mt-12 border-t border-line pt-5 text-[22px] font-semibold leading-snug text-fg sm:!mt-14 sm:pt-6 sm:text-[24px]">{b.text}</h2>;
                }
                const cta = newsCtaContent(b);
                if (cta) return <NewsCta key={i} inline={cta} ctx={ctx} />;
                // A figure the check refuses (see kb/src/news/post postFigure) is left out rather than drawn as a broken link.
                const figure = postFigure(b, post.slug);
                if (!figure) return <WikiBlock key={i} block={b} ctx={ctx} />;
                if (!("figure" in figure)) return null;
                const { src, alt, caption } = figure.figure;
                return (
                  <figure key={i} data-news-figure className="!mt-8">
                    {/* eslint-disable-next-line @next/next/no-img-element -- the check holds every figure to FIGURE_SIZE, so the frame is known. */}
                    <img src={src} alt={alt} width={FIGURE_SIZE.width} height={FIGURE_SIZE.height} loading="lazy" decoding="async" className="aspect-video h-auto w-full rounded-card border border-line object-cover" />
                    {caption && <figcaption className="mt-2 text-sm leading-snug text-muted">{caption}</figcaption>}
                  </figure>
                );
              })}
            </Prose>
          </div>

          {post.sources.length > 0 && (
            <Card as="section" padding="custom" aria-labelledby="sources" className="mt-12 p-5">
              <h2 id="sources" className="scroll-mt-24 text-base font-semibold text-fg">Sources</h2>
              <ul className="mt-2 space-y-1.5 text-[15px]">
                {post.sources.map((s) => {
                  const page = postPathForUrl(s.url, timeline);
                  return (
                    <li key={s.url}>
                      <a href={s.url} rel="noopener" className={LINK}>{s.title}</a>
                      {page && <> · <Link href={page} className={LINK}>On Everloot</Link></>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {(related.length > 0 || body.relatedBlocks.length > 0) && (
            <section aria-labelledby="related" className="mt-12 border-t border-line pt-8">
              <h2 id="related" className="scroll-mt-24 text-[22px] font-semibold text-fg">Related</h2>
              {body.relatedBlocks.length > 0 && <Prose>{body.relatedBlocks.map((b, i) => <WikiBlock key={i} block={b} ctx={ctx} />)}</Prose>}
              <ul className="mt-4 grid gap-4 sm:grid-cols-3">
                {related.map((p) => (
                  <li key={p.slug} data-related-card><NewsCard post={p} heading="h3" /></li>
                ))}
              </ul>
            </section>
          )}

          <footer className="mt-10 border-t border-line pt-4">
            <Link href="/news" className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-fg-2 hover:text-accent focus-visible:text-accent">
              <span aria-hidden="true">←</span> All news
            </Link>
          </footer>
        </article>
      </ReadingLayout>
    </div>
  );
}
