import { afterEach, beforeEach, expect, test, vi } from "vitest";

const purges = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@/lib/storage-purge", () => ({ runStoragePurges: purges.run }));
import { GET } from "./route";

const call = (secret = "s3cret") => GET(new Request("https://everloot.app/api/cron/purge", { headers: { authorization: `Bearer ${secret}` } }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "s3cret");
  purges.run.mockReset().mockResolvedValue({ ok: true, purged: { blizzardAuctions: 2, armory: 5, armoryHidden: 1 } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("runs only with the cron secret", async () => {
  expect((await call("wrong")).status).toBe(401);
  vi.stubEnv("CRON_SECRET", "");
  expect((await call()).status).toBe(503);
  expect(purges.run).not.toHaveBeenCalled();
});

test("reports every count", async () => {
  const response = await call();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, purged: { blizzardAuctions: 2, armory: 5, armoryHidden: 1 } });
  expect(purges.run).toHaveBeenCalledTimes(1);
});

test("a failed purge is a 500 so the trigger fails and retries, and unconfigured storage is a 503", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  purges.run.mockResolvedValueOnce({
    ok: false, reason: "failed", error: "armory_purge answered 500",
    purged: { blizzardAuctions: 2, armory: null, armoryHidden: null },
  });
  const failed = await call();
  expect(failed.status).toBe(500);
  expect(await failed.json()).toEqual({
    ok: false, reason: "failed", error: "armory_purge answered 500",
    purged: { blizzardAuctions: 2, armory: null, armoryHidden: null },
  });
  purges.run.mockResolvedValueOnce({
    ok: false, reason: "unconfigured", error: "storage purge is not configured",
    purged: { blizzardAuctions: null, armory: null, armoryHidden: null },
  });
  expect((await call()).status).toBe(503);
});
