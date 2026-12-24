vi.mock("@/lib/auction-report-store", () => ({ writeAuctionReports: vi.fn().mockResolvedValue({ written: false }) }));
vi.mock("@/lib/market-boards", () => ({ writeMarketBoards: vi.fn().mockResolvedValue({ written: false }) }));
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
const store = vi.hoisted(() => ({ loadCorpus: vi.fn(), snapshotWork: vi.fn(), readGeneration: vi.fn(), writeCronRun: vi.fn(), writeSnapshot: vi.fn(), writeMarket: vi.fn(), writeCompletion: vi.fn(), writeCensus: vi.fn(), prune: vi.fn(), forgetReads: vi.fn(), forgetPublished: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({ uploadStore: { loadCorpus: store.loadCorpus, snapshotWork: store.snapshotWork, readGeneration: store.readGeneration, writeCronRun: store.writeCronRun, writeSnapshot: store.writeSnapshot, writeMarket: store.writeMarket, writeCompletion: store.writeCompletion, writeCensus: store.writeCensus, forgetReads: store.forgetReads },
  sharingStore: { loadState: async () => ({ grants: [], suppressions: [] }), forgetPublished: store.forgetPublished },
}));
vi.mock("@/lib/intake-quota", () => ({ intakeQuota: { prune: store.prune } }));
const keys = vi.hoisted(() => ({ pruneKeys: vi.fn() }));
vi.mock("@/lib/api-keys", () => ({ pruneKeys: keys.pruneKeys }));
const players = vi.hoisted(() => ({ prune: vi.fn() }));
vi.mock("@/lib/player-store", () => ({ playerStore: () => ({ prune: players.prune }) }));
const pulls = vi.hoisted(() => ({ store: null as unknown as import("@/lib/pull-store").PullStore }));
vi.mock("@/lib/pull-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/pull-store")>()), pullStore: () => pulls.store }));
const coverage = vi.hoisted(() => ({ writeCoverage: vi.fn() }));
vi.mock("@/lib/coverage-store", () => ({ writeCoverage: coverage.writeCoverage }));
const settled = vi.hoisted(() => ({ writeSettled: vi.fn(), week: vi.fn(() => "2026-W43") }));
vi.mock("@/lib/settled-store", () => ({ writeSettled: settled.writeSettled, currentSettledWeek: settled.week }));
const view = vi.hoisted(() => ({ writeItemView: vi.fn(), buildItemView: vi.fn() }));
vi.mock("@/lib/item-view-store", () => view);
const aggregates = vi.hoisted(() => ({ writeAggregates: vi.fn(), anonymousAggregates: vi.fn() }));
vi.mock("@/lib/aggregate-store", () => aggregates);
const searchNames = vi.hoisted(() => ({ writeSearchNames: vi.fn() }));
vi.mock("@/lib/search-names-store", () => searchNames);
const farmAreas = vi.hoisted(() => ({ writeFarmAreas: vi.fn() }));
vi.mock("@/lib/farm-areas-store", () => farmAreas);
const instanceFacts = vi.hoisted(() => ({ writeInstanceFacts: vi.fn() }));
vi.mock("@/lib/instance-facts-store", () => instanceFacts);
const npcFactsStore = vi.hoisted(() => ({ writeNpcFacts: vi.fn(), loadStoredNpcFacts: vi.fn(async () => null) }));
vi.mock("@/lib/npc-facts-store", () => npcFactsStore);
const rankingWeeksStore = vi.hoisted(() => ({ writeRankingWeeks: vi.fn() }));
vi.mock("@/lib/ranking-weeks-store", () => rankingWeeksStore);
const censusViewStore = vi.hoisted(() => ({ writeCensusView: vi.fn() }));
vi.mock("@/lib/census-view-store", () => censusViewStore);
const auctions = vi.hoisted(() => ({ writeAuctionHistory: vi.fn(), buildAuctionHistory: vi.fn() }));
vi.mock("@/lib/auction-history-store", () => auctions);
const professions = vi.hoisted(() => ({ writeProfessions: vi.fn(), buildProfessions: vi.fn() }));
vi.mock("@/lib/profession-store", () => professions);
const mapPins = vi.hoisted(() => ({ writeMapPins: vi.fn(), buildMapPins: vi.fn() }));
vi.mock("@/lib/map-pins-store", () => mapPins);
const mapCells = vi.hoisted(() => ({ writeMapCells: vi.fn(), buildMapCellsFile: vi.fn() }));
vi.mock("@/lib/map-cells-store", () => mapCells);
const creatureHeat = vi.hoisted(() => ({ writeCreatureHeat: vi.fn(), buildCreatureHeat: vi.fn() }));
vi.mock("@/lib/creature-heat-store", () => creatureHeat);
const agreedMounts = vi.hoisted(() => ({ writeAgreedMounts: vi.fn(), buildAgreedMounts: vi.fn() }));
vi.mock("@/lib/agreed-mounts-store", () => agreedMounts);
const activity = vi.hoisted(() => ({ writeDatabaseActivity: vi.fn(), buildDatabaseActivity: vi.fn() }));
vi.mock("@/lib/database-activity-store", () => ({ writeDatabaseActivity: activity.writeDatabaseActivity }));
vi.mock("@/lib/database-activity", () => ({ buildDatabaseActivity: activity.buildDatabaseActivity }));
const guilds = vi.hoisted(() => ({ writeGuildLadder: vi.fn() }));
vi.mock("@/lib/guild-ladder-store", () => guilds);
const dispatch = vi.hoisted(() => ({ dispatchStoredViews: vi.fn(), dispatchSiteHealth: vi.fn() }));
vi.mock("@/lib/stored-views-dispatch", () => dispatch);
const rebuilds = vi.hoisted(() => ({ requestRebuild: vi.fn() }));
vi.mock("@/lib/rebuild-request", () => ({ ...rebuilds, readRebuildRequest: vi.fn(), moveRebuildRequest: vi.fn() }));
const health = vi.hoisted(() => ({ viewsHealth: vi.fn() }));
vi.mock("@/lib/stored-views-status", () => health);
import { GET } from "./route";
import { writeAuctionReports } from "@/lib/auction-report-store";
import { writeMarketBoards } from "@/lib/market-boards";
/** The set of files the site serves: every fold of one run reads and writes this one. */
const gen = { folder: null, publishedAt: null };
beforeEach(() => {
  store.readGeneration.mockReset().mockResolvedValue(gen);
  store.loadCorpus.mockReset();
  guilds.writeGuildLadder.mockReset().mockResolvedValue({ written: false });
  searchNames.writeSearchNames.mockReset().mockResolvedValue({ written: false });
  farmAreas.writeFarmAreas.mockReset().mockResolvedValue({ written: false });
  instanceFacts.writeInstanceFacts.mockReset().mockResolvedValue({ written: false });
  npcFactsStore.writeNpcFacts.mockReset().mockResolvedValue({ written: false });
  rankingWeeksStore.writeRankingWeeks.mockReset().mockResolvedValue({ written: false });
  censusViewStore.writeCensusView.mockReset().mockResolvedValue({ written: false });
  activity.writeDatabaseActivity.mockReset().mockResolvedValue({ written: false });
  professions.writeProfessions.mockReset().mockResolvedValue({ written: false });
  mapPins.writeMapPins.mockReset().mockResolvedValue({ written: false });
  mapCells.writeMapCells.mockReset().mockResolvedValue({ written: false });
  vi.stubEnv("CRON_SECRET", "synthetic-cron-key");
  store.snapshotWork.mockReset().mockResolvedValue({ idle: false, retryRollups: false });
  store.writeCronRun.mockReset().mockResolvedValue(true);
  store.writeSnapshot.mockReset().mockResolvedValue({ uploads: 0 });
  store.writeMarket.mockReset().mockResolvedValue({ added: 0, scans: 0 });
  store.writeCompletion.mockReset().mockResolvedValue({ added: 0, remaining: 0, trimmed: 0, rebuilding: false });
  store.writeCensus.mockReset().mockResolvedValue({ added: 0, rows: 0, remaining: 0 });
  view.writeItemView.mockReset().mockResolvedValue({ written: false });
  aggregates.writeAggregates.mockReset().mockResolvedValue({ written: false });
  auctions.writeAuctionHistory.mockReset().mockResolvedValue({ written: false });
  store.prune.mockReset().mockResolvedValue(undefined);
  keys.pruneKeys.mockReset().mockResolvedValue(undefined);
  players.prune.mockReset().mockResolvedValue(undefined);
  pulls.store = { insert: vi.fn(), forget: vi.fn(), prune: vi.fn().mockResolvedValue(undefined) };
  coverage.writeCoverage.mockReset().mockResolvedValue({ written: false });
  settled.writeSettled.mockReset().mockResolvedValue({ written: false });
  dispatch.dispatchStoredViews.mockReset().mockResolvedValue("off");
  dispatch.dispatchSiteHealth.mockReset().mockResolvedValue("off");
});
const req = (auth = "Bearer synthetic-cron-key", query = "") =>
  new Request(`https://everloot.app/api/cron/snapshot${query}`, { headers: { authorization: auth } });
