import { expect, test } from "vitest";
import { MAX_MS, MAX_PAGES, rateLimited, releasePages, requestHeaders, sitemapUrls, summarize, timeoutSignal, warm, warmDeploy } from "./cf-warm.mjs";

test("with EVERLOOT_EDGE_CHECK set, every request carries it as x-everloot-check; without it, only the user agent", () => {
  expect(requestHeaders({ EVERLOOT_EDGE_CHECK: "s3cret" })).toEqual({ "user-agent": "everloot-deploy-warm", "x-everloot-check": "s3cret" });
  expect(requestHeaders({})).toEqual({ "user-agent": "everloot-deploy-warm" });
  expect(requestHeaders({ EVERLOOT_EDGE_CHECK: "" })).toEqual({ "user-agent": "everloot-deploy-warm" });
});

test("a secret stored with a trailing newline is trimmed: a newline in a header value makes fetch throw", () => {
  const headers = requestHeaders({ EVERLOOT_EDGE_CHECK: "s3cret\r\n" });
  expect(headers["x-everloot-check"]).toBe("s3cret");
  expect(() => new Headers(headers)).not.toThrow();
  expect(requestHeaders({ EVERLOOT_EDGE_CHECK: " \n" })).toEqual({ "user-agent": "everloot-deploy-warm" });
});

test("the sitemap's pages, in order, once each, with escaped ampersands read back", () => {
  const xml = `<?xml version="1.0"?><urlset>
    <url><loc>https://everloot.app/</loc></url>
    <url><loc> https://everloot.app/map </loc></url>
    <url><loc>https://everloot.app/search?q=a&amp;b=1</loc></url>
    <url><loc>https://everloot.app/</loc></url>
  </urlset>`;
  expect(sitemapUrls(xml)).toEqual(["https://everloot.app/", "https://everloot.app/map", "https://everloot.app/search?q=a&b=1"]);
});

test("a run passes only when every page answered 200, and names the ones that did not", () => {
  const good = { url: "https://everloot.app/", status: 200, ms: 40 };
  expect(summarize([good, { ...good, ms: 120 }])).toEqual({ ok: true, lines: ["2 pages, 2 answered 200, p95 120 ms"] });
  const failed = summarize([good, { url: "https://everloot.app/map", status: 503, ms: 900 }, { url: "https://everloot.app/x", status: 0, error: "TimeoutError", ms: 30_000 }]);
  expect(failed.ok).toBe(false);
  expect(failed.lines).toEqual(["3 pages, 1 answered 200, p95 30000 ms", "  503 https://everloot.app/map", "  TimeoutError https://everloot.app/x"]);
});

test("a warm pass asks at most MAX_PAGES pages, however long the sitemap, and names the rest", async () => {
  const urls = Array.from({ length: 1_000 }, (_, n) => `https://everloot.app/p/${n}`);
  const asked: string[] = [];
  const { results, skipped } = await warm(urls, {
    maxPages: 3,
    maxMs: 10_000,
    now: () => 0,
    get: async (url: string) => { asked.push(url); return { url, status: 200, body: "", ms: 1, retryAfter: null }; },
  });
  expect(asked).toEqual(urls.slice(0, 3));
  expect(results).toHaveLength(3);
  expect(skipped).toEqual(urls.slice(3));
  expect(skipped).toHaveLength(1_000 - 3);
  expect(MAX_PAGES).toBeLessThan(1_000);
});

test("a warm pass stops at MAX_MS, so a slow site cannot turn the deploy into a crawl", async () => {
  const urls = Array.from({ length: 100 }, (_, n) => `https://everloot.app/p/${n}`);
  let clock = 0;
  const { results, skipped } = await warm(urls, {
    maxPages: 100,
    maxMs: 25,
    concurrency: 1,
    now: () => clock,
    get: async (url: string) => { clock += 10; return { url, status: 200, body: "", ms: 10, retryAfter: null }; },
  });
  // Three pages start before the 25 ms budget is spent (at 0, 10 and 20 ms); the next would start past it.
  expect(results.map((r) => r.url)).toEqual(urls.slice(0, 3));
  expect(skipped).toEqual(urls.slice(3));
  expect(MAX_MS).toBeLessThanOrEqual(120_000);
});

