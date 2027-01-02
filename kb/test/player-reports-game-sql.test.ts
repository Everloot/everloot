import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

/** Game reports on top of the player_reports table: stored once, capped per install, held until triage files them. */
let db: PGlite;
const read = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const base = read("20261206120000_player_reports.sql");
const game = read("20261219140000_player_reports_game_source.sql");
const rollback = readFileSync(new URL("../../supabase/rollbacks/20261219140000_player_reports_game_source.sql", import.meta.url), "utf8");
const WHAT = "The scan button stays grey after the auction house window opens.";
const INSTALL = "a".repeat(32);

async function sendGame(overrides: Partial<Record<"install" | "id" | "area" | "tool" | "what" | "steps" | "block", string | null>> = {}) {
  const v = { install: INSTALL, id: "r-0001-abcd", area: "addon", tool: "something-else", what: WHAT, steps: "", block: "Everloot 0.3.40", ...overrides };
  const row = await db.query<{ outcome: string }>(
    "select public.submit_game_report($1,$2,$3,$4,$5,$6,$7) as outcome",
    [v.install, v.id, v.area, v.tool, v.what, v.steps, v.block],
  );
  return row.rows[0]!.outcome;
}

async function sendForm() {
  const row = await db.query<{ id: string }>(
    "select public.submit_player_report('site','something-else',$1,'','','/items','', 'hash', 'Mozilla/5.0') as id",
    ["The item page shows the wrong vendor price for linen cloth."],
  );
  return row.rows[0]!.id;
}

const unfiled = async () => (await db.query<{ id: string; source: string }>("select id, source from public.unfiled_player_reports(20)")).rows;
const gameId = async (clientId: string) =>
  (await db.query<{ id: string }>("select id from player_reports where client_report_id = $1", [clientId])).rows[0]!.id;

// A form row stored before the change, read whole before and after the migration, before any test truncates the table.
const NEW_COLUMNS = "array['source','install_hash','client_report_id','triage','triaged_at']";
let preId: string;
let preRow: Record<string, unknown>;
let postRow: Record<string, unknown>;
let postExtra: Record<string, unknown>;
let postUnfiled: { id: string; source: string }[];

async function fresh() {
  const next = new PGlite();
  await next.exec("create role anon; create role authenticated; create role service_role;");
  await next.exec(base);
  return next;
}

beforeAll(async () => {
  db = await fresh();
  preId = await sendForm();
  preRow = (await db.query<{ row: Record<string, unknown> }>("select to_jsonb(r) as row from player_reports r where id = $1", [preId])).rows[0]!.row;
  await db.exec(game);
  // The migration applies twice without error, like the others.
  await db.exec(game);
  postRow = (await db.query<{ row: Record<string, unknown> }>(
    `select to_jsonb(r) - ${NEW_COLUMNS} as row from player_reports r where id = $1`, [preId])).rows[0]!.row;
  postExtra = (await db.query<Record<string, unknown>>(
    "select source, install_hash, client_report_id, triage, triaged_at from player_reports where id = $1", [preId])).rows[0]!;
  postUnfiled = await unfiled();
});
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.exec("truncate player_reports"); });

test("the form row stored before the migration keeps its id and every field and still files", () => {
  expect(Object.keys(preRow)).toContain("issue_number");
  expect(postRow).toEqual(preRow);
  expect(postExtra).toEqual({ source: "form", install_hash: "", client_report_id: null, triage: null, triaged_at: null });
  expect(postUnfiled).toEqual([{ id: preId, source: "form" }]);
});

test("a form report sent after the change is a form report and still files", async () => {
  const id = await sendForm();
  const row = (await db.query<{ source: string; install_hash: string; client_report_id: string | null; triage: string | null }>(
    "select source, install_hash, client_report_id, triage from player_reports where id = $1", [id])).rows[0]!;
  expect(row).toEqual({ source: "form", install_hash: "", client_report_id: null, triage: null });
  expect(await unfiled()).toEqual([{ id, source: "form" }]);
});

