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

const VISITOR_NOTICE = /^(?:No page has every word|Read ".+" as ")/;
const UNAVAILABLE_NOTE = /^answer_sources has no permitted evidence\b/;

/** Keep evidence and visitor notices. Callers format each line for their own UI. */
export function evidenceLines(text: string, formatLine = (line: string) => line, unavailableNotice = NO_RECORDED_ANSWER): string {
  const lines = text.split("\n");
  const kept = lines.filter((line, index) => /^(?:- |\s+\S)/.test(line) || (index === 0 && VISITOR_NOTICE.test(line))).map(formatLine);
  if (UNAVAILABLE_NOTE.test(lines[0] ?? "") && kept.length) kept.unshift(unavailableNotice);
  return kept.join("\n").trim();
}
