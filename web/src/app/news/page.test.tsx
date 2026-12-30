import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { ChangeEntry } from "@/lib/changes";

// `loads` counts the timeline lookups, so a test can tell a page that never asked for the timeline.
const timeline = vi.hoisted((): { entries: ChangeEntry[]; loads: number } => ({ entries: [], loads: 0 }));
vi.mock("@/lib/changes", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/changes")>();
  return { ...real, loadTimeline: async () => { timeline.loads++; return real.groupAnnouncements(timeline.entries); } };
});
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));
// The post page resolves its tokens against the database; the fixture's item gets a fixed name.
const vest = () => new Map([["item:2589", { name: "Rough Copper Vest", href: "/database/items/2589" }]]);
vi.mock("@/lib/wiki-names", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wiki-names")>()),
  resolveTokens: async () => vest(),
  readTokens: async () => ({ tokens: vest(), degraded: false }),
}));

const FIXTURES = fileURLToPath(new URL("../../test/news", import.meta.url));
const WIKI = fileURLToPath(new URL("../../test/wiki", import.meta.url));

// Blizzard's side of the timeline: a forum post a test post cites, a hotfix, a build and a Classic post.
const cited: ChangeEntry = {
  id: "forum:777", type: "post", game: "forever", at: "2026-10-23T18:00:00.000Z", title: "A Blizzard post", url: "https://us.forums.blizzard.com/en/wow/t/a-blizzard-post/777",
  author: "Kaivax", role: "Community Manager", category: "WoW: Forever General Discussion", source: "forum", region: "us", excerpt: "Words.",
};
const ENTRIES: ChangeEntry[] = [
  { ...cited, id: "forum:778", type: "hotfix", at: "2026-10-24T18:00:00.000Z", title: "WoW: Forever Hotfixes", url: "https://us.forums.blizzard.com/en/wow/t/hotfixes/9" },
  cited,
  { id: "build:b", type: "build", game: "forever", at: "2026-10-22T06:00:00.000Z", title: "WoW: Forever build 1.60.1.70532", url: null, version: "1.60.1.70532", diffUrl: null },
  { ...cited, id: "forum:779", game: "classic", title: "A Classic notice", url: "https://us.forums.blizzard.com/en/wow/t/classic/10" },
];
timeline.entries = ENTRIES;
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); timeline.entries = ENTRIES; timeline.loads = 0; });

const fixtures = () => { vi.stubEnv("NEWS_DIR", FIXTURES); vi.stubEnv("WIKI_DIR", WIKI); };

test("the hub lists published posts newest first, with the feed and the changes timeline apart", async () => {
  fixtures();
  const { default: NewsHub, generateMetadata } = await import("./page");
  const html = renderToStaticMarkup(await NewsHub());
  expect(html.indexOf("Test Post")).toBeLessThan(html.indexOf("Older Post"));
  expect(html).toContain('href="/news/test-post"');
  expect(html).toContain('href="/news/older-post"');
  expect(html).not.toContain("test-draft");
  expect(html).toContain('<time dateTime="2026-10-24">Oct 24, 2026</time>');
  expect(html).toContain("Test Author");
  expect(html).toContain('href="/news/feed.xml"');
  expect(html).toContain('href="/changes"');
  const meta = await generateMetadata();
  expect(meta.robots).toEqual({ index: true, follow: true });
  expect(meta.alternates?.canonical).toBe("/news");
  expect(String(meta.description).length).toBeGreaterThanOrEqual(120);
  expect(String(meta.description).length).toBeLessThanOrEqual(160);
});

test("under the cards, the newest Forever entries from the changes timeline, each linked to its page", async () => {
  fixtures();
  const { default: NewsHub } = await import("./page");
  const html = renderToStaticMarkup(await NewsHub());
  // The cards come first; Blizzard's entries follow them.
  expect(html.indexOf("data-news-featured")).toBeLessThan(html.indexOf('id="blizzard"'));
  const section = html.slice(html.indexOf('id="blizzard"'));
  expect(section).toContain(">From Blizzard</h2>");
  expect(section).toContain("Every change →");
  expect(section).toContain('href="/changes"');
  expect(section.indexOf("WoW: Forever Hotfixes")).toBeLessThan(section.indexOf("A Blizzard post"));
  expect(section).toContain('href="/changes/us-778-wow-forever-hotfixes"');
  expect(section).toContain('href="/changes/us-777-a-blizzard-post"');
  expect(section).toContain('<time dateTime="2026-10-23T18:00:00.000Z" class="whitespace-nowrap">Oct 23, 2026</time>');
  expect(section).toMatch(/>Hotfix · <\/span>/);
  // A build has no page: its title stays plain. Classic stays on /changes.
  expect(section).toContain('<span class="text-fg [overflow-wrap:anywhere]">WoW: Forever build 1.60.1.70532</span>');
  expect(section).not.toContain("A Classic notice");
  expect(section).not.toContain("Open the changes timeline");
  // With nothing on the timeline the section still points to the changes page.
  timeline.entries = [];
  expect(renderToStaticMarkup(await NewsHub())).toContain("Open the changes timeline");
});

