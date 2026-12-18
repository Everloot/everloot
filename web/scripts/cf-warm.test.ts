import { afterEach, expect, test, vi } from "vitest";
import { MAX_MS, MAX_PAGES, describeError, rateLimited, releasePages, requestHeaders, requestTimeout, secretValues, sitemapUrls, summarize, warm, warmDeploy } from "./cf-warm.mjs";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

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

test("a deadline-edge timeout never throws: the budget left is a fraction, AbortSignal.timeout takes whole milliseconds", () => {
  // The cause of the RangeError on #2081's deploy: Node rejects a delay that is not an integer.
  expect(() => AbortSignal.timeout(12_345.678)).toThrow(RangeError);
  for (const left of [12_345.678, 29_999.5, 0.4, 0, -3, Number.NaN, Number.POSITIVE_INFINITY, 45_000]) {
    const ms = requestTimeout(left);
    expect(Number.isInteger(ms)).toBe(true);
    expect(ms).toBeGreaterThanOrEqual(1);
    expect(ms).toBeLessThanOrEqual(30_000);
    expect(() => AbortSignal.timeout(ms)).not.toThrow();
  }
  expect(requestTimeout(12_345.678)).toBe(12_345);
  expect(requestTimeout(45_000)).toBe(30_000);
});

test("a request that threw keeps its error name and message, and the summary prints both", () => {
  let thrown: unknown;
  try { AbortSignal.timeout(0.5); } catch (e) { thrown = e; }
  const error = describeError(thrown);
  expect(error).toMatch(/^RangeError: The value of "delay" is out of range/);
  expect(describeError(new TypeError("fetch failed"))).toBe("TypeError: fetch failed");
  expect(describeError(Object.assign(new Error(""), { name: "TimeoutError" }))).toBe("TimeoutError");
  expect(describeError("boom")).toBe("boom");
  const { lines } = summarize([{ url: `${ORIGIN}/x`, status: 0, error, ms: 1 }]);
  expect(lines[1]).toBe(`  ${error} ${ORIGIN}/x`);
});

test("pages that only went unanswered are asked again after a short wait; a 429 without Retry-After still waits a minute", () => {
  const lost = { url: `${ORIGIN}/database/mounts`, status: 0, error: "TypeError: fetch failed", ms: 9 };
  const limited = { url: `${ORIGIN}/database/titles/2-b`, status: 429, ms: 5, retryAfter: null };
  expect(rateLimited([lost])).toEqual({ urls: [lost.url], waitMs: 5_000 });
  expect(rateLimited([lost, limited])).toEqual({ urls: [lost.url, limited.url], waitMs: 60_000 });
  // The short wait is once per page: a page that already had it waits the minute.
  expect(rateLimited([lost], new Set([lost.url]))).toEqual({ urls: [lost.url], waitMs: 60_000 });
  expect(rateLimited([lost], new Set([`${ORIGIN}/other`]))).toEqual({ urls: [lost.url], waitMs: 5_000 });
});

/** A made-up edge-check value with a newline inside, which the header check rejects and quotes. Not a credential. */
const FIXTURE_SECRET = "synthetic-check-4b1e\nfixture-9d27";

/** The error the runtime's own header check throws for that value, with no request sent. */
function headerError(): unknown {
  try {
    new Headers(requestHeaders({ EVERLOOT_EDGE_CHECK: FIXTURE_SECRET }));
  } catch (e) {
    return e;
  }
  throw new Error("expected the header check to reject the fixture");
}

test("a header error never prints the edge-check value; the rest of the diagnosis stays", () => {
  const e = headerError();
  const raw = `${(e as Error).name}: ${(e as Error).message}`;
  // The precondition the scrub exists for: the runtime quotes the value.
  expect(raw.includes("synthetic-check-4b1e") || raw.includes(JSON.stringify(FIXTURE_SECRET).slice(1, -1))).toBe(true);
  const printed = describeError(e, secretValues({ EVERLOOT_EDGE_CHECK: FIXTURE_SECRET }));
  expect(printed).not.toContain("synthetic-check-4b1e");
  expect(printed).not.toContain("fixture-9d27");
  expect(printed).toContain("[redacted]");
  expect(printed.startsWith(`${(e as Error).name}: `)).toBe(true);
  expect(describeError(new TypeError("fetch failed"), secretValues({}))).toBe("TypeError: fetch failed");
});

test("with the real request path, the value is absent from the page summary and from a sitemap failure", async () => {
  vi.stubEnv("EVERLOOT_EDGE_CHECK", FIXTURE_SECRET);
  const thrown = headerError();
  const fake = (failOn: string) => async (input: string | URL) => {
    const url = String(input);
    if (url.includes(failOn)) throw thrown;
    if (url.includes("deploy-check")) return new Response(SHA);
    if (url.endsWith("/sitemap.xml")) return new Response(sitemap("/", "/database/mounts"));
    return new Response("ok");
  };
  const leaks = (text: string) => text.includes("synthetic-check-4b1e") || text.includes("fixture-9d27");

  vi.stubGlobal("fetch", fake("/database/mounts"));
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, sleep: async () => {}, log: () => {} });
  expect(out.ok).toBe(false);
  expect(out.lines[1]).toMatch(/\[redacted\].* https:\/\/everloot\.app\/database\/mounts$/s);
  expect(leaks(out.lines.join("\n"))).toBe(false);
  expect(leaks(JSON.stringify(out.results))).toBe(false);

  vi.stubGlobal("fetch", fake("/sitemap.xml"));
  const failure = await warmDeploy({ origin: ORIGIN, sha: SHA, sleep: async () => {}, log: () => {} }).catch((e: Error) => e);
  expect(failure).toBeInstanceOf(Error);
  expect((failure as Error).message).toMatch(/^the sitemap answered .*\[redacted\]/s);
  expect(leaks((failure as Error).message)).toBe(false);
});

