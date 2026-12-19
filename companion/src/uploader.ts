import { readFileSync } from "node:fs";
import { RUN_RECORD_KINDS, UPLOAD_LIMITS, type RecordKind } from "@everloot/protocol";
import { parseEverlootLua, type EverlootFile } from "../../web/src/lib/sv-parse";
import { prepareUpload, sendBatches, type BatchReceipt } from "../../web/src/lib/upload-batches";
import { settledSkip, type SettledList } from "../../kb/src/settled-list";
import { receiptKeyForSite, type SentState } from "./sent-state";
import type { SiteCollects } from "./site-collects";

export interface UploadOptions {
  /** Site origin, e.g. https://everloot.app. */
  endpoint: string;
  fetch?: typeof fetch;
  state: SentState;
  /** The player allowed census counts in the Desktop App; without it the census waits for the upload page. */
  census?: boolean;
  /**
   * The Desktop App's "Send the player pages with the uploads" setting is on (on in a new Desktop App install); without
   * it, player rows wait for the upload page. The command-line uploader never sets it.
   */
  players?: boolean;
  /**
   * Send pull summaries. The Desktop App sets it: the addon's own switch (`/everloot pulls off`) is the player's choice,
   * as on the upload page. The command-line uploader does not, so it sends no named kind at all.
   */
  pulls?: boolean;
  /**
   * What each site last said about reading pull timing, runs and pull summaries (`RUN_RECORD_KINDS`). Every receipt from a
   * site with them on says `runRecords: true`, so the answer is learnt from the other rows' batches: the rows go only
   * once a site's last receipt said so, and until then stay unsent here, not marked sent, and the file is read as that
   * site reads it, as before them. Without it they are never sent. In-game reports (`BUG_REPORT_KINDS`) work the same
   * way: they go only once the site's last receipt said `bugReports: true`; every receipt is read for it.
   */
  collects?: SiteCollects;
  /**
   * The settled list for the file's build (`/api/coverage/settled`), or a function that loads it for a build. Rows
   * whose fact is settled are left out and marked handled; without a list, or for another build, nothing is skipped.
   */
  settled?: SettledList | null | ((build: string | undefined) => Promise<SettledList | null>);
  /** How long one batch may take, its answer included, before it counts as failed. One minute by default. */
  timeoutMs?: number;
  /**
   * Reads the file, as `parseEverlootLua(readFileSync(file, "utf8"))` does by default, with the same errors. It may
   * leave out the records `sent` names as sent already (the Desktop App parses off its main thread and takes only the
   * rest across). Every record it returns is still checked against the sent state here. `eventIds` lists every
   * record's event id in the file (null for a record without one), the ones left out too: upload history keeps those.
   */
  read?: (file: string, sent: (installId: string, eventId: string) => boolean) => Promise<EverlootFile & { eventIds: ReadonlyArray<string | null> }>;
  /**
   * Whether another save file carries this file's install id. Upload history is cut to the events still in the file
   * after each read, so two files with one install id would cut each other's; while this says yes, it is kept whole.
   */
  sharesInstall?: (installId: string) => boolean | Promise<boolean>;
}

/** Installed addon lists go only from the upload page, after its preview; the companion never sends them. */
const ADDON_LIST: RecordKind = "addon_seen";
/**
 * The census goes from the upload page, which shows its counts first, or from the Desktop App when the
 * player allowed it on the app's setup screen or in its settings. The kinds are plain strings because
 * the census intake change adds them to @everloot/protocol.
 */
const CENSUS = new Set<string>(["census_self", "census_seen"]);

/** Named player rows go from the upload page, which says what they are first, or from here only with `players`. */
const PLAYERS: RecordKind = "player_seen";

/** Pull summaries name everyone in the group: they go from the upload page, or from here only with `pulls`. */
const PULLS: RecordKind = "pull_summary";

/** An answer past the largest request the intake takes is not a receipt. */
const MAX_ANSWER_BYTES = UPLOAD_LIMITS.maxBodyBytes;
const KEEP = "Nothing more was marked sent; keep your file and retry.";

/** Milliseconds a Retry-After header asks for, in seconds or as a date; null when it says nothing usable. */
function retryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const ms = Number.isFinite(Number(value)) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** The site answered 429. `retryAfterMs` is its Retry-After, or null when the header said nothing usable. */
export class RateLimited extends Error {
  constructor(message: string, readonly retryAfterMs: number | null) { super(message); }
}

