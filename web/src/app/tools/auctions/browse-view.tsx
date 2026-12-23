import ClientCoins from "./ClientCoins";
import type { AuctionHouse } from "@everloot/protocol";
import Link from "@/components/Link";
import EdgeDegraded from "@/components/EdgeDegraded";
import { notFound, redirect } from "next/navigation";
import { QUALITIES } from "@kb/item-taxonomy";
import { MARKET_RULE } from "@kb/market";
import { uploadStore } from "@/lib/upload-store";
import { loadMarketBoards } from "@/lib/market-boards";
import {
  Card, Container, DataTable, DataTitle, Disclosure, EmptyState, filledColumns, FilterBar, LinkTabs, QUALITY_TEXT, ResultStrip, qualityOf as qualityToken,
  stripBelow, type SparseColumn, type FilterControl,
} from "@/components/ui";
import type { Crumb } from "@/lib/jsonld";
import { trailFor } from "@/lib/breadcrumbs";
import {
  AH_PATH, OLD_PRICE_DAYS, changesHref, crossRealmHref, findBoard, freshestBoard, hordeOnlyScans, houseCounts, isOldPrice, itemHref, itemIdParam, newestScanDay, noWeekMoveReason, onRuleset, percent,
  realmHref, rulesetSummaries, scanDayText, slugWords,
} from "@/lib/auction-house";
import { AFTER_LAUNCH, REGION_LABEL, RULESET_LABEL, inRegion, isRulesetSlug, mappedRulesets, realmRegion, realmRuleset, type RegionFilter } from "@/lib/realms";
import { auctionNames, itemArt, type ItemTip } from "./art";
import {
  AH_PER_PAGE, DEFAULT_SORT, activeFilters, ahHref, ahQuery, browseRows, categoryRow, categoryTree, inCategory,
  type AhQuery, type AhSort, type BrowseRow, type TreeNode,
} from "./browse";
import { Contribute, Facts, ItemLink, PendingRealms, RealmName, Reporters, ReportersNote, RulesetSummaryTable, ScansPaused, Sparkline, count } from "./parts";
import { RealmHousePicker, realmHouseHref } from "./RealmHousePicker";
import { realmDisplayName } from "./RealmName";
import TimeAgo from "./TimeAgo";
import Icon from "@/components/ui/Icon";
import { AUCTION_ACTIVITY } from "@/lib/auction-activity-link";

type Search = Record<string, string | string[] | undefined>;

/** The required level menu's brackets; any other range still works typed into the URL. */
const LEVEL_BRACKETS = [[1, 10], [11, 20], [21, 30], [31, 40], [41, 50], [51, 60]].map(([min, max]) => ({ min, max }));
const bracket = (r: { min: number; max: number }) => (r.min === r.max ? String(r.min) : `${r.min}–${r.max}`);

/** Only the plain view is indexed; a filter, a house, a ruleset, a sort or a later page points its canonical at it. */
export const isPlainView = (q: AhQuery) => activeFilters(q) === 0 && !q.house && !q.region && !q.ruleset && !q.allRealms && !q.sort && q.page === 1;

/** A 7-day cell with no change: the dash, with its reason on hover, on keyboard focus and for screen readers. */
function NoMove({ reason }: { reason: string | null }) {
  if (!reason) return <span className="text-muted">—</span>;
  return <span tabIndex={0} title={reason}><span aria-hidden="true" className="text-muted">—</span><span className="sr-only">{reason}</span></span>;
}

/** One category in the left tree, its open children under it. */
function TreeItem({ node, depth }: { node: TreeNode; depth: number }) {
  return (
    <li>
      <Link
        href={node.href}
        aria-current={node.on ? "page" : undefined}
        className={`flex min-h-7 items-center gap-2 rounded-control pr-2 text-control hover:bg-panel hover:text-fg ${node.on ? "bg-panel font-medium text-fg" : node.count ? "text-fg-2" : "text-muted"}`}
        style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }}
      >
        <span className="min-w-0 flex-1 truncate">{node.label}</span>
        {node.count > 0 && <span className="tabular-nums text-muted">{node.count.toLocaleString("en-US")}</span>}
      </Link>
      {node.children && <ul>{node.children.map((c) => <TreeItem key={c.key} node={c} depth={depth + 1} />)}</ul>}
    </li>
  );
}