test("unauthorized cron cannot prune counters or rebuild", async () => {
  expect((await GET(req("wrong"))).status).toBe(401);
  expect(store.prune).not.toHaveBeenCalled();
  expect(store.writeSnapshot).not.toHaveBeenCalled();
  expect(store.writeMarket).not.toHaveBeenCalled();
});
test("authorized cron prunes stale counters after snapshot success", async () => {
  expect((await GET(req())).status).toBe(200);
  expect(store.prune).toHaveBeenCalledOnce();
});

test("an idle run skips corpus and completion, day-gates market, and heartbeats", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  expect((await GET(req())).status).toBe(200);
  expect(store.writeSnapshot).not.toHaveBeenCalled();
  expect(store.writeCompletion).not.toHaveBeenCalled();
  expect(store.writeMarket).toHaveBeenCalledWith({ idle: true, gen });
  expect(store.writeCronRun).toHaveBeenCalledWith(false, "2026-10-01", "2026-W43", gen);
  expect(store.prune).toHaveBeenCalledOnce();
});

test("the coverage step runs on every run, dated by the snapshot; the writer decides from its stamp whether an idle run writes", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, coverage: { written: false } });
  expect(coverage.writeCoverage).toHaveBeenCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-10-01" });
  store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: null });
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  coverage.writeCoverage.mockResolvedValue({ written: true });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, coverage: { written: true } });
  expect(coverage.writeCoverage).toHaveBeenCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z" });
  expect(store.writeCronRun).toHaveBeenLastCalledWith(false, "2026-10-02T00:00:00.000Z", null, gen);
});

test("a coverage failure is logged and the run, its heartbeat included, still succeeds", async () => {
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 1, dataAsOf: "2026-10-02T00:00:00.000Z" });
  coverage.writeCoverage.mockRejectedValue(new Error("r2 down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, coverage: null });
  expect(store.writeCronRun).toHaveBeenCalledOnce();
});

test("idle does not strand rollups left behind by failure or a bounded completion batch", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: true, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  store.writeCompletion.mockResolvedValue({ added: 1, remaining: 2, trimmed: 0, rebuilding: false });
  expect((await GET(req())).status).toBe(200);
  expect(store.writeSnapshot).not.toHaveBeenCalled();
  expect(store.writeMarket).toHaveBeenCalledWith({ rebuild: false, gen });
  expect(store.writeCompletion).toHaveBeenCalledOnce();
  expect(store.writeCronRun).toHaveBeenCalledWith(true, "2026-10-01", "2026-W43", gen);
});

