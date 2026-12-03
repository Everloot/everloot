import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { className } from "@/components/builds/describe";
import { CLASS_TEXT } from "@/components/talents/TalentTreeView";
import { Badge, Container, DataTable, DataTitle, type Column } from "@/components/ui";
import { publicProfile, type PublicProfile } from "@/lib/account-shell";
import { profilesOn } from "@/lib/profiles";
import { savedBuildsOn, shortPath } from "@/lib/saved-builds";
import Link from "@/components/Link";
import { scoredProjects } from "@/data/open-source-projects";
import { activeContributionScore, publicOpenSourceCredit } from "@/lib/open-source-store";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };
type Character = NonNullable<PublicProfile["characters"]>[number] & { row: number };
type Build = NonNullable<PublicProfile["builds"]>[number];

/** The profile, or null when the switch is off, the handle is unknown or the profile is not public. */
async function load(handle: string): Promise<PublicProfile | null> {
  if (!profilesOn()) return null;
  try {
    return await publicProfile(handle);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const profile = await load((await params).handle);
  if (!profile) return { title: "Page not found", robots: { index: false, follow: false } };
  const name = profile.displayName ?? `@${profile.handle}`;
  // Indexed only while public: an off or unknown profile is a 404 with noindex.
  return pageMetadata({ title: `${name} (@${profile.handle})`, description: `${name}'s characters and shared talent builds on Everloot.`, path: `/u/${profile.handle}` });
}

/** A player's public profile: only what they ticked. Never their BattleTag, email or a build they did not share. */
export default async function PublicProfilePage({ params }: Props) {
  const profile = await load((await params).handle);
  if (!profile) notFound();
  const { characters, status } = profile;
  const github = await publicOpenSourceCredit(profile.handle);
  const now = new Date();
  const highlights = github ? await Promise.all(scoredProjects.map(async (project) => ({
    project, score: await activeContributionScore(project.id, github.github_id, now),
  }))) : [];
  // A shared build opens at /b/<slug>, which is a 404 while EVERLOOT_SAVED_BUILDS is off.
  const builds = savedBuildsOn() ? profile.builds : null;

  const characterColumns: Column<Character>[] = [
    {
      key: "name", header: "Name",
      cell: (c) => (
        <span className="inline-flex min-w-0 items-center gap-2">
          <span className={CLASS_TEXT[c.classSlug] ?? "text-fg"}>{c.name}</span>
          {c.main && <Badge tone="neutral">Main</Badge>}
        </span>
      ),
    },
    { key: "class", header: "Class", nowrap: true, cell: (c) => <span className="text-fg-2">{className(c.classSlug)}</span> },
    { key: "realm", header: "Realm", cell: (c) => <span className="text-fg-2">{c.realm ?? "–"}</span> },
  ];
  const buildColumns: Column<Build>[] = [
    { key: "name", header: "Build", cell: (b) => <a href={shortPath(b.slug)} className="text-fg hover:text-accent [overflow-wrap:anywhere]">{b.name}</a> },
    { key: "class", header: "Class", nowrap: true, cell: (b) => <span className={CLASS_TEXT[b.classSlug] ?? "text-fg-2"}>{className(b.classSlug)}</span> },
    { key: "updated", header: "Updated", nowrap: true, cell: (b) => <time dateTime={b.updatedAt} className="font-mono tabular-nums text-fg-2">{b.updatedAt.slice(0, 10)}</time> },
  ];

  return (
    <Container>
      <DataTitle title={profile.displayName ?? `@${profile.handle}`} meta={profile.displayName ? `@${profile.handle}` : undefined} />
      {status && <p className="mb-6 text-cell text-fg-2">{status.emoji} {status.text}</p>}
      <div className="space-y-6">
        {characters && (
          <section aria-labelledby="characters" className="space-y-2">
            <h2 id="characters" className="text-cell font-semibold text-fg">Characters</h2>
            <DataTable dense caption="Characters" columns={characterColumns} rows={characters.map((c, row) => ({ ...c, row }))} rowKey={(c) => String(c.row)}
              meta={(c) => [className(c.classSlug), c.realm].filter(Boolean).join(" · ")}
              empty={<p className="px-3 py-4 text-cell text-muted">No characters yet.</p>} />
          </section>
        )}
        {builds && (
          <section aria-labelledby="builds" className="space-y-2">
            <h2 id="builds" className="text-cell font-semibold text-fg">Shared builds</h2>
            <DataTable dense caption="Shared builds" columns={buildColumns} rows={builds} rowKey={(b) => b.slug}
              meta={(b) => `${className(b.classSlug)} · ${b.updatedAt.slice(0, 10)}`}
              empty={<p className="px-3 py-4 text-cell text-muted">No shared builds yet.</p>} />
          </section>
        )}
        {github && (
          <section aria-labelledby="open-source" className="space-y-2 text-cell">
            <h2 id="open-source" className="font-semibold text-fg">Open source</h2>
            <p><a className="text-fg underline underline-offset-4" href={`https://github.com/${encodeURIComponent(github.github_login)}`}>@{github.github_login}</a> · Verified GitHub</p>
            {github.character_name && <p className="text-fg-2">{[github.character_name, github.character_realm].filter(Boolean).join(" · ")}</p>}
            {highlights.map(({ project, score }) => score && (
              <p key={project.id}>
                <Link className="text-fg underline underline-offset-4" href={`/rankings/open-source?project=${project.id}`}>{project.name}</Link>
                {" · "}{score.xp.toLocaleString("en")} XP · Level {score.level}
                {score.badges.length > 0 && ` · ${score.badges.join(", ")}`}
              </p>
            ))}
          </section>
        )}
        {!characters && !builds && !status && !github && <p className="text-cell text-muted">Nothing shared here yet.</p>}
      </div>
    </Container>
  );
}
