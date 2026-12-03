import Link from "@/components/Link";
import { ContributionBoard, ScoringRules, openSourceRankings, seasonLabel } from "@/app/addons/ContributionBoard";
import { Container, PageHeader } from "@/components/ui";
import { projectHref, scoredProjects } from "@/data/open-source-projects";
import { trailFor } from "@/lib/breadcrumbs";
import { availableSeasons, loadOpenSourceBoard, openSourceOn, validSeason } from "@/lib/open-source-store";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = {
  ...pageMetadata({ title: "Open Source Addon Rankings", description: "Season rankings for contributors to open source WoW: Forever addons.", path: openSourceRankings }),
  robots: { index: false, follow: true },
};

type Filters = Record<string, string | string[] | undefined>;
const first = (value: Filters[string]) => Array.isArray(value) ? value[0] : value;
const control = "min-h-11 rounded-control border border-edge bg-panel px-3";

export default async function OpenSourceRankings({ searchParams }: { searchParams: Promise<Filters> }) {
  const filters = await searchParams;
  const project = scoredProjects.find(({ id }) => id === first(filters.project)) ?? scoredProjects[0];
  const seasons = await availableSeasons(project.id, new Date());
  const selected = validSeason(first(filters.season));
  const season = selected && seasons.includes(selected) ? selected : seasons[0];
  const bots = first(filters.division) === "bots";
  const query = (first(filters.q) ?? "").trim().slice(0, 60);
  const board = await loadOpenSourceBoard(project.id, season, bots);
  const enabled = openSourceOn();
  return (
    <Container width="data">
      <PageHeader
        trail={trailFor(openSourceRankings)!}
        title="Open Source Addons"
        lede="Season rankings for the people building and maintaining WoW: Forever addons."
        actions={enabled && <Link className="btn min-h-11" href="/settings#open-source">Join the rankings</Link>}
      />
      <form aria-label="Filter open source rankings" action={openSourceRankings} className="mb-5 flex flex-wrap items-end gap-3 text-cell">
        <label className="grid min-w-44 gap-1">Project
          <select className={control} name="project" defaultValue={project.id}>
            {scoredProjects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">Season
          <select className={control} name="season" defaultValue={season}>
            {seasons.map((value) => <option key={value} value={value}>{seasonLabel(value)}</option>)}
          </select>
        </label>
        <label className="grid gap-1">Division
          <select className={control} name="division" defaultValue={bots ? "bots" : ""}>
            <option value="">Contributors</option>
            <option value="bots">Bots</option>
          </select>
        </label>
        <label className="grid min-w-40 flex-1 gap-1">Contributor
          <input className={control} type="search" name="q" defaultValue={query} maxLength={60} />
        </label>
        <button type="submit" className="btn btn-primary min-h-11">Apply</button>
      </form>
      <ContributionBoard board={board} project={project.name} query={query} bots={bots} />
      <p className="mt-4 text-cell"><Link className="text-fg underline underline-offset-4" href={projectHref(project.id)}>{project.name} project page</Link></p>
      <ScoringRules enabled={enabled} />
    </Container>
  );
}
