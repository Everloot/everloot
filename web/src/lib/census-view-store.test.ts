import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeEach, expect, test, vi } from "vitest";
import { censusFromRows, type CensusView } from "@kb/census";
import { CENSUS_VIEW_KEY, CENSUS_VIEW_REVISION, forgetStoredCensusView, loadStoredCensusView, parseCensusView, writeCensusView } from "./census-view-store";
import { STAMP, stampOf } from "./stored-view-freshness";
import type { CensusRead } from "./upload-store";

const cloud = { r2AccountId: "acct", r2AccessKeyId: "synthetic-id", r2SecretAccessKey: "synthetic-secret", r2Bucket: "bucket" };
const AT = "2026-11-23T02:41:00.000Z";
const LATER = "2026-11-23T03:00:00.000Z";

/** 40 Tauren warriors and 3 druids from four installs and addresses: enough to show, with the druids too few to. */
const rows = Array.from({ length: 43 }, (_, i) => ({
  kind: i % 2 ? "census_self" : "census_seen", installId: `install-secret-${i % 4}`, eventId: `event-secret-${i}`,
  capturedAt: "2026-11-22T12:00:00.000Z", characterKey: `character-secret-${i}`, serverId: 987654, reporter: `reporter-secret-${i % 4}`,
  race: "Tauren", class: i < 40 ? "WARRIOR" : "DRUID", level: 20 + (i % 30), faction: "Horde",
  ...(i % 2 ? { realm: "Realm-secret" } : { via: "target" }),
})) as unknown as CensusRead["rows"];
const census = (dataAsOf: string | null = AT): CensusRead => ({ rows, dataAsOf });
const viewAt = (asOf: string): CensusView => censusFromRows(rows, asOf);
const fileOf = (over: object = {}) => ({ version: 1, revision: CENSUS_VIEW_REVISION, dataAsOf: AT, view: viewAt(AT), ...over });

/** One stored file, served with its stamp; a PUT replaces it unless the store refuses it. */
function bucket(initial?: { body: string; stamp: string }) {
  const state = { ...initial, puts: 0, refuse: false };
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const req = input as Request;
    expect(new URL(req.url).pathname).toBe(`/bucket/${CENSUS_VIEW_KEY}`);
    if (req.method === "PUT") {
      state.puts++;
      if (state.refuse) return new Response("down", { status: 503 });
      state.body = await req.text(); state.stamp = req.headers.get(STAMP) ?? "";
      return new Response(null);
    }
    if (state.body === undefined) return new Response("missing", { status: 404 });
    return new Response(req.method === "HEAD" ? null : state.body, { headers: { [STAMP]: state.stamp! } });
  });
  return { fetch, state };
}

beforeEach(() => forgetStoredCensusView());

test("the stored counts are what censusFromRows gives for the same rows and time, hidden ones included", async () => {
  const { fetch, state } = bucket();
  expect(await writeCensusView({ census: async () => census(), cloud, fetch })).toEqual({ written: true, bytes: expect.any(Number) });
  expect(state.stamp).toBe(stampOf(AT, CENSUS_VIEW_REVISION));
  const stored = parseCensusView(state.body!)!;
  expect(stored).toEqual({ dataAsOf: AT, view: viewAt(AT) });
  // The fixture shows a count and hides one, so the equality above covers both.
  const count = (id: string) => stored.view.windows.week.classes.find((c) => c.class === id)!.count;
  expect(stored.view.windows.week.characters).toBe(45);
  expect(count("DRUID")).toBeNull();
});

test("the file holds counts only, nothing that names a character, install, address, event, server or realm", async () => {
  const { fetch, state } = bucket();
  await writeCensusView({ census: async () => census(), cloud, fetch });
  expect(state.body).not.toMatch(/secret|987654/);
  const keys = new Set<string>();
  JSON.parse(state.body!, (key, value) => { if (key && !/^\d+$/.test(key)) keys.add(key); return value; });
  expect([...keys].sort()).toEqual(["asOf", "band", "bias", "characters", "class", "classes", "collecting", "count", "dataAsOf", "day", "faction", "factions",
    "from", "id", "installs", "label", "launch", "launched", "levels", "minCharacters", "minInstalls", "minReporters", "own", "raceClass", "race", "races",
    "revision", "roundTo", "rule", "scope", "seen", "to", "trend", "trusted", "version", "view", "week", "windows"].sort());
});

test("the job rewrites the file when the census moved on, and reads no row while it has not", async () => {
  const { fetch, state } = bucket();
  const read = vi.fn(async () => census());
  expect(await writeCensusView({ census: read, time: async () => AT, cloud, fetch })).toMatchObject({ written: true });
  expect(await writeCensusView({ census: read, time: async () => AT, cloud, fetch })).toEqual({ written: false });
  expect(read).toHaveBeenCalledOnce();
  // A time the index cannot tell is read from the rows, and a current file is still left alone.
  expect(await writeCensusView({ census: read, time: async () => null, cloud, fetch })).toEqual({ written: false });
  expect(state.puts).toBe(1);
  expect(await writeCensusView({ census: async () => census(LATER), time: async () => LATER, cloud, fetch })).toMatchObject({ written: true });
  expect(parseCensusView(state.body!)?.dataAsOf).toBe(LATER);
  // The time moved on, but the rows read are the ones already stored.
  expect(await writeCensusView({ census: async () => census(LATER), time: async () => "2026-11-23T03:10:00.000Z", cloud, fetch })).toEqual({ written: false });
});

