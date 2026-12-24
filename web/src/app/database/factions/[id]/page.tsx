import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import LoreSection from "@/components/LoreSection";
import { Tabs, TooltipFrame } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { factionChildren, factionHeaderOnly, factionHref, factionInFiles, loadCatalog, parseSegment } from "@/lib/completion-lists";
import { STANDING_NAMES } from "@kb/completion";
import { unnamedFaction } from "@/lib/files-names";
import { entityTitle } from "@/lib/entity-meta";
import { entitySummary } from "@/lib/evidence";
import { loreFor } from "@/lib/lore-links";
import { pageMetadata } from "@/lib/seo";
import { CLIENT_LABEL } from "@kb/edges";
import { EMPTY, EmptyTab, EntityPage, LINK, Unreachable, known } from "../../entity";
import { neighbours, REPORTS_UNREAD } from "../../short-page";
import { EntityIcon } from "@/components/game/EntityIcon";
import { loadSiteAssets } from "@/lib/game-assets";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

/** The quick-facts line that says whether three installs reported the faction in their reputation pane. */
const REPORTED = "3 of 3 installs agree";
/** The name line of a page whose name is the game files', in the words the item pages use for it. */
const FILES_NAME = "The name is shown from the game files; players have not reported it yet.";
/** The same line once players confirm the faction: their game can be in any language, so the name stays the English files'. */
const CONFIRMED_NAME = "The name is shown from the English game files; players confirm the faction, in whatever language they play.";
/** The name line of a confirmed faction the English files do not list. */
const NO_ENGLISH_NAME = "The game files we have hold no English name for it, so none is shown.";
const FILES_NAME_UNREAD = "The name is shown from the game files.";

/**
 * The eight standings of a reputation, lowest first, as the game names them. The points each needs are not drawn: no
 * game file read so far holds them, so the bar is a legend of the names and nothing more.
 */
