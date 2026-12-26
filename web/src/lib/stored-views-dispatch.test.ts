import { expect, test, vi } from "vitest";
import { dispatchSiteHealth, dispatchStoredViews, startStoredViews, SITE_HEALTH_DISPATCH_URL, STORED_VIEWS_DISPATCH_URL } from "./stored-views-dispatch";

const token = { EVERLOOT_VIEWS_DISPATCH_TOKEN: "synthetic-dispatch-value" };

test("without a token nothing is sent or recorded", async () => {
  const fetch = vi.fn();
  const record = vi.fn();
  expect(await dispatchStoredViews({}, fetch, record)).toBe("off");
  expect(await dispatchStoredViews({ EVERLOOT_VIEWS_DISPATCH_TOKEN: "  " }, fetch, record)).toBe("off");
  expect(fetch).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
});

test("with a token it asks GitHub to run the stored-views workflow on main, and records the answer with the token's expiry", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204, headers: { "github-authentication-token-expiration": "2026-12-22 06:42:29 UTC" } }));
  const record = vi.fn(async () => {});
  expect(await dispatchStoredViews(token, fetch, record)).toBe("sent");
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(STORED_VIEWS_DISPATCH_URL);
  expect(new URL(url).origin).toBe("https://api.github.com");
  expect(init.method).toBe("POST");
  expect(JSON.parse(String(init.body))).toEqual({ ref: "main" });
  const headers = init.headers as Record<string, string>;
  expect(headers.authorization).toBe("Bearer synthetic-dispatch-value");
  expect(headers["user-agent"]).toBeTruthy();
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ httpStatus: 204, sent: true, tokenExpiresAt: "2026-12-22T06:42:29.000Z" }));
  expect(JSON.stringify(record.mock.calls)).not.toContain("synthetic-dispatch-value");
});

test("a refusal is recorded, then throws with GitHub's status, so the cron logs it", async () => {
  const fetch = vi.fn(async () => new Response('{"message":"Bad credentials"}', { status: 401 }));
  const record = vi.fn(async () => {});
  await expect(dispatchStoredViews(token, fetch, record)).rejects.toThrow("stored-views dispatch failed (401)");
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ httpStatus: 401, sent: false, tokenExpiresAt: null }));
});

test("a record that cannot be written never fails the start", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await dispatchStoredViews(token, fetch, async () => { throw new Error("R2 down"); })).toBe("sent");
  vi.restoreAllMocks();
});

test("the site-health start uses the same token on the site-health workflow and records nothing", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  expect(await dispatchSiteHealth(token, fetch)).toBe("sent");
  expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe(SITE_HEALTH_DISPATCH_URL);
  expect(SITE_HEALTH_DISPATCH_URL).toContain("/workflows/site-health.yml/dispatches");
  expect(await dispatchSiteHealth({}, fetch)).toBe("off");
  await expect(dispatchSiteHealth(token, vi.fn(async () => new Response("no", { status: 403 })))).rejects.toThrow("site-health.yml dispatch failed (403)");
});

/** GitHub as startStoredViews sees it: its answer to the start, then the run's job at each look. */
function github(start: Response, looks: (Record<string, unknown> | null | number)[] = []) {
  const urls: string[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(`${init?.method ?? "GET"} ${String(input)}`);
    if (init?.method === "POST") return start;
    const look = looks.length > 1 ? looks.shift()! : looks[0];
    return typeof look === "number" ? new Response(null, { status: look }) : Response.json({ total_count: look ? 1 : 0, jobs: look ? [look] : [] });
  });
  return { fetch, urls };
}
const taken = () => Response.json({ workflow_run_id: 4711, run_url: "https://api.github.com/x", html_url: "https://github.com/x" });
const noWait = async () => {};

