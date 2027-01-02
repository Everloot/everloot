import { afterEach, beforeEach, expect, test, vi } from "vitest";

// `loadCorpus` counts full corpus reads; `stamp` is the snapshot ETag a HEAD sees and `tag` the one the read corpus
// came from (the same unless a test makes the isolate's copy older); `authorityMark` is the grants/suppressions mark,
// and `markOf` the mark the read records were published under (null: the corpus was not checked against grants).
const store = vi.hoisted(() => ({ loadCorpus: vi.fn(), api: vi.fn(), stamp: vi.fn(), tag: vi.fn(), authorityMark: vi.fn(), markOf: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({
  uploadStore: {
    loadCorpus: store.loadCorpus,
    loadCorpusTagged: async () => ({ corpus: await store.loadCorpus(), tag: store.tag() }),
    loadCorpusStamp: store.stamp,
  },
  sharingStore: { authorityMark: store.authorityMark, markOf: store.markOf },
}));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { api: store.api } }));

import { GET } from "./route";
import { ALL_RECORD_KINDS, BUG_REPORT_KINDS, CENSUS_KINDS, COMPLETION_KINDS, GUILD_KILL_KINDS, LINK_KINDS, PLAYER_KINDS, PUBLIC_RECORD_KINDS, PULL_KINDS } from "@everloot/protocol";
import { ANON_PAGE, KEY_PAGE } from "@/lib/data-guard";
import { newKey } from "@/lib/api-keys";
import { corpusPublicResponse, parseRecords } from "@everloot/protocol";
import { publicInstallId } from "@/lib/public-install";
import { cachedResponse } from "@/lib/cf-edge-cache";
import { CHUNK_RECORDS, MAX_CHUNKS, WAIT_MS } from "@/lib/corpus-pages";

const base = { installId: "install-1", capturedAt: "2026-10-09T00:00:00.000Z" };
const gold = { ...base, eventId: "e:1", kind: "gold_snapshot", character: "Thrall", realm: "Forever", currentCopper: 1, peakCopper: 1 };
const scan = { ...base, eventId: "e:2", kind: "auction_scan", realm: "Forever", itemId: 1, copper: 5 };
const req = (query = "") => new Request(`https://everloot.app/api/corpus/public${query}`);
/** What leaves the site: the same record without the install id. */
const published = ({ installId: _, ...rest }: Record<string, unknown>) => rest;

beforeEach(() => {
  store.loadCorpus.mockReset().mockResolvedValue({ uploads: 1, records: [gold, scan] });
  store.api.mockReset().mockResolvedValue({ allowed: true, retryAfter: 0 });
  store.stamp.mockReset().mockResolvedValue('"state-1"');
  store.tag.mockReset().mockImplementation(() => '"state-1"');
  store.authorityMark.mockReset().mockResolvedValue({ key: "authority-1", until: null });
  store.markOf.mockReset().mockReturnValue(null);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test("without kinds the whole public corpus is returned", async () => {
  const body = await (await GET(req())).json();
  expect(body.records).toEqual([published(gold), published(scan)]);
});

test("without a key no record leaves the site with an install id at all", async () => {
  for (const query of ["", "?kinds=auction_scan"]) {
    const body = await (await GET(req(query))).json();
    expect(body.records.length).toBeGreaterThan(0);
    for (const record of body.records) expect(record).not.toHaveProperty("installId");
  }
});

test("with a key every record carries its install's pseudonym, the real id never appears, and the records parse", async () => {
  const secret = "k".repeat(32);
  vi.stubEnv("EVERLOOT_CHARACTER_KEY", secret);
  const loot = { installId: "real-install-0002", capturedAt: base.capturedAt, eventId: "e:5", kind: "loot", sourceNpcId: 1, items: [] };
  store.loadCorpus.mockResolvedValue({ uploads: 2, records: [gold, scan, loot] });
  for (const query of ["", "?kinds=loot,gold_snapshot"]) {
    const res = await GET(req(query));
    const text = await res.text();
    expect(text).not.toContain("install-1");
    expect(text).not.toContain("real-install-0002");
    const { records } = JSON.parse(text);
    for (const record of records) expect(record.installId).toMatch(/^pub-[0-9a-f]{32}$/);
    const parsed = parseRecords(records);
    expect(parsed.receipt.rejected).toEqual([]);
    expect(parsed.records).toHaveLength(records.length);
  }
  const { records } = await (await GET(req())).json();
  const byEvent = Object.fromEntries(records.map((r: { eventId: string; installId: string }) => [r.eventId, r.installId]));
  expect(byEvent["e:1"]).toBe(publicInstallId("install-1", secret));
  expect(byEvent["e:1"]).toBe(byEvent["e:2"]);
  expect(byEvent["e:5"]).not.toBe(byEvent["e:1"]);
});

test("a stored loot record with its game build and region comes back with both", async () => {
  const loot = { ...base, eventId: "e:7", kind: "loot", sourceEvidence: "loot-api", sourceNpcId: 6, items: [{ itemId: 2589, count: 1 }], clientBuild: "1.60.1.70450", region: "EU" };
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [gold, loot] });
  const body = await (await GET(req("?kinds=loot"))).json();
  expect(body.records).toEqual([published(loot)]);
  expect(body.records[0]).toMatchObject({ clientBuild: "1.60.1.70450", region: "EU" });
});

