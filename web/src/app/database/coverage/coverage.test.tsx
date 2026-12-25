import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const links = vi.hoisted(() => [] as { href: string; prefetch?: boolean }[]);
const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus },
}));
// The pages read the stored score; the bucket holds what the cron's writer last put there (null: nothing stored).
const bucket = vi.hoisted(() => ({ body: null as string | null, cloud: { r2AccountId: "acct", r2AccessKeyId: "k", r2SecretAccessKey: "s", r2Bucket: "b" } }));
vi.mock("@/lib/coverage-summary", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/coverage-summary")>();
  return {
    ...real,
    loadCoverageForPages: () => real.loadCoverageForPages({
      cloud: bucket.cloud,
      fetch: async () => (bucket.body === null ? new Response("", { status: 404 }) : new Response(bucket.body, { status: 200 })),
    }),
  };
});
vi.mock("next/link", () => ({ default: ({ href, children, prefetch }: { href: string; children: ReactNode; prefetch?: boolean }) => { links.push({ href, prefetch }); return <a href={href}>{children}</a>; } }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));

import CoveragePage from "./page";
import ZoneCoveragePage from "./[zone]/page";
import { COVERAGE_BUILD, loadCoverageExpected } from "@/lib/coverage-compute";
import { writeCoverage } from "@/lib/coverage-store";
import { STAMP } from "@/lib/stored-view-freshness";
import { forgetCoverageSummary } from "@/lib/coverage-summary";
import { plateauDetail, plateauMeasured, plateauShare, plateauVerdict } from "./plateau";
import { cellDetail, heldFacts, needRows, scoredTypes, shareText, span } from "@/lib/coverage-view";

const sighting = (i: number, npcId: number, name: string, mapId: number) => ({
  kind: "npc_sighting", installId: `install-${i}`, eventId: `e:${i}:${npcId}`, capturedAt: "2026-10-01T00:00:00.000Z",
  npcId, name, mapId, x: 40, y: 50, positionKind: "interaction", role: "vendor",
});
const corpus = (records: unknown[]) => ({ uploads: 5, records, dataAsOf: "2026-10-20T00:00:00.000Z" });
const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const search = (q: Record<string, string>) => ({ searchParams: Promise.resolve(q) });
const westfall = [0, 1, 2].map((i) => sighting(i, 100, "Guard Orin", 1436));
const durotar = [3].map((i) => sighting(i, 200, "Unagreed Name", 1411));

beforeEach(() => { store.loadCorpus.mockReset(); bucket.body = null; forgetCoverageSummary(); });

/** Runs the cron's writer over `records` and keeps what it put; the pages then read that, never the corpus. */
async function stored(c: ReturnType<typeof corpus>) {
  store.loadCorpus.mockResolvedValue(c);
  const put = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
  await writeCoverage({ added: 1, dataAsOf: c.dataAsOf }, { cloud: { ...bucket.cloud, supabaseUrl: "https://x", supabaseServiceKey: "y" }, fetch: put });
  bucket.body = await (put.mock.calls[0]![0] as Request).text();
  store.loadCorpus.mockReset();
  forgetCoverageSummary();
}

test("the index is a search box, then one row per zone with its confirmed facts, and no column of unknown shares", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const page = await html(CoveragePage(search({})));
  expect(page).toContain('data-container="data"');
  expect(page.indexOf('type="search"') === -1 ? page.indexOf('name="q"') : page.indexOf('type="search"')).toBeLessThan(page.indexOf("<table"));
  const zones = page.slice(page.indexOf("<table"), page.indexOf("</table>"));
  for (const h of ["Zone", "Confirmed so far", "Need 1 or 2 more", "Installs"]) expect(zones).toContain(`>${h}<`);
  // Without the expected file only entrances have a total (the game files list them): the rest is said once above the table, not as a mark in every cell.
  for (const h of ["Quests", "NPCs", "Pins", "Vendors", "Drops", "Rares", "Bosses", "Treasures"]) expect(zones).not.toContain(`>${h}<`);
  expect(zones).not.toContain("[?]");
  expect(page).toContain('href="/database/coverage/1436-westfall"');
  // Westfall holds one fact set three installs agree on; Durotar's one report is confirmed by nobody else.
  expect(zones).toMatch(/[1-9]\d* of [1-9]\d* facts/);
  expect(zones).toMatch(/>0 of [1-9]\d* facts/);
  expect(page).toContain("No expected counts yet");
  expect(page).toContain("Data as of Oct 20, 2026, 00:00 UTC, from 4 installs");
  // No unagreed value, no breadcrumbs, no licence line.
  expect(page).not.toContain("Unagreed Name");
  expect(page).not.toContain('aria-label="Breadcrumb"');
  expect(page).not.toContain("CC BY-SA");
});

