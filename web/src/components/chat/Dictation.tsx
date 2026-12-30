"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { appendSegment, dictationError, dictationLanguages, finalSegments, speechRecognition, type Recognition } from "@/lib/chat/dictation";
import { chatLabel, type ChatLanguage } from "@/lib/chat/language";

/** The composer's own maxLength. */
const LIMIT = 2000;
const chip = "inline-flex min-h-8 items-center gap-1 rounded-full border border-line px-3 text-xs text-fg-2 hover:border-edge disabled:opacity-50";
const menu = "min-h-8 max-w-[14rem] rounded-full border border-line bg-panel px-2 text-xs text-fg-2 hover:border-edge focus:border-accent";

function languageName(code: string, locale: ChatLanguage): string {
  try {
    return `${new Intl.DisplayNames([locale === "en" ? navigator.language || "en" : locale], { type: "language" }).of(code) ?? code} (${code})`;
  } catch {
    return code;
  }
}

/** Takes the handlers off a recognition so nothing it reports later reaches the draft. */
function detach(rec: Recognition) {
  rec.onresult = null;
  rec.onerror = null;
  rec.onend = null;
}

/**
 * Speech to text for the question box. Dictate opens a panel that says the browser may send the audio to its
 * speech service; listening starts only from Start listening there and runs until Stop, an error, a full
 * question box, a switch to another conversation (`sessionKey`), `disabled` (an answer being sent) or unmount,
 * and never restarts by itself. Final words are added after the draft as it stands, so typing in between is
 * kept. It never sends: the player reviews the text and presses Send.
 */
export default function DictationButton({ value, onChange, disabled = false, sessionKey, locale = "en" }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  sessionKey: string;
  locale?: ChatLanguage;
}) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [supported, setSupported] = useState(true);
  const [selected, setSelected] = useState("");
  const t = (en: string, es: string, fr: string) => chatLabel(locale, en, es, fr);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const live = useRef<Recognition | null>(null);
  // The latest draft and setter, read when words arrive.
  const draft = useRef(value);
  draft.current = value;
  const change = useRef(onChange);
  change.current = onChange;
  const scope = useRef({ sessionKey, disabled });
  scope.current = { sessionKey, disabled };

  /** Ends listening now and drops anything still on its way. */
  const halt = () => {
    const rec = live.current;
    if (!rec) return;
    live.current = null;
    detach(rec);
    try { rec.abort(); } catch { /* Already ended by the browser. */ }
    setListening(false);
  };

  useLayoutEffect(() => () => {
    halt();
    setNotice(null);
  }, [sessionKey]);

  useLayoutEffect(() => {
    if (disabled) halt();
  }, [disabled]);

  const browserLanguage = typeof navigator === "undefined" ? "" : navigator.language;
  const defaultLanguage = locale !== "en" && browserLanguage.toLowerCase().split("-")[0] !== locale
    ? locale === "fr" ? "fr-FR" : "es-US"
    : browserLanguage;
  const languages = dictationLanguages(defaultLanguage);
  const lang = live.current?.lang || selected || languages[0]!;
  const toggle = () => {
    if (open) halt();
    if (!open) {
      setSupported(speechRecognition(window as never) !== null);
    }
    setOpen(!open);
  };

  const start = () => {
    const Recognition = speechRecognition(window as never);
    if (!Recognition) { setSupported(false); return; }
    let rec: Recognition;
    try { rec = new Recognition(); }
    catch { setNotice({ text: dictationError("start-failed", locale)!, error: true }); return; }
    const startedIn = sessionKey;
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    const seen = new Set<number>();
    rec.onresult = (e) => {
      if (live.current !== rec || scope.current.sessionKey !== startedIn || scope.current.disabled) return;
      let next = draft.current;
      let full = false;
      for (const segment of finalSegments(e, seen)) {
        const r = appendSegment(next, segment, LIMIT);
        next = r.value;
        if (r.truncated) { full = true; break; }
      }
      if (next !== draft.current) {
        draft.current = next;
        change.current(next);
      }
      if (full) {
        setNotice({ text: t("The question reached its 2,000-character limit, so listening stopped. Words after that were not added.", "El dictado se detuvo al alcanzar el límite de 2,000 caracteres.", "La dictée s\u2019est arrêtée à la limite de 2 000 caractères."), error: false });
        halt();
      }
    };
    rec.onerror = (e) => {
      if (live.current !== rec) return;
      const text = dictationError(e.error, locale);
      halt();
      if (text) setNotice({ text, error: true });
    };
    rec.onend = () => {
      if (live.current !== rec) return;
      live.current = null;
      detach(rec);
      setListening(false);
    };
    setNotice(null);
    live.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      live.current = null;
      detach(rec);
      setNotice({ text: dictationError("start-failed", locale)!, error: true });
    }
  };

  const stop = () => {
    const rec = live.current;
    if (!rec) return;
    live.current = null;
    detach(rec);
    rec.stop();
    setListening(false);
  };

  return (
    <>
      <button type="button" className={chip} aria-expanded={open} aria-controls={panel} disabled={disabled} onClick={toggle}>
        {listening ? t("Dictate · listening", "Dictar · escuchando", "Dicter · écoute en cours") : t("Dictate", "Dictar", "Dicter")}
      </button>
      {open && (
        <div id={panel} role="group" aria-label={t("Dictation", "Dictado", "Dictée")} className="flex basis-full flex-wrap items-center gap-2 rounded-card border border-line px-3 py-2">
          {supported ? (
            <>
              <p className="basis-full text-xs text-muted">
                {t("Dictation uses your browser's speech recognition, and the browser may send your audio to its speech service to turn it into text. Everloot doesn't record or keep the audio. The words go into your question, and nothing is sent until you press Send.",
                  "El dictado usa el reconocimiento de voz del navegador. El navegador puede enviar tu audio a su servicio de voz para convertirlo en texto. Everloot no graba ni guarda el audio. Puedes revisar el texto antes de pulsar Enviar.",
                  "Le navigateur peut envoyer ton audio à son service de reconnaissance vocale pour le transcrire. Everloot n\u2019enregistre et ne conserve aucun audio. Tu peux relire le texte avant d\u2019appuyer sur Envoyer.")}
              </p>
              <select aria-label={t("Dictation language", "Idioma del dictado", "Langue de la dictée")} className={menu} value={lang} disabled={listening || disabled}
                onChange={(e) => setSelected(e.target.value)}>
                {[...new Set([...languages, lang])].map((code) => <option key={code} value={code}>{languageName(code, locale)}</option>)}
              </select>
              {listening
                ? <button type="button" className="btn min-h-8 px-3 text-xs" onClick={stop}>{t("Stop listening", "Detener dictado", "Arrêter la dictée")}</button>
                : <button type="button" className="btn min-h-8 px-3 text-xs" disabled={disabled} onClick={start}>{t("Start listening", "Iniciar dictado", "Démarrer la dictée")}</button>}
            </>
          ) : (
            <p className="basis-full text-xs text-fg-2">{t("Dictation isn't available in this browser. You can keep typing your question.", "El dictado no está disponible en este navegador. Puedes seguir escribiendo tu pregunta.", "La dictée est indisponible dans ce navigateur. Tu peux continuer à écrire ta question.")}</p>
          )}
          <p role="status" className="text-xs text-fg-2">{listening ? t("Listening…", "Escuchando…", "Écoute en cours…") : notice && !notice.error ? notice.text : ""}</p>
          {notice?.error && <p role="alert" className="basis-full text-xs text-danger">{notice.text}</p>}
        </div>
      )}
    </>
  );
}
