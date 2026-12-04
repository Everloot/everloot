import type { ChatReply, ChatStep } from "./agent";

const TOOL = "fury_leveling_plan";
export const WARRIOR_CALCULATOR = "/tools/talents/warrior";
export type FuryWeapon = "dual-wield" | "two-handed";
export type FuryQuestion = { level: number | null; weapon: FuryWeapon; popular: boolean };
export const weaponLabel = (weapon: FuryWeapon) => weapon === "two-handed" ? "Two-handed" : "Dual-wield";

function previousPlan(steps: ChatStep[]): FuryQuestion | null {
  const step = steps.find((entry) => entry.tool === TOOL);
  if (!step) return null;
  const match = /^(\d{1,3}|unknown) (dual-wield|two-handed) (plan|popular)$/.exec(step.input);
  return match ? { level: match[1] === "unknown" ? null : Number(match[1]), weapon: match[2] as FuryWeapon, popular: match[3] === "popular" } : null;
}

const twoHanded = /\b(?:2h|two[ -]hand(?:ed|er))\b/i;
const dualWield = /\b(?:dw|dual[ -]wield(?:ing)?)\b/i;
const leveling = /\b(?:builds?|talents?|level(?:ing|ling)|plan)\b/i;
const popularity = /\b(?:most[ -](?:played|popular|common|used)|popular(?:ity)?|pick rates?)\b/i;

function furyQuestion(question: string, steps: ChatStep[]): FuryQuestion | null {
  const q = question.trim().replace(/[?.!]+$/, "");
  const level = /\b(?:level|lvl)\s*(\d{1,3})\b(?!\.\d)/i.exec(q)?.[1];
  const weapon = twoHanded.test(q) ? "two-handed" : dualWield.test(q) ? "dual-wield" : null;
  const popular = popularity.test(q);
  if (/\bfury\b/i.test(q) && leveling.test(q) && (level || /\bwarrior\b/i.test(q) || popular)) {
    return { level: level ? Number(level) : null, weapon: weapon ?? "dual-wield", popular };
  }
  const previous = previousPlan(steps);
  if (!previous) return null;
  const shortLevel = /^(?:(?:i['\u2019]m|what about) )?(?:(?:level|lvl)\s*)?(\d{1,3})$/i.exec(q)?.[1];
  if (shortLevel) return { ...previous, level: Number(shortLevel) };
  if (weapon && /^(?:(?:i use|i['\u2019]m using|show me|with) )?(?:a )?(?:2h|two[ -]hand(?:ed|er)(?: weapon)?|dw|dual[ -]wield(?:ing)?)$/i.test(q)) return { ...previous, weapon, popular: false };
  return null;
}

export function furyReply(plan: FuryQuestion, text: string): ChatReply {
  return {
    text, model: null, sources: [], pages: [`https://everloot.app${WARRIOR_CALCULATOR}`],
    steps: [{ tool: TOOL, input: `${plan.level ?? "unknown"} ${plan.weapon} ${plan.popular ? "popular" : "plan"}`, chars: text.length }],
  };
}

export async function buildConversation(question: string, steps: ChatStep[]): Promise<ChatReply | null> {
  const plan = furyQuestion(question, steps);
  if (!plan) return null;
  try {
    const { furyAnswer } = await import("./fury-plan");
    return await furyAnswer(plan);
  } catch {
    return furyReply(plan, `The Fury plan is temporarily unavailable. [Open the Warrior talent calculator](${WARRIOR_CALCULATOR}).`);
  }
}

export function buildFollowUps(steps: ChatStep[]): { label: string; question: string }[] {
  const plan = previousPlan(steps);
  if (!plan) return [];
  if (plan.level === null || plan.level < 1 || plan.level > 60) {
    return [30, 40, 60].map((level) => ({ label: `Level ${level}`, question: `Level ${level}` }));
  }
  const level = plan.level;
  if (plan.popular) return [{ label: "Show a suggested build", question: `Plan a level ${level} Fury warrior ${plan.weapon}` }];
  const other = plan.weapon === "dual-wield" ? "two-handed" : "dual-wield";
  const options = [{ label: `${weaponLabel(other)} route`, question: other }];
  if (level < 60) {
    const next = (Math.floor(level / 10) + 1) * 10;
    options.push({ label: `Continue to level ${next}`, question: `Level ${next}` });
  }
  return options;
}
