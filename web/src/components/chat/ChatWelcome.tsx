import type { ReactNode } from "react";
import GameIcon from "@/components/game/GameIcon";
import Glint from "@/components/glint/Glint";

/** Game icons for suggestions, read from the asset manifest when available. */
export interface ChatIcons { warrior?: string }

type Glyph = "place" | "class" | "changes" | "market";

/** The four starting questions, each with the game icon (when the page has one) or a drawn glyph. */
export const WELCOME: { text: string; glyph: Glyph; icon?: keyof ChatIcons }[] = [
  { text: "Where is the Deadmines entrance?", glyph: "place" },
  { text: "Plan a level 40 Fury warrior", glyph: "class", icon: "warrior" },
  { text: "What changed in the last build?", glyph: "changes" },
  { text: "What sells best on my realm?", glyph: "market" },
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

export function ChatWelcome() {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-1">
        <h2 className="text-title-sm text-fg sm:text-title">Ask about WoW: Forever</h2>
        <p className="text-meta text-fg-2">Items, quests, builds, realm prices and patch changes, with links to sources.</p>
      </div>
      <Glint size={48} still className="shrink-0" />
    </div>
  );
}

/** Each suggestion sends its question directly through the same action as the composer. */
export function ChatSuggestions({ icons = {}, disabled, onAsk }: {
  icons?: ChatIcons;
  disabled: boolean;
  onAsk: (question: string) => void;
}) {
  return (
    <ul aria-label="Suggestions" className="grid max-w-lg grid-cols-2 gap-x-2">
      {WELCOME.map((s) => (
        <li key={s.text}>
          <button type="button" disabled={disabled} onClick={() => onAsk(s.text)}
            className="flex min-h-11 items-center gap-2 rounded-full px-2 py-1 text-left text-meta text-fg-2 hover:bg-panel hover:text-fg disabled:opacity-60 sm:min-h-8 sm:px-3">
            <Icon glyph={s.glyph} src={s.icon ? icons[s.icon] : undefined} />
            <span>{s.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
