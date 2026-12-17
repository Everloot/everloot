import { mayBeBestQuestion } from "@kb/best-intent";
import type { ChatReply, ChatStep } from "./agent";
import { validRealmName } from "./market-question";

/** The question a "best" answer asked a realm for, when the last reply was that ask. */
function askedForRealm(previous: readonly ChatStep[]): string | null {
  const step = previous.find((s) => s.tool === "best_intent");
  if (!step) return null;
  try {
    const saved = JSON.parse(step.input) as { kind?: unknown; q?: unknown };
    return saved.kind === "ask-realm" && typeof saved.q === "string" ? saved.q : null;
  } catch {
    return null;
  }
}

/** A short reply that is only a realm name ("US1 Realm 4 PvP"), not a new question. */
const realmOnly = (text: string) => {
  const value = text.trim().replace(/^(?:on |en |realm |reino )/i, "").replace(/[.!]+$/, "").trim();
  return !/[?¿]/.test(value) && value.split(/\s+/).length <= 5 && validRealmName(value) ? value : null;
};

/**
 * The chat's "best" answer (#2060): highest item level, best value or cheapest, the honest not-yet line for class
 * and build, or one ask-back when "best" is unclear. Null when the question is not one; the server reads the meaning.
 * A realm typed after the answer asked for one finishes that question.
 */
export async function bestReply(question: string, previous: readonly ChatStep[], options: {
  characterRealm?: string | null; signal: AbortSignal; send?: typeof fetch;
}): Promise<ChatReply | null> {
  const asked = mayBeBestQuestion(question) ? null : askedForRealm(previous);
  const typedRealm = asked ? realmOnly(question) : null;
  if (!mayBeBestQuestion(question) && !typedRealm) return null;
  const q = typedRealm ? asked! : question;
  const realm = typedRealm ?? (validRealmName(options.characterRealm) ? options.characterRealm.trim() : null);
  const params = new URLSearchParams({ q, ...(realm ? { realm } : {}) });
  const send = options.send ?? fetch;
  const response = await send(`/api/chat/best?${params}`, { signal: options.signal, credentials: "same-origin" });
  if (!response.ok) return null;
  return response.json();
}
