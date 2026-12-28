import { readsAsSpanish } from "@kb/spanish";
import { readFrenchLookup } from "@kb/french";

export const LEVEL_REFERENCE = /^(?:it|he|she|they|this|that|[eé]l|ella|ellos|ellas|ese|esa|ahora|actualmente|hoy|il|elle|ils|elles|lui|eux|ça|cela)$/i;

/** A single, explicitly present-tense question about one subject's level. */
export function currentLevelQuestion(question: string): { subject: string; spanish: boolean } | null {
  const french = readFrenchLookup(question);
  if (french?.intent === "level") question = french.query;
  const spanish = readsAsSpanish(question);
  const text = question.trim().replace(/^¿\s*|\?$/g, "").replace(/\s+(?:in|en)\s+(?:wow|world of warcraft):\s*forever$/i, "");
  if (/\b(?:wiki|archive[ds]?|archivos?|lore|historical|hist[oó]ric[oa]s?|was|were|used to|before|era[n]?|ten[ií]a[n]?|antes|classic|retail|vanilla|20\d\d)\b/i.test(text)
    || /\b(?:according to|seg[uú]n|in everloot)\b/i.test(text)) return null;
  const match = spanish
    ? /^(?:(?:de )?qu[eé] nivel (?:es|son|tiene|tienen) (?:actualmente |ahora )?|cu[aá]l es (?:el )?nivel(?: actual)? de )(.+)$/i.exec(text)
    : /^(?:what level (?:is|are) |what (?:is|are) (?:the )?(?:current )?levels? of )(.+)$/i.exec(text);
  const subject = match?.[1]?.replace(/\s+(?:right now|now|currently|today|actualmente|ahora|hoy)$/i, "").trim();
  if (!subject || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} '\u2018\u2019-]{0,79}$/u.test(subject) || /\b(?:and|or|y|o)\b/i.test(subject)) return null;
  return { subject, spanish };
}
