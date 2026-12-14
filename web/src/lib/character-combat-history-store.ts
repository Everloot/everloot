import { completionRef, linkRealmKey } from "./character-links";
import {
  COMBAT_HISTORY_PAGE_SIZE, combatHistoryPreflight, combatHistoryReceipt, combatHistoryRows, combatHistoryState,
  encodeCombatHistoryCursor, type CombatHistoryAppend, type CombatHistoryChange, type CombatHistoryCursor,
  type CombatHistoryIdentity,
} from "./character-combat-history-contract";
import { rulesetOf } from "./player-pages";
import { privateSyncOn } from "./private-sync";
import { authQuery } from "./supabase/server";

export const combatHistoryOn = () => privateSyncOn() && process.env.EVERLOOT_COMBAT_HISTORY === "1";

export async function findOwnerCombatHistory(userId: string, identity: CombatHistoryIdentity, secret: string) {
  const { installId, characterKey, realm, name } = identity;
  const result = await authQuery<unknown>("rpc/find_owner_combat_history", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: userId, p_ruleset: rulesetOf(linkRealmKey(realm)), p_realm: realm, p_name: name,
      p_completion_ref: completionRef(installId, characterKey, secret),
    }),
  });
  return result === null ? null : combatHistoryPreflight.parse(result);
}

export async function loadOwnerCombatHistory(userId: string, linkId: string, before?: CombatHistoryCursor) {
  if (!combatHistoryOn()) return null;
  const result = await authQuery<unknown>("rpc/own_character_combat_history", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: userId, p_link_id: linkId, p_before_at: before?.observedAt ?? null, p_before_id: before?.sourceId ?? null,
    }),
  });
  if (result === null) return null;
  const { entries: rows, ...state } = combatHistoryRows.parse(result);
  const entries = rows.slice(0, COMBAT_HISTORY_PAGE_SIZE);
  const next = rows.length > COMBAT_HISTORY_PAGE_SIZE ? encodeCombatHistoryCursor(entries[entries.length - 1]!) : null;
  return { ...state, entries, next };
}

export async function appendOwnerCombatHistory(userId: string, linkId: string, request: CombatHistoryAppend, secret: string) {
  const { sourceRef: { installId, characterKey }, revision, entries } = request;
  const result = await authQuery<unknown>("rpc/append_owner_combat_history", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: userId, p_link_id: linkId, p_completion_ref: completionRef(installId, characterKey, secret),
      p_revision: revision, p_entries: entries,
    }),
  });
  return result === null || result === "conflict" ? result : combatHistoryReceipt.parse(result);
}

export async function changeOwnerCombatHistory(userId: string, linkId: string, change: CombatHistoryChange) {
  const result = await authQuery<unknown>("rpc/set_owner_combat_history", {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId, p_link_id: linkId, p_enabled: change.enabled ?? null, p_clear: change.clear ?? false }),
  });
  return result === null || result === "conflict" ? result : combatHistoryState.parse(result);
}