test("a zone expecting none of a type reads as a dash, not a share of nothing", async () => {
  const none = { expected: 0, observed: 0, denominator: 0, reported: 0, recheck: 0, confirmed: 0, settled: 0 };
  expect(shareText(none)).toBe("–");
  expect(cellDetail(none)).toBe("none expected in this zone");
  // An open-world zone's entrances without the expected file: the game files list none, so the same dash.
  expect(shareText({ ...none, expected: null })).toBe("–");
  // A count the files do not give is still [?]; a zone with reports but no expected count still shows them.
  expect(shareText({ ...none, expected: null, denominator: null })).toBe("[?] / [?]");
  expect(cellDetail({ ...none, expected: null, denominator: null, observed: 2, reported: 2 })).toBe("0 settled, 0 confirmed, 2 reported, no expected count (2 reported)");
  // Westfall has no dungeon entrance in the game files: the index cell is the dash with its reason, never "0 settled ... of 0".
  await stored(corpus(westfall));
  const page = await html(CoveragePage(search({ sort: "entrances" })));
  expect(page).toContain('<span title="none expected in this zone" class="tabular-nums">–<span class="sr-only">: none expected in this zone</span></span>');
  expect(page).not.toContain(", of 0<");
  expect(page).not.toContain(', of 0"');
});