test("kinds narrows the body to the record kinds a tool reads", async () => {
  const body = await (await GET(req("?kinds=auction_scan"))).json();
  expect(body).toMatchObject({ ok: true, uploads: 1, kinds: ["auction_scan"] });
  expect(body.records).toEqual([published(scan)]);
});

test("an unknown kind is a 400, never a silently empty answer", async () => {
  const response = await GET(req("?kinds=auction_scan,flying_mounts"));
  expect(response.status).toBe(400);
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("installed addon lists never leave row by row; only the leaderboard's counts are published", async () => {
  const addon = { ...base, eventId: "e:3", kind: "addon_seen", name: "Questie", title: "Questie", loaded: true };
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [gold, addon, scan] });
  const body = await (await GET(req())).json();
  expect(body.records).toEqual([published(gold), published(scan)]);
  const asked = await GET(req("?kinds=addon_seen"));
  expect(asked.status).toBe(400);
});

test("auction scans are not corpus records, so asking for them is refused", async () => {
  const response = await GET(req("?kinds=auction_snapshot"));
  expect(response.status).toBe(400);
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("talent builds are held back from the public corpus", async () => {
  const build = { ...base, eventId: "e:4", kind: "talent_snapshot", class: "MAGE", level: 30, group: 1, active: true, configId: 7, treeId: 786, exportStatus: "unavailable", points: 1, nodes: [{ nodeId: 1, ranks: 1 }] };
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [gold, build] });
  const body = await (await GET(req())).json();
  expect(body.records).toEqual([published(gold)]);
  expect((await GET(req("?kinds=talent_snapshot"))).status).toBe(400);
});

test("a kind that is not on the allowlist is never returned, filtered or not", async () => {
  const unlisted = { ...base, eventId: "e:9", kind: "talent_snapshot", talents: [] };
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [gold, unlisted, scan] });
  const body = await (await GET(req())).json();
  expect(body.records).toEqual([published(gold), published(scan)]);
  expect((await GET(req("?kinds=talent_snapshot"))).status).toBe(400);
});

test("a completion catalog row is never served raw, even if one reached the corpus", async () => {
  const title = { ...base, eventId: "e:7", kind: "title_catalog", titleId: 4, name: "Private" };
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [gold, title] });
  expect((await (await GET(req())).json()).records).toEqual([published(gold)]);
  expect((await GET(req("?kinds=title_catalog"))).status).toBe(400);
});

test("census rows never leave row by row, even if one reached the corpus", async () => {
  const census = { ...base, race: "Scourge", class: "PRIEST", level: 24, faction: "Horde", characterKey: "a".repeat(64), serverId: 4395 };
  const self = { ...census, eventId: `census_self:2026-10-18:${"a".repeat(24)}`, kind: "census_self", realm: "Forever" };
  const seen = { ...census, eventId: `census_seen:2026-10-18:${"a".repeat(24)}`, kind: "census_seen", via: "target" };
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [gold, self, seen, scan] });
  expect((await (await GET(req())).json()).records).toEqual([published(gold), published(scan)]);
  for (const kind of [...CENSUS_KINDS, ...PLAYER_KINDS]) expect((await GET(req(`?kinds=${kind}`))).status).toBe(400);
});

