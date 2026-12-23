"use client";

import { useState } from "react";
import type { CombatHistoryEntry } from "@/lib/character-combat-history-contract";
import { unnamed } from "@/lib/unnamed";

export interface CombatHistoryPage {
  enabled: boolean;
  revision: number;
  acceptAfter: string | null;
  entries: CombatHistoryEntry[];
  next: string | null;
}

const button = "rounded-md border border-edge px-3 py-2 text-sm font-medium text-fg hover:border-fg focus-visible:outline-2 disabled:opacity-60";
const amount = (value: number | null | undefined) => value == null ? "Unknown" : value.toLocaleString("en-US");

function duration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function label(entry: CombatHistoryEntry): string {
  if (entry.kind === "world-pvp-kill") return "World PvP killing blow";
  return entry.kind === "arena" ? "Arena" : `Boss encounter ${entry.encounterId}`;
}

export function CombatHistoryPanel({ linkId, initial, frozen = false }: { linkId: string; initial: CombatHistoryPage; frozen?: boolean }) {
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const endpoint = `/api/me/characters/links/${linkId}/combat-history`;

  async function change(change: { enabled?: boolean; clear?: true }) {
    if (change.clear && !window.confirm("Delete this character’s private website combat and PvP history?")) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(endpoint, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
      if (!response.ok) throw new Error();
      const state = await response.json() as Pick<CombatHistoryPage, "enabled" | "revision" | "acceptAfter">;
      setPage(current => ({ ...current, ...state, ...(change.clear ? { entries: [], next: null } : {}) }));
      setNotice(change.clear ? "Website history deleted." : state.enabled ? "History sync resumed for new activity." : "History sync paused.");
    } catch { setNotice("History settings could not be changed. Try again."); }
    finally { setBusy(false); }
  }

  async function older() {
    if (!page.next) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`${endpoint}?${new URLSearchParams({ before: page.next })}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const next = await response.json() as CombatHistoryPage;
      if (next.revision === page.revision) {
        setPage(current => ({ ...next, entries: [...current.entries, ...next.entries] }));
      } else {
        const latest = await fetch(endpoint, { cache: "no-store" });
        if (!latest.ok) throw new Error();
        setPage(await latest.json() as CombatHistoryPage);
      }
    } catch { setNotice("Older history could not be loaded. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4 text-sm text-fg-2">
      <p>{frozen ? "History is hidden while this character is frozen. You can still delete it." : `Your own combat summaries and world PvP killing blows sync here from Desktop. This history is private. Sync is ${page.enabled ? "on" : "paused"}.`}</p>
      <div className="flex flex-wrap gap-2">
        {!frozen && <button type="button" className={button} disabled={busy} onClick={() => void change({ enabled: !page.enabled })}>{page.enabled ? "Pause sync" : "Resume sync"}</button>}
        <button type="button" className={button} disabled={busy} onClick={() => void change({ clear: true })}>Delete website history</button>
      </div>
      <p role="status">{notice}</p>
      {page.entries.length === 0 ? !frozen && <p>Import a combat log in Desktop or log out after a world PvP kill to add activity.</p> : (
        <ul className="divide-y divide-line">
          {page.entries.map(entry => (
            <li key={entry.sourceId} className="py-3">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <strong className="text-fg">{label(entry)}{entry.outcome && entry.outcome !== "unknown" ? ` · ${entry.outcome}` : ""}</strong>
                <div className="flex flex-wrap gap-x-3">
                  <time dateTime={entry.observedAt}>{new Date(entry.observedAt).toISOString().slice(0, 16).replace("T", " ")} UTC</time>
                  {entry.elapsedMs != null && <span>{duration(entry.elapsedMs)}</span>}
                </div>
              </div>
              {entry.kind !== "world-pvp-kill" && <p>Damage {amount(entry.damage)} · Healing {amount(entry.healing)} · Damage taken {amount(entry.damageTaken)} · Interrupts {amount(entry.interrupts)} · Deaths {amount(entry.deaths)}</p>}
              {!!entry.spells?.length && <details className="mt-1">
                <summary className="cursor-pointer">Abilities ({entry.spells.length})</summary>
                <ul className="mt-1 space-y-1 pl-4">
                  {entry.spells.map(spell => <li key={spell.spellId}>{spell.spellId === 0 ? "Melee" : unnamed("spell", spell.spellId)} · {amount(spell.damage)} damage · {amount(spell.healing)} healing · {amount(spell.casts)} casts · {amount(spell.interrupts)} interrupts · {amount(spell.dispels)} dispels</li>)}
                </ul>
              </details>}
            </li>
          ))}
        </ul>
      )}
      {page.next && <button type="button" className={button} disabled={busy} onClick={() => void older()}>Load older activity</button>}
    </div>
  );
}