function StandingLegend({ name }: { name: string }) {
  return (
    <section data-standings aria-labelledby="standings-heading" className="mb-6">
      <h2 id="standings-heading" className="mb-2 text-h2-sm font-semibold text-fg sm:text-h2">Standings</h2>
      <ol aria-label={`${name}: standings, lowest first`} className="grid grid-cols-4 gap-px overflow-hidden rounded-control border border-line bg-line sm:grid-cols-8">
        {STANDING_NAMES.map((standing, i) => (
          <li key={standing} data-standing={standing} className="flex items-center gap-2 bg-panel px-2 py-1.5 text-cell text-fg">
            <span className="font-mono text-xs tabular-nums text-muted">{i + 1}</span>{standing}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-meta text-muted">The points each standing needs are in none of the game files read so far.</p>
    </section>
  );
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { id: segment } = await props.params;
  const id = parseSegment(segment);
  const entry = id === null ? undefined : (await loadCatalog())?.factions.find((f) => f.factionId === id);
  // A listed entry is a page, from the game files or three players' reports; nothing listed says noindex rather than cache a thin page.
  if (!entry) return { robots: { index: false, follow: true } };
  return {
    ...pageMetadata({ title: entityTitle(entry.name, "faction"), description: `${entry.name === unnamedFaction(entry.factionId) ? `A reputation faction in WoW: Forever that the game files we have do not name, ID ${entry.factionId}` : `The ${entry.name} reputation faction in WoW: Forever`}${entry.header ? `, under ${entry.header}` : ""}${entry.confirmed ? ". Three installs report it." : `. ${CLIENT_LABEL}.`}`, path: factionHref(entry.factionId, entry.name), image: `${factionHref(entry.factionId, entry.name)}/opengraph-image` }),
    // A header the files list with no standing of its own is a thin page: noindex, and out of the sitemap.
    robots: { index: !factionHeaderOnly(entry), follow: true },
  };
}

export default async function FactionPage(props: Props) {
  const { id: segment } = await props.params;
  const id = parseSegment(segment);
  if (id === null) notFound();
  const catalog = await loadCatalog();
  const entry = catalog?.factions.find((f) => f.factionId === id);
  if (catalog && !entry) notFound();
  if (entry) {
    const canonical = factionHref(entry.factionId, entry.name);
    if (`/database/factions/${segment}` !== canonical) permanentRedirect(canonical);
  }
  const title = entry?.name ?? `Faction ${id}`;
  const trail = [...trailFor("/database/factions")!, { name: title, path: `/database/factions/${segment}` }];
  // The files' parent, linked when it has a page of its own; else the header three players saw it under.
  const files = factionInFiles(id);
  const parent = files?.parent && catalog?.factions.some((f) => f.factionId === files.parent!.id)
    ? <Link href={factionHref(files.parent.id, files.parent.name)} className={LINK}>{files.parent.name}</Link>
    : files?.parent?.name ?? entry?.header ?? null;
  // Reports that could not be read say nothing about this faction: unrecorded, never "0 of 3".
  const unread = !entry?.confirmed && !catalog?.confirmations;
  // The page in a few lines: what it is, who reported it, what the files say, and where the name came from.
  const under = files?.parent?.name ?? entry?.header ?? null;
  const [what, observed, name] = entry
    ? entitySummary({
      identity: `${entry.major ? "A major faction" : files?.header ? "A header of the reputation pane" : "A reputation faction"}${under ? ` under ${under}` : ""} in WoW: Forever.`,
      observed: entry.confirmed ? "Players reported it in their reputation pane, three installs agreeing." : unread ? REPORTS_UNREAD : "No player has reported it in a reputation pane yet.",
      nameFrom: entry.confirmed ? "players" : "none",
    })
    : [];
  const inFiles = files
    ? `The game files list it${files.parent ? ` under ${files.parent.name}` : ""}${files.header ? " and name it as other factions' parent" : ""}.`
    : "No game file read so far lists it.";
  // The name is the files' own wherever they list the faction, so the name line says so.
  const nameLine = files ? (entry?.confirmed ? CONFIRMED_NAME : unread ? FILES_NAME_UNREAD : FILES_NAME) : entry?.name === unnamedFaction(id) ? NO_ENGLISH_NAME : name;
  const summary = entry ? [what, observed, inFiles, "No quest is linked to it yet.", nameLine] : [];
  // The archive files a faction under no type of its own, so its page is one of the "other" pages.
  const lore = entry ? await loreFor("faction", id, entry.name) : null;
  // The Alliance and Horde have the game's own emblem; no other faction has art.
  const emblem = entry ? (await loadSiteAssets())?.factions.get(entry.name.toLowerCase()) : undefined;
  // The factions the files list under this one, each with a page of its own.
  const children = entry ? factionChildren(id).filter((c) => catalog?.factions.some((f) => f.factionId === c.id)) : [];
  // The standings legend fits a faction with a standing of its own: not a renown faction, not a bare header.
  const standings = entry && !entry.major && !factionHeaderOnly(entry);

  // Sub-factions, a renown kind or three agreeing installs give a page something to show; with none it is a short one.
  const short = entry && !children.length && !entry.major && !entry.confirmed;
  // The factions under the same parent first, then the rest of the list.
  const siblings = files?.parent ? factionChildren(files.parent.id).filter((c) => catalog?.factions.some((f) => f.factionId === c.id)) : [];
  const listed = siblings.length > 1 ? siblings : (catalog?.factions ?? []).map((f) => ({ id: f.factionId, name: f.name }));

  return (
    <EntityPage
      name={title}
      degraded={!catalog?.confirmations}
      jsonLd={entry && { name: title, path: factionHref(entry.factionId, entry.name), identifier: `faction:${id}` }}
      header={{ trail, icon: <EntityIcon src={emblem} />, title, meta: ["Faction", parent ?? null, short ? CLIENT_LABEL : <span key="id" className="tabular-nums">ID {id}</span>] }}
      short={short && {
        needs: ["Which quests and creatures give reputation with it.", "How many points each standing needs."],
        path: factionHref(entry.factionId, entry.name),
        reporters: unread ? null : entry.reporters,
        more: { heading: siblings.length > 1 ? `More under ${files!.parent!.name}` : "More factions", links: neighbours(listed, (f) => f.id === id).map((f) => ({ href: factionHref(f.id, f.name), name: f.name })), all: { href: "/database/factions", name: "All factions" } },
      }}
      box={entry && !short && (
        <TooltipFrame name={entry.name} label={entry.confirmed ? `${entry.name}, confirmed by players${files && entry.filesName ? ", name from the game files" : ""}` : `${entry.name}, ${CLIENT_LABEL.toLowerCase()}`}>
          {entry.header && <p>{entry.header}</p>}
          {entry.major && <p>Major faction</p>}
        </TooltipFrame>
      )}
      facts={entry && [
        // Only a header says so: "Header: No" tells a reader nothing.
        ...(files?.header ? [{ label: "Header", value: "Yes" }] : []),
        ...(parent ? [{ label: "Parent faction", value: parent }] : []),
        ...(entry.major ? [{ label: "Kind", value: "Major faction" }] : []),
        ...(children.length ? [{ label: "Sub-factions", value: children.length, numeric: true }] : []),
        // Short of three installs: the meter with how many have reported, never the words "not reported".
        { label: "Player reports", value: unread ? "Unrecorded" : known(entry.confirmed ? REPORTED : null, entry.reporters) },
        { label: "Track this", value: <Link href="/tools/collections" className={LINK}>Collections tool</Link> },
        // The header line carries the id on a full page.
        ...(short ? [{ label: "ID", value: id, numeric: true }] : []),
      ]}
      notices={!entry && <Unreachable />}
      summary={entry ? summary : undefined}
      main={entry && <>
        {standings && <StandingLegend name={entry.name} />}
        {!short && <Tabs
          label={`${entry.name}: relations`}
          tabs={[
            {
              id: "reputation-from", label: "Reputation from", count: 0,
              // A quest is public once 3 installs report it; which faction it pays is in no file read so far and in no report.
              panel: <EmptyTab action={null} message={EMPTY.factionQuests} />,
            },
            ...(children.length ? [{
              id: "sub-factions", label: "Sub-factions", count: children.length,
              panel: (
                <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {children.map((c) => <li key={c.id} className="text-cell"><Link href={factionHref(c.id, c.name)} className={LINK}>{c.name}</Link></li>)}
                </ul>
              ),
            }] : []),
          ]}
        />}
      </>}
      related={entry && <LoreSection match={lore} />}
      openData={entry && { report: { type: "Faction", id, path: factionHref(entry.factionId, entry.name) }, text: [`${entry.name} (faction ${id})`, ...summary, `Source: https://everloot.app${factionHref(entry.factionId, entry.name)}`].join("\n") }}
    />
  );
}
