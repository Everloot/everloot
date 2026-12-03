import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { unstable_cache } from "next/cache";
import { clampText } from "@kb/text-safety";
import { parsePost, postFigure, PostFrontMatter, publishInstant } from "@kb/news/post";
import { inlineText, MARKDOWN_LINK, tableRuns, type Block } from "@kb/wiki/page";
import { trailFor } from "@/lib/breadcrumbs";
import { inlinesOf } from "@/lib/wiki";

/**
 * The news posts under kb/news, read from disk once per server instance (they change only with a deploy;
 * next.config.js traces the folder into the /news functions). Pure apart from the read, so tests point
 * NEWS_DIR at fixture posts. Drafts, and published posts whose time has not come, are read but never shown:
 * every lookup the pages use takes a clock and skips them. Which posts are shown therefore changes with the
 * clock, not only with a deploy; `keepUntilNextPost` makes the pages draw again when the next post is due.
 */
export function newsDir(): string {
  return process.env.NEWS_DIR?.trim() || join(process.cwd(), "..", "kb", "news");
}

export interface NewsPost extends PostFrontMatter { blocks: Block[] }

function readPost(source: string): NewsPost | null {
  try {
    const parsed = parsePost(source);
    const fm = PostFrontMatter.safeParse(parsed.data);
    return fm.success ? { ...fm.data, blocks: parsed.blocks } : null;
  } catch {
    return null;
  }
}

const loaded = new Map<string, Map<string, NewsPost>>();

/** Every post that parses, drafts included, by slug. A post that does not parse is left out; `npm run kb -- news-check` fails it in CI. */
export function loadNews(dir = newsDir()): Map<string, NewsPost> {
  const known = loaded.get(dir);
  if (known) return known;
  const posts = new Map<string, NewsPost>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "README.md").sort()) {
    const post = readPost(readFileSync(join(dir, file), "utf8"));
    if (post && `${post.slug}.md` === file && !posts.has(post.slug)) posts.set(post.slug, post);
  }
  loaded.set(dir, posts);
  return posts;
}

/**
 * Whether a post is shown at `now`: published, and its time has come (16:30 UTC on its `published` date, see
 * `publishInstant`). Every listing and lookup below goes through this, so a future post is in none of them.
 */
export const isLive = (post: Pick<NewsPost, "status" | "published">, now: Date): boolean =>
  post.status === "published" && publishInstant(post.published) <= now.getTime();

/** The posts shown at `now`, newest first (ties by title). A draft, or a post not yet due, answers 404 everywhere. */
export const publishedPosts = (news: Map<string, NewsPost>, now: Date): NewsPost[] =>
  [...news.values()].filter((p) => isLive(p, now)).sort((a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title));

export function publishedPost(news: Map<string, NewsPost>, slug: string, now: Date): NewsPost | null {
  const post = news.get(slug);
  return post && isLive(post, now) ? post : null;
}

/** The longest a page may keep a copy that was drawn while a post waits for its time: the pages' own `revalidate`. */
const PAGE_REVALIDATE = 3600;

/** The instant of the earliest published post that is not yet due, or null when none waits. */
const nextPostDue = (news: Map<string, NewsPost>, now: Date): number | null => {
  const due = [...news.values()].filter((p) => p.status === "published" && !isLive(p, now)).map((p) => publishInstant(p.published));
  return due.length ? Math.min(...due) : null;
};

/** Whole seconds from `now` until the earliest published post that is not yet due, or null when none waits. */
export function secondsUntilNextPost(news: Map<string, NewsPost>, now: Date): number | null {
  const due = nextPostDue(news, now);
  return due === null ? null : Math.max(1, Math.ceil((due - now.getTime()) / 1000));
}

/**
 * The kept read that lowers a page's lifetime to the next due post, or null when nothing waits or the wait is no
 * shorter than the page's own hour. Its key holds the due instant and the seconds left, rounded DOWN to the minute
 * (1 second in the final minute): the lifetime changes with the render, and a read keyed by the due instant alone
 * would find the entry an earlier, longer-lived render wrote. A render in a later minute is a different key, so it
 * asks for its own shorter lifetime. The rounding only ever shortens a lifetime, so a page ends at or before the due
 * instant, never after it, and a due instant has at most 60 minute entries plus the final-minute one, not one per second.
 */
export function nextPostCache(news: Map<string, NewsPost>, now: Date): { key: string[]; revalidate: number } | null {
  const due = nextPostDue(news, now);
  const seconds = secondsUntilNextPost(news, now);
  if (due === null || seconds === null || seconds >= PAGE_REVALIDATE) return null;
  // From the whole seconds actually left (seconds above rounds a part second up), so the bucket never passes the wait.
  const left = Math.max(1, Math.floor((due - now.getTime()) / 1000));
  const bucket = left >= 60 ? Math.floor(left / 60) * 60 : 1;
  return { key: ["news-next-post", String(due), String(bucket)], revalidate: bucket };
}

