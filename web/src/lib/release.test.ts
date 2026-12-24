import Database from "better-sqlite3";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { openDb } from "@kb/db";
import { replaceSourceRows } from "@kb/entities";
import { snapshot } from "@kb/snapshot";

let release = "";

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-release-"));
  const source = openDb(join(dir, "source.sqlite"));
  await replaceSourceRows(source, "curated", ["lore_page"], [{
    kind: "lore_page", extId: "1", name: "Thrall", body: "Warchief of the Horde",
    gameVersion: "lore", sourceUrl: "https://example.test/thrall", retrievedAt: "2023-11-13",
  }]);
  release = join(dir, "release", "release.sqlite");
  snapshot(source, release, new Date("2026-10-15T00:00:00Z"));
  source.close();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
  vi.doUnmock("@opennextjs/cloudflare");
});

async function load(path: string) {
  vi.stubEnv("KB_SNAPSHOT_PATH", path);
  return import("./release");
}

test("getRelease returns the same open handle twice", async () => {
  const { getRelease } = await load(release);
  const a = await getRelease();
  const b = await getRelease();
  expect(a).not.toBeNull();
  expect(a).toBe(b);
  expect(a?.manifest.counts.curated).toBe(1);
});

test("a missing release is null and logged once", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { getRelease } = await load(join(tmpdir(), "no-such-release.sqlite"));
  expect(await getRelease()).toBeNull();
  expect(await getRelease()).toBeNull();
  expect(error).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0][0]).toBe("[release] knowledge release unavailable");
});

test("after a failed open the release is not re-hashed for 60 seconds", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { getRelease } = await load(join(tmpdir(), "no-such-release.sqlite"));
  expect(await getRelease()).toBeNull();
  expect(await getRelease()).toBeNull();
  expect(error).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date("2026-10-15T12:01:01Z"));
  expect(await getRelease()).toBeNull();
  expect(error).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

test("releasePath falls back to the bundled release when the env var is blank", async () => {
  const { releasePath } = await load("  ");
  expect(releasePath()).toBe(join(process.cwd(), ".release", "2026-10-05-everloot-public.sqlite"));
});

/** The Worker's context as OpenNext hands it over. */
function onWorker(env: Record<string, unknown>) {
  vi.doMock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env }) }));
}

/** D1 stood in for by a binding over better-sqlite3 with D1's surface. */
function fakeD1(db: Database.Database) {
  return {
    prepare: (sql: string) => ({
      bind: (...values: unknown[]) => ({
        all: async () => ({ results: db.prepare(sql).all(...values) }),
        first: async () => db.prepare(sql).get(...values) ?? null,
      }),
    }),
  };
}

/** A copy of the release as the D1 import leaves it: with the release_meta row it writes last, or not. */
function imported(meta: "row" | "no-table" | "no-row"): { d1: Database.Database; sha256: string } {
  const copy = join(mkdtempSync(join(tmpdir(), "everloot-d1-")), "d1.sqlite");
  copyFileSync(release, copy);
  const manifest = readFileSync(`${release}.manifest.json`, "utf8");
  const sha256 = JSON.parse(manifest).sha256 as string;
  const d1 = new Database(copy);
  if (meta !== "no-table") d1.exec("CREATE TABLE release_meta (id INTEGER PRIMARY KEY CHECK (id = 1), sha256 TEXT NOT NULL, manifest TEXT NOT NULL)");
  if (meta === "row") d1.prepare("INSERT INTO release_meta (id, sha256, manifest) VALUES (1, ?, ?)").run(sha256, manifest);
  return { d1, sha256 };
}

test("on the Worker with a KNOWLEDGE_D1 binding, the release is read from D1, not the file", async () => {
  const { d1, sha256 } = imported("row");
  onWorker({ KNOWLEDGE_D1: fakeD1(d1), KNOWLEDGE_RELEASE_SHA256: sha256 });
  const { getRelease } = await load(join(tmpdir(), "no-such-release.sqlite"));
  const opened = await getRelease();
  expect(opened?.manifest.sha256).toBe(sha256);
  expect(await opened?.db.get("SELECT name FROM entities WHERE ext_id = ?", "1")).toEqual({ name: "Thrall" });
  expect(await getRelease()).toBe(opened);
});

