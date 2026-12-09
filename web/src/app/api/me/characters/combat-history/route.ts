import { characterSecret } from "@/lib/census-intake";
import { combatHistoryIdentity } from "@/lib/character-combat-history-contract";
import { combatHistorySyncAccount, readCombatHistoryJson } from "@/lib/character-combat-history-http";
import { combatHistoryOn, findOwnerCombatHistory } from "@/lib/character-combat-history-store";
import { fail, NO_STORE } from "@/lib/character-links-store";
import { unavailable } from "@/lib/private-sync-store";

export const dynamic = "force-dynamic";

/** Desktop uses its own SavedVariables proof to find a link without listing the account's characters. */
export async function POST(req: Request) {
  try {
    if (!combatHistoryOn()) return fail(404, "Not found");
    const account = await combatHistorySyncAccount(req);
    if (account instanceof Response) return account;
    const body = await readCombatHistoryJson(req, 2_000);
    if (body instanceof Response) return body;
    const parsed = combatHistoryIdentity.safeParse(body);
    if (!parsed.success) return fail(400, "Send the linked character's current source proof.");
    const secret = characterSecret();
    if (!secret) return unavailable();
    const result = await findOwnerCombatHistory(account, parsed.data, secret);
    return result ? Response.json(result, { headers: NO_STORE }) : fail(404, "Not found");
  } catch {
    return unavailable();
  }
}
