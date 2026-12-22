"use client";

import { useEffect, useId, useRef, useState } from "react";
import Card from "@/components/ui/Card";
import Icon from "@/components/ui/Icon";
import { testKey } from "@/lib/chat/agent";
import { providerStorage } from "@/lib/chat/provider-session";
import { inkOn, listModels } from "@/lib/chat/catalogue";
import { CHAT_PROVIDERS, chatProvider, type ChatModel, type ChatProviderKind, type ChatProviderPreset } from "@/lib/chat/providers";
import { loadProviders, maskKey, recordCheck, removeProvider, saveProvider, setDefault, setModel, type SavedProvider } from "@/lib/chat/store";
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

/** What the card says about the key: Not set, Set ending ••••abcd, or that the last Test failed. */
function statusOf(preset: ChatProviderPreset, saved: SavedProvider | undefined, spanish: boolean): { text: string; bad: boolean } {
  if (!preset.keyPattern) {
    if (!saved) return { text: spanish ? "Sin configurar" : "Not set up", bad: false };
    return saved.check?.ok === false
      ? { text: spanish ? "La última conexión falló" : "Not reachable last time", bad: true }
      : { text: spanish ? "Configurado sin clave" : "Set up, no key needed", bad: false };
  }
  if (!saved) return { text: spanish ? "Sin clave" : "Not set", bad: false };
  const set = `${spanish ? "Clave guardada" : "Set"}, ${maskKey(saved.key)}`;
  return saved.check?.ok === false ? { text: `${set} · ${spanish ? "La última prueba falló" : "Invalid last time"}`, bad: true } : { text: set, bad: false };
}

/** A model picker: the provider's presets and "Another model id…", or a free text box when it has no presets. */
function ModelPicker({ preset, models, value, onPick, name, spanish }: { preset: ChatProviderPreset; models: ChatModel[]; value: string; onPick?: (model: string) => void; name?: string; spanish: boolean }) {
  const id = useId();
  const listed = models.some((m) => m.id === value);
  const [other, setOther] = useState(models.length === 0 || (value !== "" && !listed));
  const [choice, setChoice] = useState(listed ? value : models[0]?.id ?? "");
  const [text, setText] = useState(listed ? "" : value);
  const label = spanish ? `Modelo de ${providerName(preset.kind)}` : `${providerName(preset.kind)} model`;
  return (
    <div className="space-y-1">
      <label htmlFor={`${id}-model`} className="block text-fg-2">{spanish ? "Modelo" : "Model"}</label>
      {models.length > 0 && (
        <select id={`${id}-model`} name={name} className={field} value={other ? OTHER : choice} aria-label={label}
          onChange={(e) => {
            if (e.target.value === OTHER) return setOther(true);
            setOther(false);
            setChoice(e.target.value);
            onPick?.(e.target.value);
          }}>
          {models.map((m) => <option key={m.id} value={m.id}>{m.label}{m.note ? ` · ${m.note}` : ""}</option>)}
          <option value={OTHER}>{spanish ? "Otro ID de modelo" : "Another model id…"}</option>
        </select>
      )}
      {other && (
        <div className="flex flex-wrap gap-2">
          <input id={models.length ? `${id}-other` : `${id}-model`} name={name ? `${name}Text` : undefined} spellCheck={false} value={text}
            aria-label={models.length ? spanish ? `ID del modelo de ${providerName(preset.kind)}` : `${label} id` : label} onChange={(e) => setText(e.target.value)}
            className={`${field} min-w-0 flex-1`} placeholder={spanish ? models.length ? "ID del modelo del proveedor" : "Modelo instalado, por ejemplo qwen3:4b" : models.length ? "A model id from the provider" : "The model you pulled, like qwen3:4b"} />
          {onPick && <button type="button" className={small} onClick={() => onPick(text.trim())}>{spanish ? "Usar modelo" : "Use model"}</button>}
        </div>
      )}
    </div>
  );
}

