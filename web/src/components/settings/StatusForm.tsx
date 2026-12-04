"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui";
import Icon from "@/components/ui/Icon";
import type { AccountStatus } from "@/lib/account-shell-types";
import { CLEAR_AFTER, clearsAtFor, PROFILE_LIMITS, shellChanged, type ClearAfter } from "@/lib/profiles";

const KEEP = "keep";

/** One emoji and a short line, cleared after a time the player picks, or by hand. */
export default function StatusForm({ status, publicStatus = false }: { status: AccountStatus | null; publicStatus?: boolean }) {
  const router = useRouter();
  const [current, setCurrent] = useState(status);
  const [emoji, setEmoji] = useState(status?.emoji ?? "");
  const [text, setText] = useState(status?.text ?? "");
  const [clearAfter, setClearAfter] = useState(status?.clearsAt ? KEEP : "never");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function send(body: object, done: string) {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const response = await fetch("/api/me/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const result: { status?: AccountStatus | null; error?: string } = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "That did not work. Try again.");
      if (result.status !== undefined) {
        setCurrent(result.status);
        setEmoji(result.status?.emoji ?? "");
        setText(result.status?.text ?? "");
        setClearAfter(result.status?.clearsAt ? KEEP : "never");
      }
      setSaved(done);
      shellChanged();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const choice = String(form.get("clearAfter") ?? "never");
    // "Keep current" leaves the clear-after time the status already has.
    const clearsAt = choice === KEEP ? current?.clearsAt ?? null : clearsAtFor(choice as ClearAfter, new Date())?.toISOString() ?? null;
    void send({ emoji: form.get("emoji"), text: form.get("text"), clearsAt }, "Status set.");
  }

  return (
    <form onSubmit={submit} aria-label="Status" className="space-y-4">
      <div role="group" aria-label="Status preview" className="flex items-center gap-3 rounded-control border border-line bg-canvas px-3 py-3 sm:px-4">
        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-control border border-line bg-panel text-xl text-accent">
          {emoji.trim() || <Icon name="diamond" size={20} />}
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-muted">Preview · {publicStatus ? "Shown on public profile" : "Account menu only"}</p>
          <p className="break-words text-sm font-medium text-fg">{text.trim() || (emoji.trim() ? "Emoji only" : "No status set")}</p>
        </div>
      </div>
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] gap-3 sm:grid-cols-[4rem_minmax(0,1fr)_10rem]">
        <legend className="sr-only">Edit status</legend>
        <label className="block space-y-1 text-sm">
          <span className="block text-fg-2">Emoji</span>
          <Input name="emoji" value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={PROFILE_LIMITS.emojiBytes} autoComplete="off" placeholder="⚔️" className="text-center" />
        </label>
        <label className="block min-w-0 space-y-1 text-sm">
          <span className="flex flex-wrap justify-between gap-x-2 text-fg-2">Status message <span className="font-mono text-xs text-muted" aria-hidden="true">{text.length}/{PROFILE_LIMITS.statusText}</span></span>
          <Input name="text" value={text} onChange={(event) => setText(event.target.value)} maxLength={PROFILE_LIMITS.statusText} autoComplete="off" placeholder="Raiding tonight" />
        </label>
        <label className="col-span-2 block space-y-1 text-sm sm:col-span-1">
          <span className="block text-fg-2">Clear after</span>
          <select name="clearAfter" value={clearAfter} onChange={(event) => setClearAfter(event.target.value)} className="min-h-11 w-full rounded-control border border-edge bg-canvas px-3 text-base text-fg">
            {current?.clearsAt && <option value={KEEP}>Keep current</option>}
            {CLEAR_AFTER.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
        <button type="submit" className="btn btn-primary min-h-11 px-4 text-sm" disabled={busy} aria-busy={busy}>Set status</button>
        {current && <button type="button" className="min-h-11 rounded-control px-2 text-sm text-fg-2 hover:text-fg" disabled={busy} onClick={() => void send({ emoji: null, text: null, clearsAt: null }, "Status cleared.")}>Clear status</button>}
        {current?.clearsAt && <p className="text-xs text-muted sm:ml-auto">Current status clears <time dateTime={current.clearsAt}>{current.clearsAt.slice(0, 16).replace("T", " ")} UTC</time></p>}
        {saved && <p role="status" className="basis-full text-sm text-fg-2">{saved}</p>}
        {error && <p role="alert" className="basis-full text-sm text-fg">{error}</p>}
      </div>
    </form>
  );
}