/**
 * Call while drawing a page that lists or looks up posts. When a published post is waiting for its time, the page
 * being drawn is kept only until then (at most its usual `revalidate`): Next keeps a page for the shortest lifetime
 * any kept read in it asks for, a 404 included, so the first request after the post is due draws the page again
 * with the post in it. No scheduler, deploy or purge is needed. With nothing waiting it does nothing and the
 * page keeps its own hour. An edge cache that kept the old copy longer would defeat this: /news is not in
 * lib/cache-policy.js, so the Worker keeps no copy of these pages. The feed's own `Cache-Control` (5 minutes in a
 * reader, 15 at a shared cache) and the sitemap's hour at the edge can still show the old list that long.
 */
export async function keepUntilNextPost(news: Map<string, NewsPost>, now: Date): Promise<void> {
  const next = nextPostCache(news, now);
  if (!next) return;
  // The lifetime is lowered when the cached read is called, before it looks anything up; a failed read changes nothing.
  try { await unstable_cache(async () => true, next.key, { revalidate: next.revalidate })(); } catch { /* already lowered */ }
}

export const newsHref = (slug: string) => `/news/${slug}`;

/** The day a post last changed: its update when it has one, else its publication. */
export const lastChanged = (post: Pick<NewsPost, "published" | "updated">): string => post.updated ?? post.published;

/** The hub is indexed once it lists a post; an empty hub stays out of search. */
export const hubIndexable = (news: Map<string, NewsPost>, now: Date): boolean => publishedPosts(news, now).length > 0;

/** The search snippet: the summary, cut to the length a result shows. */
export const postDescription = (post: Pick<NewsPost, "summary">): string => clampText(post.summary, 160);

/**
 * The post's own prose as plain text, each token standing in as one word; the feed's description reads its opening.
 * A figure reads as its caption, or its alt text without one; a block with an image the page cannot draw reads as nothing.
 */
export function postText(blocks: Block[]): string {
  return blocks.flatMap((b) => {
    const figure = postFigure(b);
    if (figure) return "figure" in figure ? [figure.figure.caption ?? figure.figure.alt] : [];
    return b.type === "paragraph" ? [inlineText(b.inline)] : b.type === "list" ? b.items.map((i) => inlineText(i)) : b.type === "table" ? tableRuns(b).map((i) => inlineText(i)) : [];
  }).join(" ");
}

