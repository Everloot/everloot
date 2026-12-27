import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import EntityLink from "@/components/EntityLink";
import { EntityIcon } from "@/components/game/EntityIcon";
import ItemTip from "@/components/game/ItemTip";
import { Badge, DataTable, filledColumns, TooltipFrame } from "@/components/ui";
import { qualityNamed } from "@/components/ui/quality";
import { trailFor } from "@/lib/breadcrumbs";
import { achievementHref, achievementMergedInto, isDevelopmentAchievement, loadCatalog, NO_POINTS, parseSegment, pointsText, TRACKER_NEEDS } from "@/lib/completion-lists";
import { entityTitle } from "@/lib/entity-meta";
import { asOfLine } from "@/lib/evidence";
import { loadItemTips, loadSiteAssets } from "@/lib/game-assets";
import { loreFor } from "@/lib/lore-links";
import LoreSection from "@/components/LoreSection";
import { pageMetadata } from "@/lib/seo";
import { zoneNamingPlaces } from "@/lib/places";
import { zoneHref } from "@/lib/zones";
import { CLIENT_LABEL } from "@kb/edges";
import { CLIENT_ACHIEVEMENTS } from "@/data/game-data/client-achievements";
import { EMPTY, EmptyTab, EntityPage, LINK, Unreachable } from "../../entity";
import { confirmedCell } from "../../list-parts";
import { categoryHref, categoryPath } from "../categories";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };
// Two criteria can read the same, so a row is keyed by its place in the list.
/** From this many criteria on, a list with no amounts is set in columns. */
const LIST_FROM = 6;
type Criterion = { text: string; required: number; i: number };

/** What the list's Confirmed column says of this achievement, in one line, with the word the column uses. */
function confirmedLine(state: ReturnType<typeof confirmedCell>, reporters: number): string {
  if (state === "Confirmed") return "Confirmed: three installs reported this achievement identically, which is what the list's Confirmed column counts.";
  if (state === "Unrecorded") return "Unrecorded: player confirmations could not be read just now, so the list's Confirmed column cannot say.";
  const sofar = reporters > 0 ? ` ${reporters} of 3 ${reporters === 1 ? "install has" : "installs have"} sent it so far.` : "";
  return `Unconfirmed: the list's Confirmed column counts an achievement once three installs report it identically.${sofar}`;
}