test("an entry Everloot wrote never shows under From Blizzard, and is left out before the six newest are taken", async () => {
  fixtures();
  // The newest entry is a hand-written one (source "manual"), then seven of Blizzard's: forum posts, a Bluesky post and a build.
  const hour = (h: number) => new Date(Date.UTC(2026, 9, 26, 23 - h)).toISOString();
  const titles = ["Alpha notice", "Bravo maintenance", "Charlie hotfixes", "Delta podcast", "Echo stress test", "Foxtrot realms", "Golf roadmap"];
  timeline.entries = [
    { ...cited, id: "manual:everloot-note", type: "hotfix", source: "manual", region: undefined, at: hour(0), title: "Everloot's own note", url: "https://worldofwarcraft.blizzard.com/en-us/news/1" },
    ...titles.map((title, i): ChangeEntry => (i === 3
      ? { id: "build:x", type: "build", game: "forever", at: hour(i + 1), title, url: null, version: "1.60.1.70600", diffUrl: null }
      : i === 4
        ? { ...cited, id: "bluesky:3mzzz", source: "bluesky", region: undefined, category: "Bluesky", at: hour(i + 1), title, url: "https://bsky.app/profile/worldofwarcraft.blizzard.com/post/3mzzz" }
        : { ...cited, id: `forum:${900 + i}`, at: hour(i + 1), title, url: `https://us.forums.blizzard.com/en/wow/t/x/${900 + i}` })),
  ];
  const { default: NewsHub } = await import("./page");
  const section = renderToStaticMarkup(await NewsHub()).split('id="blizzard"')[1];
  expect(section).not.toContain("Everloot&#x27;s own note");
  expect(section).not.toContain("Everloot's own note");
  // Six of Blizzard's newest, the build and the Bluesky post among them; the seventh waits its turn.
  for (const title of titles.slice(0, 6)) expect(section).toContain(title);
  expect(section).not.toContain("Golf roadmap");
});

test("two posts under one title on one day are one row under From Blizzard, as on the home page", async () => {
  fixtures();
  const av = (id: number, n: number, at: string): ChangeEntry => ({
    ...cited, id: `forum:${id}`, at, title: "Alterac Valley Adjustments - November 25", topicId: 2410000, postNumber: n,
    url: `https://us.forums.blizzard.com/en/wow/t/alterac-valley-adjustments-november-25/2410000/${n}`,
  });
  timeline.entries = [av(31000002, 2, "2026-11-25T23:04:00.000Z"), av(31000001, 1, "2026-11-25T18:00:00.000Z"), cited];
  const { default: NewsHub } = await import("./page");
  const section = renderToStaticMarkup(await NewsHub()).split('id="blizzard"')[1];
  expect(section.match(/>Alterac Valley Adjustments - November 25</g)).toHaveLength(1);
  expect(section).toContain("A Blizzard post");
});

test("with no published post the hub says so, points to the changes and the feed, and stays out of search", async () => {
  vi.stubEnv("NEWS_DIR", mkdtempSync(join(tmpdir(), "news-")));
  const { default: NewsHub, generateMetadata } = await import("./page");
  const html = renderToStaticMarkup(await NewsHub());
  const empty = html.slice(html.indexOf("data-empty-state"), html.indexOf('id="blizzard"'));
  expect(empty).toContain("No posts yet.");
  expect(empty).toContain('href="/news/feed.xml"');
  expect(empty).toContain('href="/changes"');
  expect((await generateMetadata()).robots).toEqual({ index: false, follow: true });
});