/**
 * The Auction House browse page, for all realms (`slug` null) or one: the house switch, the category tree with
 * the search box above it, the filters and the sortable results. Called as a function by the pages, like the
 * item lists' CategoryPage.
 */
export async function browseView({ slug, search }: { slug: string | null; search: Search }) {
  const q = ahQuery(search);
  if (!q) notFound();
  // A cross-realm item page cannot carry these filters. Keep the item in the scoped list instead.
  const typedId = q.q ? itemIdParam(q.q) : null;
  if (typedId && !q.region && (slug || (!q.house && !q.ruleset))) redirect(slug ? itemHref({ slug }, typedId, q.house) : crossRealmHref(typedId));

  const path = slug ? realmHref({ slug }) : AH_PATH;
  const now = new Date();
  const market = await uploadStore.loadMarket();
  const state = market.state;
  // The cron's stored boards when they are current for this rollup, else built here (lib/market-boards.ts).
  const stored = await loadMarketBoards(market, now);
  const realmWide = stored ? stored.boards(null).filter((b) => inRegion(b.realm.name, q.region)) : [];
  const boards = stored ? stored.boards(q.house).filter((b) => inRegion(b.realm.name, q.region)) : [];
  // A realm is on one ruleset, so the ruleset tabs are the all-realms page's only.
  const ruleset = slug ? null : q.ruleset ?? null;
  const rulesetName = ruleset ? RULESET_LABEL[ruleset] : null;
  // The Auction House page opens on one realm, the one scanned last, so an old scan of another realm is not mixed into
  // today's prices. A search looks on every realm, as do a region, a ruleset and "All realms" itself.
  const focus = !slug && !ruleset && !q.region && !q.allRealms && !q.q && realmWide.length > 1 ? freshestBoard(realmWide) : null;
  const shownSlug = slug ?? focus?.realm.slug ?? null;
  const mine = shownSlug ? boards.filter((b) => b.realm.slug === shownSlug) : onRuleset(boards, ruleset);
  const realmsHere = slug ? realmWide : onRuleset(realmWide, ruleset);
  const realmName = slug ? (findBoard(realmWide, slug)?.realm.name ?? mine[0]?.realm.name ?? (stored && findBoard(stored.boards(null), slug)?.realm.name) ?? slugWords(slug)) : null;
  const rows = mine.flatMap((b) => b.rows);
  const allIds = [...new Set(rows.map((r) => r.value.itemId))];

  const needsLevels = Boolean(q.lvl) || q.sort?.key === "ilvl" || q.sort?.key === "req";
  const wide = needsLevels || Boolean(q.q && !typedId) || q.sort?.key === "name";

  // The ruleset tabs and their summary, counted across every house so they do not change with the house tab.
  const summaries = stored && !slug ? rulesetSummaries(stored.boards, now, null, q.region) : [];
  // The summary is the unfiltered first page's; a search or filter shows only its results.
  const summaryRows = activeFilters(q) || q.page > 1 ? [] : ruleset ? summaries.filter((r) => r.ruleset === ruleset) : summaries;
  // The summary's movers are named in the same read as the results, so the page reads the corpus once.
  const moveIds = summaryRows.flatMap((r) => r.moves.map((m) => m.row.value.itemId));
  const withMoves = (ids: number[]) => [...new Set([...ids, ...moveIds])];
  const lookupIds = wide ? withMoves(allIds) : [];
  // A complete names snapshot can resolve name searches without loading art for the whole market.
  const indexedNames = wide && !needsLevels && lookupIds.every((id) => stored?.names?.has(id));

  let tips = new Map<number, ItemTip>();
  let icons = new Map<number, string>();
  let names = new Map<number, string>();
  if (wide) {
    if (!indexedNames) ({ tips, icons } = await itemArt(lookupIds));
    names = await auctionNames(lookupIds, tips, stored?.names);
  }
  const results = browseRows(rows, q, { now, name: (id) => names.get(id), levels: (id) => tips.get(id) });
  const pages = Math.max(1, Math.ceil(results.length / AH_PER_PAGE));
  if (q.page > pages) notFound();
  const shown = results.slice((q.page - 1) * AH_PER_PAGE, q.page * AH_PER_PAGE);
  if (!wide || indexedNames) {
    const ids = withMoves(shown.map((b) => b.row.value.itemId));
    ({ tips, icons } = await itemArt(ids));
    if (!wide) names = await auctionNames(ids, tips, stored?.names);
  }

  const here = (over: Partial<AhQuery>) => ahHref(path, { ...q, page: 1, ...over });
  // The pages after the first are the shown realm's own: the plain address follows the newest scan, so it could be another
  // realm's by the time the link is followed.
  const pageHref = (page: number) => ahHref(focus ? realmHref(focus.realm) : path, { ...q, page });
  const resultNoun = shownSlug && q.house ? "item" : "price";
  const resultLabel = count(results.length, resultNoun);
  const strip = <ResultStrip total={results.length} noun={results.length === 1 ? resultNoun : `${resultNoun}s`} page={q.page} perPage={AH_PER_PAGE} href={pageHref} label="Result pages" />;
  const board = slug ? findBoard(realmWide, slug) : null;
  // A realm with prices, filtered to a region it is not in: the header and the body say so, not that it has none.
  const otherRegion = slug && q.region && stored && !board && findBoard(stored.boards(null), slug) ? q.region : null;
  // Freshness: the newest public day behind the shown prices, as every Auction House page states it; on the all-realms
  // page also when the file was rebuilt, which is not a new scan.
  const newest = newestScanDay(rows);
  const rebuilt = market.dataAsOf ? Date.parse(market.dataAsOf) : null;
  // Sentences, captions and the trail name a realm as its heading shows it ("US1 · Realm 4 PvP"), not by its recorded code.
  const realmLabel = realmName ? realmDisplayName(realmName) : null;
  const shownRealm = realmLabel ?? (focus ? realmDisplayName(focus.realm.name) : null);
  const title = realmLabel ?? (rulesetName ? `${rulesetName} Auction House` : "Auction House");
  const trail: Crumb[] = [...trailFor(AH_PATH)!, ...(slug ? [{ name: title, path }] : [])];
  const showRealm = !shownSlug;

  const counts = stored ? houseCounts(stored.boards, now, shownSlug ?? undefined, ruleset, q.region) : new Map<AuctionHouse | null, number>();
  // Read across every realm, not this page's filters: the line is about the whole market.
  const hordeOnly = hordeOnlyScans(state, Boolean(stored?.boards("Horde").length));
  // The realm and house picker's links: another realm keeps the filters (not the ruleset, which is the all-realms page's).
  // "All realms" is asked for by name, as the page without it opens on one.
  const pickHref = (realm: string | null, house: AuctionHouse | null) => (realm === shownSlug
    ? here({ house })
    : realm ? ahHref(realmHref({ slug: realm }), { ...q, house, ruleset: undefined, allRealms: undefined, page: 1 })
    : ahHref(AH_PATH, { ...q, house, allRealms: true, page: 1 }));

  const rulesetTabs = summaries.flatMap(({ ruleset: r, items }) => (isRulesetSlug(r)
    ? [{ href: here({ ruleset: r, allRealms: undefined }), label: RULESET_LABEL[r], count: items, current: ruleset === r }]
    : []));
  // A ruleset is filed once the map names a realm on it or a realm with prices is named for it (`realmRuleset`).
  const mapped = new Set<string>([...mappedRulesets(), ...summaries.filter((s) => s.mapped).map((s) => s.ruleset)]);
  const laterRulesets = [...AFTER_LAUNCH].filter((r) => !mapped.has(r));

  // Realms with scans but no public price, on the all-realms page's plain first page: counted across every house.
  const pending = stored && !slug && !q.house && activeFilters(q) === 0 && q.page === 1
    ? stored.pending().filter((p) => inRegion(p.realm, q.region) && (!ruleset || realmRuleset(p.realm) === ruleset))
    : [];

  const inCat = rows.filter((r) => inCategory(r.value.itemId, q));
  const qualityCount = new Map<number, number>();
  for (const r of inCat) {
    const x = categoryRow(r.value.itemId)?.[4];
    if (x !== undefined && x !== null) qualityCount.set(x, (qualityCount.get(x) ?? 0) + 1);
  }
  // No explicit sort means the most gold on sale, or the week's change when that filter is on.
  const fallback = q.moved ? { key: "change" as AhSort, desc: true } : DEFAULT_SORT;
  const sort = q.sort ?? fallback;
  const sortHref = (key: AhSort, desc: boolean) => here({ sort: key === fallback.key && desc === fallback.desc ? undefined : { key, desc } });
  const orders = [
    { key: "value", desc: true, label: "Most gold on sale" },
    { key: "units", desc: true, label: "Most units" },
    { key: "min", desc: false, label: "Lowest buyout" },
    { key: "market", desc: false, label: "Lowest market value" },
    { key: "change", desc: true, label: "Biggest 7-day move" },
    { key: "name", desc: false, label: "Name A–Z" },
  ] as const;
  const controls: FilterControl[] = [
    {
      type: "menu", key: "region", label: "Region",
      options: [
        // Like Quality and Req. level, the region stays on the page it was picked on: a realm page keeps its realm.
        { label: "All regions", href: here({ region: undefined, ...(q.region && !slug ? { allRealms: true } : {}) }), on: !q.region, reset: true },
        ...(Object.keys(REGION_LABEL) as RegionFilter[]).map((region) => ({
          label: REGION_LABEL[region], href: here({ region }), on: q.region === region,
        })),
      ],
    },
    {
      type: "menu", key: "quality", label: "Quality",
      options: [
        { label: "Any quality", href: here({ quality: undefined }), on: !q.quality, reset: true },
        ...QUALITIES.filter((x) => qualityCount.has(x.id) || q.quality === x.slug).map((x) => ({
          label: x.name, className: x.id <= 5 ? QUALITY_TEXT[qualityToken(x.id)] : undefined,
          href: here({ quality: x.slug }), on: q.quality === x.slug, count: qualityCount.get(x.id) ?? 0,
        })),
      ],
    },
    {
      type: "menu", key: "lvl", label: "Req. level",
      options: [{ label: "Any level", href: here({ lvl: undefined }), on: !q.lvl, reset: true }, ...LEVEL_BRACKETS.map((b) => ({
        label: bracket(b), href: here({ lvl: b }), on: q.lvl?.min === b.min && q.lvl?.max === b.max,
      }))],
    },
    { type: "toggle", key: "moved", label: "Changed most", href: here({ moved: q.moved ? undefined : true }), on: Boolean(q.moved) },
    { type: "menu", key: "sort", label: "Sort", options: orders.map(({ key, desc, label }) => ({
      label, href: sortHref(key, desc), on: sort.key === key && sort.desc === desc,
    })) },
  ];
  // The search box keeps every other filter (not the page) as hidden fields.
  const keep = Object.fromEntries(new URLSearchParams(ahHref("", { ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const clearHref = ahHref(path, { house: q.house, region: q.region, ruleset: q.ruleset, allRealms: q.allRealms });

  const isOld = (row: BrowseRow["row"]) => isOldPrice(row.value.day, now);
  const listings = shown.some((b) => b.row.listings !== null);
  const columns: SparseColumn<BrowseRow>[] = [
    {
      key: "name", header: "Item", sortable: true,
      cell: ({ row }) => <ItemLink id={row.value.itemId} href={itemHref(row.realm, row.value.itemId, row.house)} tip={tips.get(row.value.itemId)} icon={icons.get(row.value.itemId)} names={names} />,
    },
    ...(showRealm ? [{ key: "realm", header: "Realm", nowrap: true, cell: ({ row }: BrowseRow) => <Link prefetch={false} href={ahHref(realmHref(row.realm), { house: q.house, region: q.region })} className="text-fg-2 hover:text-fg hover:underline underline-offset-4"><RealmName name={row.realm.name} /><span className="sr-only"> · {REGION_LABEL[realmRegion(row.realm.name) ?? "unknown"]}</span></Link> }] : []),
    // Every row is one house's price; with every house shown, the row says which.
    ...(!q.house ? [{ key: "house", header: "House", nowrap: true, cell: ({ row }: BrowseRow) => row.house }] : []),
    // ClientCoins: the page's flight data carries each price as a number, not a copy of the coins' markup.
    { key: "min", header: "Min buyout", numeric: true, sortable: true, cell: ({ row }) => <span className={isOld(row) ? "text-muted" : undefined}><ClientCoins copper={row.value.min} /></span> },
    { key: "market", header: "Market value", numeric: true, sortable: true, cell: ({ row }) => <span className={row.value.market === null || isOld(row) ? "text-muted" : undefined}><ClientCoins copper={row.value.market} /></span> },
    { key: "units", header: "Units", numeric: true, sortable: true, cell: ({ row }) => <span className={isOld(row) ? "text-muted" : undefined}>{`${row.value.quantity.toLocaleString("en-US")}${row.value.thin ? " (thin)" : ""}`}</span> },
    ...(listings ? [{ key: "listings", header: "Listings", numeric: true, sortable: true, cell: ({ row }: BrowseRow) => row.listings?.toLocaleString("en-US") ?? <span className="text-muted">—</span> }] : []),
    { key: "scan", header: "Price scan", cell: ({ row }) => <>
      <time className={`whitespace-nowrap ${isOld(row) ? "text-muted" : ""}`.trim()} dateTime={row.value.day}>{scanDayText(row.value.day)}</time>
      <span className="block whitespace-nowrap text-meta text-muted">{isOld(row) && <><span data-old-price className="font-medium text-fg-2">Old price</span> · </>}<Reporters n={row.value.reporters} /></span>
    </> },
    { key: "change", header: "7 days", numeric: true, sortable: true, cell: ({ row, move }) => (move ? <span className={move.change > 0 ? "text-accent" : "text-fg"}>{percent(move.change)}</span> : <NoMove reason={noWeekMoveReason(row, now)} />) },
    { key: "trend", header: <span className="sr-only">Trend</span>, cell: ({ row }) => <Sparkline points={row.points} now={now} /> },
    { key: "ilvl", header: "iLvl", numeric: true, sortable: true, cell: ({ row }) => tips.get(row.value.itemId)?.level || <span className="text-muted">—</span>, blank: ({ row }) => sort.key !== "ilvl" && !tips.get(row.value.itemId)?.level },
    { key: "req", header: "Req.", numeric: true, sortable: true, cell: ({ row }) => tips.get(row.value.itemId)?.required || <span className="text-muted">—</span>, blank: ({ row }) => sort.key !== "req" && !tips.get(row.value.itemId)?.required },
  ];

  const tree = categoryTree(rows, q, path);
  const categoryLabel = [q.cls?.label, q.sub ? q.sub.name ?? `Subclass ${q.sub.id}` : null, q.slot ? tree.flatMap((n) => n.children ?? []).flatMap((n) => n.children ?? []).find((n) => n.on)?.label : null]
    .filter(Boolean).join(" › ") || "All";
  const categoryNav = (
    <nav aria-label="Categories">
      <ul>
        <li>
          <Link
            href={ahHref(path, { ...q, cls: undefined, sub: undefined, slot: undefined, page: 1 })}
            aria-current={!q.cls ? "page" : undefined}
            className={`flex min-h-7 items-center rounded-control px-2 text-control hover:bg-panel hover:text-fg ${!q.cls ? "bg-panel font-medium text-fg" : "text-fg-2"}`}
          >
            All categories
          </Link>
        </li>
        {tree.map((node) => <TreeItem key={node.key} node={node} depth={0} />)}
      </ul>
    </nav>
  );
  let body;
  if (!stored) {
    body = <Card><p className="text-fg-2" role="status">Market values are unavailable right now. They are unrecorded, not zero.</p></Card>;
  } else if (rows.length === 0 && ruleset && AFTER_LAUNCH.has(ruleset) && !mapped.has(ruleset)) {
    body = <EmptyState message={`${rulesetName} opens after launch, and no realm is on ${rulesetName} yet.`} />;
  } else if (rows.length === 0 && ruleset) {
    body = <EmptyState message={`No public prices on ${rulesetName} realms${q.region ? ` in ${REGION_LABEL[q.region]}` : ""}${q.house ? ` in the ${q.house} auction house` : ""} yet: a price shows once 3 players scan the same item on one of them.`} />;
  } else if (otherRegion) {
    // The realm has prices, just not in the region picked: say that and link them. There is nothing to scan here.
    body = (
      <Card>
        <p className="text-fg-2" role="status">
          {realmLabel} is not in {REGION_LABEL[otherRegion]}, so this region filter hides its prices.{" "}
          <Link href={here({ region: undefined })} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Show its prices</Link>
        </p>
      </Card>
    );
  } else if (rows.length === 0) {
    const where = `${q.house ? `the ${q.house} auction house on ` : ""}${shownRealm ?? (q.house ? "any realm" : "")}${q.region && !shownRealm ? ` in ${REGION_LABEL[q.region]}` : ""}`;
    body = shownSlug
      ? <EmptyState count={stored.agreement(shownSlug, q.house)} message={`No public prices in ${where} yet: a price shows once 3 players scan the same item there.`} />
      : <EmptyState message={q.house
        ? `No public prices in ${where} yet: a price shows once 3 players scan the same item in that house.`
      : q.region ? `No public prices in ${REGION_LABEL[q.region]} yet: a price shows once 3 players scan the same item in one recorded market.`
      : "No realm has public prices yet: a realm shows here once 3 players scan the same item there."} count={pending[0]?.reporters ?? 0} />;
  } else {
    const empty = (
      <div className="flex flex-wrap items-center gap-2 py-4 text-cell text-fg-2">
        <span>No items match these filters.</span>
        <Link href={clearHref} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Clear filters</Link>
      </div>
    );
    body = (
      <DataTable
        dense
        caption={`${focus ? `${title}, ${shownRealm}` : title}, ${q.house ? `${q.house} auction house` : "each auction house apart"}: ${resultLabel}`}
        columns={filledColumns(columns, shown)}
        rows={shown}
        rowKey={({ row }) => `${row.realm.key}:${row.house}:${row.value.itemId}`}
        sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
        sortHref={(key, dir) => sortHref(key as AhSort, dir === "desc")}
        meta={({ row, move }) => <>
          <span>{showRealm ? <RealmName name={row.realm.name} /> : row.house}{showRealm && ` · ${row.house}`}</span>
          <span className="block">Buyout <ClientCoins copper={row.value.min} />{row.value.market !== null && <> · Market <ClientCoins copper={row.value.market} /></>}{move && ` · ${percent(move.change)}`}</span>
          <span className="block">{row.value.quantity.toLocaleString("en-US")} units · <time dateTime={row.value.day}>{scanDayText(row.value.day)}</time> · <Reporters n={row.value.reporters} />{isOld(row) && <> · <span data-old-price className="font-medium text-fg-2">Old price</span></>}</span>
        </>}
        empty={empty}
      />
    );
  }

  return (
    <Container width="data">
      {/* A rollup that could not be read: the edge keeps this render a minute, not its five. */}
      <EdgeDegraded when={!stored} />
      <article>
        <DataTitle
          title={realmName ? <RealmName name={realmName} /> : title}
          trail={trail}
          meta={state && (
            <Facts items={[
              // With no prices to show, the time says when the rollup was last read, not that anything changed.
              ...(slug
                ? [otherRegion ? `This realm isn't in ${REGION_LABEL[otherRegion]}` : newest ? `Newest scan ${scanDayText(newest)}` : "No public scan yet"]
                : rebuilt === null ? ["Rebuild time unrecorded"]
                : [<>{newest ? "Rebuilt" : "Checked"} <TimeAgo at={rebuilt} renderedAt={now.getTime()} />{newest && !focus && ` · newest scan ${scanDayText(newest)}`}</>]),
              ...(slug && board ? [`${count(board.reporters, "reporter")} this week`] : []),
              ...(!slug && realmsHere.length ? [count(realmsHere.length, "realm")] : []),
            ]} />
          )}
          aside={results.length > 0 && <div className="hidden sm:block">{strip}</div>}
        />
        {!slug && (
          <nav aria-label="Auction House tools" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line text-control">
            <span aria-current="page" className="inline-flex min-h-9 items-center border-b-2 border-accent font-medium text-fg">Addon prices</span>
            <Link href="/blizzard-auctions" className="inline-flex min-h-9 items-center text-fg-2 hover:text-fg">Blizzard prices</Link>
            <Link href={AUCTION_ACTIVITY} className="inline-flex min-h-9 items-center text-fg-2 hover:text-fg">My auction sales</Link>
            <Link href="#ah-contribute" className="inline-flex min-h-9 items-center text-fg-2 hover:text-fg">Share a scan</Link>
          </nav>
        )}
        <ScansPaused state={state} now={now} className="mb-3" />
        {hordeOnly && <p data-houses-note className="mb-3 text-sm text-fg-2">Alliance and Neutral houses have no scans yet; every public price comes from a Horde house.</p>}
        <form action={path} method="get" role="search" aria-label="Auction item lookup" className="mb-3 flex max-w-reading items-center gap-2">
          {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <label htmlFor="ah-q" className="sr-only">Search auction items by name or ID</label>
          <input
            id="ah-q" name="q" type="search" defaultValue={q.q ?? ""} maxLength={60} placeholder="Item name or ID"
            className={`ctl w-full min-w-0 border bg-panel px-3 text-fg placeholder:text-muted focus:border-accent focus:outline-none ${q.q ? "border-accent" : "border-edge"}`}
          />
          <button type="submit" className="btn btn-primary btn-sm shrink-0">Search</button>
        </form>
        <RealmHousePicker
          realms={realmsHere.map((b) => ({ slug: b.realm.slug, name: b.realm.name, count: b.items }))}
          realm={shownSlug}
          picked={!focus}
          house={q.house}
          href={pickHref}
          allRealms
          allHouses
          counts={counts}
          remember="link"
          linkBase={AH_PATH}
        />
        {focus && (
          <p data-realm-focus className="mt-2 text-meta text-fg-2">
            Showing <span className="text-fg">{shownRealm}</span>, the realm with the newest scan ({scanDayText(newestScanDay(focus.rows)!)}).{" "}
            <Link href={pickHref(null, q.house)} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Show all realms</Link>
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={realmHouseHref("/tools/professions", {}, slug, slug ? q.house ?? null : null)} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Plan profession materials</Link>
          <Link href={realmHouseHref("/tools/farming-routes", {}, slug, slug ? q.house ?? null : null)} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Compare farming spots</Link>
          {slug && stored && <Link href={changesHref({ slug }, q.house)} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Market changes this week</Link>}
        </div>
        {!slug && state && (
          <div className="mt-2">
            <Disclosure as="h2" summary="Rulesets and scan coverage" wide>
              <LinkTabs
                label="Ruleset"
                tabs={[{ href: here({ ruleset: undefined, allRealms: true }), label: <>All<span className="sr-only"> rulesets</span></>, current: !ruleset && !focus }, ...rulesetTabs]}
                aside={laterRulesets.length ? <span>{laterRulesets.map((r) => RULESET_LABEL[r]).join(", ")}: after launch</span> : undefined}
              />
              <p className="text-meta text-fg-2">Ruleset counts cover all auction houses in the selected region.</p>
              {summaryRows.length > 0 && (
                <RulesetSummaryTable rows={summaryRows} names={names} href={(r) => here({ ruleset: r, allRealms: undefined })} />
              )}
            </Disclosure>
          </div>
        )}
        <div className="mt-3 grid gap-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
          <aside aria-label="Browse" className="min-w-0">
            {/* A phone gets the tree as one closed control that names the current category; a wide screen keeps it as the left rail. */}
            <details data-category-control className="lg:hidden">
              <summary className={`ctl flex cursor-pointer list-none items-center gap-1.5 border px-3 [&::-webkit-details-marker]:hidden ${q.cls ? "border-accent text-fg" : "border-edge text-fg-2"}`}>
                <span className="min-w-0 flex-1 truncate">Category: <span className="text-fg">{categoryLabel}</span></span>
                <Icon name="chevron" className="shrink-0 text-muted" />
              </summary>
              <div className="mt-1 rounded-control border border-line bg-panel p-1">{categoryNav}</div>
            </details>
            <div className="hidden lg:block">{categoryNav}</div>
          </aside>
          <div className="min-w-0">
            <FilterBar label="Auction filters" controls={controls} active={activeFilters(q)} clearHref={clearHref} />
            {results.length > 0 && <p className="mt-2 text-meta text-muted sm:hidden">{resultLabel}</p>}
            <div className="mt-2">{body}</div>
            {pending.length > 0 && <PendingRealms realms={pending} href={(realm) => ahHref(realmHref(realm), { region: q.region })} />}
            {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
            <ReportersNote counts={shown.map((b) => b.row.value.reporters)} />
            {shown.some((b) => isOld(b.row)) && <p className="mt-1 text-meta text-muted">Old price: the last scan is more than {OLD_PRICE_DAYS} days old, so the price may have changed.</p>}
          </div>
        </div>
        <div className="mt-8 space-y-4">
          {!slug && (
            <nav aria-label="Market reports and tools" className="flex flex-wrap gap-x-4 gap-y-2 text-cell text-fg-2 [&_a]:underline [&_a]:decoration-edge [&_a]:underline-offset-4 [&_a:hover]:text-fg">
              <a href="/blizzard-auctions/cross-house">Compare Blackwater prices</a>
              <Link href="/tools/auctions/report">Community market report</Link>
              <a href="#market-deals">AH Ledger deals</a>
              <Link href="/tools/disenchanting">Disenchanting</Link>
            </nav>
          )}
          {!otherRegion && <Contribute />}
          <div>
            <Disclosure summary="How are market values made?">
              <p>{MARKET_RULE}</p>
              <p><Link href="/methodology#auctions" className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">How auction prices are made</Link></p>
            </Disclosure>
            <Disclosure summary="Why is my realm or house missing?">
              <p>A realm or house shows up once 3 reporters scan the same item there, or Everloot publishes its own scan. Reporters sharing an upload address count once. A scan carries prices and quantities.</p>
            </Disclosure>
            <Disclosure summary="Do different realm labels share an auction house?">
              <p>Forever uses regional ruleset communities. Everloot keeps each recorded realm label and auction house separate until their shared market is verified. Matching regions or PvP labels alone do not prove that prices come from the same market. Region filters use the region recorded in the realm name or the verified realm map; other records stay under Unknown region.</p>
            </Disclosure>
          </div>
        </div>
      </article>
    </Container>
  );
}
