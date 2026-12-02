import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { PostFrontMatter, publishInstant } from "@kb/news/post";
import { hubIndexable, isLive, loadNews, newsSitemapPaths, nextPostCache, publishedPost, publishedPosts, relatedPosts, renderNewsFeed, secondsUntilNextPost } from "./news";

function news(posts: [slug: string, published: string, status?: string][]) {
  const dir = mkdtempSync(join(tmpdir(), "news-schedule-"));
  for (const [slug, published, status = "published"] of posts) {
    writeFileSync(join(dir, `${slug}.md`), ["---", `slug: ${slug}`, `title: ${slug}`, "summary: A summary long enough to read as one.", "author: Everloot Team", `published: ${published}`, `status: ${status}`, "---", "", "Body."].join("\n"));
  }
  return loadNews(dir);
}

const BEFORE = new Date("2026-12-02T16:29:59.999Z");
const AT = new Date("2026-12-02T16:30:00.000Z");

test("a date-only published value is 16:30 UTC on that date, which is 9:30 AM in Arizona", () => {
  expect(publishInstant("2026-12-02")).toBe(Date.UTC(2026, 11, 2, 16, 30));
  expect(PostFrontMatter.shape.published.parse("2026-12-02")).toBe("2026-12-02");
  // Arizona keeps UTC-7 all year: the same wall time in July.
  expect(new Date(publishInstant("2026-07-02")).toLocaleString("en-US", { timeZone: "America/Phoenix", hour12: false, hour: "2-digit", minute: "2-digit" })).toBe("09:30");
});

test("a published post is hidden until the instant and shown from it, by clock", () => {
  const n = news([["queued", "2026-12-02"]]);
  expect(isLive(n.get("queued")!, new Date("2026-12-02T00:00:00.000Z"))).toBe(false);
  expect(publishedPosts(n, BEFORE)).toEqual([]);
  expect(publishedPost(n, "queued", BEFORE)).toBeNull();
  expect(publishedPosts(n, AT).map((p) => p.slug)).toEqual(["queued"]);
  expect(publishedPost(n, "queued", AT)?.slug).toBe("queued");
  expect(publishedPost(n, "queued", new Date("2026-12-03T00:00:00.000Z"))?.slug).toBe("queued");
});

test("a draft is never shown, whatever the clock says", () => {
  const n = news([["wip", "2026-11-01", "draft"]]);
  expect(publishedPosts(n, new Date("2027-01-01T00:00:00.000Z"))).toEqual([]);
  expect(publishedPost(n, "wip", new Date("2027-01-01T00:00:00.000Z"))).toBeNull();
  expect(secondsUntilNextPost(n, BEFORE)).toBeNull();
});

test("the hub's index flag, the sitemap, the feed and related cards omit a queued post before its time and include it after", () => {
  const n = news([["old", "2026-11-28"], ["queued", "2026-12-02"]]);
  const site = { baseUrl: "https://everloot.app", now: AT };

  expect(hubIndexable(n, BEFORE)).toBe(true);
  expect(hubIndexable(news([["queued", "2026-12-02"]]), BEFORE)).toBe(false);
  expect(hubIndexable(news([["queued", "2026-12-02"]]), AT)).toBe(true);

  expect(newsSitemapPaths(n, BEFORE).map((p) => p.path)).toEqual(["/news", "/news/old"]);
  expect(newsSitemapPaths(n, AT).map((p) => p.path)).toEqual(["/news", "/news/queued", "/news/old"]);

  expect(renderNewsFeed(publishedPosts(n, BEFORE), site)).not.toContain("queued");
  expect(renderNewsFeed(publishedPosts(n, AT), site)).toContain("<link>https://everloot.app/news/queued</link>");

  // Named by the post itself or picked as newest, it is a related card only once due.
  expect(relatedPosts(n, { slug: "old" }, ["queued"], BEFORE)).toEqual([]);
  expect(relatedPosts(n, { slug: "old" }, ["queued"], AT).map((p) => p.slug)).toEqual(["queued"]);
});

