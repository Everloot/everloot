import { validRealm } from "@everloot/protocol";
import { admit } from "@/lib/data-guard";
import { guildsOn } from "@/lib/guild-switch";
import { IN_GAME_GUILD_TTL, loadInGameGuilds } from "@/lib/in-game-guilds";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const unavailable = (status: number) => Response.json({ error: "Guild directory unavailable" }, { status, headers });

export async function GET(request: Request) {
  if (!guildsOn()) return unavailable(404);
  const realm = new URL(request.url).searchParams.get("realm");
  if (!validRealm(realm)) return Response.json({ error: "Invalid realm" }, { status: 400, headers });
  const admitted = await admit(request, "corpus", { anonymousAs: "guild-directory" });
  if (admitted instanceof Response) return admitted;
  try {
    const directory = await loadInGameGuilds(realm);
    if (!directory) return unavailable(503);
    const generatedAt = Math.floor(Date.now() / 1000);
    return Response.json({ schema: 1, ...directory, generatedAt, expiresAt: generatedAt + IN_GAME_GUILD_TTL }, { headers });
  } catch {
    return unavailable(503);
  }
}