test("a post page shows the byline, the body with its links and tokens, the sources and the other posts", async () => {
  fixtures();
  const { default: NewsArticle, generateMetadata, generateStaticParams } = await import("./[slug]/page");
  expect(generateStaticParams()).toEqual([{ slug: "older-post" }]);
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "test-post" }) }));
  expect(html).toContain("<h1");
  expect(html).toContain("Test Post");
  expect(html).toMatch(/<span data-author(?:="[^"]*")?(?: class="[^"]*")?>Test Author<\/span>/);
  expect(html).toContain("data-reading-time");
  expect(html).toMatch(/href="#sources" data-source-badge[^>]*>Sources<\/a>/);
  // One Sources list and one related list, no "More news".
  expect(html.match(/id="sources"/g)).toHaveLength(1);
  expect(html).toContain('id="related"');
  expect(html).not.toContain("More news");
  expect(html).toContain('<time dateTime="2026-10-24">Oct 24, 2026</time>');
  expect(html).toContain('<span>Updated <time dateTime="2026-10-25">Oct 25, 2026</time></span>');
  expect(html).toMatch(/Test Author<\/span><\/span><span aria-hidden="true"[^>]*>·<\/span><\/span>/);
  expect(html).toMatch(/Oct 24, 2026<\/time><span aria-hidden="true"[^>]*>·<\/span><\/span>/);
  expect(html).toMatch(/Oct 25, 2026<\/time><\/span><span aria-hidden="true"[^>]*>·<\/span><\/span>/);
  expect(html).toContain("data-news-article");
  expect(html).toContain('href="/database/items"');
  expect(html).toContain('<a href="/database/items/2589">Rough Copper Vest</a>');
  expect(html).toContain('<a href="/wiki/test-dungeon">Test Dungeon</a>');
  expect(html).not.toContain('href="/wiki/test-draft"');
  expect(html).toContain("<span>test draft</span>");
  expect(html).toContain("<blockquote");
  expect(html).toContain('href="https://worldofwarcraft.blizzard.com/en-us/news/example"');
  // Its one source is a Blizzard news article, which is never a stored post: no timeline lookup, no "On Everloot".
  expect(timeline.loads).toBe(0);
  expect(html).not.toContain("On Everloot");
  // The body's text runs at reading measure; the column, its headings and an in-article ad keep their width.
  expect(html).toContain('[&amp;_[data-prose]]:leading-[1.75]');
  expect(html).toContain('[&amp;_[data-prose]&gt;:is(p,ul,ol)]:max-w-[48ch]');
  expect(html).toContain('href="/news/older-post"');
  expect(html).toContain('"@type":"NewsArticle"');
  expect(html).not.toContain('"@type":"Article"');
  expect(html).toContain('"author":{"@type":"Organization","name":"Everloot Team"}');
  expect(html).toContain('"headline":"Test Post"');
  expect(html).toContain('"mainEntityOfPage":');
  expect(html).toContain('"publisher":');
  expect(html).toContain('"datePublished":"2026-10-24"');
  expect(html).toContain('"dateModified":"2026-10-25"');
  expect(html).not.toContain('"Person"');
  const meta = await generateMetadata({ params: Promise.resolve({ slug: "test-post" }) });
  expect(meta.robots).toEqual({ index: true, follow: true });
  expect(meta.alternates?.canonical).toBe("/news/test-post");
  expect(meta.openGraph).toMatchObject({ type: "article", publishedTime: "2026-10-24", modifiedTime: "2026-10-25" });
});

test("a post citing a Blizzard forum post links its Everloot page; a post citing only other sites never loads the timeline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-sources-"));
  const post = (slug: string, sources: [string, string][]) => writeFileSync(join(dir, `${slug}.md`), [
    "---", `slug: ${slug}`, `title: ${slug}`, "summary: A summary long enough to read as one.", "author: Everloot Team", "published: 2026-10-25",
    "sources:", ...sources.flatMap(([title, url]) => [`  - title: "${title}"`, `    url: ${url}`]), "status: published", "---", "", "Body.",
  ].join("\n"));
  post("cites-forum", [["Blizzard forums: A Blizzard post", `${cited.url}/`], ["Wowhead: a story", "https://www.wowhead.com/news/1"]]);
  post("third-party", [["Wowhead: a story", "https://www.wowhead.com/news/1"], ["PC Gamer: a column", "https://www.pcgamer.com/a"]]);
  post("blizzard-article", [["Blizzard: an article", "https://news.blizzard.com/en-us/article/1"]]);
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsArticle } = await import("./[slug]/page");
  const render = async (slug: string) => renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug }) }));

  const forum = await render("cites-forum");
  expect(timeline.loads).toBe(1);
  expect(forum).toMatch(/>Blizzard forums: A Blizzard post<\/a> · <a href="\/changes\/us-777-a-blizzard-post"[^>]*>On Everloot<\/a>/);
  // Third-party sources, or a Blizzard host that is not the forums or Bluesky, can never be a stored post.
  for (const slug of ["third-party", "blizzard-article"]) {
    const html = await render(slug);
    expect(html).not.toContain("On Everloot");
    expect(html).toContain('id="sources"');
  }
  expect(timeline.loads).toBe(1);
});

test("a draft or unknown slug is a 404 and is not indexed", async () => {
  fixtures();
  const { default: NewsArticle, generateMetadata } = await import("./[slug]/page");
  for (const slug of ["test-draft", "nope"]) {
    await expect(NewsArticle({ params: Promise.resolve({ slug }) })).rejects.toThrow("404");
    expect((await generateMetadata({ params: Promise.resolve({ slug }) })).robots).toEqual({ index: false, follow: true });
  }
});

test("news keeps third-level headings in the body and the contents at section level", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-headings-"));
  writeFileSync(join(dir, "headings.md"), ["---", "slug: headings", "title: Headings", "summary: A post with nested headings.", "author: Everloot Team", "published: 2026-10-25", "status: published", "---", "", "## First section", "### Details", "Words.", "## Second section", "More words."].join("\n"));
  vi.stubEnv("NEWS_DIR", dir);
  vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsArticle } = await import("./[slug]/page");
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "headings" }) }));
  expect(html).toMatch(/<h3 id="h-1-details"[^>]*>Details<\/h3>/);
  expect(html).not.toContain('href="#h-1-details"');
  expect(html).toContain('href="#h-0-first-section"');
  expect(html).toContain('href="#h-3-second-section"');
});

