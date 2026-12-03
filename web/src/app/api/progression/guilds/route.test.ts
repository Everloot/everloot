import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { trackedDungeons } from "@kb/progression";
import { refreshGuildDirectory } from "../../../../../../companion/src/guild-directory";

const { loadGuildData, loadRealmPage } = vi.hoisted(() => ({ loadGuildData: vi.fn(), loadRealmPage: vi.fn() }));
vi.mock("@/lib/guilds", () => ({ loadGuildData, loadRealmPage }));
import { GET } from "./route";
import { guildHideKey } from "@/lib/player-store";

const url = "https://everloot.app/api/progression/guilds?realm=Forever-US1+PvE";
const realm = "Forever US1 PvE";
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

test("only public exact-realm summaries reach Desktop and an updated snapshot replaces removed guilds", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  const dungeon = trackedDungeons()[0]!;
  const read = { unreachable: false, dataAsOf: "2026-12-03T00:00:00Z", namesWithheld: false,
    hidden: new Set([guildHideKey(realm, "Hidden Guild")]),
    instances: [{ instanceMapId: dungeon.id, instanceType: "dungeon" }],
    progress: [{ key: "visible", instanceMapId: dungeon.id, instanceName: dungeon.name, killed: dungeon.bosses.length,
      bosses: dungeon.bosses.length, list: dungeon.bosses.map(({ id }) => ({ encounterId: id, killed: true })) }],
    boards: new Map([["visible", { averageItemLevel: 41.9, gearCoverage: { measured: 3, roster: 12 },
      roster: [{ name: "Private Character", className: "WARLOCK", level: 39 },
        { name: "Private Character II", className: "Unexpected Free Text", level: 0 }], attendance: ["Private Character"] }]]) };
  loadGuildData.mockResolvedValue(read);
  loadRealmPage.mockResolvedValue({ capped: false, guilds: [
    { key: "visible", realm, guildName: "Kinbound", faction: "horde", membersPublished: 12, membersSeen: 9 },
    { key: "hidden", realm, guildName: "Hidden Guild" },
    { key: "different", realm: "Forever US1 PvP", guildName: "Wrong Realm" },
  ] });
  const response = await GET(new Request(url));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const data = await response.json();
  expect(data.guilds).toEqual([{ name: "Kinbound", faction: "horde", membersPublished: 12, membersSeen: 9,
    gear: { average: 41.9, measured: 3, roster: 12 }, dungeons: { cleared: 1, total: trackedDungeons().length },
    roster: [{ label: "Warlock", count: 1 }, { label: "Levels 30–39", count: 1 }],
    instances: [{ name: dungeon.name, kind: "dungeon", killed: dungeon.bosses.length, total: dungeon.bosses.length }] }]);
  expect(loadRealmPage).toHaveBeenCalledWith("forever-us1-pve", read);

  const dir = mkdtempSync(join(tmpdir(), "everloot-guild-directory-"));
  try {
    const send = vi.fn(async (target: URL) => GET(new Request(target)));
    const options = { realms: ["Forever-US1 PvE", realm], endpoint: "https://everloot.app", addonsDir: dir,
      current: () => true, fetch: send as typeof fetch };
    const slot = join(dir, "EverlootGuildDirectory", "EverlootGuildDirectory.lua");
    await refreshGuildDirectory(options);
    expect(send).toHaveBeenCalledTimes(1);
    const body = readFileSync(slot, "utf8");
    expect(body).toContain('["forever us1 pve"]');
    expect(body).toContain('name="Kinbound"');
    expect(body).not.toMatch(/Private Character|Hidden Guild|Wrong Realm|Unexpected Free Text/);
    loadRealmPage.mockResolvedValue(null);
    await refreshGuildDirectory(options);
    expect(readFileSync(slot, "utf8")).not.toContain("Kinbound");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the feed checks publication, realm validation and reachability before exposing rows", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "");
  expect((await GET(new Request(url))).status).toBe(404);
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  expect((await GET(new Request("https://everloot.app/api/progression/guilds?realm=%2f"))).status).toBe(400);
  expect(loadGuildData).not.toHaveBeenCalled();
  loadGuildData.mockResolvedValue({ unreachable: true });
  expect((await GET(new Request(url))).status).toBe(503);
  expect(loadRealmPage).not.toHaveBeenCalled();
});
