import { readsAsSpanish } from "@kb/spanish";
import type { ChatStep } from "./agent";
import { attunementFollowUps } from "./attunement";
import { auctionFollowUps } from "./auction-conversation";
import { buildFollowUps } from "./build-questions";
import { changeFollowUps } from "./changes";
import { currentLevelQuestion } from "./current-level";
import { dungeonFollowUps } from "./dungeons";
import { NO_RECORDED_ANSWER, NO_RECORDED_ANSWER_ES } from "./evidence";
import type { ChatMessage } from "./store";

export function followUpOptions(steps: ChatStep[]): { heading: string; choices: { label: string; question: string }[] } {
  const options = [
    { heading: "Auction options", choices: auctionFollowUps(steps) },
    { heading: "Game update follow-ups", choices: changeFollowUps(steps) },
    { heading: "Talent plan follow-ups", choices: buildFollowUps(steps) },
    { heading: "Attunement routes", choices: attunementFollowUps(steps) },
  ];
  return options.find(({ choices }) => choices.length) ?? { heading: "Dungeon follow-ups", choices: dungeonFollowUps(steps) };
}

export function composerSuggestion(reply: ChatMessage, previousQuestion: string): { text: string; spanish: boolean } | undefined {
  const spanish = readsAsSpanish(previousQuestion);
  const level = currentLevelQuestion(previousQuestion);
  if (level && !reply.model && reply.text.startsWith(spanish ? NO_RECORDED_ANSWER_ES : NO_RECORDED_ANSWER)
    && reply.text.includes("**Warcraft Wiki 2023,")) {
    return { spanish, text: spanish ? `¿Qué dice la Warcraft Wiki de 2023 sobre ${level.subject}?` : `What does the 2023 Warcraft Wiki say about ${level.subject}?` };
  }
  if (!spanish) {
    const asked = previousQuestion.trim().toLowerCase();
    const next = followUpOptions(reply.steps).choices.find(({ question }) => question.trim().toLowerCase() !== asked);
    if (next) return { text: next.question, spanish: false };
  }
}
