import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { unstable_readConfig } from "wrangler";
import { PERPLEXITY_BOT_PER_MINUTE, crawlerLimited, isPerplexityBot } from "./crawler-limit";

const BOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)";
const ask = (agent: string | null, path = "/database/items/19019") =>
  new Request(`https://everloot.app${path}`, { headers: agent === null ? {} : { "user-agent": agent } });
const limiter = (success: boolean) => {
  const limit = vi.fn(async (_: { key: string }) => ({ success }));
  return { limit, env: { PERPLEXITY_BOT_LIMIT: { limit } } };
};

test("under the limit PerplexityBot is served as usual, on one key for the whole crawler", async () => {
  const { limit, env } = limiter(true);
  expect(await crawlerLimited(ask(BOT), env)).toBeNull();
  expect(await crawlerLimited(ask("perplexitybot", "/map?zone=1"), env)).toBeNull();
  expect(limit.mock.calls).toEqual([[{ key: "perplexitybot" }], [{ key: "perplexitybot" }]]);
});

test("over the limit it gets a 429 that says when to come back and is never stored", async () => {
  const response = await crawlerLimited(ask(BOT), limiter(false).env);
  expect(response?.status).toBe(429);
  expect(response?.headers.get("retry-after")).toBe("60");
  expect(response?.headers.get("cache-control")).toBe("no-store");
});

test.each([
  ["a browser", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"],
  ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
  ["OAI-SearchBot", "Mozilla/5.0 (compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot)"],
  ["Perplexity-User", "Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)"],
  ["a longer name", "NotPerplexityBot/1.0 PerplexityBot-Checker/1.0"],
  ["a sentence with a comment inside it", "ExampleClient/1.0 (mentions (legacy) PerplexityBot/1.0)"],
  ["a sentence with an escaped parenthesis", "ExampleClient/1.0 (reference \\) PerplexityBot/1.0 in a note)"],
  ["no user agent", null],
])("%s never reaches the limiter", async (_, agent) => {
  const { limit, env } = limiter(false);
  expect(await crawlerLimited(ask(agent), env)).toBeNull();
  expect(limit).not.toHaveBeenCalled();
});

test.each([
  "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)", // As Perplexity publishes it.
  BOT,
  "Mozilla/5.0 (compatible; PerplexityBot/2.1-beta)",
  "PerplexityBot/1.0 (+https://perplexity.ai/perplexitybot)",
  "Mozilla/5.0 PerplexityBot",
  "(PerplexityBot; compatible)",
  "( PerplexityBot/1.0 )",
  "Mozilla/5.0 (X11) (PerplexityBot/1.0)",
  "Mozilla/5.0 (compatible; PERPLEXITYBOT/1.0",
  "Mozilla/5.0 (compatible (test); PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  "Mozilla/5.0 (a \\) b; PerplexityBot/1.0)",
  "ExampleClient/1.0 (a (b) \\( c) PerplexityBot/1.0",
])("%s is PerplexityBot", (agent) => {
  expect(isPerplexityBot(agent)).toBe(true);
});

test.each([
  "ExampleBrowser.PerplexityBot/1.0",
  "PerplexityBot.Example/1.0",
  "Mozilla/5.0 (compatible; Example+PerplexityBot/1.0)",
  "ExampleClient/PerplexityBot",
  "ExampleClient/1.0 (+https://example.com/PerplexityBot)",
  "ExampleClient/1.0 (+https://example.com/?a=1;PerplexityBot)",
  "ExampleClient/1.0 (+https://example.com/(PerplexityBot))",
  "ExampleClient/1.0 (not PerplexityBot)",
  "ExampleClient/1.0) (not PerplexityBot)",
  "ExampleClient/1.0 (mentions ((very) legacy) PerplexityBot/1.0)",
  "ExampleClient/1.0 (PerplexityBot/1.0 (the old one) is mentioned)",
  "ExampleClient/1.0 (a (b; PerplexityBot/1.0; c) d)",
  "ExampleClient/1.0 (a (b \\) c) PerplexityBot/1.0)",
  "ExampleClient/1.0 (reference \\( PerplexityBot/1.0)",
  "ExampleClient/1.0 (reference \\; PerplexityBot/1.0)",
  "ExampleClient/1.0 (reference \\\\ PerplexityBot/1.0)",
  "ExampleClient/(x)PerplexityBot",
  "Perplexity(x)Bot/1.0",
  "ExampleClient/1.0 (Perplexity(x)Bot/1.0)",
  "PerplexityBot/1.0/2.0",
  "",
])("%s is not PerplexityBot", (agent) => {
  expect(isPerplexityBot(agent)).toBe(false);
});

test("only /robots.txt itself is exempt", async () => {
  const { limit, env } = limiter(false);
  expect(await crawlerLimited(ask(BOT, "/robots.txt"), env)).toBeNull();
  expect(await crawlerLimited(ask(BOT, "/robots.txt?v=2"), env)).toBeNull();
  expect(limit).not.toHaveBeenCalled();
  for (const path of ["/", "/sitemap.xml", "/api/tools", "/robots.txt/x", "/map?next=/robots.txt"]) {
    expect((await crawlerLimited(ask(BOT, path), env))?.status, path).toBe(429);
  }
});

test("a missing or failing limiter serves the request", async () => {
  expect(await crawlerLimited(ask(BOT), {})).toBeNull();
  expect(await crawlerLimited(ask(BOT), undefined)).toBeNull();
  expect(await crawlerLimited(ask(BOT), { PERPLEXITY_BOT_LIMIT: { limit: async () => { throw new Error("down"); } } })).toBeNull();
  expect(await crawlerLimited(ask(BOT), { PERPLEXITY_BOT_LIMIT: { limit: () => { throw new Error("down"); } } })).toBeNull();
});

test.each(["wrangler.jsonc", "wrangler.cron.jsonc"])("%s declares this limiter beside the unchanged people search one", (file) => {
  const config = unstable_readConfig({ config: join(__dirname, "..", "..", file) }, {});
  expect(config.ratelimits).toEqual([
    { name: "PEOPLE_SEARCH_LIMIT", namespace_id: "1001", simple: { limit: 60, period: 60 } },
    { name: "PERPLEXITY_BOT_LIMIT", namespace_id: "2175", simple: { limit: PERPLEXITY_BOT_PER_MINUTE, period: 60 } },
  ]);
});
