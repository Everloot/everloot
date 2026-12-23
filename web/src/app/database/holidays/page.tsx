import type { Metadata } from "next";
import { Container, DataTable, DataTitle } from "@/components/ui";
import { pageMetadata } from "@/lib/seo";
import { holidayEntries, holidayHref, lastsLabel, startLabel } from "@/lib/world-events";
import { CLIENT_LABEL } from "@kb/edges";
import { DASH, idColumn, listColumns, ListNote, NameCell, nameOrder, phoneLine, sortRows, Unreadable, type ListColumn } from "../list-parts";

export const metadata: Metadata = pageMetadata({
  title: "WoW Forever Holidays and World Events",
  description: "Holidays and world events in WoW: Forever, with when each starts and how long it lasts. From the game files.",
  path: "/database/holidays",
});

type Holiday = NonNullable<ReturnType<typeof holidayEntries>>[number];
const startOf = (h: Holiday) => (h.starts[0] ? startLabel(h.starts[0]) : null);

/** Every holiday the game files name, by name: a short list, so no filter or pages. Two of one name (Darkmoon Faire) are told apart by their start. */
export default function HolidayListPage() {
  const all = holidayEntries();
  const rows = sortRows([...(all ?? [])], (h) => nameOrder(h.name), false, (h) => h.id);
  const columns = listColumns<Holiday>([
    { key: "name", header: "Name", cell: (h) => <NameCell linked href={holidayHref(h.id, h.name)}>{h.name}</NameCell> },
    { key: "starts", header: "Starts", cell: (h) => startOf(h) ?? DASH, value: startOf, phone: startOf },
    { key: "lasts", header: "Lasts", cell: (h) => lastsLabel(h.hours) ?? DASH, value: (h) => lastsLabel(h.hours), phone: (h) => lastsLabel(h.hours) },
    idColumn((h) => h.id, false),
  ] satisfies ListColumn<Holiday>[], rows);
  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Holidays and world events" />
        <ListNote files>Every holiday and world event the game files name, with its first start in server time. {CLIENT_LABEL}.</ListNote>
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
