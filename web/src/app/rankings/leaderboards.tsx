import GuildProgressionBoard from "@/components/progression/GuildProgressionBoard";
import type { GuildProgressionRank } from "@/lib/progression";
import Link from "@/components/Link";
import { Card, DataTable, LinkTabs, SectionHeading, Tooltip, type Column } from "@/components/ui";
import { ARMORY_BOARDS, ARMORY_METRICS, ARMORY_REGIONS, armoryBoardHref, GEAR_SCORE_HINT, armoryCharacterPath, armoryGuildPath, metricValue, readAt, readLine, regionLabel, type ArmoryMetric, type ArmoryRegion } from "@/lib/armory";
import type { ArmoryBoardRow, ArmoryGuildRow } from "@/lib/armory-store";
import { BOARD_PREVIEW, type CharacterBoard, type GuildGear } from "@/lib/leaderboards";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { ArmoryCredit, newest, RegionRuleset } from "../armory/parts";
import { BoardClass, BoardGuild, BoardMetric, BoardValue, RegionBoard } from "../armory/board-parts";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const number = (n: number) => n.toLocaleString("en-US");
const muted = (text: string) => <span className="text-muted">{text}</span>;
const unreachable = <p className="py-4 text-cell text-fg-2" role="status">{STORAGE_UNREACHABLE}</p>;

/** The hub's address for a character board and a region; the first board and both regions are the bare address. */
export function hubHref(metric: ArmoryMetric, region: ArmoryRegion | null): string {
  const params = new URLSearchParams();
  if (metric !== ARMORY_METRICS[0]) params.set("metric", metric);
  if (region) params.set("region", region);
  const s = params.toString();
  return s ? `/rankings?${s}` : "/rankings";
}

/** US and EU, US, or EU, in the URL: every board on the hub narrows to the region; the character board keeps its tab. */
export function RegionTabs({ region, metric }: { region: ArmoryRegion | null; metric: ArmoryMetric }) {
  return (
    <LinkTabs
      label="Region"
      tabs={[
        { label: "US and EU", href: hubHref(metric, null), current: region === null },
        ...ARMORY_REGIONS.map((r) => ({ label: regionLabel(r), href: hubHref(metric, r), current: region === r })),
      ]}
    />
  );
}

/** One character board at a time, its metric a tab; each region ranked on its own, side by side, each the top of its full list. */
export function CharacterBoards({ board, region }: { board: CharacterBoard; region: ArmoryRegion | null }) {
  const at = newest(board.regions.flatMap((b) => b.rows?.map((r) => r.fetchedAt) ?? []));
  const title = ARMORY_BOARDS[board.metric].title.toLowerCase();
  return (
    <section aria-labelledby="characters" className="space-y-3">
      <SectionHeading id="characters" note={`Top ${BOARD_PREVIEW} in each region among the characters Everloot has read from Blizzard's armory. A character's own page shows its rank within its region and ruleset.`} action={<ArmoryCredit at={at} />}>
        Characters
      </SectionHeading>
      <LinkTabs label="Character rankings" tabs={ARMORY_METRICS.map((m) => ({ label: ARMORY_BOARDS[m].title, href: hubHref(m, region), current: m === board.metric }))} />
      {(board.metric === "item-level" || board.metric === "gear-score") && <p className="text-meta text-muted">{GEAR_SCORE_HINT}</p>}
      <div className={`grid gap-4 ${board.regions.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {board.regions.map(({ region: r, rows }) => (
          <RegionBoard key={r} metric={board.metric} region={r} rows={rows}
            footer={<Link href={armoryBoardHref(board.metric, { region: r, ruleset: null })} className={link}>Top 100 {regionLabel(r)} by {title}</Link>} />
        ))}
      </div>
    </section>
  );
}

function GuildItemLevel({ guild: g }: { guild: ArmoryGuildRow }) {
  if (g.averageItemLevel === null) return muted("Not read");
  const when = readAt(g.fetchedAt);
  const value = metricValue("item-level", g.averageItemLevel);
  const label = `Average item level ${value} across the members the armory has read${when ? ` (${when})` : `. ${readLine(g.fetchedAt)}`}.`;
  return <Tooltip label={label}>{value}</Tooltip>;
}

const gearColumns: Column<ArmoryGuildRow>[] = [
  { key: "name", header: "Guild", cell: (g) => <Link href={armoryGuildPath(g.region, g.slug)} className={`${link} font-medium`}>{g.name}</Link> },
  { key: "where", header: "Region", nowrap: true, cell: (g) => <RegionRuleset region={g.region} ruleset={g.ruleset} /> },
  { key: "read", header: "Members read", numeric: true, cell: (g) => number(g.membersRead) },
  { key: "il", header: <Tooltip label="The average item level of the gear worn by the guild members the armory has read.">Avg item level</Tooltip>, numeric: true, cell: (g) => <GuildItemLevel guild={g} /> },
];

/**
 * The guild boards: gear (the armory) and progression (the linked-character rule, the only guild ladder); either may be
 * off. The guilds section on the hub (guild-section.tsx) holds them under its heading and search.
 */
export function GuildBoards({ gear, progression }: { gear: GuildGear | null; progression?: GuildProgressionRank[] }) {
  if (!gear && !progression?.length) return null;
  return (
    <div className="space-y-2">
      {gear && (
        <p className="text-meta text-muted">
          {gear.state === "ready" && gear.minRead !== undefined
            ? `Gear is the average item level of the members the armory has read, for guilds with at least ${gear.minRead} members read.`
            : "Gear is the average item level of the members the armory has read."}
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
                  columns={gearColumns}
                  rows={gear.rows}
                  rowKey={(g) => `${g.region}/${g.slug}`}
                  meta={(g) => <span className="flex flex-wrap items-center gap-2"><span>{regionLabel(g.region)} · {number(g.membersRead)} read</span><GuildItemLevel guild={g} /></span>}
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
    <SectionHeading id="best-of-class" note="The highest Gear Score read for each class, in the selected region.">Best of each class</SectionHeading>
    {rows === null ? unreachable : <Card padding="none"><DataTable dense caption="Best of each class by Gear Score"
      columns={[
        { key: "class", header: "Class", cell: (r) => <span className="flex flex-wrap items-center gap-2"><BoardClass row={r} /><Link href={armoryCharacterPath(r.region, r.slug)} className={link}>{r.name} {r.surname}</Link></span> },
        { key: "guild", header: "Guild", cell: (r) => <BoardGuild row={r} /> },
        { key: "region", header: "Region", cell: (r) => <RegionRuleset region={r.region} ruleset={r.ruleset} /> },
        { key: "value", header: <BoardMetric metric="gear-score" />, numeric: true, cell: (r) => <BoardValue row={r} metric="gear-score" top={Math.max(0, ...rows.map((r) => r.value))} /> },
      ]} rows={rows} rowKey={(r) => r.class}
      meta={(r) => <span className="flex flex-wrap items-center gap-2"><BoardGuild row={r} /><span>{regionLabel(r.region)}</span><span className="ml-auto"><BoardValue row={r} metric="gear-score" top={Math.max(0, ...rows.map((r) => r.value))} /></span></span>}
      empty={<p className="p-4 text-fg-2">No Gear Score read yet.</p>} /></Card>}
  </section>;
}
