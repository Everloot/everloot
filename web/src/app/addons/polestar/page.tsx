import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { POLESTAR } from "@/data/polestar";
import TrackedDownload from "@/components/TrackedDownload";
import { polestarLive } from "@/lib/polestar-github";
import { trailFor } from "@/lib/breadcrumbs";
import { Card, Container, DataTable, Entry, EntryList, PageHeader, SectionHeading } from "@/components/ui";
import { ContributionBoard, openSourceRankings, seasonLabel } from "../ContributionBoard";
import { loadOpenSourceBoard } from "@/lib/open-source-store";
import { monthKey } from "@/lib/open-source-score";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...pageMetadata({ title: "Polestar: WoW Forever Leveling Guide Addon", description: "What Polestar is, how to install it, its commands and licence, where it needs help, and its guide packs for WoW: Forever leveling.", path: "/addons/polestar" }),
};

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const button = "btn min-h-11";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Command = (typeof POLESTAR.commands)[number];

export default async function PolestarPage() {
  const season = monthKey(new Date());
  const [live, board] = await Promise.all([polestarLive(), loadOpenSourceBoard("polestar", season)]);
  return (
    <Container width="data">
      <article>
        <div className="relative mb-8 overflow-hidden rounded-card border border-line bg-panel px-5 pt-5 sm:px-8 sm:pt-8">
          <div className="relative z-10 max-w-3xl">
            <PageHeader
              trail={trailFor("/addons/polestar")!}
              title={<span className="font-bold tracking-tight sm:text-6xl">Polestar</span>}
              lede="Leveling routes, waypoints and community guide packs for WoW: Forever."
              actions={
                <>
                  <TrackedDownload className={`${button} btn-primary`} href={POLESTAR.curseforge} addon="polestar" to="curseforge">Install Polestar</TrackedDownload>
                  <TrackedDownload className={button} href={POLESTAR.releases} addon="polestar" to="github">GitHub releases</TrackedDownload>
                  <Link className={button} href="/addons/polestar/packs">Guide packs</Link>
                </>
              }
            />
          </div>
          <div className="pointer-events-none absolute right-14 top-8 hidden size-44 place-items-center rounded-full border border-edge lg:grid" aria-hidden="true">
            <div className="grid size-32 place-items-center rounded-full border border-edge">
              <div className="grid size-12 rotate-45 place-items-center border-2 border-accent">
                <div className="size-4 bg-accent" />
              </div>
            </div>
          </div>
          <div className="relative z-10 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line py-4 text-cell">
            <strong className="text-fg">Latest release</strong>
            {live ? (
              <>
                <a className={link} href={live.release.url}>{live.release.tag}</a>
                <time dateTime={live.release.date} className="text-muted">{live.release.date}</time>
              </>
            ) : <a className={link} href={POLESTAR.releases}>See current release on GitHub</a>}
          </div>
        </div>

        <div className="space-y-10 text-fg-2">
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
            <Card as="section" aria-labelledby="season">
              <SectionHeading id="season" note={seasonLabel(season)}>Season leaderboard</SectionHeading>
              <ContributionBoard board={board} project="Polestar" preview />
              <Link className={`${button} mt-4`} href={`${openSourceRankings}?project=polestar`}>Open Source Addons rankings</Link>
            </Card>
            <Card as="section" aria-labelledby="activity">
              <SectionHeading id="activity">Recently shipped</SectionHeading>
              {board.state === "ready" && board.recent.length > 0 ? (
                <EntryList label="Recent Polestar changes">
                  {board.recent.slice(0, 4).map((change) => (
                    <Entry key={change.number} as="h3" href={`https://github.com/fitzforge/polestar/pull/${change.number}`}
                      title={change.title} meta={`#${change.number} · ${change.at.slice(0, 10)}`} />
                  ))}
                </EntryList>
              ) : <p>See the work included in <a className={link} href={live?.release.url ?? POLESTAR.releases}>Polestar&apos;s releases</a>.</p>}
            </Card>
          </div>

          <section aria-labelledby="install" className="max-w-3xl space-y-3">
            <SectionHeading id="install">About and installation</SectionHeading>
            <p>
              A guide window tells you the next step, an arrow points the way, and goals tick themselves off as you play.
              The 1 to 60 guides use routes calculated for each faction. Anyone can write and publish a guide pack.
            </p>
            <p>
              Unzip the Polestar folders straight into the game&apos;s AddOns folder and restart the game completely.
              Find support and share reports on <a className={link} href={POLESTAR.discord}>Discord</a>.
            </p>
          </section>

          <section aria-labelledby="commands" className="max-w-3xl space-y-3">
            <SectionHeading id="commands">Commands</SectionHeading>
            <DataTable<Command>
              caption="Polestar slash commands"
              columns={[
                { key: "command", header: "Command", nowrap: true, cell: ([command]) => <code className="font-mono text-accent">{command}</code> },
                { key: "text", header: "What it does", cell: ([, text]) => <span className="text-fg-2">{text}</span> },
              ]}
              rows={[...POLESTAR.commands]}
              rowKey={([command]) => command}
            />
          </section>

          <section aria-labelledby="packs" className="space-y-3">
            <SectionHeading id="packs">Guide packs</SectionHeading>
            <p>
              A guide pack is someone else&apos;s guides for Polestar, published as its own addon. Polestar ships its own
              guides as a pack too, but does not host or recommend anyone else&apos;s, so Everloot keeps an independent list.
            </p>
            <ul className="space-y-1">
              <li><Link className={link} href="/addons/polestar/packs">Guide packs you can install</Link></li>
              <li><Link className={link} href="/addons/polestar/wanted">Routes and guides worth building</Link></li>
              <li><a className={link} href={POLESTAR.handbook}>Polestar&apos;s handbook for writing a pack</a></li>
            </ul>
          </section>

          <section aria-labelledby="help" className="space-y-3">
            <SectionHeading id="help">Help Polestar</SectionHeading>
            {live ? (
              <>
                {live.helpWanted.length > 0 && (
                  <ul className="list-disc space-y-1 pl-6">
                    {live.helpWanted.map((issue) => (
                      <li key={issue.number}><a className={link} href={issue.url}>#{issue.number} {issue.title}</a></li>
                    ))}
                  </ul>
                )}
                <p>
                  <a className={link} href={POLESTAR.bugReports}>{plural(live.bugReports, "open bug report", "open bug reports")}</a> from
                  players and {plural(live.openIssues, "open issue", "open issues")} in all, <a className={link} href={POLESTAR.issues}>on GitHub</a>.
                  Reports are welcome on the Discord too.
                </p>
              </>
            ) : (
              <p>Live details from GitHub are unavailable right now. Open requests are on <a className={link} href={POLESTAR.issues}>GitHub</a>.</p>
            )}
          </section>

          <section aria-labelledby="licence" className="space-y-3">
            <SectionHeading id="licence">Licence</SectionHeading>
            <p>
              Polestar is GPL-3.0 (<a className={link} href={POLESTAR.license}>LICENSE</a>). An added permission
              (<a className={link} href={POLESTAR.licenseException}>LICENSE-EXCEPTION.md</a>) lets authors publish packs produced
              by its compiler under terms of their choice. It does not cover Polestar&apos;s code or text copied from its own
              guides.
            </p>
          </section>
        </div>

        <p className="mt-12 text-xs text-muted">
          Not affiliated with or endorsed by Polestar&apos;s authors. Everloot&apos;s maintainer contributes to Polestar:{" "}
          <a className={link} href={POLESTAR.maintainerPrs}>their pull requests</a>.
        </p>
      </article>
    </Container>
  );
}