test("the feed lists the published posts newest first with their pages as links", async () => {
  fixtures();
  const { GET } = await import("./feed.xml/route");
  const res = await GET();
  expect(res.headers.get("Content-Type")).toContain("application/rss+xml");
  const body = await res.text();
  expect(body).toContain("<title>Everloot news</title>");
  expect(body.indexOf("<title>Test Post</title>")).toBeLessThan(body.indexOf("<title>Older Post</title>"));
  expect(body).toContain("<link>https://everloot.app/news/test-post</link>");
  expect(body).toContain("<category>site</category>");
  expect(body).not.toContain("Test Draft");
  expect(body).toContain(`<pubDate>${new Date("2026-10-24").toUTCString()}</pubDate>`);
});

test("posts with a hero get card thumbnails, a featured card and the share image; one without gets the placeholder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-hero-"));
  const post = (slug: string, published: string, hero: string[]) => writeFileSync(join(dir, `${slug}.md`), ["---", `slug: ${slug}`, `title: ${slug}`, "summary: A summary long enough to read as one.", "author: Everloot Team", `published: ${published}`, "tags: [news-recap, forever]", ...hero, "status: published", "---", "", "Body."].join("\n"));
  post("new-one", "2026-10-25", ["hero:", "  src: /news/heroes/new-one/clean.webp", "  alt: The new art", "  thumb: /news/heroes/new-one/card.webp", "  share: /news/heroes/new-one/share.png"]);
  post("mid-one", "2026-10-24", ["hero:", "  src: /news/heroes/mid-one/clean.webp", "  alt: The mid art", "  thumb: /news/heroes/mid-one/card.webp"]);
  post("old-one", "2026-10-23", []);
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsHub } = await import("./page");
  const hub = renderToStaticMarkup(await NewsHub());
  expect(hub.indexOf("data-news-featured")).toBeLessThan(hub.indexOf('href="/news/mid-one"'));
  expect(hub).toMatch(/<img data-news-thumb[^>]*src="\/news\/heroes\/new-one\/card.webp"[^>]*loading="eager"/);
  expect(hub).toMatch(/<img data-news-thumb[^>]*src="\/news\/heroes\/mid-one\/card.webp"[^>]*width="800" height="450"[^>]*loading="lazy"/);
  expect(hub.match(/data-news-thumb-placeholder/g)).toHaveLength(1);
  expect(hub).toContain(">WoW: Forever</span>");
  const { default: NewsArticle, generateMetadata } = await import("./[slug]/page");
  const page = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "new-one" }) }));
  expect(page).toMatch(/<img data-news-hero[^>]*src="\/news\/heroes\/new-one\/clean.webp" alt="The new art" width="1600" height="900"/);
  expect(page).toContain('"image":["https://everloot.app/news/heroes/new-one/share.png"]');
  expect(page).toMatch(/data-related-card[^]*src="\/news\/heroes\/mid-one\/card.webp" alt="The mid art"/);
  expect(page).toMatch(/<footer[^>]*><a href="\/news"[^]*All news<\/a><\/footer>/);
  const meta = await generateMetadata({ params: Promise.resolve({ slug: "new-one" }) });
  expect(meta.openGraph?.images).toEqual([{ url: "/news/heroes/new-one/share.png", width: 1200, height: 675, alt: "The new art" }]);
  const fallback = await generateMetadata({ params: Promise.resolve({ slug: "mid-one" }) });
  expect(fallback.openGraph?.images).toEqual([{ url: "/news/heroes/mid-one/clean.webp", width: 1600, height: 900, alt: "The mid art" }]);
});

test("cards name the publishers a post cites, mark an unconfirmed post with the dashed edge, and keep WoW's casing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-cards-"));
  const post = (slug: string, published: string, extra: string[]) => writeFileSync(join(dir, `${slug}.md`), ["---", `slug: ${slug}`, `title: ${slug}`, "summary: A summary long enough to read as one.", "author: Everloot Team", `published: ${published}`, ...extra, "status: published", "---", "", "Body."].join("\n"));
  post("lead", "2026-10-26", ["tags: [datamine, unconfirmed]", "sources:", '  - title: "Wowhead: a story"', "    url: https://www.wowhead.com/news/1"]);
  post("cited", "2026-10-25", ["tags: [wow-forever]", "sources:", '  - title: "Blizzard: an article"', "    url: https://news.blizzard.com/a", '  - title: "Blizzard forums: a thread"', "    url: https://us.forums.blizzard.com/en/wow/t/x/1"]);
  post("plain", "2026-10-24", ["tags: [site]"]);
  post("blue", "2026-10-23", ["tags: [blue-post, forever]"]);
  post("own", "2026-10-22", ["tags: [site]", "sources:", "  - title: Item database", "    url: https://everloot.app/database/items", "  - title: Database sitemap", "    url: https://everloot.app/database-sitemap.xml"]);
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsHub } = await import("./page");
  const hub = renderToStaticMarkup(await NewsHub());
  const card = (slug: string) => hub.slice(hub.indexOf(`href="/news/${slug}"`), hub.indexOf("</a>", hub.indexOf(`href="/news/${slug}"`)));
  // Publisher names on the featured card and the grid's cards.
  expect(card("lead")).toContain('<p data-news-sources="true" class="text-meta text-muted">Source: Wowhead</p>');
  expect(card("cited")).toContain('<p data-news-sources="true" class="text-meta text-muted mt-auto pt-1">Source: Blizzard, Blizzard forums</p>');
  expect(card("plain")).not.toContain("data-news-sources");
  // A post citing Everloot's own pages names Everloot as its source, not the site's host.
  expect(card("own")).toContain(">Source: Everloot</p>");
  expect(hub).not.toContain("everloot.app</p>");
  // Dashed means unconfirmed; the chip says so to a screen reader too.
  expect(card("lead")).toMatch(/<span data-news-chip="true" title="Unconfirmed" class="[^"]*border-dashed border-edge">Datamine<span class="sr-only">, unconfirmed<\/span><\/span>/);
  expect(card("cited")).toMatch(/<span data-news-chip="true" class="[^"]*border-line">WoW: Forever<\/span>/);
  expect(hub).not.toContain(">Wow forever<");
  // Everloot's post about a Blizzard post is not itself a blue post.
  expect(card("blue")).toMatch(/<span data-news-chip="true" class="[^"]*border-line">About a blue post<\/span>/);
});