test("a file of an older revision is rewritten though the census has not moved on", async () => {
  const { fetch, state } = bucket({ body: JSON.stringify(fileOf({ revision: "census-0" })), stamp: stampOf(AT, "census-0") });
  expect(await writeCensusView({ census: async () => census(), time: async () => AT, cloud, fetch })).toMatchObject({ written: true });
  expect(parseCensusView(state.body!)?.view).toEqual(viewAt(AT));
});

test("an unreadable census or a refused write throws and leaves the last file", async () => {
  const last = { body: JSON.stringify(fileOf()), stamp: stampOf(AT, CENSUS_VIEW_REVISION) };
  const { fetch, state } = bucket(last);
  await expect(writeCensusView({ census: async () => ({ rows: [], dataAsOf: null, unreachable: true }), time: async () => LATER, cloud, fetch })).rejects.toThrow("census unreachable");
  expect(state.puts).toBe(0);
  state.refuse = true;
  await expect(writeCensusView({ census: async () => census(LATER), time: async () => LATER, cloud, fetch })).rejects.toThrow("census counts write failed (503)");
  expect(state).toMatchObject(last);
});

test("anything but a whole file of this revision is not the file, so a damaged count never reads as hidden or zero", () => {
  const parse = (file: unknown) => parseCensusView(JSON.stringify(file));
  expect(parse(fileOf())).toEqual({ dataAsOf: AT, view: viewAt(AT) });
  // Before launch the view has no days, and that is a whole file too.
  expect(parse(fileOf({ view: viewAt("2026-10-20T00:00:00.000Z") }))?.view.launched).toBe(false);
  expect(parseCensusView("{")).toBeNull();
  for (const over of [{ version: 2 }, { revision: "census-0" }, { revision: undefined }, { dataAsOf: null }, { dataAsOf: "soon" }, { view: null }]) expect(parse(fileOf(over)), JSON.stringify(over)).toBeNull();
  const broken: Array<(v: CensusView) => void> = [
    (v) => { delete (v as Partial<CensusView>).trend; },
    (v) => { delete (v as Partial<CensusView>).trusted; },
    (v) => { delete (v as Partial<CensusView>).launched; },
    (v) => { delete (v.rule as Partial<CensusView["rule"]>).roundTo; },
    (v) => { delete (v.windows as Partial<CensusView["windows"]>).launch; },
    (v) => { v.windows.week.id = "launch"; },
    (v) => { delete (v.windows.week as Partial<CensusView["windows"]["week"]>).characters; },
    (v) => { v.windows.week.installs = null as unknown as number; },
    (v) => { delete (v.windows.week.bias as Partial<CensusView["windows"]["week"]["bias"]>).seen; },
    (v) => { v.windows.week.classes = []; },
    (v) => { delete (v.windows.launch.classes[0] as { count?: unknown }).count; },
    (v) => { v.windows.launch.levels[0].count = -5; },
    (v) => { v.windows.launch.races[0].count = "40" as unknown as number; },
    (v) => { delete (v.windows.launch.raceClass[0] as { race?: unknown }).race; },
    (v) => { v.trend[0].count = 2.5; },
    (v) => { v.launched = false; },
    (v) => { v.trend = []; },
    (v) => { v.trend.splice(3, 1); },
    (v) => { v.trend[1] = v.trend[0]; },
    // Every list, in both windows: one name missing, one twice in place of another, one twice on top, one unknown.
    ...(["week", "launch"] as const).flatMap((w) => (["factions", "races", "classes", "raceClass", "levels"] as const).flatMap((list) => {
      const of = (v: CensusView) => v.windows[w][list] as Array<Record<string, unknown>>;
      return [
        (v: CensusView) => { of(v).pop(); },
        (v: CensusView) => { of(v)[of(v).length - 1] = of(v)[0]; },
        (v: CensusView) => { of(v).push(of(v)[0]); },
        ...Object.keys(of(viewAt(AT))[0]).filter((name) => name !== "count").map((name) => (v: CensusView) => { of(v)[0][name] = "Unknown"; }),
      ];
    })),
  ];
  for (const damage of broken) {
    const view = structuredClone(viewAt(AT));
    damage(view);
    expect(parse(fileOf({ view })), damage.toString()).toBeNull();
  }
});

