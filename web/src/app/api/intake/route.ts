import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { COMPLETION_CATALOG_KINDS, parseUpload, UPLOAD_LIMITS, type CanonicalUpload, type StoredRecord, type StoredUpload } from "@everloot/protocol";
import { uploadStore, sharingStore } from "@/lib/upload-store";
import { intakeQuota, type QuotaResult } from "@/lib/intake-quota";
import { recordUsage } from "@/lib/usage-metrics";
import { censusDateProblem, characterSecret, isCensusRow, storedCensusRow } from "@/lib/census-intake";
import { MARKET_LIMITS, realmKey } from "@kb/market";
import { authorizeRecord, sharingCategory, type PublicationGrant } from "@kb/publication";
import { isPlayerRow, playerDateProblem, playerPagesOn, playerStoreProblem, playerUpsert, PLAYERS_PER_UPLOAD, type PlayerUpsert } from "@/lib/player-pages";
import { playerStore } from "@/lib/player-store";
import { isLinkRow } from "@/lib/character-links";
import { isPullRow, pullProblem, pullSummariesOn, pullUpsert, type PullUpsert } from "@/lib/pull-summaries";
import { pullStore } from "@/lib/pull-store";
import { gameReportProblem, storeGameReport, type GameReport } from "@/lib/player-reports";
import { guildKillProblem, guildsOn, hiddenGuildsForIntake, isGuildKillRow } from "@/lib/guilds";
import { censusDailyCap } from "@kb/census-rows";
import { isRecorderInstall } from "@kb/recorder-installs";
import { isSampleInstall } from "@kb/sample-installs";
import { RECORDER_KINDS, RECORDER_SOURCE, recorderCharacter } from "@/lib/polestar-recorder";
import { settledForIntake, settledTally, settledTallyOn } from "@/lib/settled-store";
import { beyondSettled, matchSettled } from "@kb/settled-list";
import { outcomeReason, recordIntakeTelemetry, type IntakeTelemetry } from "@/lib/ops/telemetry";

/**
 * POST /api/intake — step 1: parse + store the accepted records, return a receipt.
 * Storage is `uploadStore`: an R2 object plus a Supabase index row in production, a local
 * JSON file in dev. Rollups and corroboration are step 2.
 * Only schema-parsed records are stored, so what the store holds is what the receipt describes.
 * Production request and install admission share atomic Supabase counters.
 * With EVERLOOT_SETTLED_TALLY=1, a row that repeats a settled fact in every field is counted, not stored (below).
 */
export const dynamic = "force-dynamic";