test("a market backlog marks the run pending, so an idle next run still folds it", async () => {
  store.writeMarket.mockResolvedValue({ added: 1500, scans: 1500, remaining: 40, dropped: 0, trimmedDays: 0 });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, market: { remaining: 40 } });
  expect(store.writeCronRun).toHaveBeenCalledWith(true, undefined, null, gen);
});

test("an explicit rebuild bypasses idle and a failed run never advances the heartbeat", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false });
  store.writeMarket.mockRejectedValue(new Error("down"));
  expect((await GET(req(undefined, "?rebuild=1"))).status).toBe(500);
  expect(store.writeSnapshot).toHaveBeenCalledWith({ rebuild: true, gen });
  expect(store.writeCronRun).not.toHaveBeenCalled();
});
test("quota cleanup failure is reported so stale storage cannot silently grow", async () => {
  store.prune.mockRejectedValue(new Error("quota database down"));
  expect((await GET(req())).status).toBe(500);
});
test("the market rollup runs with the snapshot and rebuilds with it", async () => {
  store.writeMarket.mockResolvedValue({ added: 2, scans: 5 });
  const body = await (await GET(req(undefined, "?rebuild=1"))).json();
  expect(body).toMatchObject({ ok: true, market: { added: 2, scans: 5 } });
  expect(store.writeMarket).toHaveBeenCalledWith({ rebuild: true, gen });
});
test("the completion rollup runs after the market, rebuilds with it, and a failure is reported", async () => {
  store.writeCompletion.mockResolvedValue({ added: 3, remaining: 7, trimmed: 0, rebuilding: true });
  const body = await (await GET(req(undefined, "?rebuild=1"))).json();
  expect(body).toMatchObject({ ok: true, completion: { added: 3, remaining: 7, rebuilding: true } });
  expect(store.writeCompletion).toHaveBeenCalledWith({ rebuild: true, gen, authority: expect.any(Function) });
  store.writeCompletion.mockRejectedValue(new Error("completion down"));
  const res = await GET(req());
  expect(res.status).toBe(500);
  expect(await res.json()).toMatchObject({ ok: false, error: "completion rollup failed" });
});
test("a market failure is reported but does not block the corpus snapshot or cleanup", async () => {
  // Cleanup runs before the market step, so a market that times out cannot starve it.
  const order: string[] = [];
  store.prune.mockImplementation(async () => { order.push("prune"); });
  store.writeMarket.mockImplementation(async () => { order.push("market"); throw new Error("market down"); });
  const res = await GET(req());
  expect(order).toEqual(["prune", "market"]);
  expect(res.status).toBe(500);
  expect(store.writeSnapshot).toHaveBeenCalledOnce();
  expect(store.prune).toHaveBeenCalledOnce();
  expect(await res.json()).toMatchObject({ ok: false, error: "market rollup failed" });
});

test("a corpus failure still folds the market and completion, is reported, and never advances the heartbeat", async () => {
  // The corpus snapshot grows with every record; the rollups have their own watermarks and must not wait on it.
  const order: string[] = [];
  store.writeSnapshot.mockImplementation(async () => { order.push("snapshot"); throw new Error("snapshot too big"); });
  store.prune.mockImplementation(async () => { order.push("prune"); });
  store.writeMarket.mockImplementation(async () => { order.push("market"); return { added: 3, scans: 7 }; });
  store.writeCompletion.mockImplementation(async () => { order.push("completion"); return { added: 1, remaining: 0, trimmed: 0, rebuilding: false }; });
  const res = await GET(req());
  expect(order).toEqual(["prune", "snapshot", "market", "completion"]);
  expect(res.status).toBe(500);
  expect(await res.json()).toMatchObject({ ok: false, error: "snapshot failed", market: { added: 3, scans: 7 }, completion: { added: 1 } });
  expect(store.writeMarket).toHaveBeenCalledWith({ rebuild: false, gen });
  expect(coverage.writeCoverage).not.toHaveBeenCalled();
  expect(settled.writeSettled).not.toHaveBeenCalled();
  expect(store.writeCronRun).not.toHaveBeenCalled();
});

test("key retention runs only once the data guard is on, and its failure does not fail the snapshot", async () => {
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
  expect((await GET(req())).status).toBe(200);
  expect(keys.pruneKeys).not.toHaveBeenCalled();
  vi.stubEnv("EVERLOOT_DATA_GUARD", "1");
  expect((await GET(req())).status).toBe(200);
  expect(keys.pruneKeys).toHaveBeenCalledOnce();
  keys.pruneKeys.mockRejectedValue(new Error("down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await GET(req())).status).toBe(200);
  vi.stubEnv("EVERLOOT_DATA_GUARD", "");
});
test("player rows are pruned only with the player pages on, and a failure does not fail the run", async () => {
  expect((await GET(req())).status).toBe(200);
  expect(players.prune).not.toHaveBeenCalled();
  vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
  players.prune.mockRejectedValue(new Error("players down"));
  expect((await GET(req())).status).toBe(200);
  expect(players.prune).toHaveBeenCalledOnce();
  vi.unstubAllEnvs();
});

test("pull summaries are pruned with their collection switch off, and a database without their tables is no error", async () => {
  vi.stubEnv("EVERLOOT_PULL_SUMMARIES", "");
  expect((await GET(req())).status).toBe(200);
  expect(pulls.store.prune).toHaveBeenCalledOnce();
  // Before the migration: PostgREST has no prune_pull_summaries and answers PGRST202.
  const { createCloudPullStore } = await vi.importActual<typeof import("@/lib/pull-store")>("@/lib/pull-store");
  const doFetch = vi.fn(async () => new Response(JSON.stringify({ code: "PGRST202" }), { status: 404 }));
  pulls.store = createCloudPullStore("https://db.example", "key", doFetch as unknown as typeof fetch);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await GET(req())).status).toBe(200);
  expect(doFetch).toHaveBeenCalledOnce();
  expect(logged).not.toHaveBeenCalled();
  // A store that fails for another reason is logged and the run still succeeds.
  pulls.store = { insert: vi.fn(), forget: vi.fn(), prune: vi.fn().mockRejectedValue(new Error("pulls down")) };
  expect((await GET(req())).status).toBe(200);
  expect(logged).toHaveBeenCalledWith("pull retention failed", expect.any(Error));
  logged.mockRestore();
  vi.unstubAllEnvs();
});

