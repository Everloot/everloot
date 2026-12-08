/**
 * A realm's name as the player reads it, the way the addon's E.RealmLabel and the site's realmLabel (web/src/lib/
 * realms.ts) shorten it: without a leading "CAMWOW " and a region token like "US1 ", with the ruleset word spelled
 * PvE, PvP, RP or RP-PvP. "CAMWOW US1 Realm 4 PvP" is "Realm 4 PvP"; "Forever US PvP" stays as it is. Display only:
 * settings, lookups and the price file keep the full name.
 */
const RULESET_WORDS: Record<string, string> = { pve: "PvE", normal: "PvE", pvp: "PvP", rp: "RP", hardcore: "Hardcore" };

export function realmLabel(name: string): string {
  const full = name.trim();
  const short = full.replace(/^CAMWOW\s+/i, "").replace(/^[A-Z]{2}\d+\s+/, "");
  if (!short) return full;
  const rpPvp = /^(.*?)[\s-]+rp[\s-]?pvp$/i.exec(short);
  if (rpPvp) return rpPvp[1] ? `${rpPvp[1]} RP-PvP` : short;
  const word = /^(.*?)[\s-]+([a-z]+)$/i.exec(short);
  const label = word && RULESET_WORDS[word[2]!.toLowerCase()];
  return label && word![1] ? `${word![1]} ${label}` : short;
}
