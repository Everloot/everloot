import type { Metadata } from "next";
import { Container, DataTable, DataTitle } from "@/components/ui";
import { pageMetadata } from "@/lib/seo";
import { NO_DATES, holidayEntries, holidayHref, holidayStatus, holidayTitle, lastsLabel, repeatRule, startLabel, statusLabel } from "@/lib/world-events";
import { CLIENT_LABEL } from "@kb/edges";
import { ListNote, NameCell, Unreadable } from "../list-parts";

export const metadata: Metadata = pageMetadata({
  title: "WoW Forever Holidays and World Events",
  description: "Holidays and world events in WoW: Forever, with the ones running now, when the others come back and how long each lasts. From the game files.",
  path: "/database/holidays",
});

/** Rebuilt hourly, so an event that starts or ends shows it without a deploy. */
export const revalidate = 3600;

/** Every holiday the game files name, in id order: a short list, so no filter or pages. */
export default function HolidayListPage() {
  const rows = holidayEntries();
  const now = new Date();
  return (
    <Container width="data">
      <article>
        <DataTitle title="Holidays and world events" />
        <ListNote files>Every holiday and world event the game files name. Dates are server time and come from a repeat rule in the files; where the files only list single dates, the next one is not confirmed. {CLIENT_LABEL}.</ListNote>
        <DataTable
          dense
          caption={`Holidays in the game files: ${rows?.length ?? 0}`}
          columns={[
            { key: "name", header: "Name", cell: (h) => <NameCell href={holidayHref(h.id, h.name)}>{holidayTitle(h, rows ?? [])}</NameCell> },
            { key: "repeats", header: "Repeats", cell: (h) => { const rule = repeatRule(h); return rule ? startLabel(rule) : <span className="text-muted">No repeat rule in the files</span>; } },
            {
              key: "next", header: "Now or next",
              cell: (h) => {
                const status = holidayStatus(h, now);
                if (status.state === "unknown") return <span className="text-muted">{NO_DATES}</span>;
                return <span className={status.state === "next" ? undefined : "font-semibold text-fg"}>{statusLabel(status)}</span>;
              },
            },
            { key: "lasts", header: "Lasts", cell: (h) => lastsLabel(h.hours) ?? <span className="text-muted">—</span> },
            { key: "id", header: "ID", numeric: true, cell: (h) => h.id },
          ]}
          rows={rows ?? []}
          rowKey={(h) => String(h.id)}
          meta={(h) => `ID ${h.id}`}
          empty={rows === null ? <Unreadable>The game files could not be read just now, so this list is unrecorded.</Unreadable> : <p className="py-4 text-cell text-fg-2">No holiday is in the game files read so far.</p>}
        />
      </article>
    </Container>
  );
}
