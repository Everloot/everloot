/**
 * What the page says about the ways to get an AI answer: the wording in both languages, why free AI stopped, what a
 * provider's refusal means, and the few things this tab remembers about them. Safe for the browser; no server code.
 */

/**
 * Why the page got no free answer, so it can say what to do next. Never which provider, how many calls, or anything
 * of the account: `visitor_*` is this visitor's own limit, `site_day` everybody's, `busy` something short-lived.
 */
export const FREE_STOP_REASONS = ["visitor_minute", "visitor_day", "site_day", "busy", "off"] as const;
export type FreeStopReason = (typeof FREE_STOP_REASONS)[number];

/** On an answer when this visitor has few free calls left today. It carries no number. */
export const FREE_LOW_HEADER = "x-everloot-free-low";

/** English and Spanish wording by id. `{provider}`, `{names}`, `{last4}` and `{message}` are filled by `aiText`. */
const TEXT = {
  "panel.title": ["Choose your AI", "Elige tu IA"],
  "panel.close": ["Close", "Cerrar"],
  "panel.intro": ["Everloot search works with every choice.", "La búsqueda de Everloot funciona con todas las opciones."],
  "panel.otherapp": ["Use Everloot in another AI app", "Usar Everloot en otra aplicación de IA"],
  "panel.newtab": ["(opens in a new tab)", "(se abre en otra pestaña)"],
  "badge.inuse": ["In use", "En uso"],
  "open.connect": ["Connect AI", "Conectar IA"],
  "open.manage": ["Manage AI", "Gestionar IA"],
  "free.title": ["Use Everloot free", "Usar Everloot gratis"],
  "free.on": ["Free AI answers while today's allowance lasts, then Everloot search.", "Respuestas con IA gratis mientras quede cupo hoy y, después, la búsqueda de Everloot."],
  "free.low": ["Today's free answers are running low. Everloot search takes over after that.", "Quedan pocas respuestas gratis por hoy. Después sigue la búsqueda de Everloot."],
  "free.out": ["Today's free answers are used up. Everloot search still works.", "Se acabaron las respuestas gratis de hoy. La búsqueda de Everloot sigue funcionando."],
  "free.outall": ["Today's free answers are used up for everyone. Everloot search still works.", "Se acabaron las respuestas gratis de hoy para todos. La búsqueda de Everloot sigue funcionando."],
  "free.off": ["Free AI is off right now. Everloot search still works, and no key is needed.", "La IA gratis está apagada en este momento. La búsqueda de Everloot sigue funcionando y no necesitas clave."],
  "free.unknown": ["Checking free AI…", "Comprobando la IA gratis…"],
  "free.data": ["Free AI can send your chat and attached context to {names}.", "La IA gratuita puede enviar tu chat y el contexto adjunto a {names}."],
  "free.use": ["Use free AI", "Usar IA gratis"],
  "free.search": ["Use Everloot search", "Buscar en Everloot"],
  "key.title": ["Bring your key", "Usa tu clave"],
  "key.body": ["Paste an API key from OpenRouter, Anthropic, Groq or another listed provider.", "Pega una clave API de OpenRouter, Anthropic, Groq u otro proveedor de la lista."],
  "key.keep": ["Keys stay in this tab and go straight to your provider. Provider pricing applies.", "Las claves se guardan en esta pestaña y se envían directamente a tu proveedor. Se aplican sus tarifas."],
  "key.add": ["Add key", "Añadir clave"],
  "key.on": ["{provider} is set up in this tab.", "{provider} está configurado en esta pestaña."],
  "key.manage": ["Manage keys", "Gestionar claves"],
  "key.hide": ["Close key setup", "Cerrar configuración"],
  "key.set": ["Set, ending ••••{last4}", "Clave guardada, termina en ••••{last4}"],
  "key.notset": ["Not set", "Sin clave"],
  "key.bad": ["Set, ending ••••{last4} · Refused last time", "Clave guardada, termina en ••••{last4} · Rechazada la última vez"],
  "key.label": ["Key", "Clave"],
  "key.new": ["New key", "Clave nueva"],
  "key.ph": ["Paste the key", "Pega la clave"],
  "key.hint.or": ["A key from openrouter.ai/keys. It starts with sk-or-.", "Una clave de openrouter.ai/keys. Empieza por sk-or-."],
  "key.provider": ["Provider", "Proveedor"],
  "key.choose": ["Choose a model", "Elige un modelo"],
  "key.save": ["Save key and use", "Guardar y usar clave"],
  "key.cancel": ["Cancel", "Cancelar"],
  "key.replace": ["Replace key", "Reemplazar clave"],
  "key.test": ["Test", "Probar"],
  "key.remove": ["Remove", "Quitar"],
  "key.get": ["Get key", "Obtener clave"],
  "con.model": ["Model", "Modelo"],
  "con.use": ["Use in Chat", "Usar en el chat"],
  "model.pick": ["Pick or type a model", "Elige o escribe un modelo"],
  "model.shape": ["That does not look like a model id", "Eso no parece un ID de modelo"],
  "note.out": ["Today's free answers are used up. You can keep asking with Everloot search.", "Se acabaron las respuestas gratis de hoy. Puedes seguir preguntando con la búsqueda de Everloot."],
  "note.outall": ["Today's free answers are used up for everyone. You can keep asking with Everloot search.", "Se acabaron las respuestas gratis de hoy para todos. Puedes seguir preguntando con la búsqueda de Everloot."],
  "note.minute": ["Free AI needs a short break. Everloot search answers until then.", "La IA gratis necesita una pausa corta. Mientras tanto responde la búsqueda de Everloot."],
  "note.busy": ["Free AI could not answer just now. Everloot search answered instead.", "La IA gratis no pudo responder en este momento. Respondió la búsqueda de Everloot."],
  "note.btn": ["See AI options", "Ver opciones de IA"],
  "note.close": ["Hide this notice", "Ocultar este aviso"],
  "help.free": ["Free AI can send your chat and attached context to {names}. Everloot search takes over when AI is unavailable.", "La IA gratuita puede enviar tu chat y el contexto adjunto a {names}. Si la IA no está disponible, Everloot muestra los resultados de búsqueda."],
  "help.search": ["Sourced game data · No AI provider", "Datos del juego con fuentes · Sin proveedor de IA"],
  "help.key": ["Your provider receives the question, chat history and attached context. Its pricing applies.", "Tu proveedor recibe la pregunta, el historial del chat y el contexto adjunto. Se aplican sus tarifas."],
  "back.storage": ["Your browser is blocking storage for Everloot, so a key cannot be kept in this tab. Allow it, reload and try again.", "Tu navegador bloquea el almacenamiento de Everloot, así que no se puede guardar una clave en esta pestaña. Permítelo, recarga e inténtalo otra vez."],
  "msg.saved": ["{provider} saved in this tab.", "{provider} se guardó en esta pestaña."],
  "msg.testing": ["Testing {provider}…", "Probando {provider}…"],
  "msg.works": ["{provider} accepted the key.", "La conexión con {provider} funciona."],
  "msg.removed": ["{provider} removed from this tab.", "{provider} se quitó de esta pestaña."],
  "err.empty": ["Paste the key first.", "Primero pega la clave."],
  "err.shape": ["That does not look like a key from {provider}. Check that you copied all of it.", "Eso no parece una clave de {provider}. Comprueba que la copiaste completa."],
  "err.inchat": ["That looks like an API key, so it was not sent. Add keys in AI options.", "Eso parece una clave API, así que no se envió. Añade claves en las opciones de IA."],
  "err.401": ["{provider} refused this key. Replace it or remove it.", "{provider} rechazó esta clave. Reemplázala o quítala."],
  "err.402": ["Your {provider} account does not have enough credit for this model. Pick a free model or check your account.", "Tu cuenta de {provider} no tiene crédito suficiente para este modelo. Elige un modelo gratis o revisa tu cuenta."],
  "err.402b": ["Your {provider} account does not have enough credit for this model. Check your account.", "Tu cuenta de {provider} no tiene crédito suficiente para este modelo. Revisa tu cuenta."],
  "err.429": ["{provider} has reached a limit on your account for now. Try later or pick another model.", "{provider} llegó a un límite de tu cuenta por ahora. Prueba más tarde o elige otro modelo."],
  "err.down": ["{provider} could not answer just now. Try again.", "{provider} no pudo responder en este momento. Inténtalo otra vez."],
  "err.privacy": ["Your OpenRouter privacy settings do not allow the free models available now. Pick another model or review your settings.", "Tu configuración de privacidad de OpenRouter no permite los modelos gratis disponibles ahora. Elige otro modelo o revisa tu configuración."],
  "err.detail": ["{provider} says: {message}", "{provider} dice: {message}"],
  "err.retry": ["Retry", "Reintentar"],
  "set.h": ["Assistant setup", "Configuración del asistente"],
  "set.open": ["Open chat", "Abrir chat"],
} as const satisfies Record<string, readonly [string, string]>;