test("a post's tags read as words, not slugs: the game by its name, the same label once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-tags-"));
  writeFileSync(join(dir, "tagged.md"), ["---", "slug: tagged", "title: Tagged", "summary: A summary long enough to read as one.", "author: Everloot Team",
    "published: 2026-10-23", "tags: [blue-post, forever, wow-forever, news-recap]", "status: published", "---", "", "Body."].join("\n"));
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsArticle } = await import("./[slug]/page");
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "tagged" }) }));
  const tags = [...html.matchAll(/<span data-news-tag="true"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  expect(tags).toEqual(["About a blue post", "WoW: Forever", "News recap"]);
  expect(html).not.toMatch(/>(?:blue-post|forever|wow-forever|news-recap)</);
});

test("news mounts no ads, including a CSS-hidden rail, with an AdSense client configured", async () => {
  fixtures();
  vi.stubEnv("NEXT_PUBLIC_ADSENSE_CLIENT", "ca-pub-test");
  const { default: NewsArticle } = await import("./[slug]/page");
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "test-post" }) }));
  expect(html).not.toContain("data-reading-rail");
  expect(html).not.toContain("data-ad-slot");
  expect(html).not.toContain("data-ad-end-of-article");
  expect(html).not.toContain("data-ad-in-article");
});

test("no ad markup at all without an AdSense client", async () => {
  fixtures();
  const { default: NewsArticle } = await import("./[slug]/page");
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "test-post" }) }));
  expect(html).not.toContain("adsbygoogle");
});

