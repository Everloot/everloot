const FLIGHT_TO = /^comment (?:(?:puis-je |est-ce que je peux )?prendre un vol (?:pour|vers)|aller en vol [àa])\s+(.+)$/iu;
const CURRENT_LEVEL = /^(?:quel (?:est le )?niveau(?: actuel)? (?:de|a)|de quel niveau est)\s+(.+)$/iu;
const ARCHIVE = /^(?:que dit|qu['\u2019]est-ce que dit) (?:la )?warcraft wiki(?: de 2023)? sur\s+(.+)$/iu;
const LOCATION = /^(?:o[ùu] (?:est|se trouve)|o[ùu] (?:puis-je )?trouver)\s+(.+)$/iu;
const ENTRANCE = /^l['\u2019]entr[ée]e (?:de |du |des |d['\u2019])(.+)$/iu;

export function readsAsFrench(question: string): boolean {
  const text = question.trim();
  if (/[¿¡]/u.test(text)) return false;
  return /^(?:bonjour|salut|merci|combien|pourquoi)(?:\s|[!,.?]|$)|^(?:o[ùu] (?:est|sont|se trouve|trouver|puis-je)|comment (?:puis-je|aller|prendre|est-ce|se rendre|me rendre)|quel(?:s|les?)? (?:est|niveau|sont)|de quel niveau|[àa] quelle fr[ée]quence|pour quelle faction|que dit|qu['\u2019]est-ce que)\b/iu.test(text);
}

/** Translate supported intents without changing the player's spelling of a game name. */
export function readFrenchLookup(question: string): { intent: "flight" | "level" | "location" | "archive"; subject: string; query: string } | null {
  const text = question.trim().replace(/\s*\?$/, "");
  const flight = FLIGHT_TO.exec(text);
  if (flight) return { intent: "flight", subject: flight[1]!, query: `How do I fly to ${flight[1]}?` };
  const level = CURRENT_LEVEL.exec(text);
  if (level && !/\b(?:wiki|archives?|anciennement|autrefois|vanilla|classic|20\d\d)\b/iu.test(level[1]!)) {
    return { intent: "level", subject: level[1]!, query: `What level is ${level[1]}?` };
  }
  const location = LOCATION.exec(text);
  if (location) {
    const entrance = ENTRANCE.exec(location[1]!);
    const subject = entrance?.[1] ?? location[1]!;
    return { intent: "location", subject, query: entrance ? `Where is the ${subject} entrance?` : `Where is ${subject}?` };
  }
  const archive = ARCHIVE.exec(text);
  if (archive) return { intent: "archive", subject: archive[1]!, query: `What does the 2023 Warcraft Wiki say about ${archive[1]}?` };
  return null;
}
