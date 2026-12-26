import type { ChatStep } from "./agent";
import { attunementFollowUps } from "./attunement";
import { auctionFollowUps } from "./auction-conversation";
import { buildFollowUps } from "./build-questions";
import { changeFollowUps } from "./changes";
import { currentLevelQuestion, LEVEL_REFERENCE } from "./current-level";
import { dungeonFollowUps } from "./dungeons";
import { NO_RECORDED_ANSWER, NO_RECORDED_ANSWER_ES, NO_RECORDED_ANSWER_FR } from "./evidence";
import { chatLabel, chatLanguage } from "./language";
import type { ChatMessage } from "./store";

export function followUpOptions(steps: ChatStep[], spanish = false): { heading: string; choices: { label: string; question: string }[] } {
  if (spanish) return { heading: "Más sobre la mazmorra", choices: dungeonFollowUps(steps, true) };
  const options = [
    { heading: "Auction options", choices: auctionFollowUps(steps) },
    { heading: "Game update follow-ups", choices: changeFollowUps(steps) },
    { heading: "Talent plan follow-ups", choices: buildFollowUps(steps) },
    { heading: "Attunement routes", choices: attunementFollowUps(steps) },
  ];
  return options.find(({ choices }) => choices.length) ?? { heading: "Dungeon follow-ups", choices: dungeonFollowUps(steps) };
}

export function composerSuggestion(reply: ChatMessage, previousQuestion: string): { text: string; spanish: boolean } | undefined {
  const language = chatLanguage(previousQuestion);
  const spanish = language === "es";
  const level = currentLevelQuestion(previousQuestion);
  if (level && !reply.model && reply.text.startsWith(chatLabel(language, NO_RECORDED_ANSWER, NO_RECORDED_ANSWER_ES, NO_RECORDED_ANSWER_FR))
    && reply.text.includes("**Warcraft Wiki 2023,")) {
    let subject = level.subject;
    if (LEVEL_REFERENCE.test(subject)) {
      const step = reply.steps.findLast(({ tool }) => tool === "answer_sources");
      let question: unknown;
      try { question = JSON.parse(step?.input ?? "null")?.question; } catch { /* The lookup may have no named subject. */ }
      subject = typeof question === "string" ? currentLevelQuestion(question)?.subject ?? "" : "";
    }
    if (subject && !LEVEL_REFERENCE.test(subject)) {
      return { spanish, text: chatLabel(language, `What does the 2023 Warcraft Wiki say about ${subject}?`, `¿Qué dice la Warcraft Wiki de 2023 sobre ${subject}?`, `Que dit la Warcraft Wiki de 2023 sur ${subject} ?`) };
    }
  }
  if (language === "fr") return;
  const asked = previousQuestion.trim().toLowerCase();
  const next = followUpOptions(reply.steps, spanish).choices.find(({ question }) => question.trim().toLowerCase() !== asked);
  if (next) return { text: next.question, spanish };
}