test("a guild kill row never leaves row by row: not one install's, not a hidden guild's, not with the switch on", async () => {
  vi.stubEnv("EVERLOOT_GUILDS", "1");
  const kill = { ...base, eventId: "guild_kill:1", kind: "guild_kill", guildName: "Night Watch", realm: "Forever", faction: "horde", encounterId: 663, name: "Lucifron", instanceMapId: 409, difficulty: 9 };
  store.loadCorpus.mockResolvedValue({ uploads: 2, records: [gold, kill, { ...kill, installId: "install-other", eventId: "guild_kill:2" }, scan] });
  const body = JSON.stringify(await (await GET(req())).json());
  expect(body).not.toContain("guild_kill");
  expect(body).not.toContain("Night Watch");
  expect((await GET(req("?kinds=guild_kill"))).status).toBe(400);
  vi.unstubAllEnvs();
});

test("every record kind is either on the allowlist or named private here", () => {
  // The completion kinds are served only through the completion rollup: 3-install agreement and live grants.
  // The census kinds are published only as counts, like addon lists. Player rows go to the player pages, never this feed.
  // Link rows are redeemed at the account's link endpoint and never stored. Guild kills reach the public only
  // through the guild rollup (2 installs, hidden guilds out, behind EVERLOOT_GUILDS). Runs wait for a rollup of their
  // own, and pull summaries name the whole group, so neither is served until the owner says how.
  const privateKinds = ["addon_seen", "talent_snapshot", "auction_snapshot", "instance_run", ...COMPLETION_KINDS, ...CENSUS_KINDS, ...PLAYER_KINDS, ...LINK_KINDS, ...GUILD_KILL_KINDS, ...PULL_KINDS, ...BUG_REPORT_KINDS];
  expect([...PUBLIC_RECORD_KINDS, ...privateKinds].sort()).toEqual([...ALL_RECORD_KINDS].sort());
});

test("every answer carries the licence, the credit line and the source page, in the body and the headers", async () => {
  const res = await GET(req("?kinds=auction_scan"));
  expect(await res.json()).toMatchObject({
    attribution: { licence: "CC BY-SA 4.0", credit: "Data from Everloot (https://everloot.app), CC BY-SA 4.0.", source: "https://everloot.app/database" },
  });
  expect(res.headers.get("x-everloot-licence")).toBe("CC BY-SA 4.0");
  expect(res.headers.get("x-everloot-credit")).toBe("Data from Everloot (https://everloot.app), CC BY-SA 4.0.");
  expect(res.headers.get("link")).toContain('rel="license"');
});

test("guard off: no limit, the whole corpus in one page, as before", async () => {
  const body = await (await GET(req())).json();
  expect(body).toMatchObject({ offset: 0, limit: 2, total: 2, next: null });
  expect(store.api).not.toHaveBeenCalled();
});

const many = Array.from({ length: 1200 }, (_, i) => ({ ...base, eventId: `e:${i}`, kind: "loot", sourceNpcId: 1, items: [] }));

test("guard on: an anonymous caller gets a capped page and a next link, and spends the per-IP quota", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  store.loadCorpus.mockResolvedValue({ uploads: 3, records: many });
  const body = await (await GET(req("?kinds=loot&limit=5000"))).json();
  expect(body.records).toHaveLength(ANON_PAGE);
  expect(body).toMatchObject({ offset: 0, limit: ANON_PAGE, total: 1200 });
  expect(body.next).toBe(`https://everloot.app/api/corpus/public?kinds=loot&limit=${ANON_PAGE}&offset=${ANON_PAGE}`);
  expect(store.api).toHaveBeenCalledTimes(1);
});

