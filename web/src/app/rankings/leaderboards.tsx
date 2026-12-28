import GuildProgressionBoard from "@/components/progression/GuildProgressionBoard";
import type { GuildProgressionRank } from "@/lib/progression";
import Link from "@/components/Link";
import ComparisonBar from "@/components/ui/ComparisonBar";
import { CLASS_BG, classColour } from "@/components/ui/class-colour";
import { Card, DataTable, LinkTabs, SectionHeading, Tooltip, type Column } from "@/components/ui";
import { ARMORY_BOARDS, ARMORY_REGIONS, armoryBoardHref, armoryGuildPath, boardRanks, FILE_LEVELS_NOTE, GEAR_SCORE_HINT, metricValue, rankable, readAt, readLine, regionLabel, type ArmoryRegion, type BoardRank } from "@/lib/armory";
import type { ArmoryBoardRow, ArmoryGuildRow } from "@/lib/armory-store";
import { BOARD_TOP, type BoardTop, type GuildGear } from "@/lib/leaderboards";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { ArmoryCredit, newest, RegionChip, RegionRuleset } from "../armory/parts";
import { BoardClass, BoardGuild, BoardMetric, BoardName, BoardValue, emptyBoardText, RankMark } from "../armory/board-parts";
import Portrait from "../armory/portrait";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const number = (n: number) => n.toLocaleString("en-US");
const muted = (text: string) => <span className="text-muted">{text}</span>;
const unreachable = <p className="py-4 text-cell text-fg-2" role="status">{STORAGE_UNREACHABLE}</p>;

/** The hub's address for a region; both regions are the bare address. */
export const hubHref = (region: ArmoryRegion | null) => (region ? `/rankings?region=${region}` : "/rankings");

/** US and EU, US, or EU, in the URL: every board on the hub narrows to the region. */
export function RegionTabs({ region }: { region: ArmoryRegion | null }) {
  return (
    <LinkTabs
      label="Region"
      tabs={[
        { label: "US and EU", href: hubHref(null), current: region === null },
        ...ARMORY_REGIONS.map((r) => ({ label: regionLabel(r), href: hubHref(r), current: region === r })),
      ]}
    />
  );
}

/** Ranks that hold ties: a row on the same value as the one above shares its rank. */
const ranksBy = <T,>(rows: readonly T[], valueOf: (row: T) => number | null, rankOf?: (row: T, i: number) => number) => {
  const ranks = boardRanks(rows, valueOf, rankOf);
  return new Map(rows.map((r, i) => [r, ranks[i]!]));
};

/** One board's card: what it ranks, its top three (rank badge, the name in its class colour, the region chip, the value) and View all. */
function BoardCard({ board: { metric, rows }, region, classIcons }: { board: BoardTop; region: ArmoryRegion | null; classIcons: Record<string, string> }) {
  const title = ARMORY_BOARDS[metric].title;
  const ranks = rows ? boardRanks(rows, (r) => r.value, (r) => r.rank) : [];
  const highest = Math.max(0, ...(rows?.map((r) => r.value) ?? []));
  return (
    <Card as="section" aria-labelledby={`board-card-${metric}`} padding="none">
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3">
        <h3 id={`board-card-${metric}`} className="text-h2-sm text-fg"><BoardMetric metric={metric} /></h3>
        {/* An empty board has no full list to link. */}
        {rows?.length ? <Link href={armoryBoardHref(metric, { region, ruleset: null })} className={`${link} shrink-0 text-control`}>View all<span className="sr-only">: {title}</span></Link> : null}
      </div>
      {rows === null ? <div className="px-4">{unreachable}</div>
        : rows.length === 0 ? <p className="px-4 py-3 text-cell text-fg-2">{emptyBoardText(metric, region)}</p>
        : (
          <ol aria-label={`${title}: top ${rows.length}`} className="mt-2 border-t border-line">
            {rows.map((r, i) => (
              <li key={`${r.region}/${r.slug}`} className="grid min-h-row grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2 text-cell last:border-b-0">
                <RankMark rank={ranks[i]!} unranked={!rankable(r.value)} />
                <div className="flex min-w-0 items-center gap-2">
                  <Portrait src={r.portrait} name={r.name} compact fallback={classIcons[r.class.toUpperCase()]} />
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
                    <BoardName row={r} />
                    <RegionChip region={r.region} />
                  </div>
                </div>
                <span className="text-right font-mono tabular-nums text-fg">{metricValue(metric, r.value)}</span>
                {rankable(r.value) && <div className="col-span-2 col-start-2"><ComparisonBar value={r.value} highest={highest} fill={classColour(CLASS_BG, r.class)} /></div>}
              </li>
            ))}
          </ol>
        )}
    </Card>
  );
}

