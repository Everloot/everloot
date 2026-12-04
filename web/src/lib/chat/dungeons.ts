import type { ChatReply, ChatStep } from "./agent";

export const DUNGEON_TOPICS = ["visit", "bosses", "loot", "quests"] as const;
export type DungeonTopic = (typeof DUNGEON_TOPICS)[number];
export interface DungeonQuestion { name: string; topic: DungeonTopic }

const questions: [DungeonTopic, RegExp][] = [
  ["visit", /^(?:how (?:do i|can i) (?:get to|enter|find)|where (?:is|are) (?:the )?(?:entrance|entrances) (?:to|for)|(?:show me|tell me) about) (.+)$/i],
  ["visit", /^(?:where (?:is|are) |show me (?:the )?)?(.+?) (?:entrance|entrances|entrance coordinates|interior map|dungeon map|map|location)$/i],
  ["visit", /^(?:(?:show me |find )?(?:the )?(?:interior )?map (?:of|for)|(?:the )?coordinates (?:of|for)) (.+)$/i],
  ["bosses", /^(?:(?:what|which) )?bosses (?:are )?(?:in|for) (.+)$/i],
  ["loot", /^(?:what )?(?:boss )?loot(?: table)? (?:drops? )?(?:in|from|for) (.+)$/i],
  ["quests", /^(?:(?:what|which) )?quests (?:are )?(?:in|for|available in|available for) (.+)$/i],
];

export function dungeonQuestion(text: string): DungeonQuestion | null {
  const question = text.trim().replace(/[?.!]+$/, "");
  for (const [topic, pattern] of questions) {
    const name = pattern.exec(question)?.[1]?.trim();
    if (name && name.length <= 120) return { name, topic };
  }
  return null;
}

/** An answer returned by the site's dungeon lookup; it uses the same transcript shape as other sourced replies. */
export async function dungeonReply(question: string, signal: AbortSignal): Promise<ChatReply | null> {
  const match = dungeonQuestion(question);
  if (!match) return null;
  const params = new URLSearchParams({ name: match.name, topic: match.topic });
  const response = await fetch(`/api/chat/dungeon?${params}`, { signal, credentials: "same-origin" });
  if (!response.ok) return null;
  return response.json();
}

export function dungeonFollowUps(steps: ChatStep[]): { label: string; question: string }[] {
  const input = steps.find((step) => step.tool === "dungeon_guide")?.input ?? "";
  const match = /^(visit|bosses|loot|quests):(.{1,120})$/.exec(input);
  if (!match) return [];
  const [, topic, name] = match;
  return ([
    { topic: "visit", label: "Entrance & maps", question: `${name} entrance` },
    { topic: "bosses", label: "Bosses", question: `Bosses in ${name}` },
    { topic: "loot", label: "Boss loot", question: `Loot in ${name}` },
    { topic: "quests", label: "Dungeon quests", question: `Quests in ${name}` },
  ]).filter((option) => option.topic !== topic);
}