test("the settled list is asked on every run after the heartbeat, with the snapshot and the week, from the views' corpus; a failure does not fail the run", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W42" });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, settled: { written: false } });
  // An idle run asks too: the writer rewrites it when the snapshot or the week changed (a new week rotates the spot check).
  expect(settled.writeSettled).toHaveBeenCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-10-01", week: "2026-W43" }, { corpus: expect.any(Function) });
  // The heartbeat keeps the week it carried.
  expect(store.writeCronRun).toHaveBeenCalledWith(false, "2026-10-01", "2026-W42", gen);
  store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: null });
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  const corpus = { uploads: 9, records: [], dataAsOf: "2026-10-02T00:00:00.000Z" };
  store.loadCorpus.mockResolvedValue(corpus);
  view.writeItemView.mockImplementation(async (_o: unknown, deps: { build: () => Promise<unknown> }) => { await deps.build(); return { written: true }; });
  settled.writeSettled.mockImplementation(async (_o: unknown, deps: { corpus: () => Promise<unknown> }) => ({ written: (await deps.corpus()) === corpus, facts: 3, week: "2026-W43" }));
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, settled: { written: true, facts: 3 } });
  expect(settled.writeSettled).toHaveBeenLastCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z", week: "2026-W43" }, expect.anything());
  // One corpus read serves the settled list and the views.
  expect(store.loadCorpus).toHaveBeenCalledOnce();
  settled.writeSettled.mockRejectedValue(new Error("r2 down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, settled: null });
  expect(store.writeCronRun).toHaveBeenCalledTimes(3);
});

test("the census snapshot folds on every run with uploads, skips on an idle one, and leftovers keep the run pending", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  await GET(req());
  expect(store.writeCensus).toHaveBeenLastCalledWith({ idle: true, gen });
  store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 3, dataAsOf: "2026-10-02T00:00:00.000Z" });
  store.writeCensus.mockResolvedValue({ added: 3, rows: 40, remaining: 5 });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, census: { added: 3, rows: 40, remaining: 5 } });
  expect(store.writeCensus).toHaveBeenLastCalledWith({ rebuild: false, gen });
  expect(store.writeCronRun).toHaveBeenLastCalledWith(true, "2026-10-02T00:00:00.000Z", "2026-W43", gen);
  await GET(req("Bearer synthetic-cron-key", "?rebuild=1"));
  expect(store.writeCensus).toHaveBeenLastCalledWith({ rebuild: true, gen });
});

test("the item view is written after the snapshot with what that run added; a census or view failure is logged and the run succeeds", async () => {
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  view.writeItemView.mockResolvedValue({ written: true, items: 12 });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, itemView: { written: true, items: 12 } });
  expect(view.writeItemView).toHaveBeenCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z" }, expect.anything());
  vi.spyOn(console, "error").mockImplementation(() => {});
  store.writeCensus.mockRejectedValue(new Error("r2 down"));
  view.writeItemView.mockRejectedValue(new Error("r2 down"));
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, census: null, itemView: null });
});

test("the stored aggregates are written after the item view with what that run added; a failure is logged and the run succeeds", async () => {
  const order: string[] = [];
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  view.writeItemView.mockImplementation(async () => { order.push("itemView"); return { written: true, items: 12 }; });
  aggregates.writeAggregates.mockImplementation(async () => { order.push("aggregates"); return { written: true, bytes: 4096 }; });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, itemView: { written: true }, aggregates: { written: true, bytes: 4096 } });
  expect(order).toEqual(["itemView", "aggregates"]);
  expect(aggregates.writeAggregates).toHaveBeenCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z", keepNpcRows: false }, expect.anything());
  await GET(req("Bearer synthetic-cron-key", "?rebuild=1"));
  expect(aggregates.writeAggregates).toHaveBeenLastCalledWith(expect.objectContaining({ rebuild: true }), expect.anything());
  vi.spyOn(console, "error").mockImplementation(() => {});
  aggregates.writeAggregates.mockRejectedValue(new Error("r2 down"));
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, aggregates: null });
  expect(store.writeCronRun).toHaveBeenCalled();
});