// Reviewed editorial revisions, with hero metadata excluded from the hashes.
const CORPUS = {
  "wow-forever-beta-stats-8-million-characters": "ae65aa7c21bafe46634a0984087cbd138a64eb4c9f2eb73833ef87cb27d81313",
  "wow-forever-launch-week-checklist-nov-4": "29b8cdfaa1923c08cfd18f65b16ec211ea64edfa4759d94341357283f928bfac",
  "wow-forever-layering-world-refresh-fixes": "c009712f88aceb6b144045abf0048d6aed008dd0ddac030814384b6ead175a66",
  "wow-forever-4-month-patch-cadence": "5b7d9982b39d9ae78f77a7fd187f70f88203d2d6a576c6c369cf88e93d9f9ab8",
  "datamined-30-xp-potions-patch-12-1-7-not-forever": "7abd75147282a5dbe7fdb1402272fb6f7c563adaa67e3eff3d38ba0e5d964035",
  "item-names-are-live": "f76f222209e2bd46d5b4fb5ca5836ced6c55ed158016340dfcc6d4c0859782bc",
  "wow-forever-beta-closed-priority-fixes-podcast": "f4a7e82971211c8b3a7942e8be6360dafbb770eddaff55e1c2afd9cf29e09a34",
  "wow-forever-beta-ends-world-bosses-legendaries-scourge": "22a42bc8330ab9089341613b0d7d7dfe35bae8ea10a13130baeaaaf72cd484f7",
  "wow-forever-beta-over-endgame-question": "2140d316d578b43684c8a306c135aba9a36434301b9687fdf1f3454f206f49a8",
  "wow-forever-character-creation-opens-tomorrow-checklist": "f73c200327bd9fdbd8b0c15066727329d83e5f7b8d3a94c57b7ee2823513d847",
  "wow-forever-journey-episode-1-norway": "132576ceda1e06c3c133f56e71c619c519e185b843b51fd37152c49e270166c8",
  "wow-forever-molten-core-new-mechanics-raid-tease": "b6818e0676dd755c7ce02576c7ce4cbad5a5c610c44f25210c1ebb57d94e8d4a",
  "wow-forever-racial-changes-character-creation": "a8edd37f4b05ec0b872304ac49493f7bea5c3c12eaa4cf2480dc1e552a84e742",
  "wow-forever-restricted-name-bug-fix": "345eae53307068917a95ed036ae00665f4d11f1961e5b36fb2d0b2fd289f0a0d",
  "wow-forever-name-reservations-how-to-reserve": "e6ef0ebd510cc478ff17bea1667f8d82d41601739f92ceeca652487219b48e53",
  "wow-forever-two-part-names-explained": "f2eabd19f8208c26f142f6dbee7365c89f83963e348fccde73eaebb935cd296e",
  "wow-forever-rulesets-explained-pvp-rp-pvp-hardcore": "196c39b9beb38b1076917ba209ccc1e5c63a3cf7e7d826cefde81008c9db3806",
  "wow-weekly-forever-name-reservations-zulaman-hallows-end": "64c5c8d7dff54cbeaa1b1030179939e01207d0a92e79b5b59b655e3f4c8815be",
  "wow-forever-raids-dec-9-onyxia-attunement": "8ca6d5ca2391715f47279a997bc8450eefd3865c2297cef2c211c09b1c0a3abd",
  "wow-forever-fishing-guide-catch-rates": "4f97a1163c6dedaaf1cba73784c11deb5c7075096914e7419c6e41b27e12c6c8",
  "wow-forever-disenchanting-guide-green-armor": "606cb1d312e05a64784d831e844aeb6ead8202fa57a23ad10be3fec07309d475",
  "wow-forever-raid-week-boss-loot-tables": "0e777e73d81b24f8a1bfbb353b6f5f1ab76d3821adb71d6f7d53a736728b0076",
  "wow-forever-raids-live-dec-9-hotfix-recap": "4c1385868c569e34b343041b5cf427cab6583b9e9447767ed268be362c5ddaf6",
  "wow-forever-most-played-class-race-census": "8980a050678605a82c3ddedfb17b52e85d9a61e596169722bb0b34197ca716c7",
  "wow-forever-drakefire-amulet-onyxia-attunement-guide": "f3d9126d1989423bbd1e58d171d651c0bc8c8568ea3b8e961bdf6117863a5d7b",
  "wow-forever-raid-nerfs-loot-buffs-healer-tuning": "579d429df12c60364441adf7d2e89b71bb31a47d7a764bb0500f378694efafa0",
  "wow-forever-mining-guide-pyrite-drop-rates": "c0bf1025ed71f4f557320f2db2093027e417c97fd9fd890ad6674ecf0ef2e26f",
  "wow-forever-level-60-census-leveling-pace": "47449ed931e1ef296b7b4ef85d9df39da8f6a2514e5aa43b78ed3f19dfdb522e",
  "wow-forever-mage-buffs-dec-22-hotfix-recap": "de2b6ebdd6ade2de901efc00c199afb8c667280ca2080a6c2009324d37a2a052"
};

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const THIS_FILE = relative(REPO, fileURLToPath(import.meta.url)).replaceAll("\\", "/");
// The floor for the corpus clock: the last review.
const REVIEWED_AT = Date.parse("2026-12-22T16:31:00Z");

// The hash of a post's source with its hero block left out, as pinned in CORPUS.
const corpusHash = (dir: string, slug: string) => {
  const source = readFileSync(join(dir, `${slug}.md`), "utf8").replace(/\r\n/g, "\n");
  return createHash("sha256").update(source.replace(/^hero:\n(?:  .*\n)+/m, "")).digest("hex");
};

// What an author must change in CORPUS when the published posts and the pin disagree, or "" when they agree.
function corpusReminder(published: string[], pinned: Readonly<Record<string, string>>, hash: (slug: string) => string): string {
  const line = (slug: string) => `  "${slug}": "${hash(slug)}",`;
  const section = (title: string, lines: string[]) => (lines.length ? [title, ...lines.sort()] : []);
  const found = [
    ...section("Add these lines once the post is reviewed:", published.filter((slug) => !Object.hasOwn(pinned, slug)).map(line)),
    ...section("Replace these lines once the changed post is reviewed again:", published.filter((slug) => Object.hasOwn(pinned, slug) && pinned[slug] !== hash(slug)).map(line)),
    ...section("Remove these lines (no longer published):", Object.keys(pinned).filter((slug) => !published.includes(slug)).map((slug) => `  "${slug}"`)),
  ];
  if (!found.length) return "";
  return [`The published news posts no longer match CORPUS in ${THIS_FILE}.`, ...found, "The post counts follow CORPUS; nothing else to bump."].join("\n");
}

// Every post marked published, due or still scheduled, so one dated after the last review cannot slip past the pin.
async function markedPublished(dir: string) {
  const { loadNews } = await import("@/lib/news");
  return [...loadNews(dir).values()].filter((p) => p.status === "published");
}

// A clock at which all of those posts are due.
async function corpusClock(posts: { published: string }[]) {
  const { publishInstant } = await import("@kb/news/post");
  return new Date(Math.max(REVIEWED_AT, ...posts.map((p) => publishInstant(p.published) + 60_000)));
}

