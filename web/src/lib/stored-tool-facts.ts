import { loadStoredGuildLadder } from "./guild-ladder-store";
import { hiddenGuildsForIntake, hiddenOnRealm, hiddenPlayersOrNull, withoutHiddenPlayers } from "./guilds";
import { loadSharedFacts } from "./shared-facts-store";

/**
 * The facts behind the guild board, the collection gap and the gold ledger, from the files the stored-views job wrote.
 * The public tools (mcp-mount.ts) and the site's own pages both read them here, so who is hidden and what is shared is
 * decided once. Each is null when its file or a list it must be checked against cannot be read: the caller then says
 * so, and never reads the uploads instead, which can take the whole instance down (#2267).
 */

/** What a page says when its stored file cannot be read: never a zero, never "nothing found". */
export const NOT_AVAILABLE_NOW = "Not available right now. Try again later. This does not mean there is nothing recorded.";

/**
 * The officers' facts without hidden characters. The hide list is read after the file, on every call, so a character
 * hidden since the job ran is left out. With an unreadable list nothing is returned, as an empty board would read as
 * "nothing found". A hidden guild is the caller's to refuse with isGuildHidden, asked after this.
 */
export async function guildBoardFacts() {
  const stored = await loadStoredGuildLadder();
  if (!stored) return null;
  const hidden = await hiddenPlayersOrNull();
  return hidden ? { facts: withoutHiddenPlayers(stored.rollup.facts, hidden), dataAsOf: stored.dataAsOf } : null;
}

/** Whether a guild asked to be hidden, whatever the guild switch says. Null when the list cannot be read: show no board. */
export async function isGuildHidden(guildName: string, realm: string): Promise<boolean | null> {
  const hidden = await hiddenGuildsForIntake();
  return hidden && hiddenOnRealm(hidden, realm, guildName);
}

/** The collection facts players share now: loadSharedFacts checks the current sharing choices on every call. */
export async function collectionGapFacts() {
  const shared = await loadSharedFacts();
  return shared && { facts: shared.collection, dataAsOf: shared.dataAsOf };
}

/** The gold facts players share now, checked the same way. */
export async function goldLedgerFacts() {
  const shared = await loadSharedFacts();
  return shared && { facts: shared.gold, dataAsOf: shared.dataAsOf };
}
