import Link from "@/components/Link";
import { DataTable, EmptyState, Explainer, type Column } from "@/components/ui";
import type { BoardRow, loadOpenSourceBoard } from "@/lib/open-source-store";

export const openSourceRankings = "/rankings/open-source";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
export const seasonLabel = (season: string) => new Date(`${season}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

type Board = Awaited<ReturnType<typeof loadOpenSourceBoard>>;

function Contributor({ row }: { row: BoardRow }) {
  if (!row.credit) return <span>{row.login}</span>;
  const { handle, character_name, character_realm } = row.credit;
  return (
    <div>
      <Link className={link} href={`/u/${handle}`}>{row.login}</Link>
      {character_name && <div className="text-meta text-muted">{[character_name, character_realm].filter(Boolean).join(" · ")}</div>}
    </div>
  );
}

const columns: Column<BoardRow>[] = [
  { key: "contributor", header: "Contributor", cell: (row) => (
    <div className="flex items-baseline gap-2">
      <span className="font-mono text-meta text-muted">#{row.place}</span><Contributor row={row} />
    </div>
  ) },
  { key: "level", header: "Level", numeric: true, cell: (row) => row.level },
  { key: "streak", header: "Merge streak", nowrap: true, cell: (row) => `${row.streak} wk` },
  { key: "badges", header: "Badges", cell: (row) => row.badges.length ? row.badges.join(", ") : "—" },
  { key: "score", header: "XP", numeric: true, cell: (row) => row.xp.toLocaleString("en") },
];

export function ContributionBoard({ board, project, query = "", bots = false, preview = false }: {
  board: Board; project: string; query?: string; bots?: boolean; preview?: boolean;
}) {
  if (board.state === "pending") return <EmptyState message="The first GitHub activity snapshot is pending." />;
  if (board.state === "unavailable") return <EmptyState message="The season board is temporarily unavailable." />;
  const match = query.trim().toLowerCase();
  const rows = board.rows.filter(({ login, credit }) => !match || [login, credit?.handle, credit?.display_name, credit?.character_name].some((name) => name?.toLowerCase().includes(match)));
  const empty = match ? "No contributors match this search." : bots ? "No bot activity in this season." : "No contributors have joined this season yet.";
  return (
    <>
      <DataTable
        caption={`${project} ${bots ? "bot" : "contributor"} rankings`}
        columns={columns}
        dense
        stickyHeader={false}
        rows={preview ? rows.slice(0, 3) : rows}
        rowKey={(row) => String(row.place)}
        meta={(row) => [`${row.xp.toLocaleString("en")} XP`, `Level ${row.level}`, `${row.streak} wk streak`, ...row.badges].join(" · ")}
        empty={<EmptyState framed={false} message={empty} />}
      />
      <p className="mt-2 text-meta text-muted">GitHub activity through <time dateTime={board.computedAt}>{board.computedAt.slice(0, 16).replace("T", " ")} UTC</time>.</p>
    </>
  );
}

export function ScoringRules({ enabled }: { enabled: boolean }) {
  return (
    <Explainer summary="How XP and badges work">
      <p>A merged pull request earns its author 50 XP. Submitted reviews earn 15, closing an issue earns 10, and closing a pull request without merging earns 5. The first 200 comments earn 2 XP apiece and later comments earn 1. Default-branch commits earn 1 XP each, up to 500.</p>
      <p>Each active merge week adds 10% to contributor XP, up to 100%. Weeks start on Monday in UTC. Seasons reset at the start of each UTC month. GitHub bots have a separate board without the streak multiplier.</p>
      <p>Levels advance at 100, 500, 2,000, 5,000 and 10,000 XP. Badges recognize a first merge, 10 or 50 merges, 10 reviews, 10 issue closures, and four consecutive merge weeks.</p>
      {enabled && <p>Contributor credit is optional. <Link href="/settings#open-source" className={link}>Manage GitHub credit in Settings</Link>.</p>}
    </Explainer>
  );
}
