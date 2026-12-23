import type { ReactNode } from "react";
import { sansWords } from "@/components/ui/num-cell";

/** One item's value for a field. `note` is what it rests on, in words, where fewer than 3 installs reported it. */
export interface CompareValue { text: string | number; note?: string }
/** B minus A. `better` colours it (the sign says the same without the colour); null draws it neutral. */
export interface CompareChange { text: string; better: boolean | null; note?: string }
export interface CompareRow { key: string; label: string; a: CompareValue | null; b: CompareValue | null; change: CompareChange | null }

const Note = ({ children }: { children: ReactNode }) => <span className="block font-sans text-xs text-muted">{children}</span>;

function Value({ value }: { value: CompareValue | null }) {
  if (!value) return <span className="font-sans text-muted">Unknown</span>;
  return <>{sansWords(String(value.text))}{value.note && <Note>{value.note}</Note>}</>;
}

function Change({ change }: { change: CompareChange | null }) {
  if (!change) return <span className="text-muted">—</span>;
  const tone = change.better === null ? "text-fg-2" : change.better ? "text-accent" : "text-danger";
  return <><span className={tone}>{sansWords(change.text)}</span>{change.note && <Note>{change.note}</Note>}</>;
}

const CELL = "min-w-0 px-3 text-right [overflow-wrap:anywhere] sm:px-4";

/**
 * Two items side by side. From 640 px a table like DataTable's; on a phone each field's name sits on its own line over
 * A, B and the difference, so both items are always on screen. The roles are written out because a table drawn as a
 * grid loses them in some browsers.
 */
export default function CompareTable({ caption, a, b, change, rows }: { caption: string; a: ReactNode; b: ReactNode; change: string; rows: CompareRow[] }) {
  const line = "border-line max-sm:grid max-sm:grid-cols-3";
  const head = `h-th border-b border-line bg-canvas align-bottom text-th text-muted max-sm:h-auto max-sm:py-2`;
  const cell = `${CELL} align-middle font-mono tabular-nums text-fg max-sm:pb-2 sm:h-11 sm:py-2`;
  return (
    <div data-table className="relative min-w-0 overflow-hidden rounded-card border border-line bg-panel">
      <table role="table" className="w-full border-collapse text-cell max-sm:block">
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup" className="max-sm:block">
          <tr role="row" className={line}>
            <th role="columnheader" scope="col" className={`${head} px-4 text-left max-sm:sr-only`}>Field</th>
            <th role="columnheader" scope="col" className={`${head} ${CELL}`}>{a}</th>
            <th role="columnheader" scope="col" className={`${head} ${CELL}`}>{b}</th>
            <th role="columnheader" scope="col" className={`${head} ${CELL} max-sm:flex max-sm:items-end max-sm:justify-end`}>{change}</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.map((row) => (
            <tr role="row" key={row.key} className={`${line} border-t first:border-t-0 hover:bg-canvas/40`}>
              <th role="rowheader" scope="row" className="px-3 text-left align-middle font-normal text-fg max-sm:col-span-3 max-sm:pb-0.5 max-sm:pt-2 max-sm:text-meta max-sm:text-fg-2 sm:px-4 sm:py-2">{row.label}</th>
              <td role="cell" className={cell}><Value value={row.a} /></td>
              <td role="cell" className={cell}><Value value={row.b} /></td>
              <td role="cell" className={cell}><Change change={row.change} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
