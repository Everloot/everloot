import type { ChatLanguage } from "./language";

/** Every distinct Source line in tool output, in order. */
export function sourcesIn(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split("\n")) {
    const match = /^Source:\s*(.+)$/.exec(line.trim());
    if (match) out.add(match[1].trim());
  }
  return [...out];
}

export const isEverlootPage = (url: string): boolean => /^https:\/\/(?:www\.)?everloot\.app\/\S*$/.test(url);

export function sourceHref(source: string): string | null {
  return /^(https:\/\/\S+)/.exec(source.trim())?.[1] ?? null;
}

/** Presentation metadata for a source-only reply. URLs also appear in its existing pages or sources. */
export interface SourceGrouping { related: string[]; language: ChatLanguage }

export function readSourceGrouping(value: unknown, sources: readonly string[], pages: readonly string[] = []): SourceGrouping | undefined {
  if (!value || typeof value !== "object") return;
  const { related, language } = value as Partial<SourceGrouping>;
  if (!Array.isArray(related) || !related.length || (language !== "en" && language !== "es" && language !== "fr")) return;
  const available = new Set([...pages, ...sources.flatMap((source) => typeof source === "string" ? sourceHref(source) ?? [] : [])]);
  if (related.length >= available.size || related.some((href) => typeof href !== "string" || !href.startsWith("https://") || !available.has(href))) return;
  return { related: [...new Set(related)], language };
}

/** Public Everloot pages supplied by the tool, in order. */
export function pagesIn(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split("\n")) {
    const match = /^More:\s*(\S+)$/.exec(line.trim());
    if (match && isEverlootPage(match[1])) out.add(match[1]);
  }
  return [...out];
}

export const NO_RECORDED_ANSWER = "Everloot's data has no recorded answer to that yet. Related pages:";
export const NO_RECORDED_ANSWER_ES = "Los datos de Everloot aún no registran una respuesta a esa pregunta. Páginas relacionadas:";
export const NO_RECORDED_ANSWER_FR = "Les données d\u2019Everloot ne permettent pas encore de répondre à cette question. Pages connexes :";

const VISITOR_NOTICE = /^(?:No page has every word|Read ".+" as ")/;
const UNAVAILABLE_NOTE = /^answer_sources has no permitted evidence\b/;

/** Keep evidence and visitor notices. Callers format each line for their own UI. */
export function evidenceLines(text: string, formatLine = (line: string) => line, unavailableNotice = NO_RECORDED_ANSWER): string {
  const lines = text.split("\n");
  const kept = lines.filter((line, index) => /^(?:- |\s+\S)/.test(line) || (index === 0 && VISITOR_NOTICE.test(line))).map(formatLine);
  if (UNAVAILABLE_NOTE.test(lines[0] ?? "") && kept.length) kept.unshift(unavailableNotice);
  return kept.join("\n").trim();
}
