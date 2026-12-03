import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { refreshQuestCatalog } from "../../../../../../companion/src/quest-catalog";

const { facts } = vi.hoisted(() => ({ facts: vi.fn() }));
vi.mock("@/lib/rollup-compute", () => ({ loadWorldFacts: facts }));
import { GET } from "./route";

afterEach(() => { vi.unstubAllEnvs(); facts.mockReset(); });

test("Desktop receives agreed quest givers in released zones and keeps its snapshot during an outage", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  const installs = ["a", "b", "c"];
  const npcs = installs.map((installId) => ({ installId, npcId: 100, mapId: 1429, name: "Guard Orin",
    x: 40, y: 50, positionKind: "npc" }));
  const quests = [
    ...installs.map((installId) => ({ installId, questId: 7, title: 'Guard says "Go" |north',
      giverNpcId: 100, level: 4, faction: "alliance", rewardItemIds: [] })),
    { installId: "a", questId: 8, title: "Unconfirmed quest", giverNpcId: 100, level: 6, rewardItemIds: [] },
  ];
  facts.mockResolvedValue({ npcs, quests, vendors: [], unreachable: false, dataAsOf: "2026-12-02T00:00:00Z" });
  const url = "https://everloot.app/api/collections/quest-catalog";
  const good = await GET(new Request(url));
  expect(await good.json()).toMatchObject({ schema: 1, zones: [{
    id: 1429, name: "Elwynn Forest",
    quests: [{ id: 7, title: 'Guard says "Go" |north', npcId: 100, npc: "Guard Orin", side: "alliance" }],
  }] });
  const dir = mkdtempSync(join(tmpdir(), "everloot-quest-catalog-"));
  try {
    const options = { endpoint: "https://everloot.app", addonsDir: dir, current: () => true,
      fetch: (async (request) => GET(new Request(request))) as typeof fetch };
    await refreshQuestCatalog(options);
    const file = join(dir, "EverlootQuestCatalog", "EverlootQuestCatalog.lua");
    const saved = readFileSync(file, "utf8");
    expect(saved).toContain(String.raw`Guard says \"Go\" ||north`);
    expect(saved).not.toContain("Unconfirmed quest");
    facts.mockResolvedValue({ unreachable: true });
    await expect(refreshQuestCatalog(options)).rejects.toThrow("503");
    expect(readFileSync(file, "utf8")).toBe(saved);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
