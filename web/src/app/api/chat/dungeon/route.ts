import { admit } from "@/lib/data-guard";
import { dungeonAnswer } from "@/lib/chat/dungeon-answer";
import { DUNGEON_TOPICS, type DungeonTopic } from "@/lib/chat/dungeons";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("name")?.trim();
  const topic = params.get("topic") as DungeonTopic;
  const headers = { "Cache-Control": "no-store" };
  if (!name || name.length > 120 || !DUNGEON_TOPICS.includes(topic)) return Response.json({ error: "Invalid dungeon lookup." }, { status: 400, headers });
  const access = await admit(request, "drops", { anonymousAs: "mcp" });
  if (access instanceof Response) return access;
  const reply = await dungeonAnswer({ name, topic, spanish: params.get("lang") === "es" });
  return reply ? Response.json(reply, { headers }) : Response.json({ error: "Dungeon not found." }, { status: 404, headers });
}
