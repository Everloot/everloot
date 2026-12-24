import { expect, test, vi } from "vitest";
import { moveRebuildRequest, readRebuildRequest, requestRebuild, REBUILD_REQUEST_KEY } from "./rebuild-request";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "AKID", r2SecretAccessKey: "secret", r2Bucket: "everloot-uploads", supabaseUrl: "https://sb.example", supabaseKey: "svc" };

/** The one stored object, with real conditional writes. */
function stored(body: unknown = null, etag = '"v1"') {
  const held = { body: body === null ? null : JSON.stringify(body), etag };
  const seen: { method: string; url: string; ifMatch: string | null }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    seen.push({ method: req.method, url: req.url, ifMatch: req.headers.get("if-match") });
    if (req.method === "GET") return held.body === null ? new Response(null, { status: 404 }) : new Response(held.body, { headers: { etag: held.etag } });
    if (req.headers.has("if-match") && req.headers.get("if-match") !== held.etag) return new Response(null, { status: 412 });
    held.body = await req.text();
    held.etag = `"${held.etag.slice(1, -1)}+"`;
    return new Response(null, { status: 200 });
  });
  return { deps: { cloud, fetch: fetch as unknown as typeof globalThis.fetch, now: () => Date.parse("2026-12-24T10:00:00.000Z") }, held, seen };
}
const running = { id: "one", state: "running", requestedAt: "2026-12-24T09:00:00.000Z", changedAt: "2026-12-24T09:01:00.000Z" };

test("a request is saved as waiting over the one before it, and can be read back", async () => {
  const { deps, seen } = stored({ ...running, state: "failed", error: "market rollup failed" });
  const made = await requestRebuild(deps);
  expect(made).toMatchObject({ state: "waiting", requestedAt: "2026-12-24T10:00:00.000Z" });
  expect(made.id).not.toBe("one");
  expect(await readRebuildRequest(deps)).toEqual(made);
  expect(seen[0]).toMatchObject({ method: "PUT", ifMatch: null });
  expect(seen[0].url).toContain(`/everloot-uploads/${REBUILD_REQUEST_KEY}`);
});

test("no request, or no cloud store, reads as none; asking without a cloud store is an error", async () => {
  expect(await readRebuildRequest(stored().deps)).toBeNull();
  expect(await readRebuildRequest({ cloud: null })).toBeNull();
  await expect(requestRebuild({ cloud: null })).rejects.toThrow("needs the cloud store");
});

test("a move keeps when it was asked for, records the reason, and writes only over the version it read", async () => {
  const { deps, held, seen } = stored(running);
  expect(await moveRebuildRequest("one", "failed", "census snapshot failed", deps)).toBe(true);
  expect(JSON.parse(held.body!)).toEqual({ id: "one", state: "failed", requestedAt: running.requestedAt, changedAt: "2026-12-24T10:00:00.000Z", error: "census snapshot failed" });
  expect(seen.at(-1)).toMatchObject({ method: "PUT", ifMatch: '"v1"' });
  // The reason does not outlive the failure.
  await moveRebuildRequest("one", "done", undefined, deps);
  expect(JSON.parse(held.body!)).not.toHaveProperty("error");
});

test("a move never touches a newer request, not even one saved between its read and its write", async () => {
  const { deps, seen } = stored({ ...running, id: "two", state: "waiting" });
  expect(await moveRebuildRequest("one", "done", undefined, deps)).toBe(false);
  expect(seen.map((s) => s.method)).toEqual(["GET"]);
  const racing = stored(running);
  const inner = racing.deps.fetch;
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const isRead = (init?.method ?? (input instanceof Request ? input.method : "GET")) === "GET";
    const res = await inner(input, init);
    if (isRead) racing.held.etag = '"newer"';
    return res;
  }) as typeof globalThis.fetch;
  const before = racing.held.body;
  expect(await moveRebuildRequest("one", "done", undefined, { ...racing.deps, fetch })).toBe(false);
  expect(racing.held.body).toBe(before);
});

test.each([
  ["another state", { ...running, state: "paused" }, '"v1"'],
  ["no id", { state: "waiting" }, '"v1"'],
  ["a weak etag", running, 'W/"v1"'],
])("a stored request with %s is an error, not \"none\"", async (_name, body, etag) => {
  await expect(readRebuildRequest(stored(body, etag).deps)).rejects.toThrow("send ?rebuild=1 again");
});

test("a store that refuses is an error", async () => {
  const fetch = (async () => new Response(null, { status: 503 })) as unknown as typeof globalThis.fetch;
  await expect(requestRebuild({ cloud, fetch })).rejects.toThrow("write failed (503)");
  await expect(readRebuildRequest({ cloud, fetch })).rejects.toThrow("read failed (503)");
});