test("the search names file is written after the aggregates from the same set, with what that run added; a failure is logged and the run succeeds", async () => {
  const order: string[] = [];
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  store.loadCorpus.mockResolvedValue({ uploads: 9, records: [], dataAsOf: "2026-10-02T00:00:00.000Z" });
  const set = { key: "set" };
  aggregates.anonymousAggregates.mockReturnValue(set);
  const built: unknown[] = [];
  aggregates.writeAggregates.mockImplementation(async (_o: unknown, deps: { build: () => Promise<unknown> }) => { order.push("aggregates"); built.push(await deps.build()); return { written: true }; });
  searchNames.writeSearchNames.mockImplementation(async (_o: unknown, deps: { build: () => Promise<unknown> }) => { order.push("searchNames"); built.push(await deps.build()); return { written: true, bytes: 2048 }; });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, aggregates: { written: true }, searchNames: { written: true, bytes: 2048 } });
  expect(order).toEqual(["aggregates", "searchNames"]);
  expect(searchNames.writeSearchNames).toHaveBeenCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z" }, expect.anything());
  // One set serves both files: the corpus is read and the set worked out once per run.
  expect(built).toEqual([set, set]);
  expect(aggregates.anonymousAggregates).toHaveBeenCalledTimes(1);
  vi.spyOn(console, "error").mockImplementation(() => {});
  searchNames.writeSearchNames.mockRejectedValue(new Error("r2 down"));
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, searchNames: null });
  expect(store.writeCronRun).toHaveBeenCalled();
});

test("an idle run still asks for the stored aggregates, so a missing file is written", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  await GET(req());
  // The names file never makes an idle run build the set for itself: it waits for a run that builds it anyway.
  expect(searchNames.writeSearchNames).not.toHaveBeenCalled();
  expect(aggregates.writeAggregates).toHaveBeenCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-10-01", keepNpcRows: false }, expect.anything());
});

test("the NPC facts are written before the aggregates from the same set; when they fail, the aggregates keep the sightings", async () => {
  const order: string[] = [];
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  store.loadCorpus.mockResolvedValue({ uploads: 9, records: [], dataAsOf: "2026-10-02T00:00:00.000Z" });
  const set = { key: "set" };
  aggregates.anonymousAggregates.mockReturnValue(set);
  const built: unknown[] = [];
  npcFactsStore.writeNpcFacts.mockImplementation(async (_o: unknown, deps: { build: () => Promise<unknown> }) => { order.push("npcFacts"); built.push(await deps.build()); return { written: true, npcs: 3, bytes: 512 }; });
  aggregates.writeAggregates.mockImplementation(async (_o: unknown, deps: { build: () => Promise<unknown> }) => { order.push("aggregates"); built.push(await deps.build()); return { written: true }; });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, npcFacts: { written: true, npcs: 3 }, aggregates: { written: true } });
  expect(order).toEqual(["npcFacts", "aggregates"]);
  expect(npcFactsStore.writeNpcFacts).toHaveBeenCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z" }, expect.anything());
  expect(built).toEqual([set, set]);
  expect(aggregates.anonymousAggregates).toHaveBeenCalledTimes(1);
  vi.spyOn(console, "error").mockImplementation(() => {});
  npcFactsStore.writeNpcFacts.mockRejectedValue(new Error("r2 down"));
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, npcFacts: null, aggregates: { written: true } });
  expect(aggregates.writeAggregates).toHaveBeenLastCalledWith(expect.objectContaining({ keepNpcRows: true }), expect.anything());
});

test("the stored auction history is written after the snapshot with what that run added; a failure is logged and the run succeeds", async () => {
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  auctions.writeAuctionHistory.mockResolvedValue({ written: true, items: 7 });
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, auctionHistory: { written: true, items: 7 } });
  expect(auctions.writeAuctionHistory).toHaveBeenCalledWith({ added: 2, rebuild: false, dataAsOf: "2026-10-02T00:00:00.000Z" }, expect.anything());
  await GET(req("Bearer synthetic-cron-key", "?rebuild=1"));
  expect(auctions.writeAuctionHistory).toHaveBeenLastCalledWith(expect.objectContaining({ rebuild: true }), expect.anything());
  // An idle run still asks with the snapshot's time, so a missing file or one built from an older snapshot is written.
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-10-01", settledWeek: "2026-W43" });
  await GET(req());
  expect(auctions.writeAuctionHistory).toHaveBeenLastCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-10-01" }, expect.anything());
  vi.spyOn(console, "error").mockImplementation(() => {});
  auctions.writeAuctionHistory.mockRejectedValue(new Error("r2 down"));
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, auctionHistory: null });
  expect(store.writeCronRun).toHaveBeenCalled();
});

test("profession and map views follow aggregates, including idle runs and rebuilds; failures are logged", async () => {
  for (const rebuild of [false, true]) {
    store.writeSnapshot.mockResolvedValue({ uploads: 3, added: 2, dataAsOf: "2026-11-09" });
    await GET(req("Bearer synthetic-cron-key", rebuild ? "?rebuild=1" : ""));
    for (const write of [professions.writeProfessions, mapPins.writeMapPins, mapCells.writeMapCells]) {
      expect(write).toHaveBeenLastCalledWith({ added: 2, rebuild, dataAsOf: "2026-11-09" }, expect.anything());
      expect(write.mock.invocationCallOrder.at(-1)).toBeGreaterThan(aggregates.writeAggregates.mock.invocationCallOrder.at(-1)!);
    }
  }
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-11-09" });
  await GET(req());
  expect(professions.writeProfessions).toHaveBeenLastCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-11-09" }, expect.anything());
  vi.spyOn(console, "error").mockImplementation(() => {});
  professions.writeProfessions.mockRejectedValue(new Error("offline"));
  mapPins.writeMapPins.mockRejectedValue(new Error("offline"));
  mapCells.writeMapCells.mockRejectedValue(new Error("offline"));
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, professions: null, mapPins: null, mapCells: null });
});

