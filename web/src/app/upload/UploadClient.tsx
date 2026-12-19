"use client";
import { useMemo, useRef, useState } from "react";
import Link from "@/components/Link";
import DocsIcon from "@/components/docs/DocsIcon";
import { track } from "@/lib/analytics/track";
import { parseEverlootLua, parsePolestarTable } from "@/lib/sv-parse";
import { convertRecorder, type RecorderPayload } from "@/lib/polestar-recorder";
import { censusSummary, prepareUpload, sendBatches, type SharingChoices, type UploadSession } from "@/lib/upload-batches";
import { recordKindLabel } from "@/lib/record-kind-labels";
import { contributionFiles } from "@/lib/ops/attribution-input";
import { realmLabel } from "@/lib/realms";
import { BUG_REPORT_KINDS } from "@everloot/protocol";
import type { SharingCategory } from "@kb/publication";
import { parseSettledList, settledSkip, type SettledList } from "@kb/settled-list";
import Card from "@/components/ui/Card";
import Disclosure from "@/components/ui/Disclosure";
import SectionHeading from "@/components/ui/SectionHeading";

/**
 * In-game reports (`bug_report`) go only after the rest of the file, and only once a receipt said `bugReports: true`.
 * This browser remembers the latest receipt's answer, so a later file with nothing but reports can send them; until a
 * receipt confirms it, they wait in the file. Reports the site accepted are remembered too, so a reload or a second
 * pick of the file does not send them again; refused ones (the daily cap, a store that was down) stay and go later.
 */
const SENT_REPORTS = "everloot.sentReports";
const SENT_REPORTS_KEPT = 500;
const SITE_TAKES_REPORTS = "everloot.siteTakesReports";
const reportsWait = "This browser sends problem reports only after an upload's receipt shows the site takes them. To send one now, use Copy details in the game's report window and paste it at everloot.app/report.";
type ReportRow = { kind?: unknown; installId?: unknown; eventId?: unknown };
const isReport = (row: unknown) => BUG_REPORT_KINDS.includes(String((row as ReportRow | null)?.kind));
// A JSON pair, not a joined string: install "a:b" with event "c" and install "a" with event "b:c" stay two reports.
const reportKey = (row: ReportRow) => JSON.stringify([String(row.installId), String(row.eventId)]);
/** True when the latest receipt this browser saw said the site takes problem reports. */
function siteTakesReports(): boolean {
  try { return localStorage.getItem(SITE_TAKES_REPORTS) === "1"; } catch { return false; }
}
/**
 * Keeps the newest receipt's answer. Only an explicit `bugReports: true` is a yes: a receipt without the flag (a site
 * from before in-game reports, or one rolled back to it) is a no and undoes an earlier yes.
 */
function rememberSiteTakesReports(receipts: readonly object[]) {
  const latest = receipts.at(-1);
  if (!latest) return;
  try { localStorage.setItem(SITE_TAKES_REPORTS, (latest as { bugReports?: unknown }).bugReports === true ? "1" : "0"); }
  catch { /* storage off: nothing is remembered, so reports wait */ }
}
function sentReports(): Set<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SENT_REPORTS) ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((key): key is string => typeof key === "string") : []);
  } catch { return new Set(); }
}
function keepSentReports(keys: string[]) {
  if (!keys.length) return;
  try { localStorage.setItem(SENT_REPORTS, JSON.stringify([...new Set([...sentReports(), ...keys])].slice(-SENT_REPORTS_KEPT))); } catch { /* storage off: they may go again */ }
}

const categories: { key: SharingCategory; label: string }[] = [
  { key: "guild", label: "Guild roster, attendance, progression and loot" },
  { key: "gear", label: "My character's gear" },
  { key: "gold", label: "My character's gold and money events" },
  { key: "collection", label: "My collection ownership and completion progress" },
];
const button = "btn btn-primary";
const outlineButton = "btn";
const input = "w-full rounded-control border border-edge bg-canvas p-3 text-base text-fg";
const coverageKinds = new Set(["npc_sighting", "quest", "vendor", "loot", "encounter", "instance_entrance"]);
const steps = [
  { label: "Choose file", icon: "file" },
  { label: "Review", icon: "list" },
  { label: "Receipt", icon: "database" },
] as const;

