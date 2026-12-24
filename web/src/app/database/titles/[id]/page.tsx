import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { CLIENT_TITLES } from "@/data/game-data/client-titles";
import { trailFor } from "@/lib/breadcrumbs";
import { loadCatalog, parseSegment, titleDisplayName, titleFilesName, titleHref, titleMergedInto, titlePlacement, titleRows, titleSide, titleWithName, type TitleListRow } from "@/lib/completion-lists";
import { entitySummary } from "@/lib/evidence";
import { loreFor } from "@/lib/lore-links";
import { pageMetadata } from "@/lib/seo";
import LoreSection from "@/components/LoreSection";
import { CLIENT_LABEL } from "@kb/edges";
import { EntityPage, LINK, Unreachable, known } from "../../entity";
import { neighbours, REPORTS_UNREAD } from "../../short-page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

/** The quick-facts line that says whether three installs reported holding the title. */
const REPORTED = "3 of 3 installs agree";
/** The name line of a page whose name is the game files', in the words the item pages use for it. */
const FILES_NAME = "The name is shown from the game files; players have not reported it yet.";
const FILES_NAME_UNREAD = "The name is shown from the game files.";

/** The name the "Shown as" line puts in the title's slot: a sample, said to be one, never a player's. */
const SAMPLE_NAME = "Kaelen";
const PLACEMENT = { prefix: "Prefix, before the name", suffix: "Suffix, after the name" } as const;

/** A title in a list of links: its side where the files hold one rank name on each ("Sergeant"). */
const linkName = (t: TitleListRow) => { const side = titleSide(t.filesId); return `${titleDisplayName(t.name)}${side ? ` (${side})` : ""}`; };

/** Whether the game files list the title; null when the file could not be read. */
function titleInFiles(id: number): boolean | null {
  try { return CLIENT_TITLES.titles.some((t) => t.id === id); } catch { return null; }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { id: segment } = await props.params;
  const id = parseSegment(segment);
  const entry = id === null ? undefined : (await loadCatalog())?.titles.find((t) => t.titleId === id);
  // A listed entry is a page, from the game files or three players' reports; nothing listed says noindex rather than cache a thin page.
  if (!entry) return { robots: { index: false, follow: true } };
  const name = titleDisplayName(entry.name);
  return {
    ...pageMetadata({ title: `${name} (title)`, description: `The ${name} title in WoW: Forever${entry.confirmed ? ", as three installs reported it." : `. ${CLIENT_LABEL}.`}`, path: titleHref(entry.titleId, entry.name), image: `${titleHref(entry.titleId, entry.name)}/opengraph-image` }),
    robots: { index: true, follow: true },
  };
}

export default async function TitlePage(props: Props) {
  const { id: segment } = await props.params;
  const id = parseSegment(segment);
  if (id === null) notFound();
  const catalog = await loadCatalog();
  const entry = catalog?.titles.find((t) => t.titleId === id);
  if (catalog && !entry) notFound();
  // A game-files row the list merged into a confirmed title (titleRows) is that title's page.
  const into = catalog ? titleMergedInto(catalog.titles, id) : null;
  if (into) permanentRedirect(titleHref(into.titleId, into.name));
  if (entry) {
    const canonical = titleHref(entry.titleId, entry.name);
    if (`/database/titles/${segment}` !== canonical) permanentRedirect(canonical);
  }
  const title = entry ? titleDisplayName(entry.name) : `Title ${id}`;
  const trail = [...trailFor("/database/titles")!, { name: title, path: `/database/titles/${segment}` }];
  // Reports that could not be read say nothing about this title: unrecorded, never "0 of 3".
  const unread = !entry?.confirmed && !catalog?.confirmations;
  // The page in a few lines: what it is, who reported it, what the files say, and where the name came from.
  const [what, observed, name] = entry
    ? entitySummary({
      identity: "A character title in WoW: Forever.",
      // The addon reads the client's whole title list (GetTitleName for every id): a confirmed title is one the client
      // lists, never one a player was seen holding.
      observed: entry.confirmed
        ? "Three installs agree it is in the game client title list, by this name. That list holds every title the client knows; it is not a report of anyone holding it."
        : unread ? REPORTS_UNREAD
        : "Fewer than three installs have found it in the game client title list yet.",
      nameFrom: entry.confirmed ? "players" : "none",
    })
    : [];
  const listed = titleInFiles(id);
  const inFiles = listed ? "The game files list it." : "No game file read so far lists it.";
  // The name on an unconfirmed page is the files' own, so the name line says so instead of "no agreed name".
  const summary = entry ? [what, observed, inFiles, "No achievement is linked to it yet.", !entry.confirmed && listed ? (unread ? FILES_NAME_UNREAD : FILES_NAME) : name] : [];
  // The archive files a title under no type of its own, so its page is one of the "other" pages.
  const lore = entry ? await loreFor("title", id, title) : null;
  // Where the name goes: the slot in the reported name, else in the files' name for the same id; none claimed without one.
  const slotted = entry ? (entry.name.includes("%s") ? entry.name : titleFilesName(id)) : null;
  const placement = slotted ? titlePlacement(slotted) : null;

  const rows = entry && catalog ? titleRows(catalog.titles) : [];
  const at = rows.findIndex((t) => t.titleId === id);
  const side = at < 0 ? null : titleSide(rows[at]!.filesId);
  const shownAs = placement && slotted ? <>{titleWithName(slotted, SAMPLE_NAME)} <span className="text-muted">(a sample name)</span></> : null;

  return (
    <EntityPage
      name={title}
      degraded={!catalog?.confirmations}
      jsonLd={entry && { name: title, path: titleHref(entry.titleId, entry.name), identifier: `title:${id}` }}
      header={{ trail, title, meta: ["Title", side, shownAs && <span key="shown">shown as {shownAs}</span>, entry && !entry.confirmed ? CLIENT_LABEL : null] }}
      // The files give a title its name and its place around the character's name, and no report says how it is earned:
      // every title page is a short one until something does.
      short={entry && {
        needs: ["How to earn it. The game files read so far name no title rewards."],
        path: titleHref(entry.titleId, entry.name),
        ...(entry.confirmed ? {} : { reporters: unread ? null : entry.reporters }),
        more: { heading: "More titles", links: neighbours(rows, (t) => t.titleId === id).map((t) => ({ href: titleHref(t.titleId, t.name), name: linkName(t) })), all: { href: "/database/titles", name: "All titles" } },
      }}
      facts={entry && [
        // Short of three installs: the meter with how many have reported, never the words "not reported".
        ...(placement ? [
          { label: "Kind", value: PLACEMENT[placement] },
          { label: "Shown as", value: shownAs },
        ] : []),
        { label: "Player reports", value: unread ? "Unrecorded" : known(entry.confirmed ? REPORTED : null, entry.reporters) },
        { label: "Track this", value: <Link href="/tools/collections" className={LINK}>Collections tool</Link> },
        { label: "ID", value: entry.titleId, numeric: true },
      ]}
      notices={!entry && <Unreachable />}
      summary={entry ? summary : undefined}
      related={entry && <LoreSection match={lore} />}
      openData={entry && { report: { type: "Title", id, path: titleHref(entry.titleId, entry.name) }, text: [`${title} (title ${id})`, ...summary, `Source: https://everloot.app${titleHref(entry.titleId, entry.name)}`].join("\n") }}
    />
  );
}