test("the stored views share one corpus read per run, and an idle run reads none", async () => {
  const corpus = { uploads: 9, records: [{ kind: "item_seen" }], dataAsOf: "2026-10-02T00:00:00.000Z" };
  store.loadCorpus.mockResolvedValue(corpus);
  store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-10-02T00:00:00.000Z" });
  const writers = [view.writeItemView, aggregates.writeAggregates, auctions.writeAuctionHistory, professions.writeProfessions, mapPins.writeMapPins, mapCells.writeMapCells];
  for (const write of writers) write.mockImplementation(async (_opts: unknown, deps: { build: () => Promise<unknown> }) => { await deps.build(); return { written: true }; });
  const builders = [aggregates.anonymousAggregates, auctions.buildAuctionHistory, professions.buildProfessions, mapPins.buildMapPins, mapCells.buildMapCellsFile];
  expect(await (await GET(req())).json()).toMatchObject({ ok: true, itemView: { written: true }, aggregates: { written: true }, auctionHistory: { written: true }, professions: { written: true }, mapPins: { written: true }, mapCells: { written: true } });
  expect(store.loadCorpus).toHaveBeenCalledOnce();
  expect(view.buildItemView).toHaveBeenCalledWith("2026-10-02T00:00:00.000Z", expect.any(Date), corpus);
  for (const build of builders) expect(build).toHaveBeenCalledWith(corpus);
  // A run whose views are all current builds nothing, so it reads no corpus.
  for (const write of writers) write.mockResolvedValue({ written: false });
  store.loadCorpus.mockClear();
  await GET(req());
  expect(store.loadCorpus).not.toHaveBeenCalled();
  // An unreachable corpus fails each view that needs it, logged, and the run still succeeds.
  vi.spyOn(console, "error").mockImplementation(() => {});
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], unreachable: true });
  for (const write of writers) write.mockImplementation(async (_opts: unknown, deps: { build: () => Promise<unknown> }) => { await deps.build(); return { written: true }; });
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, itemView: null, aggregates: null, auctionHistory: null, professions: null, mapPins: null, mapCells: null });
  expect(store.loadCorpus).toHaveBeenCalledOnce();
});

test("database activity is isolated, has a response key and shares the lazy corpus", async () => {
  store.writeSnapshot.mockResolvedValue({ added: 1, dataAsOf: "2026-11-10T00:00:00Z" });
  const corpus = { records: [], uploads: 0 };
  store.loadCorpus.mockResolvedValue(corpus);
  activity.writeDatabaseActivity.mockImplementation(async (_opts, deps) => {
    await deps.build(null);
    await deps.build(null);
    return { written: true, entries: 0 };
  });
  expect(await (await GET(req())).json()).toMatchObject({ databaseActivity: { written: true } });
  expect(store.loadCorpus).toHaveBeenCalledOnce();
  expect(activity.buildDatabaseActivity).toHaveBeenCalledWith(corpus, expect.any(Date), null);
  activity.writeDatabaseActivity.mockRejectedValue(new Error("R2 down"));
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, databaseActivity: null });
});

test("the snapshot refreshes the guild ladder even when no new uploads arrive and isolates a failed write", async () => {
  store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-11-12", settledWeek: "2026-W43" });
  expect((await GET(req())).status).toBe(200);
  expect(guilds.writeGuildLadder).toHaveBeenCalledWith({ added: 0, rebuild: false, dataAsOf: "2026-11-12" });
  guilds.writeGuildLadder.mockRejectedValueOnce(new Error("publication unavailable"));
  expect((await GET(req())).status).toBe(200);
});

test("a run that added uploads starts the stored-views job after its heartbeat; an idle run does not; a failed start is logged and the run succeeds", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-21T06:20:00.000Z"));
  try {
    const order: string[] = [];
    store.writeCronRun.mockImplementation(async () => { order.push("heartbeat"); return true; });
    dispatch.dispatchStoredViews.mockImplementation(async () => { order.push("dispatch"); return "sent"; });
    store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-11-21T06:10:12.000Z" });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, viewsJob: "sent" });
    expect(order).toEqual(["heartbeat", "dispatch"]);
    store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-11-21T06:10:12.000Z", settledWeek: null });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, viewsJob: "off" });
    expect(dispatch.dispatchStoredViews).toHaveBeenCalledOnce();
    store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false });
    dispatch.dispatchStoredViews.mockRejectedValue(new Error("stored-views dispatch failed (401)"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, viewsJob: "failed" });
  } finally {
    vi.useRealTimers();
  }
});

