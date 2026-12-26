import type { ReactNode } from "react";
import Link from "@/components/Link";
import GameIcon from "@/components/game/GameIcon";
import Glint from "@/components/glint/Glint";
import { chatLabel, type ChatLanguage } from "@/lib/chat/language";

/** Game icons for suggestions, read from the asset manifest when available. */
export interface ChatIcons { warrior?: string }

type Glyph = "place" | "class" | "changes" | "market";

/** The four starting questions, each with the game icon (when the page has one) or a drawn glyph. */
export const WELCOME: { label: string; text: string; glyph: Glyph; icon?: keyof ChatIcons }[] = [
  { label: "Deadmines entrance", text: "Where is the Deadmines entrance?", glyph: "place" },
  { label: "Level 40 Fury build", text: "Plan a level 40 Fury warrior", glyph: "class", icon: "warrior" },
  { label: "Latest patch changes", text: "What changed in the last build?", glyph: "changes" },
  { label: "Realm auction activity", text: "What sells best on my realm?", glyph: "market" },
];
const WELCOME_ES: typeof WELCOME = [
  { label: "Entrada de Deadmines", text: "¿Dónde está la entrada de Deadmines?", glyph: "place" },
  { label: "Vuelo a Lakeshire", text: "¿Cómo vuelo a Lakeshire?", glyph: "place" },
  { label: "Hogger en el archivo", text: "¿Qué dice la Warcraft Wiki de 2023 sobre Hogger?", glyph: "changes" },
  { label: "Jefes de Shadowfang Keep", text: "¿Cuáles son los jefes de Shadowfang Keep?", glyph: "place" },
];
const WELCOME_FR: typeof WELCOME = [
  { label: "Entrée de Deadmines", text: "Où se trouve l'entrée de Deadmines ?", glyph: "place" },
  { label: "Vol vers Lakeshire", text: "Comment prendre un vol pour Lakeshire ?", glyph: "place" },
  { label: "Hogger dans les archives", text: "Que dit la Warcraft Wiki de 2023 sur Hogger ?", glyph: "changes" },
];

const PATHS: Record<Glyph, ReactNode> = {
  place: <><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11Z" /><circle cx="12" cy="10" r="2" /></>,
  class: <><path d="M14.5 4.5 19.5 4.5 19.5 9.5 10 19 5 14Z" /><path d="m4 20 3-3" /></>,
  changes: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  market: <><ellipse cx="12" cy="7" rx="7" ry="3" /><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7" /><path d="M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /></>,
};

function Icon({ glyph, src }: { glyph: Glyph; src?: string }) {
  if (src) return <GameIcon src={src} size={16} />;
  return (
    <svg aria-hidden="true" className="size-4 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{PATHS[glyph]}</svg>
  );
}

export function ChatWelcome({ language = "en" }: { language?: ChatLanguage } = {}) {
  return (
    <div className="flex flex-col items-center gap-2 text-center sm:gap-3">
      <Glint size={56} still className="shrink-0" />
      <h2 className="text-2xl font-semibold tracking-tight text-fg sm:text-4xl">{chatLabel(language, "Ask about WoW: Forever", "Pregunta sobre WoW: Forever", "Pose une question sur WoW: Forever")}</h2>
      <p className="max-w-96 text-sm text-fg-2 sm:text-base">{chatLabel(language, "Find items, quests, builds, realm prices and patch changes with links to sources.", "Consulta objetos, misiones, talentos, precios por reino y cambios del juego con enlaces a sus fuentes.", "Trouve des objets, des quêtes, des spécialisations, des prix par royaume et des notes de mise à jour avec leurs sources.")}</p>
      <Link href="/docs/guides/desktop#try-character-answers" className="min-h-11 content-center text-sm text-fg-2 underline decoration-edge underline-offset-4 hover:text-fg">
        {chatLabel(language, "Try sample character answers", "Ver ejemplos sobre personajes", "Voir des exemples de questions sur les personnages")}
      </Link>
    </div>
  );
}

/** Each suggestion sends its question directly through the same action as the composer. */
export function ChatSuggestions({ icons = {}, disabled, onAsk, language = "en" }: {
  icons?: ChatIcons;
  disabled: boolean;
  onAsk: (question: string) => void;
  language?: ChatLanguage;
}) {
  return (
    <ul aria-label={language === "es" ? "Sugerencias" : "Suggestions"} className="mx-auto grid max-w-sm grid-cols-2 gap-1 sm:flex sm:max-w-none sm:flex-wrap sm:justify-center sm:gap-x-2">
      {(language === "fr" ? WELCOME_FR : language === "es" ? WELCOME_ES : WELCOME).map((s) => (
        <li key={s.text}>
          <button type="button" title={s.text} disabled={disabled} onClick={() => onAsk(s.text)}
            className="flex min-h-11 w-full items-center gap-2 rounded-control border border-line bg-panel px-2 py-1 text-left text-meta text-fg-2 transition-colors hover:border-edge hover:text-fg disabled:opacity-60 sm:px-3">
            <Icon glyph={s.glyph} src={s.icon ? icons[s.icon] : undefined} />
            <span>{s.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
