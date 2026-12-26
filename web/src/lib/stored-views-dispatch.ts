import { tokenExpiry, writeDispatchRecord, type DispatchRecord } from "./stored-views-status";

/**
 * Starts the stored-views job (.github/workflows/stored-views.yml) through GitHub's workflow_dispatch API. The snapshot
 * cron calls it after the heartbeat of a run that added uploads, so the views follow new data within a minute or two.
 * GitHub starts this repository's scheduled runs late or drops them under load; a dispatched run starts at once.
 * The schedule stays as a backstop. EVERLOOT_VIEWS_DISPATCH_TOKEN is a fine-grained token for Everloot/everloot with
 * Actions read and write and nothing else (docs/ENVIRONMENT.md); without it nothing is sent.
 * Each answer is recorded (lib/stored-views-status.ts) with the token's expiry, which GitHub sends on every answer,
 * so /api/health and the site-health check can warn before the token runs out. A failed record never fails the start.
 */
export const STORED_VIEWS_DISPATCH_URL = "https://api.github.com/repos/Everloot/everloot/actions/workflows/stored-views.yml/dispatches";
/**
 * The site-health check (.github/workflows/site-health.yml). Its own 15-minute schedule ran 4 times in the 24 hours to
 * 2026-11-23 03:40 UTC, as GitHub throttles this repository's schedules, so the snapshot cron also starts it once an
 * hour with the same token. The schedule stays: it still runs when the cron Worker itself has stopped.
 */
export const SITE_HEALTH_DISPATCH_URL = "https://api.github.com/repos/Everloot/everloot/actions/workflows/site-health.yml/dispatches";

export async function dispatchStoredViews(
  env: Record<string, string | undefined> = process.env,
  doFetch: typeof fetch = fetch,
  record: (r: DispatchRecord) => Promise<void> = writeDispatchRecord,
): Promise<"sent" | "off"> {
  return dispatchWorkflow(STORED_VIEWS_DISPATCH_URL, env, doFetch, record);
}

/** Starts the site-health check. Nothing is recorded: the stored-views start's record is what /api/health reports. */
export async function dispatchSiteHealth(env: Record<string, string | undefined> = process.env, doFetch: typeof fetch = fetch): Promise<"sent" | "off"> {
  return dispatchWorkflow(SITE_HEALTH_DISPATCH_URL, env, doFetch);
}

/** How long a start may take to be confirmed, the start itself and every read included, and how often it is looked at. */
const START_WAIT_MS = 30_000;
const START_POLL_MS = 3_000;
const START_READ_MS = 10_000;

class NoAnswer extends Error {}

/** `run`'s answer, or a NoAnswer error once `ms` have passed, whatever it is still waiting for; the request is aborted then. */
async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([run(stop.signal), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { const late = new NoAnswer(`no answer within ${ms} ms`); reject(late); stop.abort(late); }, ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts the stored-views job and watches that very run until its job runs. GitHub accepts a start while the job is
 * switched off (STORED_VIEWS_JOB) and then skips it, so an accepted start alone says nothing. "started": the job is
 * running, or already ran. "skipped": it is switched off. "unconfirmed": GitHub took the start, but named no run, or the
 * job was still waiting (for the run before it, or for a runner) when the watch ended, or could not be read, or the start
 * itself was not finished by then. The watch ends START_WAIT_MS after this was called, also in the middle of the start or
 * of a slow read.
 * https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event (return_run_details)
 */
export async function startStoredViews(
  env: Record<string, string | undefined> = process.env,
  doFetch: typeof fetch = fetch,
  record: (r: DispatchRecord) => Promise<void> = writeDispatchRecord,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
): Promise<"started" | "skipped" | "unconfirmed" | "off"> {
  const token = env.EVERLOOT_VIEWS_DISPATCH_TOKEN?.trim();
  if (!token) return "off";
  const deadline = Date.now() + START_WAIT_MS;
  const left = () => deadline - Date.now();
  let run: unknown;
  try {
    run = await within(left(), async () => {
      const res = await sendDispatch(STORED_VIEWS_DISPATCH_URL, token, { ref: "main", return_run_details: true }, doFetch, record);
      return (await res.json().catch(() => null) as { workflow_run_id?: unknown } | null)?.workflow_run_id;
    });
  } catch (err) {
    // A refusal still throws. Out of time, GitHub may have taken the start or not.
    if (!(err instanceof NoAnswer)) throw err;
    console.error("stored-views start not confirmed in time", err);
    return "unconfirmed";
  }
  if (!Number.isSafeInteger(run)) return "unconfirmed";
  for (let look = 0; look < START_WAIT_MS / START_POLL_MS && left() > 0; look++) {
    await wait(Math.min(START_POLL_MS, left()));
    if (left() <= 0) break;
    try {
      const job = await within(Math.min(START_READ_MS, left()), async (signal) => {
        const answer = await doFetch(`https://api.github.com/repos/Everloot/everloot/actions/runs/${run}/jobs`, { headers: headersFor(token), signal });
        if (!answer.ok) throw new Error(`stored-views run read failed (${answer.status})`);
        return (await answer.json() as { jobs?: { status?: string; conclusion?: string | null }[] }).jobs?.[0];
      });
      if (job?.status === "in_progress") return "started";
      if (job?.status === "completed") return job.conclusion === "skipped" ? "skipped" : job.conclusion === "cancelled" ? "unconfirmed" : "started";
    } catch (err) {
      console.error("stored-views start not confirmed yet", err);
    }
  }
  return "unconfirmed";
}

const headersFor = (token: string) => ({
  authorization: `Bearer ${token}`,
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
  // GitHub refuses API requests without a user agent.
  "user-agent": "everloot-cron",
});

async function dispatchWorkflow(
  url: string,
  env: Record<string, string | undefined>,
  doFetch: typeof fetch,
  record?: (r: DispatchRecord) => Promise<void>,
): Promise<"sent" | "off"> {
  const token = env.EVERLOOT_VIEWS_DISPATCH_TOKEN?.trim();
  if (!token) return "off";
  await sendDispatch(url, token, { ref: "main" }, doFetch, record);
  return "sent";
}

/** One start, recorded. Throws when GitHub refuses it. */
async function sendDispatch(
  url: string, token: string, body: { ref: string; return_run_details?: true }, doFetch: typeof fetch, record?: (r: DispatchRecord) => Promise<void>,
): Promise<Response> {
  const res = await doFetch(url, {
    method: "POST",
    headers: { ...headersFor(token), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  // 204 is GitHub's success answer, and 200 when the run was asked for.
  const sent = res.status === 204 || (res.status === 200 && !!body.return_run_details);
  const workflow = url.split("/workflows/")[1]?.split("/")[0] ?? url;
  if (record) {
    try {
      await record({
        at: new Date().toISOString(), httpStatus: res.status, sent,
        tokenExpiresAt: tokenExpiry(res.headers.get("github-authentication-token-expiration")),
      });
    } catch (err) {
      console.error(`${workflow} dispatch record failed`, err);
    }
  }
  // The body of a refusal says why and never holds the token.
  if (!sent) {
    const name = workflow === "stored-views.yml" ? "stored-views" : workflow;
    throw new Error(`${name} dispatch failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  }
  return res;
}
