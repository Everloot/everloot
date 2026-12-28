import { freeChatNames } from "@/lib/chat/free-chat";

/**
 * GET /api/chat/free/names: who answers Everloot (free), in the order they are asked; empty while it is off. /chat is a
 * static page, so it asks here when it opens: a provider switched on or off shows at once, with no new build.
 * Names only, never a key, an account or a model.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ names: freeChatNames() }, { headers: { "cache-control": "no-store" } });
}