test("pages left by a limit are named apart and do not fail the run", () => {
  const good = { url: "https://everloot.app/", status: 200, ms: 40 };
  const { ok, lines } = summarize([good], ["https://everloot.app/a", "https://everloot.app/b"]);
  expect(ok).toBe(true);
  expect(lines).toEqual(["1 of 3 pages, 1 answered 200, p95 40 ms", "  2 not checked (warm limit)"]);
});

test("the pages a pass left at 429 are asked again after the longest Retry-After, or a minute when none is given", () => {
  const ok = { url: "https://everloot.app/", status: 200, ms: 40 };
  const a = { url: "https://everloot.app/database/titles/1-a", status: 429, ms: 5, retryAfter: "30" };
  const b = { url: "https://everloot.app/database/titles/2-b", status: 429, ms: 5, retryAfter: null };
  expect(rateLimited([ok, a, b])).toEqual({ urls: [a.url, b.url], waitMs: 30_000 });
  expect(rateLimited([ok, b])).toEqual({ urls: [b.url], waitMs: 60_000 });
  expect(rateLimited([ok, { url: "https://everloot.app/x", status: 503, ms: 9 }])).toEqual({ urls: [], waitMs: 60_000 });
  // A network error (status 0, e.g. a TypeError from fetch) is asked again too; a 503 stays a failure.
  const lost = { url: "https://everloot.app/database/achievements/1", status: 0, error: "TypeError", ms: 9 };
  expect(rateLimited([ok, lost, a])).toEqual({ urls: [lost.url, a.url], waitMs: 30_000 });
});

const ORIGIN = "https://everloot.app";
const SHA = "f8f41f401be50d2e705dc1e9356da082057fe9b9";
const sitemap = (...paths: string[]) => `<?xml version="1.0"?><urlset>${paths.map((p) => `<url><loc>${ORIGIN}${p}</loc></url>`).join("")}</urlset>`;

/** A deploy that answers the commit check and the sitemap, and 200s every page except the ones a test names. */
function fakeDeploy(options: { served?: boolean; sitemapBody?: string; page?: (url: string) => { status: number; retryAfter?: string | null } } = {}) {
  const asked: string[] = [];
  const get = async (url: string) => {
    asked.push(url);
    if (url.includes("deploy-check")) return { url, status: 200, body: options.served === false ? "old" : SHA, ms: 1 };
    if (url === `${ORIGIN}/sitemap.xml`) return { url, status: 200, body: options.sitemapBody ?? sitemap("/", "/map"), ms: 1 };
    const answer = options.page?.(url) ?? { status: 200 };
    return { url, status: answer.status, retryAfter: answer.retryAfter ?? null, body: "", ms: 1 };
  };
  return { asked, get };
}

test("a deploy pass waits for the commit, warms the sitemap and asks a 429 page again after its Retry-After", async () => {
  let first = true;
  const { asked, get } = fakeDeploy({
    page: (url) => {
      if (url.endsWith("/map") && first) { first = false; return { status: 429, retryAfter: "1" }; }
      return { status: 200 };
    },
  });
  const slept: number[] = [];
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, now: () => 0, sleep: async (ms: number) => { slept.push(ms); }, log: () => {} });
  expect(out.ok).toBe(true);
  expect(out.pagesAsked).toBe(2);
  expect(asked.filter((u) => u === `${ORIGIN}/map`)).toHaveLength(2);
  expect(slept).toContain(1_000);
});

test("the commit wait shares the pass's deadline: a deploy that never serves the commit fails instead of crawling", async () => {
  const { get } = fakeDeploy({ served: false });
  let clock = 0;
  const slept: number[] = [];
  await expect(warmDeploy({
    origin: ORIGIN, sha: SHA, get, maxMs: 10, now: () => clock,
    sleep: async (ms: number) => { slept.push(ms); clock += ms; }, log: () => {},
  })).rejects.toThrow(/does not serve/);
  expect(slept).toHaveLength(1);
  expect(slept[0]).toBe(10);
});