test("sorting by a column keeps the lowest first and the header links flip it", async () => {
  await stored(corpus(westfall));
  const page = await html(CoveragePage(search({ sort: "-entrances" })));
  expect(page).toContain('aria-sort="descending"');
  await expect(CoveragePage(search({ sort: "bogus" }))).rejects.toThrow("NEXT_NOT_FOUND");
  // The zones fit one page: a later one, or a malformed one, is a 404 as on the other lists.
  for (const page of ["2", "x"]) await expect(CoveragePage(search({ page }))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("the search finds the zone an NPC id is counted in", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const page = await html(CoveragePage(search({ q: "100" })));
  expect(page).toContain("NPC 100: counted in");
  expect(page).toContain('href="/database/coverage/1436-westfall"');
  expect(page).not.toContain('href="/database/coverage/1411-durotar"');
  expect(await html(CoveragePage(search({ q: "durot" })))).toContain('href="/database/coverage/1411-durotar"');
});

test("a zone page lists its fields and the facts one or two installs short, linked, by id only", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const page = await html(ZoneCoveragePage({ params: Promise.resolve({ zone: "1411-durotar" }) }));
  expect(page).toContain("Durotar coverage");
  expect(page).toContain(">By field<");
  expect(page).toContain('href="/database/npcs/200"');
  expect(page).toContain("1 of 3");
  // A field without a known total counts what players reported, and never shows an unknown share.
  expect(page).toContain("0 of 1 reported");
  // The phone line under a type names its field: three rows reading "NPCs" would not say which is which.
  expect(page).toMatch(/>name · 1 not confirmed yet</);
  expect(page.slice(page.indexOf("<table"))).not.toContain("[?]");
  expect(page).toContain("2 more");
  expect(page).not.toContain("Unagreed Name");
  await expect(ZoneCoveragePage({ params: Promise.resolve({ zone: "1411" }) })).rejects.toThrow("REDIRECT /database/coverage/1411-durotar");
  await expect(ZoneCoveragePage({ params: Promise.resolve({ zone: "99999-nowhere" }) })).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a field players reported more of than the files expect counts the reported ones, by that name", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const report = JSON.parse(bucket.body!);
  const cells: Record<string, unknown>[] = [];
  const walk = (x: unknown): void => { if (x && typeof x === "object") { if ("denominator" in x && "expected" in x) cells.push(x as Record<string, unknown>); Object.values(x).forEach(walk); } };
  const show = async (cell: object) => {
    cells.forEach((c) => Object.assign(c, cell));
    bucket.body = JSON.stringify(report);
    forgetCoverageSummary();
    return html(ZoneCoveragePage({ params: Promise.resolve({ zone: "1411-durotar" }) }));
  };
  walk(report);
  expect(cells.length).toBeGreaterThan(0);
  const over = await show({ expected: 1, observed: 2, denominator: 2, confirmed: 1, settled: 0 });
  expect(over).toContain("1 of 2 reported");
  expect(over).not.toContain("1 of 2 expected");
  expect(await show({ expected: 3, denominator: 3 })).toContain("1 of 3 expected");
  // Entrances have a total from the game files without an expected count.
  expect(await show({ expected: null, denominator: 2 })).toContain("1 of 2 known");
});

test("with no stored score the pages say storage is unreachable, never a table of zeros, and never compute it", async () => {
  store.loadCorpus.mockResolvedValue(corpus(westfall));
  for (const page of [await html(CoveragePage(search({}))), await html(ZoneCoveragePage({ params: Promise.resolve({ zone: "1436-westfall" }) }))]) {
    expect(page).toContain("Storage unreachable");
    expect(page).not.toContain("<table");
  }
  // An unreadable file is the same.
  bucket.body = "not json";
  forgetCoverageSummary();
  expect(await html(CoveragePage(search({})))).toContain("Storage unreachable");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("the pages render the stored score without reading the corpus", async () => {
  await stored(corpus([...westfall, ...durotar]));
  expect(await html(CoveragePage(search({})))).toContain('href="/database/coverage/1436-westfall"');
  expect(await html(ZoneCoveragePage({ params: Promise.resolve({ zone: "1411-durotar" }) }))).toContain(">By field<");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("a score stored before the plateau was (version 1) still renders, and the plateau reads as not measured yet", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const { version: _version, plateau: _plateau, ...v1 } = JSON.parse(bucket.body!);
  bucket.body = JSON.stringify(v1);
  forgetCoverageSummary();
  const page = await html(CoveragePage(search({})));
  expect(page).toContain('href="/database/coverage/1436-westfall"');
  expect(page).toContain("Plateau: not measured yet.");
  expect(page).not.toContain('id="plateau"');
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("the expected file is the maintainer report's counts, read from the private bucket's build folder, and refused if it holds more", async () => {
  const file = { version: 1, zones: [{ zone: "1436", types: { npc: 4 }, fields: { npc: { name: 2, level: 2 } } }] };
  const base = "https://assets.example/wow_classic_beta-70450-84bea423";
  const read = vi.fn(async () => file);
  expect(await loadCoverageExpected(base, { read })).toMatchObject({ zones: [{ zone: "1436", types: { npc: 4 } }] });
  expect(read).toHaveBeenCalledWith("wow_classic_beta-70450-84bea423/coverage-expected.json");
  expect(await loadCoverageExpected(base, { read: async () => ({ ...file, rows: [{ name: "Hogger" }] }) })).toBeNull();
  expect(await loadCoverageExpected(null, { read })).toBeNull();
});
test("the cron writer reads only a HEAD when the stored score is the snapshot's, and writes a stamped coverage/<build>.json otherwise", async () => {
  // HEAD answers with the stored stamp; every other call succeeds.
  const stamped = (stamp: string | null) => vi.fn<typeof fetch>(async (input) =>
    (input as Request).method === "HEAD" ? new Response(null, { status: 200, headers: stamp ? { [STAMP]: stamp } : {} }) : new Response(null, { status: 200 }));
  const cloud = { r2AccountId: "acct", r2AccessKeyId: "k", r2SecretAccessKey: "s", r2Bucket: "b", supabaseUrl: "https://x", supabaseServiceKey: "y" };
  const current = stamped("2026-10-18T00:00:00.000Z");
  expect(await writeCoverage({ added: 0, dataAsOf: "2026-10-18T00:00:00.000Z" }, { cloud, fetch: current })).toEqual({ written: false });
  expect(current).toHaveBeenCalledOnce();
  expect((current.mock.calls[0]![0] as Request).method).toBe("HEAD");
  expect(store.loadCorpus).not.toHaveBeenCalled();
  store.loadCorpus.mockResolvedValue(corpus(westfall));
  const fetcher = stamped(null);
  const result = await writeCoverage({ added: 2, dataAsOf: "2026-10-19T00:00:00.000Z" }, { cloud, fetch: fetcher });
  expect(result).toMatchObject({ written: true, key: `coverage/${COVERAGE_BUILD}.json` });
  const sent = fetcher.mock.calls[0]![0] as Request;
  expect(sent.method).toBe("PUT");
  expect(sent.headers.get(STAMP)).toBe("2026-10-19T00:00:00.000Z");
  expect(sent.url).toBe(`https://acct.r2.cloudflarestorage.com/b/coverage/${COVERAGE_BUILD}.json`);
  const body = JSON.parse(await sent.text());
  expect(body).toMatchObject({ schema: "everloot.coverage/1", build: COVERAGE_BUILD, dataAsOf: "2026-10-19T00:00:00.000Z", version: 2 });
  // The plateau is measured from the same records, on the same data date, and stored beside the score.
  expect(body.plateau).toMatchObject({ dataAsOf: "2026-10-19T00:00:00.000Z", windowStart: "2026-09-21T00:00:00.000Z", installs: 3, windowInstalls: 3, build: COVERAGE_BUILD });
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  expect(result.bytes).toBe(new TextEncoder().encode(JSON.stringify(body)).length);
  expect(JSON.stringify(body)).not.toContain("Guard Orin");
  expect(await writeCoverage({ added: 0, rebuild: true, dataAsOf: null }, { cloud, fetch: fetcher })).toMatchObject({ written: true });
  // A run that added nothing still catches up on a score stamped by an older snapshot (a run that failed here).
  expect(await writeCoverage({ added: 0, dataAsOf: "2026-10-20T00:00:00.000Z" }, { cloud, fetch: stamped("2026-10-19T00:00:00.000Z") })).toMatchObject({ written: true });
});

test("the index states the plateau for quests, pins, vendors and drops, with how and when it was measured", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const page = await html(CoveragePage(search({})));
  // Without the expected file nothing is claimed: [?], never "not yet" or "reached".
  expect(page).toContain("Plateau: [?].");
  expect(page).toContain('href="#plateau"');
  expect(page).toContain('id="plateau"');
  for (const h of ["Confirmed", "Settled", "Newly confirmed", "At plateau"]) expect(page).toContain(`>${h}<`);
  expect(page).toContain("at least 90% are confirmed, 75% are settled, and fewer than 0.5% became confirmed in the 28 days");
  expect(page).toContain("Data as of Oct 20, 2026, 00:00 UTC, from 4 installs; 4 installs reported in the 28 days from 2026-09-22.");
  expect(page).not.toContain("Unagreed Name");
});

test("the plateau's shares round down, so 90% is never shown before it is met", () => {
  expect(plateauShare(0.8999)).toBe("89.9%");
  expect(plateauShare(0.9)).toBe("90%");
  expect(plateauShare(0.00499)).toBe("0.4%");
  expect(plateauShare(null)).toBe("[?]");
  expect(plateauVerdict(null)).toBe("[?]");
  expect(plateauVerdict(false)).toBe("not yet");
  expect(plateauDetail({ type: "pins", denominator: 10, confirmed: 9, settled: 8, recheck: 1, newlyConfirmed: 0, shares: { confirmed: 0.9, settled: 0.8, newlyConfirmed: 0 }, atPlateau: true }))
    .toBe("9 confirmed, 8 settled, 0 newly confirmed in 28 days, 1 to recheck, of 10 expected");
  expect(plateauMeasured({ dataAsOf: null, windowStart: null, installs: 1, windowInstalls: 0 })).toBe("Data age unrecorded, from 1 install; the 28-day window is [?] without a data date.");
});

beforeEach(() => { links.length = 0; });

test("coverage zone links navigate on click without prefetching", async () => {
  await stored(corpus(westfall));
  for (const q of [{}, { q: "100" }] as Record<string, string>[]) {
    links.length = 0;
    await html(CoveragePage(search(q)));
    const zones = links.filter((link) => link.href.startsWith("/database/coverage/"));
    expect(zones.length).toBeGreaterThan(0);
    expect(zones.every((link) => link.prefetch === false)).toBe(true);
  }
});

test("the confirmed bar adds every type's facts, and only a type with a known total is scored", () => {
  const none = { expected: null, observed: 0, denominator: null, reported: 0, recheck: 0, confirmed: 0, settled: 0 };
  const types = { quests: { ...none, observed: 8, confirmed: 3 }, npcs: { ...none, observed: 2, confirmed: 2, expected: 40, denominator: 40 }, pins: none, vendors: none, drops: none, rares: none, entrances: { ...none, denominator: 0 }, bosses: none, treasures: none };
  expect(heldFacts({ types })).toEqual({ confirmed: 5, held: 10 });
  expect(scoredTypes([{ types }])).toEqual(["npcs"]);
});

test("one quest short on several fields is one row naming them, with the range of installs still needed", () => {
  const need = (id: number, field: string, voters: number) => ({ type: "quests" as const, label: `Quest ${id}`, field, href: `/database/quests/${id}` as const, voters, need: 3 - voters });
  const rows = needRows([need(63, "title", 2), need(64, "title", 2), need(63, "level", 1), need(63, "level", 1)]);
  expect(rows.map((r) => [r.label, r.fields.join(", "), span(r.voters), span(r.need)])).toEqual([
    ["Quest 63", "title, level", "1 to 2", "1 to 2"], ["Quest 64", "title", "2", "1"],
  ]);
});

test("the zone with the most facts one or two installs short comes first, and a sort by a type keeps its column", async () => {
  await stored(corpus([...westfall, ...durotar]));
  const page = await html(CoveragePage(search({})));
  expect(page.indexOf('href="/database/coverage/1411-durotar"')).toBeLessThan(page.indexOf('href="/database/coverage/1436-westfall"'));
  const byConfirmed = await html(CoveragePage(search({ sort: "-confirmed" })));
  expect(byConfirmed.indexOf('href="/database/coverage/1436-westfall"')).toBeLessThan(byConfirmed.indexOf('href="/database/coverage/1411-durotar"'));
  const quests = await html(CoveragePage(search({ sort: "quests" })));
  expect(quests.slice(quests.indexOf("<table"), quests.indexOf("</table>"))).toContain(">Quests<");
});
