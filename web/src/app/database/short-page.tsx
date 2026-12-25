import type { ReactNode } from "react";
import Link from "@/components/Link";
import { AgreementMeter } from "@/components/ui";
import { LINK } from "./entity";

// The parts of a short entity page: one we hold little about says what we know, what we still need and where to go
// next, and keeps its ids, build, sources and copy text under a closed "Data details" (EntityPage's `short`).

/** Facts a player can use that still leave a page short. An id, a build or a tracking link is not one of them. */
export const SHORT_PAGE_FACTS = 2;

/** Whether a page holding these facts (an empty one is null, false or "") has too few for the full layout. */
export const isShortPage = (held: readonly unknown[]): boolean => held.filter(Boolean).length <= SHORT_PAGE_FACTS;

/** What a page says when player reports could not be read: unrecorded, never "none yet". */
export const REPORTS_UNREAD = "Player reports could not be read just now.";

export interface ShortPage {
  /** What is missing, one plain line each. Never a guess at the answer. */
  needs: readonly string[];
  /**
   * Installs that have reported it, where three agreeing installs confirm this kind of page: the meter. Null when
   * player reports could not be read, which is not the same as none.
   */
  reporters?: number | null;
  /** The page's path, for the report form. */
  path: string;
  /** Whether a player can answer what is missing; false where only the game files could. */
  askPlayers?: boolean;
  /** Where to go next: a tool about this thing, neighbours of the same kind, and their list. */
  more: { heading: string; tool?: MoreLink; links?: readonly MoreLink[]; all: MoreLink };
}

export interface MoreLink { href: string; name: string }

/**
 * Up to `count` entries that follow the one `isThis` finds, wrapping round the end of the list; never the entry itself.
 * Match on the id: a list may be built again for every read, so its objects are not the page's own.
 */
export function neighbours<T>(list: readonly T[], isThis: (entry: T) => boolean, count = 6): T[] {
  const index = list.findIndex(isThis);
  if (index < 0) return list.slice(0, count);
  return Array.from({ length: Math.min(count, Math.max(0, list.length - 1)) }, (_, i) => list[(index + 1 + i) % list.length]!);
}

/** "What we still need": the missing facts and how a player can help. */
export function StillNeeded({ needs, reporters, path, askPlayers = true }: ShortPage): ReactNode {
  return (
    <section data-slot="need" aria-labelledby="still-needed" className="mb-6 max-w-2xl rounded-control border border-line bg-panel p-4">
      <h2 id="still-needed" className="text-h2-sm font-semibold text-fg">What we still need</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-cell text-fg-2">{needs.map((n) => <li key={n}>{n}</li>)}</ul>
      {reporters === null && <p className="mt-3 text-meta text-fg-2">{REPORTS_UNREAD}</p>}
      {reporters !== undefined && reporters !== null && <p className="mt-3 flex flex-wrap items-center gap-x-2 text-meta text-fg-2"><span>Installs that reported it:</span><AgreementMeter count={reporters} withText /></p>}
      {askPlayers && <p className="mt-3 text-meta text-fg-2">Know the answer from the game? <Link href={`/report?area=data&page=${encodeURIComponent(path)}`} className={LINK}>Tell us what you saw</Link>. No account needed.</p>}
    </section>
  );
}

/** "More pets": where to go next. */
export function MoreOfKind({ more: { heading, tool, links = [], all } }: ShortPage): ReactNode {
  const row = "inline-flex min-h-10 items-center";
  return (
    <nav data-slot="more" aria-labelledby="more-of-kind" className="mb-6 mt-6">
      <h2 id="more-of-kind" className="text-h2-sm font-semibold text-fg">{heading}</h2>
      {tool && <p className="text-cell"><Link href={tool.href} className={`${LINK} ${row}`}>{tool.name}</Link></p>}
      {links.length > 0 && <ul className="grid gap-x-6 text-cell sm:grid-cols-2 lg:grid-cols-3">{links.map((l) => <li key={l.href}><Link prefetch={false} href={l.href} className={`${LINK} ${row}`}>{l.name}</Link></li>)}</ul>}
      <p className="text-cell"><Link href={all.href} className={`${LINK} ${row}`}>{all.name}</Link></p>
    </nav>
  );
}
