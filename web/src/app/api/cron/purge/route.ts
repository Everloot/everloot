import { NextResponse } from "next/server";
import { runStoragePurges } from "@/lib/storage-purge";

/**
 * GET /api/cron/purge: the Worker's Cron Trigger (src/lib/cf-crons.ts, hourly at :23), the storage retention that
 * used to depend on a refresh or crawl finishing. It deletes Blizzard auction rows and house times past 30 days, and
 * armory details, members, characters and guilds past 30 days with rank snapshots past 7, and
 * rows of hidden characters that were in use when they were hidden. The GitHub Actions `purge` job stays as a backup.
 *
 * Same auth as the other cron routes: `Authorization: Bearer $CRON_SECRET`. Missing `SUPABASE_URL` or
 * `SUPABASE_SERVICE_ROLE_KEY` answers 503; a purge that fails answers 500 so the trigger is recorded as failed and
 * retries next hour. A function the migration has not created yet is reported as null, not as a failure.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET is not set" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const result = await runStoragePurges();
  if (!result.ok) {
    console.error("storage purge failed", { reason: result.reason, error: result.error, purged: result.purged });
    return NextResponse.json(result, { status: result.reason === "unconfigured" ? 503 : 500 });
  }
  console.info("storage purge", result.purged);
  return NextResponse.json(result);
}
