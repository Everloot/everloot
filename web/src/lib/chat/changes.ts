import type { ChatReply, ChatStep } from "./agent";

export const CHANGE_TOPICS = ["build", "hotfixes", "blue", "upcoming"] as const;
export type ChangeTopic = (typeof CHANGE_TOPICS)[number];

export function changesQuestion(question: string): ChangeTopic | null {
  const text = question.trim().replace(/[?.!]+$/, "").replace(/^any\s+/i, "");
  if (/^compare (?:the )?(?:current|latest) (?:(?:wow(?:: forever)?|game) )?(?:build|patch|version) (?:with|to|against) (?:the )?previous(?: (?:one|build|patch|version))?$/i.test(text)) return "build";
  if (/^(?:what(?:'s| is) (?:coming (?:next|up)|next for wow(?:: forever)?)|(?:show me )?(?:the )?upcoming (?:changes|updates|content)|when (?:do|will) (?:the )?(?:new )?raids? (?:open|unlock|go live))$/i.test(text)) return "upcoming";
  if (/^(?:what(?:'s| are) (?:the )?)?(?:show me (?:the )?)?(?:(?:latest|recent|new|current) )?(?:blizzard )?hotfix(?:es)?(?: for wow(?:: forever)?)?$/i.test(text)) return "hotfixes";
  if (/^(?:what(?:'s| are) (?:the )?)?(?:show me (?:the )?)?(?:(?:latest|recent|new|blizzard) )?(?:blue posts?|blizzard (?:posts|announcements))(?: for wow(?:: forever)?)?$/i.test(text)) return "blue";
  if (/^(?:(?:what changed (?:in|with|since) (?:the )?)?(?:last|latest|current|newest) (?:wow(?:: forever)? )?(?:game )?(?:build|patch|update)(?: changes| notes)?|what(?:'s| is) (?:the )?current (?:wow(?:: forever)? )?(?:game )?(?:build|version|patch)|what version is (?:the game|wow(?:: forever)?) on)$/i.test(text)) return "build";
  return null;
}

export async function changesReply(question: string, signal: AbortSignal): Promise<ChatReply | null> {
  const topic = changesQuestion(question);
  if (!topic) return null;
  try {
    const response = await fetch(`/api/chat/changes?topic=${topic}`, { signal, credentials: "same-origin" });
    if (response.ok) return await response.json() as ChatReply;
  } catch { signal.throwIfAborted(); }
  // A current-patch question must never fall through to historical Warcraft Wiki search.
  return { text: "Everloot’s WoW: Forever timeline is temporarily unavailable. [Open Changes](/changes) to check again.",
    model: null, sources: [], pages: [], steps: [] };
}

export function changeFollowUps(steps: ChatStep[]): { label: string; question: string }[] {
  const topic = steps.find((step) => step.tool === "change_timeline")?.input as ChangeTopic | undefined;
  if (!topic || !CHANGE_TOPICS.includes(topic)) return [];
  return [
    { topic: "build", label: "Latest build", question: "What changed in the last build?" },
    { topic: "hotfixes", label: "Latest hotfixes", question: "Latest hotfixes" },
    { topic: "blue", label: "Blue posts", question: "Latest blue posts" },
    { topic: "upcoming", label: "What’s next?", question: "What's coming next?" },
  ].filter((option) => option.topic !== topic);
}
