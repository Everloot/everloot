import { describe, expect, test, vi } from "vitest";
import { adler32 } from "../../companion/src/bridge/lua";
import { linkedCombatHistory, ownerCombatEntries, sendCombatHistory } from "../src/main/combat-history";
import type { CombatLogEncounterSummary, CombatLogParticipant, CombatLogReport } from "../src/shared/combat-log";

const guid = "Player-1-000A";
const installId = "abcd-1234-abcd-1234";
const characterKey = adler32(`${installId}:${guid}`).toString(16).padStart(8, "0");
const row = { installId, completionKey: characterKey, guid, name: "Jaina", realm: "Forever" };
const data = { installId, toggles: { worldpvp: true }, records: { character_link: [row] }, worldPvP: {
  [guid]: [{ id: 3, capturedAt: 1796695200, opponent: "First name" }, { id: 4, capturedAt: 1796695200, opponent: "Second name" }],
  "Player-1-000B": [{ id: 5, capturedAt: 1796695200, opponent: "Unlinked" }],
} };
const linkId = "1a431a76-df56-44ee-b2e8-80d557c1de32";

describe("private combat history", () => {
  test("projects linked killing blows with permanent distinct ids and leaves names and GUIDs local", () => {
    const [group] = linkedCombatHistory(data);
    expect(group.entries).toHaveLength(2);
    expect(group.entries[0]).toMatchObject({ kind: "world-pvp-kill", killingBlows: 1 });
    expect(group.entries[0].sourceId).not.toBe(group.entries[1].sourceId);
    expect(linkedCombatHistory({ ...data, worldPvP: { [guid]: [data.worldPvP[guid][1]] } })[0].entries[0].sourceId).toBe(group.entries[1].sourceId);
    expect(JSON.stringify(group.entries)).not.toMatch(/First name|Second name|Player-|Unlinked/);
    expect(linkedCombatHistory({ ...data, records: { character_link: [{ ...row, completionKey: "deadbeef" }] } })).toEqual([]);
    expect(linkedCombatHistory({ ...data, toggles: { worldpvp: false } })[0].entries).toEqual([]);
  });

  test("projects the selected player's own amounts and spell ids and deduplicates reimported pulls", () => {
    const selected: CombatLogParticipant = { selected: true, side: "group", name: "My name", damageDone: 10, healingDone: 0,
      damageTaken: null, casts: 1, interrupts: 0, dispels: 0, buffs: 0, debuffs: 0, deaths: 0, killingBlows: 0,
      spells: [{ spellId: 123, name: "Cast name", casts: 1, damage: 10, healing: 0, interrupts: 0, dispels: 0, hits: 1, buffs: 0, debuffs: 0 }] };
    const provenance = { formatVersion: 22, projectId: 18, clientVersion: "1.60.1", headerLine: 1, startLine: 2, endLine: 4 } as const;
    const fight: CombatLogEncounterSummary = { kind: "encounter", encounterId: 99, difficultyId: 1, groupSizeAtStart: 5, groupSizeAtEnd: 5,
      result: "success", mapId: 1, startedAt: "2026-12-08T01:00:00.000Z", endedAt: "2026-12-08T01:01:00.000Z",
      elapsedMs: 60000, eventCount: 1, directDamage: 10, damageBySpell: [], detailLimited: false, provenance,
      participants: [selected, { ...selected, selected: false, name: "Team member", damageDone: 999 }] };
    const report: CombatLogReport = { status: "ready", totalEncounters: 1, totalArenas: 0, arenas: [], pvpObservations: [], totalPvpObservations: 0,
      encounters: [fight] };
    const entries = ownerCombatEntries(report);
    expect(entries).toMatchObject([{ kind: "boss", outcome: "success", damage: 10, healing: 0, damageTaken: null,
      spells: [{ spellId: 123, damage: 10 }] }]);
    expect(JSON.stringify(entries)).not.toMatch(/Team member|Cast name|My name|999|provenance/);
    report.encounters[0].provenance.startLine += 60;
    expect(ownerCombatEntries(report)[0].sourceId).toBe(entries[0].sourceId);
  });

  test("sends only current entries after preflight and reuses the server receipt without replay", async () => {
    const [{ identity, entries }] = linkedCombatHistory(data);
    const sent = new Set<string>();
    const state = { has: (_: string, id: string) => sent.has(id), add: (_: string, ids: string[]) => ids.forEach(id => sent.add(id)) };
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ linkId, enabled: true, revision: 2, acceptAfter: null }))
      .mockResolvedValueOnce(Response.json({ stored: 1, duplicate: 1, older: 0 }));
    const options = { endpoint: "https://everloot.example", key: "test", state, fetch };
    expect(await sendCombatHistory(identity, entries, options)).toMatchObject({ status: "sent", stored: 1 });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ installId, characterKey, name: "Jaina", realm: "Forever" });
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ revision: 2, sourceRef: { installId, characterKey }, entries });
    expect(await sendCombatHistory(identity, entries, options)).toMatchObject({ status: "sent", stored: 0 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("pause and an account switch both prevent the private payload from leaving", async () => {
    const [{ identity, entries }] = linkedCombatHistory(data);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({ linkId, enabled: false, revision: 3, acceptAfter: null }));
    const options = { endpoint: "https://everloot.example", key: "test", fetch };
    expect(await sendCombatHistory(identity, entries, options)).toMatchObject({ status: "paused" });
    let current = true;
    fetch.mockImplementationOnce(async () => {
      current = false;
      return Response.json({ linkId, enabled: true, revision: 4, acceptAfter: null });
    });
    expect(await sendCombatHistory(identity, entries, { ...options, current: () => current })).toMatchObject({ status: "retry" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
