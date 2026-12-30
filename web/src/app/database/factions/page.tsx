import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { FactionEntry } from "@kb/completion";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, type FilterControl, stripBelow } from "@/components/ui";
import Link from "@/components/Link";
import { factionChildren, factionHref, factionInFiles, loadCatalog, type Listed } from "@/lib/completion-lists";
import { byRank, countBy, facetRows, nameMatches, Respelled,
  confirmedColumn, confirmedState, DASH, idColumn, listCaption, listColumns, listMetadata, listQuery, ListStatus, NameCell, nameOrder, nextSort, NoMatches, noneListed, NoObservations, paged, phoneLine, plural, sortRows, Unreadable, type ListQuery, type Search,
} from "../list-parts";
import { FACTION_SORT_KEYS } from "@/lib/database-filters";
import { factionListHref as href } from "../list-hrefs";

const META = { title: "WoW Forever Faction List", description: "Reputation factions in WoW: Forever by name, header and ID. From the game files; confirmed once three installs report each the same way.", path: "/database/factions" };
export const dynamic = "force-dynamic";

const SORTS = FACTION_SORT_KEYS;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT = { key: "name" as Sort, desc: false };

/** A faction under the Alliance's or the Horde's header wears that side's colour (the faction colours are that fact's own). */
const sideTone = (header?: string) => (header && /\bAlliance\b/.test(header) ? "text-faction-alliance" : header && /\bHorde\b/.test(header) ? "text-faction-horde" : "text-fg");

/**
 * The files keep a profession's specialisations as factions ("Blacksmithing - Armorsmithing", "Engineering - Gnome",
 * "Leatherworking - Tribal"); they are no reputation to earn, so the list groups them apart under their own heading.
 */
const SPECIALISATION = /^(Alchemy|Blacksmithing|Enchanting|Engineering|Leatherworking|Tailoring) - /;

interface FactionQuery extends ListQuery<Sort> { header?: string }

/** The list's filters from the URL: `q`, `header=Alliance`. */
function factionQuery(search: Search): FactionQuery | null {
  const base = listQuery(search, SORTS);
  if (!base) return null;
  const header = typeof search.header === "string" ? search.header.trim().slice(0, 60) : "";
  return { ...base, ...(header ? { header } : {}) };
}

const filters = (q: FactionQuery) => Number(Boolean(q.q)) + Number(Boolean(q.header));

export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = factionQuery((await props.searchParams) ?? {});
  return listMetadata(META, Boolean(q) && filters(q!) === 0 && !q!.sort && !q!.per, q?.page);
}

