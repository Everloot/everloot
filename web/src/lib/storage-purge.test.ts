import { expect, test, vi } from "vitest";
import { runStoragePurges } from "./storage-purge";

const env = { SUPABASE_URL: "https://db.example/", SUPABASE_SERVICE_ROLE_KEY: "service-key" };

function answer(...statuses: (number | { body: unknown; status: number })[]) {
  const fetcher = vi.fn<typeof globalThis.fetch>();
  for (const status of statuses) {
    fetcher.mockResolvedValueOnce(typeof status === "number" ? Response.json(status) : Response.json(status.body, { status: status.status }));
  }
  return fetcher;
}

test("calls every purge with the service key and reports their counts", async () => {
  const fetcher = answer(12, 34, 5);
  expect(await runStoragePurges(env, fetcher)).toEqual({ ok: true, purged: { blizzardAuctions: 12, armory: 34, armoryHidden: 5 } });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    "https://db.example/rest/v1/rpc/blizzard_auctions_purge",
    "https://db.example/rest/v1/rpc/armory_purge",
    "https://db.example/rest/v1/rpc/armory_purge_hidden",
  ]);
  for (const [, init] of fetcher.mock.calls) {
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe("{}");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("apikey")).toBe("service-key");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer service-key");
  }
});

test("a purge whose migration is not applied yet is null, not a failure", async () => {
  for (const code of ["PGRST202", "42P01"]) {
    const fetcher = answer({ body: { code }, status: 404 }, 7, { body: { code }, status: 404 });
    expect(await runStoragePurges(env, fetcher)).toEqual({ ok: true, purged: { blizzardAuctions: null, armory: 7, armoryHidden: null } });
  }
});

test("one purge failing does not stop the others, and every count makes the report", async () => {
  const fetcher = answer({ body: { message: "lock timeout" }, status: 500 }, 7, 3);
  const result = await runStoragePurges(env, fetcher);
  expect(result).toEqual({
    ok: false, reason: "failed", error: "blizzard_auctions_purge answered 500",
    purged: { blizzardAuctions: null, armory: 7, armoryHidden: 3 },
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("a thrown request is a failure, named by its function", async () => {
  const fetcher = vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(Response.json(0)).mockResolvedValueOnce(Response.json(0));
  const result = await runStoragePurges(env, fetcher);
  expect(result.ok).toBe(false);
  expect(result.ok === false && result.error).toContain("fetch failed");
  expect(result.purged.armory).toBe(0);
});

test("an answer that is not a count is a failure", async () => {
  const fetcher = answer({ body: { rows: 3 }, status: 200 }, 0, 0);
  const result = await runStoragePurges(env, fetcher);
  expect(result.ok).toBe(false);
  expect(result.purged).toEqual({ blizzardAuctions: null, armory: 0, armoryHidden: 0 });
});

test("without the storage variables nothing is called", async () => {
  const fetcher = vi.fn<typeof globalThis.fetch>();
  expect(await runStoragePurges({}, fetcher)).toEqual({
    ok: false, reason: "unconfigured", error: "storage purge is not configured",
    purged: { blizzardAuctions: null, armory: null, armoryHidden: null },
  });
  expect(fetcher).not.toHaveBeenCalled();
});

test("a failed cleanup of hidden characters keeps the counts of the other purges", async () => {
  const fetcher = answer(1, 2, { body: { message: "statement timeout" }, status: 500 });
  expect(await runStoragePurges(env, fetcher)).toEqual({
    ok: false, reason: "failed", error: "armory_purge_hidden answered 500",
    purged: { blizzardAuctions: 1, armory: 2, armoryHidden: null },
  });
});