test("the wait until the next due post is in whole seconds, never less than one, and ignores posts already due", () => {
  const n = news([["old", "2026-11-28"], ["next", "2026-12-02"], ["later", "2026-12-04"]]);
  expect(secondsUntilNextPost(n, new Date("2026-12-02T16:00:00.000Z"))).toBe(1800);
  expect(secondsUntilNextPost(n, new Date("2026-12-02T16:29:59.500Z"))).toBe(1);
  expect(secondsUntilNextPost(n, AT)).toBe(Math.ceil((publishInstant("2026-12-04") - AT.getTime()) / 1000));
  expect(secondsUntilNextPost(n, new Date("2026-12-04T16:30:00.000Z"))).toBeNull();
});

test("the kept read is keyed by the due instant and the seconds left rounded down to the minute, and only asked for under the page's hour", () => {
  const n = news([["old", "2026-11-28"], ["next", "2026-12-02"], ["later", "2026-12-04"]]);
  const due = String(publishInstant("2026-12-02"));
  expect(nextPostCache(n, new Date("2026-12-02T16:00:00.000Z"))).toEqual({ key: ["news-next-post", due, "1800"], revalidate: 1800 });
  expect(nextPostCache(n, new Date("2026-12-02T16:29:59.000Z"))).toEqual({ key: ["news-next-post", due, "1"], revalidate: 1 });
  expect(nextPostCache(n, new Date("2026-12-02T15:30:01.000Z"))?.revalidate).toBe(3540);
  expect(nextPostCache(n, new Date("2026-12-02T15:30:00.000Z"))).toBeNull();
  expect(nextPostCache(n, new Date("2026-12-04T16:30:00.000Z"))).toBeNull();
  // Later due posts do not move the key off the earliest one.
  expect(nextPostCache(n, new Date("2026-12-04T16:00:00.000Z"))?.key[1]).toBe(String(publishInstant("2026-12-04")));
});

test("the minute bucket rounds down, never exceeds the seconds left, and is at least 1", () => {
  const n = news([["next", "2026-12-02"]]);
  const due = String(publishInstant("2026-12-02"));
  const bucket = (iso: string) => nextPostCache(n, new Date(iso))?.revalidate;
  // Mid-minute: 1770 s left is 1740, not 1770.
  expect(nextPostCache(n, new Date("2026-12-02T16:00:30.000Z"))).toEqual({ key: ["news-next-post", due, "1740"], revalidate: 1740 });
  // Exact minute boundary: the bucket equals the true wait.
  expect(bucket("2026-12-02T16:29:00.000Z")).toBe(60);
  // Final minute: a floor of 1 s, not 0 and not the true 59.
  expect(bucket("2026-12-02T16:29:01.000Z")).toBe(1);
  expect(bucket("2026-12-02T16:29:30.000Z")).toBe(1);
  expect(bucket("2026-12-02T16:29:59.000Z")).toBe(1);
  // Every second of the last hour: lowered no later than the due instant, at least 1 s, and a multiple of 60 until the final minute.
  for (let t = Date.UTC(2026, 11, 2, 15, 30, 1); t < publishInstant("2026-12-02"); t += 1000) {
    const now = new Date(t);
    const left = Math.floor((publishInstant("2026-12-02") - t) / 1000);
    const revalidate = nextPostCache(n, now)!.revalidate;
    expect(revalidate).toBeLessThanOrEqual(left);
    expect(revalidate).toBeGreaterThanOrEqual(1);
    if (left >= 60) expect(revalidate % 60).toBe(0);
  }
  // A sub-second remainder rounds the true wait up, and the bucket still does not pass it.
  expect(nextPostCache(n, new Date("2026-12-02T16:00:00.500Z"))?.revalidate).toBe(1740);
  // Distinct entries across the whole last hour: the minute buckets 3540..60 and the final-minute 1, not one per second.
  const keys = new Set<string>();
  for (let t = Date.UTC(2026, 11, 2, 15, 30, 1); t < publishInstant("2026-12-02"); t += 1000) keys.add(nextPostCache(n, new Date(t))!.key.join(","));
  expect(keys.size).toBeLessThanOrEqual(60);
});
