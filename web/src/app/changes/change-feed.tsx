import Link from "@/components/Link";
import { Badge, Card, SectionHeading } from "@/components/ui";
import { GAME_LABEL, TYPE_LABEL, forumRegions, postDay, postPath, type ChangeEntry, type TitleDayRow } from "@/lib/changes";
import type { MentionIndex } from "@/lib/spell-mentions";
import { utcDay } from "@/lib/time";
import BuildEntityChanges, { type BuildEntityComparison } from "./build-entity-changes";
import WithSpells from "./with-spells";

const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const TYPE_HEADING: Record<string, string> = { "Blue post": "Blue posts", Hotfix: "Hotfixes", Post: "Posts" };

const typeLabel = (e: ChangeEntry) => e.source === "manual" && e.type === "post" ? "Post" : TYPE_LABEL[e.type];
const isBlizzard = (e: ChangeEntry) => e.source === "forum" || e.source === "news" || e.source === "bluesky";

function PostingTime({ at }: { at: string }) {
  const utc = new Date(at).toISOString();
  return <time dateTime={at} className="font-mono tabular-nums">{utc.slice(11, 16)} UTC</time>;
}

function BuildRow({ entry, comparison }: { entry: ChangeEntry; comparison?: BuildEntityComparison }) {
  const { at, diffUrl, title, version } = entry;
  const name = version && title.endsWith(version)
    ? <>{title.slice(0, -version.length)}<span className="font-mono tabular-nums">{version}</span></>
    : title;
  return (
    <li data-change-row data-build-row className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-l-2 border-line bg-panel px-4 py-2">
      <h3 className="min-w-0 break-words text-cell font-semibold text-fg">
        {diffUrl ? <a href={diffUrl} className="group">{name}<span className="ml-3 text-cell-2 font-normal text-fg-2 underline decoration-edge underline-offset-4 group-hover:decoration-fg">View diff</span></a> : name}
      </h3>
      <p className="text-cell-2 text-muted">First seen by Everloot <PostingTime at={at} /></p>
      {comparison && <BuildEntityChanges comparison={comparison} />}
    </li>
  );
}

function postExcerpt(e: ChangeEntry, index: MentionIndex) {
  if (e.source === "manual") {
    return <>Summary by Everloot{e.url ? "; the title links the original source" : ""}.{e.summary && <> {e.summary}</>}</>;
  }
  const text = e.summary ?? e.excerpt;
  return text && <WithSpells text={text} index={index} />;
}

function sourceLabel(e: ChangeEntry, posts: ChangeEntry[]) {
  if (e.source === "manual") return "Everloot";
  if (e.source === "news") return "Blizzard News";
  if (e.source === "bluesky") return "Bluesky";
  const copies = posts.flatMap((p) => [p, ...(p.copies ?? [])]);
  return `${forumRegions({ ...e, copies }).map((r) => r.toUpperCase()).join(" · ")} forum`;
}

function PostCard({ row: { entry: e, posts }, index, showGame, showType }: {
  row: TitleDayRow; index: MentionIndex; showGame: boolean; showType: boolean;
}) {
  const blizzard = isBlizzard(e);
  const where = sourceLabel(e, posts);
  const thread = [...posts].sort((a, b) => (a.postNumber ?? 0) - (b.postNumber ?? 0) || a.at.localeCompare(b.at));
  const bodies = (posts.length > 1 ? thread : [e]).map((p) => [p, postExcerpt(p, index)] as const).filter(([, body]) => body);
  const target = postPath(e) ?? (e.source === "news" || e.source === "manual" ? e.url : null);
  const titleStyle = "text-fg hover:underline underline-offset-4";
  return (
    <Card as="li" padding="sm">
      <div data-change-row data-blue-post={blizzard ? "" : undefined} className="space-y-2 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-h2-sm font-semibold text-fg sm:text-h2">
            {!target ? e.title : target.startsWith("/")
              ? <Link href={target} className={titleStyle}>{e.title}</Link>
              : <a href={target} className={titleStyle}>{e.title}</a>}
          </h3>
          {showType && <span data-type><Badge tone="neutral">{typeLabel(e)}</Badge></span>}
        </div>
        <p data-byline className="flex flex-wrap items-center gap-x-2 gap-y-1 text-cell-2">
          {e.author && <span data-poster className={blizzard ? "font-semibold text-blue-post" : "text-fg-2"}>{e.author}</span>}
          {blizzard && <Badge tone="blizzard" />}
          {e.role && e.role !== where && <span data-role className="text-fg-2">{e.role}</span>}
          <span data-source-chip><Badge tone="neutral">{where}</Badge></span>
          {showGame && <span className="text-muted">{GAME_LABEL[e.game]}</span>}
        </p>
        {bodies.map(([p, body], i) => (
          <p key={p.id} data-excerpt className="text-cell text-fg">
            {i > 0 && <span data-post-label className="mr-2 text-cell-2 text-muted">{p.postNumber ? `Post ${p.postNumber} · ` : ""}<PostingTime at={p.at} /></span>}
            {body}
          </p>
        ))}
        {posts.length > 1 && (
          <p data-thread-posts className="border-t border-line pt-2 text-cell-2 text-muted">
            Read{" "}
            {thread.map((p, i) => (
              <span key={p.id}>
                {i > 0 && " · "}
                <Link href={postPath(p)!} className={LINK}>{p.postNumber ? `post ${p.postNumber}` : <PostingTime at={p.at} />}</Link>
              </span>
            ))}
            {" · "}<span data-posts>{posts.length} posts</span>
          </p>
        )}
      </div>
    </Card>
  );
}

export default function ChangeFeed({ rows, index, label, showGame, changesByBuild }: {
  rows: TitleDayRow[]; index: MentionIndex; label: string; showGame: boolean; changesByBuild: ReadonlyMap<string, BuildEntityComparison>;
}) {
  const groups: { day: string; rows: TitleDayRow[] }[] = [];
  // Group adjacent entries so a non-date sort stays in its requested order, even when a day recurs.
  for (const row of rows) {
    const day = postDay(row.entry);
    const last = groups.at(-1);
    if (last?.day === day) last.rows.push(row);
    else groups.push({ day, rows: [row] });
  }
  return (
    <div data-change-feed role="region" aria-label={label} className="space-y-6">
      {groups.map(({ day, rows: group }) => {
        const kind = typeLabel(group[0].entry);
        const mixed = group.some(({ entry }) => typeLabel(entry) !== kind);
        const heading = mixed ? undefined : TYPE_HEADING[kind];
        return (
          <section key={group[0].entry.id} data-change-day={day} className="min-w-0 border-t border-line pt-3 sm:grid sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-4">
            <SectionHeading size="data">
              <time dateTime={day} className="font-mono text-meta tabular-nums">{utcDay(day) ?? day}</time>
              {heading && <span className="ml-2 text-cell-2 font-normal text-muted sm:ml-0 sm:block">{heading}</span>}
            </SectionHeading>
            <ol className="min-w-0 space-y-2">
              {group.map((row) => row.entry.type === "build"
                ? <BuildRow key={row.entry.id} entry={row.entry} comparison={row.entry.game === "forever" && row.entry.version ? changesByBuild.get(row.entry.version) : undefined} />
                : <PostCard key={row.entry.id} row={row} index={index} showGame={showGame} showType={mixed} />)}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
