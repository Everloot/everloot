import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// A post queued for a later day: published, dated ahead, hidden everywhere until 16:30 UTC on its date (9:30 AM in
// Arizona) and there by itself after. Time is the system clock here, so each page is drawn at an exact instant.
// The mock keeps each entry by key and, as production does on a hit, reuses the lifetime the first call stored.
const kept = vi.hoisted(() => ({ calls: [] as { key: string; revalidate: unknown }[], stored: new Map<string, unknown>() }));
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T, key?: string[], opts?: { revalidate?: unknown }) =>
    ((...args: Parameters<T>) => {
      const id = (key ?? []).join(",");
      if (!kept.stored.has(id)) kept.stored.set(id, opts?.revalidate);
      kept.calls.push({ key: id, revalidate: kept.stored.get(id) });
      return fn(...args);
    }) as T,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_noStore: vi.fn(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));
vi.mock("@/lib/changes", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/changes")>()), loadTimeline: async () => [], timelineDegraded: async () => false }));
vi.mock("@/lib/wiki-names", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wiki-names")>()),
  readTokens: async () => ({ tokens: new Map(), degraded: false }),
}));

const DUE = "2026-12-02T16:30:00.000Z";
const at = (iso: string) => vi.setSystemTime(new Date(iso));

function newsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "news-queued-"));
  const post = (slug: string, published: string, status = "published") => writeFileSync(join(dir, `${slug}.md`), [
    "---", `slug: ${slug}`, `title: Title of ${slug}`, `summary: Summary of ${slug}, long enough to read as one.`, "author: Everloot Team", `published: ${published}`, `status: ${status}`, "---", "", "Body.",
  ].join("\n"));
  post("live-post", "2026-11-28");
  post("queued-post", "2026-12-02");
  post("later-post", "2026-12-04");
  post("a-draft", "2026-11-20", "draft");
  return dir;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  kept.calls = [];
  kept.stored.clear();
  vi.stubEnv("NEWS_DIR", newsDir());
  vi.stubEnv("WIKI_DIR", fileURLToPath(new URL("../../test/wiki", import.meta.url)));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

const slugsIn = (html: string) => [...html.matchAll(/href="\/news\/([a-z-]+)"/g)].map((m) => m[1]);

test("before 16:30 UTC on its date the hub, feed, sitemap and static params leave a queued post out; at 16:30 they list it", async () => {
  const { default: NewsHub } = await import("./page");
  const { GET } = await import("./feed.xml/route");
  const { generateStaticParams } = await import("./[slug]/page");
  const { loadNews, newsSitemapPaths } = await import("@/lib/news");

  at("2026-12-02T16:29:59.999Z");
  const hub = renderToStaticMarkup(await NewsHub());
  expect(new Set(slugsIn(hub))).toEqual(new Set(["live-post"]));
  expect(await (await GET()).text()).not.toContain("queued-post");
  expect(newsSitemapPaths(loadNews(), new Date()).map((p) => p.path)).toEqual(["/news", "/news/live-post"]);
  expect(generateStaticParams()).toEqual([{ slug: "live-post" }]);

  at(DUE);
  const live = renderToStaticMarkup(await NewsHub());
  expect(slugsIn(live)).toContain("queued-post");
  expect(slugsIn(live)).not.toContain("later-post");
  const feed = await (await GET()).text();
  expect(feed).toContain("<link>https://everloot.app/news/queued-post</link>");
  expect(feed).not.toContain("later-post");
  expect(newsSitemapPaths(loadNews(), new Date()).map((p) => p.path)).toEqual(["/news", "/news/queued-post", "/news/live-post"]);
  expect(generateStaticParams().map((p) => p.slug).sort()).toEqual(["live-post", "queued-post"]);
});

test("a queued post's page is a 404 with no index until its time, like a draft, and is the page after", async () => {
  const { default: NewsArticle, generateMetadata } = await import("./[slug]/page");
  const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

  at("2026-12-02T09:30:00.000Z"); // 9:30 UTC is 2:30 AM in Arizona, not 9:30.
  for (const slug of ["queued-post", "a-draft"]) {
    await expect(NewsArticle(params(slug))).rejects.toThrow("404");
    expect((await generateMetadata(params(slug))).robots).toEqual({ index: false, follow: true });
  }

  at(DUE);
  const html = renderToStaticMarkup(await NewsArticle(params("queued-post")));
  expect(html).toContain("Title of queued-post");
  expect((await generateMetadata(params("queued-post"))).robots).toEqual({ index: true, follow: true });
  await expect(NewsArticle(params("a-draft"))).rejects.toThrow("404");
});

test("another post's related cards leave a queued post out until its time", async () => {
  const { default: NewsArticle } = await import("./[slug]/page");
  const related = async () => slugsIn(renderToStaticMarkup(await NewsArticle({ params: Promise.resolve({ slug: "live-post" }) })).split('id="related"')[1] ?? "");

  at("2026-12-02T16:29:59.999Z");
  expect(await related()).toEqual([]);
  at(DUE);
  expect(await related()).toEqual(["queued-post"]);
});

