import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vitest";
import { loadBlizzardPrices, loadBlizzardHouseItems, loadBlizzardHistory } from "./blizzard-auctions";

const env = { SUPABASE_URL: "https://example.test/", SUPABASE_SERVICE_ROLE_KEY: "test-key" };
const row = { region: "us", house_id: 110, house_name: "Alliance Auction House", snapshot_at: "2026-11-13T12:22:37+00:00", min_unit: 150, typical_unit: "172", quantity: 26, auctions: 3 };

/** Until the one-call function's migration is applied, PostgREST answers it with PGRST202 and the house is read in pages. */
const notApplied = (paged: typeof fetch) => (async (url: RequestInfo | URL, init?: RequestInit) =>
  String(url).endsWith("/blizzard_auction_house") ? Response.json({ code: "PGRST202" }, { status: 404 }) : paged(url, init)) as typeof fetch;
/** One house as blizzard_auction_house answers it. */
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const house = (at = ago(1), count = 2) => ({ documents: [
  { kind: "commodities", at: ago(2), rows: [[955, 30, "40", 6, 3]] },
  { kind: "items", at, rows: Array.from({ length: count }, (_, i) => [1000 + i, 150, 172, 26, 3]) },
] });
/** A Worker cache: keeps what is put, by address. */
const cache = () => {
  const kept = new Map<string, Response>();
  return { kept, match: async (key: Request) => kept.get(key.url)?.clone(), put: vi.fn(async (key: Request, value: Response) => { kept.set(key.url, value); }) };
};
const down = (async () => new Response("bad", { status: 500 })) as typeof fetch;

test("browse readers distinguish missing functions, failures and empty results", async () => {
  for (const load of [
    (fetcher: typeof fetch) => loadBlizzardHouseItems("eu", 110, env, notApplied(fetcher), undefined),
    (fetcher: typeof fetch) => loadBlizzardHistory(954, env, fetcher),
  ]) {
    expect(await load(async () => Response.json([]))).toEqual({ ok: true, rows: [] });
    expect(await load(async () => Response.json({ code: "PGRST202" }, { status: 404 }))).toEqual({ ok: false, reason: "unavailable" });
    for (const fetcher of [
      async () => Response.json({ code: "42P01" }, { status: 404 }),
      async () => new Response("bad", { status: 500 }),
      async () => Response.json([{}]),
      async () => { throw new Error("offline"); },
    ]) expect(await load(fetcher)).toEqual({ ok: false, reason: "failed" });
  }
});

test("house browsing reads beyond the PostgREST row limit, without shared caching", async () => {
  const houseRow = { ...row, item_id: 954, kind: "items" };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(Array.from({ length: 1000 }, () => houseRow)))
    .mockResolvedValueOnce(Response.json([houseRow, { ...houseRow, item_id: 955 }]));
  const read = await loadBlizzardHouseItems("eu", 110, env, notApplied(fetcher));
  expect(read.ok && read.rows.length).toBe(1001);
  expect(fetcher.mock.calls[1][0]).toContain("offset=999&order=kind,item_id");
  const init = fetcher.mock.calls[0][1]!;
  expect(init.cache).toBe("no-store");
  expect(JSON.parse(String(init.body))).toEqual({ p_region: "eu", p_house_id: 110 });
  expect(new Headers(init.headers).get("apikey")).toBe("test-key");
});

test("a whole house is one call, past the 1,000-row limit, each row with its own document's time", async () => {
  const answer = house(undefined, 7_000);
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(answer));
  const read = await loadBlizzardHouseItems("eu", 110, env, fetcher);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("https://example.test/rest/v1/rpc/blizzard_auction_house");
  expect(JSON.parse(String(init!.body))).toEqual({ p_region: "eu", p_house_id: 110 });
  expect(init!.cache).toBe("no-store");
  expect(init!.signal).toBeInstanceOf(AbortSignal);
  if (!read.ok) throw new Error("read failed");
  expect(read.rows).toHaveLength(7_001);
  expect(read.savedAt).toBeUndefined();
  expect(read.rows[0]).toEqual({ itemId: 955, kind: "commodities", snapshotAt: answer.documents[0].at, minUnit: 30, typicalUnit: 40, quantity: 6, auctions: 3 });
  expect(read.rows[7_000]).toMatchObject({ itemId: 7_999, kind: "items", snapshotAt: answer.documents[1].at });
  expect(await loadBlizzardHouseItems("eu", 110, env, async () => Response.json({ documents: [] }))).toEqual({ ok: true, rows: [] });
});

