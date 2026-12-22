import { useRef, type ReactNode } from "react";
import { readsAsSpanish } from "@kb/spanish";
import Glint from "@/components/glint/Glint";
import Card from "@/components/ui/Card";
import CopyButton from "@/components/ui/CopyButton";
import { answerOrigin, isNoSourcedAnswer, sourceLink, UNSOURCED } from "@/lib/chat/agent";
import { NO_RECORDED_ANSWER, NO_RECORDED_ANSWER_ES } from "@/lib/chat/evidence";
import { followUpOptions } from "@/lib/chat/follow-ups";
import type { ChatMessage } from "@/lib/chat/store";
import AnswerText, { newTabHint, pageKind, pagePath } from "./AnswerText";
import ItemResult from "./ItemResult";

export { pageKind } from "./AnswerText";

const card = "flex min-h-11 min-w-0 flex-col justify-center rounded-control border border-line bg-panel px-3 py-1.5 transition-colors hover:border-accent";

/** Search-only replies are the tools' raw hits; their Source and More lines are shown as links instead. */
function shownText(m: ChatMessage, spanish: boolean): string {
  if (m.model) return spanish ? m.text.split("\n").map((line) => line.startsWith(UNSOURCED)
    ? `Conocimiento general del modelo:${line.slice(UNSOURCED.length)}` : line).join("\n") : m.text;
  return m.text.split("\n").filter((l) => !/^(?:Source|More|Fuente|Más):\s/.test(l.trim())).join("\n").trim();
}

export function UserMessage({ m }: { m: ChatMessage }) {
  return (
    <Card padding="custom" className="ml-auto w-fit max-w-[85%] px-4 py-2">
      <p lang={readsAsSpanish(m.text) ? "es" : "en"} className="whitespace-pre-wrap break-words text-fg">{m.text}</p>
      {m.context && <p className="mt-1 text-xs text-muted">{m.context}</p>}
    </Card>
  );
}