test("retries ask no new pages: the unique page count stays within maxPages however many waits a page takes", async () => {
  const { asked, get } = fakeDeploy({ sitemapBody: sitemap("/a", "/b", "/c"), page: () => ({ status: 429, retryAfter: "0" }) });
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, maxPages: 1, now: () => 0, sleep: async () => {}, log: () => {} });
  expect(out.ok).toBe(false);
  expect(out.pagesAsked).toBe(1);
  expect(asked).not.toContain(`${ORIGIN}/b`);
  expect(asked).not.toContain(`${ORIGIN}/c`);
  // The pass and its two retries: bounded, so a rate-limited site cannot keep the deploy running.
  expect(asked.filter((u) => u === `${ORIGIN}/a`)).toHaveLength(3);
});

test("the release pages are /lore and everything under it, not /lorem or a page that mentions lore", () => {
  const urls = [`${ORIGIN}/`, `${ORIGIN}/lore`, `${ORIGIN}/lorem`, `${ORIGIN}/lore/zones/elwynn`, `${ORIGIN}/map?from=lore`];
  expect(releasePages(urls)).toEqual([`${ORIGIN}/lore`, `${ORIGIN}/lore/zones/elwynn`]);
});

test("the lore pages are asked first, one at a time, before the concurrent sample", async () => {
  const { asked, get } = fakeDeploy({ sitemapBody: sitemap("/", "/lore", "/map", "/lore/zones/elwynn", "/database") });
  let inFlight = 0;
  const loreOverlap: number[] = [];
  let sampleOverlap = 0;
  const slowGet = async (url: string) => {
    inFlight++;
    // Lets the other workers of a concurrent pass start before this request answers.
    await new Promise((r) => setTimeout(r, 2));
    if (url.includes("/lore")) loreOverlap.push(inFlight);
    else if (!url.includes("deploy-check") && !url.endsWith("sitemap.xml")) sampleOverlap = Math.max(sampleOverlap, inFlight);
    inFlight--;
    return get(url);
  };
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get: slowGet, now: () => 0, sleep: async () => {}, log: () => {} });
  expect(out.ok).toBe(true);
  expect(out.pagesAsked).toBe(5);
  const pages = asked.filter((u) => !u.includes("deploy-check") && !u.endsWith("sitemap.xml"));
  expect(pages.slice(0, 2)).toEqual([`${ORIGIN}/lore`, `${ORIGIN}/lore/zones/elwynn`]);
  expect(loreOverlap).toEqual([1, 1]);
  expect(sampleOverlap).toBeGreaterThan(1);
});

test("a lore page that answers 500 on the cold pass is asked once more after a short wait, and passes when it answers 200", async () => {
  let cold = true;
  const { asked, get } = fakeDeploy({
    sitemapBody: sitemap("/", "/lore", "/map"),
    page: (url) => {
      if (url.endsWith("/lore") && cold) { cold = false; return { status: 500 }; }
      return { status: 200 };
    },
  });
  const slept: number[] = [];
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, now: () => 0, sleep: async (ms: number) => { slept.push(ms); }, log: () => {} });
  expect(out.ok).toBe(true);
  expect(out.pagesAsked).toBe(3);
  expect(asked.filter((u) => u === `${ORIGIN}/lore`)).toHaveLength(2);
  expect(slept).toEqual([5_000]);
  // The retry is done before the sample starts, so the sample never lands on the cold open.
  const pages = asked.filter((u) => !u.includes("deploy-check") && !u.endsWith("sitemap.xml"));
  expect(pages).toEqual([`${ORIGIN}/lore`, `${ORIGIN}/lore`, `${ORIGIN}/`, `${ORIGIN}/map`]);
});

test("a lore page that answers 500 twice fails the run, named as before", async () => {
  const { asked, get } = fakeDeploy({ sitemapBody: sitemap("/", "/lore", "/map"), page: (url) => ({ status: url.endsWith("/lore") ? 500 : 200 }) });
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, now: () => 0, sleep: async () => {}, log: () => {} });
  expect(out.ok).toBe(false);
  expect(out.lines).toEqual(["3 pages, 2 answered 200, p95 1 ms", `  500 ${ORIGIN}/lore`]);
  expect(asked.filter((u) => u === `${ORIGIN}/lore`)).toHaveLength(2);
});

test("a 500 on a sampled page that is not a lore page is still a failure on the first answer", async () => {
  const { asked, get } = fakeDeploy({ sitemapBody: sitemap("/", "/lore", "/map"), page: (url) => ({ status: url.endsWith("/map") ? 500 : 200 }) });
  const slept: number[] = [];
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, now: () => 0, sleep: async (ms: number) => { slept.push(ms); }, log: () => {} });
  expect(out.ok).toBe(false);
  expect(slept).toEqual([]);
  expect(asked.filter((u) => u === `${ORIGIN}/map`)).toHaveLength(1);
});