export type AiTextId = keyof typeof TEXT;

export function aiText(spanish: boolean, id: AiTextId, fill: Record<string, string> = {}): string {
  return TEXT[id][spanish ? 1 : 0].replace(/\{(\w+)\}/g, (whole, name: string) => fill[name] ?? whole);
}

/** What the last free call told the page. `retryAt` is in epoch milliseconds. */
export interface FreeSignal { reason: FreeStopReason | null; retryAt: number | null; low: boolean }

/** Reads the free proxy's answer; `res` keeps its body for the caller. */
export async function freeSignal(res: Response, now = Date.now()): Promise<FreeSignal> {
  if (res.ok) return { reason: null, retryAt: null, low: res.headers.get(FREE_LOW_HEADER) === "1" };
  const body = (await res.clone().json().catch(() => null)) as { error?: { reason?: unknown } } | null;
  const reason = FREE_STOP_REASONS.find((r) => r === body?.error?.reason) ?? "busy";
  const seconds = Number(res.headers.get("retry-after"));
  return { reason, retryAt: Number.isFinite(seconds) && seconds > 0 ? now + seconds * 1000 : null, low: false };
}

/** What this tab remembers of the free limits: a stop until `retryAt`, or a low allowance until the day turns. */
export interface FreeLimit { reason: "visitor_minute" | "visitor_day" | "site_day" | "low"; retryAt: number }

