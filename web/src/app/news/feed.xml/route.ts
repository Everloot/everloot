import { keepUntilNextPost, loadNews, publishedPosts, renderNewsFeed } from "@/lib/news";

/** RSS of the news posts: the ones shown now (published, and due), newest 50. A queued post joins it at its time. */
export const dynamic = "force-static";
export const revalidate = 900;

export async function GET(): Promise<Response> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://everloot.app";
  const news = loadNews();
  const now = new Date();
  const posts = publishedPosts(news, now);
  // Drawn again when the next queued post is due, not up to 15 minutes later.
  await keepUntilNextPost(news, now);
  return new Response(renderNewsFeed(posts, { baseUrl, now, limit: 50 }), {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=900",
    },
  });
}
