import { readsAsSpanish } from "./spanish.js";

type DropPair = { item: string; source: string; observation?: "recorded" | "current-build" };

/** Read an item and source only when the question separates their names explicitly. */
export function dropRatePair(question: string): DropPair | null {
  const spanish = readsAsSpanish(question);
  const text = question.trim().replace(/^[¿¡\s]+|[?.!\s]+$/g, "").replace(/\s+(?:in|en)\s+(?:wow|world of warcraft):\s*forever$/i, "");
  // An unbounded modifier still asks about the exact recorded pair.
  const observation = /^(?:did|does) (.+?)(?: ever)? drop (.+?)(?: ever)?(?: (in (?:this|(?:the )?current) (?:build|patch|version)))?$/iu.exec(text)
    ?? /^(?:suelta|solt[oó]) (.+?)(?: alguna vez)? (?:un|una) (.+?)(?: alguna vez)?(?: (en (?:la versi[oó]n actual|el parche actual)))?$/iu.exec(text);
  if (observation) {
    const pair = namedPair(observation[2]!, observation[1]!);
    const otherScope = /\s(?:during|before|after|since|last|on|in|durante|antes|despu[eé]s|desde|en)\s|\s(?:today|yesterday|recently|anymore|sometimes|often|hoy|ayer|nunca|a veces|antes)$/iu;
    if (!pair || otherScope.test(pair.item) || otherScope.test(pair.source)) return null;
    return { ...pair, observation: observation[3] ? "current-build" : "recorded" };
  }
  const frenchSourceLead = /^[àa] quelle fr[ée]quence (.+)$/iu.exec(text);
  const spanishSourceLead = spanish ? /^qu[eé] tan seguido (?:el |la )?(.+)$/i.exec(text) : null;
  const lead = frenchSourceLead ?? spanishSourceLead ?? (spanish
    ? /^(?:cu[aá]l es (?:la|el) )?(?:tasa|probabilidad|porcentaje)(?: confirmad[oa]| verificad[oa]| registrad[oa]| observad[oa])? de ca[ií]da (?:para|de) (.+)$/i.exec(text)
    : /^(?:what(?:['\u2019]s| is) )?(?:the )?(?:(?:confirmed|verified|recorded|observed) )?drop (?:rate|chance|percentage|percent) (for|from|of) (.+)$/i.exec(text));
  if (!lead) return null;
  const sourceFirst = frenchSourceLead !== null || spanishSourceLead !== null || (!spanish && lead[1]!.toLowerCase() === "from");
  // Bare "de" can be part of a Spanish item name.
  const parts = frenchSourceLead ? lead[1]!.split(/\s+l[âa]che\s+/iu) : spanish
    ? lead[1]!.split(sourceFirst ? /\s+suelta\s+/i : /\s+(?:que suelta|del jefe|de la jefa)\s+/i)
    : lead[2]!.split(sourceFirst ? /\s+for\s+/i : /\s+from\s+/i);
  if (parts.length !== 2) return null;
  return namedPair(parts[sourceFirst ? 1 : 0]!, parts[sourceFirst ? 0 : 1]!, frenchSourceLead !== null);
}

function namedPair(rawItem: string, rawSource: string, french = false): DropPair | null {
  const item = rawItem.replace(/^(?:an? item (?:called|named)|un objeto llamado)\s+/i, "").replace(/^["\u201c«]|["\u201d»]$/g, "");
  const source = rawSource.replace(/^["\u201c«]|["\u201d»]$/g, "");
  const explicitName = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} '\u2018\u2019-]{0,79}$/u;
  const ambiguous = /\b(?:and|or|vs|versus|y|o)\b|\b(?:in|en) (?:wow|retail|classic|dragonflight)\b|^(?:it|this|that|him|her|them|there|ese|esa|ello|él|ella|ellos|ellas|any item|loot)$/i;
  const ambiguousFrench = /\b(?:et|ou)\b|^(?:il|elle|ils|elles|ça)$/iu;
  return [item, source].every((name) => explicitName.test(name) && !ambiguous.test(name) && (!french || !ambiguousFrench.test(name))) ? { item, source } : null;
}
