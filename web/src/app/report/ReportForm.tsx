"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import reportTools from "@/data/report-tools.json";
import { DISCORD_INVITE } from "@/lib/jsonld";
import { WHAT_MAX, WHAT_MIN, STEPS_MAX, BLOCK_MAX, type Area } from "@/lib/player-reports";

const AREA_LABEL: Record<Area, string> = { addon: "The addon, in game", site: "everloot.app", desktop: "The Desktop App", data: "Data on a page" };
const control = "min-h-11 w-full min-w-0 rounded-control border border-edge bg-canvas px-3 py-2 text-base text-fg placeholder:text-muted focus:border-accent";
const area = `${control} min-h-28 resize-y leading-relaxed`;
const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

export interface ReportFormProps {
  /** Prefilled from the address: the area and, for a site report, the page. */
  area?: Area;
  tool?: string;
  page?: string;
  /** Turnstile's public site key when the site has one; without it there is no widget. */
  turnstileSiteKey?: string;
}

type State = { kind: "idle" } | { kind: "sending" } | { kind: "sent"; stored: boolean } | { kind: "error"; message: string };

/**
 * The report form: where, the tool, what happened, how to repeat it, the addon's report block or the page, an
 * optional email. No account. The honeypot is a field people never see; the route drops a report that fills it.
 */
export default function ReportForm({ area: initialArea = "addon", tool: initialTool = "", page: initialPage = "", turnstileSiteKey = "" }: ReportFormProps) {
  const [where, setWhere] = useState<Area>(initialArea);
  const [state, setState] = useState<State>({ kind: "idle" });
  const id = useId();
  const widget = useRef<HTMLDivElement>(null);
  const group = reportTools.groups.find((g) => g.area === where)!;
  const tools = [...group.tools, reportTools.other];
  const toolDefault = tools.some((t) => t.slug === initialTool) ? initialTool : tools[0]!.slug;

  // Turnstile's script is loaded only when there is a key to render a widget with.
  useEffect(() => {
    if (!turnstileSiteKey || document.querySelector("script[data-turnstile]")) return;
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.defer = true;
    script.dataset.turnstile = "1";
    document.head.appendChild(script);
  }, [turnstileSiteKey]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = Object.fromEntries(["area", "tool", "what", "steps", "statusBlock", "page", "email", "website"].map((k) => [k, String(data.get(k) ?? "")]));
    const turnstile = data.get("cf-turnstile-response");
    setState({ kind: "sending" });
    try {
      const response = await fetch("/api/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, turnstile: typeof turnstile === "string" ? turnstile : undefined }) });
      const answer = (await response.json().catch(() => null)) as { ok?: boolean; stored?: boolean; error?: string } | null;
      if (response.ok && answer?.ok) {
        setState({ kind: "sent", stored: answer.stored === true });
        form.reset();
      } else {
        setState({ kind: "error", message: answer?.error ?? "The report could not be sent. Try again in a minute." });
      }
    } catch {
      setState({ kind: "error", message: "The report could not be sent. Check your connection and try again." });
    }
  }

  if (state.kind === "sent") {
    return (
      <div role="status" className="rounded-card border border-line bg-panel p-6">
        <p className="text-lg font-semibold">Thanks.</p>
        <p className="mt-2 text-fg-2">
          {state.stored
            ? "It becomes a public issue within about ten minutes; your email stays private."
            : "This copy of the site has nowhere to keep reports, so nothing was stored. On everloot.app it becomes a public issue within about ten minutes."}
        </p>
        <button type="button" className="btn mt-4" onClick={() => setState({ kind: "idle" })}>Report something else</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-6" aria-describedby={`${id}-privacy`}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block min-w-0 space-y-1 text-sm">
          <span className="block text-muted">Where did it happen?</span>
          <select name="area" value={where} onChange={(e) => setWhere(e.target.value as Area)} className={control}>
            {reportTools.groups.map((g) => <option key={g.area} value={g.area}>{AREA_LABEL[g.area as Area]}</option>)}
          </select>
        </label>
        <label className="block min-w-0 space-y-1 text-sm">
          <span className="block text-muted">Which tool?</span>
          <select name="tool" key={where} defaultValue={toolDefault} className={control}>
            <optgroup label={group.label}>
              {tools.map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}
            </optgroup>
          </select>
        </label>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="block text-muted">What happened, and what you expected</span>
        <textarea name="what" required minLength={WHAT_MIN} maxLength={WHAT_MAX} className={area} placeholder="The Profit button is missing on the Alchemy window. I expected it beside the close button." />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="block text-muted">How to make it happen again <span className="text-muted">(optional)</span></span>
        <textarea name="steps" maxLength={STEPS_MAX} className={area} placeholder={"1. Open Alchemy\n2. ..."} />
      </label>
      {where === "addon" ? (
        <label className="block space-y-1 text-sm">
          <span className="block text-muted">What <code className="font-mono">/everloot report</code> printed <span className="text-muted">(optional, but it tells us the version and which parts loaded)</span></span>
          <textarea name="statusBlock" maxLength={BLOCK_MAX} className={`${area} font-mono text-sm`} placeholder="In game: type /everloot report, press Copy details, then paste here." />
          <input type="hidden" name="page" value={initialPage} />
        </label>
      ) : (
        <label className="block space-y-1 text-sm">
          <span className="block text-muted">{where === "desktop" ? "App version" : "Page address"} <span className="text-muted">(optional)</span></span>
          <input name="page" defaultValue={initialPage} maxLength={500} className={`${control} font-mono`} placeholder={where === "desktop" ? "Everloot Desktop App 0.1.25" : "https://everloot.app/database/items/12345"} />
          <input type="hidden" name="statusBlock" value="" />
        </label>
      )}
      <label className="block space-y-1 text-sm">
        <span className="block text-muted">Email <span className="text-muted">(optional: only to ask you a follow-up, never shown)</span></span>
        <input name="email" type="email" maxLength={200} autoComplete="email" className={control} />
      </label>
      {/* People never see this field; a bot that fills it is dropped. */}
      <div className="hidden" aria-hidden="true">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      {turnstileSiteKey && <div ref={widget} className="cf-turnstile" data-sitekey={turnstileSiteKey} data-theme="dark" />}
      <p id={`${id}-privacy`} className="text-sm text-fg-2">
        What you type, the tool and the pasted block become a public GitHub issue so other players can see what is already known.
        Your email and your address never do. No account is needed. You can also post in{" "}
        <a href={DISCORD_INVITE} rel="noopener" className={link}>Discord</a>.
      </p>
      {state.kind === "error" && <p role="alert" className="text-sm text-danger">{state.message}</p>}
      <button type="submit" className="btn btn-primary min-h-11 px-5" disabled={state.kind === "sending"}>
        {state.kind === "sending" ? "Sending" : "Send the report"}
      </button>
    </form>
  );
}
