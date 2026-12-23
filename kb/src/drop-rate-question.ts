import { readsAsSpanish } from "./spanish.js";

/** Read an item and source only when the question separates their names explicitly. */
export function dropRatePair(question: string): { item: string; source: string } | null {
  const spanish = readsAsSpanish(question);
  const text = question.trim().replace(/^[¿¡\s]+|[?.!\s]+$/g, "").replace(/\s+(?:in|en)\s+(?:wow|world of warcraft):\s*forever$/i, "");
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
  const item = parts[sourceFirst ? 1 : 0]!.replace(/^(?:an? item (?:called|named)|un objeto llamado)\s+/i, "").replace(/^["\u201c«]|["\u201d»]$/g, "");
  const source = parts[sourceFirst ? 0 : 1]!.replace(/^["\u201c«]|["\u201d»]$/g, "");
  const explicitName = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} '\u2018\u2019-]{0,79}$/u;
  const ambiguous = /\b(?:and|or|vs|versus|y|o)\b|\b(?:in|en) (?:wow|retail|classic|dragonflight)\b|^(?:it|this|that|him|her|them|there|ese|esa|ello|él|ella|ellos|ellas|any item|loot)$/i;
  const ambiguousFrench = /\b(?:et|ou)\b|^(?:il|elle|ils|elles|ça)$/iu;
  return [item, source].every((name) => explicitName.test(name) && !ambiguous.test(name) && (!frenchSourceLead || !ambiguousFrench.test(name))) ? { item, source } : null;
}
