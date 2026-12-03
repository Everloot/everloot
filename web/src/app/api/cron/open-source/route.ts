import { NextResponse } from "next/server";
import { scoredProjects } from "@/data/open-source-projects";
import { openSourceOn, refreshOpenSourceProject } from "@/lib/open-source-store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET is not configured" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  if (!openSourceOn()) return NextResponse.json({ ok: true, skipped: "Open source rankings are disabled" });
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) return NextResponse.json({ ok: false, error: "GITHUB_TOKEN is not configured" }, { status: 503 });

  const now = new Date();
  try {
    const refreshed = [];
    for (const project of scoredProjects) refreshed.push({ project: project.id, seasons: await refreshOpenSourceProject(project, now, token) });
    return NextResponse.json({ ok: true, refreshed });
  } catch (error) {
    console.error("Open source activity refresh failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ ok: false, error: "Open source activity refresh failed" }, { status: 502 });
  }
}