export function GlintTurn({ children, spanish = false }: { children: ReactNode; spanish?: boolean }) {
  return (
    <div lang={spanish ? "es" : "en"} className="min-w-0 space-y-2 border-l border-line pl-3 sm:pl-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-fg">
        <span className="grid size-8 place-items-center rounded-full border border-line bg-panel"><Glint size={24} still /></span>
        Glint
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}

/**
 * An answer, its item, its origin (From Everloot with the pages, From the model), the model and a copy button. With
 * the workspace on, `onSave` gets the text selected inside the answer (or all of it) and `onSaveItem` its item.
 */
export function AssistantMessage({ m, spanish: spanishTurn, onChoose = () => {}, onSave, onSaveItem, onFollowUp, followUpsDisabled }: {
  m: ChatMessage; spanish?: boolean; onChoose?: (id: number) => void;
  onSave?: (text: string) => void; onSaveItem?: (id: number) => void;
  onFollowUp?: (question: string) => void;
  followUpsDisabled?: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  const picked = useRef("");
  const origin = answerOrigin(m);
  // Without a model an item answer is the database's card alone.
  const everloot = origin.everloot || (!m.model && m.item !== undefined && "id" in m.item);
  const pages = [...new Set(m.pages)];
  const spanishGap = !m.model && m.text.includes(NO_RECORDED_ANSWER_ES);
  const related = spanishGap || (!m.model && m.text.includes(NO_RECORDED_ANSWER));
  const spanish = spanishTurn ?? (spanishGap || m.sourceGrouping?.language === "es");
  const sourcesHeading = spanish ? "Fuentes" : "Sources";
  const relatedHeading = spanish ? "Fuentes relacionadas" : "Related sources";
  const displayText = shownText(m, spanish);
  const noAnswer = isNoSourcedAnswer(displayText.split("\n").at(-1) ?? "");
  const { heading: followUpLabel, choices: followUps } = followUpOptions(m.steps, spanish);
  const cited = new Map(m.sources.flatMap((s) => {
    const l = sourceLink(s);
    return l && !pages.includes(l.href) ? [[l.href, l] as const] : [];
  }));
  const sourceCount = pages.length + cited.size;
  const grouping = !m.model && !related ? m.sourceGrouping : undefined;
  const relatedLinks = new Set(grouping?.related);
  const panels = grouping ? [
    { heading: sourcesHeading, related: false },
    { heading: relatedHeading, related: true },
  ] : [{ heading: related ? relatedHeading : sourcesHeading, related }];
  return (
    <GlintTurn spanish={spanish}>
      {/* A model's answer is drawn as Markdown with its first sentence as the summary; search hits are drawn the same
          way without one, so their "- " pieces are a list, not bullets as text. */}
      <div ref={body}>
        <AnswerText text={displayText} summary={Boolean(m.model)} spanish={spanish} />
      </div>
      {noAnswer && <p className="text-sm text-muted">{spanish ? "Prueba con el nombre exacto del objeto, la misión o el NPC. Para consultar precios, añade tu reino." : "Try the exact item, quest or NPC name. For prices, add your realm."}</p>}
      {m.item && <ItemResult item={m.item} onChoose={onChoose} onSave={onSaveItem} />}
      {everloot && (
        <div className="space-y-2 text-xs text-fg-2">
          {sourceCount > 0 ? panels.map((panel) => {
            const inPanel = (url: string) => !grouping || relatedLinks.has(url) === panel.related;
            const shownPages = pages.filter(inPanel);
            const shownCitations = [...cited.values()].filter(({ href }) => inPanel(href));
            const count = shownPages.length + shownCitations.length;
            return count > 0 && (
              <details key={panel.heading} className="group rounded-control border border-line bg-panel px-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control [&::-webkit-details-marker]:hidden">
                  <span className="font-semibold text-fg">{panel.heading} ({count})</span>
                  {!panel.related && <span className="text-muted">{spanish ? "De Everloot" : "From Everloot"}</span>}
                  <span aria-hidden="true" className="ml-auto group-open:rotate-90">›</span>
                </summary>
                <ul aria-label={panel.heading} className={`grid gap-2 pb-3 ${count > 1 ? "sm:grid-cols-2" : ""}`}>
                  {shownPages.map((p) => (
                    <li key={p} className="flex">
                      <a href={p} className={`${card} w-full`}>
                        <span className="font-mono text-muted">{pageKind(pagePath(p), spanish)}</span>{" "}
                        <span className="break-all text-fg">{pagePath(p)}</span>
                      </a>
                    </li>
                  ))}
                  {shownCitations.map((c) => (
                    <li key={c.href} className="flex">
                      <a href={c.href} target="_blank" rel="noopener noreferrer" className={`${card} w-full`}>
                        <span className="font-mono text-muted">{spanish ? "Cita" : "Cited"}<span className="sr-only">{newTabHint(spanish)}</span></span>{" "}
                        <span className="break-all text-fg">{c.label}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            );
          }) : <span className="text-accent">{spanish ? "De Everloot" : "From Everloot"}</span>}
        </div>
      )}
      {origin.model && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-fg-2">
          <span className="rounded-full border border-edge px-2">{spanish ? "Del modelo" : "From the model"}</span>
          <span className="text-muted">{spanish
            ? origin.everloot ? "Parte de esta respuesta se basa en el conocimiento general del modelo." : "El modelo usó su conocimiento general porque Everloot no encontró fuentes."
            : origin.everloot ? "Part of this is the model's own knowledge, not Everloot's data." : "Everloot had nothing on this, so the model answered from what it knows."}</span>
        </div>
      )}
      {onFollowUp && followUps.length > 0 && (
        <ul aria-label={followUpLabel} className="flex flex-wrap gap-2">
          {followUps.map(({ label, question }) => <li key={label}>
            <button type="button" className="inline-flex min-h-11 items-center rounded-control border border-line bg-panel px-3 text-sm text-fg-2 hover:border-edge hover:text-fg disabled:opacity-60"
              disabled={followUpsDisabled} onClick={() => onFollowUp(question)}>{label}</button>
          </li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
        <span>{m.model ?? (spanish ? "Búsqueda de Everloot" : "Everloot search")}</span>
        {m.steps.length > 0 && <span>{m.steps.length} {spanish ? "consulta" : "lookup"}{m.steps.length === 1 ? "" : "s"}</span>}
        {!isNoSourcedAnswer(m.text) && (
          <CopyButton text={m.model && spanish ? displayText : m.text} label={spanish ? "Copiar" : "Copy"} copiedLabel={spanish ? "Copiado" : undefined} className="min-h-9 underline underline-offset-4 hover:text-accent" />
        )}
        {onSave && !isNoSourcedAnswer(m.text) && (
          // The selection is read as the pointer goes down, before the click can move it.
          <button type="button" className="min-h-9 underline underline-offset-4 hover:text-accent"
            onPointerDown={() => { const s = window.getSelection(); picked.current = s && !s.isCollapsed && body.current?.contains(s.anchorNode) && body.current.contains(s.focusNode) ? s.toString().trim() : ""; }}
            onClick={() => { onSave(picked.current || displayText); picked.current = ""; }}>
            {spanish ? "Guardar en el proyecto" : "Save to project"}
          </button>
        )}
      </div>
    </GlintTurn>
  );
}