/** The settled list for the file's build, or null (nothing skipped) without a build or when the site does not answer. */
async function loadSettled(build: unknown): Promise<SettledList | null> {
  if (typeof build !== "string") return null;
  try {
    const response = await fetch(`/api/coverage/settled?build=${encodeURIComponent(build)}`, { signal: AbortSignal.timeout(5000) });
    return response.ok ? parseSettledList(await response.json()) : null;
  } catch { return null; }
}

/**
 * `playerPages`: the site collects player rows. Off, the server drops them, and the preview says so. `pullSummaries`:
 * it collects pull timing, runs and pull summaries. Off, the file is read as the site then reads it, as before them: a
 * pull summary or run counts as an invalid row, exactly as the intake answers.
 */
export default function UploadClient({ playerPages = false, pullSummaries = false }: { playerPages?: boolean; pullSummaries?: boolean } = {}) {
  const [payload, setPayload] = useState<unknown>(null);
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  // The sample is made up, to show the format: it fills the preview and is never sent (intake refuses it too).
  const [isSample, setIsSample] = useState(false);
  const [settled, setSettled] = useState<SettledList | null>(null);
  const [choices, setChoices] = useState<SharingChoices>({});
  const [tokens, setTokens] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [session, setSession] = useState<UploadSession | null>(null);
  const [, refresh] = useState(0);
  const saved = useRef<UploadSession | null>(null);
  const loadId = useRef(0);
  const [withdrawToken, setWithdrawToken] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawStatus, setWithdrawStatus] = useState("");
  const [contributionOptions, setContributionOptions] = useState<{ userId: string; links: { id: string; name: string; realm: string }[] } | null>(null);
  const [contributionConsent, setContributionConsent] = useState(false);
  const [contributionLink, setContributionLink] = useState("");
  const [contributionFile, setContributionFile] = useState(0);
  const [contributionBusy, setContributionBusy] = useState(false);
  const [contributionStatus, setContributionStatus] = useState("");
  const prepared = useMemo(() => {
    if (!payload) return { value: null, error: null };
    const skip = settledSkip(settled, (payload as { clientBuild?: unknown }).clientBuild);
    try { return { value: prepareUpload(payload, choices, tokens.split(/\s+/).filter(Boolean), undefined, skip, { runRecords: pullSummaries }), error: null }; }
    catch (e) { return { value: null, error: e instanceof Error ? e.message : "Could not prepare this file." }; }
  }, [payload, choices, tokens, settled, pullSummaries]);
  const [reportStatus, setReportStatus] = useState("");
  const [reportsTick, setReportsTick] = useState(0);
  // The file's in-game reports this browser has not seen accepted yet.
  const pendingReports = useMemo(() => {
    const rows = (payload as { records?: unknown } | null)?.records;
    if (isSample || !Array.isArray(rows) || reportsTick < 0) return [];
    const sent = sentReports();
    return rows.filter((row): row is ReportRow => isReport(row) && !sent.has(reportKey(row as ReportRow)));
  }, [payload, isSample, reportsTick]);
  // Read on every render: another tab or an earlier file may have changed it.
  const reportsWelcome = reportsTick >= 0 && siteTakesReports();
  const busy = sending || loading || contributionBusy;
  function resetSession() {
    saved.current = null; setSession(null); setError(null); setReportStatus("");
    setContributionConsent(false); setContributionFile(0); setContributionStatus("");
  }
  async function loadFile(file: File) {
    if (busy) return;
    const id = ++loadId.current;
    resetSession(); setPayload(null); setFileName(file.name); setIsSample(false); setSettled(null); setChoices({}); setTokens(""); setLoading(true);
    try {
      if (file.size > 20_000_000) throw new Error("This file exceeds 20 MB. Keep the original and split it before uploading.");
      const text = await file.text();
      let value: unknown;
      // A Polestar Recorder file is converted here, in the browser; its names never leave this page.
      if (/PolestarRecorderDB\s*=/.test(text.slice(0, 500))) value = await convertRecorder(parsePolestarTable(text));
      else if (/\.lua$/i.test(file.name) || /EverlootDB\s*=/.test(text.slice(0, 500))) {
        const parsed = parseEverlootLua(text);
        value = { addonVersion: parsed.version, clientBuild: parsed.clientBuild, records: parsed.records };
      } else value = JSON.parse(text);
      prepareUpload(value, {}, [], undefined, undefined, { runRecords: pullSummaries });
      const list = await loadSettled((value as { clientBuild?: unknown } | null)?.clientBuild);
      if (loadId.current === id) { setSettled(list); setPayload(value); }
    } catch (e) { if (loadId.current === id) setError(e instanceof Error ? e.message : "Could not read this file."); }
    finally { if (loadId.current === id) setLoading(false); }
  }
  function sample() {
    if (busy) return;
    resetSession(); setSettled(null); setChoices({}); setTokens(""); setFileName(""); setIsSample(true);
    const base = { installId: `sample-${crypto.randomUUID()}`, capturedAt: new Date().toISOString() };
    setPayload({ addonVersion: "0.2.0", records: [
      { ...base, eventId: "sample:1", kind: "npc_sighting", npcId: 1234, name: "Forest Spider", mapId: 141, x: 42.5, y: 61, level: 60, reaction: "hostile" },
      { ...base, eventId: "sample:2", kind: "loot", sourceNpcId: 1234, items: [{ itemId: 456, count: 2 }] },
    ] });
  }
  async function send() {
    if (!prepared.value || busy || isSample) return;
    const active = saved.current ?? prepared.value;
    saved.current = active; setSession(active); setSending(true); setError(null);
    try {
      if (active.batches.length) {
        try { await sendBatches(active, fetch, () => refresh((n) => n + 1)); }
        finally { rememberSiteTakesReports(active.receipts); setReportsTick((n) => n + 1); }
      }
      if (active.next === active.batches.length) {
        if (active.batches.length) track("upload_done", { batches: active.batches.length });
        await sendReports();
      }
    }
    catch (e) { setError(e instanceof Error ? e.message : "Network error. Keep your file and retry."); }
    finally { setSending(false); refresh((n) => n + 1); }
  }
  /** After the rest of the file: the reports go only if the latest receipt this browser saw said the site reads them. */
  async function sendReports() {
    if (!pendingReports.length) return;
    if (!siteTakesReports()) {
      setReportStatus(`${reportsWait} They stay in your file, are not marked sent, and go with a later upload.`);
      return;
    }
    const envelope = payload as { addonVersion?: unknown; clientBuild?: unknown };
    const reports = prepareUpload({ addonVersion: envelope.addonVersion, clientBuild: envelope.clientBuild, records: pendingReports }, {}, [], undefined, undefined,
      { runRecords: pullSummaries, bugReports: true });
    let failed = false;
    try { await sendBatches(reports, fetch); } catch { failed = true; }
    const accepted: string[] = [];
    reports.receipts.forEach((receipt, batch) => {
      const rows = JSON.parse(reports.batches[batch]).records as ReportRow[];
      const refused = new Set((receipt.rejected ?? []).map((row) => row.index));
      for (const row of receipt.accepted ?? []) if (rows[row.index] && !refused.has(row.index)) accepted.push(reportKey(rows[row.index]));
    });
    keepSentReports(accepted);
    rememberSiteTakesReports(reports.receipts);
    setReportsTick((n) => n + 1);
    const waiting = pendingReports.length - accepted.length;
    setReportStatus(`${accepted.length} ${accepted.length === 1 ? "problem report" : "problem reports"} sent privately to the Everloot team.`
      + (waiting ? ` ${waiting} could not be taken now${failed ? " (network error)" : ""}; ${waiting === 1 ? "it stays" : "they stay"} in your file and ${waiting === 1 ? "goes" : "go"} with a later upload.` : ""));
  }
  async function withdraw(action: "revoke" | "opt-out") {
    setWithdrawing(true); setWithdrawStatus("");
    try {
      const response = await fetch(`/api/sharing/revoke?action=${action}`, { method: "POST", headers: { Authorization: `Bearer ${withdrawToken.trim()}` } });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error ?? "Withdrawal was not confirmed.");
      setWithdrawStatus(action === "revoke" ? "Grant revoked. It no longer authorizes public records." : "Character opted out. Named records are withheld across guild and character views.");
      setWithdrawToken(""); resetSession();
    } catch (e) { setWithdrawStatus(e instanceof Error ? e.message : "Network error. Retry withdrawal."); }
    finally { setWithdrawing(false); }
  }
  async function loadContributionOptions() {
    setContributionBusy(true); setContributionStatus(""); setContributionConsent(false);
    try {
      const response = await fetch("/api/me/contributions", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Sign in to manage contribution identity.");
      setContributionOptions(result); setContributionLink(result.links[0]?.id ?? "");
    } catch (e) { setContributionOptions(null); setContributionStatus(e instanceof Error ? e.message : "Contribution choices unavailable."); }
    finally { setContributionBusy(false); }
  }
  async function saveContribution(revoke = false) {
    if (!contributionOptions || (!revoke && (!contributionConsent || !contributionLink || !complete || !contributionChoice?.completionKeys.length))) return;
    setContributionBusy(true); setContributionStatus("");
    try {
      const response = await fetch("/api/me/contributions", { method: revoke ? "DELETE" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedUserId: contributionOptions.userId, ...(revoke ? {} : { ...contributionChoice, linkId: contributionLink, consent: true }) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Contribution choice was not saved.");
      setContributionStatus(revoke ? "All your contribution identity choices were removed." : "Request attribution saved for these upload receipts only.");
      setContributionConsent(false);
    } catch (e) { setContributionStatus(e instanceof Error ? e.message : "Contribution choice was not saved."); }
    finally { setContributionBusy(false); }
  }
  const accepted = session?.receipts.reduce((n, receipt) => n + (receipt.accepted?.length ?? 0), 0) ?? 0;
  const rejected = session?.receipts.reduce((n, receipt) => n + (receipt.rejected?.length ?? 0), 0) ?? 0;
  const savedObservations = session?.receipts.some((receipt) => receipt.accepted?.some((row) => coverageKinds.has(row.kind)));
  const complete = !!session && session.next === session.batches.length;
  const reviewing = !!prepared.value;
  // A file with nothing but in-game reports: they can go on their own once a receipt confirmed the site takes them.
  const reportsOnly = !!prepared.value && !prepared.value.batches.length && (pendingReports.length > 0 || !!reportStatus);
  const stage = sending || complete ? 2 : reviewing ? 1 : 0;
  const contributionChoices = session ? contributionFiles(session, payload) : [];
  const contributionChoice = contributionChoices[contributionFile];
  const recorder = (payload as Partial<RecorderPayload> | null)?.recorder;
  const skipped = recorder ? Object.entries(recorder.skipped).sort(([a], [b]) => a.localeCompare(b)) : [];
  const capped = recorder ? Object.entries(recorder.capped).sort(([a], [b]) => a.localeCompare(b)) : [];
  const chooseFile = <label aria-disabled={busy} className={`${reviewing ? "btn btn-sm" : button} cursor-pointer focus-within:ring-2 focus-within:ring-accent ${busy ? "pointer-events-none" : ""}`}>
    {reviewing ? "Choose another file" : "Choose file"}
    <input aria-label="Choose Everloot file" aria-describedby={reviewing ? undefined : "upload-formats"} type="file" accept="application/json,.json,.lua" className="sr-only" disabled={busy}
      onChange={(e) => { const file = e.target.files?.[0]; if (file) void loadFile(file); e.target.value = ""; }} />
  </label>;
  return (
    <div className="min-w-0 space-y-6">
      <Card as="section" aria-labelledby="manual-upload" padding="none">
        <div className="px-4 pt-4 sm:px-6 sm:pt-6">
          <SectionHeading id="manual-upload">Manual upload</SectionHeading>
        </div>
        <ol aria-label="Upload progress" className="grid grid-cols-3 divide-x divide-line border-y border-line bg-canvas/60">
          {steps.map(({ label, icon }, index) => <li key={label} aria-current={stage === index ? "step" : undefined}
            className={`flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-b-2 px-2 py-2 text-meta sm:px-4 ${stage === index ? "border-accent font-semibold text-fg" : "border-transparent text-fg-2"}`}>
            <DocsIcon name={icon} className={stage === index ? "text-accent" : undefined} />{label}
          </li>)}
        </ol>
        <div className="p-4 sm:p-6">
          <div data-drop-zone aria-busy={loading}
            onDragOver={(e) => { e.preventDefault(); if (!busy && e.dataTransfer.types.includes("Files")) setDragging(true); }}
            onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
            onDrop={(e) => { e.preventDefault(); setDragging(false); if (!busy && e.dataTransfer.files[0]) void loadFile(e.dataTransfer.files[0]); }}
            className={`rounded-card border bg-canvas px-4 ${dragging ? "border-accent" : "border-dashed border-edge"} ${reviewing ? "py-3" : "py-6 sm:py-10"}`}>
            {reviewing ? <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <DocsIcon name="file" className="mt-0.5 size-5 text-accent" />
                <p className="min-w-0 break-all text-cell font-medium text-fg" aria-live="polite">{isSample ? "Sample observations" : fileName}</p>
              </div>
              {chooseFile}
            </div> : <div className="text-center">
              <span className="mx-auto inline-flex size-12 items-center justify-center rounded-control border border-line bg-panel text-accent">
                <DocsIcon name="upload" className="size-6" />
              </span>
              <p className="mt-3 text-lg font-semibold text-fg [overflow-wrap:anywhere]" aria-live="polite">{loading ? `Reading ${fileName}…` : "Drop your addon file here"}</p>
              <p id="upload-formats" className="mt-1 text-meta text-fg-2">Everloot.lua, Polestar_Recorder.lua, or JSON · Up to 20 MB</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {chooseFile}
                <button type="button" className={outlineButton} disabled={busy} onClick={sample}>Load sample</button>
              </div>
            </div>}
          </div>
          {!reviewing && <div className="mt-3 flex items-start gap-2 text-meta text-fg-2">
            <DocsIcon name="shield" className="mt-0.5" />
            <p>Review your records in this browser before sending. No account needed.</p>
          </div>}
          {(error || prepared.error) && <p role="alert" className="mt-3 rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error ?? prepared.error}</p>}
        </div>
      </Card>
      {prepared.value && <Card as="section" aria-labelledby="upload-review" className="space-y-3">
        <SectionHeading id="upload-review">Review selected records</SectionHeading>
        <ul className="grid gap-px overflow-hidden rounded-control border border-line bg-line text-sm sm:grid-cols-2">
          {Object.entries(prepared.value.counts).map(([kind, count]) => <li key={kind} className="flex items-center justify-between gap-3 bg-canvas px-3 py-2">
            <span className="text-fg-2">{recordKindLabel(kind)}</span><span className="font-mono font-semibold tabular-nums text-fg">{count.toLocaleString("en-US")}</span>
          </li>)}
        </ul>
        {!Object.keys(prepared.value.counts).length && <p className="text-cell text-fg-2">No records selected to send.</p>}
        {recorder && <div className="mt-3 text-sm text-fg-2">
          {recorder.sessions === 0
            ? <p>This <a className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg" href="https://github.com/fitzforge/polestar" rel="noopener">Polestar Recorder</a> file holds nothing Everloot can use yet. The game can leave it empty after a restart: play a session with the Recorder on, log out, and choose it again.</p>
            : <p>From your <a className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg" href="https://github.com/fitzforge/polestar" rel="noopener">Polestar Recorder</a> file: {recorder.sessions} {recorder.sessions === 1 ? "session" : "sessions"} of {recorder.characters} {recorder.characters === 1 ? "character" : "characters"}, each sent as its own upload.</p>}
          {recorder.unread > 0 && <p className="mt-1 text-fg-2">{recorder.unread} {recorder.unread === 1 ? "session is" : "sessions are"} in a format Everloot does not read and stay out.</p>}
          <p className="mt-1 text-fg-2">What is sent: where you stood when an NPC&apos;s window was open (quest givers, vendors, trainers, flight masters), NPCs you killed or saw as rares (where you stood, never a map pin), rares and treasures your minimap showed (at their own place), the dungeons and raids you entered (where you stood before zoning in) and the bosses you fought there, the quests you accepted with their givers, turn-ins and rewards, and your loot windows (counted, not yet in the drop rates; inside a dungeon or raid, with its id and the boss being fought or just killed). Character names, realms, session names and your notes stay on this computer. The server gives each character its own install id, so a fact counts once three characters on three connections agree on it.</p>
          {skipped.length > 0 && <p className="mt-1 text-fg-2">Not converted: {skipped.map(([kind, n]) => `${kind} (${n.toLocaleString("en-US")})`).join(", ")}.</p>}
          {capped.length > 0 && <p className="mt-1 text-fg-2">The Recorder stopped recording some kinds at its limits: {capped.map(([kind, n]) => `${kind} (${n.toLocaleString("en-US")} not recorded)`).join(", ")}. Those sessions are missing events of that kind.</p>}
        </div>}
        {prepared.value.addons.length > 0 && <div className="mt-3 text-sm text-fg-2">
          <p>Installed addons in this upload ({prepared.value.addons.length}), recorded because you ran <code>/everloot addons on</code>:</p>
          <p className="mt-1 text-fg-2">{prepared.value.addons.join(", ")}</p>
          <p className="mt-1 text-fg-2">This list is never published row by row; the site shows only counts for addons that at least three installs report.</p>
        </div>}
        {censusSummary(prepared.value.census) && <div className="mt-3 text-sm text-fg-2">
          <p>Census in this upload: {censusSummary(prepared.value.census)}, recorded because the census is on in your addon (<code>/everloot census off</code> stops it).</p>
          <p className="mt-1 text-fg-2">Each row holds a character&apos;s game id, race, class, level and faction, never a name. The server replaces the id with a key before anything is stored, and the site shows only counts that cover at least 10 characters from at least three installs.</p>
        </div>}
        {(prepared.value.counts.player_seen ?? 0) > 0 && <div className="mt-3 text-sm text-fg-2">
          <p>Players in this upload: {prepared.value.counts.player_seen.toLocaleString("en-US")}, recorded because you ran <code>/everloot players on</code>.</p>
          {playerPages
            ? <p className="mt-1 text-fg-2">Each row holds a character&apos;s name, realm, race, class, level and guild, and the day it was seen, never where. Everloot keeps the newest row per character and shows it on a public player page with a link to hide it. Characters whose owners hid them are skipped.</p>
            : <p className="mt-1 text-fg-2">Everloot does not collect player rows yet, so the server drops these. They stay in your file.</p>}
        </div>}
        {(prepared.value.counts.pull_summary ?? 0) > 0 && <div className="mt-3 text-sm text-fg-2">
          <p>Boss pulls in this upload: {prepared.value.counts.pull_summary.toLocaleString("en-US")}. The addon records them unless you turn them off with <code>/everloot pulls off</code>, which also deletes them from your file.</p>
          <p className="mt-1 text-fg-2">Each row holds the boss, kill or wipe and how long it took, and for each member of your group their name, realm, class, role and the damage, healing, damage taken and deaths the game&apos;s damage meter showed.</p>
          <p className="mt-1 text-fg-2">Everloot keeps them privately for a year: no page shows them, and they are not in the public data. Characters whose owners hid them are left out, and anyone can <a className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg" href="/players/opt-out">hide a character</a>, which deletes it from every stored pull.</p>
        </div>}
        {prepared.value.skipped.length > 0 && <p className="mt-3 text-sm text-fg-2">
          Skipped {prepared.value.skipped.length.toLocaleString("en-US")} already settled: {prepared.value.skipped.length === 1 ? "this row repeats a fact" : "these rows repeat facts"} at least five installs agree on, with no other report for 14 days, so Everloot does not need {prepared.value.skipped.length === 1 ? "it" : "them"} again. {prepared.value.skipped.length === 1 ? "It stays" : "They stay"} in your file.
        </p>}
        <p className="mt-3 text-sm text-fg-2">{prepared.value.held.legacy} legacy records without event IDs, {prepared.value.held.named} unchecked named records, and {prepared.value.held.invalid} invalid records stay out of this upload. Keep your original file.</p>
        {pendingReports.length > 0 && <p className="mt-1 text-sm text-fg-2">
          Problem reports you wrote in the game: {pendingReports.length}. They go after the rest of this upload, privately to the Everloot team for review, and are never shown on this site. A report the team files becomes a public issue on Everloot&apos;s GitHub, with what you wrote and its details block.
          {!prepared.value.batches.length && (reportsWelcome
            ? " This file has nothing else to send, so they go on their own."
            : ` This file has nothing else to send, so they wait for a later upload with other records. ${reportsWait}`)}
        </p>}
        {prepared.value.held.links > 0 && <p className="mt-1 text-sm text-fg-2">Character link codes never go in an upload. The Everloot Desktop App, signed in to your account, sends them to your account.</p>}
        {prepared.value.held.local > 0 && <p className="mt-1 text-sm text-fg-2">Your professions, talents, character stats, PvP standing, raid lockouts and boss kills never go in an upload. They stay in your file. The Everloot Desktop App can sync your raid lockouts to your account.</p>}
        <p className="mt-2 text-sm text-fg-2">{prepared.value.batches.length} {prepared.value.batches.length === 1 ? "batch" : "batches"}. A storage receipt confirms saved records. A batch whose every record is rejected is processed without saving its records, so later batches can continue. Named choices are checked against the grant on the server.</p>
        {isSample && <p className="mt-3 text-sm text-fg-2">This is a sample, to show what an upload holds. It is never sent. Choose your own file to upload.</p>}
        <Disclosure summary="Named sharing choices" wide>
          <fieldset disabled={busy} aria-label="Named sharing choices" className="space-y-3 pb-3">
            <p>Anonymous sightings are included. Guild sharing requires verified officer authority. Character sharing requires verified ownership.</p>
            <div className="divide-y divide-line rounded-control border border-line bg-canvas">
              {categories.map(({ key, label }) => <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm text-fg">
                <input type="checkbox" className="accent-accent" checked={choices[key] === true} onChange={(e) => { resetSession(); setChoices({ ...choices, [key]: e.target.checked }); }} />{label}
              </label>)}
            </div>
            <label className="block">Verification grants (separate multiple grants with spaces)
              <input type="password" autoComplete="off" className={input + " mt-2"} value={tokens}
                onChange={(e) => { resetSession(); setTokens(e.target.value); }} />
            </label>
            <p className="text-meta text-fg-2">Use the scoped grants Everloot issued after verifying your authority. Keep your account credentials out of this field.</p>
          </fieldset>
        </Disclosure>
        <div className="border-t border-line pt-3">
          <button type="button" disabled={busy || isSample || (reportsOnly ? !reportsWelcome || !pendingReports.length : !prepared.value.batches.length || complete)}
            onClick={() => void send()} className={button}>
            {isSample ? "Samples are not sent" : sending ? "Sending…" : reportsOnly ? "Send problem reports"
              : complete ? rejected ? "Upload processed" : "Upload complete" : session?.next ? "Resume upload" : "Send upload"}
          </button>
        </div>
      </Card>}
      {session && <div role="status"><Card as="section" aria-labelledby="upload-receipt" className="text-sm text-fg-2">
        <SectionHeading id="upload-receipt">Upload receipt</SectionHeading>
        <p className="font-semibold text-fg">{complete ? rejected ? "Upload processed with rejections. Keep your file." : "Upload processed." : error ? "Upload paused. Keep your file." : "Uploading…"}</p>
        <p className="mt-2">{session.next} of {session.batches.length} batches processed; {accepted} records saved{rejected ? `, ${rejected} records rejected` : ""}.</p>
        <progress aria-label="Processed upload batches" value={session.next} max={session.batches.length} className="mt-3 w-full accent-accent" />
        {error && <p className="mt-2">Retry resumes at the first unresolved batch. Previously processed batches are retained.</p>}
        {reportStatus && <p className="mt-2">{reportStatus}</p>}
        {!!rejected && <p className="mt-2">Rejected records were not saved. Keep your original file and check the reasons below before uploading them again.</p>}
        {!!rejected && <ul className="mt-2">{session.receipts.flatMap((receipt, batch) => (receipt.rejected ?? []).map((item) =>
          <li key={`${batch}-${item.index}`}>Batch {batch + 1}, record {item.index}: {item.reason}</li>))}</ul>}
        {complete && savedObservations && <p className="mt-3 border-t border-line pt-3">
          Public facts are checked separately. <Link href="/database/coverage" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">See where another report can help</Link>.
        </p>}
      </Card></div>}
      <div>
      <Disclosure as="h2" summary="Contribution identity (optional)" wide open={complete}>
        <div className="pb-4">
        <p className="text-sm text-fg-2">Uploads remain anonymous unless you separately choose a linked public character for the uploaded request. This lets authorized human operators see that character beside these receipts in the private operations dashboard. It does not mean this character authored every record in a mixed-character file, and it never names past uploads automatically.</p>
        {complete && !contributionChoices.some(file => file.completionKeys.length) && <p className="mt-3 text-sm text-fg-2">This file has no matching character key for attribution. Keep these uploads anonymous; observed character names cannot establish a submitter.</p>}
        <button className={outlineButton + " mt-3"} disabled={contributionBusy || busy} onClick={() => void loadContributionOptions()}>Manage contribution identity</button>
        {contributionOptions && <div className="mt-3 space-y-3 text-sm text-fg-2">
          {contributionOptions.links.length === 0 && <p>No eligible character yet. <a href="/settings#characters" className="underline">Link your own character and turn on its public page</a> before opting in.</p>}
          {complete && contributionChoices.length > 1 && <label className="block">Uploaded installation
              <select className={input + " mt-1"} value={contributionFile} onChange={e => { setContributionFile(Number(e.target.value)); setContributionConsent(false); }}>
                {contributionChoices.map((file, index) => <option key={file.installId} value={index}>Installation {index + 1}: {file.uploadIds.length} receipts</option>)}
              </select>
          </label>}
          {complete && contributionChoice?.completionKeys.length > 0 && contributionOptions.links.length > 0 && <fieldset disabled={contributionBusy || busy} className="space-y-3">
            <label className="block">Your public linked character
              <select className={input + " mt-1"} value={contributionLink} onChange={e => { setContributionLink(e.target.value); setContributionConsent(false); }}>
                {contributionOptions.links.map(link => <option key={link.id} value={link.id}>{link.name} · {realmLabel(link.realm)}</option>)}
              </select>
            </label>
            <label className="flex items-start gap-3"><input aria-label="Share contribution character" type="checkbox" checked={contributionConsent} onChange={e => setContributionConsent(e.target.checked)} />
              I choose to show this character as the context for these upload receipts to authorized human operators. The server checks that its own key is in this file. This choice does not mean this character authored every record.
            </label>
            <button className={outlineButton} disabled={!contributionConsent || !contributionLink} onClick={() => void saveContribution()}>Attribute these upload receipts</button>
          </fieldset>}
          <p>Turning its page private, hiding or unlinking the character removes its named association from the dashboard. You can also remove all your choices here.</p>
          <button className={outlineButton} disabled={contributionBusy} onClick={() => void saveContribution(true)}>Remove all my contribution identity choices</button>
        </div>}
        {contributionStatus && <p role="status" className="mt-3 text-sm text-fg-2">{contributionStatus}</p>}
        </div>
      </Disclosure>
      <Disclosure as="h2" summary="Withdraw named sharing" wide>
        <div className="pb-3">
        <p className="mt-3">Revoke a grant to withdraw the records it authorized. A verified character owner can also opt out across guild rosters, attendance, loot, gear and gold. An opt-out stays in effect for later uploads.</p>
        <label className="block mt-3">Grant to withdraw
          <input type="password" autoComplete="off" className={input + " mt-2"} value={withdrawToken} onChange={(e) => setWithdrawToken(e.target.value)} disabled={withdrawing} />
        </label>
        <div className="mt-3 flex flex-wrap gap-3">
          <button className={outlineButton} disabled={withdrawing || !/^[a-f0-9]{64}$/.test(withdrawToken.trim())} onClick={() => void withdraw("revoke")}>Revoke grant</button>
          <button className={outlineButton} disabled={withdrawing || !/^[a-f0-9]{64}$/.test(withdrawToken.trim())} onClick={() => void withdraw("opt-out")}>Opt out character</button>
        </div>
        {withdrawStatus && <p role="status" className="mt-3">{withdrawStatus}</p>}
        </div>
      </Disclosure>
      </div>
    </div>
  );
}
