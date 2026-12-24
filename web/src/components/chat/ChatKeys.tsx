"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Card from "@/components/ui/Card";
import Icon from "@/components/ui/Icon";
import { testKey } from "@/lib/chat/agent";
import { aiText, freeAnswers, freeStateOf, faultOf, readFreeLimit, type AiTextId, type FreeLimit, type FreeState } from "@/lib/chat/ai-options";
import { providerStorage } from "@/lib/chat/provider-session";
import { inkOn, listModels } from "@/lib/chat/catalogue";
import { CHAT_PROVIDERS, chatProvider, MODEL_ID, type ChatModel, type ChatProviderKind, type ChatProviderPreset } from "@/lib/chat/providers";
import { loadProviders, recordCheck, removeProvider, saveProvider, setDefault, setModel, type SavedProvider } from "@/lib/chat/store";
import { crossesDocumentBoundary } from "@/lib/document-boundary";

const field = "w-full rounded-control border border-edge bg-canvas px-3 py-2 text-fg placeholder:text-muted focus:border-accent";
const small = "btn min-h-11 px-3 text-sm";
const OTHER = "__other__";

const providerName = (kind: ChatProviderKind) => chatProvider(kind)?.name ?? kind;

/** The provider's monogram on its own colour, in place of a logo (no third-party logo file is shipped). */
function ProviderTile({ preset }: { preset: ChatProviderPreset }) {
  return (
    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-control border border-line text-sm font-bold tracking-tight"
      style={{ background: preset.colour, color: inkOn(preset.colour) }}>{preset.mark}</span>
  );
}

/**
 * The models the provider serves now, read from the provider (lib/chat/catalogue.ts listModels), or the catalogue's
 * shortlist until it answers or when it cannot. OpenRouter's list is public; the others need the saved key, and a
 * local Ollama is asked only once it is set up.
 */
function useModels(preset: ChatProviderPreset, key: string | null, open: boolean): ChatModel[] {
  const [live, setLive] = useState<ChatModel[] | null>(null);
  useEffect(() => {
    if (!open || (key === null && preset.list !== "openrouter")) return;
    let gone = false;
    void listModels(preset, key ?? "").then((m) => { if (!gone) setLive(m); });
    return () => { gone = true; };
  }, [preset, key, open]);
  return live ?? preset.models;
}

/** Every model the saved providers offer, the saved one first when it is not a preset. */
export function modelOptions(providers: SavedProvider[]) {
  return providers.map((p) => {
    const preset = chatProvider(p.kind)!;
    const models = preset.models.some((m) => m.id === p.model) ? preset.models : [{ id: p.model, label: p.model, note: "" }, ...preset.models];
    return { kind: p.kind, label: preset.label, models };
  });
}

/** What the card says about the key: not set, its last four characters, or that the provider refused it last time. */
function statusOf(preset: ChatProviderPreset, saved: SavedProvider | undefined, spanish: boolean): { text: string; bad: boolean } {
  if (!preset.keyPattern) {
    if (!saved) return { text: spanish ? "Sin configurar" : "Not set up", bad: false };
    return saved.check?.ok === false
      ? { text: spanish ? "La última conexión falló" : "Not reachable last time", bad: true }
      : { text: spanish ? "Configurado sin clave" : "Set up, no key needed", bad: false };
  }
  if (!saved) return { text: aiText(spanish, "key.notset"), bad: false };
  const bad = saved.check?.ok === false;
  return { text: aiText(spanish, bad ? "key.bad" : "key.set", { last4: saved.key.slice(-4) }), bad };
}

/** What is wrong with a field of the form, said beside it. */
interface FieldError { field: "key" | "model"; text: string }

function FieldNote({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} role="alert" className="text-sm text-danger">{children}</p>;
}

const modelError = (model: string, spanish: boolean): FieldError | null =>
  MODEL_ID.test(model) ? null : { field: "model", text: aiText(spanish, model ? "model.shape" : "model.pick") };