/** Every character board as a card with its top three; each card's View all opens the full board in the region shown. */
export function BoardCards({ boards, region, classIcons = {} }: { boards: BoardTop[]; region: ArmoryRegion | null; classIcons?: Record<string, string> }) {
  const at = newest(boards.flatMap((b) => b.rows?.map((r) => r.fetchedAt) ?? []));
  const where = region ? `in ${regionLabel(region)}` : "with US and EU ranked together";
  return (
    <section aria-labelledby="characters" className="space-y-3">
      <SectionHeading id="characters" note={`Top ${BOARD_TOP} ${where}. Compare bars within each board. Equal values share a rank.`} action={<ArmoryCredit at={at} />}>
        Character boards
      </SectionHeading>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {boards.map((b) => <BoardCard key={b.metric} board={b} region={region} classIcons={classIcons} />)}
      </div>
      <p className="text-meta text-fg-2">{GEAR_SCORE_HINT} Character pages rank within their region and ruleset.</p>
    </section>
  );
}

function GuildItemLevel({ guild: g, highest }: { guild: ArmoryGuildRow; highest: number }) {
  if (g.averageItemLevel === null) return muted("Not read");
  const when = readAt(g.fetchedAt);
  const value = metricValue("item-level", g.averageItemLevel);
  const label = `Average item level ${value} across the members the armory has read${when ? ` (${when})` : `. ${readLine(g.fetchedAt)}`}.`;
  return <span className="inline-flex min-w-16 flex-col items-end">
    <Tooltip label={label}>{value}</Tooltip>
    <ComparisonBar value={g.averageItemLevel} highest={highest} fill={g.faction === "Alliance" ? "bg-faction-alliance" : g.faction === "Horde" ? "bg-faction-horde" : "bg-muted"} />
  </span>;
}

/** A guild's faction as a dot, as a character's is on the boards; the name beside it carries identity. */
const FactionDot = ({ faction }: { faction: string }) =>
  <span role="img" aria-label={faction} className={`h-2 w-2 shrink-0 rounded-full ${faction === "Alliance" ? "bg-faction-alliance" : faction === "Horde" ? "bg-faction-horde" : "bg-muted"}`} />;

const gearColumns = (ranks: Map<ArmoryGuildRow, BoardRank>, highest: number): Column<ArmoryGuildRow>[] => [
  {
    key: "name", header: "Guild",
    cell: (g) => (
      <span className="flex min-w-0 items-center gap-2">
        <RankMark rank={ranks.get(g)!} />
        <FactionDot faction={g.faction} />
        <Link href={armoryGuildPath(g.region, g.slug)} className={`${link} font-medium`}>{g.name}</Link>
      </span>
    ),
  },
  { key: "where", header: "Region", nowrap: true, cell: (g) => <RegionRuleset region={g.region} ruleset={g.ruleset} /> },
  { key: "read", header: "Members read", numeric: true, cell: (g) => number(g.membersRead) },
  { key: "il", header: <Tooltip label="The average item level of the gear worn by the guild members the armory has read.">Avg item level</Tooltip>, numeric: true, cell: (g) => <GuildItemLevel guild={g} highest={highest} /> },
];

