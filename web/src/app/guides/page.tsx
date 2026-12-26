import type { Metadata } from "next";
import Link from "@/components/Link";
import { trailFor } from "@/lib/breadcrumbs";
import { CLASS_TEXT } from "@/components/talents/TalentTreeView";
import { Container, Disclosure, FilterBar, PageHeader, SectionHeading, type FilterControl } from "@/components/ui";
import { MAX_LEVEL, ROLES, classLabel } from "@/lib/class-context";
import { GUIDE_STATE_LABEL, guideFreshness, guideIndexable, type GuideFreshness } from "@/lib/guide-freshness";
import { ACTIVITY_LABEL, ROLE_LABEL, guideHref, guidesFor, loadGuides, publishedGuides, type Guide } from "@/lib/guides";
import { pageMetadata } from "@/lib/seo";
import { TALENT_CLASSES, isTalentClass, loadCatalog, type TalentClassSlug } from "@/lib/talents/catalogs";
import { PUBLISHED_CHANGES, classTalentChanges } from "@/lib/talents/freshness-records";
import { GUIDE_ACTIVITIES, type GuideActivity, type GuideRole } from "@kb/guides/guide";
import { PAGE_TYPES } from "@kb/wiki/page";
import { hubIndexable, loadWiki, publishedPages, TYPE_LABEL } from "@/lib/wiki";
import WikiIndex from "../wiki/WikiIndex";
import { GUIDE_CONTRACT_URL, GUIDE_SUBMISSION_URL } from "./GuidesEmpty";
import { DISENCHANT_OR_SELL_HREF, DISENCHANT_OR_SELL_REVIEW, DISENCHANT_OR_SELL_TITLE } from "./disenchant-or-sell/review";
import { GATHERING_GOLD_HREF, GATHERING_GOLD_REVIEW } from "./gathering-for-gold/review";
import { utcDay } from "@/lib/time";

// The published guides by class, each marked when it is not current. A link's class, activity, role and level narrow
// the list through the guide reader (guidesFor); a narrowed list stays out of search, canonical to the plain one. The
// filters are read from the request, so kb/guides is read then too (next.config.js traces it into the route).

type Search = Record<string, string | string[] | undefined>;
type Props = { searchParams: Promise<Search> };

const TITLE = "WoW Forever Guides";
const LEDE = "Prepare for a dungeon, level a profession, or plan talents for your class.";
const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

const DESCRIPTION = "Find WoW: Forever dungeon guides, with entrances, quests and loot from Everloot, plus profession leveling tools and reviewed builds where available.";

interface Filter { classSlug?: TalentClassSlug; activity?: GuideActivity; role?: GuideRole; level?: number }
const KEYS = ["class", "activity", "role", "level"] as const;

/** A value as a reason repeats it: quoted, and cut short when a link carries something long. */
const quoted = (value: string) => JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);

/**
 * The filters a link carries, read whole or refused whole with the reason, in the words a class link uses
 * (lib/class-context.ts). A refused link narrows nothing, and nothing fills the gap. `given`: the link names a filter,
 * so the page is a filtered variant of the index.
 */
function readFilter(search: Search): { filter: Filter; error: string | null; given: boolean } {
  const given = KEYS.some((key) => search[key] !== undefined);
  const value: Partial<Record<(typeof KEYS)[number], string>> = {};
  for (const key of KEYS) {
    const values = ([] as string[]).concat(search[key] ?? []).filter((v) => v !== "");
    if (values.length > 1) return { filter: {}, error: `The link gives ${key} more than once.`, given };
    if (values.length === 1) value[key] = values[0];
  }
  const refuse = (error: string) => ({ filter: {}, error, given });
  const filter: Filter = {};
  if (value.class !== undefined) {
    if (!isTalentClass(value.class)) return refuse(`${quoted(value.class)} is not one of the nine classes.`);
    filter.classSlug = value.class;
  }
  if (value.activity !== undefined) {
    if (!(GUIDE_ACTIVITIES as readonly string[]).includes(value.activity)) return refuse(`${quoted(value.activity)} is not an activity guides are written for: leveling, dungeons or raids.`);
    filter.activity = value.activity as GuideActivity;
  }
  if (value.role !== undefined) {
    if (!(ROLES as readonly string[]).includes(value.role)) return refuse(`${quoted(value.role)} is not a role guides are written for: tank, healer or damage.`);
    filter.role = value.role as GuideRole;
  }
  if (value.level !== undefined) {
    if (!/^[1-9]\d?$/.test(value.level) || Number(value.level) > MAX_LEVEL) return refuse(`${quoted(value.level)} is not a level from 1 to ${MAX_LEVEL}.`);
    filter.level = Number(value.level);
  }
  return { filter, error: null, given };
}

