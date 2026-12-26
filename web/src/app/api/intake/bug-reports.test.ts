import { afterEach, beforeEach, expect, test, vi } from "vitest";

/**
 * In-game reports ride in an upload as `bug_report` rows. The route stores each through `submit_game_report` and
 * never puts one in the upload object; a report the store does not keep is rejected and stays with the uploader.
 */

const store = vi.hoisted(() => ({ putUpload: vi.fn(), lookup: vi.fn(), requestQuota: vi.fn(), installQuota: vi.fn(), reporter: vi.fn(), installCensus: vi.fn() }));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { request: store.requestQuota, install: store.installQuota, reporter: store.reporter } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/upload-store", () => ({
  sharingStore: { lookup: store.lookup },
  uploadStore: { putUpload: store.putUpload, installCensus: store.installCensus, loadCorpus: vi.fn(), putWaitlist: vi.fn(), writeSnapshot: vi.fn() },
}));

const capturedAt = "2026-12-19T00:00:00.000Z";
const loot = { kind: "loot", installId: "install-1234", capturedAt, sourceNpcId: 123, items: [{ itemId: 456, count: 1 }] };
const report = (n: number, extra: Record<string, unknown> = {}) => ({
  kind: "bug_report", installId: "install-1234", capturedAt, reportId: `report-${String(n).padStart(4, "0")}`,
  area: "addon", tool: "everloot-window", what: "The window closed by itself after a scan.", ...extra,
});

function request(records: unknown[]): Request {
  return new Request("https://everloot.app/api/intake", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ addonVersion: "0.3.16", records }),
  });
}

async function post(records: unknown[]) {
  vi.resetModules();
  const { POST } = await import("./route.js");
  const response = await POST(request(records));
  return { status: response.status, body: await response.json() };
}

/** The RPC as the database answers it: one answer per call, in order. */
let answers: unknown[] = [];
const rpc = vi.fn(async (_url: string, init: RequestInit) => {
  void init;
  const answer = answers.shift() ?? "stored";
  return answer instanceof Response ? answer : new Response(JSON.stringify(answer), { status: 200 });
});
const sent = () => rpc.mock.calls.map(([url, init]) => ({ url, body: JSON.parse(String(init.body)) }));

