import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import EdgeDegraded from "@/components/EdgeDegraded";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, stripBelow } from "@/components/ui";
import { bossEntries, bossHref, BOSSES_PATH, type BossEntry } from "@/lib/bosses";
import { compareInstances, instanceHref, instanceRows, instanceTitle, loadInstanceSightings } from "@/lib/instances";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { LINK } from "../entity";
import { byRank, DASH, idColumn, listColumns, listMetadata, ListNote, listQuery, NameCell, nameOrder, nameMatches, nextSort, NoMatches, PER_PAGE, phoneLine, plural, Respelled, sortRows, type ListQuery, type Search } from "../list-parts";
import { BOSS_SORT_KEYS } from "@/lib/database-filters";
import { bossListHref as href } from "../list-hrefs";

export const dynamic = "force-dynamic";

const META = {
  title: "WoW Forever Boss List",
  description: "Every dungeon and raid boss of WoW: Forever, with its instance and its place in it: the game files' encounter list, with the kills players report. Found in game files, unconfirmed until 3 installs report a boss.",
  path: BOSSES_PATH,
};

const SORTS = BOSS_SORT_KEYS;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT = { key: "name" as Sort, desc: false };


export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  return listMetadata(META, Boolean(q) && !q!.q && !q!.sort, q?.page);
}

const orderOf = (b: BossEntry) => (b.order === null ? null : `${b.order} of ${b.total}`);

/**
 * Every boss of the dungeons and raids the site lists (lib/bosses.ts), by name; sorted by instance, each instance's
 * bosses keep the files' order. With storage down the files' list stands alone.
 */
export default async function BossListPage(props: { searchParams?: Promise<Search> }) {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  if (!q) notFound();
  const seen = await loadInstanceSightings();
  const rows = instanceRows(seen.unreachable ? {} : seen);
  const ordered = new Map([...rows].sort(([, a], [, b]) => compareInstances(a, b)));
  const all = bossEntries(ordered);
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const { ranked, respelled } = nameMatches(all, text, id, (b) => b.name);
  const matched = all.filter((b) => !text || (id !== null ? b.id === id : ranked!.has(b)));
  const sort = q.sort ?? DEFAULT_SORT;
  const key = (b: BossEntry): string | number | null => sort.key === "name" ? nameOrder(b.name)
    : sort.key === "instance" ? instanceTitle(b.instance).toLowerCase() : sort.key === "kills" ? b.row.boss?.kills ?? null : b.id;
  // Bosses of one instance stand in the order the files fight them; any other tie is by id.
  const place = new Map(all.map((b, i) => [b, i]));
  const list = byRank(sortRows(matched, key, sort.desc, (b) => (sort.key === "instance" ? place.get(b)! : b.id)), ranked, Boolean(q.sort));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  if (q.page > pages) notFound();
  const shown = list.slice((q.page - 1) * PER_PAGE, q.page * PER_PAGE);
  const here = (over: Partial<ListQuery<Sort>>) => href({ ...q, page: 1, ...over });
  // While every name comes from the files alone the line above the list says so once; else each such row has the mark.
  const allFiles = all.every((b) => b.filesName);
  const columns = listColumns<BossEntry>([
    { key: "name", header: "Boss", sortable: true, cell: (b) => <NameCell linked href={bossHref(b.id, b.row.name)} files={b.filesName && !allFiles}>{b.name}</NameCell> },
    { key: "instance", header: "Instance", sortable: true, value: (b) => instanceTitle(b.instance), phone: (b) => instanceTitle(b.instance),
      cell: (b) => <Link prefetch={false} href={instanceHref(b.instance.instanceMapId, b.instance.name)} className={LINK}>{instanceTitle(b.instance)}</Link> },
    { key: "order", header: "Order", numeric: true, value: orderOf, phone: orderOf, cell: (b) => orderOf(b) ?? DASH },
    { key: "kills", header: "Kills", numeric: true, sortable: true, value: (b) => b.row.boss?.kills ?? null,
      cell: (b) => b.row.boss?.kills.toLocaleString("en-US") ?? DASH, phone: (b) => (b.row.boss ? plural(b.row.boss.kills, "kill") : null) },
    idColumn((b) => b.id),
  ], all);
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={list.length} noun={list.length === 1 ? "boss" : "bosses"} page={q.page} perPage={PER_PAGE} href={(page) => href({ ...q, page })} label="Boss pages" />;
  const chips = q.q ? [{ label: `Name: ${q.q}`, href: here({ q: undefined }) }] : [];

  return (
    <Container width="data">
      <EdgeDegraded when={seen.unreachable} />
      <article>
        <DataTitle inDatabase title="Bosses" aside={strip} />
        <ListNote files={allFiles}>
          The bosses of every dungeon and raid the site lists, from the game files&apos; encounter list: found in game files,
          unconfirmed until 3 installs report a boss. A boss&apos;s page has the creature players fought, its loot and its kills.
          {seen.unreachable && ` ${STORAGE_UNREACHABLE} Players' kills cannot be shown until it is back.`}
        </ListNote>
        <FilterBar
          label="Boss filters"
          search={{ action: BOSSES_PATH, value: q.q, placeholder: "Name or id", label: "Filter by name or id", keep }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref={BOSSES_PATH}
        />
        {respelled && list.length > 0 && <Respelled q={respelled} />}
        <div className="mt-2">
          <DataTable
            dense
            caption={`Bosses, ${list.length} found in game files or reported by players`}
            columns={columns}
            rows={shown}
            fromFiles={(b) => b.filesName && !allFiles}
            rowKey={(b) => String(b.id)}
            sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
            sortHref={(k, dir) => here({ sort: nextSort(k, dir, DEFAULT_SORT) })}
            meta={phoneLine(columns)}
            empty={<NoMatches noun="bosses" chips={chips} clearHref={BOSSES_PATH} />}
          />
        </div>
        {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
      </article>
    </Container>
  );
}
