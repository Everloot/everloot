import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

/** Game reports on top of the player_reports table: stored once, capped per install, held until triage files them. */
let db: PGlite;
const read = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const base = read("20261206120000_player_reports.sql");
const game = read("20261219140000_player_reports_game_source.sql");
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

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(base);
  await sendForm(); // a form row from before the change keeps filing
  await db.exec(game);
  // The migration applies twice without error, like the others.
  await db.exec(game);
});
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.exec("truncate player_reports"); });

test("a form report from before the change is a form report and still files", async () => {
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