test("a game report is stored once per install and report id", async () => {
  expect(await sendGame()).toBe("stored");
  expect(await sendGame()).toBe("duplicate");
  expect(await sendGame({ install: "b".repeat(32) })).toBe("stored");
  expect((await db.query("select count(*)::int as n from player_reports where source = 'game'")).rows[0]).toEqual({ n: 2 });
});

test("an install may send 5 game reports a day; the sixth is not stored", async () => {
  for (let i = 1; i <= 5; i++) expect(await sendGame({ id: `r-000${i}-abcd` })).toBe("stored");
  expect(await sendGame({ id: "r-0006-abcd" })).toBe("capped");
  // A re-send of one already stored is still a duplicate, not capped.
  expect(await sendGame({ id: "r-0001-abcd" })).toBe("duplicate");
  // Another install is not affected, and a day later the first may send again.
  expect(await sendGame({ install: "c".repeat(32), id: "r-0006-abcd" })).toBe("stored");
  await db.exec("update player_reports set created_at = now() - interval '25 hours'");
  expect(await sendGame({ id: "r-0007-abcd" })).toBe("stored");
});

test("the checks refuse a missing install hash or report id and the same bad fields as the form", async () => {
  await expect(sendGame({ install: "short" })).rejects.toThrow(/install hash required/);
  await expect(sendGame({ id: "bad id!" })).rejects.toThrow(/report id required/);
  await expect(sendGame({ area: "phone" })).rejects.toThrow(/unknown area/);
  await expect(sendGame({ what: "too short" })).rejects.toThrow(/20 to 4000/);
  await expect(sendGame({ block: "x".repeat(8001) })).rejects.toThrow(/too long/);
  expect((await db.query("select count(*)::int as n from player_reports")).rows[0]).toEqual({ n: 0 });
});

test("a game report waits for triage; 'file' releases it to the filing job, 'dismiss' never does", async () => {
  const form = await sendForm();
  await sendGame({ id: "r-file-0001" });
  await sendGame({ id: "r-dism-0001" });
  const toFile = await gameId("r-file-0001");
  const toDismiss = await gameId("r-dism-0001");
  expect((await unfiled()).map((r) => r.id)).toEqual([form]);

  const queue = (await db.query<Record<string, unknown>>("select * from public.game_reports_to_triage(50)")).rows;
  expect(queue.map((r) => r.id)).toEqual([toFile, toDismiss]);
  expect(Object.keys(queue[0]!)).toEqual(["id", "created_at", "area", "tool", "what", "steps", "status_block"]);

  const triage = async (id: string, d: string) => (await db.query<{ ok: boolean }>("select public.triage_game_report($1, $2) as ok", [id, d])).rows[0]!.ok;
  expect(await triage(toFile, "file")).toBe(true);
  expect(await triage(toFile, "dismiss")).toBe(false); // decided once
  expect(await triage(toDismiss, "dismiss")).toBe(true);
  expect(await triage(form, "file")).toBe(false); // form reports are not triaged
  await expect(triage(toDismiss, "maybe")).rejects.toThrow(/file or dismiss/);

  expect(await unfiled()).toEqual([{ id: form, source: "form" }, { id: toFile, source: "game" }]);
  expect((await db.query("select count(*)::int as n from public.game_reports_to_triage(50)")).rows[0]).toEqual({ n: 0 });
});

test("the filing read never returns the hashes, the email or the report id", async () => {
  await sendGame();
  await db.exec("update player_reports set triage = 'file', triaged_at = now()");
  const row = (await db.query<Record<string, unknown>>("select * from public.unfiled_player_reports(20)")).rows[0]!;
  expect(Object.keys(row)).toEqual(["id", "created_at", "area", "tool", "what", "steps", "status_block", "page", "source"]);
});

