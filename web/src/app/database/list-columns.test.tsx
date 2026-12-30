import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

import { CollectibleList } from "./collectible-list";
import { idColumn, listColumns, ListStatus, NameCell, nameOrder, phoneLine, sortRows, type ListColumn } from "./list-parts";

const html = (el: ReactNode) => renderToStaticMarkup(<>{el}</>);

interface Row { id: number; name: string; kind: string | null; confirmed: boolean }
const row = (id: number, name: string, kind: string | null = null, confirmed = false): Row => ({ id, name, kind, confirmed });
const COLUMNS: ListColumn<Row>[] = [
  { key: "name", header: "Name", cell: (r) => r.name },
  { key: "kind", header: "Kind", cell: (r) => r.kind ?? "—", value: (r) => r.kind, phone: (r) => r.kind },
  idColumn((r) => r.id),
];
const keys = (all: Row[]) => listColumns(COLUMNS, all).map((c) => c.key);

test("a column goes when every row of the list says the same, a value or nothing, and stays once two rows differ", () => {
  expect(keys([row(1, "A", "Friendly"), row(2, "B", "Friendly")])).toEqual(["name", "id"]);
  expect(keys([row(1, "A"), row(2, "B")])).toEqual(["name", "id"]);
  expect(keys([row(1, "A", "Friendly"), row(2, "B")])).toEqual(["name", "kind", "id"]);
  expect(keys([row(1, "A", "Friendly"), row(2, "B", "Neutral")])).toEqual(["name", "kind", "id"]);
  // One row has nothing to repeat: what it says stays, an empty column goes.
  expect(keys([row(1, "A", "Friendly")])).toEqual(["name", "kind", "id"]);
  expect(keys([row(1, "A")])).toEqual(["name", "id"]);
});

test("the line under a name on a phone says what the shown columns say, and a left-out column's words go too", () => {
  const mixed = [row(1, "A", "Friendly"), row(2, "B")];
  expect(phoneLine(listColumns(COLUMNS, mixed))(mixed[0]!)).toBe("Friendly · ID 1");
  expect(phoneLine(listColumns(COLUMNS, mixed))(mixed[1]!)).toBe("ID 2");
  const same = [row(1, "A", "Friendly"), row(2, "B", "Friendly")];
  expect(phoneLine(listColumns(COLUMNS, same))(same[0]!)).toBe("ID 1");
});

const list = (rows: Row[], search: Record<string, string> = {}, confirmations = true) => html(
  <CollectibleList path="/database/mounts" title="Mounts" noun={["mount", "mounts"]} note="Found in the game files."
    rows={rows.map((r) => ({ ...r, href: `/database/mounts/${r.id}` }))} confirmations={confirmations} search={search}
    columns={[{ key: "kind", header: "Kind", cell: (r) => r.kind ?? "—", value: (r) => r.kind, phone: (r) => r.kind, sortBy: (r) => r.kind }]} />,
);
const linked = (out: string) => [...new Set([...out.matchAll(/\/database\/mounts\/(\d+)"/g)].map((m) => Number(m[1])))];
const statusColumn = />Confirmed<\/span><\/th>|<th[^>]*>(?:<[^>]*>)*Confirmed</;

test("confirmed marks: one line above the list when no row or every row is confirmed, marks on the rows when some are", () => {
  const none = list([row(1, "A"), row(2, "B")]);
  expect(none).toContain("Found in game files, unconfirmed.");
  expect(none).not.toMatch(statusColumn);
  expect(none).not.toContain(">Unconfirmed<");
  const every = list([row(1, "A", null, true), row(2, "B", null, true)]);
  expect(every).toContain("Every mount here is confirmed");
  expect(every).not.toMatch(statusColumn);
  const some = list([row(1, "A", null, true), row(2, "B")]);
  expect(some).not.toMatch(/Every mount here|Found in game files, unconfirmed/);
  expect(some).toMatch(statusColumn);
  expect(some).toContain(">Unconfirmed<");
  // Reports that could not be read confirm nothing and deny nothing.
  const unread = list([row(1, "A"), row(2, "B")], {}, false);
  expect(unread).toContain("data-confirmations-unread");
  expect(unread).not.toMatch(/Every mount here|Found in game files, unconfirmed/);
  // A list of one row does not say it twice.
  expect(list([row(1, "A")])).not.toMatch(statusColumn);
  // The lists that build their own table use the same line.
  const line = (...confirmed: boolean[]) => html(<ListStatus noun="title" all={confirmed.map((c) => ({ confirmed: c }))} confirmations />);
  expect(line(false, false)).toContain("Every title here comes from the game files and is unconfirmed");
  expect(line(true, true)).toContain("Every title here is confirmed");
  expect(line(true, false)).toBe("");
  expect(html(<ListStatus noun="mount" all={[]} confirmations />)).toBe("");
});

test("the hidden column and the confirmed marks follow the whole list, whatever the filter leaves in view", () => {
  const rows = [row(1, "Ash", "Ground", true), row(2, "Ash Two", "Ground"), row(3, "Birch", "Water")];
  const filtered = list(rows, { q: "birch" });
  expect(linked(filtered)).toEqual([3]);
  expect(filtered).toMatch(/<th[^>]*>(?:<[^>]*>)*Kind</);
  expect(filtered).toMatch(statusColumn);
  const ash = list(rows, { q: "ash" });
  expect(ash).toMatch(/<th[^>]*>(?:<[^>]*>)*Kind</);
  // And one hidden for the whole list stays hidden in a filter, its sort address still working.
  const same = rows.map((r) => ({ ...r, kind: "Ground" }));
  expect(list(same, { q: "birch" })).not.toMatch(/<th[^>]*>(?:<[^>]*>)*Kind</);
  expect(linked(list(same, { sort: "-kind" }))).toHaveLength(3);
});

test("a list opens by name under the way back to the database, and the old id address still sorts by id", () => {
  const rows = [row(1, "Zeta"), row(2, "alpha"), row(3, "Mid")];
  const out = list(rows);
  expect(linked(out)).toEqual([2, 3, 1]);
  expect(out).toMatch(/<nav aria-label="Database breadcrumb"[^]*href="\/database"[^]*<\/nav>/);
  expect(linked(list(rows, { sort: "id" }))).toEqual([1, 2, 3]);
  expect(linked(list(rows, { sort: "-id" }))).toEqual([3, 2, 1]);
});

test("a list's name reads as a link: underlined, in its quality's colour where one is held", () => {
  expect(html(<NameCell linked href="/x">Brown Horse</NameCell>)).toMatch(/<a [^>]*class="[^"]*underline/);
  expect(html(<NameCell href="/x">Brown Horse</NameCell>)).not.toMatch(/class="[^"]*(?<![:-])underline /);
  expect(html(<NameCell linked href="/x" quality="epic" tone="text-q-epic">Set</NameCell>)).toContain("text-q-epic");
});

test("a mark before a name does not put it first; a name of marks alone still sorts, and no name goes last", () => {
  const rows = [{ id: 1, name: "[PH] Brown Prideclaw" }, { id: 2, name: null }, { id: 3, name: "\"Ace\" Raptor" }, { id: 4, name: "Élan" }, { id: 5, name: "???" }];
  expect(sortRows(rows, (r) => nameOrder(r.name), false, (r) => r.id).map((r) => r.id).filter((id) => id !== 5)).toEqual([3, 4, 1, 2]);
  expect(nameOrder("???")).toBe("???");
  expect(nameOrder(null)).toBeNull();
});
