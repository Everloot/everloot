import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  on: vi.fn(), proof: vi.fn(), load: vi.fn(), append: vi.fn(), change: vi.fn(), session: vi.fn(),
  sessionWrite: vi.fn(), readKey: vi.fn(), writeKey: vi.fn(), admit: vi.fn(), quota: vi.fn(),
}));
vi.mock("@/lib/character-combat-history-store", () => ({
  combatHistoryOn: mocks.on, findOwnerCombatHistory: mocks.proof, loadOwnerCombatHistory: mocks.load,
  appendOwnerCombatHistory: mocks.append, changeOwnerCombatHistory: mocks.change,
}));
vi.mock("@/lib/character-links-store", async (load) => ({
  ...(await load<typeof import("@/lib/character-links-store")>()), linkSession: mocks.session, linkAccount: mocks.sessionWrite,
}));
vi.mock("@/lib/owner-character-tool", () => ({ ownerCharacterKey: mocks.readKey }));
vi.mock("@/lib/private-sync-store", () => ({ syncAccount: mocks.writeKey, unavailable: () => new Response(null, { status: 503 }) }));
vi.mock("@/lib/census-intake", () => ({ characterSecret: () => "secret" }));
vi.mock("@/lib/data-guard", () => ({ admit: mocks.admit }));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { syncKey: mocks.quota } }));

import { encodeCombatHistoryCursor } from "@/lib/character-combat-history-contract";
import { POST as preflight } from "../../../combat-history/route";
import { GET, PATCH, POST } from "./route";

const id = "30000000-0000-4000-8000-000000000091";
const params = { params: Promise.resolve({ id }) };
const root = "https://everloot.app/api/me/characters";
const url = `${root}/links/${id}/combat-history`;
const key = `evl_${"e".repeat(64)}`;
const keyed = { authorization: `Bearer ${key}` };
const browser = { origin: "https://everloot.app" };
const state = { enabled: true, revision: 1, acceptAfter: null };
const empty = { ...state, entries: [], next: null };
const sourceRef = { installId: "abcde123456", characterKey: "1234abcd" };
const identity = { ...sourceRef, name: "Alena", realm: "Forever Pioneer" };
const entry = { sourceId: "a".repeat(64), kind: "boss", observedAt: "2026-12-01T12:00:00Z" };
const append = { revision: 1, sourceRef, entries: [entry] };
const json = (endpoint: string, method: string, body: unknown, headers: HeadersInit = keyed) => new Request(endpoint, { method, headers, body: JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.on.mockReturnValue(true);
  mocks.quota.mockResolvedValue({ allowed: true });
  mocks.proof.mockResolvedValue({ linkId: id, ...state });
  mocks.session.mockResolvedValue("browser-owner");
  mocks.sessionWrite.mockResolvedValue("browser-owner");
  mocks.readKey.mockResolvedValue("bearer-reader");
  mocks.writeKey.mockResolvedValue("bearer-writer");
  mocks.append.mockResolvedValue({ stored: 1, duplicate: 0, older: 0 });
  mocks.load.mockResolvedValue(empty);
  mocks.change.mockResolvedValue({ ...state, enabled: false, revision: 2 });
});

it("preflights a bearer writer's linked source and hides unmatched identity", async () => {
  const req = json(`${root}/combat-history`, "POST", identity);
  const answer = await preflight(req);
  expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await answer.json()).toEqual({ linkId: id, ...state });
  expect(mocks.writeKey).toHaveBeenCalledWith(req);
  expect(mocks.proof).toHaveBeenCalledWith("bearer-writer", identity, "secret");
  mocks.proof.mockResolvedValueOnce(null);
  expect((await preflight(json(`${root}/combat-history`, "POST", identity))).status).toBe(404);
});