test("a run that only folded a rollup, and the first run of each hour, start the stored-views job too", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    dispatch.dispatchStoredViews.mockResolvedValue("sent");
    vi.setSystemTime(new Date("2026-11-21T06:20:00.000Z"));
    store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 0, dataAsOf: "2026-11-21T06:10:12.000Z" });
    store.writeMarket.mockResolvedValueOnce({ added: 3, scans: 3, remaining: 0 });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, viewsJob: "sent" });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, viewsJob: "off" });
    store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-11-21T06:10:12.000Z", settledWeek: null });
    vi.setSystemTime(new Date("2026-11-21T07:00:04.000Z"));
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, viewsJob: "sent" });
    expect(dispatch.dispatchStoredViews).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("with the stored views on the job, a run ends at its heartbeat and builds none of them (#1354)", async () => {
  vi.stubEnv("EVERLOOT_STORED_VIEWS", "job");
  try {
    vi.mocked(writeMarketBoards).mockClear();
    vi.mocked(writeAuctionReports).mockClear();
    store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-11-21T04:10:12.000Z" });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, added: 2, storedViews: "job" });
    expect(store.writeCronRun).toHaveBeenCalledOnce();
    for (const write of [settled.writeSettled, view.writeItemView, aggregates.writeAggregates, searchNames.writeSearchNames, auctions.writeAuctionHistory,
      professions.writeProfessions, mapPins.writeMapPins, mapCells.writeMapCells, activity.writeDatabaseActivity, guilds.writeGuildLadder, coverage.writeCoverage,
      vi.mocked(writeMarketBoards), vi.mocked(writeAuctionReports)]) expect(write).not.toHaveBeenCalled();
    expect(store.loadCorpus).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

test("the heartbeat is written before the settled list, the stored views, the guild ladder, the boards, the coverage score and then the auction reports, and their memory is let go between steps (#1354)", async () => {
  const order: string[] = [];
  store.writeCronRun.mockImplementation(async () => { order.push("heartbeat"); return true; });
  settled.writeSettled.mockImplementationOnce(async () => { order.push("settled"); throw new Error("out of memory"); });
  view.writeItemView.mockImplementationOnce(async () => { order.push("item view"); throw new Error("out of memory"); });
  guilds.writeGuildLadder.mockImplementationOnce(async () => { order.push("ladder"); throw new Error("out of memory"); });
  coverage.writeCoverage.mockImplementationOnce(async () => { order.push("coverage"); throw new Error("out of memory"); });
  vi.mocked(writeMarketBoards).mockImplementationOnce(async () => { order.push("boards"); throw new Error("out of memory"); });
  vi.mocked(writeAuctionReports).mockImplementationOnce(async () => { order.push("reports"); return { written: false }; });
  store.forgetReads.mockReset();
  store.forgetPublished.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, guildLadder: null, marketBoards: null, coverage: null,
    failed: ["settled", "itemView", "guildLadder", "marketBoards", "coverage"] });
  expect(order).toEqual(["heartbeat", "settled", "item view", "ladder", "boards", "coverage", "reports"]);
  // Released after the corpus write, after the rollups, after each corpus view and around the steps after the heartbeat.
  expect(store.forgetReads.mock.calls.length).toBeGreaterThanOrEqual(11);
  expect(store.forgetPublished.mock.calls.length).toBe(store.forgetReads.mock.calls.length);
});

test("with the snapshot on the job, a run with something to fold starts the job and folds nothing itself; it still prunes", async () => {
  vi.stubEnv("EVERLOOT_SNAPSHOT", "job");
  vi.stubEnv("EVERLOOT_STORED_VIEWS", "job");
  try {
    dispatch.dispatchStoredViews.mockResolvedValue("sent");
    store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-11-22T14:10:12Z", settledWeek: null, heartbeatAt: new Date().toISOString() });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, rebuild: false, snapshotJob: "sent", viewsJob: "sent" });
    expect(store.prune).toHaveBeenCalled();
    expect(store.writeSnapshot).not.toHaveBeenCalled();
    expect(store.writeMarket).not.toHaveBeenCalled();
    expect(store.writeCronRun).not.toHaveBeenCalled();
    // A rollup still pending is something to fold too.
    store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: true, dataAsOf: "2026-11-22T14:10:12Z", settledWeek: null, heartbeatAt: new Date().toISOString() });
    expect(await (await GET(req())).json()).toMatchObject({ snapshotJob: "sent" });
    expect(store.writeMarket).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.stubEnv("CRON_SECRET", "synthetic-cron-key");
  }
});

test("with the snapshot on the job, a run with nothing to fold writes the heartbeat here, and a job GitHub will not start is folded here", async () => {
  vi.stubEnv("EVERLOOT_SNAPSHOT", "job");
  vi.stubEnv("EVERLOOT_STORED_VIEWS", "job");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T14:20:00.000Z"));
  try {
    store.snapshotWork.mockResolvedValue({ idle: true, retryRollups: false, dataAsOf: "2026-11-22T14:10:12Z", settledWeek: null });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, skipped: true, viewsJob: "off", storedViews: "job" });
    expect(store.writeCronRun).toHaveBeenCalledOnce();
    expect(dispatch.dispatchStoredViews).not.toHaveBeenCalled();
    // GitHub refuses the start: this run folds the uploads itself and does not ask GitHub a second time.
    vi.spyOn(console, "error").mockImplementation(() => {});
    dispatch.dispatchStoredViews.mockRejectedValue(new Error("stored-views dispatch failed (401)"));
    store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-11-22T14:10:12Z", settledWeek: null, heartbeatAt: "2026-11-22T14:10:30Z" });
    store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-11-22T14:20:05.000Z" });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, added: 2, viewsJob: "failed", storedViews: "job" });
    expect(store.writeSnapshot).toHaveBeenCalledOnce();
    expect(store.writeCronRun).toHaveBeenCalledTimes(2);
    expect(dispatch.dispatchStoredViews).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.stubEnv("CRON_SECRET", "synthetic-cron-key");
  }
});

