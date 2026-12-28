import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { TooltipFrame } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { parseSegment } from "@/lib/completion-lists";
import { pageMetadata } from "@/lib/seo";
import { holidayEntries, holidayHref, holidayStatus, holidayTitle, holidaysBuild, lastsLabel, repeatRule, startLabel, statusLabel } from "@/lib/world-events";
import { CLIENT_LABEL } from "@kb/edges";
import { EntityPage, LINK } from "../../entity";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

/** Holidays with a guide of their own on the site, by the name the files give them. */
const GUIDES: Record<string, string> = { "Darkmoon Faire": "/guides/darkmoon-faire" };

const entryOf = (segment: string) => {
  const id = parseSegment(segment);
  return id === null ? undefined : holidayEntries()?.find((h) => h.id === id);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const holiday = entryOf((await props.params).id);
  if (!holiday) return { robots: { index: false, follow: true } };
  const lasts = lastsLabel(holiday.hours);
  return {
    ...pageMetadata({ title: `${holidayTitle(holiday)} (holiday)`, description: `${holidayTitle(holiday)} in WoW: Forever${lasts ? `, lasting ${lasts}` : ""}. ${CLIENT_LABEL}.`, path: holidayHref(holiday.id, holiday.name), image: `${holidayHref(holiday.id, holiday.name)}/opengraph-image` }),
    robots: { index: true, follow: true },
  };
}

export default async function HolidayPage(props: Props) {
  const { id: segment } = await props.params;
  const holiday = entryOf(segment);
  if (!holiday) notFound();
  const path = holidayHref(holiday.id, holiday.name);
  if (`/database/holidays/${segment}` !== path) permanentRedirect(path);
  const lasts = lastsLabel(holiday.hours);
  const title = holidayTitle(holiday);
  const status = holidayStatus(holiday, new Date());
  const rule = repeatRule(holiday);
  // Single dates the files list, some of them years old: shown as what they are, never as when the event starts next.
  const dates = holiday.starts.filter((s) => s !== rule).map(startLabel);
  const repeats = rule ? startLabel(rule) : null;
  const guide = GUIDES[holiday.name];
  const trail = [...(trailFor("/database/holidays") ?? []), { name: title, path }];
  const summary = [
    "A holiday or world event in WoW: Forever.",
    "No player report confirms holidays yet.",
    `The game files list it${repeats ? `, starting ${repeats.charAt(0).toLowerCase()}${repeats.slice(1)} server time` : ""}${lasts ? `${repeats ? " and" : ","} lasting ${lasts}` : ""}.`,
    ...(status.state === "next" ? [] : status.state === "unknown" ? ["They give no rule for when it comes back, so its next date is not confirmed."] : [`${statusLabel(status)}, server time.`]),
    "The name and text are shown from the game files; players have not reported them yet.",
  ];
  return (
    <EntityPage
      name={title}
      jsonLd={{ name: title, path, identifier: `holiday:${holiday.id}` }}
      header={{ trail, title, meta: ["Holiday", <span key="id" className="tabular-nums">ID {holiday.id}</span>] }}
      box={(
        <TooltipFrame name={holiday.name} label={`${holiday.name}, ${CLIENT_LABEL.toLowerCase()}`}>
          {holiday.description?.split("\n\n").map((p, i) => <p key={i} className={i > 0 ? "mt-1.5" : undefined}>{p}</p>)}
        </TooltipFrame>
      )}
      facts={[
        { label: status.state === "next" || status.state === "unknown" ? "Next start" : "Status", value: statusLabel(status) },
        ...(repeats ? [{ label: "Repeats", value: repeats }] : []),
        ...(dates.length ? [{ label: "Dates in the files", value: <ul>{dates.map((s) => <li key={s}>{s}</li>)}</ul> }] : []),
        { label: "Lasts", value: lasts ?? "None in the files" },
        ...(guide ? [{ label: "Guide", value: <Link href={guide} className={LINK}>{holiday.name} guide</Link> }] : []),
        { label: "Build", value: holidaysBuild() ?? "Unrecorded", numeric: true },
      ]}
      notices={<p className="mb-4 text-meta text-muted">Times are server time, as the game files give them.{dates.length > 0 && " The files list single dates here, some long past, and no rule for when it repeats."}</p>}
      summary={summary}
      openData={{ report: { type: "Holiday", id: holiday.id, path }, text: [`${title} (holiday ${holiday.id})`, ...summary, `Source: https://everloot.app${path}`].join("\n") }}
    />
  );
}
