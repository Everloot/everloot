import { NextResponse } from "next/server";
import { jsonBody } from "@/lib/account-shell";
import { authorizeOps } from "@/lib/ops/access";
import { TRIAGE_DECISIONS, triageReport, type TriageDecision } from "@/lib/ops/game-reports";
import { siteUrl } from "@/lib/supabase/server";

/**
 * POST /ops/reports/triage {id, decision: file | dismiss}: an operator's decision on a held in-game report, from
 * /ops/reports. Under /ops, behind the same operator check as the page; same-origin only. Anyone else gets a 404.
 */
export const dynamic = "force-dynamic";
const NO_STORE = { "cache-control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE });

export async function POST(req: Request) {
  if (req.headers.get("origin") !== siteUrl()) return fail(403, "Invalid origin");
  const principal = await authorizeOps(req, "human");
  if (!principal || principal.kind !== "human") return fail(404, "Not found");
  const body = await jsonBody(req);
  if (typeof body !== "object" || body === null || Array.isArray(body) || Object.keys(body).some((k) => k !== "id" && k !== "decision")) {
    return fail(400, "Send a report and a decision.");
  }
  const { id, decision } = body as Record<string, unknown>;
  if (typeof id !== "string" || !UUID.test(id) || !TRIAGE_DECISIONS.includes(decision as TriageDecision)) return fail(400, "Send a report and a decision.");
  const result = await triageReport(id, decision as TriageDecision);
  if (result === "failed") return fail(503, "The decision could not be saved. Try again.");
  if (result === "already") return fail(409, "That report was already decided. Reload the page.");
  return NextResponse.json({ decision }, { headers: NO_STORE });
}