/** A model picker: the provider's presets and "Another model id…", or a free text box when it has no presets. */
function ModelPicker({ preset, models, value, onPick, name, spanish, error }: { preset: ChatProviderPreset; models: ChatModel[]; value: string; onPick?: (model: string) => void; name?: string; spanish: boolean; error?: string }) {
  const id = useId();
  const listed = models.some((m) => m.id === value);
  const [other, setOther] = useState(models.length === 0 || (value !== "" && !listed));
  const [choice, setChoice] = useState(listed ? value : models[0]?.id ?? "");
  const [text, setText] = useState(listed ? "" : value);
  const label = spanish ? `Modelo de ${providerName(preset.kind)}` : `${providerName(preset.kind)} model`;
  return (
    <div className="space-y-1">
      <label htmlFor={`${id}-model`} className="block text-fg-2">{aiText(spanish, "con.model")}</label>
      {models.length > 0 && (
        <select id={`${id}-model`} name={name} className={field} value={other ? OTHER : choice} aria-label={label}
          onChange={(e) => {
            if (e.target.value === OTHER) return setOther(true);
            setOther(false);
            setChoice(e.target.value);
            onPick?.(e.target.value);
          }}>
          {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          <option value={OTHER}>{spanish ? "Otro ID de modelo" : "Another model id…"}</option>
        </select>
      )}
      {other && (
        <div className="flex flex-wrap gap-2">
          <input id={models.length ? `${id}-other` : `${id}-model`} name={name ? `${name}Text` : undefined} spellCheck={false} value={text}
            aria-label={models.length ? spanish ? `ID del modelo de ${providerName(preset.kind)}` : `${label} id` : label} onChange={(e) => setText(e.target.value)}
            aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
            className={`${field} min-w-0 flex-1`} placeholder={spanish ? models.length ? "ID del modelo del proveedor" : "Modelo instalado, por ejemplo qwen3:4b" : models.length ? "A model id from the provider" : "The model you pulled, like qwen3:4b"} />
          {onPick && <button type="button" className={small} onClick={() => onPick(text.trim())}>{spanish ? "Usar modelo" : "Use model"}</button>}
        </div>
      )}
      {error && <FieldNote id={`${id}-error`}>{error}</FieldNote>}
    </div>
  );
}

function ProviderCard({ preset, saved, isDefault, busy, useOnSave, spanish, onSave, onTest, onRemove, onModel, onCancel }: {
  preset: ChatProviderPreset; saved: SavedProvider | undefined; isDefault: boolean; busy: boolean; useOnSave: boolean; spanish: boolean;
  /** What is wrong with the form, or null once it is saved; storage trouble is false. */
  onSave: (form: HTMLFormElement) => FieldError | boolean; onTest: () => void; onRemove: () => void; onModel: (model: string) => FieldError | null;
  /** Leaving the form of a provider that is not set up. */
  onCancel: () => void;
}) {
  const [editing, setEditing] = useState(!saved);
  const [error, setError] = useState<FieldError | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const keyBox = useRef<HTMLInputElement>(null);
  const id = useId();
  const name = preset.name;
  const tagline = /\((.*)\)$/.exec(preset.label)?.[1];
  const state = statusOf(preset, saved, spanish);
  const needsKey = preset.keyPattern !== null;
  const models = useModels(preset, saved?.key ?? null, Boolean(saved) || editing);
  const formLabel = spanish ? needsKey ? `${saved ? "Reemplazar" : "Añadir"} clave de ${name}` : `Configurar ${name}`
    : needsKey ? `${saved ? "Replace" : "Add"} ${name} key` : `Set up ${name}`;
  // Back to the button that opened the form, once it is rendered again.
  const close = () => { setError(null); setEditing(false); setTimeout(() => opener.current?.focus(), 0); };
  const open = () => { setError(null); setEditing(true); setTimeout(() => keyBox.current?.focus(), 0); };
  const hint = preset.kind === "openrouter" ? aiText(spanish, "key.hint.or") : preset.keyHint;

  return (
    <Card as="section" padding="sm" aria-labelledby={`${id}-name`} className="space-y-3">
      <div className="flex items-start gap-3">
        <ProviderTile preset={preset} />
        <div className="min-w-0 flex-1">
          <h4 id={`${id}-name`} className="flex flex-wrap items-center gap-2 font-semibold text-fg">
            {name}
            {isDefault && <span className="rounded-full border border-line px-2 text-xs font-normal text-fg-2">{spanish ? "Predeterminado" : "Default"}</span>}
          </h4>
          {tagline && <p lang="en" className="text-xs text-muted">{tagline}</p>}
          <p className={state.bad ? "text-fg" : "text-muted"}>{state.text}</p>
        </div>
      </div>

      {saved && !editing && <ModelPicker key={`${saved.model}|${models.length}`} preset={preset} models={models} value={saved.model} onPick={(model) => setError(onModel(model))} spanish={spanish} error={error?.text} />}

      {editing ? (
        <form className="space-y-3" autoComplete="off" aria-label={formLabel}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const result = onSave(e.currentTarget);
            if (result === true) return close();
            setError(result || null);
            if (result && result.field === "key") keyBox.current?.focus();
          }}>
          {needsKey && (
            <div className="space-y-1">
              <label htmlFor={`${id}-key`} className="block text-fg-2">{aiText(spanish, saved ? "key.new" : "key.label")}</label>
              <input ref={keyBox} id={`${id}-key`} type="password" name="key" spellCheck={false} className={field} placeholder={aiText(spanish, "key.ph")}
                aria-invalid={error?.field === "key" ? true : undefined} aria-describedby={error?.field === "key" ? `${id}-error ${id}-hint` : `${id}-hint`} />
              {error?.field === "key" && <FieldNote id={`${id}-error`}>{error.text}</FieldNote>}
              <p id={`${id}-hint`} lang={spanish && preset.kind !== "openrouter" ? "en" : undefined} className="text-xs text-muted">{hint}</p>
            </div>
          )}
          {!saved && <details open={!needsKey}>
            <summary className="min-h-11 cursor-pointer py-3 text-sm text-fg-2">{aiText(spanish, "key.choose")}</summary>
            <ModelPicker key={models.length} preset={preset} models={models} value="" name="model" spanish={spanish} error={error?.field === "model" ? error.text : undefined} />
          </details>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary min-h-11 px-4 text-sm">{needsKey ? useOnSave ? aiText(spanish, "key.save") : spanish ? "Guardar clave" : "Save key" : spanish ? "Usar Ollama" : "Use Ollama"}</button>
            <button type="button" className={small} onClick={saved ? close : onCancel}>{aiText(spanish, "key.cancel")}</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(needsKey || !saved) && (
            <button ref={opener} type="button" className={small} aria-label={formLabel} onClick={open}>
              {needsKey ? aiText(spanish, saved ? "key.replace" : "key.add") : spanish ? "Configurar" : "Set up"}
            </button>
          )}
          {saved && (
            <>
              <button type="button" className={small} aria-label={`${spanish ? "Probar" : "Test"} ${name}`} disabled={busy} onClick={onTest}>{aiText(spanish, "key.test")}</button>
              <button type="button" className={small} aria-label={`${spanish ? "Quitar" : "Remove"} ${name}`} onClick={onRemove}>{aiText(spanish, "key.remove")}</button>
            </>
          )}
        </div>
      )}

      <p className="text-xs text-muted">
        <a href={preset.getKey.href} target="_blank" rel="noopener noreferrer" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">
          {spanish ? needsKey ? aiText(true, "key.get") : "Abrir el sitio del proveedor" : preset.getKey.text}<span className="sr-only"> {aiText(spanish, "panel.newtab")}</span>
        </a>
        {" · "}<span lang={spanish ? "en" : undefined}>{preset.dataNote}</span>
      </p>
    </Card>
  );
}

