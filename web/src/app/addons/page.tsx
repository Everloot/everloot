import type { Metadata } from "next";
import Link from "@/components/Link";
import { pageMetadata } from "@/lib/seo";
import { trailFor } from "@/lib/breadcrumbs";
import { approvedAddon } from "@/data/addon-repos";
import { buildBoards, loadEcosystem, staleNote, starGainLabel, type EcosystemView, type ProjectView } from "@/lib/ecosystem";
import {
  boardHref, boardQuery, boardRows, changeSince, initials, logoUrl, sortBoard, TAG_LABEL,
  type BoardQuery, type BoardRow, type BoardSort, type Search,
} from "@/lib/addon-board";
import { Badge, Card, Container, DataTable, EmptyState, Explainer, FilterBar, LinkTabs, PageHeader, SectionHeading, type Column } from "@/components/ui";
import ComparisonBar from "@/components/ui/ComparisonBar";
import { utcDay, utcStamp } from "@/lib/time";

export const metadata: Metadata = {
  ...pageMetadata({ title: "WoW Forever Addons", description: "Find WoW: Forever addons and open-source tools. Compare reported installs, rising projects, recent activity and releases, with links to each project.", path: "/addons" }),
};
export const dynamic = "force-dynamic";

const EXT = "noopener noreferrer nofollow";
const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const dash = <span className="text-muted">—</span>;
const day = (iso: string) => utcDay(iso) ?? iso;
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Pages on this site for a project; the rest get the install profile when one exists. */
const OWN_PAGE: Record<string, string> = { everloot: "/addon", polestar: "/addons/polestar" };

function sitePage(row: BoardRow): string | null {
  const own = OWN_PAGE[row.project.id];
  if (own) return own;
  const name = row.project.addonNames[0];
  if (!name) return null;
  // Only an owner-approved folder has a page; the link uses the owner's spelling.
  const approved = approvedAddon(name);
  return approved ? `/addons/${encodeURIComponent(approved.name)}` : null;
}

/** Each directory ranking sorts the same set of projects. */
const RANKINGS: { sort: BoardSort; desc: boolean; label: string }[] = [
  { sort: "stars", desc: true, label: "GitHub stars" },
  { sort: "change", desc: true, label: "Stars gained" },
  { sort: "commits", desc: true, label: "Commits, 4 weeks" },
  { sort: "release", desc: true, label: "Newest release" },
  { sort: "updated", desc: true, label: "Recently updated" },
  { sort: "installs", desc: true, label: "Everloot installs" },
  { sort: "name", desc: false, label: "A to Z" },
];

/** The owner's GitHub picture over an initials tile: with no picture, or one that fails to load, the letters show. */
function Logo({ name, logo, size }: { name: string; logo: string | null; size: 24 | 40 }) {
  const box = size === 24 ? "h-6 w-6 text-[10px]" : "h-10 w-10 text-xs";
  return (
    <span aria-hidden="true" data-logo className={`relative inline-flex ${box} shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-canvas font-mono font-medium text-fg-2`}>
      {initials(name)}
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" width={size} height={size} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      )}
    </span>
  );
}