test.each<[string, (Record<string, unknown> | null | number)[], string]>([
  ["the job is running", [null, { status: "queued" }, { status: "in_progress", conclusion: null }], "started"],
  ["the job already ran", [{ status: "completed", conclusion: "success" }], "started"],
  ["one look failed first", [502, { status: "in_progress", conclusion: null }], "started"],
  ["the job is switched off", [{ status: "completed", conclusion: "skipped" }], "skipped"],
  ["a newer start replaced the run", [{ status: "completed", conclusion: "cancelled" }], "unconfirmed"],
  ["the job waits for the run before it", [{ status: "queued", conclusion: null }], "unconfirmed"],
  ["the run has no job yet", [null], "unconfirmed"],
  ["the run cannot be read", [403], "unconfirmed"],
])("a watched start: %s", async (_name, looks, answer) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { fetch, urls } = github(taken(), looks);
  const record = vi.fn(async () => {});
  const wait = vi.fn(noWait);
  expect(await startStoredViews(token, fetch, record, wait)).toBe(answer);
  expect(JSON.parse(String((fetch.mock.calls[0][1] as RequestInit).body))).toEqual({ ref: "main", return_run_details: true });
  expect(urls[0]).toBe(`POST ${STORED_VIEWS_DISPATCH_URL}`);
  expect(new Set(urls.slice(1))).toEqual(new Set(["GET https://api.github.com/repos/Everloot/everloot/actions/runs/4711/jobs"]));
  expect(record).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ httpStatus: 200, sent: true }));
  // It gives up after half a minute.
  expect(wait.mock.calls.length).toBeLessThanOrEqual(10);
  vi.restoreAllMocks();
});

test("a start that names no run is not confirmed, and a refused one throws", async () => {
  const bare = github(new Response(null, { status: 204 }));
  expect(await startStoredViews(token, bare.fetch, async () => {}, noWait)).toBe("unconfirmed");
  expect(bare.urls).toHaveLength(1);
  const refused = github(new Response("no", { status: 401 }));
  await expect(startStoredViews(token, refused.fetch, async () => {}, noWait)).rejects.toThrow("stored-views dispatch failed (401)");
  const none = github(taken());
  expect(await startStoredViews({}, none.fetch, async () => {}, noWait)).toBe("off");
  expect(none.fetch).not.toHaveBeenCalled();
});

/** GitHub behind a clock: `slow` answers the nth look (from 1), and the test's own clock runs it. */
async function timed(slow: (look: number, signal: AbortSignal | null | undefined) => Promise<Response>, startMs = 0) {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const began = Date.now();
    let look = 0;
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== "POST") return slow(++look, init?.signal);
      await sleep(startMs);
      return taken();
    });
    const run = startStoredViews(token, fetch as typeof globalThis.fetch, async () => {}).then((answer) => ({ answer, ms: Date.now() - began }));
    await vi.runAllTimersAsync();
    return await run;
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); }
}
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const never = () => new Promise<never>(() => {});
const running = () => Response.json({ jobs: [{ status: "in_progress", conclusion: null }] });

test.each<[string, (look: number, signal: AbortSignal | null | undefined) => Promise<Response>, number]>([
  ["looks that take nine seconds and then fail", async () => { await sleep(9000); return new Response(null, { status: 503 }); }, 0],
  ["looks that are never answered", never, 0],
  ["answers whose body never ends", async () => ({ ok: true, json: never }) as unknown as Response, 0],
  ["a slow start before slow looks", async () => { await sleep(9000); return new Response(null, { status: 503 }); }, 8000],
])("the watch ends after 30 seconds with %s", async (_name, slow, startMs) => {
  const { answer, ms } = await timed(slow, startMs);
  expect(answer).toBe("unconfirmed");
  expect(ms).toBeLessThanOrEqual(30_000);
  expect(ms).toBeGreaterThan(20_000);
});

test("a slow look that answers within the 30 seconds still counts, and one that hangs is given up for the next", async () => {
  expect(await timed(async (look) => (look === 1 ? never() : (await sleep(5000), running())))).toEqual({ answer: "started", ms: 21_000 });
});

test.each<[string, Response | null, () => Promise<void>]>([
  ["GitHub never answers the start", null, async () => {}],
  ["the record of the start is never saved", taken(), never],
  ["the body of GitHub's answer never ends", { status: 200, headers: new Headers(), json: never } as unknown as Response, async () => {}],
  ["the body of a refusal never ends", { status: 403, headers: new Headers(), text: never } as unknown as Response, async () => {}],
])("a start that hangs is unconfirmed after 30 seconds: %s", async (_name, start, record) => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const began = Date.now();
    const fetch = vi.fn(async () => start ?? never());
    let ended: { answer: string; ms: number } | undefined;
    void startStoredViews(token, fetch as typeof globalThis.fetch, record).then((answer) => { ended = { answer, ms: Date.now() - began }; });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(ended).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toEqual({ answer: "unconfirmed", ms: 30_000 });
    // Only the start was sent: no run is known to look at.
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); }
});