/** The published guides a filter keeps: by class in the calculator's order, the lowest levels first in each. */
const listed = (guides: Map<string, Guide>, filter: Filter): Guide[] =>
  (filter.classSlug ? [filter.classSlug] : TALENT_CLASSES).flatMap((classSlug) => guidesFor(guides, { ...filter, classSlug }));

function hrefFor(filter: Filter): string {
  const query = new URLSearchParams();
  if (filter.classSlug) query.set("class", filter.classSlug);
  if (filter.activity) query.set("activity", filter.activity);
  if (filter.role) query.set("role", filter.role);
  if (filter.level !== undefined) query.set("level", String(filter.level));
  const q = query.toString();
  return q ? `/guides?${q}` : "/guides";
}

/** Each guide against its class's tree today. The change records are read here, on the server. */
async function withFreshness(guides: Guide[]): Promise<{ guide: Guide; freshness: GuideFreshness }[]> {
  const today = new Date().toISOString().slice(0, 10);
  return Promise.all(guides.map(async (guide) => {
    const catalog = await loadCatalog(guide.classSlug);
    return { guide, freshness: guideFreshness(guide, catalog, classTalentChanges(PUBLISHED_CHANGES, catalog.classId), today) };
  }));
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { given } = readFilter(await searchParams);
  const guides = publishedGuides(loadGuides());
  const indexable = !given && (hubIndexable(loadWiki()) || (await withFreshness(guides)).some(({ guide, freshness }) => guideIndexable(guide, freshness)));
  return { ...pageMetadata({ title: TITLE, description: DESCRIPTION, path: "/guides" }), robots: { index: indexable, follow: true } };
}