test("a page that answers 503 once is asked again after a short wait, and passes when it answers 200", async () => {
  let cold = true;
  const { asked, get } = fakeDeploy({
    sitemapBody: sitemap("/", "/database/coverage", "/map"),
    page: (url) => {
      if (url.endsWith("/database/coverage") && cold) { cold = false; return { status: 503 }; }
      return { status: 200 };
    },
  });
  const slept: number[] = [];
  const logged: string[] = [];
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, now: () => 0, sleep: async (ms: number) => { slept.push(ms); }, log: (l: string) => { logged.push(l); } });
  expect(out.ok).toBe(true);
  expect(out.lines).toEqual(["3 pages, 3 answered 200, p95 1 ms"]);
  expect(out.pagesAsked).toBe(3);
  expect(asked.filter((u) => u === `${ORIGIN}/database/coverage`)).toHaveLength(2);
  expect(slept).toEqual([5_000]);
  expect(logged).toEqual(["1 pages answered 503; asking again in 5 s"]);
});

test("a page that answers 503 twice fails the run, named as before, and is not asked a third time", async () => {
  const { asked, get } = fakeDeploy({ sitemapBody: sitemap("/", "/database/coverage", "/map"), page: (url) => ({ status: url.endsWith("/database/coverage") ? 503 : 200 }) });
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, now: () => 0, sleep: async () => {}, log: () => {} });
  expect(out.ok).toBe(false);
  expect(out.lines).toEqual(["3 pages, 2 answered 200, p95 1 ms", `  503 ${ORIGIN}/database/coverage`]);
  expect(asked.filter((u) => u === `${ORIGIN}/database/coverage`)).toHaveLength(2);
});

test("the lore pages count against the page limit: the sample gets what is left", async () => {
  const { asked, get } = fakeDeploy({ sitemapBody: sitemap("/", "/lore", "/map", "/lore/zones/elwynn", "/database") });
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get, maxPages: 3, now: () => 0, sleep: async () => {}, log: () => {} });
  expect(out.ok).toBe(true);
  expect(out.pagesAsked).toBe(3);
  expect(asked).toContain(`${ORIGIN}/lore`);
  expect(asked).toContain(`${ORIGIN}/lore/zones/elwynn`);
  expect(out.skipped).toEqual([`${ORIGIN}/map`, `${ORIGIN}/database`]);
});

test("the request timeout is a whole number of milliseconds: AbortSignal.timeout throws a RangeError for a fraction or NaN", () => {
  // The time left in a pass is maxMs - (performance.now() - started), which is fractional once under 30 s remain.
  expect(() => AbortSignal.timeout(12_345.678)).toThrow(RangeError);
  expect(() => timeoutSignal(12_345.678)).not.toThrow();
  expect(() => timeoutSignal(0.3)).not.toThrow();
  expect(() => timeoutSignal(Number.NaN)).not.toThrow();
  expect(() => timeoutSignal(Infinity)).not.toThrow();
  expect(() => timeoutSignal(30_000)).not.toThrow();
  expect(() => timeoutSignal(-5)).not.toThrow();
  expect(timeoutSignal(12_345.678).aborted).toBe(false);
});

test("a failed page's error message is printed after its name, and in the sitemap failure; no message, no colon", async () => {
  const failed = summarize([{ url: "https://everloot.app/x", status: 0, error: "RangeError", message: "out of range", ms: 1 }, { url: "https://everloot.app/y", status: 0, error: "TimeoutError", message: "", ms: 1 }]);
  expect(failed.lines.slice(1)).toEqual(["  RangeError: out of range https://everloot.app/x", "  TimeoutError https://everloot.app/y"]);
  const get = async (url: string) => (url.endsWith("/sitemap.xml") ? { url, status: 0, error: "TypeError", message: "fetch failed", ms: 1 } : { url, status: 200, body: "abc", ms: 1 });
  await expect(warmDeploy({ origin: "https://everloot.app", sha: "abc", get, sleep: async () => {} })).rejects.toThrow("the sitemap answered TypeError: fetch failed");
});
