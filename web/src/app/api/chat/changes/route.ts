import { changeAnswer } from "@/lib/chat/change-answer";
import { CHANGE_TOPICS, type ChangeTopic } from "@/lib/chat/changes";
import { loadTimeline, timelineDegraded } from "@/lib/changes";
import { admit } from "@/lib/data-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const topic = new URL(request.url).searchParams.get("topic") as ChangeTopic;
  const headers = { "Cache-Control": "no-store" };
  if (!CHANGE_TOPICS.includes(topic)) return Response.json({ error: "Invalid change topic." }, { status: 400, headers });
  const access = await admit(request, "drops", { anonymousAs: "mcp" });
  if (access instanceof Response) return access;
  const timeline = await loadTimeline();
  return Response.json(changeAnswer(topic, timeline, await timelineDegraded()), { headers });
}
