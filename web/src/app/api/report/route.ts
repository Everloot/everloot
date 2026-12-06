import { NextResponse } from "next/server";
import { intakeQuota } from "@/lib/intake-quota";
import { readReport, storePlayerReport, turnstileOk } from "@/lib/player-reports";
import { recordUsage } from "@/lib/usage-metrics";

/**
 * POST /api/report: a player's report from /report, without an account. The forms' per-address quota admits it
 * before the body is read; the honeypot, the lengths and the tool list are checked; a Turnstile answer is verified
 * when the site has the key; then `submit_player_report` stores it for the filing job. The answer never echoes the
 * text back.
 */
export const dynamic = "force-dynamic";
const NO_STORE = { "cache-control": "no-store" };

export async function POST(req: Request) {
  try {
    const quota = await intakeQuota.form(req);
    if (!quota.allowed) {
      return NextResponse.json({ ok: false, error: "Too many reports from this address. Try again in a while." },
        { status: 429, headers: { "retry-after": String(quota.retryAfter), ...NO_STORE } });
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Reports are unavailable right now. Try again later." }, { status: 503, headers: { "retry-after": "60", ...NO_STORE } });
  }
  recordUsage("api.report");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "body must be JSON" }, { status: 400, headers: NO_STORE });
  }
  const read = readReport(body);
  if (!read.ok) {
    // A bot that filled the hidden field is told it worked and nothing is kept.
    if (read.status === 200) return NextResponse.json({ ok: true, stored: false }, { headers: NO_STORE });
    return NextResponse.json({ ok: false, error: read.error }, { status: read.status, headers: NO_STORE });
  }
  if (!(await turnstileOk((body as { turnstile?: unknown }).turnstile))) {
    return NextResponse.json({ ok: false, error: "The spam check did not pass. Reload the page and try again." }, { status: 403, headers: NO_STORE });
  }
  const result = await storePlayerReport(read.report, req);
  if (result === "failed") {
    return NextResponse.json({ ok: false, error: "The report could not be saved. Try again in a minute, or post it in Discord." }, { status: 503, headers: { "retry-after": "60", ...NO_STORE } });
  }
  if (result === "refused") {
    return NextResponse.json({ ok: false, error: "The report was refused: check the fields and try again." }, { status: 422, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, stored: result === "stored" }, { headers: NO_STORE });
}