beforeEach(() => {
  store.requestQuota.mockReset().mockResolvedValue({ allowed: true, retryAfter: 0 });
  store.installQuota.mockReset().mockResolvedValue({ allowed: true, retryAfter: 0 });
  store.reporter.mockReset().mockReturnValue("0123456789abcdef");
  store.putUpload.mockReset().mockResolvedValue(true);
  store.installCensus.mockReset().mockResolvedValue([]);
  store.lookup.mockReset().mockResolvedValue(null);
  answers = [];
  rpc.mockClear();
  vi.stubGlobal("fetch", rpc);
  vi.stubEnv("SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  vi.stubEnv("GAME_REPORT_HASH_KEY", "test-hash-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("every receipt says the site reads in-game reports", async () => {
  const { body } = await post([loot]);
  expect(body).toMatchObject({ ok: true, bugReports: true });
});

test("a report is stored through submit_game_report and never goes into the upload object", async () => {
  const { status, body } = await post([loot, report(1, { steps: " open, scan ", block: "v0.3.16\r\nscan: ok" })]);
  expect(status).toBe(200);
  expect(body.accepted).toEqual([{ index: 0, kind: "loot" }, { index: 1, kind: "bug_report" }]);
  expect(store.putUpload.mock.calls[0]![2].records.map((r: { kind: string }) => r.kind)).toEqual(["loot"]);
  const [call] = sent();
  expect(call.url).toBe("https://db.example.test/rest/v1/rpc/submit_game_report");
  expect(call.body).toMatchObject({ p_client_report_id: "report-0001", p_area: "addon", p_tool: "everloot-window",
    p_what: "The window closed by itself after a scan.", p_steps: "open, scan", p_status_block: "v0.3.16\nscan: ok" });
  // Only a keyed hash of the install reaches the table.
  expect(call.body.p_install_hash).toMatch(/^[0-9a-f]{32}$/);
  expect(JSON.stringify(call.body)).not.toContain("install-1234");
});

test("an upload of reports alone is answered without writing an upload object", async () => {
  const { status, body } = await post([report(1)]);
  expect(status).toBe(200);
  expect(body).toMatchObject({ ok: true, persisted: true, bugReports: true, accepted: [{ index: 0, kind: "bug_report" }], rejected: [] });
  expect(store.putUpload).not.toHaveBeenCalled();
});

test("a re-sent report is accepted again and stored once by the database", async () => {
  answers = ["duplicate"];
  const { body } = await post([report(1)]);
  expect(body.accepted).toEqual([{ index: 0, kind: "bug_report" }]);
});

test("past the daily cap a report is rejected and stays with the uploader", async () => {
  answers = ["stored", "capped"];
  const { body } = await post([report(1), report(2)]);
  expect(body.accepted).toEqual([{ index: 0, kind: "bug_report" }]);
  expect(body.rejected).toEqual([{ index: 1, reason: "An install may send at most 5 reports a day; this one stays for tomorrow." }]);
});

test("an upload whose every report hit the daily cap is refused, with each row's reason", async () => {
  answers = ["capped", "capped"];
  const { status, body } = await post([report(1), report(2)]);
  expect(status).toBe(422);
  expect(body).toMatchObject({ ok: false, accepted: [] });
  expect(body).not.toHaveProperty("uploadId");
  expect(body.rejected.map((r: { index: number }) => r.index)).toEqual([0, 1]);
  expect(body.rejected[0].reason).toContain("at most 5 reports a day");
});

test("an upload whose every report the store failed is refused, not answered ok", async () => {
  answers = [new Response("{}", { status: 404 })];
  const { status, body } = await post([report(1)]);
  expect(status).toBe(422);
  expect(body).toMatchObject({ ok: false, accepted: [], rejected: [{ index: 0, reason: "This report could not be stored. It is kept and sent again later." }] });
  expect(body).not.toHaveProperty("persisted");
  expect(store.putUpload).not.toHaveBeenCalled();
});

test("the install hash is keyed by its own server key: a credential rotation keeps it, another key changes it", async () => {
  await post([report(1)]);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "rotated-service-key");
  await post([report(2)]);
  vi.stubEnv("GAME_REPORT_HASH_KEY", "another-hash-key");
  await post([report(3)]);
  const [first, second, third] = sent();
  expect(first.body.p_install_hash).toMatch(/^[0-9a-f]{32}$/);
  expect(second.body.p_install_hash).toBe(first.body.p_install_hash);
  expect(third.body.p_install_hash).not.toBe(first.body.p_install_hash);
  // The plain install id never reaches the store, nor an unkeyed hash of it.
  for (const call of [first, second, third]) expect(JSON.stringify(call.body)).not.toContain("install-");
});

test("without the hash key, production refuses the report and keeps it queued; nothing reaches the store", async () => {
  vi.stubEnv("GAME_REPORT_HASH_KEY", "");
  vi.stubEnv("NODE_ENV", "production");
  const { status, body } = await post([loot, report(1)]);
  expect(status).toBe(200);
  expect(body.rejected).toEqual([{ index: 1, reason: "This report could not be stored. It is kept and sent again later." }]);
  expect(rpc).not.toHaveBeenCalled();
});

test("a store failure rejects only the report; the rest of the upload is kept", async () => {
  answers = [new Response("{}", { status: 404 })];
  const { status, body } = await post([loot, report(1)]);
  expect(status).toBe(200);
  expect(body.accepted).toEqual([{ index: 0, kind: "loot" }]);
  expect(body.rejected).toEqual([{ index: 1, reason: "This report could not be stored. It is kept and sent again later." }]);
  expect(store.putUpload).toHaveBeenCalledTimes(1);
});

test("an upload carries at most 3 reports; the 4th is rejected before any is stored", async () => {
  const { body } = await post([1, 2, 3, 4].map((n) => report(n)));
  expect(body.accepted.map((a: { index: number }) => a.index)).toEqual([0, 1, 2]);
  expect(body.rejected).toEqual([{ index: 3, reason: "An upload may carry at most 3 reports; the rest stay for the next upload." }]);
  expect(rpc).toHaveBeenCalledTimes(3);
});

test("a tool the form does not offer, or a blank-padded short text, is rejected and never sent to the store", async () => {
  const { body } = await post([loot, report(1, { tool: "not-a-tool" }), report(2, { what: "  too short, padded            " })]);
  expect(body.accepted).toEqual([{ index: 0, kind: "loot" }]);
  expect(body.rejected).toEqual([
    { index: 1, reason: "This report names a tool the report form does not offer." },
    { index: 2, reason: "Say what happened in at least 20 characters." },
  ]);
  expect(rpc).not.toHaveBeenCalled();
});

test("a report from another install fails the upload like any other mixed upload", async () => {
  const { status } = await post([loot, report(1, { installId: "install-9999" })]);
  expect(status).toBe(422);
  expect(rpc).not.toHaveBeenCalled();
});