test("guard on: past the anonymous limit the answer is a 429 that names the free key, and nothing is read", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  store.api.mockResolvedValue({ allowed: false, retryAfter: 1800 });
  const res = await GET(req());
  expect(res.status).toBe(429);
  expect(res.headers.get("retry-after")).toBe("1800");
  expect((await res.json()).getAKey).toBe("https://everloot.app/docs/api/keys");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("guard on: a key gets the larger page without touching the anonymous quota", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  vi.stubEnv("SUPABASE_URL", "https://db.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ allowed: true, retry_after: 0, key_ref: crypto.randomUUID() }])));
  store.loadCorpus.mockResolvedValue({ uploads: 3, records: [...many, ...many, ...many, ...many, ...many].map((r, i) => ({ ...r, eventId: `k:${i}` })) });
  const res = await GET(new Request("https://everloot.app/api/corpus/public", { headers: { authorization: `Bearer ${newKey().token}` } }));
  const body = await res.json();
  expect(body.records).toHaveLength(KEY_PAGE);
  expect(body.total).toBe(6000);
  expect(store.api).not.toHaveBeenCalled();
});

test("a bad offset or limit is a 400", async () => {
  expect((await GET(req("?offset=-5"))).status).toBe(400);
  expect((await GET(req("?limit=0"))).status).toBe(400);
});

test("the body is the protocol's corpusPublicResponse", async () => {
  const body = await (await GET(req("?kinds=loot,vendor"))).json();
  const parsed = corpusPublicResponse.safeParse(body);
  expect(parsed.success ? null : parsed.error.issues).toBeNull();
});

// Exercise the route against the Worker's Cache API, with admission on every call.
const entries = new Map<string, Response>();
function edge() {
  entries.clear();
  vi.stubGlobal("caches", { default: {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  } });
  return GET;
}
/** Stored builds only (manifests and chunks), not the short build leases. */
const built = () => [...entries.keys()].filter((k) => !k.endsWith("/lease"));

test("no answer is kept above the route: every public answer is no-store, so every call is admitted (#1919)", async () => {
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("cdn-cache-control")).toBe("private, no-store");
});

test("the same query renders once and its cached answer equals the original", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_KEY", "k".repeat(32));
  const serve = edge();
  const first = await serve(req("?kinds=auction_scan&limit=1"));
  const second = await serve(req("?kinds=auction_scan&limit=1"));
  expect(await second.json()).toEqual(await first.json());
  expect(second.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect(second.headers.get("content-type")).toBe(first.headers.get("content-type"));
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
});

test("normalized kinds share a build; other pages of it are read from the build, another kinds set builds its own", async () => {
  const serve = edge();
  const first = await serve(req("?kinds=loot,auction_scan&offset=00&limit=01"));
  const second = await serve(req("?limit=1&kinds=auction_scan,loot&offset=0"));
  expect(second.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect(await second.json()).toEqual(await first.json());
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  await serve(req("?kinds=auction_scan,loot&offset=1&limit=1"));
  await serve(req("?kinds=auction_scan,loot&offset=0&limit=2"));
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  await serve(req("?kinds=auction_scan&offset=0&limit=1"));
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
});

test.each(["?kinds=private", "?limit=0", "?offset=-1"])("bad query %s is never cached", async (query) => {
  const serve = edge();
  for (let i = 0; i < 2; i++) {
    const res = await serve(req(query));
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("cdn-cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-everloot-corpus-cache")).toBeNull();
  }
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("an unavailable corpus is never cached and can recover on the next request", async () => {
  const serve = edge();
  store.loadCorpus.mockResolvedValueOnce({ uploads: 0, records: [], unreachable: true });
  const failed = await serve(req());
  expect(failed.status).toBe(503);
  expect(failed.headers.get("cache-control")).toBe("no-store");
  expect(failed.headers.get("cdn-cache-control")).toBe("private, no-store");
  expect((await serve(req())).status).toBe(200);
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
});

test("quota-controlled responses reuse the stored build but a build hit still pays admission", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  const serve = edge();
  const first = await serve(req());
  expect(first.headers.get("cache-control")).toBe("no-store");
  expect(first.headers.get("cdn-cache-control")).toBe("private, no-store");
  store.api.mockResolvedValue({ allowed: false, retryAfter: 60 });
  const second = await serve(req());
  expect(second.status).toBe(429);
  expect(second.headers.get("cache-control")).toBe("no-store");
  expect(second.headers.get("cdn-cache-control")).toBeNull();
  expect(store.api).toHaveBeenCalledTimes(2);
});

test.each(["cookie", "authorization"])("a request with %s reads the same public build but its answer stays no-store", async (header) => {
  const serve = edge();
  const shared = await (await serve(req())).text();
  const res = await serve(new Request(req(), { headers: { [header]: "private" } }));
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("cdn-cache-control")).toBe("private, no-store");
  expect(await res.text()).toBe(shared);
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
});