test("only a missing function falls back to pages; any other failure or a malformed answer is a failure", async () => {
  for (const answer of [
    () => Response.json({ code: "42P01" }, { status: 404 }),
    () => new Response("not found", { status: 404 }),
    () => Response.json({ code: "57014" }, { status: 500 }),
    () => Response.json({}),
    () => Response.json([]),
    () => Response.json({ documents: [{ kind: "items", at: ago(1), rows: [[954, 1, 2, 3]] }] }),
    () => new Response('{"documents":[{"kind":"items","at":"2026'),
    () => { throw new DOMException("timed out", "TimeoutError"); },
  ]) {
    const fetcher = vi.fn<typeof fetch>(async () => answer());
    expect(await loadBlizzardHouseItems("us", 110, env, fetcher, cache())).toEqual({ ok: false, reason: "failed" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});

test("a failed read shows that house's last complete one, with the time it was read", async () => {
  const store = cache();
  const fresh = await loadBlizzardHouseItems("us", 110, env, async () => Response.json(house()), store);
  const paged = [{ ...row, snapshot_at: ago(1), item_id: 954, kind: "items" }, { ...row, snapshot_at: ago(3), item_id: 954, kind: "commodities" }];
  const freshPaged = await loadBlizzardHouseItems("eu", 110, env, notApplied(async () => Response.json(paged)), store);
  if (!fresh.ok || !freshPaged.ok) throw new Error("read failed");
  const saved = await loadBlizzardHouseItems("us", 110, env, down, store);
  expect(saved).toEqual({ ...fresh, savedAt: expect.any(String) });
  expect(Math.abs(Date.now() - Date.parse(saved.ok ? saved.savedAt! : ""))).toBeLessThan(60_000);
  expect(await loadBlizzardHouseItems("eu", 110, env, down, store)).toEqual({ ...freshPaged, savedAt: expect.any(String) });
  // Another house has no copy, and a copy is never written back as if it were a new read.
  expect(await loadBlizzardHouseItems("us", 113, env, down, store)).toEqual({ ok: false, reason: "failed" });
  expect(store.put).toHaveBeenCalledTimes(2);
  // No visitor can ask for the copy's address.
  expect([...store.kept.keys()].map((url) => new URL(url).hostname)).toEqual(["blizzard-auction-copy.invalid", "blizzard-auction-copy.invalid"]);
});

test("a copy leaves the cache, and is not shown, once its oldest document is 30 days old", async () => {
  const store = cache();
  await loadBlizzardHouseItems("us", 110, env, async () => Response.json(house(ago(24 * 29))), store);
  const age = Number(/^public, max-age=(\d+)$/.exec([...store.kept.values()][0].headers.get("cache-control")!)![1]);
  expect(age).toBeGreaterThan(86_000);
  expect(age).toBeLessThanOrEqual(86_400);
  vi.useFakeTimers({ now: Date.now() + 2 * 86_400_000, toFake: ["Date"] });
  try {
    expect(await loadBlizzardHouseItems("us", 110, env, down, store)).toEqual({ ok: false, reason: "failed" });
  } finally { vi.useRealTimers(); }
});

test("a partial or empty read is never saved, and a broken cache changes nothing", async () => {
  const store = cache();
  const full = Array.from({ length: 1000 }, () => ({ ...row, item_id: 954, kind: "items" }));
  const half = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(full)).mockResolvedValueOnce(new Response("bad", { status: 503 }));
  expect(await loadBlizzardHouseItems("us", 110, env, notApplied(half), store)).toEqual({ ok: false, reason: "failed" });
  await loadBlizzardHouseItems("us", 110, env, async () => Response.json({ documents: [] }), store);
  expect(store.put).not.toHaveBeenCalled();
  const broken = { match: async () => { throw new Error("cache"); }, put: async () => { throw new Error("cache"); } };
  expect(await loadBlizzardHouseItems("us", 110, env, async () => Response.json(house()), broken)).toMatchObject({ ok: true });
  expect(await loadBlizzardHouseItems("us", 110, env, down, broken)).toEqual({ ok: false, reason: "failed" });
});

test("a refresh between two pages never joins two snapshots, and leaves the last complete copy alone", async () => {
  type Doc = { kind: "items" | "commodities"; at: string; from?: number; count: number };
  const [older, newer] = [ago(2), ago(1)];
  // As PostgREST answers it: every call reads what is stored then, in the order asked for, cut to the page.
  const server = (before: Doc[], after: Doc[], refreshAfter = 1) => {
    let calls = 0;
    return notApplied(async (input) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("order")).toBe("kind,item_id");
      const all = [...(calls++ < refreshAfter ? before : after)].sort((a, b) => a.kind < b.kind ? -1 : 1).flatMap((d) =>
        Array.from({ length: d.count }, (_, i) => ({ ...row, kind: d.kind, snapshot_at: d.at, item_id: (d.from ?? 1) + i })));
      const offset = Number(url.searchParams.get("offset"));
      return Response.json(all.slice(offset, offset + 1000));
    });
  };
  const items = (at: string, count: number): Doc => ({ kind: "items", at, count });
  const commodities = (at: string, count: number): Doc => ({ kind: "commodities", at, count });

  const store = cache();
  const whole = [commodities(older, 300), items(older, 2_200)];
  const read = await loadBlizzardHouseItems("us", 110, env, server(whole, whole), store);
  if (!read.ok) throw new Error("read failed");
  expect(new Set(read.rows.map((r) => `${r.kind} ${r.itemId}`)).size).toBe(2_500);
  expect(read.rows).toHaveLength(2_500);
  const kept = await store.kept.get([...store.kept.keys()][0])!.clone().text();

  for (const [before, after, refreshAfter] of [
    [[items(older, 1_500)], [items(newer, 1_500)], 1], // the same size
    [[items(older, 1_500)], [items(newer, 1_200)], 1], // a short second page
    [[items(older, 1_500)], [items(newer, 700)], 1], // nothing left on the second page
    [[items(older, 1_500)], [items(newer, 999)], 1], // nothing left, by one row
    [[items(older, 1_000)], [items(newer, 1_000)], 1], // exactly one page
    [whole, [commodities(older, 300), items(newer, 2_200)], 2], // on the third page
    [whole, [commodities(newer, 200), items(older, 2_200)], 1], // the other document, moving the items
    [whole, [items(older, 2_200)], 1], // the other document gone
    [[items(older, 1_500)], [], 1],
  ] as [Doc[], Doc[], number][]) {
    expect(await loadBlizzardHouseItems("eu", 110, env, server(before, after, refreshAfter), store)).toEqual({ ok: false, reason: "failed" });
    expect(await loadBlizzardHouseItems("us", 110, env, server(before, after, refreshAfter), store)).toEqual({ ...read, savedAt: expect.any(String) });
  }
  expect(store.put).toHaveBeenCalledTimes(1);
  expect(await store.kept.get([...store.kept.keys()][0])!.clone().text()).toBe(kept);

  // A document already read whole may be replaced: both are complete, each with its own time.
  const later = await loadBlizzardHouseItems("eu", 110, env, server(whole, [commodities(newer, 300), items(older, 2_200)]), store);
  expect(later.ok && later.rows).toHaveLength(2_500);
});