test("an unanswered page gets the short wait once; the second round waits like a 429 and the ceiling holds", async () => {
  const run = clocked((url) => (url.endsWith("/database/mounts") ? { status: 0, error: "TypeError: fetch failed" } : { status: 200 }), 1_000);
  const logged: string[] = [];
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get: run.get, now: run.now, sleep: run.sleep, log: (l: string) => { logged.push(l); } });
  expect(out.ok).toBe(false);
  // Plenty of budget left, so both rounds run: 5 s once, then the minute.
  expect(logged).toEqual(["1 pages answered 429 or not at all; asking again in 5 s", "1 pages answered 429 or not at all; asking again in 60 s"]);
  expect(run.asked.filter((u) => u === `${ORIGIN}/database/mounts`)).toHaveLength(3);
  expect(run.now()).toBeLessThan(MAX_MS);
});

/** A clock that moves only when a page is asked or the pass sleeps, with fractions like performance.now(). */
function clocked(page: (url: string, n: number) => { status: number; error?: string }, slowMs = 90_000) {
  let clock = 0.37;
  const asked: string[] = [];
  const timeouts: number[] = [];
  const get = async (url: string, timeoutMs?: number) => {
    asked.push(url);
    timeouts.push(timeoutMs ?? 30_000);
    if (url.includes("deploy-check")) { clock += 1.21; return { url, status: 200, body: SHA, ms: 1 }; }
    if (url === `${ORIGIN}/sitemap.xml`) { clock += 1.13; return { url, status: 200, body: sitemap("/", "/database/mounts", "/map"), ms: 1 }; }
    clock += url === `${ORIGIN}/` ? slowMs : 100.29;
    const answer = page(url, asked.filter((u) => u === url).length);
    return { url, status: answer.status, error: answer.error, body: "", ms: 1, retryAfter: null };
  };
  const sleep = async (ms: number) => { clock += ms; };
  return { asked, timeouts, get, sleep, now: () => clock };
}

test("#2081's sequence: a 503, then an error on the re-ask with under a minute left, then 200 passes the run", async () => {
  const rangeError = 'RangeError: The value of "delay" is out of range. It must be an integer. Received 24698.1';
  const run = clocked((url, n) => {
    if (!url.endsWith("/database/mounts")) return { status: 200 };
    if (n === 1) return { status: 503 };
    if (n === 2) return { status: 0, error: rangeError };
    return { status: 200 };
  });
  const logged: string[] = [];
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get: run.get, now: run.now, sleep: run.sleep, log: (l: string) => { logged.push(l); } });
  expect(out.ok).toBe(true);
  expect(out.lines).toEqual(["3 pages, 3 answered 200, p95 1 ms"]);
  expect(run.asked.filter((u) => u === `${ORIGIN}/database/mounts`)).toHaveLength(3);
  expect(logged).toEqual(["1 pages answered 503; asking again in 5 s", "1 pages answered 429 or not at all; asking again in 5 s"]);
  expect(run.now()).toBeLessThan(MAX_MS);
  // Every timeout the pass handed out, fractions of the budget included, is one AbortSignal.timeout accepts.
  for (const t of run.timeouts) expect(() => AbortSignal.timeout(requestTimeout(t))).not.toThrow();
  expect(run.timeouts.some((t) => !Number.isInteger(t))).toBe(true);
});

test("a page that never answers after its 503 still fails the run, named by its error message, within the budget", async () => {
  const run = clocked((url, n) => {
    if (!url.endsWith("/database/mounts")) return { status: 200 };
    return n === 1 ? { status: 503 } : { status: 0, error: "TypeError: fetch failed" };
  });
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get: run.get, now: run.now, sleep: run.sleep, log: () => {} });
  expect(out.ok).toBe(false);
  expect(out.lines).toEqual(["3 pages, 2 answered 200, p95 1 ms", `  TypeError: fetch failed ${ORIGIN}/database/mounts`]);
  // The pass, the 503 re-ask and one short re-ask; the minute wait does not fit: bounded, never past the deadline.
  expect(run.asked.filter((u) => u === `${ORIGIN}/database/mounts`)).toHaveLength(3);
  expect(run.now()).toBeLessThan(MAX_MS);
});

test("with too little time left for the short wait, an unanswered page is not asked again and fails", async () => {
  const run = clocked((url, n) => {
    if (!url.endsWith("/database/mounts")) return { status: 200 };
    return n === 1 ? { status: 503 } : { status: 0, error: "TimeoutError: The operation was aborted due to timeout" };
  }, 112_000);
  const out = await warmDeploy({ origin: ORIGIN, sha: SHA, get: run.get, now: run.now, sleep: run.sleep, log: () => {} });
  expect(out.ok).toBe(false);
  expect(out.lines[1]).toBe(`  TimeoutError: The operation was aborted due to timeout ${ORIGIN}/database/mounts`);
  expect(run.asked.filter((u) => u === `${ORIGIN}/database/mounts`)).toHaveLength(2);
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
