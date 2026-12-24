import Link from "@/components/Link";
import { unstable_noStore as noStore } from "next/cache";
import EdgeDegraded from "@/components/EdgeDegraded";
import { Container, DataTitle } from "@/components/ui";
import GameIcon from "@/components/game/GameIcon";
import { KIND_LABEL, type PublicFact } from "@/lib/database-activity";
import { loadDatabaseActivity } from "@/lib/database-activity-store";
import { withPageNames } from "@/lib/home-live";
import { shownItemIcons } from "@/lib/item-icons";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMetadata({ title: "New public database facts", description: "Items, NPCs, quests, objects, bosses and entrances whose observations reached three installs recently. Follow the database RSS feed to see new public facts.", path: "/database/recent", feed: "/database/feed.xml" });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "27 Nov, 11:01 UTC": when the view was built, as a reader reads it (the full time stays in the tag). */
const builtAt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(+d) ? iso : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${d.toISOString().slice(11, 16)} UTC`;
};

/** The newest facts the page lists; the RSS feed carries the same view for a reader who follows it. */
const SHOWN = 50;
/** "9 November 2026": the day a heading names. */
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayName = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return LONG_MONTHS[m - 1] ? `${d} ${LONG_MONTHS[m - 1]} ${y}` : day;
};

/** The facts under the day each became public, in the order the view lists them (newest first). */
function byDay(entries: readonly PublicFact[]): [string, PublicFact[]][] {
  const days = new Map<string, PublicFact[]>();
  for (const e of entries) {
    const day = e.publicAt.slice(0, 10), rows = days.get(day);
    if (rows) rows.push(e); else days.set(day, [e]);
  }
  return [...days];
}

export default async function RecentFactsPage() {
  const file = await loadDatabaseActivity();
  if (!file) noStore();
  // The names the fact pages and the home panel show, not the activity file's "Item #249881" fallback.
  const entries = file ? await withPageNames(file.entries.slice(0, SHOWN)) : [];
  // Every item in the view has an agreed name or a public drop, so its icon may show (`showsTip`) without asking the
  // corpus again: this page reads stored files only.
  const { icons, unknown } = await shownItemIcons(entries.filter((e) => e.kind === "item").map((e) => e.id), Promise.resolve({ showsTip: () => true }));
  const icon = (e: PublicFact) => (e.kind === "item" ? icons.get(e.id) ?? unknown : null);
  const total = file?.entries.length ?? 0;
  return <Container><EdgeDegraded when={!file} /><article>
    <DataTitle title="New public facts" meta="What three installs agreed on for the first time in the last 30 days, newest first." />
    {file && <p className="mb-4 text-meta text-muted">Built <time dateTime={file.generatedAt}>{builtAt(file.generatedAt)}</time>.</p>}
    <p className="mb-4 text-meta text-muted">Updated by the snapshot every ten minutes. Historical dates marked estimated use the third report&apos;s capture day. <a href="/database/feed.xml" className="text-fg underline">RSS</a></p>
    {!file ? <p role="status">Public facts are temporarily unavailable. Please try again later.</p> : !entries.length ? <p>No new public facts in the last 30 days.</p> : <>
      {byDay(entries).map(([day, rows]) => <section key={day} aria-labelledby={`day-${day}`} className="mb-6">
        <h2 id={`day-${day}`} className="mb-2 text-h2-sm text-fg sm:text-h2"><time dateTime={day}>{dayName(day)}</time></h2>
        <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((e) => <li key={`${e.kind}-${e.id}`} className="flex min-h-9 min-w-0 items-center gap-2 border-b border-line py-1.5 text-cell">
            {/* The icon's place is kept once any row has one, so the names line up. */}
            {icons.size > 0 && <span aria-hidden="true" className="flex w-6 shrink-0 justify-center">{icon(e) && <GameIcon src={icon(e)!} size={24} />}</span>}
            <Link prefetch={false} href={e.path} className="min-w-0 break-words text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">{e.name}</Link>
            <span className="ml-auto shrink-0 text-meta text-muted">{KIND_LABEL[e.kind]}{e.estimated ? " · date estimated" : ""}</span>
          </li>)}
        </ul>
      </section>)}
      {total > entries.length && <p className="text-meta text-muted">The newest {entries.length} of {total.toLocaleString("en-US")}{total >= 500 ? " or more" : ""}. Follow the RSS feed for each new one.</p>}
    </>}
  </article></Container>;
}