/** Reads the whole answer, or null when it runs past `MAX_ANSWER_BYTES`. */
async function readAnswer(reader: ReadableStreamDefaultReader<Uint8Array> | undefined): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ANSWER_BYTES) { void reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Turns an answer `sendBatches` could not use into an error that says what happened: a refusal by its status and the
 * site's own short reason, a rate limit with its wait, a page that is no receipt. The page itself is never repeated.
 */
function refusal(response: Response, text: string | null, site: string): Error | null {
  let body: unknown;
  try { body = text === null ? undefined : JSON.parse(text); } catch { body = undefined; }
  const error = (body as { error?: unknown } | undefined)?.error;
  const said = typeof error === "string" ? error.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (response.status === 429) {
    const wait = retryAfterMs(response.headers.get("retry-after"));
    return new RateLimited(`${said || `${site} rate limited this upload. Keep your file.`}${wait ? ` Try again in ${Math.max(1, Math.round(wait / 60_000))} min.` : ""}`, wait);
  }
  if (!response.ok) {
    if (said) return new Error(`${said} (HTTP ${response.status})`);
    return new Error(response.status >= 500
      ? `${site} had a server error (HTTP ${response.status}). ${KEEP}`
      : `${site} refused the upload (HTTP ${response.status}). ${KEEP}`);
  }
  if (!body || typeof body !== "object") return new Error(`${site} answered with something that is not an Everloot receipt (HTTP ${response.status}). Check the site address and any network sign-in page. ${KEEP}`);
  return null;
}

/** The site read every row of a batch and kept none. Its rows stay unsent; the upload goes on with the next batch. */
class EveryRowRejected extends Error {
  constructor(readonly receipt: BatchReceipt) { super("The site turned away every row of a batch."); }
}

/**
 * The receipt of a 422 that turns away every row of `batch` by its own index, once each, with nothing accepted, no
 * claim of storage and no error of its own. Anything less exact is a refusal of the whole request, and stops the run.
 */
function everyRowRejected(response: Response, text: string | null, batch: unknown): BatchReceipt | null {
  if (response.status !== 422 || text === null || typeof batch !== "string") return null;
  let receipt: Record<string, unknown> | null, rows: unknown;
  try { receipt = JSON.parse(text); rows = JSON.parse(batch).records; } catch { return null; }
  if (!receipt || typeof receipt !== "object" || receipt.ok !== false || "error" in receipt || "persisted" in receipt || "uploadId" in receipt) return null;
  const { accepted, rejected } = receipt;
  if (!Array.isArray(rows) || !Array.isArray(accepted) || accepted.length || !Array.isArray(rejected) || rejected.length !== rows.length) return null;
  const indices = new Set(rejected.map((r) => (r as { index?: unknown } | null)?.index));
  if (indices.size !== rows.length || ![...indices].every((i) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < rows.length)) return null;
  return receipt as unknown as BatchReceipt;
}

/**
 * `send` with a time limit on each request, its answer included, and plain errors for what `sendBatches` could not
 * read. A usable answer goes on unchanged: `sendBatches` still checks the receipt before anything is marked sent.
 */
function bounded(send: typeof fetch, site: string, timeoutMs: number): typeof fetch {
  return async (url, init) => {
    const controller = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Aborting stops a real fetch and its body; cancelling the reader stops a body that ignores the signal.
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${site} did not answer within ${Math.round(timeoutMs / 1000)} s. ${KEEP}`));
        controller.abort();
        void reader?.cancel().catch(() => {});
      }, timeoutMs);
    });
    try {
      const response = await Promise.race([send(url, { ...init, signal: controller.signal }).catch((err: unknown) => {
        const code = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
        throw new Error(`Could not reach ${site}${typeof code === "string" ? ` (${code})` : ""}. ${KEEP}`);
      }), late]);
      reader = response.body?.getReader();
      const text = await Promise.race([readAnswer(reader), late]);
      const rejected = everyRowRejected(response, text, init?.body);
      if (rejected) throw new EveryRowRejected(rejected);
      const error = refusal(response, text, site);
      if (error) throw error;
      return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * `rejected` counts the rows the site did not accept this run: they stay unsent and go again next run. `heldRuns`
 * counts the runs and pull summaries kept here because the site does not read them yet.
 */
export interface UploadResult { sent: number; batches: number; skipped: number; heldNamed: number; heldLegacy: number; heldAddons: number; heldCensus: number; heldPlayers: number; heldRuns: number; heldReports: number; invalid: number; rejected: number }

/**
 * Send one SavedVariables file's unsent events, the same way the upload page does: named categories
 * stay on this machine (no sharing choices, no grants), and progress advances only on a confirmed receipt.
 * The installed addon list stays here too: it is sent only from the upload page, after its preview. Player rows and
 * the census stay here too unless `players` or `census` is set.
 */
export async function uploadFile(file: string, options: UploadOptions): Promise<UploadResult> {
  const keys = new Map<string, string>();
  const sent = (installId: string, eventId: string) => {
    let key = keys.get(installId);
    if (key === undefined) { key = receiptKeyForSite(installId, options.endpoint); keys.set(installId, key); }
    return options.state.has(key, eventId);
  };
  const read = options.read ? await options.read(file, sent) : null;
  const parsed = read ?? parseEverlootLua(readFileSync(file, "utf8"));
  const receiptKey = receiptKeyForSite(parsed.installId, options.endpoint);
  if (!(await options.sharesInstall?.(parsed.installId))) {
    const ids = read ? read.eventIds : parsed.records.map((r) => r.eventId);
    options.state.keepOnly(receiptKey, new Set(ids.filter((id): id is string => typeof id === "string")));
  }
  const unsent = parsed.records.filter((r) => typeof r.eventId !== "string" || !options.state.has(receiptKey, r.eventId));
  const held = (r: Record<string, unknown>) => !options.census && CENSUS.has(String(r.kind));
  const heldCensus = unsent.filter(held).length;
  const heldPlayer = (r: Record<string, unknown>) => !options.players && r.kind === PLAYERS;
  const heldPlayers = unsent.filter(heldPlayer).length;
  // Pull summaries name the group: never without `pulls`. Runs and pull summaries go only to a site that reads them.
  const heldPull = (r: Record<string, unknown>) => !options.pulls && r.kind === PULLS;
  const heldPulls = unsent.filter(heldPull).length;
  const origin = new URL(options.endpoint).origin;
  const reads = options.collects?.get(origin)?.collects === true;
  const isRun = (r: Record<string, unknown>) => RUN_RECORD_KINDS.includes(String(r.kind));
  const heldRun = (r: Record<string, unknown>) => !reads && isRun(r) && !heldPull(r);
  const heldRuns = unsent.filter(heldRun).length;
  // In-game reports go only to a site whose last receipt said it reads them; the batch builder holds them otherwise.
  // A file whose only unsent rows are reports, before any receipt from the site, keeps them for the next upload that
  // has other rows: nothing is sent just to ask (no request without records).
  const readsReports = options.collects?.get(origin)?.reports === true;
  const records = unsent.filter((r) => r.kind !== ADDON_LIST && !heldPull(r) && !heldRun(r) && !heldPlayer(r) && !held(r));
  const list = typeof options.settled === "function" ? await options.settled(parsed.clientBuild) : options.settled;
  const session = prepareUpload({ addonVersion: parsed.version, clientBuild: parsed.clientBuild, records }, {}, [], undefined, settledSkip(list, parsed.clientBuild),
    { runRecords: reads, bugReports: readsReports });
  // A settled row is handled: it is not weighed again next time, whether or not the rest is sent.
  if (session.skipped.length) options.state.add(receiptKey, session.skipped);
  const result = { sent: 0, batches: session.batches.length, skipped: session.skipped.length, heldNamed: session.held.named + heldPulls, heldLegacy: session.held.legacy,
    heldAddons: unsent.length - records.length - heldCensus - heldPlayers - heldPulls - heldRuns, heldCensus, heldPlayers, heldRuns, heldReports: session.held.reports, invalid: session.held.invalid, rejected: 0 };
  if (session.batches.length === 0) return result;
  const send = bounded(options.fetch ?? fetch, new URL(options.endpoint).host, options.timeoutMs ?? 60_000);
  // Every receipt says whether the site reads runs and pull summaries; the last one is kept, but only for a file that
  // has them, so an install whose addon never writes them never gets the file.
  const learning = unsent.some(isRun);
  // In-game reports are learnt from every valid receipt, a file without reports included, so a report written later
  // goes with the first upload after it, even when it is the only row left to send.
  let said: boolean | undefined;
  let saidReports: boolean | undefined;
  const learn = (receipt: BatchReceipt) => {
    if (learning) said = (receipt as { runRecords?: unknown }).runRecords === true;
    saidReports = (receipt as { bugReports?: unknown }).bugReports === true;
  };
  const progress = () => {
    // Only the rows the receipt names as accepted are sent. A rejected row, or an index that names no row, stays
    // unsent and goes again next run: a stored batch can still turn rows away for now (a store that was down).
    const rows = JSON.parse(session.batches[session.next - 1]).records as { eventId: string }[];
    if (session.receipts[session.next - 1].rejected != null && !Array.isArray(session.receipts[session.next - 1].rejected)) {
      throw new Error("The site returned an invalid receipt. Keep your file and retry.");
    }
    const rejected = new Set((session.receipts[session.next - 1].rejected ?? [])
      .map((r) => (r as { index?: unknown } | null)?.index));
    const indices = new Set((session.receipts[session.next - 1].accepted ?? [])
      .map((a) => (a as { index?: unknown } | null)?.index)
      .filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < rows.length && !rejected.has(i)));
    options.state.add(receiptKey, [...indices].map((i) => rows[i].eventId));
    learn(session.receipts[session.next - 1]);
    result.sent += indices.size;
    result.rejected += rows.length - indices.size;
  };
  const intake = new URL("/api/intake", options.endpoint).href;
  // A batch the site turned away whole is passed over with its own receipt, so each receipt stays with its batch; one
  // pass at most per batch. Any other failure stops the run.
  try {
    for (;;) {
      try { await sendBatches(session, send, progress, intake); break; } catch (err) {
        if (!(err instanceof EveryRowRejected)) throw err;
        learn(err.receipt);
        session.receipts.push(err.receipt); session.next++;
        result.rejected += err.receipt.rejected!.length;
      }
    }
  } finally {
    if (said !== undefined || saidReports !== undefined) {
      const before = options.collects?.get(origin);
      const reports = saidReports ?? before?.reports;
      options.collects?.set(origin, { collects: said ?? before?.collects ?? false, at: Date.now(), ...(reports === undefined ? {} : { reports }) });
    }
  }
  return result;
}
