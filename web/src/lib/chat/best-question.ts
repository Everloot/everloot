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

/** Words that start a new question or request, never a realm name: "where is Goldshire" is a question. */
const QUESTION_START = /^(?:where|what|whats|which|who|whos|how|when|why|is|are|can|could|do|does|did|should|will|would|show|tell|list|find|give|get|i|im|my|the best|best|cheapest|donde|que|cual|cuales|quien|como|cuando|por|puedo|hay|dime|muestrame|dame|busca|mejor|mejores)\b/i;

/** A short reply that is only a realm name ("US1 Realm 4 PvP"), not a new question. */
const realmOnly = (text: string) => {
  const value = text.trim().replace(/^(?:on |en |realm |reino )/i, "").replace(/[.!]+$/, "").trim();
  const folded = value.normalize("NFD").replace(/\p{M}/gu, "").replace(/['\u2019]/g, "");
  if (/[?¿]/.test(value) || QUESTION_START.test(folded)) return null;
  return value.split(/\s+/).length <= 5 && validRealmName(value) ? value : null;
};

/**
 * The chat's "best" answer (#2060): highest item level, best value or cheapest, the honest not-yet line for class
 * and build, or one ask-back when "best" is unclear. Null when the question is not one; the server reads the meaning.
 * A realm typed after the answer asked for one (or said the realm was unknown) finishes that question; a new
 * question typed there is read as a question, never as a realm.
 */
export async function bestReply(question: string, previous: readonly ChatStep[], options: {
  characterRealm?: string | null; signal: AbortSignal; send?: typeof fetch;
}): Promise<ChatReply | null> {
  const asked = mayBeBestQuestion(question) ? null : askedForRealm(previous);
  const typedRealm = asked ? realmOnly(question) : null;
  if (!mayBeBestQuestion(question) && !typedRealm) return null;
  const q = typedRealm ? asked! : question;
  const realm = validRealmName(options.characterRealm) ? options.characterRealm.trim() : null;
  // The typed realm is the answer to the ask: it replaces a realm the question named that was unknown.
  const params = new URLSearchParams({ q, ...(realm ? { realm } : {}), ...(typedRealm ? { answer: typedRealm } : {}) });
  const send = options.send ?? fetch;
  const response = await send(`/chat/best?${params}`, { signal: options.signal, credentials: "same-origin" });
  if (!response.ok) return null;
  return response.json();
}