/** The achievement's title, points, description and criteria from the game files, or null for an id the build lacks. */
function fromFiles(id: number) {
  const entry = CLIENT_ACHIEVEMENTS.achievements[String(id)];
  return entry ?? null;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { id: segment } = await props.params;
  const id = parseSegment(segment);
  const listed = id === null ? undefined : (await loadCatalog())?.achievements.find((a) => a.achievementId === id);
  const entry = listed?.confirmed ? listed : undefined;
  const files = id === null ? null : fromFiles(id);
  if (id !== null && isDevelopmentAchievement(id, files?.title ?? listed?.name)) return { robots: { index: false, follow: true } };
  // A page exists for an id three players reported, or for one the game files carry.
  if (!listed && !files) return { robots: { index: false, follow: true } };
  const name = listed?.name ?? files?.title ?? `Achievement ${id}`;
  const criteria = entry?.criteria ? "reported criteria" : files?.criteria.length ? "the criteria from the game files" : "criteria count";
  return {
    ...pageMetadata({ title: entityTitle(name, "achievement"), description: `The ${name} achievement in WoW: Forever: category, points and ${criteria}, ${entry ? "from player reports and the build's own game files as each has them." : `from the build's own game files. ${CLIENT_LABEL}.`}`, path: achievementHref(id!, name), image: `${achievementHref(id!, name)}/opengraph-image` }),
    robots: { index: true, follow: true },
  };
}

export default async function AchievementPage(props: Props) {
  const { id: segment } = await props.params;
  const id = parseSegment(segment);
  if (id === null) notFound();
  const catalog = await loadCatalog();
  const listed = catalog?.achievements.find((a) => a.achievementId === id) ?? null;
  // A base entry is the game files' own, so it keeps the file-only presentation; only a confirmed one is a player report.
  const entry = listed?.confirmed ? listed : null;
  const files = fromFiles(id);
  // A development leftover has no page, as in the list (the catalog already drops it).
  if (isDevelopmentAchievement(id, files?.title ?? listed?.name)) notFound();
  if (catalog && !listed && !files) notFound();
  // A files-only twin the list folded into the same achievement (achievementRows) is that achievement's page.
  const into = catalog ? achievementMergedInto(catalog.achievements, id) : null;
  if (into) permanentRedirect(achievementHref(into.achievementId, into.name));
  const title = listed?.name ?? files?.title ?? `Achievement ${id}`;
  const canonical = achievementHref(id, title);
  if (`/database/achievements/${segment}` !== canonical) permanentRedirect(canonical);
  const trail = [...trailFor("/database/achievements")!, { name: title, path: `/database/achievements/${segment}` }];
  // The archive files an achievement under no type of its own, so its page is one of the "other" pages.
  const lore = listed || files ? await loreFor("achievement", id, title) : null;
  // Player reports win; the build's files fill the gaps, as "unconfirmed". The files' criteria show when
  // the reports did not carry criteria, or never happened.
  const fileVersion = CLIENT_ACHIEVEMENTS.build.version;
  const fileCriteria = entry?.criteria ?? files?.criteria.map((c) => ({ text: c.text, required: c.amount ?? 1 })) ?? [];
  const fromReports = Boolean(entry?.criteria);
  const points = entry?.points ?? files?.points ?? null;
  // The count beside a list counts that list: a confirmed entry's count (agreed by three installs) only stands alone when
  // no list shows. A raid kill installs report with 0 criteria and the files list Onyxia counts 1, not 0.
  const criteria = fileCriteria.length ? fileCriteria.length : entry ? entry.criteriaCount : files?.criteria.length ?? null;
  // The files' category path, top first; a category players reported wins, and the path shows only while it ends there.
  const filesPath = categoryPath(files?.category);
  const path = !entry || filesPath.at(-1)?.name === entry.category ? filesPath : [];
  const category = entry?.category || path.at(-1)?.name || null;
  const categoryLinks = path.length > 0 ? (
    <span>{path.map((step, i) => <span key={step.id}>{i > 0 && " › "}<Link href={categoryHref(step.name)} className={LINK}>{step.name}</Link></span>)}</span>
  ) : category && <Link href={categoryHref(category)} className={LINK}>{category}</Link>;
  const faction = files?.faction ? `${files.faction} only` : null;
  // An exploration achievement's zone: the one released zone whose game-file places most criteria name. Each criterion
  // it names links to that zone page's Places tab, where the place is listed.
  const explored = zoneNamingPlaces(fileCriteria.map((c) => c.text));
  const exploredHref = explored ? zoneHref(explored.zone.mapId, explored.zone.name) : null;
  const criterionText = (text: string) => (explored && explored.places.has(text.trim().toLowerCase())
    ? <Link href={`${exploredHref}#places`} className={LINK}>{text}</Link> : text);
  const criterionCell = (text: string) => (fromReports ? criterionText(text) : <span className="inline-flex items-baseline gap-1.5"><Badge tone="files" />{criterionText(text)}</span>);
  const criteriaCaption = `Criteria of ${title}${fromReports ? ", as three installs reported them" : ""}`;
  // A long list of plain criteria reads in columns; one that asks for amounts keeps the table that shows them.
  const asList = fileCriteria.length >= LIST_FROM && fileCriteria.every((c) => !(c.required > 1));
  const assets = files ? await loadSiteAssets() : null;
  const icon = assets?.achievementIcons.get(id);
  const rewardItem = files?.rewardItem;
  const tip = rewardItem ? (await loadItemTips(assets, [rewardItem])).get(rewardItem) : undefined;
  const facts: { label: string; value: ReactNode; numeric?: boolean }[] = [
    { label: "Category", value: categoryLinks || null },
    ...(faction ? [{ label: "Faction", value: faction }] : []),
    ...(explored ? [{ label: "Zone", value: <Link href={exploredHref!} className={LINK}>{explored.zone.name}</Link> }] : []),
    { label: "Points", value: points === 0 ? NO_POINTS : points, numeric: points !== 0 },
    { label: "Criteria", value: criteria, numeric: true },
    { label: "Track this", value: <Link href="/tools/collections" className={LINK}>Collections tool</Link> },
    { label: "ID", value: id, numeric: true },
  ];
  // The page in a few lines, from the facts above only: what it is, where each fact came from, whether three installs
  // confirmed it and when, and where to track it. No description or criteria text: game text stays in the page's own
  // sections, so the Copy for AI text carries none (docs/DATA_POLICY.md).
  const state = confirmedCell(listed ?? { confirmed: false }, catalog?.confirmations ?? false);
  const asOf = asOfLine(catalog?.dataAsOf ?? null, Date.now());
  const summary = entry || files ? [
    `${files?.statistic ? "A statistic the game keeps, not an achievement to earn" : category ? `An achievement in ${category}` : "An achievement"}, ${points === null ? "points not reported yet, " : points === 0 ? "" : `${pointsText(points).toLowerCase()}, `}${criteria === null ? "criteria count not reported yet" : `${criteria} ${criteria === 1 ? "criterion" : "criteria"}`}.`,
    entry?.filesName
      ? `Three installs confirm the achievement, under another name than the English game files use. The points${fileCriteria.length ? "" : " and criteria count"} are as they reported them; the name${category ? ", category" : ""}${fileCriteria.length ? ", criteria and their count" : ""} shown are the game files' (build ${fileVersion}), unconfirmed.`
      : entry
      ? fileCriteria.length && !fromReports ? `The category and points are as three installs reported them; the criteria and their count are the game files' (build ${fileVersion}), unconfirmed.`
      : `The category, points and criteria count are as three installs reported them${fromReports ? ", and so is the criteria list"
        : entry.criteriaCount > 0 ? "; the criteria list shows once three installs report the same full list" : ""}.`
      : `The name${category ? ", category" : ""}, points and criteria are from the game files of build ${fileVersion}, unconfirmed.`,
    state === "Confirmed" ? `Three installs confirmed it${asOf ? ` (${asOf})` : ""}.`
      : state === "Unconfirmed" ? `Not confirmed yet: ${listed?.reporters ?? 0} of 3 installs have sent it${asOf ? ` (${asOf})` : ""}.`
      : "Whether players confirmed it is unrecorded: player confirmations could not be read just now.",
    `Track it in the Collections tool. ${TRACKER_NEEDS}`,
  ] : [];

  return (
    <EntityPage
      name={title}
      jsonLd={{ name: title, path: canonical, identifier: `achievement:${id}` }}
      header={{ trail, title, icon: <EntityIcon src={icon} unconfirmed={!entry} />, meta: ["Achievement", category, faction, <span key="id" className="tabular-nums">ID {id}</span>] }}
      box={entry ? (
        <TooltipFrame name={title} label={entry.filesName ? `${title}, confirmed by players, name from the game files` : `${title}, as players reported it`}>
          <p>{entry.category}</p>
          {entry.points !== 0 && <p>{pointsText(entry.points)}</p>}
        </TooltipFrame>
      ) : files && (files.description || files.points !== 0) && (
        // Neither text nor points in the files: the box would only repeat the name, so it is left out.
        <TooltipFrame name={title} label={`${title}, from the game files`}>
          <p aria-hidden={!files.description} className={files.description ? "" : "text-muted"}>{files.description ?? "The game files give no text for it"}</p>
          {/* No points is said once, in the facts. */}
          {files.points !== 0 && <p>{pointsText(files.points)}</p>}
        </TooltipFrame>
      )}
      facts={(entry || files) && facts}
      notices={!entry && !files && <Unreachable />}
      summary={summary}
      main={<>
        {asList && (
          <section aria-labelledby="criteria">
            <h2 id="criteria" className="mb-2 text-h2-sm text-fg sm:text-h2">Criteria</h2>
            <ul data-criteria-list aria-label={criteriaCaption} className="grid gap-x-6 gap-y-1.5 text-cell sm:grid-cols-2 lg:grid-cols-3">
              {fileCriteria.map((c, i) => <li key={i} className="min-w-0">{criterionCell(c.text)}</li>)}
            </ul>
          </section>
        )}
        {fileCriteria.length > 0 && !asList && (
          <DataTable
            dense
            caption={criteriaCaption}
            // Required is left out when no criterion needs more than one.
            columns={filledColumns<Criterion & { i: number }>([
              {
                key: "text", header: "Criterion",
                cell: (c: Criterion) => criterionCell(c.text),
              },
              { key: "required", header: "Required", numeric: true, blank: (c) => !(c.required > 1), cell: (c: Criterion) => (c.required > 1 ? c.required : null) },
            ], fileCriteria.map((c, i) => ({ ...c, i })))}
            rows={fileCriteria.map((c, i) => ({ ...c, i }))}
            rowKey={(c) => String(c.i)}
          />
        )}
        {!fromReports && fileCriteria.length > 0 && (
          <p className="mt-2 text-meta text-muted">Criteria read from the client&apos;s own files of build {fileVersion} (found in game files, unconfirmed). They show as players reported them once three installs send the same list.</p>
        )}
        {entry && !entry.criteria && entry.criteriaCount > 0 && fileCriteria.length === 0 ? (
          <EmptyTab players={false} action={null} message={EMPTY.criteria} />
        ) : null}
        {(files?.reward || rewardItem) && (
          <section aria-labelledby="rewards" className="mt-6">
            <h2 id="rewards" className="mb-2 text-h2-sm text-fg sm:text-h2">Rewards</h2>
            <ul className="space-y-2 text-cell">
              {files?.reward && <li className="flex items-baseline gap-1.5"><Badge tone="files" />{files.reward}</li>}
              {rewardItem && (
                <li><ItemTip tip={tip}><EntityLink kind="item" id={rewardItem} name={tip?.name} quality={qualityNamed(tip?.quality)} /></ItemTip></li>
              )}
            </ul>
          </section>
        )}
        {summary.length > 0 && <p data-confirmed-line className="mt-2 text-meta text-fg-2">{confirmedLine(state, listed?.reporters ?? 0)}</p>}
        {!entry && files && (
          <p className="mt-2 text-meta text-muted">Found in game files, unconfirmed. Criteria, text, category and rewards are the game files&apos;; the count of installs that earned it appears once three installs agree.</p>
        )}
      </>}
      related={<LoreSection match={lore} />}
      openData={summary.length > 0 && { report: { type: "Achievement", id, path: canonical }, text: [`${title} (achievement ${id})`, ...summary, `Source: https://everloot.app${canonical}`].join("\n") }}
    />
  );
}
