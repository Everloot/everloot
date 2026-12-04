import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { trackedDungeons } from "@kb/progression";
import { refreshGuildDirectory } from "../../../../../../companion/src/guild-directory";

const { loadGuildData, loadRealmPage, guildDirectory, guildRosterReads } = vi.hoisted(() =>
  ({ loadGuildData: vi.fn(), loadRealmPage: vi.fn(), guildDirectory: vi.fn(), guildRosterReads: vi.fn() }));
vi.mock("@/lib/guilds", () => ({ loadGuildData, loadRealmPage }));
vi.mock("@/lib/armory-store", () => ({ armoryStore: () => ({ guildDirectory, guildRosterReads }) }));
import { GET } from "./route";
import { forgetInGameGuilds } from "@/lib/in-game-guilds";
import { guildHideKey } from "@/lib/player-store";

const url = "https://everloot.app/api/progression/guilds?realm=Forever-US1+PvE";
const realm = "Forever US1 PvE";
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); forgetInGameGuilds(); });

test("only public exact-realm summaries reach Desktop and an updated snapshot replaces removed guilds", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  vi.stubEnv("EVERLOOT_ARMORY", "");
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
  const now = Math.floor(Date.now() / 1000);
  expect(Math.abs(data.generatedAt - now)).toBeLessThan(5);
  // Desktop 0.1.25 refuses a stamp more than 35 minutes ahead; newer apps write their own from generatedAt.
  expect(data.expiresAt - data.generatedAt).toBe(1800);
  expect(data.guilds).toEqual([{ name: "Kinbound", faction: "horde", membersPublished: 12, membersSeen: 9,
    gear: { average: 41.9, measured: 3, roster: 12, source: "officer" }, dungeons: { cleared: 1, total: trackedDungeons().length, source: "kills" },
    armory: null,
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
    forgetInGameGuilds();
    await refreshGuildDirectory(options);
    expect(readFileSync(slot, "utf8")).not.toContain("Kinbound");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("each guild carries what the armory read of it, matched by region, ruleset and name, hidden guilds left out", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const pvp = "CAMWOW US1 Realm 4 PvP";
  loadGuildData.mockResolvedValue({ unreachable: false, dataAsOf: null, namesWithheld: false, instances: [], progress: [], boards: new Map(),
    // A hide on another realm of the region hides the armory guild of that name (armoryGuildHidden), not the addon row.
    hidden: new Set([guildHideKey("CAMWOW US1 Realm 3 PvE", "Quiet Ones")]) });
  loadRealmPage.mockResolvedValue({ capped: false, guilds: ["Ash Pact", "Quiet Ones", "Unread Hall", "Not Stored"].map((guildName, i) =>
    ({ key: String(i), realm: pvp, guildName, faction: "horde", membersPublished: null, membersSeen: 4 })) });
  const row = (slug: string, name: string, membersRead: number) => ({ region: "us", slug, name, faction: "horde", rulesetId: 1, ruleset: "PvP",
    memberCount: 40, membersRead, averageItemLevel: membersRead ? 52.4 : null, level60: membersRead ? 7 : 0, fetchedAt: "2026-11-30T08:00:00.000Z" });
  guildDirectory.mockResolvedValue({ rows: [row("ash-pact", "Ash Pact", 18), row("quiet-ones", "Quiet Ones", 5), row("unread-hall", "Unread Hall", 0)], total: 3 });
  // The roster's own read is a day older than the newest member read (row's fetchedAt); the footer shows the roster's.
  guildRosterReads.mockResolvedValue(new Map([["ash-pact", "2026-11-29T21:00:00.000Z"]]));
  const data = await (await GET(new Request("https://everloot.app/api/progression/guilds?realm=CAMWOW+US1+Realm+4+PvP"))).json();
  expect(guildDirectory).toHaveBeenCalledWith(expect.objectContaining({ region: "us", rulesetId: 1, sort: "members", limit: 100, offset: 0 }));
  // Only guilds that get figures are asked about, in one call.
  expect(guildRosterReads).toHaveBeenCalledExactlyOnceWith("us", ["ash-pact"]);
  expect(Object.fromEntries(data.guilds.map((g: { name: string; armory: unknown }) => [g.name, g.armory]))).toEqual({
    "Ash Pact": { read: 18, level60: 7, itemLevel: 52.4, readAt: "2026-11-30", rosterReadAt: "2026-11-29", source: "armory",
      label: "From Blizzard's API", credit: "Data from Blizzard Entertainment" },
    "Quiet Ones": null, "Unread Hall": null, "Not Stored": null,
  });
  // The armory read is kept a few minutes per region and ruleset, so a Desktop run's realms do not each re-read it.
  await GET(new Request("https://everloot.app/api/progression/guilds?realm=CAMWOW+US1+Realm+3+PvP"));
  expect(guildDirectory).toHaveBeenCalledTimes(1);
  // A hide clears what this isolate kept (the hide routes call forgetInGameGuilds): a member who left the count is gone.
  guildDirectory.mockResolvedValue({ rows: [row("ash-pact", "Ash Pact", 17)], total: 1 });
  forgetInGameGuilds();
  const after = await (await GET(new Request("https://everloot.app/api/progression/guilds?realm=CAMWOW+US1+Realm+4+PvP"))).json();
  expect(after.guilds[0].armory.read).toBe(17);
  expect(guildDirectory).toHaveBeenCalledTimes(2);
});

test("concurrent cold requests for one realm share one build and one armory read; the answer is kept a minute", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  const pvp = "CAMWOW US1 Realm 4 PvP";
  loadGuildData.mockResolvedValue({ unreachable: false, dataAsOf: null, namesWithheld: false, instances: [], progress: [], boards: new Map(), hidden: new Set() });
  loadRealmPage.mockResolvedValue({ capped: false, guilds: [{ key: "0", realm: pvp, guildName: "Ash Pact", faction: "horde", membersPublished: null, membersSeen: 4 }] });
  // Full pages, so a cold read would make all ARMORY_SCAN_CALLS calls.
  guildDirectory.mockImplementation(async ({ offset }: { offset: number }) => ({
    rows: Array.from({ length: 100 }, (_, i) => ({ region: "us", slug: `g-${offset + i}`, name: `G ${offset + i}`, faction: "horde", rulesetId: 1,
      ruleset: "PvP", memberCount: 40, membersRead: 10, averageItemLevel: 50, level60: 1, fetchedAt: "2026-11-30T08:00:00.000Z" })),
    total: 10_000,
  }));
  const ask = (realm: string) => GET(new Request(`https://everloot.app/api/progression/guilds?realm=${encodeURIComponent(realm)}`));
  const answers = await Promise.all([...Array.from({ length: 20 }, () => ask(pvp)), ...Array.from({ length: 20 }, () => ask("CAMWOW US1 Realm 5 PvP"))]);
  expect(answers.every((r) => r.status === 200)).toBe(true);
  expect(guildDirectory).toHaveBeenCalledTimes(5);
  expect(loadGuildData).toHaveBeenCalledTimes(2);
  const stamps = new Set(await Promise.all(answers.slice(0, 20).map(async (r) => (await r.json()).generatedAt)));
  expect(stamps.size).toBe(1);
  await ask(pvp);
  expect(loadGuildData).toHaveBeenCalledTimes(2);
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

test("a hide in one isolate reaches another on its next request through the shared revision, not after its own memos run out", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  vi.stubEnv("SUPABASE_URL", "https://db.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-key");
  const pvp = "CAMWOW US1 Realm 4 PvP";
  // public.data_revisions, which the hide functions and the triggers on both hide tables raise.
  let revision = 7;
  const revisionReads = vi.fn(async (input: RequestInfo | URL) => {
    expect(String(input)).toBe("https://db.example/rest/v1/data_revisions?select=revision&scope=eq.guild-directory");
    return Response.json([{ revision }]);
  });
  vi.stubGlobal("fetch", revisionReads);
  const quota = { request: vi.fn(), guildDirectory: vi.fn(async () => ({ allowed: true, retryAfter: 0 })) };
  vi.doMock("@/lib/intake-quota", () => ({ intakeQuota: quota }));
  loadGuildData.mockResolvedValue({ unreachable: false, dataAsOf: null, namesWithheld: false, instances: [], progress: [], boards: new Map(), hidden: new Set() });
  loadRealmPage.mockResolvedValue({ capped: false, guilds: [{ key: "0", realm: pvp, guildName: "Ash Pact", faction: "horde", membersPublished: null, membersSeen: 4 }] });
  const row = (membersRead: number) => ({ region: "us", slug: "ash-pact", name: "Ash Pact", faction: "horde", rulesetId: 1, ruleset: "PvP",
    memberCount: 40, membersRead, averageItemLevel: 52.4, level60: 7, fetchedAt: "2026-11-30T08:00:00.000Z" });
  guildDirectory.mockResolvedValue({ rows: [row(18)], total: 1 });
  guildRosterReads.mockResolvedValue(new Map());
  // Two isolates: two instances of the route and its modules, sharing only the database.
  const isolate = async () => { vi.resetModules(); return (await import("./route")).GET; };
  const [a, b] = [await isolate(), await isolate()];
  const read = async (get: typeof GET) =>
    (await (await get(new Request("https://everloot.app/api/progression/guilds?realm=CAMWOW+US1+Realm+4+PvP"))).json()).guilds[0].armory.read;
  let clock = Date.parse("2026-12-03T12:00:00Z");
  vi.spyOn(Date, "now").mockImplementation(() => clock);
  expect([await read(a), await read(b)]).toEqual([18, 18]);
  expect(guildDirectory).toHaveBeenCalledTimes(2);
  // Isolate A takes a member's Armory hide: the database drops the member and raises the revision.
  revision = 8;
  guildDirectory.mockResolvedValue({ rows: [row(17)], total: 1 });
  // B still holds its 5-minute scan and its 60-second build; once its few-second revision read runs out, it reads 8 and
  // builds again, long before either memo would have.
  clock += 5_000;
  expect(await read(b)).toBe(17);
  expect(guildDirectory).toHaveBeenCalledTimes(3);
  // Repeats inside the window are memo hits and read the revision no more often than once per window.
  const before = revisionReads.mock.calls.length;
  expect(await read(b)).toBe(17);
  expect(revisionReads.mock.calls.length).toBe(before);
  expect(guildDirectory).toHaveBeenCalledTimes(3);
  // The directory spends its own quota, never the request scope's.
  expect(quota.guildDirectory).toHaveBeenCalled();
  expect(quota.request).not.toHaveBeenCalled();
  vi.doUnmock("@/lib/intake-quota");
  vi.unstubAllGlobals();
});