test("history keeps the day, document kind and house with normalized prices", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([{ ...row, kind: "commodities", day: "2026-11-13" }]));
  const read = await loadBlizzardHistory(954, env, fetcher);
  expect(read.ok && read.rows[0]).toMatchObject({ region: "us", houseId: 110, kind: "commodities", day: "2026-11-13", typicalUnit: 172 });
  expect(String(fetcher.mock.calls[0][0])).toContain("blizzard_auction_item_history");
  expect(await loadBlizzardHistory(954, {}, fetcher)).toEqual({ ok: false, reason: "failed" });
});

test("a later page failure discards the partial house read", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(Array.from({ length: 1000 }, () => ({ ...row, item_id: 954, kind: "items" }))))
    .mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  expect(await loadBlizzardHouseItems("us", 110, env, notApplied(fetcher))).toEqual({ ok: false, reason: "failed" });
});

test("reads one item's rows through blizzard_auction_item with the service key", async () => {
  const fetchImpl = vi.fn(async () => Response.json([row]));
  expect(await loadBlizzardPrices(954, env, fetchImpl as unknown as typeof fetch)).toEqual({ ok: true, rows: [
    { region: "us", houseId: 110, houseName: "Alliance Auction House", snapshotAt: "2026-11-13T12:22:37.000Z", minUnit: 150, typicalUnit: 172, quantity: 26, auctions: 3 },
  ] });
  const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://example.test/rest/v1/rpc/blizzard_auction_item");
  expect(JSON.parse(String(init.body))).toEqual({ p_item_id: 954 });
  expect(new Headers(init.headers).get("apikey")).toBe("test-key");
});

test("a failed read is a failure, never thrown and never shown as no data", async () => {
  const never = vi.fn();
  expect(await loadBlizzardPrices(954, {}, never as unknown as typeof fetch)).toEqual({ ok: false });
  expect(never).not.toHaveBeenCalled();
  const failures: (() => Promise<Response>)[] = [
    async () => Response.json({ code: "42P01", message: 'relation "public.blizzard_auction_houses" does not exist' }, { status: 404 }),
    async () => new Response("not found", { status: 404 }),
    async () => Response.json({ code: "55P03", message: "lock timeout" }, { status: 500 }),
    async () => new Response("bad gateway", { status: 502 }),
    async () => { throw new TypeError("fetch failed"); },
    async () => { throw new DOMException("timed out", "TimeoutError"); },
    async () => Response.json([{ ...row, region: "kr" }]),
    async () => new Response("not json"),
  ];
  for (const answer of failures) expect(await loadBlizzardPrices(954, env, answer as unknown as typeof fetch)).toEqual({ ok: false });
});