test("a page drawn while a post waits is kept only until the post is due, the 404 included", async () => {
  const { default: NewsHub } = await import("./page");
  const { default: NewsArticle } = await import("./[slug]/page");
  const { GET } = await import("./feed.xml/route");
  const revalidates = () => kept.calls.filter((c) => c.key.startsWith("news-next-post")).map((c) => c.revalidate);

  // 30 minutes before: the next due post is queued-post, so the page lives 1800 s (under its hour).
  at("2026-12-02T16:00:00.000Z");
  await NewsHub();
  await GET();
  await expect(NewsArticle({ params: Promise.resolve({ slug: "queued-post" }) })).rejects.toThrow("404");
  await NewsArticle({ params: Promise.resolve({ slug: "live-post" }) });
  expect(revalidates()).toEqual([1800, 1800, 1800, 1800]);

  // A render a second before: the page lives a second, so the next request after 16:30 draws it again.
  kept.calls = [];
  at("2026-12-02T16:29:59.000Z");
  await NewsHub();
  expect(revalidates()).toEqual([1]);

  // Four hours before: more than the page's hour, so it keeps its own.
  kept.calls = [];
  at("2026-12-02T12:30:00.000Z");
  await NewsHub();
  expect(revalidates()).toEqual([]);

  // After queued-post, the next one waiting is later-post (Dec 4).
  kept.calls = [];
  at("2026-12-04T16:00:00.000Z");
  await NewsHub();
  expect(revalidates()).toEqual([1800]);

  // Nothing waiting: nothing lowered.
  kept.calls = [];
  at("2026-12-04T16:30:00.000Z");
  await NewsHub();
  expect(revalidates()).toEqual([]);
});

test("a render close to 16:30 does not inherit the longer lifetime an earlier render stored", async () => {
  const { keepUntilNextPost, loadNews } = await import("@/lib/news");
  const lowered = () => kept.calls.filter((c) => c.key.startsWith("news-next-post")).map((c) => c.revalidate);
  const news = loadNews();

  at("2026-12-02T16:00:00.000Z");
  await keepUntilNextPost(news, new Date());
  expect(lowered()).toEqual([1800]);

  // Same due instant, 1 s left: a different entry, so this render registers 1, not the 1800 stored at 16:00.
  at("2026-12-02T16:29:59.000Z");
  await keepUntilNextPost(news, new Date());
  expect(lowered()).toEqual([1800, 1]);

  // A repeat of the same moment is a hit of its own entry, which is also 1.
  await keepUntilNextPost(news, new Date());
  expect(lowered()).toEqual([1800, 1, 1]);
});

test("a mid-minute render registers the minute below the seconds left, never a lifetime past 16:30", async () => {
  const { keepUntilNextPost, loadNews } = await import("@/lib/news");
  const lowered = () => kept.calls.filter((c) => c.key.startsWith("news-next-post")).map((c) => c.revalidate);
  const news = loadNews();

  at("2026-12-02T16:00:00.000Z");
  await keepUntilNextPost(news, new Date());
  // 1770 s left: the 1740 bucket, its own entry, not the 1800 stored a moment ago and not 1770.
  at("2026-12-02T16:00:30.000Z");
  await keepUntilNextPost(news, new Date());
  expect(lowered()).toEqual([1800, 1740]);
  // Later in the same minute is a hit of that bucket, which stays 1740.
  at("2026-12-02T16:00:45.000Z");
  await keepUntilNextPost(news, new Date());
  expect(lowered()).toEqual([1800, 1740, 1740]);
  // Each lifetime is within the time left at the render that first stored it: 1800 of 1800 s, 1740 of 1770 s.
  expect(1800).toBeLessThanOrEqual((Date.parse(DUE) - Date.parse("2026-12-02T16:00:00.000Z")) / 1000);
  expect(1740).toBeLessThanOrEqual((Date.parse(DUE) - Date.parse("2026-12-02T16:00:30.000Z")) / 1000);
});

test("on the post route only a known published post, queued or live, lowers the lifetime; an unknown slug and a draft keep the page's hour", async () => {
  const { default: NewsArticle } = await import("./[slug]/page");
  const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
  const entries = () => kept.calls.filter((c) => c.key.startsWith("news-next-post"));

  at("2026-12-02T16:00:00.000Z");
  await expect(NewsArticle(params("does-not-exist"))).rejects.toThrow("404");
  await expect(NewsArticle(params("a-draft"))).rejects.toThrow("404");
  expect(entries()).toEqual([]);

  await expect(NewsArticle(params("queued-post"))).rejects.toThrow("404");
  expect(entries().map((c) => c.revalidate)).toEqual([1800]);
  await NewsArticle(params("live-post"));
  expect(entries().map((c) => c.revalidate)).toEqual([1800, 1800]);
});

test("with only a queued post the hub says there are no posts and stays out of search until it is due", async () => {
  const dir = mkdtempSync(join(tmpdir(), "news-queued-only-"));
  writeFileSync(join(dir, "first.md"), ["---", "slug: first", "title: First", "summary: A summary long enough to read as one.", "author: Everloot Team", "published: 2026-12-02", "status: published", "---", "", "Body."].join("\n"));
  vi.stubEnv("NEWS_DIR", dir);
  const { default: NewsHub, generateMetadata } = await import("./page");

  at("2026-12-02T16:29:00.000Z");
  expect(renderToStaticMarkup(await NewsHub())).toContain("No posts yet");
  expect((await generateMetadata()).robots).toEqual({ index: false, follow: true });
  at(DUE);
  expect(renderToStaticMarkup(await NewsHub())).not.toContain("No posts yet");
  expect((await generateMetadata()).robots).toEqual({ index: true, follow: true });
});
