import Link from "./PendingLink";
import type { ReactNode } from "react";
import FilesNote from "./FilesNote";
import { sansWords } from "./num-cell";

export type SortDirection = "asc" | "desc";

export interface Column<Row> {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Numbers, counts and ids: right-aligned, mono, tabular figures. Words in the cell ("Not read") stay sans. */
  numeric?: boolean;
  /** The column can be sorted; its header becomes a link when the table has `sortHref`. */
  sortable?: boolean;
  /** Keep the cell on one line (names may still wrap when this is off). */
  nowrap?: boolean;
}

/** A column a list can leave out (filledColumns): `blank` says a cell has nothing to say ("—", 0, no id). */
export type SparseColumn<Row> = Column<Row> & { blank?: (row: Row) => boolean };

export interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** Extra classes for a row that stands out, such as the cheapest. Say why in a cell too, not by colour alone. */
  rowClass?: (row: Row) => string | undefined;
  /** What the table lists, for screen readers and the scroll region's name. */
  caption: string;
  /** The column the rows are sorted by, as the page sorted them. */
  sort?: { key: string; direction: SortDirection };
  /** Where a sortable header points: usually the same page with ?sort= and ?dir=. */
  sortHref?: (key: string, direction: SortDirection) => string;
  /** Shown under the headers when there are no rows: an EmptyState with `framed={false}`. */
  empty?: ReactNode;
  /** Under the rows: "8 of 19 recipes · Show all". */
  footer?: ReactNode;
  /** Tabs or filters above the headers, inside the frame. */
  toolbar?: ReactNode;
  /** Which rows carry the unconfirmed marker: with any of them shown, one line above the headers says what it means. */
  fromFiles?: (row: Row) => boolean;
  /**
   * The database list style (density spec, 2026-10-20): no card frame, 36 px rows, a 32 px header that sticks
   * under the site header, sans headers. Below 640 px only the first column shows, with `meta` as its
   * second line, so a phone never scrolls the table sideways.
   */
  dense?: boolean;
  /** On a phone: the other columns' facts under the first cell, in place of the columns (phoneFacts makes them from the columns). */
  meta?: (row: Row) => ReactNode;
  /** With `meta`: the first column a phone folds away, 1 unless a table's next columns are narrow enough to stay. */
  foldFrom?: number;
  /** Sort links carry rel="nofollow": for a table whose every order is its own URL a crawler should not walk. */
  nofollow?: boolean;
  /**
   * Dense tables only. Off for a table that is not a long list (a chart's numbers, "Show as a table"): its header
   * stays put and the table scrolls sideways in its own box at every width. A box that scrolls is the sticky
   * header's scroll parent, so the site header's offset pushed the header down onto row 1.
   */
  stickyHeader?: boolean;
  /** Dense tables only: the heading a row belongs under. Rows of one group come together; each group opens with its heading. */
  group?: (row: Row) => string;
}

/**
 * The columns with something to say for these rows: one whose `blank` holds on every row (a count nobody has
 * reported yet, an id the results do not have) is noise. A list passes its whole result, not one page, so a
 * column does not come and go from page to page.
 */
export function filledColumns<Row>(columns: SparseColumn<Row>[], rows: readonly Row[]): SparseColumn<Row>[] {
  return rows.length ? columns.filter((col) => !col.blank || !rows.every(col.blank)) : columns;
}

/** The sorted column says its direction; another column a link can sort by says "none", so a screen reader knows it sorts. */
const ariaSort = (direction: SortDirection | undefined, sortable: unknown) =>
  direction ? (direction === "asc" ? "ascending" : "descending") : sortable ? "none" : undefined;

/**
 * The one table: dense rows in a card frame. A wide table scrolls inside its frame, never the page.
 * Names go in their quality colour through QUALITY_TEXT. Rendered on the server; sorting is a link.
 */