const DAY_MS = 86_400_000;
const nextDay = (now: number) => (Math.floor(now / DAY_MS) + 1) * DAY_MS;

/** The limit a signal leaves behind; null when free AI may simply be asked again. */
export function limitAfter(signal: FreeSignal, now = Date.now()): FreeLimit | null {
  if (signal.reason === null) return signal.low ? { reason: "low", retryAt: nextDay(now) } : null;
  if (signal.reason === "busy" || signal.reason === "off") return null;
  return { reason: signal.reason, retryAt: signal.retryAt ?? (signal.reason === "visitor_minute" ? now + 60_000 : nextDay(now)) };
}

export type FreeState = "on" | "unknown" | "low" | "out" | "outall" | "minute" | "off";

/** `names` is who answers for free now: null while the page is still asking, empty when free AI is off. */
export function freeStateOf(names: readonly string[] | null, limit: FreeLimit | null, now = Date.now()): FreeState {
  if (names === null) return "unknown";
  if (names.length === 0) return "off";
  if (!limit || limit.retryAt <= now) return "on";
  return ({ visitor_minute: "minute", visitor_day: "out", site_day: "outall", low: "low" } as const)[limit.reason];
}

/** Whether the next question can go to free AI. */
export const freeAnswers = (state: FreeState) => state === "on" || state === "low";

const LIMIT_KEY = "everloot.free.limit.v1";
const NOTICE_KEY = "everloot.free.notice.v1";
const tab = (): Storage | null => { try { return window.sessionStorage; } catch { return null; } };
const readTab = (key: string): unknown => { try { return JSON.parse(tab()?.getItem(key) ?? "null"); } catch { return null; } };
const writeTab = (key: string, value: unknown) => {
  try {
    if (value === null) tab()?.removeItem(key);
    else tab()?.setItem(key, JSON.stringify(value));
  } catch { /* Blocked or full storage: remembered until the page reloads, by its state. */ }
};

