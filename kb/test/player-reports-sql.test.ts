import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

/** The player_reports migration: the submit checks, the unfiled read that hides the email, and filing once. */
let db: PGlite;
const migration = readFileSync(new URL("../../supabase/migrations/20261206120000_player_reports.sql", import.meta.url), "utf8");
const WHAT = "The Profit button is missing on the Alchemy window since 0.3.37.";

async function submit(overrides: Partial<Record<"area" | "tool" | "what" | "steps" | "status" | "page" | "email", string | null>> = {}) {
  const v = { area: "addon", tool: "profit-list", what: WHAT, steps: "Open Alchemy", status: "Everloot 0.3.38", page: "", email: null, ...overrides };
  const row = await db.query<{ id: string }>(
    "select public.submit_player_report($1,$2,$3,$4,$5,$6,$7,$8,$9) as id",
    [v.area, v.tool, v.what, v.steps, v.status, v.page, v.email, "hash", "Mozilla/5.0"],
  );
  return row.rows[0]!.id;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(migration);
  // The migration applies twice without error, like the others.
  await db.exec(migration.replace(/create table public\.player_reports[\s\S]*?enable row level security;/, ""));
});
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.exec("truncate player_reports"); });

test("a report is stored with its text, and the blank fields become empty strings or null", async () => {
  const id = await submit({ email: " ", steps: null });
  const row = (await db.query<{ email: string | null; steps: string; filed_at: string | null; ip_hash: string }>("select email, steps, filed_at, ip_hash from player_reports where id = $1", [id])).rows[0]!;
  expect(row).toEqual({ email: null, steps: "", filed_at: null, ip_hash: "hash" });
});

test("the checks refuse an unknown area, a short description and a malformed email", async () => {
  await expect(submit({ area: "phone" })).rejects.toThrow(/unknown area/);
  await expect(submit({ what: "too short" })).rejects.toThrow(/20 to 4000/);
  await expect(submit({ email: "not-an-email" })).rejects.toThrow(/invalid email/);
  await expect(submit({ steps: "x".repeat(4001) })).rejects.toThrow(/too long/);
  expect((await db.query("select count(*)::int as n from player_reports")).rows[0]).toEqual({ n: 0 });
});

test("the unfiled read lists the oldest first without the email, and filing happens once", async () => {
  const first = await submit({ email: "player@example.com" });
  await db.exec("update player_reports set created_at = now() - interval '1 hour'");
  const second = await submit({ what: "The tracker opens behind the Everloot window every time." });
  const unfiled = (await db.query<Record<string, unknown>>("select * from public.unfiled_player_reports(20)")).rows;
  expect(unfiled.map((r) => r.id)).toEqual([first, second]);
  expect(Object.keys(unfiled[0]!)).toEqual(["id", "created_at", "area", "tool", "what", "steps", "status_block", "page"]);
  expect((await db.query<{ ok: boolean }>("select public.mark_player_report_filed($1, 1810) as ok", [first])).rows[0]!.ok).toBe(true);
  expect((await db.query<{ ok: boolean }>("select public.mark_player_report_filed($1, 1811) as ok", [first])).rows[0]!.ok).toBe(false);
  const left = (await db.query<{ id: string }>("select id from public.unfiled_player_reports(20)")).rows;
  expect(left.map((r) => r.id)).toEqual([second]);
  const filed = (await db.query<{ issue_number: number; email: string }>("select issue_number, email from player_reports where id = $1", [first])).rows[0]!;
  expect(filed).toEqual({ issue_number: 1810, email: "player@example.com" });
});

test("only the service role may run the functions", async () => {
  const grants = (await db.query<{ grantee: string; routine_name: string }>(
    "select grantee, routine_name from information_schema.routine_privileges where routine_name in ('submit_player_report','unfiled_player_reports','mark_player_report_filed') and privilege_type = 'EXECUTE' order by routine_name, grantee",
  )).rows;
  for (const name of ["mark_player_report_filed", "submit_player_report", "unfiled_player_reports"]) {
    const grantees = grants.filter((g) => g.routine_name === name).map((g) => g.grantee);
    expect(grantees, name).not.toContain("anon");
    expect(grantees, name).not.toContain("authenticated");
    expect(grantees, name).toContain("service_role");
  }
});

const REVOKE = readFileSync(
  new URL("../../supabase/migrations/20261219120000_player_reports_revoke_api_grants.sql", import.meta.url), "utf8");
const ALL_RIGHTS = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER";

test("anon and authenticated keep no table rights, so they cannot truncate; the service role still files reports", async () => {
  // Like Supabase: the schema's default privileges give every API role ALL on a new table.
  const live = new PGlite();
  try {
    await live.exec(`create role anon; create role authenticated; create role service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
    await live.exec(migration);
    await live.exec("insert into player_reports (area, tool, what) values ('site', 'search', repeat('x', 20))");
    await live.exec(REVOKE);
    await live.exec(REVOKE); // safe twice
    const rights = (await live.query<{ r: string; any_right: boolean }>(
      `select r, has_table_privilege(r, 'public.player_reports', '${ALL_RIGHTS}') as any_right
       from unnest(array['anon', 'authenticated', 'service_role']) r order by r`)).rows;
    expect(rights).toEqual([
      { r: "anon", any_right: false },
      { r: "authenticated", any_right: false },
      { r: "service_role", any_right: true },
    ]);
    for (const role of ["anon", "authenticated"]) {
      await live.exec(`set role ${role}`);
      await expect(live.exec("truncate public.player_reports"), role).rejects.toThrow(/permission denied/);
      await live.exec("reset role");
    }
    await live.exec("set role service_role");
    await live.query("select public.submit_player_report('addon', 'profit-list', $1, '', '', '', null, 'h', 'ua')", [WHAT]);
    expect((await live.query<{ n: number }>("select count(*)::int as n from public.unfiled_player_reports(20)")).rows[0])
      .toEqual({ n: 2 });
    await live.exec("reset role");
  } finally {
    await live.close();
  }
});