export default function DataTable<Row>(props: DataTableProps<Row>) {
  if (props.dense) return <DenseTable {...props} />;
  const { columns, rows, rowKey, rowClass, caption, sort, sortHref, empty, footer, toolbar, nofollow, meta, fromFiles, foldFrom = 1 } = props;
  const fold = (i: number) => (meta && i >= foldFrom ? "hidden sm:table-cell" : "");
  // Columns a phone keeps stand closer together on the narrowest screens.
  const pad = meta && foldFrom > 1 ? "px-4 max-[359px]:px-2" : "px-4";
  return (
    <div data-table className="min-w-0 overflow-hidden rounded-card border border-line bg-panel">
      {toolbar && <div className="border-b border-line">{toolbar}</div>}
      {fromFiles && rows.some(fromFiles) && <FilesNote className="border-b border-line px-4 py-2" />}
      {/* Focusable so a keyboard can scroll it sideways; named by the caption. Positioned, so a cell's
          absolutely placed sr-only text is clipped with the rest instead of widening the page. */}
      <div role="region" aria-label={caption} tabIndex={0} className="relative max-w-full overflow-x-auto">
        <table className="w-full border-collapse text-cell">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((col, i) => {
                const sorted = sort?.key === col.key ? sort.direction : undefined;
                const next: SortDirection = sorted === "desc" ? "asc" : "desc";
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort(sorted, col.sortable && sortHref)}
                    className={`h-th whitespace-nowrap border-b border-line bg-canvas ${pad} text-th ${sorted ? "text-fg" : "text-muted"} ${col.numeric ? "text-right" : "text-left"} ${fold(i)}`}
                  >
                    {col.sortable && sortHref ? (
                      <Link href={sortHref(col.key, next)} rel={nofollow ? "nofollow" : undefined} className="inline-flex min-h-6 items-center gap-1 hover:text-fg">
                        {col.header}
                        {sorted && <span aria-hidden="true" className="text-accent">{sorted === "desc" ? "↓" : "↑"}</span>}
                      </Link>
                    ) : (
                      <>
                        {col.header}
                        {sorted && <span aria-hidden="true" className="ml-1 text-accent">{sorted === "desc" ? "↓" : "↑"}</span>}
                      </>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && empty ? (
              // Pinned to the frame's left edge and no wider than the screen, so on a phone the message and its
              // button stay in view while the headers above it scroll sideways.
              <tr><td colSpan={columns.length} className="p-0"><div className="sticky left-0 max-w-[calc(100vw-2rem-2px)]">{empty}</div></td></tr>
            ) : rows.map((row) => (
              <tr key={rowKey(row)} className={`border-t border-line first:border-t-0 ${rowClass?.(row) ?? "hover:bg-canvas/40"}`}>
                {columns.map((col, i) => (
                  <td
                    key={col.key}
                    className={`h-11 ${pad} py-2 align-middle text-fg ${col.numeric ? "text-right font-mono tabular-nums" : "text-left"} ${col.nowrap || col.numeric ? "whitespace-nowrap" : ""} ${fold(i)}`}
                  >
                    {col.numeric ? sansWords(col.cell(row)) : col.cell(row)}
                    {meta && i === 0 && <div className="dt-meta">{meta(row)}</div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm text-muted">{footer}</div>}
    </div>
  );
}

/** Rows cut where their group changes, so each heading has a row group of its own. Without groups, all rows together. */
function rowGroups<Row>(rows: Row[], group?: (row: Row) => string): { heading?: string; rows: Row[] }[] {
  if (!group || !rows.length) return [{ rows }];
  const out: { heading: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const heading = group(row);
    if (out.at(-1)?.heading === heading) out.at(-1)!.rows.push(row);
    else out.push({ heading, rows: [row] });
  }
  return out;
}

/** What the next press on a dense table's sortable header asks for: the other way round, or a number's highest first. */
export const nextDirection = (sorted: SortDirection | undefined, numeric?: boolean): SortDirection =>
  sorted === "asc" ? "desc" : sorted === "desc" ? "asc" : numeric ? "desc" : "asc";

/**
 * The dense list table. Every sortable header is a link that says its direction (▲ ascending, ▼ descending)
 * on the sorted column, with aria-sort. On a phone the first column carries the row; the others hide.
 */
function DenseTable<Row>({ columns, rows, rowKey, rowClass, caption, sort, sortHref, empty, footer, toolbar, meta, foldFrom = 1, nofollow, fromFiles, stickyHeader = true, group }: DataTableProps<Row>) {
  // Without a phone line the other columns cannot fold away. Either way a table too wide for its column scrolls inside
  // itself below 1024 px (the sticky header needs the page as its scroll parent, so it applies from `lg`).
  const folds = Boolean(meta);
  const phoneHidden = (i: number) => (folds && i >= foldFrom ? "hidden sm:table-cell" : "");
  return (
    <div data-table data-dense className="min-w-0">
      {toolbar}
      {fromFiles && rows.some(fromFiles) && <FilesNote className="px-3 pb-2" />}
      <div role="region" aria-label={caption} tabIndex={0} className={`relative max-w-full overflow-x-auto ${stickyHeader ? "lg:overflow-visible" : ""}`}>
        <table className="w-full border-collapse text-cell">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((col, i) => {
                const sorted = sort?.key === col.key ? sort.direction : undefined;
                const next = nextDirection(sorted, col.numeric);
                const arrow = sorted && <span aria-hidden="true" className="text-[10px] text-accent">{sorted === "asc" ? "▲" : "▼"}</span>;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort(sorted, col.sortable && sortHref)}
                    // Sticky under the site header from 1024 px up only: below that the table scrolls sideways inside
                    // its own box, which is then the sticky parent, so the offset pushed the header down onto the rows.
                    className={`z-10 h-th ${stickyHeader ? "lg:sticky lg:top-header" : ""} whitespace-nowrap border-b border-line bg-canvas px-3 text-th ${sorted ? "text-fg" : "text-muted"} ${col.numeric ? "text-right" : "text-left"} ${phoneHidden(i)}`}
                  >
                    {col.sortable && sortHref ? (
                      // Block-level, so the link fills the 32 px cell without a line box around it.
                      <Link href={sortHref(col.key, next)} rel={nofollow ? "nofollow" : undefined} className={`flex items-center gap-1 hover:text-fg ${col.numeric ? "flex-row-reverse" : ""}`}>
                        {col.header}{arrow}
                      </Link>
                    ) : (
                      <span className={`flex items-center gap-1 ${col.numeric ? "flex-row-reverse" : ""}`}>{col.header}{arrow}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          {rowGroups(rows, group).map(({ heading, rows: held }, n) => <tbody key={n}>
            {heading !== undefined && (
              <tr data-group-heading className="border-b border-line bg-panel">
                <th scope="rowgroup" colSpan={columns.length} className="px-3 py-2 text-left text-th text-fg-2">{heading}</th>
              </tr>
            )}
            {rows.length === 0 && empty ? (
              <tr><td colSpan={columns.length} className="p-0">{empty}</td></tr>
            ) : held.map((row) => (
              <tr key={rowKey(row)} className={rowClass?.(row) ? `dt-tr ${rowClass(row)}` : "dt-tr"}>
                {columns.map((col, i) => (
                  // One short class per cell (globals.css): a 50-row table repeated the full list some 650 times.
                  <td
                    key={col.key}
                    className={`dt-td${col.numeric ? " dt-num" : col.nowrap ? " dt-nowrap" : ""}${folds && i >= foldFrom ? " dt-fold" : ""}`}
                  >
                    {col.numeric ? sansWords(col.cell(row)) : col.cell(row)}
                    {folds && i === 0 && <div className="dt-meta">{meta!(row)}</div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>)}
        </table>
      </div>
      {/* Inset like the cells, so inside a padding="none" card the link does not touch the card's edge. */}
      {footer && <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-meta text-muted">{footer}</div>}
    </div>
  );
}