test("a keyed or cookie caller with nothing built reads the corpus, and what it builds is the public build", async () => {
  const serve = edge();
  const res = await serve(new Request(req(), { headers: { cookie: "session" } }));
  expect(res.headers.get("cache-control")).toBe("no-store");
  const anonymous = await serve(req());
  expect(anonymous.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect(await anonymous.text()).toBe(await res.text());
});


test("canonical pagination links cannot leak another caller's ignored query parameters", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 3, records: many });
  const serve = edge();
  const first = await serve(req("?kinds=loot&limit=01&tracking=caller-a"));
  const second = await serve(req("?offset=0&limit=1&kinds=loot&tracking=caller-b"));
  expect(second.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  const body = await first.json();
  expect(body.next).toBe("https://everloot.app/api/corpus/public?kinds=loot&limit=1&offset=1");
  expect(await second.json()).toEqual(body);
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
});


test("guard on: repeated anonymous queries reuse the corpus but spend quota each time", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  store.loadCorpus.mockResolvedValue({ uploads: 3, records: many });
  const serve = edge();
  const first = await serve(req("?kinds=loot&limit=5000"));
  const second = await serve(req("?kinds=loot&limit=500"));
  const body = await first.json();
  expect(body.records).toHaveLength(ANON_PAGE);
  expect(await second.json()).toEqual(body);
  expect(second.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect(second.headers.get("cache-control")).toBe("no-store");
  expect(second.headers.get("cdn-cache-control")).toBe("private, no-store");
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  expect(store.api).toHaveBeenCalledTimes(2);
});

test("a new deploy or pseudonym secret never serves the old stored answer", async () => {
  const serve = edge();
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "first");
  vi.stubEnv("EVERLOOT_CHARACTER_KEY", "a".repeat(32));
  const first = await (await serve(req())).json();
  vi.stubEnv("EVERLOOT_CHARACTER_KEY", "b".repeat(32));
  const second = await (await serve(req())).json();
  expect(second.records[0].installId).not.toBe(first.records[0].installId);
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "second");
  await serve(req());
  expect(store.loadCorpus).toHaveBeenCalledTimes(3);
});

// #1919: pages built once per corpus state.
const big = Array.from({ length: 4500 }, (_, i) => ({ ...base, installId: `install-${i % 7}`, eventId: `b:${i}`, kind: "loot", sourceNpcId: i, items: [{ itemId: i, count: 1 }] }));
const pages = ["", "?kinds=loot", "?offset=0&limit=1", "?offset=1990&limit=20", "?offset=3999&limit=2", "?offset=4490&limit=50", "?offset=9000&limit=5", "?kinds=gold_snapshot,loot&offset=2000&limit=7"];

test("a page read from the build is byte-for-byte the page the corpus read writes", async () => {
  vi.stubEnv("EVERLOOT_CHARACTER_KEY", "k".repeat(32));
  store.loadCorpus.mockResolvedValue({ uploads: 9, records: [gold, ...big, scan], dataAsOf: "2026-12-01T00:00:00.000Z" });
  const fresh: string[] = [];
  for (const query of pages) fresh.push(await (await GET(req(query))).text());
  const serve = edge();
  for (const query of pages) await serve(req(query));
  for (const [i, query] of pages.entries()) {
    const res = await serve(req(query));
    expect(res.headers.get("x-everloot-corpus-cache"), query).toBe("HIT");
    expect(await res.text(), query).toBe(fresh[i]);
  }
});

test("a deep page after the build reads neither the corpus nor more than its own chunks", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 9, records: big });
  const serve = edge();
  await serve(req("?offset=0&limit=1"));
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  const match = vi.spyOn((globalThis as unknown as { caches: { default: { match: (k: Request) => Promise<Response | undefined> } } }).caches.default, "match");
  const body = await (await serve(req("?offset=4400&limit=50"))).json();
  expect(body.records.map((r: { eventId: string }) => r.eventId)).toEqual(big.slice(4400, 4450).map((r) => r.eventId));
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  expect(match.mock.calls.map(([k]) => new URL(k.url).pathname.split("/").pop())).toEqual(["manifest", "2"]);
});