/**
 * The guild boards: gear (the armory) and progression (the linked-character rule, the only guild ladder); either may be
 * off. The guilds section on the hub (guild-section.tsx) holds them under its heading and search.
 */
export function GuildBoards({ gear, progression }: { gear: GuildGear | null; progression?: GuildProgressionRank[] }) {
  if (!gear && !progression?.length) return null;
  const highest = Math.max(0, ...(gear?.state === "ready" ? gear.rows.map((g) => g.averageItemLevel ?? 0) : []));
  return (
    <div className="space-y-2">
      {gear && (
        <p className="text-meta text-muted">
          {gear.state === "ready" && gear.minRead !== undefined
            ? `Gear is the average item level of the members the armory has read, for guilds with at least ${gear.minRead} members read.`
            : "Gear is the average item level of the members the armory has read."}{" "}
          {FILE_LEVELS_NOTE}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {gear && (
          <Card as="section" aria-labelledby="board-guild-gear" padding="none">
            <h3 id="board-guild-gear" className="sr-only">Guilds by gear</h3>
            {gear.state === "unreachable" ? <div className="px-4">{unreachable}</div>
              : gear.state === "not-ready" ? <p className="px-4 py-3 text-cell text-fg-2">Counts start once the directory&apos;s database update is applied.</p>
              : (
                <DataTable
                  dense
                  caption={`Guilds by average item level, top ${gear.rows.length}`}
                  columns={gearColumns(ranksBy(gear.rows, (g) => g.averageItemLevel), highest)}
                  rows={gear.rows}
                  rowKey={(g) => `${g.region}/${g.slug}`}
                  meta={(g) => <span className="flex flex-wrap items-center gap-2"><span>{regionLabel(g.region)} · {number(g.membersRead)} read</span><GuildItemLevel guild={g} highest={highest} /></span>}
                  empty={<p className="px-4 py-3 text-cell text-fg-2">{gear.minRead === undefined ? "No guild with a member read here yet." : `No guild with ${gear.minRead} members read here yet.`}</p>}
                  toolbar={<h4 aria-hidden="true" className="px-4 pt-3 text-h2-sm text-fg">Gear</h4>}
                />
              )}
          </Card>
        )}
        <GuildProgressionBoard rows={progression} />
      </div>
    </div>
  );
}

/** Every class gets a place, even when its best character is outside the overall top 100. */
export function BestOfClass({ rows }: { rows: ArmoryBoardRow[] | null }) {
  return <section aria-labelledby="best-of-class" className="space-y-3">
    <SectionHeading id="best-of-class" note={`The highest Gear Score read for each class, in the selected region. ${FILE_LEVELS_NOTE}`}>Best of each class</SectionHeading>
    {rows === null ? unreachable : <Card padding="none"><DataTable dense caption="Best of each class by Gear Score"
      columns={[
        { key: "class", header: "Class", cell: (r) => <span className="flex flex-wrap items-center gap-2"><BoardClass row={r} /><BoardName row={r} /></span> },
        { key: "guild", header: "Guild", cell: (r) => <BoardGuild row={r} /> },
        { key: "region", header: "Region", cell: (r) => <RegionRuleset region={r.region} ruleset={r.ruleset} /> },
        { key: "value", header: <BoardMetric metric="gear-score" />, numeric: true, cell: (r) => <BoardValue row={r} metric="gear-score" top={Math.max(0, ...rows.map((r) => r.value))} /> },
      ]} rows={rows} rowKey={(r) => r.class}
      meta={(r) => <span className="flex flex-wrap items-center gap-2"><BoardGuild row={r} /><span>{regionLabel(r.region)}</span><span className="ml-auto"><BoardValue row={r} metric="gear-score" top={Math.max(0, ...rows.map((r) => r.value))} /></span></span>}
      empty={<p className="p-4 text-fg-2">No Gear Score read yet.</p>} /></Card>}
  </section>;
}
