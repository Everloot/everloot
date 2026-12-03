import Link from "@/components/Link";
import { Card, Container, PageHeader, SectionHeading } from "@/components/ui";
import { ecosystemProjects, projectHref } from "@/data/open-source-projects";
import { approvedAddon } from "@/data/addon-repos";
import { trailFor } from "@/lib/breadcrumbs";
import { loadEcosystem } from "@/lib/ecosystem";
import { pageMetadata } from "@/lib/seo";
import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const project = ecosystemProjects.find((candidate) => candidate.id === id);
  return project
    ? pageMetadata({ title: project.name, description: project.summary, path: projectHref(project.id) })
    : { title: "Project not found", robots: { index: false, follow: false } };
}

export default async function EcosystemProject({ params }: Props) {
  const { id } = await params;
  const listed = ecosystemProjects.find((project) => project.id === id);
  if (!listed) notFound();
  const path = projectHref(listed.id);
  if (path !== `/addons/ecosystem/${id}`) redirect(path);

  const { projects } = await loadEcosystem();
  const project = projects.find((row) => row.id === id);
  const facts = project?.metrics?.status === "ok" ? project.metrics : null;
  const release = facts?.release;
  const addon = listed.addonNames[0] ? approvedAddon(listed.addonNames[0]) : null;
  const repo = `https://github.com/${listed.repo}`;
  return (
    <Container width="data">
      <article>
        <PageHeader
          title={listed.name}
          lede={listed.summary}
          trail={[...trailFor("/addons/ecosystem")!, { name: listed.name, path }]}
          actions={
            <>
              <a href={repo} className="btn btn-primary min-h-11">View on GitHub</a>
              {addon && <Link href={`/addons/${encodeURIComponent(addon.name)}`} className="btn min-h-11">Addon profile</Link>}
            </>
          }
        />
        <div className="grid gap-4 md:grid-cols-2">
          <Card as="section" aria-labelledby="release">
            <SectionHeading id="release">Latest release</SectionHeading>
            <p className="text-fg-2">
              {release
                ? <><a className="text-fg underline" href={release.url}>{release.tag}</a> · <time dateTime={release.date}>{release.date.slice(0, 10)}</time></>
                : <a className="text-fg underline" href={`${repo}/releases`}>Open releases on GitHub</a>}
            </p>
          </Card>
          <Card as="section" aria-labelledby="repository">
            <SectionHeading id="repository">Repository activity</SectionHeading>
            {facts ? (
              <>
                <dl className="grid grid-cols-2 gap-3">
                  <div><dt className="text-meta text-muted">Commits in 4 weeks</dt><dd>{facts.commits4w ?? "Unavailable"}</dd></div>
                  <div><dt className="text-meta text-muted">Contributors</dt><dd>{facts.contributors ?? "Unavailable"}</dd></div>
                  <div><dt className="text-meta text-muted">Open issues</dt><dd>{facts.openIssues ?? "Unavailable"}</dd></div>
                  <div><dt className="text-meta text-muted">License</dt><dd>{facts.license ?? "See repository"}</dd></div>
                </dl>
                <p className="mt-3 text-meta text-muted">GitHub snapshot from <time dateTime={facts.fetchedAt}>{facts.fetchedAt.slice(0, 10)} UTC</time>.</p>
              </>
            ) : <p className="text-fg-2">Repository metrics are unavailable.</p>}
          </Card>
          <Card as="section" aria-labelledby="contribute">
            <SectionHeading id="contribute">Contribute</SectionHeading>
            <div className="flex flex-wrap gap-2">
              <a className="btn min-h-11" href={`${repo}/issues`}>Open issues</a>
              <a className="btn min-h-11" href={`${repo}/pulls`}>Pull requests</a>
            </div>
          </Card>
        </div>
      </article>
    </Container>
  );
}