const reminders: [string, string[], Record<string, string>, string[]][] = [
  ["nothing when the posts match", ["a"], { a: "hash-a" }, []],
  ["the exact line to add", ["a", "new"], { a: "hash-a" }, ["Add these lines once the post is reviewed:", '  "new": "hash-new",']],
  ["the line to remove", ["a"], { a: "hash-a", gone: "hash-gone" }, ["Remove these lines (no longer published):", '  "gone"']],
  ["the new hash of a changed post", ["a"], { a: "old" }, ["Replace these lines once the changed post is reviewed again:", '  "a": "hash-a",']],
  ["added, changed and removed posts together", ["new", "a"], { a: "old", gone: "hash-gone" }, [
    "Add these lines once the post is reviewed:", '  "new": "hash-new",',
    "Replace these lines once the changed post is reviewed again:", '  "a": "hash-a",',
    "Remove these lines (no longer published):", '  "gone"',
  ]],
];
test.each(reminders)("the corpus reminder gives %s", (_, published, pinned, lines) => {
  const message = corpusReminder(published, pinned, (slug) => `hash-${slug}`);
  expect(message.split("\n").slice(1, -1)).toEqual(lines);
  if (lines.length) expect(message).toContain("CORPUS in web/src/app/news/page.test.tsx.");
  else expect(message).toBe("");
});

test("a published post dated after the last review still needs its CORPUS line", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-corpus-"));
  const post = (slug: string, published: string, status: string) => writeFileSync(join(dir, `${slug}.md`), ["---", `slug: ${slug}`, `title: ${slug}`,
    "summary: A summary long enough to read as one.", "author: Everloot Team", `published: ${published}`, `status: ${status}`, "---", "", "Body."].join("\n"));
  post("reviewed", "2026-10-23", "published");
  post("later", "2027-01-20", "published");
  post("wip", "2026-10-24", "draft");
  const { loadNews, publishedPosts } = await import("@/lib/news");
  const shown = (at: Date) => publishedPosts(loadNews(dir), at).map((p) => p.slug).sort();
  expect(shown(new Date(REVIEWED_AT))).toEqual(["reviewed"]);
  const marked = await markedPublished(dir);
  const reminder = corpusReminder(marked.map((p) => p.slug), { reviewed: corpusHash(dir, "reviewed") }, (slug) => corpusHash(dir, slug));
  expect(reminder).toContain(`  "later": "${corpusHash(dir, "later")}",`);
  expect(reminder).not.toContain("wip");
  expect(shown(await corpusClock(marked))).toEqual(["later", "reviewed"]);
});

test("the reviewed news corpus retains its source and hero across news surfaces", async () => {
  const dir = join(REPO, "kb/news/");
  const marked = await markedPublished(dir);
  expect(corpusReminder(marked.map((p) => p.slug), CORPUS, (slug) => corpusHash(dir, slug))).toBe("");
  vi.setSystemTime(await corpusClock(marked));
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  vi.stubEnv("NEXT_PUBLIC_ADSENSE_CLIENT", "ca-pub-test");
  const { loadNews, publishedPosts, newsSitemapPaths, bodyForPage } = await import("@/lib/news");
  const news = loadNews(dir);
  const posts = publishedPosts(news, new Date());
  const slugs = Object.keys(CORPUS).sort();
  expect(posts.map((p) => p.slug).sort()).toEqual(slugs);
  expect(posts.filter((p) => !p.hero).map((p) => p.slug)).toEqual([]);
  const { default: NewsArticle, generateStaticParams } = await import("./[slug]/page");
  const { default: NewsHub } = await import("./page");
  const { GET } = await import("./feed.xml/route");
  expect(generateStaticParams().map((p) => p.slug)).not.toContain("wow-forever-fishing-guide-catch-rates");
  const hub = renderToStaticMarkup(await NewsHub());
  const rss = await (await GET()).text();
  const sitemap = newsSitemapPaths(news, new Date()).map((p) => p.path);
  expect(hub.match(/data-news-post=/g)).toHaveLength(slugs.length);
  expect(rss.match(/<item>/g)).toHaveLength(slugs.length);
  expect(sitemap).toHaveLength(slugs.length + 1); // the posts plus /news itself
  expect(hub).not.toContain("data-ad-slot");
  for (const post of posts) {
    const href = `/news/${post.slug}`;
    expect(hub).toContain(`href="${href}"`);
    expect(rss).toContain(`<link>https://everloot.app${href}</link>`);
    expect(sitemap).toContain(href);
    const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: post.slug }) }));
    expect(html).toContain(`data-author="true"`);
    if (post.slug === "wow-forever-fishing-guide-catch-rates") {
      expect(html).not.toContain("Updated <time");
      const byline = html.split("data-byline")[1].split("</div>")[0];
      expect(byline.match(/aria-hidden="true"[^>]*>·<\/span><\/span>/g) ?? []).toHaveLength(2);
      expect(byline).toMatch(/href="#sources" data-source-badge[^>]*>Sources<\/a>/);
      expect(html).toMatch(/data-news-tldr[^>]*><p[^>]*><strong>TL;DR:<\/strong>/);
      const hero = html.indexOf("data-news-hero");
      const toc = html.indexOf('aria-label="On this page"');
      expect(toc).toBeGreaterThan(hero);
      expect(toc).toBeLessThan(html.indexOf("data-news-body"));
      const rail = html.split("data-reading-meta")[1].split("</aside>")[0];
      for (const href of ["/tools/professions/fishing", "/addon"]) expect(rail).toContain(`href="${href}"`);
      const actions = html.match(/data-news-cta[^]*?<\/div>/g) ?? [];
      expect(actions).toHaveLength(2);
      expect(actions[0]).toContain('href="/tools/professions/fishing"');
      expect(actions[1]).toContain('href="/addon"');
      expect(html.match(/Help the DB grow/g)).toHaveLength(1);
      expect(html).not.toContain("[!CTA]");
    }
    expect(html.match(/id="sources"/g) ?? []).toHaveLength(post.sources.length ? 1 : 0);
    expect(html.match(/id="related"/g)).toHaveLength(1);
    expect(html.match(/data-related-card=/g)).toHaveLength(3);
    const sources = html.split('aria-labelledby="sources"')[1]?.split("</section>")[0] ?? "";
    for (const source of post.sources) expect(sources).toContain(`href="${source.url.replace(/&/g, "&amp;")}"`);
    expect(html).not.toContain("data-ad-slot");
    expect(html).not.toContain("data-ad-in-article");
    expect(html).not.toContain("data-reading-rail");
    const related = html.split('<section aria-labelledby="related"')[1].split("</section>")[0];
    for (const block of bodyForPage(post).relatedBlocks) {
      if (block.type !== "list") continue;
      for (const run of block.items.flat()) {
        if (run.kind !== "text") continue;
        for (const link of run.text.matchAll(/\]\((\/(?:changes|database\/zones)[^)]*)\)/g)) expect(related).toContain(`href="${link[1]}"`);
      }
    }
  }
  const weekly = news.get("wow-weekly-forever-name-reservations-zulaman-hallows-end")!;
  expect(weekly.hero?.alt).toHaveLength(203);
  expect(news.get("wow-forever-beta-over-endgame-question")?.updated).toBe("2026-10-26");
  expect(news.get("wow-forever-rulesets-explained-pvp-rp-pvp-hardcore")?.updated).toBe("2026-11-01");
});

