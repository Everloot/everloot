import { ownCharacterArmory } from "@/lib/character-armory";
import { factSections } from "@/lib/character-facts";
import { fail, linkSession, NO_STORE, unavailable } from "@/lib/character-links-store";
import { GOLD_GROUPS } from "@/lib/character-showcase";
import { ownCharacterFacts, ownSyncedLink } from "@/lib/private-sync-store";
import { privateSyncOn } from "@/lib/private-sync";
import { validId } from "@/lib/saved-builds";

export const dynamic = "force-dynamic";

/** The owner’s reported gold and weekly lockouts, plus the professions from their linked Armory. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const account = await linkSession();
    if (account instanceof Response) return account;
    const { id } = await params;
    if (!privateSyncOn() || !validId(id)) return fail(404, "Character details are unavailable.");
    const link = await ownSyncedLink(account, id);
    if (!link) return fail(404, "Character details are unavailable.");
    const [categories, armory] = link.status === "linked"
      ? await Promise.all([ownCharacterFacts(account, id), ownCharacterArmory(account, id)])
      : [[], null];
    const facts = factSections(categories.flatMap((category) => category.consented && category.fact ? [category.fact] : []),
      { catalog: null }, new Date());
    const gold = facts.gold?.state === "shown" ? facts.gold : null;
    const raids = facts.raids?.state === "shown" ? facts.raids : null;
    return Response.json({ id, professions: armory?.character.details?.professions,
      gold: gold && { asOf: gold.asOf, rows: GOLD_GROUPS.flatMap((group) => group.stats.flatMap(({ id, label, money }) => {
        const value = gold.data.stats[id];
        return value === undefined ? [] : [{ id, label, money, value }];
      })) },
      raids: raids && { asOf: raids.asOf, lockouts: raids.data.lockouts.map(({ instance, difficulty, killed, total, resets }) =>
        ({ instance, difficulty, killed, total, resets })) },
    }, { headers: NO_STORE });
  } catch {
    return unavailable();
  }
}
