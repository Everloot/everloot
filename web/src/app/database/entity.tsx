import { Fragment, isValidElement, type ReactNode } from "react";
import Link from "@/components/Link";
import EdgeDegraded from "@/components/EdgeDegraded";
import JsonLd from "@/components/JsonLd";
import { AgreementMeter, Container, DataTable, Facts, GET_THE_ADDON, InShort, OpenData, QUALITY_TEXT, type Column, type Fact, type Quality } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import type { ModelPicture as ModelPictureFile } from "@/lib/game-renders";
import { breadcrumbJsonLd, entityPageJsonLd, type Crumb } from "@/lib/jsonld";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { pinLink, WORLD_MAP } from "@/lib/world-map";
import { MoreOfKind, StillNeeded, type ShortPage } from "./short-page";

// The layout every database entity page shares (item, NPC, object, quest, spell, vendor, achievement, faction, title,
// quest chain, zone and instance), read like an item database: a compact title with its type line, the tooltip box
// and the quick facts side by side, then full-width tabs of dense tables. Stacked on a phone. No breadcrumb on
// screen by default: the trail feeds BreadcrumbList JSON-LD.

/**
 * The page title of every database detail page: an optional icon, the name (in its quality colour for items) and
 * one 13 px type line ("Trade Goods · Cloth · ID 2589"). The trail feeds the BreadcrumbList JSON-LD only; the layout
 * already emits it for routes lib/breadcrumbs.ts knows, so it is emitted here only for the others. `aside` is one
 * quiet control at the row's end (a zone's "Open on the map"), under the title on a phone.
 */