test("Related mixed items keep authored destinations and CTA while draft and unknown news links stay text", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-related-"));
  writeFileSync(join(dir, "mixed.md"), ["---", "slug: mixed", "title: Mixed", "summary: Related destinations stay together.", "author: Everloot Team", "published: 2026-10-25", "status: published", "---", "Body.", "## Related", "- [Self](/news/mixed)", "- [Missing](/news/missing) and [Changes](/changes)", "- [Draft](/news/test-draft) and [Zone](/database/zones/12)", "", "**Try:** [calculator](/tools/talents)."].join("\n"));
  writeFileSync(join(dir, "test-draft.md"), readFileSync(join(FIXTURES, "test-draft.md"), "utf8"));
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsArticle } = await import("./[slug]/page");
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "mixed" }) }));
  expect(html.match(/id="related"/g)).toHaveLength(1);
  for (const href of ["/changes", "/database/zones/12", "/tools/talents"]) expect(html).toContain(`href="${href}"`);
  for (const href of ["/news/missing", "/news/test-draft", "/news/mixed"]) expect(html).not.toContain(`href="${href}"`);
  expect(html).toContain("Missing and");
  expect(html).toContain("Draft and");
  expect(html).toContain("Try:");
});

test("a figure draws a lazy image at its fixed size with its alt text and an optional caption; one the check refuses draws nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-figures-"));
  writeFileSync(join(dir, "figures.md"), ["---", "slug: figures", "title: Figures", "summary: A post with figures.", "author: Everloot Team", "published: 2026-10-25", "status: published", "---", "Before the map.", "", '![The zone map with the camps marked](/news/figures/figures/map.webp "Where the camps are")', "", "![A camp at dusk](/news/figures/figures/camp.webp)", "", "![Elsewhere](https://example.com/a.webp)", "", "![](/news/figures/figures/no-alt.webp)", "", "After the map."].join("\n"));
  vi.stubEnv("NEWS_DIR", dir); vi.stubEnv("WIKI_DIR", WIKI);
  const { default: NewsArticle } = await import("./[slug]/page");
  const html = renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "figures" }) }));
  const figures = html.match(/<figure data-news-figure[^]*?<\/figure>/g) ?? [];
  expect(figures).toHaveLength(2);
  expect(figures[0]).toMatch(/<img src="\/news\/figures\/figures\/map\.webp" alt="The zone map with the camps marked" width="1600" height="900" loading="lazy" decoding="async"/);
  expect(figures[0]).toMatch(/<figcaption[^>]*>Where the camps are<\/figcaption>/);
  expect(figures[1]).toContain('alt="A camp at dusk"');
  expect(figures[1]).not.toContain("<figcaption");
  for (const refused of ["example.com", "no-alt", "Elsewhere"]) expect(html).not.toContain(refused);
  expect(html.indexOf("Before the map.")).toBeLessThan(html.indexOf("map.webp"));
  expect(html.indexOf("camp.webp")).toBeLessThan(html.indexOf("After the map."));
});