test("a new corpus state, a new authority mark or a past grant expiry is never answered from the older build", async () => {
  const serve = edge();
  await serve(req());
  await serve(req());
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  store.stamp.mockResolvedValue('"state-2"');
  store.tag.mockImplementation(() => '"state-2"');
  store.loadCorpus.mockResolvedValue({ uploads: 2, records: [scan] });
  expect((await (await serve(req())).json()).records).toEqual([published(scan)]);
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
  store.authorityMark.mockResolvedValue({ key: "authority-2", until: Date.now() + 60_000 });
  await serve(req());
  expect(store.loadCorpus).toHaveBeenCalledTimes(3);
  expect((await serve(req())).headers.get("x-everloot-corpus-cache")).toBe("HIT");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + 120_000);
    expect((await serve(req())).headers.get("x-everloot-corpus-cache")).toBeNull();
    expect(store.loadCorpus).toHaveBeenCalledTimes(4);
  } finally {
    vi.useRealTimers();
  }
});

test("an isolate holding an older corpus than the snapshot stamp builds nothing", async () => {
  store.tag.mockImplementation(() => '"state-0"');
  const serve = edge();
  await serve(req());
  await serve(req());
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
  expect(built()).toEqual([]);
});

test("with no stamp or no authority mark nothing is built and the corpus is read as before", async () => {
  const serve = edge();
  store.stamp.mockResolvedValue(null);
  expect((await serve(req())).status).toBe(200);
  store.stamp.mockResolvedValue('"state-1"');
  store.authorityMark.mockRejectedValue(new Error("authority unavailable"));
  expect((await serve(req())).status).toBe(200);
  expect(built()).toEqual([]);
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
});

test("a lost chunk falls back to the corpus read and rebuilds", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 9, records: big });
  const serve = edge();
  await serve(req("?offset=0&limit=1"));
  const chunk = built().find((k) => k.endsWith("/1"))!;
  entries.delete(chunk);
  const res = await serve(req("?offset=2500&limit=3"));
  expect(res.headers.get("x-everloot-corpus-cache")).toBeNull();
  expect((await res.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:2500", "b:2501", "b:2502"]);
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
  // The rebuild is a new generation: a new chunk 1 under a new name, read by the new manifest.
  expect(built().filter((k) => k.endsWith("/1") && k !== chunk)).toHaveLength(1);
  expect((await serve(req("?offset=2500&limit=3"))).headers.get("x-everloot-corpus-cache")).toBe("HIT");
});

test("a 503 or a 400 stores nothing", async () => {
  const serve = edge();
  store.loadCorpus.mockResolvedValueOnce({ uploads: 0, records: [], unreachable: true });
  expect((await serve(req())).status).toBe(503);
  expect((await serve(req("?limit=0"))).status).toBe(400);
  expect(built()).toEqual([]);
});

test("a Cache API failure falls back to the fresh public answer", async () => {
  vi.stubGlobal("caches", { default: {
    match: async () => { throw new Error("cache unavailable"); },
    put: async () => { throw new Error("cache unavailable"); },
  } });
  expect((await GET(req())).status).toBe(200);
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
});

test("records published under another authority than the request read are served but never stored", async () => {
  // A grant expired or was revoked between the mark this request read and the publication pass of its records.
  const serve = edge();
  store.markOf.mockReturnValue("authority-0");
  const first = await serve(req());
  expect((await first.json()).records).toEqual([published(gold), published(scan)]);
  expect(built()).toEqual([]);
  // The next call reads again, and stores once its records match the mark it read.
  store.markOf.mockReturnValue("authority-1");
  await serve(req());
  expect(built().some((k) => k.endsWith("/manifest"))).toBe(true);
  expect((await serve(req())).headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect(store.loadCorpus).toHaveBeenCalledTimes(2);
});

test("a build whose write lands after its grant expired is never read", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const serve = edge();
    store.authorityMark.mockResolvedValue({ key: "authority-1", until: Date.now() + 1_000 });
    store.loadCorpus.mockImplementation(async () => { vi.setSystemTime(Date.now() + 5_000); return { uploads: 1, records: [gold, scan] }; });
    await serve(req());
    expect(built().some((k) => k.endsWith("/manifest"))).toBe(true);
    store.authorityMark.mockResolvedValue({ key: "authority-2", until: null });
    store.loadCorpus.mockResolvedValue({ uploads: 1, records: [scan] });
    const after = await serve(req());
    expect(after.headers.get("x-everloot-corpus-cache")).toBeNull();
    expect((await after.json()).records).toEqual([published(scan)]);
  } finally {
    vi.useRealTimers();
  }
});

