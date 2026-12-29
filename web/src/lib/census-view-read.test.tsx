import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, expect, test, vi } from "vitest";

/**
 * /census and the MCP census answer in the cloud, through the real store and the real reader: only the bucket behind
 * `fetch` is a fake. It holds the stored counts, and answers a read of any other key too, so a census day file (or the
 * index that lists them) that something still reads shows up in `keys` instead of failing quietly.
 */
const bucket = vi.hoisted(() => {
  const settings = {
    R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "synthetic-id", R2_SECRET_ACCESS_KEY: "synthetic-secret", R2_BUCKET: "bucket",
    SUPABASE_URL: "https://supabase.invalid", SUPABASE_SERVICE_ROLE_KEY: "synthetic-key",
  };
  // The store takes its settings and `fetch` when it is first imported, so both are in place before that.
  const before = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  Object.assign(process.env, settings);
  const state = { before, realFetch: globalThis.fetch, keys: [] as string[], file: undefined as string | undefined, status: 200, down: false };
  globalThis.fetch = async (input) => {
    const key = new URL(input instanceof Request ? input.url : String(input)).pathname.replace("/bucket/", "");
    state.keys.push(key);
    if (key !== "snapshots/census-view.json") return Response.json({});
    if (state.down) throw new TypeError("fetch failed");
    return state.file === undefined ? new Response("missing", { status: 404 }) : new Response(state.file, { status: state.status });
  };
  return state;
});
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/census-media", () => ({ censusIcons: async () => ({}) }));

import CensusPage from "../app/census/page";
import { censusFromRows } from "@kb/census";
import { CENSUS_VIEW_KEY, CENSUS_VIEW_REVISION, forgetStoredCensusView } from "./census-view-store";
import { toolLoaders } from "./mcp-mount";
import { loadCensus } from "./rollup-compute";
import { uploadStore, type CensusRead } from "./upload-store";

const AT = "2026-11-16T12:00:00.000Z";
const UNAVAILABLE = "Census data is temporarily unavailable. Please try again later.";
/** 40 Troll priests and 4 mages from three installs and addresses: the priests show, the mages are too few to. */
const rows = Array.from({ length: 44 }, (_, i) => ({
  kind: "census_seen", installId: `install-secret-${i % 3}`, eventId: `event-secret-${i}`, capturedAt: "2026-11-15T10:00:00.000Z",
  characterKey: `character-secret-${i}`, serverId: 987654, reporter: `reporter-secret-${i % 3}`,
  race: "Troll", class: i < 40 ? "PRIEST" : "MAGE", level: 20, faction: "Horde", via: "target",
})) as unknown as CensusRead["rows"];
const view = censusFromRows(rows, AT);
const fileOf = (over: object = {}) => JSON.stringify({ version: 1, revision: CENSUS_VIEW_REVISION, dataAsOf: AT, view, ...over });
const html = async (search: Record<string, string> = {}) => renderToStaticMarkup(await CensusPage({ searchParams: Promise.resolve(search) }));

beforeEach(() => {
  forgetStoredCensusView();
  Object.assign(bucket, { file: fileOf(), status: 200, down: false });
  bucket.keys.length = 0;
});
afterAll(() => {
  globalThis.fetch = bucket.realFetch;
  for (const [name, value] of Object.entries(bucket.before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
});

test("the page, with and without filters, and the MCP answer show the stored counts and read no other file", async () => {
  expect(await loadCensus()).toEqual({ view, unreachable: false, dataAsOf: AT });
  const pages = [await html(), await html({ window: "launch" }), await html({ race: "troll" }), await html({ class: "priest", faction: "horde" })];
  for (const page of pages) {
    expect(page).not.toContain(UNAVAILABLE);
    expect(page).toContain("3 reporting installs");
    expect(page).not.toMatch(/secret|987654/);
  }
  expect(pages[0]).toContain("not enough reports");
  expect(await toolLoaders().census!()).toEqual({ view, dataAsOf: AT });
  expect(bucket.keys).toEqual([CENSUS_VIEW_KEY]);
});

test("control: a full census read through the same store does show up in the fake bucket", async () => {
  await uploadStore.loadCensus();
  expect(bucket.keys).toContain("snapshots/census/index.json");
});

test.each<[string, () => void]>([
  ["missing", () => { bucket.file = undefined; }],
  ["not JSON", () => { bucket.file = "{"; }],
  ["damaged", () => { bucket.file = fileOf({ view: { ...view, trend: [] } }); }],
  ["of an older revision", () => { bucket.file = fileOf({ revision: "census-0" }); }],
  ["refused by the store", () => { bucket.status = 503; }],
  ["out of reach, with the store down before any good read", () => { bucket.down = true; }],
])("a file that is %s makes the census unavailable: no number, no zero, no full read", async (_, damage) => {
  damage();
  expect(await loadCensus()).toEqual({ view: null, unreachable: true, dataAsOf: null });
  const page = await html();
  expect(page).toContain(UNAVAILABLE);
  expect(page).not.toMatch(/storage unreachable/i);
  expect(page).not.toContain("<table");
  expect(page).not.toContain("0 reporting installs");
  expect(await toolLoaders().census!()).toBeNull();
  expect(new Set(bucket.keys)).toEqual(new Set([CENSUS_VIEW_KEY]));
});
