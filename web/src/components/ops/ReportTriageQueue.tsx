"use client";

import { useRef, useState } from "react";
import { TRIAGE_ROUTE, type HeldReport, type TriageDecision } from "@/lib/ops/game-reports";

const QUIET = "btn min-h-11 px-4 text-sm";
const DONE: Record<TriageDecision, string> = { file: "Filed: the filing job will open its issue.", dismiss: "Dismissed: it stays private." };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

/**
 * The held reports, each with its text and the two decisions. A decided report stays in the list with its outcome.
 * Each report has its own pending mark, set before the request goes: while one decision for a report is on its way, no
 * other decision for that report is sent, whatever happens on other rows (filing opens a public issue).
 */
export default function ReportTriageQueue({ initial }: { initial: HeldReport[] }) {
  const [notes, setNotes] = useState<Record<string, { kind: "ok" | "error"; text: string }>>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const sending = useRef(new Set<string>());

  async function decide(report: HeldReport, decision: TriageDecision) {
    // The ref answers at once, before React renders the disabled buttons: a second click on this row is dropped here.
    if (sending.current.has(report.id) || notes[report.id]?.kind === "ok") return;
    sending.current.add(report.id);
    setPending(new Set(sending.current));
    try {
      const response = await fetch(TRIAGE_ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: report.id, decision }) });
      const answer = await response.json().catch(() => ({})) as { decision?: TriageDecision; error?: string };
      setNotes((n) => ({ ...n, [report.id]: response.ok && answer.decision
        ? { kind: "ok", text: DONE[answer.decision] } : { kind: "error", text: answer.error ?? "That did not work. Try again." } }));
    } catch {
      setNotes((n) => ({ ...n, [report.id]: { kind: "error", text: "That did not work. Try again." } }));
    } finally {
      sending.current.delete(report.id);
      setPending(new Set(sending.current));
    }
  }

  if (!initial.length) return <p className="text-sm text-muted">No reports are waiting.</p>;
  return (
    <ol className="border-b border-edge">
      {initial.map((report) => {
        const note = notes[report.id];
        const decided = note?.kind === "ok";
        return (
          <li key={report.id} className="border-t border-edge py-4">
            <p className="text-sm text-muted">{when(report.createdAt)} · {report.area} · {report.tool}</p>
            <p className="mt-2 whitespace-pre-wrap">{report.what}</p>
            {report.steps ? <><p className="mt-3 text-sm text-muted">Steps</p><p className="whitespace-pre-wrap text-sm">{report.steps}</p></> : null}
            {report.statusBlock ? <pre className="mt-3 overflow-x-auto text-xs">{report.statusBlock}</pre> : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className={QUIET} disabled={decided || pending.has(report.id)} onClick={() => decide(report, "file")}>File as an issue</button>
              <button type="button" className={QUIET} disabled={decided || pending.has(report.id)} onClick={() => decide(report, "dismiss")}>Dismiss</button>
              {note ? <span role={note.kind === "error" ? "alert" : "status"} className="text-sm text-fg">{note.text}</span> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
