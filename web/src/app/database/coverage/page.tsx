import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { COVERAGE_TYPES, type CoverageType, type ZoneCoverage } from "@kb/coverage";
import { Container, DataTable, DataTitle, FilterBar, type SparseColumn } from "@/components/ui";
import { loadCoverageForPages } from "@/lib/coverage-summary";
import { cellDetail, cellRank, COVERAGE_SORTS, heldFacts, measuredLine, scoredTypes, shareText, TYPE_LABEL, zoneCoverageHref, type CoverageSort } from "@/lib/coverage-view";
import { pageMetadata } from "@/lib/seo";
import { PLATEAU_TYPES, type TypePlateau } from "@kb/plateau";
import { LINK } from "../entity";
import { listQuery, NoMatches, nextSort, sortParam, sortRows, Unreadable, type Search } from "../list-parts";
import Confirmed from "./Confirmed";
import { plateauDetail, plateauMeasured, plateauShare, plateauVerdict } from "./plateau";
import { coverageListHref } from "../list-hrefs";

const META = {
  title: "WoW Forever Database Coverage",
  description: "How much of each WoW: Forever zone players have confirmed and settled: quests, NPCs, pins, vendors, drops, rares, entrances, bosses and treasures.",
  path: "/database/coverage",
};
export const dynamic = "force-dynamic";

/** The zone with the most facts one or two installs short heads the list: a visit there confirms the most. */
const DEFAULT_SORT = { key: "needs" as CoverageSort, desc: true };

/** What a row sorts by: its name, a count the zone has, or a type's settled then confirmed share. */
function sortValue(z: ZoneCoverage, key: CoverageSort): string | number | null {
  if (key === "zone") return z.name;
  if (key === "needs") return z.needsTotal;
  if (key === "installs") return z.installs;
  if (key === "confirmed") { const { confirmed, held } = heldFacts(z); return held ? confirmed / held : null; }
  return cellRank(z.types[key as CoverageType]);
}

const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/** One bar per zone: how many of the facts held for it three installs agree on. */
function ZoneConfirmed({ zone }: { zone: ZoneCoverage }) {
  const { confirmed, held } = heldFacts(zone);
  return held ? <Confirmed confirmed={confirmed} total={held} noun="facts" /> : <span className="text-muted">Nothing reported yet</span>;
}

/** The lists' own query; the zones fit one page, so any later page is malformed. */
function coverageQuery(search: Search) {
  const q = listQuery(search, COVERAGE_SORTS);
  return q && q.page === 1 ? q : null;
}

export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = coverageQuery((await props.searchParams) ?? {});
  return { ...pageMetadata(META), ...(q && !q.q && !q.sort ? {} : { robots: { index: false, follow: true } }) };
}