test("no rows when nothing is stored for the item, or the migration is not applied yet", async () => {
  const empty: (() => Promise<Response>)[] = [
    async () => Response.json([]),
    async () => Response.json({ code: "PGRST202", message: "Could not find the function public.blizzard_auction_item" }, { status: 404 }),
  ];
  for (const answer of empty) expect(await loadBlizzardPrices(954, env, answer as unknown as typeof fetch)).toEqual({ ok: true, rows: [] });
});

// Blizzard Developer API Terms: the data reaches Everloot's own pages only. These are the only files that may name the
// store, its functions or the loader. A new reader (an API route, the MCP tools, chat answers, open data or bulk exports,
// a sitemap, the addon price file, the Desktop App) fails here until someone decides it is allowed, which the terms
// say it is not.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const ALLOWED = [
  // The scheduled 30-day purge only: calls blizzard_auctions_purge and reads no price row.
  "web/src/lib/storage-purge.ts",
  "web/src/lib/blizzard-auctions.ts",
  "web/src/app/blizzard-auctions/[id]/blizzard-auctions.tsx",
  "web/src/app/blizzard-auctions/[id]/page.tsx",
  "web/src/app/blizzard-auctions/[id]/history.tsx",
  "web/src/app/blizzard-auctions/page.tsx",
  "web/src/app/blizzard-auctions/cross-house/compare.ts",
  "web/src/app/blizzard-auctions/cross-house/page.tsx",
  // Plain link to the ad-free document only; no Blizzard reader on the player-price page.
  "web/src/app/tools/auctions/browse-view.tsx",
  // The scans-paused notice's plain link to the ad-free page only; it reads nothing.
  "web/src/app/tools/auctions/parts.tsx",
  // Breadcrumb route label only.
  "web/src/lib/breadcrumbs.ts",
  // Links to the page only; database/items/[id]/blizzard-link.test.tsx checks it reads nothing.
  "web/src/app/database/items/[id]/page.tsx",
  "web/src/app/database/instances/[instance]/page.tsx",
  // Names the page's path in its matcher only, to answer client fetches of it without the page; reads nothing.
  "web/src/middleware.ts",
  // Names the page's path in the freshness table only, to keep it out of every shared cache; reads nothing.
  "web/src/lib/cache-policy.js",
  "kb/src/cli.ts",
];
/** The hourly job's own folder. */
const JOB = "kb/src/blizzard-auctions/";
const SCANNED = ["web/src", "kb/src", "kb/scripts", "packages/protocol/src", "integrations", "addon", "companion/src", "desktop/src", "scripts"];
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".next", "data", "media"]);
const files = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (SKIP_DIRS.has(e.name) ? [] : files(join(dir, e.name))) : /\.(tsx?|m?js|lua|py|json)$/.test(e.name) ? [join(dir, e.name)] : [],
      )
    : [];
const BLIZZARD = /blizzard_auction|blizzard-auctions|loadBlizzardPrices|BlizzardPrice|BlizzardAuctions/;

test("Blizzard auction data stays out of MCP, chat, exports, open data, API routes, sitemaps and the addon", () => {
  const sources = SCANNED.flatMap((d) => files(join(root, d))).filter((f) => !/\.test\.tsx?$|[\\/]test[\\/]|[\\/]tests[\\/]/.test(f));
  expect(sources.length).toBeGreaterThan(500);
  const users = sources.filter((f) => BLIZZARD.test(readFileSync(f, "utf8"))).map((f) => relative(root, f).replaceAll("\\", "/")).filter((f) => !f.startsWith(JOB)).sort();
  expect(users).toEqual([...ALLOWED].sort());
});

test("the exclusion check bites", () => {
  expect(BLIZZARD.test('import { loadBlizzardPrices } from "@/lib/blizzard-auctions";')).toBe(true);
  expect(BLIZZARD.test('rpc("blizzard_auction_item", { p_item_id })')).toBe(true);
  expect(BLIZZARD.test("from public.blizzard_auction_prices")).toBe(true);
  expect(BLIZZARD.test('import { MarketBox } from "@/app/tools/auctions/MarketBox";')).toBe(false);
  // The game's own auction UI addon, which Everloot's addon hooks, is not this data.
  expect(BLIZZARD.test('C_AddOns.IsAddOnLoaded("Blizzard_AuctionHouseUI")')).toBe(false);
});
