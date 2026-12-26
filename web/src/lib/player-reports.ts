import reportTools from "@/data/report-tools.json";

/**
 * A player's report from /report: checked here, stored by the `submit_player_report` function
 * (supabase/migrations/20261206120000_player_reports.sql), filed as a public GitHub issue by
 * scripts/file_player_reports.py. The email stays in the table; the issue gets the text, the tool and the block.
 */
export const AREAS = ["addon", "site", "desktop", "data"] as const;
export type Area = (typeof AREAS)[number];
export const WHAT_MIN = 20;
export const WHAT_MAX = 4000;
export const STEPS_MAX = 4000;
export const BLOCK_MAX = 8000;
export const PAGE_MAX = 500;
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export interface PlayerReport {
  area: Area;
  tool: string;
  what: string;
  steps: string;
  statusBlock: string;
  page: string;
  email: string | null;
}

/** The tool slugs the form offers for an area, plus "something-else" for every area. */
export function toolSlugs(area: Area): Set<string> {
  const group = reportTools.groups.find((g) => g.area === area);
  return new Set([...(group?.tools.map((t) => t.slug) ?? []), reportTools.other.slug]);
}

export function isArea(value: unknown): value is Area {
  return typeof value === "string" && (AREAS as readonly string[]).includes(value);
}

/** The report a request body describes, or the reason it is refused. Strings are trimmed; blanks become ''. */
export function readReport(body: unknown): { ok: true; report: PlayerReport } | { ok: false; error: string; status: number } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  // The honeypot: a field no person sees; a filled one is a bot, answered as if stored.
  if (str(b.website)) return { ok: false, error: "stored", status: 200 };
  if (!isArea(b.area)) return { ok: false, error: "choose where it happened", status: 400 };
  const tool = str(b.tool);
  if (!toolSlugs(b.area).has(tool)) return { ok: false, error: "choose the tool", status: 400 };
  const what = str(b.what);
  if (what.length < WHAT_MIN) return { ok: false, error: `say what happened in at least ${WHAT_MIN} characters`, status: 422 };
  if (what.length > WHAT_MAX) return { ok: false, error: `what happened is over ${WHAT_MAX} characters`, status: 422 };
  const steps = str(b.steps);
  if (steps.length > STEPS_MAX) return { ok: false, error: `the steps are over ${STEPS_MAX} characters`, status: 422 };
  const statusBlock = typeof b.statusBlock === "string" ? b.statusBlock.replace(/\r\n?/g, "\n").trim() : "";
  if (statusBlock.length > BLOCK_MAX) return { ok: false, error: `the pasted block is over ${BLOCK_MAX} characters`, status: 422 };
  const page = str(b.page);
  if (page.length > PAGE_MAX) return { ok: false, error: `the page is over ${PAGE_MAX} characters`, status: 422 };
  const email = str(b.email);
  if (email && (email.length > 200 || !EMAIL.test(email))) return { ok: false, error: "that email does not look right", status: 422 };
  return { ok: true, report: { area: b.area, tool, what, steps, statusBlock, page, email: email ? email.toLowerCase() : null } };
}

/**
 * A one-way hash of the caller's address, keyed by the service secret, so a flood can be grouped without keeping
 * addresses. Web Crypto, not node:crypto: this module is also imported by the report form's client component, and
 * the browser bundle cannot carry a Node module.
 */
export async function addressHash(req: Request, secret: string): Promise<string> {
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  if (!ip) return "";
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secret}:${ip}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/**
 * Checks a Turnstile answer with Cloudflare when TURNSTILE_SECRET_KEY is set; without the key the form has no
 * widget and the check passes. A missing token with the key set fails.
 */
export async function turnstileOk(token: unknown, env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (typeof token !== "string" || !token) return false;
  try {
    const response = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
    });
    const data = (await response.json().catch(() => null)) as { success?: unknown } | null;
    return data?.success === true;
  } catch { return false; }
}

export type StoreResult = "stored" | "unconfigured" | "refused" | "failed";

/** Stores a report through the service role. "unconfigured" outside production without Supabase; never throws. */
export async function storePlayerReport(report: PlayerReport, req: Request, env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): Promise<StoreResult> {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return env.NODE_ENV === "production" ? "failed" : "unconfigured";
  try {
    const response = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/submit_player_report`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        p_area: report.area, p_tool: report.tool, p_what: report.what, p_steps: report.steps, p_status_block: report.statusBlock,
        p_page: report.page, p_email: report.email, p_ip_hash: await addressHash(req, key), p_user_agent: (req.headers.get("user-agent") ?? "").slice(0, 300),
      }),
    });
    if (response.ok) return "stored";
    return response.status >= 400 && response.status < 500 ? "refused" : "failed";
  } catch { return "failed"; }
}

/** A report the addon queued and an uploader sent in an upload (`bug_report`): the fields the RPC takes. */
export interface GameReport {
  reportId: string;
  area: Area;
  tool: string;
  what: string;
  steps?: string;
  block?: string;
}

export type GameStoreResult = "stored" | "duplicate" | "capped" | "unconfigured" | "failed";

/** Why a game report the protocol accepted is still refused, or null: the same tool list and length as the form. */
export function gameReportProblem(report: GameReport): string | null {
  if (!toolSlugs(report.area).has(report.tool)) return "This report names a tool the report form does not offer.";
  if (report.what.trim().length < WHAT_MIN) return `Say what happened in at least ${WHAT_MIN} characters.`;
  return null;
}

/**
 * A keyed one-way hash (HMAC-SHA-256) of the install id, used only to count the daily cap and to store a re-sent report
 * once. The install id itself is never written to the reports table. The key is its own server-held secret
 * (`GAME_REPORT_HASH_KEY`), not the Supabase credential, so rotating that credential keeps every install's cap and
 * duplicate check, while a client-chosen install id still cannot be matched to its stored hash without the key.
 */
export async function installHash(installId: string, hashKey: string): Promise<string> {
  const subtle = globalThis.crypto.subtle;
  const key = await subtle.importKey("raw", new TextEncoder().encode(hashKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await subtle.sign("HMAC", key, new TextEncoder().encode(`everloot:game-report:${installId}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/**
 * Stores a game report through `submit_game_report`, which holds it for triage on /ops/reports and keeps at most
 * 5 per install a day. Without Supabase or `GAME_REPORT_HASH_KEY`: "unconfigured" outside production, "failed" in it
 * (the report is refused and stays queued in the addon); never throws.
 */
export async function storeGameReport(report: GameReport, installId: string, env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): Promise<GameStoreResult> {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const hashKey = env.GAME_REPORT_HASH_KEY?.trim();
  if (!url || !key || !hashKey) return env.NODE_ENV === "production" ? "failed" : "unconfigured";
  try {
    const response = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/submit_game_report`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        p_install_hash: await installHash(installId, hashKey), p_client_report_id: report.reportId, p_area: report.area,
        p_tool: report.tool, p_what: report.what.trim(), p_steps: (report.steps ?? "").trim(),
        p_status_block: (report.block ?? "").replace(/\r\n?/g, "\n").trim(),
      }),
    });
    if (!response.ok) return "failed";
    const answer = await response.json().catch(() => null);
    return answer === "stored" || answer === "duplicate" || answer === "capped" ? answer : "failed";
  } catch { return "failed"; }
}