it("reads only for the session or the owner-read bearer and validates the newest-first cursor", async () => {
  const answer = await GET(new Request(url), params);
  expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await answer.json()).toEqual(empty);
  expect(mocks.load).toHaveBeenCalledWith("browser-owner", id, undefined);
  const before = encodeCombatHistoryCursor(entry);
  const req = new Request(`${url}?before=${before}`, { headers: keyed });
  expect((await GET(req, params)).status).toBe(200);
  expect(mocks.readKey).toHaveBeenCalledWith(key);
  expect(mocks.admit).toHaveBeenCalledWith(req, "mcp");
  expect(mocks.load).toHaveBeenCalledWith("bearer-reader", id, { observedAt: entry.observedAt, sourceId: entry.sourceId });
  expect((await GET(new Request(`${url}?before=${before}&before=${before}`), params)).status).toBe(400);
  expect((await GET(new Request(`${url}?before=!`), params)).status).toBe(400);
  mocks.readKey.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect((await GET(new Request(url, { headers: keyed }), params)).status).toBe(403);
  expect(mocks.session).toHaveBeenCalledTimes(3);
});

it("binds appends to the write account and propagates mismatch, pause and rate-limit outcomes", async () => {
  const answer = await POST(json(url, "POST", append), params);
  expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await answer.json()).toEqual({ stored: 1, duplicate: 0, older: 0 });
  expect(mocks.append).toHaveBeenCalledWith("bearer-writer", id, append, "secret");
  mocks.append.mockResolvedValueOnce(null).mockResolvedValueOnce("conflict");
  expect((await POST(json(url, "POST", append), params)).status).toBe(404);
  expect((await POST(json(url, "POST", append), params)).status).toBe(409);
  mocks.writeKey.mockResolvedValueOnce(new Response(null, { status: 401 }));
  expect((await POST(json(url, "POST", append), params)).status).toBe(401);
  mocks.quota.mockResolvedValueOnce({ allowed: false, retryAfter: 60 });
  const limited = await POST(json(url, "POST", append), params);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect(mocks.append).toHaveBeenCalledTimes(3);
});

it("refuses named timelines, future events and a large streamed body before storage", async () => {
  const accepts = (overrides: unknown) => POST(json(url, "POST", overrides), params);
  expect((await accepts({ ...append, entries: [{ ...entry, raw: "payload" }] })).status).toBe(400);
  expect((await accepts({ ...append, entries: [{ ...entry, observedAt: new Date(Date.now() + 1e6).toISOString() }] })).status).toBe(400);
  expect((await accepts({ padding: "x".repeat(160_001) })).status).toBe(413);
  expect(mocks.append).not.toHaveBeenCalled();
});

it("allows same-origin browser sessions to pause or clear only their own linked character", async () => {
  const patch = { enabled: false, clear: true };
  expect((await PATCH(json(url, "PATCH", patch), params)).status).toBe(403);
  expect(mocks.sessionWrite).not.toHaveBeenCalled();
  const req = json(url, "PATCH", patch, browser);
  expect((await PATCH(req, params)).status).toBe(200);
  expect(mocks.sessionWrite).toHaveBeenCalledWith(req, false);
  expect(mocks.change).toHaveBeenCalledWith("browser-owner", id, patch);
  expect((await PATCH(json(url, "PATCH", { clear: false }, browser), params)).status).toBe(400);
  mocks.sessionWrite.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect((await PATCH(json(url, "PATCH", patch, {}), params)).status).toBe(403);
  expect(mocks.change).toHaveBeenCalledTimes(1);
});

it("hides all history routes when disabled", async () => {
  mocks.on.mockReturnValue(false);
  expect((await GET(new Request(url), params)).status).toBe(404);
  expect((await POST(json(url, "POST", append), params)).status).toBe(404);
  expect((await PATCH(json(url, "PATCH", { clear: true }), params)).status).toBe(404);
  expect((await preflight(json(`${root}/combat-history`, "POST", identity))).status).toBe(404);
  expect(mocks.session).not.toHaveBeenCalled();
  expect(mocks.writeKey).not.toHaveBeenCalled();
});