export default async function GuidesIndex({ searchParams }: Props) {
  const { filter, error, given } = readFilter(await searchParams);
  const guides = loadGuides();
  const any = publishedGuides(guides).length > 0;
  const shown = await withFreshness(listed(guides, filter));
  const articles = given ? [] : publishedPages(loadWiki());
  const groups = PAGE_TYPES.map(type => ({
    type, label: TYPE_LABEL[type].plural,
    pages: articles.filter(page => page.type === type).sort((a, b) => a.title.localeCompare(b.title))
      .map(({ slug, title, summary }) => ({ slug, title, summary })),
  })).filter(group => group.pages.length > 0);

  const menu = <K extends "classSlug" | "activity" | "role">(key: K, label: string, every: string, choices: readonly NonNullable<Filter[K]>[], name: (c: NonNullable<Filter[K]>) => string, className?: (c: NonNullable<Filter[K]>) => string): FilterControl => ({
    type: "menu", key, label,
    options: [
      { label: every, href: hrefFor({ ...filter, [key]: undefined }), on: filter[key] === undefined, reset: true },
      ...choices.map((c) => ({
        label: name(c), href: hrefFor({ ...filter, [key]: filter[key] === c ? undefined : c }), on: filter[key] === c,
        count: listed(guides, { ...filter, [key]: c }).length, className: className?.(c),
      })),
    ],
  });
  const controls: FilterControl[] = [
    menu("classSlug", "Class", "Every class", TALENT_CLASSES, classLabel, (c) => CLASS_TEXT[c]),
    menu("activity", "Activity", "Every activity", GUIDE_ACTIVITIES, (a) => ACTIVITY_LABEL[a]),
    menu("role", "Role", "Every role", ROLES, (r) => ROLE_LABEL[r]),
    ...(filter.level !== undefined ? [{ type: "toggle" as const, key: "level", label: `Level ${filter.level}`, href: hrefFor({ ...filter, level: undefined }), on: true }] : []),
  ];
  const active = Object.values(filter).filter((v) => v !== undefined).length;
  const byClass = TALENT_CLASSES.map((c) => ({ c, rows: shown.filter((s) => s.guide.classSlug === c) })).filter((g) => g.rows.length > 0);

  return (
    <Container>
      <PageHeader trail={trailFor("/guides")!} title="Guides" lede={given ? "Browse reviewed talent plans by class, role and activity." : LEDE}
        actions={given ? <Link href="/guides" className="btn btn-sm">All guides</Link> : <>
          <Link href="/tools/professions" className="btn btn-sm">Profession leveling</Link>
          <Link href="/tools/talents" className="btn btn-sm">Talent calculator</Link>
        </>} />
      <div className="mt-6 space-y-8">
        {groups.length > 0 && <WikiIndex groups={groups} />}
        {(any || given) && <section aria-labelledby="class-guides" className="space-y-4">
          <SectionHeading id="class-guides">Class guides</SectionHeading>
          {any && <FilterBar label="Guide filters" controls={controls} active={active} clearHref="/guides" />}
          {error && <p className="text-sm text-muted">{error} This page shows every guide instead.</p>}
          {shown.length === 0 ? (
            <p className="text-sm text-muted">No reviewed guide matches these filters. <Link href="/guides" className={LINK}>Show every guide</Link></p>
          ) : byClass.map(({ c, rows }) => (
            <section key={c} aria-labelledby={`class-${c}`}>
              <SectionHeading as="h3" id={`class-${c}`}><span className={CLASS_TEXT[c]}>{classLabel(c)}</span></SectionHeading>
              <ul className="space-y-4">
                {rows.map(({ guide: g, freshness }) => (
                  <li key={g.slug} data-guide={g.slug}>
                    <Link href={guideHref(g.slug)} className={`font-semibold ${LINK}`}>{g.title}</Link>
                    {freshness.state !== "current" && (
                      <span data-guide-state={freshness.state} className="ml-2 text-meta font-semibold text-warning">{GUIDE_STATE_LABEL[freshness.state]}</span>
                    )}
                    <p className="mt-1 text-sm text-fg-2">{g.summary}</p>
                    <p className="mt-1 text-meta text-muted">
                      {`${ACTIVITY_LABEL[g.activity]} · Levels ${g.levels.from}–${g.levels.to} · ${g.roles.map((r) => ROLE_LABEL[r]).join(", ")}${g.reviewed ? ` · Reviewed ${utcDay(g.reviewed.on)}` : ""}`}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>}
        {!given && (GATHERING_GOLD_REVIEW || DISENCHANT_OR_SELL_REVIEW) && (
          <section aria-labelledby="everloot-reference">
            <SectionHeading id="everloot-reference">Everloot reference</SectionHeading>
            <ul className="space-y-4">
              {GATHERING_GOLD_REVIEW && <li>
                <Link href={GATHERING_GOLD_HREF} className={LINK}>Gathering for gold</Link>
                <p className="mt-1 text-sm text-muted">Gathering zones, current herb prices on your auction house and the auction cut, from Everloot&apos;s data.</p>
              </li>}
              {DISENCHANT_OR_SELL_REVIEW && <li>
                <Link href={DISENCHANT_OR_SELL_HREF} className={LINK}>{DISENCHANT_OR_SELL_TITLE}</Link>
                <p className="mt-1 text-sm text-muted">What green gear gives and whether its materials are worth more on your auction house.</p>
              </li>}
            </ul>
          </section>
        )}
        {!given && <section aria-labelledby="community-reference">
          <SectionHeading id="community-reference">Community reference</SectionHeading>
          <Link href="/guides/darkmoon-faire" className={LINK}>Darkmoon Faire: storage box and ticket items</Link>
          <p className="mt-1 text-sm text-muted">Community-sourced checklist, unverified in Forever.</p>
        </section>}
        {!given && <div className="space-y-4">
          <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-fg-2">
            <Link className={LINK} href="/lore">Warcraft lore archive, 2023</Link>
            <Link className={LINK} href="/docs/guides/wiki">Write a page</Link>
          </p>
          <Disclosure as="h2" summary="Propose a class guide">
            <p className="text-sm text-fg-2">Read the <a href={GUIDE_CONTRACT_URL} className={LINK}>class guide requirements</a> and{" "}
              <a href={GUIDE_SUBMISSION_URL} className={LINK}>submit a sourced draft for review</a>.</p>
          </Disclosure>
        </div>}
      </div>
    </Container>
  );
}
