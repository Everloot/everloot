"use client";

import { useState } from "react";
import { TRIAGE_ROUTE, type HeldReport, type TriageDecision } from "@/lib/ops/game-reports";

const QUIET = "btn min-h-11 px-4 text-sm";
const DONE: Record<TriageDecision, string> = { file: "Filed: the filing job will open its issue.", dismiss: "Dismissed: it stays private." };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

/** The held reports, each with its text and the two decisions. A decided report stays in the list with its outcome. */
export default function ReportTriageQueue({ initial }: { initial: HeldReport[] }) {
  const [notes, setNotes] = useState<Record<string, { kind: "ok" | "error"; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(report: HeldReport, decision: TriageDecision) {
    setBusy(report.id);
    try {
      const response = await fetch(TRIAGE_ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: report.id, decision }) });
      const answer = await response.json().catch(() => ({})) as { decision?: TriageDecision; error?: string };
      setNotes((n) => ({ ...n, [report.id]: response.ok && answer.decision
        ? { kind: "ok", text: DONE[answer.decision] } : { kind: "error", text: answer.error ?? "That did not work. Try again." } }));
    } catch {
      setNotes((n) => ({ ...n, [report.id]: { kind: "error", text: "That did not work. Try again." } }));
    } finally {
      setBusy(null);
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
              <button type="button" className={QUIET} disabled={decided || busy === report.id} onClick={() => decide(report, "file")}>File as an issue</button>
              <button type="button" className={QUIET} disabled={decided || busy === report.id} onClick={() => decide(report, "dismiss")}>Dismiss</button>
              {note ? <span role={note.kind === "error" ? "alert" : "status"} className="text-sm text-fg">{note.text}</span> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