test("only the service role may run the functions", async () => {
  const names = ["submit_game_report", "unfiled_player_reports", "game_reports_to_triage", "triage_game_report", "submit_player_report"];
  const grants = (await db.query<{ grantee: string; routine_name: string }>(
    `select grantee, routine_name from information_schema.routine_privileges where routine_name = any($1) and privilege_type = 'EXECUTE'`, [names],
  )).rows;
  for (const name of names) {
    const grantees = grants.filter((g) => g.routine_name === name).map((g) => g.grantee);
    expect(grantees, name).not.toContain("anon");
    expect(grantees, name).not.toContain("authenticated");
    expect(grantees, name).not.toContain("PUBLIC");
    expect(grantees, name).toContain("service_role");
  }
});

describe("the rollback", () => {
  const columns = async (d: PGlite) => (await d.query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_name = 'player_reports' and column_name in ('source','install_hash','client_report_id','triage','triaged_at') order by column_name",
  )).rows.map((r) => r.column_name);
  const functions = async (d: PGlite) => (await d.query<{ proname: string }>(
    "select proname from pg_proc where proname in ('submit_game_report','game_reports_to_triage','triage_game_report','unfiled_player_reports') order by proname",
  )).rows.map((r) => r.proname);

  test("with no game reports it fully reverses the change, the old filing read files the form row, and it re-runs", async () => {
    const d = await fresh();
    try {
      const form = (await d.query<{ id: string }>(
        "select public.submit_player_report('site','something-else',$1,'','','/items','', 'hash', 'Mozilla/5.0') as id",
        ["The item page shows the wrong vendor price for linen cloth."])).rows[0]!.id;
      await d.exec(game);
      await d.exec(rollback);
      await d.exec(rollback);
      expect(await columns(d)).toEqual([]);
      expect(await functions(d)).toEqual(["unfiled_player_reports"]);
      const rows = (await d.query<Record<string, unknown>>("select * from public.unfiled_player_reports(20)")).rows;
      expect(rows.map((r) => r.id)).toEqual([form]);
      expect(Object.keys(rows[0]!)).toEqual(["id", "created_at", "area", "tool", "what", "steps", "status_block", "page"]);
      // The migration applies again after a rollback.
      await d.exec(game);
      expect(await columns(d)).toHaveLength(5);
    } finally { await d.close(); }
  });

  test("the rollback is one transaction that takes the write lock before it reads", () => {
    const lines = rollback.split("\n").filter((l) => l.trim() && !l.trim().startsWith("--"));
    expect(lines[0]).toBe("begin;");
    expect(lines[1]).toBe("lock table public.player_reports in share row exclusive mode;");
    expect(lines.at(-1)).toBe("commit;");
  });

  test("once game reports exist it stops intake and triage but keeps held and dismissed reports out of filing", async () => {
    const d = await fresh();
    try {
      const form = (await d.query<{ id: string }>(
        "select public.submit_player_report('site','something-else',$1,'','','/items','', 'hash', 'Mozilla/5.0') as id",
        ["The item page shows the wrong vendor price for linen cloth."])).rows[0]!.id;
      await d.exec(game);
      const send = (id: string) => d.query("select public.submit_game_report($1,$2,'addon','something-else',$3,'','')", [INSTALL, id, WHAT]);
      await send("r-held-0001");
      await send("r-file-0001");
      await send("r-dism-0001");
      const idOf = async (c: string) => (await d.query<{ id: string }>("select id from player_reports where client_report_id = $1", [c])).rows[0]!.id;
      const toFile = await idOf("r-file-0001");
      await d.query("select public.triage_game_report($1, 'file')", [toFile]);
      await d.query("select public.triage_game_report($1, 'dismiss')", [await idOf("r-dism-0001")]);

      await d.exec(rollback);
      await d.exec(rollback);
      expect(await columns(d)).toHaveLength(5);
      expect(await functions(d)).toEqual(["unfiled_player_reports"]);
      const rows = (await d.query<{ id: string; source: string }>("select id, source from public.unfiled_player_reports(20)")).rows;
      expect(rows).toEqual([{ id: form, source: "form" }, { id: toFile, source: "game" }]);
      expect((await d.query("select count(*)::int as n from player_reports where source = 'game'")).rows[0]).toEqual({ n: 3 });
    } finally { await d.close(); }
  });
});