export function EntityHeader({ trail, title, quality, icon, meta = [], aside, showTrail = false }: {
  trail: Crumb[]; title: ReactNode; quality?: Quality; icon?: ReactNode; meta?: ReactNode[]; aside?: ReactNode; showTrail?: boolean;
}) {
  const page = trail[trail.length - 1];
  const emitJsonLd = trail.length > 1 && page && !trailFor(page.path);
  const parts = meta.filter((m) => m !== null && m !== undefined && m !== false && m !== "");
  return (
    <header data-slot="header" data-page-header data-entity-header className={`mb-4 flex min-w-0 items-center gap-3 ${aside || showTrail ? "flex-wrap" : ""}`.trim()}>
      {emitJsonLd && <JsonLd data={breadcrumbJsonLd(trail)} />}
      {showTrail && trail.length > 1 && (
        <nav aria-label="Database breadcrumb" className="basis-full">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
            {trail.slice(0, -1).map((crumb, i) => (
              <li key={crumb.path} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden="true">/</span>}
                <Link href={crumb.path} className={LINK}>{crumb.name}</Link>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {icon}
      <div className={aside ? "min-w-0 flex-[1_1_16rem] max-sm:basis-0" : "min-w-0"}>
        <h1 className={`text-title-sm [overflow-wrap:anywhere] sm:text-title ${quality ? QUALITY_TEXT[quality] : "text-fg"}`}>{title}</h1>
        {parts.length > 0 && (
          <p data-entity-meta className="text-meta text-muted">
            {parts.map((part, i) => <span key={i}>{i > 0 && <span aria-hidden="true"> · </span>}{part}</span>)}
          </p>
        )}
      </div>
      {aside && <div className="min-w-0 max-sm:w-full">{aside}</div>}
    </header>
  );
}

/**
 * The top band: the tooltip box (or a map thumbnail) at left, the quick facts beside it (two 280 px columns
 * of them on a wide screen, so the band stays short); stacked on a phone. No box (a tooltip with no lines to
 * show) leaves the facts alone at the same width. On the widest screens too the band stays in the main column,
 * so nothing under the box waits for the facts beside it.
 */
export function EntityTop({ box, facts }: { box: ReactNode; facts: ReactNode }) {
  if (!box) return facts ? <section data-slot="top" aria-label="Quick facts" className="entity-facts mb-6 min-w-0 sm:max-w-[280px] lg:max-w-[584px]">{facts}</section> : null;
  return (
    <div data-slot="top" className={`entity-top mb-6 grid items-start gap-4 sm:grid-cols-[minmax(0,320px)_minmax(0,280px)] sm:gap-6 lg:grid-cols-[minmax(0,320px)_minmax(0,584px)]`}>
      <div className="entity-box min-w-0">{box}</div>
      <section aria-label="Quick facts" className="min-w-0">{facts}</section>
    </div>
  );
}

/**
 * A quick fact's value, or while it is not agreed the agreement meter: empty until an install reports it, then how
 * many of the 3 have (`reported`, a count short of 3), never the value they reported.
 */
export const known = (value: ReactNode, reported = 0) =>
  (value === null || value === undefined || value === "" ? <AgreementMeter count={reported} withText={reported > 0} /> : value);

/** A fact `known` shows as an empty meter: no install has reported it. */
const unreported = (value: ReactNode) => isValidElement<{ count?: number }>(value) && value.type === AgreementMeter && !value.props.count;

/** A label inside a sentence: "Zone" reads "zone"; an abbreviation ("XP") keeps its capitals. */
const sentenceCase = (label: string) => (/^\p{Lu}\p{Ll}/u.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

/** A label in the Not yet reported line: "Reported title" reads "title", so the row never says "not yet reported: reported title". */
const unreportedName = (label: string) => sentenceCase(label.replace(/^Reported\s+/, ""));

/**
 * The quick facts with every unreported one folded into a last "Not yet reported" row: one empty meter and their
 * labels as one plain line under the row's label ("chain, zone, start"), instead of a row of hollow diamonds each. A fact some installs have
 * reported keeps its row and its count.
 */
function foldUnreported(facts: Fact[]): Fact[] {
  const missing = facts.filter((f) => unreported(f.value));
  if (missing.length === 0) return facts;
  return [
    ...facts.filter((f) => !unreported(f.value)),
    {
      label: "Not yet reported",
      stacked: true,
      value: (
        <div className="flex items-start gap-2">
          <span className="inline-flex h-6 shrink-0 items-center"><AgreementMeter count={0} /></span>
          <span className="min-w-0 py-0.5 text-fg-2">{missing.map((f, i) => <Fragment key={i}>{i > 0 && ", "}{typeof f.label === "string" ? unreportedName(f.label) : f.label}</Fragment>)}</span>
        </div>
      ),
    },
  ];
}

/**
 * An empty tab: one line. The agreement meter and "Get the addon" for what players report; a plain line
 * (and its own link, if any) for what the game files would give.
 */
export function EmptyTab({ message, reported = 0, players = true, action = GET_THE_ADDON }: { message: string; reported?: number; players?: boolean; action?: { href: string; label: string } | null }) {
  return (
    <p data-empty-state className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-meta text-fg-2">
      {players && <AgreementMeter count={reported} />}
      <span>{message}</span>
      {action && <Link href={action.href} className={LINK}>{action.label}</Link>}
    </p>
  );
}

/**
 * What an empty tab says on every entity page: what is missing, then the 3-install rule that would fill it (or, for
 * what only the game files could give, that they give nothing), so no tab stops at "yet." without saying why. One
 * table, shown through EmptyTab, so the pages word it alike.
 */
export const EMPTY = {
  npc: "No public goods, quests, drop data, or confirmed map positions yet. Goods, quests, and pins need 3 installs to agree.",
  position: "No agreed position yet. A pin needs 3 installs at the same spot.",
  goods: "No agreed goods yet. An item shows once 3 installs agree on it and its price in copper.",
  rewards: "No agreed rewards yet. A reward shows once 3 installs report it.",
  givers: "No agreed giver or turn-in yet. Each shows once 3 installs report it.",
  quests: "No agreed quest yet. A quest needs its giver or turn-in from 3 installs.",
  /** `what` is "this NPC", "this object", or "this" for an item's sources. */
  drops: (what: string) => `Nobody has looted ${what} in Forever yet. Rates show from one install, with reported, verified or confirmed labels.`,
  queued: "Observed, not yet public: fewer than 3 installs so far.",
  // Zone lists: what players place in a zone.
  zoneNpcs: "No agreed NPC position here yet. A pin needs 3 installs at the same spot.",
  zoneVendors: "No vendor here has prices 3 installs agree on yet.",
  zoneQuests: "No agreed giver or turn-in here yet. Each shows once 3 installs report it.",
  zoneItems: "No item has an agreed drop from a confirmed NPC or object here yet. A rate needs loot windows from 3 installs.",
  zoneTreasures: "No agreed treasure position here yet. A pin needs 3 installs at the same spot.",
  // Instance tabs.
  bosses: "No boss has 3 installs reporting it here yet, and the game files list none.",
  bossLoot: "No loot to show yet: no boss is known here. Loot shows per boss once 3 installs report the boss and the creature they fought.",
  /** `reported` is the installs that zoned in so far. */
  entrance: (reported: number) => (reported > 0
    ? `No entrance is confirmed yet. ${reported} ${reported === 1 ? "install has" : "installs have"} zoned in, and 3 installs must agree on the place.`
    : "No entrance is confirmed yet: no install has reported zoning in. An entrance is confirmed once 3 installs zone in from the same place."),
  /** `name` is the instance's name in the quest log; null when it has none. */
  instanceQuests: (name: string | null) => (name === null
    ? "Not reported yet: this instance has no name to match the quest log by."
    : `Not reported yet: no quest has 3 installs filing it under ${name} in the quest log.`),
  // Relations only the game files could fill: a plain line with no meter (EmptyTab players={false}).
  /** `build` is the client build that was read. */
  files: (build: string) => `The game files list nothing here (build ${build}).`,
  criteria: "The criteria show once three installs report the same full list.",
  factionQuests: "No quest is linked to this faction yet. A quest shows once 3 installs report it, and the reputation it gives is in none of the game files read so far.",
} as const;

/** What a player-data tab says when storage cannot be read: unrecorded, never zero. */
export function Unreachable() {
  return <p className="py-3 text-meta text-fg-2">{STORAGE_UNREACHABLE}</p>;
}

/** An observed frequency as a percentage with one decimal. */
export const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;

/** The header of a frequency column; what a loot window is goes in its tooltip, not in a sentence under the table. */
export const FREQUENCY = <span title="A loot window is a recorded loot, not a verified kill, so a frequency is not a drop chance.">Observed frequency</span>;

/** The shared link style for a name in a table. */
export const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

/** The zone a UiMap id names, as the zone pages say it; "Map <id>" for one the map does not draw. */
export const zoneName = (mapId: number): string => WORLD_MAP.zones.find((z) => z.uiMapId === mapId)?.name ?? `Map ${mapId}`;

/** A Map cell of a pin table: the zone by name, with the UiMap id in the tooltip for anyone matching it to the game files. */
export const MapName = ({ mapId }: { mapId: number }) => <span title={`UiMap ${mapId}`}>{zoneName(mapId)}</span>;

/** The header of a pin table's link column: the <th> has a name for screen readers and no visible word. */
export const MAP_LINK_HEADER = <span className="sr-only">Map link</span>;

/**
 * A pin table's link to the map. Each one says where it goes (WCAG 2.4.4), since every row's link reads the same; the
 * place follows the visible words, so the link's name starts with what is on screen (WCAG 2.5.3). The place lives in
 * the name alone: a hidden span shows up as a stray ": Zone at x, y" line in copied and reader-mode text.
 */
export function ShowOnMap({ href, mapId, x, y }: { href: string; mapId: number; x: number; y: number }) {
  return <Link href={href} aria-label={`Show on the map: ${zoneName(mapId)} at ${x}, ${y}`} className={LINK}>Show on the map</Link>;
}

/** A position 3 installs agree on: the UiMap and the point on it, with how many installs reported it. */
export interface Pin { mapId: number; x: number; y: number; reporters: number }

/**
 * The one pin table of the entity pages: where an NPC, a vendor or an object stands, where the NPCs an item drops
 * from stand. The zone by name, the position, the installs that agree and the link to the map, in that order on
 * every page; `lead` puts a page's own columns before them (the item page's NPC). A pin on a map the world map
 * does not draw keeps its row and has no link.
 */
export function PinTable<P extends Pin>({ caption, rows, rowKey, lead = [] }: { caption: string; rows: P[]; rowKey: (pin: P) => string; lead?: Column<P>[] }) {
  const columns: Column<P>[] = [
    ...lead,
    { key: "map", header: "Map", cell: (p) => <MapName mapId={p.mapId} /> },
    { key: "at", header: "Position", numeric: true, cell: (p) => `${p.x}, ${p.y}` },
    { key: "installs", header: "Installs", numeric: true, cell: (p) => p.reporters },
    { key: "show", header: MAP_LINK_HEADER, cell: (p) => { const href = pinLink(p.mapId, p.x, p.y); return href ? <ShowOnMap href={href} mapId={p.mapId} x={p.x} y={p.y} /> : null; } },
  ];
  return <DataTable dense caption={caption} columns={columns} rows={rows} rowKey={rowKey} />;
}

/**
 * An item's or NPC's model picture (docs/ASSETS.md, "Model pictures"), first in the side column: the rail on a wide
 * screen, under the quick facts on a phone, or a linked thumbnail in a header. The credit is the site footer's, as for
 * the icons.
 */
export function ModelPicture({ picture, name, thumbnail = false }: { picture: ModelPictureFile | null | undefined; name: string; thumbnail?: boolean }) {
  if (!picture) return null;
  const image = (
    // eslint-disable-next-line @next/next/no-img-element -- the asset bucket already serves the sized WebP
    <img src={picture.url} alt={`Model of ${name}`} width={picture.size} height={picture.size} loading="lazy" decoding="async" className="block aspect-square h-auto w-full rounded-control border border-line bg-panel object-contain" />
  );
  return thumbnail
    ? <a data-model-picture href={picture.url} aria-label={`View full-size model of ${name}`} className="block w-14 shrink-0 rounded-control sm:w-16">{image}</a>
    : <div data-model-picture className="w-full sm:max-w-tip">{image}</div>;
}

/**
 * The top band's picture for a page with no tooltip of its own (an instance's loading screen): the game's art as it
 * is, at the tooltip box's width, cropped to 16:9 like the wiki's dungeon pages. The page passes it only when the
 * upload has the art, so there is never an empty frame.
 */
export function EntityArt({ src, alt, width, height }: { src: string; alt: string; width: number; height: number }) {
  return (
    <figure data-entity-art className="w-full sm:max-w-tip">
      {/* The picture from the asset bucket as it is; next/image would only proxy it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} width={width} height={height} decoding="async" className="block aspect-video h-auto w-full rounded-control border border-line bg-panel object-cover" />
    </figure>
  );
}

/** A CSS-only wide rail; its tracks exist on the first server render. */
export function EntityLayout({ children, singleColumn = false }: { children: ReactNode; singleColumn?: boolean }) {
  return <article className={singleColumn ? "mx-auto w-full min-w-0 max-w-5xl" : "entity-layout xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-x-8"}>{children}</article>;
}

/** Existing page blocks keep their DOM order below xl, without duplicate maps or links. */
export function EntitySidebar({ children }: { children: ReactNode }) {
  return <div data-slot="side" data-entity-sidebar className="entity-sidebar contents xl:block xl:min-w-0 xl:[overflow-wrap:anywhere]">{children}</div>;
}

/**
 * The slots of an entity page, in the order every page renders them (each one a `data-slot`). `side` holds `media`
 * then `summary`: the xl rail, inline under the top band below xl. A slot with nothing in it renders nothing.
 */
export const ENTITY_SLOTS = ["header", "top", "notices", "side", "media", "summary", "map", "main", "related", "changes", "screenshots", "comments", "footer"] as const;

/** The slots of a short page (EntityPage's `short`), in order: the last three sit inside its closed "Data details". */
export const SHORT_ENTITY_SLOTS = ["header", "lead", "need", "notices", "map", "main", "related", "changes", "screenshots", "comments", "more", "top", "summary", "footer"] as const;

/**
 * The one template every database entity page fills, so they all read alike: the header (icon, name, type line), the lead when present, the
 * top band (tooltip box or art, and the quick facts), any notices about them, the side column (a model picture or map,
 * then In short), the map of its positions (before the tabs, whose pin tables are its text), the main tabs, related
 * (lore, more sections), changes, screenshots, comments, and last the
 * open-data row with its Report wrong data link and any credit line. Pages pass what they have; they never reorder.
 * A page with little to show passes `short` instead of a box, and gets the compact layout (./short-page.tsx).
 */
export function EntityPage({
  name, degraded, jsonLd, header, lead, box, facts, notices, media, summary, main, related, map, changes, screenshots, comments, community, openData, credit, collapseDetails = false, short,
}: {
  /** The plain name, for the quick facts' label. */
  name: string;
  /** Marks the render for the short edge cache when a read failed (EdgeDegraded). */
  degraded?: boolean;
  jsonLd?: Parameters<typeof entityPageJsonLd>[0] | null;
  header: Parameters<typeof EntityHeader>[0];
  lead?: ReactNode;
  box?: ReactNode;
  facts?: Fact[] | null | false;
  notices?: ReactNode;
  media?: ReactNode;
  /** The In short lines. */
  summary?: readonly string[];
  main?: ReactNode;
  related?: ReactNode;
  /** Where it stands: an EntityMap of the positions the pin tables list, or nothing without them or without map art. */
  map?: ReactNode;
  /** This entity's changes across builds: a later lane fills it. */
  changes?: ReactNode;
  screenshots?: ReactNode;
  comments?: ReactNode;
  community?: ReactNode;
  /** Keep supporting facts and imagery in a disclosure on pages that lead with gameplay. */
  collapseDetails?: boolean;
  /** A page we hold little about: the one compact layout. Its box is not drawn, so a line only the box held goes in the header or the lead. */
  short?: ShortPage | null | false;
  openData?: Parameters<typeof OpenData>[0] | null | false;
  credit?: ReactNode;
}) {
  const inShort = summary && summary.length > 0;
  const quickFacts = facts && <Facts layout="list" label={`${name}: quick facts`} items={foldUnreported(facts)} />;
  const top = <EntityTop box={box} facts={quickFacts} />;
  const shortLines = inShort && <div data-slot="summary"><InShort summary="In short" bullets={summary} note={<Link href="/database#reading" className={LINK}>How to read these numbers</Link>} /></div>;
  const side = (media || inShort) && (
    <EntitySidebar>
      {media && <div data-slot="media">{media}</div>}
      {shortLines}
    </EntitySidebar>
  );
  // flow-root: OpenData's own top margin adds to this one in the grid and in the flow alike.
  const footer = (openData || credit) && (
    <div data-slot="footer" className="mt-3 flow-root">
      {openData && <OpenData {...openData} />}
      {credit}
    </div>
  );
  // Everything after the top of the page, in the one order both layouts keep.
  const body = <>
    {map && <div data-slot="map" className="mt-6">{map}</div>}
    {main && <div data-slot="main" className="mt-6">{main}</div>}
    {related && <div data-slot="related" className="mt-6 space-y-6 empty:hidden">{related}</div>}
    {changes && <div data-slot="changes">{changes}</div>}
    {screenshots && <div data-slot="screenshots">{screenshots}</div>}
    {comments && <div data-slot="comments">{comments}</div>}
    {community}
  </>;
  if (short) {
    return (
      <Container width="data">
        {degraded !== undefined && <EdgeDegraded when={degraded} />}
        {jsonLd && <JsonLd data={entityPageJsonLd(jsonLd)} />}
        <EntityLayout singleColumn>
          <EntityHeader {...header} />
          {lead && <div data-slot="lead" className="mb-4 max-w-2xl text-fg-2">{lead}</div>}
          <StillNeeded {...short} />
          {notices && <div data-slot="notices">{notices}</div>}
          {body}
          <MoreOfKind {...short} />
          <details className="border-y border-line py-1">
            <summary className="min-h-10 cursor-pointer py-2 text-control font-medium text-fg">Data details</summary>
            <div className="max-w-3xl py-2"><EntityTop box={null} facts={quickFacts} />{shortLines}{footer}</div>
          </details>
        </EntityLayout>
      </Container>
    );
  }
  return (
    <Container width="data">
      {degraded !== undefined && <EdgeDegraded when={degraded} />}
      {jsonLd && <JsonLd data={entityPageJsonLd(jsonLd)} />}
      <EntityLayout singleColumn={collapseDetails}>
        <EntityHeader {...header} />
        {lead && <div data-slot="lead">{lead}</div>}
        {collapseDetails ? (box || facts || side) && (
          <details className="border-y border-line py-1">
            <summary className="min-h-10 cursor-pointer py-2 text-control font-medium text-fg">Data details</summary>
            <div className="max-w-3xl py-2">{top}{side}</div>
          </details>
        ) : top}
        {notices && <div data-slot="notices">{notices}</div>}
        {!collapseDetails && side}
        {body}
        {footer}
      </EntityLayout>
    </Container>
  );
}
