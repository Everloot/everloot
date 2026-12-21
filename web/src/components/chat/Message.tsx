import { useRef, type ReactNode } from "react";
import Glint from "@/components/glint/Glint";
import Card from "@/components/ui/Card";
import CopyButton from "@/components/ui/CopyButton";
import { answerOrigin, NO_SOURCED_ANSWER, sourceLink } from "@/lib/chat/agent";
import { NO_RECORDED_ANSWER, NO_RECORDED_ANSWER_ES } from "@/lib/chat/evidence";
import { dungeonFollowUps } from "@/lib/chat/dungeons";
import { auctionFollowUps } from "@/lib/chat/auction-conversation";
import { changeFollowUps } from "@/lib/chat/changes";
import { buildFollowUps } from "@/lib/chat/build-questions";
import { attunementFollowUps } from "@/lib/chat/attunement";
import type { ChatMessage } from "@/lib/chat/store";
import AnswerText, { pageKind, pagePath } from "./AnswerText";
import ItemResult from "./ItemResult";

export { pageKind } from "./AnswerText";

const card = "flex min-h-11 min-w-0 flex-col justify-center rounded-control border border-line bg-panel px-3 py-1.5 transition-colors hover:border-accent";

/** Search-only replies are the tools' raw hits; their Source and More lines are shown as links instead. */
function shownText(m: ChatMessage): string {
  if (m.model) return m.text;
  return m.text.split("\n").filter((l) => !/^(?:Source|More):\s/.test(l.trim())).join("\n").trim();
}

export function UserMessage({ m }: { m: ChatMessage }) {
  return (
    <Card padding="custom" className="ml-auto w-fit max-w-[85%] px-4 py-2">
      <p className="whitespace-pre-wrap break-words text-fg">{m.text}</p>
      {m.context && <p className="mt-1 text-xs text-muted">{m.context}</p>}
    </Card>
  );
}

export function GlintTurn({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2 border-l border-line pl-3 sm:pl-4">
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
export function AssistantMessage({ m, onChoose = () => {}, onSave, onSaveItem, onFollowUp, followUpsDisabled }: {
  m: ChatMessage; onChoose?: (id: number) => void;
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
  const sourceHeading = spanishGap ? "Fuentes relacionadas" : related ? "Related sources" : "Sources";
  const auctionChoices = auctionFollowUps(m.steps);
  const changeChoices = changeFollowUps(m.steps);
  const buildChoices = buildFollowUps(m.steps);
  const attunementChoices = attunementFollowUps(m.steps);
  const followUps = [auctionChoices, changeChoices, buildChoices, attunementChoices].find((choices) => choices.length) ?? dungeonFollowUps(m.steps);
  const followUpLabel = auctionChoices.length ? "Auction options" : changeChoices.length ? "Game update follow-ups"
    : buildChoices.length ? "Talent plan follow-ups" : attunementChoices.length ? "Attunement routes" : "Dungeon follow-ups";
  const cited = new Map(m.sources.flatMap((s) => {
    const l = sourceLink(s);
    return l && !pages.includes(l.href) ? [[l.href, l] as const] : [];
  }));
  const sourceCount = pages.length + cited.size;
  const grouping = !m.model && !related ? m.sourceGrouping : undefined;
  const relatedLinks = new Set(grouping?.related);
  const spanishSources = grouping?.language === "es";
  const panels = grouping ? [
    { heading: spanishSources ? "Fuentes" : "Sources", related: false },
    { heading: spanishSources ? "Fuentes relacionadas" : "Related sources", related: true },
  ] : [{ heading: sourceHeading, related }];
  return (
    <GlintTurn>
      {/* A model's answer is drawn as Markdown with its first sentence as the summary; search hits are drawn the same
          way without one, so their "- " pieces are a list, not bullets as text. */}
      <div ref={body}>
        <AnswerText text={shownText(m)} summary={Boolean(m.model)} />
      </div>
      {m.text.endsWith(NO_SOURCED_ANSWER) && <p className="text-sm text-muted">Try the exact item, quest or NPC name. For prices, add your realm.</p>}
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
                  {!panel.related && <span className="text-muted">{spanishSources ? "De Everloot" : "From Everloot"}</span>}
                  <span aria-hidden="true" className="ml-auto group-open:rotate-90">›</span>
                </summary>
                <ul aria-label={panel.heading} className={`grid gap-2 pb-3 ${count > 1 ? "sm:grid-cols-2" : ""}`}>
                  {shownPages.map((p) => (
                    <li key={p} className="flex">
                      <a href={p} className={`${card} w-full`}>
                        <span className="font-mono text-muted">{pageKind(pagePath(p))}</span>{" "}
                        <span className="break-all text-fg">{pagePath(p)}</span>
                      </a>
                    </li>
                  ))}
                  {shownCitations.map((c) => (
                    <li key={c.href} className="flex">
                      <a href={c.href} target="_blank" rel="noopener noreferrer" className={`${card} w-full`}>
                        <span className="font-mono text-muted">Cited<span className="sr-only"> (opens in a new tab)</span></span>{" "}
                        <span className="break-all text-fg">{c.label}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            );
          }) : <span className="text-accent">From Everloot</span>}
        </div>
      )}
      {origin.model && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-fg-2">
          <span className="rounded-full border border-edge px-2">From the model</span>
          <span className="text-muted">{origin.everloot ? "Part of this is the model's own knowledge, not Everloot's data." : "Everloot had nothing on this, so the model answered from what it knows."}</span>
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
        <span>{m.model ?? "Everloot search"}</span>
        {m.steps.length > 0 && <span>{m.steps.length} lookup{m.steps.length === 1 ? "" : "s"}</span>}
        {m.text !== NO_SOURCED_ANSWER && (
          <CopyButton text={m.text} label="Copy" className="min-h-9 underline underline-offset-4 hover:text-accent" />
        )}
        {onSave && m.text !== NO_SOURCED_ANSWER && (
          // The selection is read as the pointer goes down, before the click can move it.
          <button type="button" className="min-h-9 underline underline-offset-4 hover:text-accent"
            onPointerDown={() => { const s = window.getSelection(); picked.current = s && !s.isCollapsed && body.current?.contains(s.anchorNode) && body.current.contains(s.focusNode) ? s.toString().trim() : ""; }}
            onClick={() => { onSave(picked.current || shownText(m)); picked.current = ""; }}>
            Save to project
          </button>
        )}
      </div>
    </GlintTurn>
  );
}
