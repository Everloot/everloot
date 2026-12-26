import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { aiText, freeAnswers, type FreeState } from "@/lib/chat/ai-options";
import { chatLabel, chatLanguage, type ChatLanguage } from "@/lib/chat/language";
import type { ShellCharacter } from "@/lib/account-shell-types";
import type { SavedProvider } from "@/lib/chat/store";
import { crossesDocumentBoundary } from "@/lib/document-boundary";
import ChatKeys, { modelOptions } from "./ChatKeys";
import DictationButton from "./Dictation";

const MAX_HEIGHT = 240;
const chip = "inline-flex min-h-8 items-center gap-1 rounded-full border border-line px-3 text-xs text-fg-2";
const menu = "min-h-8 max-w-[14rem] rounded-full border border-line bg-panel px-2 text-xs text-fg-2 hover:border-edge focus:border-accent";

const className = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1);
export type ChatMode = "provider" | "free" | "search";
export interface AiPanel { open(): void }

/**
 * The question box grows with the text, Enter sends and Shift+Enter
 * starts a new line, and Stop replaces Send while an answer streams.
 */
export default function Composer(p: {
  box: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValue: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  empty: boolean;
  busy: boolean;
  spanish?: boolean;
  language?: ChatLanguage;
  suggestion?: { text: string; spanish: boolean };
  providers: SavedProvider[];
  onPickModel: (kind: SavedProvider["kind"], model: string) => void;
  onProvidersChange: (providers: SavedProvider[]) => void;
  /** The free model's providers, in the order they are tried; empty while it is off, null until the site has said. */
  free?: string[] | null;
  /** Whether free AI answers the next question, and why not. */
  freeState: FreeState;
  /** Opens the AI options from outside the box: a notice, or a failed answer. */
  panelRef?: RefObject<AiPanel | null>;
  mode: ChatMode;
  onMode: (mode: ChatMode) => void;
  characters: ShellCharacter[];
  context: ShellCharacter | null;
  onContext: (c: ShellCharacter | null) => void;
  /** With the workspace on: the chat or project the draft belongs to. Dictation shows and stops when it changes. */
  sessionKey?: string;
  /** A project note the player attached to the next question. */
  note?: { title: string } | null;
  onRemoveNote?: () => void;
}) {
  const active = p.mode === "provider" ? p.providers[0] : undefined;
  const names = p.free ?? [];
  const free = names.length > 0;
  const mode = free && p.mode === "search" ? "search" : "free";
  const asksFree = free && mode === "free" && freeAnswers(p.freeState);
  const models = modelOptions(p.providers);
  const dialog = useRef<HTMLDialogElement>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  // Where the keyboard goes when the dialog closes: back to what opened it, or on to the question box after a choice.
  const opener = useRef<HTMLElement | null>(null);
  const connect = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const chosen = useRef(false);
  const openPanel = () => {
    if (crossesDocumentBoundary(window.location.pathname)) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    chosen.current = false;
    dialog.current?.showModal();
    setSetupOpen(true);
    title.current?.focus();
  };
  useImperativeHandle(p.panelRef, () => ({ open: openPanel }));
  const closed = () => {
    setSetupOpen(false);
    const from = opener.current;
    if (chosen.current) p.box.current?.focus();
    else (from?.isConnected && from !== document.body ? from : connect.current)?.focus();
  };
  const choose = (mode: ChatMode) => {
    p.onMode(mode);
    chosen.current = true;
    dialog.current?.close();
  };
  const heading = useId();
  const modeHelp = useId();
  const suggestionHelp = useId();
  const suggestion = !p.value && !p.busy ? p.suggestion : undefined;
  const suggestionText = suggestion?.text;
  const language = p.language ?? (p.spanish ? "es" : chatLanguage(p.value));
  const spanish = language === "es";
  const t = (en: string, es: string, fr: string) => chatLabel(language, en, es, fr);
  function fillSuggestion() {
    if (!suggestion) return;
    p.onValue(suggestion.text);
    p.box.current?.focus();
  }

  // Grow with the text up to MAX_HEIGHT, then scroll inside.
  useLayoutEffect(() => {
    const t = p.box.current;
    if (!t) return;
    t.style.height = "auto";
    if (!suggestionText) t.style.height = `${Math.min(t.scrollHeight, MAX_HEIGHT)}px`;
  }, [p.empty, p.value, p.box, suggestionText]);

  return (<>
    <form lang={language} className={`mx-auto w-full max-w-reading shrink-0 px-4 ${p.empty ? "" : "pt-2"}`} aria-label={t("Ask Everloot", "Preguntar a Everloot", "Interroger Everloot")}
      onSubmit={(e) => { e.preventDefault(); p.onSend(); }}>
      <div className="rounded-card border border-edge bg-panel focus-within:border-accent">
        <div className={suggestion ? "grid" : undefined}>
          {suggestion && <span aria-hidden="true" lang={suggestion.spanish ? "es" : chatLanguage(suggestion.text)}
            className="pointer-events-none col-start-1 row-start-1 min-w-0 whitespace-pre-wrap break-words px-4 pt-4 text-base text-muted sm:px-5">{suggestion.text}</span>}
          <textarea ref={p.box} rows={1} value={p.value} aria-label={t("Your question", "Tu pregunta", "Votre question")} aria-keyshortcuts={suggestion ? "Enter Shift+Enter Space" : "Enter Shift+Enter"}
            aria-describedby={suggestion ? suggestionHelp : undefined}
            placeholder={suggestionText ?? (p.empty ? t("Ask a question…", "Haz una pregunta…", "Pose une question…") : t("Ask a follow-up…", "Haz otra pregunta…", "Pose une autre question…"))} maxLength={2000}
            className={`block max-h-[min(15rem,35dvh)] w-full resize-none border-0 bg-transparent px-4 pt-4 text-base text-fg focus:outline-none sm:px-5 ${p.empty ? "min-h-16" : "min-h-11"} ${suggestion ? "col-start-1 row-start-1 placeholder:text-transparent" : "placeholder:text-muted"}`}
            onChange={(e) => p.onValue(e.target.value)}
            onKeyDown={(e) => {
              if (suggestion && e.key === " " && !e.repeat && !e.nativeEvent.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                e.preventDefault();
                fillSuggestion();
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!p.busy) p.onSend(); }
              if (e.key === "Escape" && p.busy) { e.preventDefault(); p.onStop(); }
            }} />
        </div>
        {suggestion && <button id={suggestionHelp} type="button" className="ml-4 inline-flex min-h-9 items-center gap-1.5 rounded-control px-1 text-xs text-muted hover:text-fg sm:ml-5"
          lang={suggestion.spanish ? "es" : chatLanguage(suggestion.text)}
          aria-label={`${t("Use suggestion:", "Usar sugerencia:", "Utiliser la suggestion :")} ${suggestion.text}`}
          onClick={fillSuggestion}>
          {t("Use suggestion", "Usar sugerencia", "Utiliser la suggestion")}
          <kbd className="rounded-control border border-line px-1.5 font-mono">{t("Space", "Espacio", "Espace")}</kbd>
        </button>}
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 pt-2">
          {free || models.length > 0 ? (
            <select aria-label={t("Model", "Modelo", "Modèle")} aria-describedby={modeHelp} className={`${menu} min-h-11 min-w-0 max-w-[min(12rem,50vw)]`} disabled={p.busy}
              value={active ? `${active.kind}|${active.model}` : mode} onChange={(e) => {
                const value = e.target.value;
                if (value === "free" || value === "search") p.onMode(value);
                else {
                  const [kind, model] = value.split("|");
                  p.onPickModel(kind as SavedProvider["kind"], model);
                }
              }}>
              <option value="free">{t("Everloot Free", "Everloot gratis", "Everloot gratuit")}</option>
              {free && <option value="search">{t("Search only", "Solo búsqueda", "Recherche seule")}</option>}
              {models.map((g) => <optgroup key={g.kind} label={g.label}>
                {g.models.map((m) => <option key={m.id} value={`${g.kind}|${m.id}`}>{m.label}</option>)}
              </optgroup>)}
            </select>
          ) : <span className={`${chip} border-accent/40 text-fg`}>{t("Everloot Free", "Everloot gratis", "Everloot gratuit")}</span>}
          <button ref={connect} type="button" aria-haspopup="dialog" disabled={p.busy} className="ctl !min-h-11 px-2 text-xs text-fg-2 hover:text-fg" onClick={openPanel}>{spanish ? models.length ? "Gestionar IA" : "Conectar IA" : models.length ? "Manage AI" : "Connect AI"}</button>
          {p.note && (
            <span className={chip}>
              {spanish ? "Nota" : "Note"}: {p.note.title}
              <button type="button" className="min-h-6 px-1 text-muted hover:text-fg" aria-label={spanish ? `Quitar la nota ${p.note.title} de la pregunta` : `Remove note ${p.note.title} from the question`} onClick={p.onRemoveNote}>×</button>
            </span>
          )}
          {p.context ? (
            <span className={chip}>
              {p.context.name} · {className(p.context.classSlug)}
              <button type="button" className="min-h-6 px-1 text-muted hover:text-fg" aria-label={spanish ? `Quitar a ${p.context.name} de la pregunta` : `Remove ${p.context.name} from the question`} onClick={() => p.onContext(null)}>×</button>
            </span>
          ) : p.characters.length > 0 && (
            <select aria-label={spanish ? "Añadir un personaje a la pregunta" : "Add a character to the question"} className={menu} value="" disabled={p.busy}
              onChange={(e) => p.onContext(p.characters.find((c) => c.id === e.target.value) ?? null)}>
              <option value="">{spanish ? "Añadir un personaje" : "Add a character"}</option>
              {p.characters.map((c) => <option key={c.id} value={c.id}>{c.name} · {className(c.classSlug)}</option>)}
            </select>
          )}
          {p.sessionKey !== undefined && <DictationButton value={p.value} onChange={p.onValue} disabled={p.busy} sessionKey={p.sessionKey} locale={language} />}
          {p.busy ? (
            <button type="button" aria-label={t("Stop", "Detener", "Arrêter")} title={t("Stop", "Detener", "Arrêter")} className="btn ml-auto size-11 shrink-0 px-0" aria-keyshortcuts="Escape" onClick={p.onStop}>
              <svg aria-hidden="true" className="size-4" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="3" width="10" height="10" rx="1.5" /></svg>
            </button>
          ) : (
            <button type="submit" aria-label={t("Send", "Enviar", "Envoyer")} title={t("Send", "Enviar", "Envoyer")} className="btn btn-primary ml-auto size-11 shrink-0 px-0" disabled={!p.value.trim()}>
              <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
            </button>
          )}
        </div>
      </div>
      <p id={modeHelp} className="mt-1.5 px-1 text-xs text-muted">
        {language === "fr"
          ? active ? "Ton fournisseur reçoit la question, l\u2019historique et le contexte joint. Ses tarifs s\u2019appliquent."
            : p.free === null ? "Si l\u2019IA gratuite est active, elle peut transmettre la conversation et le contexte joint à son fournisseur."
            : asksFree ? `L\u2019IA gratuite peut transmettre la conversation et le contexte joint à ${names.join(" ou ")}. Si elle est indisponible, Everloot affiche les résultats de la recherche.`
              : "Données du jeu avec sources · Sans fournisseur d\u2019IA"
          : active ? aiText(spanish, "help.key")
          // A question asked before the site has said can still go to free AI, so the line must not promise otherwise.
          : p.free === null && p.mode !== "search" ? spanish ? "Si la IA gratuita está activa, puede enviar tu chat y el contexto adjunto a su proveedor." : "When free AI is on, it can send your chat and attached context to its provider."
          : asksFree ? aiText(spanish, "help.free", { names: names.join(spanish ? " o " : " or ") })
          : aiText(spanish, "help.search")}
      </p>
    </form>
    <dialog ref={dialog} lang={spanish ? "es" : "en"} aria-labelledby={heading} onClose={closed}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto rounded-card border border-edge bg-panel p-4 text-fg backdrop:bg-canvas/80 sm:p-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 ref={title} id={heading} tabIndex={-1} className="text-lg font-semibold focus:outline-none">{aiText(spanish, "panel.title")}</h2>
        <button type="button" className="ctl !min-h-11 px-3 text-sm text-fg-2" onClick={() => dialog.current?.close()}>{aiText(spanish, "panel.close")}</button>
      </div>
      <p className="mb-4 text-sm text-fg-2">{aiText(spanish, "panel.intro")}</p>
      {setupOpen && <ChatKeys names={p.free ?? null} state={p.freeState} mode={active ? "provider" : p.mode === "search" ? "search" : "free"} spanish={spanish}
        onProvidersChange={p.onProvidersChange} onFree={() => choose("free")} onSearch={() => choose("search")}
        onUse={(providers) => { p.onProvidersChange(providers); choose("provider"); }} />}
      <a href="/docs/mcp/clients" target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm text-fg-2 underline decoration-edge underline-offset-4 hover:text-fg">
        {aiText(spanish, "panel.otherapp")}<span className="sr-only"> {aiText(spanish, "panel.newtab")}</span>
      </a>
    </dialog>
  </>);
}
