import { chatLabel, type ChatLanguage } from "./language";

/**
 * Speech-to-text for the Chat composer through the browser's own SpeechRecognition
 * (developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition). The browser may send the audio to its speech
 * service; Everloot never sees, stores or uploads it. Only final transcripts reach the draft, which the player
 * reviews and sends themselves.
 */

/** The part of a recognition `result` event that is read: results from `resultIndex` on changed. */
export type RecognitionResults = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
};

/** The part of a SpeechRecognition instance that is used. */
export type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionResults) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type RecognitionWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

/** The browser's recognition constructor (Chrome and Safari still prefix it), or null without one. */
export function speechRecognition(win: RecognitionWindow | undefined): (new () => Recognition) | null {
  return win?.SpeechRecognition ?? win?.webkitSpeechRecognition ?? null;
}

/** The final transcripts this event adds. `seen` holds the result indexes already taken, so a repeated final event adds nothing. */
export function finalSegments(e: RecognitionResults, seen: Set<number>): string[] {
  const out: string[] = [];
  for (let i = e.resultIndex; i < e.results.length; i++) {
    const r = e.results[i]!;
    if (!r.isFinal || seen.has(i)) continue;
    seen.add(i);
    const text = r[0]?.transcript.trim();
    if (text) out.push(text);
  }
  return out;
}

/** The draft with the words added after it, within `limit` characters. What the player typed stays as it is. */
export function appendSegment(draft: string, segment: string, limit: number): { value: string; truncated: boolean } {
  const joined = draft === "" || /\s$/.test(draft) ? draft + segment : `${draft} ${segment}`;
  return joined.length > limit ? { value: joined.slice(0, Math.max(limit, draft.length)), truncated: true } : { value: joined, truncated: false };
}

const LANGUAGES = ["en-US", "en-GB", "es-ES", "es-MX", "es-US", "pt-BR", "fr-FR", "de-DE", "it-IT", "ru-RU", "ko-KR", "zh-CN"];

/** The languages offered, the browser's own first. */
export function dictationLanguages(browser: string | undefined): string[] {
  return [...new Set([browser || "en-US", ...LANGUAGES])];
}

/** What to tell the player when recognition fails; null for an abort Everloot asked for. */
export function dictationError(code: string, locale: ChatLanguage = "en"): string | null {
  switch (code) {
    case "aborted": return null;
    case "not-allowed":
    case "service-not-allowed": return chatLabel(locale, "Microphone access was blocked, so dictation stopped. Your draft is unchanged; you can keep typing.", "Se bloqueó el micrófono y el dictado se detuvo. Puedes seguir escribiendo.", "L\u2019accès au microphone a été bloqué. Ton brouillon est conservé et tu peux continuer à écrire.");
    case "no-speech": return chatLabel(locale, "No speech was heard. Your draft is unchanged.", "No se detectó voz. Tu borrador sigue disponible.", "Aucune voix détectée. Ton brouillon est conservé.");
    case "audio-capture": return chatLabel(locale, "No microphone was found. Your draft is unchanged; you can keep typing.", "No se encontró un micrófono. Puedes seguir escribiendo.", "Aucun microphone détecté. Ton brouillon est conservé et tu peux continuer à écrire.");
    case "network": return chatLabel(locale, "The browser's speech service couldn't be reached. Your draft is unchanged; you can keep typing.", "No se pudo conectar al servicio de voz del navegador. Puedes seguir escribiendo.", "Le service de reconnaissance vocale du navigateur est indisponible. Tu peux continuer à écrire.");
    case "language-not-supported": return chatLabel(locale, "The browser can't recognize that language. Your draft is unchanged.", "El navegador no reconoce ese idioma. Tu borrador sigue disponible.", "Le navigateur ne reconnaît pas cette langue. Ton brouillon est conservé.");
    default: return chatLabel(locale, "Dictation stopped because of an error. Your draft is unchanged; you can keep typing.", "El dictado se detuvo por un error. Puedes seguir escribiendo.", "Une erreur a interrompu la dictée. Ton brouillon est conservé et tu peux continuer à écrire.");
  }
}
