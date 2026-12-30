import type { Metadata } from "next";
import { Container, DataTable, DataTitle } from "@/components/ui";
import { pageMetadata } from "@/lib/seo";
import { NO_DATES, holidayEntries, holidayHref, holidayStatus, holidayTitle, lastsLabel, repeatRule, startLabel, statusLabel } from "@/lib/world-events";
import { CLIENT_LABEL } from "@kb/edges";
import { DASH, idColumn, listColumns, ListNote, NameCell, nameOrder, phoneLine, sortRows, Unreadable, type ListColumn } from "../list-parts";

export const metadata: Metadata = pageMetadata({
  title: "WoW Forever Holidays and World Events",
  description: "Holidays and world events in WoW: Forever, with the ones running now, when the others come back and how long each lasts. From the game files.",
  path: "/database/holidays",
});

type Holiday = NonNullable<ReturnType<typeof holidayEntries>>[number];
const repeats = (h: Holiday) => { const rule = repeatRule(h); return rule && startLabel(rule); };

/** Rebuilt hourly, so an event that starts or ends shows it without a deploy. */
export const revalidate = 3600;

/** Every holiday the game files name, by name: a short list, so no filter or pages. Two of one name (Darkmoon Faire) are told apart by what the files say (holidayTitle). */
export default function HolidayListPage() {
  const all = holidayEntries();
  const now = new Date();
  const title = (h: Holiday) => holidayTitle(h, all ?? []);
  const next = (h: Holiday) => statusLabel(holidayStatus(h, now));
  const rows = sortRows([...(all ?? [])], (h) => nameOrder(title(h)), false, (h) => h.id);
  const columns = listColumns<Holiday>([
    { key: "name", header: "Name", cell: (h) => <NameCell linked href={holidayHref(h.id, h.name)}>{title(h)}</NameCell> },
    { key: "repeats", header: "Repeats", cell: (h) => repeats(h) ?? <span className="text-muted">No repeat rule in the files</span>, value: repeats, phone: repeats },
    {
      key: "next", header: "Now or next",
      cell: (h) => {
        const status = holidayStatus(h, now);
        if (status.state === "unknown") return <span className="text-muted">{NO_DATES}</span>;
        return <span className={status.state === "next" ? undefined : "font-semibold text-fg"}>{statusLabel(status)}</span>;
      },
      // On a phone the repeat rule already says when an event comes back.
      value: next, phone: (h) => (holidayStatus(h, now).state === "next" ? null : next(h)),
    },
    { key: "lasts", header: "Lasts", cell: (h) => lastsLabel(h.hours) ?? DASH, value: (h) => lastsLabel(h.hours), phone: (h) => lastsLabel(h.hours) },
    idColumn((h) => h.id, false),
  ] satisfies ListColumn<Holiday>[], rows);
  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Holidays and world events" />
        <ListNote files>Every holiday and world event the game files name. Dates are server time and come from a repeat rule in the files; where the files only list single dates, the next one is not confirmed. {CLIENT_LABEL}.</ListNote>
        <DataTable
          dense
          caption={`Holidays in the game files: ${rows.length}`}
          columns={columns}
          rows={rows}
          rowKey={(h) => String(h.id)}
          meta={phoneLine(columns)}
          empty={all === null ? <Unreadable>The game files could not be read just now, so this list is unrecorded.</Unreadable> : <p className="py-4 text-cell text-fg-2">No holiday is in the game files read so far.</p>}
        />
      </article>
    </Container>
  );
}
