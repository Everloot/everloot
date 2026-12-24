import type { ReactNode } from "react";
import type { Column } from "./DataTable";
import { sansWords } from "./num-cell";

/**
 * A folding table's phone line (DataTable's `meta`), made from the table's own columns: every column after the first
 * as its header and its cell, so a phone shows the same facts in the same words and none can be forgotten. `skip`
 * names the columns the first cell already says on a phone.
 */
export function phoneFacts<Row>(columns: Column<Row>[], skip: readonly string[] = []): (row: Row) => ReactNode {
  const folded = columns.slice(1).filter((col) => !skip.includes(col.key));
  return function PhoneFacts(row) {
    return (
      <dl data-phone-facts className="flex flex-wrap gap-x-4 gap-y-1 whitespace-normal py-1">
        {folded.map((col) => (
          <div key={col.key} className="min-w-0">
            <dt className="inline">{col.header}</dt>{" "}
            <dd className={`inline text-fg ${col.numeric ? "font-mono tabular-nums" : ""}`}>{col.numeric ? sansWords(col.cell(row)) : col.cell(row)}</dd>
          </div>
        ))}
      </dl>
    );
  };
}