export function readFreeLimit(now = Date.now()): FreeLimit | null {
  const v = readTab(LIMIT_KEY) as Partial<FreeLimit> | null;
  if (!v || typeof v.retryAt !== "number" || v.retryAt <= now) return null;
  const reason = (["visitor_minute", "visitor_day", "site_day", "low"] as const).find((r) => r === v.reason);
  return reason ? { reason, retryAt: v.retryAt } : null;
}
export const writeFreeLimit = (limit: FreeLimit | null) => writeTab(LIMIT_KEY, limit);

/** A closed notice stays closed until the state changes or the day turns; a short break is a new one each time. */
export const noticeKey = (state: FreeState, limit: FreeLimit | null, now = Date.now()) =>
  `${Math.floor(now / DAY_MS)}:${state}${state === "minute" ? `:${limit?.retryAt ?? 0}` : ""}`;

export function readClosedNotices(now = Date.now()): string[] {
  const v = readTab(NOTICE_KEY);
  return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && k.startsWith(`${Math.floor(now / DAY_MS)}:`)) : [];
}
export const writeClosedNotices = (keys: string[]) => writeTab(NOTICE_KEY, keys.slice(-20));

/** Only shapes that are plainly a key: a word of a game question must never match. */
const KEY_SHAPES = [/sk-(?:or|ant|proj)-[A-Za-z0-9_-]{8,}/, /gsk_[A-Za-z0-9]{20,}/, /AIza[A-Za-z0-9_-]{30,}/, /(?<![A-Za-z0-9_-])sk-(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{16,}/];

export const looksLikeKey = (text: string) => KEY_SHAPES.some((shape) => shape.test(text));

// Built from text: minifiers write escapes above U+00FF back as the character inside a regex literal.
const MASKED_KEY = new RegExp("\\b(?:sk-|gsk_|AIza)[A-Za-z0-9_*\\u2022.-]*[*\\u2022][A-Za-z0-9_*\\u2022.-]*", "g");

/** A provider may repeat a key, or part of one, in its message; the page shows and saves neither. */
export function redactKeys(message: string, key = ""): string {
  let out = key.length >= 6 ? message.split(key).join("[key]") : message;
  for (const shape of KEY_SHAPES) out = out.replace(new RegExp(shape.source, "g"), "[key]");
  // Masked forms, such as sk-abc***wxyz.
  return out.replace(MASKED_KEY, "[key]").slice(0, 200);
}

/** A model provider's refusal, or a failure to reach it. The message reads as it always has. */
export class ProviderError extends Error {
  constructor(readonly provider: string, readonly status: number | null, readonly detail: string) {
    super(`${provider}: ${status === null ? detail : `HTTP ${status}${detail ? `, ${detail}` : ""}`}`);
    this.name = "ProviderError";
  }
}

export type ProviderFault = "err.401" | "err.402" | "err.402b" | "err.429" | "err.privacy" | "err.down";

/** A failure of the player's own provider, ready to show: the line to say and, when the provider said why, its words. */
export interface AiFault { id: AiTextId; provider: string; detail?: string }

export function faultOf(kind: string, provider: string, err: unknown, key: string): AiFault {
  const id = providerFault(kind, err);
  // Without a status nothing came back from the provider: the browser's own words help only with a model on this computer.
  const said = err instanceof ProviderError && (err.status !== null || kind === "ollama") ? redactKeys(err.detail, key) : "";
  return { id, provider, ...(said ? { detail: said } : {}) };
}

/** Which line tells the player what to do about their own provider's failure. */
export function providerFault(kind: string, err: unknown): ProviderFault {
  if (!(err instanceof ProviderError)) return "err.down";
  const { status, detail } = err;
  if (kind === "openrouter" && /data policy|privacy settings/i.test(detail)) return "err.privacy";
  if (status === 401 || (status !== null && status < 500 && /invalid (?:x-)?api[ -]key|api key not valid|incorrect api key/i.test(detail))) return "err.401";
  if (status === 402 || /credit balance|insufficient (?:credits?|quota|balance)/i.test(detail)) return kind === "openrouter" ? "err.402" : "err.402b";
  if (status === 429) return "err.429";
  return "err.down";
}