async function admission(check: () => Promise<QuotaResult>) {
  try {
    const result = await check();
    if (!result.allowed) return NextResponse.json({ ok: false, error: "Upload rate limited. Keep your file and retry later." },
      { status: 429, headers: { "retry-after": String(result.retryAfter), "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "Upload admission unavailable. Keep your file and retry." }, { status: 503 });
  }
  return null;
}

export async function POST(req: Request) {
  const telemetry: Omit<IntakeTelemetry, "reason"> = {};
  try {
    const response = await handleIntake(req, telemetry);
    // Read only the final receipt, after every required store has confirmed persistence.
    const body = await response.clone().json().catch(() => null) as { ok?: boolean; accepted?: unknown[]; rejected?: unknown[] } | null;
    recordIntakeTelemetry({ ...telemetry, reason: outcomeReason(response.status),
      records: body?.ok ? body.accepted?.length ?? 0 : 0, rejectedRecords: body?.rejected?.length ?? 0 });
    return response;
  } catch (error) {
    recordIntakeTelemetry({ reason: "internal_failure" });
    throw error;
  }
}

async function handleIntake(req: Request, telemetry: Omit<IntakeTelemetry, "reason">) {
  const requestDenied = await admission(() => intakeQuota.request(req));
  if (requestDenied) return requestDenied;
  recordUsage("api.intake");
  let payload: unknown;
  try {
    const reader = req.body?.getReader();
    if (!reader) throw new Error("empty body");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > UPLOAD_LIMITS.maxBodyBytes) {
        await reader.cancel();
        return NextResponse.json({ ok: false, error: "Upload batch exceeds 1 MB. Split the file and retry." }, { status: 413 });
      }
      chunks.push(chunk.value);
    }
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return NextResponse.json({ ok: false, error: "body must be JSON" }, { status: 400 });
  }
  // Pull timing, runs and pull summaries are read only with their switch on. Off, intake parses as it did before them
  // (`runRecords: false`): an encounter row keeps only its old fields and the two new kinds are unknown, so every
  // upload gets the answer it got then. On, every receipt says so, which is how an uploader knows to send them.
  const pullsOn = pullSummariesOn();
  const parsed = parseUpload(payload, { runRecords: pullsOn });
  const receipt: typeof parsed.receipt & { runRecords?: true; bugReports?: true } = parsed.receipt;
  if (pullsOn) receipt.runRecords = true;
  // Every receipt says the site reads in-game reports, which is how an uploader knows to send its queued ones.
  receipt.bugReports = true;
  if (!parsed.ok || parsed.upload.records.length === 0) {
    return NextResponse.json({ ok: false, ...receipt }, { status: 422 });
  }
  const upload: CanonicalUpload = parsed.upload;
  const telemetryRecords = new Map(receipt.accepted.map((entry, i) => [entry.index, upload.records[i]]));
  // Rows converted from a Polestar Recorder file come with a character id the browser hashed; the server gives them
  // their install id, so a player cannot pick several. See lib/polestar-recorder.ts.
  const recorder = upload.source === RECORDER_SOURCE;
  let recorderInstall: string | undefined;
  if (recorder) {
    const character = recorderCharacter(upload.records);
    if (!character) {
      return NextResponse.json({ ok: false, error: "A Polestar Recorder upload carries one character's rows under one polestar- id.", ...receipt }, { status: 422 });
    }
    recorderInstall = intakeQuota.recorderInstall(req, character);
    if (!recorderInstall) return NextResponse.json({ ok: false, error: "Upload admission unavailable. Keep your file and retry." }, { status: 503 });
  }
  const options = payload as { sharing?: Record<string, unknown>; grantTokens?: unknown };
  const tokens = options.grantTokens ?? [];
  if (!Array.isArray(tokens) || tokens.length > UPLOAD_LIMITS.grantTokensMax || tokens.some((t) => typeof t !== "string" || !/^[a-f0-9]{64}$/.test(t))) {
    return NextResponse.json({ ok: false, error: "Invalid verification grants" }, { status: 400 });
  }
  const needsAuthority = upload.records.some((row) => sharingCategory(row) !== null);
  let grants: PublicationGrant[] = [];
  try {
    if (needsAuthority) grants = (await Promise.all(tokens.map((token) => sharingStore.lookup(token)))).filter((g): g is PublicationGrant => g !== null);
  } catch {
    return NextResponse.json({ ok: false, error: "Verification storage unavailable. Keep your file and retry." }, { status: 503 });
  }
  const authorized: StoredRecord[] = [];
  const accepted = [];
  // Census rows are stored only under the server's character key; without it they are dropped, GUID and all.
  const censusSecret = characterSecret();
  // Event ids kept per install, kind and UTC day, seeded from what the install already stored in earlier uploads:
  // past the daily cap a new character is refused, a repeat is not.
  const censusDays = new Map<string, Set<string>>();
  const censusSeeded = new Set<string>();
  const censusReporter = upload.records.some(isCensusRow) ? intakeQuota.reporter(req) : undefined;
  // Player rows never go into the upload: with the switch on they are written to the players table, one row per
  // character, in one batch below. With it off they are dropped here.
  const playersOn = playerPagesOn();
  const players: PlayerUpsert[] = [];
  const playerInstalls = new Set<string>();
  // Pull summaries name the whole group, so they never go into the upload object or the corpus: they are written to
  // the pull tables, where a hidden character is skipped and can later be deleted. They parse only with the switch on.
  const pulls: PullUpsert[] = [];
  // In-game reports never go into the upload object or the corpus: each is stored through `submit_game_report`,
  // held for triage on /ops/reports, at most 5 per install a day (the database counts). Its index stays with it so a
  // report the store refuses moves from accepted to rejected below.
  const reports: { report: GameReport; entry: (typeof receipt.accepted)[number] }[] = [];
  const grantHashes = new Set<string>();
  const scanRealms = new Set<string>();
  // Past settling (docs/design/specs/2026-10-21-coverage-plateau-design.md, section 4): a row whose every field matches
  // its settled fact adds its install to that fact's tally and is not stored; a row that differs in any field is stored
  // in full, the signal a fact changed. The list is the upload's build's; a file without a build is read against the
  // site's. A build the cron has not looked at has no list, so nothing is tallied. Off unless the switch is on.
  const tallyBuild = settledTallyOn() ? upload.clientBuild ?? (await import("@/lib/coverage-compute")).COVERAGE_BUILD : null;
  const settled = tallyBuild ? await settledForIntake(tallyBuild) : null;
  const tallied: { row: StoredRecord; fact: string }[] = [];
  // Guild kill rows are kept only with the guild pages on, and never for a hidden guild; the hide list is read once.
  const guildsCollecting = guildsOn();
  const hiddenGuilds = guildsCollecting && upload.records.some(isGuildKillRow) ? await hiddenGuildsForIntake() : null;
  for (let i = 0; i < upload.records.length; i++) {
    const row = upload.records[i];
    const recorderProblem = recorder ? (RECORDER_KINDS.includes(row.kind) ? null : "A Polestar Recorder upload carries NPC positions, quests, loot, instance entrances, encounters and object sightings only.")
      : isRecorderInstall(row.installId) ? "Install ids starting with ps- are given by the server to Polestar Recorder uploads."
      // The upload page's "Load sample" rows are made up; four of them once agreed on an NPC that does not exist.
      : isSampleInstall(row.installId) ? "This is the upload page's sample, which is never stored. Choose your own Everloot.lua to send." : null;
    if (recorderProblem) {
      receipt.rejected.push({ index: receipt.accepted[i].index, reason: recorderProblem });
      continue;
    }
    if (recorderInstall) row.installId = recorderInstall;
    if (row.kind === "auction_snapshot") {
      // One file cannot name dozens of realms: the market keeps a handful per upload.
      const key = realmKey(row.realm);
      if (!scanRealms.has(key) && scanRealms.size >= MARKET_LIMITS.realmsPerUpload) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: `An upload may carry scans from at most ${MARKET_LIMITS.realmsPerUpload} realms.` });
        continue;
      }
      scanRealms.add(key);
    }
    const category = sharingCategory(row);
    const matching = category ? grants.filter((g) => authorizeRecord(row, [g.tokenHash], { grants: [g], suppressions: [] }, new Date())) : [];
    if (category && (options.sharing?.[category] !== true || matching.length === 0)) {
      receipt.rejected.push({ index: receipt.accepted[i].index, reason: "Named data requires an explicit sharing choice and a current matching verified grant." });
      continue;
    }
    if ("claimToken" in row) delete row.claimToken;
    if (isLinkRow(row)) {
      // A link row carries a GUID and a code: it is redeemed at /api/me/characters/links and never stored here.
      receipt.rejected.push({ index: receipt.accepted[i].index, reason: "Character links are sent from your account, not in uploads." });
      continue;
    }
    if (isGuildKillRow(row)) {
      const problem = guildKillProblem(row, guildsCollecting, hiddenGuilds);
      if (problem) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: problem });
        continue;
      }
    }
    if (isPlayerRow(row)) {
      const now = new Date();
      const problem = !playersOn ? "Player pages are not collected yet." : players.length >= PLAYERS_PER_UPLOAD
        ? `An upload may carry at most ${PLAYERS_PER_UPLOAD} player rows.` : playerDateProblem(row.capturedAt, now);
      if (problem) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: problem });
        continue;
      }
      const upsert = playerUpsert(row, now);
      // The table's own checks are the last line. A row the table would refuse is dropped here, with the reason
      // in the receipt, so it cannot fail the whole upload: the rows reach the site, not the table.
      const storeProblem = playerStoreProblem(upsert);
      if (storeProblem) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: storeProblem });
        continue;
      }
      players.push(upsert); playerInstalls.add(row.installId); accepted.push(receipt.accepted[i]);
      continue;
    }
    if (row.kind === "bug_report") {
      const problem = reports.length >= UPLOAD_LIMITS.reportsPerUpload
        ? `An upload may carry at most ${UPLOAD_LIMITS.reportsPerUpload} reports; the rest stay for the next upload.` : gameReportProblem(row);
      if (problem) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: problem });
        continue;
      }
      reports.push({ report: row, entry: receipt.accepted[i] }); playerInstalls.add(row.installId); accepted.push(receipt.accepted[i]);
      continue;
    }
    if (isPullRow(row)) {
      const problem = pullProblem(row, new Date());
      if (problem) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: problem });
        continue;
      }
      pulls.push(pullUpsert(row)); playerInstalls.add(row.installId); accepted.push(receipt.accepted[i]);
      continue;
    }
    if (isCensusRow(row)) {
      // The GUID never reaches storage: it becomes a keyed hash and the server's own event id here.
      const dateProblem = censusDateProblem(row.capturedAt, new Date());
      if (dateProblem) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: dateProblem });
        continue;
      }
      const kept = censusSecret ? storedCensusRow(row, censusSecret, censusReporter) : null;
      if (!kept) {
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: censusSecret ? "This census row could not be read." : "Census rows are not collected yet." });
        continue;
      }
      if (!censusSeeded.has(kept.installId)) {
        const before = await uploadStore.installCensus(kept.installId);
        if (!before) {
          receipt.rejected.push({ index: receipt.accepted[i].index, reason: "Census rows could not be checked against this install's earlier uploads. Send them again later." });
          continue;
        }
        censusSeeded.add(kept.installId);
        for (const old of before) {
          const oldDay = JSON.stringify([old.installId, old.kind, old.eventId.split(":")[1]]);
          censusDays.set(oldDay, (censusDays.get(oldDay) ?? new Set<string>()).add(old.eventId));
        }
      }
      const day = JSON.stringify([kept.installId, kept.kind, kept.eventId.split(":")[1]]);
      const ids = censusDays.get(day) ?? new Set<string>();
      censusDays.set(day, ids);
      const cap = censusDailyCap(kept.kind);
      if (!ids.has(kept.eventId) && ids.size >= cap) {
        const what = kept.kind === "census_self" ? "own characters" : "players seen";
        receipt.rejected.push({ index: receipt.accepted[i].index, reason: `An install may report at most ${cap} ${what} a day; the rest are not counted.` });
        continue;
      }
      ids.add(kept.eventId);
      authorized.push(kept); accepted.push(receipt.accepted[i]);
      continue;
    }
    const fact = settled && !category && !beyondSettled(row, settled.build) ? matchSettled(settled.values, row) : null;
    if (fact) {
      tallied.push({ row, fact }); accepted.push(receipt.accepted[i]);
      continue;
    }
    matching.forEach((g) => grantHashes.add(g.tokenHash));
    authorized.push(row); accepted.push(receipt.accepted[i]);
  }
  const stored: StoredUpload = { ...upload, records: authorized }; receipt.accepted = accepted;
  if (!authorized.length && !players.length && !pulls.length && !tallied.length && !reports.length) return NextResponse.json({ ok: false, ...receipt }, { status: 422 });
  // Attribution comes from the accepted records, never from the first raw row.
  const installs = new Set([...stored.records.map((r) => r.installId), ...tallied.map((t) => t.row.installId), ...playerInstalls]);
  if (installs.size !== 1) {
    return NextResponse.json(
      { ok: false, error: "every record in one upload must come from the same install", ...receipt },
      { status: 422 },
    );
  }
  const installId = [...installs][0];
  telemetry.installId = installId;
  const acceptedRows = accepted.map(entry => telemetryRecords.get(entry.index)).filter((row): row is NonNullable<typeof row> => !!row);
  telemetry.realms = [...new Set(acceptedRows.map(row => "realm" in row && typeof row.realm === "string" ? row.realm : "").filter(Boolean))];
  telemetry.kinds = [...new Set(acceptedRows.map(row => row.kind))];
  // The index keeps the install id as Postgres text, which cannot hold a NUL or half of a UTF-16 pair. The protocol
  // allows any 8 to 64 characters, so without this the index insert refuses the row after the object is written,
  // and the upload answers 503 on every retry.
  if (installId.includes("\u0000") || !installId.isWellFormed()) {
    return NextResponse.json({ ok: false, error: "This install id holds a character the store cannot keep.", ...receipt }, { status: 422 });
  }
  const installDenied = await admission(() => intakeQuota.install(installId));
  if (installDenied) return installDenied;
  const uploadId = randomUUID();
  if (tallied.length) {
    try {
      await settledTally.add(settled!.build, installId, tallied.map((t) => t.fact));
    } catch (err) {
      // Not counted is not lost: the rows are stored in full instead, as they were before the tally.
      console.error(`upload ${uploadId}: settled tally failed`, err);
      authorized.push(...tallied.map((t) => t.row));
      tallied.length = 0;
    }
  }
  if (players.length) {
    try {
      await playerStore().upsert(players);
    } catch (err) {
      console.error(`upload ${uploadId}: player write failed`, err);
      return NextResponse.json({ ok: false, persisted: false, uploadId, error: "storage could not be confirmed — keep the file and retry in a moment", ...receipt }, { status: 503 });
    }
  }
  if (pulls.length) {
    try {
      await pullStore().insert(pulls);
    } catch (err) {
      console.error(`upload ${uploadId}: pull write failed`, err);
      return NextResponse.json({ ok: false, persisted: false, uploadId, error: "storage could not be confirmed — keep the file and retry in a moment", ...receipt }, { status: 503 });
    }
  }
  // A report the store did not keep moves to rejected and stays in the uploader's queue; the rest of the upload is
  // unaffected, so an upload never fails on a report (and stays safe before the reports migration is applied).
  for (const { report, entry } of reports) {
    const result = await storeGameReport(report, installId);
    if (result === "stored" || result === "duplicate") continue;
    receipt.accepted.splice(receipt.accepted.indexOf(entry), 1);
    receipt.rejected.push({ index: entry.index, reason: result === "capped"
      ? "An install may send at most 5 reports a day; this one stays for tomorrow." : "This report could not be stored. It is kept and sent again later." });
  }
  // An upload whose every kept row was a report the store refused is refused as a whole, with each row's reason:
  // nothing was stored, so it must not answer ok with a fresh upload id.
  if (!receipt.accepted.length) return NextResponse.json({ ok: false, ...receipt }, { status: 422 });
  // Nothing else to keep: report, player and pull rows live in their tables, and tallied rows are counted.
  if (!authorized.length) return NextResponse.json({ ok: true, uploadId, persisted: true, ...(tallied.length ? { settled: tallied.length } : {}), ...receipt });
  // The market and the completion lists count installs behind one address once; only a keyed hash of the
  // address is kept, in the private upload object, and it is never published. Recorder uploads keep it too, so
  // their voters can be checked again from the stored uploads.
  if (recorder || stored.records.some((r) => r.kind === "auction_snapshot" || COMPLETION_CATALOG_KINDS.includes(r.kind))) {
    const reporter = intakeQuota.reporter(req);
    if (reporter) stored.reporter = reporter;
  }
  let persisted = false;
  try {
    persisted = await uploadStore.putUpload(uploadId, installId, stored, [...grantHashes].sort());
  } catch (err) {
    console.error(`upload ${uploadId}: store threw`, err);
  }
  if (!persisted) {
    // Validated is not stored: the submitter keeps the file and retries.
    return NextResponse.json(
      {
        ok: false,
        persisted: false,
        uploadId,
        error: "storage could not be confirmed — keep the file and retry in a moment",
        ...receipt,
      },
      { status: 503 },
    );
  }
  return NextResponse.json({ ok: true, uploadId, persisted: true, ...(tallied.length ? { settled: tallied.length } : {}), ...receipt });
}