/** The sitemap's news entries: the hub once it is indexed, then each post dated by the day it last changed. */
export function newsSitemapPaths(news: Map<string, NewsPost>, now: Date): { path: string; lastModified?: Date }[] {
  const posts = publishedPosts(news, now);
  if (!posts.length) return [];
  return [{ path: "/news", lastModified: new Date(lastChanged(posts[0])) }, ...posts.map((p) => ({ path: newsHref(p.slug), lastModified: new Date(lastChanged(p)) }))];
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** RSS 2.0 of the posts it is given (the ones shown at `now`, from `publishedPosts`), newest first. A post's link is its page; its description is the summary. */
export function renderNewsFeed(posts: NewsPost[], site: { baseUrl: string; now: Date; limit?: number }): string {
  const base = site.baseUrl.replace(/\/$/, "");
  const items = posts.slice(0, site.limit ?? 50).map((p) => [
    "    <item>",
    `      <title>${xml(p.title)}</title>`,
    `      <link>${xml(`${base}${newsHref(p.slug)}`)}</link>`,
    `      <guid isPermaLink="true">${xml(`${base}${newsHref(p.slug)}`)}</guid>`,
    `      <pubDate>${new Date(p.published).toUTCString()}</pubDate>`,
    ...p.tags.map((t) => `      <category>${xml(t)}</category>`),
    `      <description>${xml(p.summary)}</description>`,
    "    </item>",
  ].join("\n"));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>Everloot news</title>",
    `    <link>${xml(`${base}/news`)}</link>`,
    `    <atom:link href="${xml(`${base}/news/feed.xml`)}" rel="self" type="application/rss+xml"/>`,
    "    <description>What is new on Everloot and what it means for WoW: Forever players, in Everloot's own words.</description>",
    "    <language>en-us</language>",
    `    <lastBuildDate>${(posts[0] ? new Date(lastChanged(posts[0])) : site.now).toUTCString()}</lastBuildDate>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** Reading time in whole minutes (at least one), at 220 words a minute over the post's prose. */
export const readingMinutes = (blocks: Block[]): number => Math.max(1, Math.round(postText(blocks).split(/\s+/).filter(Boolean).length / 220));

/** The site a source address is on: Everloot's own pages read "Everloot"; any other site reads as its host. */
const siteName = (url: string): string => {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return /(?:^|\.)everloot\.app$/.test(host) ? "Everloot" : host;
};

/** The publishers a post cites, from its sources' titles ("Blizzard: …" → "Blizzard") or else their sites, in order, once each. */
export function sourceNames(post: Pick<NewsPost, "sources">): string[] {
  const names = post.sources.map((s) => (s.title.includes(":") ? s.title.slice(0, s.title.indexOf(":")) : siteName(s.url)).trim());
  return [...new Set(names.filter(Boolean))];
}

/** Everloot tools and the addon, in the order the post links to them. */
export function linkedNewsTools(blocks: Block[]) {
  const tools = new Map<string, string>();
  for (const block of blocks) for (const run of inlinesOf(block)) for (const inline of run) {
    if (inline.kind !== "text") continue;
    for (const [, , href] of inline.text.matchAll(MARKDOWN_LINK)) {
      const path = href.split(/[?#]/, 1)[0].replace(/\/$/, "");
      if (path !== "/addon" && !path.startsWith("/tools/")) continue;
      const page = trailFor(path)?.at(-1);
      if (page) tools.set(page.path, page.name);
    }
  }
  return tools;
}

const TRAILING = /^(sources|related|related posts|related news|more news|read more)$/i;

/**
 * The body without the closing link lists the page draws itself: a "Sources" section (when the front matter
 * has sources, the page lists them once) and any "Related" or "More news" section (the page shows one related
 * list). A section runs from its heading to the next heading of the same or a higher level. Related list
 * items with other destinations or authored context are returned separately for that same section; standalone
 * /news/<slug> links become card candidates. Paragraphs such as a call to action stay in the body.
 */
export function bodyForPage(post: Pick<NewsPost, "blocks" | "sources">): { blocks: Block[]; relatedSlugs: string[]; relatedBlocks: Block[] } {
  const blocks: Block[] = [];
  const relatedBlocks: Block[] = [];
  const relatedSlugs: string[] = [];
  let skipping: { level: number; related: boolean } | null = null;
  for (const b of post.blocks) {
    if (b.type === "heading") {
      if (skipping && b.level <= skipping.level) skipping = null;
      const name = b.text.trim().replace(/:$/, "");
      if (!skipping && TRAILING.test(name) && (!/^sources$/i.test(name) || post.sources.length > 0)) {
        skipping = { level: b.level, related: !/^sources$/i.test(name) };
        continue;
      }
    }
    if (!skipping) { blocks.push(b); continue; }
    if (skipping.related) {
      // Only a standalone news link is replaced by a card. Mixed items retain all their authored text and destinations.
      if (b.type !== "list") { blocks.push(b); continue; }
      const runs = b.items.flat();
      for (const r of runs) if (r.kind === "text") for (const m of r.text.matchAll(/\]\(\/news\/([a-z0-9]+(?:-[a-z0-9]+)*)\)/g)) relatedSlugs.push(m[1]);
      const items = b.items.filter((item) => !(item.length === 1 && item[0].kind === "text" && /^\[[^\]]+\]\(\/news\/[a-z0-9]+(?:-[a-z0-9]+)*\)$/.test(item[0].text.trim())));
      if (items.length) relatedBlocks.push({ ...b, items });
    }
  }
  return { blocks, relatedSlugs: [...new Set(relatedSlugs)], relatedBlocks };
}

/** Up to `count` other posts shown at `now`: the ones the post itself named first, then the newest. */
export function relatedPosts(news: Map<string, NewsPost>, post: Pick<NewsPost, "slug">, named: string[], now: Date, count = 3): NewsPost[] {
  const picked: NewsPost[] = [];
  for (const slug of named) {
    const p = publishedPost(news, slug, now);
    if (p && p.slug !== post.slug && !picked.includes(p)) picked.push(p);
  }
  for (const p of publishedPosts(news, now)) if (p.slug !== post.slug && !picked.includes(p)) picked.push(p);
  return picked.slice(0, count);
}

/** Tags whose words are not their slug's: the game by its name, and a post about a blue post never reads as one itself. */
const TAG_LABEL: Record<string, string> = { "blue-post": "About a blue post", forever: "WoW: Forever", "wow-forever": "WoW: Forever", "wow-weekly": "WoW Weekly" };

/** A post's tag as words: "news-recap" reads "News recap", "forever" reads "WoW: Forever". */
export function tagLabel(tag: string): string {
  return TAG_LABEL[tag] ?? (tag.charAt(0).toUpperCase() + tag.slice(1).replace(/-/g, " ")).replace(/\bwow\b/gi, "WoW");
}