export default async function FactionListPage(props: { searchParams?: Promise<Search> }) {
  const q = factionQuery((await props.searchParams) ?? {});
  if (!q) notFound();
  const catalog = await loadCatalog();
  const confirmations = catalog?.confirmations ?? false;
  const all = catalog?.factions ?? [];
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const { ranked, respelled } = nameMatches(all, text, id, (x) => x.name);
  // The Header menu counts with the name box on, as the list would hold it (facetRows).
  const { matched, without } = facetRows(all, {
    q: text ? (x: Listed<FactionEntry>) => (id !== null ? x.factionId === id : ranked!.has(x)) : null,
    header: q.header ? (x: Listed<FactionEntry>) => x.header === q.header : null,
  });
  // The faction the game files put this one under (Orgrimmar under Horde), or how many listed ones it heads itself.
  const listed = new Set(all.map((x) => x.factionId));
  const parentOf = (x: Listed<FactionEntry>) => factionInFiles(x.factionId)?.parent ?? null;
  const headsOf = (x: Listed<FactionEntry>) => factionChildren(x.factionId).filter((c) => listed.has(c.id)).length;
  const groupOf = (x: Listed<FactionEntry>) => parentOf(x)?.name ?? (headsOf(x) ? plural(headsOf(x), "faction") : null);
  const sort = q.sort ?? DEFAULT_SORT;
  const key = (x: Listed<FactionEntry>): string | number | null => sort.key === "name" ? nameOrder(x.name)
    // By group, a heading faction sorts with the ones under it.
    : sort.key === "group" ? (parentOf(x)?.name ?? (headsOf(x) ? x.name : null))?.toLowerCase() ?? null : sort.key === "header" ? x.header?.toLowerCase() ?? null : x.factionId;
  const sorted = byRank(sortRows(matched, key, sort.desc, (x) => x.factionId), ranked, Boolean(q.sort));
  const rows = sorted.filter((x) => !SPECIALISATION.test(x.name));
  // Grouped by the profession their name starts with; sorting by the whole name puts groups and names in name order.
  const professions = new Map<string, Listed<FactionEntry>[]>();
  for (const x of sorted.filter((x) => SPECIALISATION.test(x.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    const profession = SPECIALISATION.exec(x.name)![1]!;
    professions.set(profession, [...(professions.get(profession) ?? []), x]);
  }
  const { shown, pages, per } = paged(rows, q);
  const here = (over: Partial<FactionQuery>) => href({ ...q, page: 1, ...over });

  // Two lists, each with its own confirmed line and marks: what one holds says nothing about the other.
  const reputations = all.filter((x) => !SPECIALISATION.test(x.name));
  const specialisations = all.filter((x) => SPECIALISATION.test(x.name));
  const someConfirmed = confirmedState(specialisations, confirmations) === "some";
  const columns = listColumns<Listed<FactionEntry>>([
    { key: "name", header: "Name", sortable: true, cell: (x) => <NameCell linked href={factionHref(x.factionId, x.name)} tone={sideTone(x.header ?? parentOf(x)?.name)}>{x.name}</NameCell> },
    { key: "header", header: "Header", sortable: true, cell: (x) => x.header ?? DASH, value: (x) => x.header ?? null, phone: (x) => x.header ?? null },
    { key: "group", header: "Group", sortable: true, value: groupOf,
      cell: (x) => {
        const p = parentOf(x);
        return p && listed.has(p.id) ? <Link prefetch={false} href={factionHref(p.id, p.name)} className="underline decoration-edge underline-offset-4 hover:decoration-fg">{p.name}</Link> : groupOf(x) ?? DASH;
      },
      phone: (x) => { const p = parentOf(x); return !p ? groupOf(x) : p.name === x.header ? null : `Part of ${p.name}`; },
    },
    confirmedColumn(confirmations),
    idColumn((x) => x.factionId),
  ], reputations);

  const headers = [...new Set(all.flatMap((x) => (x.header ? [x.header] : [])))].sort((a, b) => a.localeCompare(b));
  const underHeader = countBy(without.header, (x) => x.header);
  const controls: FilterControl[] = [
    {
      type: "menu", key: "header", label: "Header",
      options: [{ label: "Any header", href: here({ header: undefined }), on: !q.header, reset: true }, ...headers.map((h) => ({
        label: h, href: here({ header: h }), on: q.header === h, count: underHeader.get(h) ?? 0,
      }))],
    },
  ];
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={rows.length} noun={rows.length === 1 ? "faction" : "factions"} page={q.page} perPage={per} href={(page) => href({ ...q, page })} sizeHref={(n) => href({ ...q, per: n, page: 1 })} label="Faction pages" />;
  const chips = [
    ...(q.q ? [{ label: `Name: ${q.q}`, href: here({ q: undefined }) }] : []),
    ...(q.header ? [{ label: `Header: ${q.header}`, href: here({ header: undefined }) }] : []),
  ];
  const empty = !catalog ? <Unreadable />
    : filters(q) > 0 ? <NoMatches noun="factions" chips={chips} clearHref="/database/factions" />
    : <NoObservations>{noneListed("faction")}</NoObservations>;

  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Factions" aside={strip} />
        {catalog && <ListStatus noun="faction" all={reputations} confirmations={confirmations} />}
        <FilterBar
          label="Faction filters"
          search={{ action: "/database/factions", value: q.q, placeholder: "Name or id", label: "Filter by name or id", keep }}
          controls={controls}
          active={filters(q)}
          clearHref="/database/factions"
        />
        {respelled && rows.length > 0 && <Respelled q={respelled} />}
        <div className="mt-2">
          <DataTable
            dense
            caption={listCaption("factions", rows, confirmations)}
            columns={columns}
            rows={shown}
            rowKey={(x) => String(x.factionId)}
            sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
            sortHref={(k, dir) => here({ sort: nextSort(k, dir, DEFAULT_SORT) })}
            meta={phoneLine(columns)}
            empty={empty}
          />
        </div>
        {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
        {professions.size > 0 && (
          <section data-specialisations aria-labelledby="specialisations" className="mt-8">
            <h2 id="specialisations" className="text-h2-sm text-fg">Profession specialisations</h2>
            <p className="mt-1 text-meta text-fg-2">The game files keep these as factions; they are a profession&apos;s specialisation, not a reputation to earn.</p>
            {/* Unread reports are said once, above the factions. */}
            {confirmations && <div className="mt-2"><ListStatus noun="specialisation" all={specialisations} confirmations /></div>}
            <div className="mt-2 space-y-3">
              {[...professions].map(([profession, list]) => (
                <div key={profession}>
                  <h3 className="text-meta font-semibold text-fg">{profession}</h3>
                  <ul className="mt-1 grid gap-x-6 gap-y-1.5 text-cell sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((x) => <li key={x.factionId} className="min-w-0"><NameCell linked href={factionHref(x.factionId, x.name)} files={someConfirmed && !x.confirmed}><span title={x.name}><span aria-hidden="true">{x.name.replace(SPECIALISATION, "")}</span><span className="sr-only">{x.name}</span></span></NameCell></li>)}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}
      </article>
    </Container>
  );
}
