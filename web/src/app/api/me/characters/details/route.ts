import { ownerCharacterRoute } from "@/lib/owner-character-tool";

/** A signed-in owner or a bearer key with read:characters. The shared handler verifies each request. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = ownerCharacterRoute;