test("concurrent cold pages of one key read the corpus once and store one build", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 9, records: big });
  const serve = edge();
  const [a, b, c] = await Promise.all([serve(req("?offset=0&limit=3")), serve(req("?offset=2500&limit=3")), serve(req("?offset=4499&limit=3"))]);
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  expect((await a.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:0", "b:1", "b:2"]);
  expect((await b.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:2500", "b:2501", "b:2502"]);
  expect((await c.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:4499"]);
  expect(built().filter((k) => k.endsWith("/manifest"))).toHaveLength(1);
  expect(built().filter((k) => /\/[a-f0-9]{16}\/\d+$/.test(k))).toHaveLength(3);
});

test("pages that arrive during a slow healthy build wait for it instead of each reading the corpus", async () => {
  // The first read takes longer than the old 3-second wait (an uncached read is about 4 seconds of CPU, #1919).
  store.loadCorpus.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    return { uploads: 9, records: big };
  });
  const serve = edge();
  const first = serve(req("?offset=0&limit=3"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  const [a, b, c] = await Promise.all([first, serve(req("?offset=2500&limit=3")), serve(req("?offset=4499&limit=3"))]);
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  expect((await a.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:0", "b:1", "b:2"]);
  expect(b.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect((await b.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:2500", "b:2501", "b:2502"]);
  expect(c.headers.get("x-everloot-corpus-cache")).toBe("HIT");
  expect((await c.json()).records.map((r: { eventId: string }) => r.eventId)).toEqual(["b:4499"]);
}, 15_000);

test("a page whose build is still claimed after the whole wait is answered busy, not with a corpus read", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
  try {
    let finish: () => void = () => {};
    store.loadCorpus.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ uploads: 9, records: big }); }));
    const serve = edge();
    const first = serve(req("?offset=0&limit=3"));
    await vi.advanceTimersByTimeAsync(10);
    const second = serve(req("?offset=2500&limit=3"));
    await vi.advanceTimersByTimeAsync(WAIT_MS + 1_000);
    const busy = await second;
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("5");
    expect(busy.headers.get("cache-control")).toBe("no-store");
    expect(store.loadCorpus).toHaveBeenCalledTimes(1);
    finish();
    expect((await first).status).toBe(200);
  } finally {
    vi.useRealTimers();
  }
});

test("a corpus too large to store is served from the corpus and nothing is stored", async () => {
  const huge = Array.from({ length: CHUNK_RECORDS * MAX_CHUNKS + 1 }, (_, i) => ({ kind: "loot", eventId: `h:${i}` }));
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: huge });
  const serve = edge();
  const body = await (await serve(req("?offset=5&limit=2"))).json();
  expect(body.records.map((r: { eventId: string }) => r.eventId)).toEqual(["h:5", "h:6"]);
  expect(body.total).toBe(huge.length);
  expect(built()).toEqual([]);
});

test("through the Worker wrapper every call is admitted and a revoke or opt-out changes the next answer", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  edge();
  const outer = new Map<string, Response>();
  const shared = { match: async (k: Request) => outer.get(k.url)?.clone(), put: async (k: Request, v: Response) => { outer.set(k.url, v); } };
  const waits: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { waits.push(p); } };
  const versions = { template: "t1", data: "d1", knowledge: "k1", addon: "a1" };
  const call = async () => {
    const res = await cachedResponse(req("?kinds=gold_snapshot,auction_scan"), versions, GET, shared, ctx);
    await Promise.all(waits);
    return res;
  };
  const first = await (await call()).json();
  expect(first.records).toEqual([published(gold), published(scan)]);
  expect((await call()).headers.get("x-everloot-corpus-cache")).toBe("HIT");
  // The owner of the gold row revokes its grant or opts out: a new mark, and the corpus no longer holds the row.
  store.authorityMark.mockResolvedValue({ key: "authority-2", until: null });
  store.loadCorpus.mockResolvedValue({ uploads: 1, records: [scan] });
  const after = await call();
  expect(after.headers.get("x-everloot-edge-cache")).toBeNull();
  expect((await after.json()).records).toEqual([published(scan)]);
  expect(store.api).toHaveBeenCalledTimes(3);
  expect(outer.size).toBe(0);
  // Out of quota: the wrapper answers nothing on its own; the route's 429 comes back.
  store.api.mockResolvedValue({ allowed: false, retryAfter: 60 });
  expect((await call()).status).toBe(429);
});