test("a D1 release without its release_meta table or row, or with another hash, is unavailable", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const [meta, expected] of [["no-table", null], ["no-row", null], ["row", "0".repeat(64)]] as const) {
    vi.resetModules();
    const { d1, sha256 } = imported(meta);
    onWorker({ KNOWLEDGE_D1: fakeD1(d1), KNOWLEDGE_RELEASE_SHA256: expected ?? sha256 });
    // The file is there and valid: D1 is the release on the Worker, so it is never the fallback.
    const { getRelease } = await load(release);
    expect(await getRelease()).toBeNull();
  }
  // Every open is tried twice, and both tries run the same checks.
  const reasons = error.mock.calls.map((c) => String(c[1]));
  expect(reasons).toHaveLength(6);
  for (const i of [0, 1]) expect(reasons[i]).toMatch(/no release_meta table/);
  for (const i of [2, 3]) expect(reasons[i]).toMatch(/no release_meta row/);
  for (const i of [4, 5]) expect(reasons[i]).toMatch(/this build expects/);
});

/** The imported release behind a D1 whose first `failures` opens fail; `opens` counts the opens (each reads release_meta once). */
function flakyD1(failures: number) {
  const { d1, sha256 } = imported("row");
  const real = fakeD1(d1);
  const seen = { opens: 0 };
  onWorker({
    KNOWLEDGE_RELEASE_SHA256: sha256,
    KNOWLEDGE_D1: { prepare: (sql: string) => {
      if (sql.includes("release_meta") && ++seen.opens <= failures) throw new Error(`D1 is not ready (${seen.opens})`);
      return real.prepare(sql);
    } },
  });
  return seen;
}

test("when the first D1 open fails, the same call tries once more and gets the release", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const seen = flakyD1(1);
  const { getRelease } = await load(join(tmpdir(), "no-such-release.sqlite"));
  const opened = await getRelease();
  expect(await opened?.db.get("SELECT name FROM entities WHERE ext_id = ?", "1")).toEqual({ name: "Thrall" });
  expect(await getRelease()).toBe(opened);
  expect(seen.opens).toBe(2);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0][0]).toBe("[release] knowledge release did not open from D1 (first try of two)");
  expect(String(error.mock.calls[0][1])).toMatch(/D1 is not ready \(1\)/);
});

test("the MCP route answers 200 when only the first D1 open fails, and 503 when both do", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const ask = async () => {
    const { createMount } = await import("./mcp-mount");
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    return createMount({ path: "/mcp/public", bearer: false })(new Request("https://everloot.app/mcp/public", {
      method: "POST", body, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "content-length": String(body.length) },
    }));
  };
  flakyD1(1);
  expect((await ask()).status).toBe(200);
  vi.resetModules();
  flakyD1(2);
  const down = await ask();
  expect(down.status).toBe(503);
  expect(await down.json()).toEqual({ error: "Knowledge release unavailable" });
});

test("when both D1 opens fail, the failure is kept for 2 seconds and the next call then opens the release", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const seen = flakyD1(2);
  const { getRelease } = await load(join(tmpdir(), "no-such-release.sqlite"));
  expect(await getRelease()).toBeNull();
  expect(error.mock.calls.map((c) => c[0])).toEqual([
    "[release] knowledge release did not open from D1 (first try of two)",
    "[release] knowledge release did not open from D1 (second try of two)",
  ]);
  vi.setSystemTime(new Date("2026-10-15T12:00:01.999Z"));
  expect(await getRelease()).toBeNull();
  expect(seen.opens).toBe(2);
  vi.setSystemTime(new Date("2026-10-15T12:00:02Z"));
  expect((await getRelease())?.manifest.counts.curated).toBe(1);
  expect(seen.opens).toBe(3);
});

test("a request whose D1 open fails takes the release another request opened meanwhile, and neither waits on the other", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { d1, sha256 } = imported("row");
  const real = fakeD1(d1);
  let opens = 0;
  let fail!: (err: Error) => void;
  const stuck = new Promise<never>((_, reject) => { fail = reject; });
  onWorker({
    KNOWLEDGE_RELEASE_SHA256: sha256,
    KNOWLEDGE_D1: { prepare: (sql: string) => sql.includes("release_meta") && ++opens === 1
      ? { bind: () => ({ all: () => stuck, first: () => stuck }) } : real.prepare(sql) },
  });
  const { getRelease } = await load(join(tmpdir(), "no-such-release.sqlite"));
  const slow = getRelease();
  const quick = await getRelease();
  expect(quick).not.toBeNull();
  fail(new Error("D1 is not ready"));
  expect(await slow).toBe(quick);
  expect(await getRelease()).toBe(quick);
  expect(opens).toBe(2);
});

test("on the Worker without the binding, the release is the file, as on Node", async () => {
  onWorker({});
  const { getRelease } = await load(release);
  expect((await getRelease())?.manifest.counts.curated).toBe(1);
});