export default async function CoveragePage(props: { searchParams?: Promise<Search> }) {
  const q = coverageQuery((await props.searchParams) ?? {});
  if (!q) notFound();
  // The stored score and plateau the cron writes; the page never works either out from the corpus.
  const stored = await loadCoverageForPages();
  const report = stored?.report ?? null;
  const plateau = stored?.plateau ?? null;
  const deciding = plateau ? PLATEAU_TYPES.map((t) => plateau.types.find((p) => p.type === t)!) : [];
  const here = (over: Partial<typeof q>) => coverageListHref({ q: "q" in over ? over.q : q.q, sort: "sort" in over ? over.sort : q.sort });

  // The search: a zone's name, or a quest or NPC id, which finds the zone the score counts it in.
  const text = q.q?.toLowerCase().replace(/^#/, "");
  const id = text && /^\d{1,9}$/.test(text) ? Number(text) : null;
  const found = id === null || !report ? [] : [
    ...report.locate.quests.filter(([x]) => x === id).map(([, zone]) => ({ what: `Quest ${id}`, zone })),
    ...report.locate.npcs.filter(([x]) => x === id).map(([, zone]) => ({ what: `NPC ${id}`, zone })),
  ];
  const zoneName = (mapId: number | null) => report?.zones.find((z) => z.mapId === mapId);
  const zones = (report?.zones ?? []).filter((z) => !text || (id !== null ? found.some((f) => f.zone === z.mapId) : z.name.toLowerCase().includes(text)));

  const sort = q.sort ?? DEFAULT_SORT;
  const rows = sortRows(zones, (z) => sortValue(z, sort.key), sort.desc, (z) => z.mapId);
  // A type no zone has a total for would be a column of unknown shares, so it has none.
  // Decided over every zone, so a search never changes the columns; a column the reader sorted by stays.
  const scored = scoredTypes(report?.zones ?? []);
  const typeColumns = COVERAGE_TYPES.filter((t) => scored.includes(t) || sort.key === t);
  // Named only beside an expected file that leaves some types out; without a file, measuredLine says it for all of them.
  const noTotal = !report?.expected ? [] : COVERAGE_TYPES.filter((t) => !scored.includes(t) && (report?.zones ?? []).some((z) => z.types[t].denominator === null));
  const columns: SparseColumn<ZoneCoverage>[] = [
    { key: "zone", header: "Zone", sortable: true, cell: (z) => <Link prefetch={false} href={zoneCoverageHref(z)} className={LINK}>{z.name}</Link> },
    { key: "confirmed", header: "Confirmed so far", sortable: true, cell: (z) => <ZoneConfirmed zone={z} /> },
    { key: "needs", header: "Need 1 or 2 more", numeric: true, sortable: true, cell: (z) => z.needsTotal.toLocaleString("en-US") },
    { key: "installs", header: "Installs", numeric: true, sortable: true, cell: (z) => z.installs.toLocaleString("en-US") },
    ...typeColumns.map((t): SparseColumn<ZoneCoverage> => ({
      key: t, header: TYPE_LABEL[t], numeric: true, sortable: true,
      cell: (z) => <span title={cellDetail(z.types[t])} className="tabular-nums">{shareText(z.types[t])}<span className="sr-only">: {cellDetail(z.types[t])}</span></span>,
    })),
  ];
  const plateauColumns: SparseColumn<TypePlateau>[] = [
    { key: "type", header: "Type", cell: (t) => TYPE_LABEL[t.type] },
    { key: "confirmed", header: "Confirmed", numeric: true, cell: (t) => <span className="tabular-nums">{plateauShare(t.shares.confirmed)}</span> },
    { key: "settled", header: "Settled", numeric: true, cell: (t) => <span className="tabular-nums">{plateauShare(t.shares.settled)}</span> },
    { key: "new", header: "Newly confirmed", numeric: true, cell: (t) => <span className="tabular-nums">{plateauShare(t.shares.newlyConfirmed)}</span> },
    { key: "plateau", header: "At plateau", cell: (t) => <span title={plateauDetail(t)}>{plateauVerdict(t.atPlateau)}<span className="sr-only">: {plateauDetail(t)}</span></span> },
  ];

  return (
    <Container width="data">
      <article>
        <DataTitle title="Coverage" meta={report ? `${report.zones.length} zones` : undefined} />
        <FilterBar
          label="Coverage search"
          search={{ action: META.path, value: q.q, placeholder: "Zone, quest id or NPC id", label: "Find a zone, quest or NPC", keep: q.sort ? { sort: sortParam(q.sort)! } : {} }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref={here({ q: undefined })}
        />
        {!report ? <Unreadable /> : (
          <>
            <p className="mt-2 mb-3 max-w-reading text-meta text-fg-2">
              The bar is the share of the facts held for a zone that three installs agree on. It says nothing of facts nobody has reported yet.
              {!q.sort && " Zones where one or two more installs would confirm the most facts are on top."}
              {scored.length > 0 && `${scored.length === 1 ? ` ${TYPE_LABEL[scored[0]]} reads` : " The other columns read"} settled / confirmed: the share of everything expected or reported there that players have settled, then confirmed.`}
            </p>
            {noTotal.length > 0 && <p className="mb-3 max-w-reading text-meta text-fg-2">No total is known yet for {listed(noTotal.map((t) => TYPE_LABEL[t].toLowerCase().replace("npcs", "NPCs")))}, so no share of the zone is given for them.</p>}
            <p className="mb-3 max-w-reading text-meta text-muted">{report.method}</p>
            <p className="mb-3 max-w-reading text-meta text-muted">{measuredLine(report)}</p>
            {plateau ? (
              <p className="mb-3 max-w-reading text-cell text-fg-2">
                Plateau: {plateau.site === true ? "reached" : plateau.site === false ? "not yet" : "[?]"}.{" "}
                {deciding.map((t, i) => <span key={t.type}>{i ? ", " : ""}{TYPE_LABEL[t.type]} {plateauVerdict(t.atPlateau)}</span>)}.{" "}
                <a href="#plateau" className={LINK}>The numbers</a>
              </p>
            ) : (
              <p className="mb-3 max-w-reading text-cell text-fg-2">Plateau: not measured yet. It is measured with the next data update.</p>
            )}
            {id !== null && (
              <p className="mb-3 text-cell text-fg-2">
                {found.length === 0 ? `No quest or NPC ${id} has been reported yet.` : found.map((f, i) => {
                  const z = zoneName(f.zone);
                  return <span key={i} className="mr-3">{f.what}: {z ? <>counted in <Link prefetch={false} href={zoneCoverageHref(z)} className={LINK}>{z.name}</Link></> : "in no released zone yet"}.</span>;
                })}
              </p>
            )}
            <DataTable
              dense
              caption={`Coverage by zone: ${rows.length} zones`}
              columns={columns}
              rows={rows}
              rowKey={(z) => String(z.mapId)}
              sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
              sortHref={(k, dir) => here({ sort: nextSort(k, dir, DEFAULT_SORT) })}
              meta={(z) => <>
                <ZoneConfirmed zone={z} />
                <span className="block pt-1">{z.installs.toLocaleString("en-US")} {z.installs === 1 ? "install" : "installs"} · {z.needsTotal.toLocaleString("en-US")} {z.needsTotal === 1 ? "fact needs" : "facts need"} 1 or 2 more</span>
              </>}
              empty={<NoMatches noun="zones" chips={q.q ? [{ label: `Search: ${q.q}`, href: here({ q: undefined }) }] : []} clearHref={META.path} />}
            />
            {report.unplaced.types.quests.observed + report.unplaced.types.npcs.observed > 0 && (
              <p className="mt-3 max-w-reading text-meta text-muted">
                Not in any zone yet, so in no share: {report.unplaced.types.quests.observed.toLocaleString("en-US")} quests whose giver has no agreed place
                and {report.unplaced.types.npcs.observed.toLocaleString("en-US")} NPCs seen only inside a dungeon or on no released map.
              </p>
            )}
            {plateau && (
              <section aria-labelledby="plateau" className="mt-6">
                <h2 id="plateau" className="mb-2 text-h2-sm text-fg sm:text-h2">Plateau</h2>
                <DataTable dense caption="Plateau by type: the types the site's plateau is measured on" columns={plateauColumns} rows={deciding} rowKey={(t) => t.type} meta={(t) => plateauDetail(t)} />
                <p className="mt-2 max-w-reading text-meta text-muted">{plateauMeasured(plateau)} {plateau.method}</p>
              </section>
            )}
          </>
        )}
      </article>
    </Container>
  );
}