function CommunityLeaderboard({ view, now }: { view: EcosystemView; now: Date }) {
  const boards = buildBoards(view, now);
  // A board with nobody on it is left out, unless its counts could not be read: that is said.
  const highlights = [
    { id: "active", label: "Default-branch commits in 4 weeks", value: (p: ProjectView) => p.metrics?.commits4w ?? null },
    { id: "rising", label: "Recent GitHub star gains", value: (p: ProjectView) => p.starGain7d?.change ?? null },
    { id: "installed", label: "Reported by Everloot installs", value: (p: ProjectView) => p.installs,
      unread: view.installsAvailable ? undefined : "Install counts are unavailable right now." },
  ].map((h) => ({ ...h, board: boards.find((b) => b.id === h.id)! })).filter((h) => h.board.rows.length > 0 || h.unread);
  if (!highlights.length) return null;

  return (
    <section aria-labelledby="community-leaderboard" className="mb-8">
      <SectionHeading
        id="community-leaderboard"
        action={<div className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href="#project-directory" className={link}>Browse projects</Link>
          <Link href="/addons/ecosystem#boards" className={link}>More boards</Link>
        </div>}
      >Community leaderboard</SectionHeading>
      <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:grid-rows-[auto_1fr]">
        {highlights.map(({ id, label, value, unread, board }) => {
          const leaders = board.rows.slice(0, 3);
          const highest = leaders[0] ? value(leaders[0].project) ?? 0 : 0;
          const comparable = leaders.length > 1 && (id !== "rising" ||
            leaders.every(({ project }) => project.starGain7d?.since === leaders[0].project.starGain7d?.since));
          return (
            <Card as="section" padding="sm" key={id} aria-labelledby={`leaderboard-${id}`} className={id === "active" ? "sm:row-span-2" : undefined}>
              <h3 id={`leaderboard-${id}`} className="font-semibold text-fg">
                <Link href={`/addons/ecosystem#board-${id}`} className={link}>{board.title}</Link>
              </h3>
              <p className="mt-1 text-meta text-muted">{label}</p>
              {leaders.length ? (
                <ol role="list" className="mt-2 divide-y divide-line">
                  {leaders.map(({ project, display }, index) => (
                    <li key={project.id} className="grid grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 py-2">
                      <span aria-hidden="true" className="text-center font-mono text-xs tabular-nums text-muted">{index + 1}</span>
                      <Link href={`/addons/ecosystem#project-${project.id}`} className={`flex min-h-8 min-w-0 items-center gap-2 text-cell ${link}`}>
                        <Logo name={project.name} logo={logoUrl(project.repo)} size={24} />
                        <span className="[overflow-wrap:anywhere]">{project.name}</span>
                      </Link>
                      <div className="col-start-2 space-y-1.5">
                        <p className="font-mono text-xs tabular-nums text-fg-2">{display}</p>
                        {comparable && <ComparisonBar value={value(project)} highest={highest} />}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : <p className="mt-4 text-cell text-fg-2">{unread}</p>}
            </Card>
          );
        })}
      </div>
    </section>
  );
}

function selectedMetric(row: BoardRow, sort: BoardSort): string | null {
  switch (sort) {
    case "stars": return row.stars === null ? null : plural(row.stars, "star", "stars");
    case "change": return row.change === null || !row.changeSince ? null : starGainLabel({ change: row.change, since: row.changeSince });
    case "commits": return row.commits4w === null ? null : `${plural(row.commits4w, "commit", "commits")} in 4 weeks`;
    case "release": return row.release ? `${row.release.tag} · ${day(row.release.date)}` : null;
    case "updated": return row.updated ? `updated ${day(row.updated)}` : null;
    case "installs": return row.installs === null ? null : plural(row.installs, "reported install", "reported installs");
    case "name": return row.project.kind === "addon" ? "Addon" : "Tool";
  }
}

function columns(q: BoardQuery, showChange: boolean, showInstalls: boolean): Column<BoardRow>[] {
  const cards = (row: BoardRow) => `${boardHref({ ...q, view: "cards" })}#addon-${row.project.id}`;
  return [
    {
      // The rank sits in the first cell, so on a phone (where only the first column shows) it stays in view.
      key: "name", header: "Addon", sortable: true,
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          <span className="w-5 shrink-0 text-right font-mono tabular-nums text-muted">{r.rank}</span>
          <Logo name={r.project.name} logo={r.logo} size={24} />
          <span className="min-w-0">
            <Link href={cards(r)} className={`font-medium ${link}`}>{r.project.name}</Link>
            {r.owner && <span className="ml-2 hidden text-cell-2 text-muted sm:inline">{r.owner}</span>}
          </span>
        </span>
      ),
    },
    { key: "kind", header: "Type", nowrap: true, cell: (r) => (r.project.kind === "addon" ? "Addon" : "Tool") },
    { key: "stars", header: "Stars", numeric: true, sortable: true, cell: (r) => r.stars ?? dash },
    ...(showChange ? [{ key: "change", header: "Change", numeric: true, sortable: true, cell: (r: BoardRow) => (r.change === null ? dash : <span className={r.change > 0 ? "text-accent" : "text-muted"}>{signed(r.change)}</span>) }] : []),
    { key: "commits", header: "Commits, 4 wk", numeric: true, sortable: true, cell: (r) => r.commits4w ?? dash },
    { key: "release", header: "Latest release", numeric: true, sortable: true, cell: (r) => (r.release ? <span title={r.release.tag}>{day(r.release.date)}</span> : dash) },
    { key: "updated", header: "Updated", numeric: true, sortable: true, cell: (r) => (r.updated ? day(r.updated) : dash) },
    ...(showInstalls ? [{ key: "installs", header: "Installs", numeric: true, sortable: true, cell: (r: BoardRow) => r.installs ?? dash }] : []),
  ];
}

function AddonCard({ row, showChange, showInstalls }: { row: BoardRow; showChange: boolean; showInstalls: boolean }) {
  const p = row.project;
  const source = p.addonNames[0] ? approvedAddon(p.addonNames[0])?.source : undefined;
  const page = sitePage(row);
  const tags = [p.kind === "addon" ? "Addon" : "Tool", ...p.badges.map((b) => TAG_LABEL[b]).filter((t): t is string => Boolean(t))];
  const facts: [string, React.ReactNode][] = [
    ["Stars", row.stars === null ? dash : <>{row.stars}{showChange && row.change !== null && <span className={`ml-1 ${row.change > 0 ? "text-accent" : "text-muted"}`}>{signed(row.change)}</span>}</>],
    ["Commits, 4 wk", row.commits4w ?? dash],
    ["Latest release", row.release ? <>{row.release.tag} <span className="text-muted">{day(row.release.date)}</span></> : dash],
    ["Updated", row.updated ? day(row.updated) : dash],
    ...(showInstalls ? [["Installs", row.installs ?? dash] as [string, React.ReactNode]] : []),
  ];
  return (
    <Card as="li" padding="sm" id={`addon-${p.id}`} className="flex scroll-mt-24 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Logo name={p.name} logo={row.logo} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-cell font-medium text-fg">{p.name}</h2>
          {row.owner && <p className="truncate text-cell-2 text-muted">{row.owner}</p>}
        </div>
        <span className="font-mono text-cell-2 tabular-nums text-muted">#{row.rank}</span>
      </div>
      {row.description ? <p className="text-cell text-fg-2">{row.description}</p> : <p className="text-cell text-muted">No description yet.</p>}
      <div className="flex flex-wrap gap-1.5">{tags.map((t) => <Badge key={t} tone="neutral">{t}</Badge>)}</div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-cell-2 text-muted">{label}</dt>
            <dd className="font-mono text-cell tabular-nums text-fg [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex flex-wrap gap-x-4 text-cell">
        <a href={p.url} rel={EXT} className={`inline-flex min-h-8 items-center ${link}`}>GitHub<span className="sr-only"> repository of {p.name}</span></a>
        {source?.curseforge && <a href={source.curseforge} rel={EXT} className={`inline-flex min-h-8 items-center ${link}`}>CurseForge<span className="sr-only"> page of {p.name}</span></a>}
        {source?.wago && <a href={source.wago} rel={EXT} className={`inline-flex min-h-8 items-center ${link}`}>Wago<span className="sr-only"> page of {p.name}</span></a>}
        {page && <Link href={page} className={`inline-flex min-h-8 items-center ${link}`}>On Everloot<span className="sr-only">: {p.name}</span></Link>}
      </div>
    </Card>
  );
}

export default async function AddonsPage(props: { searchParams?: Promise<Search> }) {
  const q = boardQuery((await props?.searchParams) ?? {});
  const now = new Date();
  const view = await loadEcosystem(now);
  const all = boardRows(view);
  const since = changeSince(all);
  const stale = staleNote(view.refreshedAt, now);
  const showChange = since !== null;
  // No project has a reportable count yet: the column would be dashes.
  const showInstalls = view.installsAvailable && all.some((r) => r.installs !== null);
  // A sort on a column this page is not showing falls back to the default ranking.
  const sort = (q.sort === "change" && !showChange) || (q.sort === "installs" && !showInstalls) ? { ...q, sort: "stars" as const, desc: true } : q;
  const rows = sortBoard(all.filter((r) => !sort.kind || r.project.kind === sort.kind), sort.sort, sort.desc);
  const here = (over: Partial<BoardQuery>) => boardHref({ ...sort, ...over });
  const count = (kind: "addon" | "tool") => all.filter((r) => r.project.kind === kind).length;
  const rankings = RANKINGS.filter((r) => (r.sort !== "change" || showChange) && (r.sort !== "installs" || showInstalls));
  const ranking = rankings.find((r) => r.sort === sort.sort)?.label ?? "GitHub stars";

  return (
    <Container width="data">
      <article>
        <PageHeader
          trail={trailFor("/addons")!}
          title="Addons"
          lede="Find addons and open-source tools built for WoW: Forever. See what players run and what maintainers are working on."
          meta={<span className="font-mono text-xs">{plural(all.length, "project", "projects")}{view.refreshedAt && ` · updated ${utcStamp(view.refreshedAt)}`}{stale && ` · ${stale}`}</span>}
        />

        {q.view === "leaderboard" && !q.kind && q.sort === "stars" && q.desc && <CommunityLeaderboard view={view} now={now} />}

        <div id="project-directory" className="grid scroll-mt-24 gap-4 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-6">
          <nav aria-label="Rankings" className="min-w-0">
            <h2 className="mb-1 text-th text-muted">Rank by</h2>
            <ul className="flex flex-wrap gap-x-1 lg:flex-col">
              {rankings.map((r) => {
                const on = r.sort === sort.sort;
                return (
                  <li key={r.sort}>
                    <Link
                      href={here({ sort: r.sort, desc: r.desc })}
                      aria-current={on ? "page" : undefined}
                      className={`flex min-h-8 items-center rounded-control px-2 text-control ${on ? "bg-panel text-fg" : "text-fg-2 hover:text-fg"}`}
                    >
                      {r.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="min-w-0">
            <LinkTabs
              label="View"
              tabs={[
                { href: here({ view: "leaderboard" }), label: "Leaderboard", current: sort.view === "leaderboard" },
                { href: here({ view: "cards" }), label: "Cards", current: sort.view === "cards" },
              ]}
              aside={<span className="text-meta text-muted">{showChange ? `Change: stars since ${day(since!)}` : "No star history yet, so no change column"}</span>}
            />
            <div className="mt-2">
              <FilterBar
                label="Addon filters"
                controls={[{
                  type: "menu", key: "kind", label: "Type",
                  options: [
                    { label: "All", href: here({ kind: undefined }), on: !sort.kind, reset: true, count: all.length },
                    { label: "Addons", href: here({ kind: "addon" }), on: sort.kind === "addon", count: count("addon") },
                    { label: "Tools", href: here({ kind: "tool" }), on: sort.kind === "tool", count: count("tool") },
                  ],
                }]}
                active={sort.kind ? 1 : 0}
                clearHref={here({ kind: undefined })}
                aside={<span className="text-meta text-muted">{plural(rows.length, "project", "projects")} · {ranking}{sort.desc ? "" : ", low first"}</span>}
              />
            </div>

            <div className="mt-2">
              {sort.view === "cards" ? (
                rows.length === 0 ? (
                  <EmptyState framed={false} message="No projects match this filter." />
                ) : (
                  <ul aria-label={`Projects by ${ranking}`} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {rows.map((row) => <AddonCard key={row.project.id} row={row} showChange={showChange} showInstalls={showInstalls} />)}
                  </ul>
                )
              ) : (
                <DataTable
                  dense
                  caption={`Addons and tools by ${ranking}`}
                  columns={columns(sort, showChange, showInstalls)}
                  rows={rows}
                  rowKey={(r) => r.project.id}
                  sort={{ key: sort.sort, direction: sort.desc ? "desc" : "asc" }}
                  sortHref={(key, dir) => here({ sort: key as BoardSort, desc: dir === "desc" })}
                  meta={(r) => [
                    r.owner,
                    selectedMetric(r, sort.sort) ?? "No data for this ranking",
                    sort.sort === "stars" && showChange ? selectedMetric(r, "change") : null,
                  ].filter(Boolean).join(" · ")}
                  empty={<EmptyState framed={false} message="No projects match this filter." />}
                />
              )}
            </div>

            <p className="mt-4 text-cell text-fg-2">
              Everloot&apos;s own addon is listed like any other; the rest are made by their own authors.{" "}
              <Link href="/addons/popular" className={link}>Addons players run</Link>
              {" · "}
              <Link href="/addons/ecosystem" className={link}>Addon tracker</Link>
              {" · "}
              <Link href="/addons/ecosystem#add" className={link}>Suggest a project</Link>
              {" · "}
              <Link href="/addons/polestar/packs" className={link}>Polestar guide packs</Link>
            </p>

            <Explainer summary="How the ranking works">
              <p>The directory opens in GitHub star order. The community boards use their own rules for installs, activity, star gains, releases and maintenance.</p>
              <p>A profile page, its title and download links appear only for a project checked by hand and added to the owner-approved list.</p>
              <p><Link href="/docs/guides/addon-directory" className={link}>How to get listed and how the ranking works</Link>, including the full counting and privacy rules.</p>
            </Explainer>
          </div>
        </div>
      </article>
    </Container>
  );
}
