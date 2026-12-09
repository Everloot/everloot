import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { combatHistoryAppend, decodeCombatHistoryCursor } from "./character-combat-history-contract";
import { appendOwnerCombatHistory, findOwnerCombatHistory, loadOwnerCombatHistory } from "./character-combat-history-store";
import { completionRef } from "./character-links";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./supabase/server", () => ({ authQuery: query }));

const user = "00000000-0000-4000-8000-0000000000a9";
const id = "30000000-0000-4000-8000-000000000091";
const state = { enabled: true, revision: 1, acceptAfter: null };
const sourceRef = { installId: "abcde123456", characterKey: "1234abcd" };
const identity = { ...sourceRef, name: "Alena", realm: "Forever Pioneer" };
const spell = { spellId: 0, damage: 42, healing: 0, casts: 1, interrupts: 0, dispels: 0 };
const entry = {
  sourceId: "a".repeat(64), kind: "world-pvp-kill" as const, observedAt: "2026-12-08T12:00:00Z", mapId: 0, spells: [spell],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("EVERLOOT_CHARACTER_LINKS", "1");
  vi.stubEnv("EVERLOOT_PRIVATE_SYNC", "1");
  vi.stubEnv("EVERLOOT_COMBAT_HISTORY", "1");
});
afterEach(() => vi.unstubAllEnvs());

it("keeps the install and character key on the server and uses their current keyed proof for lookup and write", async () => {
  query.mockResolvedValueOnce({ linkId: id, ...state }).mockResolvedValueOnce({ stored: 1, duplicate: 0, older: 0 });
  expect(await findOwnerCombatHistory(user, identity, "secret")).toEqual({ linkId: id, ...state });
  expect(await appendOwnerCombatHistory(user, id, { revision: 1, sourceRef, entries: [entry] }, "secret"))
    .toEqual({ stored: 1, duplicate: 0, older: 0 });
  const ref = completionRef(sourceRef.installId, sourceRef.characterKey, "secret");
  const [find, append] = query.mock.calls.map(([, init]) => JSON.parse(init.body));
  expect(find).toEqual({ p_user_id: user, p_ruleset: "forever", p_realm: "Forever Pioneer", p_name: "Alena", p_completion_ref: ref });
  expect(append).toEqual({ p_user_id: user, p_link_id: id, p_completion_ref: ref, p_revision: 1, p_entries: [entry] });
});

it("returns 25 rows and encodes the last visible row for the next query", async () => {
  const entries = Array.from({ length: 26 }, (_, i) => ({ ...entry, sourceId: i.toString(16).padStart(64, "0") }));
  query.mockResolvedValueOnce({ ...state, entries }).mockResolvedValueOnce({ ...state, entries: entries.slice(25) });
  const first = await loadOwnerCombatHistory(user, id);
  expect(first?.entries).toEqual(entries.slice(0, 25));
  const before = decodeCombatHistoryCursor(first!.next!);
  expect(before).toEqual({ observedAt: entry.observedAt, sourceId: entries[24]!.sourceId });
  expect(await loadOwnerCombatHistory(user, id, before!)).toEqual({ ...state, entries: entries.slice(25), next: null });
  expect(JSON.parse(query.mock.calls[1]![1].body)).toEqual({
    p_user_id: user, p_link_id: id, p_before_at: entry.observedAt, p_before_id: entries[24]!.sourceId,
  });
});

it("refuses fields that could carry participant details or unsupported values", () => {
  const parse = (entries: unknown[]) => combatHistoryAppend.safeParse({ revision: 1, sourceRef, entries }).success;
  expect(parse([entry])).toBe(true);
  expect(parse([{ ...entry, targetName: "Someone" }])).toBe(false);
  expect(parse([{ ...entry, spells: [{ ...spell, targetGuid: "Player-123" }] }])).toBe(false);
  expect(parse([{ ...entry, spells: [spell, spell] }])).toBe(false);
  expect(parse([{ ...entry, casts: 1.5 }])).toBe(false);
  expect(parse([{ ...entry, damage: 1_000_000_000_001 }])).toBe(false);
  expect(parse(Array.from({ length: 26 }, () => entry))).toBe(false);
});
