import { presentedKey } from "@/lib/api-keys";
import { characterSecret } from "@/lib/census-intake";
import {
  combatHistoryAppend, combatHistoryChange, combatHistoryTimesCurrent, decodeCombatHistoryCursor,
} from "@/lib/character-combat-history-contract";
import { combatHistorySyncAccount, readCombatHistoryJson } from "@/lib/character-combat-history-http";
import {
  appendOwnerCombatHistory, changeOwnerCombatHistory, combatHistoryOn, loadOwnerCombatHistory,
} from "@/lib/character-combat-history-store";
import { fail, linkAccount, linkSession, NO_STORE } from "@/lib/character-links-store";
import { admit } from "@/lib/data-guard";
import { ownerCharacterKey } from "@/lib/owner-character-tool";
import { unavailable } from "@/lib/private-sync-store";
import { validId } from "@/lib/saved-builds";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Context) {
  try {
    if (!combatHistoryOn()) return fail(404, "Not found");
    const keyed = req.headers.has("authorization");
    const account = keyed ? await ownerCharacterKey(presentedKey(req)) : await linkSession();
    if (account instanceof Response) return account;
    if (keyed) {
      const admitted = await admit(req, "mcp");
      if (admitted instanceof Response) return admitted;
    }
    const { id } = await params;
    if (!validId(id)) return fail(404, "Not found");
    const query = new URL(req.url).searchParams;
    const cursors = query.getAll("before");
    const before = cursors.length === 1 ? decodeCombatHistoryCursor(cursors[0]!) : null;
    if (cursors.length && !before) return fail(400, "Use a valid combat history page cursor.");
    const result = await loadOwnerCombatHistory(account, id, before ?? undefined);
    return result ? Response.json(result, { headers: NO_STORE }) : fail(404, "Not found");
  } catch {
    return unavailable();
  }
}

export async function POST(req: Request, { params }: Context) {
  try {
    if (!combatHistoryOn()) return fail(404, "Not found");
    const account = await combatHistorySyncAccount(req);
    if (account instanceof Response) return account;
    const { id } = await params;
    if (!validId(id)) return fail(404, "Not found");
    const body = await readCombatHistoryJson(req, 160_000);
    if (body instanceof Response) return body;
    const parsed = combatHistoryAppend.safeParse(body);
    if (!parsed.success || !combatHistoryTimesCurrent(parsed.data.entries)) return fail(400, "Send valid combat summaries and the current source proof.");
    const secret = characterSecret();
    if (!secret) return unavailable();
    const result = await appendOwnerCombatHistory(account, id, parsed.data, secret);
    if (result === null) return fail(404, "Not found");
    if (result === "conflict") return fail(409, "Combat history settings changed. Check them before syncing again.");
    return Response.json(result, { headers: NO_STORE });
  } catch {
    return unavailable();
  }
}

export async function PATCH(req: Request, { params }: Context) {
  try {
    if (!combatHistoryOn()) return fail(404, "Not found");
    if (req.headers.has("authorization")) return fail(403, "Use your signed-in browser to change combat history settings.");
    const account = await linkAccount(req, false);
    if (account instanceof Response) return account;
    const { id } = await params;
    if (!validId(id)) return fail(404, "Not found");
    const body = await readCombatHistoryJson(req, 1_000);
    if (body instanceof Response) return body;
    const parsed = combatHistoryChange.safeParse(body);
    if (!parsed.success) return fail(400, "Send enabled, a clear request, or both.");
    const result = await changeOwnerCombatHistory(account, id, parsed.data);
    if (result === null) return fail(404, "Not found");
    if (result === "conflict") return fail(409, "This character is frozen.");
    return Response.json(result, { headers: NO_STORE });
  } catch {
    return unavailable();
  }
}