test("the names the file counts change only with its revision", () => {
  const { week } = censusFromRows([], AT).windows;
  const names = [week.factions, week.races, week.classes, week.raceClass, week.levels].map((list) => list.map((c) => Object.values({ ...c, count: "" }).join("/")));
  // Failing here? Raise CENSUS_VIEW_REVISION too. Without it the stored file reads as no file, and the job sees nothing to rewrite.
  expect([CENSUS_VIEW_REVISION, createHash("sha256").update(JSON.stringify(names)).digest("hex").slice(0, 16)]).toEqual(["census-1", "e6b0341503580400"]);
});

const MINUTE = 60_000;
/** The reader on its own clock, against answers given in turn; `sent` is the ETag each read sent. */
function reader() {
  const state = { at: Date.parse(LATER), answer: (): Response => new Response("missing", { status: 404 }), sent: [] as Array<string | null> };
  const fetch = vi.fn(async (input: RequestInfo | URL) => { state.sent.push((input as Request).headers.get("if-none-match")); return state.answer(); });
  return { state, fetch, read: async (later = 0) => { state.at += later; return loadStoredCensusView({ cloud, fetch, now: () => state.at }); } };
}
const good = (dataAsOf = AT) => () => new Response(JSON.stringify(fileOf({ dataAsOf, view: viewAt(dataAsOf) })), { headers: { etag: `"${dataAsOf}"` } });

test("a page reads back what the job wrote", async () => {
  const { fetch } = bucket();
  await writeCensusView({ census: async () => census(), cloud, fetch });
  expect(await loadStoredCensusView({ cloud, fetch })).toEqual({ file: { dataAsOf: AT, view: viewAt(AT) } });
});

test("the counts are kept five minutes, then asked for by ETag, and a newer file replaces them", async () => {
  const { state, fetch, read } = reader();
  state.answer = good();
  const first = await read();
  expect(first?.file?.dataAsOf).toBe(AT);
  await read(4 * MINUTE);
  expect(fetch).toHaveBeenCalledOnce();
  state.answer = () => new Response(null, { status: 304 });
  expect(await read(2 * MINUTE)).toEqual(first);
  await read(4 * MINUTE);
  expect(state.sent).toEqual([null, `"${AT}"`]);
  state.answer = good(LATER);
  expect((await read(2 * MINUTE))?.file?.dataAsOf).toBe(LATER);
});

test("while the store is down the last counts stand, and it is asked again after a minute", async () => {
  const { state, fetch, read } = reader();
  state.answer = good();
  await read();
  for (const down of [() => new Response("down", { status: 503 }), () => { throw new Error("no network"); }]) {
    state.answer = down;
    expect((await read(6 * MINUTE))?.file?.dataAsOf).toBe(AT);
  }
  state.answer = good(LATER);
  expect((await read(MINUTE))?.file?.dataAsOf).toBe(LATER);
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("no whole file of this revision reads as no counts, even after a good one, and is asked for again after a minute", async () => {
  const none = [() => new Response("missing", { status: 404 }), () => new Response("{"), () => new Response(JSON.stringify(fileOf({ revision: "census-0" })))];
  for (const answer of none) {
    forgetStoredCensusView();
    const { state, read } = reader();
    state.answer = answer;
    expect(await read()).toEqual({ file: null });
    state.answer = good();
    expect((await read(MINUTE))?.file?.dataAsOf).toBe(AT);
    state.answer = answer;
    expect(await read(6 * MINUTE)).toEqual({ file: null });
  }
});

test("a store that is down before any good read gives no counts, and no cloud settings is its own answer", async () => {
  const { state, read, fetch } = reader();
  state.answer = () => { throw new Error("no network"); };
  expect(await read()).toEqual({ file: null });
  fetch.mockClear();
  expect(await loadStoredCensusView({ cloud: null, fetch })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test.each(["headers", "body"] as const)("a store that stalls before its %s end is given up on: the last counts stand, and without any there are none", async (stall) => {
  // A real server and the real fetch, so what is tested is that the wait for the body ends too. The limit runs 50 times faster.
  const body = good()().text();
  const server = createServer(async (_, res) => {
    if (stall === "headers") return;
    res.writeHead(200, { "content-type": "application/json" });
    res.write((await body).slice(0, 100));
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => timeout(ms / 50));
  try {
    const stalled: typeof fetch = (_, init) => fetch(url, init);
    const read = (at: number, from: typeof fetch) => loadStoredCensusView({ cloud, fetch: from, now: () => at });
    const start = Date.parse(LATER);
    expect(await read(start, stalled)).toEqual({ file: null });
    expect((await read(start + MINUTE, async () => good()()))?.file?.dataAsOf).toBe(AT);
    expect((await read(start + 7 * MINUTE, stalled))?.file?.dataAsOf).toBe(AT);
    // It is asked again after a minute, not after five.
    expect((await read(start + 8 * MINUTE, async () => good(LATER)()))?.file?.dataAsOf).toBe(LATER);
    // Even at full speed a page never waits longer than ten seconds.
    expect(Math.max(...limit.mock.calls.map(([ms]) => ms))).toBeLessThanOrEqual(10_000);
  } finally {
    limit.mockRestore();
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
  }
}, 4_000);
