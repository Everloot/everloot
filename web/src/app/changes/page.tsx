import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import AdSlot from "@/components/AdSlot";
import EdgeDegraded from "@/components/EdgeDegraded";
import JsonLd from "@/components/JsonLd";
import { Card, Container, DataTitle, Facts, FilterBar, ResultStrip, SectionHeading, type FilterControl, stripBelow } from "@/components/ui";
import { CHANGE_FILTERS, TYPE_LABEL, filterTimeline, foldTitleDay, forumRegions, loadTimeline, newestFirst, parseFilter, postDay, timelineDegraded, type ChangeEntry, type ChangeFilter } from "@/lib/changes";
import { latestBuildLine } from "@/lib/changes-facts";
import { loadSiteAssets, siteAssetsFailed } from "@/lib/game-assets";
import { changesJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/seo";
import { mentionIndex, siteSpellNames } from "@/lib/spell-mentions";
import { listHref, listQuery, NoMatches, PER_PAGE, sortParam, type ListQuery, type Search } from "../database/list-parts";
import { metadata as notFoundMetadata } from "../not-found";
import ChangeFeed from "./change-feed";
import { buildEntityChanges } from "./build-entity-changes";

type Props = { searchParams: Promise<Search> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = changesQuery((await searchParams) ?? {});
  if (!q || (q.page > 1 && q.page > pageCount(foldTitleDay(matchingEntries(await loadTimeline(), q)).length))) return notFoundMetadata;
  return pageMetadata({ title: "WoW Forever Patch Notes and Blizzard Posts", description: "New WoW: Forever builds, hotfixes and Blizzard blue posts, newest first. Each post has a page linking the original; builds are dated as Everloot first saw them.", path: "/changes", image: "/changes/opengraph-image" });
}

const TITLE = "Changes";
const LEAD = "Blue posts, hotfixes and new game builds, newest first.";
const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

const DAY_MS = 86_400_000;

const SORTS = ["date", "type", "title", "author", "source"] as const;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT = { key: "date" as Sort, desc: true };

const TYPE_FILTER_LABEL: Record<ChangeFilter, string> = { all: "Any type", posts: "Blue posts", hotfixes: "Hotfixes", builds: "Builds" };
const GAMES = { forever: "WoW: Forever", classic: "WoW Classic", retail: "WoW (retail)", all: "All games" } as const;
type Game = keyof typeof GAMES;
const REGIONS = { us: "US forum", eu: "EU forum" } as const;
type Region = keyof typeof REGIONS;
const DAYS = { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days", 365: "Last year" } as const;
type Days = keyof typeof DAYS;

interface ChangesQuery extends ListQuery<Sort> { show: ChangeFilter; game: Game; region?: Region; author?: string; days?: Days }

const one = (search: Search, k: string) => (typeof search[k] === "string" ? (search[k] as string) : undefined);

/**
 * The filters from the URL: `q`, `show=posts|hotfixes|builds`, `game=classic|retail|all` (Forever when absent),
 * `region=us|eu`, `author=`, `days=7|30|90|365`, `sort`, `page`. An unknown filter value is ignored, as the old
 * links did; a malformed sort or page is a 404, as on the database lists.
 */
function changesQuery(search: Search): ChangesQuery | null {
  const base = listQuery(search, SORTS);
  if (!base) return null;
  const game = one(search, "game"), region = one(search, "region"), days = Number(one(search, "days"));
  const author = one(search, "author")?.trim().slice(0, 100);
  return {
    ...base,
    show: parseFilter(one(search, "show")),
    game: game === "classic" || game === "retail" || game === "all" ? game : "forever",
    ...(region === "us" || region === "eu" ? { region } : {}),
    ...(author ? { author } : {}),
    ...(days in DAYS ? { days: days as Days } : {}),
  };
}

const href = (q: Partial<ChangesQuery>) => listHref("/changes", [
  ["q", q.q], ["show", q.show && q.show !== "all" ? q.show : undefined], ["game", q.game && q.game !== "forever" ? q.game : undefined],
  ["region", q.region], ["author", q.author], ["days", q.days ? String(q.days) : undefined], ["sort", sortParam(q.sort)],
  ["page", q.page && q.page > 1 ? String(q.page) : undefined],
]);
const active = (q: ChangesQuery) => [q.q, q.show !== "all", q.game !== "forever", q.region, q.author, q.days].filter(Boolean).length;

/** The source sort keeps the category of manually curated entries. */
const SOURCE_LABEL = (e: ChangeEntry) => e.type === "build" ? "" : e.source === "bluesky" ? "Bluesky" : e.source === "news" ? "Blizzard News" : e.source === "manual" ? e.category || "Everloot"
  : `${forumRegions(e).map((r) => r.toUpperCase()).join(" · ")} forum`;
/** The announcement and its regional copies, for the filters that look inside them. */
const copiesOf = (e: ChangeEntry) => [e, ...(e.copies ?? [])];

const pageCount = (count: number) => Math.max(1, Math.ceil(count / PER_PAGE));
const utcCutoff = (now: number, days: number) => new Date(now - days * DAY_MS).toISOString().slice(0, 10);

function matchingEntries(entries: ChangeEntry[], q: ChangesQuery, now = Date.now()) {
  const text = q.q?.toLowerCase();
  const since = q.days ? utcCutoff(now, q.days) : undefined;
  return filterTimeline(entries, q.show, q.game === "all" ? undefined : q.game).filter((e) =>
    (!text || copiesOf(e).some((c) => [c.title, c.excerpt, c.summary, c.author, c.category, c.version].some((s) => s?.toLowerCase().includes(text))))
    && (!q.region || (e.source === "forum" && forumRegions(e).includes(q.region)))
    && (!q.author || copiesOf(e).some((c) => c.author === q.author))
    && (!since || postDay(e) >= since));
}

export default async function ChangesPage({ searchParams }: Props) {
  const q = changesQuery((await searchParams) ?? {});
  if (!q) notFound();
  const all = await loadTimeline();
  const scope = filterTimeline(all, "all", q.game === "all" ? undefined : q.game);
  const now = Date.now();
  const weekAgo = utcCutoff(now, 7);
  const today = utcCutoff(now, 0);
  const recentHotfixes = foldTitleDay(filterTimeline(scope, "hotfixes").filter((e) => {
    const day = postDay(e);
    return day >= weekAgo && day <= today;
  })).length;
  const matched = matchingEntries(scope, q, now);
  const sort = q.sort ?? DEFAULT_SORT;
  const key = (e: ChangeEntry) => sort.key === "type" ? TYPE_LABEL[e.type] : sort.key === "title" ? e.title.toLowerCase()
    : sort.key === "author" ? e.author?.toLowerCase() ?? null : sort.key === "source" ? SOURCE_LABEL(e) || null : `${postDay(e)} ${e.at}`;
  const dir = sort.desc ? -1 : 1;
  // Empty keys last either way; ties newest first. Dates go by the day a card shows (postDay), then posting time.
  const compare = (a: ChangeEntry, b: ChangeEntry) => {
    const ka = key(a), kb = key(b);
    const c = ka === kb ? 0 : ka === null ? 1 : kb === null ? -1 : ka.localeCompare(kb) * dir;
    return c || newestFirst(a, b);
  };
  // One card per title and day: the replies Blizzard posts in a thread that day all carry its title.
  const folded = foldTitleDay(matched.sort(compare));
  // A rewritten opener can fold into its reply, which has a different posting time.
  folded.sort((a, b) => compare(a.entry, b.entry));
  const pages = pageCount(folded.length);
  if (q.page > pages) notFound();
  const shown = folded.slice((q.page - 1) * PER_PAGE, q.page * PER_PAGE);
  const here = (over: Partial<ChangesQuery>) => href({ ...q, page: 1, ...over });

  // The game's icon and tooltip on spells the posts name, only when the asset URL is set and the upload has them.
  const [assets, changesByBuild] = await Promise.all([loadSiteAssets(), buildEntityChanges(shown.map(({ entry }) => entry))]);
  const index = mentionIndex(assets, assets ? await siteSpellNames() : []);
  // The bundled posts or no spell art (a store outage): the edge keeps this render a minute, not its five.
  const degraded = siteAssetsFailed(assets) || await timelineDegraded();

  const sortOptions: [string, Sort, boolean][] = [["Newest first", "date", true], ["Oldest first", "date", false], ["Type", "type", false], ["Title", "title", false], ["Author", "author", false], ["Where", "source", false]];

  const count = (over: Partial<ChangesQuery>) => foldTitleDay(matchingEntries(scope, { ...q, ...over }, now)).length;
  // Each author's count is the cards the list would show filtered to them, like the Type and Region counts.
  const authors = [...new Set(scope.flatMap((e) => copiesOf(e).map((c) => c.author)))]
    .filter((a): a is string => !!a)
    .map((a): [string, number] => [a, count({ author: a })])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const controls: FilterControl[] = [
    {
      type: "menu", key: "show", label: "Type",
      options: CHANGE_FILTERS.map((f) => ({
        label: TYPE_FILTER_LABEL[f], href: here({ show: f }), on: q.show === f, ...(f === "all" ? { reset: true } : { count: count({ show: f }) }),
      })),
    },
    {
      type: "menu", key: "game", label: "Game",
      options: (Object.keys(GAMES) as Game[]).map((g) => ({ label: GAMES[g], href: here({ game: g }), on: q.game === g, reset: g === "forever" })),
    },
    {
      type: "menu", key: "region", label: "Region",
      options: [{ label: "Any region", href: here({ region: undefined }), on: !q.region, reset: true }, ...(Object.keys(REGIONS) as Region[]).map((r) => ({
        label: REGIONS[r], href: here({ region: r }), on: q.region === r, count: count({ region: r }),
      }))],
    },
    {
      type: "menu", key: "days", label: "Date",
      options: [{ label: "Any date", href: here({ days: undefined }), on: !q.days, reset: true }, ...(Object.keys(DAYS).map(Number) as Days[]).map((d) => ({
        label: DAYS[d], href: here({ days: d }), on: q.days === d,
      }))],
    },
    {
      type: "menu", key: "author", label: "Author",
      options: [{ label: "Any author", href: here({ author: undefined }), on: !q.author, reset: true }, ...authors.map(([a, n]) => ({
        label: a, href: here({ author: a }), on: q.author === a, count: n,
      }))],
    },
    {
      type: "menu", key: "sort", label: "Sort",
      options: sortOptions.map(([label, key, desc]) => ({
        label, href: here({ sort: key === DEFAULT_SORT.key && desc === DEFAULT_SORT.desc ? undefined : { key, desc } }), on: sort.key === key && sort.desc === desc,
        ...(key === DEFAULT_SORT.key && desc === DEFAULT_SORT.desc ? { reset: true } : {}),
      })),
    },
  ];
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={folded.length} noun={folded.length === 1 ? "entry" : "entries"} page={q.page} perPage={PER_PAGE} href={(page) => href({ ...q, page })} label="Change pages" />;
  const chips = [
    ...(q.q ? [{ label: `Search: ${q.q}`, href: here({ q: undefined }) }] : []),
    ...(q.show !== "all" ? [{ label: TYPE_FILTER_LABEL[q.show], href: here({ show: "all" }) }] : []),
    ...(q.game !== "forever" ? [{ label: GAMES[q.game], href: here({ game: "forever" }) }] : []),
    ...(q.region ? [{ label: REGIONS[q.region], href: here({ region: undefined }) }] : []),
    ...(q.days ? [{ label: DAYS[q.days], href: here({ days: undefined }) }] : []),
    ...(q.author ? [{ label: `Author: ${q.author}`, href: here({ author: undefined }) }] : []),
    ...(q.sort && (sort.key !== DEFAULT_SORT.key || !sort.desc)
      ? [{ label: `Sort: ${sortOptions.find(([, key, desc]) => key === sort.key && desc === sort.desc)?.[0] ?? `${sort.key} (descending)`}`, href: here({ sort: undefined }) }]
      : []),
  ];
  const empty = active(q) > 0
    ? <NoMatches noun="entries" chips={[]} count={active(q)} clearHref="/changes" />
    : <p data-empty-state className="py-4 text-cell text-fg-2">Nothing recorded yet. New entries appear after the next check.</p>;
  const activeFilters = chips.length > 0 && (
    <div data-active-filters className="border-t border-line pt-2 lg:pt-3">
      <SectionHeading size="data">Active filters</SectionHeading>
      <ul className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <li key={chip.href} className="min-w-0">
            <Link href={chip.href} className="inline-flex max-w-full items-center gap-1 rounded-full border border-edge px-2 py-1 text-cell-2 text-fg-2 hover:border-fg-2 hover:text-fg">
              <span className="[overflow-wrap:anywhere]">{chip.label}</span>
              <span aria-hidden="true">×</span><span className="sr-only">(remove)</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <Container width="data">
      <EdgeDegraded when={degraded} />
      <article>
        <JsonLd data={changesJsonLd({ name: TITLE, description: LEAD, path: "/changes", entries: shown.map(({ entry: e }) => e.source === "manual" ? { ...e, at: e.at.slice(0, 10), author: "Everloot" } : e) })} />
        <DataTitle
          title={TITLE}
          meta={LEAD}
          aside={strip}
        />
        <FilterBar
          label="Change filters"
          search={{ action: "/changes", value: q.q, placeholder: "Title, text or author", label: "Search changes", keep }}
          controls={controls}
          active={active(q)}
          clearHref="/changes"
        >
          {activeFilters && <div className="w-full lg:hidden">{activeFilters}</div>}
        </FilterBar>
        <div className="mt-2 grid gap-3 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-6">
          <aside data-change-rail aria-label="Changes summary" className="min-w-0 lg:col-start-2 lg:row-start-1">
            <Card padding="none" className="p-2 lg:p-4">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 lg:block">
                <p className="text-meta text-fg lg:text-cell">{latestBuildLine(all)}</p>
                <div className="[&>dl]:columns-1 max-lg:[&_dt]:shrink max-lg:[&_dl>div]:border-0 lg:mt-2">
                  <Facts layout="list" items={[{ label: "Hotfix entries in the last 7 days", value: <span className="font-mono">{recentHotfixes}</span>, numeric: true }]} />
                </div>
              </div>
              <nav aria-label="More updates" className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-meta lg:mt-3">
                <a href="/changes/feed.xml" className={LINK}>RSS</a>
                <Link href="/news" className={LINK}>Everloot news</Link>
                <Link href="/database/recent" className={LINK}>New public facts</Link>
              </nav>
              {activeFilters && <div className="mt-3 hidden lg:block">{activeFilters}</div>}
            </Card>
          </aside>
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            {shown.length > 0
              ? <ChangeFeed rows={shown} index={index} label={`Changes, ${GAMES[q.game]}: ${folded.length}`} showGame={q.game === "all"} changesByBuild={changesByBuild} />
              : empty}
            {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
          </div>
        </div>
        <AdSlot slot="inContent" />
      </article>
    </Container>
  );
}
