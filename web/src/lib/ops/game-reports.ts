/**
 * In-game reports held for triage (supabase/migrations/20261219140000_player_reports_game_source.sql). A game report
 * never passes a human check, so the filing job skips it until someone on /ops/reports chooses "file"; "dismiss"
 * keeps it private for good. Server only: both calls use the service role.
 */
export const TRIAGE_DECISIONS = ["file", "dismiss"] as const;
export type TriageDecision = (typeof TRIAGE_DECISIONS)[number];
export const TRIAGE_ROUTE = "/ops/reports/triage";

export interface HeldReport {
  id: string;
  createdAt: string;
  area: string;
  tool: string;
  what: string;
  steps: string;
  statusBlock: string;
}

type Env = Record<string, string | undefined>;

function service(env: Env): { url: string; key: string } | null {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url: url.replace(/\/$/, ""), key } : null;
}

async function rpc(name: string, args: Record<string, unknown>, env: Env, fetchImpl: typeof fetch): Promise<unknown> {
  const db = service(env);
  if (!db) throw new Error("reports store not configured");
  const response = await fetchImpl(`${db.url}/rest/v1/rpc/${name}`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { apikey: db.key, authorization: `Bearer ${db.key}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json();
}

/** The reports waiting for a decision, oldest first, or null when the store cannot be read. */
export async function heldReports(env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<HeldReport[] | null> {
  try {
    const rows = await rpc("game_reports_to_triage", { p_limit: 50 }, env, fetchImpl);
    if (!Array.isArray(rows)) return null;
    return rows.map((r: Record<string, unknown>) => ({
      id: String(r.id), createdAt: String(r.created_at), area: String(r.area), tool: String(r.tool),
      what: String(r.what ?? ""), steps: String(r.steps ?? ""), statusBlock: String(r.status_block ?? ""),
    }));
  } catch { return null; }
}

/** "decided" when the report was waiting and now has this decision; "already" when it was decided before (or is gone). */
export async function triageReport(id: string, decision: TriageDecision, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<"decided" | "already" | "failed"> {
  try {
    const answer = await rpc("triage_game_report", { p_id: id, p_decision: decision }, env, fetchImpl);
    return answer === true ? "decided" : answer === false ? "already" : "failed";
  } catch { return "failed"; }
}