/** A choice of the panel. The one that answers the next question has the accent border and says so. */
function Choice({ title, inUse, spanish, icon, children }: { title: string; inUse: boolean; spanish: boolean; icon: ReactNode; children: ReactNode }) {
  return (
    <li className={`flex min-w-0 flex-col items-start gap-2 rounded-card border bg-panel p-4 ${inUse ? "border-accent" : "border-line"}`}>
      {icon}
      <h3 className="flex flex-wrap items-center gap-2 text-h2-sm text-fg">
        {title}
        {inUse && <span className="rounded-full border border-line px-2 text-xs font-normal text-fg-2">{aiText(spanish, "badge.inuse")}</span>}
      </h3>
      {children}
    </li>
  );
}

const FREE_TEXT = { on: "free.on", minute: "free.on", low: "free.low", out: "free.out", outall: "free.outall", off: "free.off", unknown: "free.unknown" } as const satisfies Record<FreeState, AiTextId>;

/**
 * The choices of who answers in Everloot chat, in the Connect AI dialog and on /settings: free AI, or the player's own
 * key. Provider credentials and preferences live in this tab's sessionStorage. Testing a key sends it only to its own
 * provider.
 */
export default function ChatKeys({ names, state: known, mode, spanish = false, onFree, onSearch, onUse, onProvidersChange }: {
  /** Who answers for free now; null while the page is asking. */
  names: readonly string[] | null;
  /** In chat, what the page knows of free AI; elsewhere it is read from this tab. */
  state?: FreeState;
  /** In chat, what the player picked. */
  mode?: "provider" | "free" | "search";
  spanish?: boolean;
  onFree?: () => void;
  onSearch?: () => void;
  onUse?: (providers: SavedProvider[], message: string) => void;
  onProvidersChange?: (providers: SavedProvider[]) => void;
}) {
  const inChat = !!onUse;
  const t = (id: AiTextId, fill?: Record<string, string>) => aiText(spanish, id, fill);
  const [providers, setProviders] = useState<SavedProvider[]>([]);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState<{ text: string; detail?: string } | null>(null);
  const [testing, setTesting] = useState<ChatProviderKind | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [selected, setSelected] = useState<ChatProviderKind | null>(null);
  const [limit, setLimit] = useState<FreeLimit | null>(null);
  const main = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const legend = useId();
  const state = known ?? freeStateOf(names, limit);

  // Storage only exists in the browser; read it after the first render. Not in a document that came with
  // a public page's policy: DocumentBoundary reloads it first.
  useEffect(() => {
    if (crossesDocumentBoundary(window.location.pathname)) return;
    setLimit(readFreeLimit());
    try { setProviders(loadProviders(providerStorage())); }
    catch { setFailed({ text: aiText(spanish, "back.storage") }); }
    // Once: the language and the names do not change what is saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A limit that ends while Settings is open stops being shown, as in chat.
  useEffect(() => {
    if (!limit) return;
    const timer = setTimeout(() => setLimit(null), Math.max(0, limit.retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [limit]);

  /** Runs a change of what is saved. The form is checked first, so what fails here is the browser's storage. */
  function attempt(action: () => string): boolean {
    setFailed(null);
    try { setStatus(action()); return true; } catch { setStatus(""); setFailed({ text: t("back.storage") }); return false; }
  }

  const update = (next: SavedProvider[]) => {
    setProviders(next);
    onProvidersChange?.(next);
  };

  const showSetup = (show: boolean) => {
    setShowKeys(show);
    setTimeout(() => (show ? picker : main).current?.focus(), 0);
  };

  function onSave(preset: ChatProviderPreset, form: HTMLFormElement): FieldError | boolean {
    const f = new FormData(form);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const provider = preset.name;
    const key = text("key");
    if (preset.keyPattern && !key) return { field: "key", text: t("err.empty") };
    if (preset.keyPattern && (!preset.keyPattern.test(key) || key.length > 500)) return { field: "key", text: t("err.shape", { provider }) };
    const saved = providers.find((p) => p.kind === preset.kind);
    const model = saved?.model ?? (text("model") === OTHER || !text("model") ? text("modelText") : text("model"));
    const wrong = modelError(model, spanish);
    if (wrong) return wrong;
    const message = t("msg.saved", { provider });
    return attempt(() => {
      const next = saveProvider(providerStorage(), { kind: preset.kind, model, key }, { asDefault: inChat });
      if (onUse) onUse(next, message);
      else update(next);
      return message;
    });
  }

  async function onTest(p: SavedProvider) {
    const preset = chatProvider(p.kind)!, provider = preset.name;
    const record = (ok: boolean) => { try { update(recordCheck(providerStorage(), p.kind, ok)); } catch { /* The result is still shown. */ } };
    setTesting(p.kind);
    setFailed(null);
    setStatus(t("msg.testing", { provider }));
    try {
      const said = await testKey(preset, p.model, p.key);
      record(true);
      // Ollama's answer also says whether the model is there.
      // It has no key to accept, so in Spanish only the connection is said to work.
      setStatus(p.kind !== "ollama" ? t("msg.works", { provider }) : !spanish || said.includes("not pulled") ? said : `La conexión con ${provider} funciona.`);
    } catch (e) {
      const fault = faultOf(p.kind, provider, e, p.key);
      // A limit or an outage says nothing of the key.
      if (fault.id === "err.401" || !preset.keyPattern) record(false);
      setStatus("");
      setFailed({ text: t(fault.id, { provider }), ...(fault.detail ? { detail: t("err.detail", { provider, message: fault.detail }) } : {}) });
    } finally {
      setTesting(null);
    }
  }

  const active = providers[0] ?? null;
  const preset = chatProvider(selected ?? active?.kind ?? "openrouter")!;
  const saved = providers.find((p) => p.kind === preset.kind);
  const primary = "btn btn-primary min-h-11 px-4 text-sm";
  const ended = state === "out" || state === "outall" || state === "off";
  const keyInUse = mode === "provider" && active !== null;

  return (
    <div className="space-y-4 text-sm">
      <ul aria-label={t("panel.title")} className="grid gap-3 md:grid-cols-2">
        <Choice title={t("free.title")} inUse={mode === "free" && freeAnswers(state)} spanish={spanish} icon={<Icon name="diamond" size={22} className="text-accent" />}>
          <p className="text-fg-2">{t(FREE_TEXT[state])}</p>
          {freeAnswers(state) && names && names.length > 0 && <p className="text-xs text-muted">{t("free.data", { names: names.join(spanish ? " o " : " or ") })}</p>}
          {ended ? inChat
            ? <button type="button" className={`${small} mt-auto`} onClick={onSearch}>{t("free.search")}</button>
            : <a href="/chat?mode=search" className={`${small} mt-auto`}>{t("free.search")}</a>
            : state === "unknown" ? null
            : inChat ? mode !== "free" && <button type="button" className={`${primary} mt-auto`} onClick={onFree}>{t("free.use")}</button>
            : <a href="/chat?mode=free" className={`${primary} mt-auto`}>{t("set.open")}</a>}
        </Choice>
        <Choice title={t("key.title")} inUse={keyInUse} spanish={spanish} icon={
          <svg aria-hidden="true" className="size-[22px] text-fg-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 3a6 6 0 0 0-5.6 8.1L3 17.5V21h3.5l2.3-2.3v-2.2H11l2-2A6 6 0 1 0 15 3Z" /><circle cx="16.5" cy="7.5" r="1" />
          </svg>}>
          <p className="text-fg-2">{active ? t("key.on", { provider: providerName(active.kind) }) : t("key.body")}</p>
          {!showKeys && <p className="text-xs text-muted">{t("key.keep")}</p>}
          <button ref={main} type="button" className={`${small} mt-auto`} aria-expanded={showKeys} aria-controls={`${legend}-keys`} onClick={() => showSetup(!showKeys)}>
            {t(showKeys ? "key.hide" : active ? "key.manage" : "key.add")}
          </button>
        </Choice>
      </ul>
      <div id={`${legend}-keys`} hidden={!showKeys}>
        {showKeys && <div className="space-y-3">
          <p className="text-fg-2">{t("key.keep")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-fg-2">
              <span className="block">{t("key.provider")}</span>
              <select ref={picker} aria-label={t("key.provider")} className={`${field} min-h-11`} value={preset.kind} disabled={testing !== null} onChange={(event) => { setSelected(event.target.value as ChatProviderKind); setFailed(null); setStatus(""); }}>
                {CHAT_PROVIDERS.map((p) => <option key={p.kind} value={p.kind}>{p.name}</option>)}
              </select>
            </label>
            {!inChat && providers.length > 1 && active && (
              <label className="space-y-1 text-fg-2">
                <span className="block">Default provider</span>
                <select aria-label="Default provider" className={`${field} min-h-11`} value={active.kind} onChange={(event) => {
                  const kind = event.target.value as ChatProviderKind;
                  attempt(() => { setProviders(setDefault(providerStorage(), kind)); return `${providerName(kind)} is the default key provider.`; });
                }}>
                  {providers.map((p) => <option key={p.kind} value={p.kind}>{providerName(p.kind)}</option>)}
                </select>
              </label>
            )}
          </div>
          <ProviderCard key={preset.kind} preset={preset} saved={saved} isDefault={!!saved && active?.kind === preset.kind} busy={testing !== null} useOnSave={inChat} spanish={spanish}
            onSave={(form) => onSave(preset, form)}
            onCancel={() => showSetup(false)}
            onTest={() => { if (saved) void onTest(saved); }}
            onRemove={() => {
              const done = attempt(() => {
                const next = removeProvider(providerStorage(), preset.kind);
                update(next);
                if (next.length === 0) setShowKeys(false);
                return t("msg.removed", { provider: preset.name });
              });
              if (done) setTimeout(() => main.current?.focus(), 0);
            }}
            onModel={(model) => {
              const wrong = modelError(model, spanish);
              if (!wrong) attempt(() => { update(setModel(providerStorage(), preset.kind, model)); return spanish ? `${preset.name} usa ${model}.` : `${preset.name} uses ${model}.`; });
              return wrong;
            }} />
          {saved && (onUse ? (
            <button type="button" className="btn btn-primary min-h-11" disabled={testing !== null} onClick={() => attempt(() => {
              onUse(setDefault(providerStorage(), preset.kind), "");
              return "";
            })}>{t("con.use")}</button>
          ) : (
            <a href="/chat?mode=provider" className="btn btn-primary min-h-11" onClick={(event) => {
              if (!attempt(() => { update(setDefault(providerStorage(), preset.kind)); return `${preset.name} selected.`; })) event.preventDefault();
            }}>{t("con.use")}</a>
          ))}
        </div>}
      </div>
      {failed && <div role="alert" className="space-y-1">
        <p className="text-danger">{failed.text}</p>
        {failed.detail && <p className="break-words text-xs text-muted">{failed.detail}</p>}
      </div>}
      <p role="status" aria-live="polite" className="text-fg-2 empty:absolute">{status}</p>
    </div>
  );
}