describe("?rebuild=1 with the snapshot on the job", () => {
  const order: string[] = [];
  beforeEach(() => {
    vi.stubEnv("EVERLOOT_SNAPSHOT", "job");
    vi.stubEnv("EVERLOOT_STORED_VIEWS", "job");
    vi.spyOn(console, "error").mockImplementation(() => {});
    order.length = 0;
    rebuilds.requestRebuild.mockReset().mockImplementation(async () => { order.push("saved"); });
    dispatch.dispatchStoredViews.mockReset().mockImplementation(async () => { order.push("started"); return "sent"; });
    health.viewsHealth.mockReset().mockResolvedValue({ status: "ok", finishedAt: "2026-12-24T09:10:00.000Z" });
  });
  afterEach(() => {
    // Whatever GitHub answers, this Worker folds nothing itself and writes no heartbeat.
    for (const write of [store.writeSnapshot, store.writeMarket, store.writeCompletion, store.writeCensus, store.writeCronRun]) expect(write).not.toHaveBeenCalled();
    expect(store.prune).toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const rebuild = () => GET(req(undefined, "?rebuild=1"));

  test("saves the rebuild, starts the job, and says it was sent, not done", async () => {
    const res = await rebuild();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, rebuild: true, rebuildJob: "sent", viewsJob: "sent",
      message: "The rebuild was sent to the stored-views job. It is not done yet.", jobFinishedAt: "2026-12-24T09:10:00.000Z" });
    expect(order).toEqual(["saved", "started"]);
  });

  // GitHub answers a start with 204 even when the job is switched off and will be skipped.
  test.each(["missing", "behind", "unavailable"])("reports an error when GitHub takes the start but no run finished lately (%s)", async (status) => {
    health.viewsHealth.mockResolvedValue({ status, finishedAt: null });
    const res = await rebuild();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, rebuild: true, rebuildJob: "waiting", viewsJob: "sent", jobFinishedAt: null,
      error: "GitHub took the start, but the stored-views job has not finished a run lately and may be switched off; the rebuild is saved and the next job run takes it" });
    expect(order).toEqual(["saved", "started"]);
  });

  test.each<[string, () => Promise<string>, string]>([
    ["GitHub refuses the start", async () => { throw new Error("stored-views dispatch failed (401)"); }, "failed"],
    ["there is no token to start it with", async () => "off", "off"],
  ])("reports an error, not success, when %s; the request waits for the next job run", async (_name, start, viewsJob) => {
    dispatch.dispatchStoredViews.mockImplementation(start);
    const res = await rebuild();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, rebuild: true, rebuildJob: "waiting", viewsJob,
      error: "the stored-views job could not be started; the rebuild is saved and the next job run takes it" });
    expect(order).toEqual(["saved"]);
  });

  test("starts nothing when the rebuild cannot be saved", async () => {
    rebuilds.requestRebuild.mockRejectedValue(new Error("rebuild request write failed (503)"));
    const res = await rebuild();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, rebuild: true, error: "the rebuild could not be saved; nothing was started" });
    expect(dispatch.dispatchStoredViews).not.toHaveBeenCalled();
  });
});

test("with the snapshot on this Worker, ?rebuild=1 still folds everything here and saves no request", async () => {
  rebuilds.requestRebuild.mockReset();
  expect((await GET(req(undefined, "?rebuild=1"))).status).toBe(200);
  expect(store.writeSnapshot).toHaveBeenCalledExactlyOnceWith({ rebuild: true, gen });
  expect(rebuilds.requestRebuild).not.toHaveBeenCalled();
});

test("with the snapshot on the job, a heartbeat over 20 minutes old, or no token, means this run folds the uploads itself", async () => {
  vi.stubEnv("EVERLOOT_SNAPSHOT", "job");
  vi.stubEnv("EVERLOOT_STORED_VIEWS", "job");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T14:40:00.000Z"));
  try {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    dispatch.dispatchStoredViews.mockResolvedValue("sent");
    store.writeSnapshot.mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-11-22T14:40:05.000Z" });
    // Started at 14:10, the job never folded: the heartbeat is 30 minutes old. The job is started again first, once, so
    // a backlog this run cannot fold still gets folded, and then this run folds too.
    const order: string[] = [];
    dispatch.dispatchStoredViews.mockImplementation(async () => { order.push("dispatch"); return "sent"; });
    store.writeSnapshot.mockImplementation(async () => { order.push("fold"); return { uploads: 9, added: 2, dataAsOf: "2026-11-22T14:40:05.000Z" }; });
    store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-11-22T14:10:12Z", settledWeek: null, heartbeatAt: "2026-11-22T14:10:30Z" });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, added: 2, viewsJob: "sent", storedViews: "job" });
    expect(order).toEqual(["dispatch", "fold"]);
    expect(store.writeSnapshot).toHaveBeenCalledOnce();
    expect(store.writeCronRun).toHaveBeenCalledOnce();
    // A refused start is logged and this run still folds.
    vi.spyOn(console, "error").mockImplementation(() => {});
    dispatch.dispatchStoredViews.mockRejectedValueOnce(new Error("stored-views dispatch failed (401)"));
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, added: 2, viewsJob: "failed" });
    expect(store.writeSnapshot).toHaveBeenCalledTimes(2);
    dispatch.dispatchStoredViews.mockReset().mockResolvedValue("sent");
    store.writeSnapshot.mockReset().mockResolvedValue({ uploads: 9, added: 2, dataAsOf: "2026-11-22T14:40:05.000Z" });
    // No heartbeat at all reads the same way.
    store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: null, settledWeek: null, heartbeatAt: null });
    await GET(req());
    expect(store.writeSnapshot).toHaveBeenCalledTimes(1);
    expect(dispatch.dispatchStoredViews).toHaveBeenCalledOnce();
    // A fresh heartbeat but no token: nothing is sent, so this run folds.
    dispatch.dispatchStoredViews.mockResolvedValue("off");
    store.snapshotWork.mockResolvedValue({ idle: false, retryRollups: false, dataAsOf: "2026-11-22T14:30:12Z", settledWeek: null, heartbeatAt: "2026-11-22T14:30:30Z" });
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, added: 2, viewsJob: "off" });
    expect(store.writeSnapshot).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.stubEnv("CRON_SECRET", "synthetic-cron-key");
  }
});
test("the first run of each hour starts the site-health check, whatever the run does next; other runs and rebuilds do not; a refusal is logged", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-11-23T04:20:00.000Z"));
    await GET(req());
    expect(dispatch.dispatchSiteHealth).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-11-23T05:00:04.000Z"));
    await GET(req(undefined, "?rebuild=1"));
    expect(dispatch.dispatchSiteHealth).not.toHaveBeenCalled();
    expect((await GET(req())).status).toBe(200);
    expect(dispatch.dispatchSiteHealth).toHaveBeenCalledOnce();
    vi.spyOn(console, "error").mockImplementation(() => {});
    dispatch.dispatchSiteHealth.mockRejectedValueOnce(new Error("site-health.yml dispatch failed (403)"));
    expect((await GET(req())).status).toBe(200);
    expect(dispatch.dispatchSiteHealth).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});