function ProviderCard({ preset, saved, isDefault, busy, useOnSave, spanish, onSave, onTest, onRemove, onModel }: {
  preset: ChatProviderPreset; saved: SavedProvider | undefined; isDefault: boolean; busy: boolean; useOnSave: boolean; spanish: boolean;
  onSave: (form: HTMLFormElement) => boolean; onTest: () => void; onRemove: () => void; onModel: (model: string) => void;
}) {
  const [editing, setEditing] = useState(!saved);
  const opener = useRef<HTMLButtonElement>(null);
  const id = useId();
  const name = preset.name;
  const tagline = /\((.*)\)$/.exec(preset.label)?.[1];
  const state = statusOf(preset, saved, spanish);
  const needsKey = preset.keyPattern !== null;
  const models = useModels(preset, saved?.key ?? null, Boolean(saved) || editing);
  const formLabel = spanish ? needsKey ? `${saved ? "Reemplazar" : "Añadir"} clave de ${name}` : `Configurar ${name}`
    : needsKey ? `${saved ? "Replace" : "Add"} ${name} key` : `Set up ${name}`;
  // Back to the button that opened the form, once it is rendered again.
  const close = () => { setEditing(false); setTimeout(() => opener.current?.focus(), 0); };

  return (
    <Card as="section" padding="sm" aria-labelledby={`${id}-name`} className="space-y-3">
      <div className="flex items-start gap-3">
        <ProviderTile preset={preset} />
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-name`} className="flex flex-wrap items-center gap-2 font-semibold text-fg">
            {name}
            {isDefault && <span className="rounded-full border border-line px-2 text-xs font-normal text-fg-2">{spanish ? "Predeterminado" : "Default"}</span>}
          </h3>
          {tagline && <p className="text-xs text-muted">{tagline}</p>}
          <p className={state.bad ? "text-fg" : "text-muted"}>{state.text}</p>
        </div>
      </div>

      {saved && !editing && <ModelPicker key={`${saved.model}|${models.length}`} preset={preset} models={models} value={saved.model} onPick={onModel} spanish={spanish} />}

      {editing ? (
        <form className="space-y-3" autoComplete="off" aria-label={formLabel}
          onSubmit={(e) => { e.preventDefault(); if (onSave(e.currentTarget)) close(); }}>
          {needsKey && (
            <div className="space-y-1">
              <label htmlFor={`${id}-key`} className="block text-fg-2">{spanish ? saved ? "Clave nueva" : "Clave" : saved ? "New key" : "Key"}</label>
              <input id={`${id}-key`} type="password" name="key" spellCheck={false} autoFocus className={field} aria-describedby={`${id}-hint`} placeholder={spanish ? "Pega la clave" : "Paste the key"} />
              <p id={`${id}-hint`} className="text-xs text-muted">{preset.keyHint}</p>
            </div>
          )}
          {!saved && <details open={!needsKey}>
            <summary className="min-h-11 cursor-pointer py-3 text-sm text-fg-2">{spanish ? "Elige un modelo" : "Choose a model"}</summary>
            <ModelPicker key={models.length} preset={preset} models={models} value="" name="model" spanish={spanish} />
          </details>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary min-h-11 px-4 text-sm">{spanish ? needsKey ? useOnSave ? "Guardar y usar clave" : "Guardar clave" : "Usar Ollama" : needsKey ? (useOnSave ? "Save key and use" : "Save key") : "Use Ollama"}</button>
            <button type="button" className={small} onClick={close}>{spanish ? "Cancelar" : "Cancel"}</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(needsKey || !saved) && (
            <button ref={opener} type="button" className={small} aria-label={formLabel} onClick={() => setEditing(true)}>
              {spanish ? needsKey ? saved ? "Reemplazar clave" : "Añadir clave" : "Configurar" : needsKey ? (saved ? "Replace key" : "Add key") : "Set up"}
            </button>
          )}
          {saved && (
            <>
              <button type="button" className={small} aria-label={`${spanish ? "Probar" : "Test"} ${name}`} disabled={busy} onClick={onTest}>{spanish ? "Probar" : "Test"}</button>
              <button type="button" className={small} aria-label={`${spanish ? "Quitar" : "Remove"} ${name}`} onClick={onRemove}>{spanish ? "Quitar" : "Remove"}</button>
            </>
          )}
        </div>
      )}

      <p className="text-xs text-muted">
        <a href={preset.getKey.href} target="_blank" rel="noopener noreferrer" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">
          {spanish ? needsKey ? "Obtener clave" : "Abrir el sitio del proveedor" : preset.getKey.text}<span className="sr-only">{spanish ? " (se abre en otra pestaña)" : " (opens in a new tab)"}</span>
        </a>
        {" · "}{preset.dataNote}
      </p>
    </Card>
  );
}

/**
 * The three assistant paths. Provider credentials and preferences live in this tab's sessionStorage.
 * Testing a key sends it only to its own provider.
 */
export default function ChatKeys({ free = false, spanish = false, onUse, onProvidersChange }: {
  free?: boolean;
  spanish?: boolean;
  onUse?: (providers: SavedProvider[]) => void;
  onProvidersChange?: (providers: SavedProvider[]) => void;
}) {
  const inChat = !!onUse;
  const [providers, setProviders] = useState<SavedProvider[]>([]);
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState<ChatProviderKind | null>(null);
  const [showKeys, setShowKeys] = useState(inChat);
  const [selected, setSelected] = useState<ChatProviderKind | null>(null);
  const legend = useId();

  // localStorage only exists in the browser; read it after the first render. Not in a document that came with
  // a public page's policy: DocumentBoundary reloads it first.
  useEffect(() => {
    if (crossesDocumentBoundary(window.location.pathname)) return;
    try { setProviders(loadProviders(providerStorage())); }
    catch { setStatus("Chat keys could not move to this tab. Allow browser storage and reload before saving a key."); }
  }, []);

  function attempt(action: () => string): boolean {
    try { setStatus(action()); return true; } catch (e) { setStatus(e instanceof Error ? e.message : String(e)); return false; }
  }

  const update = (next: SavedProvider[]) => {
    setProviders(next);
    onProvidersChange?.(next);
  };

  function onSave(kind: ChatProviderKind, form: HTMLFormElement): boolean {
    const f = new FormData(form);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const saved = providers.find((p) => p.kind === kind);
    const model = saved?.model ?? (text("model") === OTHER || !text("model") ? text("modelText") : text("model"));
    return attempt(() => {
      const next = saveProvider(providerStorage(), { kind, model, key: text("key") }, { asDefault: inChat });
      if (onUse) onUse(next);
      else update(next);
      return spanish ? `${providerName(kind)} se guardó en esta pestaña.` : `${providerName(kind)} saved in this tab.`;
    });
  }

  async function onTest(p: SavedProvider) {
    setTesting(p.kind);
    setStatus(spanish ? `Probando ${providerName(p.kind)}\u2026` : `Testing ${providerName(p.kind)}…`);
    try {
      const said = await testKey(chatProvider(p.kind)!, p.model, p.key);
      setProviders(recordCheck(providerStorage(), p.kind, true));
      setStatus(spanish ? `La conexión con ${providerName(p.kind)} funciona.` : said);
    } catch (e) {
      setProviders(recordCheck(providerStorage(), p.kind, false));
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setTesting(null);
    }
  }

  const active = providers[0] ?? null;
  const preset = chatProvider(selected ?? active?.kind ?? "openrouter")!;
  const saved = providers.find((p) => p.kind === preset.kind);
  const panel = "grid min-w-0 grid-cols-[1.375rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-card border border-line bg-panel p-4 sm:flex sm:flex-col sm:gap-2";

  return (
    <div className="space-y-4 text-sm">
      {!inChat && <ul aria-label="Assistant options" className="grid gap-2 sm:grid-cols-3">
        <li className={panel}>
          <Icon name="diamond" size={22} className="row-span-2 text-accent" />
          <h3 className="text-h2-sm text-fg">Use Everloot free</h3>
          <p className="col-start-2 flex-1 text-fg-2">{free ? "Get sourced answers with free AI and Everloot’s database." : "Search sourced WoW: Forever data. No key needed."}</p>
          <a href="/chat?mode=free" className="btn btn-primary col-start-2 min-h-11 justify-self-start px-4 text-sm">Open chat</a>
        </li>
        <li className={panel}>
          <svg aria-hidden="true" className="row-span-2 size-[22px] text-fg-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 15l6-6m-7 3 3-3a3.5 3.5 0 0 0-5-5L3 7a3.5 3.5 0 0 0 5 5Zm8 0-3 3a3.5 3.5 0 0 0 5 5l3-3a3.5 3.5 0 0 0-5-5Z" />
          </svg>
          <h3 className="text-h2-sm text-fg">Connect your AI</h3>
          <p className="col-start-2 flex-1 text-fg-2">Use Everloot in ChatGPT, Claude or Grok.</p>
          <a href="/docs/mcp/clients" className={`${small} col-start-2 justify-self-start`}>Connection guide</a>
        </li>
        <li className={panel}>
          <svg aria-hidden="true" className="row-span-2 size-[22px] text-fg-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 3a6 6 0 0 0-5.6 8.1L3 17.5V21h3.5l2.3-2.3v-2.2H11l2-2A6 6 0 1 0 15 3Z" /><circle cx="16.5" cy="7.5" r="1" />
          </svg>
          <h3 className="text-h2-sm text-fg">Bring your key</h3>
          <p className="col-start-2 flex-1 text-fg-2">{active ? `${providerName(active.kind)} is set up in this tab.` : "Use your API key in Everloot chat."}</p>
          <button type="button" className={`${small} col-start-2 justify-self-start`} aria-expanded={showKeys} aria-controls={`${legend}-keys`} onClick={() => setShowKeys(!showKeys)}>
            {showKeys ? "Close key setup" : active ? "Manage keys" : "Set up a key"}
          </button>
        </li>
      </ul>}
      <div id={`${legend}-keys`} hidden={!showKeys}>
        {showKeys && <div className="space-y-3">
          <p className="text-fg-2">{spanish ? "Las claves se guardan en esta pestaña y se envían directamente a tu proveedor. Se aplican sus tarifas." : "Keys stay in this tab and go straight to your provider. Provider pricing applies."}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-fg-2">
              <span className="block">{spanish ? "Proveedor" : "Provider"}</span>
              <select aria-label={spanish ? "Proveedor" : "Provider"} className={field} value={preset.kind} disabled={testing !== null} onChange={(event) => setSelected(event.target.value as ChatProviderKind)}>
                {CHAT_PROVIDERS.map((p) => <option key={p.kind} value={p.kind}>{p.name}</option>)}
              </select>
            </label>
            {!inChat && providers.length > 1 && active && (
              <label className="space-y-1 text-fg-2">
                <span className="block">Default provider</span>
                <select aria-label="Default provider" className={field} value={active.kind} onChange={(event) => {
                  const kind = event.target.value as ChatProviderKind;
                  attempt(() => { setProviders(setDefault(providerStorage(), kind)); return `${providerName(kind)} is the default key provider.`; });
                }}>
                  {providers.map((p) => <option key={p.kind} value={p.kind}>{providerName(p.kind)}</option>)}
                </select>
              </label>
            )}
          </div>
          <ProviderCard key={preset.kind} preset={preset} saved={saved} isDefault={!!saved && active?.kind === preset.kind} busy={testing !== null} useOnSave={inChat} spanish={spanish}
            onSave={(form) => onSave(preset.kind, form)}
            onTest={() => { if (saved) void onTest(saved); }}
            onRemove={() => attempt(() => { update(removeProvider(providerStorage(), preset.kind)); return spanish ? `${providerName(preset.kind)} se quitó de esta pestaña.` : `${providerName(preset.kind)} removed from this tab.`; })}
            onModel={(model) => attempt(() => { update(setModel(providerStorage(), preset.kind, model)); return spanish ? `${providerName(preset.kind)} usa ${model}.` : `${providerName(preset.kind)} uses ${model}.`; })} />
          {saved && (onUse ? (
            <button type="button" className="btn btn-primary" disabled={testing !== null} onClick={() => attempt(() => {
              const next = setDefault(providerStorage(), preset.kind);
              onUse(next);
              return spanish ? `Se eligió ${providerName(preset.kind)}.` : `${providerName(preset.kind)} selected.`;
            })}>{spanish ? "Usar en el chat" : "Use in Chat"}</button>
          ) : (
            <a href="/chat?mode=provider" className="btn btn-primary" onClick={(event) => {
              if (!attempt(() => { update(setDefault(providerStorage(), preset.kind)); return `${providerName(preset.kind)} selected.`; })) event.preventDefault();
            }}>Use in Chat</a>
          ))}
        </div>}
      </div>
      <p role="status" aria-live="polite" className="text-fg-2 empty:absolute">{status}</p>
    </div>
  );
}
